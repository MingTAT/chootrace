import { compile, resolve, render, themes } from './src/index.js?v=1.2.0';
import { readChoices } from './src/report.js?v=1.2.0';
import { workspace } from './workspace.js?v=1.2.0';
import { examples } from './examples.js?v=1.2.0';

const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const source = $('source'), preview = $('mount'), seek = $('seek');
const defaults = new Map(all('[data-t]').map(el=>[el.dataset.t, el.innerHTML]).filter(([,v])=>v));
const labels = new Map(all('[data-label]').map(el=>[el.dataset.label,el.getAttribute('aria-label')]));
const zh = {
  runReplay:'导入代码或日志回放', guide:'使用说明', star:'在 GitHub 加星', title:'让流程<em>跑一遍。</em>',
  sub:'切换 Mermaid 分支，模拟超时重试，检查同一条请求发了几次。', share:'分享', save:'下载 SVG',
  bookmark:'保存', library:'我的路线', retry:'重复下单', approval:'邮件审批', steps:'步骤',
  review:'路径检查', addCheck:'+ 添加规则', report:'复制检查报告', scope:'仅统计图中消息。各路径使用当前设置的循环次数。',
  quiet:'这条路径没有消息，请切换分支或调整重试次数。', newRule:'检查消息次数', arrow:'选择箭头',
  checkInfo:'为每条路径设置允许的消息次数。实线和虚线分开统计。', max:'最多',min:'至少',equal:'正好',applyRule:'加入图表',
  savedInfo:'路线只保存在本设备的当前浏览器。清除网站数据也会删除这些副本。', routeName:'命名当前路线', saveCopy:'保存副本',
  agent:'AI 助手', cache:'缓存未命中', deploy:'部署', delivery:'点外卖',
  alpine:'山谷', sakura:'樱花', midnight:'月夜', open:'打开文件', copy:'复制源码',
  png:'当前步骤 PNG', poster:'当前步骤静态 SVG', mmd:'Mermaid 源码 (.mmd)', embed:'复制 README 嵌入代码',
  playback:'播放或暂停', step:'逐步查看', cli:'命令行', skill:'编程助手技能', feedback:'反馈问题',
  undo:'恢复上一条路线', local:'在浏览器本地绘制，无需登录，不上传图表，不跟踪访问行为。',
  hint:'点 Mermaid 粘贴自己的图，或先挑一个例子。切换分支、调整循环次数。点击步骤或未通过的规则，可跳到对应消息。', close:'关闭',
  rules:'「添加规则」会在源码中插入一行注释。每条规则统计整条路径的匹配消息。放在分支内的规则，只对经过该分支的路径生效。在 Mermaid 中编辑或删除该行即可更改规则。',
  blocks:'用 alt / else / end 区分分支，opt / end 控制可选项，loop / end 设置循环。标签只作说明，每个循环默认执行一次，多次执行时会沿用同一分支。',
  flow:'流程图按书写顺序播放。方向和节点形状不影响地图。', limits:'最多 8 站、40 条源码消息，循环展开后最多 120 步。可对比 64 条路径。暂不支持并行、便签、子图或样式。',
  how:'把图片保存为 chootrace.svg，和 README 放在同一目录，再贴入下方的 Markdown。',
  privacy:'分享链接包含完整的图表源码。得到链接的人都能读到原文。请勿在链接或导出的图片里放入私密信息。',
  copyURL:'复制链接',prev:'上一步',next:'下一步',more:'更多导出选项',seek:'播放时间',speed:'播放速度',focus:'演示模式'
};
let chinese = navigator.language.toLowerCase().startsWith('zh');
let theme = 'alpine', seconds = 2.6, svg, graph, svgText, duration = 0, step = -1;
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, valid = false;
let previous, animation, timer, model, choices = [];
let hasRun = false;
const lang = (en,cn) => chinese ? cn : en;
const localized = name => chinese && Object.hasOwn(examples,name+'-zh') ? name+'-zh' : name;
const chosen = () => Object.keys(examples).find(k=>examples[k].source.trim()===source.value.trim());

function updateStatus() {
  if (!hasRun) return;
  const m = graph.stops.length, n = graph.trips.length, kb = Math.ceil(new Blob([svgText]).size/1024);
  $('status').textContent = lang(
    `${m} station${m===1?'':'s'} · ${n} step${n===1?'':'s'} · ${kb} KB SVG`,
    `${m} 站 · ${n} 步 · ${kb} KB SVG`);
}
function translate() {
  document.documentElement.lang = lang('en','zh-CN');
  $('language').textContent = lang('中文','English');
  for (const el of all('[data-t]')) {
    const key = el.dataset.t;
    // Only UI strings from this module and the page's original markup.
    el.innerHTML = chinese ? zh[key] : defaults.get(key);
  }
  for (const el of all('[data-label]')) {
    const key = el.dataset.label;
    el.title = lang(labels.get(key),zh[key]);
    el.setAttribute('aria-label',el.title);
  }
  $('viewReplay').href='./replay.html?v=1.2.0&lang='+lang('en','zh');
  updateStatus();
  toggleLabel();
}

function notify(message) {
  clearTimeout(timer);
  $('toast').hidden = false;
  $('toast').textContent = message;
  timer = setTimeout(()=>{ $('toast').hidden=true; },3100);
}
function highlight(follow=true) {
  const style = getComputedStyle(source);
  const line = graph?.trips[step]?.line || 1;
  const height = parseFloat(style.lineHeight);
  const y = parseFloat(style.paddingTop)+(line-1)*height;
  if (follow && !source.closest('[hidden]') && document.activeElement!==source && playing &&
      (y < source.scrollTop || y + height > source.scrollTop + source.clientHeight))
    source.scrollTop = y - source.clientHeight / 2;
  const top = y - source.scrollTop;
  $('linebar').style.transform = 'translateY('+top+'px)';
  $('lines').style.transform = 'translateY('+(-source.scrollTop)+'px)';
}
function toggleLabel() {
  const label = playing ? lang('Pause','暂停') : lang('Play','播放');
  $('toggle').setAttribute('aria-label',label);
  $('toggle').title = label;
  $('toggle').querySelector('use').setAttribute('href',playing?'#icon-pause':'#icon-play');
}
// During the initial document load a paused SVG can paint the requested
// frame before getCurrentTime() catches up. Use the exact seek target then.
function seekTo(target) {
  svg.setCurrentTime(target);
  sync(target);
}
function sync(target) {
  if (!svg || !valid) return;
  const now = Math.max(0,(target ?? svg.getCurrentTime()) % duration);
  const index = Math.min(graph.trips.length-1, Math.floor(now/seconds));
  if (step!==index) {
    step = index;
    ui.highlight(step);
    highlight();
    const {from,to,text} = graph.trips[step];
    seek.setAttribute('aria-valuetext',`${step+1}. ${from} → ${to}  ${text}`);
  }
  seek.value = Math.round(now*1000/duration);
  const clock = t => Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
  const stamp = clock(now)+' / '+clock(Math.ceil(duration));
  if ($('time').textContent!==stamp) $('time').textContent=stamp;
}
function tick() {
  sync();
  if (playing && valid) animation = requestAnimationFrame(tick);
}
function setPlaying(next) {
  playing = next;
  cancelAnimationFrame(animation);
  toggleLabel();
  if (!svg || !valid) return;
  if (playing) svg.unpauseAnimations();
  else svg.pauseAnimations();
  tick();
}
function jump(delta) {
  if (!valid) return;
  setPlaying(false);
  const n = graph.trips.length;
  seekTo(((step+delta+n)%n+.48)*seconds);
}
function build(progress = 0) {
  cancelAnimationFrame(animation);
  svg?.pauseAnimations();
  const lines = source.value.split('\n').length;
  $('lines').textContent = Array.from({length:lines},(_,i)=>i+1).join('\n');
  valid = hasRun = false;
  try {
    model = compile(source.value);
    graph = resolve(model,choices);
    choices = graph.choices;
    const active = graph.trips.length > 0;
    svgText = active ? render(source.value,{theme,seconds,choices}) : '';
    step = -1;
    duration = graph.trips.length*seconds;
    const start = duration*Math.min(.99999,Math.max(0,progress));
    if (active) {
      const xml = new DOMParser().parseFromString(svgText,'image/svg+xml');
      if (xml.querySelector('parsererror')) throw new Error('Could not render SVG');
      const live = document.importNode(xml.documentElement,true);
      live.querySelector('style')?.remove();
      live.querySelector('.ct-print')?.remove();
      preview.replaceChildren(live);
      svg = live;
      svg.pauseAnimations();
      svg.setCurrentTime(start);
    } else {
      svg = null;
      preview.replaceChildren();
      $('time').textContent = '0:00';
      seek.value = 0;
    }
    preview.hidden = !active;
    $('quiet').hidden = active;
    ui.show(model,graph);
    hasRun = true;
    valid = active;
    $('status').className='';
    updateStatus();
    setPlaying(playing);
    if (active && !playing) sync(start);
  } catch (e) {
    $('review').hidden = $('scenario').hidden = true;
    $('status').className='error';
    $('status').textContent = e.message + (svg ? lang(' Showing last valid route.',' 预览保留上次有效路线。') : '');
  }
  $('linebar').hidden = !valid;
  for (const item of all('[data-export], .transport button, #seek, #speed')) item.disabled = !valid;
  for (const item of [$('share'),$('bookmark'),$('mmd'),$('more')]) item.disabled = !hasRun;
  const current = chosen()?.replace(/-zh$/,'');
  for (const el of all('[data-theme]')) el.setAttribute('aria-pressed',el.dataset.theme===theme);
  for (const el of all('[data-example]')) el.setAttribute('aria-pressed',el.dataset.example===current);
  highlight();
}
function position() {
  return valid && duration ? (svg.getCurrentTime()%duration)/duration : 0;
}
function snapshot() {
  return {source:source.value,theme,choices:choices.slice(),speed:$('speed').value};
}
function load(data, remember=true) {
  if (remember && source.value!==data.source && (!chosen() || !previous)) {
    previous=snapshot();
    $('undo').hidden=false;
  }
  source.value=data.source;
  source.scrollTop=0;
  source.scrollLeft=0;
  theme=data.theme;
  choices=data.choices || [];
  if (['0.5','1','1.5','2'].includes(data.speed)) $('speed').value=data.speed;
  seconds=2.6/Number($('speed').value);
  build(0);
  if (valid && data.step!==undefined) jumpTo(data.step);
  else if (!playing && valid) jump(0);
}
function clearHash() {
  if (location.hash) history.replaceState(null,'',location.pathname+location.search);
}
function openLink() {
  try {
    if (location.hash.length>165000) throw new Error();
    const params=new URLSearchParams(location.hash.slice(1));
    if (['zh','en'].includes(params.get('lang'))) {
      chinese=params.get('lang')==='zh';
      translate();
    }
    const name=params.get('example') || (params.has('d') ? 'agent' : localized('retry'));
    const base=Object.hasOwn(examples,name)?examples[name]:examples[localized('retry')];
    const route=params.get('d') ?? base.source;
    const selected=readChoices(params.get('choices'));
    const run=resolve(compile(route),selected);
    const speed=params.get('speed') || (name.startsWith('retry') ? '2' : '1');
    const scenery=params.get('theme');
    const frozen=params.has('step') ? Number(params.get('step')) - 1 : undefined;
    if (frozen!==undefined && (!Number.isInteger(frozen) || frozen<0 || frozen>=run.trips.length)) throw new Error();
    load({source:route,theme:themes.includes(scenery)?scenery:base.theme,choices:selected,speed,step:frozen},!!source.value);
  } catch {
    if (!source.value) load(examples[localized('retry')],false);
    notify(lang('Invalid route link.','路线链接无效。'));
  }
}
function download(blob, name) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    notify(lang('Copied to clipboard','已复制'));
  } catch {
    window.prompt(lang('Copy this text','请复制下方内容'),text);
  }
}
async function png() {
  const still = render(source.value,{theme,still:true,step,choices});
  const url=URL.createObjectURL(new Blob([still],{type:'image/svg+xml'}));
  try {
    const img=new Image();
    img.src=url;
    await img.decode();
    const canvas=document.createElement('canvas');
    canvas.width=img.naturalWidth*2;
    canvas.height=img.naturalHeight*2;
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if (!blob) throw new Error();
    download(blob,'chootrace.png');
  } catch { notify(lang('Could not save PNG. Try a static SVG.','无法保存 PNG，请尝试静态 SVG。')); }
  finally { URL.revokeObjectURL(url); }
}

function jumpTo(index) {
  if (!valid) return;
  setPlaying(false);
  seekTo((index+.48)*seconds);
}
const ui=workspace({
  lang, copy, notify, jumpTo,
  showLine() {
    if (!valid) return;
    const line=graph.trips[step].line;
    const style=getComputedStyle(source);
    source.scrollTop=Math.max(0,parseFloat(style.paddingTop)+(line-.5)*parseFloat(style.lineHeight)-source.clientHeight/2);
    highlight(false);
  },
  choose(next,index,changed) {
    // Invalid repeat counts leave all the controls usable.
    let route;
    try { route=resolve(model,next); } catch (e) { notify(e.message); return; }
    const old = graph;
    const focus = document.activeElement;
    const slot = focus.parentElement?.dataset.control ? [...focus.parentElement.children].indexOf(focus) : -1;
    clearHash();
    choices=next;
    let target=route.trips.findIndex((t,i)=>old.trips[i]?.line!==t.line);
    if (target<0) target=Math.max(0,route.trips.length-1);
    build((target+.03)/Math.max(route.trips.length,1));
    if (index!==undefined) {
      ui.tab(false);
      jumpTo(index);
      $('preview').scrollIntoView({block:'nearest'});
    } else {
      if (valid && !playing) jumpTo(target);
      if (slot!==-1) document.querySelector('[data-control="'+changed+'"]')?.children[slot]?.focus({preventScroll:true});
    }
  },
  addRule(rule) {
    const lines = source.value.split('\n');
    const header = lines.findIndex(line=>/^\s*(?:sequenceDiagram|flowchart|graph)\b/i.test(line));
    const fence = lines.findIndex(line=>/^\s*\x60{3}mermaid\s*$/i.test(line));
    lines.splice((header>=0 ? header : fence)+1,0,'  '+rule);
    const text=lines.join('\n');
    try { resolve(compile(text),choices); }
    catch (err) { $('checks').close(); notify(err.message); return false; }
    const pos=position();
    previous=snapshot();
    $('undo').hidden=false;
    clearHash();
    source.value=text;
    build(pos);
    $('review').scrollIntoView({block:'nearest'});
    notify(lang('Check added to Mermaid.','规则已加入 Mermaid 源码。'));
    return true;
  },
  saveRoute:()=>({...snapshot(),title:graph.stops.slice(0,3).map(s=>s.name).join(' → ').slice(0,64)}),
  openRoute(data) {
    try {
      resolve(compile(data.source),data.choices);
      if (!themes.includes(data.theme)) throw new Error();
      clearHash(); load(data); ui.tab(false);
    } catch { notify(lang('Cannot open this saved route.','无法打开已保存的路线。')); }
  }
});
$('language').onclick=()=>{
  const name=chosen()?.replace(/-zh$/,'');
  chinese=!chinese;
  translate();
  if (!hasRun) return;
  const pos=position();
  if (name && examples[name+'-zh'] && source.value===examples[chosen()].source) {
    source.value=examples[localized(name)].source;
    clearHash();
  }
  build(pos);
};

$('help').onclick=()=>$('guide').showModal();
for (const el of all('[data-theme]')) el.onclick=()=>{
  const p=position(); theme=el.dataset.theme; clearHash(); build(p);
};
for (const el of all('[data-example]')) el.onclick=()=>{
  clearHash(); load(examples[localized(el.dataset.example)]);
};
$('undo').onclick=()=>{
  if (previous) { clearHash(); load(previous,false); previous=null; $('undo').hidden=true; }
};
source.oninput=()=>{
  clearHash();
  try {
    const next=compile(source.value);
    if (!model || next.controls.some((c,i)=>c.kind!==model.controls[i]?.kind || c.label!==model.controls[i]?.label || c.branches.length!==model.controls[i]?.branches.length)) choices=[];
    else choices=choices.slice(0,next.controls.length);
  } catch { /* build() reports syntax errors while editing */ }
  build();
};
source.onscroll=()=>highlight(false);
$('toggle').onclick=()=>setPlaying(!playing);
$('prev').onclick=()=>jump(-1);
$('next').onclick=()=>jump(1);
seek.oninput=()=>{
  const target = Math.min(.99999,Number(seek.value)/1000);
  setPlaying(false);
  seekTo(duration*target);
};
$('speed').onchange=()=>{
  const p=position();
  seconds=2.6/Number($('speed').value);
  clearHash();
  build(p);
};
function present() {
  const active = document.body.classList.toggle('present');
  $('focus').setAttribute('aria-pressed',active);
  for (const el of all('header,.intro,.toolbar,#scenario,.editor,#review,.below,footer')) el.inert=active;
  $('focus').focus();
}
$('focus').onclick=present;
window.onkeydown=e=>{
  if (e.key==='Escape' && document.body.classList.contains('present')) { present(); return; }
  if (!valid || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || document.querySelector('dialog[open]') ||
      e.target.closest('textarea,input,select,[contenteditable]')) return;
  if (e.code==='Space' && !e.target.closest('button,a')) { e.preventDefault(); setPlaying(!playing); }
  if (e.key==='ArrowRight' || e.key==='ArrowLeft') { e.preventDefault(); jump(e.key==='ArrowRight'?1:-1); }
};
$('import').onclick=()=>$('file').click();
$('file').onchange=async e=>{
  const file=e.target.files?.[0];
  if (!file) return;
  try {
    if (file.size>65536) throw new Error('File exceeds 64 KB.');
    const data=await file.text();
    resolve(compile(data));
    clearHash(); load({source:data,theme});
    ui.tab(false);
  } catch (err) { notify(err.message); }
  finally { e.target.value=''; }
};
$('copy').onclick=()=>copy(source.value);
$('share').onclick=()=>{
  const params=new URLSearchParams({theme,speed:$('speed').value,lang:chinese?'zh':'en'});
  if (choices.length) params.set('choices',choices.join(','));
  if (valid && !playing) params.set('step',step+1);
  const name=chosen();
  if (name && examples[name].source===source.value) params.set('example',name);
  else params.set('d',source.value);
  $('shareURL').value=location.origin+location.pathname+'?v=1.2.0#'+params;
  $('sharing').showModal();
  $('shareURL').select();
};
$('copyURL').onclick=()=>{ $('sharing').close(); copy($('shareURL').value); };
$('save').onclick=()=>download(new Blob([svgText],{type:'image/svg+xml'}),'chootrace.svg');
$('exports').addEventListener('toggle',e=>{
  if(e.newState!=='open') return;
  const box=$('more').getBoundingClientRect(), el=$('exports');
  el.style.left=Math.max(6,box.right-el.offsetWidth)+'px';
  el.style.top=Math.max(6,Math.min(innerHeight-el.offsetHeight-6,box.bottom+7))+'px';
});
$('exports').onclick=e=>{
  if (!e.target.closest('button')) return;
  $('exports').hidePopover();
  if (!valid && !(hasRun && e.target.id==='mmd')) return;
  switch (e.target.id) {
    case 'png': png(); break;
    case 'poster': download(new Blob([render(source.value,{theme,still:true,step,choices})],{type:'image/svg+xml'}),'chootrace-still.svg'); break;
    case 'mmd': download(new Blob([source.value],{type:'text/plain'}),'chootrace.mmd'); break;
    case 'embed': copy('![Request route](./chootrace.svg)\n\n[Draw your own railway with ChooTrace](https://github.com/MingTAT/chootrace)'); break;
  }
};
window.addEventListener('resize',highlight);
window.addEventListener('hashchange',openLink);
translate();
openLink();
