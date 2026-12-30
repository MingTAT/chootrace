// Parse once, then replay explicit choices. Conditions are labels, never code.
export const limits = { source: 16384, stops: 8, trips: 40, name: 36, message: 160, controls: 24, checks: 16, repeats: 10, steps: 120, paths: 64 };

export class DiagramError extends Error {
  constructor(line, message) {
    super(line ? 'Line ' + line + ': ' + message : message);
    this.name = 'DiagramError';
    this.line = line;
  }
}

const id = '[\\p{L}\\p{N}_][\\p{L}\\p{N}_.-]*?';
const declaration = new RegExp('^(?:participant|actor)\\s+(' + id + ')(?:\\s+as\\s+(.+))?$', 'iu');
const message = new RegExp('^(' + id + ')\\s*(--?>>?|--?\\))\\s*[+-]?(' + id + ')(?:\\s*:\\s*(.*))?$', 'u');
const node = new RegExp('^(' + id + ')(?:\\s*(?:\\[([^\\]]+)\\]|\\(([^)]+)\\)|\\{([^}]+)\\}))?(?=\\s*(?:-->|==>|-\\.->|$))','u');
const header = /^(?:flowchart|graph)(?:\s+(LR|RL|TD|TB|BT))?$/i;

const expectation = new RegExp('^(' + id + ')\\s*(--?>>)\\s*(' + id + ')\\s*(<=|==|>=)\\s*(\\d{1,3})$', 'u');

export function compile(source) {
  if (typeof source !== 'string' || source.length > limits.source)
    throw new DiagramError(0, 'Use up to 16,384 characters.');
  const stops = new Map(), trips = [], controls = [], checks = [], body = [], stack = [];
  let current = body;
  let line = 0, mode = '', fenced = false, closed = false;
  const error = text => { throw new DiagramError(line, text); };
  function clean(s, max) {
    const value = s.trim().replace(/^"([\s\S]*)"$/, '$1').replace(/<br\s*\/?\s*>/gi, ' ');
    if (/[^\u0009\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value))
      error('Remove control characters.');
    if (Array.from(value).length > max) error('Shorten this text to ' + max + ' characters.');
    return value;
  }
  function add(key, label) {
    const name = clean(label || key, limits.name);
    if (!name) error('Give this station a name.');
    if (!stops.has(key) || label) stops.set(key, { id: key, name });
    if (stops.size > limits.stops) error('Split this diagram into routes of up to 8 stations.');
    return key;
  }
  function trip(from, to, text = '', reply = false) {
    if (trips.length >= limits.trips) error('Use up to 40 messages.');
    const item = { from, to, text: clean(text, limits.message), reply, line };
    trips.push(item);
    current.push(item);
  }
  function chain(s) {
    function takeNode() {
      const match = s.match(node);
      if (!match) error('Use A[Name] -->|message| B, one path per line.');
      s = s.slice(match[0].length).trimStart();
      return add(match[1], match[2] || match[3] || match[4]);
    }
    let from = takeNode();
    while (s) {
      const link = s.match(/^(-->|==>|-\.->)\s*(?:\|([^|]*)\|\s*)?/);
      if (!link) error('Expected an arrow such as --> or -.->');
      s = s.slice(link[0].length);
      const to = takeNode();
      trip(from, to, link[2], link[1] === '-.->');
      from = to;
    }
  }

  for (const raw of source.split(/\r\n?|\n/)) {
    line++;
    const s = raw.trim().replace(/;$/, '').trim();
    if (/^%%\s*expect(?:\s|$)/.test(s)) {
      if (closed) error('Put checks inside the diagram.');
      if (checks.length >= limits.checks) error('Use up to 16 checks.');
      const m = s.replace(/^%%\s*expect\s*/, '').match(expectation);
      if (!m) error('Use %% expect API->>Kitchen <= 1');
      const [, from, arrow, to, op, count] = m;
      const rule = { from, to, reply: arrow.startsWith('--'), op, count: Number(count), line };
      checks.push(rule);
      current.push({ kind: 'check', rule });
      continue;
    }
    if (!s || s.startsWith('%%')) continue;
    if (!mode && !fenced && /^\x60{3}mermaid$/i.test(s)) { fenced = true; continue; }
    if (fenced && !closed && /^\x60{3}$/.test(s)) { closed = true; continue; }
    if (closed) error('Paste a single Mermaid block.');
    if (!mode) {
      if (/^sequenceDiagram$/i.test(s)) { mode = 'sequence'; continue; }
      if (header.test(s)) { mode = 'flow'; continue; }
      mode = s.includes('-->') && !s.includes('-->>') && !s.includes(':') ? 'flow' : 'sequence';
    }
    if (mode === 'flow') { chain(s); continue; }
    if (/^autonumber$/i.test(s)) continue;
    const actor = s.match(declaration);
    if (actor) { add(actor[1], actor[2]); continue; }
    const block = s.match(/^(alt|opt|loop)(?:\s+(.+))?$/i);
    if (block) {
      if (controls.length >= limits.controls) error('Use up to 24 decision or repeat blocks.');
      const kind = block[1].toLowerCase(), label = clean(block[2] || '', limits.message);
      const group = { kind, index: controls.length, label, line, branches: [{ label, body: [] }] };
      controls.push(group);
      current.push(group);
      stack.push({ group, parent: current });
      current = group.branches[0].body;
      continue;
    }
    const other = s.match(/^else(?:\s+(.+))?$/i);
    if (other || /^end$/i.test(s)) {
      const frame = stack.at(-1);
      if (!frame || (other && frame.group.kind !== 'alt')) error(other ? 'Expected an alt before else.' : 'Unexpected end.');
      if (!current.some(item => item.kind !== 'check')) error('Empty branch. Add a message or use opt for a skippable block.');
      if (other) {
        current = [];
        frame.group.branches.push({ label: clean(other[1] || '', limits.message), body: current });
      } else {
        current = stack.pop().parent;
      }
      continue;
    }
    const msg = s.match(message);
    if (!msg) error('Expected A->>B: message. Supported blocks are alt, opt and loop.');
    trip(add(msg[1]), add(msg[3]), msg[4], msg[2].startsWith('--'));
  }
  if (stack.length) throw new DiagramError(stack.at(-1).group.line, 'Missing end for this block.');
  for (const rule of checks) {
    if (!stops.has(rule.from) || !stops.has(rule.to))
      throw new DiagramError(rule.line, 'Use participant IDs in checks. Declare both stations.');
  }
  if (!trips.length) error('Add a message like Client->>API: Get profile');
  return { stops: [...stops.values()], trips, controls, body, checks };
}

function control(group, value) {
  const { index, line, kind, label, branches } = group;
  const options = kind === 'alt' ? branches.map(b => b.label) : [];
  const max = kind === 'loop' ? limits.repeats : Math.max(1, options.length - 1);
  const initial = kind === 'alt' ? 0 : 1;
  if (value === undefined) value = initial;
  if (!Number.isInteger(value) || value < 0 || value > max)
    throw new DiagramError(line, 'Choice must be an integer from 0 to ' + max + '.');
  return { index, line, kind, label, options, value, max, active: false };
}

function inspect(rule, trips) {
  const steps = [];
  trips.forEach((t, i) => {
    if (t.from === rule.from && t.to === rule.to && t.reply === rule.reply) steps.push(i);
  });
  const actual = steps.length, { op, count } = rule;
  const pass = op === '<=' ? actual <= count : op === '>=' ? actual >= count : actual === count;
  const excess = !pass && actual > count ? steps[count] : null;
  return { ...rule, actual, pass, steps, excess };
}

export function resolve(model, choices = []) {
  if (!Array.isArray(choices) || choices.length > model.controls.length)
    throw new DiagramError(0, 'Provide at most one choice per block, in source order.');
  const controls = model.controls.map((g, i) => control(g, choices[i]));
  const enabled = [];
  function visit(nodes) {
    const result = [];
    for (const item of nodes) {
      if (!item.kind) { result.push(item); continue; }
      if (item.kind === 'check') { enabled.push(item.rule); continue; }
      const c = controls[item.index];
      c.active = true;
      const branch = item.branches[c.kind === 'alt' ? c.value : 0];
      const times = c.kind === 'alt' ? 1 : c.value;
      if (!times || !branch) continue;
      // A loop replays the same set of choices. Compute it only once, even
      // for deeply nested loops that ultimately contribute no messages.
      const slice = visit(branch.body);
      if (result.length + times * slice.length > limits.steps)
        throw new DiagramError(c.line, 'Over 120 steps. Reduce the repeat count.');
      for (let i = 0; i < times; i++) result.push(...slice);
    }
    if (result.length > limits.steps) throw new DiagramError(0, 'Over 120 steps. Reduce the repeat count.');
    return result;
  }
  const trips = visit(model.body);
  const checks = enabled.map(rule => inspect(rule, trips));
  return {
    stops: model.stops, trips, controls, checks, choices: controls.map(c => c.value),
    // Keep stations in the same place when switching paths.
    edges: model.trips.map(({from, to}) => ({from, to}))
  };
}

export function parse(source, { choices } = {}) {
  return resolve(compile(source), choices);
}

// Enumerate only reachable alternatives. Loops use the chosen count, not a
// speculative range. Refuse to report incomplete coverage as a passing run.
export function scenarios(model, choices = []) {
  const base = resolve(model, choices);
  const runs = [];
  function visit(values, start) {
    const run = resolve(model, values);
    const c = run.controls.find(c => c.active && c.index >= start && c.kind !== 'loop');
    if (!c) {
      if (runs.length >= limits.paths) throw new DiagramError(0, 'More than 64 paths. Split the diagram to compare all paths.');
      runs.push(run);
      return;
    }
    for (let i = 0; i <= c.max; i++) {
      const next = values.slice();
      next[c.index] = i;
      visit(next, c.index + 1);
    }
  }
  visit(base.choices, 0);
  return runs;
}
