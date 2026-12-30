// A recording stays local. Only the derived, bounded sequence can enter the editor.
import { importTelemetry } from './telemetry.js?v=1.2.0';
import { importAgent } from './agentlogs.js?v=1.2.0';
import { renderTimeline } from './index.js?v=1.2.0';

export const maxBytes = 16 * 1024 * 1024;

export function recordings(text) {
  if (typeof text!=='string' || text.length>maxBytes || new TextEncoder().encode(text).length>maxBytes)
    throw new Error('Choose a trace under 16 MiB.');
  const input = text.replace(/^\uFEFF/,'').trim();
  if (!input) throw new Error('No events. Choose a non-empty recording.');
  const traces = importTelemetry(input) || importAgent(input);
  if (!traces?.length) throw new Error('Expected OTLP, Jaeger, HAR or a supported agent recording.');
  const total = traces.reduce((n,r)=>n+r.events.length,0);
  if (!total || total>10000) throw new Error('Use 1 to 10,000 events per recording.');
  return traces.filter(t=>t.events.length);
}

export function time(ms) {
  if (!Number.isFinite(ms)) return '—';
  if (ms===0) return '0 ms';
  if (ms<1) return (ms*1000<.1 ? '<0.1' : +(ms*1000).toFixed(1))+' μs';
  if (ms<1000) return +ms.toFixed(1)+' ms';
  if (ms<60000) return +(ms/1000).toFixed(2)+' s';
  return Math.floor(ms/60000)+'m '+Math.floor(ms%60000/1000)+'s';
}
const timed = e => Number.isFinite(e.start) && e.start>=0 && Number.isFinite(e.duration) && e.duration>=0;
// OTLP's finest time unit is a nanosecond. Normalize both ends to this
// resolution so e.g. 0.1 ms + 0.2 ms meets 0.3 ms without a phantom overlap.
const boundary = ms => ms <= Number.MAX_SAFE_INTEGER / 1e6 ? Math.round(ms * 1e6) / 1e6 : ms;
export function summarize(events) {
  let first=Infinity, last=-Infinity, longest=null, errors=0, unknown=0, count=0;
  const edges=[], groups=new Map();
  for (const [i,e] of events.entries()) {
    if (timed(e)) {
      const start=boundary(e.start), end=boundary(e.start+e.duration);
      first=Math.min(first,start);
      last=Math.max(last,end);
      count++;
      if (end>start) edges.push([start,1],[end,-1]);
    }
    if (Number.isFinite(e.duration) && (longest===null || e.duration>events[longest].duration)) longest=i;
    if (e.status==='error') errors++;
    else if (e.status!=='ok') unknown++;
    const key=JSON.stringify([e.from,e.to,e.label]);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(i);
  }
  let active=0, peak=0;
  for (const [,delta] of edges.sort((a,b)=>a[0]-b[0] || a[1]-b[1])) {
    active+=delta; peak=Math.max(peak,active);
  }
  const complete=count===events.length && count>0;
  const repeated=[...groups.values()].filter(g=>g.length>1).sort((a,b)=>b.length-a.length);
  return {total:events.length,errors,unknown,longest,peak:complete?peak:null,repeated,
    elapsed:complete ? boundary(last-first) : null,start:complete?first:null};
}

// Keep every operation. A new scene begins before a station or message limit
// would be exceeded. This also prevents collapsing unrelated hosts together.
export function scenes(events) {
  const out=[];
  let names=new Set(), start=0;
  for (const [i,e] of events.entries()) {
    names.add(e.from); names.add(e.to);
    if (names.size>8 || i-start>=40) {
      out.push({start,end:i});
      start=i; names=new Set([e.from,e.to]);
    }
  }
  if (start<events.length) out.push({start,end:events.length});
  return out;
}

// Keep generated Mermaid plain text, even when names came from untrusted logs.
function plain(value,max) {
  return Array.from(String(value??'').replace(/[\u0000-\u001f\u007f-\u009f\ud800-\udfff\ufffe\uffff\u202a-\u202e\u2066-\u2069]/gu,' ')
    .replace(/[<>#;%"\x60{}\\]/g,' ').replace(/\s+/g,' ').trim()).slice(0,max).join('');
}

export function sequence(events) {
  if (!events.length || scenes(events).length>1) throw new Error('Export one scene at a time.');
  const labels=new Map(), seen=new Set(), lines=['sequenceDiagram'];
  for (const {from,to} of events) for (const name of [from,to]) {
    if (labels.has(name)) continue;
    const id='S'+(labels.size+1);
    const base=plain(name,30)||id;
    let alias=base;
    for (let i=2; seen.has(alias); i++) alias=base+' '+i;
    labels.set(name,id);
    seen.add(alias);
    lines.push('  participant '+id+' as '+alias);
  }
  for (const e of events) {
    const caption=[e.status==='error'?'ERROR':'', plain(e.label,106), Number.isFinite(e.duration)?time(e.duration):''].filter(Boolean).join(' · ');
    lines.push('  '+labels.get(e.from)+'->>'+labels.get(e.to)+': '+plain(caption,150));
  }
  return lines.join('\n')+'\n';
}

// Preserve overlaps and gaps when the clock is complete. For point events,
// reserve a small visual marker without changing the recorded measurements.
export function timeline(events) {
  const stats=summarize(events), timed=stats.elapsed>0;
  const position=ms=>boundary(boundary(ms)-stats.start)/stats.elapsed;
  const ranges=events.map((e,i)=>{
    if (!timed) return {begin:i/events.length,end:(i+1)/events.length,error:e.status==='error'};
    const begin=Math.min(1-.000001,position(e.start));
    const end=Math.min(1,Math.max(begin+.000001,position(e.start+e.duration)));
    return {begin,end,error:e.status==='error'};
  });
  return {ranges,timed,elapsed:stats.elapsed,start:stats.start};
}

export function replay(events, {theme='alpine',duration=Math.max(8,Math.min(48,events.length*2))}={}) {
  const source=sequence(events);
  const plan=timeline(events);
  const svg=renderTimeline(source,plan.ranges,{theme,duration});
  return {source,svg,plan,duration};
}

export function report(record) {
  const {events,usage} = record, stats=summarize(events);
  const output=['### ChooTrace · '+(record.static?'Static calls':'Recording'), '',
    stats.total+' events · '+ (record.static?'Possible calls only':stats.errors+(stats.errors===1?' error · ':' errors · ')+stats.unknown+' unknown outcomes · '+ (stats.elapsed==null?'partial or missing timing':time(stats.elapsed)+' elapsed'))];
  if (usage) output.push('', 'Input tokens '+usage.input+' · Output tokens '+usage.output);
  output.push('','| # | From | To | Operation | Start | Duration | Status | Evidence |','| ---: | --- | --- | --- | ---: | ---: | --- | --- |');
  const cell = value=>String(value??'').replace(/[\r\n]/g,' ').replace(/[&<>@|*_~\x60[\]\\]/g,c=>'&#'+c.charCodeAt(0)+';');
  for (const [i,e] of events.entries()) {
    output.push('| '+[i+1,e.from,e.to,e.label,time(e.start),time(e.duration),e.status||'static',e.path?e.path+':'+e.line:e.info].map(cell).join(' | ')+' |');
  }
  for(const w of record.warnings||[]) output.push('', cell(w));
  return output.join('\n')+'\n';
}
