// Lamp: leaves coming down in the fall. While the street trees drop their leaves (trees.js `leavesFalling`, by the
// season) a few hundred leaves come down round the camera, as many as the leaf-dropping crowns over it (trees.js
// `litterAt`) and the day's share falling call for: none downtown away from trees, none up in the helicopter, none in
// winter, spring or summer. One draw, every leaf placed, turned and moved in the shader in a box that follows the
// camera (as weather.js's rain); none on the phone and Xbox tier.
//
// Each leaf is one of the town's kinds, cut out in the shader with its stem: a five-lobed maple, a round-lobed oak, or
// a toothed oval (elm, linden, locust, plane, cherry), 6 to 18 cm long and cupped or curled as a drying leaf is. Their
// colors are a fallen leaf's, muted: rust and dull red maples, russet and tan oaks, dull gold and khaki ovals, each
// browning at its edges with a paler midrib and veins; shaded by how it faces the sun, glowing a little when the sun's
// behind it. Most fall as leaves do, gliding side to side along a slow-turning line, tipping up at each end of the
// swing and dropping fastest through the middle of it; a third tumble end over end and slide off to one side. They
// come down at under a metre a second, slower than snow, and the wind carries them, in gusts.
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, uniform, instanceIndex, positionLocal, positionWorld, cameraPosition, uv, sin, cos, abs, pow, max, min, clamp, floor, fract, mix, step, smoothstep, length, normalize, dot, atan, varying } from 'three/tsl';
import { cityUniforms } from './tsl-materials.js';
import { litterAt, leavesFalling } from './trees.js';
import { groundHeight } from './terrain.js';
import { TIER } from './device-tier.js';

const BOX = 36; // m, round the camera
const MAX_LEAVES = TIER.name === 'phone' ? 0 : 900;
const hash = (n) => fract(sin(n.mul(12.9898)).mul(43758.5453));
const TAU = Math.PI * 2;

// a fallen leaf's colors (sRGB), four to a kind
const lin = (r, g, b) => { const c = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace); return vec3(c.r, c.g, c.b); };
const MAPLE = [lin(160, 62, 32), lin(178, 98, 40), lin(128, 42, 30), lin(184, 132, 52)]; // rust, dull orange, dull red, muted gold
const OAK = [lin(124, 74, 40), lin(146, 96, 52), lin(98, 60, 34), lin(118, 88, 50)]; // russet, tan, dark brown, khaki brown
const OVAL = [lin(176, 140, 58), lin(158, 118, 52), lin(146, 128, 66), lin(132, 98, 52)]; // dull gold, ochre, khaki, brown gold
const DRY = lin(96, 66, 42); // gone brown at the edges

const pick4 = (c, a, b) => mix(mix(c[0], c[1], a), mix(c[2], c[3], a), b);
// turns: about a leaf's long axis (z), across it (x), and about the vertical (y)
const rotZ = (v, a) => vec3(v.x.mul(cos(a)).sub(v.y.mul(sin(a))), v.x.mul(sin(a)).add(v.y.mul(cos(a))), v.z);
const rotX = (v, a) => vec3(v.x, v.y.mul(cos(a)).sub(v.z.mul(sin(a))), v.y.mul(sin(a)).add(v.z.mul(cos(a))));
const rotY = (v, a) => vec3(v.x.mul(cos(a)).add(v.z.mul(sin(a))), v.y, v.z.mul(cos(a)).sub(v.x.mul(sin(a))));

function createFallingLeaves() {
  const uCam = uniform(new THREE.Vector3());
  const uTime = uniform(0);
  const uWind = uniform(new THREE.Vector2());
  const uBox = uniform(BOX);

  // a few rows across and along, so a leaf can cup and curl
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1, 3, 4));
  geometry.instanceCount = 0;
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const i = float(instanceIndex);

  // which kind: 0 maple, 1 oak, 2 oval
  const kindPick = hash(i.add(23.7));
  const isOak = step(0.42, kindPick).mul(step(kindPick, 0.7));
  const isOval = step(0.7, kindPick);
  const isMaple = float(1).sub(isOak).sub(isOval);
  // its width over its length (stem included), and its length: maple 9-15 cm across, oak 12-18 cm, oval 6-11 cm
  const aspect = isMaple.mul(0.95).add(isOak.mul(0.62)).add(isOval.mul(0.6));
  const sizeR = hash(i.add(13.1));
  const len = isMaple.mul(mix(0.12, 0.18, sizeR)).add(isOak.mul(mix(0.14, 0.2, sizeR))).add(isOval.mul(mix(0.08, 0.13, sizeR)));
  const curl = hash(i.add(31.3)).mul(0.5).add(0.05); // flat to well curled

  // where it is and how it's turned at time t
  const t = uTime;
  const phase = hash(i.add(11.9)).mul(TAU);
  const tumbler = step(0.67, hash(i.add(19.3)));
  const w = hash(i.add(2.2)).mul(1.6).add(2.4); // the swing, rad/s: one each way in 2.5 to 4 s
  const fall = mix(mix(0.55, 0.85, hash(i.add(5.3))), mix(0.8, 1.1, hash(i.add(5.3))), tumbler); // m/s
  const heading = hash(i.add(7.7)).mul(TAU).add(sin(t.mul(0.21).add(phase)).mul(0.6));
  const swingAmp = hash(i.add(29.1)).mul(0.35).add(0.25).mul(float(1).sub(tumbler.mul(0.7)));
  const s = sin(t.mul(w).add(phase));
  // gliding to and fro: tipped up at the ends of each swing, slower down there and fastest through the middle
  const pitch = mix(s.mul(0.75).add(sin(t.mul(w.mul(2.3)).add(phase.mul(3.0))).mul(0.12)),
    sin(t.mul(0.9).add(phase)).mul(0.35), tumbler);
  const roll = mix(sin(t.mul(w.mul(0.5)).add(phase.mul(2.0))).mul(0.3),
    t.mul(hash(i.add(37.1)).mul(5.0).add(4.0)).add(phase), tumbler); // a tumbler turns over and over
  const yaw = heading.add(t.mul(hash(i.add(41.3)).sub(0.5).mul(0.8)));
  const dropped = fall.mul(t).add(fall.mul(0.3).div(w).mul(sin(t.mul(w.mul(2.0)).add(phase.mul(2.0)))).mul(float(1).sub(tumbler)));
  const swingDir = vec3(sin(heading), 0, cos(heading));
  const slideDir = vec3(cos(heading), 0, sin(heading).negate()); // a tumbler slides off sideways
  const swing = swingDir.mul(swingAmp.mul(s)).add(slideDir.mul(tumbler.mul(0.3).mul(t)));
  // carried by the wind, in gusts (each part of the box its own)
  const base = vec3(hash(i), hash(i.add(17.31)), hash(i.add(41.77))).mul(uBox);
  const gustPhase = base.x.mul(0.13).add(base.z.mul(0.09));
  const carried = t.sub(cos(t.mul(0.55).add(gustPhase)).mul(0.6));
  const drift = vec3(uWind.x.mul(carried), dropped.negate(), uWind.y.mul(carried)).add(swing);
  const p = base.add(drift).sub(uCam);
  const rel = p.sub(floor(p.div(uBox)).mul(uBox)).sub(uBox.mul(0.5));
  // none right in front of the lens
  const near = smoothstep(0.35, 0.7, length(rel));

  // the leaf flat (x across, z along it, y up), cupped across and bent along, then turned
  const lx = positionLocal.x, lz = positionLocal.y;
  const cup = curl.mul(lx.mul(lx).mul(1.6).add(lz.mul(lz).mul(0.5)));
  const orient = (v) => rotY(rotX(rotZ(v, roll), pitch), yaw);
  material.positionNode = Fn(() => {
    const local = vec3(lx.mul(aspect), cup, lz).mul(len).mul(near);
    return uCam.add(rel).add(orient(local));
  })();
  const normal = varying(orient(normalize(vec3(curl.mul(lx).mul(-3.2).mul(aspect.reciprocal()), 1, curl.mul(lz).negate()))));

  // its outline, in units of its length: x across, y from the stem's end (-0.5) to the tip (0.5)
  const q = vec2(uv().x.sub(0.5).mul(aspect), uv().y.sub(0.5));
  // maple: five pointed lobes round a point low on the blade, the top one longest, the bottom two small, toothed
  const c = q.sub(vec2(0, -0.1));
  const ang = atan(c.x, c.y); // 0 up the leaf
  const lobe = abs(fract(ang.mul(5 / TAU).add(0.5)).sub(0.5)).mul(2); // 0 at a lobe's tip, 1 between
  const teeth = abs(fract(ang.mul(28 / TAU)).sub(0.5)).mul(0.035);
  const mapleR = float(0.43).mul(float(1).sub(pow(lobe, 0.75).mul(0.62))).mul(cos(ang).mul(0.32).add(0.68)).sub(teeth);
  const mapleIn = step(length(c), mapleR);
  const mapleEdge = length(c).div(max(mapleR, 0.001));
  // oak: an obovate blade with rounded lobes and deep sinuses
  const ot = clamp(q.y.add(0.4).div(0.88), 0, 1);
  const oakE = pow(sin(pow(ot, 0.75).mul(Math.PI)), 0.8).mul(0.3).mul(abs(sin(ot.mul(Math.PI * 4.5))).mul(0.5).add(0.5));
  const oakIn = step(abs(q.x), oakE).mul(step(-0.4, q.y));
  // oval: a pointed oval with a fine saw edge
  const vt = clamp(q.y.add(0.38).div(0.86), 0, 1);
  const ovalE = sin(pow(vt, 0.7).mul(Math.PI)).mul(0.29).mul(float(1).sub(fract(vt.mul(16)).mul(0.08)));
  const ovalIn = step(abs(q.x), ovalE).mul(step(-0.38, q.y));
  const sideE = max(isOak.mul(oakE).add(isOval.mul(ovalE)), 0.001);
  const edge = mix(abs(q.x).div(sideE), mapleEdge, isMaple); // 0 at the middle, 1 at the edge
  const blade = isMaple.mul(mapleIn).add(isOak.mul(oakIn)).add(isOval.mul(ovalIn));
  const stemTop = isMaple.mul(-0.1).add(isOak.mul(-0.4)).add(isOval.mul(-0.38)).add(0.02);
  const stem = step(abs(q.x), 0.011).mul(step(q.y, stemTop));
  material.alphaTestNode = float(0.5);
  material.opacityNode = max(blade, stem);

  // its color: its kind's, browned toward the edges, a paler midrib and veins, now and then a dark spot
  const a = hash(i.add(3.1)), b = step(0.5, hash(i.add(9.4)));
  const kindColor = pick4(MAPLE, a, b).mul(isMaple).add(pick4(OAK, a, b).mul(isOak)).add(pick4(OVAL, a, b).mul(isOval));
  const dryness = hash(i.add(15.5)).mul(0.55);
  let col = mix(kindColor, DRY, smoothstep(0.55, 1.0, edge).mul(dryness.add(0.25)).add(dryness.mul(0.3)));
  const midrib = float(1).sub(smoothstep(0.006, 0.012, abs(q.x))).mul(isMaple.oneMinus());
  const lobeVein = float(1).sub(smoothstep(0.03, 0.06, lobe)).mul(isMaple).mul(step(0.05, length(c)));
  const sideVein = float(1).sub(smoothstep(0.03, 0.09, abs(fract(q.y.sub(abs(q.x).mul(0.9)).mul(11)).sub(0.5)))).mul(isMaple.oneMinus()).mul(0.5);
  col = mix(col, col.mul(1.35).add(vec3(0.03, 0.025, 0.0)), max(max(midrib, lobeVein), sideVein).mul(0.55));
  const cell = floor(q.mul(9)), spotR = hash(cell.x.add(cell.y.mul(13.0)).add(i));
  const spot = step(0.8, spotR).mul(smoothstep(0.3, 0.18, length(fract(q.mul(9)).sub(0.5)).add(spotR.sub(0.8)))).mul(step(0.6, hash(i.add(51.0))));
  col = mix(col, DRY.mul(0.45), spot.mul(0.75));
  col = mix(col, DRY.mul(0.8), stem.mul(blade.oneMinus()));

  // lit by the sky and, by how it faces it, the sun; glowing a little held against the sun (drawn unlit, as the rain)
  const sunActive = clamp(float(1.45).sub(cityUniforms.uInteriorGlow.mul(0.95)), 0.08, 1.0);
  const sun = cityUniforms.uSkySunDir;
  const facing = abs(dot(normalize(normal), sun));
  const toward = max(dot(normalize(positionWorld.sub(cameraPosition)), sun), 0);
  const light = float(0.6).add(facing.mul(0.42).add(pow(toward, 4).mul(0.45)).mul(sunActive));
  const night = smoothstep(0.7, 1.45, cityUniforms.uInteriorGlow);
  material.colorNode = col.mul(light).mul(hash(i.add(8.7)).mul(0.3).add(0.85)).mul(mix(float(1), float(0.12), night));

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'FallingLeaves';
  mesh.frustumCulled = false;
  mesh.visible = false;

  let wind = [0, 0];
  // a leaf has so much drag it goes nearly with the wind
  const set = (w) => { wind = (w && w.wind) || [0, 0]; uWind.value.set(wind[0] * 0.8, wind[1] * 0.8); };
  // how many leaves are in the air, looked at again every half second or so (and as the camera moves on)
  let nextLook = 0, want = 0, have = 0;
  const update = (camera, time) => {
    if (!MAX_LEAVES) return;
    const { x, y, z } = camera.position;
    if (time >= nextLook) {
      nextLook = time + 0.5;
      const share = leavesFalling();
      let over = 0;
      if (share > 0) for (const [dx, dz] of [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]]) over += litterAt(x + dx, z + dz) / 5;
      const aloft = Math.max(0, 1 - Math.max(0, y - groundHeight(x, z) - 25) / 30);
      // a breeze brings more down
      const breeze = 1 + Math.min(1, Math.hypot(wind[0], wind[1]) / 8);
      want = Math.round(MAX_LEAVES * Math.min(1, share * 2.5 * breeze) * Math.min(1, over * 1.6) * aloft);
    }
    // eased in and out, so leaves don't blink in by the hundred
    if (have !== want) have += Math.sign(want - have) * Math.min(Math.abs(want - have), 8);
    geometry.instanceCount = have;
    mesh.visible = have > 0;
    if (!mesh.visible) return;
    uCam.value.copy(camera.position);
    uTime.value = time;
  };
  return { mesh, set, update };
}

export { createFallingLeaves };
