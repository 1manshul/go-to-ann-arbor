# Xbox GDK native port of a three.js game: research findings

Checked 2026-12-08. Labels: VERIFIED (read in a primary source this session), CLAIMED (secondary source or vendor marketing only), COULD NOT VERIFY.
Most evidence is paraphrased; source files were read directly with curl where noted "(source read)".

## 1. Platform constraints

- **D3D12 only on console: VERIFIED.** GDK intro page says that on Xbox the GDK supports only D3D12.x, D3D11.x is not supported, and that on Windows PC both D3D11 and D3D12 work.
  https://learn.microsoft.com/en-us/gaming/gdk/docs/gdk-dev/intro/introduction (page metadata updated 2026-12-02; now an archive, live docs at docs.xbox.com)
- Same page: console builds must compile against WINAPI_FAMILY_GAMES and link xgameplatform.lib with /NODEFAULTLIB; the default Xbox template links pixevt.lib, d3d12_x.lib, xgameplatform.lib, xgameruntime.lib.
- **No JIT for retail titles: CLAIMED.** No public Microsoft GDK page found that states it. Mono's Xbox One page says JIT compilation is not allowed in published games and that Mono's JIT is used only during development. https://www.mono-project.com/docs/about-mono/supported-platforms/xbox-one/ (undated, Xbox One era). Supporting: FNA's console appendix says all console builds use NativeAOT (https://fna-xna.github.io/docs/appendix/Appendix-B:-FNA-on-Consoles). The docs.xbox.com memory-manager page that is public does not mention executable pages or JIT.
- **No WebView2 in GDK titles: VERIFIED (as of Nov 2023, nothing newer found).** In WebView2Feedback discussion #4149 a Microsoft respondent states the GDK offers no WebView2 integration (2023-11-14) and that there are no current plans to bring it to the GDK, nor is legacy WebView supported (2023-11-17). https://github.com/MicrosoftEdge/WebView2Feedback/discussions/4149 . WebView2 on Xbox is UWP-only (https://blogs.windows.com/msedgedev/2023/11/01/webview2-for-xbox-announcement/).

## 2. December 2026 retail-console dev kits (XRAD)

- **VERIFIED.** News post 2026-12-02: developers in ID@Xbox can activate a retail console as a devkit "today". https://news.xbox.com/en-us/2026/12/02/making-easier-build-and-ship-games-xbox/ . Same post: xdxc.exe shader compiler with experimental Mesa-based ACO backend; up-front concept approval removed; playtest codes.
- Docs page (source read): https://docs.xbox.com/home/setup-install/retail-console-dev-kits.md
  - Requirements: joined ID@Xbox; studio Partner Center account fully registered; console bought at retail; game built with GDKX, not the public GDK.
  - Page states the public GDK (WinGet/GitHub) is Windows PC only and cannot compile or deploy a console build to an XRAD console.
  - All ID@Xbox partners may use XRAD, including those not eligible to order hardware devkits (Open Publishing titles cannot order physical kits, per onboarding page).
  - XRAD console has fewer capabilities than a dedicated devkit; the page does not list which.
  - Starts from the "XBOX Dev Mode" Store app, same entry point as UWP Developer Mode, but a different programme.
- **NDA:** onboarding (https://docs.xbox.com/home/onboarding.md) includes signing a mutual NDA. GDKX download (XBOX Secure Downloads) and the activation instructions are gated: https://learn.microsoft.com/gaming/gdk/docs/gdk-dev/console-dev/dev-kits/setup/activate-retail-console-as-dev-kit returns an "Access restricted" page requiring an NDA programme sign-in (confirmed by fetching it).
- **Cost: COULD NOT VERIFY.** Neither the news post nor the XRAD page states a fee. Press (gematsu, godisageek, invenglobal) also note no cost or supported-model details. Which consoles (Series X|S only vs. also One) is not stated on the public page.

## 3. Public GDK (github.com/microsoft/GDK)

- **Contents: VERIFIED (GitHub API listing).** No source code: README.MD, CHANGELOG.MD, LICENSE-EN-US.MD, SECURITY.MD, DSC/, CREATIVE_ASSETS/, resources/. Binaries are release assets. Latest release: October 2026 GDK v2610.0.9661, published 2026-11-04, asset GDK_2610.0.9661.zip (installer PGDK.EXE).
- **License: VERIFIED.** Proprietary "Microsoft Game Development Kit License Agreement", last updated 2026-11-03. README: free of charge; console needs GDKX under NDA programme.
- **Install without the VS IDE: VERIFIED for the mechanisms.**
  - `winget install Microsoft.Gaming.GDK` (recommended).
  - NuGet `Microsoft.GDK.Windows` ("new layouts", contains both x64 and arm64 native libs). `Microsoft.GDK.PC` is end-of-life (old layout).
  - vcpkg port `ms-gdk`; Microsoft's VS templates use it with both MSBuild and CMake.
  - `Microsoft.GDK.Core`: COULD NOT VERIFY (not mentioned in README).
  - Legacy directory layout deprecated from Oct 2026 GDK, removed April 2027.
- **ARM64:** April 2026 GDK previews native ARM64 build libraries (XSAPI, XAL, Game Chat 2, xCurl, PlayFab) — VERIFIED https://developer.microsoft.com/en-us/games/articles/2026/04/april-2026-microsoft-gdk-update/ . Whether a Gaming.Desktop.x64 build runs under x64 emulation on Windows 11 ARM64 (Gaming Runtime services, GameInput redist) inside a VM: COULD NOT VERIFY. Whether the Gaming Runtime redist itself has an ARM64 build: COULD NOT VERIFY.
- **Minimal PC GDK title: VERIFIED** (intro page): ordinary Win32 wWinMain + message loop; call XGameRuntimeInitialize/XGameRuntimeUninitialize if using the Gaming Runtime; MicrosoftGame.config beside the exe for identity/packaging (makepkg, wdapp).
- **Shared with console: VERIFIED** (intro page table): XGameRuntime, XGameSave, XGameUI, XPackage, XStore, XSAPI, XAppCapture, GameInput, XAudio2 (console adds XMA and extensions), WASAPI, Win32 file I/O, WinSock2/WinHTTP. Differs: D3D12.x instead of D3D12, PLM suspend/constrain callbacks, limited WM_* messages, XMemAlloc. README estimates about 80% shared interfaces, with the main difference being the graphics driver and shader compiler.
- GameInput on console: runtime ships in the Game OS; v1+ API needs the Microsoft.GameInput NuGet headers (https://docs.xbox.com/build/core-features/common/input/overviews/input-xbox.md).

## 4. Dawn

- **Xbox: VERIFIED not supported.** docs/support.md (main, source read): D3D12 needs FL 11.1 or FL 11.0 + Resource Binding Tier 2, shader model 5.1+; Win32 supported, UWP best effort, and "Xbox: Not supported, contributions welcome." https://raw.githubusercontent.com/google/dawn/main/docs/support.md
- **CMake: VERIFIED.** Top-level CMakeLists.txt has WINDOWS_STORE (UWP) branches, DAWN_ENABLE_D3D11/D3D12, DAWN_USE_BUILT_DXC, DAWN_BUILD_NODE_BINDINGS. No Xbox/GDK option.
- **Tracking bug / forks on Xbox GDK: COULD NOT VERIFY** (none found by search; issues.chromium.org not searched directly).
- **License: VERIFIED** BSD 3-Clause (LICENSE, "The Dawn & Tint Authors").
- **WARP: VERIFIED by code, not by docs.** src/dawn/native/d3d12/PhysicalDeviceD3D12.cpp has explicit gpu_info::IsMicrosoftWARP() special cases, so the backend is expected to run on WARP. Caveat: d3d/BackendD3D.cpp returns no D3D adapters when forceFallbackAdapter is set, so WARP must be reached through normal DXGI enumeration (which is what a GPU-less VM gives).
- **Runtime shader compilers: VERIFIED.** Dawn generates HLSL through Tint at pipeline creation and compiles it at run time with FXC (d3dcompiler_47.dll, EnsureFXC in d3d/PlatformFunctions.cpp) or DXC (dxcompiler.dll + dxil.dll; forced FXC below SM 6.0). No supported "precompiled-only" mode found.
- **Runtime shader compilation on Xbox: partly VERIFIED.** It is not CPU JIT. Microsoft's ACO article (2026-12-02) says pipeline states are normally built offline on PC, but that shaders can be serialized at run time on console via aco_xbox.dll at extra CPU cost. https://developer.microsoft.com/en-us/games/articles/2026/12/aco-shader-compiler-for-xbox-series-x-s/ . Whether d3dcompiler_47/dxcompiler can be loaded in a console Game OS title: COULD NOT VERIFY (console shader-compiler docs are NDA; the docs.xbox.com shader compiler page is permission-gated).
- **Tint offline: VERIFIED.** src/tint/cmd/tint/main.cc supports output formats wgsl, spirv, spvasm, msl, hlsl (and hlsl-fxc), with optional DXC/FXC validation paths. Tint emits HLSL; DXIL comes from running DXC on that.

## 5. wgpu

- **Xbox: COULD NOT VERIFY any support.** GitHub issue search of gfx-rs/wgpu: "GDK" 0 hits; "xbox" hits unrelated apart from a closed "WinRT" PR #9214 (2026-03-13). README lists Vulkan, Metal, D3D12, OpenGL; no console. No GDK fork found.
- **License: VERIFIED** MIT OR Apache-2.0 (GitHub API reports Apache-2.0; repo is dual-licensed).
- D3D12 shader path: DXC (dxcompiler.dll >= 1.8.2502), static-dxc feature, or FXC fallback (README).

## 6. Mesa GLon12

- **Versions: VERIFIED (source read, main).** src/gallium/drivers/d3d12/d3d12_screen.cpp sets glsl_feature_level 460 and essl_feature_level 310; docs/features.txt lists d3d12 as done for GL 3.0 through 4.6 and GLES 3.0 and 3.1. (docs/drivers/d3d12.rst still only says GL 3.3.)
- **GLES contexts on Windows: VERIFIED.** src/gallium/frontends/wgl/stw_ext_context.c handles WGL_CONTEXT_ES_PROFILE_BIT_EXT (WGL_EXT_create_context_es_profile); meson allows EGL with the windows platform.
- **Xbox GDK in upstream: VERIFIED.** src/gallium/drivers/d3d12/meson.build: `is_xbox = target_machine.system().startswith('Gaming.Xbox')`, adds d3d12_dxgi_xbox_screen.cpp; d3d12_screen.cpp has `_GAMING_XBOX` / `_GAMING_XBOX_SCARLETT` paths calling D3D12XboxCreateDevice. Microsoft DirectX blog (2023-06-16): GDK support added to Mesa in 2022; Tribute Games shipped STEEL ASSAULT on Series X|S with it. https://devblogs.microsoft.com/directx/opengl-on-dx12-enables-steel-assault-to-launch-on-xbox/
- Build recipe (community, CLAIMED): https://gist.github.com/flibitijibibo/66ea5ca76b7704ca861cc4152a672817 — meson cross file with system 'Gaming.Xbox.XboxOne.x64' (or Scarlett), `-Dgallium-drivers=d3d12 -Dgallium-d3d12-video=disabled -Dzlib=disabled`, outputs opengl32.dll + libgallium_wgl.dll; commenters report manual VS platform fixes. Needs GDKX. Whether the GLES/EGL path works on the Xbox build: COULD NOT VERIFY.
- **License: VERIFIED** MIT (d3d12 driver files carry Microsoft MIT headers).
- **WARP: VERIFIED** mentioned in driver docs and source (D3D12_FRONTBUFFER_THREADS notes; MESA_D3D12_DEFAULT_ADAPTER_NAME selects adapter).
- GLon12 compiles GLSL to DXIL itself (own NIR-to-DXIL), PC build needs dxil.dll for signing (gist); console build does not list DXC.

## 7. ANGLE and other GLES-to-D3D12 paths

- **No D3D12 backend: VERIFIED.** ANGLE README backend table (main): Direct3D 9, Direct3D 11, Desktop GL, GL ES, Vulkan, Metal, and WebGPU (ES 2.0 "in progress"). No D3D12 column. Maintainer statement (2023-03) on angleproject list: no plans for D3D12; D3D11on12 extension exists but needs D3D11. https://groups.google.com/g/angleproject/c/5DTHugKndHk
- Vulkan backend is irrelevant on Xbox (no Vulkan driver).
- Other GLES-to-D3D12 paths: none found besides GLon12. Theoretical only: ANGLE's in-progress WebGPU backend on Dawn/D3D12 (ES 2.0 only, and Dawn lacks Xbox support).

## 8. three.js WebGPURenderer outside a browser

- **Browser APIs used: VERIFIED (source read, three dev branch).** WebGPUBackend.js: navigator.gpu.requestAdapter, canvas.getContext('webgpu'), getPreferredCanvasFormat, GPUCanvasContext, globals GPUBufferUsage/GPUTextureUsage/GPUShaderStage/GPUMapMode, navigator.userAgent. WebGPUTextureUtils.js: copyExternalImageToTexture with ImageBitmap/HTMLImageElement/HTMLCanvasElement/OffscreenCanvas, and VideoFrame. Animation.js: requestAnimationFrame. Renderer.js: document.hidden.
- **Precedents:**
  - dawn.node — VERIFIED exists; README says it is WIP with known issues, used to run the WebGPU CTS; prebuilt as npm `webgpu` (github.com/dawn-gpu/node-webgpu).
  - kmamal/gpu — Dawn for Node with native windows (CLAIMED, from search).
  - Deno: built-in WebGPU on wgpu, Deno.UnsafeWindowSurface for native windows, no requestAnimationFrame (docs.deno.com/runtime/desktop/webgpu); a three.js build on JSR (@3d/three) referenced in denoland/deno#23563 (CLAIMED).
  - A working, documented three.js WebGPURenderer on dawn.node with a window: COULD NOT VERIFY.
  - Babylon Native: bgfx-based, README covers Win32/UWP; Xbox GDK: COULD NOT VERIFY.
- All of these rely on V8 (JIT) by default; a console port needs an interpreter-only or AOT JS engine.

## 9. Native Web Audio

- **LabSound: VERIFIED** BSD 2-Clause (LICENSE; WebKit-derived, LGPL code purged). Core headers: Oscillator, BiquadFilter, Convolver, Delay, DynamicsCompressor, Gain, Panner (HRTF mode, needs HRIR wav files), StereoPanner, WaveShaper, Analyser, ChannelMerger/Splitter, ConstantSource, SampledAudio. No AudioWorklet; FunctionNode is the C++ callback substitute. Backends: miniaudio, RtAudio, mock. No IIRFilter header seen. Last push 2026-08.
- **web-audio-api-rs: VERIFIED** MIT. Nodes: oscillator, biquad, iir, convolver, delay, dynamics_compressor, gain, panner (HRTF via hrtf crate), stereo_panner, waveshaper, analyser, constant_source, buffer source, script_processor, plus worklet.rs (AudioWorkletNode/Processor in Rust). OfflineAudioContext gives PCM without a device. Backends cpal/cubeb (WASAPI); no XAudio2 backend.
- **node-web-audio-api: VERIFIED** BSD-3-Clause, napi-rs bindings over the Rust crate; Node only.
- **Chromium Blink audio:** BSD-style, full coverage, but not separable from Blink in practice — not verified this session.

## 10. Native Canvas 2D (CPU)

- Skia: BSD-3-Clause (VERIFIED). Full Canvas-equivalent; large build; no official GDK target (not verified).
- ThorVG: MIT (VERIFIED). Vector engine with software rasteriser; not a Canvas 2D API clone.
- Blend2D: Zlib (VERIFIED). CMake option BLEND2D_NO_JIT disables JIT pipelines ("not recommended") — VERIFIED in CMakeLists.txt.
- canvas_ity: ISC (VERIFIED), single header, closest to the Canvas 2D API; last push 2024-02.
- plutovg: MIT (VERIFIED).
- Text: HarfBuzz "Old MIT" (VERIFIED, COPYING). FreeType FTL/GPLv2 and stb_truetype MIT/public domain — not re-checked this session (well known).
- Fonts: Liberation Sans is SIL OFL 1.1 (VERIFIED, LICENSE; Arial-metric compatible). Arimo repo is OFL-1.1 (VERIFIED via GitHub API). Real Helvetica/Arial must not be bundled without a licence.

## 11. HTML/CSS UI

- RmlUi: MIT (VERIFIED). Own layout engine, CSS2 + some CSS3; flexbox yes (no `order`, no `flex-basis: content`); CSS grid not listed among supported features (absence not explicitly stated — COULD NOT VERIFY "no grid" wording). README lists Windows, Linux, macOS, Android, iOS, Switch; Xbox not named. No JS (Lua plugin).
- litehtml: BSD-3-Clause (VERIFIED). Layout only; you supply drawing and fonts; README mentions flex and CSS Grid test suites; no JavaScript.
- Ultralight: proprietary core, WebKit-based; site lists Xbox and PlayStation; console pricing by quote (CLAIMED, vendor site https://ultralig.ht/).
- Coherent Gameface: commercial. Layout is flexbox only (Yoga); display:grid unsupported (CLAIMED via Coherent guide in search results). Xbox One and Series X|S listed on a Coherent page (CLAIMED; widely shipped on consoles but not confirmed from a primary page this session).
- NoesisGUI: XAML, not HTML; site lists Xbox One and Series X|S (CLAIMED, vendor).
- Sciter: not checked.

## 12. Memory and GPU limits

- **UWP on Xbox: VERIFIED.** Foreground memory: apps 1 GB, games 5 GB; background 128 MB. Games get 4 exclusive + 2 shared CPU cores and full GPU; apps share 45% of GPU. Series X|S: DX11 and DX12 at feature level 11.0. Limits not enforced under the VS debugger. https://learn.microsoft.com/en-us/previous-versions/windows/uwp/xbox-apps/system-resource-allocation (archived; ms.date 2017-02-08, updated 2024-10-30).
- **GDK title memory: CLAIMED.** About 13.5 GB (Series X) and about 8 GB (Series S) come from press, e.g. Engadget 2022 (https://www.engadget.com/xbox-series-s-game-developer-memory-increase-184932629.html). Microsoft's own post (2022-08-04) only says hundreds of extra MB were freed for Series S titles in the June 2022 GDK. Official per-console numbers are in NDA docs: COULD NOT VERIFY.

## Implications for the prototype

- GLon12 is the only path with upstream Xbox GDK support and a shipped title; it exposes GLES 3.1 / GL 4.6, which would keep the current forceWebGL (WebGL2) backend. It still needs GDKX to build for console.
- Dawn would require writing the Xbox port (D3D12.x device creation, swap chain, shader compiler availability) and an answer to runtime HLSL compilation on console.
- Both work on WARP on PC per source; neither was confirmed under x64 emulation in a Windows ARM64 VM.
- JS engine choice (no JIT) is a separate, unresolved constraint.
