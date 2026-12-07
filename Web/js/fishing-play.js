// Fishing at the town's real fishing spots (fishing-data.js): walk up to one on foot and press get-in ("Fish") to
// stand at its shore, pier or bridge with a 7 ft medium spinning rod and 8 lb line. The turn keys or the stick aim,
// forward and back change the bait before a cast, and swing is held to load the cast and
// let go to throw it: the lure flies through the air with drag, plops in, sinks to the bottom at its own rate and is
// carried by the Huron's current (as fast as the USGS gauge says the river runs today). Holding swing reels. A fish
// takes the bait by how many of each kind live at that spot, how the bait suits it, how warm the river is this time
// of year and the hour (dawn and dusk, night for walleye and catfish): a bite is a tap on the rod, and a fresh press of
// swing sets the hook. Then it fights: it runs and rests, jumps if it's a smallmouth, and the line between the rod and
// the fish stretches as monofilament and a rod's bend do, the reel's drag slipping (and singing) when the pull passes
// it. Kept easy, as a lot of kids play, and all on the swing button: reel while the fish rests, let go while it
// runs (reeling against a run strains the line, and too long breaks it); only now and then does a jumping fish shake
// free. Bring a tired fish to the bank and it's landed: its species,
// length and weight (from the published length-weight relation); then it's let go, as every fish here is. The best of each kind is kept (`fishingBest`).
import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';
import { hot, log, random, rumble, sound, save, load } from '../lamp-game.js';
import { groundHeight, waterLevel, riverDepth, riverFlow, riverbedHeight, nearestWater } from './terrain.js';
import { sunTimes } from './lighting.js';
import { gameMoment } from './game-clock.js';
import { toWorld } from './live-feeds.js';
import { SPECIES, BAITS, SPOTS, waterTempC } from './fishing-data.js';

const G = 9.81;
const ROD = 2.13;                 // 7 ft
const LINE_BREAK = 35.6 * 0.9;    // 8 lb mono, less a little at the knot (N)
const LINE_EA = 35.6 / 0.25;      // mono stretches about a quarter of its length at its breaking strain (N)
const ROD_K = 55;                 // a medium rod's tip: about 55 N per metre it bends (N/m)
const REEL_FAST = 3; // m/s with nothing on, the crank held on: the bait wound straight back in
const REEL_FIGHT = 1.5; // m/s a fish is wound in at when it gives line (a brisk crank, quicker than real: kept lively)
const REEL = 0.85;                // m/s of line wound in at a steady crank (a 6.2:1 reel, about 0.7 m a turn)
const SINK = 0.32;                // m/s a 1/4 oz jig sinks; the others by their bait's own rate
const LURE_K = 0.011;             // ½ρCdA/m of a 1/4 oz lure with its line trailing behind it (per metre)
const MAX_CAST = 36;              // m: a full cast with it, still air
const MIN_CAST = 5;
const IN = 2.54;
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _m = new THREE.Matrix4(), _s = new THREE.Vector3();
const flow = { x: 0, z: 0 };

// the distance a cast at launch speed v flies over level water, from the rod tip about 2 m up, through the air
function castRange(v, th = 0.52) {
  let x = 0, y = 2, vx = v * Math.cos(th), vy = v * Math.sin(th);
  const dt = 1 / 240;
  for (let i = 0; i < 2400 && y > 0; i++) {
    const s = Math.hypot(vx, vy);
    vx -= LURE_K * s * vx * dt; vy -= (G + LURE_K * s * vy) * dt;
    x += vx * dt; y += vy * dt;
  }
  return x;
}
function castSpeed(d) {
  let lo = 1, hi = 60;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (castRange(m) < d) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

const wet = (x, z) => { const l = waterLevel(x, z); return l != null && riverDepth(x, z) > 0.15 && groundHeight(x, z) < l; };
const depthAt = (x, z) => { const l = waterLevel(x, z); return l == null ? 0 : Math.max(0, l - riverbedHeight(x, z)); };
const lb = (g) => { const oz = Math.round(g / 28.3495); return oz >= 16 ? `${Math.floor(oz / 16)} lb ${oz % 16} oz` : `${oz} oz`; };
const inches = (cm) => { const q = Math.round(cm / IN * 4) / 4, w = Math.floor(q), f = q - w; return `${w}${f ? ['', '¼', '½', '¾'][f * 4] : ''} in`; };
const gauss = () => { let u = 0, v = 0; while (!u) u = random(); while (!v) v = random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

function noiseSound(secs, fn, name) {
  const R = 48000, n = Math.round(R * secs), out = new Float32Array(n);
  let s = 0x2468ace, lo = 0, bp = 0;
  for (let i = 0; i < n; i++) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    const w = ((s >>> 0) / 4294967296) * 2 - 1;
    out[i] = fn(i / R, w, (k) => (lo += (w - lo) * k), (k) => { const h = w - bp; bp += h * k; return w - bp; });
  }
  return sound.samples(out, R, name);
}
function makeSounds() {
  return {
    v: 1,
    // the rod whipping through and the line hissing off the spool
    cast: noiseSound(0.45, (t, w, low, high) => high(0.25) * Math.sin(Math.min(1, t / 0.45) * Math.PI) ** 2 * 0.5, 'fish-cast'),
    // the lure going in: a little "plip", a drop of water and a bubble
    plop: noiseSound(0.18, (t, w, low) => (Math.sin(2 * Math.PI * (900 - 2600 * t) * t) * Math.exp(-t * 30) * 0.6 + low(0.3) * Math.exp(-t * 60) * 0.5), 'fish-plop'),
    // a click of the reel's anti-reverse
    click: noiseSound(0.012, (t, w) => (w * 0.5 + Math.sin(2 * Math.PI * 3400 * t)) * Math.exp(-t * 700) * 0.4, 'fish-click'),
    // the drag giving line: a buzz of clicks
    drag: noiseSound(0.22, (t, w) => { const ph = (t * 95) % 1; return (Math.sin(2 * Math.PI * 2900 * t) * 0.6 + w * 0.4) * Math.exp(-ph * 40) * 0.5; }, 'fish-drag'),
    // a fish's tail slapping the water
    splash: noiseSound(0.4, (t, w, low) => low(0.18) * Math.exp(-t * 9) * (1 - Math.exp(-t * 300)) * 1.6, 'fish-splash')
  };
}

// A fish: a smooth body by its kind (a deep, flat panfish, a long pike, a thick carp), blunt at the head and narrowing
// to the tail's root; countershaded dark over a pale belly, with its kind's marks (a bluegill's or a perch's bars, a
// largemouth's dark side stripe, a pike's pale spots), gill covers, a mouth, gold eyes, and fins of thin membrane:
// two dorsals (spiny, then soft), a forked or squared tail, the anal fin, and pectoral and pelvic fins each side.
// One unit long, head toward +x.
const _fc = new THREE.Color(), _fc2 = new THREE.Color();
function fishMesh(sp) {
  const g = new THREE.Group();
  const shape = sp.shape;
  const deep = shape === 'panfish' ? 0.21 : shape === 'carp' ? 0.15 : shape === 'pike' ? 0.075 : shape === 'catfish' ? 0.095 : 0.125;
  const wide = shape === 'panfish' ? 0.06 : shape === 'catfish' ? 0.1 : shape === 'pike' ? 0.07 : 0.08;
  const back = new THREE.Color(sp.color[0]), side = new THREE.Color(sp.color[1]), belly = new THREE.Color(sp.color[2]);
  const X0 = -0.4, X1 = 0.5, N = 44, M = 28;
  // the outline along the body: t from the tail's root (0) to the snout (1)
  const sm = (e0, e1, x) => { const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return k * k * (3 - 2 * k); };
  const peak = shape === 'panfish' ? 0.55 : shape === 'pike' ? 0.4 : 0.5;
  const env = (t) => {
    const rise = 0.16 + 0.84 * sm(0, peak, t);
    const snout = shape === 'catfish' || shape === 'carp' ? 0.55 : shape === 'pike' ? 0.25 : 0.4;
    const nose = t > 0.8 ? snout + (1 - snout) * Math.sqrt(Math.max(0, 1 - ((t - 0.8) / 0.2) ** 2)) : 1;
    return rise * nose * (t > 0.995 ? 0.0 : 1);
  };
  const posA = [], colA = [], idx = [];
  let seed = 0x9e3779b9 ^ (sp.id || '').length * 7919;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  for (let i = 0; i <= N; i++) {
    const t = i / N, x = X0 + (X1 - X0) * t, e = env(t);
    const h = deep * e, w = wide * e * (shape === 'pike' || shape === 'catfish' ? 1 : 0.85 + 0.15 * (1 - t));
    for (let j = 0; j <= M; j++) {
      const th = j / M * Math.PI * 2, cy = Math.cos(th), sz = Math.sin(th);
      // a fuller belly, a keeled back on the deep-bodied ones
      const yk = cy > 0 ? cy * (shape === 'panfish' ? 1 : 0.95) : cy * (shape === 'catfish' ? 0.8 : 1.05);
      const zk = sz * (1 - 0.18 * Math.abs(cy) ** 3);
      posA.push(x, yk * h + (shape === 'catfish' ? -0.2 * h * (1 - Math.abs(cy)) : 0), zk * w);
      // countershading: dark back, the side's colour, a pale belly
      const v = cy;
      if (v > 0.25) _fc.copy(side).lerp(back, Math.min(1, (v - 0.25) / 0.6));
      else if (v > -0.35) _fc.copy(side);
      else _fc.copy(side).lerp(belly, Math.min(1, (-0.35 - v) / 0.45));
      let k = 1;
      // the kind's marks
      if ((sp.id === 'bluegill' || sp.id === 'perch' || sp.id === 'smallmouth') && v > -0.45 && t > 0.08 && t < 0.78) {
        const bars = sp.id === 'perch' ? 7 : sp.id === 'bluegill' ? 6 : 9;
        k *= 1 - (sp.id === 'smallmouth' ? 0.16 : 0.3) * Math.max(0, Math.sin(t * Math.PI * bars * 1.6)) ** 2 * sm(-0.45, -0.1, v);
      }
      if (sp.id === 'largemouth' && t > 0.06 && t < 0.82) k *= 1 - 0.4 * Math.exp(-(((v - 0.05 - 0.04 * Math.sin(t * 40)) / 0.16) ** 2));
      if (sp.id === 'pike' && v > -0.4 && v < 0.8 && rnd() < 0.18) _fc.lerp(belly, 0.55);
      if ((sp.id === 'pumpkinseed' || sp.id === 'bluegill') && t > 0.8 && t < 0.86 && v > -0.1 && v < 0.45) _fc.setHex(sp.id === 'pumpkinseed' ? 0x1a1a24 : 0x101828); // the ear flap
      if (sp.id === 'pumpkinseed' && v < -0.2) _fc.lerp(_fc2.setHex(0xe08a30), 0.6);
      if (sp.id === 'crappie' && v > -0.3 && rnd() < 0.22) k *= 0.6;
      // the gill cover's edge, a mouth at the snout
      if (Math.abs(t - 0.79) < 0.012 && v < 0.75) k *= 0.7;
      if (t > 0.965 && Math.abs(v + 0.05) < 0.22) k *= 0.35;
      k *= 0.96 + rnd() * 0.08;
      colA.push(_fc.r * k, _fc.g * k, _fc.b * k);
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const a = i * (M + 1) + j, b = a + M + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(posA, 3));
  body.setAttribute('color', new THREE.Float32BufferAttribute(colA, 3));
  body.setIndex(idx);
  body.computeVertexNormals();
  const skin = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.12 });
  g.add(new THREE.Mesh(body, skin));
  const finCol = _fc.copy(side).lerp(back, 0.35).getHex();
  const fin = new THREE.MeshStandardNodeMaterial({ color: finCol, roughness: 0.55, side: THREE.DoubleSide, transparent: true, opacity: 0.88 });
  const finShape = (pts) => {
    const s = new THREE.Shape();
    s.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      if (p.length === 4) s.quadraticCurveTo(p[0], p[1], p[2], p[3]); else s.lineTo(p[0], p[1]);
    }
    s.closePath();
    return new THREE.ShapeGeometry(s, 8);
  };
  const add = (geo, x, y, z = 0, ry = 0, rz = 0, rx = 0) => {
    const m = new THREE.Mesh(geo, fin);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    g.add(m);
    return m;
  };
  // the tail: forked on the basses, pike and carp, squarer on the sunfish and catfish
  const fork = shape === 'catfish' ? 0.015 : shape === 'panfish' ? 0.03 : 0.07;
  const tl = shape === 'panfish' ? 0.15 : 0.17, th = shape === 'pike' ? deep * 1.5 : deep * 1.05;
  add(finShape([[0, deep * 0.12], [-tl * 0.5, th * 0.6, -tl, th], [-tl + fork, 0, -tl, -th], [-tl * 0.5, -th * 0.6, 0, -deep * 0.12]]), X0 + 0.02, 0);
  const ht = (t) => deep * env(t);
  if (shape === 'pike') {
    // one dorsal set far back, over the anal fin
    add(finShape([[0, 0], [-0.03, deep * 0.9], [-0.13, deep * 0.6], [-0.15, 0]]), X0 + 0.24, ht(0.27) * 0.92);
    add(finShape([[0, 0], [-0.03, -deep * 0.8], [-0.12, -deep * 0.55], [-0.14, 0]]), X0 + 0.22, -ht(0.24) * 0.95);
  } else if (shape === 'catfish' || shape === 'carp') {
    add(finShape([[0, 0], [-0.02, deep * 0.95], [-0.08, deep * 0.55, -0.2, deep * 0.25], [-0.22, 0]]), 0.12, ht(0.58) * 0.9);
    if (shape === 'catfish') {
      add(finShape([[0, 0], [0.01, deep * 0.35, -0.04, deep * 0.3], [-0.06, 0]]), X0 + 0.18, ht(0.2) * 0.85); // the adipose
      // barbels
      const bar = new THREE.MeshStandardNodeMaterial({ color: 0x3a3a3c, roughness: 0.7 });
      for (const zs of [-1, 1]) for (const [len, yy] of [[0.16, 0.02], [0.07, -0.05]]) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.004, len, 5).translate(0, -len / 2, 0), bar);
        b.position.set(X1 - 0.02, yy * deep, zs * wide * 0.4);
        b.rotation.set(zs * 0.6, 0, -1.2);
        g.add(b);
      }
    }
    add(finShape([[0, 0], [-0.02, -deep * 0.7], [-0.1, -deep * 0.45], [-0.12, 0]]), X0 + 0.2, -ht(0.22) * 0.92);
  } else {
    // the spiny dorsal, then the soft one; the anal fin below
    add(finShape([[0, 0], [-0.03, deep * 0.62], [-0.07, deep * 0.5], [-0.11, deep * 0.6], [-0.15, deep * 0.42], [-0.19, deep * 0.3], [-0.21, 0]]), 0.22, ht(0.68) * 0.93);
    add(finShape([[0, 0], [-0.02, deep * 0.55, -0.1, deep * 0.5], [-0.17, deep * 0.25], [-0.18, 0]]), 0.0, ht(0.44) * 0.92);
    add(finShape([[0, 0], [-0.02, -deep * 0.5, -0.08, -deep * 0.45], [-0.14, -deep * 0.15], [-0.15, 0]]), X0 + 0.27, -ht(0.3) * 0.94);
  }
  // pectoral fins behind the gill covers, pelvic fins under them, each side
  for (const zs of [-1, 1]) {
    add(finShape([[0, 0], [-0.04, deep * 0.32, -0.11, deep * 0.12], [-0.1, -deep * 0.06]]), 0.25, -deep * 0.15, zs * wide * 0.82, zs * 0.5, -0.35);
    add(finShape([[0, 0], [-0.03, -deep * 0.35, -0.09, -deep * 0.3], [-0.08, 0]]), shape === 'pike' || shape === 'catfish' || shape === 'carp' ? 0.0 : 0.2, -deep * 0.8, zs * wide * 0.4, zs * 0.25, 0, zs * -0.25);
  }
  // the eyes: gold irises round black pupils, set high and forward
  const eyeR = Math.max(0.018, deep * 0.12) * (shape === 'pike' ? 1.2 : 1);
  const iris = new THREE.MeshStandardNodeMaterial({ color: shape === 'walleye' ? 0xc8c0a0 : 0xc9a640, roughness: 0.2, metalness: 0.3 });
  const pupil = new THREE.MeshStandardNodeMaterial({ color: 0x050505, roughness: 0.05 });
  const te = shape === 'pike' ? 0.9 : 0.88, ex = X0 + (X1 - X0) * te, eh = ht(te);
  for (const zs of [-1, 1]) {
    const ez = zs * wide * env(te) * 0.78;
    const e = new THREE.Mesh(new THREE.SphereGeometry(eyeR, 14, 10), iris);
    e.position.set(ex, eh * 0.32, ez);
    e.scale.set(1, 1, 0.55);
    const pu = new THREE.Mesh(new THREE.SphereGeometry(eyeR * 0.55, 12, 8), pupil);
    pu.position.set(ex + eyeR * 0.05, eh * 0.32, ez + zs * eyeR * 0.42);
    pu.scale.set(1, 1, 0.5);
    g.add(e, pu);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// A spinning reel, hung under the rod at the grip: its foot on the reel seat, the stem down to the gearbox, the
// rotor and bail round a spool of line facing the rod's tip, and the handle on the left with its knob. In its own
// frame: x to the angler's left, y along the rod toward the tip, z down away from the rod (the handle turns about x)
const HOLD = [0.17, 1.2, 0.36]; // the left hand holding a landed fish up, in the angler's own frame
const _rx = new THREE.Vector3(), _ry = new THREE.Vector3(), _rz = new THREE.Vector3(), _rm = new THREE.Matrix4();
const REEL_HANDLE = { pivot: [0.022, -0.012, 0.078], arm: 0.05, knob: 0.02 };
function reelMesh() {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardNodeMaterial({ color: 0x2a2e33, roughness: 0.35, metalness: 0.75 });
  const silver = new THREE.MeshStandardNodeMaterial({ color: 0xb9bec4, roughness: 0.25, metalness: 0.9 });
  const line = new THREE.MeshStandardNodeMaterial({ color: 0xd8e0e2, roughness: 0.6 });
  const rubber = new THREE.MeshStandardNodeMaterial({ color: 0x141414, roughness: 0.8 });
  const put = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  put(new THREE.BoxGeometry(0.011, 0.05, 0.004), metal, 0, 0, 0.012); // the foot on the seat
  put(new THREE.BoxGeometry(0.008, 0.014, 0.05), metal, 0, -0.004, 0.038); // the stem
  put(new THREE.CylinderGeometry(0.025, 0.025, 0.034, 20).rotateZ(Math.PI / 2), metal, 0, -0.012, 0.078); // the gearbox
  put(new THREE.CylinderGeometry(0.026, 0.021, 0.026, 20), metal, 0, 0.017, 0.078); // the rotor
  put(new THREE.CylinderGeometry(0.02, 0.02, 0.022, 20), line, 0, 0.04, 0.078); // line on the spool
  put(new THREE.CylinderGeometry(0.024, 0.022, 0.005, 20), silver, 0, 0.053, 0.078); // the spool's lip
  const bail = put(new THREE.TorusGeometry(0.027, 0.0016, 6, 24, Math.PI), silver, 0, 0.033, 0.078);
  bail.rotation.set(Math.PI / 2, 0, 0.4);
  // the handle: an arm round the pivot, a knob at its end
  const crank = new THREE.Group();
  crank.position.set(...REEL_HANDLE.pivot);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.006, REEL_HANDLE.arm), silver);
  arm.position.set(0.006, 0, -REEL_HANDLE.arm / 2);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, REEL_HANDLE.knob, 12).rotateZ(Math.PI / 2), rubber);
  knob.position.set(0.008 + REEL_HANDLE.knob / 2, 0, -REEL_HANDLE.arm);
  crank.add(arm, knob);
  g.add(crank);
  g.userData.crank = crank;
  return g;
}

export class FishingPlay {
  constructor({ scene, cm, cameraSystem, notice, soundOn, onChange, splash }) {
    this.scene = scene;
    this.cm = cm;
    this.cameraSystem = cameraSystem;
    this.notice = notice;
    this.soundOn = soundOn;
    this.onChange = onChange;
    this.splash = splash;
    this.on = null;
    this.sounds = makeSounds();
    this.fullSpeed = castSpeed(MAX_CAST);
    this.spots = null; // laid out once the river is (spotsHere)
    this.best = load('fishingBest') || {};
    this.build();
  }

  build() {
    const g = this.group = new THREE.Group();
    g.name = 'FishingPlay';
    g.visible = false;
    // the rod: a graphite blank tapering to its tip, a cork grip and a spinning reel hung under it
    const rod = this.rod = new THREE.Group();
    const blank = new THREE.MeshStandardNodeMaterial({ color: 0x1d2a33, roughness: 0.35, metalness: 0.3 });
    const cork = new THREE.MeshStandardNodeMaterial({ color: 0xb89466, roughness: 0.9 });
    const SEG = this.SEG = 6;
    this.rodSegs = [];
    for (let i = 0; i < SEG; i++) {
      const r0 = 0.0075 - 0.0062 * (i / SEG), r1 = 0.0075 - 0.0062 * ((i + 1) / SEG);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, 1, 6).translate(0, 0.5, 0), blank);
      m.castShadow = true;
      rod.add(m);
      this.rodSegs.push(m);
    }
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.012, 0.42, 10).translate(0, 0.05, 0), cork);
    this.grip = new THREE.Group();
    this.grip.add(grip);
    rod.add(this.grip);
    this.reel = reelMesh();
    rod.add(this.reel);
    // the line: from the rod tip to the lure, sagging when it's slack
    this.LN = 28;
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.LN * 3), 3));
    // (how much of it shows at each point: clear mono over the water, all but gone once it's under)
    lg.setAttribute('shown', new THREE.BufferAttribute(new Float32Array(this.LN).fill(1), 1));
    const lineMat = new THREE.LineBasicNodeMaterial({ color: 0xe4eef2, transparent: true, depthWrite: false });
    lineMat.opacityNode = attribute('shown', 'float').mul(0.5);
    this.line = new THREE.Line(lg, lineMat);
    this.line.frustumCulled = false;
    // the lure: a chartreuse grub on a jig head, a spinner's blade, a gob of nightcrawler under a split shot
    this.lure = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8).scale(1, 1, 2.6),
      new THREE.MeshStandardNodeMaterial({ color: 0xb6e01e, roughness: 0.5, emissive: 0x1c2400 }));
    this.lure.castShadow = true;
    // the aim: a ring on the water where the cast would land
    this.mark = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicNodeMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
    // the ripple where the lure went in or a fish broke the surface
    this.parts();
    this.ripples = Array.from({ length: 10 }, () => {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2),
        new THREE.MeshBasicNodeMaterial({ color: 0xdfe9ee, transparent: true, opacity: 0, depthWrite: false }));
      r.visible = false; r.userData.age = 9;
      return r;
    });
    g.add(rod, this.line, this.lure, this.mark, ...this.ripples);
    this.scene.add(g);
    const line = this.words = document.createElement('div');
    line.className = 'golf-line fish-line';
    line.innerHTML = '<div class="golf-words"></div><div class="golf-meter"><i></i></div>';
    document.body.appendChild(line);
    this.box = line;
    this.text = line.firstChild;
    this.meter = line.lastChild.firstChild;
  }

  // the parts added since this was first built, made if they're missing (a change put in while the game runs keeps
  // the fishing built before it)
  parts() {
    if (!this.reel && this.rod) { this.reel = reelMesh(); this.rod.add(this.reel); }
    if (!this.shadow && this.group) {
      // a fish come to the bait, seen as a dark shape just under the surface (one unit long, head toward +x)
      const outline = new THREE.Shape();
      outline.moveTo(0.5, 0);
      outline.quadraticCurveTo(0.36, 0.12, 0, 0.11); outline.quadraticCurveTo(-0.24, 0.08, -0.36, 0.03);
      outline.lineTo(-0.56, 0.11); outline.lineTo(-0.48, 0); outline.lineTo(-0.56, -0.11); outline.lineTo(-0.36, -0.03);
      outline.quadraticCurveTo(-0.24, -0.08, 0, -0.11); outline.quadraticCurveTo(0.36, -0.12, 0.5, 0);
      this.shadow = new THREE.Mesh(new THREE.ShapeGeometry(outline, 6).rotateX(-Math.PI / 2),
        new THREE.MeshBasicNodeMaterial({ color: 0x08110d, transparent: true, opacity: 0, depthWrite: false }));
      this.shadow.renderOrder = 4;
      this.shadow.visible = false;
      this.group.add(this.shadow);
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { o.geometry?.dispose(); });
    this.box.remove();
    this.on = null;
    if (this.cameraSystem.override === this.camHook) this.cameraSystem.override = null;
    const p = this.cm.entities.person;
    if (p.fishing) p.fishing = null;
  }

  get active() { return !!this.on; }

  // The spots on the river as it's drawn: each where it's mapped, or (a park's shore mapped back from the water) at the
  // bank nearest it, a step from the water's edge; a spot past the town's stretch of the river left out
  spotsHere() {
    if (this.spots) return this.spots;
    const out = [];
    for (const s of SPOTS) {
      const w0 = toWorld(s.lat, s.lon);
      let x = w0.x, z = w0.z;
      const w = nearestWater(x, z, 400);
      if (!w) continue;
      const d = Math.hypot(w.x - x, w.z - z);
      // a pier, a dock or a bridge stands over the water as mapped; a shore (or one mapped well back) is walked to
      // the water's edge, or back out of it, and stood a step up the bank
      const over = riverDepth(x, z) >= 0.05;
      if ((s.from === 'shore' && over) || (!over && d > 9)) {
        const ux = (w.x - x) / (d || 1), uz = (w.z - z) / (d || 1);
        if (over) { for (let k = 0; k < 400 && riverDepth(x, z) >= 0.05; k++) { x -= ux * 0.5; z -= uz * 0.5; } }
        else { for (let k = 0; k < 800 && riverDepth(x, z) < 0.05; k++) { x += ux * 0.5; z += uz * 0.5; } }
        x -= ux * 1.2; z -= uz * 1.2;
      }
      // facing the nearest water a lure can reach: the widest stretch of it within a cast, scanned round the spot
      let faceA = Math.atan2(w.z - z, w.x - x), most = 0;
      for (let k = 0; k < 48; k++) {
        const a = k / 48 * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a);
        let n = 0;
        for (let r = 4; r <= 32; r += 2) if (wet(x + cx * r, z + cz * r)) n++;
        if (n > most) { most = n; faceA = a; }
      }
      if (most < 3) continue;
      out.push({ ...s, x, z, water: w, faceA });
    }
    log(`[fishing] ${out.length} of ${SPOTS.length} fishing spots on the river here`);
    return (this.spots = out);
  }

  // where to stand at a spot: a dock's or a pier's end, a bridge's edge over the water (the longest walk out along
  // its deck, round the compass, that ends over water), or where it's mapped on a bank
  deckEnd(s) {
    const at = { x: s.x, z: s.z, face: s.faceA };
    if (s.from !== 'dock' && s.from !== 'pier' && s.from !== 'bridge') return at;
    const gh = (x, z) => this.cm.getGroundHeight(x, z, 'person');
    const onDeck = (x, z) => { const lev = waterLevel(x, z); return lev == null || !wet(x, z) || gh(x, z) > lev + 0.12; };
    if (!onDeck(s.x, s.z)) return at;
    // (no further than a dock runs out, or across a bridge's deck to its rail)
    const reach = s.from === 'bridge' ? 4 : 30;
    let best = null;
    for (let k = 0; k < 32; k++) {
      const a = k / 32 * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a);
      let r = 0;
      while (r < reach + 1 && onDeck(s.x + cx * (r + 0.25), s.z + cz * (r + 0.25))) r += 0.25;
      const ex = s.x + cx * r, ez = s.z + cz * r, lev = waterLevel(ex, ez);
      // it ends at water, standing over water: the deck's end (not the shore, nor the far bank)
      const overWater = lev != null && wet(ex, ez) && riverDepth(ex, ez) > 0.3 && gh(ex, ez) > lev + 0.12;
      if (r <= reach && r > 0.5 && overWater && (!best || r > best.r)) best = { r, a, ex, ez };
    }
    if (!best) return at;
    // a step back from the edge, facing out
    const back = Math.min(0.6, best.r * 0.5);
    return { x: best.ex - Math.cos(best.a) * back, z: best.ez - Math.sin(best.a) * back, face: best.a };
  }

  // the fishing spot the player is at, or -1
  spotNear(x, z) {
    this.spotsHere();
    let best = -1, bd = 14;
    for (let i = 0; i < this.spots.length; i++) {
      const d = Math.hypot(this.spots[i].x - x, this.spots[i].z - z);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  start(i) {
    this.parts();
    const s = this.spotsHere()[i];
    if (!s) return;
    const p = this.cm.entities.person;
    // stood on the bank at the spot, facing the open water nearest it; on a dock, a pier or a bridge, out at its end
    // (or at a bridge's rail), facing out over the water
    if (!s.end) s.end = this.deckEnd(s);
    const sx = s.end.x, sz = s.end.z;
    const face = s.end.face;
    const sy = this.cm.getGroundHeight(sx, sz, 'person');
    this.on = { spot: i, phase: 'ready', aim: face, face, stand: { x: sx, y: sy, z: sz }, bait: s.bait ?? 0, power: 0, t: 0,
      lure: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }, lineOut: 0, rodPitch: 0.6, rodYaw: 0, caught: 0, prevSwing: false, clickT: 0, dragT: 0, drag: 11 };
    p.speed = p.verticalVel = 0;
    p.position.set(sx, sy, sz);
    this.face(face);
    this.group.visible = true;
    this.camHook = this.camHook || ((dt, pos, look) => this.camera(dt, pos, look));
    this.cameraSystem.override = this.camHook;
    const temp = waterTempC(new Date(gameMoment()));
    log(`[fishing] at ${s.name} (${s.from}), water about ${temp.toFixed(1)} °C, ${Object.keys(s.fish).join(', ')}`);
    this.ready();
    this.onChange?.();
  }

  quit(words) {
    if (!this.on) return;
    const p = this.cm.entities.person;
    p.fishing = null;
    if (p.rig) p.rig.placed = false;
    this.on = null;
    if (this.shadow) this.shadow.visible = false;
    this.group.visible = false;
    this.box.classList.remove('show', 'swinging');
    if (this.held) { this.held.removeFromParent(); this.held = null; }
    if (this.cameraSystem.override === this.camHook) { this.cameraSystem.override = null; this.cameraSystem.followEntity = null; }
    if (words) this.notice(words, 3);
    log('[fishing] stopped fishing');
    this.onChange?.();
  }

  // the player turned to face (world angle a), the rod held out ahead
  face(a) {
    const p = this.cm.entities.person;
    p.heading = Math.atan2(Math.cos(a), Math.sin(a));
  }

  ready() {
    const o = this.on;
    o.phase = 'ready';
    o.power = 0; o.t = 0; o.fish = null; o.bite = null; o.nibble = null; o.follow = null; if (this.shadow) this.shadow.visible = false; o.lineOut = 0; o.rodPitch = 0.6; o.rodYaw = 0;
    if (this.held) { this.held.removeFromParent(); this.held = null; }
    this.box.classList.add('show');
    this.box.classList.remove('swinging');
    this.say();
  }

  say(words) {
    const o = this.on;
    if (words != null) { if (this.text.textContent !== words) this.text.textContent = words; return; }
    const bait = BAITS[o.bait];
    if (o.phase === 'ready') this.text.textContent = `${bait.name} · Hold to cast`;
  }

  // what each kind of fish at this spot is doing now: how many live here, how its bait suits it, how warm the water
  // is for it and the hour
  activity(sp, temp, hour, dawn, dusk) {
    const [opt, width, floor = 0.1] = sp.temp;
    let a = floor + (1 - floor) * Math.exp(-(((temp - opt) / width) ** 2));
    // under about 4 °C most fish barely feed; pike, walleye, perch and crappie keep on
    const twilight = Math.min(Math.abs(hour - dawn), Math.abs(hour - dusk)) < 1.2;
    const night = hour < dawn - 0.5 || hour > dusk + 0.5;
    if (twilight) a *= sp.dawn ?? 1.8;
    else if (night) a *= sp.night ?? 0.35;
    else if (temp > 22 && hour > 11 && hour < 16) a *= 0.6; // the middle of a hot day, deep and slow
    return a;
  }

  // how often a fish takes it here, now, each second the bait is in the water (and which: a weighted pick)
  biteOdds(lureSpeed, depthFrac) {
    const o = this.on, s = this.spots[o.spot], now = new Date(gameMoment()); // (the game's hour: a preset's dawn or night too)
    const temp = waterTempC(now);
    const hr = (t) => { const d = new Date(t); const p = d.toLocaleTimeString('en-GB', { timeZone: 'America/Detroit', hour12: false }).split(':').map(Number); return p[0] + p[1] / 60; };
    const { rise, set } = sunTimes(now.getTime());
    const hour = hr(now.getTime()), dawn = hr(rise), dusk = hr(set);
    const bait = BAITS[o.bait];
    const odds = [];
    let total = 0;
    for (const [id, many] of Object.entries(s.fish)) {
      const sp = SPECIES[id];
      if (!sp) continue;
      let r = many * this.activity(sp, temp, hour, dawn, dusk) * (sp.baits[bait.id] ?? 0.3);
      // a bait moving at the pace this fish chases, at the depth it keeps
      if (bait.id !== 'crawler') r *= Math.exp(-(((lureSpeed - sp.chase) / 0.45) ** 2)) * 0.85 + 0.15;
      else r *= lureSpeed < 0.25 ? 1 : 0.4;
      const want = sp.depth === 'bottom' ? 1 : sp.depth === 'mid' ? 0.5 : 0.15;
      r *= 0.4 + 0.6 * (1 - Math.abs(want - depthFrac));
      odds.push([id, r]);
      total += r;
    }
    return { odds, total, temp };
  }

  pickFish(odds, total) {
    let u = random() * total;
    for (const [id, r] of odds) if ((u -= r) <= 0) return id;
    return odds[odds.length - 1][0];
  }

  // a fish of that kind: its length from how big they run here (most near the usual size, a few to a trophy), its
  // weight from the published length-weight relation (W = a·L^b, grams and centimetres) and a little either way for
  // a fat or a thin one
  makeFish(id) {
    const sp = SPECIES[id];
    const sigma = Math.log(sp.trophy / sp.typical) / 2.33;
    const lenIn = Math.max(sp.typical * 0.45, Math.min(sp.trophy * 1.2, sp.typical * Math.exp(sigma * gauss())));
    const cm = lenIn * IN;
    const grams = sp.a * cm ** sp.b * (1 + gauss() * 0.07);
    const kg = grams / 1000;
    return { id, sp, cm, grams, kg, stamina: 1, burst: 0, run: 0, heading: 0, x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0,
      hold: 30, jumping: 0, airT: 0, F: Math.max(1.5, G * kg * sp.pull), vb: sp.burst * (0.75 + 0.25 * Math.min(1, kg / 1.5)) };
  }

  update(dt) {
    const o = this.on;
    if (!o) return;
    const cm = this.cm, p = cm.entities.person, k = cm.keys;
    if (cm.activeMode !== 'person' || p.fallen || p.onBus || p.chute) return this.quit();
    if (Math.hypot(p.position.x - o.stand.x, p.position.z - o.stand.z) > 6) return this.quit();
    p.position.set(o.stand.x, o.stand.y, o.stand.z);
    p.speed = p.verticalVel = 0;
    if (this.sounds.v !== 1) this.sounds = makeSounds();
    const swing = !!k.up, pressed = swing && !o.prevSwing;
    o.prevSwing = swing;
    const turn = (Number(k.left) || 0) - (Number(k.right) || 0);
    const fwd = (Number(k.forward) || 0) - (Number(k.backward) || 0);
    o.t += dt;
    // the words (and the bar over them) kept just above the key hints, wherever those sit (a few times a second)
    if ((this.placeT = (this.placeT || 0) - dt) <= 0) {
      this.placeT = 0.4;
      const hint = document.querySelector('.controls-hint:not(.hints-off)'), r = hint?.getBoundingClientRect();
      const bottom = r && r.height ? `${Math.round(innerHeight - r.top + 8)}px` : '';
      if (this.box.style.bottom !== bottom) this.box.style.bottom = bottom;
    }
    o.crankRate = 0; // m/s of line the reel winds this frame (retrieve, fight): the reel hand turns the handle with it
    const L = o.lure;

    if (o.phase === 'ready' || o.phase === 'load') {
      if (turn) o.aim -= turn * dt * 0.7; // (+z is to the right looking along +x: left turns the aim toward -z)
      // the bait, changed with a push forward or back (once a push)
      if (o.phase === 'ready') {
        if (fwd && !o.fwdHeld) { o.bait = (o.bait + (fwd > 0 ? 1 : BAITS.length - 1)) % BAITS.length; this.say(); }
        o.fwdHeld = !!fwd;
      }
      this.face(o.aim);
      if (o.phase === 'ready' && pressed) { o.phase = 'load'; o.t = 0; }
      if (o.phase === 'load') {
        // the power swells and falls back as it's held: let go at the top for the longest cast
        const u = (o.t / 1.1) % 2;
        o.power = u < 1 ? u : 2 - u;
        o.rodPitch = 0.6 + o.power * 1.6; // back over the shoulder
        this.box.classList.add('swinging');
        this.meter.style.transform = `scaleX(${o.power})`;
        this.meter.style.background = '#fff';
        if (!swing) this.cast();
      }
      this.aimMark();
    } else if (o.phase === 'cast') {
      // through the air: gravity and drag, the line paying off the spool behind it
      o.rodPitch += (0.25 - o.rodPitch) * Math.min(1, dt * 14);
      for (let i = 0; i < 4; i++) {
        const h = dt / 4, s = Math.hypot(L.vx, L.vy, L.vz);
        L.vx -= LURE_K * s * L.vx * h; L.vz -= LURE_K * s * L.vz * h; L.vy -= (G + LURE_K * s * L.vy) * h;
        L.x += L.vx * h; L.y += L.vy * h; L.z += L.vz * h;
      }
      const lev = waterLevel(L.x, L.z), gr = groundHeight(L.x, L.z);
      const top = lev != null && wet(L.x, L.z) ? lev : gr;
      if (L.y <= top) {
        L.y = top;
        o.lineOut = Math.hypot(L.x - o.tip.x, L.y - o.tip.y, L.z - o.tip.z) + 0.5;
        if (top === lev) {
          o.phase = 'retrieve'; o.t = 0; o.sinking = true; o.still = 0;
          if (this.soundOn()) sound.play(this.sounds.plop, { volume: 0.5, pitch: 0.9 + random() * 0.2 });
          this.ripple(L.x, lev, L.z, 1.2);
          this.say(`${BAITS[o.bait].name} · ${Math.round(o.lineOut * 1.0936)} yd out · Hold to reel`);
        } else {
          o.phase = 'retrieve'; o.t = 0; o.onLand = true;
          this.say('On the bank · Reel in');
        }
      }
      this.mark.visible = false;
    } else if (o.phase === 'retrieve' || o.phase === 'bite') {
      this.retrieve(dt, swing, pressed);
    } else if (o.phase === 'fight') {
      // a jump in slow motion: let go (bow to the fish) and it stays on
      this.fight(o.fish?.jumping ? dt * 0.4 : dt, swing);
    } else if (o.phase === 'landed') {
      // the rod up and out to the side, out of the way of the fish held up
      o.rodPitch += (1.15 - o.rodPitch) * Math.min(1, dt * 5);
      o.rodYaw += (0.75 - o.rodYaw) * Math.min(1, dt * 5);
      if ((o.wait -= dt) <= 0 || (pressed && o.t > 0.4)) this.throwBack();
    } else if (o.phase === 'release') {
      this.flyBack(dt);
    } else if (o.phase === 'lost') {
      // the line wound in after a fish got off or the line parted
      this.reelSlack(dt);
    }
    this.draw(dt);
  }

  aimMark() {
    const o = this.on;
    const d = MIN_CAST + (MAX_CAST - MIN_CAST) * (o.phase === 'load' ? o.power : 0.6);
    const x = o.stand.x + Math.cos(o.aim) * d, z = o.stand.z + Math.sin(o.aim) * d;
    const lev = waterLevel(x, z);
    this.mark.visible = true;
    this.mark.position.set(x, (lev != null && wet(x, z) ? lev : groundHeight(x, z)) + 0.03, z);
    this.mark.material.color.set(wet(x, z) ? 0xffffff : 0xe8a07a);
  }

  cast() {
    const o = this.on, L = o.lure;
    const d = MIN_CAST + (MAX_CAST - MIN_CAST) * o.power;
    // the speed for that distance in still air, a few degrees off line either way, and the wind on the way
    const v = castSpeed(d) * (0.96 + random() * 0.08), a = o.aim + (random() - 0.5) * 0.08, th = 0.52 + (random() - 0.5) * 0.1;
    const tip = this.tipNow();
    L.x = tip.x; L.y = tip.y; L.z = tip.z;
    L.vx = Math.cos(a) * Math.cos(th) * v; L.vz = Math.sin(a) * Math.cos(th) * v; L.vy = Math.sin(th) * v;
    o.phase = 'cast'; o.t = 0; o.onLand = false;
    this.box.classList.remove('swinging');
    if (this.soundOn()) sound.play(this.sounds.cast, { volume: 0.35 + 0.3 * o.power, pitch: 0.9 + o.power * 0.25 });
    log(`[fishing] cast ${Math.round(d)} m with the ${BAITS[o.bait].name.toLowerCase()}`);
  }

  // the bait in the water: sinking, drifting in the current, drawn in along the line while swing is held
  retrieve(dt, swing, pressed) {
    const o = this.on, L = o.lure, tip = o.tip, bait = BAITS[o.bait];
    const lev = waterLevel(L.x, L.z);
    const inWater = !o.onLand && lev != null && wet(L.x, L.z);
    const bed = inWater ? riverbedHeight(L.x, L.z) + 0.03 : groundHeight(L.x, L.z);
    let sx = 0, sz = 0;
    const toX = tip.x - L.x, toZ = tip.z - L.z, hd = Math.hypot(toX, toZ) || 1;
    // reeling: the lure drawn toward the rod at the reel's pace, rising as it comes; a short crank works it at a pace
    // fish chase, and the crank held on past half a second winds it fast all the way in
    o.reelHeld = swing ? (o.reelHeld || 0) + dt : 0;
    const crank = REEL + (REEL_FAST - REEL) * Math.min(1, Math.max(0, (o.reelHeld - 0.6) / 0.9));
    const reel = swing && o.phase !== 'bite' ? crank : swing ? REEL * 0.5 : 0;
    o.crankRate = reel;
    if (reel) {
      sx += toX / hd * reel; sz += toZ / hd * reel;
      o.lineOut = Math.max(0, o.lineOut - reel * dt);
      if ((o.clickT -= dt) <= 0 && this.soundOn()) { sound.play(this.sounds.click, { volume: 0.12, pitch: 0.95 + random() * 0.1 }); o.clickT = 0.07; }
    }
    if (inWater) {
      // the current: the Huron's pace by the gauge, slower near the bank and down by the bed
      if (riverFlow(L.x, L.z, flow)) {
        const c = 0.5 * (this.cm.riverScale || 1) * (0.3 + 0.7 * riverDepth(L.x, L.z)) * (L.y - bed < 0.3 ? 0.4 : 1);
        sx += flow.x * c * (bait.id === 'crawler' && L.y - bed < 0.1 ? 0.08 : 1); sz += flow.z * c * (bait.id === 'crawler' && L.y - bed < 0.1 ? 0.08 : 1);
      }
      // sinking at its own rate; reeled, it rises toward the surface as the line lifts it
      L.y += (reel ? Math.min(0.25, reel * 0.3) * (lev - 0.15 - L.y > 0 ? 1 : 0) : -bait.sink) * dt;
      L.y = Math.max(bed, Math.min(lev - 0.05, L.y));
      // a drifting bait is held on the line: it swings round below the rod rather than going off downstream
      const nx = L.x + sx * dt, nz = L.z + sz * dt;
      const dh = Math.hypot(nx - tip.x, nz - tip.z), vert = tip.y - L.y;
      const reach = Math.sqrt(Math.max(0, o.lineOut * o.lineOut - vert * vert));
      if (dh > reach && dh > 0.01) { L.x = tip.x + (nx - tip.x) / dh * reach; L.z = tip.z + (nz - tip.z) / dh * reach; }
      else { L.x = nx; L.z = nz; }
    } else {
      // dragged over the bank
      if (reel) { L.x += sx * dt; L.z += sz * dt; }
      L.y = groundHeight(L.x, L.z) + 0.02;
    }
    const speed = Math.hypot(sx, sz);
    const near = Math.hypot(L.x - o.stand.x, L.z - o.stand.z);
    // in: at your feet, hanging just under the rod's tip (from a pier or a bridge, high over the water), or up the bank
    if (near < 1.8 || Math.hypot(L.x - tip.x, L.z - tip.z) < 1.2 || (!inWater && near < 3)) { this.ready(); return; }
    if (!inWater) { this.say('On the bank · Reel in'); return; }
    // a bite
    if (o.phase === 'retrieve') {
      // how far out it is, counting down as it's reeled (a word just said stays up a moment first)
      if ((o.quiet = Math.max(0, (o.quiet || 0) - dt)) === 0) {
        const yd = Math.round(near * 1.0936);
        this.say(swing ? `Reeling in · ${yd} yd` : `${BAITS[o.bait].name} · ${yd} yd out · Hold to reel`);
      }
      const depth = Math.max(0.3, (lev ?? 0) - bed), frac = Math.min(1, Math.max(0, (lev - L.y) / depth));
      const { odds, total } = this.biteOdds(speed, frac);
      o.still = swing ? 0 : o.still + dt;
      // made fun rather than real (a lot of kids play), but still to be waited for: a take every half a minute or so in
      // cold water, sooner with the right bait at the right pace and depth, and never more often than every eight seconds
      // a fish come to look: a nibble or a few at the bait first (a little ring on the water, a tick, the tip nodding),
      // then mostly it takes it; strike at a nibble and it's off
      const nb = o.nibble;
      if (o.follow) this.follower(dt, L, lev, speed);
      if (nb) {
        if (pressed) { o.nibble = null; this.missed('Too soon! It swam off'); return; }
        if ((nb.next - dt) <= 0 && nb.left > 0 && o.follow) o.follow.nudge = 0.25;
        if ((nb.next -= dt) <= 0) {
          if (nb.left-- > 0) {
            nb.next = 0.5 + random() * 0.7;
            this.ripple(L.x, lev, L.z, 0.3 + random() * 0.15);
            o.nod = 0.12;
            rumble(0, 0.12, 0.05, 0.05);
            if (this.soundOn()) sound.play(this.sounds.click, { volume: 0.14, pitch: 0.75 + random() * 0.15 });
            this.say('Nibble…'); o.quiet = 1;
          } else if (nb.takes) {
            o.nibble = null;
            if (o.follow) o.follow.state = 'take';
            o.bite = { id: nb.id, t: 0, window: 2, wasReeling: swing };
            o.phase = 'bite';
            rumble(0, 0.35, 0.15, 0.12);
            this.say('Tap… tap! Now!');
            if (this.soundOn()) sound.play(this.sounds.click, { volume: 0.3, pitch: 0.6 });
            log(`[fishing] a bite (${SPECIES[nb.id].name})`);
          } else { o.nibble = null; if (o.follow) { o.follow.state = 'leave'; o.follow.t = 0; } this.say('It swam off'); o.quiet = 1.5; }
        }
        return;
      }
      if (o.follow) return; // (on its way to the bait: follower, above)
      if (total > 0 && random() < Math.min(0.12, 0.02 + total * 0.01) * dt) this.comeToLook(this.pickFish(odds, total), L);
      return;
    }
    // a bite: a press within two seconds sets the hook, and reeling through it hooks the fish on its own
    if (o.follow) this.follower(dt, L, lev, speed);
    const b = o.bite;
    b.t += dt;
    o.rodPitch = 0.4 + Math.sin(b.t * 40) * 0.03;
    if ((pressed && b.t > 0.05) || (swing && b.t > 0.6)) { this.hook(b.id); return; }
    if (b.t > b.window) this.missed('It got away');
  }

  // a fish come to look at the bait: from a few metres off, at its own pace, up behind the bait to follow it; then
  // the nibbles (retrieve), and it takes it or turns away. Wound in too fast while it's coming, it loses interest
  comeToLook(id, L) {
    const o = this.on, fish = this.makeFish(id);
    let x = L.x, z = L.z;
    for (let k = 0; k < 12; k++) {
      const a = random() * Math.PI * 2, r = 3.5 + random() * 3;
      if (wet(L.x + Math.cos(a) * r, L.z + Math.sin(a) * r)) { x = L.x + Math.cos(a) * r; z = L.z + Math.sin(a) * r; break; }
    }
    o.follow = { id, fish, x, z, heading: Math.atan2(L.z - z, L.x - x), state: 'come', t: 0, show: 0, nudge: 0,
      takes: random() < 0.8, n: 1 + Math.floor(random() * 3) };
    log(`[fishing] a ${fish.sp.name} comes to look`);
  }

  follower(dt, L, lev, baitSpeed) {
    const o = this.on, w = o.follow, len = w.fish.cm / 100;
    w.t += dt;
    let tx = L.x, tz = L.z, v = 0.55 + w.fish.sp.chase * 0.8;
    const dx = L.x - w.x, dz = L.z - w.z, d = Math.hypot(dx, dz) || 1;
    if (w.state === 'leave') {
      tx = w.x - dx / d * 5; tz = w.z - dz / d * 5; v = 1.4;
      w.show = Math.max(0, w.show - dt / 1.2);
      if (w.show <= 0 && w.t > 0.5) { o.follow = null; this.shadow.visible = false; return; }
    } else {
      // up behind the bait, its nose a hand's width off it (on it, taking it)
      const off = w.state === 'take' ? -len * 0.35 : 0.08 + len * 0.5 - w.nudge * 0.5;
      tx = L.x - dx / d * off; tz = L.z - dz / d * off;
      w.show = Math.min(1, w.show + dt / 0.9);
      if (w.state === 'take') v = 2.5;
      if (w.state === 'come') {
        v += baitSpeed;
        if (baitSpeed > 1.6 && w.t > 0.6) { w.state = 'leave'; w.t = 0; this.say('Too fast! It turned away'); o.quiet = 1.5; }
        else if (Math.hypot(tx - w.x, tz - w.z) < 0.12 + len * 0.2 && !o.nibble) {
          w.state = 'nibble';
          o.nibble = { id: w.id, left: w.n, next: 0.5, takes: w.takes };
        }
      }
    }
    w.nudge = Math.max(0, w.nudge - dt);
    const want = Math.atan2(tz - w.z, tx - w.x), gap = Math.hypot(tx - w.x, tz - w.z);
    let turn = want - w.heading; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (gap > 0.05) w.heading += turn * Math.min(1, dt * 4);
    const step = Math.min(gap, v * dt);
    if (gap > 0.01) {
      const nx = w.x + (tx - w.x) / gap * step, nz = w.z + (tz - w.z) / gap * step;
      if (wet(nx, nz) || w.state !== 'come') { w.x = nx; w.z = nz; }
    }
    // seen: a dark shape just under the surface, its tail working as it swims
    const sh = this.shadow, wl = waterLevel(w.x, w.z) ?? lev;
    sh.visible = w.show > 0.01;
    sh.position.set(w.x, wl + 0.012, w.z);
    sh.rotation.set(0, -w.heading + Math.sin(w.t * (6 + v * 6)) * 0.07, 0);
    sh.scale.set(len * 1.05, 1, len * Math.max(0.6, w.fish.sp.shape === 'panfish' ? 0.8 : w.fish.sp.shape === 'pike' ? 0.55 : 0.7));
    sh.material.opacity = 0.42 * w.show;
  }

  missed(words) {
    const o = this.on;
    o.phase = 'retrieve'; o.bite = null; o.quiet = 1.5;
    if (o.follow) { o.follow.state = 'leave'; o.follow.t = 0; }
    this.say(`${words} · Hold to reel`);
  }

  hook(id) {
    const o = this.on, L = o.lure, f = o.fish = o.follow?.fish && o.follow.id === id ? o.follow.fish : this.makeFish(id);
    o.follow = null; this.shadow.visible = false;
    f.x = L.x; f.z = L.z; f.y = L.y;
    f.heading = Math.atan2(L.z - o.tip.z, L.x - o.tip.x) + (random() - 0.5) * 1.6;
    f.burst = 1; f.run = 1.5 + random() * 3;
    o.phase = 'fight'; o.t = 0; o.bite = null; o.strain = 0; o.wasRunning = true;
    rumble(0, 0.7, 0.5, 0.25);
    this.say('Fish on!');
    this.box.classList.add('swinging');
    log(`[fishing] hooked a ${f.sp.name}: ${inches(f.cm)}, ${lb(f.grams)}`);
  }

  // the fish on the line: it swims against the water's drag with the pull it has (less as it tires); the line between
  // it and the rod tip stretches as mono and the rod's bend do, and pulls back; past the drag's setting the spool slips
  // All on the one button: holding it reels with the rod up and a thumb on the pressure (the drag about 3½ lb); let
  // go and the rod drops and the fish takes line easily (about 1½ lb). Reel while it rests and it comes in; keep
  // reeling while it runs and it pulls line off against the full pressure, the line straining, and kept up for a second
  // and a half the line parts. So: reel when it rests, let it run when it runs. A small fish never pulls that hard
  fight(dt, swing) {
    const o = this.on, f = o.fish, tip = o.tip, sp = f.sp;
    o.drag = swing ? 16 : 7;
    const N = 10, h = dt / N;
    let T = 0, slip = 0;
    const m = f.kg * 1.4; // with the water it carries along
    const c = f.F / (f.vb * f.vb);
    for (let i = 0; i < N; i++) {
      // its swimming: runs and rests
      f.run -= h;
      if (f.run <= 0) {
        f.burst = f.burst > 0.5 ? 0.25 + random() * 0.2 : 1;
        f.run = f.burst > 0.5 ? 1.2 + random() * 4 * f.stamina : 0.8 + random() * 2.5;
        // away from the rod, along the bank, or down with the current
        const away = Math.atan2(f.z - tip.z, f.x - tip.x);
        if (f.burst > 0.5) {
          f.heading = away + (random() - 0.5) * 2.2;
          if (riverFlow(f.x, f.z, flow) && random() < 0.35) f.heading = Math.atan2(flow.z, flow.x);
          // a smallmouth's leap: up out of the water, shaking
          const dd = Math.hypot(f.x - tip.x, f.z - tip.z);
          if (!f.jumping && random() < sp.jump * f.stamina && dd < 30) { f.jumping = 1; f.airT = 0; f.vy = 2.5 + random() * 1.5 * Math.min(1, 1 / Math.max(0.3, f.kg)); this.jumpSplash(f); }
        } else f.heading += (random() - 0.5) * 1.5;
      }
      const thrust = f.F * (0.1 + 0.9 * f.stamina) * f.burst;
      let ax = Math.cos(f.heading) * thrust, az = Math.sin(f.heading) * thrust;
      // the line's pull
      const rx = f.x - tip.x, rz = f.z - tip.z, ry = f.y - tip.y, d = Math.hypot(rx, ry, rz);
      const comp = o.lineOut / LINE_EA + 1 / ROD_K;
      T = Math.max(0, (d - o.lineOut) / comp);
      // the reel: winding while the drag holds; the spool paying out when the pull passes it
      if (swing) { o.lineOut = Math.max(0.5, o.lineOut - REEL_FIGHT * h); o.crankRate = REEL_FIGHT; }
      T = Math.max(0, (d - o.lineOut) / comp);
      if (T > o.drag) {
        const L2 = (d - o.drag / ROD_K) / (1 + o.drag / LINE_EA);
        slip += Math.max(0, L2 - o.lineOut);
        o.lineOut = L2; T = o.drag;
      }
      const ux = rx / (d || 1), uz = rz / (d || 1);
      ax -= ux * T; az -= uz * T;
      const sp2 = Math.hypot(f.vx, f.vz);
      ax -= c * sp2 * f.vx; az -= c * sp2 * f.vz;
      f.vx += ax / m * h; f.vz += az / m * h;
      let nx = f.x + f.vx * h, nz = f.z + f.vz * h;
      // kept in the water: off the bank it turns back out (but drawn in by the line it slides over a shallow bar
      // toward the angler rather than catching on it)
      const nearer = Math.hypot(nx - tip.x, nz - tip.z) < Math.hypot(f.x - tip.x, f.z - tip.z);
      if (!wet(nx, nz) && !(nearer && riverDepth(nx, nz) > 0.02)) {
        f.vx *= -0.3; f.vz *= -0.3; nx = f.x; nz = f.z;
        const w = nearestWater(f.x, f.z, 60);
        if (w) f.heading = Math.atan2(w.z - f.z, w.x - f.x) + (random() - 0.5) * 0.8;
      }
      f.x = nx; f.z = nz;
      // tiring: the harder it pulls against the line, the sooner
      f.stamina = Math.max(0, f.stamina - h * (0.03 + 0.04 * T / (G * Math.max(0.2, f.kg)) * f.burst) * (sp.tire ?? 1));
      f.stamina = Math.min(1, f.stamina + h * 0.004);
    }
    const lev = waterLevel(f.x, f.z) ?? f.y;
    if (f.jumping) {
      f.airT += dt; f.vy -= G * dt; f.y += f.vy * dt;
      if (swing) f.heldAir = (f.heldAir || 0) + dt;
      if (f.y < lev - 0.1 && f.vy < 0) {
        f.jumping = 0; f.y = lev - 0.3; this.jumpSplash(f);
        rumble(0, 0.5, 0.4, 0.15);
        const held = (f.heldAir || 0) > f.airT * 0.5;
        f.heldAir = 0;
        if (held && random() < 0.6) return this.lost('It shook the hook!');
        o.cheer = 1.2;
      }
    } else {
      const bed = riverbedHeight(f.x, f.z);
      const want = Math.max(bed + 0.2, lev - (sp.depth === 'bottom' ? 1.6 : sp.depth === 'mid' ? 0.9 : 0.4) * (0.4 + 0.6 * f.stamina));
      f.y += (want - f.y) * Math.min(1, dt * 1.5);
    }
    o.lure.x = f.x; o.lure.y = f.y; o.lure.z = f.z;
    o.T = T;
    // the drag singing as it gives line
    if (slip > 0.004 && (o.dragT -= dt) <= 0 && this.soundOn()) {
      // the drag singing as it gives line, higher and louder as the line nears its limit
      const near = Math.min(1, T / LINE_BREAK);
      sound.play(this.sounds.drag, { volume: Math.min(0.6, 0.15 + slip / dt * 0.1 + near * 0.2), pitch: 0.75 + near * 0.9 + Math.min(0.3, slip / dt * 0.1) });
      o.dragT = 0.18 - near * 0.08;
    }
    if (swing && slip < 0.002 && (o.clickT -= dt) <= 0 && this.soundOn()) { sound.play(this.sounds.click, { volume: 0.12 }); o.clickT = 0.07; }
    // the rod up and bent toward the fish
    o.rodPitch += (0.95 - o.rodPitch) * Math.min(1, dt * 4);
    const toFish = Math.atan2(f.z - o.stand.z, f.x - o.stand.x);
    let dy = toFish - o.aim; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    o.rodYaw += (Math.max(-0.9, Math.min(0.9, dy)) - o.rodYaw) * Math.min(1, dt * 3);
    const frac = T / LINE_BREAK;
    this.meter.style.transform = `scaleX(${Math.min(1, frac)})`;
    this.meter.style.background = frac > 0.8 ? '#ff5a4a' : frac > 0.55 ? '#ffc24a' : '#7fe08a';
    const dist = Math.hypot(f.x - o.stand.x, f.z - o.stand.z);
    // the strain: reeling while the fish takes line against it
    const straining = swing && slip > 0.002 && f.burst > 0.5;
    o.strain = Math.max(0, (o.strain || 0) + (straining ? dt : -dt));
    const running = f.burst > 0.5;
    if (running && !o.wasRunning) rumble(0, 0.25, 0.35, 0.15);
    o.wasRunning = running;
    if (o.strain > 0.2) {
      this.meter.style.transform = `scaleX(${Math.min(1, 0.6 + o.strain / 1.6 * 0.4)})`;
      this.meter.style.background = (o.t * 6) % 1 < 0.5 ? '#ff5a4a' : '#ffd0c8';
      if ((o.strainT = (o.strainT || 0) - dt) <= 0) { rumble(0, 0.1, 0.4, 0.08); o.strainT = 0.3; }
    }
    o.cheer = Math.max(0, (o.cheer || 0) - dt);
    this.say(f.jumping ? 'Jump! Let go!' : o.cheer > 0 ? 'Still on! Reel it in' : o.strain > 0.2 ? 'Let it run!' : running && f.kg > 0.4 ? 'It\'s running…' : 'Reel it in');
    // felt in the hands: the pull through the controller as it runs, harder the nearer the line is to its limit; its wake
    // on the water when it runs near the top
    if (running && (o.feelT = (o.feelT || 0) - dt) <= 0) { rumble(0, 0.05 + 0.3 * Math.min(1, frac), 0.12 + 0.3 * Math.min(1, frac), 0.12); o.feelT = 0.25; }
    if (running && !f.jumping && lev - f.y < 0.9 && (o.wakeT = (o.wakeT || 0) - dt) <= 0) { this.ripple(f.x, lev, f.z, 0.35 + Math.min(0.6, f.kg * 0.15)); o.wakeT = 0.22; }
    // how it ends: the fish comes to hand, or the line parts held too long against a run, or (rarely) it jumps free
    if (o.strain > 1.6) return this.lost('Snap! The line broke');
    if (T > LINE_BREAK) return this.lost('The line broke');
    if (T > f.hold) return this.lost('The hook pulled out');
    // brought to hand: tired (or small) and at the angler's feet, or at the water's edge nearest them (a bank too
    // shallow to swim closer: it's lifted out or netted there)
    const ex = f.x + (o.stand.x - f.x) / (dist || 1) * 1.2, ez = f.z + (o.stand.z - f.z) / (dist || 1) * 1.2;
    if ((dist < 2.6 || (dist < 9 && !wet(ex, ez))) && (f.stamina < 0.5 || f.kg < 0.5)) return this.landed();
  }

  lost(words) {
    const o = this.on;
    log(`[fishing] lost the ${o.fish.sp.name} (${words})`);
    rumble(0, 0.2, 0.6, 0.15);
    this.notice(words, 2.5);
    o.fish = null;
    o.phase = 'lost'; o.t = 0;
    this.box.classList.remove('swinging');
    this.say('');
  }

  reelSlack(dt) {
    const o = this.on, L = o.lure;
    // a broken line: nothing comes back; a fish off: the lure wound in
    o.rodPitch += (0.6 - o.rodPitch) * Math.min(1, dt * 3);
    o.rodYaw *= 1 - Math.min(1, dt * 3);
    if (o.t > 1.4) this.ready();
    L.y = Math.max(L.y, (waterLevel(L.x, L.z) ?? L.y) - 0.1);
  }

  landed() {
    const o = this.on, f = o.fish, sp = f.sp;
    o.phase = 'landed'; o.t = 0; o.wait = 12;
    o.caught++;
    const inch = f.cm / IN;
    const best = this.best[sp.id];
    const pb = !best || f.grams > best.g;
    if (pb) { this.best[sp.id] = { g: Math.round(f.grams), in: Math.round(inch * 4) / 4, at: this.spots[o.spot].name, when: Date.now() }; save('fishingBest', this.best); }
    // the catch in the words under the view, kept clear of the fish held up in the middle; every one goes back
    this.text.textContent = `${sp.name} · ${inches(f.cm)} · ${lb(f.grams)}${pb && best ? ' · Your biggest' : ''} · Tap to throw it back`;
    this.box.classList.remove('swinging');
    if (this.soundOn()) sound.play(this.sounds.splash, { volume: 0.3 });
    // held up for the picture, in front of the angler
    if (this.held) this.held.removeFromParent();
    this.held = fishMesh(sp);
    this.held.scale.setScalar(f.cm / 100);
    this.group.add(this.held);
    log(`[fishing] landed a ${sp.name} at ${this.spots[o.spot].name}: ${inches(f.cm)}, ${lb(f.grams)}`);
    o.fish = null;
  }

  // the fish tossed back: from the hands in a short arc out over the water, a splash, and it's gone
  throwBack() {
    const o = this.on, h = this.held;
    if (!h) return this.ready();
    // into the nearest water out ahead (a pier's end, a bank's edge), three or four metres off
    let d = 3.5;
    for (let r = 2.5; r <= 8; r += 0.5) if (wet(o.stand.x + Math.cos(o.aim) * r, o.stand.z + Math.sin(o.aim) * r)) { d = Math.max(r, 3); break; }
    const x = o.stand.x + Math.cos(o.aim) * d, z = o.stand.z + Math.sin(o.aim) * d;
    o.toss = { from: h.position.clone(), x, z, y: waterLevel(x, z) ?? groundHeight(x, z), dur: 0.75, splashed: false };
    o.phase = 'release'; o.t = 0;
    this.say('Back it goes!');
    if (this.soundOn()) sound.play(this.sounds.drag, { volume: 0.15, pitch: 1.6 });
  }

  flyBack(dt) {
    const o = this.on, w = o.toss, h = this.held;
    const u = Math.min(1, o.t / w.dur);
    if (h) {
      h.position.set(w.from.x + (w.x - w.from.x) * u, w.from.y + (w.y - w.from.y) * u + Math.sin(u * Math.PI) * 1.1, w.from.z + (w.z - w.from.z) * u);
      h.rotation.set(0, Math.atan2(-(w.z - w.from.z), w.x - w.from.x), -u * Math.PI * 1.5 + Math.sin(o.t * 30) * 0.15);
      h.updateMatrixWorld(true);
    }
    if (u >= 1 && !w.splashed) {
      w.splashed = true;
      if (h) { h.removeFromParent(); this.held = null; }
      this.splash?.spray(w.x, w.y, w.z, Math.cos(o.aim), Math.sin(o.aim), 0.18);
      this.ripple(w.x, w.y, w.z, 1.5);
      rumble(0, 0.15, 0.3, 0.1);
      if (this.soundOn()) sound.play(this.sounds.splash, { volume: 0.45, pitch: 1.1 });
    }
    if (o.t > w.dur + 0.9) this.ready();
  }

  jumpSplash(f) {
    const lev = waterLevel(f.x, f.z);
    if (lev == null) return;
    this.splash?.spray(f.x, lev, f.z, f.vx, f.vz, Math.min(0.35, 0.08 + f.kg * 0.08));
    this.ripple(f.x, lev, f.z, 1 + f.kg * 0.5);
    if (this.soundOn()) sound.play(this.sounds.splash, { volume: Math.min(0.6, 0.25 + f.kg * 0.1), pitch: 1.2 - Math.min(0.5, f.kg * 0.1) });
  }

  ripple(x, y, z, size) {
    const r = this.ripples.reduce((a, b) => (b.userData.age > a.userData.age ? b : a));
    r.userData.age = 0; r.userData.size = size;
    r.position.set(x, y + 0.02, z);
    r.visible = true;
  }

  // the rod tip in the world, from the hands and the way the rod points
  tipNow() {
    const o = this.on, p = this.cm.entities.person;
    const h = p.heading, sn = Math.sin(h), cs = Math.cos(h);
    const showing = o.phase === 'landed' || o.phase === 'release';
    const hand = showing ? [-0.21, 1.0, 0.22] : [-0.12, 1.08, 0.32];
    const pitch = o.rodPitch - (o.nod > 0 ? Math.sin(o.nod / 0.12 * Math.PI) * 0.05 : 0), yaw = o.rodYaw * 0.8;
    const dir = [Math.sin(-yaw) * Math.cos(pitch) * 0, Math.sin(pitch), Math.cos(pitch)];
    // turned toward the fish by yaw (about the player's up)
    const dx = Math.cos(pitch) * Math.sin(yaw), dz = Math.cos(pitch) * Math.cos(yaw);
    dir[0] = -dx; dir[2] = dz;
    const bend = Math.min(0.85, (o.T || 0) / 20) * (o.phase === 'fight' ? 1 : 0); // bowed well over by a fish pulling hard
    const wx = (l) => p.position.x + l[0] * cs + l[2] * sn, wz = (l) => p.position.z - l[0] * sn + l[2] * cs;
    const tipL = [hand[0] + dir[0] * ROD, hand[1] + dir[1] * ROD - bend * ROD * 0.35, hand[2] + dir[2] * ROD];
    const tip = { x: wx(tipL), y: p.position.y + tipL[1], z: wz(tipL) };
    return { ...tip, hand: { x: wx(hand), y: p.position.y + hand[1], z: wz(hand) }, handL: hand, dir, bend, sn, cs };
  }

  draw(dt) {
    const o = this.on, p = this.cm.entities.person, L = o.lure;
    if (o.nod > 0) o.nod = Math.max(0, o.nod - dt); // (once a frame, by the time gone)
    const t = o.tip = this.tipNow();
    // the angler's pose: both hands on the rod's grip, the reel hand a little below
    const pose = p.fishing || (p.fishing = { pose: { hip: [0, 0.95, 0], shoulder: [0, 1.45, 0.04], hand: [0, 1.0, 0.3], foot: [0.2, 0.07, 0], standing: true, hands: [[0, 0, 0], [0, 0, 0]] } });
    const hd = t.handL;
    const hands = pose.pose.hands;
    hands[0][0] = hd[0]; hands[0][1] = hd[1] + 0.01; hands[0][2] = hd[2];
    // the reel under the grip, in the angler's own frame: to their left, along the rod, down from it
    const dr = t.dir, sl = Math.hypot(dr[0], dr[2]) || 1;
    const sx = dr[2] / sl, sz = -dr[0] / sl;
    const dnx = -sz * dr[1], dny = sz * dr[0] - sx * dr[2], dnz = sx * dr[1];
    const inReel = (a, b, c) => [hd[0] + sx * a + dr[0] * b + dnx * c, hd[1] + dr[1] * b + dny * c, hd[2] + sz * a + dr[2] * b + dnz * c];
    // its handle turning as it winds, about 0.7 m of line a turn (a few turns a second at most), over the top toward
    // the tip as a spinning reel's does; the left hand on the knob
    if (o.crankRate > 0) o.crankA = (o.crankA || 0) + dt * Math.min(3.2, o.crankRate / 0.7) * Math.PI * 2;
    const c = o.crankA || 0, H = REEL_HANDLE;
    this.reel.userData.crank.rotation.x = c;
    const knob = inReel(H.pivot[0] + 0.012 + H.knob * 0.5, H.pivot[1] + H.arm * Math.sin(c), H.pivot[2] - H.arm * Math.cos(c));
    hands[1][0] = knob[0]; hands[1][1] = knob[1]; hands[1][2] = knob[2];
    // a fish landed: held up in the left hand
    if (o.phase === 'landed' || o.phase === 'release') { hands[1][0] = HOLD[0]; hands[1][1] = HOLD[1]; hands[1][2] = HOLD[2]; }
    // the toss: both hands swung up and out with the fish
    if (o.phase === 'release') {
      const k = Math.sin(Math.min(1, o.t / 0.5) * Math.PI);
      for (const hand of hands) { hand[1] += k * 0.35; hand[2] += k * 0.25; }
    }
    // the reel set on the rod in the world
    const toW = (v0, v1, v2, out) => out.set(v0 * t.cs + v2 * t.sn, v1, -v0 * t.sn + v2 * t.cs);
    toW(sx, 0, sz, _rx); toW(dr[0], dr[1], dr[2], _ry).normalize(); toW(dnx, dny, dnz, _rz).normalize();
    this.reel.position.set(t.hand.x, t.hand.y, t.hand.z);
    this.reel.quaternion.setFromRotationMatrix(_rm.makeBasis(_rx, _ry, _rz));
    // the rod's segments, curving down toward the tip as it bends
    const segL = ROD / this.SEG;
    let x = t.hand.x, y = t.hand.y, z = t.hand.z;
    const wdx = t.dir[0] * t.cs + t.dir[2] * t.sn, wdz = -t.dir[0] * t.sn + t.dir[2] * t.cs;
    this.grip.position.set(x, y, z);
    _v.set(wdx, t.dir[1], wdz).normalize();
    _q.setFromUnitVectors(_up, _v);
    this.grip.quaternion.copy(_q);
    for (let i = 0; i < this.SEG; i++) {
      const u = (i + 0.5) / this.SEG;
      const pitch = Math.asin(Math.max(-1, Math.min(1, t.dir[1]))) - t.bend * u * u * 1.4;
      const hz = Math.hypot(wdx, wdz) || 1;
      _v.set(wdx / hz * Math.cos(pitch), Math.sin(pitch), wdz / hz * Math.cos(pitch));
      const seg = this.rodSegs[i];
      seg.position.set(x, y, z);
      _q.setFromUnitVectors(_up, _v);
      seg.quaternion.copy(_q);
      seg.scale.set(1, segL, 1);
      x += _v.x * segL; y += _v.y * segL; z += _v.z * segL;
    }
    o.tip.x = x; o.tip.y = y; o.tip.z = z;
    // the line from the tip to the lure: straight when it's tight, sagging with the slack
    const pos = this.line.geometry.attributes.position, n = this.LN;
    const showLine = o.phase !== 'ready' && o.phase !== 'load' && o.phase !== 'landed' && o.phase !== 'release' && !(o.phase === 'lost' && o.t > 0.2);
    this.line.visible = showLine;
    if (o.phase === 'ready' || o.phase === 'load' || o.phase === 'landed' || o.phase === 'release') { L.x = x; L.y = y - 0.35; L.z = z; }
    if (showLine) {
      const d = Math.hypot(L.x - x, L.y - y, L.z - z);
      const slack = o.phase === 'cast' ? 0 : Math.max(0, o.lineOut - d);
      const sag = o.phase === 'fight' ? Math.max(0, 0.6 - (o.T || 0) * 0.1) * Math.min(1, d / 10) : Math.min(d * 0.3, 0.15 + Math.sqrt(slack * d) * 0.5);
      // from the tip it hangs in the air, sagging with its slack, down to where it meets the water; from there it runs
      // straight under the surface to the lure, and fades from sight as it goes down
      const shown = this.line.geometry.attributes.shown;
      let entry = -1, ex = 0, ey = 0, ez = 0;
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1);
        let px = x + (L.x - x) * u, pz = z + (L.z - z) * u;
        let py = y + (L.y - y) * u - sag * 4 * u * (1 - u);
        const lev = waterLevel(px, pz);
        if (entry < 0 && i > 0 && lev != null && py < lev && wet(px, pz)) { entry = i; ex = px; ey = lev; ez = pz; }
        let a = 1;
        if (entry >= 0) {
          const v = (i - entry) / Math.max(1, n - 1 - entry);
          px = ex + (L.x - ex) * v; pz = ez + (L.z - ez) * v; py = ey + (L.y - ey) * v;
          a = 0.25 * Math.max(0, 1 - (ey - py) / 0.25);
        }
        pos.setXYZ(i, px, py, pz);
        shown.setX(i, a);
      }
      pos.needsUpdate = true;
      shown.needsUpdate = true;
    }
    this.lure.visible = o.phase !== 'landed' && o.phase !== 'release' && !(o.phase === 'lost' && o.t > 0.2) && !(o.phase === 'fight');
    this.lure.position.set(L.x, L.y, L.z);
    this.lure.material.color.set(BAITS[o.bait].color);
    // the fish: seen when it jumps or comes in close and shallow, held up once it's landed
    if (o.phase === 'fight') {
      const f = o.fish;
      if (!this.fishSeen || this.fishSeen.userData.id !== f.id) {
        this.fishSeen?.removeFromParent();
        this.fishSeen = fishMesh(f.sp); this.fishSeen.userData.id = f.id;
        this.group.add(this.fishSeen);
      }
      const near = Math.hypot(f.x - o.stand.x, f.z - o.stand.z);
      const lev = waterLevel(f.x, f.z) ?? f.y;
      this.fishSeen.visible = f.jumping || near < 6 || lev - f.y < 0.45;
      this.fishSeen.scale.setScalar(f.cm / 100);
      this.fishSeen.position.set(f.x, f.y, f.z);
      const sp = Math.hypot(f.vx, f.vz);
      this.fishSeen.rotation.set(0, sp > 0.05 ? -Math.atan2(f.vz, f.vx) : -f.heading, // (still, it keeps facing its way)
        f.jumping ? Math.atan2(f.vy, Math.max(0.5, sp)) * 0.6 + Math.sin(f.airT * 30) * 0.2 : Math.sin(o.t * 14) * 0.08);
      this.fishSeen.updateMatrixWorld(true);
    } else if (this.fishSeen) this.fishSeen.visible = false;
    if (this.held && o.phase === 'landed') {
      const h = p.heading, sn = Math.sin(h), cs = Math.cos(h);
      // gripped near the tail, its head out to the angler's right, side on to the camera in front
      const len = this.held.scale.x;
      const lx = HOLD[0] - len * 0.38, ly = HOLD[1], lz = HOLD[2] + 0.02;
      this.held.position.set(p.position.x + lx * cs + lz * sn, p.position.y + ly, p.position.z - lx * sn + lz * cs);
      this.held.rotation.set(0, h + Math.PI, Math.sin(o.t * 3) * 0.1);
      this.held.updateMatrixWorld(true);
    }
    for (const r of this.ripples) {
      if (!r.visible) continue;
      r.userData.age += dt;
      const a = r.userData.age;
      if (a > 2.2) { r.visible = false; continue; }
      r.scale.setScalar(0.2 + a * 0.9 * r.userData.size);
      r.material.opacity = 0.5 * (1 - a / 2.2);
      r.updateMatrixWorld(true);
    }
    this.mark.updateMatrixWorld(true);
    this.lure.updateMatrixWorld(true);
    this.rod.updateMatrixWorld(true);
  }

  // over the angler's shoulder, looking out to the lure or the fish
  camera(dt, pos, look) {
    const o = this.on;
    if (!o) return false;
    const s = o.stand;
    const tx = o.phase === 'fight' && o.fish ? o.fish.x : o.phase === 'retrieve' || o.phase === 'bite' || o.phase === 'cast' ? o.lure.x : s.x + Math.cos(o.aim) * 14;
    const tz = o.phase === 'fight' && o.fish ? o.fish.z : o.phase === 'retrieve' || o.phase === 'bite' || o.phase === 'cast' ? o.lure.z : s.z + Math.sin(o.aim) * 14;
    const a = Math.atan2(tz - s.z, tx - s.x), d = Math.min(40, Math.hypot(tx - s.x, tz - s.z));
    if (o.phase === 'release' && o.toss) {
      // from beside and behind, to watch it go back in
      const fx = Math.cos(o.aim), fz = Math.sin(o.aim);
      pos.set(s.x - fx * 2.6 - fz * 2.2, s.y + 2.0, s.z - fz * 2.6 + fx * 2.2);
      look.set((s.x + o.toss.x) / 2, o.toss.y + 0.6, (s.z + o.toss.z) / 2);
      return 4;
    }
    if (o.phase === 'landed') {
      // round in front to see the fish held up
      // nearer for a small one, so a panfish isn't lost in the picture
      const fx = Math.cos(o.aim), fz = Math.sin(o.aim), len = this.held?.scale.x || 0.3, back = Math.min(2.4, 1.3 + len * 2.5);
      const at = this.held?.position;
      pos.set(s.x + fx * back - fz * 0.35, s.y + 1.4, s.z + fz * back + fx * 0.35);
      if (at) look.set(at.x * 0.7 + s.x * 0.3, at.y - 0.05, at.z * 0.7 + s.z * 0.3); else look.set(s.x + fx * 0.4, s.y + 1.15, s.z + fz * 0.4);
      return 3;
    }
    const back = 3.6 + d * 0.06, cx = Math.cos(a), cz = Math.sin(a);
    pos.set(s.x - cx * back + cz * 0.9, s.y + 2.3 + d * 0.04, s.z - cz * back - cx * 0.9);
    look.set(s.x + cx * Math.max(6, d * 0.7), (waterLevel(tx, tz) ?? s.y) + 0.2, s.z + cz * Math.max(6, d * 0.7));
    // dragged (or the right stick): round the angler, higher or lower, nearer or further, as the walking camera does,
    // easing back behind them a few seconds after it's let go (cameras.js)
    const cs = this.cameraSystem;
    if (!cs.isDragging && (cs.userOrbitTimer = Math.max(0, (cs.userOrbitTimer || 0) - dt)) === 0) {
      cs.orbitYawOffset -= Math.round(cs.orbitYawOffset / (Math.PI * 2)) * Math.PI * 2;
      const k = 1 - Math.exp(-dt * 2.2);
      cs.orbitYawOffset += (0 - cs.orbitYawOffset) * k;
      cs.orbitPitchOffset += (0 - (cs.orbitPitchOffset || 0)) * k;
    }
    const yaw = cs.orbitYawOffset || 0, zoom = cs.zoomMultiplier || 1, cy = Math.cos(yaw), sy = Math.sin(yaw);
    const ox = (pos.x - s.x) * zoom, oz = (pos.z - s.z) * zoom, r = Math.hypot(ox, oz);
    pos.set(s.x + ox * cy - oz * sy, pos.y + ((cs.orbitPitchOffset || 0) * r + (zoom - 1) * 1.5), s.z + ox * sy + oz * cy);
    if (yaw || cs.orbitPitchOffset) look.lerp((this._angler ??= new THREE.Vector3()).set(s.x, s.y + 1.2, s.z), Math.min(1, Math.abs(yaw) / 1.2));
    return cs.isDragging ? 8 : 2.5;
  }

  snapshot() { return this.on ? { spot: this.on.spot, aim: this.on.aim, bait: this.on.bait } : null; }
  restore(s) {
    if (!s || !this.spotsHere()[s.spot]) return;
    this.start(s.spot);
    if (Number.isFinite(s.aim)) this.on.aim = s.aim;
    if (Number.isFinite(s.bait)) this.on.bait = s.bait % BAITS.length;
    this.ready();
  }
}

hot(import.meta).accept();
