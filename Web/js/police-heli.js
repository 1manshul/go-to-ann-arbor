import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uv, vec3, float, length, smoothstep, exp, uniform } from 'three/tsl';
import {
  buildHelicopterBodyGeometry, buildHelicopterMainRotorGeometry, buildHelicopterTailRotorGeometry,
  createLoftedHelicopterMaterial, createRotorDisc, MAIN_ROTOR, TAIL_ROTOR
} from './helicopter.js';
import { groundHeight } from './terrain.js';

// Lamp: the police helicopter, up once the player's wanted at four stars or more (traffic.js pursuit): the player's
// own model in the police's dark navy and white, flying in from a few hundred metres off and keeping low out
// ahead of them, about 34 m up and 115 m or more down their way (where the chase camera, looking on down the road, has it in view), nose to them, as
// long as the police are after them, as fast as they go. Once they're not, it climbs away and is gone. After dark its
// searchlight is on them: a spot lighting the ground where they are, and a faint shaft of it down through the air.
// When it isn't up it stands on its spot at the airport (`home`, main.js gives it it: airport.js policeSpot), rotors
// still, for the player to take as they would the helicopters parked beside it; it goes up from there when they're
// near enough to see it, and flies back down onto it when it's done near there. Taken (`taken`, main.js: the player's
// own helicopter is it), it's theirs and isn't sent up.

const ALT = 34; // m over the ground it holds at: low enough to be seen, where the chase camera sees it over the road ahead
const SWAY = 10; // m it drifts from side to side across their way
const AHEAD = 115; // m ahead of the player it holds, and more the faster they go
const LEAD = 1.6; // s of the player's way farther ahead it keeps when they're moving
const TOP = 46; // m/s, its top speed circling a player going slowly; as fast as it takes to keep up with a fast one
const ARRIVE = 380; // m off, where it comes in from
const AWAY = 900; // m off, where it goes to
const NEAR = 1400; // m from its spot the player's within for it to go up from there, and to land back on it

function createPoliceHeli(scene) {
  for (const old of scene.children.filter((c) => c.name === 'PoliceHelicopter' || c.name === 'PoliceSearchlightShaft')) scene.remove(old);
  const root = new THREE.Group();
  root.name = 'PoliceHelicopter';
  root.visible = false;
  const tilt = new THREE.Group();
  root.add(tilt);
  const mat = createLoftedHelicopterMaterial('police');
  const body = new THREE.Mesh(buildHelicopterBodyGeometry(), mat);
  body.castShadow = true;
  tilt.add(body);
  const main = new THREE.Group();
  main.position.set(0, 2.66, -0.35);
  main.add(new THREE.Mesh(buildHelicopterMainRotorGeometry(false), mat));
  const mainDisc = createRotorDisc(MAIN_ROTOR);
  main.add(mainDisc.mesh);
  tilt.add(main);
  const tail = new THREE.Group();
  tail.position.set(0.18, 2.02, -5.62);
  tail.add(new THREE.Mesh(buildHelicopterTailRotorGeometry(false), mat));
  const tailDisc = createRotorDisc(TAIL_ROTOR);
  tailDisc.mesh.rotation.z = -Math.PI / 2;
  tail.add(tailDisc.mesh);
  tilt.add(tail);
  // its navigation lights, and the red beacon on the fin that flashes
  const lamp = (r, hex, x, y, z) => {
    const g = new THREE.SphereGeometry(r, 8, 8).translate(x, y, z);
    const c = new THREE.Color(hex), n = g.attributes.position.count;
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
    return g;
  };
  const lampMat = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
  lampMat.toneMapped = false;
  tilt.add(new THREE.Mesh(mergeGeometries([lamp(0.05, 0xff2b2b, 1.09, 1.54, -4.35), lamp(0.05, 0x22ff66, -1.09, 1.54, -4.35)]), lampMat));
  const beacon = new THREE.Mesh(lamp(0.07, 0xff3b2b, 0, 2.84, -6.04), lampMat);
  tilt.add(beacon);

  // the searchlight under its nose: a spot on the player (no shadows), and the shaft of it, faint, brighter near the
  // light, as dust and haze in the air catch it (the shaft alone where the quality leaves out the small lights)
  const spot = new THREE.SpotLight(0xfff4e2, 0, 260, 0.075, 0.25, 1.2);
  spot.castShadow = false;
  spot.position.set(0, 0.55, 2.2);
  tilt.add(spot);
  root.add(spot.target);
  const shaftMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  shaftMat.blending = THREE.AdditiveBlending;
  shaftMat.toneMapped = false;
  // (uv.y 1 at the light, 0 at the ground)
  shaftMat.colorNode = vec3(1.0, 0.96, 0.88).mul(float(0.004).add(uv().y.pow(6).mul(0.04)));
  const shaft = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 24, 1, true).translate(0, -0.5, 0), shaftMat);
  shaft.name = 'PoliceSearchlightShaft';
  shaft.frustumCulled = false;
  shaft.visible = false;
  scene.add(shaft);
  // the circle it throws on the ground: a lit pool, a little brighter towards its edge, as a searchlight's is
  // (laid just over the ground, facing up, drawn over what's lit by the spot)
  const poolMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  poolMat.blending = THREE.AdditiveBlending;
  poolMat.toneMapped = false;
  const pr = length(uv().sub(0.5)).mul(2); // 0 at its middle, 1 at its edge
  const edge = exp(pr.sub(0.9).div(0.08).pow(2).negate());
  poolMat.colorNode = vec3(1.0, 0.96, 0.88).mul(edge.mul(0.12).add(float(0.11).mul(float(1).sub(smoothstep(0.75, 1.0, pr)))));
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), poolMat);
  pool.name = 'PoliceSearchlightPool';
  pool.frustumCulled = false;
  pool.visible = false;
  pool.renderOrder = 2;
  scene.add(pool);
  // the glare of the lamp itself, blinding when it's turned on you: a white-hot core in a wide soft bloom, and a faint
  // haze round that; small seen from the side, filling the view looking up the beam (`blaze`, 0 to 1)
  const blaze = uniform(0);
  const glareMat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, depthTest: true });
  glareMat.blending = THREE.AdditiveBlending;
  glareMat.toneMapped = false;
  const gr = length(uv().sub(0.5)).mul(2);
  const core = exp(gr.div(0.06).pow(2).negate()).mul(3);
  const halo = exp(gr.div(0.18).negate()).mul(0.7);
  const haze = exp(gr.div(0.55).pow(2).negate()).mul(0.12);
  glareMat.colorNode = vec3(1.0, 0.96, 0.9).mul(core.add(halo.add(haze).mul(blaze))).mul(float(1).sub(smoothstep(0.8, 1.0, gr)));
  const glare = new THREE.Sprite(glareMat);
  glare.name = 'PoliceSearchlightGlare';
  glare.frustumCulled = false;
  glare.visible = false;
  scene.add(glare);
  scene.add(root);
  for (const old of scene.children.filter((c) => (c.name === 'PoliceSearchlightPool' || c.name === 'PoliceSearchlightGlare') && c !== pool && c !== glare)) scene.remove(old);
  const _cam = new THREE.Vector3();

  const pos = root.position, vel = new THREE.Vector3();
  const state = { active: false, leaving: false, position: pos, speed: 0, heading: 0, around: 0, night: false, home: null, taken: false, parked: null, lifting: false };
  const _to = new THREE.Vector3(), _light = new THREE.Vector3(), _dir = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);
  let clock = 0;

  // standing on its spot, rotors still, or nowhere when there's none or the player has it
  function rest() {
    const at = state.taken ? null : state.home;
    if (state.parked === at) return;
    state.parked = at;
    root.visible = !!at;
    shaft.visible = pool.visible = glare.visible = false;
    spot.intensity = 0;
    if (!at) return;
    pos.set(at.x, at.y, at.z);
    vel.set(0, 0, 0);
    state.heading = root.rotation.y = at.heading;
    state.speed = 0;
    tilt.rotation.set(0, 0, 0);
    mainDisc.sweep.value = tailDisc.sweep.value = 0;
    beacon.visible = false;
    root.updateMatrixWorld(true);
  }

  // `want`: the police want it up; `target` the player ({ x, z, vx, vz }), or null
  function update(dt, want, target) {
    clock += dt;
    if (state.taken) want = false;
    const home = state.taken ? null : state.home;
    if (want && target && (!state.active || state.leaving)) {
      if (!state.active && home && Math.hypot(home.x - target.x, home.z - target.z) < NEAR) {
        // up off its spot, the player near enough to see it go
        pos.set(home.x, home.y, home.z);
        state.heading = home.heading;
        state.lifting = true;
      } else if (!state.active) {
        // in from a few hundred metres off, out ahead of them to one side, where they'll see it come
        state.lifting = false;
        const sp = Math.hypot(target.vx, target.vz);
        const a = (sp > 3 ? Math.atan2(target.vx, target.vz) : Math.atan2(target.fx ?? 0, target.fz ?? 1)) + (Math.random() - 0.5) * 0.6;
        pos.set(target.x + Math.sin(a) * ARRIVE, 0, target.z + Math.cos(a) * ARRIVE);
        pos.y = groundHeight(pos.x, pos.z) + ALT + 15;
        vel.set(0, 0, 0);
        state.around = a;
      }
      state.active = true;
      state.leaving = false;
      state.parked = null;
      root.visible = true;
    } else if (!want && state.active) state.leaving = true;
    if (!state.active) { rest(); return; }
    // done near its spot, it lands back on it
    const homing = state.leaving && home && target && Math.hypot(home.x - target.x, home.z - target.z) < NEAR;
    const hd = home ? Math.hypot(home.x - pos.x, home.z - pos.z) : Infinity;

    // where it's headed: circling the player, a little ahead of where they're going; leaving, up and away
    if (!state.leaving && target) {
      // ahead of them, along the way they face (their way of going when they're moving), drifting a little side to side
      state.around += dt * 0.35;
      const sp = Math.hypot(target.vx, target.vz);
      let fx = sp > 3 ? target.vx / sp : target.fx ?? 0, fz = sp > 3 ? target.vz / sp : target.fz ?? 1;
      const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
      const out = AHEAD + sp * LEAD, sway = Math.sin(state.around) * SWAY;
      _to.set(target.x + fx * out + fz * sway, 0, target.z + fz * out - fx * sway);
      _to.y = Math.max(groundHeight(_to.x, _to.z), groundHeight(target.x, target.z)) + ALT;
      // and over the roofs round where it's going and where it is, downtown (main.js gives it them: roofAt)
      const roof = Math.max(state.roofAt?.(_to.x, _to.z) ?? -Infinity, state.roofAt?.(pos.x, pos.z) ?? -Infinity);
      _to.y = Math.max(_to.y, roof + 12);
    } else if (homing) {
      // over its spot, coming down onto it as it comes in
      _to.set(home.x, home.y + Math.min(40, hd * 0.35), home.z);
      if (hd < 0.5 && pos.y - home.y < 0.3) { state.active = false; state.leaving = false; rest(); return; }
    } else {
      const ax = pos.x - (target?.x ?? pos.x), az = pos.z - (target?.z ?? pos.z), l = Math.hypot(ax, az) || 1;
      _to.set(pos.x + (ax / l) * 200, pos.y + 30, pos.z + (az / l) * 200);
      // (gone, and back on its spot, out of their sight)
      if (!target || l > AWAY) { state.active = false; state.leaving = false; root.visible = false; shaft.visible = pool.visible = glare.visible = false; spot.intensity = 0; state.parked = null; rest(); return; }
    }
    // flown there: as fast as it takes, easing in, no faster than it flies
    _dir.subVectors(_to, pos);
    const dist = _dir.length();
    const ps = target && !homing ? Math.hypot(target.vx, target.vz) : 0;
    const top = Math.min(120, Math.max(TOP, ps * 1.3 + 12));
    const want3 = _dir.multiplyScalar(Math.min(top, dist * 0.6 + ps) / Math.max(dist, 0.001));
    // (going up off its spot: straight up at first, away once it's clear of the apron)
    if (state.lifting) { const up = Math.max(0, Math.min(1, (pos.y - home.y - 2) / 10)); want3.x *= up; want3.z *= up; want3.y = Math.max(want3.y, 5); }
    const k = 1 - Math.exp(-dt * 1.6);
    const ax = (want3.x - vel.x) * k, az = (want3.z - vel.z) * k;
    vel.x += ax; vel.y += (want3.y - vel.y) * k; vel.z += az;
    pos.addScaledVector(vel, dt);
    // (kept up off the ground and roofs, but going up off its spot and landing on it)
    const low = (state.lifting && home) || (homing && hd < 80);
    if (state.lifting && (!home || pos.y > groundHeight(pos.x, pos.z) + 14)) state.lifting = false;
    if (!low) pos.y = Math.max(pos.y, groundHeight(pos.x, pos.z) + 14, (state.roofAt?.(pos.x, pos.z) ?? -Infinity) + 4);
    else if (home) pos.y = Math.max(pos.y, home.y);
    state.speed = Math.hypot(vel.x, vel.z);
    // nose to the player while it circles, along its way when it's going somewhere fast
    const look = homing && hd < 30 ? home.heading : state.lifting ? state.heading
      : state.leaving || !target || state.speed > 20 ? Math.atan2(vel.x, vel.z) : Math.atan2(target.x - pos.x, target.z - pos.z);
    let dh = look - state.heading;
    dh -= Math.round(dh / (Math.PI * 2)) * Math.PI * 2;
    state.heading += dh * (1 - Math.exp(-dt * 1.5));
    root.rotation.y = state.heading;
    // leaning into it: nose down as it speeds up and goes, banked into its turns
    const fx = Math.sin(state.heading), fz = Math.cos(state.heading);
    const fwd = vel.x * fx + vel.z * fz, side = vel.x * fz - vel.z * fx;
    tilt.rotation.x += (Math.min(0.3, fwd * 0.006 + (ax * fx + az * fz) * 0.2) - tilt.rotation.x) * (1 - Math.exp(-dt * 2));
    tilt.rotation.z += (Math.max(-0.3, Math.min(0.3, -side * 0.006)) - tilt.rotation.z) * (1 - Math.exp(-dt * 2));
    main.rotation.y = (main.rotation.y + dt * MAIN_ROTOR.rate) % (Math.PI * 2);
    tail.rotation.x = (tail.rotation.x + dt * TAIL_ROTOR.rate) % (Math.PI * 2);
    mainDisc.sweep.value = dt * 0.5 * MAIN_ROTOR.rate;
    tailDisc.sweep.value = dt * 0.5 * TAIL_ROTOR.rate;
    beacon.visible = clock % 1.2 < 0.12;
    // (placed itself, every frame: the scene's own updating of where things are is off once the game's built, main.js,
    // and only what it lists is updated for it; without this the whole helicopter is drawn at the map's middle)
    root.updateMatrixWorld(true);

    // the searchlight, after dark, on the player
    const lit = state.night && !state.leaving && target;
    spot.intensity = lit ? 9000 : 0;
    shaft.visible = pool.visible = glare.visible = !!lit;
    if (lit) {
      const gy = groundHeight(target.x, target.z);
      spot.target.position.copy(root.worldToLocal(_to.set(target.x, gy, target.z)));
      // (and placed now, not the frame after: root's update above came before it moved)
      spot.target.updateMatrixWorld();
      // (from the light's place on it, not the light: on the lowest quality the small lights are taken out, main.js)
      tilt.localToWorld(_light.copy(spot.position));
      _dir.set(target.x - _light.x, gy - _light.y, target.z - _light.z);
      const L = _dir.length();
      shaft.position.copy(_light);
      shaft.quaternion.setFromUnitVectors(_down, _dir.normalize());
      const r = Math.tan(0.075) * L;
      shaft.scale.set(r, L, r);
      shaft.updateMatrixWorld(true);
      pool.position.set(target.x, gy + 0.12, target.z);
      pool.scale.set(r * 1.08, 1, r * 1.08);
      pool.updateMatrixWorld(true);
      // the glare: how near the camera is to looking straight up the beam at the lamp
      const cam = state.camera;
      let on = 0;
      if (cam) {
        _cam.setFromMatrixPosition(cam.matrixWorld).sub(_light);
        const d = _cam.length(), cos = _cam.dot(_dir) / Math.max(d, 1e-3);
        on = Math.max(0, Math.min(1, (cos - Math.cos(0.75)) / (Math.cos(0.06) - Math.cos(0.75)))) ** 2;
      }
      blaze.value = on;
      glare.position.copy(_light).addScaledVector(_dir, 0.4);
      const gs = 3 + on * 34;
      glare.scale.set(gs, gs, 1);
      glare.updateMatrixWorld(true);
    }
  }

  return Object.assign(state, {
    update,
    // (on its spot, or not, as `home` and `taken` are now: main.js sets them)
    rest: () => { if (!state.active) rest(); },
    setNight(on) { state.night = on; },
    // gone at once, not flown away (the game put back to its start, main.js resetGame)
    reset() { state.active = false; state.leaving = false; state.lifting = false; root.visible = false; shaft.visible = pool.visible = glare.visible = false; spot.intensity = 0; vel.set(0, 0, 0); state.parked = null; rest(); },
    // standing on its spot within `reach` of (x, z), for the player to take: { x, z, heading, d }, or null
    nearest(x, z, reach) {
      const at = !state.active && state.parked;
      if (!at) return null;
      const d = Math.hypot(at.x - x, at.z - z);
      return d < reach ? { x: at.x, z: at.z, heading: at.heading, d } : null;
    },
    // how far it is from (x, z) across the ground, or Infinity when it isn't up
    distanceTo: (x, z) => (state.active && !state.leaving ? Math.hypot(pos.x - x, pos.z - z) : Infinity)
  });
}

export { createPoliceHeli };
