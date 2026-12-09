// The game's saved data (localStorage's keys: settings, where the player left off) in XGameSave, the GDK's saved
// games, the same on Windows and Xbox and roamed between them by the service: one container, one blob per key.
// __native.saveLoad() -> { key: text } read once at start; __native.saveStore(key, text | null) written as it changes.
// XGameSave needs a signed-in user and the title's SCID from Partner Center; without them (a bare PC run, no sandbox)
// it falls back to a JSON file beside the program. NOT YET COMPILED: written on a Mac with no Windows toolchain to hand.
#include <XGameRuntime.h>
#include <XGameSave.h>
#include <XUser.h>
#include <string>
#include <map>
#include <fstream>
#include <sstream>
extern "C" {
#include "quickjs.h"
}

static XGameSaveProviderHandle provider; static std::map<std::string, std::string> values; static bool loaded;
static const char *CONTAINER = "settings";
const char *save_scid();        // win/main_gdk.cpp: the service configuration id, from MicrosoftGame.config

static bool open_provider() {
    if (provider) return true;
    XAsyncBlock async = {}; XUserHandle user = nullptr;
    if (FAILED(XUserAddAsync(XUserAddOptions::AddDefaultUserSilently, &async)) || FAILED(XAsyncGetStatus(&async, true)) || FAILED(XUserAddResult(&async, &user))) return false;
    return SUCCEEDED(XGameSaveInitializeProvider(user, save_scid(), false, &provider));
}
static void read_all() {
    if (loaded) return; loaded = true;
    if (open_provider()) {
        XGameSaveContainerHandle container;
        if (SUCCEEDED(XGameSaveCreateContainer(provider, CONTAINER, &container))) {
            XGameSaveEnumerateBlobInfo(container, nullptr, [](const XGameSaveBlobInfo *info, void *) { values[info->name] = std::string(info->size, '\0'); return true; });
            for (auto &entry : values) {
                const char *name = entry.first.c_str(); uint32_t count = 1;
                size_t size = sizeof(XGameSaveBlob) + entry.first.size() + 1 + entry.second.size();
                std::string buffer(size, '\0');
                if (SUCCEEDED(XGameSaveReadBlobData(container, nullptr, &count, &name, size, reinterpret_cast<XGameSaveBlob *>(&buffer[0])))) {
                    auto *blob = reinterpret_cast<XGameSaveBlob *>(&buffer[0]);
                    entry.second.assign(reinterpret_cast<const char *>(blob->data), blob->info.size);
                }
            }
            XGameSaveCloseContainer(container);
            return;
        }
    }
    std::ifstream f("save.tsv"); std::string line;      // no saved games here: a file beside the program, key<TAB>escaped text
    while (std::getline(f, line)) { auto t = line.find('\t'); if (t != std::string::npos) values[line.substr(0, t)] = line.substr(t + 1); }
}
static JSValue save_load(JSContext *ctx, JSValueConst, int, JSValueConst *) {
    read_all();
    JSValue o = JS_NewObject(ctx);
    for (auto &entry : values) JS_SetPropertyStr(ctx, o, entry.first.c_str(), JS_NewStringLen(ctx, entry.second.data(), entry.second.size()));
    return o;
}
static JSValue save_store(JSContext *ctx, JSValueConst, int, JSValueConst *argv) {
    read_all();
    const char *key = JS_ToCString(ctx, argv[0]); if (!key) return JS_EXCEPTION;
    bool remove = JS_IsNull(argv[1]) || JS_IsUndefined(argv[1]);
    size_t len = 0; const char *text = remove ? nullptr : JS_ToCStringLen(ctx, &len, argv[1]);
    if (remove) values.erase(key); else values[key].assign(text, len);
    bool ok = false;
    if (provider) {
        XGameSaveContainerHandle container; XGameSaveUpdateHandle update;
        if (SUCCEEDED(XGameSaveCreateContainer(provider, CONTAINER, &container))) {
            if (SUCCEEDED(XGameSaveCreateUpdate(container, CONTAINER, &update))) {
                if (remove) XGameSaveSubmitBlobDelete(update, key); else XGameSaveSubmitBlobWrite(update, key, reinterpret_cast<const uint8_t *>(text), len);
                ok = SUCCEEDED(XGameSaveSubmitUpdate(update)); XGameSaveCloseUpdate(update);
            }
            XGameSaveCloseContainer(container);
        }
    } else {
        std::ofstream f("save.tsv", std::ios::trunc);
        for (auto &entry : values) { std::string v = entry.second; for (auto &c : v) if (c == '\n' || c == '\t') c = ' '; f << entry.first << '\t' << v << '\n'; }
        ok = f.good();
    }
    JS_FreeCString(ctx, key); if (text) JS_FreeCString(ctx, text);
    return JS_NewBool(ctx, ok);
}
extern "C" void save_bind(JSContext *ctx, JSValue native) {
    JS_SetPropertyStr(ctx, native, "saveLoad", JS_NewCFunction(ctx, save_load, "saveLoad", 0));
    JS_SetPropertyStr(ctx, native, "saveStore", JS_NewCFunction(ctx, save_store, "saveStore", 2));
}
