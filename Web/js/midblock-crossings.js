import * as THREE from 'three/webgpu';
import { attribute, color, float, fract, mix, step, uniform } from 'three/tsl';
import { groundHeight } from './terrain.js';
import { blockAt } from './city-config.js';
import { GEO } from './city-geodata.js';
import { CROSSWALK } from './road-network.js';
import { walkFaceMaterial, buildWalkHeadParts } from './ped-signals.js';
import { log } from '../lamp-game.js';

// Lamp: Ann Arbor's crosswalks between junctions, where people cross on their own and the city's ordinance has drivers
// stop for them: a painted one (OpenStreetMap crossing marked, as road-paint.js paints it), and where the map has one
// (data/ped-beacons.json, build-ped-beacons.py) rectangular rapid-flashing beacons a walker sets going with a button
// (the town has them all over: Plymouth, Fuller, Washtenaw, Packard...) or, where the map has a signal of the
// walkers' own away from any junction, a pedestrian hybrid beacon (a HAWK: dark until called, then flashing yellow,
// steady yellow, steady red for the WALK and flashing red while the hand counts down). A painted crossing on a main
// road (class 2 or busier, or four lanes) outside downtown the map says nothing more of is given the beacons too, as
// the city has been putting them up at such crossings. Each crossing is a small junction of its own (`m`, with the curb and
// walkers lists pedestrian-system.js keeps for a junction's crosswalks): one track across the roadway from curb to
// curb, the edges it crosses with where along each the crosswalk and its stop line are (`e.mids`), and its beacon's
// state, started by a press of the button (press). traffic.js stops its vehicles for it (midHolds) and lets walkers
// step off (mayCross); midblock-crossings draws the beacons, signs and buttons.

const HAWK_TIMES = { flashY: 4, yellow: 7, red: 9, walk: 16 }; // s from the press; the countdown's end after walk
const KIND_NAMES = ['plain', 'rrfb', 'hawk'];

// Lamp: someone crossing a side street mid-block where there's no crosswalk at all, the way people do on a quiet
// street: a crossing of its own for the moment (kind 'jay', none of a crosswalk's paint or right of way: drivers stop
// for them once they're in the road, and only now and then for someone waiting), on the edges it crosses until
// `until`, after which dropJays takes it off them
function jayCrossing(e, x, z, clock) {
  if (!nearEdges) return null;
  const qx = x - e.sx, qz = z - e.sz, s = qx * e.dx + qz * e.dz;
  const m = crossingAt(e, e.sx + e.dx * s, e.sz + e.dz * s, 'jay', nearEdges);
  if (!m) return null;
  m.until = clock + 45;
  for (const r of m.crossed) (r.e.mids || (r.e.mids = [])).push({ m, s: r.s, g: r.g });
  return m;
}
function dropJays(edges, clock) {
  for (const e of edges) {
    if (!e.mids) continue;
    const kept = e.mids.filter((r) => r.m.kind !== 'jay' || r.m.until > clock || r.m.walkers.length || r.m.curb.length);
    e.mids = kept.length ? kept : null;
  }
}
// (downtown's 25 mph streets and their painted crossings: no beacons unless the map has them)
const DOWNTOWN = (x, z) => x > -300 && x < 700 && z > -170 && z < 300;

// A crossing of road e at (cx, cz) on its centre line (see the top): kind 2 hawk, 1 rrfb, 0 plain (made rrfb on a main
// road outside downtown), or a name ('jay': Lamp, someone crossing where there's no crosswalk at all); null where it
// doesn't reach a curb at both ends
function crossingAt(e, cx, cz, given, near) {
  // every carriageway it crosses (both ways of a two-way street, or each side of a divided one), and how far out
  // each way from e's centre line the roadway reaches
  const crossed = [];
  let lo = Infinity, hi = -Infinity;
  for (const f of near(cx, cz)) {
    if (Math.abs(f.dx * e.dx + f.dz * e.dz) < 0.9) continue;
    const qx = cx - f.sx, qz = cz - f.sz;
    const s = qx * f.dx + qz * f.dz, o = qx * f.rx + qz * f.rz;
    if (s < CROSSWALK + 4 || s > f.len - CROSSWALK - 4 || Math.abs(o) > f.half + 14) continue;
    const centre = -(o) * (f.rx * e.rx + f.rz * e.rz); // f's centre line, measured along e.r from (cx, cz)
    if (Math.abs(centre) > 16) continue;
    lo = Math.min(lo, centre - f.half);
    hi = Math.max(hi, centre + f.half);
    crossed.push({ e: f, s, g: s - CROSSWALK / 2 - 1.2 });
  }
  if (!crossed.length) return null;
  // a curb island at each end to wait on
  const a = { x: cx + e.rx * (lo - 2), z: cz + e.rz * (lo - 2) }, b = { x: cx + e.rx * (hi + 2), z: cz + e.rz * (hi + 2) };
  if (!blockAt(a.x, a.z) || !blockAt(b.x, b.z) || blockAt(a.x, a.z) === blockAt(b.x, b.z)) return null;
  const width = hi - lo;
  const lanes = crossed.reduce((k, r) => k + r.e.lanes.length, 0);
  const kind = given || (!DOWNTOWN(cx, cz) && ((e.cls ?? 4) <= 2 || lanes >= 4) ? 1 : 0);
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const m = {
    mid: true, kind: KIND_NAMES[kind] || kind, x: cx, z: cz, width, lo, hi, e, crossed,
    dx: e.dx, dz: e.dz, // along the road
    clear: Math.max(7, Math.ceil(width / 1.07)),
    start: -1e9, until: -1e9, version: 0,
    curb: [], walkers: [], offset: 0, signal: false
  };
  m.track = { ax: a.x, az: a.z, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len, len, node: m, side: 0, line: 0, trail: false,
    from: m, to: m, clx: e.rx, clz: e.rz, group: 0, mid: m };
  return m;
}

let nearEdges = null; // (the last network's edges by 60 m cell, for jayCrossing)
function findMidblockCrossings(network, beacons) {
  const edges = network.edges.filter((e) => e.general && e.lanes.length && !e.freeway && e.len > CROSSWALK * 2 + 8);
  const CELL = 60, grid = new Map();
  for (const e of edges) {
    const steps = Math.ceil(e.len / CELL) + 1;
    const seen = new Set();
    for (let k = 0; k <= steps; k++) {
      const s = Math.min(e.len, (k * e.len) / steps);
      const key = Math.floor((e.sx + e.dx * s) / CELL) + ',' + Math.floor((e.sz + e.dz * s) / CELL);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(e);
    }
  }
  const near = (x, z) => {
    const out = new Set();
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const e of grid.get(cx + i + ',' + (cz + j)) || []) out.add(e);
    return out;
  };
  nearEdges = near;
  const signals = network.nodes.filter((n) => n.signal);
  const nearSignal = (x, z, r) => signals.some((n) => (n.x - x) ** 2 + (n.z - z) ** 2 < r * r);
  // the candidates: the beacons' and the painted ones (kind 2 hawk, 1 rrfb, 0 plain)
  const cands = [];
  for (let i = 0; i + 2 < beacons.length; i += 3) cands.push({ x: beacons[i], z: beacons[i + 1], kind: beacons[i + 2] });
  const painted = GEO.controls?.crossings || [];
  for (let i = 0; i + 2 < painted.length; i += 3) if (painted[i + 2] === 1) cands.push({ x: painted[i], z: painted[i + 1], kind: 0 });
  cands.sort((a, b) => b.kind - a.kind);
  const mids = [];
  for (const c of cands) {
    if (nearSignal(c.x, c.z, c.kind === 2 ? 40 : 25)) continue;
    // the road it's on: the nearest edge it lies across, well clear of the junctions at its ends
    let best = null, bestO = Infinity;
    for (const e of near(c.x, c.z)) {
      const qx = c.x - e.sx, qz = c.z - e.sz;
      const s = qx * e.dx + qz * e.dz, o = qx * e.rx + qz * e.rz;
      if (Math.abs(o) > e.half + 1 || s < CROSSWALK + 6 || s > e.len - CROSSWALK - 6) continue;
      if (Math.abs(o) < bestO) { bestO = Math.abs(o); best = { e, s }; }
    }
    if (!best) continue;
    const { e } = best;
    const cx = e.sx + e.dx * best.s, cz = e.sz + e.dz * best.s;
    if (mids.some((m) => (m.x - cx) ** 2 + (m.z - cz) ** 2 < 20 * 20)) continue; // (one per place: the first, the best kind)
    const m = crossingAt(e, cx, cz, c.kind, near);
    if (!m) continue;
    for (const r of m.crossed) (r.e.mids || (r.e.mids = [])).push({ m, s: r.s, g: r.g });
    mids.push(m);
  }
  const by = (k) => mids.filter((m) => m.kind === k).length;
  log(`[crossings] ${mids.length} crosswalks between junctions: ${by('hawk')} with a pedestrian hybrid beacon, ${by('rrfb')} with flashing beacons, ${by('plain')} painted only`);
  return mids;
}

// A press of m's button: a dark HAWK starts its sequence (once it has been dark a few seconds); the beacons flash
// long enough to get across, from now
function pressMid(m, clock) {
  if (m.kind === 'hawk') {
    if (clock - m.start > HAWK_TIMES.walk + m.clear + 4) { m.start = clock; m.version++; }
  } else if (m.kind === 'rrfb') {
    if (clock > m.until) { m.start = clock; m.version++; }
    const until = clock + m.clear + 8;
    if (until - m.until > 2) { m.until = until; m.version++; }
  }
}

// Its beacon now: 'dark', a HAWK's 'flashY' / 'yellow' / 'red' / 'flashR', or an rrfb's 'flash'; and the walkers'
// signal: 'walk', 'flash' (with `left` on the countdown) or 'dont'. Where nothing tells them (no HAWK), always 'walk':
// they look for themselves (traffic.js mayCross).
const state = { beacon: 'dark', state: 'walk', left: 0 };
function midState(m, clock) {
  state.left = 0;
  if (m.kind === 'hawk') {
    const t = clock - m.start, { flashY, yellow, red, walk } = HAWK_TIMES;
    state.beacon = t < 0 ? 'dark' : t < flashY ? 'flashY' : t < yellow ? 'yellow' : t < walk ? 'red' : t < walk + m.clear ? 'flashR' : 'dark';
    state.state = t >= red && t < walk ? 'walk' : state.beacon === 'flashR' ? 'flash' : 'dont';
    if (state.state === 'flash') state.left = walk + m.clear - t;
  } else {
    state.beacon = m.kind === 'rrfb' && clock >= m.start && clock < m.until ? 'flash' : 'dark';
    state.state = 'walk';
  }
  return state;
}

// ---- Drawing ----

// sign faces, 128 x 128 each: the pedestrian crossing diamond (W11-2), its down arrow plaque (W16-7P), and the HAWK's
// CROSSWALK STOP ON RED (R10-23)
function signTexture() {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 128;
  const g = c.getContext('2d');
  const FYG = '#c8e62a'; // fluorescent yellow-green, as the town's school and crossing signs are
  // the diamond
  g.save();
  g.translate(64, 64);
  g.rotate(Math.PI / 4);
  g.fillStyle = '#111';
  g.fillRect(-44, -44, 88, 88);
  g.fillStyle = FYG;
  g.fillRect(-41, -41, 82, 82);
  g.restore();
  g.fillStyle = '#111';
  g.beginPath(); g.arc(66, 34, 6, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#111';
  g.lineCap = 'round';
  g.lineWidth = 7;
  g.beginPath(); g.moveTo(64, 44); g.lineTo(61, 68); g.lineTo(52, 92); g.moveTo(61, 68); g.lineTo(74, 90); g.stroke();
  g.lineWidth = 5;
  g.beginPath(); g.moveTo(52, 62); g.lineTo(63, 48); g.lineTo(77, 60); g.stroke();
  // the arrow plaque
  g.fillStyle = FYG;
  g.fillRect(128 + 4, 28, 120, 72);
  g.strokeStyle = '#111';
  g.lineWidth = 4;
  g.strokeRect(128 + 8, 32, 112, 64);
  g.fillStyle = '#111';
  g.beginPath(); g.moveTo(192 - 34, 70); g.lineTo(192 - 10, 70); g.lineTo(192 - 10, 40); g.lineTo(192 + 10, 40); g.lineTo(192 + 10, 70); g.lineTo(192 + 34, 70); g.lineTo(192, 92); g.closePath(); g.fill();
  // CROSSWALK STOP ON RED
  g.fillStyle = '#fff';
  g.fillRect(256 + 8, 4, 112, 120);
  g.strokeStyle = '#111';
  g.lineWidth = 3;
  g.strokeRect(256 + 11, 7, 106, 114);
  g.fillStyle = '#111';
  g.textAlign = 'center';
  g.font = 'bold 17px Arial, Helvetica, sans-serif';
  g.fillText('CROSSWALK', 320, 30);
  g.font = 'bold 22px Arial, Helvetica, sans-serif';
  g.fillText('STOP', 320, 58);
  g.fillText('ON', 320, 82);
  g.fillStyle = '#d4231c';
  g.beginPath(); g.arc(320, 104, 12, 0, Math.PI * 2); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
// a plane showing tile k (0-2) of the sign texture
function tileGeo(k, w, h) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, (k + uv.getX(i)) / 3);
  return g;
}

// The beacons' lamps, flashing from the CPU's press times (instance attribute `beam`: start, until (a HAWK's: start,
// its countdown's length), and which lamp: rrfb 0 left / 1 right; HAWK 2 left red / 3 right red / 4 yellow)
function beaconMaterial() {
  const now = uniform(0);
  const b = attribute('beam', 'vec3');
  const k = b.z;
  const t = now.sub(b.x);
  const on = (p, q, x) => step(p, x).mul(float(1).sub(step(q, x)));
  // rrfb: a wig-wag, two quick flashes on the left then two on the right, 0.8 s round
  const ph = fract(t.div(0.8));
  const active = step(0, t).mul(float(1).sub(step(b.y, now)));
  const left = on(0, 0.09, ph).add(on(0.17, 0.26, ph)), right = on(0.5, 0.59, ph).add(on(0.67, 0.76, ph));
  const rr = active.mul(mix(left, right, step(0.5, k)));
  // HAWK: flashing yellow, steady yellow, both reds steady, then the reds flashing in turn
  const { flashY, yellow, walk } = HAWK_TIMES;
  const blink = step(0.5, fract(t)), wig = step(0.5, fract(t.mul(0.5).add(0.25)));
  const yellowOn = on(0, flashY, t).mul(blink).add(on(flashY, yellow, t));
  const isRight = step(2.5, k);
  const redOn = on(yellow, walk, t).add(on(walk, float(walk).add(b.y), t).mul(mix(wig, float(1).sub(wig), isRight)));
  const isHawk = step(1.5, k), isYellow = step(3.5, k);
  const hawk = mix(redOn, yellowOn, isYellow);
  const lit = mix(color(0xffb000), mix(color(0xff2a1e), color(0xffa20e), isYellow), isHawk);
  const lamp = mix(rr, hawk, isHawk);
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.colorNode = mix(lit.mul(0.07), lit.mul(2.6), lamp);
  mat.userData.time = now;
  return mat;
}

function buildMidblockBeacons(group, mids) {
  const dummy = new THREE.Object3D();
  const lists = { pole: [], arm: [], bar: [], lamp: [], diamond: [], plaque: [], stopOnRed: [], hawk: [], hlamp: [], button: [] };
  const beam = [], hbeam = []; // per lamp instance
  const lampOf = []; // [m, index into beam, which lamp] to update
  const put = (name) => { dummy.updateMatrix(); lists[name].push(dummy.matrix.clone()); return lists[name].length - 1; };
  const walkHeads = [];
  const metal = new THREE.MeshStandardNodeMaterial({ color: 0x8c9196, roughness: 0.5, metalness: 0.7 });
  const black = new THREE.MeshStandardNodeMaterial({ color: 0x15171a, roughness: 0.6 });
  const yellowHousing = new THREE.MeshStandardNodeMaterial({ color: 0xd9a514, roughness: 0.5, metalness: 0.1 });
  for (const m of mids) {
    if (m.kind === 'plain') continue;
    const e = m.e;
    const ends = [{ o: m.lo - 0.7, side: -1 }, { o: m.hi + 0.7, side: 1 }];
    const twoWay = m.crossed.some((r) => r.e.dx * e.dx + r.e.dz * e.dz < 0);
    for (const end of ends) {
      // beside the crosswalk at this curb, a little way back along the road for the traffic coming on this side
      // (driving on the right: the right-hand curb, side +1, faces e's traffic coming; side -1 faces the other way's)
      const facing = end.side > 0 ? 1 : -1; // +1: toward e's traffic (they look along +d)
      const back = (CROSSWALK / 2 + 0.9) * facing;
      const x = m.x - e.dx * back + e.rx * end.o, z = m.z - e.dz * back + e.rz * end.o;
      if (!blockAt(x, z)) continue;
      const g = groundHeight(x, z);
      const H = m.kind === 'hawk' ? 6.2 : 3.4;
      dummy.rotation.set(0, 0, 0);
      dummy.position.set(x, g + H / 2, z);
      dummy.scale.set(0.07, H, 0.07);
      put('pole');
      // the faces toward this side's traffic, and (on a two-way street) the far way's too, back to back
      const dirs = twoWay ? [facing, -facing] : [1];
      for (const f of dirs) {
        const yaw = Math.atan2(-e.dx * f, -e.dz * f); // facing the drivers coming along f * e's way
        const fx = -e.dx * f, fz = -e.dz * f;
        const at = (y, out = 0.09) => dummy.position.set(x + fx * out, g + y, z + fz * out);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        if (m.kind === 'rrfb') {
          at(2.75); put('diamond');
          at(2.06); put('plaque');
          // the light bar under the plaque, its two lamps
          at(1.72, 0.06); put('bar');
          for (const [side, k] of [[-1, 0], [1, 1]]) {
            dummy.position.set(x + fx * 0.11 + e.rx * f * side * 0.21 * -1, g + 1.72, z + fz * 0.11 + e.rz * f * side * 0.21 * -1);
            const i = put('lamp');
            beam.push(m.start, m.until, k);
            lampOf.push([m, i, 'rrfb']);
          }
        } else {
          // the mast arm out over this way's lanes, the beacon at its end, the sign beside it
          const out = Math.max(2.5, Math.min(8, (m.hi - m.lo) / (twoWay ? 2 : 1) * 0.55));
          const ix = -e.rx * end.side, iz = -e.rz * end.side; // inward across the road
          if (f === facing || !twoWay) {
            dummy.rotation.set(0, Math.atan2(ix, iz), 0);
            dummy.rotateX(Math.PI / 2);
            dummy.position.set(x + ix * out / 2, g + 6.0, z + iz * out / 2);
            dummy.scale.set(0.05, out, 0.05);
            put('arm');
            const hx = x + ix * out, hz = z + iz * out;
            for (const [px, pz, y] of [[hx, hz, 5.4], [x + fx * 0.25, z + fz * 0.25, 3.6]]) {
              dummy.rotation.set(0, yaw, 0);
              dummy.scale.set(1, 1, 1);
              dummy.position.set(px, g + y, pz);
              put('hawk');
              // the reds side by side over the yellow, as the beacon's face is
              for (const [lx, ly, k] of [[-0.19, 0.2, 2], [0.19, 0.2, 3], [0, -0.22, 4]]) {
                dummy.position.set(px + fx * 0.13 + ix * -lx * end.side * f, g + y + ly, pz + fz * 0.13 + iz * -lx * end.side * f);
                const i = put('hlamp');
                hbeam.push(m.start, m.clear, k);
                lampOf.push([m, i, 'hawk']);
              }
            }
            dummy.rotation.set(0, yaw, 0);
            dummy.position.set(hx + ix * 0.9 + fx * 0.05, g + 5.45, hz + iz * 0.9 + fz * 0.05);
            put('stopOnRed');
          }
        }
      }
      // the push button, toward the crosswalk
      const cx = -e.dx * facing, cz = -e.dz * facing; // toward the crosswalk's middle along the road
      dummy.rotation.set(0, Math.atan2(cx, cz), 0);
      dummy.scale.set(1, 1, 1);
      dummy.position.set(x + cx * 0.08, g + 1.05, z + cz * 0.08);
      put('button');
      // a walk head at each end of a HAWK's crosswalk, facing across it
      if (m.kind === 'hawk') walkHeads.push({ m, x: x - e.rx * end.side * 0.3, z: z - e.rz * end.side * 0.3, fx: -e.rx * end.side, fz: -e.rz * end.side });
    }
  }
  const signMat = new THREE.MeshStandardNodeMaterial({ map: signTexture(), roughness: 0.6, transparent: false, alphaTest: 0.5 });
  const beaconMat = beaconMaterial();
  const kinds = {
    pole: [new THREE.CylinderGeometry(1, 1, 1, 8), metal],
    arm: [new THREE.CylinderGeometry(1, 1, 1, 6), metal],
    bar: [new THREE.BoxGeometry(0.66, 0.16, 0.06), black],
    lamp: [new THREE.BoxGeometry(0.28, 0.1, 0.02), beaconMat, 'beam', beam],
    diamond: [tileGeo(0, 0.95, 0.95), signMat],
    plaque: [tileGeo(1, 0.75, 0.75), signMat],
    stopOnRed: [tileGeo(2, 0.76, 0.76), signMat],
    hawk: [new THREE.BoxGeometry(0.72, 0.82, 0.22), yellowHousing],
    hlamp: [new THREE.CylinderGeometry(0.15, 0.15, 0.03, 16).rotateX(Math.PI / 2), beaconMat, 'beam', hbeam],
    button: [new THREE.BoxGeometry(0.11, 0.17, 0.09), yellowHousing]
  };
  const attrs = {};
  for (const [name, matrices] of Object.entries(lists)) {
    if (!matrices.length) continue;
    const [geo0, mat, attr, data] = kinds[name];
    const geo = attr ? geo0.clone() : geo0;
    if (attr) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(data), 3);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(attr, a);
      attrs[name] = a;
    }
    const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
    matrices.forEach((mm, i) => inst.setMatrixAt(i, mm));
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = !attr && name !== 'button';
    inst.name = 'MidblockCrossings_' + name;
    group.add(inst);
  }
  // the HAWKs' walk heads (ped-signals.js), timed from each press
  let walk = null;
  if (walkHeads.length) {
    const faceMat = walkFaceMaterial(false);
    walk = buildWalkHeadParts(group, walkHeads.map((h) => ({ x: h.x, z: h.z, fx: h.fx, fz: h.fz,
      sig: [HAWK_TIMES.red, HAWK_TIMES.walk, HAWK_TIMES.walk + h.m.clear, h.m.start] })), faceMat);
    walk.heads = walkHeads;
  }
  const seen = new Map();
  log(`[crossings] beacons at ${mids.filter((m) => m.kind !== 'plain').length} crosswalks: ${lists.lamp.length / 2} rapid-flashing pairs, ${lists.hawk.length} hybrid beacon heads`);
  const update = (time) => {
    beaconMat.userData.time.value = time;
    if (walk) walk.material.userData.time.value = time;
    // (only the presses since the last frame are written)
    let rr = false, hk = false;
    for (const [m, i, kind] of lampOf) {
      if (seen.get(i + kind) === m.version) continue;
      seen.set(i + kind, m.version);
      if (kind === 'rrfb') { attrs.lamp.setXY(i, m.start, m.until); rr = true; } else { attrs.hlamp.setX(i, m.start); hk = true; }
    }
    if (rr) attrs.lamp.needsUpdate = true;
    if (hk) attrs.hlamp.needsUpdate = true;
    if (walk) {
      let any = false;
      walk.heads.forEach((h, i) => {
        if (walk.attr.getW(i) !== h.m.start) { walk.attr.setW(i, h.m.start); any = true; }
      });
      if (any) walk.attr.needsUpdate = true;
    }
  };
  return { update };
}

export { findMidblockCrossings, pressMid, midState, buildMidblockBeacons, jayCrossing, dropJays, HAWK_TIMES };
