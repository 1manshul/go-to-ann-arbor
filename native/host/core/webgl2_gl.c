// WebGL 2 for the game's renderer, on OpenGL (ES 3.0's functions): what three.js's WebGL 2 backend calls, bound to
// QuickJS. Objects (buffers, textures, programs...) are JS objects holding the GL name; the WebGL-only parts (the
// canvas's own framebuffer, UNPACK_FLIP_Y_WEBGL, constants, extensions, element sources) are split between here and
// ../shim/webgl2-native.js. Portable: no platform calls beyond gl_api.h.
#include <stdlib.h>
#include <string.h>
#include <stdio.h>
#include "quickjs.h"
#include "gl_api.h"
#include "platform.h"

static JSClassID gl_object_class;
static GLuint default_fbo, default_color, default_depth;
static int default_w, default_h, unpack_flip_y;
static uint64_t n_calls, n_draws;

#define FN(name) static JSValue name(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
#define COUNT n_calls++

static inline int32_t I(JSContext *ctx, JSValueConst v) { int32_t x = 0; if (JS_VALUE_GET_TAG(v) == JS_TAG_INT) return JS_VALUE_GET_INT(v); JS_ToInt32(ctx, &x, v); return x; }
static inline uint32_t U(JSContext *ctx, JSValueConst v) { uint32_t x = 0; if (JS_VALUE_GET_TAG(v) == JS_TAG_INT) return (uint32_t)JS_VALUE_GET_INT(v); JS_ToUint32(ctx, &x, v); return x; }
static inline double D(JSContext *ctx, JSValueConst v) { double x = 0; JS_ToFloat64(ctx, &x, v); return x; }
static inline int B(JSContext *ctx, JSValueConst v) { return JS_ToBool(ctx, v); }
// a WebGL object's GL name (0 for null); a uniform location's index (-1 for null)
static inline GLuint O(JSValueConst v) { void *p = JS_GetOpaque(v, gl_object_class); return (GLuint)(uintptr_t)p; }
static inline GLint L(JSValueConst v) { if (!JS_IsObject(v)) return -1; return (GLint)(intptr_t)JS_GetOpaque(v, gl_object_class) - 1; }
static JSValue new_object(JSContext *ctx, uintptr_t id) { JSValue o = JS_NewObjectClass(ctx, (int)gl_object_class); JS_SetOpaque(o, (void *)id); return o; }

// the bytes behind a typed array, DataView or ArrayBuffer (NULL for null); bpe is a typed array's element size
static uint8_t *view(JSContext *ctx, JSValueConst v, size_t *len, size_t *bpe) {
    *len = 0; if (bpe) *bpe = 1;
    if (!JS_IsObject(v)) return NULL;
    size_t size, off, l, e;
    uint8_t *p = JS_GetArrayBuffer(ctx, &size, v);
    if (p) { *len = size; return p; }
    JS_FreeValue(ctx, JS_GetException(ctx));
    JSValue ab = JS_GetTypedArrayBuffer(ctx, v, &off, &l, &e);
    if (JS_IsException(ab)) {
        // a DataView: its buffer, byteOffset and byteLength
        JS_FreeValue(ctx, JS_GetException(ctx));
        JSValue buf = JS_GetPropertyStr(ctx, v, "buffer"), bo = JS_GetPropertyStr(ctx, v, "byteOffset"), bl = JS_GetPropertyStr(ctx, v, "byteLength");
        p = JS_GetArrayBuffer(ctx, &size, buf);
        if (!p) { JS_FreeValue(ctx, JS_GetException(ctx)); JS_FreeValue(ctx, buf); JS_FreeValue(ctx, bo); JS_FreeValue(ctx, bl); return NULL; }
        off = U(ctx, bo); l = U(ctx, bl);
        JS_FreeValue(ctx, buf); JS_FreeValue(ctx, bo); JS_FreeValue(ctx, bl);
        *len = l; return p + off;
    }
    p = JS_GetArrayBuffer(ctx, &size, ab);
    JS_FreeValue(ctx, ab);
    if (!p) return NULL;
    *len = l; if (bpe) *bpe = e;
    return p + off;
}

// MARK: the canvas's own framebuffer (what WebGL calls framebuffer null)

static void make_default_framebuffer(int w, int h) {
    if (w < 1) w = 1; if (h < 1) h = 1;
    GLint was_fb, was_rb;
    glGetIntegerv(GL_FRAMEBUFFER_BINDING, &was_fb); glGetIntegerv(GL_RENDERBUFFER_BINDING, &was_rb);
    if (!default_fbo) { glGenFramebuffers(1, &default_fbo); glGenRenderbuffers(1, &default_color); glGenRenderbuffers(1, &default_depth); }
    glBindRenderbuffer(GL_RENDERBUFFER, default_color); glRenderbufferStorage(GL_RENDERBUFFER, GL_RGBA8, w, h);
    glBindRenderbuffer(GL_RENDERBUFFER, default_depth); glRenderbufferStorage(GL_RENDERBUFFER, GL_DEPTH24_STENCIL8, w, h);
    glBindFramebuffer(GL_FRAMEBUFFER, default_fbo);
    glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, default_color);
    glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_RENDERBUFFER, default_depth);
    glBindRenderbuffer(GL_RENDERBUFFER, (GLuint)was_rb);
    glBindFramebuffer(GL_FRAMEBUFFER, default_w ? (GLuint)was_fb : default_fbo);
    default_w = w; default_h = h;
}
FN(w_resize) { make_default_framebuffer(I(ctx, argv[0]), I(ctx, argv[1])); return JS_UNDEFINED; }
GLuint webgl2_default_framebuffer(int *w, int *h) { *w = default_w; *h = default_h; return default_fbo; }

// MARK: state

#define SIMPLE(name, call) FN(name) { COUNT; call; return JS_UNDEFINED; }
SIMPLE(w_enable, glEnable(U(ctx, argv[0])))
SIMPLE(w_disable, glDisable(U(ctx, argv[0])))
SIMPLE(w_frontFace, glFrontFace(U(ctx, argv[0])))
SIMPLE(w_cullFace, glCullFace(U(ctx, argv[0])))
SIMPLE(w_depthMask, glDepthMask((GLboolean)B(ctx, argv[0])))
SIMPLE(w_depthFunc, glDepthFunc(U(ctx, argv[0])))
SIMPLE(w_depthRange, glDepthRangef((GLfloat)D(ctx, argv[0]), (GLfloat)D(ctx, argv[1])))
SIMPLE(w_colorMask, glColorMask((GLboolean)B(ctx, argv[0]), (GLboolean)B(ctx, argv[1]), (GLboolean)B(ctx, argv[2]), (GLboolean)B(ctx, argv[3])))
SIMPLE(w_stencilMask, glStencilMask(U(ctx, argv[0])))
SIMPLE(w_stencilFunc, glStencilFunc(U(ctx, argv[0]), I(ctx, argv[1]), U(ctx, argv[2])))
SIMPLE(w_stencilOp, glStencilOp(U(ctx, argv[0]), U(ctx, argv[1]), U(ctx, argv[2])))
SIMPLE(w_stencilFuncSeparate, glStencilFuncSeparate(U(ctx, argv[0]), U(ctx, argv[1]), I(ctx, argv[2]), U(ctx, argv[3])))
SIMPLE(w_stencilOpSeparate, glStencilOpSeparate(U(ctx, argv[0]), U(ctx, argv[1]), U(ctx, argv[2]), U(ctx, argv[3])))
SIMPLE(w_stencilMaskSeparate, glStencilMaskSeparate(U(ctx, argv[0]), U(ctx, argv[1])))
SIMPLE(w_blendFunc, glBlendFunc(U(ctx, argv[0]), U(ctx, argv[1])))
SIMPLE(w_blendFuncSeparate, glBlendFuncSeparate(U(ctx, argv[0]), U(ctx, argv[1]), U(ctx, argv[2]), U(ctx, argv[3])))
SIMPLE(w_blendEquation, glBlendEquation(U(ctx, argv[0])))
SIMPLE(w_blendEquationSeparate, glBlendEquationSeparate(U(ctx, argv[0]), U(ctx, argv[1])))
SIMPLE(w_blendColor, glBlendColor((GLfloat)D(ctx, argv[0]), (GLfloat)D(ctx, argv[1]), (GLfloat)D(ctx, argv[2]), (GLfloat)D(ctx, argv[3])))
SIMPLE(w_polygonOffset, glPolygonOffset((GLfloat)D(ctx, argv[0]), (GLfloat)D(ctx, argv[1])))
SIMPLE(w_viewport, glViewport(I(ctx, argv[0]), I(ctx, argv[1]), I(ctx, argv[2]), I(ctx, argv[3])))
SIMPLE(w_scissor, glScissor(I(ctx, argv[0]), I(ctx, argv[1]), I(ctx, argv[2]), I(ctx, argv[3])))
SIMPLE(w_clearColor, glClearColor((GLfloat)D(ctx, argv[0]), (GLfloat)D(ctx, argv[1]), (GLfloat)D(ctx, argv[2]), (GLfloat)D(ctx, argv[3])))
SIMPLE(w_clearDepth, glClearDepthf((GLfloat)D(ctx, argv[0])))
SIMPLE(w_clearStencil, glClearStencil(I(ctx, argv[0])))
SIMPLE(w_clear, glClear(U(ctx, argv[0])))
SIMPLE(w_lineWidth, glLineWidth((GLfloat)D(ctx, argv[0])))
SIMPLE(w_hint, glHint(U(ctx, argv[0]), U(ctx, argv[1])))
SIMPLE(w_sampleCoverage, glSampleCoverage((GLfloat)D(ctx, argv[0]), (GLboolean)B(ctx, argv[1])))
SIMPLE(w_flush, glFlush())
SIMPLE(w_finish, glFinish())
FN(w_getError) { return JS_NewInt32(ctx, (int32_t)glGetError()); }
FN(w_pixelStorei) {
    COUNT; GLenum p = U(ctx, argv[0]);
    if (p == 0x9240 /* UNPACK_FLIP_Y_WEBGL */) { unpack_flip_y = B(ctx, argv[1]); return JS_UNDEFINED; }
    if (p == 0x9241 /* UNPACK_PREMULTIPLY_ALPHA_WEBGL */ || p == 0x9243 /* UNPACK_COLORSPACE_CONVERSION_WEBGL */) return JS_UNDEFINED;
    glPixelStorei(p, I(ctx, argv[1])); return JS_UNDEFINED;
}
FN(w_clearBufferfv) {
    COUNT; size_t len, bpe; GLfloat tmp[4] = { 0, 0, 0, 0 };
    uint8_t *p = view(ctx, argv[2], &len, &bpe);
    if (p && bpe == 4) memcpy(tmp, p, len < 16 ? len : 16);
    else for (uint32_t i = 0; i < 4; i++) { JSValue v = JS_GetPropertyUint32(ctx, argv[2], i); if (!JS_IsUndefined(v)) tmp[i] = (GLfloat)D(ctx, v); JS_FreeValue(ctx, v); }
    glClearBufferfv(U(ctx, argv[0]), I(ctx, argv[1]), tmp); return JS_UNDEFINED;
}
FN(w_clearBufferiv) {
    COUNT; GLint tmp[4] = { 0, 0, 0, 0 };
    for (uint32_t i = 0; i < 4; i++) { JSValue v = JS_GetPropertyUint32(ctx, argv[2], i); if (!JS_IsUndefined(v)) tmp[i] = I(ctx, v); JS_FreeValue(ctx, v); }
    glClearBufferiv(U(ctx, argv[0]), I(ctx, argv[1]), tmp); return JS_UNDEFINED;
}
FN(w_clearBufferuiv) {
    COUNT; GLuint tmp[4] = { 0, 0, 0, 0 };
    for (uint32_t i = 0; i < 4; i++) { JSValue v = JS_GetPropertyUint32(ctx, argv[2], i); if (!JS_IsUndefined(v)) tmp[i] = U(ctx, v); JS_FreeValue(ctx, v); }
    glClearBufferuiv(U(ctx, argv[0]), I(ctx, argv[1]), tmp); return JS_UNDEFINED;
}
SIMPLE(w_clearBufferfi, glClearBufferfi(U(ctx, argv[0]), I(ctx, argv[1]), (GLfloat)D(ctx, argv[2]), I(ctx, argv[3])))

// MARK: objects

#define CREATE(name, gen) FN(name) { COUNT; GLuint id = 0; gen(1, &id); return new_object(ctx, id); }
#define DELETE(name, del) FN(name) { COUNT; GLuint id = O(argv[0]); if (id) del(1, &id); return JS_UNDEFINED; }
CREATE(w_createBuffer, glGenBuffers) DELETE(w_deleteBuffer, glDeleteBuffers)
CREATE(w_createTexture, glGenTextures) DELETE(w_deleteTexture, glDeleteTextures)
CREATE(w_createFramebuffer, glGenFramebuffers) DELETE(w_deleteFramebuffer, glDeleteFramebuffers)
CREATE(w_createRenderbuffer, glGenRenderbuffers) DELETE(w_deleteRenderbuffer, glDeleteRenderbuffers)
CREATE(w_createVertexArray, glGenVertexArrays) DELETE(w_deleteVertexArray, glDeleteVertexArrays)
CREATE(w_createQuery, glGenQueries) DELETE(w_deleteQuery, glDeleteQueries)
CREATE(w_createSampler, glGenSamplers) DELETE(w_deleteSampler, glDeleteSamplers)
FN(w_createShader) { COUNT; return new_object(ctx, glCreateShader(U(ctx, argv[0]))); }
FN(w_createProgram) { COUNT; return new_object(ctx, glCreateProgram()); }
SIMPLE(w_deleteShader, glDeleteShader(O(argv[0])))
SIMPLE(w_deleteProgram, glDeleteProgram(O(argv[0])))

// MARK: buffers and vertex arrays

SIMPLE(w_bindBuffer, glBindBuffer(U(ctx, argv[0]), O(argv[1])))
SIMPLE(w_bindBufferBase, glBindBufferBase(U(ctx, argv[0]), U(ctx, argv[1]), O(argv[2])))
SIMPLE(w_bindBufferRange, glBindBufferRange(U(ctx, argv[0]), U(ctx, argv[1]), O(argv[2]), (GLintptr)D(ctx, argv[3]), (GLsizeiptr)D(ctx, argv[4])))
// bufferData(target, size | data, usage [, srcOffset [, length]])
FN(w_bufferData) {
    COUNT; GLenum target = U(ctx, argv[0]), usage = U(ctx, argv[2]);
    if (JS_IsNumber(argv[1])) { glBufferData(target, (GLsizeiptr)D(ctx, argv[1]), NULL, usage); return JS_UNDEFINED; }
    size_t len, bpe; uint8_t *p = view(ctx, argv[1], &len, &bpe);
    if (argc > 3 && !JS_IsUndefined(argv[3])) { size_t off = (size_t)U(ctx, argv[3]) * bpe; if (off > len) off = len; p += off; len -= off; }
    if (argc > 4 && !JS_IsUndefined(argv[4]) && U(ctx, argv[4])) { size_t n = (size_t)U(ctx, argv[4]) * bpe; if (n < len) len = n; }
    glBufferData(target, (GLsizeiptr)len, p, usage); return JS_UNDEFINED;
}
// bufferSubData(target, dstByteOffset, data [, srcOffset [, length]])
FN(w_bufferSubData) {
    COUNT; size_t len, bpe; uint8_t *p = view(ctx, argv[2], &len, &bpe);
    if (!p) return JS_UNDEFINED;
    if (argc > 3 && !JS_IsUndefined(argv[3])) { size_t off = (size_t)U(ctx, argv[3]) * bpe; if (off > len) off = len; p += off; len -= off; }
    if (argc > 4 && !JS_IsUndefined(argv[4]) && U(ctx, argv[4])) { size_t n = (size_t)U(ctx, argv[4]) * bpe; if (n < len) len = n; }
    glBufferSubData(U(ctx, argv[0]), (GLintptr)D(ctx, argv[1]), (GLsizeiptr)len, p); return JS_UNDEFINED;
}
SIMPLE(w_copyBufferSubData, glCopyBufferSubData(U(ctx, argv[0]), U(ctx, argv[1]), (GLintptr)D(ctx, argv[2]), (GLintptr)D(ctx, argv[3]), (GLsizeiptr)D(ctx, argv[4])))
SIMPLE(w_bindVertexArray, glBindVertexArray(O(argv[0])))
SIMPLE(w_enableVertexAttribArray, glEnableVertexAttribArray(U(ctx, argv[0])))
SIMPLE(w_disableVertexAttribArray, glDisableVertexAttribArray(U(ctx, argv[0])))
SIMPLE(w_vertexAttribPointer, glVertexAttribPointer(U(ctx, argv[0]), I(ctx, argv[1]), U(ctx, argv[2]), (GLboolean)B(ctx, argv[3]), I(ctx, argv[4]), (const void *)(uintptr_t)D(ctx, argv[5])))
SIMPLE(w_vertexAttribIPointer, glVertexAttribIPointer(U(ctx, argv[0]), I(ctx, argv[1]), U(ctx, argv[2]), I(ctx, argv[3]), (const void *)(uintptr_t)D(ctx, argv[4])))
SIMPLE(w_vertexAttribDivisor, glVertexAttribDivisor(U(ctx, argv[0]), U(ctx, argv[1])))

// MARK: drawing

FN(w_drawArrays) { COUNT; n_draws++; glDrawArrays(U(ctx, argv[0]), I(ctx, argv[1]), I(ctx, argv[2])); return JS_UNDEFINED; }
FN(w_drawElements) { COUNT; n_draws++; glDrawElements(U(ctx, argv[0]), I(ctx, argv[1]), U(ctx, argv[2]), (const void *)(uintptr_t)D(ctx, argv[3])); return JS_UNDEFINED; }
FN(w_drawArraysInstanced) { COUNT; n_draws++; glDrawArraysInstanced(U(ctx, argv[0]), I(ctx, argv[1]), I(ctx, argv[2]), I(ctx, argv[3])); return JS_UNDEFINED; }
FN(w_drawElementsInstanced) { COUNT; n_draws++; glDrawElementsInstanced(U(ctx, argv[0]), I(ctx, argv[1]), U(ctx, argv[2]), (const void *)(uintptr_t)D(ctx, argv[3]), I(ctx, argv[4])); return JS_UNDEFINED; }
FN(w_drawRangeElements) { COUNT; n_draws++; glDrawRangeElements(U(ctx, argv[0]), U(ctx, argv[1]), U(ctx, argv[2]), I(ctx, argv[3]), U(ctx, argv[4]), (const void *)(uintptr_t)D(ctx, argv[5])); return JS_UNDEFINED; }
FN(w_drawBuffers) {
    COUNT; GLenum bufs[16]; uint32_t n = 0;
    JSValue len = JS_GetPropertyStr(ctx, argv[0], "length"); uint32_t count = U(ctx, len); JS_FreeValue(ctx, len);
    GLint fb; glGetIntegerv(GL_DRAW_FRAMEBUFFER_BINDING, &fb);
    for (; n < count && n < 16; n++) {
        JSValue v = JS_GetPropertyUint32(ctx, argv[0], n); bufs[n] = U(ctx, v); JS_FreeValue(ctx, v);
        if (bufs[n] == GL_BACK && (GLuint)fb == default_fbo) bufs[n] = GL_COLOR_ATTACHMENT0;   // the canvas's framebuffer is one of ours
    }
    glDrawBuffers((GLsizei)n, bufs); return JS_UNDEFINED;
}
FN(w_readBuffer) { COUNT; GLenum b = U(ctx, argv[0]); GLint fb; glGetIntegerv(GL_READ_FRAMEBUFFER_BINDING, &fb); if (b == GL_BACK && (GLuint)fb == default_fbo) b = GL_COLOR_ATTACHMENT0; glReadBuffer(b); return JS_UNDEFINED; }

// MARK: shaders and programs

FN(w_shaderSource) {
    COUNT; size_t len; const char *src = JS_ToCStringLen(ctx, &len, argv[1]);
    if (!src) return JS_EXCEPTION;
#ifdef GL_API_DESKTOP_CORE
    // "#version 300 es" becomes the desktop's version line; the rest of GLSL ES 3.00 that three.js writes is desktop GLSL too
    const char *body = src;
    if (!strncmp(src, "#version", 8)) { const char *nl = strchr(src, '\n'); body = nl ? nl + 1 : src + len; }
    const char *parts[2] = { GL_API_GLSL_VERSION, body };
    glShaderSource(O(argv[0]), 2, parts, NULL);
#else
    glShaderSource(O(argv[0]), 1, &src, NULL);
#endif
    JS_FreeCString(ctx, src); return JS_UNDEFINED;
}
SIMPLE(w_compileShader, glCompileShader(O(argv[0])))
SIMPLE(w_attachShader, glAttachShader(O(argv[0]), O(argv[1])))
SIMPLE(w_detachShader, glDetachShader(O(argv[0]), O(argv[1])))
SIMPLE(w_linkProgram, glLinkProgram(O(argv[0])))
SIMPLE(w_validateProgram, glValidateProgram(O(argv[0])))
SIMPLE(w_useProgram, glUseProgram(O(argv[0])))
FN(w_getShaderParameter) { COUNT; GLint v = 0; GLenum p = U(ctx, argv[1]); glGetShaderiv(O(argv[0]), p, &v); return p == GL_SHADER_TYPE ? JS_NewInt32(ctx, v) : JS_NewBool(ctx, v); }
FN(w_getProgramParameter) {
    COUNT; GLint v = 0; GLenum p = U(ctx, argv[1]);
    if (p == 0x91B1 /* COMPLETION_STATUS_KHR */) return JS_TRUE;
    glGetProgramiv(O(argv[0]), p, &v);
    return p == GL_LINK_STATUS || p == GL_VALIDATE_STATUS || p == GL_DELETE_STATUS ? JS_NewBool(ctx, v) : JS_NewInt32(ctx, v);
}
FN(w_getShaderInfoLog) { COUNT; GLint n = 0; glGetShaderiv(O(argv[0]), GL_INFO_LOG_LENGTH, &n); char *buf = (char *)malloc((size_t)n + 1); buf[0] = 0; if (n) glGetShaderInfoLog(O(argv[0]), n, NULL, buf); JSValue s = JS_NewString(ctx, buf); free(buf); return s; }
FN(w_getProgramInfoLog) { COUNT; GLint n = 0; glGetProgramiv(O(argv[0]), GL_INFO_LOG_LENGTH, &n); char *buf = (char *)malloc((size_t)n + 1); buf[0] = 0; if (n) glGetProgramInfoLog(O(argv[0]), n, NULL, buf); JSValue s = JS_NewString(ctx, buf); free(buf); return s; }
FN(w_getUniformLocation) {
    COUNT; const char *name = JS_ToCString(ctx, argv[1]); if (!name) return JS_EXCEPTION;
    GLint loc = glGetUniformLocation(O(argv[0]), name); JS_FreeCString(ctx, name);
    return loc < 0 ? JS_NULL : new_object(ctx, (uintptr_t)(loc + 1));
}
FN(w_getAttribLocation) { COUNT; const char *name = JS_ToCString(ctx, argv[1]); if (!name) return JS_EXCEPTION; GLint loc = glGetAttribLocation(O(argv[0]), name); JS_FreeCString(ctx, name); return JS_NewInt32(ctx, loc); }
FN(w_bindAttribLocation) { COUNT; const char *name = JS_ToCString(ctx, argv[2]); if (!name) return JS_EXCEPTION; glBindAttribLocation(O(argv[0]), U(ctx, argv[1]), name); JS_FreeCString(ctx, name); return JS_UNDEFINED; }
FN(w_getUniformBlockIndex) { COUNT; const char *name = JS_ToCString(ctx, argv[1]); if (!name) return JS_EXCEPTION; GLuint i = glGetUniformBlockIndex(O(argv[0]), name); JS_FreeCString(ctx, name); return JS_NewUint32(ctx, i); }
SIMPLE(w_uniformBlockBinding, glUniformBlockBinding(O(argv[0]), U(ctx, argv[1]), U(ctx, argv[2])))
// what a program's active uniform or attribute is: { name, size, type }
FN(w_getActiveUniform) { COUNT; char name[256]; GLint size = 0; GLenum type = 0; GLsizei n = 0; glGetActiveUniform(O(argv[0]), U(ctx, argv[1]), sizeof name, &n, &size, &type, name); JSValue o = JS_NewObject(ctx); JS_SetPropertyStr(ctx, o, "name", JS_NewStringLen(ctx, name, (size_t)n)); JS_SetPropertyStr(ctx, o, "size", JS_NewInt32(ctx, size)); JS_SetPropertyStr(ctx, o, "type", JS_NewUint32(ctx, type)); return o; }
FN(w_getActiveAttrib) { COUNT; char name[256]; GLint size = 0; GLenum type = 0; GLsizei n = 0; glGetActiveAttrib(O(argv[0]), U(ctx, argv[1]), sizeof name, &n, &size, &type, name); JSValue o = JS_NewObject(ctx); JS_SetPropertyStr(ctx, o, "name", JS_NewStringLen(ctx, name, (size_t)n)); JS_SetPropertyStr(ctx, o, "size", JS_NewInt32(ctx, size)); JS_SetPropertyStr(ctx, o, "type", JS_NewUint32(ctx, type)); return o; }

SIMPLE(w_uniform1i, glUniform1i(L(argv[0]), I(ctx, argv[1])))
SIMPLE(w_uniform1ui, glUniform1ui(L(argv[0]), U(ctx, argv[1])))
SIMPLE(w_uniform1f, glUniform1f(L(argv[0]), (GLfloat)D(ctx, argv[1])))
SIMPLE(w_uniform2f, glUniform2f(L(argv[0]), (GLfloat)D(ctx, argv[1]), (GLfloat)D(ctx, argv[2])))
SIMPLE(w_uniform3f, glUniform3f(L(argv[0]), (GLfloat)D(ctx, argv[1]), (GLfloat)D(ctx, argv[2]), (GLfloat)D(ctx, argv[3])))
SIMPLE(w_uniform4f, glUniform4f(L(argv[0]), (GLfloat)D(ctx, argv[1]), (GLfloat)D(ctx, argv[2]), (GLfloat)D(ctx, argv[3]), (GLfloat)D(ctx, argv[4])))
// uniform{1..4}fv / iv and matrices, from a Float32Array or Int32Array (three.js passes those)
#define UNIFORM_V(name, call, per, T) FN(name) { COUNT; size_t len, bpe; uint8_t *p = view(ctx, argv[1], &len, &bpe); if (p && bpe == 4) call(L(argv[0]), (GLsizei)(len / 4 / per), (const T *)p); return JS_UNDEFINED; }
UNIFORM_V(w_uniform1fv, glUniform1fv, 1, GLfloat) UNIFORM_V(w_uniform2fv, glUniform2fv, 2, GLfloat) UNIFORM_V(w_uniform3fv, glUniform3fv, 3, GLfloat) UNIFORM_V(w_uniform4fv, glUniform4fv, 4, GLfloat)
UNIFORM_V(w_uniform1iv, glUniform1iv, 1, GLint) UNIFORM_V(w_uniform2iv, glUniform2iv, 2, GLint) UNIFORM_V(w_uniform3iv, glUniform3iv, 3, GLint) UNIFORM_V(w_uniform4iv, glUniform4iv, 4, GLint)
#define UNIFORM_M(name, call, per) FN(name) { COUNT; size_t len, bpe; uint8_t *p = view(ctx, argv[2], &len, &bpe); if (p && bpe == 4) call(L(argv[0]), (GLsizei)(len / 4 / per), (GLboolean)B(ctx, argv[1]), (const GLfloat *)p); return JS_UNDEFINED; }
UNIFORM_M(w_uniformMatrix2fv, glUniformMatrix2fv, 4) UNIFORM_M(w_uniformMatrix3fv, glUniformMatrix3fv, 9) UNIFORM_M(w_uniformMatrix4fv, glUniformMatrix4fv, 16)

// MARK: textures

SIMPLE(w_bindTexture, glBindTexture(U(ctx, argv[0]), O(argv[1])))
SIMPLE(w_activeTexture, glActiveTexture(U(ctx, argv[0])))
SIMPLE(w_texParameteri, glTexParameteri(U(ctx, argv[0]), U(ctx, argv[1]), I(ctx, argv[2])))
SIMPLE(w_texParameterf, glTexParameterf(U(ctx, argv[0]), U(ctx, argv[1]), (GLfloat)D(ctx, argv[2])))
SIMPLE(w_texStorage2D, glTexStorage2D(U(ctx, argv[0]), I(ctx, argv[1]), U(ctx, argv[2]), I(ctx, argv[3]), I(ctx, argv[4])))
SIMPLE(w_texStorage3D, glTexStorage3D(U(ctx, argv[0]), I(ctx, argv[1]), U(ctx, argv[2]), I(ctx, argv[3]), I(ctx, argv[4]), I(ctx, argv[5])))
SIMPLE(w_generateMipmap, glGenerateMipmap(U(ctx, argv[0])))
SIMPLE(w_copyTexSubImage2D, glCopyTexSubImage2D(U(ctx, argv[0]), I(ctx, argv[1]), I(ctx, argv[2]), I(ctx, argv[3]), I(ctx, argv[4]), I(ctx, argv[5]), I(ctx, argv[6]), I(ctx, argv[7])))
static size_t pixel_bytes(GLenum format, GLenum type) {
    size_t channels = format == GL_RGBA || format == GL_RGBA_INTEGER ? 4 : format == GL_RGB || format == GL_RGB_INTEGER ? 3 : format == GL_RG || format == GL_RG_INTEGER ? 2 : 1;
    switch (type) {
        case GL_UNSIGNED_BYTE: case GL_BYTE: return channels;
        case GL_UNSIGNED_SHORT: case GL_SHORT: case GL_HALF_FLOAT: return channels * 2;
        case GL_UNSIGNED_INT: case GL_INT: case GL_FLOAT: return channels * 4;
        case GL_UNSIGNED_SHORT_5_6_5: case GL_UNSIGNED_SHORT_4_4_4_4: case GL_UNSIGNED_SHORT_5_5_5_1: return 2;
        default: return 4;      // the packed 32-bit types
    }
}
// rows upside down, as UNPACK_FLIP_Y_WEBGL asks (tightly packed rows only, which is what the shim hands over)
static uint8_t *flipped(const uint8_t *p, size_t len, int w, int h, GLenum format, GLenum type) {
    size_t row = (size_t)w * pixel_bytes(format, type);
    if (!unpack_flip_y || !p || h < 2 || row * (size_t)h > len) return NULL;
    uint8_t *out = (uint8_t *)malloc(row * (size_t)h);
    for (int y = 0; y < h; y++) memcpy(out + (size_t)y * row, p + (size_t)(h - 1 - y) * row, row);
    return out;
}
// texImage2D(target, level, internalformat, width, height, border, format, type, pixels | null [, srcOffset])
FN(w_texImage2D) {
    COUNT; size_t len, bpe; uint8_t *p = argc > 8 ? view(ctx, argv[8], &len, &bpe) : NULL;
    if (p && argc > 9 && !JS_IsUndefined(argv[9])) { size_t off = (size_t)U(ctx, argv[9]) * bpe; p += off; len -= off < len ? off : len; }
    int w = I(ctx, argv[3]), h = I(ctx, argv[4]); GLenum format = U(ctx, argv[6]), type = U(ctx, argv[7]);
    uint8_t *f = flipped(p, len, w, h, format, type);
    glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
    glTexImage2D(U(ctx, argv[0]), I(ctx, argv[1]), I(ctx, argv[2]), w, h, 0, format, type, f ? f : p);
    free(f); return JS_UNDEFINED;
}
// texSubImage2D(target, level, x, y, width, height, format, type, pixels [, srcOffset])
FN(w_texSubImage2D) {
    COUNT; size_t len, bpe; uint8_t *p = view(ctx, argv[8], &len, &bpe);
    if (!p) return JS_UNDEFINED;
    if (argc > 9 && !JS_IsUndefined(argv[9])) { size_t off = (size_t)U(ctx, argv[9]) * bpe; p += off; len -= off < len ? off : len; }
    int w = I(ctx, argv[4]), h = I(ctx, argv[5]); GLenum format = U(ctx, argv[6]), type = U(ctx, argv[7]);
    size_t need = (size_t)w * (size_t)h * pixel_bytes(format, type);
    if (need > len) return JS_ThrowRangeError(ctx, "texSubImage2D: %dx%d needs %zu bytes, %zu given", w, h, need, len);
    uint8_t *f = flipped(p, len, w, h, format, type);
    glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
    glTexSubImage2D(U(ctx, argv[0]), I(ctx, argv[1]), I(ctx, argv[2]), I(ctx, argv[3]), w, h, format, type, f ? f : p);
    free(f); return JS_UNDEFINED;
}
// texSubImage3D(target, level, x, y, z, width, height, depth, format, type, pixels [, srcOffset])
FN(w_texSubImage3D) {
    COUNT; size_t len, bpe; uint8_t *p = view(ctx, argv[10], &len, &bpe);
    if (!p) return JS_UNDEFINED;
    if (argc > 11 && !JS_IsUndefined(argv[11])) { size_t off = (size_t)U(ctx, argv[11]) * bpe; p += off; len -= off < len ? off : len; }
    GLenum format = U(ctx, argv[8]), type = U(ctx, argv[9]);
    size_t need = (size_t)I(ctx, argv[5]) * (size_t)I(ctx, argv[6]) * (size_t)I(ctx, argv[7]) * pixel_bytes(format, type);
    if (need > len) return JS_ThrowRangeError(ctx, "texSubImage3D: %zu bytes needed, %zu given", need, len);
    glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
    glTexSubImage3D(U(ctx, argv[0]), I(ctx, argv[1]), I(ctx, argv[2]), I(ctx, argv[3]), I(ctx, argv[4]), I(ctx, argv[5]), I(ctx, argv[6]), I(ctx, argv[7]), format, type, p);
    return JS_UNDEFINED;
}
FN(w_compressedTexSubImage2D) {
    COUNT; size_t len, bpe; uint8_t *p = view(ctx, argv[7], &len, &bpe);
    if (p) glCompressedTexSubImage2D(U(ctx, argv[0]), I(ctx, argv[1]), I(ctx, argv[2]), I(ctx, argv[3]), I(ctx, argv[4]), I(ctx, argv[5]), U(ctx, argv[6]), (GLsizei)len, p);
    return JS_UNDEFINED;
}
SIMPLE(w_bindSampler, glBindSampler(U(ctx, argv[0]), O(argv[1])))
SIMPLE(w_samplerParameteri, glSamplerParameteri(O(argv[0]), U(ctx, argv[1]), I(ctx, argv[2])))
SIMPLE(w_samplerParameterf, glSamplerParameterf(O(argv[0]), U(ctx, argv[1]), (GLfloat)D(ctx, argv[2])))

// MARK: framebuffers

FN(w_bindFramebuffer) { COUNT; GLuint fb = O(argv[1]); glBindFramebuffer(U(ctx, argv[0]), fb ? fb : default_fbo); return JS_UNDEFINED; }
SIMPLE(w_bindRenderbuffer, glBindRenderbuffer(U(ctx, argv[0]), O(argv[1])))
SIMPLE(w_framebufferTexture2D, glFramebufferTexture2D(U(ctx, argv[0]), U(ctx, argv[1]), U(ctx, argv[2]), O(argv[3]), I(ctx, argv[4])))
SIMPLE(w_framebufferTextureLayer, glFramebufferTextureLayer(U(ctx, argv[0]), U(ctx, argv[1]), O(argv[2]), I(ctx, argv[3]), I(ctx, argv[4])))
SIMPLE(w_framebufferRenderbuffer, glFramebufferRenderbuffer(U(ctx, argv[0]), U(ctx, argv[1]), U(ctx, argv[2]), O(argv[3])))
SIMPLE(w_renderbufferStorage, glRenderbufferStorage(U(ctx, argv[0]), U(ctx, argv[1]), I(ctx, argv[2]), I(ctx, argv[3])))
SIMPLE(w_renderbufferStorageMultisample, glRenderbufferStorageMultisample(U(ctx, argv[0]), I(ctx, argv[1]), U(ctx, argv[2]), I(ctx, argv[3]), I(ctx, argv[4])))
SIMPLE(w_blitFramebuffer, glBlitFramebuffer(I(ctx, argv[0]), I(ctx, argv[1]), I(ctx, argv[2]), I(ctx, argv[3]), I(ctx, argv[4]), I(ctx, argv[5]), I(ctx, argv[6]), I(ctx, argv[7]), U(ctx, argv[8]), U(ctx, argv[9])))
FN(w_checkFramebufferStatus) { COUNT; return JS_NewUint32(ctx, glCheckFramebufferStatus(U(ctx, argv[0]))); }
FN(w_invalidateFramebuffer) { COUNT; return JS_UNDEFINED; }       // a hint; desktop OpenGL before 4.3 has none
// readPixels(x, y, width, height, format, type, dstView [, dstOffset])
FN(w_readPixels) {
    COUNT; size_t len, bpe; uint8_t *p = view(ctx, argv[6], &len, &bpe);
    if (!p) return JS_UNDEFINED;
    if (argc > 7 && !JS_IsUndefined(argv[7])) { size_t off = (size_t)U(ctx, argv[7]) * bpe; p += off; len -= off < len ? off : len; }
    GLenum format = U(ctx, argv[4]), type = U(ctx, argv[5]);
    if ((size_t)I(ctx, argv[2]) * (size_t)I(ctx, argv[3]) * pixel_bytes(format, type) > len) return JS_ThrowRangeError(ctx, "readPixels: the view is too small");
    glPixelStorei(GL_PACK_ALIGNMENT, 1);
    glReadPixels(I(ctx, argv[0]), I(ctx, argv[1]), I(ctx, argv[2]), I(ctx, argv[3]), format, type, p);
    return JS_UNDEFINED;
}

// MARK: sync objects and queries

FN(w_fenceSync) { COUNT; return new_object(ctx, (uintptr_t)glFenceSync(U(ctx, argv[0]), U(ctx, argv[1]))); }
// (asked with no wait, as WebGL allows only that: a driver that never signals a fence it isn't waited on gets a moment)
FN(w_clientWaitSync) {
    COUNT; GLuint64 timeout = (GLuint64)D(ctx, argv[2]);
    GLenum r = glClientWaitSync((GLsync)JS_GetOpaque(argv[0], gl_object_class), U(ctx, argv[1]) | 0x1 /* SYNC_FLUSH_COMMANDS_BIT */, timeout ? timeout : 2000000);
    return JS_NewUint32(ctx, r);
}
FN(w_deleteSync) { COUNT; glDeleteSync((GLsync)JS_GetOpaque(argv[0], gl_object_class)); return JS_UNDEFINED; }
SIMPLE(w_beginQuery, glBeginQuery(U(ctx, argv[0]), O(argv[1])))
SIMPLE(w_endQuery, glEndQuery(U(ctx, argv[0])))
FN(w_getQueryParameter) { COUNT; GLuint v = 0; GLenum p = U(ctx, argv[1]); glGetQueryObjectuiv(O(argv[0]), p, &v); return p == GL_QUERY_RESULT_AVAILABLE ? JS_NewBool(ctx, (int)v) : JS_NewUint32(ctx, v); }

// MARK: what the JavaScript side builds getParameter and the rest on

FN(w_getInt) { GLint v[4] = { 0, 0, 0, 0 }; glGetIntegerv(U(ctx, argv[0]), v); int n = argc > 1 ? I(ctx, argv[1]) : 1; if (n <= 1) return JS_NewInt32(ctx, v[0]); JSValue a = JS_NewArray(ctx); for (int i = 0; i < n && i < 4; i++) JS_SetPropertyUint32(ctx, a, (uint32_t)i, JS_NewInt32(ctx, v[i])); return a; }
FN(w_getFloat) { GLfloat v[4] = { 0, 0, 0, 0 }; glGetFloatv(U(ctx, argv[0]), v); int n = argc > 1 ? I(ctx, argv[1]) : 1; if (n <= 1) return JS_NewFloat64(ctx, v[0]); JSValue a = JS_NewArray(ctx); for (int i = 0; i < n && i < 4; i++) JS_SetPropertyUint32(ctx, a, (uint32_t)i, JS_NewFloat64(ctx, v[i])); return a; }
FN(w_getString) { const char *s = (const char *)glGetString(U(ctx, argv[0])); return s ? JS_NewString(ctx, s) : JS_NULL; }
FN(w_hasExtension) {
    const char *want = JS_ToCString(ctx, argv[0]); if (!want) return JS_EXCEPTION;
    GLint n = 0; int found = 0; glGetIntegerv(GL_NUM_EXTENSIONS, &n);
    for (GLint i = 0; i < n && !found; i++) { const char *e = (const char *)glGetStringi(GL_EXTENSIONS, (GLuint)i); found = e && !strcmp(e, want); }
    JS_FreeCString(ctx, want); return JS_NewBool(ctx, found);
}
FN(w_stats) { JSValue o = JS_NewObject(ctx); JS_SetPropertyStr(ctx, o, "calls", JS_NewFloat64(ctx, (double)n_calls)); JS_SetPropertyStr(ctx, o, "draws", JS_NewFloat64(ctx, (double)n_draws)); return o; }
// the canvas's pixels, top row first, RGBA: for a picture of the frame
FN(w_readCanvas) {
    size_t n = (size_t)default_w * (size_t)default_h * 4; uint8_t *px = (uint8_t *)malloc(n), *out = (uint8_t *)malloc(n);
    GLint was; glGetIntegerv(GL_READ_FRAMEBUFFER_BINDING, &was);
    glBindFramebuffer(GL_READ_FRAMEBUFFER, default_fbo); glReadBuffer(GL_COLOR_ATTACHMENT0);
    glPixelStorei(GL_PACK_ALIGNMENT, 1); glReadPixels(0, 0, default_w, default_h, GL_RGBA, GL_UNSIGNED_BYTE, px);
    glBindFramebuffer(GL_READ_FRAMEBUFFER, (GLuint)was);
    for (int y = 0; y < default_h; y++) memcpy(out + (size_t)y * (size_t)default_w * 4, px + (size_t)(default_h - 1 - y) * (size_t)default_w * 4, (size_t)default_w * 4);
    JSValue ab = JS_NewArrayBufferCopy(ctx, out, n); free(px); free(out); return ab;
}
FN(w_present) { gl_platform_present(); return JS_UNDEFINED; }

#define E(name) { #name, w_##name }
static const struct { const char *name; JSCFunction *fn; } table[] = {
    E(enable), E(disable), E(frontFace), E(cullFace), E(depthMask), E(depthFunc), E(depthRange), E(colorMask), E(stencilMask), E(stencilFunc), E(stencilOp),
    E(stencilFuncSeparate), E(stencilOpSeparate), E(stencilMaskSeparate), E(blendFunc), E(blendFuncSeparate), E(blendEquation), E(blendEquationSeparate),
    E(blendColor), E(polygonOffset), E(viewport), E(scissor), E(clearColor), E(clearDepth), E(clearStencil), E(clear), E(lineWidth), E(hint), E(sampleCoverage),
    E(flush), E(finish), E(getError), E(pixelStorei), E(clearBufferfv), E(clearBufferiv), E(clearBufferuiv), E(clearBufferfi),
    E(createBuffer), E(deleteBuffer), E(createTexture), E(deleteTexture), E(createFramebuffer), E(deleteFramebuffer), E(createRenderbuffer), E(deleteRenderbuffer),
    E(createVertexArray), E(deleteVertexArray), E(createQuery), E(deleteQuery), E(createSampler), E(deleteSampler), E(createShader), E(createProgram), E(deleteShader), E(deleteProgram),
    E(bindBuffer), E(bindBufferBase), E(bindBufferRange), E(bufferData), E(bufferSubData), E(copyBufferSubData), E(bindVertexArray), E(enableVertexAttribArray),
    E(disableVertexAttribArray), E(vertexAttribPointer), E(vertexAttribIPointer), E(vertexAttribDivisor),
    E(drawArrays), E(drawElements), E(drawArraysInstanced), E(drawElementsInstanced), E(drawRangeElements), E(drawBuffers), E(readBuffer),
    E(shaderSource), E(compileShader), E(attachShader), E(detachShader), E(linkProgram), E(validateProgram), E(useProgram), E(getShaderParameter), E(getProgramParameter),
    E(getShaderInfoLog), E(getProgramInfoLog), E(getUniformLocation), E(getAttribLocation), E(bindAttribLocation), E(getUniformBlockIndex), E(uniformBlockBinding),
    E(getActiveUniform), E(getActiveAttrib), E(uniform1i), E(uniform1ui), E(uniform1f), E(uniform2f), E(uniform3f), E(uniform4f), E(uniform1fv), E(uniform2fv), E(uniform3fv),
    E(uniform4fv), E(uniform1iv), E(uniform2iv), E(uniform3iv), E(uniform4iv), E(uniformMatrix2fv), E(uniformMatrix3fv), E(uniformMatrix4fv),
    E(bindTexture), E(activeTexture), E(texParameteri), E(texParameterf), E(texStorage2D), E(texStorage3D), E(generateMipmap), E(copyTexSubImage2D), E(texImage2D),
    E(texSubImage2D), E(texSubImage3D), E(compressedTexSubImage2D), E(bindSampler), E(samplerParameteri), E(samplerParameterf),
    E(bindFramebuffer), E(bindRenderbuffer), E(framebufferTexture2D), E(framebufferTextureLayer), E(framebufferRenderbuffer), E(renderbufferStorage),
    E(renderbufferStorageMultisample), E(blitFramebuffer), E(checkFramebufferStatus), E(invalidateFramebuffer), E(readPixels),
    E(fenceSync), E(clientWaitSync), E(deleteSync), E(beginQuery), E(endQuery), E(getQueryParameter),
    E(getInt), E(getFloat), E(getString), E(hasExtension), E(stats), E(readCanvas), E(present), E(resize),
};

// __native.createGL(width, height): an object with the functions above, or null where there's no OpenGL
static JSValue create_gl(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    int w = I(ctx, argv[0]), h = I(ctx, argv[1]);
    if (!gl_platform_create(w, h)) return JS_NULL;
    if (!gl_object_class) { JSClassDef def = { "WebGLObject" }; JS_NewClassID(JS_GetRuntime(ctx), &gl_object_class); JS_NewClass(JS_GetRuntime(ctx), gl_object_class, &def); }
    default_w = 0; make_default_framebuffer(w, h);
    glViewport(0, 0, w, h); glScissor(0, 0, w, h);
#ifdef GL_API_DESKTOP_CORE
    glEnable(0x884F /* TEXTURE_CUBE_MAP_SEAMLESS: always so in OpenGL ES 3 */);
    glEnable(0x8861 /* POINT_SPRITE / PROGRAM_POINT_SIZE differ; ES always reads gl_PointSize */); glGetError();
    glEnable(0x8642 /* PROGRAM_POINT_SIZE */);
#endif
    JSValue gl = JS_NewObject(ctx);
    for (size_t i = 0; i < sizeof table / sizeof table[0]; i++) JS_SetPropertyStr(ctx, gl, table[i].name, JS_NewCFunction(ctx, table[i].fn, table[i].name, 0));
    return gl;
}
void webgl2_bind(JSContext *ctx, JSValue native) { JS_SetPropertyStr(ctx, native, "createGL", JS_NewCFunction(ctx, create_gl, "createGL", 2)); }
