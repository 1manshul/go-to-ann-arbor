import { polygonContains, polygonBoxOverlaps } from './building-collision.js';
import { namedFront } from './shop-types.js';

function boxCorners(x, z, w, d, cs, sn) {
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) =>
    ({ x: x + u * cs + v * sn, z: z - u * sn + v * cs }));
}

// Corners alone miss concave notches and holes enclosed by the rectangle.
function containsBox(polygon, x, z, w, d, cs, sn) {
  if (!boxCorners(x, z, w, d, cs, sn).every((p) => polygonContains(polygon, p.x, p.z))) return false;
  const hx = w / 2, hz = d / 2;
  for (const ring of [polygon.outer, ...polygon.holes]) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const ax = (a.x - x) * cs - (a.z - z) * sn, az = (a.x - x) * sn + (a.z - z) * cs;
      const bx = (b.x - x) * cs - (b.z - z) * sn, bz = (b.x - x) * sn + (b.z - z) * cs;
      if (Math.abs(ax) < hx && Math.abs(az) < hz) return false;
      for (const u of [-hx, hx]) {
        const t = (u - ax) / (bx - ax);
        if (t >= 0 && t <= 1 && Math.abs(az + (bz - az) * t) < hz) return false;
      }
      for (const v of [-hz, hz]) {
        const t = (v - az) / (bz - az);
        if (t >= 0 && t <= 1 && Math.abs(ax + (bx - ax) * t) < hx) return false;
      }
    }
  }
  return true;
}

function addBuildingDetails(b, detail, { masonry, rand, neighbours }) {
  const roofY = b.height + 0.22;
  const streetReserves = [];
  const edges = b.polygons.flatMap((polygon) => polygon.outer.map((a, i, ring) => {
    const c = ring[(i + 1) % ring.length], dx = c.x - a.x, dz = c.z - a.z;
    const length = Math.hypot(dx, dz);
    return { x: (a.x + c.x) / 2, z: (a.z + c.z) / 2, nx: dz / length, nz: -dx / length, length, polygon };
  })).filter((edge) => edge.length >= 4).sort((a, b) => b.length - a.length);
  if (!edges.length || b.height < 6) return streetReserves;

  function blocked(x, z, w, d, cs, sn, roof = false) {
    return neighbours.some((r) => (!roof || (r.polygons !== b.polygons && (r.height ?? Infinity) > roofY - 0.1))
      && r.polygons.some((p) => polygonBoxOverlaps(p, x, z, w / 2, d / 2, cs, sn)));
  }

  if (masonry) {
    for (const e of edges.slice(0, 16)) {
      const x = e.x - e.nx * 0.1, z = e.z - e.nz * 0.1;
      const cs = -e.nz, sn = -e.nx;
      if (blocked(x, z, e.length - 0.1, 0.65, cs, sn, true)) continue;
      detail.cornices.push({ x, y: roofY, z, w: e.length - 0.1, h: 0.55, d: 0.65, ry: Math.atan2(sn, cs) });
    }
  }

  const ringArea = (ring) => Math.abs(ring.reduce((n, a, i) => {
    const c = ring[(i + 1) % ring.length];
    return n + a.x * c.z - c.x * a.z;
  }, 0));
  const area = (p) => ringArea(p.outer) - p.holes.reduce((n, ring) => n + ringArea(ring), 0);
  const polygon = b.polygons.reduce((a, c) => area(a) > area(c) ? a : c);
  const edge = edges.find((e) => e.polygon === polygon);
  if (edge) {
    const cs = -edge.nz, sn = -edge.nx, ry = Math.atan2(sn, cs);
    const us = polygon.outer.map((p) => (p.x - b.cx) * cs - (p.z - b.cz) * sn);
    const vs = polygon.outer.map((p) => (p.x - b.cx) * sn + (p.z - b.cz) * cs);
    const minU = Math.min(...us), maxU = Math.max(...us), minV = Math.min(...vs), maxV = Math.max(...vs);
    const occupied = [];
    function roofSpot(w, d) {
      if (maxU - minU < w + 1 || maxV - minV < d + 1) return null;
      for (let i = 0; i < 8; i++) {
        const u = minU + w / 2 + 0.5 + rand() * (maxU - minU - w - 1);
        const v = minV + d / 2 + 0.5 + rand() * (maxV - minV - d - 1);
        const x = b.cx + u * cs + v * sn, z = b.cz - u * sn + v * cs;
        if (!containsBox(polygon, x, z, w + 0.6, d + 0.6, cs, sn) || blocked(x, z, w, d, cs, sn, true)
          || occupied.some((p) => polygonBoxOverlaps(p, x, z, w / 2 + 0.3, d / 2 + 0.3, cs, sn))) continue;
        occupied.push({ outer: boxCorners(x, z, w, d, cs, sn), holes: [] });
        return { x, y: roofY, z, ry };
      }
      return null;
    }
    // Lamp: no rooftop wooden water tanks (New York's, guessed at here: Ann Arbor's roofs don't have them); the spot
    // is still taken, so the units after stand where they did
    if (masonry && b.height >= 14 && rand() < 0.04) roofSpot(4, 4);
    if (rand() < 0.35) {
      const w = 2.4 + rand() * 2.6, d = 2.4 + rand() * 2.6, spot = roofSpot(w, d);
      if (spot) detail.hvacUnits.push({ ...spot, w, d, h: masonry ? 2.4 : 3.4 });
    }
  }

  // Lamp: a canvas awning only where the shop's street photo shows one (data/building-looks.json): one over each
  // shopfront bay (7.5 m, as createStorefront lays them out) of its longest open street wall, sloping down to the street
  if (b.storefronts && (b.shopLook >> 3 & 3) === 2) {
    const colorIdx = Math.abs(Math.floor(b.cx * 7 + b.cz * 13)) % 5;
    const e = edges.find((e) => !blocked(e.x + e.nx * 1.2, e.z + e.nz * 1.2, 2, e.length * 0.8, e.nx, -e.nz));
    if (e) {
      const bays = Math.max(1, Math.round(e.length / 7.5)), bay = e.length / bays;
      for (let k = 0; k < bays; k++) {
        const u = (k + 0.5) * bay - e.length / 2, x = e.x - e.nz * u, z = e.z + e.nx * u;
        const awning = { x: x + e.nx * 0.75, y: 3.05, z: z + e.nz * 0.75, w: 1.5, h: 0.12, d: bay - 0.7,
          ry: Math.atan2(-e.nz, e.nx), tilt: -0.32, colorIdx, seen: true };
        // its valance: a flap of the same canvas hanging from its street edge, where the shop's name is lettered
        // (shop-signs.js, which finds the awning by `canopy`)
        const out = 0.75 + 0.75 * Math.cos(0.32), drop = 0.75 * Math.sin(0.32);
        awning.canopy = { out, top: 3.05 - drop + 0.05, height: 0.4 };
        detail.awnings.push(awning, { x: x + e.nx * out, y: 3.05 - drop + 0.05 - 0.2, z: z + e.nz * out, w: 0.03, h: 0.4, d: bay - 0.7,
          ry: awning.ry, tilt: 0, colorIdx, seen: true });
      }
    }
  }

  // Lamp: no sidewalk scaffold sheds (New York's, guessed at here, not Ann Arbor's) and no canvas awnings (Ann Arbor's
  // storefronts show their glass and their own signs: shop-signs.js); their draws are kept as they were, so everything
  // after stands where it did
  let shedSpot = false;
  for (const e of edges) {
    const segments = Math.floor(e.length / 10);
    for (let i = 0; i < segments; i++) {
      if (rand() > 0.22) continue;
      const u = ((i + 0.5) / segments - 0.5) * e.length, d = Math.min(8.5, e.length / segments - 1.6);
      const x = e.x - e.nz * u, z = e.z + e.nx * u, cs = e.nx, sn = -e.nz;
      if (blocked(x + e.nx * 2.65, z + e.nz * 2.65, 5.2, d + 0.4, cs, sn)) continue;
      if (!shedSpot && rand() < 0.06) {
        if (!namedFront(e.x, e.z, e.nx, e.nz, e.length / 2 + 1)) shedSpot = true;
        continue;
      }
      rand();
    }
  }
  return streetReserves;
}

export { addBuildingDetails };
