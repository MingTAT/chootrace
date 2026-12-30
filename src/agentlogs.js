// A deliberately narrow projection. No user-provided strings (including tool
// names, paths, IDs, arguments and errors) are copied to a replay or diagnostic.
const maxBytes = 16 * 1024 * 1024;
const maxEvents = 10000;
const count = value => Number.isSafeInteger(value) && value >= 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function format(row) {
  if (!object(row)) return null;
  if (row.object === 'response') return 'OpenAI Responses';
  if (['thread.started','turn.started','turn.completed','turn.failed',
       'item.started','item.updated','item.completed'].includes(row.type)) return 'Codex';
  if ((row.type === 'system' && row.subtype === 'init') ||
      (row.type === 'result' && (row.subtype || row.session_id)) ||
      (['assistant','user'].includes(row.type) && object(row.message))) return 'Claude Code';
  return null;
}

function records(text) {
  if (typeof text !== 'string') return [];
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes)
    throw new Error('Agent log exceeds 16 MiB. Split the export into smaller runs.');
  const source = text.trim();
  if (!source.startsWith('{') && !source.startsWith('[')) return [];
  try {
    const value = JSON.parse(source);
    return Array.isArray(value) ? value : [value];
  } catch {
    // Keep parse errors generic. JSON.parse messages can contain raw log data.
    const rows = [];
    let invalidLine = 0, line = 0;
    for (const match of source.matchAll(/[^\n]*\n|[^\n]+$/g)) {
      line++;
      if (!match[0].trim()) continue;
      try { rows.push(JSON.parse(match[0])); }
      catch { invalidLine ||= line; }
      // A single call may produce start, progress and completion records.
      if (rows.length > 10 * maxEvents) throw new Error('Too many JSONL records. Split the agent log.');
    }
    if (invalidLine && (rows.some(format) || /"(?:type|object)"\s*:\s*"(?:thread\.started|turn\.\w+|item\.\w+|assistant|response)"/.test(source)))
      throw new Error('Invalid agent JSONL at line ' + invalidLine + '. Use one JSON object per line.');
    return rows;
  }
}

// Only convert clocks with unambiguous units. SDK output often has no clock.
function clock(row) {
  if (count(row.timestamp_ms)) return row.timestamp_ms;
  const time = row.timestamp;
  if (typeof time !== 'string' || !/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(time)) return null;
  const ms = Date.parse(time);
  return Number.isFinite(ms) ? ms : null;
}

function tool(name) {
  switch (name) {
    case 'Bash': case 'PowerShell': case 'shell': case 'exec_command': return ['Shell','Run command'];
    case 'Read': case 'read_file': return ['Files','Read file'];
    case 'Write': case 'write_file': return ['Files','Write file'];
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': case 'apply_patch': return ['Files','Edit file'];
    case 'Glob': case 'Grep': case 'LS': return ['Files','Search files'];
    case 'WebFetch': return ['Web','Fetch page'];
    case 'WebSearch': case 'web_search': return ['Web','Search web'];
    case 'Agent': case 'Task': case 'spawn_agent': return ['Subagent','Delegate task'];
    case 'TodoWrite': case 'update_plan': return ['Agent','Update plan'];
    default: return ['Tools','Call tool'];
  }
}

function codexAction(item) {
  switch (item.type) {
    case 'agent_message': return ['Agent','Model reply','Model'];
    case 'reasoning': return ['Model','Reasoning'];
    case 'command_execution': return ['Shell','Run command'];
    case 'file_change': return ['Files','Apply changes'];
    case 'web_search': return ['Web','Search web'];
    case 'mcp_tool_call': return ['Tools','MCP call'];
    case 'collab_tool_call': return ['Subagent','Coordinate agent'];
    case 'todo_list': return ['Agent','Update plan'];
    case 'tool_call': return tool(item.tool);
    case 'error': return ['Agent',item.severity === 'warning' ? 'Warning' : 'Agent error'];
    default: return null;
  }
}

function tokens(run, usage, claude = false) {
  if (!usage || !count(usage.input_tokens) || !count(usage.output_tokens)) return;
  const read = claude ? usage.cache_read_input_tokens :
    usage.cached_input_tokens ?? usage.input_tokens_details?.cached_tokens;
  const write = usage.cache_creation_input_tokens;
  const input = usage.input_tokens + (claude && count(read) ? read : 0) + (claude && count(write) ? write : 0);
  const prev = run.usage || {input:0,output:0};
  if (!count(input+prev.input) || !count(usage.output_tokens+prev.output))
    throw new Error('Invalid agent token counts.');
  run.usage = {input:prev.input+input,output:prev.output+usage.output_tokens};
  if (count(read) && read <= input) run.usage.cached = (prev.cached || 0)+read;
}

// Keep calls in dispatch order even if parallel results arrive out of order.
function startRun(name, charge) {
  const run = {name,events:[],warnings:[]};
  const pending = new Map(), seen = new Set();
  const warn = message => { if (!run.warnings.includes(message)) run.warnings.push(message); };
  function add([to,label,from='Agent'], start, status='unknown') {
    charge();
    const event = {from,to,label,start,duration:null,status};
    run.events.push(event);
    return event;
  }
  function begin(id, action, time) {
    if (typeof id !== 'string' || !id) throw new Error('Agent tool call is missing an ID.');
    if (seen.has(id)) return;
    seen.add(id);
    pending.set(id,add(action,time));
  }
  function end(id, action, time, status, duration) {
    const event = pending.get(id);
    if (!event && seen.has(id)) return;
    if (!event && !action) {
      warn('Some tool results had no matching call.');
      action = ['Tools','Unmatched result'];
    }
    const elapsed = count(duration) ? duration : null;
    const target = event || add(action,time !== null && elapsed !== null ? time-elapsed : null);
    pending.delete(id);
    seen.add(id);
    target.status = status;
    if (elapsed !== null) target.duration = elapsed;
    else if (target.start !== null && time !== null) {
      if (time >= target.start) target.duration = time-target.start;
      else warn('Clock order was inconsistent. Missing durations are unknown.');
    }
    return target;
  }
  function reset() {
    if (pending.size) warn('Some tool calls had no final result.');
    pending.clear();
    seen.clear();
  }
  function finish() {
    reset();
    const {events} = run;
    if (!events.length) throw new Error(name + ' log contains no replayable events.');
    let origin = Infinity;
    for (const e of events) if (e.start !== null) origin = Math.min(origin,e.start);
    for (const e of events) if (e.start !== null) e.start -= origin;
    if (events.some(e=>e.duration === null)) warn('Some events have no measured duration.');
    return run;
  }
  return {run,add,begin,end,reset,finish,warn};
}

function codex(state,row) {
  const time = clock(row);
  switch (row.type) {
    case 'turn.started': state.reset(); return;
    case 'turn.completed': tokens(state.run,row.usage); state.reset(); return;
    case 'error': state.add(['Agent','Stream error','Model'],time,'error'); return;
    case 'turn.failed': state.add(['Agent','Turn failed','Model'],time,'error'); state.reset(); return;
    case 'item.started': case 'item.updated': case 'item.completed': break;
    default: return;
  }
  const item = row.item;
  if (!object(item) || !item.id || typeof item.id !== 'string' || !item.type)
    throw new Error('Codex item needs a type and ID.');
  const action = codexAction(item);
  if (!action) { state.warn('Unsupported Codex items were skipped.'); return; }
  if (row.type !== 'item.completed') {
    if (row.type === 'item.started') state.begin(item.id,action,time);
    return;
  }
  const exit = item.type === 'command_execution' && Number.isInteger(item.exit_code) ? item.exit_code : null;
  const failed = item.error || item.result?.isError || (item.type === 'error' && item.severity !== 'warning') ||
    ['failed','interrupted','cancelled'].includes(item.status) || (exit !== null && exit !== 0);
  const unknown = item.severity === 'warning' || item.status === 'in_progress' || item.type === 'tool_call';
  const event = state.end(item.id,action,time,failed ? 'error' : unknown ? 'unknown' : 'ok',
    item.duration_ms ?? row.duration_ms);
  if (event && exit !== null && Math.abs(exit) < 65536) event.info = 'Exit ' + exit;
}

function claude(state,row) {
  const time = clock(row);
  if (row.type === 'result') {
    // Final usage is authoritative. Assistant messages can repeat one message ID.
    tokens(state.run,row.usage,true);
    if (row.is_error || (typeof row.subtype === 'string' && row.subtype.startsWith('error'))) state.add(['Agent','Run failed','Model'],time,'error');
    else if (!state.run.events.length) state.add(['Agent','Run completed','Model'],time,'ok');
    return;
  }
  if (row.type !== 'user' && row.type !== 'assistant') return;
  const blocks = row.message?.content;
  if (!Array.isArray(blocks) && typeof blocks !== 'string') throw new Error('Claude message needs a content field.');
  if (row.type === 'assistant' && (row.error || row.aborted)) {
    state.add(['Agent','Model error','Model'],time,'error');
    return;
  }
  if (typeof blocks === 'string') {
    if (row.type === 'assistant') state.add(['Agent','Model reply','Model'],time,'ok');
    return;
  }
  let hasText = false;
  for (const block of blocks) {
    if (!object(block)) throw new Error('Invalid Claude content block.');
    if (row.type === 'assistant' && block.type === 'tool_use') {
      state.begin(block.id,tool(block.name),time);
    } else if (row.type === 'user' && block.type === 'tool_result') {
      if (typeof block.tool_use_id !== 'string' || !block.tool_use_id)
        throw new Error('Claude tool result needs a tool use ID.');
      state.end(block.tool_use_id,null,time,block.is_error ? 'error' : 'ok',
        block.duration_ms ?? (blocks.length === 1 ? row.tool_use_result?.durationMs : null));
    } else if (row.type === 'assistant' && block.type === 'text') {
      hasText = true;
    }
  }
  if (hasText) state.add(['Agent','Model reply','Model'],time,'ok');
}

function response(state,row) {
  if (!Array.isArray(row.output)) throw new Error('OpenAI response needs an output array.');
  tokens(state.run,row.usage);
  for (const item of row.output) {
    if (!object(item) || typeof item.type !== 'string') throw new Error('Invalid OpenAI response item.');
    let action;
    switch (item.type) {
      case 'message': action = ['Agent','Model reply','Model']; break;
      case 'reasoning': action = ['Model','Reasoning']; break;
      case 'web_search_call': action = ['Web','Search web']; break;
      case 'file_search_call': action = ['Files','Search files']; break;
      case 'code_interpreter_call': action = ['Shell','Run code']; break;
      case 'mcp_call': action = ['Tools','MCP call']; break;
      case 'function_call': case 'custom_tool_call': case 'shell_call':
      case 'apply_patch_call': case 'computer_call':
        // A generated request is not evidence that the function actually ran.
        state.add(['Tools','Tool requested','Model'],null);
        continue;
      default: state.warn('Unsupported response items were skipped.'); continue;
    }
    const failed = item.error || ['failed','incomplete','cancelled'].includes(item.status);
    state.add(action,null,failed ? 'error' : item.status === 'completed' ? 'ok' : 'unknown');
  }
  if (row.error || ['failed','incomplete','cancelled'].includes(row.status))
    state.add(['Agent','Response incomplete','Model'],null,'error');
}

export function importAgent(text) {
  const rows = records(text);
  if (rows.length > 10 * maxEvents) throw new Error('Too many agent records. Split the export.');
  const type = format(rows.find(format));
  if (!type) return null;
  let total = 0;
  const charge = () => {
    if (++total > maxEvents) throw new Error('Agent log exceeds 10,000 events. Split the export.');
  };
  const runs = [], sessions = new Map();
  for (const row of rows) {
    if (!object(row)) throw new Error('Expected an agent log object on each line.');
    const family = format(row);
    if (family && family !== type) throw new Error('Separate agent formats into individual files.');
    let key = '';
    if (type === 'Claude Code') {
      if (!['assistant','user','result'].includes(row.type) && !(row.type === 'system' && row.subtype === 'init')) continue;
      // SDK user results may omit the session ID. Only infer it if unique.
      if (typeof row.session_id === 'string') key = row.session_id;
      else if (sessions.size === 1) key = sessions.keys().next().value;
      else if (sessions.size > 1) throw new Error('Ambiguous Claude sessions. Import each session separately.');
    }
    if (row.type === 'thread.started') sessions.delete(key);
    let state = sessions.get(key);
    if (!state) {
      if (runs.length >= maxEvents) throw new Error('Too many agent runs. Split the export.');
      state = startRun(type,charge);
      runs.push(state);
      sessions.set(key,state);
    }
    if (type === 'Codex') codex(state,row);
    else if (type === 'Claude Code') claude(state,row);
    else response(state,row);
    if (type === 'OpenAI Responses' || row.type === 'result') sessions.delete(key);
  }
  return runs.map((state,i)=>{
    const run = state.finish();
    if (runs.length > 1) run.name += ' ' + (i+1);
    return run;
  });
}
