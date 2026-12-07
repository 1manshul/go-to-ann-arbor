// Spray-paint lettering for the bridges' graffiti (rail-bridge-art.js): each letter a skeleton of strokes as a writer
// builds it, painted in the ways writers do: a handstyle tag (one thin can line, slanted and flowing, flourished and
// dripping), a throw-up (fat round letters, one fill, an outline), a wildstyle piece (sharp interlocking letters with
// arrows and extensions, a fade, highlights, cuts, a 3D shadow, a second outline and a cloud behind), a blockbuster
// (big square letters), and the roller buff that paints them out.

// [width, strokes]: points across 0..1 of the letter's width and down 0..1 of its height
const G = {
  A: [0.9, [[[0, 1], [0.5, 0], [1, 1]], [[0.2, 0.64], [0.8, 0.64]]]],
  B: [0.8, [[[0, 1], [0, 0], [0.68, 0], [0.95, 0.2], [0.68, 0.46], [0, 0.46]], [[0.68, 0.46], [1, 0.72], [0.72, 1], [0, 1]]]],
  C: [0.8, [[[1, 0.14], [0.74, 0], [0.26, 0], [0, 0.26], [0, 0.74], [0.26, 1], [0.74, 1], [1, 0.86]]]],
  D: [0.82, [[[0, 0], [0, 1], [0.6, 1], [1, 0.7], [1, 0.3], [0.6, 0], [0, 0]]]],
  E: [0.7, [[[1, 0], [0, 0], [0, 1], [1, 1]], [[0, 0.5], [0.78, 0.5]]]],
  F: [0.68, [[[1, 0], [0, 0], [0, 1]], [[0, 0.5], [0.78, 0.5]]]],
  G: [0.86, [[[1, 0.16], [0.74, 0], [0.26, 0], [0, 0.26], [0, 0.74], [0.26, 1], [0.78, 1], [1, 0.8], [1, 0.56], [0.55, 0.56]]]],
  H: [0.8, [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]]],
  I: [0.22, [[[0.5, 0], [0.5, 1]]]],
  J: [0.7, [[[1, 0], [1, 0.74], [0.74, 1], [0.26, 1], [0, 0.8]]]],
  K: [0.8, [[[0, 0], [0, 1]], [[1, 0], [0, 0.58]], [[0.32, 0.4], [1, 1]]]],
  L: [0.66, [[[0, 0], [0, 1], [0.95, 1]]]],
  M: [1.0, [[[0, 1], [0, 0], [0.5, 0.56], [1, 0], [1, 1]]]],
  N: [0.86, [[[0, 1], [0, 0], [1, 1], [1, 0]]]],
  O: [0.9, [[[0.3, 0], [0.7, 0], [1, 0.3], [1, 0.7], [0.7, 1], [0.3, 1], [0, 0.7], [0, 0.3], [0.3, 0]]]],
  P: [0.76, [[[0, 1], [0, 0], [0.74, 0], [1, 0.25], [0.74, 0.5], [0, 0.5]]]],
  Q: [0.9, [[[0.3, 0], [0.7, 0], [1, 0.3], [1, 0.7], [0.7, 1], [0.3, 1], [0, 0.7], [0, 0.3], [0.3, 0]], [[0.6, 0.72], [1.05, 1.1]]]],
  R: [0.8, [[[0, 1], [0, 0], [0.72, 0], [1, 0.24], [0.72, 0.48], [0, 0.48]], [[0.42, 0.48], [1, 1]]]],
  S: [0.78, [[[1, 0.12], [0.74, 0], [0.26, 0], [0, 0.22], [0.26, 0.47], [0.74, 0.53], [1, 0.78], [0.74, 1], [0.26, 1], [0, 0.88]]]],
  T: [0.8, [[[0, 0], [1, 0]], [[0.5, 0], [0.5, 1]]]],
  U: [0.82, [[[0, 0], [0, 0.74], [0.26, 1], [0.74, 1], [1, 0.74], [1, 0]]]],
  V: [0.86, [[[0, 0], [0.5, 1], [1, 0]]]],
  W: [1.15, [[[0, 0], [0.24, 1], [0.5, 0.42], [0.76, 1], [1, 0]]]],
  X: [0.86, [[[0, 0], [1, 1]], [[1, 0], [0, 1]]]],
  Y: [0.86, [[[0, 0], [0.5, 0.5], [1, 0]], [[0.5, 0.5], [0.5, 1]]]],
  Z: [0.8, [[[0, 0], [1, 0], [0, 1], [1, 1]]]],
  2: [0.76, [[[0, 0.2], [0.26, 0], [0.74, 0], [1, 0.22], [1, 0.4], [0, 1], [1, 1]]]],
  3: [0.76, [[[0, 0.1], [0.26, 0], [0.72, 0], [1, 0.22], [0.7, 0.47], [0.34, 0.47]], [[0.7, 0.47], [1, 0.72], [0.74, 1], [0.26, 1], [0, 0.9]]]],
  4: [0.8, [[[0.76, 1], [0.76, 0], [0, 0.7], [1, 0.7]]]],
  7: [0.72, [[[0, 0], [1, 0], [0.36, 1]]]]
};

// writers' names and crews as they'd sign them (made for the game, no one's in particular), and the area code
export const NAMES = ['SEKO', 'RUMA', 'KORE', 'DUSK', 'VEKS', 'MOSE', 'ORKA', 'ZEST', 'ELMS', 'SPEK', 'FUME', 'BOLT',
  'TAKE', 'NOVA', 'KRAV', 'OMEN', 'SLOE', 'REBS', 'WANE', 'DROP', 'HUSK', 'TORN', 'MAKS', 'YUMA', 'JUKE', 'SKAR',
  'TEMS', 'PHOE', 'ROAM', 'KEMO', 'NERV', 'BLAS', 'GRIM', 'SOTA', 'WEKS', 'DAZE', 'LUXE', 'MERO', 'OKUR', 'VIBE', 'ZORK',
  'HEMS', 'ASKE', 'TROY', 'QUAD', 'FAKO'];
export const CREWS = ['TFK', 'BMC', 'A2K', 'DRS', 'KWS', '734'];
export const pick = (R, a) => a[Math.floor(R() * a.length)];
// the names shuffled, dealt one after another, so a wall doesn't carry one twice
export const deck = (R) => { const a = [...NAMES].sort(() => R() - 0.5); let i = 0; return () => a[i++ % a.length]; };

// how each kind of letter is built: stroke weight (of the height), joins, width, spacing, how much each letter
// wanders (scale, up and down, turned), slant, a hand's wobble, how often a stroke runs on past its letter and how
// often that ends in an arrow, and whether the strokes are drawn as curves
const STYLES = {
  wild: { weight: 0.15, join: 'miter', wide: 0.9, gap: -0.05, jScale: 0.25, jY: 0.2, jRot: 0.35, slant: 0.12, wobble: 0, ext: 0.45, arrow: 0.6, smooth: false },
  block: { weight: 0.24, join: 'miter', wide: 1.05, gap: 0.0, jScale: 0.06, jY: 0.06, jRot: 0.07, slant: 0.05, wobble: 0, ext: 0.1, arrow: 0.6, smooth: false },
  bubble: { weight: 0.3, join: 'round', wide: 0.85, gap: -0.14, jScale: 0.15, jY: 0.12, jRot: 0.18, slant: 0.1, wobble: 0.03, ext: 0, arrow: 0, smooth: true },
  hand: { weight: 0.07, join: 'round', wide: 0.55, gap: 0.03, jScale: 0.22, jY: 0.1, jRot: 0.14, slant: 0.32, wobble: 0.07, ext: 0.22, arrow: 0, smooth: true }
};

// the word's strokes about its middle (x from 0 at its left, y from 0 at its middle), its arrows and width
function layout(word, h, st, R) {
  const strokes = [], arrows = [], low = [];
  let x = 0;
  for (const ch of word) {
    if (ch === ' ') { x += h * 0.45; continue; }
    const g = G[ch];
    if (!g) continue;
    const lh = h * (1 + (R() - 0.5) * st.jScale), w = g[0] * lh * st.wide;
    const cx = x + w / 2, cy = (R() - 0.5) * st.jY * h, rot = (R() - 0.5) * st.jRot, cs = Math.cos(rot), sn = Math.sin(rot);
    const wob = st.wobble * h;
    const tf = ([px, py]) => {
      let lx = (px - 0.5) * w, ly = (py - 0.5) * lh;
      lx -= ly * st.slant;
      if (wob) { lx += (R() - 0.5) * wob; ly += (R() - 0.5) * wob; }
      return [cx + lx * cs - ly * sn, cy + lx * sn + ly * cs];
    };
    for (const s of g[1]) {
      const pts = s.map(tf);
      for (let i = 0; i < s.length; i++) if (s[i][1] > 0.85) low.push(pts[i]);
      // a stroke running on past its letter, bending, now and then into an arrow
      if (st.ext && R() < st.ext) {
        const end = R() < 0.6, a = end ? pts[pts.length - 1] : pts[0], b = end ? pts[pts.length - 2] : pts[1];
        let dx = a[0] - b[0], dy = a[1] - b[1];
        const L = Math.hypot(dx, dy) || 1, bend = (R() - 0.5) * 1.4;
        dx /= L; dy /= L;
        const ndx = dx * Math.cos(bend) - dy * Math.sin(bend), ndy = dx * Math.sin(bend) + dy * Math.cos(bend);
        const len = h * (0.14 + R() * 0.24), tip = [a[0] + ndx * len, a[1] + ndy * len];
        if (end) pts.push(tip); else pts.unshift(tip);
        if (R() < st.arrow) arrows.push([tip, [ndx, ndy]]);
      }
      strokes.push(pts);
    }
    x += w + st.gap * h;
  }
  return { strokes, arrows, low, width: Math.max(1, x - st.gap * h) };
}

function pathOf(strokes, smooth, dx, dy, k) {
  const p = new Path2D();
  for (const s of strokes) {
    const q = s.map(([x, y]) => [dx + x * k, dy + y]);
    p.moveTo(q[0][0], q[0][1]);
    if (!smooth || q.length < 3) for (let i = 1; i < q.length; i++) p.lineTo(q[i][0], q[i][1]);
    else {
      for (let i = 1; i < q.length - 1; i++) p.quadraticCurveTo(q[i][0], q[i][1], (q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2);
      p.lineTo(q[q.length - 1][0], q[q.length - 1][1]);
    }
  }
  return p;
}
function arrowPath(arrows, a, dx, dy, k) {
  const p = new Path2D();
  for (const [[x, y], [ux, uy]] of arrows) {
    const X = dx + x * k, Y = dy + y;
    p.moveTo(X + ux * a * 1.2, Y + uy * a * 1.2);
    p.lineTo(X - ux * a * 0.25 - uy * a, Y - uy * a * 0.25 + ux * a);
    p.lineTo(X - ux * a * 0.25 + uy * a, Y - uy * a * 0.25 - ux * a);
    p.closePath();
  }
  return p;
}

// two scratch canvases a piece is built on before it goes on the wall
const SCR = [];
function scratch(i, w, h) {
  let s = SCR[i];
  if (!s) s = SCR[i] = document.createElement('canvas');
  if (s.width < w || s.height < h) { s.width = Math.max(s.width, w); s.height = Math.max(s.height, h); }
  const c = s.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.shadowBlur = 0; c.setLineDash([]);
  c.clearRect(0, 0, s.width, s.height);
  return [s, c];
}

// A piece: `word` from x along its middle line y, h tall. o: style ('wild' | 'block' | 'bubble'), fill (colours, faded
// one into the next), fade ('v' down it or 'h' along it), outline, ow (its width), outer (a second outline), shadow (the
// 3D's colour) and depth, cloud (a colour sprayed behind), pattern ('bubbles' | 'streaks' | 'slash' | 'split') and
// patternColor, shine (the highlights' colour), drips and dripColor, maxW (squeezed to it), alpha, rot.
// Returns the x it ends at.
export function piece(c, x, y, h, word, R, o) {
  const st = { ...STYLES[o.style || 'wild'], ...(o.st || {}) };
  const L = layout(word, h, st, R);
  const k = o.maxW ? Math.min(1, o.maxW / L.width) : 1;
  const sw = st.weight * h, ow = o.ow ?? h * 0.045, oo = o.outer ? h * 0.035 : 0;
  const depth = o.shadow ? (o.depth ?? 0.08) * h : 0;
  const pad = Math.ceil(sw / 2 + ow + oo + depth + h * (o.cloud ? 0.5 : 0.4));
  const PW = Math.ceil(L.width * k + pad * 2), PH = Math.ceil(h * 1.4 + pad * 2);
  const [off, g] = scratch(0, PW, PH), [fc, f] = scratch(1, PW, PH);
  const ox = pad, oy = PH / 2;
  const path = pathOf(L.strokes, st.smooth, ox, oy, k), ar = arrowPath(L.arrows, sw * 1.1, ox, oy, k);
  const line = (cx, w) => { cx.lineWidth = w; cx.lineJoin = st.join; cx.lineCap = st.join === 'round' ? 'round' : 'butt'; cx.miterLimit = 2.2; };
  const body = (cx, w, col) => { cx.strokeStyle = col; cx.fillStyle = col; line(cx, w); cx.stroke(path); if (L.arrows.length) { cx.lineWidth = Math.max(0, w - sw); cx.lineJoin = 'miter'; cx.fill(ar); if (cx.lineWidth > 0) cx.stroke(ar); } };
  // a cloud sprayed behind it, soft at its edge, bubbling over the top
  if (o.cloud) {
    g.save(); g.shadowColor = o.cloud; g.shadowBlur = h * 0.08;
    g.strokeStyle = g.fillStyle = o.cloud; g.lineWidth = sw + h * 0.5; g.lineJoin = g.lineCap = 'round'; g.stroke(path);
    for (let i = 0; i < 10; i++) {
      const s = pick(R, L.strokes), q = pick(R, s);
      g.beginPath(); g.arc(ox + q[0] * k, oy + q[1] - h * 0.2, h * (0.15 + R() * 0.2), 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }
  // the 3D: the letters' outline run out down and to the right, its own edge outlined
  if (depth) {
    const W3 = sw + 2 * ow;
    g.save(); g.translate(depth * 0.75, depth); body(g, W3 + h * 0.025, o.outline); g.restore();
    for (let d = depth; d > 0; d -= 1.5) { g.save(); g.translate(d * 0.75, d); body(g, W3, o.shadow); g.restore(); }
  }
  if (o.outer) body(g, sw + 2 * ow + 2 * oo, o.outer);
  // the outline, a little overspray at its edge
  g.save(); g.shadowColor = o.outline; g.shadowBlur = h * 0.025; body(g, sw + 2 * ow, o.outline); g.restore();
  // the fill, on its own canvas: the letters' shape, the fade sprayed into it, its pattern, highlights and cuts
  body(f, sw, '#ffffff');
  f.globalCompositeOperation = 'source-in';
  const fill = o.fill, fw = L.width * k;
  const gr = o.fade === 'h' ? f.createLinearGradient(ox, 0, ox + fw, 0) : f.createLinearGradient(0, oy - h * 0.6, 0, oy + h * 0.6);
  fill.forEach((col, i) => gr.addColorStop(fill.length > 1 ? i / (fill.length - 1) : 0, col));
  f.fillStyle = gr; f.fillRect(0, 0, PW, PH);
  f.globalCompositeOperation = 'source-atop';
  const pc = o.patternColor || '#ffffff';
  if (o.pattern === 'bubbles') {
    f.fillStyle = pc;
    for (let i = 0; i < 26; i++) { f.beginPath(); f.arc(ox + R() * fw, oy + (R() - 0.5) * h * 1.2, h * (0.025 + R() * 0.08), 0, Math.PI * 2); f.fill(); }
  } else if (o.pattern === 'streaks') {
    // a second colour sprayed down into the fill in soft runs
    for (let i = 0; i < Math.round(fw / (h * 0.12)); i++) {
      const sx = ox + R() * fw, y0 = oy - h * (0.7 - R() * 0.5), len = h * (0.4 + R() * 0.8), w = h * (0.04 + R() * 0.08);
      const sg = f.createLinearGradient(0, y0, 0, y0 + len);
      sg.addColorStop(0, 'rgba(0,0,0,0)'); sg.addColorStop(0.35, pc); sg.addColorStop(1, 'rgba(0,0,0,0)');
      f.globalAlpha = 0.18 + R() * 0.3; f.fillStyle = sg; f.filter = `blur(${Math.max(1, w * 0.3)}px)`;
      f.fillRect(sx, y0, w, len);
    }
    f.filter = 'none'; f.globalAlpha = 1;
  } else if (o.pattern === 'slash') {
    f.strokeStyle = pc; f.lineWidth = h * 0.05;
    for (let sx = ox - h; sx < ox + fw + h; sx += h * (0.22 + R() * 0.2)) { f.beginPath(); f.moveTo(sx, oy - h); f.lineTo(sx + h * 0.7, oy + h); f.stroke(); }
  } else if (o.pattern === 'split') {
    f.fillStyle = pc; f.beginPath(); f.moveTo(0, PH);
    const ph = R() * 6, amp = h * 0.06;
    for (let sx = 0; sx <= PW; sx += 8) f.lineTo(sx, oy + h * 0.08 + Math.sin(sx / h * 4 + ph) * amp);
    f.lineTo(PW, PH); f.fill();
  }
  // the can's grain in the fill
  for (let i = 0; i < fw * h / 40; i++) { f.fillStyle = R() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.1)'; f.fillRect(ox + R() * fw, oy + (R() - 0.5) * h * 1.3, 1 + R() * 1.5, 1 + R() * 1.5); }
  // highlights: a short stroke of light inside a stroke's top or left edge, on most strokes
  const shine = o.shine || 'rgba(255,255,255,0.9)';
  f.strokeStyle = shine; f.lineCap = 'round'; f.lineWidth = Math.max(1.5, sw * 0.13);
  for (const s of L.strokes) {
    if (R() < 0.3) continue;
    const j = Math.floor(R() * (s.length - 1)), a = s[j], b = s[j + 1];
    let nx = -(b[1] - a[1]), ny = (b[0] - a[0]) * k; const n = Math.hypot(nx, ny) || 1; nx /= n; ny /= n;
    if (ny > 0 || (ny === 0 && nx > 0)) { nx = -nx; ny = -ny; } // toward the top (or left)
    const t0 = R() * 0.5, t1 = t0 + 0.15 + R() * 0.3, off = sw * 0.28;
    const P = (t) => [ox + (a[0] + (b[0] - a[0]) * t) * k + nx * off, oy + a[1] + (b[1] - a[1]) * t + ny * off];
    f.beginPath(); f.moveTo(...P(t0)); f.lineTo(...P(Math.min(1, t1))); f.stroke();
  }
  if (st.join === 'miter' && o.cuts !== false) {
    // cuts: thin breaks across the strokes in the outline's colour
    f.strokeStyle = o.outline; f.lineWidth = Math.max(1.5, ow * 0.5); f.lineCap = 'butt';
    for (let i = 0; i < 2 + L.strokes.length / 3; i++) {
      const s = pick(R, L.strokes), j = Math.floor(R() * (s.length - 1)), t = R();
      const a = s[j], b = s[j + 1], px = ox + (a[0] + (b[0] - a[0]) * t) * k, py = oy + a[1] + (b[1] - a[1]) * t;
      let nx = -(b[1] - a[1]), ny = (b[0] - a[0]) * k; const n = Math.hypot(nx, ny) || 1; nx /= n; ny /= n;
      const sk = (R() - 0.5) * 0.8;
      f.beginPath(); f.moveTo(px - nx * sw - ny * sk * sw, py - ny * sw + nx * sk * sw); f.lineTo(px + nx * sw, py + ny * sw); f.stroke();
    }
  }
  f.globalCompositeOperation = 'source-over';
  g.drawImage(fc, 0, 0, PW, PH, 0, 0, PW, PH);
  // a glint or two: four-pointed stars at the letters' upper corners
  if (o.sparkle !== false) {
    g.fillStyle = shine;
    for (let i = 0; i < 1 + Math.floor(R() * 2); i++) {
      const s = pick(R, L.strokes), q = s[0], sx = ox + q[0] * k, sy = oy + q[1], r = h * (0.05 + R() * 0.04);
      g.beginPath(); g.moveTo(sx, sy - r); g.lineTo(sx + r * 0.18, sy - r * 0.18); g.lineTo(sx + r, sy); g.lineTo(sx + r * 0.18, sy + r * 0.18);
      g.lineTo(sx, sy + r); g.lineTo(sx - r * 0.18, sy + r * 0.18); g.lineTo(sx - r, sy); g.lineTo(sx - r * 0.18, sy - r * 0.18); g.fill();
    }
  }
  // drips off the letters' feet
  const nd = o.drips ?? 3;
  g.lineCap = 'round';
  for (let i = 0; i < nd && L.low.length; i++) {
    const q = pick(R, L.low), dx = ox + (q[0] + (R() - 0.5) * sw) * k, dy = oy + q[1] + sw * 0.3;
    const len = h * (0.06 + R() * 0.32), w = Math.max(1.5, h * (0.01 + R() * 0.012));
    g.strokeStyle = g.fillStyle = o.dripColor || (R() < 0.5 ? o.outline : fill[fill.length - 1]);
    g.lineWidth = w; g.beginPath(); g.moveTo(dx, dy); g.lineTo(dx + (R() - 0.5) * 2, dy + len); g.stroke();
    g.beginPath(); g.arc(dx, dy + len, w * 0.8, 0, Math.PI * 2); g.fill();
  }
  c.save();
  c.globalAlpha = o.alpha ?? 1;
  c.translate(x + fw / 2, y); c.rotate(o.rot || 0);
  c.drawImage(off, 0, 0, PW, PH, -PW / 2, -PH / 2, PW, PH);
  c.restore();
  return x + fw;
}

// A tag: one thin line of a can, slanted and flowing, often underlined, the can held still long enough here and there
// to drip. o: color, weight (of the height), maxW, alpha, drips. Returns the x it ends at.
export function handstyle(c, x, y, h, word, R, o = {}) {
  const st = { ...STYLES.hand, ...(o.st || {}) };
  const L = layout(word, h, st, R);
  const k = o.maxW ? Math.min(1, o.maxW / L.width) : 1, fw = L.width * k;
  const p = pathOf(L.strokes, true, x, y, k);
  c.save();
  c.globalAlpha = o.alpha ?? 0.95;
  c.strokeStyle = c.fillStyle = o.color || '#151515';
  c.lineWidth = Math.max(1.3, h * (o.weight ?? st.weight)); c.lineCap = c.lineJoin = 'round';
  c.shadowColor = o.color || '#151515'; c.shadowBlur = Math.max(1, h * 0.04);
  c.stroke(p);
  if (R() < (o.underline ?? 0.55)) {
    const yy = y + h * 0.62;
    c.beginPath(); c.moveTo(x - h * 0.1, yy + h * 0.06);
    c.quadraticCurveTo(x + fw * 0.5, yy - h * 0.14, x + fw + h * 0.35, yy + (R() - 0.5) * h * 0.25); c.stroke();
  }
  c.shadowBlur = 0;
  const lw = c.lineWidth;
  for (let i = 0; i < (o.drips ?? Math.floor(R() * 4)); i++) {
    const s = pick(R, L.strokes), q = pick(R, s), dx = x + q[0] * k, dy = y + q[1], len = h * (0.08 + R() * 0.35);
    c.lineWidth = lw * 0.6; c.beginPath(); c.moveTo(dx, dy); c.lineTo(dx + (R() - 0.5) * 1.5, dy + len); c.stroke();
    c.beginPath(); c.arc(dx, dy + len, lw * 0.45, 0, Math.PI * 2); c.fill();
  }
  c.restore();
  return x + fw;
}

// A throw-up: fat round letters, one fill and an outline, done fast
export function throwUp(c, x, y, h, word, R, o) {
  return piece(c, x, y, h, word, R, { style: 'bubble', ow: h * 0.05, drips: 2 + Math.floor(R() * 3), cuts: false, ...o });
}

// A patch painted out with a roller, pass over pass, its edges ragged and its laps showing. o: alpha, roller (a pass's
// width in pixels), streaks (runs down it, as grey over steel does), soft (sprayed out instead, a soft edge)
export function buff(c, x, y, w, h, color, R, o = {}) {
  c.save();
  c.globalAlpha = o.alpha ?? 0.95;
  if (o.soft) { c.shadowColor = color; c.shadowBlur = Math.min(w, h) * 0.15; }
  c.fillStyle = color;
  const rows = Math.max(1, Math.round(h / (o.roller ?? 40))), rh = h / rows;
  for (let j = 0; j < rows; j++) {
    const yy = y + j * rh, x0 = x + (R() - 0.5) * w * 0.1, x1 = x + w + (R() - 0.5) * w * 0.1;
    c.beginPath(); c.moveTo(x0, yy - 1); c.lineTo(x1, yy - 1 + (R() - 0.5) * 4);
    c.lineTo(x1 + (R() - 0.5) * 10, yy + rh + 1); c.lineTo(x0 + (R() - 0.5) * 10, yy + rh + 1); c.fill();
  }
  c.shadowBlur = 0;
  // the laps and the thin places
  for (let j = 0; j < rows * 3; j++) {
    c.fillStyle = R() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.07)';
    c.fillRect(x + R() * w * 0.2, y + R() * h, w * (0.4 + R() * 0.5), 1 + R() * 3);
  }
  if (o.streaks) {
    for (let j = 0; j < w / 5; j++) {
      c.fillStyle = R() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.1)';
      const sx = x + R() * w; c.fillRect(sx, y + R() * h * 0.3, 1 + R() * 3, h * (0.3 + R() * 0.7));
    }
    // runs off its foot
    c.fillStyle = color;
    for (let j = 0; j < w / 30; j++) { const sx = x + R() * w; c.fillRect(sx, y + h - 2, 1.5 + R() * 2, h * (0.05 + R() * 0.25)); }
  }
  c.restore();
}
