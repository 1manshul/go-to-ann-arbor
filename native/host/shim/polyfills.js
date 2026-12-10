// What a bare JavaScript engine (QuickJS) lacks of a browser's standard library and the game uses: console, text
// coding, URL, AbortController, the bit of Intl the game's clocks need (America/Detroit), structuredClone, base64.
// Each is installed only where missing, so under node or a browser nothing here is used. `native` is the host's
// own (core/host.c): print, utf8Decode, utf8Encode.
export function installPolyfills(native) {
  const g = globalThis;
  if (!g.console || !g.console.log || native.ownConsole) {
    const show = (x) => typeof x === 'string' ? x : x instanceof Error ? `${x.name}: ${x.message}\n${x.stack || ''}` : (() => { try { return JSON.stringify(x); } catch (e) { return String(x); } })();
    const out = (level) => (...a) => native.print(`[${level}] ` + a.map(show).join(' '));
    g.console = { log: out('log'), info: out('info'), warn: out('warn'), error: out('error'), debug: out('debug'), trace: out('trace'), assert() {}, group() {}, groupEnd() {}, groupCollapsed() {}, table() {}, time() {}, timeEnd() {}, count() {} };
  }
  if (typeof g.TextDecoder !== 'function') {
    g.TextDecoder = class TextDecoder {
      constructor(label = 'utf-8', options = {}) { this.encoding = String(label).toLowerCase(); this.fatal = !!options.fatal; if (!/^(utf-?8|ascii|latin1|iso-8859-1|utf-16le)$/.test(this.encoding)) throw new RangeError(`TextDecoder: ${label}`); }
      decode(input) {
        if (input == null) return '';
        const view = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
        if (this.encoding === 'utf-16le') { let s = ''; for (let i = 0; i + 1 < view.length; i += 2) s += String.fromCharCode(view[i] | view[i + 1] << 8); return s; }
        if (this.encoding !== 'utf-8' && this.encoding !== 'utf8') { let s = ''; for (let i = 0; i < view.length; i += 8192) s += String.fromCharCode.apply(null, view.subarray(i, i + 8192)); return s; }
        const s = native.utf8Decode(view.buffer, view.byteOffset, view.byteLength);
        return s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s;
      }
    };
    g.TextEncoder = class TextEncoder {
      get encoding() { return 'utf-8'; }
      encode(s = '') { return new Uint8Array(native.utf8Encode(String(s))); }
      encodeInto(s, dest) { const b = this.encode(s), n = Math.min(b.length, dest.length); dest.set(b.subarray(0, n)); return { read: s.length, written: n }; }
    };
  }
  if (typeof g.URL !== 'function') {
    class URLSearchParams {
      constructor(init = '') {
        this._list = [];
        if (typeof init === 'string') { for (const part of init.replace(/^\?/, '').split('&')) { if (!part) continue; const i = part.indexOf('='); const d = (x) => decodeURIComponent(x.replace(/\+/g, ' ')); this._list.push([d(i < 0 ? part : part.slice(0, i)), i < 0 ? '' : d(part.slice(i + 1))]); } }
        else if (init) for (const [k, v] of (init[Symbol.iterator] ? init : Object.entries(init))) this._list.push([String(k), String(v)]);
      }
      get(k) { const e = this._list.find(x => x[0] === k); return e ? e[1] : null; } getAll(k) { return this._list.filter(x => x[0] === k).map(x => x[1]); }
      has(k) { return this._list.some(x => x[0] === k); } set(k, v) { this.delete(k); this._list.push([k, String(v)]); this._changed && this._changed(); }
      append(k, v) { this._list.push([k, String(v)]); this._changed && this._changed(); } delete(k) { this._list = this._list.filter(x => x[0] !== k); this._changed && this._changed(); }
      forEach(f) { for (const [k, v] of this._list) f(v, k, this); } keys() { return this._list.map(x => x[0])[Symbol.iterator](); } values() { return this._list.map(x => x[1])[Symbol.iterator](); }
      entries() { return this._list[Symbol.iterator](); } [Symbol.iterator]() { return this._list[Symbol.iterator](); }
      toString() { return this._list.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&'); }
    }
    const PARTS = /^([a-zA-Z][a-zA-Z0-9+.\-]*:)?(?:\/\/([^/?#]*))?([^?#]*)(\?[^#]*)?(#.*)?$/;
    const squash = (path) => { const out = []; for (const seg of path.split('/')) { if (seg === '..') { if (out.length > 1) out.pop(); } else if (seg !== '.') out.push(seg); } if (/\/\.\.?$/.test(path)) out.push(''); return out.join('/') || '/'; };
    class URL {
      constructor(url, base) {
        url = String(url && url.href || url).trim();
        let m = PARTS.exec(url);
        if (!m[1]) {
          if (base === undefined) throw new TypeError(`Invalid URL: ${url}`);
          const b = base instanceof URL ? base : new URL(base);
          if (m[2] !== undefined) m = PARTS.exec(b.protocol + url);
          else {
            let path = m[3];
            if (!path) path = b.pathname; else if (path[0] !== '/') path = b.pathname.replace(/[^/]*$/, '') + path;
            m = [null, b.protocol, b.host, path, m[4] ?? (m[3] ? '' : b.search), m[5] ?? ''];
            if (b._opaque) { this._set(b.protocol, '', b.pathname, '', m[5] || '', true); return; }
          }
        }
        const scheme = m[1].toLowerCase(), special = /^(https?|file|wss?|ftp):$/.test(scheme);
        this._set(scheme, m[2] || '', special ? squash(m[3] || '/') : m[3] || '', m[4] || '', m[5] || '', !special && m[2] === undefined);
      }
      _set(protocol, host, pathname, search, hash, opaque) {
        this.protocol = protocol; this._opaque = opaque;
        const at = host.lastIndexOf('@'); if (at >= 0) host = host.slice(at + 1);
        this.host = host.toLowerCase(); const c = this.host.lastIndexOf(':');
        this.hostname = c > 0 ? this.host.slice(0, c) : this.host; this.port = c > 0 ? this.host.slice(c + 1) : '';
        this.pathname = opaque ? pathname : pathname.replace(/ /g, '%20'); this._search = search === '?' ? '' : search; this.hash = hash === '#' ? '' : hash; this.username = this.password = '';
      }
      get search() { return this._search; } set search(v) { this._search = v && v[0] !== '?' ? '?' + v : v; this._params = null; }
      get searchParams() { if (!this._params) { this._params = new URLSearchParams(this._search); this._params._changed = () => { const s = this._params.toString(); this._search = s ? '?' + s : ''; }; } return this._params; }
      get origin() { return /^(https?|wss?|ftp):$/.test(this.protocol) ? `${this.protocol}//${this.host}` : 'null'; }
      get href() { return this._opaque ? `${this.protocol}${this.pathname}${this._search}${this.hash}` : `${this.protocol}//${this.host}${this.pathname}${this._search}${this.hash}`; }
      set href(v) { const u = new URL(v); this._set(u.protocol, u.host, u.pathname, u._search, u.hash, u._opaque); }
      toString() { return this.href; } toJSON() { return this.href; }
      static canParse(u, b) { try { new URL(u, b); return true; } catch (e) { return false; } }
    }
    g.URL = URL; g.URLSearchParams = URLSearchParams;
  }
  if (typeof g.AbortController !== 'function') {
    class AbortSignal {
      constructor() { this.aborted = false; this.reason = undefined; this._l = []; this.onabort = null; }
      addEventListener(t, f) { if (t === 'abort') this._l.push(f); } removeEventListener(t, f) { this._l = this._l.filter(x => x !== f); }
      throwIfAborted() { if (this.aborted) throw this.reason; }
      _abort(reason) { if (this.aborted) return; this.aborted = true; this.reason = reason ?? Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }); const e = { type: 'abort', target: this }; this.onabort && this.onabort(e); for (const f of this._l) f(e); }
      static timeout(ms) { const s = new AbortSignal(); g.setTimeout(() => s._abort(Object.assign(new Error('timed out'), { name: 'TimeoutError' })), ms); return s; }
      static abort(r) { const s = new AbortSignal(); s._abort(r); return s; }
      static any(list) { const s = new AbortSignal(); for (const x of list) { if (x.aborted) s._abort(x.reason); else x.addEventListener('abort', () => s._abort(x.reason)); } return s; }
    }
    g.AbortSignal = AbortSignal;
    g.AbortController = class AbortController { constructor() { this.signal = new AbortSignal(); } abort(r) { this.signal._abort(r); } };
  }
  if (typeof g.DOMException !== 'function') g.DOMException = class DOMException extends Error { constructor(message = '', name = 'Error') { super(message); this.name = name; } };
  if (typeof g.structuredClone !== 'function') g.structuredClone = (v) => v === undefined ? v : JSON.parse(JSON.stringify(v));
  if (typeof g.atob !== 'function') {
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    g.btoa = (s) => { let o = ''; for (let i = 0; i < s.length; i += 3) { const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), c = s.charCodeAt(i + 2), n = a << 16 | (b || 0) << 8 | (c || 0); o += A[n >> 18] + A[n >> 12 & 63] + (isNaN(b) ? '=' : A[n >> 6 & 63]) + (isNaN(c) ? '=' : A[n & 63]); } return o; };
    g.atob = (s) => { s = String(s).replace(/[=\s]+/g, ''); let o = ''; for (let i = 0; i < s.length; i += 4) { const n = A.indexOf(s[i]) << 18 | A.indexOf(s[i + 1]) << 12 | (A.indexOf(s[i + 2]) & 63) << 6 | (A.indexOf(s[i + 3]) & 63); o += String.fromCharCode(n >> 16 & 255); if (s[i + 2]) o += String.fromCharCode(n >> 8 & 255); if (s[i + 3]) o += String.fromCharCode(n & 255); } return o; };
  }
  if (typeof g.Intl !== 'object' || !g.Intl.DateTimeFormat) installIntl(g);
  if (typeof g.crypto !== 'object') g.crypto = { getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); return a; }, randomUUID: () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)) };
  if (typeof g.reportError !== 'function') g.reportError = (e) => g.console.error(e);
}

// Dates in US Eastern time (and UTC), in the few shapes the game asks for: en-US, en-CA, en-GB and sv-SE.
function installIntl(g) {
  const nthSunday = (year, month, n) => { const first = new Date(Date.UTC(year, month, 1)).getUTCDay(); return 1 + (7 - first) % 7 + 7 * (n - 1); };
  const offsetMinutes = (zone, ms) => {
    if (zone === 'UTC' || zone === 'Etc/UTC' || zone === 'GMT') return 0;
    if (!/^America\/(Detroit|New_York|Toronto)$/.test(zone)) throw new RangeError(`Intl: the time zone ${zone} isn't here`);
    const y = new Date(ms).getUTCFullYear();
    const start = Date.UTC(y, 2, nthSunday(y, 2, 2), 7), end = Date.UTC(y, 10, nthSunday(y, 10, 1), 6);   // 2:00 local, as UTC
    return ms >= start && ms < end ? -240 : -300;
  };
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const two = (n) => String(n).padStart(2, '0');
  class DateTimeFormat {
    constructor(locale = 'en-US', options = {}) {
      this.locale = Array.isArray(locale) ? locale[0] : locale;
      if (/-u-ca-(?!gregory)/.test(this.locale)) throw new RangeError(`Intl: the calendar of ${this.locale} isn't here`);
      this.options = { ...options };
      const o = this.options;
      this.zone = o.timeZone || (o.timeZone = 'America/Detroit');
      offsetMinutes(this.zone, 0);
      if (!('year' in o || 'month' in o || 'day' in o || 'hour' in o || 'minute' in o || 'second' in o || 'weekday' in o || o.dateStyle || o.timeStyle)) { o.year = 'numeric'; o.month = 'numeric'; o.day = 'numeric'; }
    }
    resolvedOptions() { return { locale: this.locale, calendar: 'gregory', numberingSystem: 'latn', ...this.options }; }
    formatToParts(date = new Date()) {
      const o = this.options, ms = +date, d = new Date(ms + offsetMinutes(this.zone, ms) * 60000), loc = this.locale;
      const h24 = o.hour12 === false || o.hourCycle === 'h23' || o.hourCycle === 'h24' || (o.hour12 === undefined && !o.hourCycle && !/^en-(US|CA)/.test(loc));
      const parts = [], lit = (v) => parts.push({ type: 'literal', value: v });
      const iso = /^(en-CA|sv)/.test(loc), dmy = /^en-GB/.test(loc);
      const dateFields = [];
      const month = o.month ? (o.month === 'long' ? MONTHS[d.getUTCMonth()] : o.month === 'short' ? MONTHS[d.getUTCMonth()].slice(0, 3) : o.month === '2-digit' || iso || dmy ? two(d.getUTCMonth() + 1) : String(d.getUTCMonth() + 1)) : null;
      const day = o.day ? (o.day === '2-digit' || iso || dmy ? two(d.getUTCDate()) : String(d.getUTCDate())) : null;
      const year = o.year ? (o.year === '2-digit' ? two(d.getUTCFullYear() % 100) : String(d.getUTCFullYear())) : null;
      if (o.weekday) { parts.push({ type: 'weekday', value: o.weekday === 'long' ? DAYS[d.getUTCDay()] : DAYS[d.getUTCDay()].slice(0, 3) }); if (month || day || year) lit(', '); }
      const order = iso ? [['year', year], ['month', month], ['day', day]] : dmy ? [['day', day], ['month', month], ['year', year]] : [['month', month], ['day', day], ['year', year]];
      const wordy = o.month === 'long' || o.month === 'short';
      for (const [type, value] of order) if (value != null) dateFields.push({ type, value });
      dateFields.forEach((p, i) => { if (i) lit(iso ? '-' : wordy ? (p.type === 'year' ? ', ' : ' ') : '/'); parts.push(p); });
      const timed = 'hour' in o || 'minute' in o || 'second' in o;
      if (timed) {
        if (dateFields.length || o.weekday) lit(iso && !/^en-CA/.test(loc) ? ' ' : ', ');
        const H = d.getUTCHours(), time = [];
        if (o.hour) time.push({ type: 'hour', value: h24 ? (o.hour === '2-digit' || !/^en-US/.test(loc) ? two(H) : String(H)) : (o.hour === '2-digit' ? two(H % 12 || 12) : String(H % 12 || 12)) });
        if (o.minute) time.push({ type: 'minute', value: o.hour || o.minute === '2-digit' ? two(d.getUTCMinutes()) : String(d.getUTCMinutes()) });
        if (o.second) time.push({ type: 'second', value: o.minute || o.second === '2-digit' ? two(d.getUTCSeconds()) : String(d.getUTCSeconds()) });
        time.forEach((p, i) => { if (i) lit(':'); parts.push(p); });
        if (o.hour && !h24) { lit(' '); parts.push({ type: 'dayPeriod', value: H < 12 ? 'AM' : 'PM' }); }
        if (o.timeZoneName) { lit(' '); parts.push({ type: 'timeZoneName', value: offsetMinutes(this.zone, ms) === -240 ? 'EDT' : this.zone === 'UTC' ? 'UTC' : 'EST' }); }
      }
      return parts;
    }
    format(date) { return this.formatToParts(date).map(p => p.value).join(''); }
    static supportedLocalesOf(l) { return [].concat(l); }
  }
  const ALL = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' };
  const withDefaults = (o, defaults) => ('year' in o || 'month' in o || 'day' in o || 'hour' in o || 'minute' in o || 'second' in o || 'weekday' in o) ? o : { ...defaults, ...o };
  Date.prototype.toLocaleString = function (l, o = {}) { return new DateTimeFormat(l || 'en-US', withDefaults(o, ALL)).format(this); };
  Date.prototype.toLocaleDateString = function (l, o = {}) { return new DateTimeFormat(l || 'en-US', withDefaults(o, { year: 'numeric', month: 'numeric', day: 'numeric' })).format(this); };
  Date.prototype.toLocaleTimeString = function (l, o = {}) { return new DateTimeFormat(l || 'en-US', withDefaults(o, { hour: 'numeric', minute: '2-digit', second: '2-digit' })).format(this); };
  const numberToLocale = Number.prototype.toLocaleString;
  Number.prototype.toLocaleString = function (l, o) {
    if (!o) { const [a, b] = String(Math.abs(this)).split('.'); const s = a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b ? '.' + b.slice(0, 3) : ''); return (this < 0 ? '-' : '') + s; }
    const digits = o.maximumFractionDigits ?? Math.max(o.minimumFractionDigits ?? 0, 3), fixed = Math.abs(this).toFixed(digits), [a, b = ''] = fixed.split('.');
    const frac = b.replace(/0+$/, '').padEnd(o.minimumFractionDigits ?? 0, '0');
    return (this < 0 ? '-' : '') + a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac ? '.' + frac : '');
  };
  class NumberFormat { constructor(l, o) { this.o = o; } format(n) { return Number(n).toLocaleString('en-US', this.o); } resolvedOptions() { return { locale: 'en-US' }; } }
  class Collator { compare(a, b) { return a < b ? -1 : a > b ? 1 : 0; } }
  class PluralRules { select(n) { return n === 1 ? 'one' : 'other'; } }
  g.Intl = { ...(g.Intl || {}), DateTimeFormat, NumberFormat, Collator, PluralRules };
}
