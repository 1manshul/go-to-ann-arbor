import * as THREE from 'three/webgpu';
import { random } from '../lamp-game.js';
import { uv, smoothstep, attribute } from 'three/tsl';
import { drawOver } from './terrain.js';
import { ROAD_LAYER_PULL } from './ground-lifts.js';

// Rubber and smoke from the player's car when its back tires slide (the handbrake, or the tail stepping out): a dark
// streak laid behind each back wheel, fading the longer it's been on the road, and white tire smoke boiling up from
// the wheels, swelling and drifting as it thins. `car.skid` (controllers.js) says how hard they slide, 0 to 1. On a wet
// road (`car.roadWet`, road-feel.js) the back wheels throw up a thin spray at speed instead, low and short-lived, the
// slide's smoke is that spray too, and the rubber laid is fainter. A burnout (`car.burnout`) smokes and darkens the road
// under the back wheels on the spot, and filling the nitrous bottle at a gas station ends in a puff of vapour.

const MAX_MARKS = 1600, MAX_SMOKE = 320;
const MARK_WIDTH = 0.26, MARK_FADE = 40; // m, seconds a streak takes to fade from the road
const SEGMENT = 0.35; // m between the points of a streak

function createSkidEffects(scene) {
  for (const old of scene.children.filter((c) => c.name === 'SkidEffects')) scene.remove(old);
  const group = new THREE.Group();
  group.name = 'SkidEffects';
  scene.add(group);

  // streaks: flat quads from one point to the next, their darkness in a per-instance attribute
  const markGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const dark = new THREE.InstancedBufferAttribute(new Float32Array(MAX_MARKS), 1);
  dark.setUsage(THREE.DynamicDrawUsage);
  markGeo.setAttribute('dark', dark);
  const markMat = new THREE.MeshStandardNodeMaterial({ color: 0x0b0b0c, roughness: 0.9, metalness: 0, transparent: true,
    depthWrite: false });
  // over the road, its paving and its paint, the more so the flatter it's seen (ROAD_LAYER_PULL)
  drawOver(markMat, ROAD_LAYER_PULL.marks);
  {
    // soft along the edges, a little patchy along its length
    const across = smoothstep(0.5, 0.25, uv().x.sub(0.5).abs());
    markMat.opacityNode = across.mul(attribute('dark', 'float'));
  }
  const marks = new THREE.InstancedMesh(markGeo, markMat, MAX_MARKS);
  marks.frustumCulled = false;
  marks.count = 0;
  marks.renderOrder = 1;
  const markAge = new Float32Array(MAX_MARKS), markStrength = new Float32Array(MAX_MARKS);
  let markCursor = 0, markCount = 0, sinceLaid = 0; // (s since the newest streak was laid)

  // smoke: soft round puffs turned to the camera
  const smokeGeo = new THREE.PlaneGeometry(1, 1);
  const fade = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SMOKE), 1);
  fade.setUsage(THREE.DynamicDrawUsage);
  smokeGeo.setAttribute('fade', fade);
  const smokeMat = new THREE.MeshStandardNodeMaterial({ color: 0xe4e4e2, roughness: 1, metalness: 0, transparent: true,
    depthWrite: false });
  {
    const d = uv().sub(0.5).length().mul(2);
    smokeMat.opacityNode = smoothstep(1, 0, d).pow(1.6).mul(attribute('fade', 'float')).mul(0.42);
    smokeMat.emissive = new THREE.Color(0x101010);
  }
  const smoke = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
  smoke.frustumCulled = false;
  smoke.count = 0;
  smoke.renderOrder = 4;
  group.add(marks, smoke);
  const S = Array.from({ length: MAX_SMOKE }, () => ({ life: 0, age: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, k: 1, grow: 3.2 }));
  let smokeCursor = 0, smokeCarry = 0;

  // where each back wheel's streak last left off
  const wheelsLast = [{ on: false, x: 0, y: 0, z: 0 }, { on: false, x: 0, y: 0, z: 0 }];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  const wp = new THREE.Vector3(), tilt = new THREE.Euler(0, 0, 0, 'YXZ');
  let liveMarks = false;
  // the back wheels, picked out once for each car (or bike) the player has
  let rearOf = null, rear = [];

  let wetNow = 0;
  function lay(a, x, y, z, strength) {
    const dx = x - a.x, dz = z - a.z, dy = y - a.y, len = Math.hypot(dx, dz);
    if (len < SEGMENT) return;
    const i = markCursor; markCursor = (markCursor + 1) % MAX_MARKS; markCount = Math.min(MAX_MARKS, markCount + 1);
    sinceLaid = 0;
    // turned along the way it went, and tilted up or down the hill between its two ends
    q.setFromEuler(tilt.set(-Math.atan2(dy, len), Math.atan2(dx, dz), 0));
    p.set((x + a.x) / 2, (y + a.y) / 2, (z + a.z) / 2);
    sc.set(MARK_WIDTH, 1, Math.hypot(len, dy) + 0.04);
    marks.setMatrixAt(i, m.compose(p, q, sc));
    markAge[i] = 0; markStrength[i] = (0.35 + 0.45 * strength * (0.8 + random() * 0.2)) * (1 - 0.6 * wetNow);
    a.x = x; a.y = y; a.z = z;
    marks.instanceMatrix.needsUpdate = true;
  }

  // (the count last seen, and on which car: a different car's count is only taken in, never a purge)
  let ventedSeen = null, ventedCar = null, puffing = false;
  function vent(car) {
    puffing = true;
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading), back = (car.boxL || 2.2) - 0.3;
    for (let i = 0; i < 9; i++) {
      const s = S[smokeCursor]; smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
      const across = (random() - 0.5) * 1.2;
      s.x = car.position.x - sin * back + cos * across; s.z = car.position.z - cos * back - sin * across;
      s.y = car.position.y + 0.55 + random() * 0.2; s.age = 0;
      // thrown out sideways and up from the purge, and slowed fast by the air
      const out = 1.2 + random() * 1.4;
      s.vx = cos * Math.sign(across || 1) * out - sin * 0.6; s.vz = -sin * Math.sign(across || 1) * out - cos * 0.6;
      s.vy = 0.7 + random() * 0.8;
      s.r = 0.22 + random() * 0.14; s.life = 0.8 + random() * 0.5; s.k = 0.85; s.grow = 4;
    }
  }

  function update(dt, car, driving, camera) {
    dt = Math.min(dt, 0.05);
    // none while the car rides out a crash (controllers.js tumbleStep) or is off the ground: its wheels aren't on the
    // road, and the slide it had going in is left over in car.skid, which only the driving sets
    const skid = driving && car && !car.tumble && !car.airborne ? car.skid || 0 : 0;
    const wet = wetNow = driving && car && !car.bike && !car.airborne ? car.roadWet || 0 : 0;
    const fast = Math.abs(car?.speed || 0);
    const spraying = wet > 0.3 && fast > 7;
    // the nitrous bottle filled under a gas station's canopy (controllers.js, `nos.vented` counts them): a short puff
    // of white vapour from the back of the car, rising and gone in a second or so
    const vented = car?.nos?.vented || 0;
    if (car?.nos !== ventedCar) { ventedCar = car?.nos ?? null; ventedSeen = null; }
    if (driving && vented !== ventedSeen && ventedSeen != null) vent(car);
    ventedSeen = vented;
    // nothing sliding, spraying, laid or drifting: nothing to do
    if (skid < 0.15 && !spraying && !markCount && !smoke.count && !puffing) { wheelsLast[0].on = wheelsLast[1].on = false; return; }
    if (rearOf !== (car?.wheels ?? null)) { rearOf = car?.wheels ?? null; rear = rearOf?.filter((w) => !w.isFront) || []; }
    for (let k = 0; k < 2; k++) {
      const a = wheelsLast[k], w = rear[k];
      if (skid < 0.15 || !w) { a.on = false; continue; }
      w.steerPivot.getWorldPosition(wp);
      // on the road under the wheel (its axle a wheel's radius up), not at the car's middle: downhill the back wheels
      // stand higher than that, uphill lower
      const y = wp.y - (car.wheelRadius ?? 0.35) + 0.03;
      if (!a.on) { a.on = true; a.x = wp.x; a.y = y; a.z = wp.z; continue; }
      if (Math.hypot(wp.x - a.x, wp.z - a.z) > 6) { a.x = wp.x; a.y = y; a.z = wp.z; continue; } // a teleport
      // a burnout on the spot: the spinning tire darkens a short patch of road under it, every few tenths of a second
      if ((car.burnout || 0) > 0.3 && Math.hypot(wp.x - a.x, wp.z - a.z) < SEGMENT && (a.patch = (a.patch || 0) + dt) > 0.3) {
        a.patch = 0;
        const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
        a.x = wp.x + sin * 0.25; a.z = wp.z + cos * 0.25; a.y = y;
        lay(a, wp.x - sin * 0.25, y, wp.z - cos * 0.25, skid);
        a.x = wp.x; a.z = wp.z;
        continue;
      }
      lay(a, wp.x, y, wp.z, skid);
    }
    // smoke boils off both back tires, more the harder they slide; on a wet road a spray comes off them instead, thrown
    // back the way the car came, and more of it the faster it goes
    const spray = wet > 0.5 || (spraying && skid <= 0.25);
    // (the nitrous open throws up more of it, and further)
    const boost = spraying ? car.nos?.on || 0 : 0;
    const rate = (skid > 0.25 ? 46 * skid : 0) + (spraying ? 45 * wet * Math.min(1, (fast - 7) / 18) * (1 + 1.4 * boost) : 0);
    if (rate > 0 && rear.length) {
      smokeCarry += dt * rate;
      const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
      while (smokeCarry >= 1) {
        smokeCarry--;
        rear[smokeCursor % rear.length].steerPivot.getWorldPosition(wp);
        const s = S[smokeCursor]; smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
        s.x = wp.x + (random() - 0.5) * 0.3; s.z = wp.z + (random() - 0.5) * 0.3; s.age = 0;
        if (spray) {
          // (it starts out moving with the car and falls behind it)
          const along = fast * (0.55 + random() * 0.15) * Math.sign(car.speed || 1);
          s.x -= sin * 0.4; s.z -= cos * 0.4; s.y = car.position.y + 0.12;
          s.vx = sin * along + (random() - 0.5) * 1.5; s.vz = cos * along + (random() - 0.5) * 1.5; s.vy = 0.3 + random() * 0.5;
          s.vy += boost * random() * 0.8;
          s.r = (0.5 + random() * 0.3) * (1 + 0.3 * boost); s.life = (0.55 + random() * 0.4) * (1 + 0.5 * boost); s.k = 0.75; s.grow = 2.4;
        } else {
          s.y = car.position.y + 0.25;
          s.vx = (random() - 0.5) * 1.2; s.vz = (random() - 0.5) * 1.2; s.vy = 0.5 + random() * 0.6;
          s.r = 0.6 + random() * 0.4; s.life = 1.6 + random() * 1.2; s.k = 1; s.grow = 3.2;
        }
      }
    }

    // streaks fade over time
    if (markCount) sinceLaid += dt;
    // all of them faded off the road: none left to fade, send or draw
    if (markCount && sinceLaid > MARK_FADE) { markCount = markCursor = 0; }
    if (markCount) {
      for (let i = 0; i < markCount; i++) {
        markAge[i] += dt;
        dark.array[i] = markStrength[i] * Math.max(0, 1 - markAge[i] / MARK_FADE);
      }
      marks.count = markCount;
      dark.needsUpdate = true;
      liveMarks = true;
    } else if (liveMarks) { marks.count = 0; liveMarks = false; }

    let n = 0;
    const drag = Math.exp(-1.6 * dt);
    for (const s of S) {
      if (s.life <= 0) continue;
      s.age += dt;
      if (s.age >= s.life) { s.life = 0; continue; }
      s.vx *= drag; s.vz *= drag; s.vy *= Math.exp(-0.6 * dt);
      s.x += (s.vx + 0.5) * dt; s.y += s.vy * dt; s.z += (s.vz + 0.2) * dt; // the same light breeze as the hydrants'
      const t = s.age / s.life, r = s.r * (1 + t * s.grow);
      p.set(s.x, s.y + r * 0.3, s.z);
      sc.set(r, r, r);
      smoke.setMatrixAt(n, m.compose(p, camera.quaternion, sc));
      fade.array[n] = Math.min(1, s.age / (s.k < 1 ? 0.05 : 0.15)) * (1 - t) * (1 - t) * s.k;
      n++;
    }
    smoke.count = n;
    puffing = false;
    if (n) { smoke.instanceMatrix.needsUpdate = true; fade.needsUpdate = true; }
  }

  return { update };
}

export { createSkidEffects };
