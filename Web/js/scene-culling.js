import { TIER, XBOX } from './device-tier.js';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hot } from '../lamp-game.js';

// Spatial culling for the island-wide static geometry. Most of the town's street furniture and building massing is
// built as a handful of instanced meshes spanning the whole island (bounding spheres ~7 km across), which three.js can
// never cull: every frame the GPU transformed every lamp post, signal and facade box of the island three times (the
// view and both sun shadow cascades). This module, run once after the city is built (main.js):
// 1. Splits the instanced meshes of small props into spatial chunks, each culled by the view frustum and hidden beyond
//    the distance where its props shrink below a pixel or two (updateSceneCulling, every frame).
// 2. Gives the big static shadow casters (facade boxes, piers, viaducts...) position-only stand-ins cut into cells, on
//    a layer only the shadow cascade cameras render (they cull the cells outside the ~300 m the cascades cover); the
//    originals stop casting. The stand-ins share one material per face side, so a cell costs one draw.
// 3. Splits the remaining large batches into cells for view-frustum culling, keeping their full draw distance.

const SHADOW_PROXY_LAYER = 3;
// Distance at which an instance of typical size s (m) is culled: about s / d * 700 px tall on a 1300 px viewport
const CULL_PER_METRE = 700;
// never closer: the shadow cascades reach ~200 m at street level (on a phone, without them, the far props go sooner)
const CULL_MIN = 220 * TIER.farCut;
// Lamp: on the Xbox a draw costs ~70 us of the browser's time whatever it holds, so fewer, bigger pieces there: the
// props in bigger squares, and the plain meshes of a part that share a material merged square by square (bundle)
const XBOX_CELL = 1200;
const BUNDLE_CELL = 700;
const CULL_MAX = 1400; // beyond this the props are kept in static cells with far horizon culling
const PROXY_CELL = 500; // the far cascade spans ~400 m at street level: a cascade sees a few cells
const STATIC_CELL = XBOX ? XBOX_CELL : 600;
const STATIC_FAR_CULL = 2000 * TIER.farCut;

const _m = new THREE.Matrix4();
const _wm = new THREE.Matrix4();
const _size = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

const triangleCount = (geo) => (geo.index ? geo.index.count : geo.attributes.position.count) / 3;

// Typical size of an instance: sqrt(middle x largest of its extents), so thin poles count by their length and flat
// decals by their area. The 90th percentile, so the larger instances of a mesh set its cull distance.
function instanceSize(mesh) {
  const geo = mesh.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  geo.boundingBox.getSize(_size);
  const e = mesh.instanceMatrix.array;
  const n = mesh.count;
  const step = Math.max(1, Math.floor(n / 1024));
  const sizes = [];
  for (let i = 0; i < n; i += step) {
    const o = i * 16;
    const d = [
      Math.hypot(e[o], e[o + 1], e[o + 2]) * _size.x,
      Math.hypot(e[o + 4], e[o + 5], e[o + 6]) * _size.y,
      Math.hypot(e[o + 8], e[o + 9], e[o + 10]) * _size.z
    ].sort((p, q) => p - q);
    sizes.push(Math.sqrt(d[1] * d[2]));
  }
  sizes.sort((p, q) => p - q);
  return sizes[Math.floor(sizes.length * 0.9)] || 0;
}

function isStaticMesh(o) {
  return o.isMesh && !o.isSkinnedMesh && o.visible && o.frustumCulled !== false && !o.morphTargetInfluences;
}

function copyObjectState(dst, src) {
  dst.name = src.name;
  dst.castShadow = src.castShadow;
  dst.receiveShadow = src.receiveShadow;
  dst.renderOrder = src.renderOrder;
  dst.layers.mask = src.layers.mask;
  dst.visible = src.visible;
  dst.userData = { ...src.userData };
  delete dst.userData.movedTo; // the source's own notes of where its instances went
  delete dst.userData.shadowCopy;
  dst.position.copy(src.position);
  dst.quaternion.copy(src.quaternion);
  dst.scale.copy(src.scale);
  dst.matrixAutoUpdate = src.matrixAutoUpdate;
  dst.matrix.copy(src.matrix);
  if (Object.prototype.hasOwnProperty.call(src, 'onBeforeRender')) dst.onBeforeRender = src.onBeforeRender;
  if (Object.prototype.hasOwnProperty.call(src, 'onAfterRender')) dst.onAfterRender = src.onAfterRender;
}

// One InstancedMesh per `cell` x `cell` m square of the instances' positions, sharing the source's vertex data and
// material (so the same shader pipeline) with its per-instance data split up
function chunkInstancedMesh(mesh, cell) {
  const n = mesh.count;
  const src = mesh.instanceMatrix.array;
  const cells = new Map();
  for (let i = 0; i < n; i++) {
    const key = Math.floor(src[i * 16 + 12] / cell) + ',' + Math.floor(src[i * 16 + 14] / cell);
    let ids = cells.get(key);
    if (!ids) cells.set(key, (ids = []));
    ids.push(i);
  }
  const geo0 = mesh.geometry;
  if (!geo0.boundingSphere) geo0.computeBoundingSphere();
  if (!geo0.boundingBox) geo0.computeBoundingBox();
  const attrs = Object.entries(geo0.attributes);
  const chunks = [];
  for (const ids of cells.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setIndex(geo0.index);
    for (const [name, a] of attrs) {
      if (!a.isInstancedBufferAttribute) {
        geo.setAttribute(name, a);
        continue;
      }
      const s = a.itemSize;
      const arr = new a.array.constructor(ids.length * s);
      ids.forEach((id, j) => arr.set(a.array.subarray(id * s, id * s + s), j * s));
      geo.setAttribute(name, new THREE.InstancedBufferAttribute(arr, s, a.normalized, a.meshPerAttribute));
    }
    for (const g of geo0.groups) geo.addGroup(g.start, g.count, g.materialIndex);
    geo.setDrawRange(geo0.drawRange.start, geo0.drawRange.count);
    geo.boundingSphere = geo0.boundingSphere;
    geo.boundingBox = geo0.boundingBox;

    const chunk = new THREE.InstancedMesh(geo, mesh.material, ids.length);
    ids.forEach((id, j) => chunk.instanceMatrix.array.set(src.subarray(id * 16, id * 16 + 16), j * 16));
    if (mesh.instanceColor) {
      const c = mesh.instanceColor.array;
      const arr = new Float32Array(ids.length * 3);
      ids.forEach((id, j) => arr.set(c.subarray(id * 3, id * 3 + 3), j * 3));
      chunk.instanceColor = new THREE.InstancedBufferAttribute(arr, 3);
    }
    copyObjectState(chunk, mesh);
    chunk.computeBoundingSphere();
    // where its copies stand, in x and z (the Xbox culls its big squares by the nearest copy's corner of them)
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const id of ids) {
      const x = src[id * 16 + 12], z = src[id * 16 + 14];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    chunk.userData.spread = [x0, x1, z0, z1];
    chunks.push(chunk);
    // where each instance went, so one can still be moved (a pole knocked over, knockdowns.js)
    const movedTo = mesh.userData.movedTo || (mesh.userData.movedTo = new Array(n));
    ids.forEach((id, j) => { movedTo[id] = [chunk, j]; });
  }
  return chunks;
}

// A caster can stand in as bare positions only if its material neither moves its vertices nor cuts holes in it (in
// its shadow: a shopfront's glass left out where a room shows behind it casts a whole wall's, userData.wholeShadow)
function proxyableMaterial(mat) {
  return !!mat && !Array.isArray(mat) && !mat.transparent && !(mat.alphaTest > 0) && !mat.alphaMap &&
    !mat.positionNode && !mat.castShadowPositionNode && !mat.castShadowNode && !mat.alphaTestNode &&
    (!(mat.maskNode || mat.maskShadowNode) || mat.userData.wholeShadow) && !mat.depthNode && !mat.displacementMap;
}

// Only what nothing else holds on to: a plain mesh with a material of its own kind, nothing per object (a callback, a
// pose, notes other code reads) beyond these
const PLAIN_NOTES = new Set(['cullDistance', 'shadowStandIn', 'terrain', 'sharesPipelineWith']);
function bundleable(o) {
  if (!isStaticMesh(o) || o.isInstancedMesh || o.isBatchedMesh || Array.isArray(o.material) || !o.material) return false;
  if (Object.prototype.hasOwnProperty.call(o, 'onBeforeRender') || Object.prototype.hasOwnProperty.call(o, 'onAfterRender')) return false;
  if (o.children.length || o.userData.streamed || o.userData.keepArrays) return false;
  for (const k in o.userData) if (!PLAIN_NOTES.has(k)) return false;
  if (o.userData.shadowStandIn && o.userData.shadowStandIn !== true) return false;
  const g = o.geometry;
  if (!g?.attributes?.position || g.groups.length || g.morphAttributes && Object.keys(g.morphAttributes).length) return false;
  if (g.drawRange.start !== 0 || Number.isFinite(g.drawRange.count)) return false;
  for (const a of Object.values(g.attributes)) if (a.isInstancedBufferAttribute || a.isInterleavedBufferAttribute || !a.array?.length) return false;
  return !g.index || !!g.index.array?.length;
}

// The plain meshes of one group under `root` that share a material, attributes, shadows and cull distance, merged
// into one per BUNDLE_CELL square in that group (so whatever shows or hides the group still does)
const _toParent = new THREE.Matrix4();
function bundle(root) {
  root.updateMatrixWorld(true);
  const groups = new Map();
  const uses = new Map();
  root.traverse((o) => { if (o.geometry) uses.set(o.geometry, (uses.get(o.geometry) || 0) + 1); });
  root.traverse((o) => {
    if (!bundleable(o)) return;
    const g = o.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const c = _a.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
    const attrs = Object.entries(g.attributes).map(([n, a]) => `${n}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`).sort().join(',');
    const key = [o.parent.uuid, o.material.uuid, attrs, !!g.index, o.castShadow, o.receiveShadow, o.layers.mask, o.renderOrder,
      o.userData.cullDistance || 0, !!o.userData.shadowStandIn, !!o.userData.terrain,
      Math.floor(c.x / BUNDLE_CELL), Math.floor(c.z / BUNDLE_CELL)].join('|');
    let list = groups.get(key);
    if (!list) groups.set(key, (list = []));
    list.push(o);
  });
  let before = 0, after = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const parent = list[0].parent;
    const parentInverse = parent.matrixWorld.clone().invert();
    const geos = list.map((o) => {
      const g = o.geometry.clone();
      _toParent.multiplyMatrices(parentInverse, o.matrixWorld);
      g.applyMatrix4(_toParent);
      return g;
    });
    let merged = null;
    try { merged = mergeGeometries(geos); } catch { merged = null; }
    for (const g of geos) if (g !== merged) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    const first = list[0];
    const mesh = new THREE.Mesh(merged, first.material);
    mesh.name = first.name || first.parent?.name || 'Bundle';
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.layers.mask = first.layers.mask;
    mesh.renderOrder = first.renderOrder;
    mesh.userData = { ...first.userData, bundled: list.length };
    delete mesh.userData.sharesPipelineWith;
    for (const o of list) {
      o.removeFromParent();
      if (uses.get(o.geometry) === 1) o.geometry.dispose();
    }
    parent.add(mesh);
    mesh.updateMatrixWorld(true);
    before += list.length; after++;
  }
  // (sharing a pipeline with a mesh merged away would point at one no longer drawn)
  root.traverse((o) => { if (o.userData.sharesPipelineWith && !o.userData.sharesPipelineWith.parent) delete o.userData.sharesPipelineWith; });
  if (before) console.info(`[bundle] ${root.children[0]?.name || root.name || 'part'}: ${before} meshes into ${after}`);
}

function replaceWithChunks(mesh, cell) {
  const parent = mesh.parent;
  const chunks = chunkInstancedMesh(mesh, cell);
  parent.remove(mesh);
  chunks.forEach((chunk, k) => {
    parent.add(chunk);
    // Shader precompile: every chunk shares the first chunk's pipeline (main.js).
    if (k > 0) chunk.userData.sharesPipelineWith = chunks[0];
    chunk.updateMatrixWorld(true);
  });
  return chunks;
}

/**
 * Sets up the culling of the static city under `roots` (Object3Ds). `shadow` is the SunLightShadow whose cascade
 * cameras render the shadow stand-ins (none are made without it), or true to make them for showShadowStandIns() to
 * show. Returns what it culls, which updateSceneCulling() culls every frame.
 */
function setupSceneCulling(scene, roots, shadow = null) {
  scene.updateMatrixWorld(true);
  if (XBOX) for (const root of roots) bundle(root);
  const culled = [];

  // 1. Small props & pre-chunked decals: chunked & distance culled
  const chunkable = [];
  const largeMeshes = [];
  const pushCulled = (mesh, sphere, cullDist) => {
    const maxDist = cullDist + sphere.radius;
    // Lamp: on the Xbox, a chunk of small props (its 1200 m square) by the distance to the nearest of its copies' box,
    // since its sphere's radius (~850 m) would keep it on far beyond its props' own distance: each kind of sign, lens
    // or drum then draws in the square or two near the player, not the three or four within a kilometre
    // (every chunk with its copies' box: one with a longer distance was kept on by its sphere in squares far past it)
    const spread = XBOX && mesh.userData.spread ? mesh.userData.spread : null;
    culled.push({
      box: spread, near: spread ? (cullDist + 8) ** 2 : 0,
      mesh,
      x: sphere.center.x,
      y: sphere.center.y,
      z: sphere.center.z,
      r: sphere.radius,
      d: cullDist,
      maxDistSq: maxDist * maxDist
    });
  };
  for (const root of roots) {
    root.traverse((o) => {
      // what fades out altogether beyond a distance from its own square (the wires, utility-poles.js): drawn only nearer
      const gone = o.userData.goneBeyond;
      if (gone) {
        culled.push({ box: gone.box, near: gone.distance ** 2, mesh: o });
        return;
      }
      if (!isStaticMesh(o)) return;
      // (ground and houses streamed near the player are shown and hidden by their own streaming: houses.js, terrain.js)
      if (!o.isInstancedMesh) {
        if (o.userData.cullDistance > 0 && !o.userData.streamed) {
          if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
          const sphere = o.geometry.boundingSphere.clone().applyMatrix4(o.matrixWorld);
          pushCulled(o, sphere, o.userData.cullDistance * TIER.farCut);
        }
        return;
      }
      // (one whose count changes as it plays is left whole; one filled once to fewer than it was made for says so,
      // userData.fixedCount, and is cut up by the copies it has)
      if (o.count !== o.instanceMatrix.count && !o.userData.fixedCount) return;
      if (!o.boundingSphere) o.computeBoundingSphere();
      const chunked = o.count >= 32 && (o.userData.cullDistance || o.count * triangleCount(o.geometry) >= 40000) && o.boundingSphere.radius >= 1200;
      if (chunked) { chunkable.push(o); return; }
      // too few copies or too close together to cut up (a garage's ribs, the goalposts, a rare kind of sign): hidden
      // whole beyond its own distance, as a plain mesh is
      if (o.userData.cullDistance > 0 && !o.userData.streamed) {
        pushCulled(o, o.boundingSphere.clone().applyMatrix4(o.matrixWorld), o.userData.cullDistance * TIER.farCut);
      }
    });
  }
  for (const mesh of chunkable) {
    // unlit (glowing) props, like signal lenses & lamp bulbs, read from much further away at night; a mesh may also
    // set its own (userData.cullDistance)
    const glow = mesh.material.isMeshBasicNodeMaterial || mesh.material.type === 'MeshBasicNodeMaterial' ? 3 : 1;
    // (on the Xbox the distance a prop's size gives is cut as the far things are, as a distance of its own is: a lamp
    // post's ~1 km kept it on in squares well past the 600 m the ground and houses reach there)
    const bySize = instanceSize(mesh) * CULL_PER_METRE * glow * (XBOX ? TIER.farCut : 1);
    const cullDist = (mesh.userData.cullDistance ?? 0) * TIER.farCut || Math.max(CULL_MIN, bySize);
    if (cullDist > CULL_MAX) {
      largeMeshes.push(mesh);
      continue;
    }
    // big squares: a draw costs far more here than the triangles of the copies just beyond the distance
    const cell = XBOX ? XBOX_CELL : Math.min(900, Math.max(450, cullDist));
    for (const chunk of replaceWithChunks(mesh, cell)) {
      const sphere = chunk.boundingSphere.clone().applyMatrix4(chunk.matrixWorld);
      pushCulled(chunk, sphere, cullDist);
    }
  }

  // 2. Shadow stand-ins for the big static casters
  const cams = shadowCameras(shadow);
  if (cams.length || shadow === true) {
    const instancedBySig = new Map(); // geometry signature + face side -> { geometry, material, cells: Map(key -> [matrices]) }
    const triCells = new Map(); // face side -> Map(key -> number[] world positions)
    const proxyMaterials = new Map();
    const proxyMaterial = (side) => {
      let m = proxyMaterials.get(side);
      if (!m) {
        m = new THREE.MeshBasicNodeMaterial({ side: side.side, color: 0x000000 });
        m.shadowSide = side.shadowSide;
        m.name = 'ShadowProxy';
        proxyMaterials.set(side, m);
      }
      return m;
    };
    const sideKeys = new Map();
    const sideOf = (mat) => {
      const k = mat.side + ',' + mat.shadowSide;
      let s = sideKeys.get(k);
      if (!s) sideKeys.set(k, (s = { side: mat.side, shadowSide: mat.shadowSide }));
      return s;
    };
    const cellKey = (x, z) => Math.floor(x / PROXY_CELL) + ',' + Math.floor(z / PROXY_CELL);

    const sources = [];
    for (const root of roots) {
      root.traverse((o) => {
        if (!o.castShadow || !isStaticMesh(o) || !proxyableMaterial(o.material)) return;
        if (o.userData.streamed) return; // ground drawn only near the player comes and goes (terrain.js)
        if (o.isInstancedMesh && o.count !== o.instanceMatrix.count && !o.userData.fixedCount) return;
        // Opt-ins (userData.shadowStandIn: true, or a coarser BufferGeometry to cast with): pre-chunked casters
        // (building-footprints.js) are big together, but each chunk falls under the size limits; and thin props
        // (street-details.js) cast the same shadow with far fewer triangles
        if (o.userData.shadowStandIn) {
          sources.push(o);
          return;
        }
        const tris = triangleCount(o.geometry) * (o.isInstancedMesh ? o.count : 1);
        if (tris < 8000) return;
        let radius;
        if (o.isInstancedMesh) {
          if (!o.boundingSphere) o.computeBoundingSphere();
          radius = o.boundingSphere.radius;
        } else {
          if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
          radius = o.geometry.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
        }
        if (radius > 350) sources.push(o);
      });
    }

    for (const o of sources) {
      const side = sideOf(o.material);
      const geo = o.userData.shadowStandIn?.isBufferGeometry ? o.userData.shadowStandIn : o.geometry;
      if (o.isInstancedMesh) {
        const pos = geo.attributes.position;
        if (!geo.boundingBox) geo.computeBoundingBox();
        const bb = geo.boundingBox;
        const sig = [pos.count, geo.index ? geo.index.count : -1, bb.min.toArray().map((v) => v.toFixed(3)), bb.max.toArray().map((v) => v.toFixed(3)), side.side, side.shadowSide].join('|');
        let entry = instancedBySig.get(sig);
        if (!entry) {
          const g = new THREE.BufferGeometry();
          g.setIndex(geo.index);
          g.setAttribute('position', pos);
          entry = { geometry: g, material: proxyMaterial(side), cells: new Map() };
          instancedBySig.set(sig, entry);
        }
        const e = o.instanceMatrix.array;
        const shadowCopy = (o.userData.shadowCopy = new Array(o.count));
        for (let i = 0; i < o.count; i++) {
          _wm.multiplyMatrices(o.matrixWorld, _m.fromArray(e, i * 16));
          const key = cellKey(_wm.elements[12], _wm.elements[14]);
          let list = entry.cells.get(key);
          if (!list) entry.cells.set(key, (list = []));
          shadowCopy[i] = [list, list.length / 16]; // its stand-in, once made (list.mesh)
          list.push(..._wm.elements);
        }
      } else {
        let bySide = triCells.get(side);
        if (!bySide) triCells.set(side, (bySide = new Map()));
        const pos = geo.attributes.position;
        const idx = geo.index;
        const start = geo.drawRange.start;
        const end = Math.min(idx ? idx.count : pos.count, start + geo.drawRange.count);
        for (let t = start; t + 2 < end; t += 3) {
          const i0 = idx ? idx.getX(t) : t;
          const i1 = idx ? idx.getX(t + 1) : t + 1;
          const i2 = idx ? idx.getX(t + 2) : t + 2;
          _a.fromBufferAttribute(pos, i0).applyMatrix4(o.matrixWorld);
          _b.fromBufferAttribute(pos, i1).applyMatrix4(o.matrixWorld);
          _c.fromBufferAttribute(pos, i2).applyMatrix4(o.matrixWorld);
          const key = cellKey((_a.x + _b.x + _c.x) / 3, (_a.z + _b.z + _c.z) / 3);
          let list = bySide.get(key);
          if (!list) bySide.set(key, (list = []));
          list.push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z);
        }
      }
      o.castShadow = false;
    }

    const firstProxy = new Map(); // material + kind -> the stand-in that compiles their shared pipeline
    const addProxy = (mesh) => {
      mesh.name = 'ShadowProxy';
      mesh.layers.set(SHADOW_PROXY_LAYER);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
      mesh.userData.shadowProxy = true;
      const kind = mesh.material.uuid + (mesh.isInstancedMesh ? ':i' : ':m');
      if (firstProxy.has(kind)) mesh.userData.sharesPipelineWith = firstProxy.get(kind);
      else firstProxy.set(kind, mesh);
      scene.add(mesh);
      const sphere = mesh.boundingSphere || mesh.geometry.boundingSphere;
      if (sphere) pushCulled(mesh, sphere, 500);
    };
    for (const entry of instancedBySig.values()) {
      for (const list of entry.cells.values()) {
        const n = list.length / 16;
        const mesh = new THREE.InstancedMesh(entry.geometry, entry.material, n);
        mesh.instanceMatrix.array.set(list);
        mesh.computeBoundingSphere();
        list.mesh = mesh;
        addProxy(mesh);
      }
    }
    for (const [side, bySide] of triCells) {
      for (const list of bySide.values()) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
        g.computeBoundingSphere();
        addProxy(new THREE.Mesh(g, proxyMaterial(side)));
      }
    }
    for (const cam of cams) cam.layers.enable(SHADOW_PROXY_LAYER);
  }

  // Preserve the shadow stand-ins above before splitting their visible geometry.
  // Split large static objects into 600 m cells and cull cells beyond STATIC_FAR_CULL. (A caster is left whole only
  // where there are shadows to keep; without them its castShadow costs nothing and it is cut up like the rest.)
  const hasShadows = cams.length > 0 || shadow === true;
  for (const mesh of largeMeshes) {
    if (!mesh.castShadow || !hasShadows) {
      for (const chunk of replaceWithChunks(mesh, STATIC_CELL)) {
        const sphere = chunk.boundingSphere.clone().applyMatrix4(chunk.matrixWorld);
        pushCulled(chunk, sphere, STATIC_FAR_CULL);
      }
    }
  }

  for (const c of culled) state.culled.add(c);
  return culled;
}

// (a Set: main.js hands every part's chunks in again with cullAlso, those this run cut up as well as the kept ones,
// and each is culled once)
const state = { culled: new Set() };
// Lamp: this list is this version's: the page keeps a module it replaced for as long as it's open, and with it
// whatever the module's variables still point at. A kept part's chunks are handed to the next version (`cullAlso`).
hot(import.meta).dispose(() => { state.culled.clear(); });

// The sun shadow's cascade cameras, which render the stand-ins.
function shadowCameras(shadow) {
  const cams = [];
  if (shadow && typeof shadow.getCamera === 'function') {
    const count = typeof shadow.getViewportCount === 'function' ? shadow.getViewportCount() : 2;
    for (let i = 0; i < count; i++) {
      const cam = shadow.getCamera(i);
      if (cam && cam.layers) cams.push(cam);
    }
  }
  return cams;
}

// Lamp: a part of the city kept while main.js runs again (lamp-game.js, "Running the game's code again") was cut up
// by an earlier run of this module: its chunks are culled again from here, and its stand-ins drawn in the new sun's
// shadow.
function cullAlso(culled) {
  for (const c of culled) state.culled.add(c);
}
function showShadowStandIns(shadow) {
  for (const cam of shadowCameras(shadow)) cam.layers.enable(SHADOW_PROXY_LAYER);
}

// Per frame (after the warm-up frame, which must see everything): hide the chunks beyond their cull distance
function updateSceneCulling(cameraPosition) {
  const { x, y, z } = cameraPosition;
  for (const c of state.culled) {
    const dx = c.x - x;
    const dy = c.y - y;
    const dz = c.z - z;
    if (c.box) {
      const b = c.box;
      const ex = x < b[0] ? b[0] - x : x > b[1] ? x - b[1] : 0, ez = z < b[2] ? b[2] - z : z > b[3] ? z - b[3] : 0;
      c.mesh.visible = ex * ex + ez * ez < c.near;
      continue;
    }
    c.mesh.visible = dx * dx + dy * dy + dz * dz < c.maxDistSq;
  }
}

export { setupSceneCulling, updateSceneCulling, cullAlso, showShadowStandIns, SHADOW_PROXY_LAYER };
