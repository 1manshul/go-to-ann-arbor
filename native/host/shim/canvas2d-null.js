// A 2D canvas context that paints nothing but answers as one would: text is measured by a rough per-letter width, image
// data comes back transparent. It stands in until the native rasteriser is bound (see ../README.md), so everything the
// game paints into its sign, label and map canvases runs, and costs the JavaScript it would.
export class ImageData {
  constructor(a, b, c) {
    if (typeof a === 'number') { this.width = a; this.height = b; this.data = new Uint8ClampedArray(a * b * 4); }
    else { this.data = a; this.width = b; this.height = c ?? (a.length / 4 / b); }
    this.colorSpace = 'srgb';
  }
}
export class Path2D { constructor() {} addPath() {} moveTo() {} lineTo() {} closePath() {} rect() {} arc() {} arcTo() {} ellipse() {} bezierCurveTo() {} quadraticCurveTo() {} roundRect() {} }
const fontSize = (font) => { const m = /(\d+(?:\.\d+)?)px/.exec(font || ''); return m ? Number(m[1]) : 10; };
export function createNull2D(canvas) {
  const state = { font: '10px sans-serif', fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1, globalCompositeOperation: 'source-over',
    textAlign: 'start', textBaseline: 'alphabetic', lineCap: 'butt', lineJoin: 'miter', miterLimit: 10, shadowBlur: 0, shadowColor: 'rgba(0,0,0,0)',
    shadowOffsetX: 0, shadowOffsetY: 0, imageSmoothingEnabled: true, imageSmoothingQuality: 'low', filter: 'none', lineDashOffset: 0, direction: 'ltr',
    letterSpacing: '0px', fontKerning: 'auto' };
  const stats = { calls: 0 };
  const gradient = () => ({ addColorStop() {} });
  const own = {
    canvas,
    measureText(text) {
      const size = fontSize(state.font), width = String(text).length * size * 0.52;
      return { width, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width, actualBoundingBoxAscent: size * 0.72, actualBoundingBoxDescent: size * 0.21,
        fontBoundingBoxAscent: size * 0.9, fontBoundingBoxDescent: size * 0.25, emHeightAscent: size * 0.8, emHeightDescent: size * 0.2 };
    },
    getImageData: (x, y, w, h) => new ImageData(Math.max(1, Math.abs(w | 0)), Math.max(1, Math.abs(h | 0))),
    createImageData: (w, h) => typeof w === 'number' ? new ImageData(Math.abs(w | 0), Math.abs(h | 0)) : new ImageData(w.width, w.height),
    createLinearGradient: gradient, createRadialGradient: gradient, createConicGradient: gradient,
    createPattern: () => ({ setTransform() {} }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, is2D: true, isIdentity: true, inverse() { return this; }, transformPoint: (p) => p, multiply() { return this; } }),
    getLineDash: () => [], isPointInPath: () => false, isPointInStroke: () => false,
    getContextAttributes: () => ({ alpha: true, colorSpace: 'srgb', desynchronized: false, willReadFrequently: false }),
    __stats: stats,
  };
  const noop = function () { stats.calls++; };
  return new Proxy(own, {
    get(t, k) { if (k in t) return t[k]; if (k in state) return state[k]; return typeof k === 'symbol' ? undefined : noop; },
    set(t, k, v) { state[k] = v; return true; },
    has() { return true; },
  });
}
