import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { examples } from '../examples.js';
import { compile, resolve, parse, render, scenarios, verdict, markdown } from '../src/index.js';
import { layout } from '../src/layout.js';
import { readChoices } from '../src/report.js';

const retry = examples.retry.source, approval = examples.approval.source;
const nested = `sequenceDiagram
  %% expect A->>C <= 1
  A->>B: ask
  alt hit
    B-->>A: cached
  else miss
    opt fetch
      A->>C: fetch
    end
    B-->>A: done
  end`;

test('the kitchen receives a second order at the correct source line in both languages', () => {
  for (const key of ['retry','retry-zh']) {
    const { source } = examples[key];
    const [failed, fixed] = scenarios(compile(source));
    assert.deepEqual(failed.choices,[1,0]);
    assert.equal(failed.checks[0].excess,8);
    assert.equal(failed.trips[8].line,13);
    assert.equal(failed.checks[0].actual,2);
    assert.equal(verdict(failed),'fail');
    assert.equal(fixed.checks[0].actual,1);
    assert.equal(verdict(fixed),'pass');
    assert.deepEqual(layout(failed).stops,layout(fixed).stops);
  }
});

test('zero retries removes the decision, extra retries only multiply the selected branch', () => {
  const model = compile(retry);
  assert.equal(scenarios(model,[0]).length,1);
  assert.equal(resolve(model,[0]).controls[1].active,false);
  for (let i=0;i<=10;i++) {
    assert.equal(resolve(model,[i,0]).checks[0].actual,1+i);
    assert.equal(resolve(model,[i,1]).checks[0].actual,1);
  }
});

test('inactive branch combinations do not duplicate paths, independent of initial selection',()=>{
  const runs = scenarios(compile(nested), [1,0]);
  assert.deepEqual(runs.map(r=>r.trips.length),[2,2,3]);
  assert.deepEqual(runs.map(r=>r.checks[0].actual),[0,0,1]);
  assert.deepEqual(runs[0].controls.map(c=>c.active),[true,false]);
  assert.deepEqual(parse(nested,{choices:[1,1]}).trips.map(t=>t.line),[3,8,10]);
});

test('a branch enables a whole-path rule, including calls after the block',()=>{
  for (const key of ['approval','approval-zh']) {
    const runs=scenarios(compile(examples[key].source));
    assert.deepEqual(runs.map(r=>r.checks.map(c=>c.actual)),[[1],[0]]);
    assert.ok(runs.every(r=>verdict(r)==='pass'));
  }
  const changed = approval + '  Agent->>Mail: Send anyway';
  const [yes,no] = scenarios(compile(changed));
  assert.equal(verdict(yes),'fail');
  assert.equal(verdict(no),'fail');
  assert.equal(no.checks[0].excess,no.trips.length-1);
});

test('three-way decisions, optional else and nested repeats',()=>{
  const s = 'alt a\nA->>B: a\nelse b\nA->>B: b\nelse c\nA->>B: c\nend';
  assert.equal(scenarios(compile(s)).length,3);
  assert.equal(parse(s,{choices:[2]}).trips[0].text,'c');
  const loop = parse('loop A\nloop B\n'+s+'\nend\nend',{choices:[2,3,1]});
  assert.deepEqual(loop.trips.map(t=>t.text),Array(6).fill('b'));
  const opt = 'alt send\nA->>B: call\nend';
  assert.equal(parse(opt,{choices:[1]}).trips.length,0);
  assert.throws(()=>render(opt,{choices:[1]}),/no messages/);
});

test('solid and dashed arrows use separate counts, including zero and missing cases',()=>{
  const s = '%% expect A->>B >= 2\n%% expect A-->>B == 1\nA->>B: ok\nA-->>B: received';
  assert.deepEqual(parse(s).checks.map(r=>[r.actual,r.pass,r.excess]),[[1,false,null],[1,true,null]]);
  assert.equal(verdict(parse('A->>B')),'unchecked');
  assert.throws(()=>parse('%% expect A-->B == 1\nflowchart LR\nA-->B'),/expect/);
});

test('flowcharts, aliases, fenced input and comments remain supported',()=>{
  const f = '\x60\x60\x60mermaid\nflowchart LR\n%% expect A->>B == 1\nA[Browser] --> B(API)\n\x60\x60\x60';
  assert.equal(verdict(parse(f)),'pass');
  assert.equal(verdict(parse('participant A as Browser\n%% expect A->>B == 1\nA->>B')),'pass');
  assert.equal(parse('%% expected test\nA->>B').checks.length,0);
});

test('invalid structures and missing IDs produce line errors',()=>{
  for (const [bad,line] of [['A->>B\nend',2],['opt foo\nA->>B\nelse\nend',3],
    ['alt yellow\nA->>B',1],['A->>B\n%% expect C->>B == 0',2],['%% expect A->>B = 1\nA->>B',1],
    ['alt yes\nelse no\nA->>B\nend',2],['par hello\nA->>B\nend',1]]) {
    assert.throws(()=>compile(bad),e=>e.line===line);
  }
  for (const choices of [[11],[1,2],[-1],[.5],['1'],[0,0,1]]) assert.throws(()=>parse(retry,{choices}));
  for (const invalid of ['0,-1','0,','1,,2','0.1','1e2']) assert.throws(()=>readChoices(invalid));
});

test('bounded enumeration and expansion never return a partial success',()=>{
  const optional='opt call\nA->>B\nend\n';
  assert.equal(scenarios(compile(optional.repeat(6))).length,64);
  assert.throws(()=>scenarios(compile(optional.repeat(7))),/64 paths/);
  const repeated='loop outer\nloop inner\nA->>B\nB->>C\nend\nend';
  assert.throws(()=>parse(repeated,{choices:[10,10]}),/120 steps/);
  assert.equal(parse(repeated,{choices:[10,6]}).trips.length,120);
  assert.throws(()=>compile(optional.repeat(25)),/24 decision/);
});

test('selected SVG omits the other message text, escapes labels and matches the gallery',()=>{
  const svg=render(retry,{choices:[4,1]});
  assert.doesNotMatch(svg,/Cook again|Insert again/);
  assert.match(svg,/Get or create A/);
  assert.equal(render(retry,{theme:'sakura',seconds:1.4}),readFileSync(new URL('../examples/retry.svg',import.meta.url),'utf8'));
  assert.equal(render(retry,{choices:[1,0],still:true,step:8}).includes('Cook again'),true);
  const report = markdown(scenarios(compile('alt <b>|@me\nA->>B\nend')));
  assert.doesNotMatch(report,/<b>|@me/);
  assert.match(markdown(scenarios(compile(retry))),/step 9 \(line 13\)/);
});

test('CLI gives CI a nonzero status for unchecked or failing runs, selected exports match JS',()=>{
  const cli = (input,...args) => spawnSync(process.execPath,[new URL('../cli.js',import.meta.url).pathname,...args],{input,encoding:'utf8'});
  const result = cli(retry,'--all');
  assert.equal(result.status,1);
  assert.match(result.stdout,/FAIL/);
  assert.match(result.stdout,/PASS/);
  assert.equal(cli('A->>B','--check').status,1);
  assert.equal(cli(approval,'--all').status,0);
  const passed=cli(retry,'--choices','3,1','--check','--json');
  assert.equal(passed.status,0);
  assert.equal(JSON.parse(passed.stdout)[0].checks[0].actual,1);
  assert.equal(cli(retry,'--choices','1,1').stdout,render(retry,{choices:[1,1]}));
  assert.equal(cli(retry,'--choices','e').stdout,'');
});

test('workspace controls refer to real HTML elements',()=>{
  const read = file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
  const page=read('index.html');
  for (const [,key] of read('workspace.js').matchAll(/\$\('([^']+)'\)/g))
    assert.ok(page.includes('id="'+key+'"'),key);
});

test('the browser imports a consistent release, including transitive dependencies',()=>{
  const read = url=>readFileSync(url,'utf8');
  const root = new URL('../',import.meta.url);
  const { version } = JSON.parse(read(new URL('package.json',root)));
  const html=read(new URL('index.html',root));
  for (const file of ['app.js','style.css']) assert.ok(html.includes(file + '?v=' + version));
  const visited = new Set();
  function inspect(file) {
    if (visited.has(file.href)) return;
    visited.add(file.href);
    for (const [,spec] of read(file).matchAll(/(?:import|export)\s+\{[^}]+\}\s+from\s+['"](\.[^'"]+)['"]/g)) {
      const ref=new URL(spec,file);
      assert.equal(ref.searchParams.get('v'),version,ref.href);
      inspect(ref);
    }
  }
  inspect(new URL('app.js',root));
  assert.ok(visited.size>=8);
});
