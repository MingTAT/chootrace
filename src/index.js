import { parse, DiagramError } from './parse.js?v=1.2.0';
import { layout } from './layout.js?v=1.2.0';
import { palettes, at, use, valley, ink } from './art.js?v=1.2.0';
import { trainDefs, station, signal, textNode, fit, escape } from './stations.js?v=1.2.0';

export { parse, DiagramError };
export { markdown, pathName, verdict } from './report.js?v=1.2.0';
export { compile, resolve, scenarios, limits } from './parse.js?v=1.2.0';
export const themes = Object.keys(palettes);
const pad = n => String(n).padStart(2, '0');
const rounded = n => +n.toFixed(5);

function rails({tracks, stops}) {
  const paths = tracks.filter(t => t.d).map(t => t.d);
  for (const s of stops) paths.push(`M${s.x-77} ${s.y}h154`);
  const d = paths.join('');
  const stroke = (width,color,extra='') => `<use xlink:href="#rail" stroke="${color}" stroke-width="${width}" ${extra}/>`;
  return `<defs><path id="rail" d="${d}"/></defs>
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    ${stroke(26,ink,'opacity=".29" transform="translate(0 5)"')}
    ${stroke(24,ink)}${stroke(19,'#a07e65')}
    ${stroke(20,'#564638','stroke-linecap="butt" stroke-dasharray="5 6"')}
    ${stroke(12,ink)}${stroke(9,'#efe5ce') }${stroke(5,ink)}
    </g>`;
}

// Sample the same cubic curves used for SVG paths. The length estimate keeps
// cars coupled on bends and positions a useful still frame for print.
function sample(trip) {
  const nodes = trip.reverse ? [...trip.track.through].reverse() : trip.track.through;
  const points = [{ x: nodes[0].x, y: nodes[0].y, distance: 0, angle: 0 }];
  let length = 0;
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i-1], b = nodes[i];
    const arm = Math.round((b.x-a.x)*.38);
    for (let j = 1; j <= 40; j++) {
      const t = j/40, u = 1-t;
      const x = a.x*u**3 + 3*(a.x+arm)*u*u*t + 3*(b.x-arm)*u*t*t + b.x*t**3;
      const y = a.y + (b.y-a.y)*t*t*(3-2*t);
      const prev = points.at(-1);
      length += Math.hypot(x-prev.x, y-prev.y);
      const angle = Math.atan((y-prev.y)/(x-prev.x))*180/Math.PI;
      points.push({ x, y, distance: length, angle });
    }
  }
  const locate = target => {
    const q = points.find(p=>p.distance>=target) || points.at(-1);
    return `translate(${Math.round(q.x)} ${Math.round(q.y)}) rotate(${Math.round(q.angle)})`;
  };
  return { length, locate, points };
}

function train(trip, timing) {
  const { a, reverse, d } = trip;
  if (!d) return at(a.x, a.y, use('engine') + use('coach',-51));
  const { length, locate } = sample(trip);
  const gap = 51;
  const flip = reverse ? 'scale(-1 1)' : 'scale(1 1)';
  function car(id, offset) {
    const body = `<g transform="${flip}">${use(id)}</g>`;
    if (!timing) return `<g transform="${locate(length*.5+25-offset)}">${body}</g>`;
    const { i, n, dur } = timing;
    const extended = `M${a.x + (reverse ? 1 : -1)*gap} ${a.y}H${a.x}` + d.slice(d.indexOf('C'));
    const start = (gap-offset)/(gap+length), end = 1-offset/(gap+length);
    const keys = timing.range ? [0,timing.range.begin+timing.span*.07,timing.range.end-timing.span*.11,1]
      .map(v=>+v.toFixed(12)).join(';') : [0, (i+.07)/n, (i+.89)/n, 1].map(rounded).join(';');
    const stops = [start, start, end, end].map(rounded).join(';');
    return `<g>${body}<animateMotion dur="${dur}s" repeatCount="indefinite" path="${extended}"
      rotate="${reverse ? 'auto-reverse' : 'auto'}" calcMode="linear" keyTimes="${keys}" keyPoints="${stops}"/></g>`;
  }
  return car('coach',gap) + car('engine',0);
}

function board(t, i, n, w, accent, timing) {
  const route = fit(t.a.name, 12) + '  →  ' + fit(t.b.name, 12);
  const left = Math.round(w*.47), body = w-left-30;
  const caption = t.text || (t.a===t.b ? 'Local work' : t.reply ? 'Reply' : 'Request');
  const progress = (w-64)/n;
  const times = [0], widths = [0];
  if (i > 0) { times.push(i/n); widths.push(0); }
  times.push((i+1)/n); widths.push(progress);
  if (i+1 < n) { times.push(1); widths.push(progress); }
  const animate = timing ? `<animate attributeName="width" values="${widths.map(rounded).join(';')}"
    keyTimes="${times.map(rounded).join(';')}" dur="${timing.dur}s" repeatCount="indefinite"/>` : '';
  return at(0,560,`<rect width="${w}" height="105" fill="${ink}"/>
    <rect x="32" y="24" width="116" height="46" rx="10" fill="${accent}"/>
    ${textNode(pad(i+1)+' / '+pad(n),90,55,23,ink,100,'text-anchor="middle" font-family="monospace"')}
    ${textNode(route,174,56,28,'#fffbe9',left-205)}
    <path d="M${left-22} 26V68" stroke="#50707c" stroke-width="2"/>
    ${textNode(fit(caption,body/26),left,56,26,accent,body)}
    <rect x="32" y="87" width="${w-64}" height="5" rx="2" fill="#42606a"/>
    <rect x="32" y="87" width="${rounded(progress*i)}" height="5" rx="2" fill="${accent}"/>
    <rect x="${rounded(32+progress*i)}" y="87" width="${rounded(progress)}" height="5" rx="2" fill="${accent}">${animate}</rect>`);
}

function frame(map, i, timing) {
  const t = map.trips[i], n = map.trips.length;
  const accent = t.reply ? '#7ce6c9' : '#ffce4e';
  let body = (t.d ? `<path d="${t.d}" stroke="${accent}" stroke-width="5" stroke-linecap="round" fill="none"/>` : '');
  body += signal(t.b, true) + (t.a===t.b ? '' : signal(t.a,false));
  body += train(t, timing) + board(t,i,n,map.width,accent,timing);
  if (!timing) return body;
  const times = [0], values = [i===0?'inline':'none'];
  if (i>0) { times.push(i/n); values.push('inline'); }
  if (i+1<n) { times.push((i+1)/n); values.push('none'); }
  return `<g display="none"><animate attributeName="display" calcMode="discrete" dur="${timing.dur}s"
    repeatCount="indefinite" keyTimes="${times.map(rounded).join(';')}" values="${values.join(';')}"/>${body}</g>`;
}

export function render(source, { theme='alpine', seconds=2.6, still=false, step=0, choices } = {}) {
  if (!themes.includes(theme)) throw new Error('Choose alpine, sakura or midnight.');
  if (!Number.isFinite(seconds) || seconds < .5 || seconds > 20)
    throw new Error('Seconds per step must be between 0.5 and 20.');
  const map = layout(parse(source, { choices }));
  const { width, trips, stops } = map;
  if (!trips.length) throw new DiagramError(0, 'This path sends no messages. Choose another path to export an image.');
  if (!Number.isInteger(step) || step < 0 || step >= trips.length) throw new Error('Step is outside this diagram.');
  const p = palettes[theme], n = trips.length, dur = rounded(seconds*n);
  const description = trips.map((t,i)=>`${i+1}. ${t.a.name} → ${t.b.name}  ${t.text}`).join('\n');
  const scene = scenery(map,p);
  const poster = frame(map,step,null);
  const layers = still ? poster : `<style>@media (prefers-reduced-motion:reduce){.ct-play{display:none!important}.ct-print{display:inline!important}}</style>
    <g class="ct-print"><set attributeName="display" to="none" begin="0s" dur="indefinite"/>${poster}</g>
    <g class="ct-play">${trips.map((_,i)=>frame(map,i,{i,n,dur})).join('')}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="665" viewBox="0 0 ${width} 665" role="img" font-family="system-ui, sans-serif" font-weight="700">
    <title>${escape(stops.map(s=>s.name).join(' · '))}</title>
    <desc>${escape(description)}</desc>
    ${scene}${layers}
  </svg>\n`;
}

function scenery(map,p) {
  const {width,stops}=map;
  const positions = map.tracks.filter(t=>t.d).map(track=>sample({ track }).points).flat();
  const nearRail = (x,y) => positions.some(q=>Math.abs(q.x-x)<24 && q.y<=y+16 && q.y>y-51);
  return valley(width,p,stops,nearRail) + trainDefs() + stops.map(s=>station(s,p)).join('') + rails(map);
}

// Recorded intervals are normalized to a shared clock. Each train has its
// own visibility interval, so simultaneous calls run on the same landscape.
function during(begin,end,dur,body) {
  const keys=[0], states=[begin===0?'inline':'none'];
  if(begin>0){ keys.push(begin); states.push('inline'); }
  if(end<1){ keys.push(end); states.push('none'); }
  return `<g display="none"><animate attributeName="display" calcMode="discrete" dur="${dur}s" repeatCount="indefinite"
    keyTimes="${keys.join(';')}" values="${states.join(';')}"/>${body}</g>`;
}

export function renderTimeline(source, ranges, {theme='alpine',duration=12}={}) {
  if(!themes.includes(theme) || !Number.isFinite(duration) || duration<1 || duration>600)
    throw new Error('Invalid playback theme or duration.');
  const map=layout(parse(source)), {width,trips}=map;
  if(!Array.isArray(ranges) || !trips.length || ranges.length!==trips.length || trips.length>40 ||
    !ranges.every(r=>r && Number.isFinite(r.begin) && Number.isFinite(r.end) && r.begin>=0 && r.end<=1 && r.end-r.begin>.0000009))
    throw new Error('Invalid playback intervals.');
  const dur = rounded(duration);
  const inkFor = i=>ranges[i].error?'#ff795e':'#ffda56';
  const fleet=trips.map((t,i)=>{
    const range=ranges[i], {begin,end,error}=range;
    const line=t.d?`<path d="${t.d}" stroke="${inkFor(i)}" stroke-width="6" fill="none" stroke-linecap="round"/>`:'';
    const alert=error ? at(t.b.x,t.b.y-173,`<circle r="19" fill="#ea4932" stroke="${ink}" stroke-width="3"/><path d="M-7-7L7 7M-7 7L7-7" stroke="white" stroke-width="5" stroke-linecap="round"/>`):signal(t.b,true);
    return during(begin,end,dur,line+alert+train(t,{range,span:end-begin,dur}));
  }).join('');
  const cuts=[...new Set([0,1,...ranges.flatMap(r=>[r.begin,r.end])])].sort((a,b)=>a-b);
  const labels=cuts.slice(0,-1).map((start,j)=>{
    const active=ranges.map((r,i)=>({i,...r})).filter(r=>r.begin<=start && r.end>start)
      .sort((a,b)=>Number(!!b.error)-Number(!!a.error)||b.begin-a.begin||b.i-a.i);
    const id=active[0]?.i, t=trips[id], color=t?inkFor(id):'#dde7ed';
    const title=t ? fit(t.a.name,10)+' → '+fit(t.b.name,10) : 'Waiting';
    const other=active.length>1 ? ' +'+(active.length-1) : '';
    const label=t ? pad(id+1)+other : '···';
    const cut=Math.round(width*.45);
    const body=at(0,560,`<rect x="30" y="22" width="111" height="47" rx="11" fill="${color}"/>
      ${textNode(label,85,54,23,ink,98,'text-anchor="middle"')}
      ${textNode(title,163,55,26,'#fffdf0',cut-186)}
      <path d="M${cut} 24v42" stroke="#597781" stroke-width="2"/>
      ${textNode(fit(t?.text||'',(width-cut-55)/25),cut+22,55,25,color,width-cut-53)}`);
    return during(start,cuts[j+1],dur,body);
  }).join('');
  const desc=trips.map((t,i)=>(i+1)+'. '+t.a.name+' → '+t.b.name+' · '+t.text).join('\n');
  // Keep failures visible even when their measured duration is shorter
  // than a video frame. Each marker denotes the start of a failed event.
  const markers=ranges.map((r,i)=>r.error ? at(30+Math.round((width-60)*r.begin),647,
    `<title>Error at step ${i+1}</title><circle r="10" fill="#ea4932" stroke="${ink}" stroke-width="2"/>
     <path d="M-3-3L3 3M-3 3L3-3" stroke="white" stroke-width="2.4" stroke-linecap="round"/>`) : '').join('');
  const poster=frame(map,Math.max(0,ranges.findIndex(r=>r.error)),null);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="665" viewBox="0 0 ${width} 665" role="img" font-family="system-ui,sans-serif" font-weight="700">
    <title>ChooTrace · ${escape(map.stops.map(s=>s.name).join(' · '))}</title>
    <desc>${escape(desc)}</desc>
    ${scenery(map,palettes[theme])}
    <style>@media (prefers-reduced-motion:reduce){.ct-play{display:none!important}.ct-print{display:inline!important}}</style>
    <g class="ct-print"><set attributeName="display" to="none" begin="0s" dur="indefinite"/>${poster}</g>
    <g class="ct-play">${fleet}<rect y="560" width="${width}" height="105" fill="${ink}"/>${labels}
      <rect x="30" y="645" width="${width-60}" height="5" fill="#46616b"/>
      <rect x="30" y="645" width="0" height="5" fill="#8be4c5"><animate attributeName="width" from="0" to="${width-60}" dur="${dur}s" repeatCount="indefinite"/></rect>
      ${markers}
    </g>
  </svg>\n`;
}
