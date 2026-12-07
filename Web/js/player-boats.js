// The player's boat as a canoe or a rowboat taken off a dock (boat-docks.js), or a river tube taken over from a tuber
// (river-people.js), worn in place of the kayak (controllers.js dressBoat). Each hull is shaped as the ones tied up at
// the docks are, finer, with its gunwale and seats; the canoe has a single-bladed paddle, the rowboat a pair of oars in
// their oarlocks, and the tube nothing but the rider's hands.
//
// `stroke` moves each one's blades (or hands) for a moment of paddling, rowing or hand-paddling: it poses what's held,
// sets the paddler's hands (k.hands, in `root`'s space) and says how much of it is in the water (wet), how far the boat
// rolls with it, and where a blade went in or came out, for the ripples (updateKayak in controllers.js does the rest).
// FEEL says how each one goes against the kayak's: its push and drag, how it turns and rolls, and its length.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOATS, hullShape, seatsGeometry, gunwaleGeometry } from './boat-docks.js';

const flat = (g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };
const TAU = Math.PI * 2;
const ease = (t) => t * t * (3 - 2 * t);
const frac = (a) => ((a / TAU) % 1 + 1) % 1;

// How each goes, against the kayak's own (controllers.js updateKayak): `pull` a blade's push, `drag2`/`drag1` the
// hull's drag with the square of its speed and with it, `turn` how quickly it comes round, `half` how far its ends
// reach from its middle (for the water under them), `roll` how far the stroke rocks it and `wobble` how far it rocks
// by itself, `lean` into a turn, `rate` its strokes a second
export const FEEL = {
  // longer and finer than the kayak: a little quicker on, slower to turn, and tippier
  canoe: { pull: 7.6, drag2: 0.085, drag1: 0.08, turn: 0.78, half: 2.2, roll: 0.07, wobble: 0.022, lean: 0.1, rate: 0.6 },
  // broad and heavy, rowed: slower, steady, and it turns on the spot with one oar pulling and the other backing
  rowboat: { pull: 3.5, drag2: 0.2, drag1: 0.16, turn: 0.72, half: 1.75, roll: 0.012, wobble: 0.006, lean: 0.03, rate: 0.45 },
  // a float: the current takes it, the hands hardly move it, and it turns about as it goes
  tube: { pull: 1.1, drag2: 0.9, drag1: 0.7, turn: 0.5, half: 0.45, roll: 0.02, wobble: 0.012, lean: 0, rate: 0.8 }
};
export const OPEN_BOATS = Object.keys(FEEL);

// the canoe's paddle: its T-grip at the origin, the shaft down -y and the blade at its foot, flat across z
function canoePaddleGeometry() {
  const blade = new THREE.Shape();
  blade.moveTo(-0.018, -0.95);
  blade.bezierCurveTo(-0.07, -1.0, -0.095, -1.06, -0.095, -1.16);
  blade.lineTo(-0.095, -1.38);
  blade.bezierCurveTo(-0.095, -1.46, -0.05, -1.5, 0, -1.5);
  blade.bezierCurveTo(0.05, -1.5, 0.095, -1.46, 0.095, -1.38);
  blade.lineTo(0.095, -1.16);
  blade.bezierCurveTo(0.095, -1.06, 0.07, -1.0, 0.018, -0.95);
  blade.closePath();
  return mergeGeometries([
    new THREE.CylinderGeometry(0.016, 0.018, 1.0, 10).translate(0, -0.5, 0),
    new THREE.CapsuleGeometry(0.019, 0.085, 4, 10).rotateZ(Math.PI / 2),
    new THREE.ExtrudeGeometry(blade, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.004, bevelSegments: 2, curveSegments: 10 })
      .translate(0, 0, -0.004)
  ].map(flat));
}

// an oar from its oarlock: the shaft out along +x, its handle inboard (-x) and its blade outboard, square across z
const OAR_IN = 0.56, OAR_BLADE = 1.72; // the handle's grip, the blade's middle, from the oarlock
function oarGeometry() {
  const blade = new THREE.Shape();
  blade.moveTo(1.35, -0.025);
  blade.bezierCurveTo(1.45, -0.075, 1.55, -0.085, 1.7, -0.085);
  blade.lineTo(1.98, -0.08);
  blade.bezierCurveTo(2.02, -0.08, 2.03, -0.05, 2.03, 0);
  blade.bezierCurveTo(2.03, 0.05, 2.02, 0.08, 1.98, 0.08);
  blade.lineTo(1.7, 0.085);
  blade.bezierCurveTo(1.55, 0.085, 1.45, 0.075, 1.35, 0.025);
  blade.closePath();
  return mergeGeometries([
    new THREE.CylinderGeometry(0.022, 0.026, 1.95, 10).rotateZ(Math.PI / 2).translate(1.35 - 0.975, 0, 0),
    // the grip, a little thicker, and the leather where the shaft sits in the oarlock
    new THREE.CylinderGeometry(0.019, 0.019, 0.2, 10).rotateZ(Math.PI / 2).translate(-OAR_IN - 0.02, 0, 0),
    new THREE.CylinderGeometry(0.03, 0.03, 0.16, 10).rotateZ(Math.PI / 2).translate(0.02, 0, 0),
    new THREE.ExtrudeGeometry(blade, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.004, bevelSegments: 2, curveSegments: 8 })
      .translate(0, 0, -0.005)
  ].map(flat));
}

// a rowlock: a short pin up out of the gunwale and the U the oar's shaft lies in
function oarlockGeometry() {
  return mergeGeometries([
    new THREE.CylinderGeometry(0.012, 0.012, 0.09, 8).translate(0, 0.01, 0),
    new THREE.TorusGeometry(0.035, 0.008, 6, 12, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(0, 0.09, 0)
  ].map(flat));
}

const wood = () => new THREE.MeshStandardNodeMaterial({ color: 0x9a7048, roughness: 0.6 });
const hullMaterial = (hex) => new THREE.MeshStandardNodeMaterial({ color: hex, roughness: 0.42, side: THREE.DoubleSide });

// Builds the player's `kind` of open boat: its group (to add under the kayak's tilt pivot), what the paddler is posed
// on (`root`, with `seat` in its space), whether they sit as on a chair, where the first-person eye goes, and its stroke
export function buildOpenBoat(kind) {
  const group = new THREE.Group();
  group.name = `Player${kind[0].toUpperCase()}${kind.slice(1)}`;
  const shadowed = () => group.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  if (kind === 'tube') return buildTube(group, shadowed);
  const b = BOATS[kind];
  // (its waterline as the docks' boats float, a little up its sides)
  group.position.y = -0.04;
  const hull = new THREE.Mesh(hullShape(b.L, b.B, b.H, true, 40, 10), hullMaterial(kind === 'canoe' ? 0x2f9e55 : 0xe8e2d4));
  const trim = wood();
  group.add(hull, new THREE.Mesh(seatsGeometry(b.L, b.B, b.H, b.seats, b.benches), new THREE.MeshStandardNodeMaterial({ color: 0x6b5032, roughness: 0.8 })),
    new THREE.Mesh(gunwaleGeometry(b.L, b.B, b.H), trim));
  const seatY = b.H * 0.4 + 0.02;
  const boat = { group, hull, kind, recolor: (hex) => hull.material.color.setHex(hex ?? (kind === 'canoe' ? 0x2f9e55 : 0xe8e2d4)) };
  if (kind === 'canoe') {
    // the paddler on the stern seat, the paddle in both hands
    const paddle = new THREE.Mesh(canoePaddleGeometry(), trim);
    group.add(paddle);
    Object.assign(boat, { root: group, seat: new THREE.Vector3(0, seatY, -b.L * 0.55 + 0.04), chair: true, pov: { z: -b.L * 0.55 + 0.14, y: seatY + 0.92 }, paddle });
    boat.stroke = (k, dt, throttle, turn, effort, sprint, ripple) => canoeStroke(boat, k, dt, throttle, turn, effort, sprint, ripple);
  } else {
    // the rower on the middle bench facing the stern, the oars in their locks just aft of them
    const rower = new THREE.Object3D();
    rower.rotation.y = Math.PI;
    group.add(rower);
    const lockZ = 0.42, t = lockZ / b.L, lockX = b.B * (1 - 0.6 * t * t) - 0.02, lockY = b.H * 0.55 + 0.08 * t ** 3;
    const oars = [], locks = [];
    for (const s of [1, -1]) {
      const lock = new THREE.Mesh(oarlockGeometry(), new THREE.MeshStandardNodeMaterial({ color: 0x8a8d90, roughness: 0.35, metalness: 0.7 }));
      lock.position.set(s * lockX, lockY, lockZ);
      rower.add(lock);
      const oar = new THREE.Mesh(oarGeometry(), trim);
      oar.position.set(s * lockX, lockY + 0.075, lockZ);
      rower.add(oar);
      oars.push(oar); locks.push(oar.position);
    }
    Object.assign(boat, { root: rower, seat: new THREE.Vector3(0, seatY, 0.04), chair: true, pov: { z: 0.22, y: seatY + 0.92 }, oars, locks });
    boat.stroke = (k, dt, throttle, turn, effort, sprint, ripple) => rowStroke(boat, k, dt, throttle, turn, effort, sprint, ripple);
  }
  shadowed();
  return boat;
}

// a river tube: a fat black ring with its valve, the rider down in the hole with their legs over the front
function buildTube(group, shadowed) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.19, 16, 48).rotateX(Math.PI / 2).translate(0, 0.07, 0),
    new THREE.MeshStandardNodeMaterial({ color: 0x18191b, roughness: 0.55 }));
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.06, 8).rotateZ(Math.PI / 2).translate(-0.7, 0.07, 0.12),
    new THREE.MeshStandardNodeMaterial({ color: 0x8a8d90, roughness: 0.35, metalness: 0.7 }));
  group.add(ring, valve);
  shadowed();
  const boat = { group, hull: ring, kind: 'tube', root: group, seat: new THREE.Vector3(0, 0.02, -0.18), chair: false, pov: { z: -0.08, y: 0.98 },
    recolor: (hex) => ring.material.color.setHex(hex ?? 0x18191b) };
  boat.stroke = (k, dt, throttle, turn, effort, sprint, ripple) => tubeStroke(k, dt, throttle, turn, ripple);
  return boat;
}

// The canoe's stroke: on one side at a time, the blade put in up by the paddler's knees, drawn back to the hip and
// out, then carried forward again just over the water, turned flat. Going straight they change sides every few
// strokes; turning, they paddle on the side that brings the bow round. A stroke on one side swings the bow a little
// the other way (`yawKick`), most of it held by the J at the end of each stroke.
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
function canoeStroke(boat, k, dt, throttle, turn, effort, sprint, ripple) {
  const seat = boat.seat;
  k.side ??= -1; k.sideBlend ??= k.side; k.onSide ??= 0;
  k.strokeAmp += ((effort > 0.05 ? 1 : 0) - k.strokeAmp) * Math.min(1, dt * 4);
  const was = frac(k.stroke);
  if (effort > 0.05) k.stroke += dt * TAU * FEEL.canoe.rate * (0.6 + 0.4 * effort) * (1 + 0.3 * sprint) * (throttle < 0 ? -1 : 1);
  const u = frac(k.stroke);
  // a side change once the blade's out of the water
  const want = turn > 0.3 ? -1 : turn < -0.3 ? 1 : k.onSide >= 6 ? -k.side : k.side;
  if (want !== k.side && (u >= 0.5 || effort <= 0.05)) { k.side = want; k.onSide = 0; }
  k.sideBlend += Math.sign(k.side - k.sideBlend) * Math.min(Math.abs(k.side - k.sideBlend), dt * 4);
  const across = Math.abs(k.sideBlend); // under 1 while the paddle's carried over the bow
  const amp = k.strokeAmp;
  let z, y, feather, wet = 0;
  const catchZ = seat.z + 0.85, finishZ = seat.z - 0.1;
  if (u < 0.5) {
    const f = u / 0.5;
    const d = Math.min(1, Math.sin(Math.PI * f) * 2.4) * amp * across;
    z = catchZ + (finishZ - catchZ) * ease(f);
    y = 0.25 - 0.45 * d;
    feather = 0;
    wet = Math.max(0, Math.min(1, (0.05 - y) / 0.25));
  } else {
    const f = (u - 0.5) / 0.5;
    z = finishZ + (catchZ - finishZ) * ease(f);
    y = 0.25 + 0.08 * Math.sin(Math.PI * f);
    feather = Math.sin(Math.PI * f) * Math.PI / 2 * amp;
  }
  // at rest the paddle's held across the gunwales, the blade out over the water
  z += (seat.z + 0.45 - z) * (1 - amp);
  y = Math.max(y, 0.25 + 0.55 * (1 - across));
  const bx = k.sideBlend * 0.52, side = k.side;
  // the blade's middle, and the grip stacked over it, out over the side a little less
  v1.set(bx, y, z);
  v2.set(k.sideBlend * 0.1, seat.y + 0.84 - 0.12 * (1 - amp), z + 0.16 * amp);
  dir.subVectors(v1, v2).normalize();
  boat.paddle.position.copy(v2);
  qa.setFromUnitVectors(DOWN, dir);
  boat.paddle.quaternion.copy(qa.multiply(qb.setFromAxisAngle(Y, feather * side)));
  // the lower hand at the throat on the paddling side, the upper on the grip
  (side > 0 ? k.hands[0] : k.hands[1]).copy(v2).addScaledVector(dir, 0.6);
  (side > 0 ? k.hands[1] : k.hands[0]).copy(v2);
  // (the chest turned toward the paddling side, most at the catch)
  k.twist = side * amp * (0.12 + (u < 0.5 ? 0.2 * (1 - u / 0.5) : 0));
  // the blade in and out
  const into = throttle >= 0 ? was > 0.9 && u < 0.1 : was >= 0.5 && u < 0.5;
  const outOf = throttle >= 0 ? was < 0.5 && u >= 0.5 : was < 0.1 && u > 0.9;
  if (effort > 0.05 && into) {
    k.strokes++; k.onSide++;
    k.strokeSide = side;
    ripple(bx, throttle < 0 ? finishZ : catchZ, 1);
  } else if (effort > 0.05 && outOf) ripple(bx, throttle < 0 ? catchZ : finishZ, 0.6);
  k.yawKick = -side * wet * 0.32 * Math.sign(throttle || 1);
  return { wet, roll: side * wet * 0.84 };
}

// The rowboat's stroke: both oars swept together, the blades squared and buried for the pull and feathered flat back
// over the water; turning, one oar pulls and the other holds or backs water. The rower faces the stern, so the oars are
// posed in their own (turned round) space.
const basisX = new THREE.Vector3(), basisY = new THREE.Vector3(), basisZ = new THREE.Vector3(), m4 = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), AX = new THREE.Vector3(1, 0, 0);
function rowStroke(boat, k, dt, throttle, turn, effort, sprint, ripple) {
  k.oar ??= [0, 0]; k.oarAmp ??= [0, 0];
  let wet = 0;
  // (side 0 the oar on the rower's left, the boat's starboard: it pulls the bow round to the left)
  const drive = [1, -1].map((s) => Math.max(-1, Math.min(1, throttle + s * turn * 0.85)));
  k.strokeAmp += ((effort > 0.05 ? 1 : 0) - k.strokeAmp) * Math.min(1, dt * 3);
  for (let i = 0; i < 2; i++) {
    const s = i ? -1 : 1, d = drive[i], was = frac(k.oar[i]);
    k.oarAmp[i] += ((Math.abs(d) > 0.05 ? 1 : 0) - k.oarAmp[i]) * Math.min(1, dt * 3);
    if (Math.abs(d) > 0.05) k.oar[i] += dt * TAU * FEEL.rowboat.rate * (0.6 + 0.4 * Math.abs(d)) * (1 + 0.25 * sprint) * Math.sign(d);
    const u = frac(k.oar[i]), amp = k.oarAmp[i];
    let a, w = 0, lift;
    if (u < 0.5) {
      const f = u / 0.5;
      a = 0.62 - 1.0 * ease(f);
      w = Math.min(1, Math.sin(Math.PI * f) * 2.6) * amp;
      lift = 0;
    } else {
      const f = (u - 0.5) / 0.5;
      a = -0.38 + 1.0 * ease(f);
      lift = Math.sin(Math.PI * f);
    }
    // at rest the oars lie out level, blades just off the water
    a = a * amp + 0.15 * (1 - amp);
    const pitch = -0.1 - 0.13 * w + 0.05 * lift * amp;
    const feather = (Math.PI / 2) * (1 - w) * (u < 0.5 ? 1 - Math.min(1, Math.sin(Math.PI * u / 0.5) * 4) : 1) * (0.4 + 0.6 * amp);
    // the oar's way out from its lock, in the rower's space (their faces to +z: a blade at the catch is toward the bow)
    basisX.set(s * Math.cos(a) * Math.cos(pitch), Math.sin(pitch), -Math.sin(a) * Math.cos(pitch));
    basisY.copy(UP).addScaledVector(basisX, -basisX.dot(UP)).normalize();
    basisZ.crossVectors(basisX, basisY);
    const oar = boat.oars[i];
    oar.quaternion.setFromRotationMatrix(m4.makeBasis(basisX, basisY, basisZ)).multiply(qb.setFromAxisAngle(AX, feather));
    k.hands[i].copy(boat.locks[i]).addScaledVector(basisX, -OAR_IN);
    wet += w / 2;
    // the blade in and out (the boat's own space is the rower's turned round)
    const bx = -(boat.locks[i].x + basisX.x * OAR_BLADE), bz = -(boat.locks[i].z + basisX.z * OAR_BLADE);
    const into = Math.abs(d) > 0.05 && (d > 0 ? was > 0.9 && u < 0.1 : was >= 0.5 && u < 0.5);
    const outOf = Math.abs(d) > 0.05 && (d > 0 ? was < 0.5 && u >= 0.5 : was < 0.1 && u > 0.9);
    if (into) {
      ripple(bx, bz, 0.9);
      if (i === 0 || Math.abs(drive[0]) <= 0.05) { k.strokes++; k.strokeSide = 0; }
    } else if (outOf) ripple(bx, bz, 0.5);
  }
  // pulling together, the oars keep time
  if (Math.sign(drive[0]) === Math.sign(drive[1]) && Math.abs(drive[0] - drive[1]) < 0.2) {
    const gap = Math.atan2(Math.sin(k.oar[0] - k.oar[1]), Math.cos(k.oar[0] - k.oar[1]));
    k.oar[1] += gap * Math.min(1, dt * 3);
  }
  k.twist = 0;
  k.yawKick = 0;
  return { wet, roll: 0 };
}

// Paddling a tube by hand: a scoop with each hand by turns, out to the side and back under the water, then lifted
// clear; turning, one hand works harder. Left alone the rider leans back, hands on the tube, one trailing now and then.
function tubeStroke(k, dt, throttle, turn, ripple) {
  k.hand ??= [0, Math.PI];
  let wet = 0;
  k.strokeAmp += ((Math.abs(throttle) + Math.abs(turn) > 0.05 ? 1 : 0) - k.strokeAmp) * Math.min(1, dt * 3);
  for (let i = 0; i < 2; i++) {
    const s = i ? -1 : 1, d = Math.max(-1, Math.min(1, throttle - s * turn * 0.9)), was = frac(k.hand[i]);
    if (Math.abs(d) > 0.05) k.hand[i] += dt * TAU * FEEL.tube.rate * Math.sign(d);
    const u = frac(k.hand[i]), amp = Math.abs(d) > 0.05 ? k.strokeAmp : 0;
    let z, y, w = 0;
    if (u < 0.5) {
      const f = u / 0.5;
      z = 0.15 - 0.5 * ease(f);
      w = Math.min(1, Math.sin(Math.PI * f) * 2.5);
      y = 0.12 - 0.2 * w;
    } else {
      const f = (u - 0.5) / 0.5;
      z = -0.35 + 0.5 * ease(f);
      y = 0.12 + 0.12 * Math.sin(Math.PI * f);
    }
    // resting on the tube
    k.hands[i].set(s * (0.48 + 0.16 * amp), 0.24 + (y - 0.24) * amp, -0.12 + (z + 0.12) * amp);
    wet += w * amp / 2;
    if (amp > 0.5 && (d > 0 ? was > 0.9 && u < 0.1 : was >= 0.5 && u < 0.5)) { ripple(s * 0.62, 0.15, 0.45); k.strokes++; k.strokeSide = s; }
  }
  k.twist = 0.15 * Math.sin(k.hand[0] * 0.5) * k.strokeAmp;
  k.yawKick = 0;
  return { wet, roll: 0 };
}
