import { analyzeCode, isCodePath, codeLimits, loadGitHub } from './src/codepath.js?v=1.2.0';
import { recordings, maxBytes, scenes, summarize, replay, time, report } from './src/replay.js?v=1.2.0';

const $ = id=>document.getElementById(id);
const all = query=>Array.from(document.querySelectorAll(query));
const query = new URLSearchParams(location.search);
let zh = (query.get('lang') || navigator.language).startsWith('zh');
const tr = (en,cn)=>zh?cn:en;
const el = (tag,txt='',cls='')=>{
  const node=document.createElement(tag);
  node.textContent=txt;
  if(cls) node.className=cls;
  return node;
};
const english=new Map(all('[data-cn]').map(node=>[node,node.textContent]));
const titles=new Map(all('[data-title]').map(node=>[node,node.title]));
let session, record, stats, pages, baseline, itemIndex=0, page=0, selected=0, errorsOnly=false;
let data, svg, progress=0, lastNow, animation, currentRows=[], task, historyStack=[];
let playing=!matchMedia('(prefers-reduced-motion: reduce)').matches;
const lang = ()=>zh?'zh':'en';
const speed = ()=>Number($('speed').value);
const isCode = ()=>!!session?.model;
const demoKey = ()=>session?.demo;
function translate() {
  document.documentElement.lang=zh?'zh-CN':'en';
  $('language').textContent=tr('中文','English');
  $('editor').href='./?v=1.2.0#lang='+lang();
  for(const [node,en] of english) node.textContent=tr(en,node.dataset.cn);
  for(const [node,en] of titles) {
    node.title=tr(en,node.dataset.title);node.setAttribute('aria-label',node.title);
  }
  $('scrub').setAttribute('aria-label',tr('Playback time','播放时间'));
  $('speed').setAttribute('aria-label',tr('Speed','速度'));
}
function loadState() {
  const params=new URLSearchParams({v:'1.2.0',lang:lang()});
  if(session?.demo) params.set('demo',session.demo);
  history.replaceState(null,'',location.pathname+'?'+params);
}
function warn(message,node=$('problem')) {
  node.textContent=message;
  node.hidden=!message;
}
async function start(fetchInput,dialog=null) {
  task?.abort();
  const work=new AbortController();task=work;
  const err=dialog?.querySelector('[role=alert]') || $('problem');
  warn('',err);warn('');
  $('busy').hidden=false;
  $('busy').textContent=tr('Reading…','正在读取…');
  for(const id of ['getCode','folderOpen','read','drop']) $(id).disabled=true;
  if(dialog) warn($('busy').textContent,err);
  try {
    const next=await fetchInput(work.signal);
    if (work.signal.aborted) return;
    const items=next.model?.entries || next.groups;
    if(!items?.length) throw new Error(tr('No resolved JS/TS calls. Try a source subfolder.','未找到可解析的 JS / TS 调用，请试试源码子目录。'));
    const preferred=next.repo?.toLowerCase()==='mingtat/chootrace'
      ?items.findIndex(e=>e.name==='render'&&e.path==='src/index.js'):-1;
    session={...next,items};
    historyStack=[]; errorsOnly=false;
    selectItem(Math.max(0,preferred));
    loadState();
    dialog?.close();
  } catch(e) {
    if(!work.signal.aborted) warn(e.message || tr('Cannot read input.','无法读取。'),err);
  } finally {
    if(task===work) {
      task=null;
      $('busy').hidden=true;
      for(const id of ['getCode','folderOpen','read','drop']) $(id).disabled=false;
    }
  }
}
function sourceModel(loaded) {
  const model=analyzeCode(loaded.files);
  return {...loaded,model,warnings:[...new Set([...(loaded.warnings||[]),...(model.warnings||[])])]};
}
async function bundled(path,signal) {
  const res=await fetch('./'+path+'?v=1.2.0',{signal,credentials:'omit'});
  if(!res.ok) throw new Error(tr('Example unavailable. Please reload.','示例暂时不可用，请刷新。'));
  return res.text();
}
function demo(key) {
  start(async signal=>{
    if(key==='source') {
      const files=await Promise.all(['src/index.js','src/parse.js','src/layout.js','src/art.js','src/stations.js','src/report.js']
        .map(async path=>({path,text:await bundled(path,signal)})));
      return sourceModel({files,repo:'MingTAT/chootrace',revision:'main',demo:key});
    }
    const text=await bundled(key==='agent'?'examples/agent-run.jsonl':'examples/checkout.json',signal);
    return {groups:recordings(text),demo:key};
  });
}
function selectItem(index) {
  itemIndex=index;
  const item=session.items[index];
  if(isCode()) {
    const route=session.model.trace(item.id);
    record={...route,name:item.name,static:true,warnings:[...new Set([...session.warnings,...route.warnings])]};
  } else record=item;
  if(!record.events.length) throw new Error(tr('No events in this selection.','当前选择没有可用事件。'));
  stats=summarize(record.events);
  pages=scenes(record.events);
  errorsOnly=false;
  labels();
  showPage(0,0,true);
}
function labels() {
  $('view').hidden=false;
  all('[data-demo]').forEach(n=>n.setAttribute('aria-pressed',n.dataset.demo===demoKey()));
  $('origin').textContent=isCode()
    ? [tr('Static calls','静态调用'),session.repo||tr('Local','本地'),session.revision==='main'?'':session.revision?.slice(0,7)].filter(Boolean).join(' · ')
    : [demoKey()?tr('Sample','模拟数据'):tr('Local file','本地文件'),record.name].join(' · ');
  $('pickers').hidden=!isCode() && session.items.length<=1;
  $('pickLabel').textContent=isCode()?tr('Entry','入口函数'):tr('Recording','运行记录');
  $('picker').replaceChildren(...session.items.map((it,i)=>new Option(isCode()?it.name+' · '+it.path+':'+it.line:it.name+' · '+it.events.length, i)));
  $('picker').value=itemIndex;
  $('upstream').hidden=historyStack.length===0;
  $('page').hidden=pages.length===1;
  $('page').replaceChildren(...pages.map(({start,end},i)=>new Option(tr('Events ','事件 ')+(start+1)+'–'+end,i)));
  $('page').value=page;
  $('chartTitle').textContent=isCode()?tr('Calls','调用路径'):tr('Timeline','时间线');
  $('errors').hidden=!stats.errors;
  $('errors').setAttribute('aria-pressed',errorsOnly);
  $('pin').hidden=isCode();
  $('note').textContent=(isCode()
    ? tr('Direct calls in source order. Branches, callbacks and runtime dispatch can differ. Code stays unexecuted.','按代码顺序展示可解析的直接调用。分支、回调和动态调用可能与实际执行不同。没有运行代码。')
    : tr('Repeated labels may represent different operations. Check names before sharing.','名称相同的调用可能对应不同操作。导出分享前请核对图中的名称。'))+
    (pages.length>1 ? tr(' SVG and Mermaid export the current scene. The report covers all scenes.',' 动画和 Mermaid 只导出当前场景，报告包含全部场景。'):'');
  const warnings=record.warnings || [];
  $('warnings').hidden=!warnings.length;
  const translations=new Map([
    ['Showing up to 8 functions and 40 calls. Select a callee to inspect its branch.','每张图最多显示 8 个函数、40 次调用。点下方函数名可继续查看。'],
    ['Each function body expands once, including shared helpers and recursion.','同一个函数体只展开一次，包括递归和多处调用的函数。'],
    ['Some relative calls could not be resolved in the indexed files.','部分相对导入的调用未能在当前文件中解析。'],
    ['Some events have no measured duration.','有些事件未记录耗时。']
  ]);
  $('warnings').textContent=warnings.map(w=>zh?translations.get(w)||w:w).join(' ');
  metrics();comparison();
}
function metrics() {
  const wrap=$('metrics');
  wrap.replaceChildren();
  function metric(key,val,target,alert=false) {
    const link=Number.isInteger(target);
    const box=el(link?'button':'div','','metric'+(link?' jump':'')+(alert?' warn':''));
    box.append(el('span',key+(link?' ↗':'')),el('strong',val));
    if(link) box.onclick=()=>jump(target);
    wrap.append(box);
  }
  if(isCode()) {
    const files=new Set(record.events.flatMap(e=>[e.path,e.targetPath]));
    metric(tr('Indexed files','索引文件'),session.files.length);
    metric(tr('Possible entries','可选入口'),session.items.length);
    metric(tr('Direct calls shown','当前调用'),stats.total);
    metric(tr('Files involved','涉及文件'),files.size);
    metric(tr('Functions','涉及函数'),new Set(record.events.flatMap(e=>[e.from,e.to])).size);
    return;
  }
  metric(tr('Elapsed','总耗时'),time(stats.elapsed));
  metric(tr('Events','事件数'),stats.total);
  metric(tr('Errors','失败'),stats.errors,stats.errors?record.events.findIndex(e=>e.status==='error'):null,stats.errors>0);
  if(record.usage) {
    metric(tr('Input tokens','输入 Token'),record.usage.input.toLocaleString());
    metric(tr('Output tokens','输出 Token'),record.usage.output.toLocaleString());
  } else metric(tr('Peak overlap','峰值并发'),stats.peak??'—');
  const repeated=stats.repeated[0];
  if(repeated) metric(tr('Most repeated','同名最多'),repeated.length+'×',repeated[1]);
  if(stats.longest!==null) metric(tr('Longest event','最长事件'),time(record.events[stats.longest].duration),stats.longest);
}
function totals() {
  return {count:stats.total,errors:stats.errors,elapsed:stats.elapsed,input:record.usage?.input,output:record.usage?.output};
}
function comparison() {
  const view=$('comparison');
  view.hidden=!baseline||isCode();
  if(view.hidden) return;
  const curr=totals();
  const fields=[['elapsed',tr('Elapsed','耗时')],['errors',tr('Errors','失败')],['count',tr('Events','事件')],['input',tr('Input tokens','输入 Token')],['output',tr('Output tokens','输出 Token')]];
  const parts=fields.filter(([k])=>Number.isFinite(curr[k])&&Number.isFinite(baseline[k])).map(([k,label])=>{
    const delta=curr[k]-baseline[k];
    return label+' '+(delta>0?'+':delta<0?'−':'')+(k==='elapsed'?time(Math.abs(delta)):Math.abs(delta));
  });
  const clear=el('button',tr('Clear','清除'));
  clear.onclick=()=>{baseline=null;comparison();};
  view.replaceChildren(el('span',tr('Compared with ','对比 ')+baseline.name+'   ·   '+parts.join('   ·   ')),clear);
}
$('pin').onclick=()=>{ baseline={name:record.name,...totals()}; comparison(); };

function showPage(index,event,reset=false) {
  const segment=pages[index];
  page=index;
  $('page').value=index;
  const list=record.events.slice(segment.start,segment.end);
  const theme=isCode()?'alpine':record.usage?'sakura':'midnight';
  const duration=Math.min(60,Math.max(10,list.length*2.4))/speed();
  data=replay(list,{theme,duration});
  const xml=new DOMParser().parseFromString(data.svg,'image/svg+xml');
  if(xml.querySelector('parsererror')) throw new Error('Cannot display this scene.');
  const drawing=document.importNode(xml.documentElement,true);
  drawing.querySelector('style')?.remove();
  drawing.querySelector('.ct-print')?.remove();
  const caption=el('div');
  caption.id='pausedCaption';caption.hidden=true;
  $('map').replaceChildren(drawing,caption);
  svg=drawing;
  svg.pauseAnimations();
  $('axis').textContent=data.plan.timed?tr('Relative timing · ','按耗时比例 · ')+time(data.plan.elapsed)
    : isCode()?tr('Source order · static','静态分析 · 代码顺序'):tr('In order · incomplete timing','按顺序回放 · 时间记录不完整');
  rows();
  lastNow=null;
  const range=data.plan.ranges[event-segment.start];
  seek(reset && playing?0:(range.begin+range.end)/2,event);
  animate();
}
function rows() {
  const wrap=el('div');
  $('rows').replaceChildren(wrap);
  const {start,end}=pages[page];
  currentRows=[];
  $('total').textContent=String(end-start);
  for(let i=start;i<end;i++) {
    const event=record.events[i], range=data.plan.ranges[i-start];
    if(errorsOnly && event.status!=='error') continue;
    const item=el('button','','event'+(event.status==='error'?' bad':''));
    const mark=event.status==='error'?'× ':'';
    const caption=isCode()?event.path+':'+event.line:event.label;
    item.append(el('span',String(i+1).padStart(2,'0'),'num'),
      el('span',event.from+' → '+event.to,'route'), el('span',caption,'action'),
      el('span',mark+(isCode()?event.label:time(event.duration)),'ms'));
    item.title=[event.from+' → '+event.to,caption,event.info].filter(Boolean).join(' · ');
    let cursor;
    if(data.plan.timed) {
      const track=el('span','','track'), bar=el('i');cursor=el('b');
      bar.style.left=range.begin*100+'%';bar.style.width=(range.end-range.begin)*100+'%';
      track.append(bar,cursor);item.append(track);
    }
    item.onclick=()=>jump(i);
    wrap.append(item); currentRows.push({item,cursor,i,range});
  }
  if(!currentRows.length) wrap.append(el('p',tr('No errors in this scene.','本场景没有错误。'),'none'));
}
function evidence() {
  const e=record.events[selected];
  $('edge').textContent=(selected+1)+'. '+e.from+' → '+e.to;
  $('state').className=e.status || '';
  $('state').textContent=isCode()?tr('Static','静态'):({ok:tr('Success','成功'),error:tr('Error','失败'),unknown:tr('Unknown','状态未知')})[e.status];
  $('offset').textContent=isCode()?e.label:[Number.isFinite(e.start)?'+'+time(e.start):'',Number.isFinite(e.duration)?tr('Duration ','耗时 ')+time(e.duration):''].filter(Boolean).join('  ·  ');
  const box=$('evidence');
  box.replaceChildren();
  if(isCode()) {
    const path=e.path, line=e.line;
    const point=el(session.repo?'a':'strong',path+':'+line);
    if(session.repo) {
      point.href='https://github.com/'+session.repo+'/blob/'+session.revision+'/'+path.split('/').map(encodeURIComponent).join('/')+'#L'+line;
      point.target='_blank';point.rel='noopener noreferrer';
    }
    box.append(point);
    const next=session.items.findIndex(it=>it.path===e.targetPath&&it.line===e.targetLine&&it.name===e.to);
    if(next>=0 && next!==itemIndex) {
      const enter=el('button',tr('Follow ','进入 ')+e.to+' →');
      enter.onclick=()=>{historyStack.push(itemIndex);selectItem(next);};
      box.append('  ·  ',enter);
    } else if(e.targetPath) box.append('  →  '+e.targetPath+':'+e.targetLine);
    const snippet=session.files.find(f=>f.path===path)?.text.split(/\r?\n/)[line-1];
    if(snippet) box.append(el('pre',snippet.trim().slice(0,260)));
  } else {
    const repeated=stats.repeated.find(group=>group.includes(selected));
    const parts=[e.label,e.info, repeated?tr('Same label ','同名调用 ')+(repeated.indexOf(selected)+1)+' / '+repeated.length:''];
    if(record.usage?.cached) parts.push(tr('Cached input tokens ','缓存输入 Token ')+record.usage.cached);
    box.textContent=parts.filter(Boolean).join('  ·  ');
  }
}

function paint(position,forced) {
  const ranges=data.plan.ranges;
  let current=-1;
  const {start}=pages[page];
  for(let j=0;j<ranges.length;j++){
    const r=ranges[j];
    if(position<r.begin||position>=r.end) continue;
    if(current<0 || (r.error && !ranges[current].error) || (r.error===ranges[current].error && r.begin>=ranges[current].begin)) current=j;
  }
  const previous=selected;
  selected=forced ?? (current<0 ? selected : current+start);
  if(previous!==selected || forced!=null) evidence();
  // A selected parent can overlap a child with a more prominent label.
  // While paused, follow the selected row on the map as well.
  const pinned=!playing && current>=0 && current+start!==selected;
  if(pinned) {
    const e=record.events[selected];
    $('pausedCaption').textContent=String(selected+1).padStart(2,'0')+'   ·   '+e.from+' → '+e.to+'   ·   '+e.label;
  }
  $('pausedCaption').hidden=!pinned;
  for(const {item,cursor,i,range} of currentRows){
    const active=position>=range.begin&&position<range.end;
    if(item.dataset.live!==String(active)) item.dataset.live=active;
    if(cursor) cursor.style.left=position*100+'%';
    const focus=selected===i;
    if(item.getAttribute('aria-current')!==String(focus)){
      item.setAttribute('aria-current',focus);
      if(focus){
        const wrap=item.parentElement;
        if(item.offsetTop<wrap.scrollTop || item.offsetTop+item.offsetHeight>wrap.scrollTop+wrap.clientHeight)
          wrap.scrollTop=item.offsetTop-wrap.clientHeight/2;
      }
    }
  }
  $('scrub').value=Math.round(position*10000);
  const stamp=data.plan.timed?time(data.plan.start+position*data.plan.elapsed):(selected+1)+' / '+stats.total;
  if($('clock').textContent!==stamp) $('clock').textContent=stamp;
}
function seek(fraction,id) {
  progress=Math.max(0,Math.min(.99999999,fraction));
  svg.setCurrentTime(progress*data.duration);
  paint(progress,id);
}
function tick(now) {
  if (!playing) return;
  if(lastNow==null || now-lastNow>=32) {
    progress=(svg.getCurrentTime()%data.duration)/data.duration;
    paint(progress);
    lastNow=now;
  }
  animation=requestAnimationFrame(tick);
}
function animate() {
  cancelAnimationFrame(animation);
  $('playShape').setAttribute('d',playing?'M8 5v14M16 5v14':'M7 4l12 8-12 8z');
  $('play').setAttribute('aria-label',playing?tr('Pause','暂停'):tr('Play','播放'));
  if(playing) { $('pausedCaption').hidden=true; svg.unpauseAnimations();animation=requestAnimationFrame(tick); }
  else svg.pauseAnimations();
}
function jump(i) {
  if(i<0 || i>=stats.total) return;
  playing=false;
  const p=pages.findIndex(s=>i>=s.start&&i<s.end);
  if(errorsOnly && record.events[i].status!=='error'){
    errorsOnly=false;$('errors').setAttribute('aria-pressed',false);rows();
  }
  if(page!==p) showPage(p,i);
  else {
    animate();
    const r=data.plan.ranges[i-pages[p].start];
    seek((r.begin+r.end)/2,i);
  }
}
function save(text,type,name) {
  const link=el('a');
  link.href=URL.createObjectURL(new Blob([text],{type}));link.download=name;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
$('saveSvg').onclick=()=>save(data.svg,'image/svg+xml','chootrace.svg');
$('downloadReport').onclick=()=>save(report(record),'text/markdown','chootrace-report.md');
$('saveMmd').onclick=()=>save(data.source,'text/plain','chootrace.mmd');
$('inEditor').onclick=()=>{
  $('mmd').value=data.source;
  $('edit').href='./?v=1.2.0#'+new URLSearchParams({lang:lang(),theme:isCode()?'alpine':'midnight',d:data.source});
  $('send').showModal();
};
$('language').onclick=()=>{
  zh=!zh;translate();
  if(record) {labels();loadState();showPage(page,selected); }
};
$('play').onclick=()=>{playing=!playing;animate();};
$('scrub').oninput=()=>{playing=false;animate();seek(Number($('scrub').value)/10000);};
$('back').onclick=()=>jump((selected+stats.total-1)%stats.total);
$('next').onclick=()=>jump((selected+1)%stats.total);
$('speed').onchange=()=>{const p=progress;showPage(page,selected);seek(p,selected);};
$('picker').onchange=()=>{historyStack=[];selectItem(Number($('picker').value));};
$('upstream').onclick=()=>{if(historyStack.length)selectItem(historyStack.pop());};
$('page').onchange=()=>{const idx=Number($('page').value);showPage(idx,pages[idx].start,true);};
$('errors').onclick=()=>{
  errorsOnly=!errorsOnly;
  $('errors').setAttribute('aria-pressed',errorsOnly);
  rows();
  if(errorsOnly) jump(record.events.findIndex(e=>e.status==='error'));
  else paint(progress,selected);
};
for(const node of all('[data-demo]')) node.onclick=()=>demo(node.dataset.demo);
for(const node of all('[data-close]')) node.onclick=()=>node.closest('dialog').close();
for(const id of ['logs','code']) {
  $(id).onclose=()=>{
    task?.abort();
    warn('',$(id).querySelector('[role=alert]'));
    $('paste').value='';
  };
}
$('repoOpen').onclick=()=>$('code').showModal();
$('logOpen').onclick=()=>$('logs').showModal();
$('drop').onclick=()=>$('file').click();
$('file').onchange=e=>{readFile(e.target.files[0]);e.target.value='';};
$('read').onclick=()=>start(async()=>({groups:recordings($('paste').value)}),$('logs'));
function readFile(file) {
  if(!file) return;
  start(async()=>{
    if(file.size>maxBytes) throw new Error(tr('Choose a file under 16 MiB.','请选择 16 MiB 以内的文件。'));
    return {groups:recordings(await file.text())};
  },$('logs').open?$('logs'):null);
}
document.addEventListener('dragover',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();if(!document.querySelector('dialog[open]'))document.body.classList.add('over');
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('over');});
document.addEventListener('drop',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();document.body.classList.remove('over');
  if($('code').open || $('send').open) return;
  readFile(e.dataTransfer.files[0]);
});
$('repoForm').onsubmit=e=>{
  e.preventDefault();
  start(async signal=>sourceModel(await loadGitHub($('repo').value,{signal})),$('code'));
};
$('folderOpen').onclick=()=>$('folder').click();
$('folder').onchange=e=>{
  const files=[...e.target.files];e.target.value='';
  if(!files.length) return;
  start(async()=>{
    const chosen=[], warnings=[];
    let bytes=0, skipped=0;
    const paths=files.map(file=>({file,path:file.webkitRelativePath?.split('/').slice(1).join('/') || file.name}))
      .filter(({path})=>isCodePath(path)).sort((a,b)=>Number(b.path.startsWith('src/'))-Number(a.path.startsWith('src/')));
    for(const {file,path} of paths) {
      if(chosen.length>=codeLimits.files || file.size>codeLimits.fileBytes || bytes+file.size>codeLimits.totalBytes) { skipped++;continue; }
      chosen.push({path,text:await file.text()});bytes+=file.size;
    }
    if(skipped)warnings.push(tr('File or size limit. Skipped ','文件数量或大小超限，跳过 ')+skipped+tr(' files.',' 个文件。'));
    return sourceModel({files:chosen,warnings});
  },$('code'));
};
window.addEventListener('keydown',e=>{
  if(!record || e.ctrlKey || e.altKey || e.metaKey || e.target.closest('input,button,a,select,textarea') || document.querySelector('dialog[open]')) return;
  if(e.code==='Space'){ e.preventDefault(); $('play').click(); }
  if(e.key==='ArrowRight') $('next').click();
  if(e.key==='ArrowLeft') $('back').click();
});
translate();
const choice=query.get('demo');
demo(['source','agent','checkout'].includes(choice)?choice:'checkout');
