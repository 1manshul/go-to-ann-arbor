// No graphics, audio or input: the headless build, for timing the game's JavaScript and for tests.
#include "platform.h"
void platform_bind(JSContext *ctx, JSValue native) { (void)ctx; (void)native; }
