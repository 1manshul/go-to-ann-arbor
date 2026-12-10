// The Mac's OpenGL 4.1 core, with no window: development only. It stands where Mesa's GLon12 stands on Windows and the
// Xbox, so the WebGL 2 binding can be proven here. Also __native.writePNG, to look at a frame.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>
#include <OpenGL/OpenGL.h>
#include "gl_api.h"
#include "platform.h"

void webgl2_bind(JSContext *ctx, JSValue native);
static CGLContextObj context;

int gl_platform_create(int width, int height) {
    (void)width; (void)height;
    if (context) return 1;
    CGLPixelFormatAttribute attrs[] = { kCGLPFAOpenGLProfile, (CGLPixelFormatAttribute)kCGLOGLPVersion_GL4_Core, kCGLPFAAccelerated, kCGLPFAColorSize, (CGLPixelFormatAttribute)24, (CGLPixelFormatAttribute)0 };
    CGLPixelFormatObj format; GLint n;
    if (CGLChoosePixelFormat(attrs, &format, &n) != kCGLNoError || !format) return 0;
    CGLError e = CGLCreateContext(format, NULL, &context);
    CGLDestroyPixelFormat(format);
    if (e != kCGLNoError) return 0;
    CGLSetCurrentContext(context);
    return 1;
}
void gl_platform_present(void) { glFlush(); }

static void put32(uint8_t *p, uint32_t v) { p[0] = (uint8_t)(v >> 24); p[1] = (uint8_t)(v >> 16); p[2] = (uint8_t)(v >> 8); p[3] = (uint8_t)v; }
static void chunk(FILE *f, const char *type, const uint8_t *data, uint32_t len) {
    uint8_t head[8]; put32(head, len); memcpy(head + 4, type, 4); fwrite(head, 1, 8, f);
    if (len) fwrite(data, 1, len, f);
    uint32_t crc = (uint32_t)crc32(crc32(0, (const Bytef *)type, 4), data, len); uint8_t tail[4]; put32(tail, crc); fwrite(tail, 1, 4, f);
}
// writePNG(path, rgba ArrayBuffer, width, height)
static JSValue write_png(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    const char *path = JS_ToCString(ctx, argv[0]); size_t size; uint8_t *px = JS_GetArrayBuffer(ctx, &size, argv[1]);
    int32_t w, h; JS_ToInt32(ctx, &w, argv[2]); JS_ToInt32(ctx, &h, argv[3]);
    if (!path || !px || (size_t)w * (size_t)h * 4 > size) { if (path) JS_FreeCString(ctx, path); return JS_FALSE; }
    size_t row = (size_t)w * 3 + 1; uint8_t *raw = (uint8_t *)malloc(row * (size_t)h);
    for (int y = 0; y < h; y++) { raw[(size_t)y * row] = 0; for (int x = 0; x < w; x++) memcpy(raw + (size_t)y * row + 1 + (size_t)x * 3, px + ((size_t)y * (size_t)w + (size_t)x) * 4, 3); }
    uLongf zlen = compressBound((uLong)(row * (size_t)h)); uint8_t *z = (uint8_t *)malloc(zlen);
    compress2(z, &zlen, raw, (uLong)(row * (size_t)h), 6);
    FILE *f = fopen(path, "wb"); JS_FreeCString(ctx, path);
    if (!f) { free(raw); free(z); return JS_FALSE; }
    fwrite("\x89PNG\r\n\x1a\n", 1, 8, f);
    uint8_t ihdr[13]; put32(ihdr, (uint32_t)w); put32(ihdr + 4, (uint32_t)h); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = ihdr[11] = ihdr[12] = 0;
    chunk(f, "IHDR", ihdr, 13); chunk(f, "IDAT", z, (uint32_t)zlen); chunk(f, "IEND", NULL, 0);
    fclose(f); free(raw); free(z);
    return JS_TRUE;
}
void platform_bind(JSContext *ctx, JSValue native) {
    webgl2_bind(ctx, native);
    JS_SetPropertyStr(ctx, native, "writePNG", JS_NewCFunction(ctx, write_png, "writePNG", 4));
}
