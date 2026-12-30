// Coordinates are platform centres. Leave room for buildings and nameplates.
const platforms = {
  1: [[600, 384]],
  2: [[232, 316], [968, 440]],
  3: [[158, 414], [600, 275], [1042, 428]],
  4: [[142, 410], [446, 271], [754, 475], [1058, 320]],
  5: [[128, 412], [364, 274], [600, 477], [836, 274], [1072, 412]]
};

function slots(n) {
  return (platforms[n] || Array.from({ length: n }, (_, i) =>
    [130 + i * 228, i % 2 ? 472 : 284])).map(([x, y]) => ({ x, y }));
}

// Place connected stations close together and penalize crossings. Small maps
// allow an exact search with deterministic tie breaking in declaration order.
function assign(graph, points) {
  const index = new Map(graph.stops.map((s, i) => [s.id, i]));
  const pairs = new Map();
  for (const { from, to } of graph.edges ?? graph.trips) {
    const i = index.get(from), j = index.get(to);
    if (i !== j) pairs.set(Math.min(i, j) * 10 + Math.max(i, j), [i, j]);
  }
  const incoming = points.map(() => []);
  for (const [i, j] of pairs.values()) incoming[Math.max(i, j)].push(Math.min(i, j));
  const costs = points.map(p => points.map(q => {
    const distance = Math.hypot(p.x - q.x, p.y - q.y);
    return distance + distance * distance / 850;
  }));
  const side = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const edges = [], order = [];
  let best, minimum = Infinity;
  function search(i, mask, score) {
    if (score >= minimum) return;
    if (i === points.length) { minimum = score; best = order.slice(); return; }
    for (let slot = 0; slot < points.length; slot++) {
      if (mask & (1 << slot)) continue;
      let value = score + Math.abs(i - slot) * 18;
      const before = edges.length;
      for (const j of incoming[i]) {
        const a = points[slot], b = points[order[j]];
        value += costs[slot][order[j]];
        for (const [c, d] of edges) {
          if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0)
            value += 660;
        }
        edges.push([a, b]);
      }
      order[i] = slot;
      search(i + 1, mask | (1 << slot), value);
      edges.length = before;
    }
  }
  search(0, 0, 0);
  return best;
}

function route(a, b, points) {
  // A route may pass another station. Send it through the gap between
  // platforms so that a passing train never drives through the building.
  const xs = points.filter(p => p.x > a.x && p.x < b.x);
  const waypoints = [a];
  for (const p of xs) {
    const y = a.y + (b.y - a.y) * (p.x - a.x) / (b.x - a.x);
    const lane = p.y > 400 ? Math.min(y, p.y - 166) : Math.max(y, p.y + 45);
    waypoints.push({ x: p.x, y: Math.round(lane) });
  }
  waypoints.push(b);
  return waypoints;
}

export function path(points) {
  const [first, ...rest] = points;
  let d = 'M' + first.x + ' ' + first.y;
  let previous = first;
  for (const p of rest) {
    const arm = Math.round((p.x - previous.x) * 0.38);
    d += 'C' + [previous.x + arm, previous.y, p.x - arm, p.y, p.x, p.y].join(' ');
    previous = p;
  }
  return d;
}

export function layout(graph) {
  const points = slots(graph.stops.length);
  const order = assign(graph, points);
  const stops = graph.stops.map((s, i) => ({ ...s, ...points[order[i]], index: i }));
  const byId = new Map(stops.map(s => [s.id, s]));
  const tracks = new Map();
  const trips = graph.trips.map(t => {
    const a = byId.get(t.from), b = byId.get(t.to);
    const key = Math.min(a.index, b.index) * 10 + Math.max(a.index, b.index);
    if (!tracks.has(key)) {
      const through = a === b ? null : a.x < b.x ? route(a, b, points) : route(b, a, points);
      tracks.set(key, { key, through, d: through && path(through) });
    }
    const track = tracks.get(key);
    const reverse = a.x > b.x;
    const d = reverse ? path([...track.through].reverse()) : track.d;
    return { ...t, a, b, track, d, reverse };
  });
  return { width: Math.max(1200, points.at(-1).x + 130), stops, trips, tracks: [...tracks.values()] };
}
