import * as THREE from 'three/webgpu';
import { color, smoothstep } from 'three/tsl';
import { cityUniforms } from './tsl-materials.js';
import { groundHeight } from './terrain.js';

// Ann Arbor's gas stations (data/gas-stations.json, Assets/Tools/build-gas-stations.py): a flat white canopy on
// columns over pump islands, a colored band round its edge (plain colors, no brand), its underside lit at night.
// Built in world space at the ground's height and merged into two meshes (the lit panels apart, for their glow).
// Where the city's survey drew the canopy as a building (`replaces`), buildings.js leaves that building out.

const BANDS = [0xc8372d, 0x2457a6, 0x2f8a4a, 0xe08a1e, 0xd0d3d6];
const WHITE = 0xeeeeea, POST = 0xdcdcd8, CONCRETE = 0xa9a8a2, PUMP = 0xd8dadb, SCREEN = 0x1d2329, HOSE = 0x202224;
const CLEAR = 4.9; // the canopy's underside, above the drive

/** The canopy rectangles whose survey building should not be drawn (`all`: every canopy, as for filling a car's
 *  nitrous under one): [{ cx, cz, ux, uz, hl, hw }] */
export function canopyFootprints(data, all = false) {
  const list = (data && data.canopies) || [];
  const out = [];
  for (let i = 0; i < list.length; i += 6) {
    if (!all && !list[i + 5]) continue;
    out.push({ cx: list[i], cz: list[i + 1], ux: Math.cos(list[i + 2]), uz: Math.sin(list[i + 2]),
      hl: list[i + 3] / 2 + 1, hw: list[i + 4] / 2 + 1 });
  }
  return out;
}

/** Cars filling up: a spot either side of each pump island, about two in five taken (parked-cars.js draws them, as
 *  it does the cars in the lots: they can be bumped and taken) */
export function pumpSpots(data) {
  const list = (data && data.canopies) || [];
  const spots = [];
  for (let i = 0; i < list.length; i += 6) {
    const [cx, cz, angle, L, W] = list.slice(i, i + 5);
    const ux = Math.cos(angle), uz = Math.sin(angle), vx = -uz, vz = ux;
    const n = Math.max(1, Math.round(L / 7.5));
    if (W < 4.5) continue;
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) / n * L - L / 2;
      for (const side of [-1, 1]) {
        // (between two islands only one car fits the lane: the next island's near side stays clear)
        if (side < 0 && k > 0 && L / n < 6.2) continue;
        const x = cx + ux * (s + side * 1.95), z = cz + uz * (s + side * 1.95);
        const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
        if (h > 0.42) continue;
        const along = (h * 7 % 1 - 0.5) * 1.2;
        spots.push({ x: x + vx * along, z: z + vz * along, yaw: Math.atan2(vx, vz) + (h * 13 % 1 < 0.5 ? Math.PI : 0), pump: true });
      }
    }
  }
  return spots;
}

export function insideCanopy(footprints, x, z) {
  return footprints.some((f) => {
    const dx = x - f.cx, dz = z - f.cz;
    return Math.abs(dx * f.ux + dz * f.uz) < f.hl && Math.abs(-dx * f.uz + dz * f.ux) < f.hw;
  });
}

function parts() {
  return { pos: [], nor: [], col: [], idx: [] };
}

// A box centred at (x, z), its length along (ux, uz), from y0 to y1
function addBox(p, x, z, ux, uz, len, wid, y0, y1, hex) {
  const c = new THREE.Color(hex); // already linear: three converts a hex color as it's set
  const vx = -uz, vz = ux, hl = len / 2, hw = wid / 2;
  const corner = (a, b) => [x + ux * a * hl + vx * b * hw, z + uz * a * hl + vz * b * hw];
  const q = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  const face = (pts, n) => {
    const o = p.pos.length / 3;
    for (const v of pts) { p.pos.push(...v); p.nor.push(...n); p.col.push(c.r, c.g, c.b); }
    p.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  face(q.map(([a, b]) => [a, y1, b]).reverse(), [0, 1, 0]);
  face(q.map(([a, b]) => [a, y0, b]), [0, -1, 0]);
  for (let i = 0; i < 4; i++) {
    const [ax, az] = q[i], [bx, bz] = q[(i + 1) % 4];
    const ex = bx - ax, ez = bz - az, L = Math.hypot(ex, ez) || 1;
    face([[ax, y0, az], [ax, y1, az], [bx, y1, bz], [bx, y0, bz]], [ez / L, 0, -ex / L]);
  }
}

function mesh(p, material, name) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 3));
  geo.setIndex(p.idx);
  geo.computeBoundingSphere();
  const m = new THREE.Mesh(geo, material);
  m.name = name;
  m.userData.terrain = 'set';
  return m;
}

// A pump in its own frame, standing at its foot on the island, its length along x: the cabinet, its band of the
// station's color on top, a screen on each face and the hoses hung either side
// (the cabinet, or the colored band round its top alone, white to take each pump's own color)
function pumpGeometry(band) {
  const p = parts();
  if (band) addBox(p, 0, 0, 1, 0, 1.0, 0.6, 1.37, 1.67, 0xffffff);
  else {
    addBox(p, 0, 0, 1, 0, 0.95, 0.55, 0, 1.37, PUMP);
    for (const face of [-1, 1]) {
      addBox(p, 0, -face * 0.28, 1, 0, 0.5, 0.02, 0.87, 1.22, SCREEN);
      addBox(p, 0.38, -face * 0.3, 1, 0, 0.08, 0.05, 0.32, 1.12, HOSE);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 3));
  geo.setIndex(p.idx);
  return geo;
}

export function buildGasStations(data) {
  const group = new THREE.Group();
  group.name = 'GasStations';
  const colliders = [];
  const list = (data && data.canopies) || [];
  const solid = parts(), lit = parts();
  const pumps = [], pumpColliders = [];

  for (let i = 0; i < list.length; i += 6) {
    const [cx, cz, angle, L, W] = list.slice(i, i + 5);
    const ux = Math.cos(angle), uz = Math.sin(angle), vx = -uz, vz = ux;
    let g = Infinity;
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      g = Math.min(g, groundHeight(cx + ux * a * L / 2 + vx * b * W / 2, cz + uz * a * L / 2 + vz * b * W / 2));
    }
    const band = BANDS[Math.floor(Math.abs(Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % BANDS.length)];

    // the canopy: a white slab with a colored band round its fascia, and its lit panel beneath
    addBox(solid, cx, cz, ux, uz, L, W, g + CLEAR, g + CLEAR + 0.85, WHITE);
    addBox(solid, cx, cz, ux, uz, L + 0.08, W + 0.08, g + CLEAR + 0.22, g + CLEAR + 0.6, band);
    addBox(lit, cx, cz, ux, uz, L - 0.8, W - 0.8, g + CLEAR - 0.04, g + CLEAR, 0xffffff);

    // pump islands across the canopy, a column in each, a pump either side of it
    const n = Math.max(1, Math.round(L / 7.5));
    const islandLen = Math.min(W - 1.6, 5.4);
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) / n * L - L / 2;
      const x = cx + ux * s, z = cz + uz * s;
      addBox(solid, x, z, vx, vz, islandLen, 1.25, g - 0.3, g + 0.18, CONCRETE);
      addBox(solid, x, z, ux, uz, 0.42, 0.42, g + 0.18, g + CLEAR, POST);
      // the pumps, each standing on its own (pumpsOf, below): a car that hits one fast shears it off its island
      for (const side of [-1, 1]) {
        const px = x + vx * side * islandLen * 0.27, pz = z + vz * side * islandLen * 0.27;
        pumps.push({ x: px, y: g + 0.18, z: pz, vx, vz, band });
        // solid by itself, a thin box: knocked off and thrown, tumbling, by a hit over about 19 mph (knockdowns.js)
        const cs = vx, sn = -vz, hx = 0.5, hz = 0.3;
        const ex = Math.abs(cs) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(cs) * hz;
        const pump = { minX: px - ex, maxX: px + ex, minZ: pz - ez, maxZ: pz + ez, minY: g + 0.1, maxY: g + 1.85,
          obb: { cx: px, cz: pz, hx, hz, cs, sn }, thin: true };
        pump.knock = { kind: 'pump', x: px, z: pz, g: g + 0.18, height: 1.7, r: 0.5, parts: [], down: false };
        pumpColliders.push(pump);
        colliders.push(pump);
      }
      // the island's curb stops a car coming at it slowly, and people (a fast car jumps it, into its pumps); its
      // column, holding up the canopy, stops anything
      const hx = islandLen / 2, hz = 0.65;
      const outer = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
        ({ x: x + vx * a * hx + ux * b * hz, z: z + vz * a * hx + uz * b * hz }));
      const xs = outer.map((p) => p.x), zs = outer.map((p) => p.z);
      colliders.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs),
        minY: g, maxY: g + 0.22, polygon: { outer, holes: [] },
        // (one already over it, slowed on it after shearing a pump, drives on off it rather than being held there)
        stepOn: (px, pz, py, mode, climb) => mode === 'car' && (climb > 0.6 + 0.055 * 7
          || (Math.abs((px - x) * vx + (pz - z) * vz) < hx && Math.abs((px - x) * ux + (pz - z) * uz) < hz)) });
      const col = 0.21 * (Math.abs(ux) + Math.abs(uz));
      colliders.push({ minX: x - col, maxX: x + col, minZ: z - col, maxZ: z + col, minY: g, maxY: g + CLEAR,
        obb: { cx: x, cz: z, hx: 0.21, hz: 0.21, cs: ux, sn: -uz } });
    }
  }
  if (!solid.idx.length) return { group, colliders };

  const solidMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
  // the pumps: one instanced mesh of cabinets and one of their bands, each band its station's color, hidden with the
  // town's other small things beyond a few hundred metres (scene-culling.js cuts them up by square)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const tint = new THREE.Color();
  const cabinets = new THREE.InstancedMesh(pumpGeometry(null), solidMat, pumps.length);
  const bands = new THREE.InstancedMesh(pumpGeometry(true), solidMat, pumps.length);
  pumps.forEach((p, i) => {
    m4.compose(at.set(p.x, p.y, p.z), q.setFromAxisAngle(up, Math.atan2(-p.vz, p.vx)), one);
    cabinets.setMatrixAt(i, m4);
    bands.setMatrixAt(i, m4);
    bands.setColorAt(i, tint.setHex(p.band));
    p.parts = [cabinets, i, bands, i];
  });
  for (const pm of [cabinets, bands]) {
    pm.instanceMatrix.needsUpdate = true;
    pm.computeBoundingSphere();
    pm.castShadow = pm.receiveShadow = true;
    pm.name = 'GasPumps';
    pm.userData.terrain = 'set';
    pm.userData.cullDistance = 400;
    group.add(pm);
  }
  pumps.forEach((p, i) => { pumpColliders[i].knock.parts = p.parts; });
  const body = mesh(solid, solidMat, 'GasStationCanopies');
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // the underside's lights: pale by day, a bright cool white from dusk
  const litMat = new THREE.MeshStandardNodeMaterial({ color: 0xf2f4f5, roughness: 0.4 });
  litMat.emissiveNode = color(0xeef4ff).mul(smoothstep(0.35, 1.3, cityUniforms.uInteriorGlow).mul(2.4).add(0.08));
  const panels = mesh(lit, litMat, 'GasStationLights');
  group.add(panels);
  return { group, colliders };
}
