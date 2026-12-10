// The part of QuickJS's C API that the host's WebGL 2 binding (core/webgl2_gl.c) and platform files use, on JSI, so
// the same sources serve the Hermes host: they are compiled as C++ with this folder ahead of QuickJS's own on the
// include path. Values that are numbers, booleans, null or undefined are carried inline; anything else is a jsi::Value
// either borrowed (an argument) or owned (made here, released by JS_FreeValue or by being returned or stored).
#pragma once
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <jsi/jsi.h>

namespace qj {
using namespace facebook;
inline jsi::Runtime *&runtime() { static jsi::Runtime *rt; return rt; }
inline std::string &pending() { static std::string s; return s; }
struct Opaque : jsi::NativeState { void *p = nullptr; };
struct Copy : jsi::MutableBuffer {
  uint8_t *p; size_t n;
  Copy(const uint8_t *from, size_t len) : p((uint8_t *)malloc(len ? len : 1)), n(len) { if (len) memcpy(p, from, len); }
  ~Copy() override { free(p); }
  size_t size() const override { return n; }
  uint8_t *data() override { return p; }
};
struct Names { jsi::PropNameID buffer, byteOffset, byteLength, bpe; };
inline Names &names() { static Names *n; if (!n) { auto &rt = *runtime(); n = new Names{ jsi::PropNameID::forAscii(rt, "buffer"), jsi::PropNameID::forAscii(rt, "byteOffset"), jsi::PropNameID::forAscii(rt, "byteLength"), jsi::PropNameID::forAscii(rt, "BYTES_PER_ELEMENT") }; } return *n; }
}

enum { JS_TAG_INT, JS_TAG_UNDEFINED, JS_TAG_NULL, JS_TAG_BOOL, JS_TAG_FLOAT64, JS_TAG_REF, JS_TAG_EXCEPTION };
struct JSValue { int tag; bool owned; double num; facebook::jsi::Value *ref; };
typedef JSValue JSValueConst;
struct JSContext { facebook::jsi::Runtime *rt; };
struct JSRuntime {};
typedef uint32_t JSClassID;
struct JSClassDef { const char *class_name; };
typedef JSValue JSCFunction(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv);

namespace qj {
inline JSValue plain(int tag, double num = 0) { return JSValue{ tag, false, num, nullptr }; }
inline JSValue own(jsi::Value &&v) {
  if (v.isNumber()) return plain(JS_TAG_FLOAT64, v.getNumber());
  if (v.isBool()) return plain(JS_TAG_BOOL, v.getBool());
  if (v.isUndefined()) return plain(JS_TAG_UNDEFINED);
  if (v.isNull()) return plain(JS_TAG_NULL);
  return JSValue{ JS_TAG_REF, true, 0, new jsi::Value(std::move(v)) };
}
inline JSValue borrow(const jsi::Value &v) {
  if (v.isNumber()) return plain(JS_TAG_FLOAT64, v.getNumber());
  if (v.isBool()) return plain(JS_TAG_BOOL, v.getBool());
  if (v.isUndefined()) return plain(JS_TAG_UNDEFINED);
  if (v.isNull()) return plain(JS_TAG_NULL);
  return JSValue{ JS_TAG_REF, false, 0, const_cast<jsi::Value *>(&v) };
}
// to JSI, releasing what was owned
inline jsi::Value take(jsi::Runtime &rt, JSValue v) {
  switch (v.tag) {
    case JS_TAG_FLOAT64: case JS_TAG_INT: return jsi::Value(v.num);
    case JS_TAG_BOOL: return jsi::Value(v.num != 0);
    case JS_TAG_NULL: return jsi::Value::null();
    case JS_TAG_REF: { if (!v.owned) return jsi::Value(rt, *v.ref); jsi::Value out(std::move(*v.ref)); delete v.ref; return out; }
    case JS_TAG_EXCEPTION: throw jsi::JSError(rt, pending());
    default: return jsi::Value::undefined();
  }
}
inline bool isObject(JSValue v) { return v.tag == JS_TAG_REF && v.ref->isObject(); }
inline int64_t whole(double d) { return std::isfinite(d) ? (int64_t)d : 0; }
}

#define JS_UNDEFINED (qj::plain(JS_TAG_UNDEFINED))
#define JS_NULL (qj::plain(JS_TAG_NULL))
#define JS_TRUE (qj::plain(JS_TAG_BOOL, 1))
#define JS_FALSE (qj::plain(JS_TAG_BOOL, 0))
#define JS_EXCEPTION (qj::plain(JS_TAG_EXCEPTION))
#define JS_VALUE_GET_TAG(v) ((v).tag)
#define JS_VALUE_GET_INT(v) ((int32_t)(v).num)

static inline void JS_FreeValue(JSContext *, JSValue v) { if (v.tag == JS_TAG_REF && v.owned) delete v.ref; }
static inline void JS_FreeCString(JSContext *, const char *s) { free((void *)s); }
static inline JSRuntime *JS_GetRuntime(JSContext *) { return nullptr; }
static inline JSClassID JS_NewClassID(JSRuntime *, JSClassID *id) { return *id = 1; }
static inline int JS_NewClass(JSRuntime *, JSClassID, const JSClassDef *) { return 0; }
static inline JSValue JS_GetException(JSContext *) { return JS_UNDEFINED; }
static inline int JS_IsUndefined(JSValue v) { return v.tag == JS_TAG_UNDEFINED; }
static inline int JS_IsException(JSValue v) { return v.tag == JS_TAG_EXCEPTION; }
static inline int JS_IsNumber(JSValue v) { return v.tag == JS_TAG_FLOAT64 || v.tag == JS_TAG_INT; }
static inline int JS_IsObject(JSValue v) { return qj::isObject(v); }
static inline JSValue JS_NewInt32(JSContext *, int32_t x) { return qj::plain(JS_TAG_FLOAT64, x); }
static inline JSValue JS_NewUint32(JSContext *, uint32_t x) { return qj::plain(JS_TAG_FLOAT64, x); }
static inline JSValue JS_NewFloat64(JSContext *, double x) { return qj::plain(JS_TAG_FLOAT64, x); }
static inline JSValue JS_NewBool(JSContext *, int x) { return qj::plain(JS_TAG_BOOL, x != 0); }
static inline JSValue JS_NewString(JSContext *ctx, const char *s) { return qj::own(facebook::jsi::String::createFromUtf8(*ctx->rt, s)); }
static inline JSValue JS_NewStringLen(JSContext *ctx, const char *s, size_t n) { return qj::own(facebook::jsi::String::createFromUtf8(*ctx->rt, (const uint8_t *)s, n)); }
static inline JSValue JS_NewObject(JSContext *ctx) { return qj::own(facebook::jsi::Object(*ctx->rt)); }
static inline JSValue JS_NewArray(JSContext *ctx) { return qj::own(ctx->rt->global().getPropertyAsFunction(*ctx->rt, "Array").callAsConstructor(*ctx->rt)); }
static inline JSValue JS_NewArrayBufferCopy(JSContext *ctx, const uint8_t *p, size_t n) { return qj::own(facebook::jsi::ArrayBuffer(*ctx->rt, std::make_shared<qj::Copy>(p, n))); }
static inline JSValue JS_NewObjectClass(JSContext *ctx, int) { facebook::jsi::Object o(*ctx->rt); o.setNativeState(*ctx->rt, std::make_shared<qj::Opaque>()); return qj::own(std::move(o)); }
static inline void JS_SetOpaque(JSValue v, void *p) { auto &rt = *qj::runtime(); v.ref->getObject(rt).getNativeState<qj::Opaque>(rt)->p = p; }
static inline void *JS_GetOpaque(JSValue v, JSClassID) {
  if (!qj::isObject(v)) return nullptr;
  auto &rt = *qj::runtime(); auto o = v.ref->getObject(rt);
  return o.hasNativeState<qj::Opaque>(rt) ? o.getNativeState<qj::Opaque>(rt)->p : nullptr;
}
static inline int JS_ToFloat64(JSContext *ctx, double *out, JSValue v) {
  if (v.tag == JS_TAG_FLOAT64 || v.tag == JS_TAG_BOOL || v.tag == JS_TAG_INT) *out = v.num;
  else if (v.tag == JS_TAG_NULL) *out = 0;
  else if (v.tag == JS_TAG_REF && v.ref->isString()) *out = strtod(v.ref->getString(*ctx->rt).utf8(*ctx->rt).c_str(), nullptr);
  else *out = NAN;
  return 0;
}
static inline int JS_ToInt32(JSContext *ctx, int32_t *out, JSValue v) { double d; JS_ToFloat64(ctx, &d, v); *out = (int32_t)(uint32_t)qj::whole(d); return 0; }
static inline int JS_ToUint32(JSContext *ctx, uint32_t *out, JSValue v) { double d; JS_ToFloat64(ctx, &d, v); *out = (uint32_t)qj::whole(d); return 0; }
static inline int JS_ToBool(JSContext *ctx, JSValue v) {
  switch (v.tag) {
    case JS_TAG_BOOL: case JS_TAG_FLOAT64: case JS_TAG_INT: return v.num != 0 && v.num == v.num;
    case JS_TAG_REF: return !v.ref->isString() || !v.ref->getString(*ctx->rt).utf8(*ctx->rt).empty();
    default: return 0;
  }
}
static inline const char *JS_ToCStringLen(JSContext *ctx, size_t *len, JSValue v) {
  std::string s = qj::take(*ctx->rt, JSValue{ v.tag, false, v.num, v.ref }).toString(*ctx->rt).utf8(*ctx->rt);
  char *out = (char *)malloc(s.size() + 1); memcpy(out, s.c_str(), s.size() + 1); if (len) *len = s.size();
  return out;
}
static inline const char *JS_ToCString(JSContext *ctx, JSValue v) { return JS_ToCStringLen(ctx, nullptr, v); }
static inline JSValue JS_GetPropertyStr(JSContext *ctx, JSValue o, const char *name) { return qj::isObject(o) ? qj::own(o.ref->getObject(*ctx->rt).getProperty(*ctx->rt, name)) : JS_UNDEFINED; }
static inline JSValue JS_GetPropertyUint32(JSContext *ctx, JSValue o, uint32_t i) {
  if (!qj::isObject(o)) return JS_UNDEFINED;
  auto &rt = *ctx->rt; auto obj = o.ref->getObject(rt);
  if (obj.isArray(rt)) { auto a = obj.getArray(rt); return i < a.size(rt) ? qj::own(a.getValueAtIndex(rt, i)) : JS_UNDEFINED; }
  return qj::own(obj.getProperty(rt, std::to_string(i).c_str()));
}
static inline int JS_SetPropertyStr(JSContext *ctx, JSValue o, const char *name, JSValue v) { o.ref->getObject(*ctx->rt).setProperty(*ctx->rt, name, qj::take(*ctx->rt, v)); return 0; }
static inline int JS_SetPropertyUint32(JSContext *ctx, JSValue o, uint32_t i, JSValue v) { o.ref->getObject(*ctx->rt).setProperty(*ctx->rt, std::to_string(i).c_str(), qj::take(*ctx->rt, v)); return 0; }
// an ArrayBuffer's bytes, or NULL for anything else
static inline uint8_t *JS_GetArrayBuffer(JSContext *ctx, size_t *size, JSValue v) {
  if (!qj::isObject(v)) return nullptr;
  auto &rt = *ctx->rt; auto o = v.ref->getObject(rt);
  if (!o.isArrayBuffer(rt)) return nullptr;
  auto ab = o.getArrayBuffer(rt); *size = ab.size(rt);
  return ab.data(rt);
}
// a typed array's buffer, offset, length in bytes and element size; an exception for anything else (a DataView too)
static inline JSValue JS_GetTypedArrayBuffer(JSContext *ctx, JSValue v, size_t *off, size_t *len, size_t *bpe) {
  if (!qj::isObject(v)) return JS_EXCEPTION;
  auto &rt = *ctx->rt; auto o = v.ref->getObject(rt); auto &n = qj::names();
  auto e = o.getProperty(rt, n.bpe);
  if (!e.isNumber()) return JS_EXCEPTION;
  auto b = o.getProperty(rt, n.buffer);
  if (!b.isObject()) return JS_EXCEPTION;
  *off = (size_t)o.getProperty(rt, n.byteOffset).getNumber(); *len = (size_t)o.getProperty(rt, n.byteLength).getNumber(); if (bpe) *bpe = (size_t)e.getNumber();
  return qj::own(std::move(b));
}
static inline JSValue JS_ThrowRangeError(JSContext *, const char *fmt, ...) { qj::pending() = fmt; return JS_EXCEPTION; }
static inline JSValue JS_NewCFunction(JSContext *ctx, JSCFunction *fn, const char *name, int length) {
  auto &rt = *ctx->rt;
  return qj::own(facebook::jsi::Function::createFromHostFunction(rt, facebook::jsi::PropNameID::forAscii(rt, name), (unsigned)length,
    [fn](facebook::jsi::Runtime &rt, const facebook::jsi::Value &self, const facebook::jsi::Value *args, size_t count) -> facebook::jsi::Value {
      enum { MOST = 16 };
      JSContext c{ &rt }; JSValue argv[MOST];
      size_t n = count < MOST ? count : MOST;
      for (size_t i = 0; i < n; i++) argv[i] = qj::borrow(args[i]);
      for (size_t i = n; i < MOST; i++) argv[i] = JS_UNDEFINED;
      return qj::take(rt, fn(&c, qj::borrow(self), (int)n, argv));
    }));
}
