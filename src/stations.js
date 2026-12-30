import { ink, at, use } from './art.js?v=1.1.2';

const colors = ['#f36143','#00a58d','#8564d4','#ffac30','#428bd2','#e46996','#45999b','#ee7d41'];

function kindOf(stop) {
  const name = (stop.id + ' ' + stop.name).toLowerCase();
  if (/agent|bot|assistant|智能体|助手/.test(name)) return 'robot';
  if (/database|db\b|sql|mongo|storage|vector|数据库/.test(name)) return 'db';
  if (/model|llm|openai|claude|模型/.test(name)) return 'model';
  if (/cache|redis|缓存/.test(name)) return 'cache';
  if (/api|server|gateway|proxy|router|网关/.test(name)) return 'tower';
  if (/test|queue|worker|kafka|runner|shell|厨房|仓库/.test(name)) return 'factory';
  if (/git|editor|code|web|browser|client|dev|终端/.test(name)) return 'terminal';
  return 'house';
}

function clock(y) {
  return `<circle cy="${y}" r="10" fill="#fff9e5"/><path d="M0 ${y-6}v6l4 2" fill="none" stroke-width="2.3"/>`;
}

function facade(kind, color, pane) {
  const glass = `<rect x="-39" y="-34" width="19" height="16" rx="2" fill="${pane}"/>
    <rect x="20" y="-34" width="19" height="16" rx="2" fill="${pane}"/>
    <path d="M-29-33V-18M29-33V-18M-38-26H-21M21-26H38" stroke-width="2"/>`;
  const base = `<path d="M-47-46H47V-7H-47Z" fill="#fff2d2"/>${glass}
    <path d="M-11-7V-25A11 11 0 0 1 11-25V-7Z" fill="${ink}"/>
    <path d="M-5-24h10v14H-5z" fill="${color}" stroke="none"/>`;
  const awning = `<path d="M-50-55H50L56-41H-56Z" fill="${color}"/>
    <path d="M-52-39H52" stroke-width="3.5"/>`;
  switch (kind) {
    case 'robot':
      return `${base}<path d="M0-78V-94"/><circle cy="-96" r="5" fill="#ffcb44"/>
        <rect x="-51" y="-71" width="102" height="23" rx="6" fill="${color}"/>
        <rect x="-42" y="-85" width="84" height="46" rx="12" fill="#f7fff8"/>
        <rect x="-33" y="-77" width="66" height="30" rx="9" fill="${ink}"/>
        <path d="M-15-66v8M15-66v8" stroke="#6effce" stroke-width="6"/>
        <path d="M-5-58Q0-52 5-58" stroke="#fff" fill="none" stroke-width="2.5"/>`;
    case 'db':
      return [0,-20,-40].map(y => at(0,y,`<path d="M-40-23V-14C-40-1 40-1 40-14V-23" fill="${color}"/>
        <path d="M-40-31V-18C-40-4 40-4 40-18V-31" fill="#f3faff"/>
        <ellipse cy="-31" rx="40" ry="10" fill="${color}"/>
        <path d="M-30-18l5 1M-17-16l3 .5" stroke-width="3"/>`)).join('');
    case 'model':
      return `${base}<path d="M-42-42a42 42 0 0 1 84 0" fill="${color}"/>
        <path d="M-32-59q8-13 19-15" stroke="#fdf7ff" stroke-width="4" fill="none"/>
        <path d="M0-97Q2-70 24-66Q1-63 0-42Q-3-63-23-66Q-2-70 0-97Z" fill="#ffde67"/>
        <path d="M28-94v15M20-87h16" stroke-width="4"/>
        <path d="M-48-44H48v8H-48Z" fill="#ffeacf"/>`;
    case 'cache':
      return `${base}<rect x="-42" y="-75" width="84" height="34" rx="5" fill="${color}"/>
        <path d="M-31-63H31M-31-52H31" stroke-width="5"/>
        <path d="M4-91-19-54H-4L-9-29 19-66H4L13-91Z" fill="#ffd340"/>`;
    case 'tower':
      return `<path d="M-14-44L0-97 14-44M-10-60 5-76M10-60-5-76" fill="none"/>
        <circle cy="-87" r="6" fill="#ff7750"/>
        <path d="M-14-95q-6 8 0 16M14-95q6 8 0 16M-21-101q-11 14 0 28M21-101q11 14 0 28" fill="none"/>
        ${base}${awning}${clock(-48)}`;
    case 'terminal':
      return `${base}<rect x="-47" y="-84" width="94" height="47" rx="6" fill="${color}"/>
        <rect x="-38" y="-76" width="76" height="31" rx="2" fill="${ink}"/>
        <path d="M-20-69l10 9-10 9M-2-52H16" stroke="#f7ffc6" stroke-width="4" fill="none"/>`;
    case 'factory':
      return `<path d="M21-49V-90H37L40-49Z" fill="#fff6de"/>
        <path d="M20-81H38M21-69H39" stroke="${color}" stroke-width="6"/>
        <path d="M-47-40V-56L-17-74V-56L13-74V-56L47-74V-40Z" fill="${color}"/>
        ${base}<path d="M-50-46H50" stroke-width="5"/>`;
    default:
      return `<path d="M25-52V-80H37V-52" fill="#ffebbf"/>${base}
        <path d="M-57-43-44-71H44L57-43Z" fill="${color}"/>
        <path d="M-39-65H36M-47-51H44" stroke="#fff" opacity=".45" stroke-width="2"/>
        <path d="M-24-42 0-83 24-42Z" fill="#fff5cb"/>
        <path d="M-27-43 0-85 27-43" stroke-width="5" fill="none"/>${clock(-57)}`;
  }
}

// Estimate only for label sizing. SVG textLength keeps fonts from overflowing.
export function units(s) {
  return Array.from(s, c => c.codePointAt(0)>255 ? 1.02 : /[ijl .,:!]/.test(c) ? .34 : /[WM@]/.test(c) ? .9 : .64)
    .reduce((a, b)=>a+b,0);
}
export function fit(s, n) {
  if (units(s)<=n) return s;
  let out='';
  for (const c of s) {
    if (units(out+c)>n-1) break;
    out+=c;
  }
  return out+'…';
}
export const escape = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export function textNode(s, x, y, size, fill, maxWidth, extra='') {
  const length = units(s)*size;
  const fitWidth = length > maxWidth * .89 ? ` textLength="${Math.min(maxWidth, Math.round(length))}" lengthAdjust="spacingAndGlyphs"` : '';
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}"${fitWidth} ${extra}>${escape(s)}</text>`;
}

export function station(stop, p) {
  const color = colors[stop.index];
  const label = fit(stop.name, 10.6);
  const half = Math.min(107,Math.max(48,Math.ceil(units(label)*11.5+19)));
  const plate = `<path d="M-8-112 0-103 8-112" fill="${ink}"/>
    <rect x="${-half}" y="-147" width="${half*2}" height="38" rx="11" fill="${ink}"/>
    <rect x="${5-half}" y="-143" width="6" height="30" rx="3" fill="${color}"/>
    ${textNode(label, 4,-120,23,'#fffef4',half*2-28,'text-anchor="middle"')}`;
  return at(stop.x,stop.y,`<title>${escape(stop.name)}</title>
    <ellipse cy="-5" rx="87" ry="18" fill="${p.shadow}"/>
    ${use('oak',-61,-18,.77)}${use('pine',61,-18,.95)}
    <g stroke="${ink}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
      ${facade(kindOf(stop),color,p.pane)}
      <rect x="-64" y="-11" width="128" height="13" rx="3" fill="#c59c76"/>
      <path d="M-58-8H58" stroke="#fff6e3" stroke-width="3"/>
      <path d="M69-10V-45M65-9H73"/><rect x="61" y="-56" width="16" height="25" rx="6" fill="${ink}"/>
      <circle cx="69" cy="-48" r="4.4" fill="#fc6b4d" stroke="none"/>
      <circle cx="69" cy="-38" r="3.5" fill="#41605e" stroke="none"/>
    </g>${plate}`);
}

export function signal(stop, target) {
  return at(stop.x,stop.y,`<circle cx="69" cy="-48" r="5" fill="#354a52"/><circle cx="69" cy="-38" r="5" fill="#62ff9e"/>
    <circle cx="69" cy="-38" r="11" fill="#85ffa5" opacity=".28"/>
    ${target ? '<path d="M-12-172H12L0-155Z" fill="#ffca36" stroke="#192f3b" stroke-width="3" stroke-linejoin="round"/>' : ''}`);
}

export function trainDefs() {
  return `<defs>
    <g id="engine" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round">
      <path d="M-24-11H25V-4H-24Z" fill="#425260"/>
      <circle cx="-14" cy="-4" r="5" fill="#f8ebc5"/><circle cx="14" cy="-4" r="5" fill="#f8ebc5"/>
      <path d="M-24-7V-31H9Q20-31 25-14V-7Z" fill="#ff5232"/>
      <path d="M-24-12H25V-9H-24Z" fill="#ffeab1" stroke="none"/>
      <path d="M-25-31H8" stroke-width="5" stroke-linecap="round"/>
      <path d="M7-27h6l6 10H7Z" fill="#c4eff6"/>
      <rect x="-17" y="-26" width="16" height="10" rx="1.5" fill="#ffd44f"/>
      <circle cx="24" cy="-12" r="3.5" fill="#fff9b5"/>
    </g>
    <g id="coach" stroke="${ink}" stroke-width="2.5">
      <circle cx="-14" cy="-4" r="5" fill="#f8ebc5"/><circle cx="14" cy="-4" r="5" fill="#f8ebc5"/>
      <rect x="-23" y="-31" width="46" height="24" rx="4" fill="#fff2cb"/>
      <path d="M-22-12H22" stroke="#f65537" stroke-width="5"/>
      <path d="M-21-31H21" stroke-width="4" stroke-linecap="round"/>
      <path d="M-17-25H-3V-17H-17ZM3-25H17V-17H3Z" fill="#84d4f2"/>
    </g>
  </defs>`;
}
