// Original vector scenery. The network geometry and train live in separate layers.
export const palettes = {
  alpine: {
    sky: '#80d4f2', haze: '#fff7df', sun: '#fff5bb', cloud: '#fffdf0',
    far: '#7eb9ca', peak: '#669eb9', shade: '#507d9a', snow: '#fffdf1',
    hill: '#78b99d', wood: '#418878', grass: '#a9d887', light: '#c9e998',
    lawn: '#8bc879', shadow: '#68aa70', water: '#55c5d2', deep: '#369eb5',
    shore: '#fff0bf', pine: '#338366', needle: '#60ae69', leaves: '#88bf49',
    blossom: '#d4e967', flower: '#fff8da', pane: '#a4dfee', star: '#fff'
  },
  sakura: {
    sky: '#ffb5b0', haze: '#fff1d3', sun: '#fff5cd', cloud: '#ffe8d9',
    far: '#d698a1', peak: '#ba829d', shade: '#956e91', snow: '#ffeada',
    hill: '#b49099', wood: '#986c7f', grass: '#f2cf90', light: '#ffe2aa',
    lawn: '#dfb985', shadow: '#ca9383', water: '#8cc1d0', deep: '#6d9caf',
    shore: '#ffedc1', pine: '#965775', needle: '#e57f99', leaves: '#f096ae',
    blossom: '#ffd0d8', flower: '#fff5ec', pane: '#ffe4b5', star: '#fff'
  },
  midnight: {
    sky: '#122142', haze: '#765c99', sun: '#fff2c7', cloud: '#605c8d',
    far: '#504e84', peak: '#373f71', shade: '#262e57', snow: '#acadd9',
    hill: '#375b71', wood: '#213957', grass: '#336578', light: '#41768a',
    lawn: '#2a536b', shadow: '#1c3e56', water: '#377fb0', deep: '#245281',
    shore: '#77a8c2', pine: '#173f4e', needle: '#317062', leaves: '#2c776b',
    blossom: '#60b09a', flower: '#ffe183', pane: '#ffdf7a', star: '#ffeaba'
  }
};

export const ink = '#192f3b';
export const at = (x, y, content, scale = 1) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${content}</g>`;
export const use = (id, x = 0, y = 0, scale = 1) =>
  `<use xlink:href="#${id}" transform="translate(${x} ${y}) scale(${scale})"/>`;

function scenery(p) {
  return `<defs>
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="${p.sky}"/><stop offset="1" stop-color="${p.haze}"/>
    </linearGradient>
    <g id="cloud" fill="${p.cloud}">
      <path d="M0 0Q-4-9 17-10Q25-26 42-20C60-51 94-41 101-17Q119-23 129-9Q153-9 148 0Z"/>
      <path d="M96 6h68q8 0 0 4H96q-8 0 0-4M-21-6H-6v4h-15z"/>
    </g>
    <g id="peak">
      <path fill="${p.peak}" d="M-175 0-86-68-71-64-10-135Q0-145 10-135L66-74 81-79 183 0Z"/>
      <path fill="${p.shade}" d="M0-140 66-74 81-79 183 0 85 0 26-65 46-24-7-97Z"/>
      <path fill="${p.snow}" d="M-52-86-9-135Q0-145 10-135L54-87 24-101 17-90-3-113-18-90-23-102Z"/>
    </g>
    <g id="pine" stroke="${ink}" stroke-linejoin="round" stroke-width="2.1">
      <ellipse cy="1" rx="20" ry="5" fill="${p.shadow}" stroke="none"/>
      <path d="M-3-22H3V0H-3Z" fill="#a27150"/>
      <path d="M0-59-14-34H-9L-19-17H-13L-22-7H22L13-17H19L9-34H14Z" fill="${p.pine}"/>
      <path d="M0-56-12-35H-6L-16-18H-10L-18-9H0L-5-21H1L-4-36H1Z" stroke="none" fill="${p.needle}"/>
    </g>
    <g id="oak">
      <ellipse rx="24" ry="6" fill="${p.shadow}"/>
      <path d="M-3-27H3V0H-3Z" stroke="${ink}" stroke-width="2" fill="#ad7450"/>
      <path d="M-4-11Q-29-11-22-31Q-26-46-11-47Q-2-65 14-50Q29-47 21-33Q31-17 13-13Z" stroke="${ink}" stroke-width="2.3" fill="${p.leaves}"/>
      <path d="M-19-30Q-24-45-10-45Q1-62 11-49Q19-45 12-39Q5-35 3-30Q-5-22-8-32Q-15-23-19-30" fill="${p.blossom}"/>
      <path d="M0-12V-26M0-16 10-26M0-20-8-26" stroke="${ink}" stroke-width="2" fill="none"/>
    </g>
    <g id="tuft" stroke="${p.shadow}" stroke-width="3" stroke-linecap="round">
      <path d="M-5 0-8-4M0-2 1-8M5 0 8-3"/>
    </g>
    <g id="flowers"><use xlink:href="#tuft"/><circle cx="1" cy="-8" r="3.3" fill="${p.flower}"/><circle cx="-8" cy="-4" r="2.5" fill="#ff8056"/></g>
    <path id="ripple" d="M-24 0H5M14 0H18M-8 6H32" fill="none" stroke="${p.cloud}" stroke-width="3.5" stroke-linecap="round" opacity=".77"/>
    <path id="bird" d="M0 0q8-1 12 6q3-7 12-7" stroke="${ink}" stroke-width="2.6" fill="none" stroke-linecap="round"/>
    <path id="star" d="M0-6 1-1 5 0 1 1 0 6-1 1-5 0-1-1Z" fill="${p.star}"/>
  </defs>`;
}

// Repeatable details keep generated SVGs stable in source control.
function random(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function valley(width, p, stops, nearRail) {
  const night = p === palettes.midnight;
  const rand = random(904);
  const count = (n, fn) => Array.from({length:n}, (_, i) => fn(i)).join('');
  const x = u => Math.round(width * u);
  const river = 'M-71 125C-74 180 62 194 22 244S-111 305-49 372S101 445-18 565L-64 611';
  // The river crosses the railway in a gap between stations.
  const left = [...stops].sort((a,b) => a.x-b.x);
  const middle = Math.max(0, Math.floor(stops.length / 2) - 1);
  const riverX = stops.length === 1 ? 355 : (left[middle].x + left[middle+1].x) / 2;
  const hill = (y, color, spread) => {
    let d = 'M0 '+ y;
    for (let j=0; j<=width; j+=160) d += 'q80 -' + Math.round(spread*(.35+rand())) + ' 160 0';
    return `<path d="${d}V225H0Z" fill="${color}"/>`;
  };
  const sky = `<rect width="${width}" height="214" fill="url(#sky)"/>
    <circle cx="${x(.76)}" cy="75" r="60" fill="${p.sun}" opacity=".18"/>
    <circle cx="${x(.76)}" cy="75" r="40" fill="${p.sun}"/>
${night ? count(46, i=>use('star',x(rand()),Math.round(rand()*140),i%3 ? .48 : .98)) : ''}
    ${use('cloud',x(.05),78,1.1)}${use('cloud',x(.38),53,.76)}${use('cloud',x(.81),97,1.27)}
    ${hill(165,p.far,80)}
    ${count(Math.ceil(width/195)+1,i=>use('peak',i*195+22,187,[.86,1.09,.69,.92,.5,.81,1.18][i%7]))}
    ${use('cloud',x(.17),122,.6)}${use('cloud',x(.51),114,.94)}
${night ? '' : use('bird', x(.28), 56) + use('bird',x(.31),40,.8) + use('bird', x(.32),71,.65)}
    ${hill(176,p.hill,49)}${hill(186,p.wood,27)}
    <rect y="188" width="${width}" height="380" fill="${p.grass}"/>
    <path d="M0 196Q${x(.18)} 164 ${x(.4)} 192T${width} 188V237Q${x(.74)} 207 ${x(.37)} 232T0 240Z" fill="${p.light}"/>
    <path d="M0 305Q${x(.16)} 409 ${x(.46)} 316T${width} 355V397Q${x(.78)} 307 ${x(.52)} 415T0 349Z" fill="${p.lawn}"/>
    <path d="M0 508Q${x(.21)} 440 ${x(.4)} 499T${width} 441V567H0Z" fill="${p.light}"/>`;
  const fields = count(76, i => {
    const xx = x(rand()), yy = 205 + Math.round(rand()*351);
    return i%3 ? use(i%5?'tuft':'flowers', xx, yy, [.65,.8,1][i%3]) :
      `<ellipse cx="${xx}" cy="${yy}" rx="${Math.round(12+rand()*44)}" ry="4" fill="${p.lawn}"/>`;
  });
  const water = at(riverX, 0, `<path d="${river}" fill="none" stroke="${p.shore}" stroke-width="92"/>
    <path d="${river}" fill="none" stroke="${p.deep}" stroke-width="76"/>
    <path d="${river}" fill="none" stroke="${p.water}" stroke-width="65"/>
    ${use('ripple',18,211,.6)}${use('ripple',7,251,.7)}${use('ripple',-61,317,.7)}
    ${use('ripple',-46,370,.9)}${use('ripple',37,459,.7)}${use('ripple',15,523,.95)}`);
  const woods = count(Math.floor(width/23),i => {
    const xx=i*23, yy=191+Math.round(rand()*11);
    return Math.abs(xx-riverX)<61?'':use(i%5?'pine':'oak',xx,yy,[.32,.45,.27,.51][i%4]);
  });
  const trees = [];
  for (let i=0;i<65;i++) {
    const xx=x(rand()), yy=Math.round(234+rand()*309);
    if (Math.abs(xx-riverX)<106 || nearRail(xx, yy) || stops.some(s=>Math.abs(s.x-xx)<104 && Math.abs(s.y-yy)<145)) continue;
    trees.push([xx,yy, i%4===0?'oak':'pine', +(.52+rand()*.6).toFixed(2)]);
  }
  trees.sort((a,b)=>a[1]-b[1]);
  const forest = trees.map(([x,y,id,size])=>use(id,x,y,size)).join('');
  const foreground = count(16, i=>{
    const xx= [8,43,90,150,width-130,width-92,width-65,width-17][i%8];
    return use(i%3?'pine':'oak',xx+(i>7?14:0),i<8?556:585,[1.45,1,.72,.68,.9,1.36,1,1.65][i%8]);
  });
  return scenery(p) + sky + fields + `<g clip-path="url(#meadow)"><defs><clipPath id="meadow"><rect y="188" width="${width}" height="372"/></clipPath></defs>${water}</g>` + woods + forest + foreground;
}
