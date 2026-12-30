import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeCode, isCodePath, loadGitHub, codeLimits } from '../src/codepath.js';

const code = sources=>analyzeCode(Object.entries(sources).map(([path,text])=>({path,text})));
function trace(index,name) {
  const entry = index.entries.find(e=>e.name===name);
  assert.ok(entry,'Missing entry '+name);
  return index.trace(entry.id);
}

test('resolve a TS alias through an index and a re-export without executing source',()=>{
  const project=code({
    'src/web.ts': `import { run as execute } from './lib';
      throw Error('not executed');
      export async function request<T>(id: T): Promise<T> {
        return execute<T>(id);
      }`,
    'src/lib/index.ts':"export { default as run } from '../storage.js?v=14';",
    'src/storage.ts':`import * as cache from './cache.ts';
      export default function load(id: string) { return cache.read(id); }`,
    'src/cache.ts':'export const read = (id: string): string => id;'
  });
  assert.equal(project.entries[0].name,'request');
  assert.deepEqual(trace(project,'request').events,[
    {from:'request',to:'load',label:'execute()',path:'src/web.ts',line:4,targetPath:'src/storage.ts',targetLine:2},
    {from:'load',to:'read',label:'cache.read()',path:'src/storage.ts',line:2,targetPath:'src/cache.ts',targetLine:1}
  ]);
});

test('commonJS aliases, default and namespace imports, and nested calls',()=>{
  const project=code({
    'main.cjs':`const disk = require('./disk');
      const { save: store } = require('./disk');
      const clean = require('./helper.cjs');
      function main() { store(clean(disk.read())); }`,
    'disk.cjs':`function save(v) {} function read() {} module.exports={save,read};`,
    'helper.cjs':'module.exports = function clean(v) { return v; }'
  });
  assert.deepEqual(trace(project,'main').events.map(e=>e.to),['read','clean','save']);
});

test('ignore comment, literal, callback, method, shadow and unresolved member lookalikes',()=>{
  const index=code({'file.js':`function bad() {}
    function keep() {}
    function a() {
      // bad()
      /* bad() */
      const s = "bad()"; const q = /bad()/;
      const x = \`bad()\`;
      function inner(){ bad() }
      setTimeout(() => bad());
      setTimeout(function () { bad() });
      a.bad(); obj?.bad?.();
      keep?.();
    }
    function b(bad){ bad() }
    function c(){ const bad=foo; bad(); }`});
  assert.deepEqual(index.entries.map(e=>e.name),['a']);
  assert.deepEqual(trace(index,'a').events.map(e=>e.to),['keep']);
});

test('raw specifiers are relative and case-sensitive, with no fallback based on matching names',()=>{
  const index=code({
    'main.js':`import {bad} from './Api'; import {run} from 'third-party';
      import save from './store'; import {good} from './good';
      export const go = async () => { bad(); run(); save(); good(); }`,
    'api.js':'export function bad(){}',
    'third-party.js':'export function run(){}',
    'store.js':'export default function save(){}',
    'store.ts':'export default function save(){}',
    'good.js':'export function good(){}'
  });
  assert.deepEqual(trace(index,'go').events.map(e=>e.to),['good']);
  assert.ok(trace(index,'go').warnings.length);
  assert.throws(()=>index.trace('missing'),/entry/);
});

test('cyclic calls stop expanding, shared targets preserve distinct call sites',()=>{
  const index=code({'example.js':'function start(){ next();\n next(); } function next(){start();}'});
  const path=trace(index,'start');
  assert.deepEqual(path.events.map(e=>e.line),[1,2,2]);
  assert.ok(path.warnings.length);
});

test('bounds on source, functions and steps are explicit',()=>{
  const text=Array.from({length:30},(_,i)=>'function f'+i+'(){f'+(i+1)+'();}').join('\n');
  const project=code({'src/run.js':text,'big.ts':'x'.repeat(codeLimits.fileBytes+1)});
  assert.ok(project.warnings.length);
  assert.equal(trace(project,'f0').events.length,codeLimits.stops-1);
  assert.ok(trace(project,'f0').warnings.length);
  const repeat=code({'run.js':'function send(){} function start(){'+'send();'.repeat(55)+'}'});
  assert.equal(trace(repeat,'start').events.length,codeLimits.steps);
  assert.ok(trace(repeat,'start').warnings.length);
});

test('analyze the renderer in this checkout and verify the actual source lines',()=>{
  const files=['src/index.js','src/parse.js','src/layout.js','src/art.js','src/stations.js'];
  const src=Object.fromEntries(files.map(path=>[path,readFileSync(new URL('../'+path,import.meta.url),'utf8')]));
  const {events}=trace(code(src),'render');
  for (const [from,to] of [['render','parse'],['parse','resolve'],['render','layout']]) {
    const event=events.find(e=>e.from===from && e.to===to);
    assert.ok(event,from+' -> '+to);
    assert.ok(src[event.path].split('\n')[event.line-1].includes(to+'('));
    assert.ok(src[event.targetPath].split('\n')[event.targetLine-1].includes('function '+to));
  }
});

test('skip hidden, generated, traversal and unsupported paths',()=>{
  for (const path of ['.env','run.py','test/f.js','x.spec.ts','../index.js','/a/b.ts','a/.git/a.js',
    'node_modules/a/index.js','build/out.js','file.min.js','src/lib.d.ts','src/../x.js','x\n.js'])
    assert.equal(isCodePath(path),false,path);
  for (const path of ['app.tsx','main.cjs','项目/入口.ts','src/Bar.mjs']) assert.ok(isCodePath(path));
});

test('public import pins each raw source to one commit, encodes paths and skips links',async t=>{
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  const sha='f'.repeat(40), tree='a'.repeat(40);
  const source='function a() { b() } function b() {}';
  const urls=[];
  globalThis.fetch=async(url,options)=>{
    urls.push(url);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.referrerPolicy,'no-referrer');
    if (url.endsWith('/commits?per_page=1')) return Response.json([{sha,commit:{tree:{sha:tree}}}]);
    if (url.includes('/git/trees/')) return Response.json({tree:[
      {mode:'100644',type:'blob',path:'src/app #1.ts',size:source.length,url:'https://external.invalid'},
      {mode:'120000',type:'blob',path:'symlink.ts',size:10},
      {mode:'100644',type:'blob',path:'README.md',size:45},
      {mode:'100644',type:'blob',path:'../outside.js',size:60}
    ]});
    return new Response(source);
  };
  const result=await loadGitHub('https://github.com/Team/Repo.git');
  assert.equal(result.revision,sha);
  assert.equal(result.repo,'Team/Repo');
  assert.deepEqual(urls,[
    'https://api.github.com/repos/Team/Repo/commits?per_page=1',
    'https://api.github.com/repos/Team/Repo/git/trees/'+tree+'?recursive=1',
    'https://raw.githubusercontent.com/Team/Repo/'+sha+'/src/app%20%231.ts'
  ]);
  assert.equal(result.files[0].text,source);
});

test('invalid repositories never trigger requests, rate limits and cancellation propagate',async t=>{
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  let count=0;
  globalThis.fetch=async()=>{ count++; return new Response('',{status:403}); };
  for (const url of ['https://evil.example/owner/name','file:///etc/hosts','github.com/a/r/tree/main',
    'https://github.com@other.org/a/r','https://github.com/a/..','x/repo?secret=z','a/r/../../x','a/%2F'])
    await assert.rejects(loadGitHub(url),/public GitHub/);
  const ctl = new AbortController();
  ctl.abort();
  await assert.rejects(loadGitHub('owner/repo',{signal:ctl.signal}),{name:'AbortError'});
  assert.equal(count,0);
  await assert.rejects(loadGitHub('owner/repo'),/rate-limited/);
});
