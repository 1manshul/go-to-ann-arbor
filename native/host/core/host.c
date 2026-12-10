// The game's native host, portable part: QuickJS with a module loader that follows the page's import map, and the few
// things the browser shim (../shim/env.js) builds on: files under the game's folder, a clock, gzip, UTF-8, a queue of
// tasks. No window, graphics, audio or input here: those are bound by the platform's own file (see ../README.md),
// so this file is the same on a Mac, on Windows and on a console.
//
// Usage: host <the game's Web folder> <entry module> [args...]
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include "quickjs.h"
#include "platform.h"

static char g_root[4096];          // the game's folder, absolute, no trailing slash
static const char *g_device = "{\"layout\":\"xbox\",\"controller\":\"xbox\"}";
static JSValue *g_tasks; static int g_task_count, g_task_cap;
static int g_exit = -1;

// MARK: files

static uint8_t *read_whole(const char *path, size_t *len) {
    FILE *f = fopen(path, "rb");
    if (!f) return NULL;
    fseek(f, 0, SEEK_END); long n = ftell(f); fseek(f, 0, SEEK_SET);
    if (n < 0) { fclose(f); return NULL; }
    uint8_t *buf = malloc((size_t)n + 1);
    if (!buf || fread(buf, 1, (size_t)n, f) != (size_t)n) { fclose(f); free(buf); return NULL; }
    fclose(f); buf[n] = 0; *len = (size_t)n;
    return buf;
}

// collapse ./ and ../ in an absolute path, in place
static void squash(char *path) {
    char *out = path, *in = path;
    while (*in) {
        if (in[0] == '/' && in[1] == '.' && (in[2] == '/' || !in[2])) { in += 2; continue; }
        if (in[0] == '/' && in[1] == '.' && in[2] == '.' && (in[3] == '/' || !in[3])) {
            in += 3;
            while (out > path && *--out != '/') {}
            continue;
        }
        *out++ = *in++;
    }
    *out = 0;
}

// MARK: modules. Names are absolute paths; the page's import map is here.

static char *module_normalize(JSContext *ctx, const char *base, const char *name, void *opaque) {
    char path[8192];
    if (!strcmp(name, "three") || !strcmp(name, "three/webgpu")) snprintf(path, sizeof path, "%s/three/three.webgpu.js", g_root);
    else if (!strcmp(name, "three/tsl")) snprintf(path, sizeof path, "%s/three/three.tsl.js", g_root);
    else if (!strncmp(name, "three/addons/", 13)) snprintf(path, sizeof path, "%s/three/addons/%s", g_root, name + 13);
    else if (!strncmp(name, "file://", 7)) {
        // a file: address, as import.meta.url gives it: percent-decoded
        char *o = path; const char *i = name + 7;
        while (*i && o < path + sizeof path - 1) {
            if (*i == '%' && i[1] && i[2]) { char hex[3] = { i[1], i[2], 0 }; *o++ = (char)strtol(hex, NULL, 16); i += 3; }
            else if (*i == '?' || *i == '#') break;
            else *o++ = *i++;
        }
        *o = 0;
    }
    else if (name[0] == '/') snprintf(path, sizeof path, "%s", name);
    else if (name[0] == '.') {
        const char *slash = strrchr(base, '/');
        int dir = slash ? (int)(slash - base) : 0;
        snprintf(path, sizeof path, "%.*s/%s", dir, base, name);
    }
    else { JS_ThrowReferenceError(ctx, "no module named '%s' (imported from %s)", name, base); return NULL; }
    char *q = strchr(path, '?'); if (q) *q = 0;
    squash(path);
    return js_strdup(ctx, path);
}

static JSModuleDef *module_loader(JSContext *ctx, const char *name, void *opaque) {
    size_t len = 0; uint8_t *src = NULL; char special[512];
    size_t root = strlen(g_root);
    // the two files Lamp writes beside its runtime in each copy of a game
    if (!strncmp(name, g_root, root) && !strcmp(name + root, "/lamp-device.js")) { snprintf(special, sizeof special, "export default %s;\n", g_device); src = (uint8_t *)strdup(special); len = strlen(special); }
    else if (!strncmp(name, g_root, root) && !strcmp(name + root, "/lamp-build.js")) { src = (uint8_t *)strdup("export default \"native\";\n"); len = strlen((char *)src); }
    else src = read_whole(name, &len);
    if (!src) { JS_ThrowReferenceError(ctx, "could not load module '%s'", name); return NULL; }
    JSValue fn = JS_Eval(ctx, (const char *)src, len, name, JS_EVAL_TYPE_MODULE | JS_EVAL_FLAG_COMPILE_ONLY);
    free(src);
    if (JS_IsException(fn)) return NULL;
    JSModuleDef *m = JS_VALUE_GET_PTR(fn);
    // import.meta.url: file:// and the path, its spaces and the like percent-encoded
    char url[8192 * 3], *o = url; const char *i = name;
    o += sprintf(o, "file://");
    for (; *i && o < url + sizeof url - 4; i++) {
        unsigned char c = (unsigned char)*i;
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || strchr("/-_.~!$&'()*+,;=:@", c)) *o++ = (char)c;
        else o += sprintf(o, "%%%02X", c);
    }
    *o = 0;
    JSValue meta = JS_GetImportMeta(ctx, m);
    JS_DefinePropertyValueStr(ctx, meta, "url", JS_NewString(ctx, url), JS_PROP_C_W_E);
    JS_DefinePropertyValueStr(ctx, meta, "main", JS_FALSE, JS_PROP_C_W_E);
    JS_FreeValue(ctx, meta);
    JS_FreeValue(ctx, fn);
    return m;
}

// MARK: what the shim is given (globalThis.__native)

static void dump_error(JSContext *ctx, const char *what) {
    JSValue e = JS_GetException(ctx);
    const char *msg = JS_ToCString(ctx, e);
    JSValue stack = JS_GetPropertyStr(ctx, e, "stack");
    const char *st = JS_IsUndefined(stack) ? NULL : JS_ToCString(ctx, stack);
    platform_print(what); platform_print(": "); platform_print(msg ? msg : "(no message)"); platform_print("\n");
    if (st) { platform_print(st); platform_print("\n"); }
    if (msg) JS_FreeCString(ctx, msg);
    if (st) JS_FreeCString(ctx, st);
    JS_FreeValue(ctx, stack); JS_FreeValue(ctx, e);
}

// bytes of an ArrayBuffer or a typed array, with an optional (offset, length) after it
static uint8_t *bytes_of(JSContext *ctx, int argc, JSValueConst *argv, size_t *len) {
    size_t size = 0, off = 0;
    uint8_t *p = JS_GetArrayBuffer(ctx, &size, argv[0]);
    if (!p) {
        JS_FreeValue(ctx, JS_GetException(ctx));
        size_t o, l, bpe;
        JSValue ab = JS_GetTypedArrayBuffer(ctx, argv[0], &o, &l, &bpe);
        if (JS_IsException(ab)) return NULL;
        p = JS_GetArrayBuffer(ctx, &size, ab);
        JS_FreeValue(ctx, ab);
        if (!p) return NULL;
        p += o; size = l;
    }
    if (argc > 1 && !JS_IsUndefined(argv[1])) { int64_t v; JS_ToInt64(ctx, &v, argv[1]); off = (size_t)v; if (off > size) off = size; }
    size_t n = size - off;
    if (argc > 2 && !JS_IsUndefined(argv[2])) { int64_t v; JS_ToInt64(ctx, &v, argv[2]); if ((size_t)v < n) n = (size_t)v; }
    *len = n;
    return p + off;
}

static JSValue n_readFile(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *rel = JS_ToCString(ctx, argv[0]);
    if (!rel) return JS_EXCEPTION;
    char path[8192];
    snprintf(path, sizeof path, "%s/%s", g_root, rel);
    JS_FreeCString(ctx, rel);
    squash(path);
    if (strncmp(path, g_root, strlen(g_root))) return JS_NULL;           // nothing outside the game's folder
    size_t len; uint8_t *buf = read_whole(path, &len);
    if (!buf) return JS_NULL;
    JSValue ab = JS_NewArrayBufferCopy(ctx, buf, len);
    free(buf);
    return ab;
}
static JSValue n_now(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) { return JS_NewFloat64(ctx, platform_now_ms()); }
static JSValue n_print(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *s = JS_ToCString(ctx, argv[0]);
    if (s) { platform_print(s); platform_print("\n"); JS_FreeCString(ctx, s); }
    return JS_UNDEFINED;
}
static JSValue n_inflate(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    size_t len; uint8_t *in = bytes_of(ctx, argc, argv, &len);
    if (!in) return JS_ThrowTypeError(ctx, "inflate: bytes expected");
    size_t out_len; uint8_t *out = platform_gunzip(in, len, &out_len);
    if (!out) return JS_ThrowTypeError(ctx, "inflate: not gzip data");
    JSValue ab = JS_NewArrayBufferCopy(ctx, out, out_len);
    free(out);
    return ab;
}
static JSValue n_utf8Decode(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    size_t len; uint8_t *in = bytes_of(ctx, argc, argv, &len);
    if (!in) return JS_ThrowTypeError(ctx, "utf8Decode: bytes expected");
    return JS_NewStringLen(ctx, (const char *)in, len);
}
static JSValue n_utf8Encode(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    size_t len; const char *s = JS_ToCStringLen(ctx, &len, argv[0]);
    if (!s) return JS_EXCEPTION;
    JSValue ab = JS_NewArrayBufferCopy(ctx, (const uint8_t *)s, len);
    JS_FreeCString(ctx, s);
    return ab;
}
static JSValue n_macrotask(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    if (g_task_count == g_task_cap) { g_task_cap = g_task_cap ? g_task_cap * 2 : 64; g_tasks = realloc(g_tasks, sizeof(JSValue) * (size_t)g_task_cap); }
    g_tasks[g_task_count++] = JS_DupValue(ctx, argv[0]);
    return JS_UNDEFINED;
}
static JSValue n_exit(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) { int32_t c = 0; JS_ToInt32(ctx, &c, argv[0]); g_exit = c; return JS_UNDEFINED; }
static JSValue n_memory(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    JSMemoryUsage u; JS_ComputeMemoryUsage(JS_GetRuntime(ctx), &u);
    return JS_NewFloat64(ctx, (double)u.memory_used_size);
}
static JSValue n_gc(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) { JS_RunGC(JS_GetRuntime(ctx)); return JS_UNDEFINED; }

static void rejection_tracker(JSContext *ctx, JSValueConst promise, JSValueConst reason, bool is_handled, void *opaque) {
    if (is_handled) return;
    JSValue global = JS_GetGlobalObject(ctx), hook = JS_GetPropertyStr(ctx, global, "__onUnhandledRejection");
    if (JS_IsFunction(ctx, hook)) { JSValue r = JS_Call(ctx, hook, global, 1, &reason); JS_FreeValue(ctx, r); }
    else { const char *s = JS_ToCString(ctx, reason); platform_print("unhandled rejection: "); platform_print(s ? s : "?"); platform_print("\n"); if (s) JS_FreeCString(ctx, s); }
    JS_FreeValue(ctx, hook); JS_FreeValue(ctx, global);
}

// MARK: running

typedef struct { int argc; char **argv; int result; } HostArgs;

static void host_main(void *opaque) {
    HostArgs *args = opaque;
    JSRuntime *rt = JS_NewRuntime();
    JS_SetMaxStackSize(rt, PLATFORM_STACK_BYTES - (16u << 20));
    JS_UpdateStackTop(rt);
    JSContext *ctx = JS_NewContext(rt);
    JS_SetModuleLoaderFunc(rt, module_normalize, module_loader, NULL);
    JS_SetHostPromiseRejectionTracker(rt, rejection_tracker, NULL);

    JSValue global = JS_GetGlobalObject(ctx), native = JS_NewObject(ctx);
    static const struct { const char *name; JSCFunction *fn; int n; } fns[] = {
        { "readFile", n_readFile, 1 }, { "now", n_now, 0 }, { "print", n_print, 1 }, { "inflate", n_inflate, 1 }, { "utf8Decode", n_utf8Decode, 3 },
        { "utf8Encode", n_utf8Encode, 1 }, { "macrotask", n_macrotask, 1 }, { "exit", n_exit, 1 }, { "memory", n_memory, 0 }, { "gc", n_gc, 0 },
    };
    for (size_t i = 0; i < sizeof fns / sizeof fns[0]; i++) JS_SetPropertyStr(ctx, native, fns[i].name, JS_NewCFunction(ctx, fns[i].fn, fns[i].name, fns[i].n));
    JSValue list = JS_NewArray(ctx);
    for (int i = 3; i < args->argc; i++) JS_SetPropertyUint32(ctx, list, (uint32_t)(i - 3), JS_NewString(ctx, args->argv[i]));
    JS_SetPropertyStr(ctx, native, "args", list);
    JS_SetPropertyStr(ctx, native, "root", JS_NewString(ctx, g_root));
    JS_SetPropertyStr(ctx, native, "engine", JS_NewString(ctx, JS_GetVersion()));
    platform_bind(ctx, native);                    // the platform's own: graphics, audio, input (nothing, in the headless build)
    JS_SetPropertyStr(ctx, global, "__native", native);
    JS_FreeValue(ctx, global);

    // the entry module, by its absolute path
    char entry[8192];
    if (args->argv[2][0] == '/' || (args->argv[2][0] && args->argv[2][1] == ':')) snprintf(entry, sizeof entry, "%s", args->argv[2]);
    else { char cwd[4096]; platform_cwd(cwd, sizeof cwd); snprintf(entry, sizeof entry, "%s/%s", cwd, args->argv[2]); }
    squash(entry);
    size_t len; uint8_t *src = read_whole(entry, &len);
    if (!src) { fprintf(stderr, "host: no entry module at %s\n", entry); args->result = 2; return; }
    JSValue fn = JS_Eval(ctx, (const char *)src, len, entry, JS_EVAL_TYPE_MODULE | JS_EVAL_FLAG_COMPILE_ONLY);
    free(src);
    if (JS_IsException(fn)) { dump_error(ctx, "entry"); args->result = 1; return; }
    JSValue meta = JS_GetImportMeta(ctx, JS_VALUE_GET_PTR(fn));
    JS_DefinePropertyValueStr(ctx, meta, "url", JS_NewString(ctx, entry), JS_PROP_C_W_E);
    JS_FreeValue(ctx, meta);
    JSValue r = JS_EvalFunction(ctx, fn);
    if (JS_IsException(r)) { dump_error(ctx, "entry"); args->result = 1; return; }
    JS_FreeValue(ctx, r);

    // jobs (promises) until none are left, then one task; over when both run dry or the script asks to leave
    while (g_exit < 0) {
        JSContext *c; int err;
        while ((err = JS_ExecutePendingJob(rt, &c)) > 0) { if (g_exit >= 0) break; }
        if (err < 0) dump_error(c, "job");
        if (g_exit >= 0 || !g_task_count) break;
        JSValue task = g_tasks[0];
        memmove(g_tasks, g_tasks + 1, sizeof(JSValue) * (size_t)--g_task_count);
        JSValue tr = JS_Call(ctx, task, JS_UNDEFINED, 0, NULL);
        if (JS_IsException(tr)) dump_error(ctx, "task");
        JS_FreeValue(ctx, tr); JS_FreeValue(ctx, task);
    }
    args->result = g_exit < 0 ? 0 : g_exit;
    // (the runtime is left for the process to reclaim: freeing a city's worth of objects one by one only takes time)
}

int host_run(int argc, char **argv) {
    if (argc < 3) { fprintf(stderr, "usage: %s <the game's Web folder> <entry module> [args...]\n", argv[0]); return 2; }
    if (!platform_realpath(argv[1], g_root, sizeof g_root)) { fprintf(stderr, "host: no folder at %s\n", argv[1]); return 2; }
    for (int i = 3; i < argc; i++) if (!strcmp(argv[i], "--tier") && i + 1 < argc && strcmp(argv[i + 1], "xbox")) g_device = "{}";
    HostArgs args = { argc, argv, 0 };
    platform_run_on_big_stack(host_main, &args);       // three.js's shader node builder recurses deeply
    return args.result;
}

#ifndef HOST_NO_MAIN      // the GDK build starts at wWinMain (win/main_gdk.cpp) and calls host_run itself
int main(int argc, char **argv) { return host_run(argc, argv); }
#endif
