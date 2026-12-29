import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { parse, DiagramError, render, themes } from '../src/index.js';
import { layout } from '../src/layout.js';
import { examples } from '../examples.js';

const simple = 'Client->>API: Hello\nAPI-->>Client: Hi';
const cli = new URL('../cli.js',import.meta.url).pathname;

test('round trips use a single track in opposite directions', () => {
  const {tracks, trips} = layout(parse(simple));
  assert.equal(tracks.length,1);
  assert.equal(trips[0].reverse, !trips[1].reverse);
  assert.equal(trips[0].a,trips[1].b);
  assert.equal(trips[1].reply,true);
  assert.ok(trips[1].d.endsWith(trips[0].a.x+' '+trips[0].a.y));
});

test('fences, comments, aliases, activations and line numbers', () => {
  const data = parse('```mermaid\r\nsequenceDiagram\n%% A\nautonumber\nactor C as 读者\nC->>+Bot: time: now\nBot-->>-C: hello\n```');
  assert.equal(data.stops[0].name,'读者');
  assert.equal(data.trips[0].text,'time: now');
  assert.equal(data.trips[1].line,7);
  assert.equal(data.trips[1].to,'C');
});

test('one flowchart line may describe several trips', () => {
  const {stops,trips} = parse('graph TD\n A[Client] -->|GET| B(Server) -.-> DB{Store};');
  assert.deepEqual(stops.map(s=>s.name),['Client','Server','Store']);
  assert.deepEqual(trips.map(t=>t.text),['GET','']);
  assert.equal(trips[1].reply,true);
});

test('a self-message stays on the platform', () => {
  const svg = render('Job->>Job: retry');
  assert.match(svg,/Local|retry/);
  assert.doesNotMatch(svg,/NaN|undefined|animateMotion/);
});

test('untrusted labels cannot inject markup, styles or references', () => {
  const source = 'participant A as </text><script>alert(1)</script>\nA->>B: & " </desc><image href="https://example.com"/>\nB-->>A: ok';
  const svg = render(source);
  assert.doesNotMatch(svg, /<(?:script|image|foreignObject)\b|\shref="http/i);
  assert.match(svg,/&lt;script&gt;/);
  assert.match(svg,/&amp; &quot;/);
  assert.throws(()=>render(simple,{theme:'<iframe>'}));
  assert.throws(()=>render('X->>Y: \u0001'));
});

test('reject ambiguous branches, extra blocks and malformed arrows at the right line', () => {
  assert.throws(()=>parse('sequenceDiagram\nA->>B: read\nalt hit\nB-->>A: data'), e=>e instanceof DiagramError && e.line===3);
  assert.throws(()=>parse('```mermaid\nA->>B\n```\nA->>B'));
  assert.throws(()=>parse('flowchart LR\nA-->B-->'));
  assert.throws(()=>parse('sequenceDiagram'));
  assert.throws(()=>parse('flowchart TD\nA-->|broken B'));
});

test('limits on number of stations, messages, input, time and frame', () => {
  assert.throws(()=>parse('graph LR\nA-->B-->C-->D-->E-->F-->G-->H-->I'),/8 stations/);
  assert.throws(()=>parse('A->>B\n'.repeat(41)),/40 messages/);
  assert.throws(()=>parse(' '.repeat(16385)));
  for (const seconds of [NaN,0,-1,Infinity,21,'1']) assert.throws(()=>render(simple,{seconds}));
  for (const step of [2,-1,.1]) assert.throws(()=>render(simple,{step}));
});

test('static posters show the selected step without animation tags', () => {
  const svg = render(simple, {still:true, step:1});
  assert.doesNotMatch(svg, /<animate|<set\b/);
  assert.match(svg,/>02 \/ 02</);
  assert.match(svg,/>Hi</);
  assert.doesNotMatch(svg,/>Hello</);
});

test('SVG timing cycles are complete and monotonic for 1–40 steps', () => {
  for (const n of [1,2,3,7,19,40]) {
    const svg = render('A->>B: test\n'.repeat(n));
    assert.equal((svg.match(/<animateMotion/g)||[]).length,2*n);
    assert.match(svg,/prefers-reduced-motion/);
    for (const [,attr] of svg.matchAll(/<animate(?:Motion)? ([^>]+)/g)) {
      const times = attr.match(/keyTimes="([^"]+)"/)[1].split(';').map(Number);
      const values = attr.match(/(?:values|keyPoints)="([^"]+)"/)[1].split(';');
      assert.equal(times.length,values.length);
      assert.equal(times[0],0);
      assert.ok(times.every((t,i)=>t<=1 && (!i || t>times[i-1])));
      if (!attr.includes('discrete')) assert.equal(times.at(-1),1);
    }
  }
});

test('CLI reads stdin and agrees byte-for-byte with the renderer', () => {
  const svg = execFileSync(process.execPath,[cli,'--theme','midnight','--still','2'],{input:simple,encoding:'utf8'});
  assert.equal(svg,render(simple,{theme:'midnight',still:true,step:1}));
  const result = spawnSync(process.execPath,[cli],{input:'bad input',encoding:'utf8'});
  assert.equal(result.status,1);
  assert.match(result.stderr,/Line 1/);
  assert.equal(result.stdout,'');
});

for (const [name,{source,theme}] of Object.entries(examples)) {
  test('reproducible example: '+name, () => {
    const load = ext=>readFileSync(new URL('../examples/'+name+'.'+ext,import.meta.url),'utf8');
    assert.equal(source,load('mmd'));
    for (const mode of themes) {
      const svg = render(source,{theme:mode});
      assert.doesNotMatch(svg,/undefined|NaN|Infinity|<script|<foreignObject/);
      if (mode === theme && ['agent','cache','deploy'].includes(name))
        assert.equal(svg,load('svg'));
    }
  });
}

test('page controls, icons and embedded SVG have unique IDs', () => {
  const html = readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const page = html + render(examples.agent.source);
  const ids = Array.from(page.matchAll(/\bid="([^"]+)"/g), m => m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for (const [,id] of page.matchAll(/<use (?:xlink:)?href="#([^"]+)"/g))
    assert.ok(ids.includes(id),'missing icon or drawing: '+id);
  const script = readFileSync(new URL('../app.js',import.meta.url),'utf8');
  for (const [,id] of script.matchAll(/\$\('([^']+)'\)/g))
    assert.ok(ids.includes(id),'missing control: '+id);
});
