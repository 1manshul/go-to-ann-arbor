// The host's platform layer for a Mac or Linux: development only. zlib for gzip, pthreads for the big stack.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <limits.h>
#include <pthread.h>
#include <zlib.h>
#include "platform.h"

double platform_now_ms(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (double)t.tv_sec * 1000.0 + (double)t.tv_nsec / 1e6; }
void platform_print(const char *text) { fputs(text, stderr); }
int platform_realpath(const char *path, char *out, size_t size) { char buf[PATH_MAX]; if (!realpath(path, buf)) return 0; snprintf(out, size, "%s", buf); return 1; }
void platform_cwd(char *out, size_t size) { if (!getcwd(out, size)) out[0] = 0; }

typedef struct { void (*fn)(void *); void *opaque; } Start;
static void *start(void *p) { Start *s = p; s->fn(s->opaque); return NULL; }
void platform_run_on_big_stack(void (*fn)(void *), void *opaque) {
    pthread_attr_t attr; pthread_t thread; Start s = { fn, opaque };
    pthread_attr_init(&attr); pthread_attr_setstacksize(&attr, PLATFORM_STACK_BYTES);
    if (pthread_create(&thread, &attr, start, &s)) { fn(opaque); return; }
    pthread_join(thread, NULL);
}

uint8_t *platform_gunzip(const uint8_t *in, size_t len, size_t *out_len) {
    z_stream z; memset(&z, 0, sizeof z);
    if (inflateInit2(&z, 16 + MAX_WBITS) != Z_OK) return NULL;
    size_t cap = len * 4 + 65536; uint8_t *out = malloc(cap);
    z.next_in = (Bytef *)in; z.avail_in = (uInt)len;
    for (;;) {
        z.next_out = out + z.total_out; z.avail_out = (uInt)(cap - z.total_out);
        int r = inflate(&z, Z_NO_FLUSH);
        if (r == Z_STREAM_END) break;
        if (r != Z_OK) { inflateEnd(&z); free(out); return NULL; }
        if (!z.avail_out) { cap *= 2; out = realloc(out, cap); }
    }
    *out_len = z.total_out; inflateEnd(&z);
    return out;
}
