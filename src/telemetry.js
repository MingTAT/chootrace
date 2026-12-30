// Import only a small allowlist of fields. No request bodies, headers, cookies,
// raw trace identifiers, status messages or attribute maps leave this module.
const bytes = 16 * 1024 * 1024;
const maxEvents = 10000;
const word = /^[\p{L}_][\p{L}\p{N}._-]{0,63}$/u;
const verbs = new Set(['GET','POST','PUT','DELETE','PATCH','HEAD','OPTIONS','TRACE','CONNECT']);
const resources = new Set(['document','stylesheet','image','media','font','script','texttrack',
  'xhr','fetch','prefetch','eventsource','websocket','manifest','signedexchange','ping','preflight','other']);
const invalid = type => new Error(type + ' export has no usable timed events. Check timestamps and required fields.');
const large = () => new Error('Import up to 10,000 events at once. Export a smaller capture.');
const method = s => typeof s === 'string' && verbs.has(s.toUpperCase()) ? s.toUpperCase() : null;
const list = x => Array.isArray(x) ? x : [];
const id = x => typeof x === 'string' && x.length <= 128 ? x.trim().toLowerCase() : '';
const skipped = n => n + ' incomplete or unsupported event(s) skipped.';

// Avoid passing through full URLs, queries, SQL statements and arbitrary strings.
// Hosts and short service/operation names still need review before publication.
function name(value) {
  if (typeof value !== 'string' || !word.test(value)) return null;
  if (/^(sk-|gh[pousr]_|github_pat_|eyJ)|[a-z\d]{24,}|\d{7,}/i.test(value)) return null;
  return value;
}

function operation(value, httpMethod) {
  const verb = typeof value === 'string' ? value.split(/\s/,1)[0] : '';
  return method(verb) || name(value) || method(httpMethod) ||
    (/^(SELECT|INSERT|UPDATE|DELETE|UPSERT|MERGE|CREATE|DROP)$/i.test(verb) ? verb.toUpperCase() : 'Span');
}

function httpCode(code) {
  if (typeof code === 'string' && /^\d{3}$/.test(code)) code = Number(code);
  return Number.isInteger(code) && code >= 100 && code <= 599 ? code : null;
}

function har(entries) {
  if (!Array.isArray(entries)) throw new Error('A HAR file needs a log.entries array.');
  if (entries.length > maxEvents) throw large();
  const events = [];
  for (const entry of entries) {
    if (typeof entry?.request?.url !== 'string' || typeof entry.startedDateTime !== 'string') continue;
    const start = Date.parse(entry.startedDateTime), duration = entry.time;
    if (!Number.isFinite(start) || !Number.isFinite(duration) || duration < 0) continue;
    let url;
    try { url = new URL(entry.request.url); } catch { continue; }
    if (!['http:','https:','ws:','wss:'].includes(url.protocol) || !url.hostname) continue;
    const code = httpCode(entry.response?.status);
    const failed = entry.response?.status === 0 || entry._error || entry.response?._error ||
      entry._blockedReason || code >= 400;
    const type = typeof entry._resourceType === 'string' ? entry._resourceType.toLowerCase() : '';
    const label = (method(entry.request.method) || 'HTTP') + (resources.has(type) ? ' ' + type : '');
    events.push({ from:'Browser', to:url.hostname, label, start, duration,
      status:failed ? 'error' : code ? 'ok' : 'unknown',
      info:code ? 'HTTP ' + code : failed ? 'Request failed' : 'No HTTP status' });
  }
  if (!events.length) throw invalid('HAR');
  events.sort((a,b)=>a.start-b.start);
  const first = events[0].start;
  for (const event of events) event.start -= first;
  const warnings = events.length === entries.length ? [] : [skipped(entries.length-events.length)];
  return [{ name:'HAR · ' + events[0].to, events, warnings }];
}

function attribute(attrs, key) {
  const v = list(attrs).find(a=>a?.key === key)?.value;
  return v?.stringValue ?? v?.intValue ?? v?.boolValue ?? v;
}

function statusOf(span, attrs, code) {
  const status = span.status?.code ?? attribute(attrs,'otel.status_code');
  if ([2,'2','ERROR','STATUS_CODE_ERROR'].includes(status) || [true,'true'].includes(attribute(attrs,'error')))
    return 'error';
  if ([1,'1','OK','STATUS_CODE_OK'].includes(status)) return 'ok';
  // A server-side 4xx can be expected. Preserve unset status unless this is
  // the HTTP client. Span status and the actual HTTP code are separate facts.
  if (code >= 500 || (code >= 400 && [3,'SPAN_KIND_CLIENT','client'].includes(span.kind ?? attribute(attrs,'span.kind'))))
    return 'error';
  return 'unknown';
}

function integer(x, notes) {
  if (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 2 ** 64) {
    if (!Number.isSafeInteger(x)) notes.add('Numeric timestamps may be rounded. Export nanoseconds as decimal strings.');
    return BigInt(x);
  }
  if (typeof x !== 'string' || !/^\d{1,20}$/.test(x)) return null;
  const n = BigInt(x);
  return n < (1n << 64n) ? n : null;
}

// The same trace can span multiple resources and batches. Link its parents
// only after reading every service, without joining unrelated trace IDs.
function spans(batches, jaeger) {
  const format = jaeger ? 'Jaeger' : 'OTLP';
  const groups = new Map();
  let count = 0, omitted = 0;
  function add(span, service, traceId) {
    if (++count > maxEvents) throw large();
    const key = id(traceId), spanId = id(jaeger ? span?.spanID : span?.spanId);
    if (!key || !spanId) { omitted++; return; }
    if (!groups.has(key)) groups.set(key,{ index:new Map(), notes:new Set() });
    const {index,notes} = groups.get(key);
    if (index.has(spanId)) { notes.add('Ignored duplicate span IDs.'); return; }
    const start = integer(jaeger ? span.startTime : span.startTimeUnixNano, notes);
    const end = integer(jaeger ? span.duration : span.endTimeUnixNano, notes);
    if (start === null || end === null || (!jaeger && end < start)) { omitted++; return; }
    const reference = jaeger ? list(span.references).find(r=>r?.refType === 'CHILD_OF') : null;
    const parent = id(jaeger ? reference?.spanID : span.parentSpanId);
    const attrs = jaeger ? span.tags : span.attributes;
    const code = httpCode(attribute(attrs,'http.response.status_code') ?? attribute(attrs,'http.status_code'));
    const status = statusOf(span, attrs, code);
    const to = name(service) || 'Service';
    const label = operation(jaeger ? span.operationName : span.name,
      attribute(attrs,'http.request.method') ?? attribute(attrs,'http.method'));
    if (!name(service)) notes.add('Some service names were unavailable or hidden.');
    const isExternal = reference?.traceID && id(reference.traceID) !== key;
    index.set(spanId, { start, duration:jaeger ? end : end-start, parent, isExternal,
      event:{ to, label, status, ...(code ? {info:'HTTP '+code} : {}) } });
  }
  for (const batch of batches) {
    if (jaeger) {
      if (!Array.isArray(batch?.spans)) throw new Error('Jaeger trace needs a spans array.');
      for (const span of batch.spans) {
        const pid = span?.processID;
        const process = typeof pid === 'string' && Object.hasOwn(batch.processes ?? {},pid)
          ? batch.processes[pid] : span?.process;
        add(span, process?.serviceName, span?.traceID || batch.traceID);
      }
    } else {
      if (!Array.isArray(batch?.resourceSpans)) throw new Error('OTLP needs a resourceSpans array.');
      for (const resource of batch.resourceSpans) {
        const service = attribute(resource?.resource?.attributes,'service.name');
        for (const scope of list(resource?.scopeSpans ?? resource?.instrumentationLibrarySpans))
          for (const span of list(scope?.spans)) add(span,service,span?.traceId);
      }
    }
  }
  const result = [], units = jaeger ? 1000 : 1000000;
  for (const {index, notes} of groups.values()) {
    if (!index.size) continue;
    const sorted = [...index.values()].sort((a,b)=>Number(a.start-b.start));
    const first = sorted[0].start;
    const events = sorted.map(({start,duration,parent,isExternal,event})=>{
      let from = 'Trace start';
      if (parent && !/^0+$/.test(parent)) {
        const caller = !isExternal && index.get(parent);
        from = caller ? caller.event.to : 'Missing parent';
        if (!caller) notes.add('Some parent spans were absent from this trace.');
      }
      return { from, ...event, start:Number(start-first)/units, duration:Number(duration)/units };
    });
    if (omitted) notes.add(skipped(omitted) + ' Count is for the entire file.');
    result.push({ name:format+' #'+(result.length+1)+' · '+events[0].to, events, warnings:[...notes] });
  }
  if (!result.length) throw invalid(format);
  return result;
}

// Prefer the original JSON number token where supported. Older engines can
// always read the standard decimal-string encoding without losing precision.
function revive(key,value,context) {
  if ((key === 'startTimeUnixNano' || key === 'endTimeUnixNano') &&
      typeof value === 'number' && context?.source && /^\d+$/.test(context.source)) return context.source;
  return value;
}

export function importTelemetry(text) {
  if (typeof text !== 'string') return null;
  if (text.length > bytes || new TextEncoder().encode(text).length > bytes)
    throw new Error('Telemetry import limit is 16 MiB. Export a smaller capture.');
  const source = text.trim();
  if (!/^[\[{]/.test(source)) return null;
  let data;
  try { data = JSON.parse(source, revive); }
  catch {
    // Collector file exports can be newline-delimited OTLP batches.
    if (/"resourceSpans"\s*:/.test(source)) {
      try { data = source.split(/\r?\n/).filter(line=>line.trim()).map(line=>JSON.parse(line,revive)); }
      catch { throw new Error('Invalid OTLP JSON. Export complete resourceSpans batches.'); }
    } else if (/"log"\s*:/.test(source) && /"entries"\s*:/.test(source)) {
      throw new Error('Invalid HAR JSON. Export the complete log.');
    } else return null;
  }
  if (data?.log && (Object.hasOwn(data.log,'entries') || data.log.version === '1.2')) return har(data.log.entries);
  const batches = Array.isArray(data) ? data : [data];
  if (batches.some(b=>b && Object.hasOwn(b,'resourceSpans'))) return spans(batches,false);
  const traces = Array.isArray(data?.data) ? data.data : batches;
  if (traces.some(t=>t?.traceID && (t.spans || t.processes))) return spans(traces,true);
  return null;
}
