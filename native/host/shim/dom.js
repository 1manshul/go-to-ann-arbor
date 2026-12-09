// A small DOM for running the game's page outside a browser: enough of Node, Element, Document, events, classList,
// style, dataset, an HTML parser and a selector matcher for the game's HUD code to run unchanged. It lays nothing out
// and draws nothing by itself: a renderer walks this tree (see ../README.md). Engine-agnostic: plain ES2020, no host calls.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style']);
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const kebab = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const decode = (s) => s.indexOf('&') < 0 ? s : s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', times: '×', middot: '·', hellip: '…', mdash: '—', ndash: '–', deg: '°', larr: '←', rarr: '→', uarr: '↑', darr: '↓' })[e] ?? m;
});
const escapeText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export class Event {
  constructor(type, init = {}) {
    this.type = type; this.bubbles = !!init.bubbles; this.cancelable = !!init.cancelable; this.composed = !!init.composed;
    this.defaultPrevented = false; this.target = null; this.currentTarget = null; this.timeStamp = globalThis.performance ? performance.now() : 0;
    this._stop = false; this._stopNow = false; this.isTrusted = false;
    for (const k in init) if (!(k in this)) this[k] = init[k];
  }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this._stop = true; }
  stopImmediatePropagation() { this._stop = this._stopNow = true; }
  composedPath() { const p = []; for (let n = this.target; n; n = n.parentNode || n.defaultView) p.push(n); return p; }
}
export class CustomEvent extends Event { constructor(type, init = {}) { super(type, init); this.detail = init.detail ?? null; } }

export class EventTarget {
  addEventListener(type, fn, opts) {
    if (!fn) return;
    const l = (this._listeners || (this._listeners = new Map()));
    const list = l.get(type) || (l.set(type, []), l.get(type));
    const capture = opts === true || !!(opts && opts.capture);
    if (list.some(e => e.fn === fn && e.capture === capture)) return;
    const entry = { fn, capture, once: !!(opts && opts.once) };
    list.push(entry);
    const signal = opts && opts.signal;
    if (signal) signal.addEventListener('abort', () => this.removeEventListener(type, fn, opts));
  }
  removeEventListener(type, fn, opts) {
    const list = this._listeners && this._listeners.get(type);
    if (!list) return;
    const capture = opts === true || !!(opts && opts.capture);
    const i = list.findIndex(e => e.fn === fn && e.capture === capture);
    if (i >= 0) list.splice(i, 1);
  }
  _fire(event, phaseCapture) {
    const list = this._listeners && this._listeners.get(event.type);
    const on = !phaseCapture && typeof this['on' + event.type] === 'function' ? this['on' + event.type] : null;
    if (!list && !on) return;
    event.currentTarget = this;
    if (on) { try { on.call(this, event); } catch (e) { reportError(e); } }
    if (list) for (const entry of [...list]) {
      if (event._stopNow) break;
      if (event.target !== this && entry.capture !== phaseCapture) continue;
      if (entry.once) this.removeEventListener(event.type, entry.fn, entry.capture);
      try { typeof entry.fn === 'function' ? entry.fn.call(this, event) : entry.fn.handleEvent(event); } catch (e) { reportError(e); }
    }
  }
  dispatchEvent(event) {
    event.target = this;
    const path = [];
    for (let n = this.parentNode || this._eventParent; n; n = n.parentNode || n._eventParent) path.push(n);
    for (let i = path.length - 1; i >= 0 && !event._stop; i--) path[i]._fire(event, true);
    if (!event._stop) this._fire(event, false);
    if (event.bubbles) for (let i = 0; i < path.length && !event._stop; i++) path[i]._fire(event, false);
    return !event.defaultPrevented;
  }
}
function reportError(e) { (globalThis.console || { error() {} }).error(e && e.stack || e); }

export class Node extends EventTarget {
  constructor() { super(); this.parentNode = null; this.childNodes = []; this.ownerDocument = null; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get nextSibling() { const p = this.parentNode; return p ? p.childNodes[p.childNodes.indexOf(this) + 1] || null : null; }
  get previousSibling() { const p = this.parentNode; return p ? p.childNodes[p.childNodes.indexOf(this) - 1] || null : null; }
  get isConnected() { for (let n = this; n; n = n.parentNode) if (n.nodeType === 9) return true; return false; }
  hasChildNodes() { return this.childNodes.length > 0; }
  contains(o) { for (let n = o; n; n = n.parentNode) if (n === this) return true; return false; }
  getRootNode() { let n = this; while (n.parentNode) n = n.parentNode; return n; }
  _adopt(node) {
    if (node.nodeType === 11) { const kids = [...node.childNodes]; node.childNodes.length = 0; for (const k of kids) k.parentNode = null; return kids; }
    if (node.parentNode) node.parentNode.removeChild(node);
    return [node];
  }
  appendChild(node) { for (const n of this._adopt(node)) { n.parentNode = this; this.childNodes.push(n); } this._changed(); return node; }
  insertBefore(node, ref) {
    if (!ref) return this.appendChild(node);
    const nodes = this._adopt(node), i = this.childNodes.indexOf(ref);
    if (i < 0) throw new Error('insertBefore: the reference is not a child');
    for (const n of nodes) n.parentNode = this;
    this.childNodes.splice(i, 0, ...nodes); this._changed(); return node;
  }
  removeChild(node) { const i = this.childNodes.indexOf(node); if (i < 0) throw new Error('removeChild: not a child'); this.childNodes.splice(i, 1); node.parentNode = null; this._changed(); return node; }
  replaceChild(node, old) { this.insertBefore(node, old); this.removeChild(old); return old; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  _changed() { const d = this.ownerDocument || (this.nodeType === 9 ? this : null); if (d) d._version++; }
  get textContent() { return this.childNodes.map(c => c.nodeType === 8 ? '' : c.textContent).join(''); }
  set textContent(v) { for (const c of this.childNodes) c.parentNode = null; this.childNodes.length = 0; if (v != null && v !== '') this.appendChild(new Text(String(v), this.ownerDocument)); else this._changed(); }
  cloneNode(deep) { const c = this._clone(); if (deep) for (const k of this.childNodes) c.appendChild(k.cloneNode(true)); return c; }
  compareDocumentPosition() { return 0; }
}
Object.assign(Node, { ELEMENT_NODE: 1, TEXT_NODE: 3, COMMENT_NODE: 8, DOCUMENT_NODE: 9, DOCUMENT_FRAGMENT_NODE: 11 });

export class Text extends Node {
  constructor(data = '', doc = null) { super(); this.nodeType = 3; this.nodeName = '#text'; this.data = data; this.ownerDocument = doc; }
  get textContent() { return this.data; } set textContent(v) { this.data = String(v); this._changed(); }
  get nodeValue() { return this.data; } set nodeValue(v) { this.textContent = v; }
  _clone() { return new Text(this.data, this.ownerDocument); }
}
export class Comment extends Node {
  constructor(data = '', doc = null) { super(); this.nodeType = 8; this.nodeName = '#comment'; this.data = data; this.ownerDocument = doc; }
  get textContent() { return this.data; } set textContent(v) { this.data = String(v); }
  _clone() { return new Comment(this.data, this.ownerDocument); }
}

class ClassList {
  constructor(el) { this.el = el; }
  get _list() { const c = this.el.getAttribute('class'); return c ? c.split(/\s+/).filter(Boolean) : []; }
  get length() { return this._list.length; }
  get value() { return this.el.getAttribute('class') || ''; }
  contains(c) { return this._list.includes(c); }
  add(...cs) { const l = this._list; let ch = false; for (const c of cs) if (!l.includes(c)) { l.push(c); ch = true; } if (ch) this.el.setAttribute('class', l.join(' ')); }
  remove(...cs) { const l = this._list, n = l.filter(c => !cs.includes(c)); if (n.length !== l.length) this.el.setAttribute('class', n.join(' ')); }
  toggle(c, force) { const has = this.contains(c), want = force === undefined ? !has : !!force; if (want !== has) want ? this.add(c) : this.remove(c); return want; }
  replace(a, b) { if (this.contains(a)) { this.remove(a); this.add(b); return true; } return false; }
  item(i) { return this._list[i] ?? null; }
  forEach(f) { this._list.forEach(f); }
  [Symbol.iterator]() { return this._list[Symbol.iterator](); }
  toString() { return this.value; }
}

// element.style: properties by camelCase or kebab-case, custom properties, cssText
function makeStyle(el) {
  const map = new Map();
  const api = {
    setProperty(k, v) { if (v == null || v === '') map.delete(k); else map.set(k, String(v)); el._changed(); },
    getPropertyValue(k) { return map.get(k) ?? ''; },
    removeProperty(k) { const v = map.get(k) ?? ''; map.delete(k); el._changed(); return v; },
    get cssText() { return [...map].map(([k, v]) => `${k}: ${v};`).join(' '); },
    set cssText(t) { map.clear(); for (const part of String(t).split(';')) { const i = part.indexOf(':'); if (i > 0) map.set(part.slice(0, i).trim(), part.slice(i + 1).trim()); } el._changed(); },
    get length() { return map.size; },
    item(i) { return [...map.keys()][i]; },
    _map: map,
  };
  return new Proxy(api, {
    get(t, k) { if (k in t || typeof k === 'symbol') return t[k]; return map.get(k.startsWith('--') ? k : kebab(k)) ?? ''; },
    set(t, k, v) { if (k === 'cssText') { t.cssText = v; return true; } if (typeof k === 'symbol') { t[k] = v; return true; } t.setProperty(k.startsWith('--') ? k : kebab(k), v); return true; },
    has() { return true; },
  });
}

const REFLECT_BOOL = ['disabled', 'hidden', 'checked', 'selected', 'readonly', 'required', 'multiple', 'autoplay', 'loop', 'muted', 'controls', 'open', 'inert', 'draggable'];
const REFLECT_STR = ['id', 'title', 'lang', 'name', 'type', 'href', 'src', 'alt', 'rel', 'role', 'placeholder', 'min', 'max', 'step', 'target', 'crossOrigin', 'htmlFor', 'media', 'slot'];

export class Element extends Node {
  constructor(tag, doc, ns = null) {
    super(); this.nodeType = 1; this.namespaceURI = ns || 'http://www.w3.org/1999/xhtml'; this.localName = ns ? tag : tag.toLowerCase();
    this.tagName = this.nodeName = ns ? tag : tag.toUpperCase(); this.ownerDocument = doc; this._attrs = new Map();
    this.scrollTop = 0; this.scrollLeft = 0;
  }
  // attributes
  getAttribute(k) { const v = this._attrs.get(k); return v === undefined ? null : v; }
  setAttribute(k, v) {
    v = String(v);
    if (this._attrs.get(k) === v) return;
    this._attrs.set(k, v);
    if (k === 'style' && this._style) this._style.cssText = v;
    if (k === 'id' && this.ownerDocument) this.ownerDocument._ids = null;
    this._changed();
  }
  hasAttribute(k) { return this._attrs.has(k); }
  removeAttribute(k) { if (this._attrs.delete(k)) { if (k === 'id' && this.ownerDocument) this.ownerDocument._ids = null; this._changed(); } }
  toggleAttribute(k, force) { const want = force === undefined ? !this.hasAttribute(k) : !!force; want ? this.setAttribute(k, '') : this.removeAttribute(k); return want; }
  getAttributeNames() { return [...this._attrs.keys()]; }
  get attributes() { return [...this._attrs].map(([name, value]) => ({ name, value })); }
  setAttributeNS(_, k, v) { this.setAttribute(k, v); } getAttributeNS(_, k) { return this.getAttribute(k); } removeAttributeNS(_, k) { this.removeAttribute(k); }
  get className() { return this.getAttribute('class') || ''; } set className(v) { this.setAttribute('class', v); }
  get classList() { return this._classList || (this._classList = new ClassList(this)); }
  get style() {
    if (!this._style) { this._style = makeStyle(this); const s = this._attrs.get('style'); if (s) this._style.cssText = s; }
    return this._style;
  }
  set style(v) { this.style.cssText = v; }
  get dataset() {
    return this._dataset || (this._dataset = new Proxy({}, {
      get: (_, k) => typeof k === 'string' ? (this._attrs.get('data-' + kebab(k))) : undefined,
      set: (_, k, v) => { this.setAttribute('data-' + kebab(k), v); return true; },
      has: (_, k) => this._attrs.has('data-' + kebab(k)),
      deleteProperty: (_, k) => { this.removeAttribute('data-' + kebab(k)); return true; },
      ownKeys: () => [...this._attrs.keys()].filter(k => k.startsWith('data-')).map(k => camel(k.slice(5))),
      getOwnPropertyDescriptor: (_, k) => this._attrs.has('data-' + kebab(k)) ? { value: this._attrs.get('data-' + kebab(k)), enumerable: true, configurable: true, writable: true } : undefined,
    }));
  }
  // tree
  get children() { return this.childNodes.filter(c => c.nodeType === 1); }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0] || null; }
  get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
  get nextElementSibling() { for (let n = this.nextSibling; n; n = n.nextSibling) if (n.nodeType === 1) return n; return null; }
  get previousElementSibling() { for (let n = this.previousSibling; n; n = n.previousSibling) if (n.nodeType === 1) return n; return null; }
  _nodes(items) { const f = new DocumentFragment(this.ownerDocument); for (const i of items) f.appendChild(i instanceof Node ? i : new Text(String(i), this.ownerDocument)); return f; }
  append(...items) { this.appendChild(this._nodes(items)); }
  prepend(...items) { this.insertBefore(this._nodes(items), this.firstChild); }
  before(...items) { if (this.parentNode) this.parentNode.insertBefore(this._nodes(items), this); }
  after(...items) { if (this.parentNode) this.parentNode.insertBefore(this._nodes(items), this.nextSibling); }
  replaceWith(...items) { const p = this.parentNode; if (!p) return; p.insertBefore(this._nodes(items), this); p.removeChild(this); }
  replaceChildren(...items) { for (const c of this.childNodes) c.parentNode = null; this.childNodes.length = 0; this.append(...items); }
  insertAdjacentElement(where, el) {
    if (where === 'beforebegin') this.before(el); else if (where === 'afterend') this.after(el);
    else if (where === 'afterbegin') this.prepend(el); else this.append(el);
    return el;
  }
  insertAdjacentHTML(where, html) { const f = new DocumentFragment(this.ownerDocument); parseInto(f, html, this.ownerDocument); this.insertAdjacentElement(where, f); }
  insertAdjacentText(where, text) { this.insertAdjacentElement(where, new Text(text, this.ownerDocument)); }
  get innerHTML() { return this.childNodes.map(serialize).join(''); }
  set innerHTML(html) { for (const c of this.childNodes) c.parentNode = null; this.childNodes.length = 0; parseInto(this, String(html), this.ownerDocument); this._changed(); }
  get outerHTML() { return serialize(this); }
  get innerText() { return this.textContent; } set innerText(v) { this.textContent = v; }
  // selectors
  matches(sel) { return matchesSelector(this, sel); }
  closest(sel) { for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (matchesSelector(n, sel)) return n; return null; }
  querySelector(sel) { return queryAll(this, sel, true)[0] || null; }
  querySelectorAll(sel) { return queryAll(this, sel, false); }
  getElementsByTagName(tag) { return queryAll(this, tag, false); }
  getElementsByClassName(c) { return queryAll(this, '.' + c.trim().split(/\s+/).join('.'), false); }
  // geometry: nothing is laid out here; the viewport's size stands in for what fills it (the layout hook may replace this)
  getBoundingClientRect() {
    const box = this.ownerDocument && this.ownerDocument._layout ? this.ownerDocument._layout(this) : null;
    const { x = 0, y = 0, width = 0, height = 0 } = box || {};
    return { x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON() { return this; } };
  }
  getClientRects() { return [this.getBoundingClientRect()]; }
  get clientWidth() { return this.getBoundingClientRect().width; } get clientHeight() { return this.getBoundingClientRect().height; }
  get offsetWidth() { return this.getBoundingClientRect().width; } get offsetHeight() { return this.getBoundingClientRect().height; }
  get offsetLeft() { return this.getBoundingClientRect().x; } get offsetTop() { return this.getBoundingClientRect().y; }
  get offsetParent() { return this.parentElement; }
  get scrollWidth() { return this.clientWidth; } get scrollHeight() { return this.clientHeight; }
  scrollIntoView() {} scrollTo() {} scrollBy() {} scroll() {}
  focus() { const d = this.ownerDocument; if (d && d.activeElement !== this) { const old = d.activeElement; d.activeElement = this; old && old.dispatchEvent(new Event('blur')); this.dispatchEvent(new Event('focus')); } }
  blur() { const d = this.ownerDocument; if (d && d.activeElement === this) { d.activeElement = d.body; this.dispatchEvent(new Event('blur')); } }
  click() { this.dispatchEvent(new Event('click', { bubbles: true, cancelable: true })); }
  animate() { return { cancel() {}, finish() {}, play() {}, pause() {}, finished: Promise.resolve(), addEventListener() {}, onfinish: null }; }
  getAnimations() { return []; }
  setPointerCapture() {} releasePointerCapture() {} hasPointerCapture() { return false; }
  requestPointerLock() { return Promise.resolve(); } requestFullscreen() { return Promise.resolve(); }
  attachShadow() { return new DocumentFragment(this.ownerDocument); }
  get tabIndex() { return Number(this.getAttribute('tabindex') ?? -1); } set tabIndex(v) { this.setAttribute('tabindex', v); }
  get value() { return this._value !== undefined ? this._value : (this.getAttribute('value') ?? (this.localName === 'select' ? (this.querySelector('option[selected]') || this.querySelector('option'))?.value ?? '' : this.localName === 'option' || this.localName === 'textarea' ? this.textContent : '')); }
  set value(v) { this._value = String(v); this._changed(); }
  get options() { return this.querySelectorAll('option'); }
  get selectedIndex() { const o = this.options; const v = this.value; return o.findIndex(x => x.value === v); } set selectedIndex(i) { const o = this.options[i]; if (o) this.value = o.value; }
  get valueAsNumber() { return Number(this.value); }
  select() {} setSelectionRange() {} checkValidity() { return true; } reportValidity() { return true; }
  _clone() { const c = this.ownerDocument.createElementNS(this.namespaceURI, this.localName); for (const [k, v] of this._attrs) c._attrs.set(k, v); return c; }
  toString() { return `[object ${this.constructor.name}]`; }
}
for (const k of REFLECT_BOOL) Object.defineProperty(Element.prototype, k === 'readonly' ? 'readOnly' : k, { get() { return this.hasAttribute(k); }, set(v) { v ? this.setAttribute(k, '') : this.removeAttribute(k); }, configurable: true });
for (const k of REFLECT_STR) { const a = k === 'htmlFor' ? 'for' : k.toLowerCase(); Object.defineProperty(Element.prototype, k, { get() { return this.getAttribute(a) ?? ''; }, set(v) { this.setAttribute(a, v); }, configurable: true }); }

export class DocumentFragment extends Node {
  constructor(doc) { super(); this.nodeType = 11; this.nodeName = '#document-fragment'; this.ownerDocument = doc; }
  get children() { return this.childNodes.filter(c => c.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  append(...items) { for (const i of items) this.appendChild(i instanceof Node ? i : new Text(String(i), this.ownerDocument)); }
  querySelector(sel) { return queryAll(this, sel, true)[0] || null; }
  querySelectorAll(sel) { return queryAll(this, sel, false); }
  getElementById(id) { return queryAll(this, '#' + id, true)[0] || null; }
  _clone() { return new DocumentFragment(this.ownerDocument); }
}

export class Document extends Node {
  constructor() {
    super(); this.nodeType = 9; this.nodeName = '#document'; this._version = 0; this._ids = null; this._idsAt = -1; this._factories = new Map();
    this.readyState = 'complete'; this.visibilityState = 'visible'; this.hidden = false; this.activeElement = null; this.pointerLockElement = null;
    this.fullscreenElement = null; this.fonts = { ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => true, add() {}, addEventListener() {}, forEach() {} };
    this.cookie = ''; this.referrer = ''; this.title = ''; this.styleSheets = []; this.scripts = []; this.currentScript = null; this.fullscreenEnabled = false;
    this.implementation = { createHTMLDocument: () => createDocument('<!DOCTYPE html><html><head></head><body></body></html>') };
  }
  get documentElement() { return this.childNodes.find(c => c.nodeType === 1) || null; }
  get head() { return this.documentElement?.children.find(c => c.localName === 'head') || null; }
  get body() { return this.documentElement?.children.find(c => c.localName === 'body') || null; }
  get scrollingElement() { return this.documentElement; }
  createElement(tag) { return this.createElementNS(null, String(tag).toLowerCase()); }
  createElementNS(ns, tag) {
    const html = !ns || ns === 'http://www.w3.org/1999/xhtml', make = html && this._factories.get(tag);
    return make ? make(this) : new Element(tag, this, html ? null : ns);
  }
  createTextNode(t) { return new Text(String(t), this); }
  createComment(t) { return new Comment(String(t), this); }
  createDocumentFragment() { return new DocumentFragment(this); }
  createEvent() { const e = new Event(''); e.initEvent = (t, b, c) => { e.type = t; e.bubbles = !!b; e.cancelable = !!c; }; return e; }
  createRange() { return { setStart() {}, setEnd() {}, selectNodeContents() {}, collapse() {}, getBoundingClientRect: () => ({ x: 0, y: 0, width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 }), createContextualFragment: (h) => { const f = new DocumentFragment(this); parseInto(f, h, this); return f; } }; }
  getElementById(id) {
    if (!this._ids || this._idsAt !== this._version) {
      this._ids = new Map(); this._idsAt = this._version;
      const walk = (n) => { for (const c of n.childNodes) if (c.nodeType === 1) { const i = c._attrs.get('id'); if (i && !this._ids.has(i)) this._ids.set(i, c); walk(c); } };
      walk(this);
    }
    return this._ids.get(String(id)) || null;
  }
  querySelector(sel) { return queryAll(this, sel, true)[0] || null; }
  querySelectorAll(sel) { return queryAll(this, sel, false); }
  getElementsByTagName(tag) { return queryAll(this, tag, false); }
  getElementsByClassName(c) { return queryAll(this, '.' + c, false); }
  getElementsByName(n) { return queryAll(this, `[name="${n}"]`, false); }
  elementFromPoint() { return this.body; } elementsFromPoint() { return [this.body]; }
  hasFocus() { return true; } exitPointerLock() {} exitFullscreen() { return Promise.resolve(); }
  getSelection() { return { removeAllRanges() {}, addRange() {}, toString: () => '', rangeCount: 0 }; }
  execCommand() { return false; }
  _clone() { return new Document(); }
}

// MARK: HTML in and out

function serialize(n) {
  if (n.nodeType === 3) return escapeText(n.data);
  if (n.nodeType === 8) return `<!--${n.data}-->`;
  if (n.nodeType !== 1) return n.childNodes.map(serialize).join('');
  let s = '<' + n.localName;
  for (const [k, v] of n._attrs) s += v === '' ? ` ${k}` : ` ${k}="${String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  if (VOID.has(n.localName)) return s + '>';
  return s + '>' + (RAW.has(n.localName) ? n.textContent : n.childNodes.map(serialize).join('')) + `</${n.localName}>`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
// A forgiving parser for the page's own HTML and what the game sets as innerHTML: tags, attributes, text, comments,
// raw text in script and style, void elements, svg's namespace. No implied tags beyond what the game's markup needs.
export function parseInto(parent, html, doc) {
  const stack = [parent];
  let i = 0;
  const n = html.length;
  const top = () => stack[stack.length - 1];
  const inSvg = () => { for (let k = stack.length - 1; k >= 0; k--) if (stack[k].namespaceURI === SVG_NS) return stack[k].localName !== 'foreignObject'; return false; };
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { const t = html.slice(i); if (t) top().appendChild(new Text(decode(t), doc)); break; }
    if (lt > i) top().appendChild(new Text(decode(html.slice(i, lt)), doc));
    if (html.startsWith('<!--', lt)) { const e = html.indexOf('-->', lt + 4); top().appendChild(new Comment(html.slice(lt + 4, e < 0 ? n : e), doc)); i = e < 0 ? n : e + 3; continue; }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') { const e = html.indexOf('>', lt); i = e < 0 ? n : e + 1; continue; }
    if (html[lt + 1] === '/') {
      const e = html.indexOf('>', lt), name = html.slice(lt + 2, e < 0 ? n : e).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].localName.toLowerCase() === name) { stack.length = k; break; }
      i = e < 0 ? n : e + 1; continue;
    }
    const m = /^<([a-zA-Z][^\s/>]*)/.exec(html.slice(lt, lt + 64));
    if (!m) { top().appendChild(new Text('<', doc)); i = lt + 1; continue; }
    let j = lt + m[0].length;
    const svg = m[1].toLowerCase() === 'svg' || inSvg();
    const el = svg ? doc.createElementNS(SVG_NS, m[1]) : doc.createElement(m[1]);
    let selfClose = false;
    for (;;) {
      while (j < n && /\s/.test(html[j])) j++;
      if (j >= n) break;
      if (html[j] === '>') { j++; break; }
      if (html[j] === '/' && html[j + 1] === '>') { selfClose = true; j += 2; break; }
      let k = j;
      while (k < n && !/[\s=>]/.test(html[k]) && !(html[k] === '/' && html[k + 1] === '>')) k++;
      const name = html.slice(j, k);
      j = k;
      while (j < n && /\s/.test(html[j])) j++;
      let value = '';
      if (html[j] === '=') {
        j++;
        while (j < n && /\s/.test(html[j])) j++;
        const q = html[j];
        if (q === '"' || q === "'") { const e = html.indexOf(q, j + 1); value = html.slice(j + 1, e < 0 ? n : e); j = e < 0 ? n : e + 1; }
        else { k = j; while (k < n && !/[\s>]/.test(html[k])) k++; value = html.slice(j, k); j = k; }
      }
      if (name) el._attrs.set(svg ? name : name.toLowerCase(), decode(value));
    }
    const tag = el.localName.toLowerCase();
    // a <p> or <li> or <option> left open is closed by the next one
    if (!svg && (tag === 'li' || tag === 'option' || tag === 'p' || tag === 'tr' || tag === 'td' || tag === 'th') && top().localName === tag) stack.pop();
    top().appendChild(el);
    i = j;
    if (selfClose || (!svg && VOID.has(tag))) continue;
    if (!svg && RAW.has(tag)) {
      const close = html.toLowerCase().indexOf('</' + tag, i), text = html.slice(i, close < 0 ? n : close);
      if (text) el.appendChild(new Text(text, doc));
      const e = close < 0 ? -1 : html.indexOf('>', close);
      i = e < 0 ? n : e + 1; continue;
    }
    stack.push(el);
  }
}

export function createDocument(html) {
  const doc = new Document();
  parseInto(doc, html, doc);
  if (!doc.documentElement) doc.appendChild(doc.createElement('html'));
  const root = doc.documentElement;
  if (!doc.head) root.insertBefore(doc.createElement('head'), root.firstChild);
  if (!doc.body) root.appendChild(doc.createElement('body'));
  doc.activeElement = doc.body;
  return doc;
}

// MARK: Selectors (compound selectors with tag, #id, .class, [attr op value], :not(), a few pseudo-classes; the
// combinators space, >, + and ~; lists with commas)

const selectorCache = new Map();
function parseSelector(text) {
  let cached = selectorCache.get(text);
  if (cached) return cached;
  const lists = [];
  let i = 0;
  const s = text.trim(), n = s.length;
  const ident = () => { const m = /^(?:\\.|[\w\- -￿])+/.exec(s.slice(i)); if (!m) return ''; i += m[0].length; return m[0].replace(/\\(.)/g, '$1'); };
  const compound = () => {
    const c = { tag: null, id: null, classes: [], attrs: [], pseudos: [] };
    for (;;) {
      const ch = s[i];
      if (ch === '*') { i++; }
      else if (ch === '#') { i++; c.id = ident(); }
      else if (ch === '.') { i++; c.classes.push(ident()); }
      else if (ch === '[') {
        const e = s.indexOf(']', i), m = /^\s*([\w\-:]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]*))\s*(i)?)?\s*$/.exec(s.slice(i + 1, e));
        if (!m) throw new Error(`selector: ${text}`);
        c.attrs.push({ name: m[1], op: m[2] || null, value: m[3] ?? m[4] ?? m[5] ?? '' });
        i = e + 1;
      } else if (ch === ':') {
        i++; if (s[i] === ':') i++;
        const name = ident();
        let arg = null;
        if (s[i] === '(') { let depth = 1, k = i + 1; while (k < n && depth) { if (s[k] === '(') depth++; else if (s[k] === ')') depth--; k++; } arg = s.slice(i + 1, k - 1); i = k; }
        c.pseudos.push({ name, arg });
      } else if (ch && /[\w\-\\ -￿]/.test(ch)) { c.tag = ident().toLowerCase(); }
      else break;
    }
    return c;
  };
  let chain = [];
  while (i < n) {
    while (i < n && /\s/.test(s[i])) i++;
    const c = compound();
    let comb = null, sawSpace = false;
    while (i < n && /\s/.test(s[i])) { i++; sawSpace = true; }
    if (s[i] === '>' || s[i] === '+' || s[i] === '~') { comb = s[i]; i++; }
    else if (s[i] === ',') { chain.push({ c, comb: null }); lists.push(chain); chain = []; i++; continue; }
    else if (sawSpace && i < n) comb = ' ';
    chain.push({ c, comb });
    if (i >= n) break;
  }
  if (chain.length) lists.push(chain);
  selectorCache.set(text, lists);
  return lists;
}
function matchCompound(el, c, scope) {
  if (c.tag && el.localName.toLowerCase() !== c.tag) return false;
  if (c.id && el._attrs.get('id') !== c.id) return false;
  if (c.classes.length) { const cl = (el._attrs.get('class') || '').split(/\s+/); for (const k of c.classes) if (!cl.includes(k)) return false; }
  for (const a of c.attrs) {
    const v = el._attrs.get(a.name);
    if (v === undefined) return false;
    if (!a.op) continue;
    if (a.op === '=' ? v !== a.value : a.op === '^=' ? !v.startsWith(a.value) : a.op === '$=' ? !v.endsWith(a.value) : a.op === '*=' ? !v.includes(a.value)
      : a.op === '~=' ? !v.split(/\s+/).includes(a.value) : !(v === a.value || v.startsWith(a.value + '-'))) return false;
  }
  for (const p of c.pseudos) {
    const sibs = () => el.parentNode ? el.parentNode.childNodes.filter(x => x.nodeType === 1) : [el];
    switch (p.name) {
      case 'not': if (matchesSelector(el, p.arg, scope)) return false; break;
      case 'is': case 'where': if (!matchesSelector(el, p.arg, scope)) return false; break;
      case 'has': if (!queryAll(el, p.arg, true).length) return false; break;
      case 'scope': if (el !== scope) return false; break;
      case 'first-child': if (sibs()[0] !== el) return false; break;
      case 'last-child': { const x = sibs(); if (x[x.length - 1] !== el) return false; break; }
      case 'only-child': if (sibs().length !== 1) return false; break;
      case 'nth-child': { const k = sibs().indexOf(el) + 1, a = p.arg.trim(); if (a === 'odd' ? k % 2 !== 1 : a === 'even' ? k % 2 !== 0 : /^\d+$/.test(a) ? k !== Number(a) : false) return false; break; }
      case 'checked': if (!(el.hasAttribute('checked') || el.hasAttribute('selected'))) return false; break;
      case 'disabled': if (!el.hasAttribute('disabled')) return false; break;
      case 'enabled': if (el.hasAttribute('disabled')) return false; break;
      case 'empty': if (el.childNodes.length) return false; break;
      case 'root': if (el.parentNode?.nodeType !== 9) return false; break;
      case 'focus': case 'focus-visible': if (el.ownerDocument?.activeElement !== el) return false; break;
      case 'hover': case 'active': case 'focus-within': case 'fullscreen': case 'before': case 'after': return false;
      default: break;
    }
  }
  return true;
}
function matchChain(el, chain, k, scope) {
  if (!matchCompound(el, chain[k].c, scope)) return false;
  if (k === 0) return true;
  const comb = chain[k - 1].comb;
  if (comb === '>') return !!el.parentNode && el.parentNode.nodeType === 1 && matchChain(el.parentNode, chain, k - 1, scope);
  if (comb === '+') { const p = el.previousElementSibling; return !!p && matchChain(p, chain, k - 1, scope); }
  if (comb === '~') { for (let p = el.previousElementSibling; p; p = p.previousElementSibling) if (matchChain(p, chain, k - 1, scope)) return true; return false; }
  for (let p = el.parentNode; p && p.nodeType === 1; p = p.parentNode) if (matchChain(p, chain, k - 1, scope)) return true;
  return false;
}
export function matchesSelector(el, sel, scope = null) {
  for (const chain of parseSelector(sel)) if (matchChain(el, chain, chain.length - 1, scope)) return true;
  return false;
}
function queryAll(root, sel, first) {
  const lists = parseSelector(sel), out = [];
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType !== 1) continue;
      for (const chain of lists) if (matchChain(c, chain, chain.length - 1, root)) { out.push(c); break; }
      if (first && out.length) return true;
      if (walk(c)) return true;
    }
    return false;
  };
  walk(root);
  return out;
}
