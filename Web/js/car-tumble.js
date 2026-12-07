// js/car-tumble.js
// A car in a crash, played out as a rigid body until it's back on its wheels: the player's car (controllers.js), a
// parked car it hits (parked-cars.js) and a car in traffic it wrecks (traffic.js, handed to parked-cars.js). A box of
// its kind's proportions with its centre of mass at its height and its real moments of inertia (TUMBLE_BODY), under
// gravity, its eight corners meeting the ground with a little bounce and the friction of metal on asphalt (the four
// wheels rolling freely along the car while it's upright, gripping across it, and a curb tripping a wheel that slides
// sideways onto it). A hit is an impulse where it landed, at bumper height below the centre of mass: a square hit on
// the nose lifts the tail and slams it down, one on a corner spins the car and can stand it on two wheels, and whatever
// comes of it after (back down, over onto its side or its roof) is the physics'. One left on its side or roof is set
// back on its wheels after a moment.
import * as THREE from 'three/webgpu';

// each kind's body (measured cars, NHTSA's inertia tests): its centre of mass over the ground (h), its bumpers' height
// (b), its width, height and length, and its radii of gyration about its pitch, yaw and roll axes (m): a car's weight
// sits toward its middle, so it turns over more readily than a solid box its size
const TUMBLE_BODY = {
  sedan: { h: 0.55, b: 0.45, size: [1.84, 1.45, 4.8], k: [1.22, 1.3, 0.62] },
  sports: { h: 0.48, b: 0.42, size: [1.9, 1.3, 4.5], k: [1.15, 1.22, 0.6] },
  muscle: { h: 0.52, b: 0.45, size: [1.88, 1.32, 4.85], k: [1.25, 1.32, 0.6] },
  supercar: { h: 0.42, b: 0.38, size: [2.0, 1.15, 4.55], k: [1.12, 1.2, 0.6] },
  roadster: { h: 0.46, b: 0.4, size: [1.74, 1.25, 4.0], k: [1.0, 1.08, 0.55] },
  coupe: { h: 0.54, b: 0.45, size: [1.8, 1.43, 4.24], k: [1.12, 1.18, 0.6] },
  gt: { h: 0.52, b: 0.44, size: [1.92, 1.36, 4.93], k: [1.28, 1.34, 0.62] },
  suv: { h: 0.72, b: 0.55, size: [1.95, 1.8, 4.9], k: [1.28, 1.36, 0.7] },
  pickup: { h: 0.76, b: 0.6, size: [2.0, 1.9, 5.8], k: [1.55, 1.62, 0.72] },
  van: { h: 0.82, b: 0.58, size: [2.0, 2.1, 5.4], k: [1.45, 1.5, 0.76] },
  minivan: { h: 0.66, b: 0.5, size: [1.95, 1.75, 5.1], k: [1.32, 1.4, 0.68] },
  // (the trail buggy: wide on its long arms, its weight low in its floor pan, its cage light: special-vehicles.js)
  buggy: { h: 0.62, b: 0.5, size: [2.3, 1.9, 4.3], k: [1.1, 1.18, 0.66] }
};
const tumbleBody = (kind) => TUMBLE_BODY[kind] || (/^(evsuv|evhatch|evsedan)$/.test(kind) ? { ...TUMBLE_BODY.suv, h: 0.6 }
  : /^(evpickup|wedgetruck)$/.test(kind) ? { ...TUMBLE_BODY.pickup, h: 0.66 } : TUMBLE_BODY.sedan);
// how hard a curb holds a wheel sliding sideways onto it: a car whose half-track over the height of its centre of mass
// (its static stability) is less goes over, SUVs, pickups and vans readily, a sedan barely, a sports car never
const TRIP_GRIP = 1.55;
// how hard a struck car's tyres hold the road as it's shoved sideways: a sedan stays up, an SUV, pickup or van can go over
const SHOVE_GRIP = 1.45;
// A crash that changes the player's car's speed by more than this (m/s, about 27 mph) is played out (controllers.js),
// and one that changes a parked car's or one in traffic's by more than this (about 16 mph)
const TUMBLE_DV = 12, OTHER_TUMBLE_DV = 7;

// What a tumbling car sets off around it, set by main.js: `scrape(x, y, z, vx, vy, vz, n)`, sparks where its body (not
// a wheel) slides on the ground faster than SCRAPE_SPEED (wire-sparks.js)
const tumbleHooks = { scrape: null };
const SCRAPE_SPEED = 4;

const _R = new THREE.Matrix3(), _M = new THREE.Matrix4(), _D = new THREE.Matrix3(), _Rt = new THREE.Matrix3(), _I = new THREE.Matrix3();
// The inverse of the car's inertia, turned as it is now (world axes; unit mass)
function invInertia(q, body) {
  _R.setFromMatrix4(_M.makeRotationFromQuaternion(q));
  const [kp, ky, kr] = body.k;
  _D.set(1 / (kp * kp), 0, 0, 0, 1 / (ky * ky), 0, 0, 0, 1 / (kr * kr));
  _Rt.copy(_R).transpose();
  return _I.multiplyMatrices(_R, _D).multiply(_Rt);
}

// A car of `kind` standing at (x, y, z) on its wheels, heading `yaw` and tilted (pitch, roll) as it's drawn, going
// (vx, vz) and turning `w` (rad/s)
function createTumble(kind, { x, y, z, yaw, pitch = 0, roll = 0, vx = 0, vz = 0, w = 0 }) {
  const body = tumbleBody(kind);
  return {
    body,
    p: new THREE.Vector3(x, y + body.h, z),
    v: new THREE.Vector3(vx, 0, vz),
    q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch, yaw, -roll, 'YXZ')),
    w: new THREE.Vector3(0, w, 0),
    t: 0, still: 0, settle: null, big: false, lift: 0, now: 0, clear: 0
  };
}

// A hit of `dv` (m/s) along (nx, nz) at (hx, hz), at bumper height: the turn it gives about the level axes (its push
// and its yaw are the flat contact's, already in the speeds). Answers the tip it gave (rad/s).
const _r = new THREE.Vector3(), _J = new THREE.Vector3(), _tq = new THREE.Vector3();
// (`atY`: the height it was hit at over the ground, if not its own bumpers': another car's bumpers, struck by them)
function kickTumble(T, nx, nz, dv, hx, hz, atY = null) {
  _r.set((Number.isFinite(hx) ? hx : T.p.x) - T.p.x, (atY ?? T.body.b) - T.body.h, (Number.isFinite(hz) ? hz : T.p.z) - T.p.z);
  _J.set(nx * dv, 0, nz * dv);
  _tq.crossVectors(_r, _J);
  _tq.y = 0;
  const before = Math.hypot(T.w.x, T.w.z);
  T.w.add(_tq.applyMatrix3(invInertia(T.q, T.body)));
  return Math.hypot(T.w.x, T.w.z) - before;
}

// Moved (dx, dz) by something solid it met (a wall, a car): moved with it, and the speed into it gone
function pushTumble(T, dx, dz) {
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) return;
  T.p.x += dx; T.p.z += dz;
  const vn = (T.v.x * dx + T.v.z * dz) / d;
  if (vn < 0) { T.v.x -= dx / d * vn * 1.2; T.v.z -= dz / d * vn * 1.2; }
}

// One step, in four substeps: gravity, the corners on the ground (an impulse along the ground's normal and friction
// across it, then pushed out of it), the turn. `ground(x, z)` is the height there, `curb(x, z)` whether a curb's
// sidewalk is. Answers 'moving', 'down' (back on all four wheels and steady: its speeds in T.v and T.w.y go on as a
// car's) or 'righted' (at rest, set straight on its wheels)
const _c = new THREE.Vector3(), _vp = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3();
const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _wq = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);
// (`right`: whether one come to rest on its side or roof is set back on its wheels: only the car the player's in; any
// other lies as it fell, 'resting', till it's hit again or the player gets in)
// (`rock`: the player turning the wheels, on its side or roof: held a moment, it's rocked back onto its wheels then,
// not left lying the second and more it would be)
function stepTumble(T, dt, ground, curb, right = true, rock = 0) {
  const B = T.body, [W, H, L] = B.size, CH = B.h;
  T.t += dt;
  if (T.rested) {
    if (!right) return 'resting';
    T.rested = false;
    _f.set(0, 0, 1).applyQuaternion(T.q);
    T.settle = { t: 0, q0: T.q.clone(), q1: new THREE.Quaternion().setFromAxisAngle(_Y, Math.atan2(_f.x, _f.z)), y0: T.p.y, up: 0 };
  }
  if (T.settle) {
    // back onto its wheels: turned the short way to upright about its own heading, set down
    T.settle.t = Math.min(1, T.settle.t + dt / (T.settle.rocked ? 0.65 : 0.9));
    const e = T.settle.t * T.settle.t * (3 - 2 * T.settle.t);
    T.q.slerpQuaternions(T.settle.q0, T.settle.q1, e);
    T.p.y = T.settle.y0 + (ground(T.p.x, T.p.z) + CH - T.settle.y0) * e;
    T.v.set(0, 0, 0); T.w.set(0, 0, 0);
    return T.settle.t >= 1 ? 'righted' : 'moving';
  }
  const n = 4, h = dt / n, r = _r;
  // (the fastest body corner sliding on the ground this step, for its sparks)
  let scrape = 0, sx = 0, sy = 0, sz = 0, svx = 0, svz = 0;
  // an impulse j along unit direction d at offset r: its share of the speed and the turn
  const apply = (j, d, Iinv) => {
    T.v.addScaledVector(d, j);
    T.w.add(_t.crossVectors(r, d).multiplyScalar(j).applyMatrix3(Iinv));
  };
  const along = (d, Iinv) => 1 + _t.crossVectors(r, d).applyMatrix3(Iinv).cross(r).dot(d);
  for (let k = 0; k < n; k++) {
    T.v.y -= 9.8 * h;
    T.p.addScaledVector(T.v, h);
    // the turn: q += ½ w q h
    _wq.set(T.w.x * h * 0.5, T.w.y * h * 0.5, T.w.z * h * 0.5, 0).multiply(T.q);
    T.q.set(T.q.x + _wq.x, T.q.y + _wq.y, T.q.z + _wq.z, T.q.w + _wq.w).normalize();
    const Iinv = invInertia(T.q, B);
    _f.set(0, 0, 1).applyQuaternion(T.q);
    _u.set(0, 1, 0).applyQuaternion(T.q);
    const upright = _u.y > 0.7;
    let lift = 0, deep = 0, clear = Infinity;
    for (const cx of [-W / 2, W / 2]) for (const cy of [-CH, H - CH]) for (const cz of [-L / 2 + 0.25, L / 2 - 0.25]) {
      r.set(cx, cy, cz).applyQuaternion(T.q);
      _c.copy(T.p).add(r);
      const g = ground(_c.x, _c.z);
      if (cy < 0) lift = Math.max(lift, _c.y - g);
      clear = Math.min(clear, _c.y - g);
      if (_c.y >= g) continue;
      _vp.crossVectors(T.w, r).add(T.v);
      if (_vp.y < 0) {
        _d.set(0, 1, 0);
        const jn = -(1 + (_vp.y < -2 ? 0.25 : 0)) * _vp.y / along(_d, Iinv);
        apply(jn, _d, Iinv);
        // friction: a wheel (a bottom corner, upright) rolls along the car and grips across it; the body slides
        _vp.crossVectors(T.w, r).add(T.v); _vp.y = 0;
        const sp = _vp.length();
        if (sp > 1e-4) {
          if (upright && cy < 0) {
            const f = _vp.dot(_f);
            _d.copy(_vp).addScaledVector(_f, -f);
            _d.y = 0;
            const s2 = _d.length();
            // (a wheel sliding sideways onto a curb is tripped: caught by its edge, it holds far harder, which is what
            // tips a car up onto two wheels and over)
            // (and a car shoved hard sideways by another, `T.shoved`, its tyres scrubbing and its rims digging in, holds as
            // a curb does: that's what rolls a tall one away from the car that hit it)
            const trip = s2 > 2 && curb?.(_c.x, _c.z) ? TRIP_GRIP : s2 > 3 && T.shoved ? SHOVE_GRIP : 0.9;
            if (s2 > 1e-4) { _d.multiplyScalar(-1 / s2); apply(Math.min(trip * jn, s2 / along(_d, Iinv)), _d, Iinv); }
            // and a little rolling drag along it
            if (Math.abs(f) > 1e-3) { _d.set(_f.x, 0, _f.z).normalize().multiplyScalar(-Math.sign(f)); apply(Math.min(0.03 * jn, Math.abs(f) / along(_d, Iinv)), _d, Iinv); }
          } else {
            if (sp > scrape) { scrape = sp; sx = _c.x; sy = g; sz = _c.z; svx = _vp.x; svz = _vp.z; }
            _d.copy(_vp).multiplyScalar(-1 / sp);
            apply(Math.min(0.55 * jn, sp / along(_d, Iinv)), _d, Iinv);
          }
        }
      }
      deep = Math.max(deep, g - _c.y);
    }
    // (out of the ground once, by the deepest corner: each pushing it out on its own sent it up too far)
    T.p.y += deep * 0.8;
    T.lift = Math.max(T.lift, lift);
    T.now = lift; T.clear = clear;
  }
  if (scrape > SCRAPE_SPEED && tumbleHooks.scrape) tumbleHooks.scrape(sx, sy + 0.03, sz, svx, 0, svz, Math.min(5, 1 + Math.round(scrape * dt * 6)));
  _u.set(0, 1, 0).applyQuaternion(T.q);
  if (!T.big && (T.lift > 0.5 || _u.y < 0.6)) T.big = true;
  // back down on all four wheels and steady, not sliding across: a car again
  _f.set(0, 0, 1).applyQuaternion(T.q);
  const across = Math.abs(T.v.x * _f.z - T.v.z * _f.x) / Math.max(1e-3, Math.hypot(_f.x, _f.z));
  if (T.t > 0.3 && _u.y > 0.97 && T.now < 0.04 && Math.hypot(T.w.x, T.w.z) < 0.35 && across < 3) return 'down';
  // at rest: still for a moment; set straight off on its wheels, or righted after a while on its side or roof
  const still = T.v.length() < 0.4 && T.w.length() < 0.4;
  T.still = still ? T.still + dt : 0;
  T.rock = rock && right && _u.y < 0.6 && T.v.length() < 2.5 && T.w.length() < 2 ? (T.rock || 0) + dt : 0;
  if ((T.still > 0.35 && _u.y > 0.9) || T.still > 1.4 || T.rock > 0.3 || T.t > 12) {
    // (on its side or roof and not to be righted: lying there)
    if (_u.y <= 0.9 && !right) { T.rested = true; T.v.set(0, 0, 0); T.w.set(0, 0, 0); return 'resting'; }
    T.settle = { t: _u.y > 0.9 ? 0.85 : 0, q0: T.q.clone(), q1: new THREE.Quaternion().setFromAxisAngle(_Y, Math.atan2(_f.x, _f.z)), y0: T.p.y, up: _u.y, rocked: T.rock > 0.3 };
  }
  return 'moving';
}

// Where it stands and how it's turned, as a car is drawn: (x, y, z) the ground under it when upright, heading (yaw),
// pitch (nose up) and roll, for the Euler (-pitch, yaw, -roll, 'YXZ')
const _e = new THREE.Euler();
function poseOf(T, out = {}) {
  _e.setFromQuaternion(T.q, 'YXZ');
  out.x = T.p.x; out.y = T.p.y - T.body.h; out.z = T.p.z;
  out.yaw = _e.y; out.pitch = -_e.x; out.roll = -_e.z;
  return out;
}
// The model's matrix: turned about its centre of mass, not the ground under its wheels
const _o = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
function tumbleMatrix(T, m = new THREE.Matrix4()) {
  _o.set(0, -T.body.h, 0).applyQuaternion(T.q).add(T.p);
  return m.compose(_o, T.q, _one);
}
// Its heading, (sin, cos), from the way its nose points
function headingOf(T) {
  _f.set(0, 0, 1).applyQuaternion(T.q);
  return Math.atan2(_f.x, _f.z);
}

export { tumbleHooks, TUMBLE_DV, OTHER_TUMBLE_DV, SHOVE_GRIP, TUMBLE_BODY, TRIP_GRIP, tumbleBody, createTumble, kickTumble, pushTumble, stepTumble, poseOf, tumbleMatrix, headingOf };
