// Static source navigation only. Never evaluate input or resolve a user import
// outside the supplied in-memory file set.
export const codeLimits = Object.freeze({
  files: 48, fileBytes: 262144, totalBytes: 2097152, steps: 40, stops: 8
});
const extensions = ['js','ts','tsx','jsx','mjs','cjs','mts','cts'];
const skip = /(?:^|\/)(?:node_modules|dist|build|coverage|vendor|out|__tests__|tests?|fixtures?|examples?|docs?|generated)\/|\.(?:min|bundle|generated|test|spec|d)\.[cm]?[jt]sx?$/i;

export function isCodePath(path) {
  return typeof path === 'string' && path.length <= 500 && !/[\x00-\x1f\x7f\\]/.test(path)
    && !path.split('/').some(part => !part || part.startsWith('.'))
    && extensions.includes(path.split('.').pop()?.toLowerCase()) && path.includes('.')
    && !skip.test(path);
}

function priority(path) {
  return (/^(src|lib|app)\//.test(path) ? 0 : 100) + path.split('/').length * 2
    - (/(^|\/)(index|main|app|server|cli)\.[^.]+$/.test(path) ? 10 : 0);
}

function select(items, warnings) {
  const candidates = items.filter(item => isCodePath(item?.path));
  candidates.sort((a,b) => priority(a.path)-priority(b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const chosen = [];
  let total = 0;
  for (const item of candidates) {
    if (chosen.length === codeLimits.files) break;
    if (!Number.isInteger(item.size) || item.size < 1 || item.size > codeLimits.fileBytes ||
        total + item.size > codeLimits.totalBytes) continue;
    total += item.size;
    chosen.push(item);
  }
  if (chosen.length !== candidates.length)
    warnings.push('Indexed a subset of the source files due to size or file-count limits.');
  return chosen;
}

const segment = x => encodeURIComponent(x);
const github = 'https://api.github.com/repos/';
const raw = 'https://raw.githubusercontent.com/';

async function request(url, signal, max) {
  const response = await fetch(url, { signal, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) {
    if (response.status === 403 || response.status === 429)
      throw new Error('GitHub denied the request or rate-limited this connection. Try a local folder.');
    if (response.status === 404) throw new Error('Public GitHub repository or source file not found.');
    throw new Error('GitHub returned HTTP ' + response.status + '.');
  }
  if (!response.body) {
    throw new Error('GitHub response exceeds the size limit.');
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let size = 0, text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    if ((size += value.length) > max) {
      await reader.cancel();
      throw new Error('GitHub response exceeds the size limit.');
    }
    text += decoder.decode(value, {stream:true});
  }
}

// Pin every source download to the same immutable commit. Never follow URLs
// returned in repository metadata or disclose local files to the network.
export async function loadGitHub(url, {signal} = {}) {
  const match = typeof url === 'string' && url.trim().match(
    /^(?:https:\/\/github\.com\/)?([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9._-]{1,104})\/?$/i);
  const name = match && match[2].replace(/\.git$/i,'');
  if (!name || name === '.' || name === '..' || name.length > 100)
    throw new Error('Enter a public GitHub repository, e.g. https://github.com/MingTAT/chootrace');
  const repo = match[1] + '/' + name;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, 30000);
  signal?.addEventListener('abort',abort,{once:true});
  const api = async (part, max) => JSON.parse(await request(github+repo+part, controller.signal,max));
  try {
    signal?.throwIfAborted();
    const [head] = await api('/commits?per_page=1', 512 * 1024);
    const revision = head?.sha, tree = head?.commit?.tree?.sha;
    if (![revision,tree].every(x=>typeof x === 'string' && /^[0-9a-f]{40}$/i.test(x)))
      throw new Error('The repository has no readable default branch.');
    const listing = await api('/git/trees/' + tree + '?recursive=1', 8 * 1024 * 1024);
    const warnings = [];
    if (listing.truncated) warnings.push('GitHub returned a partial file list.');
    const items = select(listing.tree.filter(t => t.type === 'blob' && /^100(644|755)$/.test(t.mode)), warnings);
    if (!items.length) throw new Error('No supported JS or TS source files in this repository.');
    const files = [];
    let next = 0, lastError;
    async function worker() {
      while (next < items.length) {
        const {path, size} = items[next++];
        const file = path.split('/').map(segment).join('/');
        try {
          const text = await request(raw + repo + '/' + revision + '/' + file,controller.signal,size);
          files.push({path,text});
        } catch (err) {
          if (controller.signal.aborted) throw err;
          lastError = err;
        }
      }
    }
    await Promise.all(Array.from({length:Math.min(4,items.length)},worker));
    if (!files.length) throw lastError;
    if (files.length < items.length) warnings.push('Some source files could not be downloaded.');
    files.sort((a,b) => a.path < b.path ? -1 : 1);
    return {files, revision, repo, warnings};
  } catch (err) {
    signal?.throwIfAborted();
    if (controller.signal.aborted) throw new Error('GitHub request timed out. Try a smaller project or a local folder.');
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',abort);
  }
}

// A deliberately small lexer. Skip literals and comments, keep module
// specifiers and source lines, and pair delimiters once for linear scanning.
const identifier = /^[\p{ID_Start}_$][\p{ID_Continue}$]*$/u;
const token = /[\p{ID_Start}_$][\p{ID_Continue}$]*|\d+(?:\.\d+)?|=>|\?\.|./uy;
const regexStart = new Set(['','(','[','{',',',';','?',':','=','=>','!','&','|','return','case','throw','yield','typeof']);
const pairs = new Map([['(',')'],['[',']'],['{','}']]);
const closing = new Set(pairs.values());
function tokenize(source) {
  source = source.replace(/\r\n?|[\u2028\u2029]/g,'\n');
  const tokens = [], stack = [];
  let i = 0, line = 1;
  while (i < source.length) {
    const begin = i, ch = source[i];
    if (/\s/.test(ch)) { if (ch === '\n') line++; i++; continue; }
    if (source.startsWith('//',i) || (i===0 && source.startsWith('#!'))) {
      i = source.indexOf('\n',i);
      if (i < 0) break;
      continue;
    }
    if (source.startsWith('/*',i)) {
      const end = source.indexOf('*/',i+2);
      if (end < 0) throw new Error('Open comment');
      while (i < end+2) if (source[i++] === '\n') line++;
      continue;
    }
    const at = line;
    let value, spec;
    const regex = ch === '/' && regexStart.has(tokens.at(-1)?.value ?? '');
    if (regex || ch === '"' || ch === "'" || ch === '`') {
      i++;
      let inside = false, done = false;
      while (i < source.length) {
        const c = source[i++];
        if (c === '\\') { if (source[i++] === '\n') line++; continue; }
        if (c === '\n') line++;
        if (regex && c === '[') inside = true;
        if (regex && c === ']') inside = false;
        if (c === ch && !inside) { done = true; break; }
      }
      if (!done) throw new Error('Open literal');
      value = '#literal';
      if (!regex && ch !== '`' && i-begin < 520) spec = source.slice(begin+1,i-1);
    } else {
      token.lastIndex = i;
      value = token.exec(source)[0];
      i = token.lastIndex;
    }
    if (pairs.has(value)) stack.push(tokens.length);
    if (closing.has(value)) {
      const left = tokens[stack.pop()];
      if (!left || pairs.get(left.value) !== value) throw new Error('Unbalanced delimiters');
      left.end = tokens.length;
    }
    if (tokens.length > 90000) throw new Error('Too many tokens');
    tokens.push({value, line:at, spec});
  }
  if (stack.length) throw new Error('Open delimiter');
  return tokens;
}

function readModule({path, text}) {
  const tokens = tokenize(text), n = tokens.length;
  const v = i => tokens[i]?.value || '';
  const word = i => identifier.test(v(i));
  const end = i => tokens[i]?.end ?? i;
  const functions = new Map(), imports = new Map(), exports = new Map();
  const declared = i => /^(?:let|var|const)$/.test(v(i));

  function names(i, put) {
    for (let j=i+1;j<end(i);) {
      if (word(j) && v(j) !== 'type') {
        const renamed = v(j+1)==='as' || v(j+1)===':';
        put(v(j), renamed ? v(j+2) : v(j));
      }
      while (j<end(i) && v(j)!==',') j=end(j)+1;
      j++;
    }
  }

  function readImport(i) {
    let pos = i+1;
    if (v(pos)==='type' || v(pos)==='(' || v(pos)==='#literal') return;
    const bindings = [];
    if (word(pos)) {
      bindings.push(['default',v(pos++)]);
      if (v(pos)===',') pos++;
    }
    if (v(pos)==='{') {
      names(pos,(remote,local)=>bindings.push([remote,local]));
      pos=end(pos)+1;
    } else if (v(pos)==='*' && v(pos+1)==='as') {
      bindings.push(['*',v(pos+2)]);
      pos+=3;
    }
    if (v(pos)==='from' && tokens[pos+1]?.spec)
      for (const [remote,local] of bindings) imports.set(local,{spec:tokens[pos+1].spec,remote});
  }

  function generic(pos) {
    if (v(pos)!=='<') return pos;
    let depth = 0;
    for (let i=pos;i<Math.min(pos+80,n);i=end(i)+1) {
      if (v(i)==='<') depth++;
      if (v(i)==='>' && --depth===0) return i+1;
    }
    return pos;
  }
  function typed(pos, delimiters) {
    if (v(pos)!==':') return pos;
    for (let i=pos+1;i<Math.min(pos+80,n);i=end(i)+1) {
      if (delimiters.includes(v(i))) return i;
      if (v(i)===';') break;
    }
    return pos;
  }
  function expressionEnd(first, limit) {
    for (let i=first;i<limit;i=end(i)+1) {
      if (closing.has(v(i)) || v(i)===',' || v(i)===';') return i;
      if (i>first && tokens[i].line>tokens[i-1].line && word(i) &&
          !['.', '?.', '?', ':', '=', '+', '-', '|', '&', 'await'].includes(v(i-1))) return i;
    }
    return limit;
  }

  // Keep calls inside nested functions out of their parent's trace. A name
  // shadowed anywhere in the body is omitted rather than guessed.
  function calls(first, limit, params, paramsEnd) {
    const hidden = new Set(), list = [];
    const hide = (a,b) => {
      for (let j=a;j<=b;j++) if (word(j)) hidden.add(v(j));
    };
    hide(params,paramsEnd);
    for (let i=first;i<limit;i++) {
      if (v(i)==='function' || v(i)==='class') {
        const named = i+(v(i+1)==='*'?2:1);
        if (word(named)) hidden.add(v(named));
        while (i<limit && v(i)!=='{') i=end(i)+1;
        i=end(i);
        continue;
      }
      if (v(i)==='=>') {
        i=v(i+1)==='{' ? end(i+1) : expressionEnd(i+1,limit)-1;
        continue;
      }
      if (declared(i) || v(i)==='catch') hide(i+1,end(i+1));
      if (!word(i) || ['.', '?.', 'new'].includes(v(i-1))) continue;
      let j=i+1, member;
      if (['.', '?.'].includes(v(j)) && word(j+1)) {
        member=v(j+1);
        j+=2;
      }
      if (v(j)==='?.') j++;
      j=generic(j);
      if (v(j)!=='(') continue;
      if (v(end(j)+1)==='{' && !['if','while','for','switch','catch','with'].includes(v(i))) {
        i=end(end(j)+1); // nested method
        continue;
      }
      list.push({local:v(i),member,line:tokens[i].line,order:end(j)});
    }
    // Visit inner arguments before consumers, as in render(parse(input)).
    return list.filter(c=>!hidden.has(c.local)).sort((a,b)=>a.order-b.order);
  }

  function definition(i, forcedName) {
    let name, pos = i;
    if (declared(i)) {
      if (!word(i+1)) return;
      name=v(i+1);
      pos=typed(i+2,['=']);
      if (v(pos)!=='=') return;
      pos++;
    }
    if (v(pos)==='async') pos++;
    const traditional = v(pos)==='function';
    if (traditional) {
      pos++;
      if (v(pos)==='*') pos++;
      if (word(pos)) { name ||= v(pos); pos++; }
    }
    name ||= forcedName;
    if (!name) return;
    const params=generic(pos), last=end(params);
    if (v(params)!=='(' && (traditional || !word(params))) return;
    pos=typed(last+1,traditional ? ['{'] : ['=>']);
    if (!traditional && v(pos++)!=='=>') return;
    const body = v(pos)==='{';
    if (traditional && !body) return;
    const limit = body ? end(pos) : expressionEnd(pos,n);
    const line=tokens[i].line;
    return {name,path,line,id:path+':'+line+':'+name, calls:calls(pos+(body?1:0),limit,params,last),
      last: body ? limit : limit-1};
  }

  for (let i=0;i<n;i=end(i)+1) {
    if (v(i)==='import') readImport(i);
    if (v(i)==='export' && v(i+1)==='{') {
      const next=end(i+1)+1, spec=v(next)==='from' ? tokens[next+1]?.spec : null;
      names(i+1,(local,remote)=>exports.set(remote,{local,spec}));
    }
    if (v(i)==='export' && v(i+1)==='default' && word(i+2) &&
        !['async','function','class'].includes(v(i+2)) && v(i+3)!=='(')
      exports.set('default',{local:v(i+2)});
    if (declared(i)) {
      const eq=end(i+1)+1;
      if (v(eq)==='=' && v(eq+1)==='require' && v(eq+2)==='(' && tokens[eq+3]?.spec && end(eq+2)===eq+4) {
        const spec=tokens[eq+3].spec;
        if (v(i+1)==='{') names(i+1,(remote,local)=>imports.set(local,{remote,spec}));
        else if (word(i+1)) imports.set(v(i+1),{remote:'require',spec});
      }
    }
    let exposed;
    if (v(i)==='exports' && (v(i-1)!=='.' || v(i-2)==='module')) {
      const named = v(i+1)==='.' && word(i+2);
      const eq = i + (named ? 3 : 1);
      if (v(eq)!=='=') continue;
      exposed = named ? v(i+2) : 'default';
      if (v(eq+1)==='{') {
        names(eq+1,(key,local)=>exports.set(key,{local}));
        continue;
      }
      if (word(eq+1) && !['async','function'].includes(v(eq+1)) && [';', ''].includes(v(eq+2))) {
        exports.set(exposed,{local:v(eq+1)});
        continue;
      }
      i=eq+1;
    }
    if (!exposed && !declared(i) && v(i)!=='function') continue;
    const prefix=i-(v(i-1)==='async'?2:1);
    const isDefault=v(prefix)==='default' && v(prefix-1)==='export';
    const fn=definition(i,exposed || (isDefault ? 'default' : undefined));
    if (!fn) continue;
    if (functions.has(fn.name)) functions.set(fn.name,null);
    else functions.set(fn.name,fn);
    if (exposed || isDefault || v(prefix)==='export')
      exports.set(exposed || (isDefault ? 'default' : fn.name),{local:fn.name});
    i=fn.last;
  }
  return {path, functions, imports, exports};
}

function findModule(modules, path, spec) {
  if (!spec || !/^\.\.?\//.test(spec)) return;
  const parts = path.split('/').slice(0,-1);
  for (const piece of spec.split(/[?#]/)[0].split('/')) {
    if (!piece || piece==='.') continue;
    if (piece==='..') {
      if (parts.pop()===undefined) return;
    } else parts.push(piece);
  }
  const file = parts.join('/');
  if (modules.has(file)) return modules.get(file);
  const stem=file.replace(/\.[cm]?jsx?$/i,'');
  const candidates = stem!==file ? [stem] : [file,file+'/index'];
  for (const base of candidates) {
    const hits = extensions.map(ext=>modules.get(base+'.'+ext)).filter(Boolean);
    if (hits.length) return hits.length===1 ? hits[0] : undefined;
  }
}

function lookup(modules, mod, local, member, depth=0) {
  if (!mod || depth>12) return;
  if (mod.functions.has(local)) return member ? undefined : mod.functions.get(local);
  const binding=mod.imports.get(local);
  if (!binding) return;
  const {remote,spec}=binding;
  if (member && remote!=='*' && remote!=='require') return;
  if (!member && remote==='*') return;
  return exported(modules,findModule(modules,mod.path,spec),
    member || (remote==='require' ? 'default' : remote),depth+1);
}

function exported(modules, mod, name, depth) {
  const ref=mod?.exports.get(name);
  if (!ref || depth>12) return;
  return ref.spec ? exported(modules,findModule(modules,mod.path,ref.spec),ref.local,depth+1)
    : lookup(modules,mod,ref.local,undefined,depth+1);
}

function explore(start) {
  const reached = new Set([start]);
  let scanned = 0;
  let score = 0, clipped = false;
  for (const parent of reached) {
    for (const {target} of parent.links) {
      if (++scanned > 160) return {reached, score, clipped:true};
      if (reached.has(target)) continue;
      if (reached.size >= codeLimits.stops) { clipped=true; break; }
      reached.add(target);
      score+=parent.path!==target.path ? 3 : 1;
    }
  }
  return {reached, score, clipped};
}

function route(start) {
  const {reached,clipped}=explore(start);
  const events=[], warnings=[], visited=new Set(), names=new Map();
  const used=new Set();
  for (const fn of reached) {
    const base=fn.name.slice(0,30);
    let name=base, suffix=1;
    while (used.has(name)) name=base+' '+(++suffix);
    used.add(name);
    names.set(fn,name);
  }
  let repeated=false, cut=clipped;
  function walk(fn) {
    visited.add(fn);
    for (const {target,line,label} of fn.links) {
      if (!reached.has(target)) continue;
      if (events.length===codeLimits.steps) { cut=true; break; }
      events.push({from:names.get(fn),to:names.get(target),label,path:fn.path,line,
        targetPath:target.path,targetLine:target.line});
      if (visited.has(target)) { repeated=true; continue; }
      walk(target);
    }
  }
  walk(start);
  if (cut) warnings.push('Showing up to 8 functions and 40 calls. Select a callee to inspect its branch.');
  if (repeated) warnings.push('Each function body expands once, including shared helpers and recursion.');
  if ([...visited].some(fn=>fn.omitted))
    warnings.push('Some relative calls could not be resolved in the indexed files.');
  return {events,warnings};
}

export function analyzeCode(files) {
  if (!Array.isArray(files)) throw new TypeError('Expected an array of source files.');
  const warnings=[], modules=new Map(), handles=new Map(), entries=[];
  const encoder=new TextEncoder();
  const items=files.filter(f=>typeof f?.text==='string' && isCodePath(f.path)).map(({path,text})=>({
    path,text,size:text.length>codeLimits.fileBytes ? text.length : encoder.encode(text).length
  }));
  let skipped=0;
  for (const item of select(items,warnings)) {
    if (modules.has(item.path)) throw new Error('Duplicate source path. Choose one folder.');
    try { modules.set(item.path,readModule(item)); } catch { skipped++; }
  }
  if (skipped) warnings.push('Skipped ' + skipped + ' file(s) with unsupported syntax or too many tokens.');
  for (const mod of modules.values()) {
    for (const fn of mod.functions.values()) {
      if (!fn) continue;
      fn.links=[];
      for (const call of fn.calls) {
        const target=lookup(modules,mod,call.local,call.member);
        if (target) {
          const name=call.member ? call.local+'.'+call.member : call.local;
          fn.links.push({target,line:call.line,label:name.slice(0,120)+'()'});
        } else if (mod.imports.get(call.local)?.spec.startsWith('.')) fn.omitted=true;
      }
      if (fn.links.length) handles.set(fn.id,fn);
    }
  }
  for (const {id,name,path,line} of handles.values()) {
    entries.push({id,name,path,line,score:explore(handles.get(id)).score});
  }
  entries.sort((a,b)=>b.score-a.score || priority(a.path)-priority(b.path) || a.line-b.line);
  return {
    entries: entries.map(({id,name,path,line})=>({id,name,path,line})), warnings,
    trace(id) {
      const fn=handles.get(id);
      if (!fn) throw new Error('Select an indexed entry function.');
      return route(fn);
    }
  };
}
