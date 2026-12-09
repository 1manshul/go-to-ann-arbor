# Go To Ann Arbor as a native Xbox title: findings

Written 2026-12-08. Every claim is marked: **[proven]** measured or run on this machine (a Mac with an M4 Max),
**[documented]** read in a named source, **[inferred]** my reasoning from those. The code is in `native/`
(`native/README.md` says how to run it); the sources behind the documented claims are in `native/research/`.

## In short

- **A native build gets the whole GPU but loses the JIT, and this game is limited by its JavaScript, not its
  drawing.** [proven] At the Xbox tier the game costs about 5 ms of JavaScript a frame with a JIT, 20 ms in V8's
  interpreter and 36 ms in QuickJS on an M4 Max. [inferred] On the console's Zen 2 cores that is roughly 55 ms and
  95 ms: 18 and 10 frames a second, at the settings the UWP build already runs.
- **So an interpreter alone does not ship it. The numbers point to ahead-of-time compilation plus taking three.js's
  per-frame work out of JavaScript**, and a realistic first target of 30 frames a second at about the Xbox tier's
  draw count, not 60 at full quality.
- **The graphics path is the easy part.** Mesa's GLon12 (MIT) gives OpenGL ES 3 on Direct3D 12 and has upstream Xbox
  GDK support and a shipped Xbox title, so the game keeps three.js's WebGL 2 backend and nobody writes a Direct3D
  renderer. [documented]
- **Proven here:** the game's unchanged code boots with no browser, on QuickJS, in a small C host, and draws through
  real OpenGL via a WebGL 2 binding: a correct 1920×1080 frame of Main Street, at 49 ms a frame (section 3).
- **Blocked:** the Windows `Gaming.Desktop.x64` build was written but never compiled. This Mac has 29.6 GB free and a
  Windows VM with the build tools and GDK needs 30 to 40 GB. Everything about the console itself needs GDKX, which
  is under NDA.

## 1. Measurements

All at 1920×1080 on an M4 Max, the game's own code unchanged. Raw results: `native/measure/results/`.

### Chrome, with and without V8's JIT [proven]

Headless Chrome on Metal, vsync off, mean milliseconds a frame. "Game JS" is the game's own profiler: its logic plus
its render call's JavaScript.

| Tier | Engine | Idle | Driving | Flying | Game JS driving (logic / render) | Load |
|---|---|---|---|---|---|---|
| Xbox | JIT | 5.75 | 6.00 | 4.48 | 1.4 / 3.9 | 23 s |
| Xbox | `--jitless` | 18.9 | 21.2 | 17.0 | 7.3 / 12.5 | 114 s |
| Full | JIT | 17.0 | 20.8 | 14.5 | 2.5 / 17.7 | 19 s |
| Full | `--jitless` | 83.5 | 117.5 | 76.2 | 32 / 75 | 157 s |

Without the JIT the game is 3.5 to 3.8 times slower at the Xbox tier (373 draws a frame) and 5.6 times slower at
full quality (about 1,780 draws). About 60% of the interpreted frame is three.js's own render call (sorting, uniform
buffers, bind groups, state), not the game's logic. Heap: 695 MB at the Xbox tier, 1.5 GB at full (2.5 GB jitless).

### The JavaScript alone, no browser and no GPU [proven]

The same code under the browser shim with a WebGL 2 context that draws nothing, Xbox tier, median milliseconds a frame:

| Engine | Driving | Flying | Load | Against JIT |
|---|---|---|---|---|
| V8 with JIT (node) | 3.29 | 1.57 | 17.5 s | 1× |
| V8 `--jitless` (node) | 24.6 | 15.6 | 130 s | 7.5× |
| QuickJS-ng 0.18 | 35.6 | 19.35 | 163 s | 10.8× |

QuickJS is 1.4 times slower than V8's interpreter here, which agrees with the one public figure for a game (MP2's
QuickJS-derived interpreter, 1.21× V8's) [documented, mp2.dk/techblog/chowjs]. QuickJS's heap reached 2.8 GB during
loading. The stand-in context is a JavaScript Proxy, which costs interpreters a little extra, so these are slightly
pessimistic; the Chrome jitless figures above are the cleaner comparison and tell the same story.

### What that means on the console [inferred]

A Series X core (Zen 2 at 3.6 to 3.8 GHz) is about 2.5 to 3 times slower than an M4 Max core on single-threaded
JavaScript. That ratio is from general benchmarks, not measured with this game. Applying it:

| Xbox tier, driving | M4 Max (measured) | Series X (estimated) |
|---|---|---|
| JIT | 5 ms | 14 ms |
| V8 interpreter | 20 ms | 55 ms |
| QuickJS | 36 ms | 95 ms |
| Ahead-of-time at 3× over QuickJS | 12 ms | 32 ms |

The last row uses the only published figure for a compiler of this kind on a real game: ChowJS, 3.9× over its own
interpreter and 3.2× over V8's [documented]. Static Hermes publishes no figure for untyped code [documented]; talk
of 1.5 to 3× is from memory and unverified.

**Which approach the numbers point to:** not an interpreter (10 to 18 frames a second), and not ahead-of-time
compilation alone either (about 30, with nothing to spare and only at the lowered tier). It takes both a compiler and
less JavaScript per frame. The game's own logic is only about a third of the frame, so the larger prize is three.js's
render loop.

One check is worth making before anything else: the game logs `[device] … fast JavaScript on/off` on the Xbox today.
If the UWP WebView already runs without a JIT, the current Xbox build is a direct measurement of the interpreted
case on real hardware. I did not touch the owner's Xbox.

## 2. Recommended architecture

Keep the game's code as it is and put a "page" under it, as the prototype does:

```
the game (Web/js, three.js)             unchanged
browser shim (JavaScript)               DOM, fetch, timers, storage, WebGL 2's shape, Web Audio's shape
__native (C)                            files, clock, gzip, GL calls, audio, input, saves
portable core (C)                       the engine, module loading, WebGL 2 on OpenGL ES
platform layer                          Win32 + GDK on PC  |  GDKX on the console (thin, separate)
```

Efforts are for one experienced engineer and are estimates, not commitments.

| Piece | Recommendation | Reuse (licence) | New work | Effort |
|---|---|---|---|---|
| JavaScript engine | Start on QuickJS-ng to get everything working; in parallel trial Static Hermes on a bundled build, and ask MP2 what ChowJS costs. V8 `--jitless` is 1.4× faster than QuickJS but has no console port and is a large thing to maintain | QuickJS-ng (MIT); Static Hermes (MIT); ChowJS (proprietary, a porting service) | A bundle step (esbuild, MIT) that turns the modules and top-level awaits into one script, since Hermes has no module loader; binding `__native` to the second engine | Hermes trial 2 to 3 weeks; a year-scale risk if it must be made to work on the console by us |
| Less JavaScript per frame | Move three.js's per-draw work behind one native call: a render list of typed arrays (program, buffers, uniform block offsets) built once per object and replayed in C; fewer, larger draws at the Xbox tier | three.js stays (MIT) | A second, inert-in-the-browser backend path or a patch to `WebGLBackend`; the game's own static batching | 4 to 8 weeks, and it is what decides the frame rate |
| Graphics | Keep `forceWebGL`; bind WebGL 2 to OpenGL ES 3 (done, `webgl2_gl.c`); run it on Mesa GLon12 over Direct3D 12 | Mesa GLon12 (MIT), which compiles GLSL to DXIL itself | Building Mesa for `Gaming.Xbox.Scarlett.x64` (needs GDKX); `EXT_clip_control` for the reversed depth buffer; a shader cache so the 270 programs don't compile at every start | 2 to 4 weeks on PC, console unknown |
| | *Not recommended:* Dawn (BSD-3) says "Xbox: Not supported" and compiles HLSL at run time; ANGLE has no Direct3D 12 backend; a hand-written Direct3D renderer under three.js is months | | | |
| Canvas 2D and text | A software rasteriser painting into the bytes that are already uploaded as textures (the game paints signs, labels and the map this way) | canvas_ity (ISC) is closest to the API; Skia (BSD-3) if it falls short; stb_truetype (MIT) or FreeType (FTL) + HarfBuzz (MIT); Liberation Sans or Arimo (OFL) in place of Arial/Helvetica | The binding, `measureText`, gradients, image draws | 2 to 3 weeks |
| Images | Decode at load in C | stb_image (MIT/public domain) | The `Image`/`createImageBitmap` shim | 2 days |
| Web Audio | The Web Audio graph in native code, its output pulled by an XAudio2 source voice | LabSound (BSD-2): oscillator, biquad, convolver, delay, compressor, gain, panner, wave shaper, analyser; no AudioWorklet | A JavaScript `AudioContext` shim over it with `AudioParam` scheduling; a null/XAudio2 device (LabSound ships miniaudio); the streamed radio needs a decoder or is dropped | 3 to 4 weeks |
| HUD (DOM and CSS) | Don't embed a browser engine. Keep the shim's DOM, and lay out and paint the HUD with a small renderer into one texture drawn over the frame | RmlUi (MIT): flexbox, transitions, its own DOM, no grid and no `backdrop-filter`; or Yoga (MIT) for layout + the Canvas 2D rasteriser above | The game's CSS uses 35 flex rules, 3 grid, 8 `backdrop-filter`, 28 transitions, 157 custom properties, 4 `:has()`: the three grids and the blurs need rewriting or approximating; bridging the shim's DOM to the renderer | 4 to 6 weeks; the least certain piece after the engine |
| | *Alternative:* Coherent Gameface or Ultralight run real HTML/CSS on consoles but are commercial and priced by quote | | | |
| Module loading | Development: the host's loader following the page's import map (done). Shipping: one bundled script | esbuild (MIT) | The bundle step; QuickJS 0.18 also fails to finish this module graph imported whole, so the prototype imports leaves first | days |
| Storage | `localStorage` as one blob in XGameSave; IndexedDB's caches as files under the title's persistent local storage | GDK | Written in `save_xgamesave.cpp`, uncompiled; IndexedDB shim not written | 1 week |
| Input | GameInput gamepads into the shim's `navigator.getGamepads()`, rumble back | GDK | Written in `input_gameinput.cpp`, uncompiled | days |
| Workers | The game's terrain-drape workers become native threads each with its own engine instance, or stay on the main thread at load (as now: load is slower, play is the same) | | A `Worker` shim | 1 to 2 weeks, optional |
| Network feeds | Weather, river and radio feeds through xCurl/WinHTTP, or offline defaults (the game already falls back) | GDK | A `fetch` path for the few allowed hosts | days |
| Packaging | `MicrosoftGame.config`, `makepkg`, the game's files as loose content beside the executable | GDK | Written in `native/host/win/`, uncompiled; identity and store IDs from Partner Center | days once it builds |

**GeaStack** is not reusable for this game [documented, read in its repositories]: its compiler needs typed
TypeScript, its three.js support is 11,500 lines of patches to the classic `WebGLRenderer` with no
`WebGPURenderer` or TSL, its audio covers three node types, and no GDK target is public. Its shape (a thin GLES 3
binding over a GL-on-something layer) is the same one recommended here.

Total for a playable PC GDK build with sound and HUD: roughly 4 to 6 months for one engineer, before the console
work and before knowing whether a compiler brings the frame under 33 ms.

## 3. Prototype

What exists, in `native/` (nothing pushed):

- **[proven]** `native/measure/`: the harness behind the Chrome figures.
- **[proven]** A browser shim (about 1,500 lines of JavaScript) under which the game's unchanged `Web/js/main.js`
  loads the whole city and runs its frame loop under node and under QuickJS. Missing at run time, all of which the
  game already tolerates: network feeds, IndexedDB, Workers, image decoding, the streamed radio.
- **[proven]** `native/host/core/host.c`: QuickJS embedded in C with a module loader, files, clock, gzip and UTF-8;
  the platform is behind `platform.h` (about ten functions).
- **[proven]** `native/host/core/webgl2_gl.c`: about 150 WebGL 2 functions bound to OpenGL, enough for three.js's
  `WebGPURenderer` in WebGL mode to start, compile the game's 270 shader programs with no shader errors, and draw.
  Run on the Mac's OpenGL 4.1 core profile standing in for GLon12. A test triangle renders to a PNG correctly.
- **[proven]** **A native frame of the city.** The whole game on QuickJS, the shim and the binding, drawn by real
  OpenGL at 1920×1080 with no browser: `native/measure/results/native-frame.jpg` (Main Street from behind the car:
  buildings, traffic, trees, road paint, shadows, the sky). Load 167 s; 49 ms a frame median while driving (70 ms at
  the 95th percentile) with each frame ended by `glFinish`; no GL error over 460,000 calls and 64,000 draws; 33
  textures that come from 2D canvases or pictures uploaded as grey stand-ins. Figures in `qjs-gl-xbox.json`.
  Getting here took two fixes worth knowing about: `clientWaitSync` with a zero timeout has to flush, and timers
  must each run as a task of their own (three's `compileAsync` breaks otherwise).
- **[written, never compiled]** `platform_win32.c`, `gl_win32.h` and `native/host/win/`: the window and WGL context
  for GLon12, GameInput, XAudio2 output, XGameSave, the GDK start-up, CMake and `MicrosoftGame.config`. These are
  drafts against the documentation; expect compile errors.

What it does not do: no Direct3D 12 frame (the frame above is OpenGL on a Mac; GLon12 is the documented route to Direct3D 12, not run here), no Windows build, no
sound, nothing painted on 2D canvases (signs and labels are flat grey), no HUD drawn.

Nothing in `Web/` was changed. The browser version is untouched.

## 4. What only GDKX or a console can answer

1. **Is executable memory really forbidden to a retail title?** No public Microsoft page says so; Mono's Xbox page
   and FNA's console notes do [documented]. If a JIT were allowed, V8 would settle the whole question.
2. **How fast is interpreted and compiled JavaScript on the console's Zen 2?** The 2.5 to 3× here is an inference.
3. **Does GLon12 build and run for Scarlett with current GDKX, with GLES 3 contexts, and how fast?** Upstream
   support and one shipped 2D title are documented; a 370-draw 3D frame through it is not.
4. **May a title compile shaders at run time?** GLon12 turns GLSL into DXIL itself; whether `dxil.dll` signing or
   the new `aco_xbox.dll` path is available and allowed in a retail title is in NDA documentation.
5. **Memory and GPU for a GDK title.** 13.5 GB (Series X) and 8 GB (Series S) are press figures. QuickJS reached
   2.8 GB loading this game, which matters most on the Series S.
6. **What a retail console used as a dev kit (XRAD) lacks** compared with a hardware dev kit, which consoles
   qualify, and whether it costs anything. The public page says "fewer capabilities" and stops.
7. **The console's window and lifecycle model**: suspend, resume and constrain callbacks, and what a GL swap chain
   must do across them.
8. **XGameSave and identity**: service configuration, title IDs, sandbox, quotas.
9. **Threads and cores** available to a title, for turning Workers into threads.
10. **Certification**: load-time limits (the interpreted load is 2 to 3 minutes on a Mac), required user and
    controller handling, whether third-party runtimes need declaring.
11. **Whether Static Hermes's runtime or ChowJS builds against GDKX at all.**

## 5. Proven, inferred, blocked

**Proven on this machine**
- The game without a JIT is 3.5 to 5.6 times slower in Chrome; QuickJS is 10.8 times slower than V8 with its JIT.
- Most of that time is three.js issuing draws, not the game's logic.
- The unchanged game boots and runs frames with no browser, on QuickJS, in a C host.
- That host draws a correct frame of the city through three.js's WebGL 2 backend on real OpenGL, 49 ms a frame on QuickJS.

**Documented**
- GDK titles get Direct3D 12 only and no WebView2; retail consoles can be dev kits since 2026-12-02, with ID@Xbox
  and GDKX; the public GDK builds for Windows only.
- GLon12 supports the Xbox GDK upstream and shipped a title; Dawn and ANGLE do not reach Direct3D 12 on Xbox.
- GeaStack does not fit an untyped game on `WebGPURenderer`.

**Inferred**
- 10 to 18 frames a second interpreted on a Series X; about 30 with a compiler; more only by cutting per-frame
  JavaScript.
- 4 to 6 months to a playable PC GDK build.

**Blocked**
- Compiling and running the Windows/GDK layer: needs a Windows machine or about 40 GB free on this Mac for a VM
  (and even then, whether a `Gaming.Desktop.x64` title runs under x64 emulation on Windows for ARM is unverified).
- Everything in section 4: needs ID@Xbox membership and GDKX.

## 6. Recommended next step

In this order, stopping at the first "no":

1. **Read the `[device]` line on the Xbox today** to learn whether the UWP build already runs interpreted. Free,
   five minutes, and it calibrates every estimate above against real hardware.
2. **Two weeks on the compiler question**, on the Mac, with what is already here: bundle the game to one script,
   build it with Static Hermes, bind `__native`, and rerun `run-qjs.js`'s timing. Under 15 ms a frame on the M4 Max
   means the port is feasible at 30 frames a second; over 25 ms means it is not without rewriting the renderer path.
3. **Apply to ID@Xbox** in parallel. It gates every console answer, and approval takes time.
4. Only then build the Windows side (a Windows PC is far less trouble than a VM here) and the remaining shims.

If step 2 fails, the honest alternative is to keep the UWP build and spend the effort on its GPU limit instead: the
archived documentation says a UWP *game* (as opposed to an app) gets the full GPU and 5 GB, which conflicts with
what the owner sees and is worth checking in the app's manifest before anything in this report is built.

## 7. Addendum: the whole game on Hermes and Static Hermes [proven on this Mac]

Added after the report above. Another investigation measured Static Hermes on kernels and a three.js benchmark; this
is the unchanged game itself, in the same host and harness as the QuickJS numbers in section 1. Hermes (MIT,
`facebook/hermes` at f9e6fd3, Release) loads no modules, so the game's 217 modules and the shim are bundled into one
script first (`native/host/hermes/bundle.mjs`, esbuild, MIT); no file under `Web/` changes.

JavaScript alone for one frame, Xbox tier, nothing drawn, M4 Max, 400 frames a phase, runs back to back:

| Engine | Idle | Driving | Flying | City load |
|---|---|---|---|---|
| QuickJS-ng 0.18 | 34.0 ms | 32.1 ms | 16.4 ms | 158 s |
| V8 without its JIT (node) | 23.2 ms | 19.6 ms | 12.9 ms | 128 s |
| Hermes bytecode (`hermesc -O`) | 17.9 ms | 16.9 ms | 9.9 ms | 84 s |
| Static Hermes native code (`shermes -O`, untyped) | 14.0 ms | 11.9 ms | 6.4 ms | 61 s |
| V8 with its JIT (section 1) | 4.2 ms | 3.3 ms | 1.6 ms | 17 s |

Drawn at 1920 by 1080 through the WebGL 2 binding on the Mac's OpenGL 4.1, driving, median with `glFinish` each frame:
QuickJS 44.4 ms, Hermes bytecode 27.3 ms, Static Hermes 21.3 ms. No OpenGL error in any; the frame is
`native/measure/results/shermes-frame.jpg`. (These reruns are a little faster than section 1's QuickJS figures; compare
within this table.)

What it shows:

- **Static Hermes is 2.7 times QuickJS and 1.65 times V8 without its JIT on the whole game**, not the 3.2 and 2.5 times
  a three.js benchmark gave. Plain Hermes bytecode already beats V8's interpreter.
- **On a Series X [inferred]**: with the other investigation's measured Zen 2 factor of 2.2 to 2.8 against this Mac,
  11.9 ms becomes 26 to 33 ms of JavaScript a frame at the Xbox tier, before the graphics driver's own time. So
  30 frames a second is at the edge with Static Hermes alone; taking draw submission out of JavaScript (section 2)
  stays necessary, and 60 is out of reach without it.
- **Block scoping must be asked for.** This Hermes gives every closure in a loop the same `let` (in `for`, `for..of`,
  `for..in` and `while` bodies alike) unless `-Xes6-block-scoping` is passed (`withES6BlockScoping` in the runtime's
  configuration). Every number here has it on. esbuild cannot lower `let`, so the flag is the fix.
- **Compiling the game to native code takes 12.8 minutes and 8.7 GB** in one clang process on this Mac (the generated
  C is about 130 MB); the object is 63 MB. Bytecode compiles in 8 seconds.
- **The bridge is not the cost.** The WebGL 2 binding runs under Hermes through a thin layer that gives it QuickJS's
  calls on JSI (`native/host/hermes/compat/quickjs.h`); a profile put the host's own calls, OpenGL's time aside, under
  3% of the frame.

Not done: nothing here ran on Zen 2 or Windows; typed mode was not tried; the heap was not tuned (750 to 850 MB in use
after load, against a 3.8 GB ceiling). `import()` of a written-out path is turned into an ordinary import by the
bundler, so `animals.js`'s bird modules are evaluated at any tier.

Revised next step: the city bake and a native render list for the static city, on Hermes, with QuickJS kept as the
fallback the host already has. A clang-cl build of Hermes for Windows is the first thing to prove on the way to GDKX.

