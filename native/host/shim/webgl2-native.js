// WebGL 2 on the native host's OpenGL (core/webgl2_gl.c): the context object three.js is given. The C side has the
// calls; here are the parts that are WebGL's own shape: constants, getParameter's types, extensions, sources that are
// elements (a canvas, a picture) and the forms of texImage2D/texSubImage2D that take them.
import { GL, EXTENSION_CONSTANTS } from './webgl2-constants.js';

// getParameter: how each answer is read
const INTS = ['MAX_TEXTURE_SIZE', 'MAX_CUBE_MAP_TEXTURE_SIZE', 'MAX_3D_TEXTURE_SIZE', 'MAX_ARRAY_TEXTURE_LAYERS', 'MAX_RENDERBUFFER_SIZE', 'MAX_TEXTURE_IMAGE_UNITS',
  'MAX_COMBINED_TEXTURE_IMAGE_UNITS', 'MAX_VERTEX_TEXTURE_IMAGE_UNITS', 'MAX_VERTEX_ATTRIBS', 'MAX_SAMPLES', 'MAX_DRAW_BUFFERS', 'MAX_COLOR_ATTACHMENTS',
  'MAX_UNIFORM_BUFFER_BINDINGS', 'MAX_UNIFORM_BLOCK_SIZE', 'UNIFORM_BUFFER_OFFSET_ALIGNMENT', 'MAX_VERTEX_UNIFORM_BLOCKS', 'MAX_FRAGMENT_UNIFORM_BLOCKS',
  'MAX_COMBINED_UNIFORM_BLOCKS', 'MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS', 'MAX_ELEMENTS_VERTICES', 'MAX_ELEMENTS_INDICES', 'ACTIVE_TEXTURE', 'SAMPLES',
  'STENCIL_BITS', 'DEPTH_BITS', 'RED_BITS', 'GREEN_BITS', 'BLUE_BITS', 'ALPHA_BITS', 'UNPACK_ALIGNMENT', 'PACK_ALIGNMENT', 'FRONT_FACE', 'CULL_FACE_MODE', 'DEPTH_FUNC',
  'IMPLEMENTATION_COLOR_READ_FORMAT', 'IMPLEMENTATION_COLOR_READ_TYPE'];
const FIXED = { MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_FRAGMENT_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 30, MAX_ELEMENT_INDEX: 4294967294, MAX_TEXTURE_LOD_BIAS: 16 };

export function createNativeWebGL2(native, canvas, attributes = {}) {
  const raw = native.createGL(canvas.width, canvas.height);
  if (!raw) return null;
  const desktop = !/OpenGL ES/.test(raw.getString(GL.VERSION) || '');
  const has = (name) => raw.hasExtension(name);
  // which WebGL extensions this OpenGL carries (a desktop OpenGL 3.3+ has float targets and linear float filtering in core)
  const offered = {
    EXT_color_buffer_float: true, EXT_color_buffer_half_float: true, EXT_float_blend: true, OES_texture_float_linear: true, EXT_texture_norm16: desktop,
    EXT_texture_filter_anisotropic: has('GL_EXT_texture_filter_anisotropic') || has('GL_ARB_texture_filter_anisotropic'),
    WEBGL_compressed_texture_s3tc: has('GL_EXT_texture_compression_s3tc'), EXT_texture_compression_rgtc: desktop, EXT_texture_compression_bptc: has('GL_ARB_texture_compression_bptc'),
    WEBGL_debug_renderer_info: true, WEBGL_lose_context: true,
  };
  const extensions = new Map();
  const ints = new Map(INTS.map(k => [GL[k], k]));
  const strings = new Map([[GL.VENDOR, 'Go To Ann Arbor'], [GL.RENDERER, 'native WebGL 2'], [GL.VERSION, `WebGL 2.0 (${raw.getString(GL.VERSION)})`],
    [GL.SHADING_LANGUAGE_VERSION, `WebGL GLSL ES 3.00 (${raw.getString(GL.SHADING_LANGUAGE_VERSION)})`],
    [0x9245, raw.getString(GL.VENDOR)], [0x9246, raw.getString(GL.RENDERER)]]);
  // a picture, canvas or image data as bytes; a canvas the stand-in 2D context "painted" is a flat mid grey of its size
  const pixelsOf = (source) => {
    if (source && source.data && source.width) return source;                                   // ImageData, or a decoded picture
    if (source && source._pixels) return { data: source._pixels, width: source.width, height: source.height };
    const w = Math.max(1, source.width | 0), h = Math.max(1, source.height | 0);
    const ctx = source._ctx;
    const painted = ctx && ctx.__pixels ? ctx.__pixels() : null;
    if (painted) return { data: painted, width: w, height: h };
    const data = new Uint8Array(w * h * 4); data.fill(128);
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
    gl.__stats.placeholderUploads++;
    return { data, width: w, height: h };
  };
  const bytes = (d) => d instanceof Uint8Array ? d : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  const gl = Object.create(raw);
  Object.assign(gl, GL);
  Object.assign(gl, {
    canvas, drawingBufferColorSpace: 'srgb', unpackColorSpace: 'srgb',
    __stats: { placeholderUploads: 0, get calls() { return raw.stats().calls; }, get draws() { return raw.stats().draws; } },
    __resize(w, h) { raw.resize(w, h); },
    getContextAttributes: () => ({ alpha: true, antialias: false, depth: true, stencil: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false, desynchronized: false, ...attributes, antialias: false }),
    isContextLost: () => false,
    getSupportedExtensions: () => Object.keys(offered).filter(k => offered[k]),
    getExtension(name) {
      if (!offered[name]) return null;
      if (!extensions.has(name)) extensions.set(name, name === 'WEBGL_lose_context' ? { loseContext() {}, restoreContext() {} } : { ...(EXTENSION_CONSTANTS[name] || {}) });
      return extensions.get(name);
    },
    getParameter(p) {
      if (strings.has(p)) return strings.get(p);
      if (ints.has(p)) { const v = raw.getInt(p); return FIXED[ints.get(p)] ?? v; }
      for (const k in FIXED) if (GL[k] === p) return FIXED[k];
      if (p === GL.MAX_VIEWPORT_DIMS) return new Int32Array(raw.getInt(p, 2));
      if (p === GL.VIEWPORT || p === GL.SCISSOR_BOX) return new Int32Array(raw.getInt(p, 4));
      if (p === GL.ALIASED_LINE_WIDTH_RANGE) return new Float32Array([1, 1]);
      if (p === GL.ALIASED_POINT_SIZE_RANGE) return new Float32Array(raw.getFloat(desktop ? 0x8B12 /* POINT_SIZE_RANGE */ : p, 2));
      if (p === 0x84FF) return offered.EXT_texture_filter_anisotropic ? raw.getFloat(p) : null;
      if (p === GL.COMPRESSED_TEXTURE_FORMATS) return new Uint32Array(0);
      return raw.getInt(p);
    },
    getShaderPrecisionFormat: () => ({ rangeMin: 127, rangeMax: 127, precision: 23 }),
    getInternalformatParameter: () => new Int32Array([4, 2]),
    // texImage2D(target, level, internalformat, width, height, border, format, type, pixels) | (target, level, internalformat, format, type, source)
    texImage2D(target, level, internal, a, b, c, d, e, f, g) {
      if (arguments.length <= 6) { const s = pixelsOf(c); return raw.texImage2D(target, level, internal, s.width, s.height, 0, a, b, bytes(s.data)); }
      if (f && !ArrayBuffer.isView(f) && !(f instanceof ArrayBuffer)) { const s = pixelsOf(f); return raw.texImage2D(target, level, internal, a, b, 0, d, e, bytes(s.data)); }
      return raw.texImage2D(target, level, internal, a, b, c, d, e, f ?? null, g);
    },
    // texSubImage2D(target, level, x, y, width, height, format, type, pixels) | (target, level, x, y, format, type, source)
    texSubImage2D(target, level, x, y, a, b, c, d, e, f) {
      if (arguments.length <= 7) { const s = pixelsOf(c); return raw.texSubImage2D(target, level, x, y, s.width, s.height, a, b, bytes(s.data)); }
      if (e && !ArrayBuffer.isView(e) && !(e instanceof ArrayBuffer)) { const s = pixelsOf(e); return raw.texSubImage2D(target, level, x, y, Math.min(a, s.width), Math.min(b, s.height), c, d, bytes(s.data)); }
      return raw.texSubImage2D(target, level, x, y, a, b, c, d, e, f);
    },
    texSubImage3D(target, level, x, y, z, w, h, depth, format, type, pixels, offset) {
      if (pixels && !ArrayBuffer.isView(pixels) && !(pixels instanceof ArrayBuffer)) pixels = bytes(pixelsOf(pixels).data);
      return raw.texSubImage3D(target, level, x, y, z, w, h, depth, format, type, pixels, offset);
    },
    getBufferSubData() {}, getIndexedParameter: () => null, makeXRCompatible: () => Promise.resolve(),
    isBuffer: () => true, isTexture: () => true, isProgram: () => true, isShader: () => true, isFramebuffer: () => true, isVertexArray: () => true,
  });
  Object.defineProperty(gl, 'drawingBufferWidth', { get: () => canvas.width });
  Object.defineProperty(gl, 'drawingBufferHeight', { get: () => canvas.height });
  return gl;
}
