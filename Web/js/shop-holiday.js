import { Kit, H0 } from './shop-kit-core.js';

// The shops' decorations in the weeks before Christmas (holidays.js), drawn as a kit of furniture is (shop-interiors.js),
// in the room of a business that has them: `garland`, boughs swagged along the head of the window with lights and bows
// in them; `wreath`, hung in the window; `tree@x`, a Christmas tree near the glass at x metres across the room. In the
// nights of Hanukkah, at some: `blue`, blue and white lights; `menorah@x@night@mirrored`, a menorah on a table.
const FIR = [0x1d4a26, 0x245a2d, 0x17401f], BULBS = [[2.4, 0.22, 0.12], [0.2, 1.5, 0.3], [2.4, 1.3, 0.25], [0.3, 0.6, 2.4], [2.2, 1.5, 0.8]];
const WARM = [2.4, 1.6, 0.75];

function bow(K, x, y, z, s = 1) {
  for (const d of [-1, 1]) {
    K.sph(x + d * 0.075 * s, y + 0.015 * s, z, 0.075 * s, 0xb3121f, { ws: 5, hs: 3, sx: 1, sy: 0.6, sz: 0.4 });
    K.box(x + d * 0.04 * s, y - 0.17 * s, z, 0.04 * s, 0.17 * s, 0.012, 0xa10f1b, { rz: d * 0.3 });
  }
  K.sph(x, y, z - 0.01, 0.032 * s, 0xd0202c, { ws: 6, hs: 4 });
}
function garland(K) {
  // five swags between six hooks
  const N = 5, x0 = -H0 + 0.25, w = (H0 * 2 - 0.5) / N, Y = 2.46, z = 0.24;
  let n = 0;
  for (let s = 0; s < N; s++) {
    const at = (t) => [x0 + (s + t) * w, Y - 0.26 * (1 - (2 * t - 1) ** 2)];
    for (let i = 0; i < 12; i++) {
      const [ax, ay] = at(i / 12), [bx, by] = at((i + 1) / 12);
      K.rod(ax, ay, z, bx, by, z, 0.05, FIR[i % 3], { seg: 5 });
      for (let j = 0; j < 2; j++) {
        const a = K.rand() * Math.PI * 2, r = K.range(0.08, 0.13);
        K.rod(ax, ay, z, ax + K.range(-0.06, 0.06) + 0.03, ay + Math.sin(a) * r, z + Math.cos(a) * r * 0.8, 0.018, FIR[(i + j) % 3], { seg: 3 });
      }
      const [mx, my] = at((i + 0.5) / 12);
      K.sph(mx, my - 0.03 + 0.06 * (i % 2), z - 0.06, 0.023, WARM, { ws: 4, hs: 2, glow: 2 });
      if (i % 4 === 2) K.sph(mx, my - 0.09, z - 0.05, 0.042, [0xb01622, 0xc79a2e][n++ % 2], { ws: 6, hs: 4 });
    }
  }
  for (let s = 0; s <= N; s++) bow(K, x0 + s * w, Y, z - 0.08, 1.15);
}
function wreath(K) {
  K.group(0.35, 0.2, 0, () => {
    const Y = 1.86, R = 0.3;
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2, b = ((i + 1) / 26) * Math.PI * 2;
      K.rod(Math.cos(a) * R, Y + Math.sin(a) * R, 0, Math.cos(b) * R, Y + Math.sin(b) * R, 0, 0.062, FIR[i % 3], { seg: 5 });
      for (const d of [-1, 1]) {
        const r = R + d * 0.1, c = a + 0.12;
        K.rod(Math.cos(a) * R, Y + Math.sin(a) * R, 0, Math.cos(c) * r, Y + Math.sin(c) * r, K.range(-0.05, 0.05), 0.02, FIR[(i + 1) % 3], { seg: 3 });
      }
      if (i % 3 === 0) K.sph(Math.cos(a) * R, Y + Math.sin(a) * R, -0.07, 0.032, [0xb01622, 0xc79a2e][i % 2], { ws: 6, hs: 4 });
      if (i % 3 === 1) K.sph(Math.cos(a) * R, Y + Math.sin(a) * R, -0.07, 0.02, WARM, { ws: 5, hs: 3, glow: 2 });
    }
    bow(K, 0, Y - R + 0.02, -0.08, 1.4);
    K.rod(0, Y + R, 0, 0, 2.6, 0, 0.008, 0xb3121f, { seg: 3 });
  });
}
const TREE_Z = 0.82, TREE_R = 0.52;
function tree(K, x) {
  K.group(x, TREE_Z, 0, () => {
    const R = TREE_R, H = 1.95, base = 0.34;
    K.cyl(0, 0, 0, 0.42, 0.03, 0x9c1420, { seg: 14 }); // its skirt
    K.cyl(0, 0.03, 0, 0.17, 0.2, 0x6e4a2a, { seg: 8, r2: 0.2 });
    K.cyl(0, 0.2, 0, 0.05, 0.3, 0x4b3522, { seg: 6 });
    const rows = 9;
    for (let i = 0; i < rows; i++) {
      const f = i / rows, r = R * (1 - f) + 0.06, y = base + f * (H - base);
      K.cyl(0, y, 0, r * 0.82, (H - base) / rows * 1.55, FIR[i % 3], { seg: 11, r2: r * 0.28, open: true });
      const m = Math.round(8 + r * 22);
      for (let j = 0; j < m; j++) {
        const a = (j / m) * Math.PI * 2 + i * 0.7 + K.range(-0.1, 0.1), ca = Math.cos(a), sa = Math.sin(a), q = r * K.range(0.94, 1.1);
        K.rod(ca * r * 0.45, y + 0.15, sa * r * 0.45, ca * q, y - 0.02 + K.range(-0.03, 0.03), sa * q, 0.03, FIR[(i + j) % 3], { seg: 3 });
      }
      const b = Math.max(3, Math.round(r * 17));
      for (let j = 0; j < b; j++) {
        const a = (j / b) * Math.PI * 2 + i * 1.1, rr = r * 0.97, yy = y + 0.04 + 0.05 * ((i + j) % 2);
        K.sph(Math.cos(a) * rr, yy, Math.sin(a) * rr, 0.027, BULBS[(i * 3 + j) % BULBS.length], { ws: 4, hs: 2, glow: 2 });
        if ((j + i) % 2) K.sph(Math.cos(a + 0.3) * rr, y - 0.02, Math.sin(a + 0.3) * rr, 0.042, [0xb01622, 0xc79a2e, 0xc9ced6][(i + j) % 3], { ws: 6, hs: 4 });
      }
    }
    // the star
    for (let i = 0; i < 5; i++) {
      const a = Math.PI / 2 + (i / 5) * Math.PI * 2;
      K.rod(0, H + 0.12, 0, Math.cos(a) * 0.13, H + 0.12 + Math.sin(a) * 0.13, 0, 0.028, [2.4, 1.7, 0.6], { seg: 4, glow: 2 });
    }
    // presents round its foot
    for (let i = 0; i < 4; i++) {
      const a = -2.6 + i * 0.75, s = K.range(0.15, 0.24), px = Math.cos(a) * 0.5, pz = Math.sin(a) * 0.46, c = [0xa8182a, 0x1d5a38, 0xd8cfb8, 0x274a7a][i], ry = K.range(-0.5, 0.5);
      K.box(px, 0, pz, s, s * 0.8, s, c, { ry });
      K.box(px, 0, pz, s * 1.02, s * 0.82, 0.03, i === 2 ? 0xb01622 : 0xe2c15a, { ry });
    }
  });
}
// Hanukkah: strings of blue and white lights along the window's head, with stars in silver and blue hung from them
function blueLights(K) {
  const N = 6, x0 = -H0 + 0.25, w = (H0 * 2 - 0.5) / N, Y = 2.46, z = 0.2, BLUE = [0.12, 0.35, 2.4], WHITE = [1.6, 1.75, 2.1];
  for (let s = 0; s < N; s++) {
    const at = (t) => [x0 + (s + t) * w, Y - 0.16 * (1 - (2 * t - 1) ** 2)];
    for (let i = 0; i < 10; i++) {
      const [ax, ay] = at(i / 10), [bx, by] = at((i + 1) / 10);
      K.rod(ax, ay, z, bx, by, z, 0.008, 0x1d3a8a, { seg: 3 });
      K.sph((ax + bx) / 2, (ay + by) / 2 - 0.03, z, 0.024, i % 2 ? BLUE : WHITE, { ws: 4, hs: 2, glow: 2 });
    }
    const [cx, cy] = at(0.5), R = 0.15, yy = cy - 0.3, col = s % 2 ? 0xc9d2e0 : 0x2450b8;
    K.group(cx, z + 0.03, 0, () => {
      K.rod(0, cy, 0, 0, yy + R, 0, 0.004, 0xc9d2e0, { seg: 3 });
      for (const up of [1, -1]) for (let i = 0; i < 3; i++) {
        const a = Math.PI / 2 * up + i * Math.PI * 2 / 3, b = a + Math.PI * 2 / 3;
        K.rod(Math.cos(a) * R, yy + Math.sin(a) * R, 0.004 * up, Math.cos(b) * R, yy + Math.sin(b) * R, 0.004 * up, 0.014, col, { seg: 4 });
      }
    });
  }
}
// and a menorah on a table under a blue cloth, `n` of its candles lit, dreidels and a dish of gelt by it. `flip`: the
// room is drawn mirrored, and the candles, lit from the right as seen from indoors, are to be all the same
function menorahTable(K, x, n, flip) {
  K.group(x, TREE_Z, 0, () => {
    const T = 0.8, P = 0.085, B = T + 0.02;
    K.box(0, 0, 0, 1.0, T, 0.6, 0x1f3f94);
    K.box(0, T - 0.1, 0, 1.02, 0.11, 0.62, 0xd9dee8);
    K.box(0, T, 0, 1.02, 0.012, 0.62, 0x274aa6);
    const brass = 0xc09a3c;
    K.cyl(0, B, 0, 0.14, 0.04, brass, { seg: 12, r2: 0.06 });
    K.rod(0, B, 0, 0, B + 0.52, 0, 0.017, brass, { seg: 6 });
    for (let i = 1; i <= 4; i++) for (let j = 0; j < 10; j++) {
      const a = Math.PI + (j / 10) * Math.PI, b = Math.PI + ((j + 1) / 10) * Math.PI;
      K.rod(Math.cos(a) * P * i, B + 0.45 + Math.sin(a) * P * i, 0, Math.cos(b) * P * i, B + 0.45 + Math.sin(b) * P * i, 0, 0.013, brass, { seg: 5 });
    }
    for (let s = -4; s <= 4; s++) {
      const k = flip ? (s > 0 ? 4 - s : 3 - s) : s < 0 ? s + 4 : s + 3, lit = s === 0 || k < n, y = B + (s ? 0.45 : 0.52);
      K.cyl(s * P, y, 0, 0.026, 0.02, brass, { seg: 8 });
      K.cyl(s * P, y + 0.015, 0, 0.014, 0.12, s % 2 ? 0xdfe6f2 : 0x3a63c8, { seg: 6 });
      if (lit) K.sph(s * P, y + 0.17, 0, 0.018, [3.0, 1.9, 0.6], { ws: 6, hs: 5, sy: 2, glow: 2 });
    }
    for (const [dx, dz, c] of [[-0.38, -0.16, 0x274aa6], [0.33, -0.2, 0xc9d2e0]]) {
      K.box(dx, T + 0.045, dz, 0.065, 0.065, 0.065, c, { ry: 0.5 });
      K.cyl(dx, T + 0.012, dz, 0.006, 0.035, c, { seg: 5, r2: 0.04 });
      K.cyl(dx, T + 0.11, dz, 0.01, 0.045, c, { seg: 5 });
    }
    K.cyl(0.4, T + 0.012, 0.08, 0.07, 0.03, 0xd9dee8, { seg: 10, r2: 0.1 });
    for (let i = 0; i < 6; i++) K.cyl(0.4 + Math.cos(i) * 0.05, T + 0.035, 0.08 + Math.sin(i) * 0.05, 0.024, 0.01, 0xd8ad3a, { seg: 8, rx: 0.3 });
  });
}
const built = new Map();
function holidayKit(name) {
  let k = built.get(name);
  if (!k) {
    const K = new Kit(name.length * 811 + name.charCodeAt(name.length - 1));
    const [what, x, n, flip] = name.split('@');
    if (what === 'menorah') menorahTable(K, +x, +n, flip === '1'); else if (what === 'blue') blueLights(K); else if (what === 'tree') tree(K, +x); else if (what === 'wreath') wreath(K); else garland(K);
    built.set(name, k = K.build());
  }
  return k;
}
// Where in a kit's room a tree stands clear of its furniture and its people, metres across, or null
const clear = new Map();
function treeSpot(name, kit) {
  if (clear.has(name)) return clear.get(name);
  const p = kit.geometry.getAttribute('position').array, R = TREE_R + 0.06;
  let found = null;
  for (const x of [2.75, 2.2, 1.5, 0.7, 0, -0.8]) {
    let ok = !kit.spots.some((s) => Math.hypot(s.x - x, s.z - TREE_Z) < R + 0.4);
    // (triangles, not only their corners: a long counter has none in its middle)
    for (let i = 0; ok && i < p.length; i += 9) {
      const x0 = Math.min(p[i], p[i + 3], p[i + 6]), x1 = Math.max(p[i], p[i + 3], p[i + 6]);
      const y0 = Math.min(p[i + 1], p[i + 4], p[i + 7]), y1 = Math.max(p[i + 1], p[i + 4], p[i + 7]);
      const z0 = Math.min(p[i + 2], p[i + 5], p[i + 8]), z1 = Math.max(p[i + 2], p[i + 5], p[i + 8]);
      if (y1 < 0.06 || y0 > 2.1 || x0 > x + R || x1 < x - R || z0 > TREE_Z + R || z1 < TREE_Z - R) continue;
      if (x0 <= -H0 + 0.05 && x1 <= -H0 + 0.05 || x0 >= H0 - 0.05) continue; // a side wall
      ok = false;
    }
    if (ok) { found = x; break; }
  }
  clear.set(name, found);
  return found;
}

export { holidayKit, treeSpot };
