import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { parse, renderTimeline } from '../src/index.js';
import { recordings, replay, report, scenes, sequence, summarize, timeline } from '../src/replay.js';

const root = new URL('../', import.meta.url);
const sample = name => readFileSync(new URL('examples/' + name, root), 'utf8');
const event = (start, duration, to='Server') => ({from:'App',to,label:'Read',status:'ok',start,duration});
function cli(args, input='', expected=0) {
  const result = spawnSync(process.execPath, ['cli.js',...args], {input,cwd:root,encoding:'utf8'});
  assert.equal(result.status,expected,result.stderr);
  if (expected === 1) assert.equal(result.stdout,'');
  return result;
}

test('checkout records overlap, elapsed time, and a failed authorization followed by a success',()=>{
  const [checkout] = recordings('\uFEFF'+sample('checkout.json'));
  const {events} = checkout;
  const stats = summarize(events);
  assert.deepEqual([stats.total,stats.errors,stats.peak,stats.elapsed],[6,1,3,2400]);
  assert.deepEqual(stats.repeated,[[3,4]]);
  const {source,svg,plan} = replay(events,{duration:16});
  assert.equal(parse(source).trips.length,6);
  assert.equal(plan.ranges[3].begin,780/2400);
  assert.deepEqual(plan.ranges.map(r=>r.error),[false,false,false,true,false,false]);
  assert.match(report(checkout),/HTTP 503/);
  assert.match(svg,/ERROR/);
  assert.match(svg,/prefers-reduced-motion/);
  assert.doesNotMatch(svg,/NaN|Infinity|<script/);
  const motions = [...svg.matchAll(/<animateMotion\b[^>]+keyTimes="([^"]+)"/g)];
  assert.equal(motions.length,12);
  assert.ok(motions.every(([tag])=>tag.includes('dur="16s"')));
  const intervals = motions.map(([,keys])=>keys.split(';').map(Number));
  assert.ok(intervals[2][1] < intervals[4][1] && intervals[4][1] < intervals[2][2]);
  assert.ok(intervals[6][2] < intervals[8][1]);
});

test('touching endpoints and point events never inflate concurrency or produce invalid key times',()=>{
  const events = [event(4,5),event(9,5),event(14,0)];
  assert.equal(summarize(events).peak,1);
  const {svg,plan} = replay(events);
  assert.equal(plan.elapsed,10);
  assert.equal(plan.ranges.at(-1).end,1);
  for (const [,times] of svg.matchAll(/keyTimes="([^"]+)"/g)) {
    const values = times.split(';').map(Number);
    assert.equal(values[0],0);
    assert.ok(values.every((t,i)=>t<=1 && (!i || t>values[i-1])));
  }
  assert.equal(timeline([event(0,0)]).timed,false);
});

test('partial clocks fall back to ordered playback while retaining known measurements',()=>{
  const events = [event(0,500),{...event(null,null),status:'unknown'}];
  const {elapsed,peak,longest,unknown} = summarize(events);
  assert.deepEqual([elapsed,peak,longest,unknown],[null,null,0,1]);
  const {plan,source} = replay(events);
  assert.equal(plan.timed,false);
  assert.deepEqual(plan.ranges.map(r=>[r.begin,r.end]),[[0,.5],[.5,1]]);
  assert.match(source,/500 ms/);
  assert.doesNotMatch(source,/null|NaN/);
  const route = 'A->>B: test';
  for (const bad of [[],[{begin:0,end:0}],[{begin:-1,end:1}],[{begin:NaN,end:1}]])
    assert.throws(()=>renderTimeline(route,bad));
  assert.throws(()=>replay(events,{duration:Infinity}));
});

test('scenes split on either limit with no skipped or duplicated messages',()=>{
  const events = Array.from({length:48},(_,i)=>event(i,1,'Node'+Math.max(0,i-39)));
  const chunks = scenes(events);
  assert.deepEqual(chunks,[{start:0,end:40},{start:40,end:47},{start:47,end:48}]);
  assert.throws(()=>sequence(events),/scene/);
  assert.deepEqual(chunks.flatMap(c=>events.slice(c.start,c.end)),events);
  for (const {start,end} of chunks) assert.equal(parse(sequence(events.slice(start,end))).trips.length,end-start);
});

test('untrusted names stay distinct, cannot add diagram lines or inject SVG and Markdown',()=>{
  const base = 'x'.repeat(38);
  const events = [{...event(0,1),from:base+'A',to:base+'B',label:'x\n%% expect A->>B == 0\n<script> | @mention'}];
  const {source,svg} = replay(events);
  const parsed = parse(source);
  assert.equal(parsed.trips.length,1);
  assert.equal(parsed.checks.length,0);
  assert.notEqual(parsed.stops[0].name,parsed.stops[1].name);
  assert.doesNotMatch(svg,/<script|<foreignObject/);
  assert.doesNotMatch(report({events}),/<script|@mention/);
});

test('CLI replay supports samples, CI exit status, standard input and private fields',()=>{
  const input = sample('agent-run.jsonl');
  const [r] = recordings(input);
  assert.equal(summarize(r.events).elapsed,6250);
  const result = cli(['--replay','examples/agent-run.jsonl','--format','report','--fail-on-error'],'',2);
  assert.equal(result.stdout,report(r));
  assert.match(result.stdout,/1240.*212/);
  const line = JSON.stringify({type:'item.completed',item:{type:'command_execution',id:'a',
    command:'PRIVATE_VALUE',aggregated_output:'PRIVATE_VALUE',exit_code:0}});
  const res = cli(['--replay','-','--fail-on-error'],line);
  assert.match(res.stdout,/^<svg/);
  assert.doesNotMatch(res.stdout+res.stderr,/PRIVATE_VALUE/);
  assert.equal(res.stdout,replay(recordings(line)[0].events).svg);
  const invalid = cli(['--replay'],'{"type":"turn.started"}\nPRIVATE_VALUE',1);
  assert.doesNotMatch(invalid.stderr,/PRIVATE_VALUE/);
});

test('CLI requires an explicit scene for long recordings and selects records independently',()=>{
  const data = JSON.stringify([{object:'response',output:Array(41).fill({type:'message',status:'completed'})},
    {object:'response',output:[{type:'web_search_call',status:'completed'}]}]);
  assert.match(cli(['--replay','--list'],data).stdout,/\(41\)/);
  assert.match(cli(['--replay'],data,1).stderr,/--scene/);
  const last = cli(['--replay','--scene','2','--format','mermaid'],data);
  assert.equal(parse(last.stdout).trips.length,1);
  const selected = cli(['--replay','--record','2','--json'],data);
  assert.equal(JSON.parse(selected.stdout).events[0].to,'Web');
  cli(['--replay','--record','0'],data,1);
  cli(['--replay','--check'],data,1);
  cli(['--replay','--code'],data,1);
});

test('CLI --code resolves this project across modules with source lines, without fabricated runtimes',()=>{
  const args = ['--code','./src','--entry','render'];
  const result = cli([...args,'--json']);
  const trace = JSON.parse(result.stdout);
  assert.equal(trace.static,true);
  assert.ok(trace.events.some(e=>e.path==='index.js' && e.to==='parse' && e.line>0));
  assert.ok(trace.events.some(e=>e.path==='parse.js' && e.line>0));
  assert.ok(trace.events.every(e=>e.duration==null));
  assert.equal(replay(trace.events).plan.timed,false);
  assert.match(report(trace),/Possible calls only/);
  cli(['--code','./src','--entry','missingFunctionName'], '',1);
});

test('adjacent fractional milliseconds agree and point errors get a persistent marker',()=>{
  const data=[event(0.1,0.2),event(0.3,0.5),{...event(0.8,0),status:'error'}];
  assert.equal(summarize(data).peak,1);
  const {svg,plan}=replay(data);
  assert.equal(plan.ranges[0].end,plan.ranges[1].begin);
  assert.match(svg, /Error at step 3/);
});

test('replay page, local assets and linked modules use a complete release',()=>{
  const read=path=>readFileSync(new URL(path,root),'utf8');
  const html=read('replay.html'), js=read('viewer.js');
  const version=JSON.parse(read('package.json')).version;
  const ids=Array.from(html.matchAll(/ id="([^"]+)"/g),m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const [,id] of js.matchAll(/\$\('([^']+)'\)/g))
    assert.ok(ids.includes(id)||id==='pausedCaption',id);
  for(const item of ['replay.css','viewer.js']) assert.ok(html.includes(item+'?v='+version));
  for(const file of ['viewer.js','src/replay.js']){
    for(const [,ref] of read(file).matchAll(/from '(\.[^']+)'/g)){
      const url=new URL(ref,new URL(file,root));
      assert.equal(url.searchParams.get('v'),version);
      assert.ok(read(url));
    }
  }
  const [checkout]=recordings(sample('checkout.json'));
  assert.equal(replay(checkout.events,{theme:'midnight',duration:12}).svg,sample('checkout.svg'));
});
