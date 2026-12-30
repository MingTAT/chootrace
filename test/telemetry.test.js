import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importTelemetry } from '../src/telemetry.js';

const base = 1766123456000000000n;
const attr = (key,value) => ({key,value:{stringValue:value}});
const service = (name,...spans) => ({
  resource:{attributes:[attr('service.name',name),attr('other','private123')]},
  scopeSpans:[{spans}]
});
const span = (id, start, end, parent = '', extra = {}) => ({
  traceId:'private123', spanId:id, name:'checkout', parentSpanId:parent,
  startTimeUnixNano:String(base+BigInt(start)), endTimeUnixNano:String(base+BigInt(end)), ...extra
});
const read = data => importTelemetry(JSON.stringify(data));

test('OTLP groups by trace, resolves late parents and preserves nanosecond differences',()=>{
  const [a,b] = read({resourceSpans:[
    service('DB',span('b',1000001,9000001,'AA',{ name:'SELECT * FROM private123', status:{code:1}})),
    service('API',span('aa',0,15000000),span('other',0,0,'aa',{traceId:'different'})),
    service('Cache',span('c',1000001,3000001,'aa',{status:{code:2,message:'private123'},name:'lookup'}))
  ]});
  assert.deepEqual(a.events,[
    {from:'Trace start',to:'API',label:'checkout',status:'unknown',start:0,duration:15},
    {from:'API',to:'DB',label:'SELECT',status:'ok',start:1.000001,duration:8},
    {from:'API',to:'Cache',label:'lookup',status:'error',start:1.000001,duration:2}
  ]);
  assert.equal(b.events[0].from,'Missing parent');
  assert.equal(b.events[0].duration,0);
  assert.equal(b.warnings.length,1);
  assert.doesNotMatch(JSON.stringify([a,b]),/private123/);
});

test('OTLP respects explicit status, HTTP kind and numeric or quoted HTTP codes',()=>{
  const http = (kind, code, status={})=>({
    kind,status,name:'GET /order?key=private123',attributes:[
      {key:'http.response.status_code',value:{intValue:code}},
      attr('http.request.method','GET'),attr('http.url','https://private123.test')
    ]});
  const [record]=read({resourceSpans:[service('网关',
    span('a',0,1,'',http(2,'404')),span('b',1,2,'a',http(3,404)),
    span('c',2,3,'a',http(2,503)),span('d',3,4,'a',http(3,200,{code:2})),
    span('e',4,5,'a',http(3,200,{code:1})))]});
  assert.deepEqual(record.events.map(e=>e.status),['unknown','error','error','error','ok']);
  assert.ok(record.events.every(e=>e.label==='GET' && e.to==='网关'));
  assert.equal(record.events[0].info,'HTTP 404');
  assert.doesNotMatch(JSON.stringify(record),/private123|\/order/);
});

test('OTLP batches can be arrays or JSONL, duplicate and malformed spans are reported',()=>{
  const first={resourceSpans:[service('API',span('a',0,4),span('invalid',1,0))]};
  const second={resourceSpans:[service('DB',span('b',1,2,'a'),span('b',1,2,'a'))]};
  const records=read([first,second]);
  assert.deepEqual(importTelemetry('\ufeff'+JSON.stringify(first)+'\n'+JSON.stringify(second)+'\n'),records);
  assert.equal(records[0].events.length,2);
  assert.equal(records[0].events[1].from,'API');
  assert.equal(records[0].warnings.length,2);
});

test('Jaeger UI export keeps microsecond timing, resolves process IDs and CHILD_OF',()=>{
  const [trace]=read({data:[{
    traceID:'id',processes:{p1:{serviceName:'checkout'},p2:{serviceName:'billing'}},
    spans:[
      {spanID:'b',processID:'p2',operationName:'charge',startTime:10001,duration:1501,
        references:[{refType:'CHILD_OF',spanID:'a'}],tags:[{key:'error',value:true}]},
      {spanID:'a',processID:'p1',operationName:'submit',startTime:10000,duration:2000}
    ]}]});
  assert.deepEqual(trace.events[1],{
    from:'checkout',to:'billing',start:.001,duration:1.501,label:'charge',status:'error'
  });
});

const entry = (ts,time,status) => ({
  startedDateTime:'2026-01-01T00:00:00.'+ts+'Z',time,_resourceType:'Fetch',
  request:{method:'GET',url:'https://private123:pass@api.example.org:8443/private123?q=private123#private123',
    postData:{text:'private123'},headers:[{name:'Cookie',value:'private123'}]},
  response:{status,content:{text:'private123'},cookies:[{name:'private123'}]}
});
test('HAR sorts overlapping calls and leaves out URL paths, credentials, cookies and bodies',()=>{
  const [record]=read({log:{entries:[entry('012',3.02,503),entry('010',24.25,200),entry('042',0,0)]}});
  assert.deepEqual(record.events[0],{
    from:'Browser',to:'api.example.org',label:'GET fetch',info:'HTTP 200',status:'ok',start:0,duration:24.25
  });
  assert.deepEqual(record.events.map(e=>e.start),[0,2,32]);
  assert.deepEqual(record.events.map(e=>e.status),['ok','error','error']);
  assert.doesNotMatch(JSON.stringify(record),/private123|8443|pass/);
});

test('HAR reports skipped items without displaying their untrusted values',()=>{
  const [record]=read({log:{entries:[
    entry('000',-1,200),entry('001',1,304),{ ...entry('002',2,200),request:{url:'data:text/plain,private123'} },
    { ...entry('003',1,200),_resourceType:'private123',_error:'private123' },null
  ]}});
  assert.equal(record.events.length,2);
  assert.equal(record.events[1].status,'error');
  assert.match(record.warnings[0],/^3 /);
  assert.doesNotMatch(JSON.stringify(record),/private123/);
});

test('unsupported files fall through, invalid recognized formats and excess data fail clearly',()=>{
  for (const text of ['not a trace','{}','null','{"events":[]}','{"type":"x"}\n{"type":"y"}']) {
    assert.equal(importTelemetry(text),null);
  }
  assert.throws(()=>read({log:{entries:[]}}),/HAR/);
  assert.throws(()=>read({log:{entries:{}}}),/HAR/);
  assert.throws(()=>read({resourceSpans:[]}),/OTLP/);
  assert.throws(()=>read({resourceSpans:[service('API',span('a',2,1))]}),/OTLP/);
  assert.throws(()=>importTelemetry('{"resourceSpans":[{"private123":'),/OTLP/);
  assert.throws(()=>read({log:{entries:Array(10001).fill(null)}}),/10,000/);
  assert.throws(()=>read({resourceSpans:[service('API',...Array(10001).fill({}))]}),/10,000/);
  assert.throws(()=>importTelemetry('中'.repeat(5600000)),/16 MiB/);
});
