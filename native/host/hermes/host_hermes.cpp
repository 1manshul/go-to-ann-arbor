// The game's native host on Hermes instead of QuickJS: the same __native the shim builds on (files, a clock, gzip,
// UTF-8, a queue of tasks), through JSI. Three ways to give it the game, all from one bundle (bundle.mjs):
//   host-hermes <Web folder> game.js  ...    the source, compiled to bytecode as it starts
//   host-hermes <Web folder> game.hbc ...    bytecode compiled ahead (hermesc -O -Xes6-block-scoping)
//   host-hermes <Web folder> -        ...    native code linked in: Static Hermes's unit (built with -DGAME_UNIT=name)
// Block scoping is asked for everywhere: without it this Hermes gives a loop's closures one shared `let`.
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <memory>
#include <string>
#include <vector>
#include <hermes/hermes.h>
#include <hermes/Public/RuntimeConfig.h>
#include <hermes/VM/static_h.h>
#include <jsi/jsi.h>
#include <jsi/instrumentation.h>
#include <unistd.h>
#include "../core/platform.h"      // with compat/quickjs.h ahead of it: the QuickJS calls the platform files make, on JSI

using namespace facebook;

#ifdef GAME_UNIT
#define SH_EXPORT_NAME2(n) sh_export_##n
#define SH_EXPORT_NAME(n) SH_EXPORT_NAME2(n)
extern "C" SHUnit *SH_EXPORT_NAME(GAME_UNIT)(void);
#endif

static std::string g_root;
static std::deque<std::shared_ptr<jsi::Function>> g_tasks;
static int g_exit = -1;

struct Source : jsi::Buffer {
  std::vector<uint8_t> v;
  size_t size() const override { return v.size(); }
  const uint8_t *data() const override { return v.data(); }
};
struct Bytes : jsi::MutableBuffer {
  std::vector<uint8_t> v;
  explicit Bytes(const uint8_t *p, size_t n) : v(p, p + n) {}
  size_t size() const override { return v.size(); }
  uint8_t *data() override { return v.data(); }
};
static jsi::Value bufferOf(jsi::Runtime &rt, const uint8_t *p, size_t n) { return jsi::ArrayBuffer(rt, std::make_shared<Bytes>(p, n)); }

// bytes of an ArrayBuffer or a typed array, with an optional (offset, length) after it
static uint8_t *bytesOf(jsi::Runtime &rt, const jsi::Value *args, size_t count, size_t *len) {
  if (!count || !args[0].isObject()) return nullptr;
  jsi::Object o = args[0].getObject(rt);
  uint8_t *p; size_t size;
  if (o.isArrayBuffer(rt)) { auto ab = o.getArrayBuffer(rt); p = ab.data(rt); size = ab.size(rt); }
  else {
    jsi::Value b = o.getProperty(rt, "buffer");
    if (!b.isObject() || !b.getObject(rt).isArrayBuffer(rt)) return nullptr;
    auto ab = b.getObject(rt).getArrayBuffer(rt);
    p = ab.data(rt) + (size_t)o.getProperty(rt, "byteOffset").asNumber(); size = (size_t)o.getProperty(rt, "byteLength").asNumber();
  }
  size_t off = 0;
  if (count > 1 && args[1].isNumber()) { off = (size_t)args[1].getNumber(); if (off > size) off = size; }
  size_t n = size - off;
  if (count > 2 && args[2].isNumber() && (size_t)args[2].getNumber() < n) n = (size_t)args[2].getNumber();
  *len = n;
  return p + off;
}

static bool readWhole(const std::string &path, std::vector<uint8_t> &out) {
  FILE *f = fopen(path.c_str(), "rb");
  if (!f) return false;
  fseek(f, 0, SEEK_END); long n = ftell(f); fseek(f, 0, SEEK_SET);
  if (n < 0) { fclose(f); return false; }
  out.resize((size_t)n);
  bool ok = fread(out.data(), 1, (size_t)n, f) == (size_t)n;
  fclose(f);
  return ok;
}

static void say(const std::string &s) { platform_print(s.c_str()); platform_print("\n"); }
static void report(jsi::Runtime &rt, const char *what, const jsi::JSError &e) { say(std::string(what) + ": " + e.getMessage() + "\n" + e.getStack()); }

struct Args { int argc; char **argv; int result; };

static void hostMain(void *opaque) {
  Args *a = (Args *)opaque;
  auto config = ::hermes::vm::RuntimeConfig::Builder()
    .withGCConfig(::hermes::vm::GCConfig::Builder().withInitHeapSize(512u << 20).withMaxHeapSize(3800u << 20).build())
    .withES6BlockScoping(true).withMicrotaskQueue(true).withEnableJIT(false).withIntl(false).withOptimizedEval(true)
    .withMaxNumRegisters(8u << 20).build();
  SHRuntime *shr = _sh_init(config);
  jsi::Runtime &rt = *_sh_get_hermes_runtime(shr);

  jsi::Object native(rt);
  auto fn = [&](const char *name, unsigned n, jsi::HostFunctionType f) { native.setProperty(rt, name, jsi::Function::createFromHostFunction(rt, jsi::PropNameID::forAscii(rt, name), n, std::move(f))); };
  fn("readFile", 1, [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t) -> jsi::Value {
    char path[8192], real[8192];
    snprintf(path, sizeof path, "%s/%s", g_root.c_str(), args[0].asString(rt).utf8(rt).c_str());
    if (!platform_realpath(path, real, sizeof real) || strncmp(real, g_root.c_str(), g_root.size())) return jsi::Value::null();   // nothing outside the game's folder
    std::vector<uint8_t> v;
    if (!readWhole(real, v)) return jsi::Value::null();
    return bufferOf(rt, v.data(), v.size());
  });
  fn("now", 0, [](jsi::Runtime &, const jsi::Value &, const jsi::Value *, size_t) -> jsi::Value { return platform_now_ms(); });
  fn("print", 1, [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t) -> jsi::Value { say(args[0].toString(rt).utf8(rt)); return jsi::Value::undefined(); });
  fn("inflate", 1, [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) -> jsi::Value {
    size_t len, outLen; uint8_t *in = bytesOf(rt, args, count, &len);
    if (!in) throw jsi::JSError(rt, "inflate: bytes expected");
    uint8_t *out = platform_gunzip(in, len, &outLen);
    if (!out) throw jsi::JSError(rt, "inflate: not gzip data");
    jsi::Value r = bufferOf(rt, out, outLen);
    free(out);
    return r;
  });
  fn("utf8Decode", 3, [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) -> jsi::Value {
    size_t len; uint8_t *in = bytesOf(rt, args, count, &len);
    if (!in) throw jsi::JSError(rt, "utf8Decode: bytes expected");
    return jsi::String::createFromUtf8(rt, in, len);
  });
  fn("utf8Encode", 1, [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t) -> jsi::Value {
    std::string s = args[0].toString(rt).utf8(rt);
    return bufferOf(rt, (const uint8_t *)s.data(), s.size());
  });
  fn("macrotask", 1, [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t) -> jsi::Value {
    g_tasks.push_back(std::make_shared<jsi::Function>(args[0].asObject(rt).asFunction(rt)));
    return jsi::Value::undefined();
  });
  fn("exit", 1, [](jsi::Runtime &, const jsi::Value &, const jsi::Value *args, size_t) -> jsi::Value { g_exit = (int)args[0].asNumber(); return jsi::Value::undefined(); });
  fn("memory", 0, [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *, size_t) -> jsi::Value {
    auto info = rt.instrumentation().getHeapInfo(false);
    auto it = info.find("hermes_allocatedBytes");
    return it == info.end() ? 0.0 : (double)it->second;
  });
  fn("gc", 0, [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *, size_t) -> jsi::Value { rt.instrumentation().collectGarbage("host"); return jsi::Value::undefined(); });
  jsi::Array list(rt, a->argc > 3 ? (size_t)(a->argc - 3) : 0);
  for (int i = 3; i < a->argc; i++) list.setValueAtIndex(rt, (size_t)(i - 3), jsi::String::createFromUtf8(rt, a->argv[i]));
  native.setProperty(rt, "args", list);
  native.setProperty(rt, "root", jsi::String::createFromUtf8(rt, g_root));
  const char *how = !strcmp(a->argv[2], "-") ? "Static Hermes, native code" : strstr(a->argv[2], ".hbc") ? "Hermes, bytecode compiled ahead" : "Hermes, bytecode from source";
  native.setProperty(rt, "engine", jsi::String::createFromUtf8(rt, how));
  qj::runtime() = &rt;
  { JSContext c{ &rt }; jsi::Value held(rt, native); platform_bind(&c, qj::borrow(held)); }      // graphics, where this build has them
  rt.global().setProperty(rt, "__native", native);

  double t0 = platform_now_ms();
  try {
    if (!strcmp(a->argv[2], "-")) {
#ifdef GAME_UNIT
      if (!_sh_initialize_units(shr, 1, SH_EXPORT_NAME(GAME_UNIT))) { say("the game's unit failed to start"); a->result = 1; return; }
#else
      say("this build has no game linked in"); a->result = 2; return;
#endif
    } else {
      auto source = std::make_shared<Source>();
      if (!readWhole(a->argv[2], source->v)) { fprintf(stderr, "host: no bundle at %s\n", a->argv[2]); a->result = 2; return; }
      rt.evaluateJavaScript(source, a->argv[2]);
    }
  } catch (const jsi::JSError &e) { report(rt, "entry", e); a->result = 1; return; }
  char line[128]; snprintf(line, sizeof line, "bundle ready in %.0f ms", platform_now_ms() - t0); say(line);

  // promise jobs until none are left, then one task; over when both run dry or the script asks to leave
  while (g_exit < 0) {
    try { rt.drainMicrotasks(); } catch (const jsi::JSError &e) { report(rt, "job", e); }
    if (g_exit >= 0 || g_tasks.empty()) break;
    auto task = g_tasks.front(); g_tasks.pop_front();
    try { task->call(rt); } catch (const jsi::JSError &e) { report(rt, "task", e); }
  }
  a->result = g_exit < 0 ? 0 : g_exit;
  fflush(stderr);
  _exit(a->result);          // the runtime is left for the process to reclaim, as in host.c
}

int main(int argc, char **argv) {
  if (argc < 3) { fprintf(stderr, "usage: %s <the game's Web folder> <bundle.js | bundle.hbc | -> [args...]\n", argv[0]); return 2; }
  char root[4096];
  if (!platform_realpath(argv[1], root, sizeof root)) { fprintf(stderr, "host: no folder at %s\n", argv[1]); return 2; }
  g_root = root;
  Args args = { argc, argv, 0 };
  platform_run_on_big_stack(hostMain, &args);
  return args.result;
}
