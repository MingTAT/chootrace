// A deliberately small, order-preserving subset. Never infer a branch.
export const limits = { source: 16384, stops: 8, trips: 40, name: 36, message: 160 };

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

export function parse(source) {
  if (typeof source !== 'string' || source.length > limits.source)
    throw new DiagramError(0, 'Use up to 16,384 characters.');
  const stops = new Map(), trips = [];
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
    trips.push({ from, to, text: clean(text, limits.message), reply, line });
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
    const msg = s.match(message);
    if (!msg) error('Expected A->>B: message. Use one concrete path without blocks or notes.');
    trip(add(msg[1]), add(msg[3]), msg[4], msg[2].startsWith('--'));
  }
  if (!trips.length) error('Add a message like Client->>API: Get profile');
  return { stops: [...stops.values()], trips };
}
