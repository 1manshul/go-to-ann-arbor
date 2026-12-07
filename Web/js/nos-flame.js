import * as THREE from 'three/webgpu';
import { uv, vec3, float, smoothstep, mix } from 'three/tsl';

// A car's nitrous, open (controllers.js updateCar): a short tongue of flame from each exhaust tip. Each is two soft
// crossed sheets, drawn added to what's behind them: a small hot blue cone right at the pipe, inside an orange flame
// that narrows and fades to nothing about half a metre back, its edges soft. Each tip flickers on its own, longer and
// shorter, every frame. It shows most at night, and is gone the moment the nitrous closes. Lifting off at high revs, or
// the nitrous closing, can pop a short flash from the pipes too (pop).

const LENGTH = 0.55, WIDTH = 0.13;

let mat = null;
function material() {
  if (mat) return mat;
  mat = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
  mat.blending = THREE.AdditiveBlending;
  mat.toneMapped = false;
  // uv.y along it, 0 at the pipe; uv.x across it, 0.5 down its middle
  const along = uv().y, across = uv().x.sub(0.5).abs().mul(2);
  // narrowing toward its point, with a soft edge
  const halfW = float(1).sub(along.mul(0.85));
  const body = smoothstep(halfW, halfW.mul(0.15), across);
  const fade = float(1).sub(along).pow(1.6).mul(smoothstep(0, 0.06, along));
  // the blue cone at the pipe, thin and short
  const core = smoothstep(0.4, 0.05, along).mul(smoothstep(0.5, 0.08, across));
  const outer = mix(vec3(1.0, 0.34, 0.06), vec3(1.0, 0.66, 0.26), smoothstep(0.5, 0.0, across).mul(smoothstep(0.6, 0.1, along)));
  mat.colorNode = mix(outer, vec3(0.3, 0.5, 1.4), core).mul(body).mul(fade).mul(2.2);
  return mat;
}

let geo = null;
// two sheets, flat and on edge, from the origin back along -z
function geometry() {
  if (geo) return geo;
  const flat = new THREE.PlaneGeometry(WIDTH, LENGTH).translate(0, LENGTH / 2, 0).rotateX(-Math.PI / 2);
  const edge = flat.clone().rotateZ(Math.PI / 2);
  geo = new THREE.BufferGeometry();
  const merge = (a, b) => {
    for (const name of ['position', 'normal', 'uv']) {
      const x = a.attributes[name].array, y = b.attributes[name].array, out = new Float32Array(x.length + y.length);
      out.set(x); out.set(y, x.length);
      geo.setAttribute(name, new THREE.BufferAttribute(out, a.attributes[name].itemSize));
    }
    const n = a.attributes.position.count, ia = a.index.array, ib = b.index.array;
    geo.setIndex([...ia, ...Array.from(ib, (i) => i + n)]);
  };
  merge(flat, edge);
  return geo;
}

// A pop on the overrun (pop): a short, stubby flash at the pipe, a hot yellow-white heart in an orange skin, with no
// blue cone; gone in about 70 ms
let popMat = null;
function popMaterial() {
  if (popMat) return popMat;
  popMat = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
  popMat.blending = THREE.AdditiveBlending;
  popMat.toneMapped = false;
  const along = uv().y, across = uv().x.sub(0.5).abs().mul(2);
  const halfW = float(1).sub(along.mul(0.7));
  const body = smoothstep(halfW, halfW.mul(0.2), across);
  const fade = float(1).sub(along).pow(2.2).mul(smoothstep(0, 0.04, along));
  const heart = smoothstep(0.55, 0.0, along).mul(smoothstep(0.6, 0.0, across));
  popMat.colorNode = mix(vec3(1.0, 0.38, 0.08), vec3(1.0, 0.85, 0.55), heart).mul(body).mul(fade).mul(2.6);
  return popMat;
}

const POP_LIFE = 0.07;

// the flames for a car body `spec` (cars.js BODY_SPECS), in its chassis's frame: the exhausts painted on its rear
// valance, half a metre either side of the middle. `tips` instead: [x, y, z, rise] for each pipe (a motorbike's one
// can, tipped up `rise` radians), and `scale` for a smaller flame
function createNosFlames(spec, { tips: at = null, scale = 1 } = {}) {
  const group = new THREE.Group();
  group.name = 'NosFlames';
  const y = (spec.tail?.sill?.[1] ?? 0.3) + 0.036, z = spec.zRear + 0.02;
  const places = at || [[-0.5, y, z, 0], [0.5, y, z, 0]];
  const make = (m, [px, py, pz, rise]) => {
    m.position.set(px, py, pz);
    m.rotation.x = rise;
    m.frustumCulled = false;
    m.renderOrder = 3;
    m.visible = false;
    group.add(m);
    return m;
  };
  const tips = places.map((p) => make(new THREE.Mesh(geometry(), material()), p));
  const pops = places.map((p) => make(new THREE.Mesh(geometry(), popMaterial()), p));
  let popAge = POP_LIFE, popSize = 0;
  // `on` 0..1, how far the nitrous is open; `dt` the frame's time, for a pop's flash
  group.userData.update = (on, dt = 0) => {
    const lit = on > 0.15;
    for (const tip of tips) {
      tip.visible = lit;
      if (!lit) continue;
      const f = 0.6 + Math.random() * 0.4;
      // (a little thinner on edge: the pipe's tip is an oval)
      tip.scale.set((0.8 + Math.random() * 0.25) * scale, (0.6 + Math.random() * 0.2) * scale, on * f * scale);
      tip.rotation.z = (Math.random() - 0.5) * 0.3;
    }
    popAge += dt;
    const k = popAge < POP_LIFE ? 1 - popAge / POP_LIFE : 0;
    // (over the nitrous's flame too, as it dies away: the bottle closing is when the pipes pop)
    for (const p of pops) {
      p.visible = k > 0;
      if (!p.visible) continue;
      // swelling for its first moment, then shrinking back into the pipe
      const grow = Math.min(1, popAge / 0.015) * (0.35 + 0.65 * k);
      p.scale.set((0.9 + Math.random() * 0.3) * scale, (0.8 + Math.random() * 0.3) * scale, popSize * grow * (0.8 + Math.random() * 0.25) * scale);
      p.rotation.z = (Math.random() - 0.5) * 0.5;
    }
  };
  // one pop from the pipes: `size` about 0.4 (a crisp one) to 0.75 (a rowdy one) of the nitrous flame's length
  group.userData.pop = (size) => { popAge = 0; popSize = size; };
  return group;
}

export { createNosFlames };
