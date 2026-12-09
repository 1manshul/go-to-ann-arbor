// The GDK title's start: the Gaming Runtime brought up, then the portable host (core/host.c) run on the game's folder
// beside the program with its play loop (../play.js). The same file for Gaming.Desktop.x64 on a PC and, with GDKX, for
// Gaming.Xbox.Scarlett.x64; what differs on the console is listed in ../README.md.
// NOT YET COMPILED: written on a Mac with no Windows toolchain to hand.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <XGameRuntime.h>
#include <XGame.h>
#include <string>

extern "C" int host_run(int argc, char **argv);

static char scid[64] = "00000000-0000-0000-0000-000000000000";     // replaced by the title's, from Partner Center
const char *save_scid() { return scid; }

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
    HRESULT hr = XGameRuntimeInitialize();
    if (FAILED(hr)) OutputDebugStringA("XGameRuntimeInitialize failed: running without the Gaming Runtime (no saved games, no user)\n");
    else {
        // the title's service configuration, when MicrosoftGame.config carries one
        size_t used = 0; char id[64];
        if (SUCCEEDED(XGameGetXboxTitleId(nullptr))) { /* a configured title */ }
        (void)used; (void)id;
    }
    // the game's files are packaged beside the program: <program's folder>/Web, and the host's scripts in /host
    char exe[MAX_PATH]; GetModuleFileNameA(nullptr, exe, MAX_PATH);
    std::string dir(exe); dir.erase(dir.find_last_of("\\/"));
    std::string web = dir + "\\Web", entry = dir + "\\host\\play.js";
    char *argv[] = { exe, &web[0], &entry[0], nullptr };
    int result = host_run(3, argv);
    if (SUCCEEDED(hr)) XGameRuntimeUninitialize();
    return result;
}
