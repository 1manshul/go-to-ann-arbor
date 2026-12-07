import { CROSSWALK } from './road-network.js';
import { alongOpenSpan } from './terrain.js';

// Lazily connected sidewalk tracks; junctions stay on the same curb island. Crosswalk tracks are separate,
// and pedestrian-system.js checks traffic permissions before entering them.
function createPedestrianRoutes({ walkable, onSidewalk }, blockAt, trails = null) {
  const sidewalks = new Map(), crossings = new Map(), junctions = new Map(), connections = new WeakMap();
  const point = (track, end) => ({ x: track.ax + track.ux * track.len * end, z: track.az + track.uz * track.len * end });
  const segment = (a, b, extra = {}) => {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    return { ax: a.x, az: a.z, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len,
      len, node: null, side: 0, line: 0, trail: false, ...extra };
  };

  function clear(a, b, block = null) {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)), ux = (b.x - a.x) / (steps || 1), uz = (b.z - a.z) / (steps || 1);
    let x = a.x, z = a.z;
    for (let i = 0; i <= steps; i++) {
      const nx = a.x + (b.x - a.x) * i / (steps || 1), nz = a.z + (b.z - a.z) * i / (steps || 1);
      // (Lamp: not in the air along a bridge's open span: terrain.js)
      if (steps && alongOpenSpan(nx, nz, ux, uz, 4)) return false;
      if (!walkable(Math.min(x, nx) - 0.4, Math.max(x, nx) + 0.4, Math.min(z, nz) - 0.4, Math.max(z, nz) + 0.4)) return false;
      if (block && blockAt(nx, nz) !== block) return false;
      x = nx; z = nz;
    }
    return true;
  }

  // A two-way road is a pair of directed edges along one centerline (one-way roads have a single edge): both share one
  // set of sidewalks, laid out along the first of the pair asked for
  const twins = new Map();
  function twin(e) {
    if (!twins.has(e)) twins.set(e, e.to.out.find((o) => o.to === e.from && o.dx * e.dx + o.dz * e.dz < -0.99) || null);
    return twins.get(e);
  }

  function along(e) {
    if (sidewalks.has(e)) return sidewalks.get(e);
    const other = twin(e);
    if (other && sidewalks.has(other)) {
      sidewalks.set(e, sidewalks.get(other));
      return sidewalks.get(e);
    }
    const result = [];
    sidewalks.set(e, result);
    if (other) sidewalks.set(other, result);
    // (Lamp: none along a freeway or its ramps, which have no sidewalks: road-network.js `freeway`)
    if (e.freeway) return result;
    // Two walking lines on each side leave room for people to pass or stop together.
    for (const sign of [-1, 1]) {
      for (const inset of [1.7, 2.8]) {
        const off = sign * (e.half + inset);
        const a = { x: e.sx + e.rx * off, z: e.sz + e.rz * off };
        const b = { x: a.x + e.dx * e.len, z: a.z + e.dz * e.len };
        const block = blockAt(a.x, a.z);
        // (no walking along a road's median: it's crossed at a crosswalk, not walked)
        if (!block || block.median || blockAt(b.x, b.z) !== block) continue;
        if (!e.general && (!onSidewalk(a.x, a.z) || !onSidewalk(b.x, b.z))) continue;
        const points = clear(a, b, block) ? [a, b] : detour(a, b, block);
        for (let i = 1, previous = null; i < points.length; i++) {
          const track = segment(points[i - 1], points[i], { edge: e, from: e.from, to: e.to, block });
          if (previous) { previous.after = track; track.before = previous; }
          result.push(track);
          previous = track;
        }
      }
    }
    return result;
  }

  // Each crossing track runs along its road's lateral axis (clx, clz: the way traffic.js measures a lane's place on a
  // crosswalk), from 2 m of curb on one side to 2 m on the other, and carries its road's right-of-way group (which
  // WALK it waits for)
  function across(n) {
    if (crossings.has(n)) return crossings.get(n);
    const result = [];
    crossings.set(n, result);
    if (!n.signal) return result;
    if (!n.general) {
      for (let side = 0; side < 4; side++) {
        const road = n.road[side];
        if (!road) continue;
        const avenue = side >= 2, sign = side % 2 === 0 ? 1 : -1;
        for (const line of avenue ? [sign * 0.75] : [-0.75, 0.75]) {
          const a = { x: avenue ? road.x0 - road.half - 2 : n.x + sign * (n.hx + 1.25) + line,
            z: avenue ? n.z + sign * (n.hz + 1.25) + line : road.z0 - road.half - 2 };
          const len = road.half * 2 + 4;
          const b = { x: a.x + (avenue ? len : 0), z: a.z + (avenue ? 0 : len) };
          if (!onSidewalk(a.x, a.z) || !onSidewalk(b.x, b.z) || !clear(a, b)) continue;
          result.push(segment(a, b, { node: n, side, line, from: n, to: n, clx: avenue ? 1 : 0, clz: avenue ? 0 : 1, group: avenue ? 0 : 1 }));
        }
      }
    }
    // Lamp: a centreline junction (all of Ann Arbor's) crosses each road's arm in the 2.5 m between its stop line and
    // the junction, as its painted crosswalk is. An arm that merges or forks with another (within 20°) has no clean
    // place to cross and is left out; so is any whose ends are not on a curb island or whose way over is blocked.
    for (const arm of n.arms || []) {
      if (arm.side < 4 || arm.lead !== arm || n.arms.some((b) => b !== arm && b.lead === arm)) continue;
      const road = arm.in || arm.out;
      if (road?.freeway) continue; // (Lamp: no crosswalk over a freeway's carriageway or ramp)
      if (!road || road.clx === undefined) continue;
      // how far out along the arm its stop lines are: the crosswalk lies just inside the nearer
      let back = Infinity;
      if (arm.in) back = Math.hypot(arm.in.sx + arm.in.dx * arm.in.len - n.x, arm.in.sz + arm.in.dz * arm.in.len - n.z);
      if (arm.out) back = Math.min(back, Math.hypot(arm.out.sx - n.x, arm.out.sz - n.z));
      if (!(back > CROSSWALK + 1)) continue;
      const half = arm.half + 2;
      for (const line of [-0.6, 0.6]) {
        const out = back - CROSSWALK * 0.5 + line;
        const cx = n.x + arm.ux * out, cz = n.z + arm.uz * out;
        const a = { x: cx - road.clx * half, z: cz - road.clz * half };
        const b = { x: cx + road.clx * half, z: cz + road.clz * half };
        if (!blockAt(a.x, a.z) || !blockAt(b.x, b.z) || blockAt(a.x, a.z) === blockAt(b.x, b.z) || !clear(a, b)) continue;
        result.push(segment(a, b, { node: n, side: arm.side, line, from: n, to: n, clx: road.clx, clz: road.clz, group: arm.group }));
      }
    }
    return result;
  }

  function ports(n) {
    if (junctions.has(n)) return junctions.get(n);
    const result = [], seen = new Set();
    junctions.set(n, result);
    for (const e of [...n.in, ...n.out]) {
      for (const track of along(e)) {
        if (seen.has(track)) continue;
        seen.add(track);
        const end = track.from === n ? 0 : 1; // (the track runs along whichever edge of a two-way pair laid it out)
        if (!(end ? track.after : track.before)) result.push({ track, end });
      }
    }
    for (const track of across(n)) result.push({ track, end: 0 }, { track, end: 1 });
    return result;
  }

  // Stay in the sidewalk band even where angled building colliders are deliberately omitted from the road graph.
  function cornerClear(a, b, block, sidewalk = false) {
    if (!clear(a, b, block)) return false;
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z));
    for (let i = 0; i <= steps; i++) {
      const x = a.x + (b.x - a.x) * i / (steps || 1), z = a.z + (b.z - a.z) * i / (steps || 1);
      if (sidewalk && !onSidewalk(x, z)) return false;
      let distance = Infinity;
      for (let j = 0, k = block.poly.length - 1; j < block.poly.length; k = j++) {
        const p = block.poly[j], q = block.poly[k], dx = q.x - p.x, dz = q.z - p.z;
        const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz || 1)));
        distance = Math.min(distance, Math.hypot(x - p.x - dx * t, z - p.z - dz * t));
      }
      if (distance > 4) return false;
    }
    return true;
  }

  // Search a small sidewalk strip only when its usual walking line is blocked. The edge keeps the result.
  function detour(a, b, block) {
    const len = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / len, uz = (b.z - a.z) / len;
    const rows = Math.max(2, Math.ceil(len / 2)), width = 9, middle = 4;
    const step = len / rows;
    const sidewalkClear = (p, q) => cornerClear(p, q, block, true);
    if (!sidewalkClear(a, a) || !sidewalkClear(b, b)) return [];
    const lead = Math.min(8, len / 3);
    for (const offset of [0.6, -0.6, 1.2, -1.2]) {
      const c = { x: a.x + ux * lead - uz * offset, z: a.z + uz * lead + ux * offset };
      const d = { x: b.x - ux * lead - uz * offset, z: b.z - uz * lead + ux * offset };
      if (sidewalkClear(c, d) && sidewalkClear(a, c) && sidewalkClear(d, b)) return [a, c, d, b];
    }
    let previous = Array.from({ length: width }, (_, j) => j === middle ? { ...a, cost: 0, previous: null } : null);
    for (let i = 1; i <= rows; i++) {
      const row = new Array(width).fill(null);
      for (let j = 0; j < width; j++) {
        if (i === rows && j !== middle) continue;
        const offset = (j - middle) * 0.6;
        const p = { x: a.x + ux * step * i - uz * offset, z: a.z + uz * step * i + ux * offset,
          cost: Infinity, previous: null };
        if (!sidewalkClear(p, p)) continue;
        for (let k = Math.max(0, j - 1); k <= Math.min(width - 1, j + 1); k++) {
          const q = previous[k];
          if (!q) continue;
          const cost = q.cost + Math.hypot(p.x - q.x, p.z - q.z) + Math.abs(offset) * 0.02;
          if (cost >= p.cost || !sidewalkClear(q, p)) continue;
          p.cost = cost; p.previous = q;
        }
        if (p.previous) row[j] = p;
      }
      if (!row.some(Boolean)) return [];
      previous = row;
    }
    let end = previous[middle];
    if (!end) return [];
    const points = [];
    while (end) { points.push(end); end = end.previous; }
    points.reverse();
    // Remove collinear samples before the longer visibility checks.
    const corners = [points[0]];
    for (let i = 1; i < points.length - 1; i++) {
      const p = corners[corners.length - 1], q = points[i], r = points[i + 1];
      if (Math.abs((q.x - p.x) * (r.z - q.z) - (q.z - p.z) * (r.x - q.x)) > 1e-6) corners.push(q);
    }
    corners.push(points[points.length - 1]);
    const result = [corners[0]];
    for (let i = 2; i < corners.length; i++) {
      if (!sidewalkClear(result[result.length - 1], corners[i])) result.push(corners[i - 1]);
    }
    result.push(corners[corners.length - 1]);
    return result;
  }

  function links(track, dir) {
    let ends = connections.get(track);
    if (!ends) connections.set(track, ends = []);
    const end = dir > 0 ? 1 : 0;
    if (ends[end]) return ends[end];
    const result = ends[end] = [];
    const continuation = end ? track.after : track.before;
    if (continuation) { result.push([{ track: continuation, dir }]); return result; }
    const n = end ? track.to : track.from;
    if (!n) return result;
    const a = point(track, end), block = blockAt(a.x, a.z);
    if (!block) return result;
    for (const port of ports(n)) {
      const next = port.track, nextDir = port.end ? -1 : 1;
      if (next === track) continue;
      const b = point(next, port.end), distance = Math.hypot(b.x - a.x, b.z - a.z);
      if (distance > 32 || blockAt(b.x, b.z) !== block) continue;
      const path = [];
      if (distance > 0.01) {
        if (cornerClear(a, b, block)) {
          path.push({ track: segment(a, b), dir: 1 });
        } else {
          // Meeting the two offset sidewalk lines rounds the curb instead of cutting diagonally through a lot.
          const ax = track.ux * dir, az = track.uz * dir, bx = next.ux * nextDir, bz = next.uz * nextDir;
          const cross = ax * bz - az * bx;
          if (Math.abs(cross) < 0.2) continue;
          const t = ((b.x - a.x) * bz - (b.z - a.z) * bx) / cross;
          const c = { x: a.x + ax * t, z: a.z + az * t };
          if (t < 0 || t > 20 || (b.x - c.x) * bx + (b.z - c.z) * bz < 0 || Math.hypot(b.x - c.x, b.z - c.z) > 20) continue;
          if (!cornerClear(a, c, block) || !cornerClear(c, b, block)) continue;
          if (t > 0.01) path.push({ track: segment(a, c), dir: 1 });
          if (Math.hypot(b.x - c.x, b.z - c.z) > 0.01) path.push({ track: segment(c, b), dir: 1 });
        }
      }
      path.push({ track: next, dir: nextDir });
      result.push(path);
    }
    return result;
  }

  function next(track, dir, goalX, goalZ, penalty = null) {
    let best = null, bestScore = -Infinity;
    const a = point(track, dir > 0 ? 1 : 0);
    const gx = goalX - a.x, gz = goalZ - a.z, distance = Math.hypot(gx, gz) || 1;
    for (const path of track.trail ? trailLinks(track, dir) : links(track, dir)) {
      const last = path[path.length - 1], target = last.track;
      const ux = target.ux * last.dir, uz = target.uz * last.dir;
      const back = ux * track.ux * dir + uz * track.uz * dir < -0.8;
      const score = (ux * gx + uz * gz) / distance + Math.random() * 0.7 - (back ? 2 : 0) - (penalty ? penalty(path) : 0);
      if (score > bestScore) { best = path; bestScore = score; }
    }
    return best;
  }

  // Lamp: a step aside stays on the person's own curb island, within 4 m of its edge and clear of anything standing
  // there (cornerClear); most of Ann Arbor's islands have no curb rectangle for onSidewalk to find, as along() allows
  function canDodge(p, offset) {
    const target = { x: p.ax + p.ux * p.t + p.uz * offset, z: p.az + p.uz * p.t - p.ux * offset };
    // (off a park path, onto the grass either side: clear of whatever stands there)
    if (p.trail) return Math.abs(offset) < 3 && clear(p, target);
    const block = blockAt(p.x, p.z);
    return !!block && cornerClear(p, target, block);
  }

  // Lamp: the walks through the parks, the woods and the campus lawns (GEO.trails: [kind, width, x, z, ...], kinds 0
  // paved, 1 dirt, 2 asphalt; boardwalks and steps left out), as walk-only tracks of their own: each polyline a chain
  // of segments (before/after), and at either end of it a way on into any other path with a point within 3 m (OSM's
  // ways meet at shared nodes, ends or mid-way). Nothing joins them to the sidewalks: a park's walkers stay in it.
  // Built on first use; trailsNear finds the segments round a point from a 64 m grid.
  const TRAIL_CELL = 64, JOIN = 3;
  let trailGrid = null, pointGrid = null;
  const cellKey = (ix, iz) => ix * 100003 + iz;
  function buildTrails() {
    trailGrid = new Map(); pointGrid = new Map();
    const push = (grid, k, v) => { let c = grid.get(k); if (!c) grid.set(k, (c = [])); c.push(v); };
    for (const t of trails || []) {
      if (t.length < 6 || t[0] > 2) continue;
      const kind = t[0], chain = [];
      let previous = null;
      for (let i = 4; i < t.length; i += 2) {
        const a = { x: t[i - 2], z: t[i - 1] }, b = { x: t[i], z: t[i + 1] };
        if (Math.hypot(b.x - a.x, b.z - a.z) < 0.05) continue;
        const track = segment(a, b, { trail: true, kind, width: t[1], chain, index: chain.length });
        if (previous) { previous.after = track; track.before = previous; }
        chain.push(track);
        previous = track;
        // every segment in each cell it passes through
        const steps = Math.ceil(track.len / (TRAIL_CELL * 0.5));
        let last = null;
        for (let k = 0; k <= steps; k++) {
          const key = cellKey(Math.floor((a.x + (b.x - a.x) * k / steps) / TRAIL_CELL), Math.floor((a.z + (b.z - a.z) * k / steps) / TRAIL_CELL));
          if (key !== last) push(trailGrid, key, track);
          last = key;
        }
      }
      // its points (each segment's start, and the last one's end), to join others' ends to
      for (let k = 0; k <= chain.length; k++) {
        const tr = chain[Math.min(k, chain.length - 1)], end = k === chain.length ? 1 : 0;
        const q = point(tr, end);
        push(pointGrid, cellKey(Math.floor(q.x / JOIN), Math.floor(q.z / JOIN)), { x: q.x, z: q.z, chain, k });
      }
    }
  }
  function trailsNear(x, z, r, out) {
    if (!trailGrid) buildTrails();
    out.length = 0;
    const seen = new Set();
    const c0x = Math.floor((x - r) / TRAIL_CELL), c1x = Math.floor((x + r) / TRAIL_CELL);
    const c0z = Math.floor((z - r) / TRAIL_CELL), c1z = Math.floor((z + r) / TRAIL_CELL);
    for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
      const c = trailGrid.get(cellKey(cx, cz));
      if (c) for (const t of c) if (!seen.has(t)) { seen.add(t); out.push(t); }
    }
    return out;
  }
  function trailLinks(track, dir) {
    let ends = connections.get(track);
    if (!ends) connections.set(track, ends = []);
    const end = dir > 0 ? 1 : 0;
    if (ends[end]) return ends[end];
    const result = ends[end] = [];
    const continuation = end ? track.after : track.before;
    if (continuation) { result.push([{ track: continuation, dir }]); return result; }
    const a = point(track, end);
    const ix = Math.floor(a.x / JOIN), iz = Math.floor(a.z / JOIN);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const q of pointGrid.get(cellKey(ix + dx, iz + dz)) || []) {
        const d = Math.hypot(q.x - a.x, q.z - a.z);
        if (q.chain === track.chain || d > JOIN) continue;
        // on along the other path either way from the point they share (a short step across first if they don't quite)
        const lead = d > 0.3 ? [{ track: segment(a, q, { trail: true, kind: track.kind, width: track.width }), dir: 1 }] : [];
        if (q.k < q.chain.length) result.push([...lead, { track: q.chain[q.k], dir: 1 }]);
        if (q.k > 0) result.push([...lead, { track: q.chain[q.k - 1], dir: -1 }]);
      }
    }
    return result;
  }

  // How much of a road an edge stands for, to spread people by sidewalk length: half of a two-way road
  const share = (e) => (twin(e) ? 0.5 : 1);

  return { along, across, next, canDodge, trailsNear, share };
}

export { createPedestrianRoutes };
