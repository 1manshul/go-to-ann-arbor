(() => {
  const meshes = new Set();
  for (const flag of ['isMesh', 'isLine', 'isPoints', 'isSprite']) Object.defineProperty(Object.prototype, flag, { configurable: true, set(v) { Object.defineProperty(this, flag, { value: v, writable: true, configurable: true, enumerable: true }); meshes.add(this); } });
  const path = (o) => { const p = []; for (let n = o; n; n = n.parent) p.push(n.name || n.type); return p.join(' < '); };
  const describe = () => {
    const out = [];
    for (const o of meshes) { const g = o.geometry; if (!g || !g.attributes || g.index) continue;
      const pos = g.attributes.position; const n = Math.min(isFinite(g.drawRange.count) ? g.drawRange.count : Infinity, pos ? pos.count : Infinity);
      if (n !== 360 && !(pos && pos.count === 360)) continue;
      let vis = true; for (let p = o; p; p = p.parent) if (!p.visible) vis = false;
      out.push({ path: path(o), type: o.type, inScene: !!o.parent, vis, instances: o.count, drawRange: g.drawRange, attrs: Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, [a.count, a.itemSize, a.array && a.array.length, a.constructor.name, a.usage, a.version]])), material: o.material && (o.material.name || o.material.type), userData: JSON.stringify(o.userData || {}).slice(0, 200) });
    }
    return out;
  };
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (t, ...a) {
    const gl = orig.call(this, t, ...a);
    if (gl && t === 'webgl2' && !gl.__w) { gl.__w = 1; let told = 0, errs = 0;
      for (const f of ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced']) { const d = gl[f]; gl[f] = function (...x) { const r = d.apply(this, x); const e = this.getError(); if (e) { errs++; if (told < 3) { told++;
        const prog = this.getParameter(this.CURRENT_PROGRAM), keep = this.getParameter(this.ARRAY_BUFFER_BINDING), at = [];
        for (let i = 0, n = this.getProgramParameter(prog, this.ACTIVE_ATTRIBUTES); i < n; i++) { const info = this.getActiveAttrib(prog, i), loc = this.getAttribLocation(prog, info.name); const buf = this.getVertexAttrib(loc, this.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING); let size = null; if (buf) { this.bindBuffer(this.ARRAY_BUFFER, buf); size = this.getBufferParameter(this.ARRAY_BUFFER, this.BUFFER_SIZE); } at.push([info.name, loc, this.getVertexAttrib(loc, this.VERTEX_ATTRIB_ARRAY_ENABLED), size, this.getVertexAttrib(loc, this.VERTEX_ATTRIB_ARRAY_STRIDE), this.getVertexAttrib(loc, this.VERTEX_ATTRIB_ARRAY_DIVISOR)]); }
        this.bindBuffer(this.ARRAY_BUFFER, keep);
        console.log('[GLERR] at ' + (performance.now() / 1000).toFixed(1) + ' s ' + f + ' ' + JSON.stringify(x) + ' -> 0x' + e.toString(16) + ' attribs ' + JSON.stringify(at));
        console.log('[STACK] ' + new Error().stack.split('\n').slice(2, 14).map(l => l.trim().replace(/\(?https?:\/\/[^/]+/, '')).join(' | '));
        for (const m of describe()) console.log('[CAND] ' + JSON.stringify(m));
      } } return r; }; }
      setInterval(() => { if (errs) { console.log('[COUNT] ' + errs + ' draw errors by ' + (performance.now() / 1000).toFixed(0) + ' s'); } }, 15000);
    }
    return gl;
  };
})();
