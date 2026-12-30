// The CLI and editor use the same source IDs, branch names and check results.
export function readChoices(text) {
  if (text == null || text === '') return [];
  if (!/^\d+(,\d+)*$/.test(text) || text.length > 128)
    throw new Error('Choices must be nonnegative whole numbers separated by commas.');
  return text.split(',').map(Number);
}

export const arrow = r => r.reply ? '-->>' : '->>';
export const edgeName = r => r.from + arrow(r) + r.to;
export const ruleName = r => edgeName(r) + ' ' + r.op + ' ' + r.count;
export const verdict = run => run.checks.length ? (run.checks.every(c=>c.pass) ? 'pass' : 'fail') : 'unchecked';

export function optionLabel(c, value, zh = false) {
  if (c.kind === 'alt') {
    if (value >= c.options.length) return zh ? '跳过' : 'Skip';
    return c.options[value] || (zh ? '分支 ' : 'Branch ') + (value+1);
  }
  if (c.kind === 'opt') return value ? (zh ? '开启' : 'On') : (zh ? '关闭' : 'Off');
  return value + '×';
}

export function pathName(run, zh = false) {
  return run.controls.filter(c => c.active).map(c => {
    const picked = optionLabel(c, c.value, zh);
    return c.kind === 'alt' ? picked : (c.label || c.kind) + ' ' + picked;
  }).join(' · ') || (zh ? '当前路径' : 'Current path');
}

export function evidence(run, c, zh = false) {
  const counts = zh ? '实际 ' + c.actual + ' 次' : c.actual + ' observed';
  if (c.excess == null) return counts;
  const at = c.excess+1, line = run.trips[c.excess].line;
  return counts + (zh ? '，第 ' + at + ' 步超出上限（第 ' + line + ' 行）' : ', first excess at step ' + at + ' (line ' + line + ')');
}

function safe(value) {
  // Prevent diagram labels from turning into tags, mentions, links or table
  // separators when the user pastes a report into a Markdown review.
  return String(value).replace(/[&<>@|*_~\x60[\]\\]/g, c => '&#' + c.charCodeAt(0) + ';');
}

export function markdown(runs, zh = false) {
  const lines = zh
    ? ['### ChooTrace 路径检查', '', '| 路径 | 步数 | 规则 | 结果 |', '| --- | ---: | --- | --- |']
    : ['### ChooTrace path checks', '', '| Path | Steps | Rule | Result |', '| --- | ---: | --- | --- |'];
  for (const run of runs) {
    const prefix = '| ' + safe(pathName(run, zh)) + ' | ' + run.trips.length + ' | ';
    if (!run.checks.length) lines.push(prefix + '— | ' + (zh ? '未设规则' : 'No checks') + ' |');
    for (const rule of run.checks) {
      const status = rule.pass ? (zh ? '通过' : 'PASS') : (zh ? '未通过' : 'FAIL');
      lines.push(prefix + '\x60' + ruleName(rule) + '\x60 | ' + status + ' · ' + evidence(run, rule, zh) + ' |');
    }
  }
  lines.push('', zh ? '仅检查图中消息。每个循环按所选次数重复，循环内的分支保持不变。'
    : 'Checks cover diagram messages only. Each loop repeats the same choices at the selected count.');
  return lines.join('\n') + '\n';
}
