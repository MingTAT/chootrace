import { parse, DiagramError } from './parse.js?v=1.1.1';
import { layout } from './layout.js?v=1.1.1';
import { palettes, at, use, valley, ink } from './art.js?v=1.1.1';
import { trainDefs, station, signal, textNode, fit, escape } from './stations.js?v=1.1.1';

export { parse, DiagramError };
export { markdown, pathName, verdict } from './report.js?v=1.1.1';
export { compile, resolve, scenarios, limits } from './parse.js?v=1.1.1';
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
    const keys = [0, (i+.07)/n, (i+.89)/n, 1].map(rounded).join(';');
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
  const positions = map.tracks.filter(t=>t.d).map(track=>sample({ track }).points).flat();
  const nearRail = (x,y) => positions.some(q=>Math.abs(q.x-x)<24 && q.y<=y+16 && q.y>y-51);
  const scene = valley(width,p,stops,nearRail) + trainDefs() + stops.map(s=>station(s,p)).join('') + rails(map);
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
