import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importAgent } from '../src/agentlogs.js';

const jsonl = rows => rows.map(row=>JSON.stringify(row)).join('\r\n');
const secret = 'secret_8qZY';
const item = (event,id,details={}) => ({
  type:'item.'+event,
  item:{type:'command_execution',id,command:secret,aggregated_output:secret,...details}
});

test('sample recovers one failed shell call and a later success, with overlap-safe offsets',()=>{
  const [run] = importAgent(readFileSync(new URL('../examples/agent-run.jsonl',import.meta.url),'utf8'));
  assert.equal(run.name,'Claude Code');
  assert.deepEqual(run.events.map(e=>[e.to,e.start,e.duration,e.status]),[
    ['Files',0,120,'ok'],['Shell',750,2400,'error'],['Files',4000,180,'ok'],['Shell',4850,1400,'ok']
  ]);
  assert.deepEqual(run.usage,{input:1240,cached:300,output:212});
});

test('Codex matches by ID, ignores progress and retains repeated attempts in dispatch order',()=>{
  const [r]=importAgent(jsonl([
    {type:'thread.started',thread_id:secret},{type:'turn.started'},
    item('started','a'),item('started','b'),item('updated','a'),
    item('completed','b',{exit_code:0}),item('completed','a',{exit_code:1}),
    item('completed','c',{type:'file_change',changes:[{path:secret}],status:'completed'}),
    item('completed','d',{type:'mcp_tool_call',server:secret,tool:secret,error:{message:secret}}),
    item('completed','e',{type:'agent_message',text:secret}),
    {type:'turn.completed',usage:{input_tokens:51,cached_input_tokens:25,output_tokens:30}}
  ]));
  assert.deepEqual(r.events.map(e=>[e.to,e.status]),[['Shell','error'],['Shell','ok'],['Files','ok'],['Tools','error'],['Agent','ok']]);
  assert.ok(r.events.every(e=>e.start===null && e.duration===null));
  assert.deepEqual(r.usage,{input:51,output:30,cached:25});
  assert.ok(!JSON.stringify(r).includes(secret));
});

test('timed Codex calls across turns preserve a real zero, failures and unmatched starts',()=>{
  const [r]=importAgent(jsonl([
    {...item('started','a'),timestamp_ms:120}, {...item('completed','a'),timestamp_ms:120},
    {type:'turn.completed',usage:{input_tokens:1,output_tokens:2}},
    {type:'turn.started'}, item('started','a'),{type:'turn.failed',error:{message:secret}}
  ]));
  assert.deepEqual(r.events.map(e=>e.duration),[0,null,null]);
  assert.deepEqual(r.events.map(e=>e.status),['ok','unknown','error']);
  assert.ok(r.warnings.length);
});

test('Claude tool results can arrive out of order or without a session ID',()=>{
  const [r]=importAgent(jsonl([
    {type:'system',subtype:'init',session_id:secret},
    {type:'assistant',session_id:secret,timestamp_ms:120,message:{
      content:[{type:'tool_use',id:'1',name:'Read',input:{path:secret}},
        {type:'tool_use',id:'2',name:secret}],usage:{input_tokens:400,output_tokens:12}}},
    {type:'user',timestamp_ms:180,message:{content:[{type:'tool_result',tool_use_id:'2',content:secret,is_error:true}]}},
    {type:'user',timestamp_ms:200,message:{content:[{type:'tool_result',tool_use_id:'1',content:secret}]}},
    {type:'result',subtype:'success',usage:{input_tokens:400,output_tokens:12}}
  ]));
  assert.deepEqual(r.events.map(e=>[e.to,e.start,e.duration,e.status]),[['Files',0,80,'ok'],['Tools',0,60,'error']]);
  assert.deepEqual(r.usage,{input:400,output:12});
  assert.ok(!JSON.stringify(r).includes(secret));
});

test('Claude sessions stay separate and duplicate IDs in different sessions do not collide',()=>{
  const rows=['a','b'].map(session_id=>({type:'assistant',session_id,message:{content:[{type:'tool_use',id:'tool',name:'Bash'}]}}));
  for(const session_id of ['b','a']) rows.push({type:'user',session_id,message:{content:[{type:'tool_result',tool_use_id:'tool',is_error:session_id==='a'}]}});
  assert.deepEqual(importAgent(jsonl(rows)).map(r=>r.events[0].status),['error','ok']);
});

test('Responses JSON distinguishes a local tool request from confirmed execution',()=>{
  const [r]=importAgent(JSON.stringify({
    object:'response',status:'completed',output:[
      {type:'function_call',name:secret,arguments:secret,status:'completed'},
      {type:'web_search_call',status:'completed'},{type:'message',content:secret,status:'completed'}],
    usage:{input_tokens:300,input_tokens_details:{cached_tokens:99},output_tokens:23}
  },null,2));
  assert.deepEqual(r.events.map(e=>e.status),['unknown','ok','ok']);
  assert.deepEqual(r.usage,{input:300,output:23,cached:99});
  assert.ok(!JSON.stringify(r).includes(secret));
});

test('unrelated documents are ignored and malformed agent logs fail without exposing input',()=>{
  for (const source of ['none','{}','[]','{"log":{"entries":[]}}']) assert.equal(importAgent(source),null);
  assert.throws(()=>importAgent('{"type":"turn.started"}\n'+secret),e=>/line 2/.test(e.message) && !e.message.includes(secret));
  assert.throws(()=>importAgent('{"type":"item.completed"}'),/ID/);
  assert.throws(()=>importAgent('{"object":"response"}'),/output/);
  assert.throws(()=>importAgent(jsonl([{type:'turn.started'},{type:'assistant',message:{content:'x'}}])),/Separate/);
});

test('reject oversized input by encoded bytes and total event count',()=>{
  assert.throws(()=>importAgent('界'.repeat(5600000)),/16 MiB/);
  assert.throws(()=>importAgent(JSON.stringify({object:'response',output:Array(10001).fill({type:'message'})})),/10,000/);
});
