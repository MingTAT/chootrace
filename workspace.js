import { scenarios } from './src/parse.js?v=1.2.0';
import { edgeName, ruleName, pathName, optionLabel, evidence, verdict, markdown } from './src/report.js?v=1.2.0';

const $ = id => document.getElementById(id);
const el = (tag, text = '', cls = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
function button(label, onClick, cls) {
  const b = el('button',label,cls);
  b.type = 'button';
  b.onclick = onClick;
  return b;
}

export function workspace({lang, jumpTo, choose, copy, addRule, openRoute, saveRoute, notify, showLine}) {
  const zh = () => document.documentElement.lang === 'zh-CN';
  let runs = [], edges = [], rows = [], highlighted;
  function tab(code) {
    $('sheet').hidden = !code;
    $('trace').hidden = code;
    $('stepsTab').setAttribute('aria-pressed', !code);
    $('codeTab').setAttribute('aria-pressed', code);
    if (code) { $('source').focus({preventScroll:true}); showLine(); }
    else if (highlighted) reveal(highlighted);
  }
  $('stepsTab').onclick = () => tab(false);
  $('codeTab').onclick = () => tab(true);
  function reveal(row) {
    if ($('trace').hidden) return;
    const list = $('stepList');
    if (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop - (list.clientHeight-row.offsetHeight)/2;
    }
  }
  function highlight(i) {
    if (highlighted) highlighted.removeAttribute('aria-current');
    highlighted = rows[i];
    if (highlighted) {
      highlighted.setAttribute('aria-current','true');
      reveal(highlighted);
    }
  }
  function steps(run) {
    const bad = new Set(run.checks.map(c=>c.excess).filter(v=>v!==null));
    const names = new Map(run.stops.map(stop=>[stop.id,stop.name]));
    rows = run.trips.map((trip,i)=>{
      const item = button('',()=>jumpTo(i),'hop');
      item.append(el('span',String(i+1).padStart(2,'0'),'num'),
        el('span',names.get(trip.from) + (trip.reply ? ' ⇢ ' : ' → ') + names.get(trip.to),'edge'),
        el('span',trip.text || (trip.reply ? lang('Reply','回复') : lang('Request','请求')),'caption'));
      item.title = lang('Line ','第 ') + trip.line + lang('',' 行');
      if (bad.has(i)) {
        item.classList.add('extra');
        item.append(el('span',lang('Excess','超出上限'),'mark fail'));
      }
      return item;
    });
    $('stepList').replaceChildren(...rows);
    if (!rows.length) $('stepList').append(el('p',$('quiet').textContent));
    highlight(-1);
  }

  function controls(run) {
    $('switches').replaceChildren();
    for (const c of run.controls.filter(c=>c.active)) {
      const part = el('div','','switch');
      const label = c.kind === 'alt' ? lang('Path','路径') : c.label || (c.kind === 'loop' ? lang('Repeat','次数') : lang('Optional','可选'));
      const name = label + ' · ' + lang('line ','行 ') + c.line;
      const set = value => {
        if (value === c.value) return;
        const next = run.choices.slice();
        next[c.index] = value;
        choose(next, undefined, c.index);
      };
      const group = el('div','','group');
      group.setAttribute('role','group');
      group.setAttribute('aria-label',name);
      group.dataset.control = c.index;
      part.append(el('span',label),group);
      if (c.kind === 'loop') {
        const prev = button('−',()=>set(c.value-1)), next = button('+',()=>set(c.value+1));
        prev.disabled = c.value===0;
        next.disabled = c.value===c.max;
        prev.setAttribute('aria-label',lang('Decrease ','减少') + label);
        next.setAttribute('aria-label',lang('Increase ','增加') + label);
        group.append(prev,el('output',String(c.value)),next);
      } else if (c.max > 3 || c.options.join('').length > 70) {
        const menu = el('select');
        menu.setAttribute('aria-label',name);
        c.options.forEach((_,i)=>menu.add(new Option(optionLabel(c,i,zh()),i)));
        menu.value = c.value;
        menu.onchange = () => set(Number(menu.value));
        group.append(menu);
      } else {
        for (let i=0;i<=c.max;i++) {
          const b = button(optionLabel(c,i,zh()),()=>set(i));
          b.setAttribute('aria-pressed',c.value===i);
          group.append(b);
        }
      }
      $('switches').append(part);
    }
    const signal = $('signal');
    const rule = run.checks.find(c=>!c.pass) || run.checks[0];
    signal.hidden = !rule;
    $('scenario').hidden = !rule && !$('switches').childElementCount;
    signal.onclick = null;
    if (!rule) return;
    signal.className = rule.pass ? 'pass' : 'fail';
    const relation = {'<=':lang('max','最多'),'>=':lang('min','至少'),'==':lang('exactly','正好')}[rule.op];
    const name = run.stops.find(s=>s.id === rule.to).name;
    const count = rule.from + (rule.reply ? ' ⇢ ' : ' → ') + name + ' · ' + rule.actual + lang(' sent',' 次');
    const detail = rule.pass ? lang('Pass','通过') : rule.excess!==null
      ? lang('See step ','查看第 ') + (rule.excess+1) + lang('',' 步') : lang('Missing','数量不足');
    signal.textContent = count + '  ·  ' + relation + ' ' + rule.count + '  ·  ' + detail + ' ↗';
    signal.title = ruleName(rule) + ' · ' + evidence(run,rule,zh());
    signal.onclick = () => {
      const i = rule.excess ?? rule.steps.at(-1);
      if (i === undefined) $('review').scrollIntoView({block:'center'});
      else { tab(false); jumpTo(i); $('preview').scrollIntoView({block:'nearest'}); }
    };
  }

  function results(model,run) {
    const panel = $('results');
    panel.replaceChildren();
    $('review').hidden = false;
    $('addCheck').disabled = model.checks.length >= 16;
    edges = [...new Map(model.trips.map(t=>[edgeName(t),t])).values()];
    try {
      runs = scenarios(model,run.choices);
    } catch (err) {
      runs = [];
      panel.append(el('p',err.message + lang(' Showing the current path only.',' 仅显示当前路径。')));
    }
    $('report').disabled = !runs.length;
    const passed = runs.filter(r=>verdict(r)==='pass').length;
    $('summary').textContent = !runs.length ? '' : !model.checks.length
      ? lang('Choose an arrow to check its count','选择一条箭头，检查消息次数')
      : lang(passed + ' of ' + runs.length + ' paths passed',runs.length + ' 条路径中 ' + passed + ' 条通过');
    for (const path of runs.length ? runs : [run]) {
      const selected = path.choices.every((v,i)=>v===run.choices[i]);
      const item = el('div','','result' + (selected ? ' selected' : ''));
      const pick = button('',()=>choose(path.choices,0),'routePick');
      pick.append(el('strong',pathName(path,zh())),el('small',path.trips.length + lang(' steps',' 步')));
      pick.setAttribute('aria-pressed',selected);
      item.append(pick);
      const list = el('div','','checkList');
      if (!path.checks.length) list.append(el('span',lang('No checks on this path','这条路径未设规则'),'noRule'));
      for (const rule of path.checks) {
        const b = button('',()=>choose(path.choices,rule.excess ?? rule.steps.at(-1) ?? 0),'checkResult');
        b.append(el('code',ruleName(rule)),el('span',(rule.pass ? lang('Pass','通过') : lang('Fail','未通过')) + ' · ' +
          evidence(path,rule,zh()), 'tag ' + (rule.pass?'pass':'fail')));
        list.append(b);
      }
      item.append(list);
      panel.append(item);
    }
  }

  $('report').onclick = () => copy(markdown(runs,zh()));
  $('addCheck').onclick = () => {
    $('edge').replaceChildren(...edges.map(t=>new Option(edgeName(t),edgeName(t))));
    $('count').value=1;
    $('op').value='<=';
    $('checks').showModal();
  };
  $('ruleForm').onsubmit = e => {
    e.preventDefault();
    if (addRule('%% expect ' + $('edge').value + ' ' + $('op').value + ' ' + $('count').valueAsNumber)) $('checks').close();
  };

  const key = 'chootrace.routes.v1';
  function read() {
    const items = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(items)) throw new Error();
    return items;
  }
  function error() { notify(lang('Browser storage unavailable or full. Save a .mmd file instead.','本地存储不可用或已满，请下载 .mmd 文件。')); }
  function saved() {
    const list = $('savedList');
    list.replaceChildren();
    read().forEach(entry=>{
      const row = el('div','','row');
      const load = button(entry.name,()=>{
        $('saved').close();
        openRoute(entry);
      });
      load.append(el('small',new Date(entry.date).toLocaleString()));
      const remove = button(lang('Delete','删除'),()=>{
        if (!confirm(lang('Delete this saved copy? ','删除这份本地副本？') + entry.name)) return;
        try {
          const updated = read().filter(item=>item.date!==entry.date);
          localStorage.setItem(key,JSON.stringify(updated));
          saved();
        } catch { error(); }
      },'remove');
      row.append(load,remove);
      list.append(row);
    });
    if (!list.childElementCount) list.append(el('p',lang('No routes saved yet.','尚无已保存的路线。')));
  }
  function library(write) {
    try {
      saved();
      $('saveForm').hidden = !write;
      $('saved').showModal();
      if (write) {
        $('routeName').value=saveRoute().title;
        $('routeName').select();
      }
    } catch { error(); }
  }
  $('library').onclick = () => library(false);
  $('bookmark').onclick = () => library(true);
  $('saveForm').onsubmit = e => {
    e.preventDefault();
    const name = $('routeName').value.trim();
    if (!name) { $('routeName').focus(); return; }
    try {
      const items = read();
      items.unshift({...saveRoute(),name,date:Date.now()});
      localStorage.setItem(key,JSON.stringify(items));
      $('saved').close();
      notify(lang('Saved in My routes','已保存到「我的路线」'));
    } catch { $('saved').close(); error(); }
  };
  return { tab, highlight, show(model,run) { controls(run); steps(run); results(model,run); } };
}
