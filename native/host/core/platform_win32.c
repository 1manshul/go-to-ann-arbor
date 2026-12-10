// The host's platform layer for Windows, and under the GDK for an Xbox: the clock, the log, the big-stack thread,
// gzip, and a window with Mesa's GLon12 (OpenGL on Direct3D 12) for the WebGL 2 binding. Everything here is Win32
// that the GDK's console partition also has, except the window (see ../README.md, "What only GDKX can answer").
// NOT YET COMPILED: written on a Mac with no Windows toolchain to hand.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "miniz.h"                 // gzip without a system zlib (MIT, github.com/richgel999/miniz; fetched by CMake)
#define GL_WIN32_NO_RENAME
#include "gl_win32.h"
#include "platform.h"

#define GL_DEFINE(ret, name, params) ret (APIENTRY *aa_##name) params;
GL_FUNCTIONS(GL_DEFINE)
#undef GL_DEFINE

void webgl2_bind(JSContext *ctx, JSValue native);
void input_bind(JSContext *ctx, JSValue native);          // win/input_gameinput.cpp
void audio_bind(JSContext *ctx, JSValue native);          // win/audio_xaudio2.cpp
void save_bind(JSContext *ctx, JSValue native);           // win/save_xgamesave.cpp

double platform_now_ms(void) {
    static LARGE_INTEGER freq, start;
    LARGE_INTEGER now; QueryPerformanceCounter(&now);
    if (!freq.QuadPart) { QueryPerformanceFrequency(&freq); start = now; }
    return (double)(now.QuadPart - start.QuadPart) * 1000.0 / (double)freq.QuadPart;
}
void platform_print(const char *text) { OutputDebugStringA(text); fputs(text, stderr); }
int platform_realpath(const char *path, char *out, size_t size) {
    char buf[MAX_PATH * 4];
    if (!GetFullPathNameA(path, sizeof buf, buf, NULL) || GetFileAttributesA(buf) == INVALID_FILE_ATTRIBUTES) return 0;
    for (char *p = buf; *p; p++) if (*p == '\\') *p = '/';           // the host's paths use forward slashes throughout
    snprintf(out, size, "%s", buf);
    return 1;
}
void platform_cwd(char *out, size_t size) { GetCurrentDirectoryA((DWORD)size, out); for (char *p = out; *p; p++) if (*p == '\\') *p = '/'; }

typedef struct { void (*fn)(void *); void *opaque; } Start;
static DWORD WINAPI start(LPVOID p) { Start *s = p; s->fn(s->opaque); return 0; }
void platform_run_on_big_stack(void (*fn)(void *), void *opaque) {
    Start s = { fn, opaque };
    HANDLE thread = CreateThread(NULL, PLATFORM_STACK_BYTES, start, &s, STACK_SIZE_PARAM_IS_A_RESERVATION, NULL);
    if (!thread) { fn(opaque); return; }
    WaitForSingleObject(thread, INFINITE); CloseHandle(thread);
}

uint8_t *platform_gunzip(const uint8_t *in, size_t len, size_t *out_len) {
    // the gzip header (10 bytes and its optional fields) and the 8-byte trailer around a raw deflate stream
    if (len < 18 || in[0] != 0x1f || in[1] != 0x8b) return NULL;
    size_t at = 10; uint8_t flags = in[3];
    if (flags & 4) { if (at + 2 > len) return NULL; at += 2 + (in[at] | in[at + 1] << 8); }
    if (flags & 8) { while (at < len && in[at]) at++; at++; }
    if (flags & 16) { while (at < len && in[at]) at++; at++; }
    if (flags & 2) at += 2;
    if (at + 8 > len) return NULL;
    return tinfl_decompress_mem_to_heap(in + at, len - at - 8, out_len, 0);
}

// MARK: the window and its OpenGL

static HWND window; static HDC dc; static HGLRC rc;
static LRESULT CALLBACK wndproc(HWND h, UINT m, WPARAM w, LPARAM l) { if (m == WM_CLOSE) { PostQuitMessage(0); return 0; } return DefWindowProcW(h, m, w, l); }

int gl_platform_create(int width, int height) {
    if (rc) return 1;
    WNDCLASSW wc = { 0 }; wc.lpfnWndProc = wndproc; wc.hInstance = GetModuleHandleW(NULL); wc.lpszClassName = L"GoToAnnArbor"; wc.style = CS_OWNDC;
    RegisterClassW(&wc);
    RECT r = { 0, 0, width, height }; AdjustWindowRect(&r, WS_OVERLAPPEDWINDOW, FALSE);
    window = CreateWindowW(wc.lpszClassName, L"Go To Ann Arbor", WS_OVERLAPPEDWINDOW | WS_VISIBLE, CW_USEDEFAULT, CW_USEDEFAULT, r.right - r.left, r.bottom - r.top, NULL, NULL, wc.hInstance, NULL);
    if (!window) return 0;
    dc = GetDC(window);
    PIXELFORMATDESCRIPTOR pfd = { sizeof pfd, 1, PFD_DRAW_TO_WINDOW | PFD_SUPPORT_OPENGL | PFD_DOUBLEBUFFER, PFD_TYPE_RGBA, 32 };
    pfd.cDepthBits = 24; pfd.cStencilBits = 8;
    if (!SetPixelFormat(dc, ChoosePixelFormat(dc, &pfd), &pfd)) return 0;
    HGLRC first = wglCreateContext(dc);                 // any context, to reach wglCreateContextAttribsARB
    if (!first || !wglMakeCurrent(dc, first)) return 0;
    typedef HGLRC (WINAPI *CreateAttribs)(HDC, HGLRC, const int *);
    CreateAttribs create = (CreateAttribs)(void *)wglGetProcAddress("wglCreateContextAttribsARB");
    // OpenGL ES 3.0 where Mesa offers it (shaders then need no new header), else a 4.x core context (define GL_API_DESKTOP_CORE)
    const int es3[] = { 0x2091 /* MAJOR */, 3, 0x2092 /* MINOR */, 0, 0x9126 /* PROFILE_MASK */, 0x0004 /* ES2_PROFILE_BIT_EXT */, 0 };
    rc = create ? create(dc, NULL, es3) : NULL;
    if (!rc) return 0;
    wglMakeCurrent(dc, rc); wglDeleteContext(first);
#define GL_LOAD(ret, name, params) aa_##name = (ret (APIENTRY *) params)(void *)wglGetProcAddress(#name); if (!aa_##name) { platform_print("OpenGL: no " #name "\n"); return 0; }
    GL_FUNCTIONS(GL_LOAD)
#undef GL_LOAD
    return 1;
}
// the canvas's framebuffer (the binding's own) copied to the window's back buffer, and shown
GLuint webgl2_default_framebuffer(int *w, int *h);
void gl_platform_present(void) {
    int w, h; GLuint fbo = webgl2_default_framebuffer(&w, &h);
    aa_glBindFramebuffer(GL_READ_FRAMEBUFFER, fbo); aa_glBindFramebuffer(GL_DRAW_FRAMEBUFFER, 0);
    RECT r; GetClientRect(window, &r);
    aa_glBlitFramebuffer(0, 0, w, h, 0, 0, r.right, r.bottom, GL_COLOR_BUFFER_BIT, GL_LINEAR);
    aa_glBindFramebuffer(GL_FRAMEBUFFER, fbo);
    SwapBuffers(dc);
    MSG msg; while (PeekMessageW(&msg, NULL, 0, 0, PM_REMOVE)) { TranslateMessage(&msg); DispatchMessageW(&msg); }
}

void platform_bind(JSContext *ctx, JSValue native) {
    webgl2_bind(ctx, native);
    input_bind(ctx, native);
    audio_bind(ctx, native);
    save_bind(ctx, native);
}
