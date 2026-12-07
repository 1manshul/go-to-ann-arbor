import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BODY_SPECS } from './cars.js';
import { MOTO_SPECS, buildMotoGeometry, createMotoMaterial } from './motorcycles.js';

// Lamp: bicycles carried on cars, in traffic and parked: `rack` 1, a bike upright in a roof rack's tray on crossbars,
// off to the driver's side; 2, a bike hung crossways on a hitch rack behind. A hard enough hit (BIKE_OFF_DV) throws it
// off: it's handed to the bike racks' loose bikes (bike-racks.js toss), which fly, land on their side, and can be
// picked up and ridden. The bike's paint is the bicycle's own (MOTO_SPECS.bicycle.paints), picked by the car.

// (a jolt of more than this, m/s, about 11 mph, throws it: a bike's clamped on, but a rack only holds so much)
const BIKE_OFF_DV = 5;
const PAINTS = MOTO_SPECS.bicycle.paints;
const ROOF = new Set(['suv', 'wagon', 'evsuv', 'minivan', 'sedan', 'evhatch']);
const HITCH = new Set(['suv', 'wagon', 'evsuv', 'minivan', 'evhatch', 'pickup']);

// what car `h` (0..1) of a kind carries (`parked`: fewer, most bikes are taken off at home)
function rackOf(kind, h, parked = false) {
  const roof = ROOF.has(kind) && BODY_SPECS[kind]?.cabin?.roofY, hitch = HITCH.has(kind);
  if (!roof && !hitch) return 0;
  const a = parked ? 0.02 : 0.05, b = parked ? 0.035 : 0.085;
  if (h < a) return roof ? 1 : 2;
  if (h < b) return hitch ? 2 : 1;
  return 0;
}
const bikeHexOf = (h) => PAINTS[Math.floor(h * 997) % PAINTS.length];

// where the bike goes on a car of this kind (its matrix in the car's frame), and the rack's own parts
const PLACES = {};
function placeOf(kind, rack) {
  return PLACES[`${kind}${rack}`] ??= (() => {
    const s = BODY_SPECS[kind];
    if (!s) return null;
    if (rack === 1) {
      const c = s.cabin, top = Math.max(...c.roofY.map((p) => p[1]));
      const front = c.roofFront ?? c.roofY[0][0], rear = c.roofRear ?? c.roofY[c.roofY.length - 1][0];
      const y = top + 0.1, z = (front + rear) / 2, x = Math.min(0.42, c.rail[0] - 0.12);
      return { bike: new THREE.Matrix4().makeTranslation(x, y + 0.02, z), rack: { kind: 'roof', y, front, rear, w: c.rail[0] - 0.04, x } };
    }
    // hung crossways behind on its top tube, its wheels clear of the road
    const z = s.zRear - 0.42;
    const m = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 0.42, z);
    return { bike: m, rack: { kind: 'hitch', z0: s.zRear, z } };
  })();
}

// the rack's parts, black: two crossbars and the tray, or the hitch's bar, mast and arms
const RACKS = {};
function rackGeometry(kind, rack) {
  return RACKS[`${kind}${rack}`] ??= (() => {
    const p = placeOf(kind, rack);
    if (!p) return null;
    const r = p.rack, parts = [];
    const box = (w, h, d, x, y, z) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    if (r.kind === 'roof') {
      const span = r.front - r.rear;
      for (const z of [r.rear + span * 0.18, r.front - span * 0.18]) box(r.w * 2, 0.03, 0.05, 0, r.y - 0.02, z);
      box(0.07, 0.03, 1.7, r.x, r.y + 0.005, (r.front + r.rear) / 2);
      // the fork mount up front and the wheel strap behind
      box(0.06, 0.12, 0.06, r.x, r.y + 0.06, (r.front + r.rear) / 2 + 0.55);
    } else {
      box(0.06, 0.06, 0.32, 0, 0.42, r.z0 - 0.1);
      box(0.06, 0.62, 0.06, 0, 0.73, r.z0 - 0.26);
      for (const x of [-0.22, 0.22]) box(0.04, 0.04, 0.34, x, 0.98, r.z0 - 0.42);
    }
    return mergeGeometries(parts.map((g) => g.toNonIndexed()));
  })();
}

const _rackMat = () => new THREE.MeshStandardNodeMaterial({ color: 0x17181a, metalness: 0.35, roughness: 0.5 });
let rackMat = null;

// Many cars' bikes and racks, drawn again each time their cars are: begin, add each, end
function createCarBikes(group, room) {
  const g = buildMotoGeometry(MOTO_SPECS.bicycle, true);
  g.setAttribute('paintColor', new THREE.InstancedBufferAttribute(new Float32Array(room * 3), 3));
  g.setAttribute('carState', new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4));
  const bikes = new THREE.InstancedMesh(g, createMotoMaterial(null, { parked: true }), room);
  rackMat ??= _rackMat();
  const racks = {};
  const all = [bikes];
  for (const m of all) Object.assign(m, { count: 0, visible: false, frustumCulled: false });
  bikes.castShadow = true;
  bikes.name = 'CarBikes';
  group.add(bikes);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  const rackMesh = (kind, rack) => {
    const key = `${kind}${rack}`;
    if (racks[key]) return racks[key];
    const geo = rackGeometry(kind, rack);
    if (!geo) return null;
    const m = new THREE.InstancedMesh(geo, rackMat, room);
    Object.assign(m, { count: 0, visible: false, frustumCulled: false, name: `CarRack_${key}` });
    m.castShadow = true;
    group.add(m);
    all.push(m);
    return (racks[key] = m);
  };
  return {
    begin() { for (const m of all) m.count = 0; },
    add(kind, rack, hex, matrix, withBike = true) {
      if (!rack) return;
      const p = placeOf(kind, rack), rm = p && rackMesh(kind, rack);
      if (!rm) return;
      if (rm.count < room) rm.setMatrixAt(rm.count++, matrix);
      if (!withBike || bikes.count >= room) return;
      bikes.setMatrixAt(bikes.count, m4.multiplyMatrices(matrix, p.bike));
      col.setHex(hex);
      g.attributes.paintColor.setXYZ(bikes.count++, col.r, col.g, col.b);
    },
    end() {
      for (const m of all) {
        m.visible = m.count > 0;
        if (m.count) m.instanceMatrix.needsUpdate = true;
      }
      if (bikes.count) g.attributes.paintColor.needsUpdate = true;
    }
  };
}

// One car's, as a group in its frame (the player's): its rack, and its bike unless it's been thrown off
function carBikeGroup(kind, rack, hex) {
  const grp = new THREE.Group();
  grp.name = 'CarBike';
  const p = rack && placeOf(kind, rack), geo = p && rackGeometry(kind, rack);
  if (!geo) return grp;
  rackMat ??= _rackMat();
  const r = new THREE.Mesh(geo, rackMat);
  r.castShadow = true;
  grp.add(r);
  if (hex == null) return grp; // (its bike thrown off: the rack alone)
  const b = new THREE.Mesh(buildMotoGeometry(MOTO_SPECS.bicycle, true), createMotoMaterial(hex));
  b.name = 'CarBikeBike';
  b.applyMatrix4(p.bike);
  b.castShadow = true;
  grp.add(b);
  return grp;
}

// where the bike is in the world, on a car drawn at `carMatrix`: its position and its heading, for tossing it off
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _f = new THREE.Vector3();
function bikeOnCar(kind, rack, carMatrix) {
  const p = placeOf(kind, rack);
  if (!p) return null;
  _m.multiplyMatrices(carMatrix, p.bike).decompose(_p, _q, _s);
  _f.set(0, 0, 1).applyQuaternion(_q);
  return { x: _p.x, y: _p.y, z: _p.z, yaw: Math.atan2(_f.x, _f.z) };
}

export { BIKE_OFF_DV, rackOf, bikeHexOf, createCarBikes, carBikeGroup, bikeOnCar };
