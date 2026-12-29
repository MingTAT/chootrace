import { parse, render, themes } from './src/index.js';
import { examples } from './examples.js';

const $ = id => document.getElementById(id);
const all = selector => [...document.querySelectorAll(selector)];
const source = $('source'), preview = $('mount'), seek = $('seek');
const defaults = new Map(all('[data-t]').map(el=>[el.dataset.t, el.innerHTML]).filter(([,v])=>v));
const labels = new Map(all('[data-label]').map(el=>[el.dataset.label,el.getAttribute('aria-label')]));
const zh = {
  guide:'使用说明', star:'在 GitHub 加星', title:'让请求坐上<em>小火车。</em>',
  sub:'贴入 Mermaid 图，逐站看懂调用过程，再导出 SVG 动画。', share:'分享路线', save:'下载 SVG',
  agent:'AI 助手', cache:'缓存未命中', deploy:'部署', delivery:'点外卖',
  alpine:'山谷', sakura:'樱花', midnight:'月夜', open:'打开文件', copy:'复制源码',
  png:'当前步骤 PNG', poster:'当前步骤静态 SVG', mmd:'Mermaid 源码 (.mmd)', embed:'复制 README 嵌入代码',
  playback:'播放或暂停', step:'逐步查看', cli:'命令行', skill:'编程助手技能', feedback:'反馈问题',
  undo:'恢复上一条路线', local:'在浏览器本地绘制，无需登录，不上传图表，不跟踪访问行为。',
  hint:'每条消息派出一列火车。实线请求为金色，虚线回复为薄荷绿。遇到分支时，请选取一条实际路径。', close:'关闭',
  flow:'流程图按书写顺序播放。方向和节点形状不影响地图。', limits:'最多 8 站、40 条消息。暂不支持循环、注释块、子图或样式。地图会缩写过长的标签。',
  how:'把图片保存为 chootrace.svg，和 README 放在同一目录，再贴入下方的 Markdown。',
  privacy:'分享链接包含完整的图表源码。得到链接的人都能读到原文。请勿在链接或导出的图片里放入私密信息。',
  copyURL:'复制链接',prev:'上一步',next:'下一步',more:'更多导出选项',seek:'播放时间',speed:'播放速度',focus:'演示模式'
};
let chinese = navigator.language.toLowerCase().startsWith('zh');
let theme = 'alpine', seconds = 2.6, svg, graph, svgText, duration = 0, step = -1;
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, valid = false;
let previous, animation, timer;
const lang = (en,cn) => chinese ? cn : en;
const chosen = () => Object.keys(examples).find(k=>examples[k].source.trim()===source.value.trim());

function updateStatus() {
  if (!valid) return;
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
  updateStatus();
  toggleLabel();
}

function notify(message) {
  clearTimeout(timer);
  $('toast').hidden = false;
  $('toast').textContent = message;
  timer = setTimeout(()=>{ $('toast').hidden=true; },3100);
}
function highlight() {
  const style = getComputedStyle(source);
  const line = graph?.trips[step]?.line || 1;
  const top = parseFloat(style.paddingTop)+(line-1)*parseFloat(style.lineHeight)-source.scrollTop;
  $('linebar').style.transform = 'translateY('+top+'px)';
  $('lines').style.transform = 'translateY('+(-source.scrollTop)+'px)';
}
function toggleLabel() {
  const label = playing ? lang('Pause','暂停') : lang('Play','播放');
  $('toggle').setAttribute('aria-label',label);
  $('toggle').title = label;
  $('toggle').querySelector('use').setAttribute('href',playing?'#icon-pause':'#icon-play');
}
function sync() {
  if (!svg || !valid) return;
  const now = Math.max(0,svg.getCurrentTime() % duration);
  const index = Math.min(graph.trips.length-1, Math.floor(now/seconds));
  if (step!==index) {
    step = index;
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
  svg.setCurrentTime(((step+delta+n)%n+.48)*seconds);
  sync();
}
function build(progress = 0) {
  cancelAnimationFrame(animation);
  svg?.pauseAnimations();
  const lines = source.value.split('\n').length;
  $('lines').textContent = Array.from({length:lines},(_,i)=>i+1).join('\n');
  try {
    graph = parse(source.value);
    svgText = render(source.value,{theme,seconds});
    // Parse SVG as XML. All diagram text is escaped in the renderer.
    const xml = new DOMParser().parseFromString(svgText,'image/svg+xml');
    if (xml.querySelector('parsererror')) throw new Error('Could not render SVG');
    const live = document.importNode(xml.documentElement,true);
    // The player has explicit controls. Respect reduced motion at load by
    // starting paused. Standalone exports retain the media query and poster.
    live.querySelector('style')?.remove();
    live.querySelector('.ct-print')?.remove();
    preview.replaceChildren(live);
    svg = live;
    duration = graph.trips.length*seconds;
    step = -1;
    svg.pauseAnimations();
    svg.setCurrentTime(duration*Math.min(.99999,Math.max(0,progress)));
    valid = true;
    $('status').className='';
    updateStatus();
    setPlaying(playing);
  } catch (e) {
    valid = false;
    $('status').className='error';
    $('status').textContent = e.message + (svg ? lang(' Showing last valid route.',' 预览保留上次有效路线。') : '');
  }
  $('linebar').hidden = !valid;
  for (const item of all('[data-export], .transport button:not(#focus), #seek, #speed')) item.disabled = !valid;
  for (const el of all('[data-theme]')) el.setAttribute('aria-pressed',el.dataset.theme===theme);
  const current = chosen();
  for (const el of all('[data-example]')) el.setAttribute('aria-pressed',el.dataset.example===current);
  highlight();
}
function position() {
  return valid && duration ? (svg.getCurrentTime()%duration)/duration : 0;
}
function load(data, remember=true) {
  if (remember && source.value!==data.source && (!chosen() || !previous)) {
    previous={source:source.value,theme};
    $('undo').hidden=false;
  }
  source.value=data.source;
  source.scrollTop=0;
  source.scrollLeft=0;
  theme=data.theme;
  build(0);
  if (!playing && valid) jump(0);
}
function clearHash() {
  if (location.hash) history.replaceState(null,'',location.pathname+location.search);
}
function openLink() {
  try {
    if (location.hash.length>165000) throw new Error();
    const params=new URLSearchParams(location.hash.slice(1));
    const name=params.get('example') || 'agent';
    const base=Object.hasOwn(examples,name)?examples[name]:examples.agent;
    const route=params.get('d') ?? base.source;
    parse(route);
    const speed=params.get('speed');
    if (['0.5','1','1.5','2'].includes(speed)) $('speed').value=speed;
    seconds=2.6/Number($('speed').value);
    const scenery=params.get('theme');
    load({source:route,theme:themes.includes(scenery)?scenery:base.theme},!!svg);
  } catch {
    if (!svg) load(examples.agent,false);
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
  const still = render(source.value,{theme,still:true,step});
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

$('language').onclick=()=>{ chinese=!chinese; translate(); };
$('help').onclick=()=>$('guide').showModal();
for (const el of all('[data-theme]')) el.onclick=()=>{
  const p=position(); theme=el.dataset.theme; clearHash(); build(p);
};
for (const el of all('[data-example]')) el.onclick=()=>{
  clearHash(); load(examples[el.dataset.example]);
};
$('undo').onclick=()=>{
  if (previous) { clearHash(); load(previous,false); previous=null; $('undo').hidden=true; }
};
source.oninput=()=>{ clearHash(); build(); };
source.onscroll=highlight;
$('toggle').onclick=()=>setPlaying(!playing);
$('prev').onclick=()=>jump(-1);
$('next').onclick=()=>jump(1);
seek.oninput=()=>{
  const target = Math.min(.99999,Number(seek.value)/1000);
  setPlaying(false);
  svg.setCurrentTime(duration*target);
  sync();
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
  for (const el of all('header,.intro,.toolbar,.editor,.below,footer')) el.inert=active;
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
    parse(data);
    clearHash(); load({source:data,theme});
  } catch (err) { notify(err.message); }
  finally { e.target.value=''; }
};
$('copy').onclick=()=>copy(source.value);
$('share').onclick=()=>{
  const params=new URLSearchParams({theme,speed:$('speed').value});
  const name=chosen();
  if (name && examples[name].source===source.value) params.set('example',name);
  else params.set('d',source.value);
  $('shareURL').value=location.origin+location.pathname+'#'+params;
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
  if (!valid) return;
  switch (e.target.id) {
    case 'png': png(); break;
    case 'poster': download(new Blob([render(source.value,{theme,still:true,step})],{type:'image/svg+xml'}),'chootrace-still.svg'); break;
    case 'mmd': download(new Blob([source.value],{type:'text/plain'}),'chootrace.mmd'); break;
    case 'embed': copy('![Request route](./chootrace.svg)\n\n[Draw your own railway with ChooTrace](https://github.com/MingTAT/chootrace)'); break;
  }
};
window.addEventListener('resize',highlight);
window.addEventListener('hashchange',openLink);
translate();
openLink();
