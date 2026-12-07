import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GEO } from './city-geodata.js';
import { groundHeight, groundUnderStreets, riverbedHeight, deckTop, bridgeDecks } from './terrain.js';
import { localTime } from './theride.js';
import { createParkLawnMaterial } from './tsl-materials.js';
import { HORN_PATTERN } from './rail-sounds.js';
import { log } from '../lamp-game.js';
import { BRIDGE_ART, bridgeArt, clearanceMetres } from './rail-bridge-art.js';

// Ann Arbor's railroads (GEO.rail from build-annarbor.py, OpenStreetMap): every piece of track as ballast, ties and two
// steel rails, on the ground's heights smoothed along the line, and level across its bridges; and a train on each
// long line: Amtrak's Wolverine (a Charger at each end and four silver cars) on the Michigan Line along the Huron, coming through
// on Amtrak's timetable (data/wolverine.json, build-wolverine.py from Amtrak's GTFS feed) and stopping at the Depot
// Street station; an Ann Arbor Railroad freight (two engines, boxcars and hoppers) and a short Great Lakes Central one
// each coming up its line on a few runs a day, switching at the far end and going back. Each sounds its horn for every
// grade crossing ahead and the crossings' bells ring while their lamps flash (rail-sounds.js, audio-system.js).
// (Lamp) Any of them standing or creeping can be taken from beside its locomotive's cab and driven along its own line
// (result.drive; controllers.js driveTrain), off its timetable while it's the player's.

const GAUGE = 1.435, TIE_STEP = 1.2, TOP = 0.42; // top of the rails above the ground

const C = (hex) => new THREE.Color(hex); // already linear: three converts a hex color as it's set
function tinted(geo, hex) {
  const c = C(hex);
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

// A line of flat x, z pairs resampled every `step` metres, with the height of its rails' base along it: the ground
// averaged over 30 m either way (a railroad doesn't follow every bump; under a street's bridge, the ground under its
// deck: terrain.js groundUnderStreets), and a straight run across a bridge between
// `ends` (the heights of the track meeting it at each end, else the ground there). A bridge over the river runs on the
// deck terrain.js lays there (river.js draws it; groundHeight is its top), so trains ride on the bridge that is drawn.
// The ends of the level railway bridges over roads (terrain.js `level`): the track climbs to them on an embankment at
// most 2.5% (rampUp), so a train never leaps up a bridge's end
let RAMPS = null;
const RAMP_GRADE = 0.025;
function ramps() {
  return RAMPS ??= bridgeDecks().filter((d) => d.level && d.kind === 1).flatMap((d) => [d.points[0], d.points.at(-1)])
    .map((p) => ({ x: p[0], z: p[1], y: p[3] - 0.1 }));
}
function rampUp(xs, zs, y, skip = null) {
  for (const r of ramps()) {
    for (let i = 0; i < y.length; i++) {
      if (skip && skip(i)) continue;
      const lift = r.y - RAMP_GRADE * Math.hypot(xs[i] - r.x, zs[i] - r.z);
      if (lift > y[i]) y[i] = lift;
    }
  }
}

// (Lamp) The Ann Arbor Railroad's embankment over the streets it bridges: the track's base there as high as the street's
// posted clearance and the span's floor under the ties (rail-bridge-art.js), easing down at 2% either way. The ground
// averaged along the line took the streets' dips with it and left the girders' foot 1.5 to 2.5 m over the street
// where the signs say 3.2 to 4.4 m. (N Main's bridge is the river's, on river.js's deck)
const LIFT_GRADE = 0.02;
let LIFTS = null;
function streetLifts() {
  if (LIFTS) return LIFTS;
  LIFTS = [];
  for (const [flat, bridge] of GEO.rail?.tracks || []) {
    if (!bridge) continue;
    for (const r of GEO.roads || []) {
      const want = clearanceMetres(r[0]);
      if (!want || r[0] === 'N Main St') continue;
      const q = r[r.length - 1];
      for (let k = 0; k + 3 < q.length; k += 2) {
        for (let i = 0; i + 3 < flat.length; i += 2) {
          const ax = flat[i], az = flat[i + 1], bx = flat[i + 2], bz = flat[i + 3], cx = q[k], cz = q[k + 1], dx = q[k + 2], dz = q[k + 3];
          const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
          if (Math.abs(den) < 1e-9) continue;
          const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          LIFTS.push({ x, z, y: groundUnderStreets(x, z) + want + 0.5, road: r[0] });
        }
      }
    }
  }
  log(`[railways] embankment lifts: ${LIFTS.map((l) => `${l.road} (${l.x.toFixed(0)}, ${l.z.toFixed(0)}) ${l.y.toFixed(2)}`).join('; ')}`);
  return LIFTS;
}
// raise a line's heights to the lifts (never lower them); which of its points it raised
function liftUp(xs, zs, y) {
  const raised = new Uint8Array(y.length);
  for (const l of streetLifts()) {
    for (let i = 0; i < y.length; i++) {
      const h = l.y - LIFT_GRADE * Math.hypot(xs[i] - l.x, zs[i] - l.z);
      if (h > y[i]) { y[i] = h; raised[i] = 1; }
    }
  }
  return raised;
}

function railPath(flat, bridge, step = 5, ends = null) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
  const out = [];
  let carry = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
    const L = Math.hypot(x1 - x0, z1 - z0);
    for (let d = carry; d < L; d += step) out.push([x0 + (x1 - x0) * d / L, z0 + (z1 - z0) * d / L]);
    carry = (carry - L) % step;
    if (carry < 0) carry += step;
  }
  out.push(pts[pts.length - 1]);
  const n = out.length, g = out.map(([x, z]) => groundUnderStreets(x, z));
  const y = new Float32Array(n);
  let river = false;
  if (bridge) {
    const [mx, mz] = out[n >> 1];
    river = groundHeight(mx, mz) - riverbedHeight(mx, mz) > 0.3;
    const y0 = ends?.[0] ?? g[0], y1 = ends?.[1] ?? g[n - 1];
    // (on the deck all the way, over the roads it crosses as well as the water)
    for (let i = 0; i < n; i++) y[i] = river ? deckTop(out[i][0], out[i][1]) - 0.1 : y0 + (y1 - y0) * (n > 1 ? i / (n - 1) : 0);
  } else {
    const R = Math.max(1, Math.round(30 / step));
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      for (let j = Math.max(0, i - R); j <= Math.min(n - 1, i + R); j++) { s += g[j]; c++; }
      // never buried more than a little
      y[i] = Math.max(s / c, g[i] - 0.15);
    }
    rampUp(out.map((p) => p[0]), out.map((p) => p[1]), y);
  }
  const lifted = river ? new Uint8Array(n) : liftUp(out.map((p) => p[0]), out.map((p) => p[1]), y);
  const d = new Float32Array(n);
  for (let i = 1; i < n; i++) d[i] = d[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]);
  return { x: out.map((p) => p[0]), z: out.map((p) => p[1]), y, d, length: d[n - 1], river, g, lifted };
}

// A train's route (one long line over its bridges): on a bridge of its own (one it runs along, not one crossing over
// it) the bridge's height, elsewhere the ground averaged as railPath does, leaving out the ground under its bridges
function routePath(flat, bridges) {
  const p = railPath(flat, false);
  const n = p.x.length;
  const deck = new Float32Array(n).fill(NaN);
  const dir = (q, i) => {
    const a = Math.max(0, i - 1), b = Math.min(q.x.length - 1, i + 1);
    const dx = q.x[b] - q.x[a], dz = q.z[b] - q.z[a], L = Math.hypot(dx, dz) || 1;
    return [dx / L, dz / L];
  };
  for (const b of bridges) {
    for (let i = 0; i < n; i++) {
      if (p.x[i] < b.box[0] || p.x[i] > b.box[1] || p.z[i] < b.box[2] || p.z[i] > b.box[3]) continue;
      let bd = 3, bj = -1;
      for (let j = 0; j < b.x.length; j++) {
        const d = Math.hypot(b.x[j] - p.x[i], b.z[j] - p.z[i]);
        if (d < bd) { bd = d; bj = j; }
      }
      if (bj < 0) continue;
      const [ax, az] = dir(p, i), [cx, cz] = dir(b, bj);
      if (Math.abs(ax * cx + az * cz) > 0.85) deck[i] = b.y[bj];
    }
  }
  const g = p.x.map((x, i) => groundUnderStreets(x, p.z[i]));
  const R = 6;
  for (let i = 0; i < n; i++) {
    if (!Number.isNaN(deck[i])) { p.y[i] = deck[i]; continue; }
    let s = 0, c = 0;
    for (let j = Math.max(0, i - R); j <= Math.min(n - 1, i + R); j++) if (Number.isNaN(deck[j])) { s += g[j]; c++; }
    p.y[i] = Math.max(s / c, g[i] - 0.15);
  }
  rampUp(p.x, p.z, p.y, (i) => !Number.isNaN(deck[i]));
  const ys = Float32Array.from(p.y);
  liftUp(p.x, p.z, ys);
  for (let i = 0; i < n; i++) if (Number.isNaN(deck[i])) p.y[i] = ys[i];
  return p;
}

// Where along a path, `s` metres from its start: position and direction
function sample(p, s, out) {
  s = Math.max(0, Math.min(p.length, s));
  let lo = 0, hi = p.d.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.d[m] <= s) lo = m; else hi = m; }
  const seg = p.d[hi] - p.d[lo] || 1, t = (s - p.d[lo]) / seg;
  out.x = p.x[lo] + (p.x[hi] - p.x[lo]) * t;
  out.y = p.y[lo] + (p.y[hi] - p.y[lo]) * t;
  out.z = p.z[lo] + (p.z[hi] - p.z[lo]) * t;
  return out;
}

// The track along one path: a ballast bed (a trapezoid, on a bridge a steel deck), and two rails
function trackGeometry(p, bridge, quads, railsOnly = false, steel = 0x3a3836) {
  const n = p.x.length;
  const side = (i) => {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const dx = p.x[b] - p.x[a], dz = p.z[b] - p.z[a], L = Math.hypot(dx, dz) || 1;
    return [-dz / L, dx / L];
  };
  const strip = (off0, off1, h0, h1, hex) => {
    for (let i = 0; i + 1 < n; i++) {
      const [ax, az] = side(i), [bx, bz] = side(i + 1);
      const P = (j, s, o, h) => [p.x[j] + s[0] * o, p.y[j] + h, p.z[j] + s[1] * o];
      quads.push([P(i, [ax, az], off0, h0), P(i + 1, [bx, bz], off0, h0), P(i + 1, [bx, bz], off1, h1), P(i, [ax, az], off1, h1), hex]);
    }
  };
  // (Lamp) the ballast: a bed of dark grey-brown crushed stone as the photos show it, its top a little wider than the
  // ties, its shoulders sloping down to the ground (it was a flat near-white slab 4.4 m wide, the ties sitting on it)
  const ballast = () => {
    strip(-2.3, -1.6, -0.05, 0.2, 0x48413a);
    strip(-1.6, 1.6, 0.2, 0.2, 0x3d3730);
    strip(1.6, 2.3, 0.2, -0.05, 0x48413a);
  };
  if (railsOnly) {
    // (rails and ties only; on a river bridge's deck, river.js's, its ballast bed)
    if (p.river) ballast();
  } else if (bridge) {
    strip(-2.1, 2.1, 0.12, 0.12, 0x4d4a46);       // the deck
    strip(-2.1, -2.1, -1.3, 0.12, steel);         // its girders' sides (Lamp: their own steel's colour)
    strip(2.1, 2.1, 0.12, -1.3, steel);
    strip(-2.1, 2.1, -1.3, -1.3, 0x2f2d2b);
  } else {
    ballast();
    // where the track is raised up to a bridge, a concrete retaining wall either side from the ballast's edge straight
    // down to the ground (a sloped fill folds over itself on a curve), capped along its top
    if (p.g) {
      for (let i = 0; i + 1 < n; i++) {
        const ha = p.y[i] - p.g[i], hb = p.y[i + 1] - p.g[i + 1];
        if (ha < 0.4 && hb < 0.4) continue;
        // (on the embankment up to a bridge over a street, grass slopes instead: fillGeometry)
        if (p.lifted?.[i] || p.lifted?.[i + 1]) continue;
        const [ax, az] = side(i), [bx, bz] = side(i + 1);
        for (const s of [-1, 1]) {
          const P = (j, sd, o, y) => [p.x[j] + sd[0] * o * s, y, p.z[j] + sd[1] * o * s];
          quads.push([P(i, [ax, az], 2.25, p.y[i] + 0.05), P(i + 1, [bx, bz], 2.25, p.y[i + 1] + 0.05),
            P(i + 1, [bx, bz], 2.25, Math.min(p.y[i + 1], p.g[i + 1]) - 0.3), P(i, [ax, az], 2.25, Math.min(p.y[i], p.g[i]) - 0.3), 0x9b978e]);
          quads.push([P(i, [ax, az], 2.05, p.y[i] + 0.12), P(i + 1, [bx, bz], 2.05, p.y[i + 1] + 0.12),
            P(i + 1, [bx, bz], 2.4, p.y[i + 1] + 0.12), P(i, [ax, az], 2.4, p.y[i] + 0.12), 0xa8a49b]);
        }
      }
    }
  }
  for (const r of [-GAUGE / 2, GAUGE / 2]) {
    strip(r - 0.035, r + 0.035, TOP, TOP, 0xb8b4ae); // the polished top
    strip(r - 0.035, r - 0.035, 0.32, TOP, 0x5a4636); // rusty sides
    strip(r + 0.035, r + 0.035, TOP, 0.32, 0x5a4636);
  }
}

// --- The rolling stock, each car a merged mesh in vertex colours, its length along +z
function box(w, h, l, x, y, z, hex) { return tinted(new THREE.BoxGeometry(w, h, l).translate(x, y, z), hex); }
function trucks(len, parts) {
  for (const s of [-1, 1]) {
    parts.push(box(2.6, 0.7, 2.8, 0, 0.55, s * (len / 2 - 2.6), 0x222222));
    for (const w of [-0.9, 0.9]) {
      const wheel = new THREE.CylinderGeometry(0.46, 0.46, 0.14, 12).rotateZ(Math.PI / 2);
      for (const sx of [-0.72, 0.72]) parts.push(tinted(wheel.clone().translate(sx, 0.46, s * (len / 2 - 2.6) + w), 0x1a1a1a));
    }
  }
}
function windows(len, y, h, parts, hex = 0x1c2630, every = 2.2, wide = 1.3) {
  for (let z = -len / 2 + 2; z <= len / 2 - 2; z += every) {
    for (const s of [-1, 1]) parts.push(box(0.04, h, wide, s * 1.56, y, z, hex));
  }
}
const CAR_KINDS = {
  // Amtrak's Charger: dark grey with a blue and silver nose
  charger(parts) {
    const L = 21.5;
    trucks(L, parts);
    parts.push(box(3.1, 3.2, L - 3, 0, 2.75, -1.5, 0x3a3f46));
    parts.push(box(3.1, 1.8, 3, 0, 2.05, L / 2 - 1.5, 0x2b5aa0));
    parts.push(box(3.0, 1.5, 2.4, 0, 3.6, L / 2 - 2.2, 0x9aa2ab));
    parts.push(box(3.02, 0.7, 1.6, 0, 3.75, L / 2 - 1.9, 0x111820));
    parts.push(box(3.14, 0.35, L - 3, 0, 2.0, -1.5, 0x2b5aa0));
    parts.push(box(3.14, 0.12, L - 3, 0, 2.3, -1.5, 0xc8202f));
    return L;
  },
  // Amfleet and Horizon coaches: brushed steel with a band of windows and red, white and blue stripes
  coach(parts) {
    const L = 25.9;
    trucks(L, parts);
    parts.push(box(3.1, 3.0, L, 0, 2.65, 0, 0xb9bec4));
    parts.push(box(2.9, 0.4, L - 0.6, 0, 4.3, 0, 0x9da3a9));
    windows(L, 3.0, 0.75, parts, 0x1c2630, 2.3, 1.4);
    parts.push(box(3.14, 0.14, L, 0, 2.3, 0, 0xc8202f));
    parts.push(box(3.14, 0.14, L, 0, 2.1, 0, 0x1f4f99));
    return L;
  },
  // Freight diesels: the Ann Arbor Railroad's blue with a yellow stripe
  diesel(parts) {
    const L = 19.8;
    trucks(L, parts);
    parts.push(box(3.1, 0.35, L, 0, 1.35, 0, 0x1d1d1d));
    parts.push(box(2.3, 2.6, L - 6, 0, 2.85, -2.2, 0x1f3f78));
    parts.push(box(3.0, 3.1, 3.2, 0, 3.1, L / 2 - 4.3, 0x1f3f78));
    parts.push(box(2.4, 1.2, 2.0, 0, 2.1, L / 2 - 1.3, 0x1f3f78));
    parts.push(box(3.04, 0.6, 3.0, 0, 3.9, L / 2 - 4.3, 0x111820));
    parts.push(box(3.14, 0.22, L - 0.4, 0, 1.6, 0, 0xf2c200));
    parts.push(box(0.6, 0.5, 0.9, 0, 4.4, -2, 0x222222));
    return L;
  },
  boxcar(parts, hex = 0x7a3b28) {
    const L = 17.4;
    trucks(L, parts);
    parts.push(box(3.1, 3.6, L, 0, 3.0, 0, hex));
    parts.push(box(3.16, 2.8, 3.2, 0, 2.8, 0, 0x5e2d1f));
    parts.push(box(3.0, 0.1, L, 0, 4.85, 0, 0x6a6a6a));
    return L;
  },
  hopper(parts, hex = 0x8c8c84) {
    const L = 16;
    trucks(L, parts);
    parts.push(box(3.1, 2.6, L - 1, 0, 3.0, 0, hex));
    for (const z of [-4.5, 0, 4.5]) parts.push(tinted(new THREE.ConeGeometry(1.4, 1.4, 4).rotateY(Math.PI / 4).rotateX(Math.PI).translate(0, 1.2, z), hex));
    return L;
  },
  tank(parts) {
    const L = 17.8;
    trucks(L, parts);
    parts.push(tinted(new THREE.CylinderGeometry(1.45, 1.45, L - 1.2, 16).rotateX(Math.PI / 2).translate(0, 2.75, 0), 0x202224));
    parts.push(box(1.0, 0.5, 1.0, 0, 4.35, 0, 0x2a2a2a));
    return L;
  }
};
// Ann Arbor's station on Depot Street (city-config.js's landmark), and how long before and after its stop a train is
// looked for on the line (time enough to cross the town at line speed)
const STATION = { x: 432, z: -905 };
const RUN_WINDOW = 420;
// The freights' runs (FREIGHT, below): each comes in from `from` end of its line, stops at the far end, switches
// there for `dwell` seconds (its engines running round the cars), and goes back out the way it came. `days` Monday
// first. The city's 2019-20 quiet-zone study counted about one Ann Arbor Railroad round trip a day, often at night;
// here a late-night turn every day and a late-morning one on weekdays.
// `drive`: how it goes when the player drives it (driveTrain, below): its top speed (m/s), the most its engines can
// pull it up by at a crawl (m/s², what the rails' grip and the couplers allow), their power over its weight (W/kg, so
// the pull falls away as it gathers speed), and its service and emergency braking (m/s²)
const TRAINS = {
  // the Wolverine top-and-tail, a Charger at each end (the tail one turned round): about 440 t on two 3.2 MW engines,
  // up to 79 mph on the line through town
  'Michigan Subdivision': { cars: ['charger', 'coach', 'coach', 'coach', 'coach', 'charger:rev'], speed: 22, wait: 25, horn: true, timetable: true,
    label: 'passenger train', drive: { top: 35, pull: 0.5, power: 14, brake: 0.9, emergency: 1.4 } },
  // about 1,100 t behind two 1.5 MW diesels, 30 mph at most
  'Ann Arbor Railroad': { cars: ['diesel', 'diesel', 'boxcar', 'hopper', 'hopper', 'boxcar:0x2f5d3a', 'tank', 'tank', 'hopper:0x6b5a3a', 'boxcar', 'hopper', 'boxcar:0x3a4f6b'], speed: 11, horn: true,
    from: 'south', runs: [{ arr: 11 * 3600 + 20 * 60, dwell: 1500, days: '1111100' }, { arr: 23 * 3600 + 40 * 60, dwell: 1800, days: '1111111' }],
    label: 'freight train', drive: { top: 13.5, pull: 0.3, power: 2.8, brake: 0.35, emergency: 0.6 } },
  // about 250 t behind one, 25 mph at most
  'Great Lakes Central Railroad': { cars: ['diesel', 'boxcar', 'tank'], speed: 6, horn: true,
    from: 'north', runs: [{ arr: 14 * 3600 + 30 * 60, dwell: 1200, days: '1111100' }],
    label: 'short freight', drive: { top: 11, pull: 0.38, power: 6, brake: 0.45, emergency: 0.75 } }
};
// how far back from the nose its cab's driving seat is, for the locomotives (and where they're climbed into from)
const CAB_BACK = { charger: 2.2, diesel: 4.3 };

// (Lamp) A railway's bridge over a street stands on embankments, grass and brush behind its abutments as the real ones
// are (the Ann Arbor Railroad over W Washington, W Huron, Miller and Felch); the town's ground layers there were a
// block's paving draped up the embankment, white mounds either side of the street. Turf over them: 36 m out along the
// track from each end of the bridge, 3 to 9 m either side of it (off the ballast), in 2 m cells a hand over the ground,
// none on a street or its sidewalks
function bankTurf(p, out) {
  const n = p.x.length - 1;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i <= n; i++) { x0 = Math.min(x0, p.x[i]); x1 = Math.max(x1, p.x[i]); z0 = Math.min(z0, p.z[i]); z1 = Math.max(z1, p.z[i]); }
  const roads = [];
  for (const r of GEO.roads || []) {
    const q = r[r.length - 1];
    for (let k = 0; k + 3 < q.length; k += 2) {
      if (Math.max(q[k], q[k + 2]) < x0 - 60 || Math.min(q[k], q[k + 2]) > x1 + 60 || Math.max(q[k + 1], q[k + 3]) < z0 - 60 || Math.min(q[k + 1], q[k + 3]) > z1 + 60) continue;
      roads.push([q[k], q[k + 1], q[k + 2], q[k + 3], r[1] / 2 + 3.5]);
    }
  }
  const onRoad = (x, z) => roads.some(([ax, az, bx, bz, r]) => {
    const fx = bx - ax, fz = bz - az, m2 = fx * fx + fz * fz || 1, u = Math.min(1, Math.max(0, ((x - ax) * fx + (z - az) * fz) / m2));
    return Math.hypot(x - ax - fx * u, z - az - fz * u) < r;
  });
  for (const [i, j] of [[0, Math.min(1, n)], [n, Math.max(0, n - 1)]]) {
    const dx = p.x[i] - p.x[j], dz = p.z[i] - p.z[j], l = Math.hypot(dx, dz) || 1, tx = dx / l, tz = dz / l, nx = -tz, nz = tx;
    const at = (s, o) => { const x = p.x[i] + tx * s + nx * o, z = p.z[i] + tz * s + nz * o; return [x, groundUnderStreets(x, z) + 0.26, z]; };
    for (let s = 0; s < 36; s += 2) {
      for (const o of [-9, -7, -5, 3, 5, 7]) {
        const c = at(s + 1, o + 1);
        if (onRoad(c[0], c[2])) continue;
        const a = at(s, o), b = at(s + 2, o), e = at(s + 2, o + 2), f = at(s, o + 2);
        out.push(...a, ...b, ...e, ...a, ...e, ...f);
      }
    }
  }
}

// (Lamp) A railway bridge's girders' colour: black as most of the Ann Arbor Railroad's over the streets are (Felch,
// W Huron, W Washington), rust-brown over Miller Ave, as the photos show them
function girderSteel(crossings) {
  return crossings.some((c) => c.road === 'Miller Ave') ? 0x5e3523 : 0x1d1c1b;
}

// (Lamp) Where a railway bridge crosses the streets: for each street under it how far along the bridge its abutments
// stand either side (s0, s1: the back of its sidewalks, farther along the track at a skew; a street drawn as two
// carriageways one crossing), and the street's middle under it. The real spans are only that long, a plate girder from
// abutment to abutment over the street and its sidewalks, the track either side on its embankment (OpenStreetMap's
// bridge ways run on over the embankment's slopes, girders 40 to 60 m long over grass)
function streetCrossings(p) {
  const n = p.x.length - 1, out = [];
  const hit = (ax, az, bx, bz, cx, cz, dx, dz) => {
    const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
    if (Math.abs(den) < 1e-9) return null;
    const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
  };
  for (const r of GEO.roads || []) {
    const q = r[r.length - 1];
    for (let k = 0; k + 3 < q.length; k += 2) {
      for (let i = 0; i < n; i++) {
        const t = hit(p.x[i], p.z[i], p.x[i + 1], p.z[i + 1], q[k], q[k + 1], q[k + 2], q[k + 3]);
        if (t === null) continue;
        const rl = Math.hypot(q[k + 2] - q[k], q[k + 3] - q[k + 1]) || 1, rx = (q[k + 2] - q[k]) / rl, rz = (q[k + 3] - q[k + 1]) / rl;
        const tl = Math.hypot(p.x[i + 1] - p.x[i], p.z[i + 1] - p.z[i]) || 1, tx = (p.x[i + 1] - p.x[i]) / tl, tz = (p.z[i + 1] - p.z[i]) / tl;
        const sin = Math.max(0.3, Math.abs(tx * rz - tz * rx)), s = p.d[i] + (p.d[i + 1] - p.d[i]) * t, reach = (r[1] / 2 + 3.3) / sin;
        const same = out.find((o) => o.road === r[0] && s - reach < o.s1 + 4 && s + reach > o.s0 - 4);
        if (same) { same.s0 = Math.min(same.s0, s - reach); same.s1 = Math.max(same.s1, s + reach); continue; }
        out.push({ road: r[0], s0: s - reach, s1: s + reach, rx, rz, sin });
      }
    }
  }
  const at = {};
  for (const c of out) {
    c.s0 = Math.max(0, c.s0); c.s1 = Math.min(p.length, c.s1);
    sample(p, (c.s0 + c.s1) / 2, at);
    c.x = at.x; c.y = at.y; c.z = at.z; c.road0 = groundUnderStreets(at.x, at.z);
  }
  return out.sort((a, b) => a.s0 - b.s0);
}

// (Lamp) A span over a street, as the Ann Arbor Railroad's are: two plate girders 1.8 m deep either side of the track,
// the track's floor between them, their foot the street's posted clearance over it (OpenStreetMap's maxheight,
// rail-bridge-art.js) where the track stands high enough for that, standing up beside the rails as through girders do;
// stiffeners down their faces; steel columns at the curbs; an abutment at the back of each sidewalk with wing walls
// along the street retaining the embankment, painted where the real ones are; a clearance sign on each girder's face
function spanGeometry(p, c, quads, steel, art, girders = true, outer = 2.1) {
  const DEPTH = 1.8, HW = outer, ins = 0.15;
  const want = clearanceMetres(c.road);
  let bottom = c.road0 + (want ?? 4.2);
  // (the floor under the ties at least 0.5 m deep; a deck girder no deeper than the girders are; over the river,
  // river.js's girders, 1.1 m under the deck's top)
  bottom = girders ? Math.max(Math.min(bottom, c.y - 0.5), c.y - DEPTH) : c.y + 0.1 - 1.1;
  const top = bottom + DEPTH;
  c.bottom = bottom;
  log(`[railways] bridge over ${c.road}: span ${(c.s1 - c.s0).toFixed(1)} m, girders' foot ${(bottom - c.road0).toFixed(2)} m over the street (posted ${want ? want.toFixed(2) : '?'}), their top ${(top - c.y).toFixed(2)} m over the track's base`);
  const S0 = c.s0 - 0.6, S1 = c.s1 + 0.6;
  // the span as a path of its own, a metre a step
  const sub = { x: [], y: [], z: [] }, at = {};
  for (let s = S0; ; s = Math.min(S1, s + 1)) { sample(p, s, at); sub.x.push(at.x); sub.y.push(at.y); sub.z.push(at.z); if (s >= S1) break; }
  const m = sub.x.length;
  const side = (i) => {
    const a = Math.max(0, i - 1), b = Math.min(m - 1, i + 1);
    const dx = sub.x[b] - sub.x[a], dz = sub.z[b] - sub.z[a], L = Math.hypot(dx, dz) || 1;
    return [-dz / L, dx / L];
  };
  // heights here are world heights for the girders (level from end to end: the span is short), the track's own for the floor
  const P = (i, o, y) => { const [nx, nz] = side(i); return [sub.x[i] + nx * o, y, sub.z[i] + nz * o]; };
  const strip = (o0, o1, y0, y1, hex) => { for (let i = 0; i + 1 < m; i++) quads.push([P(i, o0, y0), P(i + 1, o0, y0), P(i + 1, o1, y1), P(i, o1, y1), hex]); };
  const yT = (i) => sub.y[i];
  if (girders) {
  // the floor under the ties, and its underside
  for (let i = 0; i + 1 < m; i++) {
    quads.push([P(i, -HW + ins, yT(i) + 0.1), P(i + 1, -HW + ins, yT(i + 1) + 0.1), P(i + 1, HW - ins, yT(i + 1) + 0.1), P(i, HW - ins, yT(i) + 0.1), 0x4d4a46]);
  }
  strip(HW, -HW, bottom + 0.35, bottom + 0.35, 0x2f2d2b);
  // the girders: outer and inner faces, top flange, foot
  for (const sd of [-1, 1]) {
    const o = HW * sd, oi = (HW - ins) * sd;
    strip(o, o, bottom, top, steel);
    strip(oi, oi, bottom, top, steel);
    strip(oi, o, top, top, steel);
    strip(o, oi, bottom, bottom, steel);
    // the top flange's lip outward
    strip(o, o + 0.12 * sd, top, top, steel);
    // stiffeners every 1.6 m down the outer face, a shade off the web
    for (let i = 1; i + 1 < m; i += 2) {
      const [nx, nz] = side(i), ax = sub.x[i + 1] - sub.x[i], az = sub.z[i + 1] - sub.z[i], L = Math.hypot(ax, az) || 1;
      const ux = ax / L * 0.07, uz = az / L * 0.07, x = sub.x[i] + nx * (o + 0.06 * sd), z = sub.z[i] + nz * (o + 0.06 * sd);
      quads.push([[x - ux, bottom, z - uz], [x + ux, bottom, z + uz], [x + ux, top, z + uz], [x - ux, top, z - uz], steel]);
    }
    // its ends
    for (const i of [0, m - 1]) quads.push([P(i, o, bottom), P(i, oi, bottom), P(i, oi, top), P(i, o, top), steel]);
  }
  }
  // the graffiti along its girders where the real ones carry it, in pieces as long as the picture is (4 x the face's
  // height), each face's pieces taking the three paintings in turn (over N Main, on river.js's girders: their web's
  // face from 1.1 m under the deck to 1.5 m over it)
  const A = BRIDGE_ART[c.road];
  if (A?.girder && art) {
    const gy0 = girders ? bottom + 0.1 : c.y + 0.1 - 1.05, gy1 = girders ? top - 0.1 : c.y + 0.1 + 1.45;
    const piece = (gy1 - gy0) * 4;
    for (const sd of [-1, 1]) {
      const o = (outer + 0.02) * sd;
      let k = sd > 0 ? 1 : 0;
      for (let s = 0; s < S1 - S0 - 0.5; s += piece, k++) {
        const e = Math.min(S1 - S0 - 0.3, s + piece), i0 = Math.round(s), i1 = Math.min(m - 1, Math.round(e)), f = (e - s) / piece;
        const corners = sd > 0 ? [P(i0, o, gy0), P(i1, o, gy0), P(i1, o, gy1), P(i0, o, gy1)] : [P(i1, o, gy0), P(i0, o, gy0), P(i0, o, gy1), P(i1, o, gy1)];
        const uvs = sd > 0 ? [[0, 0], [f, 0], [f, 1], [0, 1]] : [[0, 0], [f, 0], [f, 1], [0, 1]];
        art.quad(`girder:${A.girder}:${k % 3}`, corners, uvs);
      }
    }
  }
  // the clearance sign on each girder's face over the street's middle, 1.6 m by 0.4, low on the girder
  const mid = Math.round((c.s0 + c.s1) / 2 - S0);
  if (art?.has(`sign:${c.road}`)) {
    for (const sd of [-1, 1]) {
      const o = (outer + 0.05) * sd, [nx, nz] = side(mid);
      const ux = nz * sd, uz = -nx * sd; // along the face, left to right as seen from outside
      const x = sub.x[mid] + nx * o, z = sub.z[mid] + nz * o, y0 = bottom + 0.25, y1 = y0 + 0.4;
      art.quad(`sign:${c.road}`, [[x - ux * 0.8, y0, z - uz * 0.8], [x + ux * 0.8, y0, z + uz * 0.8], [x + ux * 0.8, y1, z + uz * 0.8], [x - ux * 0.8, y1, z - uz * 0.8]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
  }
  // steel columns at the curbs, two under each girder's foot (Felch, Miller, W Huron, W Washington stand on them)
  const box = (x, z, ax, az, w, d, y0, y1, hex) => {
    const bx = -az, bz = ax, Q = (u, v, y) => [x + ax * u + bx * v, y, z + az * u + bz * v];
    const f = (a, b, cc, e) => quads.push([a, b, cc, e, hex]);
    f(Q(-w, -d, y0), Q(w, -d, y0), Q(w, -d, y1), Q(-w, -d, y1)); f(Q(w, d, y0), Q(-w, d, y0), Q(-w, d, y1), Q(w, d, y1));
    f(Q(-w, d, y0), Q(-w, -d, y0), Q(-w, -d, y1), Q(-w, d, y1)); f(Q(w, -d, y0), Q(w, d, y0), Q(w, d, y1), Q(w, -d, y1));
  };
  if (girders) {
    for (const s of [c.s0 + 2.7 / c.sin, c.s1 - 2.7 / c.sin]) {
      sample(p, s, at);
      const b = {}; sample(p, s + 0.5, b);
      const L = Math.hypot(b.x - at.x, b.z - at.z) || 1, tx = (b.x - at.x) / L, tz = (b.z - at.z) / L;
      for (const o of [-(HW - 0.1), HW - 0.1]) {
        const x = at.x - tz * o, z = at.z + tx * o;
        box(x, z, tx, tz, 0.17, 0.17, groundUnderStreets(x, z) - 0.2, bottom, steel);
        // (a black and yellow hazard marker on each face toward the traffic, as the real columns carry)
        if (art) {
          const g = groundUnderStreets(x, z);
          for (const w of [-1, 1]) {
            const fx = x + c.rx * 0.19 * w, fz = z + c.rz * 0.19 * w, ax = tx * 0.15, az = tz * 0.15;
            art.quad('hazard', [[fx - ax, g + 0.4, fz - az], [fx + ax, g + 0.4, fz + az], [fx + ax, g + 1.6, fz + az], [fx - ax, g + 1.6, fz - az]], [[0, 0], [0, 1], [1, 1], [1, 0]]);
          }
        }
      }
    }
  }
  // the abutments at the back of the sidewalks, and their wing walls along the street, from the street's level up under
  // the girders, sloping down along the street as the embankment does
  const walls = A?.walls || [];
  [[c.s0, -1], [c.s1, 1]].forEach(([s, sd]) => {
    sample(p, s, at);
    const b = {}; sample(p, s + 0.5, b);
    const L = Math.hypot(b.x - at.x, b.z - at.z) || 1, tx = (b.x - at.x) / L, tz = (b.z - at.z) / L;
    const g0 = groundUnderStreets(at.x, at.z), rise = at.y - g0;
    if (rise < 1.5) return;
    const W = 2.8, Lw = W + Math.min(12, Math.max(2, rise * 1.4)), T = 1.2;
    // a point on the wall: a along the street, b back into the embankment (away from the street), at height y
    const pt = (a, bb, y) => [at.x + c.rx * a + tx * sd * bb, y, at.z + c.rz * a + tz * sd * bb];
    const gAt = (a) => { const [x, , z] = pt(a, 0, 0); return groundUnderStreets(x, z); };
    // (its top under the ballast, which runs on over it)
    const topAt = (a) => Math.abs(a) <= W ? at.y - 0.1 : at.y - 0.1 - (at.y - 0.1 - (gAt(a) + 0.6)) * (Math.abs(a) - W) / (Lw - W);
    const xs = [-Lw, -W, W, Lw];
    for (let k = 0; k < 3; k++) {
      const a0 = xs[k], a1 = xs[k + 1], y0a = gAt(a0) - 0.5, y0b = gAt(a1) - 0.5, t0 = topAt(a0), t1 = topAt(a1);
      const face = (q, hex = 0x9b978e) => quads.push([...q, hex]);
      face([pt(a0, 0, y0a), pt(a1, 0, y0b), pt(a1, 0, t1), pt(a0, 0, t0)]);
      face([pt(a1, T, y0b), pt(a0, T, y0a), pt(a0, T, t0), pt(a1, T, t1)]);
      face([pt(a0, 0, t0), pt(a1, 0, t1), pt(a1, T, t1), pt(a0, T, t0)], 0x8f8b83);
    }
    for (const a of [-Lw, Lw]) quads.push([pt(a, 0, gAt(a) - 0.5), pt(a, T, gAt(a) - 0.5), pt(a, T, topAt(a)), pt(a, 0, topAt(a)), 0x9b978e]);
    // a bare wall tagged low down, within reach: a band 2 m high along its face, in 8 m pieces, under its top
    if (!walls[sd < 0 ? 0 : 1] && A?.low && art) {
      const off = -0.03, band = 2;
      let k = sd > 0 ? 0 : 1;
      for (let a0 = -Lw + 0.3; a0 < Lw - 0.5; a0 += band * 4, k++) {
        const a1 = Math.min(Lw - 0.3, a0 + band * 4), f = (a1 - a0) / (band * 4);
        const l0 = gAt(a0) + 0.15, l1 = gAt(a1) + 0.15;
        const top = (a) => Math.min((Math.abs(a) <= W ? Math.min(at.y + 0.1, bottom) : topAt(a)) - 0.1, gAt(a) + 0.15 + band);
        // (split where the wing's slope starts, so the band keeps under the wall's top)
        const cuts = [a0, ...[-W, W].filter((w) => w > a0 && w < a1), a1];
        for (let j = 0; j + 1 < cuts.length; j++) {
          const b0 = cuts[j], b1 = cuts[j + 1], u0 = (b0 - a0) / (band * 4), u1 = (b1 - a0) / (band * 4);
          const lo0 = gAt(b0) + 0.15, lo1 = gAt(b1) + 0.15, h0 = top(b0 + (j > 0 ? 1e-6 : 0)), h1 = top(b1 - 1e-6);
          if (h0 - lo0 < 0.3 && h1 - lo1 < 0.3) continue;
          const U = (u) => (sd > 0 ? u : f - u + (1 - f) * 0);
          art.quad(`low:${k % 3}`, [pt(b0, off, lo0), pt(b1, off, lo1), pt(b1, off, Math.max(lo1, h1)), pt(b0, off, Math.max(lo0, h0))],
            [[U(u0), 0], [U(u1), 0], [U(u1), Math.max(0, h1 - lo1) / band], [U(u0), Math.max(0, h0 - lo0) / band]]);
        }
        void l0; void l1;
      }
    }
    // its mural, over the face from a hand above the sidewalk to under the wall's top (under the girders' foot in the
    // middle), as one picture across the whole wall
    const paint = walls[sd < 0 ? 0 : 1];
    if (paint && art?.has(paint)) {
      const lo = (a) => gAt(a) + 0.25;
      // the wings' tops, and the middle's under the girders' foot
      const hiWing = (a) => topAt(Math.sign(a) * Math.max(Math.abs(a), W + 1e-6)) - 0.15, hiMid = Math.min(at.y + 0.1, bottom) - 0.15;
      const pieces = [[-Lw + 0.3, -W, hiWing], [-W, W, () => hiMid], [W, Lw - 0.3, hiWing]];
      const yMin = Math.min(...xs.map(lo)), yMax = Math.max(hiWing(W), hiMid);
      const u = (a) => (a + Lw) / (2 * Lw), v = (y) => (y - yMin) / (yMax - yMin || 1);
      // read left to right as seen from the street (the wall's face looks back along the track, -sd)
      const U = (a) => (sd > 0 ? u(a) : 1 - u(a));
      const off = -0.03; // (just out from the face, toward the street)
      for (const [a0, a1, hi] of pieces) {
        const l0 = lo(a0), l1 = lo(a1), h0 = Math.max(l0, hi(a0)), h1 = Math.max(l1, hi(a1));
        if (h0 - l0 < 0.4 && h1 - l1 < 0.4) continue;
        art.quad(paint, [pt(a0, off, l0), pt(a1, off, l1), pt(a1, off, h1), pt(a0, off, h0)],
          [[U(a0), v(l0)], [U(a1), v(l1)], [U(a1), v(h1)], [U(a0), v(h0)]]);
      }
    }
  });
}

// (Lamp) The track over a railway bridge's embankment, between its spans over the streets: ballast as on the ground, and
// grass down the embankment's sides to the ground either side
function fillGeometry(p, s0, s1, quads, turf) {
  if (s1 - s0 < 0.5) return;
  const sub = { x: [], y: [], z: [] }, at = {};
  for (let s = s0; ; s = Math.min(s1, s + 2)) { sample(p, s, at); sub.x.push(at.x); sub.y.push(at.y); sub.z.push(at.z); if (s >= s1) break; }
  trackGeometry(sub, false, quads, false);
  slopeTurf(sub, turf);
}

// grass down an embankment's sides from the ballast's edge to the ground (on the segments `on` says)
function slopeTurf(sub, turf, on = null) {
  const m = sub.x.length;
  const side = (i) => {
    const a = Math.max(0, i - 1), b = Math.min(m - 1, i + 1);
    const dx = sub.x[b] - sub.x[a], dz = sub.z[b] - sub.z[a], L = Math.hypot(dx, dz) || 1;
    return [-dz / L, dx / L];
  };
  for (let i = 0; i + 1 < m; i++) {
    if (on && !on(i)) continue;
    for (const sd of [-1, 1]) {
      const edge = (j) => {
        const [nx, nz] = side(j), x = sub.x[j] + nx * 2.2 * sd, z = sub.z[j] + nz * 2.2 * sd, h = Math.max(0, sub.y[j] - groundUnderStreets(x, z));
        const o = 2.2 + 1.6 * h, fx = sub.x[j] + nx * o * sd, fz = sub.z[j] + nz * o * sd;
        return [[x, sub.y[j], z], [fx, groundUnderStreets(fx, fz) - 0.05, fz], h];
      };
      const [a, b, ha] = edge(i), [c2, d2, hb] = edge(i + 1);
      if (ha < 0.15 && hb < 0.15) continue;
      turf.push(...a, ...c2, ...d2, ...a, ...d2, ...b);
    }
  }
}

function buildRailways(group, crossings = [], wolverine = null) {
  const rail = GEO.rail;
  const result = { group, trains: [], update() {}, trackTop: () => -Infinity };
  if (!rail) return result;
  const bridges = [];

  // The track: one merged mesh of ballast, decks and rails, and the ties as one instanced mesh
  const quads = [];
  const ties = [];
  const turf = []; // (Lamp) the banks off a bridge over a street (bankTurf)
  const art = bridgeArt(); // (Lamp) the murals, tags and clearance signs on its bridges over the streets
  const cells = new Map(), CELL = 20, cellKey = (ix, iz) => ix * 100003 + iz;
  // the ground's pieces first, so each bridge can run level with the track at its two ends
  const groundPaths = new Map(), ends = [];
  for (const [flat, bridge] of rail.tracks) {
    if (bridge || flat.length < 4) continue;
    const p = railPath(flat, false);
    groundPaths.set(flat, p);
    const n = p.x.length - 1;
    ends.push([p.x[0], p.z[0], p.y[0]], [p.x[n], p.z[n], p.y[n]]);
  }
  const endAt = (x, z) => {
    let best = null, bd = 4;
    for (const [ex, ez, ey] of ends) {
      const d = Math.hypot(ex - x, ez - z);
      if (d < bd) { bd = d; best = ey; }
    }
    return best;
  };
  for (const [flat, bridge] of rail.tracks) {
    if (flat.length < 4) continue;
    const p = groundPaths.get(flat)
      || railPath(flat, true, 5, [endAt(flat[0], flat[1]), endAt(flat[flat.length - 2], flat[flat.length - 1])]);
    if (bridge) {
      p.box = [Math.min(...p.x) - 4, Math.max(...p.x) + 4, Math.min(...p.z) - 4, Math.max(...p.z) + 4];
      bridges.push(p);
    }
    // (over the river, river.js draws the deck and its piers: just the ties and rails on it here)
    // (Lamp) a bridge over the streets: a short girder span over each street, the track on its embankment between
    // (streetCrossings); over the river, river.js draws the deck and its piers: just the ties and rails on it here, and
    // over N Main the abutments' paint and its clearance signs
    const over = bridge ? streetCrossings(p) : [];
    if (bridge && !p.river && over.length) {
      p.spans = over;
      const steel = girderSteel(over);
      let s0 = 0;
      for (const c of over) { fillGeometry(p, s0, c.s0 - 0.6, quads, turf); spanGeometry(p, c, quads, steel, art); s0 = c.s1 + 0.6; }
      fillGeometry(p, s0, p.length, quads, turf);
      trackGeometry(p, true, quads, true);
      bankTurf(p, turf);
    } else {
      trackGeometry(p, bridge && !p.river, quads, bridge && p.river, 0x1d1c1b);
      if (bridge && p.river) {
        for (const c of over) {
          if (!BRIDGE_ART[c.road]) continue;
          const d = bridgeDecks().find((k) => k.kind === 1 && k.points.some((q) => Math.hypot(q[0] - c.x, q[1] - c.z) < 6));
          spanGeometry(p, c, quads, 0x5e3523, art, false, (d?.half ?? 2.1) + 0.25);
        }
      }
    }
    if (!bridge && p.lifted?.some((v) => v)) slopeTurf(p, turf, (i) => p.lifted[i] || p.lifted[i + 1]);
    // its stretches on the ground, indexed for trackTop
    if (!bridge) {
      for (let i = 0; i + 1 < p.x.length; i++) {
        const seg = [p.x[i], p.z[i], p.x[i + 1], p.z[i + 1], p.y[i], p.y[i + 1]];
        const ix0 = Math.floor((Math.min(seg[0], seg[2]) - 3) / CELL), ix1 = Math.floor((Math.max(seg[0], seg[2]) + 3) / CELL);
        const iz0 = Math.floor((Math.min(seg[1], seg[3]) - 3) / CELL), iz1 = Math.floor((Math.max(seg[1], seg[3]) + 3) / CELL);
        for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
          const k = cellKey(ix, iz);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(seg);
        }
      }
    }
    const at = {};
    for (let s = 0.3; s < p.length; s += TIE_STEP) {
      sample(p, s, at);
      const b = {};
      sample(p, Math.min(p.length, s + 0.5), b);
      // (on a bridge's embankment between its spans, in the ballast as on the ground)
      // (ties set into the ballast, their tops a hand over it; on a span's open floor, on it)
      const onDeck = bridge && !p.river && (!p.spans || p.spans.some((c) => s > c.s0 - 0.6 && s < c.s1 + 0.6));
      ties.push(at.x, at.y + (onDeck ? 0.12 : 0.13), at.z, Math.atan2(b.x - at.x, b.z - at.z));
    }
    // piers under a bridge, every 18 m, down to the ground
    if (bridge && !p.spans) {
      for (let s = 9; s < p.length - 4; s += 18) {
        sample(p, s, at);
        const g = groundUnderStreets(at.x, at.z), h = at.y - 1.3 - g;
        // (none in a road the bridge crosses: there the deck stands over the road, deckTop above groundHeight)
        if (h < 0.8 || deckTop(at.x, at.z) - g > 3) continue;
        const b = {};
        sample(p, s + 0.5, b);
        const yaw = Math.atan2(b.x - at.x, b.z - at.z);
        quads.push(...pierQuads(at.x, g - 0.5, at.z, h + 0.5, yaw));
      }
    }
  }
  // How high something driving or walking over the track rides at (x, z): up on its ties and rails between the
  // ballast's shoulders, sloping down off them to the ground, or -Infinity away from it (controllers.js)
  // whether (x, z) is within r m of a track's middle (parked-cars.js keeps its cars off them)
  result.nearTrack = (x, z, r) => {
    const list = cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return false;
    for (const [x0, z0, x1, z1] of list) {
      const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / L2));
      if (Math.hypot(x - x0 - dx * t, z - z0 - dz * t) < r) return true;
    }
    return false;
  };
  result.trackTop = (x, z) => {
    const list = cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return -Infinity;
    let top = -Infinity;
    for (const [x0, z0, x1, z1, y0, y1] of list) {
      const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / L2));
      const o = Math.hypot(x - x0 - dx * t, z - z0 - dz * t);
      if (o >= 2.2) continue;
      const h = o <= 1.3 ? 0.36 : 0.36 * (2.2 - o) / 0.9;
      top = Math.max(top, y0 + (y1 - y0) * t + h);
    }
    return top;
  };
  const trackMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  const TRACK_CELL = 600, trackCells = new Map();
  for (const [a, b, c, d, hex] of quads) {
    const key = Math.floor(a[0] / TRACK_CELL) * 10000 + Math.floor(a[2] / TRACK_CELL);
    let cell = trackCells.get(key);
    if (!cell) trackCells.set(key, (cell = { pos: [], col: [] }));
    const k = C(hex);
    cell.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) cell.col.push(k.r, k.g, k.b);
  }
  let firstTrack = null;
  for (const { pos, col } of trackCells.values()) {
    const trackGeo = new THREE.BufferGeometry();
    trackGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    trackGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    trackGeo.computeVertexNormals();
    const track = new THREE.Mesh(trackGeo, trackMat);
    track.name = 'RailTrack';
    track.receiveShadow = true;
    track.userData.cullDistance = 900;
    if (firstTrack) track.userData.sharesPipelineWith = firstTrack;
    else firstTrack = track;
    group.add(track);
  }
  if (turf.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(turf, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, Object.assign(createParkLawnMaterial(false), { side: THREE.DoubleSide }));
    mesh.name = 'RailBanks';
    mesh.receiveShadow = true;
    mesh.userData.cullDistance = 700;
    group.add(mesh);
  }
  const artMesh = art.mesh();
  if (artMesh) { artMesh.name = 'RailBridgeArt'; group.add(artMesh); }
  const tieGeo = new THREE.BoxGeometry(2.6, 0.16, 0.24).translate(0, 0.1, 0);
  const tieMesh = new THREE.InstancedMesh(tieGeo, new THREE.MeshStandardNodeMaterial({ color: 0x4a3b2e, roughness: 0.95 }), ties.length / 4);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  for (let i = 0; i < ties.length / 4; i++) {
    q.setFromAxisAngle(up, ties[i * 4 + 3]);
    tieMesh.setMatrixAt(i, m.compose(v.set(ties[i * 4], ties[i * 4 + 1], ties[i * 4 + 2]), q, one));
  }
  tieMesh.name = 'RailTies';
  tieMesh.receiveShadow = true;
  tieMesh.userData.cullDistance = 350;
  group.add(tieMesh);

  // The trains, one on each long line
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 });
  const made = {};
  const carGeometry = (spec) => {
    if (made[spec]) return made[spec];
    const [kind, hex] = spec.split(':');
    const parts = [];
    // ':rev' a car turned round (the Wolverine's tail locomotive); else ':0x…' its colour
    const rev = hex === 'rev';
    const L = hex && !rev ? CAR_KINDS[kind](parts, Number(hex)) : CAR_KINDS[kind](parts);
    const geo = mergeGeometries(parts.map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g; }), false);
    if (rev) geo.rotateY(Math.PI);
    return (made[spec] = { geo, L });
  };
  const trainsGroup = new THREE.Group();
  trainsGroup.name = 'Trains';
  group.add(trainsGroup);
  for (const [name, flat] of rail.routes || []) {
    const spec = TRAINS[name];
    if (!spec) continue;
    // a bridge on the route keeps its level deck, so the train doesn't dip under it
    const path = routePath(flat, bridges);
    const cars = spec.cars.map((c) => {
      const { geo, L } = carGeometry(c);
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = true;
      mesh.matrixAutoUpdate = true;
      trainsGroup.add(mesh);
      const kind = c.split(':')[0];
      return { mesh, L, kind, cab: CAB_BACK[kind] };
    });
    const length = cars.reduce((s, c) => s + c.L + 1, 0);
    const train = { name, path, cars, length, speed: spec.speed, wait: spec.wait, horn: spec.horn, label: spec.label, drive: spec.drive,
      order: cars.slice(), pushPull: !spec.runs,
      s: Math.min(path.length - 1, length + (path.length - length) * 0.3), dir: 1, v: 0, waiting: 0, sinceHorn: 999 };
    // (a train on a timetable or runs starts off the line, out of sight, until its first update places it)
    if ((spec.timetable && wolverine?.trips?.length) || spec.runs) { train.s = -1e9; train.hidden = true; }
    if (spec.timetable && wolverine?.trips?.length) {
      // its platform: the point of the line nearest the Depot Street station, and which way along it is west
      let best = Infinity;
      const o = {};
      for (let s = 0; s < path.length; s += 2) {
        sample(path, s, o);
        const d = (o.x - STATION.x) ** 2 + (o.z - STATION.z) ** 2;
        if (d < best) { best = d; train.platform = s; }
      }
      const a = {}, b = {};
      sample(path, Math.max(0, train.platform - 50), a);
      sample(path, Math.min(path.length, train.platform + 50), b);
      train.west = b.x < a.x ? 1 : -1;
      train.timetable = wolverine.trips;
      train.moving = false;
    }
    if (spec.runs) {
      // a freight on its runs: which end of the line it comes in at (north is -z)
      const z0 = path.z[0], z1 = path.z[path.z.length - 1];
      train.inDir = (spec.from === 'south') === (z0 > z1) ? 1 : -1;
      train.runs = spec.runs;
    }
    train.hornAt = { x: 0, y: 0, z: 0, seed: 0.7 }; // where its horn is: the lead locomotive's cab
    train.blown = new Set(); // the crossings ahead it has sounded its horn for
    train.hornEnd = -Infinity;
    result.trains.push(train);
  }
  const at = {}, front = {}, back = {};
  const place = (train) => {
    // the train's head is at s, its cars behind it the other way from where it's going
    let s = train.s;
    for (const car of train.cars) {
      const mid = s - train.dir * car.L / 2;
      s -= train.dir * (car.L + 1);
      // a car past either end of the line isn't there yet (or any more): hidden one by one as each passes the end,
      // rather than heaped on its last point
      car.mesh.visible = mid >= 0 && mid <= train.path.length;
      if (!car.mesh.visible) continue;
      sample(train.path, mid + car.L * 0.35, front);
      sample(train.path, mid - car.L * 0.35, back);
      const fy = front.y, by = back.y; // (the route's own profile, its bridges' decks in it)
      const dx = front.x - back.x, dz = front.z - back.z, h = Math.hypot(dx, dz) || 1;
      car.mesh.position.set((front.x + back.x) / 2, (fy + by) / 2 + TOP - 0.02, (front.z + back.z) / 2);
      // facing the way it was built, or turned round to lead the other way (settle: `turned`)
      if (train.turned) car.mesh.rotation.set(Math.atan2(fy - by, h), Math.atan2(dx, dz) + Math.PI, 0, 'YXZ');
      else car.mesh.rotation.set(-Math.atan2(fy - by, h), Math.atan2(dx, dz), 0, 'YXZ');
    }
  };
  // Braking into a stop and pulling away from it: how far from the stop the head is `tau` seconds before (ahead) or
  // after (gone), for a train whose line speed is V
  const BRAKE = 0.55, PULL = 0.4;
  const ahead = (V, tau) => tau < V / BRAKE ? 0.5 * BRAKE * tau * tau : V * V / (2 * BRAKE) + V * (tau - V / BRAKE);
  const gone = (V, tau) => tau < V / PULL ? 0.5 * PULL * tau * tau : V * V / (2 * PULL) + V * (tau - V / PULL);
  const hide = (t) => {
    t.s = -1e9; // gates stay up
    t.v = 0;
    t.hidden = true;
    for (const car of t.cars) car.mesh.visible = false;
    t.moving = false;
  };
  // Where the clock puts it (s, going v along dir), eased there: between the clock's whole seconds the train carries
  // on at its speed, so it never moves in steps. Hidden once wholly off the line. `pushPull`: a change of direction
  // reverses the cars (the last car leads); else the engines have run round the train and lead again.
  const settle = (t, dt, s, v, dir, key, sec, pushPull, onHorn) => {
    if (dir !== t.dir) { t.dir = dir; if (pushPull) t.cars.reverse(); }
    // (a freight runs round rather than push-pull: going the line's other way, its cars are turned to face it)
    t.turned = !pushPull && dir < 0;
    if (t.stopKey === key && Math.abs(s - t.s) < 40) t.s += Math.max(-4, Math.min(4, s + dir * v * (t.frac = (t.frac || 0) + dt) - t.s)) * Math.min(1, dt * 8);
    else t.s = s;
    if (t.lastSec !== sec) { t.lastSec = sec; t.frac = 0; }
    t.stopKey = key;
    const inside = t.s - dir * t.length > -50 && t.s - dir * t.length < t.path.length + 50 && t.s > -50 && t.s < t.path.length + 50;
    if (!inside) { hide(t); return; }
    t.hidden = false;
    t.v = v;
    t.waiting = v === 0 ? 1 : 0;
    // two short blasts as it sets off from a stop (on the line, not coming in at its end)
    if (t.horn && onHorn && v > 0 && t.moving === false && t.wasStopped) { sample(t.path, t.s, t.hornAt); t.hornAt.y += 4; onHorn(t.hornAt, 0, 'start'); }
    t.wasStopped = v === 0;
    t.moving = v > 0;
    place(t);
  };
  // A train on Amtrak's timetable: the stop at Ann Arbor in service today nearest the time now puts
  // it braking down the line toward the platform, standing there between its arrival and departure, or pulling away;
  // with no train due it is off the end of the line, out of sight
  const runTimetable = (t, dt, onHorn) => {
    const now = localTime(Date.now());
    let stop = null, into = Infinity;
    // (once the timetable's last day has passed, its trains keep running on their weekdays as they did, not none)
    // (the last of its service periods)
    const last = t.lastDay ??= t.timetable.reduce((m, trip) => (trip[7] > m ? trip[7] : m), '');
    const lapsed = now.date > last;
    for (const trip of t.timetable) {
      const [, , , arr, dep, days, from, to] = trip;
      if (lapsed ? to !== last : now.date < from || now.date > to) continue;
      if (days[now.weekday] !== '1') continue;
      // seconds after its arrival (negative before it), looked at within the time it takes to cross the line
      const since = now.sec - arr;
      if (since < -RUN_WINDOW || now.sec - dep > RUN_WINDOW) continue;
      if (Math.abs(since) < Math.abs(into)) { into = since; stop = trip; }
    }
    if (!stop) { hide(t); return; }
    const [, way, , arr, dep] = stop;
    const dir = way === 'west' ? t.west : -t.west;
    // the head stops with the train along the platform
    const stopAt = t.platform + dir * t.length * 0.5;
    const V = t.speed;
    let s, v;
    if (now.sec < arr) { const tau = arr - now.sec; s = stopAt - dir * ahead(V, tau); v = Math.min(V, BRAKE * tau); }
    else if (now.sec < dep) { s = stopAt; v = 0; }
    else { const tau = now.sec - dep; s = stopAt + dir * gone(V, tau); v = Math.min(V, PULL * tau); }
    settle(t, dt, s, v, dir, stop, now.sec, true, onHorn);
  };
  // A freight on its runs (TRAINS `runs`): in from its end of the line at line speed, braking to a stop near the far
  // end, switching there, and out again with its engines leading, off the end; out of sight between runs
  const runFreight = (t, dt, onHorn) => {
    const now = localTime(Date.now());
    const V = t.speed, P = t.path.length, dirIn = t.inDir;
    const stopAt = dirIn > 0 ? P - 15 : 15;
    const tIn = (P + 100) / V + V / BRAKE, tOut = (P + t.length + 100) / V + V / PULL;
    let run = null, sec = 0;
    for (const r of t.runs) {
      // today's run, or yesterday's still going after midnight
      for (const [day, offset] of [[now.weekday, 0], [(now.weekday + 6) % 7, 86400]]) {
        const x = now.sec + offset;
        if (r.days[day] === '1' && x > r.arr - tIn && x < r.arr + r.dwell + tOut) { run = r; sec = x; }
      }
    }
    if (!run) { hide(t); return; }
    const dep = run.arr + run.dwell;
    let s, v, dir;
    if (sec < run.arr) { const tau = run.arr - sec; s = stopAt - dirIn * ahead(V, tau); v = Math.min(V, BRAKE * tau); dir = dirIn; }
    else if (sec < dep) { s = stopAt; v = 0; dir = dirIn; }
    // run round: the engines at what was the back, heading out
    else { const tau = sec - dep; dir = -dirIn; s = stopAt - dirIn * t.length + dir * gone(V, tau); v = Math.min(V, PULL * tau); }
    settle(t, dt, s, v, dir, run, now.sec, false, onHorn);
  };
  for (const t of result.trains) place(t);
  const gates = buildCrossingGates(group, crossings, rail, result.trains);
  result.crossings = gates.list || [];

  // The horn for the crossings ahead (49 CFR 222.21; Ann Arbor has no quiet zone): 15 to 20 s before the lead engine
  // reaches each public crossing, long, long, short, long, the last held until it's there. Crossings close together
  // (each reached within 8 s of the one before) share one call, its last blast held through them all, as an engineer
  // does downtown; a crossing it will reach while the horn's still blowing is covered by it; one too near for the whole
  // call when the horn falls quiet gets one long blast.
  let clock = 0;
  const LEAD_TIME = 17, CHAIN = 8, HOLD_MAX = 30;
  const coming = [];
  const hornAhead = (t, k, onHorn) => {
    if (!t.horn || !onHorn || t.hidden) return;
    if (t.v < 0.5) { t.blown.clear(); return; }
    coming.length = 0;
    for (const c of result.crossings) {
      const s = c.at[k];
      if (s === null) continue;
      const d = (s - t.s) * t.dir;
      if (d <= 0) { t.blown.delete(c); continue; }
      if (t.blown.has(c)) continue;
      const eta = d / Math.max(t.v, 2);
      if (clock + eta <= t.hornEnd + 1.5) { t.blown.add(c); continue; }
      if (eta < LEAD_TIME + HOLD_MAX) coming.push({ c, eta });
    }
    if (clock < t.hornEnd || !coming.length) return;
    coming.sort((a, b) => a.eta - b.eta);
    if (coming[0].eta > LEAD_TIME) return;
    let n = 1;
    while (n < coming.length && coming[n].eta - coming[n - 1].eta < CHAIN && coming[n].eta < HOLD_MAX) n++;
    const hold = coming[n - 1].eta, first = coming[0].c;
    const kind = coming[0].eta > HORN_PATTERN + 1.5 ? 'crossing' : 'long';
    sample(t.path, t.s, t.hornAt); t.hornAt.y += 4;
    onHorn(t.hornAt, hold, kind);
    t.hornEnd = clock + hold;
    for (let i = 0; i < n; i++) t.blown.add(coming[i].c);
    console.log(`[rail] horn: ${t.name} ${kind === 'crossing' ? 'long-long-short-long' : 'long'} for the crossing at (${first.x.toFixed(0)}, ${first.z.toFixed(0)}), ${coming[0].eta.toFixed(1)} s ahead at ${(t.v * 2.237).toFixed(0)} mph${n > 1 ? `, held ${hold.toFixed(1)} s through ${n} crossings` : ''}`);
  };

  // (Lamp) A train the player drives (controllers.js boardTrain, driveTrain): off its timetable or runs while it's
  // theirs, along its own line and nowhere else. `driven` while it's the player's (standing where they climbed down
  // too: it waits there for them, as their car would); `standing` once they've taken something else, left where it
  // stood until they're well away from it (STAND_AWAY), and then back on its timetable as the clock has it.
  const STAND_AWAY = 600, G = 9.81, CREEP = 3;
  const tail = (t) => t.s - t.dir * (t.length - 1);
  // the locomotive at the head (`cars[0]`), or one at the tail it could be driven from: a push-pull train's (the
  // passenger train's turned-round one at its back)
  const cabAt = (t, back, out) => {
    const c = back ? t.cars[t.cars.length - 1] : t.cars[0];
    if (!c.cab || !c.mesh.visible) return null;
    return sample(t.path, back ? tail(t) + t.dir * c.cab : t.s - t.dir * c.cab, out);
  };
  // The cab nearest (x, z) within `reach` of the train's side, of a train standing or creeping (under CREEP) that no
  // one is driving: { t, back, x, z, d }, `back` its tail's locomotive
  const cabPoint = {};
  result.nearestCab = (x, z, y, reach) => {
    let best = null;
    for (const t of result.trains) {
      if (t.hidden || t.driven || Math.abs(t.v) > CREEP) continue;
      for (const back of t.pushPull ? [false, true] : [false]) {
        const at = cabAt(t, back, cabPoint);
        if (!at || Math.abs(at.y + TOP - y) > 3) continue;
        const d = Math.max(0, Math.hypot(at.x - x, at.z - z) - 1.55);
        if (d < reach && (!best || d < best.d)) best = { t, back, x: at.x, z: at.z, d };
      }
    }
    return best;
  };
  // Taken (from its head's cab, or `back` from its tail's, which then leads): off the timetable, its speed kept
  result.take = (t, back = false) => {
    if (back && t.pushPull) { t.s = tail(t); t.dir = -t.dir; t.cars.reverse(); t.v = -t.v; }
    t.driven = true;
    t.standing = false;
    t.hidden = false;
    t.waiting = 0;
    t.held = 2;
    t.blown.clear();
    place(t);
    log(`[rail] the player took the ${t.label} at ${t.s.toFixed(0)} m along its line, going ${(Math.abs(t.v) * 2.237).toFixed(0)} mph`);
  };
  // Put back as a reload found it (controllers.js resumeTrain): its head at `s` going `dir`, a push-pull train's cars
  // the other way round if `flipped`; null for a train this line doesn't have
  result.restore = (name, s, dir, flipped) => {
    const t = result.trains.find((k) => k.name === name);
    if (!t || !Number.isFinite(s) || !(dir === 1 || dir === -1)) return null;
    t.cars = t.order.slice();
    if (t.pushPull && flipped) t.cars.reverse();
    t.dir = dir;
    t.turned = !t.pushPull && dir < 0;
    t.s = Math.max(0, Math.min(t.path.length, s));
    t.v = 0;
    t.stopKey = null;
    t.hidden = false;
    place(t);
    sample(t.path, t.s, t.hornAt); t.hornAt.y += 4;
    return t;
  };
  result.flipped = (t) => t.cars[0] !== t.order[0];
  result.release = (t, stand = true) => {
    t.driven = false;
    t.v = 0;
    t.waiting = 1;
    t.standing = stand;
    if (stand) log(`[rail] the ${t.label} left standing at ${t.s.toFixed(0)} m along its line`);
  };
  // a new game: every train back on its timetable
  result.home = () => { for (const t of result.trains) { t.driven = false; t.standing = false; t.v = 0; t.stopKey = null; } };
  // Where its driver sits: the lead cab, its seat's height, and the way the train's head points (a heading as the
  // car's: x by its sine, z by its cosine)
  const behind = {};
  result.cab = (t, out) => {
    if (!cabAt(t, false, out)) sample(t.path, t.s, out);
    sample(t.path, t.s - t.dir * 8, behind);
    const hx = out.x - behind.x, hz = out.z - behind.z;
    // (the head and the seat a hair apart: the line at its head instead)
    if (hx * hx + hz * hz > 1e-4) out.heading = Math.atan2(hx, hz);
    out.y += TOP;
    return out;
  };
  // Another train's car at (x, y, z), within `pad` of its body
  const struck = (me, x, y, z, pad) => {
    for (const o of result.trains) {
      if (o === me || o.hidden) continue;
      for (const c of o.cars) {
        const m = c.mesh;
        if (!m.visible) continue;
        const dx = x - m.position.x, dz = z - m.position.z;
        if (dx * dx + dz * dz > (c.L / 2 + 3) ** 2 || Math.abs(y - m.position.y) > 4) continue;
        const ts = Math.sin(m.rotation.y), tc = Math.cos(m.rotation.y);
        if (Math.abs(dx * tc - dz * ts) < 1.55 + pad && Math.abs(dx * ts + dz * tc) < c.L / 2 + pad) return o;
      }
    }
    return null;
  };
  // One step of driving it: `power` 0..1 the throttle (ahead, or backing up once stopped), `brake` 0..1 the train's
  // brakes (backing up from a stop), `emergency` all of them at once. Heavy, as a train is: its engines' pull limited
  // by the rails' grip at a crawl and by their power after that, the line's grade holding it back up a bank and
  // running it on down one, rolling and air resistance, and brakes that take a long way to stop it. Stopped dead by
  // the end of its line (where the track leaves the town) and by another train's cars in its way, never off the
  // rails: what it hit at is returned (m/s, 0 for nothing). Backing up is slow, at most 5 m/s.
  const end0 = {}, end1 = {};
  result.drive = (t, dt, power, brake, emergency) => {
    const D = t.drive;
    t.held = 2;
    let v = t.v;
    // the line's grade under it, rising the way its head points
    sample(t.path, t.s - t.dir * 12, end0); sample(t.path, t.s + t.dir * 8, end1);
    const grade = (end1.y - end0.y) / 20;
    // the throttle ahead (rolling ahead or stopped), the brake key backing it up from a stop
    const pull = power > 0 && v >= -0.1 && !emergency && v < D.top ? power * Math.min(D.pull, D.power / Math.max(1, v)) : 0;
    const reverse = brake > 0 && power <= 0 && v <= 0.1 && !emergency && v > -5 ? -brake * D.pull * 0.6 : 0;
    v += (pull + reverse - G * grade) * dt;
    // the brakes (and rolling and air resistance) only ever slow it, never send it back
    const braking = emergency ? D.emergency : v > 0.1 && brake > 0 ? brake * D.brake : v < -0.1 && power > 0 ? power * D.brake : 0;
    const slow = (braking + 0.012 + 0.00006 * v * v) * dt;
    v = Math.abs(v) <= slow ? 0 : v - Math.sign(v) * slow;
    // standing on its brakes with nothing held: it stays put, on a grade too
    if (Math.abs(v) < 0.05 && !pull && !reverse) v = 0;
    const was = t.s, P = t.path.length, L = t.length - 1;
    let s = was + t.dir * v * dt, bump = 0;
    // the ends of its line: its head and its tail both stay on it
    const lo = Math.min(t.dir > 0 ? L : 0, was), hi = Math.max(t.dir > 0 ? P : P - L, was);
    if (s < lo || s > hi) { s = Math.max(lo, Math.min(hi, s)); bump = Math.abs(v); v = 0; }
    // another train's cars just past the end it's going toward
    if (v !== 0) {
      sample(t.path, v > 0 ? s + t.dir * 0.6 : s - t.dir * (L + 0.6), end0);
      const other = struck(t, end0.x, end0.y + TOP + 1.5, end0.z, 0.3);
      if (other) {
        // (not each nudge against it as the throttle's held)
        if (Math.abs(v) > 0.5) log(`[rail] the ${t.label} ran into the ${other.label} at ${(Math.abs(v) * 2.237).toFixed(0)} mph`);
        bump = Math.abs(v); v = 0; s = was;
      }
    }
    t.s = s;
    t.v = v;
    t.waiting = v === 0 ? 1 : 0;
    place(t);
    sample(t.path, t.s, t.hornAt); t.hornAt.y += 4;
    return bump;
  };
  // A train the player isn't at the controls of any more (switched to something else on the move): it brakes to a
  // stop on its own, where its line or another train lets it
  const runOn = (t, dt) => {
    if (t.v === 0) return;
    const slow = t.drive.brake * dt, was = t.s, P = t.path.length, L = t.length - 1;
    t.v = Math.abs(t.v) <= slow ? 0 : t.v - Math.sign(t.v) * slow;
    t.s = Math.max(Math.min(t.dir > 0 ? L : 0, was), Math.min(Math.max(t.dir > 0 ? P : P - L, was), t.s + t.dir * t.v * dt));
    sample(t.path, t.v >= 0 ? t.s + t.dir * 0.6 : tail(t) - t.dir * 0.6, end0);
    if (struck(t, end0.x, end0.y + TOP + 1.5, end0.z, 0.3)) { t.s = was; t.v = 0; }
    t.waiting = t.v === 0 ? 1 : 0;
    place(t);
  };
  // a train on its timetable that would run into one the player has (its head or its tail in that one's cars): held
  // where it was, stopped, until the way is clear
  const blocked = (t) => {
    for (const end of [t.s, tail(t)]) {
      sample(t.path, end, end1);
      const o = struck(t, end1.x, end1.y + TOP + 1.5, end1.z, 0.5);
      if (o && (o.driven || o.standing)) return true;
    }
    return false;
  };

  // Each frame: every train where its timetable or runs put it (a train with no timetable runs back and forth: it
  // accelerates toward the line speed, slows to a stop at the end of the line, waits, and goes back); its horn for the
  // crossings ahead; the gates; and the crossing bells (`onBells` gets the crossings, each `on` while its lamps flash).
  // (`near`: where the player is, for a train they left standing: STAND_AWAY)
  result.update = (dt, onHorn, onBells, near = null) => {
    clock += dt;
    const theirs = result.trains.some((t) => t.driven || t.standing);
    result.trains.forEach((t, k) => {
      if (t.standing && near && Math.hypot(near.x - t.hornAt.x, near.z - t.hornAt.z) > STAND_AWAY) {
        t.standing = false;
        t.stopKey = null;
        log(`[rail] the ${t.label} left standing is back on its timetable`);
      }
      const was = t.s;
      // the player's: driven (result.drive), or braking to a stop on its own once nobody is
      if (t.driven || t.standing) { if (t.driven && --t.held <= 0) runOn(t, dt); }
      else if (t.timetable) runTimetable(t, dt, onHorn);
      else if (t.runs) runFreight(t, dt, onHorn);
      else if (t.waiting > 0) {
        t.waiting -= dt;
        if (t.waiting <= 0) {
          // back the way it came: the last car leads now (Amtrak runs push-pull), the cars where they stood
          t.s -= t.dir * t.length;
          t.dir = -t.dir;
          t.cars.reverse();
          if (t.horn && onHorn) { sample(t.path, t.s, t.hornAt); t.hornAt.y += 4; onHorn(t.hornAt, 0, 'start'); }
        }
      } else {
        const left = t.dir > 0 ? t.path.length - t.s : t.s;
        const target = Math.min(t.speed, Math.sqrt(Math.max(0, left - 2) * 2 * 0.35));
        t.v += Math.max(-1.2 * dt, Math.min(0.35 * dt, target - t.v));
        t.s += t.dir * t.v * dt;
        if (left < 2.5 && t.v < 0.3) { t.v = 0; t.waiting = t.wait; t.s = t.dir > 0 ? t.path.length : 0; }
        place(t);
      }
      if (theirs && !t.driven && !t.standing && !t.hidden && was > -100 && blocked(t)) {
        t.s = was;
        t.v = 0;
        t.waiting = 1;
        place(t);
      }
      if (!t.hidden) { sample(t.path, t.s, t.hornAt); t.hornAt.y += 4; }
      // (one the player drives sounds its horn when they do)
      if (!t.driven) hornAhead(t, k, onHorn);
    });
    gates.update(dt);
    if (onBells && result.crossings.length) onBells(result.crossings);
  };
  return result;
}

// --- Crossing gates where a street crosses the tracks at grade (rail-crossings.json, OpenStreetMap's level crossings):
// on each side of the tracks, at the curb on the right of the traffic coming up to them, a mast with a crossbuck, two
// red lamps and a red and white striped arm across the lanes. When a train comes within about 160 m, the lamps flash
// in turn and the arms come down; once it has passed they go up again.
const ARM_UP = 1.45, ARM_DOWN = 0.03, LEAD = 160;
function buildCrossingGates(group, crossings, rail, trains) {
  const none = { update() {} };
  const G = GEO.roadGraph;
  if (!crossings.length || !G) return none;
  // the streets' and the main tracks' straight pieces near each crossing
  const N = G.nodes;
  const near = (x, z, x0, z0, x1, z1) => {
    const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / L2));
    return Math.hypot(x0 + dx * t - x, z0 + dz * t - z);
  };
  const closest = (x, z, lines, max) => {
    let best = null, bd = max;
    for (const { pts, data } of lines) {
      for (let i = 0; i + 3 < pts.length; i += 2) {
        if (Math.abs(pts[i] - x) > max + 200 && Math.abs(pts[i + 2] - x) > max + 200) continue;
        const d = near(x, z, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
        if (d < bd) {
          const dx = pts[i + 2] - pts[i], dz = pts[i + 3] - pts[i + 1], L = Math.hypot(dx, dz) || 1;
          bd = d; best = { dx: dx / L, dz: dz / L, data };
        }
      }
    }
    return best;
  };
  const streets = [];
  for (const [a, b, , w, , , flat, cls] of G.links) {
    if (cls === 0) continue;
    streets.push({ pts: [N[a * 2], N[a * 2 + 1], ...flat, N[b * 2], N[b * 2 + 1]], data: w });
  }
  const tracks = rail.tracks.filter(([flat, bridge]) => !bridge && flat.length >= 4).map(([flat]) => ({ pts: flat, data: 0 }));

  const posts = [], list = [];
  for (let i = 0; i + 2 < crossings.length; i += 3) {
    const x = crossings[i], z = crossings[i + 1], gated = crossings[i + 2];
    const road = closest(x, z, streets, 14), track = closest(x, z, tracks, 10);
    if (!road || !track) continue;
    if (list.some((c) => Math.hypot(c.x - x, c.z - z) < 18)) continue; // two tracks side by side: one pair of gates
    const sin = Math.abs(road.dx * track.dz - road.dz * track.dx);
    if (sin < 0.25) continue;
    const half = Math.min(9, Math.max(3.5, road.data / 2));
    const D = Math.min(16, 4.2 / sin + 1.5);
    const rx = -road.dz, rz = road.dx; // the right of travel along the street's direction
    // (D: how far either side of the crossing along the street its gates stand, where traffic.js holds cars and walkers)
    const c = { x, y: groundHeight(x, z), z, gated, on: false, t: 0, arm: ARM_UP, at: trains.map(() => null), first: posts.length, D, dx: road.dx, dz: road.dz };
    for (const side of [1, -1]) {
      // traffic heading `side` along the street meets this gate before the tracks
      const px = x - side * road.dx * D + side * rx * (half + 0.7), pz = z - side * road.dz * D + side * rz * (half + 0.7);
      const ax = -side * rx, az = -side * rz; // the arm reaches back over the lanes
      posts.push({ x: px, y: groundHeight(px, pz), z: pz, yaw: Math.atan2(-az, ax), len: Math.min(half + 0.2, 8.5) });
    }
    // where on each train's line this crossing is
    trains.forEach((t, k) => {
      const p = t.path;
      let bd = 12, bs = null;
      for (let j = 0; j < p.x.length; j++) {
        const d = Math.hypot(p.x[j] - x, p.z[j] - z);
        if (d < bd) { bd = d; bs = p.d[j]; }
      }
      c.at[k] = bs;
    });
    list.push(c);
  }
  if (!list.length) return none;

  // the masts: a pole, a crossbuck, a crossbar with two lamps' hoods, and the arm's counterweight box
  const parts = [
    box(0.16, 4.0, 0.16, 0, 2.0, 0, 0xd9d9d6),
    box(0.5, 0.5, 0.4, 0.15, 1.05, 0, 0x3a3a3a),
    box(1.1, 0.12, 0.08, 0, 2.45, -0.1, 0x1c1c1c),
    box(0.34, 0.34, 0.06, -0.38, 2.45, -0.15, 0x111111),
    box(0.34, 0.34, 0.06, 0.38, 2.45, -0.15, 0x111111),
    box(0.4, 0.35, 0.1, 0, 3.05, -0.1, 0x111111),
    tinted(new THREE.BoxGeometry(1.5, 0.22, 0.03).rotateZ(Math.PI / 4).translate(0, 3.6, -0.12), 0xf4f4f0),
    tinted(new THREE.BoxGeometry(1.5, 0.22, 0.03).rotateZ(-Math.PI / 4).translate(0, 3.6, -0.13), 0xf4f4f0)
  ];
  const strip = (g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g; };
  const postGeo = mergeGeometries(parts.map(strip), false);
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6 });
  const postMesh = new THREE.InstancedMesh(postGeo, mat, posts.length);
  // the arm: 1 m long from its pivot along +x, in red and white stripes, stretched to each street's width
  const armParts = [];
  for (let k = 0; k < 8; k++) armParts.push(box(0.125, 0.09, 0.07, (k + 0.5) / 8, 0, 0, k % 2 ? 0xf4f4f0 : 0xc81e1e));
  const armMesh = new THREE.InstancedMesh(mergeGeometries(armParts.map(strip), false), mat, posts.length);
  // the lamps, lit by their own colour
  const lampMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(0.15, 12), new THREE.MeshBasicNodeMaterial(), posts.length * 2);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), zAxis = new THREE.Vector3(0, 0, 1), one = new THREE.Vector3(1, 1, 1), sc = new THREE.Vector3();
  const OFF = new THREE.Color(0x2a0606), ON = new THREE.Color(0xff3020).multiplyScalar(8);
  posts.forEach((p, i) => {
    q.setFromAxisAngle(up, p.yaw);
    postMesh.setMatrixAt(i, m.compose(v.set(p.x, p.y, p.z), q, one));
    for (const s of [0, 1]) {
      const lx = s ? 0.38 : -0.38;
      v.set(lx, 2.45, -0.19).applyQuaternion(q).add(new THREE.Vector3(p.x, p.y, p.z));
      q2.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(up, Math.PI));
      lampMesh.setMatrixAt(i * 2 + s, m.compose(v, q2, one));
      lampMesh.setColorAt(i * 2 + s, OFF);
    }
  });
  const placeArm = (i, angle) => {
    const p = posts[i];
    q.setFromAxisAngle(up, p.yaw).multiply(q2.setFromAxisAngle(zAxis, angle));
    v.set(0.35, 1.05, 0).applyAxisAngle(up, p.yaw);
    armMesh.setMatrixAt(i, m.compose(v.set(p.x + v.x, p.y + 1.05, p.z + v.z), q, sc.set(p.len, 1, 1)));
  };
  posts.forEach((p, i) => placeArm(i, ARM_UP));
  for (const mesh of [postMesh, armMesh, lampMesh]) { mesh.castShadow = mesh !== lampMesh; mesh.receiveShadow = true; group.add(mesh); }
  postMesh.name = 'CrossingGates';
  armMesh.name = 'CrossingArms';
  lampMesh.name = 'CrossingLamps';

  let clock = 0;
  return {
    list,
    update(dt) {
      clock += dt;
      let armsMoved = false, lampsChanged = false;
      for (const c of list) {
        // a train on the crossing, or coming up to it
        let on = false;
        trains.forEach((t, k) => {
          const s = c.at[k];
          if (s === null || on) return;
          const tail = t.s - t.dir * t.length;
          let lo = Math.min(t.s, tail) - 10, hi = Math.max(t.s, tail) + 10;
          if (t.waiting <= 0) { if (t.dir > 0) hi += LEAD; else lo -= LEAD; }
          on = s >= lo && s <= hi;
        });
        if (on || c.on) {
          // lamps flash in turn while it's down, and for a moment after
          c.t = on ? 3 : c.t - dt;
          const lit = c.t > 0;
          const phase = Math.floor(clock * 2) % 2;
          for (const i of [c.first, c.first + 1]) {
            lampMesh.setColorAt(i * 2, lit && phase === 0 ? ON : OFF);
            lampMesh.setColorAt(i * 2 + 1, lit && phase === 1 ? ON : OFF);
          }
          lampsChanged = true;
          if (lit !== c.on) console.log(`[rail] crossing (${c.x.toFixed(0)}, ${c.z.toFixed(0)}) ${lit ? "lamps flash, bell rings" : "clear"}`);
          c.on = lit;
        }
        const want = on && c.gated ? ARM_DOWN : ARM_UP;
        if (c.arm !== want) {
          const speed = 0.6 * dt; // about 2.5 s to swing
          c.arm = want < c.arm ? Math.max(want, c.arm - speed) : Math.min(want, c.arm + speed);
          placeArm(c.first, c.arm);
          placeArm(c.first + 1, c.arm);
          armsMoved = true;
        }
      }
      if (armsMoved) armMesh.instanceMatrix.needsUpdate = true;
      if (lampsChanged && lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true;
    }
  };
}

function pierQuads(x, y, z, h, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (a, b, yy) => [x + a * c + b * s, y + yy, z - a * s + b * c];
  const w = 2.4, d = 0.7, hex = 0x8d877c;
  const out = [];
  const corners = [[-w, -d], [w, -d], [w, d], [-w, d]];
  for (let i = 0; i < 4; i++) {
    const [a0, b0] = corners[i], [a1, b1] = corners[(i + 1) % 4];
    out.push([P(a0, b0, 0), P(a1, b1, 0), P(a1, b1, h), P(a0, b0, h), hex]);
  }
  return out;
}

export { buildRailways };
