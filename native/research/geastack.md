# GeaStack as prior art for a native Xbox GDK port of a large untyped three.js game

Date of research: 2026-12-08. Clones (shallow, nothing executed) in
`/private/tmp/claude-501/s/272040903444/scratchpad/geastack/` : compiler, core, native-webgl-angle,
html-renderer, skytail, windows, benchmarks, cli, gea3d, .github.

Labels: **[SRC]** read in source, **[DOC]** claimed in repo docs/README, **[INF]** my inference,
**[MEM]** from my own background knowledge, not verified today.

---

## 1. Repos (GitHub API, https://api.github.com/orgs/geastack/repos)

| Repo | License | Last push | Size | What |
|---|---|---|---|---|
| compiler | Apache-2.0 | 2026-12-07 | 14 MB | `geatsc`: TS -> C++ AOT compiler + C++ runtime (~59k lines of runtime headers) |
| core | Apache-2.0 | 2026-12-07 | 7.6 MB | Gea framework: app API, UI/CSS engine (C++), host services (fetch, timers, audio, files...) |
| cli | Apache-2.0 | 2026-12-08 | 1.2 MB | `gea` CLI (build/simulate/flash); xbox adapter is `xbox-uwp`, just runs the app's own scripts |
| native-webgl-angle | Apache-2.0 | 2026-11-30 | 1 MB | WebGL2 facade + ANGLE host + minimal Web Audio host + geatsc plugin that patches three.js |
| skytail | MIT | 2026-11-23 | 31 MB | three.js r185 demo game (TypeScript, ~70 source files); web, macOS, Xbox UWP |
| html-renderer | Apache-2.0 | 2026-12-02 | 6.8 MB | Static HTML+CSS -> PNG/MP4 using Gea's UI engine. No page JS. |
| windows | Apache-2.0 | 2026-11-30 | 0.5 MB | Win32 desktop target + SDK bindings |
| apple | Apache-2.0 | 2026-12-07 | 1.2 MB | AppKit/UIKit targets |
| linux / android | Apache-2.0 | 2026-12-02 | ~150 KB | Linux desktop target; Android = WebView APK |
| targets | GPL-3.0 | 2026-12-07 | 3.9 MB | ESP32 / RP2350 board support (GPL; commercial licence for closed firmware) |
| node-compat | Apache-2.0 | 2026-11-25 | 2.2 MB | node:http etc. for compiled servers |
| benchmarks | Apache-2.0 | 2026-11-28 | 2.4 MB | vs Node / scriptc / C++ / Rayon |
| examples (121 stars), tutorials, skills | MIT | Nov-Dec 2026 | | sample apps |
| gea3d, demos, spark, amuse, yule | GPL-3.0 | Nov-Dec 2026 | | software 3D renderer, embedded demos |
| debugger, parallel, simulator, pebble | Apache-2.0 | Nov-Dec 2026 | | DevTools adapter, Rayon-like lib, browser simulator, Pebble target |
| hono, node-mongodb-native | MIT / Apache | forks | | node-compat test cases |
| elecrow, .github | none | | | |

Very young and small project: compiler has 62 stars, most repos 1-4. All activity within the last ~3 months.
There is **no Xbox repo**. compiler/README.md: "Xbox — the Xbox target is not open source; it is available
commercially. Contact contact@geastack.com." [DOC]

## 2. geatsc

- **Input** [DOC, compiler/README.md]: "an ordinary TypeScript program, type-checked by the TypeScript compiler.
  geatsc uses those types to pick native C++ representations" (classes -> structs, numbers -> native numerics,
  typed arrays/maps -> typed containers). "No JavaScript engine or interpreter" in the output.
- **Plain JS** [DOC, compiler/docs/MODULE-RESOLUTION.md, DYNAMIC-FALLBACK.md]: `.js` sources are admitted by
  default (package implementations are loaded as JS, with a "conservative declaration-to-JSDoc overlay" that
  transplants `.d.ts` / DefinitelyTyped signatures onto the JS). Untyped values need either inference or the
  opt-in `--dynamic-fallback` flag, which permits implicit-any parameters and boxes values as `gea::Value`
  with property tables and runtime dispatch. Docs are explicit: "This is an incremental compatibility path,
  not complete ECMAScript support... must not be treated as a promise that every npm package can compile."
  "No performance ratio is promised." Architecture constraint 2 is "No boxing"; the design goal is static
  carriers, with refusal ("fail closed") when types cannot be resolved.
- **Language coverage** [SRC, names of 1,765 files in compiler/test/runtime and 340 in test/fixtures]: classes,
  inheritance, accessors/getters/setters, static blocks, closures, generators, async/await, async generators,
  top-level await (`top-level-await*.ts`), ES modules + CommonJS records, destructuring, spread, optional
  chaining, try/catch/finally, labels, Symbol, Map/Set, typed arrays, JSON, RegExp (on `std::regex`, see issue
  #12), BigInt, Date, Promise, Proxy/Reflect (dynamic fallback only). Tests named `untyped-*` and `any-*`
  exist. I did not run the suite; presence of a test is not proof of completeness.
- **eval / Function** [DOC, docs/EVAL.md]: direct `eval` unsupported. `new Function` only under
  `--dynamic-fallback`, through a small tree-walking C++ evaluator (`gea::Eval`) that lacks classes,
  try/catch, switch, destructuring, templates, regex, for-in/of. Dynamic `import()` not supplied.
- **Memory model** [SRC, skytail/xbox/three_runtime.cpp]: reference counting plus a cycle collector
  (`gea::configureAutomaticCycleCollection(...)`, deferred during frames).
- **How three.js is handled** [SRC]: three.js is compiled AOT from its JS source (`three/src/**`), not
  interpreted. But it is **not unmodified**:
  - `native-webgl-angle/geatsc-plugin.mjs` is 11,580 lines (+2,229 for uniforms, +1,460 batched mesh) with
    **665 `replaceOne(...)` text patches across ~90 named three.js source files** (WebGLRenderer.js,
    WebGLProgram.js, WebGLTextures.js, WebGLState.js, WebGLUniforms.js, WebGLLights.js, Object3D.js,
    Material.js, Matrix4.js, ...). Patches add JSDoc types and replace whole functions
    (`WebGLProperties`, `WebGLBindingStates`, `WebGLLights`, `WebGLShadowMap`, `WebGLUniformsGroups`,
    `resolveIncludes`...) with statically typeable rewrites. Pinned to three ^0.185.
  - `@types/three` supplies types; `tsconfig.native.json` remaps `WebGLRenderer.js` to a hand-written `.d.ts`;
    vite aliases swap `three/src/utils.js`, the animation loop, WebXRManager and troika-three-text for native
    stand-ins (skytail/xbox/vite.config.mjs).
  - Build: `node --max-old-space-size=32768 ... compile-module-graph`, with
    `GEA_FAMILY_MEMBER_ABSENT_KEYS=0`, `GEA_NUMERIC_ABSENCE=0` ("Disable member and numeric absence proofs
    for Three.js compilation"); README: "first build can take 15 minutes or more". No `--dynamic-fallback`.
  - The only mention of `WebGPURenderer.js` in the plugin is stripping the devtools hook. Nothing for
    `three/src/nodes`, TSL, NodeMaterial, or the `renderers/common` backend abstraction.
- **Performance** [DOC, benchmarks/node/README.md]: compute suite of 27 small fixtures, GeaStack vs scriptc
  6.5x faster; parallel suite at 20 threads 7.9x faster than (single-threaded) Node; 2.4x slower than Rust
  Rayon. HTTP: 313k req/s vs Node 34-77k. **No numbers vs QuickJS or V8-jitless, and none for three.js or the
  dynamic-fallback path.** All typed-TS micro workloads.

## 3. WebGL2 layer (native-webgl-angle)

- [SRC] `src/nativeWebGL.ts` (1,316 lines): a TS class `NativeWebGL2RenderingContext` with ~195 methods, each
  forwarding to typed `extern "C"` host functions. `native/angle_webgl_host.mm` (3,212 lines, compiled as C++
  on Windows) loads `libEGL`/`libGLESv2` dynamically and resolves 122 GLES3 entry points (`LOAD_GL`).
  So it is **its own thin GLES 3.0 binding; the WebGL->GPU translation is entirely the GLES provider's job**.
- [SRC] Completeness is "what three r185 WebGLRenderer calls", not WebGL2 conformance: `getParameter` returns
  hard-coded limits (MAX_TEXTURE_SIZE 16384, VERSION "WebGL 2.0 (ANGLE Metal native shim)"),
  `getShaderPrecisionFormat` is constant, `getSupportedExtensions` is a fixed list of 7, context attributes
  are constants. UBOs, instancing, VAOs, readback, compressed textures are present.
- [SRC] Platform split: per-platform surface files (`appkit_webgl_surface.mm`, `uikit_webgl_surface.mm`,
  `win32_webgl_surface.cpp`, skytail's `three_uwp_main.cpp`); the host is shared. EGL display creation is
  ANGLE-specific: `eglGetPlatformDisplayEXT(EGL_PLATFORM_ANGLE_ANGLE, ...)` with
  `EGL_PLATFORM_ANGLE_TYPE_D3D11_ANGLE` hard-coded under `_WIN32` (angle_webgl_host.mm ~line 1339) and Metal
  elsewhere.
- [DOC] The README's Windows `gles` provider example is
  `{ "files": { "egl": "GL.dll", "gles": "GL.dll" }, "runtimeFiles": ["d3d12/D3D12Core.dll"] }` — one DLL
  exporting EGL+GLES shipped with the D3D12 Agility SDK runtime.
- [INF] Retargeting: to any EGL+GLES3 implementation (e.g. Mesa's d3d12 "GLon12" built with EGL/GLES) it is a
  small change (display selection + surface creation, tens of lines). To desktop GL 3.3/4.x without EGL it is
  moderate: WGL context creation plus GLSL `#version 300 es` shaders needing ES3 compatibility. To D3D12
  directly it is a full WebGL implementation (shader translation, state emulation) — i.e. writing ANGLE.
- [SRC] **No WebGPU**: no Dawn, wgpu, WGSL or `GPUDevice` anywhere in the cloned repos.

## 4. Web Audio

- [SRC] `native-webgl-angle/src/nativeAudioHost.ts` (298 lines) + `native/audio_host.mm` (882) +
  `native/audio_uwp.h` (116). Nodes: **Gain, BiquadFilter (lowpass only — comment: "lowpass is the only
  implemented (and only used) filter type"), Oscillator (sine/square/saw/triangle), AudioBufferSource,
  Destination**. AudioParam: setValueAtTime, linear/exponential ramps, cancelScheduledValues.
  `decodeAudioData` returns a promise that never settles; clips are loaded by file name
  (`nativeAudioBufferForFile`) via AVAudioFile / Media Foundation. `connect(node)` only (no param connect,
  no disconnect).
- **Not present**: Convolver, Panner/HRTF, DynamicsCompressor, WaveShaper, Delay, Analyser, StereoPanner,
  ChannelSplitter/Merger, ConstantSource, PeriodicWave, OfflineAudioContext.
- Backends: one pull callback through `AVAudioSourceNode` (Apple) or one XAudio2 source voice fed planar
  float (UWP/Windows). Apache-2.0.
- [DOC] `core/packages/host/AUDIO_WORKLET.md`: a separate AudioWorklet implementation for ESP32 voice apps:
  mono, 8-48 kHz, MediaStream source -> one worklet -> destination only; "arbitrary graphs, multichannel
  mixing... are not currently implemented."

## 5. html-renderer

- [DOC, html-renderer/README.md] CLI/Node library that renders **local static HTML+CSS to PNG/MP4** using
  Gea's own engine. "HTML Renderer does not execute page JavaScript or fetch remote assets. It supports a
  subset of HTML and CSS." Requires well-formed markup; no error recovery; no nested conditional rules.
- [SRC] The engine is GeaStack's own (core/packages/engine/ui: layout.cpp 4.9k lines, style.cpp 19.5k,
  render.cpp 14.4k); a CPU rasterizer designed for microcontrollers (RGB565 paths). Vendored: stb, nanosvg,
  AnimatedGIF. Does not wrap litehtml/Ultralight/RmlUi.
- CSS [SRC grep of engine/ui]: flexbox (spec-cited), grid (`grid-template-columns`), transforms +
  perspective, transitions, keyframe animations, filters/blur, box-shadow, masks, linear/radial gradients,
  `calc`, custom properties, basic SVG elements (path, circle, rect, linearGradient). **No `backdrop-filter`,
  `clip-path`, `position: sticky`, conic gradients, container queries** (zero hits).
- DOM [SRC, core/packages/core/index.d.ts]: a compiled-app-facing subset (`getElementById`, `querySelector`,
  `createElement`, classList, style, events) for Gea JSX apps — not an HTML parser + scripting DOM.
- Apache-2.0.

## 6. Other browser APIs

- **Canvas 2D** [SRC, core index.d.ts + engine/canvas.cpp 5.6k lines]: own software rasterizer, embedded
  subset: fillRect/strokeRect, arc, moveTo/lineTo, fill/stroke, fillText/measureText, drawImage,
  putImageData (RGB565), plus non-standard `fillCirclesRgb565` etc. No bezier/quadratic curves, gradients on
  canvas, transforms, `getImageData`, compositing modes, `toDataURL`. Not Skia or ThorVG.
- **fetch** [SRC]: `host/host/fetch.cpp` (1.2k lines), exposed as `fetchBytes`/`fetchText`; WebSocket (curl /
  Apple / ESP).
- **Storage**: `GeaLocalStorage` (getItem/setItem/removeItem/clear/key) and file cache helpers. No IndexedDB.
  No DecompressionStream (native-webgl-angle ships its own `inflate.ts`).
- **Gamepad**: no Gamepad API; skytail polls `Windows.Gaming.Input` in C++/CX and exposes 8 numeric channels
  through `gea_three_gamepad_state(channel)`.
- **Timers / rAF / microtasks / promises**: in the compiler runtime and `host/timers.cpp`.
- **ES modules**: resolved at build time by vite into a module graph; no runtime loader, no import maps.
- **Workers**: `host/WORKERS.md` describes native worker realms.

## 7. Xbox target

- [SRC, skytail/xbox/*] The open path is a **UWP app for retail-console Developer Mode**, not GDK:
  `three_uwp_main.cpp` is a 122-line C++/CX `IFrameworkView` on `CoreWindow`, rendering at fixed 3840x2160,
  passing the window as `EGLNativeWindowTypeProperty` to ANGLE; `WINAPI_FAMILY=WINAPI_FAMILY_APP`;
  clang-cl + CMake for generated C++, MSBuild for the `.msix`; self-signed `CN=GeaDev` cert; deployed over
  Device Portal. The user must supply UWP ANGLE DLLs (`libEGL.dll`, `libGLESv2.dll`, `d3dcompiler_47.dll`)
  => ANGLE D3D11 backend. Build runs on a remote Windows host over SSH.
- [SRC] `cli/src/gea.mjs`: "Xbox is both a platform and a concrete built-in UWP target"; adapter name
  `xbox-uwp`.
- **GDK**: nothing in code, docs or issues describes it. No issues mention Xbox/GDK/D3D12. The only hint is
  the `GL.dll` + `d3d12/D3D12Core.dll` provider example for the *Windows desktop* target.
- [INF] That example suggests they have (or use) a single-DLL GLES-on-D3D12 implementation, which would be
  the natural way to reach GDK (D3D12-only) while keeping the GLES host unchanged. Whether it is Mesa GLon12,
  a custom ANGLE fork, or their own is not stated anywhere I could read. Treat as speculation.

## 8. Assessment for a 103k-line untyped JS game on WebGPURenderer/TSL

[INF] Not reusable as-is; the reusable parts are small.

What breaks, in order:
1. **WebGPURenderer / TSL / NodeMaterial is completely uncovered.** The 665 patches target the classic
   `WebGLRenderer` internals. The node system is far more dynamic (builder objects, proxies in TSL
   `Fn`/swizzles, runtime-generated shader code) and would need a comparable or larger patch set, or
   `--dynamic-fallback`, whose Proxy support is explicitly partial. TSL relies on `Proxy` heavily.
2. **Untyped game code.** 195 modules of untyped JS get either refused or boxed. geatsc's own team needed
   11.5k lines of hand patches to make ~90 three.js files compile statically, with `@types/three` available.
   A 103k-line game with no types has no such overlay; expect the equivalent of a TypeScript migration plus
   compiler-specific rewrites, against a 3-month-old compiler with open correctness issues (#17, #20, #28,
   #30, #31 concern untyped/any values).
3. **Build scale.** three + skytail (~70 game files) already needs a 32 GB Node heap and 15+ minutes.
4. **Browser surface.** No DOM/CSS HUD runtime for arbitrary HTML with script, no real Canvas 2D, Web Audio
   covers 4 node types (lowpass only), no IndexedDB, DecompressionStream, Gamepad API, import maps.
5. **GDK** is closed/commercial; the open path is UWP + ANGLE D3D11, which is not shippable as a GDK title.

Worth taking: (a) the shape of the GLES3 host (`angle_webgl_host.mm`, Apache-2.0) as a reference for a
WebGL2 binding layer over an EGL/GLES provider; (b) the XAudio2 single-voice pull model (`audio_uwp.h`);
(c) evidence that three.js's WebGL2 output runs on ANGLE on Xbox hardware at 4K. A commercial conversation
with GeaStack about their GDK GLES provider may be more valuable than their compiler.

---

## Alternatives for JS without JIT

- **Static Hermes / Hermes V1** — https://github.com/meta/hermes (repo now `meta/hermes`, default branch
  `static_h`, MIT, pushed 2026-12-08). [DOC, README] `shermes` "compiles JavaScript ahead of time all the way
  to native code, with no interpreter... works both on ordinary untyped JavaScript and on typed JavaScript,
  where the latter produces much better native code"; static typing "not ready for use". Hermes V1 is the
  default in React Native 0.84 (Feb 2026). [DOC, doc/Features.md] ES2015-ES2022 language incl. classes,
  private fields, static blocks, generators, async/await, BigInt, Proxy, WeakRef; async generators behind a
  flag. **No ES module loader** ("semantic analysis rejects it"; dynamic `import()` unsupported) so code must
  be bundled to a script, which also means top-level await must be bundled away (async IIFE). No local
  `eval`, no `with`, no `Intl` by default, no `Symbol.species`. Speedups: no official figure found for
  untyped code today; [MEM] public talks put untyped native at very roughly 1.5-3x the Hermes interpreter,
  with the large (10x+) wins only on typed code. Console/Windows-GDK support of the runtime is unverified.
- **QuickJS-ng** — https://github.com/quickjs-ng/quickjs, MIT, v0.18.0 released 2026-11-01, pushed
  2026-12-03. Pure interpreter, full modern ES incl. modules and top-level await, builds with MSVC/clang-cl.
  No same-machine public table vs V8 jitless found today; the project's `quickjs-ng/benchmarks` repo can
  produce one. Indirect data point: MP2's QuickJS-derived interpreter was 1.21x slower than V8's interpreter
  on their game scene (below). [MEM] Bellard's old bench-v8 table had V8 `--jitless` around 1.5-2x QuickJS.
- **Porffor** — https://github.com/CanadaHonk/porffor, MIT, pushed 2026-11-28. AOT JS -> Wasm/C. Still
  self-described as experimental with incomplete spec coverage [MEM]; not a candidate for 103k lines + three.
- **ChowJS (MP2 Games)** — https://mp2.dk/techblog/chowjs/ (2021-09-15). QuickJS-based runtime plus AOT
  compiler (SSA IR -> C). One intensive scene on a handheld console: V8 interpreter 35.81 ms, ChowJS
  interpreter 43.40 ms, ChowJS compiled 11.10 ms (3.2x faster than V8 jitless). Game unnamed; provides "a
  subset of the NW.js runtime". Proprietary, offered as a porting service (hi@mp2.dk). Closest real
  precedent for "large JS game shipped on consoles".
- **V8 jitless** — https://v8.dev/blog/jitless : exists since V8 7.4, explicitly motivated by consoles; no
  Wasm in this mode. No shipped Xbox GDK title embedding V8-jitless was found in public sources; V8 has no
  official GDK console port, so this means maintaining a port. A studio figure quoted in search results puts
  jitless at 5-17x slower than JIT V8.
- **JavaScriptCore no-JIT** — JSC supports `ENABLE_JIT=OFF` with either the asm LLInt or the portable C Loop
  (WebKit changeset notes asm LLInt about 2x CLoop on Linux). On Windows the non-JIT asm LLInt has had
  breakage (https://bugs.webkit.org/show_bug.cgi?id=235388); the C Loop is the safe option. [MEM] Sony
  maintains an upstream PlayStation WebKit port, and Bun ships JSC on Windows (with JIT), so a JSCOnly
  Windows build is practical; an Xbox GDK build is unverified.

## Gaps in this research

- Did not build or run anything; test names were used as evidence of language coverage.
- GDK internals are unknown; point 7's D3D12 note is inference from one README example.
- Alternatives section relies on a few searches; items marked [MEM] were not re-verified.
- Did not read geastack.com docs/blog (marketing), per instructions.
