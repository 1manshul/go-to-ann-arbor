// What the portable host (host.c) needs of the machine it runs on. One .c file per platform implements it:
// platform_posix.c (a Mac or Linux, for development), platform_win32.c (Windows and, under the GDK, an Xbox).
#pragma once
#include <stddef.h>
#include <stdint.h>
#ifndef HOST_NO_QUICKJS      // the Hermes host (../hermes) binds its own engine and takes only the rest
#include "quickjs.h"
#endif
#ifdef __cplusplus
extern "C" {
#endif

#define PLATFORM_STACK_BYTES (256u << 20)

double platform_now_ms(void);                                     // a steady clock
void platform_print(const char *text);                            // the log
int platform_realpath(const char *path, char *out, size_t size);  // 1 when the path exists
void platform_cwd(char *out, size_t size);
void platform_run_on_big_stack(void (*fn)(void *), void *opaque); // run fn on a thread with PLATFORM_STACK_BYTES of stack, and wait
uint8_t *platform_gunzip(const uint8_t *in, size_t len, size_t *out_len);  // malloc'd, or NULL
#ifndef HOST_NO_QUICKJS
void platform_bind(JSContext *ctx, JSValue native);               // add graphics, audio and input to __native (or nothing)
#endif
#ifdef __cplusplus
}
#endif
