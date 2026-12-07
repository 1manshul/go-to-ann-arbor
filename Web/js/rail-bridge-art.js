import * as THREE from 'three/webgpu';
import { phoneCanvas } from './device-tier.js';
import { piece, handstyle, throwUp, buff, NAMES, CREWS, pick, deck } from './graffiti-letters.js';

// The paint on the Ann Arbor Railroad's bridges over the streets (railways.js, river.js): the murals on their abutments'
// wing walls, the tags along their girders and their yellow clearance signs, all in one picture.
//
// The clearances are OpenStreetMap's maxheight on the street under each bridge (ways 345286691 W Washington, 395449273
// W Huron, 554343751 Miller, 554343752 Felch, 395310410 N Main): what the signs say, and how far above the street the
// girders' foot is (a posted clearance is a few inches under the real one).
// The murals are our own paintings in the spirit of what's on the walls (their colours and kinds: blue and teal waves
// over Miller and W Washington, layered graffiti pieces over Felch after the library's 2020 photos of it, a big black
// and white face by W Huron, blue on white over N Main), not copies of them; the letters are graffiti-letters.js's.

export const CLEARANCE = {
  'W Washington St': [10, 6],
  'W Huron St': [14, 2],
  'Miller Ave': [13, 0],
  'Felch St': [11, 10],
  'N Main St': [14, 5]
};
// in metres, from the posted figure (the real clearance, a little over it)
export const clearanceMetres = (road) => {
  const c = CLEARANCE[road];
  return c ? (c[0] * 12 + c[1]) * 0.0254 + 0.1 : null;
};

// each street's walls, the one on the bridge's left (looking along the track as OpenStreetMap draws it) first; null a
// bare wall, tagged low down within reach (`low`). `girder`: the graffiti along its girders as the photos show it:
// over Felch's black riveted steel, grey rollered-out panels and a silver throw-up or white tag; over Miller's rust, black buffed panels each with a silver
// throw-up; over W Huron's and N Main's rust, painted-over patches and a small tag or two; over W Washington's black,
// a few white and blue pieces. (The freeways' and the streets' own overpasses are clean concrete in the photos: none.)
export const BRIDGE_ART = {
  'Felch St': { walls: ['felchL', 'felchR'], girder: 'block', low: true },
  'Miller Ave': { walls: ['waves', 'waves2'], girder: 'panels', low: true },
  'W Huron St': { walls: ['face', null], girder: 'buffed', low: true },
  'W Washington St': { walls: ['waves3', 'letters2'], girder: 'pieces', low: true },
  'N Main St': { walls: [null, 'bluewhite'], girder: 'buffed2', low: true }
};

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// the bare surfaces paint goes on: board-formed concrete, mottled and stained down from its top; black riveted steel
function concrete(c, W, H, R, base = '#a39e94') {
  c.fillStyle = base; c.fillRect(0, 0, W, H);
  const a = W * H / (1024 * 256);
  for (let k = 0; k < 160 * a; k++) {
    c.fillStyle = `rgba(${R() < 0.5 ? '60,56,50' : '205,200,190'},${0.04 + R() * 0.05})`;
    c.beginPath(); c.ellipse(R() * W, R() * H, 10 + R() * 60, 6 + R() * 30, R() * 3, 0, Math.PI * 2); c.fill();
  }
  for (let k = 0; k < 1200 * a; k++) { c.fillStyle = `rgba(${R() < 0.5 ? '40,38,34' : '225,220,210'},${0.08 + R() * 0.12})`; c.fillRect(R() * W, R() * H, 1 + R() * 2, 1 + R() * 2); }
  c.fillStyle = 'rgba(40,36,30,0.08)';
  for (let y = H * 0.18; y < H; y += H * (0.2 + R() * 0.06)) c.fillRect(0, y, W, Math.max(1, H / 200));
  for (let k = 0; k < 14 * Math.sqrt(a); k++) {
    const g = c.createLinearGradient(0, 0, 0, H * (0.3 + R() * 0.6));
    g.addColorStop(0, 'rgba(45,40,32,0.16)'); g.addColorStop(1, 'rgba(45,40,32,0)');
    c.fillStyle = g; c.fillRect(R() * W, 0, 6 + R() * 40, H);
  }
}
// what the street throws up the foot of a wall
function grime(c, W, H, R) {
  const g = c.createLinearGradient(0, H, 0, H * 0.74);
  g.addColorStop(0, 'rgba(38,33,27,0.45)'); g.addColorStop(1, 'rgba(38,33,27,0)');
  c.fillStyle = g; c.fillRect(0, H * 0.74, W, H * 0.26);
  for (let k = 0; k < W / 3; k++) { c.fillStyle = `rgba(30,26,22,${0.05 + R() * 0.12})`; c.fillRect(R() * W, H - R() * R() * H * 0.25, 1 + R() * 3, 1 + R() * 3); }
}
// paint a few summers old: a bloom of chalky fading, chips off it down to the concrete
function sunFade(c, W, H, R, base = '#a39e94', a = 0.08) {
  c.fillStyle = `rgba(222,216,204,${a})`; c.fillRect(0, 0, W, H);
  c.fillStyle = base;
  for (let k = 0; k < W * H / 1500; k++) { c.globalAlpha = 0.3 + R() * 0.5; c.fillRect(R() * W, R() * H, 1 + R() * 3, 1 + R() * 2); }
  c.globalAlpha = 1;
}
function steel(c, W, H, R, hex = '#1c1b1a', panels = 4) {
  c.fillStyle = hex; c.fillRect(0, 0, W, H);
  for (let k = 0; k < 160; k++) { c.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '110,100,90'},0.12)`; c.fillRect(R() * W, R() * H, 6 + R() * 40, 3 + R() * 14); }
  // rust bleeding down from the top flange and the rivets
  for (let k = 0; k < 30; k++) {
    const g = c.createLinearGradient(0, 0, 0, H * (0.2 + R() * 0.7));
    g.addColorStop(0, 'rgba(118,60,30,0.4)'); g.addColorStop(1, 'rgba(118,60,30,0)');
    c.fillStyle = g; c.fillRect(R() * W, 0, 2 + R() * 14, H);
  }
  // the plates' seams at the stiffeners, rivet rows along the flanges and down the seams
  const pw = W / panels;
  for (let i = 0; i <= panels; i++) {
    const x = i * pw;
    c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(x - 3, 0, 4, H);
    c.fillStyle = 'rgba(150,140,125,0.12)'; c.fillRect(x + 1, 0, 2, H);
    for (let y = H * 0.12; y < H * 0.9; y += 10) rivet(c, x + 8, y);
  }
  for (let x = 4; x < W; x += 10) { rivet(c, x, H * 0.05); rivet(c, x, H * 0.95); }
}
function rivet(c, x, y) {
  c.fillStyle = 'rgba(0,0,0,0.55)'; c.beginPath(); c.arc(x + 0.8, y + 0.8, 2.6, 0, Math.PI * 2); c.fill();
  c.fillStyle = 'rgba(140,128,112,0.35)'; c.beginPath(); c.arc(x - 0.4, y - 0.4, 1.7, 0, Math.PI * 2); c.fill();
}
function rustBase(c, W, H, R) {
  c.fillStyle = '#5e3523'; c.fillRect(0, 0, W, H);
  for (let k = 0; k < 260; k++) { c.fillStyle = ['rgba(120,66,36,0.35)', 'rgba(60,34,22,0.35)', 'rgba(140,84,48,0.25)'][Math.floor(R() * 3)]; c.fillRect(R() * W, R() * H, 6 + R() * 50, 3 + R() * 18); }
}
// one shuffled deck of names for every painter, dealt in turn, so names don't repeat side by side
const nameDeck = deck(rng(4242));
const name = () => nameDeck();
// the coats under what's there now: rollered patches and what's left of old pieces, faded, overlapping, over most of
// the wall
function oldLayers(c, W, H, R, cols, next, n = 16) {
  for (let i = 0; i < n; i++) {
    const w = W * (0.08 + R() * 0.22), h = H * (0.2 + R() * 0.5), x = R() * (W - w), y = H * (0.05 + R() * 0.9) - h * 0.5;
    if (R() < 0.45) piece(c, x, y + h / 2, Math.min(h, H * 0.32), name(R).slice(0, 2 + Math.floor(R() * 2)), R, { style: R() < 0.6 ? 'wild' : 'block', fill: [pick(R, cols), pick(R, cols)], outline: pick(R, ['#222222', '#3a2d3f', '#f1ece0']), maxW: w * 1.4, alpha: 0.45 + R() * 0.25, drips: 1, sparkle: false });
    else buff(c, x, y, w, h, pick(R, cols), R, { alpha: 0.7 + R() * 0.25, roller: 24 + R() * 20 });
  }
}

// Each painter fills a W x H space (4:1)
const PAINT = {
  // rolling blue and teal waves, a sun, swirling foam
  waves(c, W, H, R, pal = ['#123a6b', '#1f6fa8', '#2fa3c4', '#7fd3d8', '#e8f4f0']) {
    c.fillStyle = pal[0]; c.fillRect(0, 0, W, H);
    c.fillStyle = '#f2b640'; c.beginPath(); c.arc(W * (0.2 + R() * 0.6), H * 0.28, H * 0.16, 0, Math.PI * 2); c.fill();
    for (let k = 1; k < pal.length; k++) {
      const y0 = H * (0.25 + k * 0.15), amp = H * (0.06 + R() * 0.06), f = 2 + R() * 3, ph = R() * 6;
      c.fillStyle = pal[k]; c.beginPath(); c.moveTo(0, H);
      for (let x = 0; x <= W; x += 8) c.lineTo(x, y0 + Math.sin(x / W * Math.PI * 2 * f + ph) * amp);
      c.lineTo(W, H); c.fill();
    }
    c.strokeStyle = 'rgba(255,255,255,0.75)'; c.lineWidth = 5;
    for (let k = 0; k < 14; k++) { const x = R() * W, y = H * (0.4 + R() * 0.5), r = H * (0.04 + R() * 0.08); c.beginPath(); c.arc(x, y, r, Math.PI * 0.2, Math.PI * (1.6 + R() * 0.4)); c.stroke(); }
  },
  waves2(c, W, H, R) { PAINT.waves(c, W, H, R, ['#0e2c55', '#2a5fb0', '#3fb0d0', '#9be0e0', '#f4efe2']); },
  waves3(c, W, H, R) { PAINT.waves(c, W, H, R, ['#18456e', '#2d7fb8', '#56b9d6', '#b5e4ef', '#f0f0ea']); },
  // Felch's wall on the left, as the 2020 photos show it: lilac and blue pieces up under the girders over a band
  // rollered out in cream; low down a yellow piece outlined in green in a red cloud and an orange one outlined in
  // white; tags round them in white, black and blue. (The wings slope down to either end, so their ends are low.)
  felchL(c, W, H, R) {
    concrete(c, W, H, R);
    const next = deck(R);
    oldLayers(c, W, H, R, ['#d8ccb4', '#d9a8a2', '#a69bc6', '#c9b06a', '#8fb3a8', '#b9786e', '#e2dccd', '#7f86b8'], next, 20);
    buff(c, W * 0.28, H * 0.42, W * 0.5, H * 0.16, '#d8ccb4', R, { roller: 26 });
    piece(c, W * 0.32, H * 0.24, H * 0.3, next(), R, { fill: ['#8a92d8', '#b88cc6', '#e9a3b8'], outline: '#1b2040', outer: '#ece7f4', shadow: '#3d356b', pattern: 'slash', patternColor: 'rgba(255,255,255,0.2)', maxW: W * 0.32, drips: 3 });
    piece(c, W * 0.63, H * 0.3, H * 0.26, next(), R, { fill: ['#e48f9b', '#f2c46b'], outline: '#2a2333', shadow: '#7b2f3e', maxW: W * 0.18, alpha: 0.85 });
    handstyle(c, W * 0.2, H * 0.5, H * 0.09, next(), R, { color: '#f2efe6', alpha: 0.85 });
    handstyle(c, W * 0.42, H * 0.47, H * 0.07, `${next()} ${pick(R, CREWS)}`, R, { color: '#161616', alpha: 0.9 });
    piece(c, W * 0.1, H * 0.73, H * 0.4, next(), R, { fill: ['#fbf04a', '#f6d020', '#f2b81c'], outline: '#249244', outer: '#7e1a5a', cloud: '#e23a52', pattern: 'bubbles', patternColor: 'rgba(255,255,255,0.3)', shadow: '#7e1a5a', depth: 0.05, maxW: W * 0.42, drips: 6 });
    piece(c, W * 0.52, H * 0.74, H * 0.4, next(), R, { fill: ['#f6b04a', '#ee7a2e'], outline: '#fbf2e4', outer: '#5d1510', shadow: '#8a2a18', pattern: 'split', patternColor: '#d93a26', maxW: W * 0.38, drips: 5 });
    handstyle(c, W * 0.47, H * 0.94, H * 0.07, next(), R, { color: '#141414' });
    handstyle(c, W * 0.9, H * 0.9, H * 0.08, '734', R, { color: '#2a55c8' });
    handstyle(c, W * 0.03, H * 0.93, H * 0.07, next(), R, { color: '#ffffff' });
    sunFade(c, W, H, R); grime(c, W, H, R);
  },
  // and on the right: an old pink and yellow piece up top, patched; tags below it rollered out in rust brown, and
  // over them big dark square letters outlined in mint with teal running down them; a black throw-up in a white
  // outline with white swirls; blue tags on a pale blue patch down the slope
  felchR(c, W, H, R) {
    concrete(c, W, H, R, '#a8a296');
    const next = deck(R);
    oldLayers(c, W, H, R, ['#c99a86', '#d8c47c', '#9fb8d9', '#b48ca0', '#cfc8b5', '#8a9a6a', '#d6b0a0', '#7e94b0'], next, 20);
    piece(c, W * 0.3, H * 0.26, H * 0.32, next(), R, { fill: ['#e58a8e', '#f0c25a'], outline: '#2b2a3a', shadow: '#8b3a4a', outer: '#f3e3c8', maxW: W * 0.32, alpha: 0.9 });
    buff(c, W * 0.55, H * 0.06, W * 0.08, H * 0.24, '#d8c47c', R, { alpha: 0.9, roller: 24 });
    buff(c, W * 0.6, H * 0.16, W * 0.06, H * 0.14, '#9fb8d9', R, { alpha: 0.9, roller: 24 });
    handstyle(c, W * 0.6, H * 0.42, H * 0.14, next(), R, { color: '#141414', weight: 0.05 });
    buff(c, W * 0.12, H * 0.47, W * 0.36, H * 0.48, '#76472c', R);
    buff(c, W * 0.47, H * 0.55, W * 0.18, H * 0.26, '#7c4b2f', R, { alpha: 0.92 });
    buff(c, W * 0.03, H * 0.72, W * 0.12, H * 0.25, '#6e4229', R, { alpha: 0.92 });
    handstyle(c, W * 0.13, H * 0.5, H * 0.06, `${next()} ${next()}`, R, { color: '#f4f1ea', alpha: 0.9 });
    piece(c, W * 0.14, H * 0.73, H * 0.44, next(), R, { style: 'block', fill: ['#1a4248', '#0e1c20', '#0b1517'], outline: '#c4f3dc', ow: H * 0.014, shadow: '#070d0e', depth: 0.035, pattern: 'streaks', patternColor: '#3fa6a0', shine: 'rgba(196,243,220,0.8)', maxW: W * 0.5, drips: 7, dripColor: '#1d4a4f' });
    c.save(); c.strokeStyle = '#efefea'; c.lineWidth = H * 0.018; c.lineCap = 'round';
    for (let k = 0; k < 5; k++) { c.beginPath(); c.arc(W * (0.67 + k * 0.025), H * (0.58 + R() * 0.04), H * (0.05 + R() * 0.03), Math.PI * 1.05, Math.PI * 1.95); c.stroke(); }
    c.restore();
    throwUp(c, W * 0.66, H * 0.75, H * 0.3, next().slice(0, 3), R, { fill: ['#1a1a1c', '#2b2b30'], outline: '#f1f1ec', shine: 'rgba(255,255,255,0.55)', maxW: W * 0.18 });
    buff(c, W * 0.84, H * 0.76, W * 0.15, H * 0.22, '#a9c4e4', R, { alpha: 0.92, roller: 24 });
    handstyle(c, W * 0.85, H * 0.86, H * 0.08, next(), R, { color: '#1f43a0' });
    handstyle(c, W * 0.04, H * 0.84, H * 0.07, next(), R, { color: '#efeee8' });
    sunFade(c, W, H, R, '#a8a296'); grime(c, W, H, R);
  },
  // tags and a throw-up or two on bare grey concrete
  letters2(c, W, H, R) {
    concrete(c, W, H, R, '#9b978e');
    buff(c, W * 0.5, H * 0.2, W * 0.2, H * 0.5, '#8a877f', R, { roller: 20 });
    piece(c, W * 0.08, H * 0.55, H * 0.36, name(R), R, { fill: ['#ffffff', '#cfd8e6'], outline: '#1f3f8a', outer: '#141414', maxW: W * 0.38, drips: 3 });
    throwUp(c, W * 0.55, H * 0.5, H * 0.34, name(R).slice(0, 3), R, { fill: ['#3b6fd8', '#2a4fa8'], outline: '#f2f2f2', maxW: W * 0.22 });
    for (let k = 0; k < 4; k++) handstyle(c, W * (0.05 + R() * 0.85), H * (0.2 + R() * 0.65), H * (0.1 + R() * 0.08), name(R), R, { color: pick(R, ['#141414', '#ffffff', '#c0392b', '#2a5fb0']) });
    grime(c, W, H, R);
  },
  // blue tags over a whitewashed wall
  bluewhite(c, W, H, R) {
    concrete(c, W, H, R, '#e6e8e5');
    throwUp(c, W * (0.1 + R() * 0.4), H * 0.5, H * 0.4, name(R).slice(0, 3), R, { fill: ['#ffffff', '#dfe8f6'], outline: '#1d3f8a', maxW: W * 0.3 });
    for (let k = 0; k < 6; k++) handstyle(c, R() * W * 0.85, H * (0.2 + R() * 0.6), H * (0.12 + R() * 0.1), name(R), R, { color: pick(R, ['#3b6fd8', '#1d3f8a', '#5d8fe0']) });
    grime(c, W, H, R);
  },
  // the face, as before
  face(c, W, H, R) {
    c.fillStyle = '#ecebe6'; c.fillRect(0, 0, W, H);
    const cx = W * 0.3, cy = H * 0.52;
    c.strokeStyle = '#111111'; c.lineCap = 'round';
    for (let k = 0; k < 26; k++) {
      c.lineWidth = 14 + R() * 16; c.beginPath();
      const a = -Math.PI * 0.9 + k * 0.07;
      c.moveTo(cx + Math.cos(a) * H * 0.3, cy + Math.sin(a) * H * 0.35);
      c.bezierCurveTo(cx + W * 0.15, cy - H * 0.5 + k * 4, cx + W * 0.35, cy + H * (R() - 0.5), cx + W * (0.5 + R() * 0.2), cy + H * (R() - 0.3));
      c.stroke();
    }
    c.fillStyle = '#111111'; c.beginPath(); c.ellipse(cx, cy, H * 0.26, H * 0.36, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ecebe6'; c.beginPath(); c.ellipse(cx - H * 0.02, cy + H * 0.02, H * 0.21, H * 0.31, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#111111';
    for (const s of [-1, 1]) { c.beginPath(); c.ellipse(cx + s * H * 0.09, cy - H * 0.04, H * 0.045, H * 0.02, 0, 0, Math.PI * 2); c.fill(); }
    c.fillRect(cx - H * 0.01, cy - H * 0.02, H * 0.02, H * 0.13);
    c.beginPath(); c.ellipse(cx, cy + H * 0.18, H * 0.07, H * 0.02, 0, 0, Math.PI * 2); c.fill();
  },
  // the girders' graffiti (girderArt): each W x H a length of a girder's face four times its height.
  // Over Felch: black riveted plate, a panel or two rollered out in grey with an old tag ghosting through, and on the
  // others a silver throw-up or a white tag
  block(c, W, H, R) {
    steel(c, W, H, R);
    const pw = W / 4, order = [0, 1, 2, 3].sort(() => R() - 0.5);
    for (const i of order.slice(0, 1 + Math.floor(R() * 2))) {
      handstyle(c, i * pw + pw * 0.15, H * 0.5, H * 0.32, name(R), R, { color: '#e8e8e4', maxW: pw * 0.7 });
      buff(c, i * pw + pw * 0.04, H * 0.1, pw * 0.92, H * 0.76, pick(R, ['#5c5b58', '#6d6b67', '#7d7b77']), R, { alpha: 0.84, roller: 22, streaks: true });
    }
    const j = order[3];
    if (R() < 0.7) throwUp(c, j * pw + pw * 0.08, H * 0.5, H * 0.42, name(R).slice(0, 3 + Math.floor(R() * 2)), R, { fill: ['#f2f3f3', '#a7adb2', '#dfe2e4'], outline: '#0b0b0b', outer: '#efefef', maxW: pw * 0.84 });
    else handstyle(c, j * pw + pw * 0.1, H * 0.45, H * 0.3, name(R), R, { color: '#f2f2ee', maxW: pw * 0.8 });
    handstyle(c, order[2] * pw + pw * (0.1 + R() * 0.3), H * (0.3 + R() * 0.4), H * 0.16, name(R), R, { color: pick(R, ['#f2f2ee', '#c9ccd0', '#e05a3a']), maxW: pw * 0.6 });
  },
  panels(c, W, H, R) {
    rustBase(c, W, H, R);
    // the frame's black panels, each a buffed square with a silver throw-up, a heart now and then
    const n = 3 + Math.floor(R() * 2), pw = W / n;
    for (let k = 0; k < n; k++) {
      const x = k * pw + pw * 0.08, w = pw * 0.84;
      buff(c, x, H * 0.1, w, H * 0.8, '#121212', R, { roller: 26 });
      if (R() < 0.8) {
        if (R() < 0.2) heart(c, x + w / 2, H * 0.5, H * 0.28);
        else throwUp(c, x + w * 0.08, H * 0.5, H * 0.4, name(R).slice(0, 3 + Math.floor(R() * 2)), R, { fill: ['#f0f0f0', '#a9aeb3', '#e6e8ea'], outline: '#0c0c0c', outer: '#e9e9e9', maxW: w * 0.84 });
      }
    }
  },
  buffed(c, W, H, R, text = false) {
    rustBase(c, W, H, R);
    // old tags painted out in near-black and brown
    for (let k = 0; k < 2 + Math.floor(R() * 3); k++) {
      buff(c, R() * W * 0.85, H * (0.15 + R() * 0.3), W * (0.06 + R() * 0.14), H * (0.3 + R() * 0.3), pick(R, ['#1c1714', '#2a1d16', '#3a2418']), R, { roller: 20 });
    }
    if (R() < 0.6) handstyle(c, R() * W * 0.7, H * (0.35 + R() * 0.3), H * 0.22, name(R), R, { color: '#d9d9d9', maxW: W * 0.25 });
    if (text) handstyle(c, W * (0.2 + R() * 0.3), H * 0.25, H * 0.14, `${name(R)} ${pick(R, CREWS)}`, R, { color: '#e8e8e8', maxW: W * 0.4 });
  },
  buffed2(c, W, H, R) { PAINT.buffed(c, W, H, R, true); },
  pieces(c, W, H, R) {
    steel(c, W, H, R);
    // a white skull, a blue and white piece, small tags
    if (R() < 0.5) {
      const x = W * (0.1 + R() * 0.2), y = H * 0.5, r = H * 0.26;
      c.fillStyle = '#efefef'; c.beginPath(); c.ellipse(x, y - r * 0.1, r * 0.8, r, 0, 0, Math.PI * 2); c.fill();
      c.fillRect(x - r * 0.45, y + r * 0.5, r * 0.9, r * 0.45);
      c.fillStyle = '#1c1b1a'; for (const s of [-1, 1]) { c.beginPath(); c.arc(x + s * r * 0.3, y - r * 0.15, r * 0.2, 0, Math.PI * 2); c.fill(); }
      for (let t = -1; t <= 1; t++) c.fillRect(x + t * r * 0.25 - 1.5, y + r * 0.6, 3, r * 0.35);
    }
    piece(c, W * (0.38 + R() * 0.1), H * 0.52, H * 0.38, name(R), R, { fill: ['#9cc4f4', '#5d8fe0'], outline: '#f4f4f4', outer: '#10131a', maxW: W * 0.32 });
    for (let k = 0; k < 2; k++) handstyle(c, W * (0.76 + R() * 0.12), H * (0.3 + R() * 0.4), H * 0.18, name(R), R, { color: '#f0f0f0', maxW: W * 0.18 });
  },
  // tags low on a concrete wall, within reach: a band 2 m high
  low(c, W, H, R, bg = '#9b978e') {
    concrete(c, W, H, R, bg);
    if (R() < 0.6) buff(c, R() * W * 0.7, H * (0.2 + R() * 0.3), W * (0.1 + R() * 0.2), H * (0.25 + R() * 0.3), pick(R, ['#8d8a82', '#a7a49b', '#7f7c75']), R, { roller: 18 });
    let x = R() * W * 0.1;
    while (x < W * 0.85) {
      if (R() < 0.3) throwUp(c, x, H * (0.55 + R() * 0.15), H * (0.26 + R() * 0.1), name(R).slice(0, 3 + Math.floor(R() * 2)), R, { fill: [pick(R, ['#e5476b', '#f5d547', '#7fd3d8', '#ffffff', '#c9a3f0', '#d0d3d6'])], outline: '#141414', maxW: W * 0.22 });
      else handstyle(c, x, H * (0.35 + R() * 0.35), H * (0.12 + R() * 0.14), name(R), R, { color: pick(R, ['#141414', '#ffffff', '#c0392b', '#2a5fb0', '#bfc3c6']), maxW: W * 0.2 });
      x += W * (0.12 + R() * 0.2);
    }
    grime(c, W, H, R);
  },
  // a throw-up up on a deck's fascia, in its left half (a 1.6 x 0.8 m piece), over the bridges' concrete
  up(c, W, H, R, bg = '#b3ada3') {
    concrete(c, W, H, R, bg);
    throwUp(c, W * 0.04, H * 0.52, H * 0.55, name(R).slice(0, 3 + Math.floor(R() * 2)), R, { fill: [pick(R, ['#e5476b', '#f5d547', '#7fd3d8', '#ffffff', '#c9a3f0', '#3b6fd8'])], outline: '#141414', maxW: W * 0.42 });
  }
};

function heart(c, x, y, r) {
  c.fillStyle = '#e9e9e9'; c.strokeStyle = '#0c0c0c'; c.lineWidth = r * 0.15;
  c.beginPath(); c.moveTo(x, y + r); c.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.6, y - r * 1.3, x, y - r * 0.4);
  c.bezierCurveTo(x + r * 0.6, y - r * 1.3, x + r * 1.6, y - r * 0.2, x, y + r); c.fill(); c.stroke();
}

// The picture: 4096 wide, packed in rows: Felch's two walls at 2048 x 512 (a 20 m wall at ~100 pixels a metre, close
// enough to read up close), every other painting at 1024 x 256 (4:1), then the clearance signs and the columns'
// hazard marker at 512 x 128
const ATLAS = 4096, ATLAS_H = 2816, BIG = new Set(['felchL', 'felchR']);
let ART = null;
export function bridgeArt() {
  if (ART) return ART;
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS; canvas.height = ATLAS_H;
  const c = canvas.getContext('2d');
  const slots = new Map();
  let n = 0, ax = 0, ay = 0, rowH = 0;
  const alloc = (w, h) => {
    if (ax + w > ATLAS) { ax = 0; ay += rowH; rowH = 0; }
    const r = [ax, ay];
    ax += w; rowH = Math.max(rowH, h);
    if (ay + h > ATLAS_H) console.warn('rail-bridge-art: the picture is full');
    return r;
  };
  const box = (x, y, w, h) => [x / ATLAS, 1 - (y + h) / ATLAS_H, (x + w) / ATLAS, 1 - y / ATLAS_H];
  const paint = (key, fn, SW = 1024, SH = 256) => {
    const [x, y] = alloc(SW, SH);
    n++;
    c.save(); c.beginPath(); c.rect(x, y, SW, SH); c.clip(); c.translate(x, y);
    fn(SW, SH);
    // a little weathering: the concrete showing through
    const R = rng(n * 31 + 7);
    for (let k = 0; k < 900 * SW * SH / (1024 * 256); k++) { c.fillStyle = `rgba(${R() < 0.5 ? '40,38,34' : '200,196,186'},${0.03 + R() * 0.05})`; c.fillRect(R() * SW, R() * SH, 2 + R() * 5, 1 + R() * 3); }
    c.restore();
    // (half a pixel in from the edges, so its neighbours don't bleed in)
    slots.set(key, box(x + 1, y + 1, SW - 2, SH - 2));
  };
  const keys = [...new Set(Object.values(BRIDGE_ART).flatMap((a) => a.walls).filter(Boolean))].sort((a, b) => BIG.has(b) - BIG.has(a));
  keys.forEach((k, i) => paint(k, (W, H) => PAINT[k](c, W, H, rng(i * 7919 + 13)), ...(BIG.has(k) ? [2048, 512] : [])));
  // three of each kind of girder's graffiti, and of the low tags, so a span doesn't repeat one
  const girders = [...new Set(Object.values(BRIDGE_ART).map((a) => a.girder).filter(Boolean))];
  girders.forEach((g, i) => { for (let v = 0; v < 3; v++) paint(`girder:${g}:${v}`, (W, H) => PAINT[g](c, W, H, rng(1000 + i * 37 + v * 101))); });
  for (let v = 0; v < 3; v++) paint(`low:${v}`, (W, H) => PAINT.low(c, W, H, rng(5000 + v * 211)));
  // and over the street bridges' and overpasses' paler concrete (river.js)
  for (let v = 0; v < 3; v++) paint(`lowc:${v}`, (W, H) => PAINT.low(c, W, H, rng(6000 + v * 307), '#b3ada3'));
  for (let v = 0; v < 3; v++) paint(`upc:${v}`, (W, H) => PAINT.up(c, W, H, rng(7000 + v * 401)));
  // the signs: black lettering on yellow, the clearance in feet and inches, a black border
  for (const [road, [ft, inch]] of Object.entries(CLEARANCE)) {
    const [x, y] = alloc(512, 128);
    c.fillStyle = '#e8b80c'; c.fillRect(x, y, 512, 128);
    c.strokeStyle = '#111111'; c.lineWidth = 8; c.strokeRect(x + 8, y + 8, 496, 112);
    // as the real ones read: 11 FT 10 IN, the units small
    c.fillStyle = '#111111'; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    const big = 'bold 84px Helvetica, Arial, sans-serif', small = 'bold 34px Helvetica, Arial, sans-serif';
    const parts = [[String(ft), big], [' FT ', small], [String(inch), big], [' IN', small]];
    let w = 0;
    for (const [t, f] of parts) { c.font = f; w += c.measureText(t).width; }
    let px = x + 256 - w / 2;
    for (const [t, f] of parts) { c.font = f; c.fillText(t, px, y + (f === big ? 96 : 66)); px += c.measureText(t).width; }
    slots.set(`sign:${road}`, box(x + 2, y + 2, 508, 124));
  }
  // a hazard marker for the columns: black and yellow stripes (drawn lying down; the column's quad stands it up)
  {
    const [x, y] = alloc(512, 128);
    c.save(); c.beginPath(); c.rect(x, y, 512, 128); c.clip();
    c.fillStyle = '#f2c200'; c.fillRect(x, y, 512, 128);
    c.fillStyle = '#111111';
    for (let k = -2; k < 9; k++) { c.beginPath(); c.moveTo(x + k * 64, y + 128); c.lineTo(x + k * 64 + 32, y + 128); c.lineTo(x + k * 64 + 160, y); c.lineTo(x + k * 64 + 128, y); c.fill(); }
    c.restore();
    slots.set('hazard', box(x + 2, y + 2, 508, 124));
  }
  // (about a third its size on a phone: 4096 x 2816 is about 60 MB drawn)
  const map = new THREE.CanvasTexture(phoneCanvas(canvas, 0.35));
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.generateMipmaps = true;
  const material = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // the quads painted from it: position and uv lists, three and two numbers a vertex, two triangles a quad
  const pos = [], uv = [];
  // a quad with corners a, b, c, d (each [x, y, z]) and their uvs in the slot (0..1 across it, 0..1 up it)
  const quad = (key, corners, uvs) => {
    const [u0, v0, u1, v1] = slots.get(key);
    const U = ([u, v]) => [u0 + (u1 - u0) * u, v0 + (v1 - v0) * v];
    for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...corners[k]); uv.push(...U(uvs[k])); }
  };
  const mesh = () => {
    if (!pos.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    pos.length = 0; uv.length = 0;
    const m = new THREE.Mesh(geo, material);
    m.receiveShadow = true;
    m.userData.cullDistance = 700;
    return m;
  };
  ART = { slots, quad, mesh, has: (k) => slots.has(k) };
  return ART;
}
