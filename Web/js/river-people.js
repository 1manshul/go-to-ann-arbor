// People out on the Huron: kayakers paddling and tubers drifting down from the top of the Argo Cascades, through its
// chutes and on down the river, each put back in at the top when they reach the end of their run (only while neither
// end is in sight of the player).
//
// Their way down is traced once from the river's flow (terrain.js's riverFlow, the cascades' channel and chutes in
// cascades.js), kept off the banks; each keeps to a lane of its own across it. Hulls, paddles and tubes are drawn as
// one instanced mesh each, and the people in them are posed like the player's paddler (pedestrians.js) while near.
// The player can take one over (F within reach, from the bank, the shallows or their own boat alongside): its
// kayaker or tuber climbs out, and is off the river while the player has their boat.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { riverFlow, riverDepth, waterLevel } from './terrain.js';
import { chuteNear, CASCADE_ENTRY } from './cascades.js';
import { pierPush } from './river.js';
import { PersonCrowd, PersonRig } from './pedestrians.js';
import { cityUniforms } from './tsl-materials.js';
import { onSeason } from './seasons.js';

const STEP = 3; // metres between the points of the way down
const RUN = 2400; // the longest run before they're put back in at the top
const KAYAKS = 9, TUBES = 7;
const DRAWN = 320, POSED = 140; // drawn within this far of the view, their people posed every frame within this (and
// every few frames out to DRAWN, so no boat goes by empty)
const GAP = 2.8; // how far behind whoever is ahead one keeps where the chutes squeeze everyone into the middle
// out on the water only by day: from dusk (the town's windows lit, tsl-materials.js uInteriorGlow) they're off it.
// Each one goes, or comes back, only while out of sight of both views, so none vanishes in front of the player
const NIGHT_GLOW = 0.8, OUT_OF_SIGHT = 120;
const SHOVE = 2.2; // how far off its lane a bumped boat can be knocked, easing back after

// A boat as a row of circles: a kayak four along it bow to stern, a tube one round its middle
const KAYAK_AT = [-1.2, -0.4, 0.4, 1.2], KAYAK_R = 0.46, TUBE_AT = [0], TUBE_R = 0.72;
// how far boat A must move to clear boat B, into out: [x, z], the push (unit), returning how far (0 when they don't
// touch). Every circle of one against every circle of the other, so two crossing in the middle push apart as surely
// as two touching bow to bow
export function boatOverlap(ax, az, ah, aKayak, bx, bz, bh, bKayak, out) {
  const A = aKayak ? KAYAK_AT : TUBE_AT, B = bKayak ? KAYAK_AT : TUBE_AT;
  const r = (aKayak ? KAYAK_R : TUBE_R) + (bKayak ? KAYAK_R : TUBE_R);
  const asx = Math.sin(ah), asz = Math.cos(ah), bsx = Math.sin(bh), bsz = Math.cos(bh);
  let px = 0, pz = 0, most = 0;
  for (const i of A) {
    const x1 = ax + asx * i, z1 = az + asz * i;
    for (const j of B) {
      let nx = x1 - (bx + bsx * j), nz = z1 - (bz + bsz * j);
      const d = Math.hypot(nx, nz);
      if (d >= r) continue;
      if (d < 1e-4) { nx = ax - bx; nz = az - bz; const l = Math.hypot(nx, nz); if (l < 1e-4) { nx = asz; nz = -asx; } else { nx /= l; nz /= l; } }
      else { nx /= d; nz /= d; }
      px += nx * (r - d); pz += nz * (r - d);
      most = Math.max(most, r - d);
    }
  }
  const l = Math.hypot(px, pz);
  if (!most || l < 1e-6) return 0;
  out[0] = px / l; out[1] = pz / l;
  return most;
}

// The way down: from the top of the channel, along its chutes, then wherever the river runs, nudged to the middle of
// the open water. Each point has how much room there is to each side (left, right) and how much it's lined up on a
// chute (pull), where everyone squeezes into the middle.
function traceWay() {
  const pts = [];
  let x = CASCADE_ENTRY.x, z = CASCADE_ENTRY.z, tx = CASCADE_ENTRY.tx, tz = CASCADE_ENTRY.tz;
  const flow = { x: 0, z: 0 };
  const pierOut = { x: 0, z: 0 };
  const room = (nx, nz, side) => {
    let w = 0;
    for (let o = 1.5; o <= 24; o += 1.5) {
      // (a bridge's pier is no more open water than the bank: river.js pierPush)
      const px = x + nx * o * side, pz = z + nz * o * side;
      if (riverDepth(px, pz) < 0.6 || pierPush(px, pz, 1.2, pierOut)) break;
      w = o;
    }
    return w;
  };
  for (let i = 0; i < RUN / STEP; i++) {
    const ch = chuteNear(x, z);
    let dx = tx, dz = tz, pull = 0;
    if (ch) {
      pull = ch.pull;
      const k = Math.max(-1, Math.min(1, ch.across * 0.3)) * pull * 0.7;
      dx = ch.tx - ch.tz * k; dz = ch.tz + ch.tx * k;
    } else if (riverFlow(x, z, flow)) { dx = flow.x; dz = flow.z; }
    tx = tx * 0.55 + dx * 0.45; tz = tz * 0.55 + dz * 0.45;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l; tz /= l;
    const nx = -tz, nz = tx, left = room(nx, nz, -1), right = room(nx, nz, 1);
    if (!ch) { const shift = (right - left) * 0.5 * 0.35; x += nx * shift; z += nz * shift; }
    pts.push({ x, z, left, right, pull, s: 0, tx, tz });
    x += tx * STEP; z += tz * STEP;
    if (riverDepth(x, z) < 0.3 || waterLevel(x, z) == null) break;
    // never round in circles in a backwater
    if (i > 40 && pts.slice(0, -30).some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 4)) break;
  }
  // smoothed, then measured
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < pts.length - 1; i++) {
      pts[i].x = (pts[i - 1].x + pts[i].x * 2 + pts[i + 1].x) / 4;
      pts[i].z = (pts[i - 1].z + pts[i].z * 2 + pts[i + 1].z) / 4;
    }
  }
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    pts[i].tx = (b.x - a.x) / l; pts[i].tz = (b.z - a.z) / l;
    if (i > 0) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    pts[i].s = s;
  }
  return pts;
}

// A kayak's hull and deck, shaped like the player's (controllers.js), and its cockpit
function kayakGeometry() {
  const L = 1.85, B = 0.36;
  const shape = (geo, height) => {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = Math.min(1, Math.abs(pos.getZ(i)));
      pos.setXYZ(i, pos.getX(i) * B * (1 - 0.55 * t * t), pos.getY(i) * height * (1 - 0.25 * t * t) + 0.1 + 0.09 * t ** 3, pos.getZ(i) * L);
    }
    geo.computeVertexNormals();
    return geo;
  };
  const hull = mergeGeometries([
    shape(new THREE.SphereGeometry(1, 20, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 0.2),
    shape(new THREE.SphereGeometry(1, 20, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0.12)
  ]);
  const cockpit = mergeGeometries([
    new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2).scale(0.23, 1, 0.37).translate(0, 0.232, -0.12),
    new THREE.TorusGeometry(1, 0.08, 5, 18).rotateX(Math.PI / 2).scale(0.24, 0.3, 0.38).translate(0, 0.236, -0.12)
  ]);
  return { hull, cockpit };
}

// A paddle: a dark shaft with a coloured blade at each end, across the paddler's lap (+X along the shaft)
function paddleGeometry() {
  const coloured = (geo, hex) => {
    geo = geo.index ? geo.toNonIndexed() : geo;
    const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'color'].includes(k)) geo.deleteAttribute(k);
    return geo;
  };
  const blade = () => new THREE.BoxGeometry(0.44, 0.006, 0.16);
  return mergeGeometries([
    coloured(new THREE.CylinderGeometry(0.016, 0.016, 2.1, 6).rotateZ(Math.PI / 2), 0x2a2d33),
    coloured(blade().translate(0.82, 0, 0).rotateX(Math.PI / 2), 0xf2f2f2),
    coloured(blade().translate(-0.82, 0, 0).rotateX(Math.PI / 2), 0xf2f2f2)
  ]);
}

function buildRiverPeople(group) {
  const way = traceWay();
  const length = way.length ? way.at(-1).s : 0;
  if (length < 100) return { update() {}, count: 0, length, nearest: () => null, take: () => null, release() {}, taken: -1 };

  let seed = 7310; // the same people every time
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  const { hull, cockpit } = kayakGeometry();
  const hulls = new THREE.InstancedMesh(hull, new THREE.MeshStandardNodeMaterial({ roughness: 0.4 }), KAYAKS);
  const cockpits = new THREE.InstancedMesh(cockpit, new THREE.MeshStandardNodeMaterial({ color: 0x15171a, roughness: 0.75 }), KAYAKS);
  const paddles = new THREE.InstancedMesh(paddleGeometry(), new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45 }), KAYAKS);
  const tubes = new THREE.InstancedMesh(new THREE.TorusGeometry(0.5, 0.19, 8, 22).rotateX(Math.PI / 2).translate(0, 0.07, 0),
    new THREE.MeshStandardNodeMaterial({ roughness: 0.55 }), TUBES);
  hulls.name = 'RiverKayaks'; tubes.name = 'RiverTubes';
  const meshes = [hulls, cockpits, paddles, tubes];
  for (const m of meshes) {
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
  }
  const crowd = new PersonCrowd(KAYAKS + TUBES);
  crowd.meshes.forEach((m) => group.add(m));

  const HULL_COLORS = [0xd8452e, 0xf2a71b, 0x2f8fd8, 0x3fae5a, 0xe6d23a, 0x8a4fc9, 0xe0533a, 0x1fa3a0, 0xf07a2a];
  const TUBE_COLORS = [0x18191b, 0x18191b, 0xd23a32, 0xf0c419, 0x2c6fd1, 0x18191b, 0xe8622c];
  const color = new THREE.Color();
  const people = [];
  for (let i = 0; i < KAYAKS + TUBES; i++) {
    const kayak = i < KAYAKS;
    // two kayaks and a tube near the top of the channel, where the player's kayak starts; the rest down the run
    const s = [20, 75][i] ?? (i === KAYAKS ? 110 : 140 + rand() * (Math.min(length, RUN) - 160));
    people.push({
      kayak, slot: kayak ? i : i - KAYAKS, s, at: 0, taken: false,
      hex: kayak ? HULL_COLORS[i % HULL_COLORS.length] : TUBE_COLORS[(i - KAYAKS) % TUBE_COLORS.length],
      lane: (rand() - 0.5) * 1.4, phase: rand() * 100,
      // (a tube drifts at the Huron's own half a metre a second, controllers.js KAYAK_CURRENT; a kayak paddles on)
      speed: kayak ? 1.5 + rand() * 0.7 : 0.45 + rand() * 0.2,
      stroke: rand() * 6, spin: rand() * 6, heading: null, x: 0, y: 0, z: 0, ox: 0, oz: 0, out: true,
      rig: new PersonRig({ seed: 50 + i * 7.3, scale: 0.92 + rand() * 0.14, female: rand() < 0.5, girth: 0.9 + rand() * 0.25, hair: rand() * 0.6 }),
      root: new THREE.Object3D(),
      hands: [new THREE.Vector3(), new THREE.Vector3()], twist: 0, posedAt: -Infinity
    });
    if (kayak) hulls.setColorAt(i, color.setHex(people[i].hex));
    else tubes.setColorAt(i - KAYAKS, color.setHex(people[i].hex));
  }

  const m = new THREE.Matrix4(), local = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1), none = new THREE.Matrix4().makeScale(0, 0, 0), held = new THREE.Matrix4();
  const PADDLE_AT = new THREE.Vector3(0, 0.58, 0.16), KAYAK_SEAT = new THREE.Vector3(0, 0.02, -0.14);
  const TUBE_SEAT = new THREE.Vector3(0, 0.02, -0.18);
  let time = 0;

  // where along the way `p` is, into p.x, p.z (its lane across it) and its heading
  function place(p, dt) {
    while (p.at < way.length - 2 && way[p.at + 1].s < p.s) p.at++;
    const a = way[p.at], b = way[p.at + 1], t = Math.max(0, Math.min(1, (p.s - a.s) / ((b.s - a.s) || 1)));
    const tx = a.tx + (b.tx - a.tx) * t, tz = a.tz + (b.tz - a.tz) * t, pull = a.pull + (b.pull - a.pull) * t;
    const lane = p.lane + 0.35 * Math.sin(time * 0.05 + p.phase);
    const room = Math.max(0, (lane > 0 ? Math.min(a.right, b.right) : Math.min(a.left, b.left)) - 2.5) * (1 - pull);
    const off = Math.max(-1, Math.min(1, lane)) * room;
    p.x = a.x + (b.x - a.x) * t - tz * off;
    p.z = a.z + (b.z - a.z) * t + tx * off;
    // knocked off its lane by a bump, easing back onto it
    if (p.ox || p.oz) {
      const k = Math.exp(-dt * 0.35);
      p.ox *= k; p.oz *= k;
      if (Math.abs(p.ox) + Math.abs(p.oz) < 0.01) p.ox = p.oz = 0;
      p.x += p.ox; p.z += p.oz;
    }
    const want = Math.atan2(tx, tz);
    if (p.heading === null) p.heading = want;
    let d = want - p.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    p.heading += d * Math.min(1, dt * 1.5);
    return pull;
  }

  let frame = 0, lastGlow = -1;
  // Lamp: out only in the paddling season, by Ann Arbor's date (seasons.js): kayaks mid-April to mid-October, the
  // tubes late May to early September (the liveries' tubing season), none in the cold months
  let kayakSeason = true, tubeSeason = true;
  onSeason((d) => { kayakSeason = d >= 105 && d <= 290; tubeSeason = d >= 140 && d <= 250; });
  // `focus2`: the second player's view in split screen, near which they're drawn and posed too
  function update(dt, elapsed, focus, focus2 = null) {
    if (dt <= 0) return;
    time = elapsed;
    frame++;
    crowd.begin();
    const away = (x, z) => focus2 ? Math.min(Math.hypot(x - focus.x, z - focus.z), Math.hypot(x - focus2.x, z - focus2.z)) : Math.hypot(x - focus.x, z - focus.z);
    const end = Math.min(length, RUN) - 4;
    let kayaksShown = 0, tubesShown = 0;
    const glow = cityUniforms.uInteriorGlow.value, day = glow < NIGHT_GLOW;
    // a jump in the light (a time button pressed) changes them at once, as the game opening does
    const jumped = Math.abs(glow - lastGlow) > 0.3;
    lastGlow = glow;
    for (const p of people) {
      // (as the game opens, they're as the hour has them at once)
      // (not the one the player has taken over)
      const want = !p.taken && day && (p.kayak ? kayakSeason : tubeSeason);
      if (p.out !== want && (frame <= 1 || jumped || away(p.x, p.z) > OUT_OF_SIGHT)) p.out = want;
      if (!p.out) {
        if (p.kayak) { hulls.setMatrixAt(p.slot, none); cockpits.setMatrixAt(p.slot, none); paddles.setMatrixAt(p.slot, none); }
        else tubes.setMatrixAt(p.slot, none);
        p.posedAt = -Infinity;
        continue;
      }
      const pull = place(p, dt);
      // on through the chutes quicker: a tube is shot through at the chute's own pace
      let s = p.s + p.speed * (1 + (p.kayak ? 0.9 : 4) * pull) * dt;
      // squeezed into the middle there, a boat length behind whoever is ahead, rather than through them
      if (pull > 0.2) for (const o of people) if (o !== p && o.s > p.s && o.s - GAP < s) s = Math.max(p.s, o.s - GAP);
      p.s = s;
      // back in at the top at the end of the run, but only out of sight of both ends: till then they wait there
      if (p.s > end) {
        p.s = end;
        if (away(p.x, p.z) > DRAWN && away(way[0].x, way[0].z) > DRAWN) { p.s = rand() * 12; p.at = 0; p.heading = null; }
      }
      const far = away(p.x, p.z);
      if (far > DRAWN) {
        if (p.kayak) { hulls.setMatrixAt(p.slot, none); cockpits.setMatrixAt(p.slot, none); paddles.setMatrixAt(p.slot, none); }
        else tubes.setMatrixAt(p.slot, none);
        p.posedAt = -Infinity;
        continue;
      }
      // riding the water: bow and stern on its surface, bobbing and rolling a little
      const sh = Math.sin(p.heading), ch = Math.cos(p.heading);
      const level = waterLevel(p.x, p.z) ?? 0;
      const front = waterLevel(p.x + sh * 1.2, p.z + ch * 1.2) ?? level, back = waterLevel(p.x - sh * 1.2, p.z - ch * 1.2) ?? level;
      const bob = Math.sin(time * 1.7 + p.phase) * 0.025 + pull * Math.sin(time * 7 + p.phase) * 0.04;
      p.y = (front + back) * 0.5 + bob;
      const pitch = Math.atan2(back - front, 2.4), roll = Math.sin(time * 1.3 + p.phase * 2) * 0.04 + pull * Math.sin(time * 5.3 + p.phase) * 0.06;
      if (p.kayak) {
        e.set(pitch, p.heading, roll, 'YXZ');
      } else {
        p.spin += dt * (0.12 + 0.5 * pull) * (p.slot % 2 ? 1 : -1);
        e.set(pitch * 0.5, p.heading + p.spin, roll, 'YXZ');
      }
      q.setFromEuler(e);
      p.root.position.set(p.x, p.y, p.z);
      p.root.quaternion.copy(q);
      m.compose(p.root.position, q, one);
      if (p.kayak) kayaksShown++; else tubesShown++;
      if (p.kayak) {
        hulls.setMatrixAt(p.slot, m);
        cockpits.setMatrixAt(p.slot, m);
        // the stroke, as the player's (controllers.js updateKayak)
        p.stroke += dt * Math.PI * 2 * 0.62;
        const s = Math.sin(p.stroke), as = Math.abs(s);
        const deep = as < 0.7 ? (as / 0.7) ** 2 * (3 - 2 * as / 0.7) : 1;
        const pr = 0.84 * Math.sign(s) * deep, py = 0.55 * Math.cos(p.stroke);
        local.compose(PADDLE_AT, q.setFromEuler(e.set(0, py, pr, 'YZX')), one);
        paddles.setMatrixAt(p.slot, held.multiplyMatrices(m, local));
        const dx = Math.cos(pr) * Math.cos(py), dy = Math.sin(pr), dz = -Math.cos(pr) * Math.sin(py);
        p.hands[0].set(PADDLE_AT.x + dx * 0.34, PADDLE_AT.y + dy * 0.34, PADDLE_AT.z + dz * 0.34);
        p.hands[1].set(PADDLE_AT.x - dx * 0.34, PADDLE_AT.y - dy * 0.34, PADDLE_AT.z - dz * 0.34);
        p.twist = -py * 0.6;
      } else {
        tubes.setMatrixAt(p.slot, m);
        // leaning back, hands on the tube, now and then trailing one in the water
        const trail = Math.max(0, Math.sin(time * 0.3 + p.phase)) * 0.12;
        p.hands[0].set(0.48, 0.24 - trail, -0.12);
        p.hands[1].set(-0.48, 0.24, -0.12);
        p.twist = 0.15 * Math.sin(time * 0.4 + p.phase);
      }
      // (posed every frame near, every fourth farther off)
      if (far < POSED || frame - p.posedAt >= 4) {
        p.root.updateMatrix();
        p.rig.paddle(p.root, p.kayak ? KAYAK_SEAT : TUBE_SEAT, p.hands, p.twist);
        p.posedAt = frame;
      }
      crowd.add(p.rig, far);
    }
    crowd.end();
    bumpEachOther(focus, focus2);
    // a mesh with none of its boats near either view isn't drawn at all
    hulls.visible = cockpits.visible = paddles.visible = kayaksShown > 0;
    tubes.visible = tubesShown > 0;
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
  }

  // knocks boat p `amount` along (nx, nz), off its lane, as far as open water and SHOVE allow
  function shove(p, nx, nz, amount) {
    let ox = p.ox + nx * amount, oz = p.oz + nz * amount;
    const l = Math.hypot(ox, oz);
    if (l > SHOVE) { ox *= SHOVE / l; oz *= SHOVE / l; }
    const x = p.x + ox - p.ox, z = p.z + oz - p.oz;
    if (!((riverDepth(x, z) ?? 0) > 0.25)) return false;
    p.x = x; p.z = z; p.ox = ox; p.oz = oz;
    return true;
  }
  // the boats near either view bumping one another: each takes half of it
  const dir = [0, 0];
  function bumpEachOther(focus, focus2) {
    const close = (p) => Math.hypot(p.x - focus.x, p.z - focus.z) < POSED || (focus2 && Math.hypot(p.x - focus2.x, p.z - focus2.z) < POSED);
    for (let i = 0; i < people.length; i++) {
      const a = people[i];
      if (!a.out || a.heading === null || !close(a)) continue;
      for (let j = i + 1; j < people.length; j++) {
        const b = people[j];
        if (!b.out || b.heading === null || Math.abs(a.x - b.x) > 4 || Math.abs(a.z - b.z) > 4) continue;
        const o = boatOverlap(a.x, a.z, a.heading, a.kayak, b.x, b.z, b.heading, b.kayak, dir);
        if (o <= 0) continue;
        shove(a, dir[0], dir[1], o * 0.5);
        shove(b, -dir[0], -dir[1], o * 0.5);
      }
    }
  }
  // the player's boat at (x, z) bumping the kayakers and tubers: how far to move it to clear them (or null), the
  // boats it struck knocked aside and slowed (controllers.js bumpLiveryBoats)
  const push = { x: 0, z: 0, struck: 0 };
  function collide(x, z, heading, kind, speed = 0) {
    push.x = push.z = 0; push.struck = 0;
    const kayak = kind !== 'paddleboat' && kind !== 'tube';
    for (const p of people) {
      if (!p.out || p.heading === null || Math.abs(p.x - x) > 5 || Math.abs(p.z - z) > 5) continue;
      // (a pedal boat is wider and shorter than a kayak: near enough a tube)
      const o = boatOverlap(x, z, heading, kayak, p.x, p.z, p.heading, p.kayak, dir);
      if (o <= 0) continue;
      // the struck boat takes half of it, if there's water to take it into, and loses some way
      const took = shove(p, -dir[0], -dir[1], o * 0.5);
      push.x += dir[0] * o * (took ? 0.5 : 1); push.z += dir[1] * o * (took ? 0.5 : 1);
      p.s -= Math.min(0.5, Math.abs(speed) * 0.05);
      push.struck = Math.max(push.struck, Math.abs(speed));
    }
    return push.x || push.z ? push : null;
  }

  // a kayak or a tube within `reach` of (x, z), measured to its hull (a tube's rim), or null
  function nearest(x, z, reach) {
    let best = null;
    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      if (!p.out || p.taken || p.heading === null || Math.abs(p.x - x) > reach + 3 || Math.abs(p.z - z) > reach + 3) continue;
      const sx = Math.sin(p.heading), sz = Math.cos(p.heading), dx = x - p.x, dz = z - p.z;
      const along = p.kayak ? Math.max(-1.6, Math.min(1.6, dx * sx + dz * sz)) : 0;
      const d = Math.max(0, Math.hypot(dx - sx * along, dz - sz * along) - (p.kayak ? 0.3 : 0.65));
      if (d < reach && (!best || d < best.d)) best = { i, kind: p.kayak ? 'kayak' : 'tube', x: p.x, z: p.z, d };
    }
    return best;
  }
  // takes it over: its kayaker or tuber gone from the river (and the one taken before back on it, put in again at the
  // top once out of sight), saying where the player's boat goes, how it faces and its colour
  let taken = -1;
  function take(i) {
    const p = people[i];
    if (!p) return null;
    if (taken !== i) release();
    taken = i;
    const at = { kind: p.kayak ? 'kayak' : 'tube', x: p.x, y: p.y, z: p.z, heading: (p.heading ?? 0) + (p.kayak ? 0 : p.spin), hex: p.hex };
    p.taken = true;
    p.out = false;
    if (p.kayak) { hulls.setMatrixAt(p.slot, none); cockpits.setMatrixAt(p.slot, none); paddles.setMatrixAt(p.slot, none); }
    else tubes.setMatrixAt(p.slot, none);
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    return at;
  }
  function release() {
    const p = people[taken];
    taken = -1;
    if (!p) return;
    // back in at the top, but only once that's out of sight
    p.taken = false;
    p.s = rand() * 12; p.at = 0; p.heading = null; p.ox = p.oz = 0;
    p.x = way[0].x; p.z = way[0].z;
  }

  console.log(`[river] ${KAYAKS} kayakers and ${TUBES} tubers on a ${Math.round(Math.min(length, RUN))} m run from the cascades`);
  // where each one is, for the river's birds to keep clear of (animals.js)
  return { update, collide, nearest, take, release, get taken() { return taken; }, count: people.length, length, people };
}

export { buildRiverPeople, kayakGeometry, paddleGeometry };
