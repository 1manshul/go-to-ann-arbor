import * as THREE from 'three/webgpu';
import { uv, vec3, float, smoothstep, mix } from 'three/tsl';

// A car's nitrous, open (controllers.js updateCar): a short tongue of flame from each exhaust tip. Each is two soft
// crossed sheets, drawn added to what's behind them: a small hot blue cone right at the pipe, inside an orange flame
// that narrows and fades to nothing about half a metre back, its edges soft. Each tip flickers on its own, longer and
// shorter, every frame. It shows most at night, and is gone the moment the nitrous closes.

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

// the flames for a car body `spec` (cars.js BODY_SPECS), in its chassis's frame: the exhausts painted on its rear
// valance, half a metre either side of the middle
function createNosFlames(spec) {
  const group = new THREE.Group();
  group.name = 'NosFlames';
  const y = (spec.tail?.sill?.[1] ?? 0.3) + 0.036, z = spec.zRear + 0.02;
  const tips = [-0.5, 0.5].map((x) => {
    const m = new THREE.Mesh(geometry(), material());
    m.position.set(x, y, z);
    m.frustumCulled = false;
    m.renderOrder = 3;
    group.add(m);
    return m;
  });
  group.visible = false;
  // `on` 0..1, how far the nitrous is open
  group.userData.update = (on) => {
    group.visible = on > 0.15;
    if (!group.visible) return;
    for (const tip of tips) {
      const f = 0.6 + Math.random() * 0.4;
      // (a little thinner on edge: the pipe's tip is an oval)
      tip.scale.set(0.8 + Math.random() * 0.25, 0.6 + Math.random() * 0.2, on * f);
      tip.rotation.z = (Math.random() - 0.5) * 0.3;
    }
  };
  return group;
}

export { createNosFlames };
