import { createReadStream, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeCode, isCodePath, codeLimits, loadGitHub } from './codepath.js';
import { recordings, maxBytes, scenes, sequence, replay, report } from './replay.js';

function folder(dir) {
  const files=[], warnings=[];
  let size=0, inspected=0, partial=false;
  function visit(base) {
    if (base.split('/').length>24) {partial=true; return;}
    const names=readdirSync(join(dir,base),{withFileTypes:true});
    names.sort((a,b)=>Number(b.name==='src')-Number(a.name==='src'));
    for (const entry of names) {
      if (++inspected>12000 || files.length>=codeLimits.files) { partial=true; return; }
      if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const path=base+entry.name;
      if (entry.isDirectory()) {
        if (!/^(node_modules|dist|build|coverage|vendor|out|tests?|fixtures?|docs|generated)$/i.test(entry.name)) visit(path+'/');
      } else if (entry.isFile() && isCodePath(path)) {
        const bytes=statSync(join(dir,path)).size;
        if (bytes>codeLimits.fileBytes || size+bytes>codeLimits.totalBytes) {partial=true;continue;}
        files.push({path,text:readFileSync(join(dir,path),'utf8')});
        size+=bytes;
      }
    }
  }
  visit('');
  if (partial) warnings.push('Only a subset of this directory was scanned.');
  return {files,warnings};
}

function pick(value,items,label) {
  if (!/^[1-9]\d*$/.test(value??'1') || !(items[Number(value??1)-1]))
    throw new Error('Invalid '+label+'. Choose 1–'+items.length+'.');
  return items[Number(value??1)-1];
}

// stdin and named pipes have no trustworthy size. Bound bytes before
// decoding, including when a multibyte character crosses a chunk boundary.
async function readRecording(file) {
  const input = !file || file === '-' ? process.stdin : createReadStream(file);
  const chunks = [];
  let size = 0;
  for await (const chunk of input) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new Error('Choose a recording under 16 MiB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size).toString('utf8');
}

export async function runImport(file,opts) {
  if (!!opts.code === !!opts.replay) throw new Error('Choose either --code or --replay.');
  if (opts.check || opts.all || opts.still!==undefined || opts.choices!==undefined || opts.seconds!==undefined)
    throw new Error('Export --format mermaid before using diagram-specific options.');
  if (opts.code && (!file || file==='-' || opts.record || opts['fail-on-error'])) throw new Error('Pass a directory or https://github.com/owner/repo with --code.');
  if (opts.replay && opts.entry) throw new Error('Use --entry with --code.');
  const format=opts.json?'json':opts.format??'svg';
  if (!['json','mermaid','svg','report'].includes(format)) throw new Error('Choose svg, mermaid, report or json.');
  let record;
  if (opts.code) {
    const loaded=/^https:\/\/github\.com\//i.test(file) ? await loadGitHub(file,{signal:AbortSignal.timeout(30000)}) : folder(file);
    const model=analyzeCode(loaded.files);
    if (!model.entries.length) throw new Error('No resolved JS/TS calls. Try a smaller source directory.');
    if (opts.list) return model.entries.map(e=>e.id).join('\n')+'\n';
    const found=opts.entry ? model.entries.filter(e=>e.id===opts.entry || e.name===opts.entry) : model.entries.slice(0,1);
    if (found.length!==1) throw new Error('Choose one unambiguous function name or ID from --list.');
    const trace=model.trace(found[0].id);
    record={...trace,name:found[0].id,static:true,revision:loaded.revision,
      warnings:[...new Set([...loaded.warnings,...model.warnings,...trace.warnings])]};
  } else {
    const groups=recordings(await readRecording(file));
    if (opts.list) return groups.map((r,i)=>(i+1)+'  '+r.name+'  ('+r.events.length+')').join('\n')+'\n';
    record=pick(opts.record,groups,'record');
    if (!opts.record && groups.length>1) console.error('Showing recording 1 of '+groups.length+'. Select another with --record N.');
  }
  if (opts['fail-on-error'] && record.events.some(e=>e.status==='error')) process.exitCode=2;
  for (const line of record.warnings || []) console.error('chootrace: '+line);
  if (format==='json' || format==='report') {
    if (opts.scene) throw new Error('JSON and reports cover the full recording. Omit --scene.');
    return format==='json' ? JSON.stringify(record,null,2)+'\n' : report(record);
  }
  const chunks=scenes(record.events);
  if (chunks.length>1 && !opts.scene) throw new Error('Recording spans '+chunks.length+' scenes. Choose --scene N or --format report.');
  const {start,end}=pick(opts.scene,chunks,'scene');
  const events=record.events.slice(start,end);
  return format==='mermaid' ? sequence(events) : replay(events,{theme:opts.theme}).svg;
}
