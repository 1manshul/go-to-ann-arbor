// The page's world outside a browser: window, document, navigator, timers, frames, fetch of the game's own files,
// storage, canvases and audio, built on a small `host` the native program (or node, for tests) provides:
//   host.readFile(path) -> Uint8Array | null     a file under Web/, by its path from there
//   host.now() -> ms                              a steady clock
//   host.log(level, text)
//   host.inflate(Uint8Array) -> Uint8Array       gzip
//   host.createGL(canvas, attributes) -> a WebGL 2 context
//   host.create2D(canvas) -> a 2D context         (optional; the null one otherwise)
//   host.storage: { get(key), set(key, value), remove(key), keys() }   (optional; memory otherwise)
//   host.gamepads() -> [Gamepad-shaped]           (optional)
//   host.userAgent, host.width, host.height
// Nothing here is the game's: it is the adapter the game's unchanged code runs against.
import * as dom from './dom.js';
import { createNull2D, ImageData, Path2D } from './canvas2d-null.js';
import { makeAudioContextClass } from './audio-null.js';

export const ORIGIN = 'http://game.local';

export function installBrowser(host, pageHTML) {
  const g = globalThis;
  const width = host.width || 1920, height = host.height || 1080;
  const missing = new Map();   // what the page asked for that isn't here, counted (for the report)
  const note = (what) => missing.set(what, (missing.get(what) || 0) + 1);

  // MARK: timers and frames (the host's loop calls env.pump)
  let timerId = 1;
  const timers = new Map();
  const ownTimers = typeof g.setTimeout !== 'function' || host.ownTimers;
  if (ownTimers) {
    g.setTimeout = (fn, ms = 0, ...args) => { const id = timerId++; timers.set(id, { at: host.now() + Math.max(0, ms || 0), fn, args, every: 0 }); return id; };
    g.setInterval = (fn, ms = 0, ...args) => { const id = timerId++; timers.set(id, { at: host.now() + Math.max(1, ms || 0), fn, args, every: Math.max(1, ms || 0) }); return id; };
    g.clearTimeout = g.clearInterval = (id) => { timers.delete(id); };
  }
  if (typeof g.queueMicrotask !== 'function') g.queueMicrotask = (fn) => Promise.resolve().then(fn);
  if (typeof g.performance !== 'object' || host.ownClock) {
    const marks = [];
    g.performance = { now: () => host.now(), timeOrigin: Date.now() - host.now(), mark() {}, measure() {}, clearMarks() {}, clearMeasures() {}, getEntriesByType: () => marks, getEntriesByName: () => marks, memory: undefined };
  }
  let frames = [], frameId = 1;
  g.requestAnimationFrame = (fn) => { const id = frameId++; frames.push({ id, fn }); return id; };
  g.cancelAnimationFrame = (id) => { frames = frames.filter(f => f.id !== id); };
  g.requestIdleCallback = (fn) => g.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 8 }), 1);
  g.cancelIdleCallback = (id) => g.clearTimeout(id);
  const fail = (e) => host.log('error', String(e && e.stack || e));
  const env = {
    missing,
    // run what's due: timers in the order they fall due, then one frame's callbacks. Returns whether a frame ran.
    // Each callback is a task of its own, as in a browser: host.checkpoint() lets the promise jobs it queued run
    // before the next one starts (three's compileAsync and the game's shader warm-up both rely on that).
    async pump(runFrame = true) {
      const checkpoint = host.checkpoint || (() => Promise.resolve());
      if (ownTimers) {
        const now = host.now();
        const due = [...timers].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
        for (const [id, t] of due) {
          if (!timers.has(id)) continue;
          if (t.every) t.at = now + t.every; else timers.delete(id);
          try { typeof t.fn === 'function' ? t.fn(...t.args) : 0; } catch (e) { fail(e); }
          await checkpoint();
        }
      }
      if (!runFrame || !frames.length) return false;
      const due = frames; frames = [];
      const t = g.performance.now();
      for (const f of due) { try { f.fn(t); } catch (e) { fail(e); } await checkpoint(); }
      return true;
    },
    pendingFrames: () => frames.length,
    nextTimer() { let at = Infinity; for (const t of timers.values()) at = Math.min(at, t.at); return at; },
  };

  // MARK: the document
  const document = dom.createDocument(pageHTML);
  class HTMLElement extends dom.Element {}
  class HTMLCanvasElement extends dom.Element {
    constructor(doc) { super('canvas', doc); this._w = 300; this._h = 150; this._ctx = null; }
    get width() { return this._w; } set width(v) { this._w = Math.max(0, v | 0); this._resized(); }
    get height() { return this._h; } set height(v) { this._h = Math.max(0, v | 0); this._resized(); }
    _resized() { if (this._ctx && this._ctx.__resize) this._ctx.__resize(this._w, this._h); }
    getContext(type, attributes) {
      if (this._ctx) return this._ctxType === type ? this._ctx : null;
      if (type === 'webgl2') this._ctx = host.createGL(this, attributes || {});
      else if (type === '2d') this._ctx = (host.create2D || createNull2D)(this, attributes || {});
      else { note(`canvas.getContext('${type}')`); return null; }
      this._ctxType = type;
      return this._ctx;
    }
    toDataURL() { return 'data:image/png;base64,'; }
    toBlob(cb) { g.setTimeout(() => cb(new Blob([], { type: 'image/png' })), 0); }
    captureStream() { note('canvas.captureStream'); return { getTracks: () => [], getVideoTracks: () => [], addTrack() {} }; }
    transferControlToOffscreen() { return this; }
    _clone() { const c = new HTMLCanvasElement(this.ownerDocument); for (const [k, v] of this._attrs) c._attrs.set(k, v); c._w = this._w; c._h = this._h; return c; }
  }
  class HTMLImageElement extends dom.Element {
    constructor(doc) { super('img', doc); this.naturalWidth = this.width = 0; this.naturalHeight = this.height = 0; this.complete = false; }
    get src() { return this.getAttribute('src') || ''; }
    set src(v) {
      this.setAttribute('src', v);
      // decoded by the host where it can; a 1x1 picture otherwise, so loaders finish
      g.setTimeout(() => {
        const decoded = host.decodeImage ? host.decodeImage(String(v)) : null;
        this.naturalWidth = this.width = decoded ? decoded.width : 1; this.naturalHeight = this.height = decoded ? decoded.height : 1;
        this._pixels = decoded ? decoded.data : new Uint8Array([255, 255, 255, 255]);
        this.complete = true; if (!decoded) note('image decode');
        this.dispatchEvent(new dom.Event('load'));
      }, 0);
    }
    decode() { return Promise.resolve(); }
  }
  class HTMLMediaElement extends dom.Element {
    constructor(tag, doc) { super(tag, doc); this.paused = true; this.volume = 1; this.currentTime = 0; this.duration = NaN; this.readyState = 0; this.error = null; this.preload = ''; this.crossOrigin = null; }
    play() { note(`<${this.localName}>.play`); return Promise.reject(new Error('no media here')); } pause() { this.paused = true; } load() {} canPlayType() { return ''; }
  }
  class HTMLAudioElement extends HTMLMediaElement { constructor(doc) { super('audio', doc); } }
  class HTMLVideoElement extends HTMLMediaElement { constructor(doc) { super('video', doc); this.videoWidth = this.videoHeight = 0; } }
  document._factories.set('canvas', (d) => new HTMLCanvasElement(d));
  document._factories.set('img', (d) => new HTMLImageElement(d));
  document._factories.set('audio', (d) => new HTMLAudioElement(d));
  document._factories.set('video', (d) => new HTMLVideoElement(d));
  // elements parsed before the factories were set: the page's own <canvas> and <audio> tags
  const upgrade = (n) => {
    for (let i = 0; i < n.childNodes.length; i++) {
      const c = n.childNodes[i];
      if (c.nodeType !== 1) continue;
      const make = c.namespaceURI === 'http://www.w3.org/1999/xhtml' && c.constructor === dom.Element && document._factories.get(c.localName);
      if (make) { const r = make(document); for (const [k, v] of c._attrs) r._attrs.set(k, v); for (const k of [...c.childNodes]) r.appendChild(k); n.childNodes[i] = r; r.parentNode = n; c.parentNode = null;
        if (r._attrs.has('width')) r._w = Number(r._attrs.get('width')); if (r._attrs.has('height')) r._h = Number(r._attrs.get('height')); upgrade(r); }
      else upgrade(c);
    }
  };
  upgrade(document);
  // nothing is laid out: the page, its body and a canvas fill the screen; an element with a size in its own style has that
  document._layout = (el) => {
    const px = (v) => { const m = /^(-?\d+(?:\.\d+)?)px$/.exec(v || ''); return m ? Number(m[1]) : null; };
    const w = el._style ? px(el._style.width) : null, h = el._style ? px(el._style.height) : null;
    if (w != null || h != null) return { x: 0, y: 0, width: w ?? 0, height: h ?? 0 };
    if (el.localName === 'html' || el.localName === 'body' || el.localName === 'canvas' && el.isConnected) return { x: 0, y: 0, width: env.width, height: env.height };
    return { x: 0, y: 0, width: 0, height: 0 };
  };
  env.width = width; env.height = height; env.document = document;

  // MARK: window
  const windowTarget = new dom.EventTarget();
  for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) g[k] = windowTarget[k].bind(windowTarget);
  windowTarget._fire = dom.EventTarget.prototype._fire; env.windowTarget = windowTarget;
  // window's own on<event> handlers and listeners are reached through globalThis
  document._eventParent = windowTarget; document.defaultView = g;
  g.window = g.self = g.top = g.parent = g.globalThis; g.frames = g;
  g.document = document;
  const location = new URL(ORIGIN + '/index.html' + (host.query || ''));
  g.location = { get href() { return location.href; }, set href(v) { note('location.href set'); }, origin: location.origin, protocol: location.protocol, host: location.host, hostname: location.hostname,
    port: location.port, pathname: location.pathname, search: location.search, hash: '', reload() { note('location.reload'); }, assign() {}, replace() {}, toString: () => location.href };
  g.history = { length: 1, state: null, pushState() {}, replaceState() {}, back() {}, forward() {}, go() {} };
  g.innerWidth = width; g.innerHeight = height; g.outerWidth = width; g.outerHeight = height; g.devicePixelRatio = 1; g.scrollX = g.scrollY = g.pageXOffset = g.pageYOffset = 0;
  g.screen = { width, height, availWidth: width, availHeight: height, colorDepth: 24, pixelDepth: 24, orientation: { type: 'landscape-primary', angle: 0, addEventListener() {}, lock: () => Promise.reject(new Error('no')) } };
  g.visualViewport = { width, height, scale: 1, offsetLeft: 0, offsetTop: 0, addEventListener() {}, removeEventListener() {} };
  g.isSecureContext = true; g.name = ''; g.closed = false; g.crossOriginIsolated = false;
  const nav = {
    userAgent: host.userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox Series X) GoToAnnArbor/native',
    platform: 'Win32', language: 'en-US', languages: ['en-US', 'en'], hardwareConcurrency: host.cores || 8, deviceMemory: 8, maxTouchPoints: 0, onLine: true, vendor: '',
    cookieEnabled: false, webdriver: false, pdfViewerEnabled: false,
    getGamepads: () => host.gamepads ? host.gamepads() : [],
    userActivation: { hasBeenActive: true, isActive: true },
    mediaDevices: undefined, clipboard: { writeText: () => Promise.reject(new Error('no clipboard')), readText: () => Promise.reject(new Error('no clipboard')) },
    permissions: { query: () => Promise.reject(new Error('no permissions')) },
    storage: { estimate: () => Promise.resolve({ quota: 0, usage: 0 }), persist: () => Promise.resolve(false) },
    wakeLock: { request: () => Promise.reject(new Error('no wake lock')) },
    vibrate: () => false, sendBeacon: () => false, share: () => Promise.reject(new Error('no share')), canShare: () => false,
    mediaSession: { metadata: null, playbackState: 'none', setActionHandler() {}, setPositionState() {} },
    gpu: undefined, serviceWorker: undefined, connection: undefined, keyboard: undefined, virtualKeyboard: undefined,
  };
  try { Object.defineProperty(g, 'navigator', { value: nav, configurable: true, writable: true }); } catch (e) { g.navigator = nav; }
  g.matchMedia = (query) => ({ matches: /prefers-color-scheme:\s*dark|hover:\s*hover|pointer:\s*fine|min-width|orientation:\s*landscape/.test(query) && !/max-width/.test(query), media: query,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null });
  // styles aren't resolved here: what an element's own style says, and `display: none` for a hidden one
  g.getComputedStyle = (el) => new Proxy({}, { get: (_, k) => {
    if (k === 'getPropertyValue') return (name) => el.style.getPropertyValue(name);
    if (k === 'display') return el.hidden ? 'none' : (el.style.display || 'block');
    return typeof k === 'string' ? el.style[k] : undefined;
  } });
  g.alert = g.confirm = g.prompt = g.print = g.focus = g.blur = g.scrollTo = g.scrollBy = g.scroll = g.postMessage = () => {};
  g.open = () => null; g.close = () => {}; g.getSelection = () => document.getSelection();
  g.CSS = { supports: () => false, escape: (s) => String(s).replace(/[^\w-]/g, (c) => '\\' + c) };
  for (const [name, value] of Object.entries({ Event: dom.Event, CustomEvent: dom.CustomEvent, EventTarget: dom.EventTarget, Node: dom.Node, Element: dom.Element, Text: dom.Text,
    Comment: dom.Comment, Document: dom.Document, DocumentFragment: dom.DocumentFragment, HTMLElement, HTMLCanvasElement, HTMLImageElement, HTMLMediaElement, HTMLAudioElement,
    HTMLVideoElement, SVGElement: dom.Element, ImageData, Path2D })) g[name] = value;
  for (const name of ['KeyboardEvent', 'MouseEvent', 'PointerEvent', 'WheelEvent', 'TouchEvent', 'FocusEvent', 'InputEvent', 'UIEvent', 'ErrorEvent', 'PromiseRejectionEvent', 'GamepadEvent', 'MessageEvent', 'ProgressEvent', 'StorageEvent'])
    g[name] = class extends dom.Event { constructor(type, init = {}) { super(type, init); if (this.key === undefined && name === 'KeyboardEvent') { this.key = ''; this.code = ''; } this.getModifierState = () => false; } };
  g.Image = function Image(w, h) { const i = document.createElement('img'); if (w) i.width = w; if (h) i.height = h; return i; };
  g.Audio = function Audio(src) { const a = document.createElement('audio'); if (src) a.src = src; return a; };
  g.ImageBitmap = class ImageBitmap { constructor(w = 1, h = 1) { this.width = w; this.height = h; } close() {} };
  g.createImageBitmap = (src) => { note('createImageBitmap'); return Promise.resolve(new g.ImageBitmap(src.width || 1, src.height || 1)); };
  g.OffscreenCanvas = class OffscreenCanvas { constructor(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; c.convertToBlob = () => Promise.resolve(new Blob([])); return c; } };
  g.VideoFrame = class VideoFrame {};
  for (const name of ['ResizeObserver', 'MutationObserver', 'IntersectionObserver', 'PerformanceObserver'])
    g[name] = class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } };
  g.DOMParser = class { parseFromString(text) { return dom.createDocument(text); } };
  g.XMLSerializer = class { serializeToString(n) { return n.outerHTML || ''; } };
  g.DOMRect = class { constructor(x = 0, y = 0, w = 0, h = 0) { Object.assign(this, { x, y, width: w, height: h, left: x, top: y, right: x + w, bottom: y + h }); } };

  // MARK: storage
  const memory = new Map();
  const store = host.storage || { get: (k) => memory.get(k), set: (k, v) => void memory.set(k, v), remove: (k) => void memory.delete(k), keys: () => [...memory.keys()] };
  const storage = (prefix) => ({
    getItem: (k) => { const v = store.get(prefix + k); return v === undefined ? null : v; },
    setItem: (k, v) => store.set(prefix + k, String(v)),
    removeItem: (k) => store.remove(prefix + k),
    clear: () => { for (const k of store.keys()) if (k.startsWith(prefix)) store.remove(k); },
    key: (i) => store.keys().filter(k => k.startsWith(prefix))[i]?.slice(prefix.length) ?? null,
    get length() { return store.keys().filter(k => k.startsWith(prefix)).length; },
  });
  const define = (name, value) => { try { Object.defineProperty(g, name, { value, configurable: true, writable: true }); } catch (e) { g[name] = value; } };
  define('localStorage', storage('local:')); define('sessionStorage', storage('session:'));
  // no IndexedDB: an open fails as it does in a browser that refuses storage, and the game builds its terrain afresh
  g.indexedDB = {
    open() { note('indexedDB.open'); const r = { onerror: null, onsuccess: null, onupgradeneeded: null, onblocked: null, error: new Error('no IndexedDB here'), result: null, addEventListener(t, f) { this['on' + t] = f; } };
      g.setTimeout(() => r.onerror && r.onerror({ target: r }), 0); return r; },
    deleteDatabase() { return { onerror: null, onsuccess: null }; },
  };
  g.caches = undefined;

  // MARK: files and the network. The game's own files come from the host; anything else is refused (the live feeds)
  const pathOf = (url) => {
    const u = new URL(String(url && url.url || url), location.href);
    if (u.protocol === 'file:' && host.rootURL && u.href.startsWith(host.rootURL)) return decodeURIComponent(u.href.slice(host.rootURL.length).split(/[?#]/)[0]);
    if (u.origin !== ORIGIN) return null;
    return decodeURIComponent(u.pathname).replace(/^\/+/, '');
  };
  env.pathOf = pathOf;
  class Body {
    constructor(bytes) { this._bytes = bytes; }
    pipeThrough(transform) { return new Body(transform._run(this._bytes)); }
    getReader() { let done = false; const bytes = this._bytes; return { read: () => Promise.resolve(done ? { done: true, value: undefined } : (done = true, { done: false, value: bytes })), releaseLock() {}, cancel: () => Promise.resolve() }; }
  }
  const toBytes = (b) => b == null ? new Uint8Array(0) : b instanceof Body ? b._bytes : typeof b === 'string' ? new g.TextEncoder().encode(b)
    : b instanceof Uint8Array ? b : b instanceof ArrayBuffer ? new Uint8Array(b) : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
    : b instanceof g.Blob ? b._bytes : new Uint8Array(0);
  class Headers {
    constructor(init = {}) { this._m = new Map(); for (const [k, v] of init instanceof Headers ? init._m : Object.entries(init)) this._m.set(k.toLowerCase(), String(v)); }
    get(k) { return this._m.get(k.toLowerCase()) ?? null; } has(k) { return this._m.has(k.toLowerCase()); } set(k, v) { this._m.set(k.toLowerCase(), String(v)); }
    forEach(f) { this._m.forEach((v, k) => f(v, k)); } entries() { return this._m.entries(); } [Symbol.iterator]() { return this._m.entries(); }
  }
  class Response {
    constructor(body, init = {}) {
      this._bytes = toBytes(body); this.status = init.status ?? 200; this.ok = this.status >= 200 && this.status < 300; this.statusText = init.statusText || '';
      this.headers = new Headers(init.headers || {}); this.url = init.url || ''; this.type = 'basic'; this.redirected = false; this.bodyUsed = false;
    }
    get body() { return new Body(this._bytes); }
    arrayBuffer() { const b = this._bytes; return Promise.resolve(b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b.buffer : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
    bytes() { return Promise.resolve(this._bytes); }
    text() { return Promise.resolve(new g.TextDecoder().decode(this._bytes)); }
    json() { return this.text().then(JSON.parse); }
    blob() { return Promise.resolve(new g.Blob([this._bytes], { type: this.headers.get('content-type') || '' })); }
    clone() { return new Response(this._bytes, { status: this.status, headers: this.headers, url: this.url }); }
  }
  class Blob {
    constructor(parts = [], options = {}) {
      const chunks = parts.map(toBytes), total = chunks.reduce((a, c) => a + c.length, 0);
      this._bytes = new Uint8Array(total); let o = 0; for (const c of chunks) { this._bytes.set(c, o); o += c.length; }
      this.size = total; this.type = options.type || '';
    }
    arrayBuffer() { return Promise.resolve(this._bytes.buffer); } text() { return Promise.resolve(new g.TextDecoder().decode(this._bytes)); }
    slice(a = 0, b = this.size, type = '') { return new Blob([this._bytes.subarray(a, b)], { type }); }
    stream() { return new Body(this._bytes); }
  }
  class DecompressionStream {
    constructor(format) { if (format !== 'gzip') throw new TypeError(`DecompressionStream: ${format} isn't here`); }
    _run(bytes) { return host.inflate(bytes); }
  }
  const TYPES = { js: 'text/javascript', json: 'application/json', css: 'text/css', html: 'text/html', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', gz: 'application/octet-stream', bin: 'application/octet-stream' };
  const fetchStats = { files: 0, bytes: 0, refused: 0 };
  env.fetchStats = fetchStats;
  g.fetch = (input, init = {}) => {
    const url = String(input && input.url || input), path = pathOf(url);
    if (init.signal && init.signal.aborted) return Promise.reject(new Error('aborted'));
    if (path == null) { fetchStats.refused++; note(`fetch ${new URL(url, location.href).host}`); return Promise.reject(new TypeError(`fetch: no network here (${url})`)); }
    const bytes = host.readFile(path === '' ? 'index.html' : path);
    if ((init.method || 'GET') === 'HEAD') return Promise.resolve(new Response(null, { status: bytes ? 200 : 404, url }));
    if (!bytes) return Promise.resolve(new Response(null, { status: 404, statusText: 'Not Found', url }));
    fetchStats.files++; fetchStats.bytes += bytes.length;
    return Promise.resolve(new Response(bytes, { status: 200, url, headers: { 'content-type': TYPES[path.split('.').pop()] || 'application/octet-stream', 'content-length': String(bytes.length) } }));
  };
  Object.assign(g, { Response, Headers, Blob, DecompressionStream });
  g.Request = class Request { constructor(url, init = {}) { this.url = String(url); Object.assign(this, init); } };
  g.File = class File extends Blob { constructor(parts, name, o) { super(parts, o); this.name = name; } };
  g.FileReader = class FileReader { readAsDataURL() { note('FileReader'); g.setTimeout(() => { this.result = 'data:;base64,'; this.onload && this.onload({ target: this }); this.onloadend && this.onloadend({ target: this }); }, 0); } readAsArrayBuffer(b) { g.setTimeout(() => { this.result = b._bytes.buffer; this.onload && this.onload({ target: this }); }, 0); } };
  const objectURLs = new Map(); let objectURLId = 1;
  g.URL.createObjectURL = (blob) => { const u = `blob:${ORIGIN}/${objectURLId++}`; objectURLs.set(u, blob); return u; };
  g.URL.revokeObjectURL = (u) => { objectURLs.delete(u); };
  g.XMLHttpRequest = class XMLHttpRequest { open() { note('XMLHttpRequest'); } send() { g.setTimeout(() => this.onerror && this.onerror(new dom.Event('error')), 0); } setRequestHeader() {} addEventListener(t, f) { this['on' + t] = f; } abort() {} };
  g.WebSocket = class WebSocket { constructor(url) { note('WebSocket'); this.readyState = 3; g.setTimeout(() => { this.onerror && this.onerror(new dom.Event('error')); this.onclose && this.onclose(new dom.Event('close')); }, 0); } send() {} close() {} addEventListener(t, f) { this['on' + t] = f; } removeEventListener() {} };
  g.EventSource = undefined; g.Worker = undefined; g.SharedWorker = undefined; g.BroadcastChannel = undefined; g.MediaRecorder = undefined; g.Notification = undefined;

  // MARK: audio
  const audio = makeAudioContextClass(() => host.now());
  Object.assign(g, host.audio || audio);
  g.webkitAudioContext = g.AudioContext;
  for (const name of ['AudioNode', 'AudioParam', 'GainNode', 'OscillatorNode', 'AudioBufferSourceNode', 'BiquadFilterNode', 'PannerNode', 'ConvolverNode', 'AudioWorkletNode', 'MediaStream'])
    if (!g[name]) g[name] = class {};

  // MARK: what the host tells the page
  env.resize = (w, h) => { env.width = g.innerWidth = g.outerWidth = w; env.height = g.innerHeight = g.outerHeight = h; windowTarget.dispatchEvent(new dom.Event('resize')); };
  env.key = (type, code, key, extra = {}) => {
    const e = new g.KeyboardEvent(type, { bubbles: true, cancelable: true, code, key, repeat: false, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...extra });
    (document.activeElement || document.body).dispatchEvent(e);
    return e;
  };
  env.report = (e, kind = 'error') => {
    const ev = new g.ErrorEvent(kind, kind === 'error' ? { error: e, message: String(e && e.message || e), filename: '', lineno: 0, cancelable: true } : { reason: e, cancelable: true });
    windowTarget.dispatchEvent(ev);
  };
  env.loaded = () => {
    document.dispatchEvent(new dom.Event('DOMContentLoaded', { bubbles: true }));
    windowTarget.dispatchEvent(new dom.Event('load'));
    windowTarget.dispatchEvent(new dom.Event('pageshow'));
  };
  return env;
}
