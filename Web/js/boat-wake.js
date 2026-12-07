import * as THREE from 'three/webgpu';
import { float, vec3, attribute, abs, clamp, exp, smoothstep, positionWorld, mx_noise_float } from 'three/tsl';
import { riverDepth, waterLevel } from './terrain.js';

// The motorboat's wake (controllers.js updateMotorboat): where its stern has been, each spot sending a crest of broken
// foam out to either side as fast as the boat was going there, so the crests trail back in a V that keeps spreading and
// dies away, with the white wash of the propeller down the middle. A crest that reaches the bank is gone.
const SPOTS = 96, LIFE = 5.5, STEP = 1.1;
// across the wake at a spot: both sides of each crest, its top, and the wash between them
const COLS = [-3, -2, -1, 0, 1, 2, 3], N = COLS.length;

let material = null;
function wakeMaterial() {
  if (material) return material;
  const m = new THREE.MeshStandardNodeMaterial({ color: 0xf2f6f7, roughness: 0.85, metalness: 0, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // w: meters off the middle, its crest's, how strong (0-1), how old (0-1)
  const a = attribute('wake', 'vec4');
  const off = abs(a.x).sub(a.y), p = positionWorld;
  const lace = mx_noise_float(vec3(p.x.mul(1.7), p.z.mul(1.7), a.w.mul(2.5))).mul(0.5).add(0.5);
  const fine = mx_noise_float(vec3(p.x.mul(5.5), p.z.mul(5.5), a.w.mul(4))).mul(0.5).add(0.5);
  const wide = a.w.mul(0.7).add(0.2);
  // the crest's white edge, torn more as it ages, and a softer band inside it
  const crest = exp(off.div(wide).pow(2).negate()).mul(smoothstep(a.w.mul(0.45).add(0.14), a.w.mul(0.45).add(0.5), lace));
  const inner = exp(off.add(wide).div(wide.mul(2.2)).pow(2).negate()).mul(0.14).mul(smoothstep(0.45, 0.8, fine));
  const washWide = a.w.mul(0.9).add(0.62);
  const wash = exp(a.x.div(washWide).pow(2).negate()).mul(smoothstep(0.25, 0.65, lace.mul(0.6).add(fine.mul(0.4)))).mul(float(1).sub(a.w).pow(1.6));
  m.opacityNode = clamp(crest.add(inner).mul(0.95).add(wash.mul(0.5)).mul(a.z).mul(float(1).sub(a.w)), 0, 0.9);
  m.emissive = new THREE.Color(0x202426);
  m.name = 'BoatWake';
  return (material = m);
}

function createBoatWake(scene) {
  const pos = new THREE.BufferAttribute(new Float32Array(SPOTS * N * 3), 3), data = new THREE.BufferAttribute(new Float32Array(SPOTS * N * 4), 4);
  pos.setUsage(THREE.DynamicDrawUsage); data.setUsage(THREE.DynamicDrawUsage);
  const normal = new Float32Array(SPOTS * N * 3);
  for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
  const idx = [];
  for (let i = 0; i + 1 < SPOTS; i++) for (let c = 0; c + 1 < N; c++) {
    const a = i * N + c, b = a + N;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', pos);
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setAttribute('wake', data);
  geo.setIndex(idx);
  geo.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geo, wakeMaterial());
  mesh.name = 'BoatWake';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.visible = false;
  mesh.userData.terrain = 'set';
  scene.add(mesh);
  const spots = []; // newest first
  let tick = 0;

  // `at`: the stern now { x, z, heading, speed }, or null with the boat not driven
  function update(dt, at = null) {
    for (const s of spots) s.age += dt;
    while (spots.length && spots[spots.length - 1].age > LIFE) spots.pop();
    if (at) {
      const strong = Math.max(0, Math.min(1, (at.speed - 1.2) / 6));
      const head = spots[0], prev = spots[1];
      const jumped = head && Math.hypot(at.x - head.x, at.z - head.z) > 8;
      const make = (cut) => ({ x: at.x, z: at.z, y: waterLevel(at.x, at.z) ?? 0, sn: Math.sin(at.heading), cs: Math.cos(at.heading),
        v: Math.max(0, at.speed), strong, age: 0, left: true, right: true, cut });
      // the newest spot rides on the stern; left behind when it's a step from the last
      if (!head || jumped) { if (head) head.strong = 0; spots.unshift(make(!!head)); }
      else if (!prev || prev.cut || Math.hypot(at.x - prev.x, at.z - prev.z) > STEP) spots.unshift(make(false));
      else Object.assign(head, make(false));
      if (spots.length > SPOTS) spots.length = SPOTS;
    }
    const n = spots.length;
    mesh.visible = n > 1;
    if (n < 2) { geo.setDrawRange(0, 0); return; }
    tick++;
    for (let i = 0; i < n; i++) {
      const s = spots[i], age = Math.min(1, s.age / LIFE);
      // out from the stern's corner, slowing as it goes
      const crest = 1.0 + 0.27 * s.v * (1 - Math.exp(-s.age * 0.32)) / 0.32;
      const rim = 0.8 + age * 1.8;
      if ((i + tick) % 4 === 0) {
        if (s.left && riverDepth(s.x + s.cs * crest, s.z - s.sn * crest) < 0.1) s.left = false;
        if (s.right && riverDepth(s.x - s.cs * crest, s.z + s.sn * crest) < 0.1) s.right = false;
      }
      const gone = s.cut || (spots[i + 1]?.cut ?? false) ? 0 : 1;
      for (let c = 0; c < N; c++) {
        const k = COLS[c], side = Math.sign(k), alive = side > 0 ? s.left : side < 0 ? s.right : true;
        const far = Math.abs(k), w = far === 0 ? 0 : side * Math.max(0.05, crest + (far - 2) * rim), o = i * N + c;
        // (its top a little up off the water)
        pos.setXYZ(o, s.x + s.cs * w, s.y + 0.05 + (far === 2 ? 0.16 * s.strong * (1 - age) : 0), s.z - s.sn * w);
        data.setXYZW(o, w, crest, alive ? s.strong * gone : 0, age);
      }
    }
    geo.setDrawRange(0, (n - 1) * (N - 1) * 6);
    for (const at2 of [pos, data]) {
      at2.clearUpdateRanges();
      at2.addUpdateRange(0, n * N * at2.itemSize);
      at2.needsUpdate = true;
    }
  }
  return { mesh, update, clear() { spots.length = 0; update(0); } };
}

export { createBoatWake };
