// A WebGL 2 context that draws nothing: every call answers as a working context would, so three.js's renderer runs its
// whole frame (scene traversal, culling, sorting, state changes, uniform and buffer uploads) with no GPU behind it.
// Used to time the game's JavaScript by itself, and counts what a native context would have been asked to do.
import { GL, EXTENSION_CONSTANTS } from './webgl2-constants.js';

const LIMITS = {
  MAX_TEXTURE_SIZE: 16384, MAX_CUBE_MAP_TEXTURE_SIZE: 16384, MAX_3D_TEXTURE_SIZE: 2048, MAX_ARRAY_TEXTURE_LAYERS: 2048, MAX_RENDERBUFFER_SIZE: 16384,
  MAX_TEXTURE_IMAGE_UNITS: 16, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16, MAX_VERTEX_ATTRIBS: 16,
  MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_FRAGMENT_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 30, MAX_SAMPLES: 4, MAX_DRAW_BUFFERS: 8,
  MAX_COLOR_ATTACHMENTS: 8, MAX_UNIFORM_BUFFER_BINDINGS: 32, MAX_UNIFORM_BLOCK_SIZE: 16384, UNIFORM_BUFFER_OFFSET_ALIGNMENT: 16,
  MAX_VERTEX_UNIFORM_BLOCKS: 16, MAX_FRAGMENT_UNIFORM_BLOCKS: 16, MAX_COMBINED_UNIFORM_BLOCKS: 32, MAX_ELEMENT_INDEX: 4294967294,
  MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS: 4, MAX_TEXTURE_LOD_BIAS: 16, MAX_ELEMENTS_VERTICES: 1048575, MAX_ELEMENTS_INDICES: 150000,
};

export function createNullWebGL2(canvas, attributes = {}) {
  const stats = { calls: 0, draws: 0, frameCalls: 0, byName: new Map(), trace: !!globalThis.__traceGL, args: new Map() };
  const params = new Map();
  for (const k in LIMITS) params.set(GL[k], LIMITS[k]);
  params.set(GL.VERSION, 'WebGL 2.0 (OpenGL ES 3.0 null)');
  params.set(GL.SHADING_LANGUAGE_VERSION, 'WebGL GLSL ES 3.00 (null)');
  params.set(GL.VENDOR, 'Go To Ann Arbor'); params.set(GL.RENDERER, 'null WebGL 2');
  params.set(GL.MAX_VIEWPORT_DIMS, new Int32Array([16384, 16384]));
  params.set(GL.ALIASED_LINE_WIDTH_RANGE, new Float32Array([1, 1])); params.set(GL.ALIASED_POINT_SIZE_RANGE, new Float32Array([1, 511]));
  params.set(GL.VIEWPORT, new Int32Array([0, 0, canvas.width, canvas.height])); params.set(GL.SCISSOR_BOX, new Int32Array([0, 0, canvas.width, canvas.height]));
  params.set(GL.COMPRESSED_TEXTURE_FORMATS, new Uint32Array(0));
  params.set(0x84FF /* MAX_TEXTURE_MAX_ANISOTROPY_EXT */, 16);
  params.set(0x9245 /* UNMASKED_VENDOR_WEBGL */, 'null'); params.set(0x9246 /* UNMASKED_RENDERER_WEBGL */, 'null WebGL 2');
  let nextId = 1;
  const object = (kind) => ({ kind, id: nextId++ });
  const extensions = new Map();
  const extension = (name) => {
    if (!(name in EXTENSION_CONSTANTS)) return null;
    if (!extensions.has(name)) {
      const e = { ...EXTENSION_CONSTANTS[name] };
      if (name === 'WEBGL_multi_draw') for (const f of ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']) e[f] = (...a) => { stats.draws += a[a.length - 1] || 1; };
      if (name === 'EXT_clip_control') e.clipControlEXT = () => {};
      if (name === 'WEBGL_lose_context') { e.loseContext = () => {}; e.restoreContext = () => {}; }
      if (name === 'OES_draw_buffers_indexed') for (const f of ['enableiOES', 'disableiOES', 'blendEquationiOES', 'blendEquationSeparateiOES', 'blendFunciOES', 'blendFuncSeparateiOES', 'colorMaskiOES']) e[f] = () => {};
      if (name === 'EXT_disjoint_timer_query_webgl2') e.queryCounterEXT = () => {};
      extensions.set(name, e);
    }
    return extensions.get(name);
  };
  const special = {
    canvas, drawingBufferWidth: canvas.width, drawingBufferHeight: canvas.height, drawingBufferColorSpace: 'srgb', unpackColorSpace: 'srgb',
    getContextAttributes: () => ({ alpha: true, antialias: false, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false, desynchronized: false, ...attributes }),
    isContextLost: () => false,
    getSupportedExtensions: () => Object.keys(EXTENSION_CONSTANTS),
    getExtension: extension,
    getParameter: (p) => params.has(p) ? params.get(p) : null,
    getError: () => 0,
    getShaderParameter: () => true, getProgramParameter: (_, p) => p === GL.ACTIVE_UNIFORMS || p === GL.ACTIVE_ATTRIBUTES || p === GL.ACTIVE_UNIFORM_BLOCKS ? 0 : true,
    getShaderInfoLog: () => '', getProgramInfoLog: () => '', getShaderSource: () => '',
    getShaderPrecisionFormat: () => ({ rangeMin: 127, rangeMax: 127, precision: 23 }),
    getUniformLocation: (_, name) => ({ kind: 'uniform', name }), getAttribLocation: () => 0, getUniformBlockIndex: () => 0, getFragDataLocation: () => 0,
    getActiveUniform: () => null, getActiveAttrib: () => null, getActiveUniformBlockName: () => '', getActiveUniformBlockParameter: () => 0, getActiveUniforms: () => [], getUniformIndices: () => [],
    checkFramebufferStatus: () => GL.FRAMEBUFFER_COMPLETE,
    fenceSync: () => object('sync'), clientWaitSync: () => GL.ALREADY_SIGNALED, getSyncParameter: () => GL.SIGNALED, isSync: () => true,
    getQueryParameter: (_, p) => p === GL.QUERY_RESULT_AVAILABLE ? true : 0, getQuery: () => null,
    getBufferParameter: () => 0, getTexParameter: () => 0, getRenderbufferParameter: () => 0, getFramebufferAttachmentParameter: () => 0, getVertexAttrib: () => 0, getIndexedParameter: () => null,
    getInternalformatParameter: () => new Int32Array([4, 2, 1]),
    readPixels: () => {}, getBufferSubData: () => {},
    makeXRCompatible: () => Promise.resolve(),
  };
  for (const kind of ['Buffer', 'Texture', 'Framebuffer', 'Renderbuffer', 'Program', 'Shader', 'VertexArray', 'Query', 'Sampler', 'TransformFeedback']) {
    special['create' + kind] = () => object(kind);
    special['is' + kind] = () => true;
  }
  const draw = new Set(['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']);
  const noops = new Map();
  const count = (name) => { stats.calls++; stats.frameCalls++; if (stats.trace) stats.byName.set(name, (stats.byName.get(name) || 0) + 1); };
  const wrapped = new Map();
  const gl = new Proxy(special, {
    get(target, k) {
      if (typeof k === 'symbol') return target[k];
      if (k in GL) return GL[k];
      if (k === '__stats') return stats;
      let f = wrapped.get(k);
      if (f) return f;
      const own = target[k];
      if (own !== undefined && typeof own !== 'function') return k === 'drawingBufferWidth' ? canvas.width : k === 'drawingBufferHeight' ? canvas.height : own;
      const isDraw = draw.has(k);
      f = typeof own === 'function'
        ? function (...a) { count(k); return own(...a); }
        : function () { count(k); if (isDraw) stats.draws++; };
      wrapped.set(k, f);
      return f;
    },
    set(target, k, v) { target[k] = v; return true; },
    has(target, k) { return true; },
  });
  return gl;
}
