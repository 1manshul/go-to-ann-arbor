// Meshes that never change once built (the ground, roads, river, buildings, roofs, walls) keep their vertex data on the
// GPU only: three.js keeps the script's copy of every buffer after uploading it, which doubled the city's vertex data.
// A part is handed over as it's built (main.js `still`, terrain.js's streamed tiles, houses.js's streamed cells), its
// bounds worked out while the data is still there, and each buffer let go a few frames after the renderer uploads it
// (releaseUploaded, from the frame step). What the game reads later (ground height, collisions) is its own data, not
// these meshes. Instanced attributes, which streaming rewrites, and anything a part marks `userData.keepArrays` stay.

import { BufferGeometry, BufferAttribute } from 'three/webgpu';

// each buffer waiting, with how many rounds it has waited and whether it's an index
const pending = new Map();
// bytes of each buffer let go, still held on the GPU (memory-report.js counts them there)
const freed = new WeakMap();
let freedTotal = 0;

// Lamp: a geometry drawn as separate triangles (each with its own three corners, as merged boxes and extrusions are) made
// to share the corners that are the same in every attribute, with an index: a flat-shaded box's 36 corners become 24,
// a smooth surface's far fewer. Hashed on the attributes' bits in a table of its own (no strings), so it's quick.
// Answers the new geometry, or null where it isn't worth it (or can't be: an index already, not all plain floats).
function compactVertices(g) {
  if (g.index || Object.keys(g.morphAttributes || {}).length) return null;
  const names = Object.keys(g.attributes), attrs = names.map((k) => g.attributes[k]);
  if (!attrs.length || attrs.some((a) => a.isInterleavedBufferAttribute || a.isInstancedBufferAttribute || !(a.array instanceof Float32Array) || a.array.length !== a.count * a.itemSize)) return null;
  const n = attrs[0].count;
  if (n < 600 || attrs.some((a) => a.count !== n)) return null;
  const words = attrs.map((a) => new Uint32Array(a.array.buffer, a.array.byteOffset, a.array.length)), sizes = attrs.map((a) => a.itemSize);
  let size = 1;
  while (size < n * 2) size <<= 1;
  const table = new Int32Array(size).fill(-1), mask = size - 1, remap = new Uint32Array(n), keep = new Uint32Array(n);
  let kept = 0;
  for (let i = 0; i < n; i++) {
    let h = 2166136261;
    for (let k = 0; k < words.length; k++) { const w = words[k], s = sizes[k]; for (let c = 0; c < s; c++) { h ^= w[i * s + c]; h = Math.imul(h, 16777619); } }
    let slot = (h >>> 0) & mask;
    for (;;) {
      const j = table[slot];
      if (j < 0) { table[slot] = kept; remap[i] = kept; keep[kept++] = i; break; }
      const o = keep[j];
      let same = true;
      for (let k = 0; k < words.length && same; k++) { const w = words[k], s = sizes[k]; for (let c = 0; c < s; c++) if (w[i * s + c] !== w[o * s + c]) { same = false; break; } }
      if (same) { remap[i] = j; break; }
      slot = (slot + 1) & mask;
    }
  }
  if (kept > n * 0.8) return null;
  const out = new BufferGeometry();
  attrs.forEach((a, k) => {
    const s = sizes[k], src = a.array, dst = new Float32Array(kept * s);
    for (let v = 0; v < kept; v++) { const o = keep[v] * s; for (let c = 0; c < s; c++) dst[v * s + c] = src[o + c]; }
    out.setAttribute(names[k], new BufferAttribute(dst, s, a.normalized));
  });
  out.setIndex(new BufferAttribute(kept < 65536 ? new Uint16Array(remap) : remap, 1));
  for (const gr of g.groups) out.addGroup(gr.start, gr.count, gr.materialIndex);
  out.setDrawRange(g.drawRange.start, g.drawRange.count);
  out.name = g.name;
  out.userData = g.userData;
  return out;
}

// (`compact`: shared corners first, compactVertices, where memory is short: a phone)
export function gpuOnly(root, { compact = false } = {}) {
  const compacted = compact ? new Map() : null;
  root.traverse((o) => {
    if (!(o.isMesh || o.isLine || o.isPoints) || o.userData.keepArrays) return;
    if (compacted && o.isMesh && !o.isInstancedMesh && o.geometry && !o.geometry.userData.keepArrays) {
      if (!compacted.has(o.geometry)) compacted.set(o.geometry, compactVertices(o.geometry));
      const c = compacted.get(o.geometry);
      if (c) o.geometry = c;
    }
    const g = o.geometry;
    if (!g || g.userData.keepArrays) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    for (const a of [...Object.values(g.attributes), g.index]) {
      if (!a || a.isInstancedBufferAttribute || a.isInterleavedBufferAttribute || a.isStorageBufferAttribute) continue;
      if (a.array?.length && !pending.has(a)) pending.set(a, { rounds: 0, index: a === g.index });
    }
  });
}

// Lets go of the script's copy of every handed-over buffer the renderer has uploaded; answers the bytes let go
export function releaseUploaded(renderer) {
  if (!pending.size) return 0;
  const backend = renderer.backend;
  let bytes = 0, sent = 0;
  for (const [a, wait] of pending) {
    let data = backend.data?.get(a);
    if (!data || (data.buffer === undefined && data.bufferGPU === undefined)) {
      // not drawn yet (out of sight since it was built): after a while it goes up to the GPU anyway, a few MB a round
      if (++wait.rounds < 4 || sent > 8388608 || !renderer._attributes) continue;
      renderer._attributes.update(a, wait.index ? 2 : 1);
      sent += a.array.byteLength;
      data = backend.data.get(a);
      if (!data || (data.buffer === undefined && data.bufferGPU === undefined)) continue;
    }
    pending.delete(a);
    const n = a.array.byteLength;
    freed.set(a, n);
    // an empty array of the same kind, so the renderer still reads its type; the count stays as it was
    a.array = new a.array.constructor(0);
    bytes += n;
  }
  freedTotal += bytes;
  return bytes;
}

export function freedBytes(a) { return freed.get(a) || 0; }
export function gpuOnlyStats() { return { freedMB: freedTotal / 1048576, waiting: pending.size }; }

// A streamed part's own buffers given back to the GPU when it's let go, leaving what it shares with others (trees.js)
let renderer = null;
export function useRenderer(r) { renderer = r; }
export function dropBuffers(list) {
  for (const a of list) {
    if (!a) continue;
    pending.delete(a);
    renderer?._attributes?.delete(a);
  }
}
