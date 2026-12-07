import * as THREE from 'three/webgpu';
import { attribute, float, vec3, floor, fract, abs, sin, exp, fwidth, mix, smoothstep, step, time } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cityUniforms } from './tsl-materials.js';
import { BODY_SPECS } from './cars.js';
import { onSeason, seasonDay, seasonDate, seasonHour } from './seasons.js';

// The weeks before Christmas, November 25 to December 25 by Ann Arbor's date (seasons.js; `?season=12-10` shows them any
// day): Christmas trees tied on the roofs of some cars, antlers and a red nose on others (traffic.js, parked-cars.js and
// the player's, controllers.js), strings of lights along the roofs of some houses (houses.js), and round the trees of
// Main Street, some evergreens and a few others (trees.js); trees, candles and wreaths at the houses' windows and doors
// (houses.js), trees in the apartments (tsl-materials.js), and the shops decorated (shop-holiday.js).
// And the eight nights of Hanukkah: menorahs with as many candles lit as the night, in some windows of all three.

// (December 25 is day 358, a day later in a leap year)
const isFestive = (day) => {
  const y = new Date().getFullYear(), xmas = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 359 : 358;
  return day >= xmas - 30 && day <= xmas;
};
let on = isFestive(seasonDay());
const festive = () => on;

// Hanukkah: the night it is, 1 to 8, or 0. The first candle is lit on the evening before 25 Kislev by the Hebrew
// calendar (December 4 in 2026), and another each evening; a menorah stands as it was lit till noon the next day.
const FIRST_CANDLE = { 2025: '12-14', 2026: '12-04', 2027: '12-24', 2028: '12-12', 2029: '12-01', 2030: '12-20' }; // (a browser without that calendar)
function hanukkahNight(ymd, hour) {
  const [y, m, d] = ymd.split('-').map(Number);
  // the evening it goes by
  const evening = Date.UTC(y, m - 1, d, 12) - (hour != null && hour < 12 ? 864e5 : 0);
  let is25;
  try {
    const f = new Intl.DateTimeFormat('en-u-ca-hebrew', { timeZone: 'UTC', month: 'long', day: 'numeric' });
    if (f.resolvedOptions().calendar !== 'hebrew') throw 0;
    is25 = (t) => { const q = {}; for (const part of f.formatToParts(new Date(t))) q[part.type] = part.value; return q.month === 'Kislev' && q.day === '25'; };
  } catch {
    is25 = (t) => { const e = new Date(t - 864e5).toISOString(); return FIRST_CANDLE[e.slice(0, 4)] === e.slice(5, 10); };
  }
  for (let n = 1; n <= 8; n++) if (is25(evening + 864e5 * (2 - n))) return n;
  return 0;
}
let night8 = 0;
const menorahNight = () => night8;
function lookAtNight() {
  night8 = hanukkahNight(seasonDate(), seasonHour());
  cityUniforms.uMenorah.value = night8;
}
clearInterval(globalThis.__menorahWatch);
globalThis.__menorahWatch = setInterval(lookAtNight, 60e3);

// ---------------------------------------------------------------------------------------------------------------------
// Strings of lights: ribbons along a line, a bulb every 32 cm drawn by the shader with its glow, added to what's behind
// it. Vertex `bulb`: meters along, -1..1 across, the string's colors (0 warm white, 1 many, 2 red and green, 3 ice)
// ---------------------------------------------------------------------------------------------------------------------
const SPACING = 0.32, HALF = 0.17;
let stringMaterial = null;
function lightStringMaterial() {
  if (stringMaterial) return stringMaterial;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
  const b = attribute('bulb', 'vec3');
  const u = b.x.div(SPACING), id = floor(u);
  const dx = fract(u).sub(0.5).mul(SPACING), dy = b.y.mul(HALF), r2 = dx.mul(dx).add(dy.mul(dy));
  const h = fract(sin(id.mul(12.9898)).mul(43758.5453)), style = b.z;
  const warm = vec3(1.0, 0.72, 0.38), ice = mix(vec3(0.55, 0.75, 1.0), vec3(0.3, 0.45, 1.0), step(0.6, h));
  const k = floor(h.mul(5));
  const is = (n) => step(abs(k.sub(n)), float(0.5));
  const many = vec3(1.0, 0.1, 0.06).mul(is(0)).add(vec3(0.08, 0.9, 0.15).mul(is(1))).add(vec3(0.15, 0.3, 1.0).mul(is(2)))
    .add(vec3(1.0, 0.55, 0.08).mul(is(3))).add(vec3(0.95, 0.15, 0.75).mul(is(4)));
  const redGreen = mix(vec3(1.0, 0.08, 0.05), vec3(0.08, 0.85, 0.14), fract(id.mul(0.5)).mul(2));
  const pick = (n) => step(abs(style.sub(n)), float(0.5));
  // the far look: each string's average, where its bulbs are less than a pixel apart
  const far = smoothstep(0.35, 1.1, fwidth(u));
  const each = warm.mul(pick(0)).add(many.mul(pick(1))).add(redGreen.mul(pick(2))).add(ice.mul(pick(3)));
  const mean = warm.mul(pick(0)).add(vec3(0.6, 0.42, 0.4).mul(pick(1))).add(vec3(0.56, 0.46, 0.1).mul(pick(2))).add(vec3(0.45, 0.63, 1.0).mul(pick(3)));
  const twinkle = sin(time.mul(1.3).add(h.mul(40))).mul(0.2).add(0.85);
  const bulbGlow = exp(r2.div(-0.0008)).add(exp(r2.div(-0.0055)).mul(0.16)).mul(twinkle);
  const farGlow = exp(b.y.mul(b.y).mul(-3.0)).mul(0.22);
  const night = mix(float(0.45), float(2.4), smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow));
  m.colorNode = mix(each.mul(bulbGlow), mean.mul(farGlow), far).mul(night);
  m.name = 'HolidayLights';
  m.visible = on;
  stringMaterial = m;
  return m;
}

// Gathers strings into one geometry. `run(points, across, style)`: a polyline of [x, y, z], its ribbon reaching HALF
// either way along `across` ([x, y, z], one or one for each point)
class LightStrings {
  constructor() { this.pos = []; this.bulb = []; this.idx = []; }
  get empty() { return !this.idx.length; }
  run(points, across, style, from = 0) {
    let d = from;
    const many = Array.isArray(across[0]);
    for (let i = 0; i < points.length; i++) {
      const p = points[i], a = many ? across[i] : across;
      if (i) d += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1], p[2] - points[i - 1][2]);
      const o = this.pos.length / 3;
      this.pos.push(p[0] - a[0] * HALF, p[1] - a[1] * HALF, p[2] - a[2] * HALF, p[0] + a[0] * HALF, p[1] + a[1] * HALF, p[2] + a[2] * HALF);
      this.bulb.push(d, -1, style, d, 1, style);
      if (i) this.idx.push(o - 2, o, o - 1, o - 1, o, o + 1);
    }
    return d;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('bulb', new THREE.Float32BufferAttribute(this.bulb, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
// Wound round a limb given by its points (Vector3) and radii, `pitch` meters between turns
const _d = new THREE.Vector3(), _s = new THREE.Vector3(), _t = new THREE.Vector3(), _ref = new THREE.Vector3();
function windRound(strings, pts, radii, pitch, style, gap = 0.05, sides = 7) {
  const out = [], across = [];
  let turn = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    _d.subVectors(pts[i + 1], pts[i]);
    const len = _d.length();
    if (len < 1e-4) continue;
    _d.divideScalar(len);
    _ref.set(Math.abs(_d.y) > 0.9 ? 1 : 0, Math.abs(_d.y) > 0.9 ? 0 : 1, 0);
    _s.crossVectors(_d, _ref).normalize();
    _t.crossVectors(_d, _s);
    const n = Math.max(1, Math.round(len / pitch * sides));
    for (let j = 0; j < n; j++) {
      const f = j / n, a = turn + f * len / pitch * Math.PI * 2, r = radii[i] + (radii[i + 1] - radii[i]) * f + gap;
      const ca = Math.cos(a) * r, sa = Math.sin(a) * r;
      out.push([pts[i].x + _d.x * len * f + _s.x * ca + _t.x * sa, pts[i].y + _d.y * len * f + _s.y * ca + _t.y * sa, pts[i].z + _d.z * len * f + _s.z * ca + _t.z * sa]);
      across.push([_d.x, _d.y, _d.z]);
    }
    turn += len / pitch * Math.PI * 2;
  }
  if (out.length > 1) strings.run(out, across, style);
}

// ---------------------------------------------------------------------------------------------------------------------
// On the cars: 1 a Christmas tree tied on the roof, 2 antlers at the front windows and a red nose on the grille
// ---------------------------------------------------------------------------------------------------------------------
const WEARS = new Set(['sedan', 'suv', 'minivan', 'wagon', 'pickup', 'evsedan', 'evhatch', 'van', 'evsuv', 'evpickup']);
const roofOf = (kind) => {
  const s = BODY_SPECS[kind], c = s?.cabin;
  return WEARS.has(kind) && c?.roofY && c.rail ? s : null;
};
// what car `h` (0..1) of a kind wears
// (`parked`: one left parked, not driving home from the lot, seldom still has its tree tied on: about one in a hundred)
function decoOf(kind, h, parked = false) {
  if (!on || !roofOf(kind)) return 0;
  if (parked) return h < 0.01 ? 1 : h < 0.07 ? 2 : 0;
  return h < 0.085 ? 1 : h < 0.165 ? 2 : 0;
}
const colored = (g, hex) => {
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const k = 0.85 + 0.3 * Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1); a.set([c.r * k, c.g * k, c.b * k], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};
let GEO = null;
function geos() {
  if (GEO) return GEO;
  // the tree, lying along z with its trunk forward and wrapped in its netting: its boughs in overlapping skirts pressed
  // in, ragged at their hems; the origin under its middle
  const parts = [];
  const N = 9, L = 2.15;
  for (let i = 0; i < N; i++) {
    const f = i / (N - 1), r = 0.34 * (1 - f) + 0.08, g = new THREE.ConeGeometry(r, 0.52, 14, 1, true);
    const p = g.attributes.position;
    for (let v = 0; v < p.count; v++) if (p.getY(v) < 0) {
      const a = Math.atan2(p.getZ(v), p.getX(v)), k = 1 + 0.16 * Math.sin(a * 7 + i * 2.1);
      p.setXYZ(v, p.getX(v) * k, p.getY(v) - 0.05 * Math.sin(a * 5 + i), p.getZ(v) * k);
    }
    g.rotateX(-Math.PI / 2).translate(0, 0.33, L / 2 - 0.3 - f * (L - 0.45));
    g.computeVertexNormals();
    parts.push(colored(g, i % 2 ? 0x2c5a2e : 0x234a27));
  }
  parts.push(colored(new THREE.CylinderGeometry(0.055, 0.06, 0.42, 8).rotateX(Math.PI / 2).translate(0, 0.33, L / 2 + 0.02), 0x6b4a2e));
  parts.push(colored(new THREE.CylinderGeometry(0.056, 0.056, 0.01, 8).rotateX(Math.PI / 2).translate(0, 0.33, L / 2 + 0.235), 0xd9b98a));
  for (const z of [0.5, -0.35]) {
    const w = z > 0 ? 0.31 : 0.18;
    parts.push(colored(new THREE.TorusGeometry(w, 0.012, 5, 18).translate(0, 0.33, z), 0xe8dcb8));
    for (const s of [-1, 1]) {
      // the rope down to the door's top
      const g = new THREE.CylinderGeometry(0.01, 0.01, 1, 5);
      const dx = 0.58 - w, dy = -0.33;
      g.scale(1, Math.hypot(dx, dy), 1).rotateZ(-Math.atan2(dx, dy) * 1).translate((w + 0.58) / 2, 0.165, z);
      if (s < 0) g.scale(-1, 1, 1);
      parts.push(colored(g, 0xe8dcb8));
    }
  }
  const tree = mergeGeometries(parts);
  // an antler (the car's left: the right one is it mirrored): a brown plush beam rising and bowing out, three tines, a
  // red bow at its foot
  const tube = (pts, r) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 8, r, 6);
  const a = [
    colored(tube([[0, -0.06, 0], [0.04, 0.12, 0], [0.13, 0.3, -0.02], [0.13, 0.46, -0.03]], 0.034), 0x7a4f2a),
    colored(tube([[0.03, 0.1, 0], [0.12, 0.15, 0.06], [0.16, 0.25, 0.09]], 0.027), 0x8a5c34),
    colored(tube([[0.09, 0.22, 0], [0.2, 0.28, 0], [0.24, 0.39, 0]], 0.027), 0x8a5c34),
    colored(tube([[0.1, 0.27, 0], [0.04, 0.36, 0.02], [0.03, 0.45, 0.03]], 0.025), 0x7a4f2a),
    colored(new THREE.SphereGeometry(0.05, 8, 6).scale(0.6, 0.8, 1.4).translate(0.02, 0.0, 0.05), 0xc01722),
    colored(new THREE.SphereGeometry(0.05, 8, 6).scale(0.6, 0.8, 1.4).translate(0.02, 0.0, -0.05), 0xc01722)
  ];
  const antler = mergeGeometries(a);
  const antlerR = antler.clone().scale(-1, 1, 1);
  const ix = antlerR.attributes.position, nn = ix.count;
  for (const at of Object.values(antlerR.attributes)) for (let i = 0; i < nn; i += 3) {
    const t = [at.getX(i + 1), at.getY(i + 1), at.getZ(i + 1)];
    at.setXYZ(i + 1, at.getX(i + 2), at.getY(i + 2), at.getZ(i + 2)); at.setXYZ(i + 2, ...t);
  }
  antlerR.computeVertexNormals();
  const nose = colored(new THREE.SphereGeometry(0.115, 14, 10), 0xd2121c);
  GEO = { tree, antler, antlerR, nose };
  return GEO;
}
let decorMat = null;
const decorMaterial = () => decorMat ||= new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
// where each part goes on a car of this kind: [part, matrix in the car's own frame]
const PLACES = {};
function places(kind, deco) {
  return PLACES[`${kind}${deco}`] ??= (() => {
    const s = roofOf(kind);
    if (!s) return [];
    const c = s.cabin, top = Math.max(...c.roofY.map((p) => p[1])), at = (x, y, z, scale = 1) => new THREE.Matrix4().makeScale(scale, scale, scale).setPosition(x, y, z);
    const front = c.roofFront ?? c.roofY[0][0], rear = c.roofRear ?? c.roofY[c.roofY.length - 1][0];
    if (deco === 1) return [['tree', at(0, top + 0.03, (front + rear) / 2, kind === 'sedan' || kind === 'evsedan' ? 0.95 : 1.05)]];
    const x = c.rail[0] - 0.02, y = c.roofY[0][1] - 0.01, z = front - 0.36;
    return [['antler', at(x, y, z)], ['antlerR', at(-x, y, z)], ['nose', at(0, s.grille?.[0] ?? 0.66, s.zFront + 0.02)]];
  })();
}
// Many cars' decorations, drawn again each time their cars are: begin, add each, end
function createCarDecor(group, room) {
  const meshes = {}, m4 = new THREE.Matrix4();
  for (const [k, g] of Object.entries(geos())) {
    const m = new THREE.InstancedMesh(g, decorMaterial(), room);
    m.count = 0;
    m.visible = false;
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    m.name = `CarDecor_${k}`;
    m.userData.terrain = 'set';
    group.add(m);
    meshes[k] = m;
  }
  return {
    begin() { for (const k in meshes) meshes[k].count = 0; },
    add(kind, deco, matrix) {
      if (!on || !deco) return;
      for (const [k, at] of places(kind, deco)) {
        const m = meshes[k];
        if (m.count < room) m.setMatrixAt(m.count++, m4.multiplyMatrices(matrix, at));
      }
    },
    end() {
      for (const k in meshes) {
        const m = meshes[k];
        m.visible = m.count > 0;
        if (!m.count) continue;
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.addUpdateRange(0, m.count * 16);
        m.instanceMatrix.needsUpdate = true;
      }
    }
  };
}
// One car's, as a group in its frame (the player's)
function carDecorGroup(kind, deco) {
  const g = new THREE.Group();
  if (on && deco) for (const [k, at] of places(kind, deco)) {
    const m = new THREE.Mesh(geos()[k], decorMaterial());
    m.applyMatrix4(at);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  g.name = 'CarDecor';
  return g;
}

onSeason((day) => {
  on = isFestive(day);
  if (stringMaterial) stringMaterial.visible = on;
  cityUniforms.uFestive.value = on ? 1 : 0;
  lookAtNight();
});

// A tree tied to a car's roof thrown off it by a hard hit: slid off the way the car was going, turning over, a bounce
// and a short slide on the ground, then lying where it stops (the last few, the oldest let go).
// `ground(x, z)` the height there. throw(kind, matrix of the car, vx, vy, vz (m/s)); update(dt) each frame.
// (a jolt of more than this, m/s, about 9 mph, throws it: a tree is tied on with twine, not bolted)
const TREE_OFF_DV = 4;
// (`solid(x, y, z)`: whether a wall stands there: it's knocked back off one)
function createFlyingTrees(group, ground, solid = null) {
  const flying = [], KEEP = 12;
  const q = new THREE.Quaternion(), axis = new THREE.Vector3(), m4 = new THREE.Matrix4(), flat = new THREE.Quaternion();
  return {
    throw(kind, carMatrix, vx, vy, vz) {
      const at = places(kind, 1)[0];
      if (!at) return null;
      const mesh = new THREE.Mesh(geos().tree, decorMaterial());
      mesh.castShadow = mesh.receiveShadow = true;
      // (its shape is the roof trees', whose points are let go once it's on the GPU: it can't be measured to be culled,
      // which left it never drawn; at most a dozen, drawn always)
      mesh.frustumCulled = false;
      mesh.name = 'FlyingTree';
      m4.multiplyMatrices(carMatrix, at[1]).decompose(mesh.position, mesh.quaternion, mesh.scale);
      group.add(mesh);
      // (the scene's matrices aren't brought up to date each frame on their own: its own, each step it moves)
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix(); mesh.updateMatrixWorld(true);
      // tumbling about an axis across the way it's thrown, one way or the other
      // (a tree is heavy and bushy: the twine and the roof's grip take a share of its speed as it goes, it hardly hops,
      // and it turns over slowly)
      vx *= 0.6; vz *= 0.6; vy = Math.min(vy, 0.8);
      // and its twine gives on one side first: it slews off the roof to that side, so it comes down beside the car,
      // not hidden in front of it against whatever stopped it
      {
        const sp0 = Math.hypot(vx, vz) || 1, side = (Math.random() < 0.5 ? -1 : 1) * Math.max(1.6, sp0 * 0.45);
        const ox = vx, oz = vz;
        vx = ox + (oz / sp0) * side; vz = oz - (ox / sp0) * side;
      }
      const sp = Math.hypot(vx, vz) || 1;
      const t = { mesh, v: new THREE.Vector3(vx, vy, vz), axis: new THREE.Vector3(vz / sp, 0, -vx / sp), spin: (Math.random() < 0.5 ? -1 : 1) * (1.2 + sp * 0.12), rest: false, t: 0 };
      flying.push(t);
      if (flying.length > KEEP) flying.shift().mesh.removeFromParent();
      return t;
    },
    update(dt) {
      for (const t of flying) {
        if (t.rest) continue;
        const p = t.mesh.position;
        t.t += dt;
        t.v.y -= 9.8 * dt;
        // into a wall: knocked back off it, its speed along the wall kept a little
        const nx = p.x + t.v.x * dt, nz = p.z + t.v.z * dt;
        if (solid?.(nx, p.y + 0.3, nz)) {
          const inX = solid(nx, p.y + 0.3, p.z), inZ = solid(p.x, p.y + 0.3, nz);
          if (inX || !inZ) t.v.x *= -0.3;
          if (inZ || !inX) t.v.z *= -0.3;
          t.spin *= 0.6;
        }
        p.addScaledVector(t.v, dt);
        t.mesh.quaternion.premultiply(q.setFromAxisAngle(t.axis, t.spin * dt));
        const g = ground(p.x, p.z) + 0.12;
        if (p.y < g) {
          p.y = g;
          if (t.v.y < -1.5) {
            // a bounce: a third back up, its sliding and its turning scrubbed
            t.v.y *= -0.2; t.v.x *= 0.5; t.v.z *= 0.5; t.spin *= 0.4;
          } else {
            // sliding: the ground's grip slows it, and it settles lying on its side as it stops
            t.v.y = 0;
            // (its boughs drag on the road: it slides only a few metres)
            const k = Math.max(0, 1 - dt * 6);
            t.v.x *= k; t.v.z *= k; t.spin *= k;
            const yaw = Math.atan2(2 * (t.mesh.quaternion.w * t.mesh.quaternion.y + t.mesh.quaternion.x * t.mesh.quaternion.z), 1 - 2 * (t.mesh.quaternion.y ** 2 + t.mesh.quaternion.z ** 2));
            t.mesh.quaternion.slerp(flat.setFromAxisAngle(axis.set(0, 1, 0), yaw), Math.min(1, dt * 5));
            if (Math.hypot(t.v.x, t.v.z) < 0.15 || t.t > 10) t.rest = true;
          }
        }
        t.mesh.updateMatrix(); t.mesh.updateMatrixWorld(true);
      }
    }
  };
}

export { festive, menorahNight, hanukkahNight, lightStringMaterial, LightStrings, windRound, decoOf, createCarDecor, carDecorGroup, createFlyingTrees, TREE_OFF_DV };
