// Controllers through GameInput (the GDK's input API, the same on Windows and Xbox): __native.gamepads() answers in the
// shape of the web's Gamepad (the standard mapping: 17 buttons, 4 axes), which the shim hands to navigator.getGamepads,
// and __native.rumble(index, low, high, leftTrigger, rightTrigger) drives the motors, the triggers' included.
// NOT YET COMPILED: written on a Mac with no Windows toolchain to hand.
#include <GameInput.h>
extern "C" {
#include "quickjs.h"
}
#if defined(GAMEINPUT_API_VERSION) && GAMEINPUT_API_VERSION >= 1
using namespace GameInput::v1;          // the GDK's newer headers put the API in a versioned namespace
#endif

static IGameInput *input;
static IGameInputDevice *devices[4];

static JSValue button(JSContext *ctx, bool pressed, float value) {
    JSValue b = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, b, "pressed", JS_NewBool(ctx, pressed)); JS_SetPropertyStr(ctx, b, "touched", JS_NewBool(ctx, pressed));
    JS_SetPropertyStr(ctx, b, "value", JS_NewFloat64(ctx, value));
    return b;
}
static JSValue gamepads(JSContext *ctx, JSValueConst, int, JSValueConst *) {
    JSValue list = JS_NewArray(ctx);
    if (!input && FAILED(GameInputCreate(&input))) return list;
    IGameInputReading *reading = nullptr; uint32_t index = 0;
    // each connected gamepad's latest reading, one per device, in the order they are found
    IGameInputDevice *seen[4] = {}; uint32_t count = 0;
    HRESULT hr = input->GetCurrentReading(GameInputKindGamepad, nullptr, &reading);
    while (SUCCEEDED(hr) && reading && count < 4) {
        IGameInputDevice *device = nullptr; reading->GetDevice(&device);
        bool known = false; for (uint32_t i = 0; i < count; i++) known = known || seen[i] == device;
        GameInputGamepadState s;
        if (!known && reading->GetGamepadState(&s)) {
            seen[count] = devices[count] = device; index = count++;
            JSValue pad = JS_NewObject(ctx), buttons = JS_NewArray(ctx), axes = JS_NewArray(ctx);
            const GameInputGamepadButtons order[] = { GameInputGamepadA, GameInputGamepadB, GameInputGamepadX, GameInputGamepadY, GameInputGamepadLeftShoulder, GameInputGamepadRightShoulder };
            uint32_t n = 0;
            for (auto b : order) JS_SetPropertyUint32(ctx, buttons, n++, button(ctx, (s.buttons & b) != 0, (s.buttons & b) ? 1.f : 0.f));
            JS_SetPropertyUint32(ctx, buttons, n++, button(ctx, s.leftTrigger > 0.1f, s.leftTrigger));
            JS_SetPropertyUint32(ctx, buttons, n++, button(ctx, s.rightTrigger > 0.1f, s.rightTrigger));
            const GameInputGamepadButtons rest[] = { GameInputGamepadView, GameInputGamepadMenu, GameInputGamepadLeftThumbstick, GameInputGamepadRightThumbstick,
                GameInputGamepadDPadUp, GameInputGamepadDPadDown, GameInputGamepadDPadLeft, GameInputGamepadDPadRight };
            for (auto b : rest) JS_SetPropertyUint32(ctx, buttons, n++, button(ctx, (s.buttons & b) != 0, (s.buttons & b) ? 1.f : 0.f));
            JS_SetPropertyUint32(ctx, buttons, n++, button(ctx, false, 0));        // the Xbox button is the system's
            const float a[4] = { s.leftThumbstickX, -s.leftThumbstickY, s.rightThumbstickX, -s.rightThumbstickY };   // the web's sticks point down for +y
            for (uint32_t i = 0; i < 4; i++) JS_SetPropertyUint32(ctx, axes, i, JS_NewFloat64(ctx, a[i]));
            JS_SetPropertyStr(ctx, pad, "id", JS_NewString(ctx, "Xbox Wireless Controller (STANDARD GAMEPAD)"));
            JS_SetPropertyStr(ctx, pad, "index", JS_NewUint32(ctx, index)); JS_SetPropertyStr(ctx, pad, "connected", JS_TRUE);
            JS_SetPropertyStr(ctx, pad, "mapping", JS_NewString(ctx, "standard")); JS_SetPropertyStr(ctx, pad, "timestamp", JS_NewFloat64(ctx, (double)reading->GetTimestamp() / 1000.0));
            JS_SetPropertyStr(ctx, pad, "buttons", buttons); JS_SetPropertyStr(ctx, pad, "axes", axes);
            JS_SetPropertyUint32(ctx, list, index, pad);
        }
        IGameInputReading *next = nullptr;
        hr = input->GetNextReading(reading, GameInputKindGamepad, nullptr, &next);
        reading->Release(); reading = next;
        if (known) break;
    }
    if (reading) reading->Release();
    return list;
}
static JSValue rumble(JSContext *ctx, JSValueConst, int argc, JSValueConst *argv) {
    uint32_t index = 0; double v[4] = { 0, 0, 0, 0 };
    JS_ToUint32(ctx, &index, argv[0]);
    for (int i = 1; i < argc && i < 5; i++) JS_ToFloat64(ctx, &v[i - 1], argv[i]);
    if (index < 4 && devices[index]) { GameInputRumbleParams p = { (float)v[0], (float)v[1], (float)v[2], (float)v[3] }; devices[index]->SetRumbleState(&p); }
    return JS_UNDEFINED;
}
extern "C" void input_bind(JSContext *ctx, JSValue native) {
    JS_SetPropertyStr(ctx, native, "gamepads", JS_NewCFunction(ctx, gamepads, "gamepads", 0));
    JS_SetPropertyStr(ctx, native, "rumble", JS_NewCFunction(ctx, rumble, "rumble", 5));
}
