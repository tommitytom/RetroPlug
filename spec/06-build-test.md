# 06 — Build & verification

How the build works today, and — the practical half of this doc — **which command
proves which kind of change**. RetroPlug is a single build out of one CMake configure.
For the runtime concepts referenced here (the three hosts, control plane vs audio thread,
command ring, snapshot registry, release ring), see [01-architecture.md](01-architecture.md).

## One configure

The root [CMakeLists.txt](../CMakeLists.txt) declares the project as
`NAME retroplug` and pulls in the native build with a single
`add_subdirectory(packages/native native)` ([CMakeLists.txt](../CMakeLists.txt)), after the
`deps/dpf.js` submodule, the cores and libraries under `deps/` (SameBoy, efsw, catch2) and the packages; r8brain
supplies headers only, so it is not added as a subdirectory, and `deps/enkiTS` is vendored
under `deps/` with nothing adding or linking it since the native kit compile retired. `deps/efsw` (the file watcher)
and `deps/catch2` (the C++ unit-test framework) are added `EXCLUDE_FROM_ALL`, so only a target that links one builds
it. A full build produces the plugin (all formats) + the standalone.

- `build.sh` (Linux/macOS) and `build.bat` (Windows) are the canonical entry points and have
  **zero build-specific special-casing**: a bare `./build.sh` builds every `ALL` target. Their flags
  follow.
- Both run the configure this project needs and build in parallel (`-j$(nproc)`, `sysctl` on macOS). A bare
  `./build.sh` is incremental: it configures only when `build/CMakeCache.txt` is missing or a `-D` / `--tests` is
  given, and `--clean` wipes `build/` first. Either script passes any `-D<var>=<value>` straight through to the
  configure and forces one, so the entry lands on an existing tree. `--tests` / `BUILD_TESTING` is inert: the
  Catch2 binaries are `EXCLUDE_FROM_ALL` and built by name from the `pnpm test*` scripts. `build.bat` enters
  vcvars64 and the tool PATH and runs the Ninja + `cl` + vcpkg `x64-windows-static` configure, its tool locations
  overridable through `VCPKG_ROOT` / `RGBDS_DIR` / `NODE_DIR`. For one target after a configure,
  `cmake --build build --target <t> -j$(nproc)`: always pass `-j`, since the default is a single job.
- `pnpm configure` runs `cmake -S . -B build`; `pnpm build` invokes
  [scripts/cmake-build.js](../scripts/cmake-build.js) (no target = a full build).
- The per-package `.native-build/`, `.ui-build/`, `.test-build/` dirs under
  `packages/retroplug/` are **esbuild output dirs** created by the run scripts, not
  CMake build dirs. The CMake build dirs are `build/` (the load-bearing one), `build-tsan/` and
  `build-asan/` ([run-sanitizer.sh](../tools/run-sanitizer.sh)), `build-prof/`
  ([run-profile.sh](../tools/run-profile.sh)), `build-pgo/` ([pgo-build.sh](../tools/pgo-build.sh)), `build-arm/` +
  `build-arm-prof/` ([arm-build.sh](../tools/arm-build.sh)), and `build-dbg/`, the assertions build the CLI's exit cases
  are also run against ([spec/14](14-hosts-harnesses.md#a-sessions-exit)). All eight are gitignored.

## CMake targets

Defined in [packages/native/CMakeLists.txt](../packages/native/CMakeLists.txt) and, for the graph libraries, in the
CMakeLists of [node-sdk](../packages/node-sdk/native/CMakeLists.txt),
[graph-runtime](../packages/graph-runtime/native/CMakeLists.txt),
[core](../packages/core/native/CMakeLists.txt) and [dsp](../packages/dsp/native/CMakeLists.txt) (registered by
[cmake/packages.cmake](../cmake/packages.cmake)).

| Target | Kind | Produces | In `ALL`? |
|---|---|---|---|
| `retroplug-system` / `retroplug-sameboy` / `retroplug-host-io` | static lib | The F2 packages (`docs/modular-graph-phase-f2-design.md` section 2), one row for the three: `system` is the console-neutral contract every console implements and the engine drives (`SystemBase` and the capabilities, the build request and build function, `HostSystems`, the `SystemNode` template); `sameboy` is the Game Boy core, its config, boot ROMs, button table, ROM gate and `rp.sameboy.gb`; `host-io` is `rp.host.midi-in` / `-out` and the engine host-I/O record. Each declares its dependencies in its `package.json` and each keeps its include paths; the transport primitives the cores and the host share are `system`'s (`packages/system/native/src/transport/`), and `retroplug-backend` keeps `SampleCache`, `FileSync` and lodepng. `src/lsdj/` is test-reference code only: its effect wrappers, compiled into the two test binaries that hold the dither and the buffer-reading nodes to them. Nothing in production calls `rp::lsdj::processEffect`: it is not the kit path, so do not wire a caller back to it. | yes (via consumers) |
| `retroplug-node-sdk` / `retroplug-node-sdk-headers` / `retroplug-reflect-headers` | static lib / interface | The node SDK ([packages/node-sdk](../packages/node-sdk/native/CMakeLists.txt)): canonical JSON, descriptors, the graph document, the JSON to msgpack converter (the library); node-sdk's include root alone, which the executor and the launchpad and N8 tests take; reflect-cpp's headers alone, as `SYSTEM`, for the device-mode objects. | yes (via `retroplug-graph`) |
| `retroplug-graph-exec` / `retroplug-graph` | static lib | The executor (no heap, no exceptions, builds for the RP2350) and, over it and the node SDK, the registry, planner, resources, `GraphHost` and the host nodes ([packages/graph-runtime](../packages/graph-runtime/native/CMakeLists.txt)). | yes (via `retroplug-backend`) |
| `retroplug-core-nodes` | static lib | The `rp.core` node package ([packages/core](../packages/core/native/CMakeLists.txt)). | yes (via `retroplug-backend`) |
| `retroplug-device-mode-objects` / `rp-device-check-cases` / `rp-device-check` | object lib / executable / firmware | The `RP_DEVICE` objects `retroplug-device-mode-test` links, built from every `<target>-device` check target; the desktop tool that writes the device check's cases (builds into `build/device-check/cases/`, not `build/bin`), beside `retroplug-export-plan` (`build/export-plan/`, `EXCLUDE_FROM_ALL`, which writes the device check's and the box's plan blobs and which `device:check`, `device:box` and the box's loop.sh need built first); and the RP2350 image `pnpm device:check` builds in its own CMake project (`build-device/`). The first two are `EXCLUDE_FROM_ALL`. | no |
| `retroplug-device-io-nodes` / `retroplug-devtest-nodes` | static lib | The `rp.device.midi-in` node ([packages/device-io](../packages/device-io)) and the device check's test nodes ([packages/devtest](../packages/devtest), listed by no product); both `device: true`, so they have `-device` object checks too. [packages/n8](../packages/n8) and devtest also carry a `retroplug.script` member (E4): a TypeScript pack, no static library, built at build time by the custom target `retroplug-<name>-script-pack` (`retroplug_device_script_pack`) into `build/packages/<name>/script/`. | no |
| `mqjs_stdlib` / `mqjs` / `retroplug-mqjs-engine` / `retroplug-mqjs-host` / `retroplug-mqjs-host-device` / `retroplug-mqjs-run` / `retroplug-mqjs-run-gc` / `retroplug-mqjs-engine-gc` / `retroplug-mqjs-tables-32` | executable / static lib / object lib / custom target | MicroQuickJS ([deps/mquickjs](../deps/mquickjs), vendored, [cmake/mquickjs.cmake](../cmake/mquickjs.cmake)), upstream's files unpatched with their LICENSE: its stdlib table generator and the `mqjs` compiler (the only bytecode compiler), the engine wrapped by `rp_mqjs_engine.c` and renamed `rp_mqjs_*` (a post-build check refuses any other external name), the script host ([packages/graph-runtime/native/src/script](../packages/graph-runtime/native/src/script)) in the desktop's build and `RP_DEVICE` mode, the toolchain's runner over RetroPlug's own stdlib, and the same runner over an engine built to collect at every allocation (`retroplug-mqjs-engine-gc`, `EXCLUDE_FROM_ALL`, which `retroplug-device-mode-test` needs), and the 32-bit stdlib tables the box's bytecode is compiled against (`retroplug-mqjs-tables-32`, which `retroplug-export-plan-current` builds). `mqjs_stdlib`, `mqjs` and the runners are `EXCLUDE_FROM_ALL` and built on demand by the script packs' targets. | yes: `retroplug-mqjs-host-device` directly, the engine and host via every product; the tools and the `-gc` pair no |
| `retroplug-graph-exec-device` / `retroplug-box-usb-cdc` | object lib | The executor and the plan loader compiled with `RP_DEVICE`, `-fno-exceptions` and `-fno-rtti` in the default build (a non-portable loader line fails there), and `UsbCdcTransport.cpp` over a fake TinyUSB for the desktop test (`EXCLUDE_FROM_ALL`). Both on the MSVC `/W4 /WX` list. | no |
| `retroplug-dsp-kernels` | static lib | The core-free DSP kernels the `rp.dsp` nodes run (gain and peak, the eight RBJ biquads, dither and quantise, the DMC encode); the C++ standard library alone. | yes (via the node packages; the two DSP test binaries link it directly) |
| `retroplug-dsp-resample` | static lib | The r8brain resampler kernel, with the heap, pthreads and RTTI r8brain brings; split out so a build with no resampler omits it. It does not link the vendored library, for which the tree declares no target. | yes (via the resample node package) |
| `retroplug-r8brain-base` | static lib | r8brain's static members, one vendored translation unit (`R8bBase.cpp` includes `r8bbase.cpp`) compiled on a throwing allocator and linked into `retroplug-dsp-resample`. Kept off RetroPlug's `/W4 /WX` (vendored code keeps the compiler's default level) and given the deps' `-w` on GNU/Clang. | yes (via `retroplug-dsp-resample`) |
| `retroplug-dsp-nodes` / `retroplug-dsp-resample-nodes` | static lib | The `rp.dsp` package (`rp.dsp.gain`, `.biquad`, `.dither`, `.normalize`, `.dpcm`) and the `rp.dsp.resample` package beside it, in the `dsp` package's [CMakeLists.txt](../packages/dsp/native/CMakeLists.txt), so `retroplug-graph` carries neither. `retroplug-dsp-nodes` and `retroplug-core-nodes` (the `rp.core` package, [packages/core](../packages/core/native/CMakeLists.txt)) each also get a `<target>-device` object library in `ALL` (the sources compiled with `RP_DEVICE`, nothing linked; on the `/W4 /WX` list) that fails the desktop build for an unguarded desktop hook. | yes (via `retroplug-backend`) |
| `retroplug-packs` | static lib | The pack folder model and loader ([src/host/packs](../packages/native/src/host/packs), [spec/02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)): `PackTable`, `PackState`, `FileLock`, discovery, and the `.rppack` archive and installer (`PackArchive`, `PackInstall`). PUBLIC in `retroplug-backend`, so every desktop host carries it; it builds for no device. | yes (via `retroplug-backend`) |
| `retroplug-<package>-pack` | MODULE | A package's native part as a pack (`retroplug_pack()`, cmake/packs.cmake), staged at `build/packs/<id>/<version>/`. `EXCLUDE_FROM_ALL`, built by name or by what loads it, and absent where there is no pack folder for the platform. The fixtures' packs (`retroplug-consolefix-pack` and `retroplug-trackfix-pack` among them, and the fixture pack's variants in `packages/native/test/packs/fixture`) are modules of the same kind through `retroplug_pack_module()`, built only for the tests that load them, and the console fixture's also out of tree by `build.yml`'s `sdk-fixture` job. | no |
| `retroplug-backend` | static lib | The shell: the Engine and its graph nodes, the process's pack table (`processPacks()`), the RPC services, `SnapshotRegistry`, the offline job pool, `SampleCache` and `FileSync`, lodepng, the script host with its embedded script-node bundle, and the render host on bare QuickJS. It links `retroplug-graph` (the graph executor and planner, [packages/graph-runtime](../packages/graph-runtime/native/CMakeLists.txt), over the node SDK in [packages/node-sdk](../packages/node-sdk/native/CMakeLists.txt)) and `qjs`; a product adds the console packages it lists. Composed by every host; it links neither txiki nor efsw, and it names no console. | yes (via consumers) |
| `retroplug-tjs-runtime` | static lib | The shared txiki host ([dpf.js](../deps/dpf.js)'s `TjsHostRuntime.cpp`), PUBLIC-linked to `tjs`. Linked by the hosts that instantiate it (the plugin, the SDL standalone, the test host, the CLI, `retroplug-classid-test`) and by nothing that only needs the engine. | yes (via those hosts) |
| `retroplug-file-watcher` | static lib | `NativeFileWatcher` over `efsw-static`, implementing the `FileWatcher` interface `HostRpcService` is handed. Only the plugin builds one (and `retroplug-watcher-test` links the library). | yes (via the plugin) |
| `retroplug` | umbrella plugin | `dpf_add_plugin(retroplug TARGETS clap vst3 vst2 au jack)` — the per-format DPF variants (`retroplug-clap`/`-vst3`/`-vst2`/`-au`/`-jack`). AU is macOS-only. | yes |
| `retroplug-jack` | DPF variant | `build/bin/retroplug` — the **standalone binary**. | yes |
| `retroplug-audio` / `retroplug-midi` | static lib | The F5b packages' native parts ([packages/audio](../packages/audio/native/CMakeLists.txt), [packages/midi](../packages/midi/native/CMakeLists.txt)): the audio backend contract (`AudioBackend` / `AudioStream`), the null device and `AudioHost`; and the MIDI backend contract, RtMidi (`systemMidi()`), `FakeMidiBackend`, the one copy of the port filters and `MidiStream`. `retroplug-midi` links `rtmidi` PRIVATE. Both are UNLISTED library targets (not manifest `native` entries), linked by name: a product that lists the package without naming it links neither (the audio backends likewise, below). `retroplug-midi-facet` is the midi package's provider (`MidiRpcService` + `rp_midi_provider` + `rp::midi::registerRpc`), started by the products whose `PROVIDERS` name `midi` (the CLI and the headless host). | yes (via the products that link them) |
| `retroplug-audio-portaudio` / `retroplug-audio-sdl` | static lib | The audio package's two real backends ([packages/audio-portaudio](../packages/audio-portaudio/native/CMakeLists.txt), [packages/audio-sdl](../packages/audio-sdl/native/CMakeLists.txt)): PortAudio (with ALSA on Linux, and the log quietening that needs it), and SDL2 audio. Each is a manifest `audioBackend` item, so a product names it in `AUDIO_BACKENDS`; `retroplug-sdl` names `portaudio sdl`, and the CLI, the headless host, `retroplug-render-host-test`, `retroplug-ui-test` and the Node addon name none and link neither (the kit's `audiolink` leg checks the binaries' symbols). PortAudio is added at root scope by [cmake/portaudio.cmake](../cmake/portaudio.cmake), not by a package. | yes (via `retroplug-sdl`) |
| `retroplug-sdl` | executable | `build/bin/retroplug-sdl` — the SDL2 standalone ([sdl-standalone.md](../docs/sdl-standalone.md)), `PROVIDERS n8 launchpad` and `AUDIO_BACKENDS portaudio sdl`. Shipped in the CI artifact, deliberately **not** in releases. | yes |
| `retroplug-cli` | executable | `build/bin/retroplug-cli`: the CLI runner + `render` and `test` subcommands ([09-cli-debugging.md](09-cli-debugging.md)). Built by `retroplug_cli(<target> <product> [EXCLUDE_FROM_ALL])` ([cli.cmake](../packages/native/cmake/cli.cmake)): the product's cli set comes from its generated tree (every product's tree carries `cli/generated/tools.ts`) and its arrays land under `build/products/<product>/native`, targets suffixed `-<product>`; the desktop keeps `retroplug-cli-bundle`, `retroplug-cli-sdk-assets` and `build/native`. A product sharing another's bundle set is refused (FATAL_ERROR). `retroplug-cli` is `retroplug_cli(retroplug-cli desktop)`. | yes |
| `retroplug-cli-packs` | executable | `build/bin/retroplug-cli-packs`: the CLI built on the `desktop` product again (no cart is linked), `EXCLUDE_FROM_ALL`, test-only and never released, and on the /W4 /WX list. `test:cli-ts:packs` runs the CLI suite on it with the fixture console and trackfix installed. | no |
| `retroplug-host` | executable | `build/bin/retroplug-host` - the real-Backend test host that evals a TS bundle over `__rpcSend`, on the shipped `desktop` list; no pack is staged beside it. | yes |
| `retroplug-ui-test` | executable | `build/bin/retroplug-ui-test` — boots the real React UI on a headless software LVGL display via `UiHarness`. | yes |
| `retroplug-host-packs` | executable | `build/bin/retroplug-host-packs`: `retroplug-host` built on the `desktop` product again (it links no cart). `retroplug-host` itself loads the launch packs too (`ensureLaunchPacks`, the pack host runtime, the product's render modules and the pack loader), so the two differ only by their list. Built by name. | no |
| `retroplug-ui-test-packs` | executable | `build/bin/retroplug-ui-test-packs`: the UI harness on the `desktop` bundles again. Built by name. | no |
| `retroplug-node` | shared module | The N-API addon — the same backend behind `require()`. Gated on `RETROPLUG_NODE_ADDON=ON` (needs `node_api.h`). | opt-in |
| `retroplug-app-modules` (a `-<suffix>` twin per product list but `desktop`) / `-cli-bundle` / `-ts-stripper-bundle` / `retroplug-render-modules` / `-script-bundle` / `-script-test-bundle` / `-cli-sdk-assets` | custom | `build/native/*_data.c`: `retroplug-app-modules` writes the app set's table (`app-modules_data.c`, `rp_app_modules`) and the control plane's and the UI's host arrays (`cp-bundle_data.c`, `ui-bundle_data.c`); `-cli-bundle` the CLI set's table (`cli-modules_data.c`, `rp_cli_modules`) and the dispatcher (`cli-bundle_data.c`); `retroplug-render-modules` the render set's table (`render-modules_data.c`, `rp_render_modules`) and the render worker (`render-bundle_data.c`); then the TS-stripper and script-node bytecode (the script nodes every Engine loads, [packages/native/cmake/bundles.cmake](../packages/native/cmake/bundles.cmake); the test twin's toy nodes, embedded in `retroplug-engine-graph-test` alone) and the CLI SDK assets, embedded in their consumers. See [the shared module sets](#the-shared-module-sets). | app modules: yes; rest: via dependents |
| `retroplug-example-session` | custom | The CLI example sessions under `build/cli/`. | yes |
| `retroplug-render-host-test` | executable | A manual smoke of engine jobs on `rp::host::OfflineJobs` ([11-ui-rendering.md](11-ui-rendering.md)): `<job-json>` runs one render (and is `cmp`-identical to `retroplug-cli render`), `--parallel <j>...` runs N concurrently on one pool, `--cancel <j>` cancels mid-render. Not a CI step (`[engine-jobs]` carries that coverage). `EXCLUDE_FROM_ALL`. | no |
| `retroplug-plugin-packs` | VST3 | The plugin on the `plugin` product again (no cart is linked), which gets packs live through the launch load: the plugin's own proof that a pack loads in a DAW and reaches every instance (`pnpm reaper:two-instances-pack`, [14](14-hosts-harnesses.md#more-than-one-instance)). `_rp_dpf_plugin` in [plugin.cmake](../packages/native/cmake/plugin.cmake) builds it beside the main plugin; its bundle targets are `EXCLUDE_FROM_ALL`, so it is built by name and the default build never touches it. Both plugins share `DistrhoPluginInfo.h`, so the two carry the same VST3 and CLAP ids: a host must see only one bundle (the Reaper harness links just the one it names). `product-registrations.json` has its row. | no |
| `retroplug-plugin-test` / `-dynparams-test` / `-classid-test` / `-audio-test` / `-sameboy-test` / `-watcher-test` / `-midi-test` / `-launchpad-test` / `-lottie-test` / `-graph-test` / `-engine-graph-test` / `-products-test` / `-device-mode-test` / `-audio-host-test` | executable | Catch2 binaries `pnpm test:plugin` builds and runs, from the list in [run-plugin-tests.mjs](../packages/retroplug/scripts/run-plugin-tests.mjs) (the N8 pack's two are the row after next, the packs' two the next rows, `retroplug-consolefix-test` the fixture console's own, `retroplug-tplcheck-test` the pack template's native part built in the tree as `tplcheck` on every leg, so `/W4 /WX` and Apple clang meet it before a pack author does; the serial test is Linux only). `retroplug-products-test` holds the generated product table's registration golden (`[packages]`): the table links every product's packages, so the binary links each list's packages statically and runs no core, and it outlives part 6. `retroplug-engine-graph-test` and `retroplug-audio-test` take the desktop list. Each is made by `retroplug_add_test_binary` ([cmake/test-binary.cmake](../cmake/test-binary.cmake)) and links `Catch2::Catch2WithMain`. `EXCLUDE_FROM_ALL`; the console packages', the midi package's and the launchpad pack's are declared in their own `native/CMakeLists.txt` (`retroplug-midi-test` holds `MidiStream` and `PortWriter` over `FakeMidiBackend`, the port filters and the ring - a slow port's write off the caller's thread, a slow port not delaying a fast one, the push that lands as the writer goes idle (the lost wake, which only ThreadSanitizer's window makes fail), a full ring dropping whole messages, a stop's flush and its deadline (a wedged port's `stop` returns by `kFlushDeadline` plus the two sends it can be inside, abandoning the rest), a writer whose port never opened starting no thread, the stream's one drop line when it lets a writer go, and neither a push nor a threaded `send` allocating, all of them in the thread sanitizer leg of [run-sanitizer.sh](../tools/run-sanitizer.sh) too, and with the five concurrency cases (the exclusive port's re-pick, a close under a send in flight, an output swap under a send, a diff's close before its open, a swap behind back-to-back sends) run in BOTH output modes through `GENERATE`; `retroplug-audio-host-test` holds `AudioHost` over `FakeAudioBackend` and the run-override rule). | no |
| `retroplug-packs-test` | executable | The packs ([spec/02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)): the folder model on a temporary root (`PackRoots`, `PackManifest` and `PackState` cases, the version locks and a launch's settle among them), the loader's refusals against the fixture pack's variants (`packages/native/test/packs/fixture`, `[packs-loader]`), which folders a launch loads (`[packs-discovery]`), packs in running Engines, a live load under an audio thread and a script reload (`[packs-engines]`), a pack's protocol part (`[packs-protocol]`), its kinds part (`[packs-kinds]`), the fixture console as a pack (`[packs-consolefix]`) and the RTTI rule (`[packs-boundary]`). Its product is the `packs-host` list, the plugin's with `launchpad`, `lsdj-launchpad` and `midi`. | no |
| `retroplug-packs-heap-test` | executable | No heap ownership crosses a pack's boundary ([spec/02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)): the heap twin of `consolefix` (id `consolefix`, version `0.1.0`: the fixture console as a pack with a heap of its own) and this binary each tag their blocks, and every boundary path is driven with the counts held at zero. Replaces the global `operator new`, so it is a binary of its own; macOS skips. | no |
| `retroplug-n8-test` / `-serial-test` / `-n8-hwtest` | executable | The Everdrive N8 pack's protocol and serial checks (`packages/n8/native/test/`), the first two `pnpm test:n8`'s; `-hwtest` needs the physical console and links no Catch2 (`NO_CATCH2`). `EXCLUDE_FROM_ALL`. | no |

The plugin's identity is vendor-owned (not the DPF example namespace):
`DISTRHO_PLUGIN_NAME "RetroPlug"`, URI `https://retroplug.io`, CLAP id
`net.tommitytom.retroplug`, all in
[DistrhoPluginInfo.h](../packages/native/plugin/DistrhoPluginInfo.h). It exposes 8 outputs — four
stereo pairs `out_1..4` ([10-multichannel-audio-out.md](10-multichannel-audio-out.md)).

### The shared module sets

The control plane and the UI are the two hosts of the app's **shared module set**; the CLI's dispatcher is the host of
the `cli` set, and a render job's worker the host of the `render` set (`rp:render`, from `src/render/worker.ts`, and
`SHELL_IMPORTS`, as the `cli` set). [tools/build-shared-modules.mjs](../tools/build-shared-modules.mjs) runs one esbuild
code-splitting build per set over the host entries and every contract module (`SHELL_IMPORTS`, `UI_IMPORTS` and the host
modules, [scripts/lib/contracts.mjs](../packages/retroplug/scripts/lib/contracts.mjs); the `app` set takes all three,
the `cli` set `SHELL_IMPORTS`). Each output is a named ES module: a contract by its specifier
(`@retroplug/core/definePackage`), a host `rp:cp` / `rp:ui` / `rp:cli`, a chunk `rp:chunks/<name>-<hash>`, and every
import between them is a bare name (a relative one is unsafe on Windows). `react` and `react/jsx-runtime` are CommonJS,
so the build serves an ESM facade of each from memory. `retroplug-modc`
([packages/native/modc](../packages/native/modc/modc.c), RetroPlug's own module compiler: stock `tjsc` refuses a module
with external imports) compiles them into the ordered table `rp_app_modules` (`rp_cli_modules`, `rp_render_modules`) and
the host arrays `rp_cp_bundle` / `rp_ui_bundle` (`rp_cli_bundle`, `rp_render_bundle`); the cli set's second host
`rp:sdk` (entry [cli/sdkModule.ts](../packages/retroplug/cli/sdkModule.ts): a top-level `await loadAppPacks()`, then
`export * from "./sdk"`, which only the cli set's esbuild run allows) is emitted the same way as `rp_retroplug_cli`
(`retroplug-modc array -s retroplug-cli rp_retroplug_cli`), the bytecode a session's bare `retroplug-cli` import
resolves to; the third and fourth, `rp:menu` ([ui/headless/menuHost.ts](../packages/retroplug/ui/headless/menuHost.ts),
the SDK's `menuModel` host) and `rp:mock` ([testing/mockHost.ts](../packages/retroplug/testing/mockHost.ts), the SDK's
`mockProjects` host), are entries of the set's table, registered with the shared modules and imported by name, and no
array. A host calls `rp::host::registerSharedModules`
([host/js/SharedModules](../packages/native/src/host/js/SharedModules.hpp), in `retroplug-backend`, since `RenderHost`
uses it; it needs QuickJS alone) on its context before it evaluates, `RenderHost` directly and the txiki hosts through
`installModules`: each module is deserialised unevaluated,
dependencies first, into the loaded-module table and runs the first time something imports it, so the context holds one
copy of every module (one set of registries, one React). Registering is idempotent per context. The script host runs
global code on bare QuickJS and is not a set.

esbuild may reorder evaluation across chunks, so the generated seeds check their own order: `packages.ts` throws if
the console and placer registries are not seeded when it runs, and `menus.ts` if the roles are not. A cross build runs
the host build tree's `retroplug-modc`, as it runs that tree's `tjsc` for `TJSC_EXECUTABLE`: it takes
`-DRP_MODC_EXECUTABLE=`, and the local arm64 cross build ([docs/arm64-cross-build.md](../docs/arm64-cross-build.md))
needs the host build first.

### The TS loader and its fixture packs

A pack's `app`, `consoles`, `ui`, `views` and `cli` parts load through
[`src/packs/loadPacks.ts`](../packages/retroplug/src/packs/loadPacks.ts) over `PackHost`
([packHost.ts](../packages/retroplug/src/packs/packHost.ts): the native `__rp_packList` and `__rp_packRefused`, and the
import by name; [spec/02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time) has the native side, the
guard and the load budget). Each context loads the parts whose registries it holds, through an explicit table that maps
a part's default export onto registry additions: the control plane `app` and `consoles` (`APP_BUILDERS`,
`loadAppPacks`), the UI `ui` and `views` and also `app` and `consoles` when no control plane ran before it (the UI test
harness; `ui/packs/uiPacks.ts`), the CLI's dispatcher `app`, `consoles` and `cli` (`cli/packs/cliPacks.ts`, which also
checks every tool's shape, name, summary, help and run, since a `CliTool` list is otherwise trusted), and the render
worker `app` and `consoles` (`loadAppPacks`) on a bare runtime, where there are no timers and so no budget. The shell's `src`,
`ui` and `cli` trees each add their own builders; a part already loaded in a context is not loaded again, and CLI session
files load no pack. Loads are serialized, and each load (one `loadPacks` call) has one 5 s budget its parts share.

The manifest is held to the parts. With an `app` part: every role kind it contributes is in `provides.roles` and every
kind `provides.roles` names is contributed; its `embeds` are refused (an app part cannot bake a ROM into the binary; a
pack carries its ROMs as files, `roms`), and so is an `app` member that is not one `appAdditions` maps, a contribution
kind's name included (`controllerApps`, which M2d makes live). With a `consoles` part: every console's platforms are in
`provides.platforms` and its node type in `provides.nodeTypes`, every platform `provides.platforms` names is
contributed, and every platform `requires.platforms` names is a console platform already registered (built in, or a pack
earlier in load order); a pack that declares roles or platforms with no part to contribute them is refused, and
`requires.platforms` is checked for an app-only pack too. Every pack of a call goes in one `commitContributions`; if it
throws, the packs commit one at a time in load order, each refused with the message that names it, after a re-check of
`requires.packs` and `requires.platforms` against what the earlier ones left, so one refusal does not keep another
pack's dependent in. A pack whose `requires.packs` names a refused pack is refused. `packStatus()` reports what a module
set loaded and refused. `views` is a part of its own (a package's views are a module, `retroplug.views`); the manifest
gained it additively, so the API level did not move.

[`tools/build-pack-parts.mjs`](../tools/build-pack-parts.mjs) builds a package's parts as a pack's: one ES module per
part its `package.json` names, every contract and host module external, any other `@retroplug/*` import refused, then
`pack.json` with this build's API level. A package's `retroplug.protocol` member becomes the `protocol` part, a global-code IIFE that bundles `@retroplug/core` alone
(any other `@retroplug` import, `zod` and a core subpath core does not export are refused by name, a module defining an id
twice too; it starts `"use strict"` like the product's script bundle), with pack.json's `protocol` member (the nodes less their
labels, and the roles); its `placer` module becomes the `placer` part, an ES module like the others, and a `kinds` member becomes the `kinds` part and pack.json's `kinds` member (below). A placer part places a model only when the app part contributes a project service under the same key
publishing a non-null model (`buildGraph` skips a placer with none), and the loader holds its key to one of the app part's
project sections. A package's `retroplug.script` is built through the device-pack toolchain
(`build-device-pack.mjs`, which also writes `<name>.types.json`, the node type ids in registration order) into the pack's
script part, its bundle and its runtime; `--only` limits the build to named parts, `--mqjs` and `--runner` name the
`mqjs` and `retroplug-mqjs-run` binaries the toolchain's checks use, and `--types-under <prefix>` (a package's script
pack passes `rp.<package>.`) refuses a registered type outside the prefix; a test pack passes none. It builds from any
working directory. The fixture is
`packages/native/test/packs/ts-fixture/`: `tsfix`, built by that tool into `build/packs/tsfix/1.0.0` by
`retroplug-ts-fixture-packs` (a prerequisite of `test:ui` and `test:cli-ts`), and its hand-written broken variants
(`tsfix-throws`, `-guard`, `-undeclared`, `-cliclash`, `-dependent`, `-protocol`, `-proto-ports`, the last a protocol node whose
ports are not its wiring's) under `build/packs`, which the tool would refuse; `ts-fixture/protocol/` is `tsfix-proto`, a package
with app, protocol and placer members that the tool builds (its app part has a project service, which a placer needs, and
imports `@retroplug/tracker/packageContributions` for the `projectServices` member's type); its own tsconfig puts it in `pnpm typecheck`. The target's DEPENDS covers top-level `ts/*.ts` only: a
real package with nested modules needs an esbuild metafile-derived DEPFILE. The render worker's fixture is `tsfix-render` (under `ts-fixture/render/`), and the CLI's render-with-packs checks are in
`tools/run-cli-ts-tests.sh`, on trackfix. A package's `retroplug.protocol.kinds` becomes the `kinds` part
(`js/kinds.js`, a global-code bundle that per kind imports its entries' runtime modules and registers them through
`__rp_registerKindItems`) and pack.json's `kinds` member (each entry less its module). It runs in the built-in script
contexts, which have no module loader, so the tool bundles every `@retroplug` import it makes, resolved through that package's
exports map (lsdj-launchpad's runtime imports `@retroplug/lsdj/playback/predict`), and refuses `zod`, `react`,
`react/jsx-runtime`, `lvgljs`, `lvgljs-ui` and the declaring kind's own runtime registry module (the part registers through the
registrar). The kinds part's fixtures are `packages/native/test/packs/kinds-fixture/` (hand-written: `kindfix` and its variants
`-engine-throws`, `-late`, `-missing`, `-nodes`, `-syntax`, `-taken`, `-throws`, `-twin`, `-undeclared` and `-unknown`) and
`ts-fixture/kinds/` (`tsfix-kind`, a package with an app part and a controller app's runtime that the tool builds), tested by
`PackKinds.test.cpp` (`[packs-kinds]`: the table, the pack list, Engines from construction, a late pack, another bundle, a
failed load, the built `tsfix-kind`), the UI's `packs-ts-fixture` case (the fixture's app is offered by the Launchpad menu's App
row, beside the built-in apps) and the CLI's legs (a kinds part claiming a built-in app is refused natively, naming the app and
its holder; `tsfix-kind` is refused nowhere). The protocol part's hand-written fixtures are
`packages/native/test/packs/protocol-fixture/` (`protofix` and its variants `-clash`, `-missing`, `-syntax`, `-throws` and
`-undeclared`), tested by `PackProtocol.test.cpp` (`[packs-protocol]`: the table, the pack list, every Engine, a refusal in one
Engine, a load under a live audio thread, the built `tsfix-proto`; the span-label case runs only in a `RETROPLUG_PROFILE`
build), and the CLI's protocol legs render mGB and trackfix with and without the pack,
byte-identical, and fail on any refused, faulted or `[script]` line. The script part's fixtures are
`packages/native/test/packs/script-fixture/`: `scriptfix` (built from devtest's pack) and its variants `-twin`, `-types`,
`-syntax` and `-nofile`, built by `retroplug-script-fixture-packs`; the script pack `n8` (`rp.n8.midi-policy`) is the one real package whose script part is built this way.
`PackScript.test.cpp` (`[packs-script]`, in `retroplug-packs-test`) tests both, and holds devtest's and n8's script
bundles byte for byte to the toolchain's. The loader's native test uses
`packages/native/test/plugin/pack-modules-fixture/` (`PackModules.test.cpp`: the loader and the guard), which, with the
bare-runtime case (the device-pack test slug is `graph/device-pack`), lives in `retroplug-classid-test`, which compiles
`SharedModules.cpp` itself.

**Tests never read the user's packs.** Every runner that starts a host binary sets `RETROPLUG_PACKS_DIR` to an empty
scratch folder, clears `RETROPLUG_PACK_PATH` and points `RETROPLUG_USER_CONFIG_DIR` at a scratch folder (so
config.json's `packs.development`, the saved Development packs, is not the developer's), unless the test names the
packs it loads: a UI test of packs names them in its record in `test-ui/_files.mjs` (`packs-ts-fixture.test.ts`), and
the CLI's packs checks are `tools/run-cli-ts-tests.sh`'s sections 8 and 10. The guard judges a pack module's static and
dynamic imports, not code it evaluates through `eval` or `new Function`.

### The pack archive

`retroplug_pack()` ([cmake/packs.cmake](../cmake/packs.cmake)) also declares `retroplug-<package>-pack-archive`
(the fixtures' `retroplug-consolefix-pack-archive` and `retroplug-trackfix-pack-archive` are declared the same way by
`_retroplug_pack_archive`; none for a platform with no pack folder), which
runs [cmake/pack-archive.cmake](../cmake/pack-archive.cmake) on the built version folder and writes
`build/packs/<id>-<version>.rppack`: `cmake -E tar --format=zip` of the folder's entries, `pack.json` at the root, with
`pack.lock` (a process's hold, never a pack's) left out, written beside the file and renamed over it. The target is
never in `all`: the tests and `pnpm test:cli-ts:packs` build it by name, and an older archive of a version bump stays in
`build/packs` (the harness names the archive it wants from the manifest's version, never scans). On Windows the
module's PDB (and, in Debug, its `.ilk`, `.exp` and `.lib`) likely sit beside the DLL and so go into the archive
([07](07-remaining-work.md#windows-archives-may-carry-the-pdb)).

`retroplug-packs-test` holds the archive and the installer (`[packs-install]`): `PackArchive.test.cpp` on crafted
hostile archives (a name that escapes, a Windows device name, a case twin, a symlink, an encrypted entry, a size the
central directory misstates, a zip64 total, a limit, a native part with no library for this platform) and
`PackInstall.test.cpp` on the staging folder and its lock (a crashed install's leftovers swept while a live one's is
spared), Now and Restart, the same version refused, a refused install leaving the data root byte for byte, the remove,
the `.rppack` `retroplug_pack()` writes and the three hooks' JSON. The TS side is `install-pack.test.ts`,
`pack-listing.test.ts` and `cli/pack-tool.test.ts` under `packages/retroplug/test`, and the editor's latency report
(`LatencyReport.hpp`) is `LatencyReport.test.cpp`.

**`test:cli-ts:packs` installs, it does not point.** Each run builds the two archives (`consolefix` and `trackfix`),
and the harness installs them with `retroplug-cli-packs pack install` into its scratch data root (`consolefix` first:
`trackfix` requires the `fixture` platform `consolefix` brings, and a live load in one process sees only what it has
loaded),
so the pack mode runs on installed packs and a case that needs another pack adds a pack path of its own (`packpath`).
Section 10 of `tools/run-cli-ts-tests.sh` runs in both modes: the TS fixture pack's archive installed and loaded, a
second version waiting for the next launch (and the settle that deleted the first), the same version refused, a remove
and the next launch's empty listing (`[]`), an archive with no `pack.json` refused and the data root compared before and
after, `--pack` standing in for an installed pack (`overridesInstalled`), reaching a session child, and `--pack` with no
folder exiting 2. It makes its archives with `pack-archive.cmake` itself, at the versions the cases need.

### The index client

`src/packs/index/` ([packages/retroplug/src/packs/index/](../packages/retroplug/src/packs/index/)) fetches the signed
index of downloadable packs and installs from it ([the design](../docs/downloadable-packs-part4-design.md), built in 4a).
`indexFormat.ts` reads the schema-1 index (an unknown field
and an archive under an unknown platform name are ignored, a `schema` other than 1 is refused), `indexTrust.ts` and
`indexKeys.ts` verify its Ed25519 signature over the exact bytes against the trusted keys, `fetchIndex.ts` fetches,
caches and refuses a rollback, `chooseVersion.ts` picks the version for this host, and `downloadPack.ts` streams,
checks and installs an archive. The web globals the client uses are declared locally (`webGlobals.d.ts`), since the
packages' runtime contract declares only `console` and the text coders and the device's runtime has no `fetch`. The
fetch itself is txiki's, which runs in every txiki host: its `tjs__lws_init` no longer asserts on a cookie-jar path, so a
runtime with none runs with no jar.

- **Where the index is**: `RETROPLUG_PACK_INDEX` (an `http(s)://` URL, a `file://` URL or a plain path to `index.json`)
  when set, else `https://tommitytom.github.io/retroplug-packs/index.json`; the signature is the same location plus
  `.sig`. A local location is read with `tjs.readFile`, never `fetch`. `http://127.0.0.1` archive URLs are accepted
  only when the location is not the default; otherwise every archive URL is `https://`.
- **Which keys are trusted**: `RETROPLUG_PACK_INDEX_KEY` (the base64 of a raw 32-byte Ed25519 public key) when set,
  replacing the list, else `PACK_INDEX_KEYS` (the live key's public half). An empty list refuses before anything is
  fetched. The private key is the user's secret ([the index repo](#the-index-repo)).
- **The cache** is in the packs' cache root, in folders that start with a dot, which no pack id can: `.index/signed`
  is one file, the base64 signature, a newline, then the index's exact bytes, written to a temp name and renamed over,
  so a reader never sees one index with another's signature; and `.downloads/`, where an archive streams to
  `<id>-<version>-<uuid>.rppack` (removed in a `finally`; leftovers older than an hour are swept at the next start).
  Every read verifies the cached pair again.
- **What a fetch does**: a pair whose signature does not verify is fetched once more with a cache-busting query (a CDN
  can serve an index and a signature from two publishes); a network or HTTP failure, an index over 8 MiB or a pair still
  not verifying falls back to the verified cache with an `offline` note, and with no verified cache is a refusal. An
  index whose `sequence` is below the verified cache's is refused. A download is refused above 256 MiB before it starts
  and as soon as the bytes passed the index's `size`, asks for `Accept-Encoding: identity`, and times out after 60 s
  without progress; its size and SHA-256 are checked before the installer, which is told the id and version
  ([02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)).
- **The CLI** is `pack search [text]`, `pack install <file.rppack|id[@version]> [--yes]`, `pack for-rom <file>` and
  `pack update [id]` ([09](09-cli-debugging.md#the-pack-command-and---pack)); `pack list`
  marks an update from the cached index and never fetches. Ctrl-C during an install lets the download's cleanup settle,
  waiting up to 2 s, since txiki's runtime free can crash on a file request still in flight.

#### The index repo

The index is published from its own repo, `tommitytom/retroplug-packs` (README and AGENTS.md there are the reference):
one `packs/<id>.json` per pack, a pull request's `check.yml` downloading each new archive and checking its size,
SHA-256, `pack.json` and libraries, an exact release-asset URL under the entry's `source`, and that a published version
never changes; a merge to `main` runs `publish.yml`, which builds `index.json`, signs it with the `INDEX_SIGNING_KEY`
secret of the `github-pages` environment and deploys both to Pages. `sequence` is `max(live + 1, now)`, with `--first`
(the repo variable `FIRST_PUBLISH`) for the first publish. Its tools are Node built-ins only (`npm test` there). The
format is written there (`tools/lib/format.mjs`) and here (`indexFormat.ts`), and a change lands in both.

**The fields part 5a added.** A version may carry three optional members, copied from its archive's `pack.json`:
`provides` (`{ platforms }`), `requires` (`{ platforms, packs }`) and `romRules`
([02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)); the schema stays 1, and an index without
them reads as empty. The index repo's `format.mjs` validates all three strictly (an unknown key, a duplicate id or a bad
rule fails, the rule paths prefixed `versions[i].`) and `check.mjs` fails a new version whose three fields differ from
its archive's `pack.json` on any platform it lists (absent equals empty, order kept; an archive whose `romRules` is
malformed is refused, never read as empty). `node tools/fields.mjs <archive.rppack>` prints the non-empty ones as JSON
to paste into a version (the README there has the shape). The client (`indexFormat.ts`) is the tolerant side: a
malformed `provides` or `requires` drops that version (and an entry left with none), a malformed `romRules` keeps the
version with its good rules only (`parseRomRules`, which also drops a console rule naming a platform the version does
not provide), and an unknown member inside `provides` or `requires` is ignored.

**`roms` in an index version** (part 6a-2): an optional `roms: [{ name, license }]`, the archive's `pack.json` projected
(the index repo's check holds it equal), so the install confirm shows a ROM's licence before anything downloads: a
`ROM: <name> (<license>)` row under the pack in the offer, `pack install <id>`'s confirm and Settings > Packs >
Available's details. The client parses it tolerantly, keeping the good entries.

**One grammar, two copies, one case file.** The rule grammar is `romRules.ts` here and `tools/lib/romRules.mjs` in the
index repo (a copy of its strict half). [`tools/fixtures/rom-rules/cases.json`](../tools/fixtures/rom-rules/cases.json)
holds the good rules and every bad rule with its exact problem text, and the index repo's
`test/fixtures/rom-rules-cases.json` is a byte copy of it; each repo's test holds its grammar to the file. **A grammar
change edits both grammars and both copies of the file together**: until the copies differ, each repo's own tests pass
alone.

**The parts tool checks a pack's rules.** `tools/build-pack-parts.mjs` loads `romRules.ts` (no imports, so esbuild
strips it to a module the tool imports) and checks the template's `romRules` against its `provides.platforms` before it
bundles any part, so a bad manifest fails first and leaves no `js/` behind; a good list is written through to the
stamped `pack.json` unchanged. The tool also refuses a pack whose `provides.nodeTypes` names a type outside
`rp.<id>.` (every part's types are held to that list). `romRules.ts` is a dependency of the parts step
(`cmake/packs.cmake`) and the SDK stages it beside the tool (`cmake/sdk/stage-sdk.cmake`). A pack with no TS parts
never runs the tool, so only the index repo's check holds its rules.

**A pack carries ROMs.** `roms` in `pack.json` ([02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time))
is held by `packRoms.ts` (no imports, so the tools transpile it as they do `romRules.ts`), and `retroplug_pack(... ROMS
<file>...)` (and `retroplug_pack_module`) defines `<target>-roms`, which runs `tools/stage-pack-roms.mjs` on every build
(an `add_custom_target`, so a ROM rebuilt outside CMake is picked up) before the parts and the module. The tool holds
the stamped `roms` to the grammar and to the `ROMS` files, copies them into `<version dir>/roms/` by file name, removes
what no entry names, then checks the folder (each file present, non-empty and at most 4 MiB, each licence file present).
It refuses, naming the pack: a listed ROM no `ROMS` file is named after, a `ROMS` file that was not built, one no entry
names, two of one name, `ROMS` with no `roms` member, and any grammar or file problem; a failed check removes `roms/`,
so no archive holds a partial set. A cart repo's CI builds its ROMs first and passes them; a ROM built in the same CMake
project is ordered with `add_dependencies(<pack target>-roms <target>)`. The SDK stages the tool and `packRoms.ts`
(`stage-sdk.cmake`). The index repo keeps a JS copy of the grammar, both held to one case file
(`tools/fixtures/pack-roms/cases.json`, `test/fixtures/pack-roms-cases.json` there); its check repeats the file checks
on the archive. `consolefix-cart` builds two generated ROMs (`cartfix.rpfix`, `cartfix-battery.rpfix`, written by
`cart/tools/make-rom.mjs`, since CMake cannot write a NUL byte) with its `LICENSE` staged as `roms/LICENSE`, and the
`approach-c` fixture carries one staged through the SDK. The proofs: `script/stage-pack-roms`, `packs/pack-roms`,
`packs/pack-rom-list`, `packs/pack-rom-copy`, `menu/pack-roms`, the UI test `packs-rom-pick` (a pick copies and loads,
the pack folder untouched) and `run-cli-ts-tests.sh`'s `pack roms` and `pack new` legs.

**Resolution** is `src/packs/resolve/` (pure but for the reader; [the
design](../docs/downloadable-packs-part5-design.md) sections 1, 2 and 4). `romRules.ts` is the grammar and `matchRom.ts`
the matcher over a `RomReader` (`memoryReader` in tests, `fileRangeReader`, which opens on its first read and is closed
by its caller, on disk; `cachingReader` remembers each `(offset, length)` so one head is read once across packs).
`resolve.ts` holds `packsForRom`, `installSet` and `missingPackOffers`; `context.ts` builds the `ResolveContext` from
this process (the pack platform, the registered platforms and the installed packs, **leaving a pack the host
refused out of `installed`**, so its platforms are not taken as provided, and listing it in `refused`: a pack on disk at
a version is never installed again at that version, loaded or not). `installSet` answers a set (providers first;
`installedAsked` when the asked pack is on disk and left out), a refusal (`<id> <v> is installed already` when nothing
is left to install) or a choice, and its refusals say why: an unfit provider gives its own reason, a pack that `requires
itself`, a cycle names its path (`a and b require each other`), `cart needs lib, and the index has no pack named lib`,
and a platform an installed provider's old version provides says `update <provider> first`. `downloadSet`
(`src/packs/index/downloadSet.ts`) installs a set in order and calls `onInstalled` as each member lands; a member whose
live load is refused stops the rest. `setText.ts` prints a set, `romHint.ts` is the could-not-load line
([09](09-cli-debugging.md#the-pack-command-and---pack)), and `SystemsStore.unopenedRom()` is the path the last build
read bytes of and no detector classified.

**The loader cancels a failed part's report without a timer.** `src/packs/loadPacks.ts` remembers a failed import's
reason (a `WeakSet` for objects, a `Set` the listener empties for primitives) and its `unhandledrejection` listener
cancels that report and forgets the reason, with no timer (how soon txiki dispatches depends on the host's pump, and a
0 ms timer fired first under the CLI's). An index install of a pack whose part throws used to print a bare stack; it now
reports the refusal.

**Live (4c).** The index is at <https://tommitytom.github.io/retroplug-packs/index.json> (Pages, workflow build type, no
custom domain; the `github-pages` environment deploys from `main` only). The key is Ed25519, made with the repo's
`tools/keygen.mjs`: the public half is `PACK_INDEX_KEYS` in `indexKeys.ts`; the private half lives in two places, the
user's backup at `/workspaces/.retroplug-index-key/signing-key` (0600 in a 0700 folder; an agent never reads it) and the
`github-pages` environment secret `INDEX_SIGNING_KEY`. **Rotation:** a new key ships in `PACK_INDEX_KEYS` in a RetroPlug
release before the old one is retired, so a client that has not updated still verifies until then.
**Publishing a pack:** a pull request adds `packs/<id>.json`, `check.yml` downloads and checks its
archives, the user reviews and merges, and the merge's `publish.yml` run signs and deploys (Mesen 0.1.0 was the first
entry, PR #1; the first publish was empty).

**The runners' default index.** Every test runner sets `RETROPLUG_PACK_INDEX` to a missing file under its scratch
folder, so a case fails at once, with no network, instead of reaching the live index; a case that wants an index sets
its own, and `test/packs/fetch-index` asserts the default is in force.

**`packs-ci`.** The index repo's `packs-ci` workflow runs on a schedule, on demand with an input naming a RetroPlug
commit, and on a pull request that touches `packs/`. For each index entry it checks out the entry's `source` at its
default branch, fetches the SDK of the chosen RetroPlug commit (by default the newest commit of RetroPlug's default
branch with a green `build.yml`) and runs the pack's own `tools/ci.sh`, Mesen first, handing its pack to the carts
that ride it (smsggdj, risa); a second job installs every entry from the live index, running `pack for-rom` on each
pack's ROM first, so the index's ROM rules are held to name the pack before it is installed. It took over what this
repo's `pack-index-live.yml` and its downstream jobs did (their pins became its dispatch input, `retroplug_commit`,
and `source_refs` for a cart branch). A change here to a path packs ride (sync, render, kit, the N8, the SDK
contract) gets a green run dispatched against its commit before it merges (AGENTS.md). RetroPlug's own proof that an
SDK-built pack loads is `build.yml`'s `sdk-fixture` job ([the pack SDK](#the-pack-sdk)).

**The tests.** The pure tier's `packages/retroplug/test/packs/` holds the client: `fetch-index`, `index-trust`,
`index-fixture`, `choose-version`, `pack-version` and `download-pack`, over a fixture index signed with a test key
(`indexFixture.ts`, served from a path and from a local HTTP server) and `cli/pack-tool.test.ts` for the commands'
parsing and output. `pnpm test:native host-fetch` proves `fetch` and `tjs.serve` complete on `retroplug-host` (the CLI,
standalone and SDL share its `TjsHostRuntime`; the UI host's is `test-ui/host-fetch-ui`). Section
10b of `tools/run-cli-ts-tests.sh`
(`pnpm test:cli-ts`, in both modes) runs the real binary's `search`, `install <id>`, `update` and `list` against the
fixture index (`tools/fixtures/pack-index/`, `make-index.js` and `serve.js`) by path and over HTTP, each on fresh data
and cache roots. The index repo's own checks run with `npm test` there.

**Part 5a's tests.** The pure tier adds `test/packs/rom-rules` (the grammar against the shared case file), `match-rom`
(the matcher, the readers and the bounds), `index-fields` (the three fields and what is dropped), `resolve` (matches,
sets, choices, the refusal texts, missing-pack offers), `download-set` (order, a refusal stopping the rest,
`onInstalled`) and `rom-hint` (the line, never fetching); `systems/store-add` holds `unopenedRom()`, and
`script/build-pack-parts` its 21st case (a good `romRules` written through, a bad one refused with its problem).
Section 10c of `tools/run-cli-ts-tests.sh` (in both modes, inside 10b's server and key) runs the binary: `pack for-rom`
on a printf-made cart ROM (cart match listed before the console's), a refused set install off a terminal with the data
root unchanged, `pack install <id> --yes` installing the fixture console pack and its cart pack in order, both loaded,
the terminal prompt answered under `script(1)` (Linux only), a session's could-not-load hint with and without a cached
index, and an index install of a pack whose TS part throws. `make-index.js` reads each pack's `provides`, `requires` and
`romRules` from the `pack.json` beside its archive. The CLI tier runs only on the Linux x64 CI job, so the prompt and
the printf ROMs are proven on Linux only.

**Part 4b's tests.** The pure tier adds `test/packs/pack-index-page` (the Available page's model: state text, age text,
rows, progress, updates) and `test/packs/pack-index-state` (`ui/app/packIndex.ts` against a local server: check, cached
load, offline, install, update, the one-download rule, the launch check's once-per-context flag). The UI tier adds
`test-ui/host-fetch-ui` (`fetch`, `tjs.serve`, `crypto.subtle` and file calls complete in the UI host),
`packs-available` (Check Now, the per-pack submenus, Install, the reasons), `packs-update` (Update to x.y.z on an
installed row) and `packs-launch-check` (the setting on in config.json, one check after the first mount, no
install). The three `packs-*` cases get their archives from their records in `test-ui/_files.mjs`; `packs-launch-check`
sets `checkUpdatesAtLaunch` there, which writes config.json before the host starts. Every runner strips
`RETROPLUG_PACK_INDEX` and `RETROPLUG_PACK_INDEX_KEY` from the inherited environment and sets `RETROPLUG_PACK_INDEX`
to a missing file under its scratch folder (a case that wants an index sets its own), so no case meets the user's
index or the published one; `test/packs/fetch-index` asserts the default is in force. **In a UI case, every await on real work goes through
`settle()`** ([`uiHarness.ts`](../packages/retroplug/test-ui/uiHarness.ts)), never a bare `await`: it pumps the host
while the promise is pending, where a bare await spends the file's 20000 loop turns and can crash the teardown. The
`[teardown]` case in `retroplug-classid-test` (`RuntimeTeardown.test.cpp`) frees a `TjsHostRuntime` with file reads,
a verify and a stalled fetch in flight and must not crash.

**Part 5b's tests.** The pure tier adds `test/menu/offer-state` (`pickProvider`, the retry's order),
`test/packs/offer-text` (`setInstallNotice`'s titles and `memberRows`), `test/menu/project-modals` (the `packOffer`
tree, the notice's `then`) and cases in `test/file-drop/route`, `test/file-selection/browse` (the open dialogs' extra
extensions) and `test/menu/available-install` (`decideAvailable`). The UI tier adds one slug per state, because a pack
installed live stays installed for the rest of its file and an index fetched stays cached: `packs-native-install` (a
console pack installs live and loads), `packs-rom-offer` (a dropped ROM nothing opens; a `.txt` raises nothing),
`packs-rom-offer-cart` (Load... on a cart ROM lists the cart's set before the console's), `packs-rom-lookup` (no cache
before the case: Look Up Online...), `packs-missing-offer` (the Missing Packs notice installs), `packs-cart-hint` (the
Suggested Pack row, Don't Suggest, Install...) and `packs-set-confirm` (Available's offer for a set). Each has
`stagesConsole` in `test-ui/_files.mjs`, staged with the `consolefix` and `consolefix-cart` archives, and the runner
writes the fixture ROMs `cart.rpfix` and `cart2.rpfix` (16 bytes each, `CONSOLEFIX_ROMS`) into the roms dir;
`packs-cart-hint` also has consolefix in `packs`, so it is on `RETROPLUG_PACK_PATH` and in `__MODE_PACKS__`.
`_packIndexFixture.ts`'s `serveIndex(entries)` serves a signed index over any staged archives (reading each
`pack.json`'s level, name, `provides`, `requires`, `romRules` and `roms`) and sets `RETROPLUG_PACK_INDEX` and its key;
`serveTsfixIndex` is a wrapper. **The test bundle and the app bundle hold separate pack indexes**, so a case that needs
the app to hold the index primes it through Settings > Packs > Available > Check Now (`checkIndexInApp`); serving the
index in the test alone leaves the app's offers empty.

**Known limits** of the index, resolution and the CLI's packs (accepted; the open work is in
[07](07-remaining-work.md#downloadable-packs)):

- Rollback protection lasts as long as the cache: clearing it accepts any signed index once. The cache is one file for
  every index location, so a test index replaces the real one's (and a cached loopback index marks no update in `pack
  list` without `RETROPLUG_PACK_INDEX` set).
- A ROM rule matches what a pack declares, not what its detectors do (a pack's own tests are what hold the two to
  agree).
- `pack for-rom` lists a console match only for a platform not yet provided, so a ROM an installed pack's detector
  misreads gets no offer.
- A pack marked for removal counts as not installed, so a set may download it again.
- The index and the client hold platform ids to `^[a-z][a-z0-9-]{0,31}$`; native accepts any printable id.
- Every CLI session child loads the launch packs (about 6 ms on the smallest session), and a session's refusals are its
  own stderr lines. A consumer repo has no pack list of its own: it names its set in `RETROPLUG_PACKS_DIR` and
  `RETROPLUG_PACK_PATH`.
- The index repo's `packs-ci` takes its SDK, by default, from the newest commit of RetroPlug's default branch with a
  green `build.yml`, so a run that starts before a change's own build is green tests the previous build; and an
  `RP_API_LEVEL` bump fails its live-index install until each pack republishes at the new level (a reminder, not
  noise).

### The pack SDK

`retroplug-sdk` (in no default target; [cmake/sdk.cmake](../cmake/sdk.cmake)) stages what a pack repo builds against
at `build/sdk/retroplug-sdk-<platform>/` and archives it beside the folder as a tarball
([its design](../docs/downloadable-packs-part3-design.md) section 1). The folder keeps this repo's layout, so the shared
CMake (`packages.cmake`, `packs.cmake`, `test-binary.cmake`) and `tools/build-pack-parts.mjs` run from it unchanged.
It holds the packages a pack compiles against (`node-sdk`, `graph-runtime` without its `src/script` half, `system`,
`n8-wire`, the `testing` helpers) and the TS of `tracker`, `core` and `dsp`, whole but for their tests (what
`PACK_BUNDLED` and `NODE_API` reach), the parts tool with `ts-options.js` and `depfile.js`, reflect-cpp as patched,
Catch2, `bin/retroplug-cli`, the licences (`LICENSE` and `licenses/`), a `package.json` naming this build's esbuild,
TypeScript and `@types/react`, `retroplug-sdk.json` (the commit and whether its tree was dirty, the API level, the
platform, the compiler, and the esbuild, TypeScript, `@types/react` and zod versions), `types/` and `templates/pack/`.
`types/` is the contract modules as generated declarations plus a `tsconfig.json` a pack's own extends
([tools/build-contract-types.mjs](../tools/build-contract-types.mjs): the union of `SHELL_IMPORTS`, `UI_IMPORTS` and
`CLI_UI_IMPORTS`, plus `PACK_IMPORTS` and `NODE_API`, emitted by the root's TypeScript, with react and zod mapped to
the pinned copies in the SDK's `node_modules`), so a pack typechecks its parts with nothing of this tree's sources in
reach. `pnpm typecheck` holds the generator to a proof
([tools/check-contract-types.mjs](../tools/check-contract-types.mjs)): the fixture packs' parts typecheck against
freshly emitted declarations, and a deleted declaration must fail the same program.
[cmake/sdk/stage-sdk.cmake](../cmake/sdk/stage-sdk.cmake) is the list, and a file a pack's build needs that it lacks
fails the out-of-tree build.

**Approach C.** `tools/fixtures/approach-c-pack` (id `approach-c`) is a TS-only pack shaped as the
template with no native part: built out of tree by the SDK's own CMake functions and parts tool, typechecked against
the SDK's declarations, loaded by the SDK's CLI with its app part run there. It bundles core's node API and dsp's
packing from the SDK's source and imports the host's kit jobs, kit chain and N8 bridge. Its `tools/ci.sh` is a step
of `build.yml`'s `sdk-fixture` job, so every build runs it.

A pack repo's root CMakeLists.txt calls `find_package(RetroPlugSDK)` ([its
config](../cmake/sdk/RetroPlugSDKConfig.cmake)) and `retroplug_package(<name> DIR <folder>)`.
[cmake/toolchain-settings.cmake](../cmake/toolchain-settings.cmake) holds the settings the root and a pack share (C++20,
the static MSVC runtime, `NOMINMAX`, `/Zc:__cplusplus`, `-z noexecstack`), and
[cmake/warning-flags.cmake](../cmake/warning-flags.cmake) the strict MSVC level (`retroplug_strict_warnings`: `/W4`,
`/WX` unless `RETROPLUG_WERROR` is off, the `/wd` list, `_CRT_SECURE_NO_WARNINGS`).
`packages/native/cmake/warnings.cmake` applies it in tree; the SDK's config defers a call that applies it when a pack
repo's configure ends, to every package's targets, every pack module and every test binary (`RP_TEST_BINARY_TARGETS`),
so a pack that builds clean on its own builds clean here.

`build.yml` uploads each platform's archive as the run's `retroplug-sdk-<platform>` artifact (kept 90 days), and its
`sdk-fixture` job (after `linux`, on ubuntu-24.04, Linux x64 only) proves that a pack built from the SDK alone loads
and runs. It unpacks the run's linux-x64 SDK with
[templates/pack/tools/fetch-sdk.sh](../templates/pack/tools/fetch-sdk.sh) (`RETROPLUG_SDK_ARCHIVE`), and
[packages/native/test/packs/console-fixture/tools/ci.sh](../packages/native/test/packs/console-fixture/tools/ci.sh)
builds the console fixture's packs (`consolefix`, `consolefix-cart`, `trackfix`) and `consolefix`'s Catch2 binary out
of tree against it (the fixture's `sdk/CMakeLists.txt` is a standalone project that finds the SDK and adds the
fixture's own `CMakeLists.txt`), runs that binary and the fixture-console, menu-model and node-rig CLI tests
(`tools/fixtures/ts-harness-console/tests`) through the SDK's `retroplug-cli` with the out-of-tree packs on the pack
path, and writes their `.rppack` archives; the job then scaffolds and builds the pack template (below) and builds
Approach C (above). A change here that breaks the pack contract, or an SDK missing a file a pack needs, fails here.
Whether the published packs still build and pass against a new SDK is the index repo's `packs-ci`
([the index repo](#the-index-repo)), not a job of this repo's.

**A public cart.** A cart whose repo is public (smsggdj's, `tommitytom/RetroPlug-smsggdj`, and risa's,
`tommitytom/RetroPlug-risa`) holds
its pack at the root, built and tested by its own CI on all four platforms against the SDK its `sdk.json` pins and the
Mesen release its `mesen.json` pins, and released from a `v*` tag as one archive the index lists under every platform.
`mesen.json` is `{ repo, version, sha256: { <platform>: <hex> } }` (the index's hashes), fetched with no token by the
cart's `tools/fetch-mesen.sh`. The index repo's `packs-ci` runs the cart's `tools/ci.sh` against the chosen SDK and the
Mesen pack its run built first; RetroPlug pins no cart and builds none. A cart whose tests need files no repo may carry
(risa's ROMs and saves) reads them from a local resources tree through `-- --resources`, its `tools/ci.sh` allowing
each such file its count of skips, so its CI and `packs-ci` run its public set and the full run is by hand (the
cart's repo says when).

**A private cart.** A cart whose repo is private (BlipToaster is the one today) keeps its pack in `retroplug/` (the
template's in-repo layout), and its own CI builds and tests the `.rppack` against the SDK its `sdk.json` pins (and the
Mesen release its `mesen.json` pins, for a cart on Mesen's consoles), with a scheduled check of its own against the
newest green SDK. A release is a private GitHub release. The user installs the archive with Settings > Packs > Install
from File (or `retroplug-cli pack install <file>`), or lists a local build under Development Packs (`--pack`,
`RETROPLUG_PACK_PATH`). It has no index entry, and so no `packs-ci` run, because the index repo's CI logs are
public; RetroPlug's dev tools that need it build it from a local checkout (`tools/bliptoaster-pack.sh`,
`BLIPTOASTER_REPO`). Its known limit: the Suggested Pack row and the Missing Packs offer read the index, so they cannot
find it; a project naming it shows the pack missing with no download offer (its Install from File... still installs the
archive).

**What a test in a pack repo calls.** A pack's tests import `retroplug-cli`, whose declarations are
[cli/sdk-types.d.ts](../packages/retroplug/cli/sdk-types.d.ts) and which `pnpm typecheck` holds to the runtime exports
([sdkSurfaceCheck.ts](../packages/retroplug/cli/sdkSurfaceCheck.ts)). The file is hand-written but for the marked region
at its end, the types that are exactly their source's: [tools/gen-sdk-types.mjs](../tools/gen-sdk-types.mjs) lists them
by source file and copies each from its JSDoc, so their comments are edited in the source (`pnpm gen:sdk-types` writes
the region, which is committed, and `pnpm typecheck` refuses it stale). The generator refuses a type that names
something the file does not declare, or that has no `Exact<>` line in `sdkSurfaceCheck.ts`. The `.d.ts` is the
reference, and the calls and types added for the cases that moved out of this repo are:

- `MemoryRegion`, the values `readMemory` takes (the native `rp::MemoryType`), and `FrameData`, one video frame's XRGB
  pixels.
- On the backend: `configDir()` (a fresh folder per test file under `retroplug-cli test`), `readState(id)`,
  `readSram(id)`, `readRam(id)` (published snapshots, race-free where `readMemory` is a live debugger read),
  `writeSram(id, offset, bytes, expect?)` (applied between blocks, compare-and-set with `expect`) and `getFrame(id)`.
- `SystemView` and the systems store's `view()` (each live system's id, platform, core, ROM path, battery flag and
  roles), `duplicateSystem(id)`, `setGain(id, db)`, `readSram`, `readRam`, `writeRam`, `saveSram(id, path)`,
  `newSram(id)`, `setPpq(ppq)`, `systemCount()` and `buildTarget()` (the target the host was built for, which says
  which bit-exact baseline it can be held to).
- `renderBlocks(outputs, blocks)` with `RenderBlock` and `RenderBlocksResult`: renders blocks as a DAW hands them
  (per-block MIDI at frames, transport, locates) and returns planar lanes and the host MIDI out; it throws on a refused
  request, and under the CLI on a block carrying `controller` messages, since the CLI has no control surface.
- `project.newProject()`, `project.setAudioRouting(mode)` and `project.setMidiRouting(mode)`, with the `AudioRouting`
  and `MidiRouting` names.

The CLI also serves `@retroplug/ui/contribution`, `@retroplug/ui/menu` and `@retroplug/ui/format` (`CLI_UI_IMPORTS` in
[scripts/lib/contracts.mjs](../packages/retroplug/scripts/lib/contracts.mjs)), plain TS with no React, so a pack's `ui`
part imports under it and a pack's UI test runs on the CLI, and a test composes the menu too (`menuModel`). The app's
shared-module set carries them too, so the same `ui` part resolves them in the UI host. `@retroplug/ui-react` stays the
UI host's alone.

**The pack template.** [`templates/pack/`](../templates/pack) is a whole pack repo with `__ID__` placeholders: a native
ring-modulator node (`rp.__ID__.ring`) with its Catch2 test, an `__ID__` role declared as the audio insert that puts it
on a system's mix (`retroplug.inserts` in its `package.json`), two System-menu rows, a `retroplug-cli` test that proves
the effect by audio, `tools/{fetch-sdk,ci,sign-pack}.sh`, a CI workflow and a README. The SDK carries it, and its CLI
scaffolds it with `retroplug-cli pack new <id> [dir]` ([spec/09](09-cli-debugging.md)), writing the `sdk.json` that pins
the SDK's own commit (the template ships none). Inside an existing git repo the scaffold goes to `retroplug/`, without
the template's `.github/`, and a pack repo's own CI job runs there with `working-directory: retroplug`. Two checks hold
it: `tplcheck` (`retroplug-tplcheck-test` in `test:plugin`) instantiates its `native/` in the build tree with the id
`tplcheck`, and `sdk-fixture` scaffolds a pack from the run's SDK (`retroplug-cli pack new`), requires its `sdk.json`
to name the run's commit, and runs the scaffold's own `tools/ci.sh` against that SDK.

**`retroplug-cli test` times a hung file out.** A test file's harness holds its session open from its first `test()`
until it has reported (`__rp_holdTestFile`, which only the CLI binds), past the pump count and deadline that bound a
plain session. A file still running after `--timeout <seconds>` (600 by default) is killed and fails by name
([spec/14](14-hosts-harnesses.md#retroplug-cli-as-a-test-harness)).

**`retroplug-cli test` counts skips.** Each test file's child writes `{passed, skipped, failed}` to the file
`RP_TEST_RESULT_FILE` names, and the command totals them (a serial run's output is inherited, so parsing it would miss
them): the summary reads `N case(s) skipped`, and a file that failed still counts what it skipped. `--fail-on-skip`
fails the run when a file skipped any case, and `--allow-skip <file>=<n>` (repeatable; `<file>` is the name without
`.test.ts`) lets that file skip up to `n` cases, as `skip-baseline.json` pins a file's count here. A name that matches
no file is noted on stderr, and `--allow-skip` without `--fail-on-skip` is noted as having no effect. A pack repo's CI
runs the fixture-gated cases that way: skipping where the fixtures are absent is allowed by count, and any other skip
fails.

**Known limits** of the SDK (accepted; the open work is in
[07](07-remaining-work.md#downloadable-packs)):

- A pack repo's SDK is a workflow artifact kept 90 days, so a pin older than that needs its run re-run.
- `--script-from` copies the toolchain output a configured product builds, while an SDK repo runs the toolchain
  through the parts tool; the two give the same bytes only while the toolchain names its source after the pack's id.
- The authoring tools and example sessions bundle against the shell's tree (the `desktop` list), and they run
  `retroplug-host` with no `RETROPLUG_PACKS_DIR`, so they read the user's installed packs too (it works; no tier
  exercises it).

### The fixture console (`consolefix`)

RetroPlug's own tests ride no outside console pack: a case that needs some console, a construct-time field, a
publishing param or an output split builds on `consolefix`, a two-voice square-wave console with a 16-byte ROM format
of its own (`.rpfix`), a 32-byte battery, a savestate, a 16-byte RAM mirror, a framebuffer, a MIDI passthrough protocol
part, one live, one construct-time and one publishing field, and a speed knob (`pace`: `exact` or `fast` on the node,
`auto` too in the role, listed in its descriptor's `speedKnobs`; the core reports it as the counter `consolefix.pace`
and neither value changes what it renders). It also carries what the shell's C++ cases need of a console RetroPlug
owns: a channel tap (modes 0 mix, 1 split, 2 splitRef, 3 voices), one counted ingress queue that MIDI
and raw core bytes share and the block consumes, an audible button 0, the applied gain read back, a 512 KiB state
ceiling, a whole debug target (`ToneDebug`), a kept ROM name and a `LICENSE`, and its heap twin (id
`consolefix` at `0.1.0`), the heap test's module (`packages/native/cmake/tests.cmake`). Its native part, the TS-only
cart pack
`consolefix-cart` (platform `fixture`, loaded live after `consolefix`) and the three ROMs are in
[packages/native/test/packs/console-fixture/](../packages/native/test/packs/console-fixture/README.md), whose README
holds the ROM format and the commands that write the committed bytes. It is not a demo and not a template for an
outside pack.

The shell's tracker features have a fixture-free vehicle too: **`trackfix`**, a TS-only pack beside `consolefix-cart`
(`packages/native/test/packs/console-fixture/tracker/`, platform `fixture`, built by `retroplug-trackfix-pack` and
archived as `build/packs/trackfix-1.0.0.rppack`, which the CLI's pack mode and `PackInstall` install). Its ROMs are
generated at build time (`make-rom.mjs --tracker`; nothing binary is committed) and set the console's **tracker flag**
(ROM flags bit 1), which turns on a boot latch in RAM, a play toggle on button 0, a battery the core never writes and
the 68-byte `RPFXST02` state (the README's "Tracker ROMs" holds the rules). On it trackfix puts a song catalog whose
working song lives in work RAM (as smsggdj's does, so the song request, the owed Recent row, the close prompt's song
item and the reset carry have a vehicle), a patch asset list with action-cycler rows and ROM patching, render hooks, a
`trackfix-sync` metronome node the host transport drives, and the Songs and Patches menus with a debug overlay. It also
carries the hooks only smsggdj's cart implemented, so the shell's paths for them have a vehicle: a **busy byte**
(battery 26, read by `isBatteryBusy`, the cart mid-way through a multi-block save: the shell's Save waits it out), a
**groove bit** (bit 7 of the note byte, in RAM 15 and in each slot, part of a slot's identity) that `isPlaybackDrift`
treats as what playback rewrites while the **play toggle** (RAM 1, reported as the image's `playing`) runs, and a
construct-time `Tap Layout` row in the instance menu, built only for a ROM titled `TRAKFIXL`, over the console's
`layout` field (a change rebuilds the system and the open menu follows it to the new id). The fixture core writes
neither byte (it reads only bits 0 to 6 of the note); a test sets them. It registers tracker's NES DMC kit format under
its own id (`nesDmcKitFormat("trackfix")`, held by `trackfix-kit`), so a pack-registered format reaching
`compileKitFormat`, the slot re-assembly on the real engine and the kit externals of a real built part have a
vehicle; a ROM titled
`TRAKFIX0` is its unsupported build (`isVersionSupported` answers false for that title alone, the console itself
refusing any ROM version byte but 1), which holds the `(Unsupported Version)` row; and `trackfix-overlay` toggles
the views part's overlay with no ROM of LSDj's or risa's. A test reaches it through `test/_trackfix.ts`
(pure tier), the runner's fixture route (`packs: ["consolefix", "trackfix"]` in `test-native/_files.mjs`) or the
same `packs` in `test-ui/_files.mjs` (UI).

It ships nowhere. Its targets are `EXCLUDE_FROM_ALL` (`packages/native/cmake/tests.cmake`), so a plain
`cmake --build build` does not build it: `retroplug-consolefix-pack`, `retroplug-consolefix-cart-pack` and
`retroplug-consolefix-test` (the core's own Catch2 cases) are built by name, and the runners that need it say so when
it is missing. It is in no product list and never staged beside a binary: a test puts
`build/packs/consolefix/1.0.0` on its pack path or loads it with `loadPackNow`, and `build.yml`'s `sdk-fixture` job
builds it out of tree from the SDK alone ([the pack SDK](#the-pack-sdk)). A test opts in per file, and the pack modes
load it for every file:

- `test-native/_files.mjs` holds one record per slug; the files with `packs` (`param-republish`, `app-construct-edit`,
  `stage-node-midi`, `app-empty-sav` among them) get the pack on `RETROPLUG_PACK_PATH` and in the bundle's
  `__MODE_PACKS__`; under `--packs` `consolefix` is the mode's one pack, on every file's path; the `packless/` files
  load it themselves and take only the defines (`CONSOLEFIX_ROMS` and the pack folders, from `_defines.ts`).
- `test-ui/_files.mjs` holds one record per slug: `packs` (the packs a slug has on its path) and `mustLoad` (the packs
  the host must have loaded, `packs` by default, which a pack refused by design is not in): `audio-routing-pins`,
  `files` and `packs-settings` name `consolefix`; under `--packs` every slug gets it but the `stagesConsole` ones,
  which install or stage it themselves. Each runner checks at start that every record names a test file, and exits 1
  naming the slug when one does not.
- `retroplug-cli`'s legs (section 9b of `tools/run-cli-ts-tests.sh`), `sdl:smoke` and `reaper:two-instances-pack` use it
  too ([spec/14](14-hosts-harnesses.md)), and `tools/run-sanitizer.sh` builds it for the live-load case.

The shell cases that only rode a NES ride mGB instead (`app-cores`, `capability`, `cli-timeline`, `write-ram`, the
Node addon's parity ops, `ui-services`), with a Game Boy sample-rate case (`audio-sample-rates-gb`) beside them.

### Not yet built / deferred

The build declares `clap`, `vst3`, `vst2`, `au`, and `jack` (the `dpf_add_plugin` call in
[packages/native/CMakeLists.txt](../packages/native/CMakeLists.txt)); AU is gated by DPF to macOS. Only
**LV2** is not built — its out-of-process DSP/UI split doesn't fit RetroPlug
([07-remaining-work.md](07-remaining-work.md#deferred)).

## The packages

Every package under `packages/` is a workspace package: `@retroplug/<name>`, `private`, type `module`, a
`package.json` whose `retroplug` member carries the contributions its language builds, and (where it has TypeScript) a
`ts/` tree with a `tsconfig.json` that extends [tsconfig.base.json](../tsconfig.base.json). The members are `native`
(a C++ target and the `extern "C"` entry a product registers it by, [cmake/packages.cmake](../cmake/packages.cmake)'s;
`system`'s names a target and no entry: a contract, not a node set), `script` (a device script pack),
`app` (`ts/app.ts`, the module default-exporting `definePackage({ roles, romProviders, trackerIntegrations,
kitFormats, embeds, projectSections, projectServices, configSections, controllerApps })`: core's contract declares
`roles`, `romProviders`, `embeds`, `projectSections` and `configSections`, and the declaring packages' augmentations
the rest, dsp's `kitFormats`, tracker's `trackerIntegrations` and `projectServices`, the launchpad kind's
`controllerApps`) and `protocol` (`ts/protocol.ts`, the module default-exporting the package's
`DefinedNode`s, beside each node's `type` and span `label` and the role kinds it places; a package with no node names
no module and lists only `apps`, the runtime halves of the controller apps whose control-plane halves its `app` module
contributes). A package may have any combination; a manifest naming no member at all is refused at configure for a
package CMake registers through `retroplug_package` (the product list's, the SDK's, a device build's extras). `tracker`
carries no `retroplug` member and `testing` only a `native` target with no entry (`retroplug-testing`, the test
helpers' headers), so both are added as libraries only: tracker is a module library no product lists, and testing is a
devDependency of every package with tests. The mechanism's design is the F1 design's
([modular-graph-phase-f1-design.md](../docs/modular-graph-phase-f1-design.md)).

A package may also name the RetroPlug packages it uses in `retroplug.requires` (what its code and build use) and
`retroplug.devRequires` (what its tests use), flat arrays of `@retroplug/<name>`: what a pack repo declares in place of
`workspace:*` dependencies, which nothing outside this workspace resolves. The boundary check, the configure's
declaration reader and the build order read them beside `dependencies` and `devDependencies`, and the TypeScript check
holds `devRequires` apart from `requires`. Inside the workspace the root's `.pnpmfile.cjs` links each as a `workspace:*`
dependency ([Build gotchas](#build-gotchas)).

**A product starts a pack's provider only when it names it.** A manifest entry with a `provider` (and, where the pack
has a facet, an `rpc`) is a device service the pack's desktop target holds, and `retroplug_product(<target> PACKAGES ...
PROVIDERS <package>...)` is the product's half: the packages whose provider it starts, in the order it names them
(started in that order, stopped in the reverse, their facets mounted in it), generating `rp_product_providers.hpp`
(`rp_start_providers`, `rp_restore_providers`, `rp_stop_providers`, `rp_wake_providers`, `rp_register_package_rpc`). The
list is EXPLICIT and it is the product's own, not its package order: the package list is `core launchpad ... n8 ...` and
every product that has a control surface names `n8 launchpad`. The product calls `rp_wake_providers` once per frame;
that is the pump that writes what the audio thread queued, so a provider that paints is silent without it. The default is
NONE, because a provider opens ports and runs threads, so the package list alone adds node types and links no port
library; a duplicate is refused, and an item may not carry both `entry` and `provider` (a product that listed the package
without naming it would silently lose its node type). Today `retroplug-sdl` names `n8 launchpad` (it uses
`MidiStream` itself), the CLI and the headless host name `PROVIDERS n8 launchpad midi` (they mount the stream's facet
as a provider), the plugin names `n8` alone (its MIDI seam caps a message at 4 bytes, so no SysEx fits), and
`plugin.cmake` refuses, at configure, a plugin target linked to `retroplug-launchpad-desktop`. A test binary that is a
product takes the same argument.

**The registries are seeded by generated modules, and live.**
[packages/retroplug/scripts/lib/packages.mjs](../packages/retroplug/scripts/lib/packages.mjs) writes the shell's
`src/generated/{packages,consoles,protocol,scriptNodes,placers}.ts` from a product list (`retroplug.products.<name>` in
the root [package.json](../package.json)): `packages.ts` concatenates each package's `app` contribution, `consoles.ts`
each package's `retroplug.consoles` module (its console descriptors and the physical carts one of them can drive, kept
apart from the app because the planner reads them and must carry no role schema), `protocol.ts` seeds the live protocol
registries `buildGraph` and the stores wire a role through, which a pack's protocol part adds to (the paragraph below on the live protocol registries), and seeds the kind data table (`kindDataRegistry`; [04](04-roles-protocol-nodes.md#a-packs-items-for-a-contribution-kind)), `scriptNodes.ts` is the script-node
bundle's entry, in span-label order, `placers.ts` each package's `retroplug.protocol.placer` module,
`ui/generated/menus.ts` is each package's `retroplug.ui` module in product order (its `defineUi({ rows, menus, trackers,
services, actions })`: the menu contributions, the UI services and the app actions the key maps dispatch, imported only
by the UI), `ui/generated/views.ts` each package's `retroplug.views` module (the views, imported only by the shell's
view slots), and `cli/generated/tools.ts` is each package's `retroplug.cli` module in product order (the CLI tools,
imported only by the dispatcher).

Each list is a live registry (`packages/retroplug/src/contributions/registry.ts`): the generated modules hold no
lists and no checks, only one `commitContributions` call each, which seeds the hand-written registries
(`src/contributions/{consoleRegistries,placerRegistries,appRegistries}.ts`, `ui/contributions/uiRegistries.ts`,
`cli/contributions/toolRegistries.ts`) in product order. A registry only grows, a commit is all or nothing across
registries, and every seeded registry's check runs at every commit, so a contribution committed later (a pack's,
[downloadable-packs-loading-design.md](../docs/downloadable-packs-loading-design.md)) is held to what a built-in one
is and reaches the stores, the menus, the views and the CLI. The console lookups and other derived lists are rebuilt
on the commit counter (`derivedList` keeps a list's identity across a commit that does not change it), the project and
config stores adopt sections and services at their next read (`adoptContributions` publishes at once, on the project
channel too, and a project service whose `create()` throws when adopted is warned about and skipped), and the app
re-renders on the counter; the grid remounts a tile only when the tile views change (`SystemGrid` keys `EmulatorTile`
on `tileViews().length`). The UI bundle's seam is `__rp_commitUiContributions`, which commits by registry name
(`commitByName`). A shell module reads a registry through its facade (`src/contributions/app.ts`,
`src/contributions/placers.ts`, `src/consoles.ts`, `ui/contributions/menus.ts`, `ui/contributions/views.ts`, and the
CLI's `cli/tools.ts`), which import the generated seed, never the generated module directly; `src/graph/directGraph.ts`
is the one exception, importing `../generated/packages` only for the contribution kinds' load-time side effect (M2d
makes the kinds live). `src/generated/apiLevel.ts` is `RP_API_LEVEL` read from `rp_pack.h`.

The protocol tables are two more: `protocolNodesRegistry` (every declared node, wired or not) and `roleNodesRegistry`
(`{ kind, node }`) in `src/contributions/protocolRegistries.ts`, seeded by the generated `protocol.ts` in span-label order and
read through `protocolNodes()`, `roleNodes()`, `declaredNodeTypes()` and `protocolSpecOf()` (`graph/protocolNodes.ts`,
rebuilt after each commit). Their checks are `graph/protocolSpec.ts`'s, run at every commit over the whole staged list, so
the product's own tables pass through the rules a pack's do; the generator keeps its build-time checks beside them.
The kind tables are three more (`kindDataRegistry`, `kindItemsRegistry`, `contributionKindsRegistry`, in `src/contributions/kindRegistries.ts`), seeded by `protocol.ts` and `packages.ts` and read through `kindData()` and `declaredKind()`; a pack's kind items join them at its commit.

**Every list but `desktop` gets its own tree**, and its own bundles (the control plane and the React UI as one
shared module set, plus the script nodes and the render worker): `generate({ product })` (the
CLI's `--product` with `--build-dir`, or `--products-dir` for the typecheck's tree) writes
`build/products/<name>/packages/retroplug/{src,ui}/generated/` (`plugin`'s and `packs-host`'s), in the shell's shape,
with a `tsconfig.json` over it that `pnpm typecheck` runs for every list but `desktop`
(into `packages/retroplug/.products/`, so the typecheck creates no `build/` for a build to mistake for a configured
tree); the shell's own tree (generated from the `desktop` list) is the one CLI tree there is. The shell's sources
read their `../generated/*` modules through esbuild's `onResolve`
([tools/product-generated.js](../tools/product-generated.js)): a bundle built for a product answers those relative
imports with the product's file. A product list is validated as the `desktop` list is, and it must be a SUBSEQUENCE of
the `desktop` list, in its relative order; its script-node span labels are its own positions (the plugin and the
desktop both number their six script nodes 16 to 21; the carts' sync nodes are their packs' and take their labels at
load). **The `desktop` list** (`retroplug.products.desktop`) is the union and the reference every other list is held
to, in both languages: the shell's own tree (`src/generated`, `ui/generated`, `cli/generated`) is generated from it,
so the typecheck and the pure tier see every package, and `retroplug-node`, `retroplug-render-host-test` and the test
binaries that take the whole list name it (`RP_DESKTOP_PACKAGES`). **`desktop` and `plugin`** are the shipped lists:
every package either names ships, and any other console reaches them as a pack, never linked. No product list
carries a cart (`bliptoaster`, `smsggdj`, `risa`): all three live in repos of their own and none is in this tree, so
the pack modes build on the `desktop` and `plugin` lists themselves. The desktop's run also writes the typecheck
paths:
`tsconfig.host-modules.json` (each host module's declaration file, which a package with a `retroplug.host` declaration
extends) and `tsconfig.paths.json` (the same entries plus the shell's own aliases, from `tsconfig.aliases.json`: a
child's `paths` REPLACE its parent's, so the shell's program needs one file carrying both). The product list is the
**dependency order and the registration order both** (a package before the ones that use it, the shell last), and only a
ROM provider's place in it is behaviour: the providers run in that order, and the first to match a ROM fixes a system's
role-list order. A tracker integration's marker role is in that list too: a load moves the marker today's ROM earns
ahead of a stale one, so `resolveTracker` takes the first placed marker in the SYSTEM's own role order, and the
product order decides only when the ROM earns neither (`RoleRepair.suggestedFirst`,
[trackerRegistry.ts](../packages/retroplug/src/trackerRegistry.ts)). A role's kind and a kit format's id are otherwise
looked up rather than sequenced (one package's roles interleave another's without consequence), so for those a
duplicate is the hazard: the registry's check refuses a role kind, a kit format id or a marker role declared twice,
each with its own message. The generator itself refuses a list that puts a package before a dependency, a
dependency the product does not carry whose contribution would be lost, a dependency on the shell, a duplicate product
entry, a node type or span label declared twice, a label that is below 16 or leaves a gap, a role naming a node no
package wires, a manifest that names a missing module or one its `exports` do not publish, and a contributing package
the shell does not declare. A package's `retroplug.embed` entry (the bytes a product bakes in) is paired at load with
the `embeds` declaration its **app module** makes (`{ id, label, platform }`): the registry's check refuses a manifest
entry no app module declares, a declaration no manifest bakes in (or one whose halves are in two packages), an id
declared twice and a platform no console registers, each naming the package(s). A protocol node whose core must CAPTURE
its serial out declares, in the manifest, what the core's capture should do in each of the cart's sync modes: `capture:
{ "midiOut": "drive", "masterSync": "listen", ... }`, each value `"off"`, `"listen"` or `"drive"`. The generator refuses
a capture that is not an object of mode: capture, a value that is none of the three, and a capture on a node that is not
wired (no `midiIn` and no `writes`), on a node with no `out`, or on one whose `out` no package declares or declares no
`serialOut`: a capture whose bytes nothing decodes would clock a core for nothing. The generated modules and both path
configs are gitignored, and `retroplug-ts-packages` writes them only when their content changes. Six targets depend on
it, so they exist before the first esbuild run of a fresh checkout: the app modules, script, render-worker and CLI
bundles, the example sessions and the CLI SDK assets. The root `pnpm typecheck` script runs the generator before any
package's `tsc`, so a checkout with no generated file typechecks (CI's order is install, typecheck, build). A package
that lists examples, or declares a host module the UI's surface owns, must have a `tsconfig.json` whose parsed `extends`
names `../<shell>/tsconfig.host-modules.json` (the generator refuses one without: the shell's program compiles
`../*/examples`, and a `.tsx` resolves `react` and `react/jsx-runtime` only through those paths; naming the file in a
comment is not extending it); a package with `retroplug.host` declares each host module it imports, and the generator
and rule 3 both hold the declaration to the one shell-owned list,
[host-modules.json](../packages/retroplug/host-modules.json): five modules over two surfaces, `retroplug-cli` for `cli`
and `react`, `react/jsx-runtime`, `lvgljs` and `lvgljs-ui` for `ui`. That list's `surface` is enforced too: a host
module is importable only from the files its surface owns, which is the package's `examples/` and `ts/cli/` for `cli`
and its `ts/ui/` for `ui`, and rule 3 refuses one imported from an app, protocol, console or test file, saying which
surface the module belongs to. Rule 3's other half is where a package's React may live: a `.tsx` is admitted only under
the package's `ts/ui/` tree, and automatic JSX makes it a use of `react/jsx-runtime` with no specifier, so a package
with one declares that module.

**The host contract.** The three TypeScript surfaces build a host for their hooks and tools from
[core/ts/host.ts](../packages/core/ts/host.ts): `Host<G>` is an object of named groups (`files`, `png`, `kits`,
`systems`, `songs`, `liveSongs`, `emulator`, `dialogs`, `devices`, `process`, `views`, `project`, `config`), and a
hook or a tool names the groups it uses. The UI's host offers ten of them, the CLI's six (`files`, `png`, `kits`,
`devices`, `process`, `songs`; `cli/cliHost.ts` builds it per tool run), and the render worker's two (`emulator`,
`files`); asking a surface for a group it lacks is a `tsc` error, which is what makes a surface's abilities its type.
`packages/ui/ts` holds the menu model and the contribution types the UI and the package menus share
(`@retroplug/ui/menu`, `@retroplug/ui/contribution`).

**Fixtures are a package's, published for tests by name.** A cart's synthetic ROM images live in its `ts/fixtures.ts`
and a manifest that publishes them names the subpath `./testFixtures`, never `./fixtures`: the name says what it is,
and the boundary check still sees the file as the package's source (it is outside `ts/test`, so it may use no
`devDependencies`). The shell's own tests ([test/systems/fixtures.ts](../packages/retroplug/test/systems/fixtures.ts))
re-export the ones they share, so a store or menu test keeps one import.

**The shell imports contracts, not carts (rule 9).** The boundary check judges the app shell's three own trees, `src/`,
`cli/` and `ui/`, each against an explicit list of the `@retroplug/*` specifiers it may import, each entry with the
reason it is a contract rather than a cart. `src/` and `cli/` share `SHELL_IMPORTS`: core's contract modules
(`systemRoles`, `consoles`, `graphDocument`, `midiRouting`, `romParameters` and the rest), the tracker contract
(`songCatalog`, `assetCatalog`, `trackerIntegration`, `projectService`, `trackerRender`, `workingSongBlob` and its
package-contributions shape), dsp's kit contract, WAV codec and package-contributions shape, and the test harness; no
controller module, since the shell names no controller. `ui/` has a list of its own, `UI_IMPORTS`, because the kit
and the view contract are the UI's alone (no `src/` or `cli/` file may name `@retroplug/ui-react`) and the control
plane needs no menu model or contribution type. A cart's
or a console's own module is reached through the generated registries, which is why the four doors that used to
re-export carts (`src/kit`, `src/tracker/index.ts`, `trackerRegistry`'s integration re-exports and `audioDriver`'s spec
re-exports) are gone: an importer names the owning package's subpath (`@retroplug/lsdj/kitFormat`, `@retroplug/dsp`,
`@retroplug/lsdj/lsdjIntegration`), and the shell's own cart-named entry points are lookups in the registries
(`SystemsStore.loadEmbedded(id)`, `AudioDriver.compileKitFormat(id, spec)`). A relative import is judged by where it
lands: a `src/` file stays in `src/`, a `cli/` file in `cli/` or `src/` (the CLI is a surface above the control plane),
and a `ui/` file in `ui/` or `src/` (the UI is a surface over the stores). An allowlist entry no import of its root
uses fails the check, and a root's `generated/` tree is not judged (it is the one place that names every package).

**The two boundary checks.** `pnpm check:boundaries`
([check-boundaries.mjs](../packages/retroplug/scripts/check-boundaries.mjs)) judges every file under a package's
`ts/` tree, tests included, by TypeScript's own scanner: a relative import that leaves the package, an `@retroplug/x`
or third-party module the manifest does not declare (a test may use `devDependencies`), any dependency on a shell
(`@retroplug/retroplug` or `@retroplug/native`), a cycle in the declared dependencies, an `#include` that climbs out
of the package, an `exports` entry that publishes a test module or names no file, and a `workspace:`/`npm:`/`link:`
dependency whose spec names a shell or a package the workspace does not have (an alias of a package that exists is
refused too: every other rule reads the key). A declared dependency no file uses is a warning, not a refusal. The
native twin is `cmake/packages.cmake`'s: a package's targets may link, include and search only declared packages'
trees, by target, by a library path, or through an include flag (`-I`, `-iquote`, `-idirafter`, `-isystem`,
`/external:I`, a `SHELL:` list), a link option (`-L`, `-l`) or a compile definition whose value is a path (a test
binary that opens a package's file, say its embedded ROM, reaches that package's tree though it links nothing of it),
and the configure refuses anything else. It reads the TARGET's own properties, never a CMakeLists' text, so a path a
comment names is no reach; the TS check, which has no target to read, counts a declaration as used from the file's text
with its comments stripped, and only to raise or silence a warning. The TS check's allowlists are rule 9's
`SHELL_IMPORTS` and `UI_IMPORTS` (the shell's contract modules per root, each with the reason it is one); otherwise
neither check excuses a reach (`EXCEPTIONS` is empty, and the native check has no exception at all). Each has its own
fixtures ([test/boundaries](../packages/retroplug/test/boundaries); `packages/native/test/packages`) that fail one rule
each; the TS check's rule 9 (the shell's src, cli and ui may import only their own list's contract modules) has a
shell tree per answer: one per root with a cart import, one per root with only contract imports beside a generated one,
and a tree whose UI file names a contract module only the shell's own list carries. They guard against accident and
drift, not a determined author: each checker's header lists what it deliberately does not cover. `pnpm test` runs the
TS check before it bundles a single test file, so a boundary a change broke is named as such rather than surfacing as a
bundler error.

**The shell's sources hold no cart or console literal.** A test
([test/source-literals](../packages/retroplug/test/source-literals)) walks `packages/retroplug/src` (not
`src/generated/`) with TypeScript's own syntax tree and fails on a literal that is a platform id (`"gb"`, `"nes"`,
...), a ROM extension (`".gb"`, `"*.gba"`, ...), a console's core id or its node type: a quoted string, a template
with no substitution and each span of a template that has one are read, as is the name a table's key is written with
(an object literal's property, a shorthand, a method, an accessor, an interface member, an enum member; a property
access such as `x.gb` is not, since the declaration is what is judged), and text that ends in a ROM extension (the
`rom.gb` tail; a string with whitespace in it is prose, not a path, so a help text naming a file is not a hit), and a
regular expression whose source spells an escaped dot and matches `rom<ext>` but not the extension's bare letters (so
`/\.gbc?$/i` is a hit and `/^[\x20-\x7e]*$/` is not). A comment is trivia and a `${...}` cannot move the walk's
place. The ids, extensions, cores and node types are the console registry's, read from the console registry (src/contributions/consoleRegistries.ts),
and the cart ids (an embed's, a tracker integration's and a kit format's) from the generated package list, so a
console or a cart a product adds is guarded without an edit to the test, and its knowledge stays its package's. One
that left the tree stays guarded by a frozen list the registry no longer derives: the departed carts' ids
(`DEPARTED_CARTS`) and, beside them, the departed console's (`DEPARTED_CONSOLES`: Mesen's `nes`, `.nes`, `mesen` and
`rp.mesen.*` among them). The exemptions are the frozen v2 to v3 step's four package role-kind keys, which may not read
the registry (decision 13).
`cli/` and `ui/` are scanned too, each skipping its own `generated/` tree, and the SDK's declaration file. What it
cannot see: a
device package's ids and node types (an `n8`, a `launchpad`, an `rp.n8.*`), a non-console role kind, any id inside a
string with whitespace in it, and the SDK's declaration file, which it skips. Like rule 9 it catches an accident rather
than a determined author (a computed `["g", "b"].join("")`, a computed table key and a dotless pattern such as
`/(gb|gbc)$/` are invisible to it).

**A bundle check keeps the surfaces apart.**
[test/script/bundle-ui-split.test.ts](../packages/retroplug/test/script/bundle-ui-split.test.ts) holds the control
plane (read from the app set's closure), the render worker, the script nodes, the SDK, the dispatcher (the CLI set's
closure) and the planner to carrying no UI (no `ui` package module, no package's `ts/ui/`, no `ui/generated`), and the
UI to carrying no CLI (no package's `ts/cli/`, no `core/cliTool.ts`, no `cli/generated`). The generated modules are split so that this can hold, the menus and views
imported by the UI alone and the tools by the dispatcher alone, and the bundle check keeps that true.

**A package's tests are its own.** A test whose subject is wholly in a package lives in its `ts/test/`, runs on the
package's `tsconfig` and keeps its fixtures and goldens beside it
([packages/lsdj/ts/test/golden](../packages/lsdj/ts/test/golden) and the `.sav` corpus under `ts/test/savs`); the
runner's slug for one is `<package>/<path>` (`lsdj/sav`, `n8/n8MidiToFifo`; risa's and smsggdj's tests are their
repos', run by their CI and by the index repo's `packs-ci`), so a filter's spelling follows the
move (the pure tier runs no smsggdj slug: its tests are its repo's own). Tests of the stores, the menus, `buildGraph`,
the engine, `test-native` and
`test-ui`
stay with the shell, as do the ones that drive its registry (`test/system-settings/*`), whose
subjects are the shell's provider dispatch and live registries. The skip baseline
([scripts/skip-baseline.json](../packages/retroplug/scripts/skip-baseline.json)) records two ts-tier files,
`lsdj/ui-views` (one of its five cases skips) and `tools/reaper-author` (Linux only), so moving a file that has an entry
moves its entry to the new slug.

**The shared test helpers ([packages/testing/native](../packages/testing/native)).** A package's tests are its own, but
some things two packages' tests must agree on are neither's: the TAP harness, the script-node rig and the byte helpers
are `@retroplug/testing`'s TypeScript, and its native part is two targets. `retroplug-testing` is an INTERFACE library
holding the headers: `graph/CountingAllocator.hpp` and `LinkRomModel.hpp` (BlipToaster's link ROM's rules, which the
N8's sender here and a NES pack's emulated cart FIFO
are both held to; the SDK carries it, so a breaking edit bumps `RP_API_LEVEL`), with the package's `src/` as their
include root. `retroplug-testing-allocator` is the
OBJECT library holding `graph/CountingAllocator.cpp`, a replaced global `operator new` (and on glibc
`malloc`/`calloc`/`realloc`/`free`) that the no-allocation cases count through; it links the header library PUBLIC, so a
test binary that needs both links the allocator alone. A test binary links one through its package's `devDependency` on
`@retroplug/testing`; nothing else may. A test that only needs a header links `retroplug-testing` and does not run under
a replaced allocator (`retroplug-n8-test` is one: it includes `LinkRomModel.hpp` and nothing else). The configure refuses
a target that reaches either without `RP_TEST_BINARY` (`retroplug_check_test_helpers`, beside `retroplug_check_products`),
since the allocator would count production allocations and a library that linked it would hand it to its consumers, and
the allocator library is `EXCLUDE_FROM_ALL` because only test binaries (built by name) need it.

The package also ships the node rig, which a pack repo gets from the SDK and RetroPlug's own `NodeRig` composes.
The TS script-node rig (`NodeRig`, `@retroplug/testing/rig`) is a shell contract module the SDK serves a pack's node
tests, over its protocol part imported as a module (`pack:<id>/protocol`).
The audio tests share their level maths (`rms`, `peak`, `db`) in `@retroplug/testing/audio`, and import it rather than
copy it; a helper that differs in meaning (a peak that propagates NaN, a decibel figure as a number) stays a test's own.
A test that needs txiki's `tjs`, or runs a child process, imports `tjs`, `readText`, `spawnCollect` and `runNode` from
`@retroplug/testing/tjs` rather than declaring `tjs` or copying the stream reader; a harness that collects a stream into
its own sink keeps its own reader. The UI and native runners bundle these two helper subpaths into a test and leave
any other `@retroplug/testing/<x>` external, so a new helper subpath is listed in `scripts/lib/testBundle.mjs`.
`retroplug-testing-node-rig` (a static library, `EXCLUDE_FROM_ALL` for the allocator's reason) is a `GraphHost` with the
stand-ins for the engine's services a system node binds, over the packages a test registers, and with it the test
nodes (`TestNodes.hpp`), `SystemTwin.hpp` (a core built directly and held against its graph node) and the TS settings
oracle (`SettingsOracle.hpp`, compiled by the test binary on its own Catch2); `HeaderCheck.cpp` compiles the header-only
two at `/W4 /WX` here, so a pack repo's build is not their first judge. A test that compares a node's render with a
direct core also links `retroplug-testing-deterministic`, an OBJECT library (a static library would drop its unreferenced
initialiser) that sets `RETROPLUG_DETERMINISTIC` before the first core is built, so both power on in one state.

**A package's native part also builds as a pack.** `retroplug_pack(<package>)` (cmake/packs.cmake), called from the
package's own `native/CMakeLists.txt` after its targets, makes `retroplug-<package>-pack`: a MODULE, built by name or by
what loads it, linking the package's static targets privately with a generated `rp_pack_entry`, its symbols local but
the entry's, staged with the package's `pack.json` (its `apiLevel` stamped from `graph/rp_pack.h`) at
`build/packs/<id>/<version>/`. Every static library in a module's link closure must be position-independent, which
the configure checks. A package with a provider, an audio backend, a script pack or an embed is refused: part 1 loads
native node types alone ([spec/02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)).

**Adding a package.** In the order a configure demands it:

1. The directory's name is the package's name: `packages/<name>` is `@retroplug/<name>`.
2. `package.json`: `private`, `type: "module"`, the `retroplug` member(s) it contributes (`native`, `script`, `app`,
   `consoles`, `protocol`, `embed`, `ui`, `views`, `kinds`, `cli`, `examples`, `host`), an `exports` map of explicit
   entries with no wildcard (each entry is public deliberately), and a `typecheck` script
   (`tsc -p tsconfig.json`) when it has TypeScript. A **console package** adds a `consoles` module default-exporting its
   console descriptors (a platform id, a node type, the extensions it can be recognised by, its detectors in rank order,
   its setting/construct fields and params, its split modes, its link cable, its real-cart option) and any physical cart
   it can drive; the generator refuses a duplicate platform, node type or real cart, a descriptor whose core has no
   registered system role, and a real cart naming a platform no descriptor registers. A **tracker package** adds a
   `trackerIntegrations` entry to its app module carrying the cart hooks the shell reaches through it
   ([trackerRender.ts](../packages/tracker/ts/trackerRender.ts),
   [trackerPlayback.ts](../packages/tracker/ts/trackerPlayback.ts) and
   [trackerSongImport.ts](../packages/tracker/ts/trackerSongImport.ts), beside its `sramSignature`) and the role hooks
   its role types declare ([systemRoles.ts](../packages/core/ts/systemRoles.ts): `parameters`, `deriveConfig`,
   `hostLatencyMs`); its manifest `capture` keys are its own sync-mode spellings, held by its own test as `lsdj`'s is. A
   package that bakes bytes in
   declares `retroplug.embed` AND the app module's matching `embeds` entry (its id, label and platform), as `mgb` does. `embed` carries a file inside the package into every product that lists
   it, for `putResource`'s `embedded` field: `[{ "id": "mgb", "file": "rom/mGB.gb" }]`, the id a C identifier (it
   names the generated array) and the file inside the package. Use it for an asset the binary must run without a file
   on disk and that belongs to one package - the mGB synth's ROM is F2's one
   ([mgb](../packages/mgb/package.json) has no native code, the ROM is all it gives a product, and a product gets its
   bytes in the generated `rp_embedded_resources()`). A ROM a menu opens is TS's path, not an embed. `typescript` is a
   devDependency for that script, and `zod` a dependency where it is imported. A package's `dependencies` are what its
   library links; a TEST may use its `devDependencies` as well, which is how a test binary links `@retroplug/testing`'s
   native targets and reaches a fixture another package owns (sameboy's test binary opens the ROM the `mgb`
   package embeds, by the path its manifest gives, so sameboy declares `@retroplug/mgb` a devDependency). The native
   boundary check holds that: a test target may link, include or define a path into a devDependency's tree, and a
   library target may not. A dev-only cycle (mgb -> sameboy -> mgb through that devDependency) is allowed, as pnpm's
   `ignoreWorkspaceCycles` is; a `dependencies` cycle is refused.
3. The shell declares it: add it to [packages/retroplug/package.json](../packages/retroplug/package.json)'s
   `dependencies` as `workspace:*` and run a plain `pnpm install` (not `--frozen-lockfile`); the configure refuses a
   contributing package the shell does not declare.
4. Its place in `retroplug.products.desktop` (the root [package.json](../package.json)), and in `plugin` where the
   plugin carries it, is after its dependencies: the
   list is the dependency order and the registration order both, and the generator refuses a package listed before one
   it depends on. A package that may not reach a shipped binary (GPL code among them) is no list's: it is a pack of its
   own repo. A product that differs from the `desktop` list names its own list (`retroplug.products.<name>`),
   which is a subsequence of the `desktop` list in the same order, and `retroplug_product(<product> LIST <name> ...)`
   is how that
   product carries it. A package a product should carry must therefore be in that product's list too: the plugin's
   `plugin` list is the desktop's without `launchpad`, `lsdj-launchpad`, `midi` and the three audio packages (`audio`,
   `audio-portaudio`, `audio-sdl`), and that is what makes the package split a fact about a build. `packs-host`, the
   packs test's product, is the plugin's list with `launchpad`,
   `lsdj-launchpad` and `midi` (the controller kind a pack's kinds part contributes to must be one its script bundle
   declares). The pack mode's test hosts are built on the `desktop` list itself (the `packs-desktop` and `packs-plugin` lists went when the carts left every list); the registration golden is tagged `[packages]`, in `retroplug-products-test`. Only a ROM provider's place is
   behaviour. A node type's place in the list is what a product's `rp_register_packages()` holds, so moving a package
   moves its types in the registration golden (`test/engine-graph/golden/product-registrations.json`), which is
   re-recorded for an intended move alone.
   **Audio backends are a second, narrower list.** A package may declare a manifest `audioBackend` item -
   `{ "target": "retroplug-audio-portaudio", "audioBackend": "rp_portaudio_backend", "id": "portaudio",
   "device": false }`, a C++ factory returning `std::unique_ptr<rp::audio::AudioBackend>` rather than an `extern "C"`
   provider - and a product links it only when its `retroplug_product(... AUDIO_BACKENDS portaudio sdl)` names the id,
   in preference order (Auto takes the first whose auto driver opens). A product that lists the package and names no
   backend drops the target, which is why the CLI, the headless host and the Node addon link neither PortAudio nor SDL
   audio; `retroplug-sdl` names both, so CI's `all` compiles both on every platform. The configure refuses a backend id
   no manifest declares, one named twice, one whose package the product does not list, an `audioBackend` item that is
   also an `entry` or a `provider`, and one that is `device: true`. The generated
   `rp_product_audio_backends.hpp` declares each named factory and defines `rp::audio::BackendList
   rp_product_audio_backends()`; only the unit that constructs the host includes it. `tools/check-audio-linkage.sh`
   (the kit's `audiolink` leg) holds the binaries to it: no `Pa_*` symbol and no audio-library dependency in
   `retroplug-cli`, `retroplug-host` or the Node addon.

   **What a backend author needs** ([AudioBackend.hpp](../packages/audio/native/src/audio/AudioBackend.hpp) is the
   contract and its comments are the rules). The item is refused without an `id` or a `device` value, with an id a
   manifest already declares (or `auto` / `null`, which are the host's own), beside an `entry` or a `provider`, or with
   `device: true`. The factory's `AudioBackend::id()` must return the manifest's id, because that is what a saved choice
   is matched to, and the target is linked into the products that NAME the id, so the factory needs no export macro. The
   backend is constructed at product start but must initialise NO library there: `drivers`, `devices` and `autoDriver`
   are the first use, and the host calls them only for the backend in force (or on an explicit "More drivers..." step),
   which is what keeps a run that never chose it from opening a device. `drivers` / `devices` must never disturb a
   running stream. `open` returns a stream that is NOT started; `stop` joins the callback (idempotent, with
   `stopWithin(bound)` for a backend whose stop could wait), `pull` never runs on two threads at once, and `lost()` /
   `info()` are read from the control thread beside the callback. The log line the harnesses grep
   (`audio: <label> [<driver label>] '<device>' N Hz, B frames, C ch`) is the host's, so `label()`, `driverLabel()` and
   `StreamInfo` are what a leg reads. `AUDIO_BACKENDS` in
   [packages/audio/ts/configSection.ts](../packages/audio/ts/configSection.ts) is the product's list for a doc or a
   test, NOT a set a saved `audio.backend` is validated against: the section keeps any non-empty id, because native is
   what knows the set.

   **A package that uses MIDI** takes its own backend rather than a shared stream: link the unlisted `retroplug-midi`
   library by name (as `launchpad` and the shell's facet do) and declare `@retroplug/midi` in its `dependencies`; take
   an instance through `rtMidiBackend("<client>")` in
   [RtMidiBackend.hpp](../packages/midi/native/src/midi/RtMidiBackend.hpp) (never construct RtMidi itself, and keep
   "RetroPlug" in the client name: the port filters judge a listing by that FAMILY, so a stream's own and every sibling
   RetroPlug's ports stay out of its "all devices"); filter through
   [PortFilter.hpp](../packages/midi/native/src/midi/PortFilter.hpp)'s one copy, which honours the test-only
   `RP_MIDI_PORT_ALLOW`; keep a pair a control surface holds out of the shared stream through the provider ABI's
   `reserve_midi`; write a blocking send (WinMM's bulk SysEx, ~170 ms) on a thread of its own, never from the audio
   callback; and test over
   [FakeMidiBackend.hpp](../packages/midi/native/test-support/midi/FakeMidiBackend.hpp), which is test support, so a
   test binary adds `retroplug-midi-test-support` and no product does. Its rows live in its `ts/ui/` and read the host's
   `midiDevice` group when the product owns a stream.
5. The four members through which a package owns part of a project and of the graph. `retroplug.app` may declare
   `projectSections`: a block of a project's `settings`, as `{ key, schema, defaults, version?, migrations?, merge? }`.
   The key is the block's name under `settings`, and it is never one of the shell's own core keys
   (`layout`, `midiRouting`, `audioRouting`, `zoom`), never two packages' (the registry's check refuses both), and
   `__proto__` is refused by the writer. `schema.parse` is the raw value's one door (defaults filled, junk clamped,
   never a throw), `defaults()` is what a fresh project reads, an optional `version` stamps the block (an unstamped one
   reads as version 1) with `migrations` keyed by FROM-version, and `merge` is how a patch lands (a shallow merge by
   default; it may throw to refuse one). The UI reaches a section through `host.project.section(key)` and
   `host.project.setSection(key, patch)`; a block no package contributes is kept verbatim and written back, which is
   what a product without the pack reads. `projectServices` is the section's control-plane half: a per-store factory
   (`{ key, create() }`) the store builds one instance of, whose `poll` the editor's watch drives, whose `graphModel`
   the store publishes into `GraphModel.models` and whose `state()` a UI reads through `host.project.serviceState(key)`.
   `projectServices` and the service context are typed by `@retroplug/tracker`'s augmentation of
   `PackageContributions`, so an app module that declares one imports `@retroplug/tracker/packageContributions` for the
   type. The manifest's `protocol.placer` names a module default-exporting `definePlacer({ key, normalize, place })`,
   which buildGraph calls at the slots it holds; its `key` is the `projectServices` factory's key whose `graphModel` is
   the model it places (the registry's check refuses a service or placer key that is one of the shell's own or that
   names no section). A `placer`, a kind's `control` module and a kind item's control-plane half are CONTROL-PLANE
   code: they live in the package's `ts/control/`, and they may read no node module and no zod beyond what the planner's
   bundle check allows. A device pack's scenario leaves that tree out only when its `app` entry IS `ts/control/index.ts`:
   the scanner skips the `app`, `ui` and `cli` modules and the directory of any of them named `index` (item 10), so with
   `app: ts/app.ts` a `ts/control/` sibling is scanned like any other module of the core.

   **A config section** is the same shape at `config.json`'s root: `retroplug.app` may declare `configSections`, the
   same `{ key, schema, defaults, version?, migrations?, merge? }` with the same stamp rules and the same
   `section` / `setSection` group on the host (`host.config`). `setSection` answers whether the file HOLDS the patch,
   which a re-send of what it already carries is, for the reason spec/05's config section gives. Its `key` is a ROOT key
   of config.json, never one of the shell's own (`CORE_CONFIG_KEYS`, derived from `userConfigSchema`'s shape plus
   `schemaVersion`) and never two packages' (the registry's check refuses both, and `core/ts/host.ts`'s `ConfigHost`
   doc states the file rules). Two differences from a project section, both because the file is shared by builds of
   different ages: an absent key reads the defaults but is NOT written until `setSection`, and a block this session did
   not set is written back VERBATIM, so an additive field a newer build wrote survives. A section's parse should
   therefore drop nothing it cannot keep: the `midi` section keeps each entry's unknown fields (`{ name, ...rest }`)
   for exactly that reason. The audio package's `audio` section and the Launchpad pack's `controlSurface` are the two
   in tree, and `test/config/config-sections.test.ts` holds the rules (a core key refused, a duplicate refused,
   refuse-newer over the re-read file, a verbatim block, a session-set block, the core-key list against the
   generator's).
6. `tsconfig.json` extends [tsconfig.base.json](../tsconfig.base.json) in two lines, so the package typechecks alone.
   A package with `retroplug.ui` exports the module it names (the shell imports it through the generated menus), one
   with `retroplug.views` exports `./views` (the generated view table imports it there), one with `retroplug.cli`
   exports its tools module (default-exporting `defineCliTools`), one with `retroplug.examples`
   keeps each entry under `examples/` and adds the generated `../retroplug/tsconfig.host-modules.json` to its
   `extends`, and one with `retroplug.host` declares every host module it imports (one of the shell's five:
   `retroplug-cli` for the `cli` surface, or a React module for `ui`). The
   generator refuses a missing module, a duplicate tool name or example name, an example outside `examples/`, a host
   declaration the shell's list lacks, and a missing `extends` on a package that lists examples or declares a UI host
   module. Every module a manifest names must be PUBLISHED: the generated imports name a package's contribution by the
   export key whose target is that same file (`.`, `./app`, `./views`, `./placer`, a kind's `./control`, a
   contributing item's runtime key), and a specifier derived from the path would load another module or nothing, which
   only the bundler would say. Rule 3 (the boundary check) is what refuses React outside a package's `ts/ui/`: a `.tsx`
   there, a React host module imported from another tree, and `@retroplug/ui-react` from a file that is not the
   package's UI.
7. A protocol node's span label is the next free one (16 up, with no gaps in the DESKTOP's list), which the manifest's
   `label` and the generator's check demand. Any other product's list is the desktop's with packages dropped, so its
   labels are its positions; nothing is renumbered in a manifest.
8. A contribution KIND is data (the F5a design's section 6.5). The declaring package's manifest states it
   (`retroplug.kinds.<kind>`): a `control` module default-exporting `defineKind({ accept, check? })` from
   [core/ts/defineKind.ts](../packages/core/ts/defineKind.ts), a `runtime` `{ module, register, type }`, and the `data`
   keys a contributing entry may carry. Any listed package may contribute items: its app module carries a `<kind>` list
   (the control-plane halves, so the type-only import of the declaring package's `packageContributions`, which owes the
   `declare module "@retroplug/core/definePackage"` augmentation, and its `ts/control/` tree is where that module lives
   when it must not reach a device pack's core) and its manifest's `protocol.kinds.<kind>` entries name each item's
   runtime module and its data. The generated `packages.ts` joins the halves by id, refuses a duplicate id (naming both
   packages, or the one that listed it twice) and an item with one half alone, runs the declaring package's `check` over
   the data with the product's WIRED protocol node types, then hands the package its items and their data (`accept`, at
   load); the generated `scriptNodes.ts` registers the runtime halves in product order and holds the registered set to
   the manifests. A kind may not be named after an app member (`roles`, `embeds`, `projectSections`, ...), which the
   generator refuses. `controllerApps` is the worked example
   ([modular-graph-phase-f3-design.md](../docs/modular-graph-phase-f3-design.md) section 4 and the F5a design's 6.5):
   declared in [launchpad/package.json](../packages/launchpad/package.json), its control half
   [launchpad/ts/control/kind.ts](../packages/launchpad/ts/control/kind.ts), with MI.MAP contributing the control-plane
   half from [lsdj-launchpad/ts/app.ts](../packages/lsdj-launchpad/ts/app.ts) and the runtime half and `syncOverride`
   data from its manifest. What an app's launches need the cart to run in travels as `syncOverride` DATA (`node`,
   `role`, `mode`, `listening`, `off`, `divisor`), applied by the launchpad pack's graph placer
   (`ts/control/placer.ts`), never as a function a planner's bundle would have to import. The generator and the
   fixture suite hold the mechanism over a fixture kind that is no real pack's (`widgets`); each real kind's own rules
   are its package's test ([kind.test.ts](../packages/launchpad/ts/test/kind.test.ts)).
9. A device pack's imports are limited to `build-device-pack.mjs`'s four-file core SDK (`defineNode`,
   `settingsSchema`, `descriptor`, `register`), and `pico/n8-host/exporter-stale.sh` watches `packages/core/ts` plus
   each pack's own `ts/`.
10. A scenario's whole-core scan skips FOUR modules of the package, the control plane's halves: the manifest's
   `retroplug.app`, `retroplug.ui`, `retroplug.views` and `retroplug.cli`, because those are the desktop's (zod's,
   React's, the CLI's) and never run on the engine. It also skips the whole directory of one of them that is an `index` module
   ([build-device-pack.mjs](../packages/retroplug/scripts/build-device-pack.mjs) builds the skip list): an
   `app: ts/control/index.ts` leaves `ts/control/` out with it, which is why item 5's convention holds only for that
   entry shape. A helper the scan does not skip (an `app: ts/app.ts` with a `ts/control/` sibling, say) is scanned like
   any other module of the core, and a library call the engine lacks there is refused, naming the helper's source line.
   A core module that imports a skipped module is refused by name (the importer and the import), since the scan would
   otherwise report whichever library call zod's internals make, and the core bundle is held to the same allow list the
   scenario bundle has: a module the scenario never reaches may not import another package either.
   [test/graph/device-pack.test.ts](../packages/retroplug/test/graph/device-pack.test.ts) holds all of it (a pack whose
   `app` calls what the engine lacks, accepted; a pack whose app imports one that does, refused; a core importing its own
   `app` module, refused by name; an unreached core module importing an undeclared package, refused by name).
11. A provider is the pack's device service, and a product starts it only by naming it (above). The manifest's native
    entry carries `provider` (and `rpc` where the pack has a facet), on the package's DESKTOP half, and a target carries a
    provider or an entry, never both: a configure refusal, because a product that listed the package without naming it
    would keep the entry and drop the target. A product adds `PROVIDERS <package>` to its `retroplug_product` call, in its
    own start order, and configure refuses PROVIDERS naming a package the product's `PACKAGES` does not hold, one whose
    manifest names no provider, a duplicate in PROVIDERS, and PROVIDERS on a `DEVICE` product (a box runs no host
    service). A host and a provider of different `RP_PROVIDER_ABI_VERSION`s refuse each other in both directions, at
    runtime: there is no optional read of a newer member. The product calls `rp_wake_providers` once per frame, and stops
    its providers after reclaiming its plans.
12. A **view** is declared in the package's `retroplug.views` module (`defineViews({ views })`, under `ts/ui/`), which
    the generator writes into `ui/generated/views.ts` - apart from the menus' module, so the pure tier never bundles a
    React view - not coded in the shell: an
    id, a label, `placement` `window`, `tile` or `side` (a side view also names `openFor`, a `Readable` of the system
    ids it is open beside, spec/03), an optional `when(sys)` gate, an optional `visible` flag (a tile view
    only), and one body kind. Two need nothing but plain TypeScript: a `pixels` body's `open` returns a session whose
    `frame()` is the next `{ pixels, width, height }` (or null when nothing moved), and a `readout` body's `open`
    returns a sampler whose `sample()` is the strip's lines and playing flag (null = an unsupported cart, undefined =
    unreadable this frame). The shell renders both. A `component` body is React and is built with `reactView` from
    `@retroplug/ui-react`: the package declares that workspace package in `dependencies` (as
    [ui-fixture's manifest](../packages/ui-fixture/package.json) does) and, in `retroplug.host`, the React host modules
    it imports (`react`, `react/jsx-runtime`, and `lvgljs` / `lvgljs-ui` where it names them; `retroplug.host` takes
    only what the shell's host-modules.json lists), and its `tsconfig.json` extends the generated
    `../retroplug/tsconfig.host-modules.json` so the typecheck resolves them; a package whose views are plain TS needs
    neither the dependency nor the host declarations. React is admitted only under a package's `ts/ui/` tree, so a React
    view's test cannot live in `ts/test/`: the pure controller (open, reopen, close) is tested in the SHELL's suite, over
    fake views and a fake host ([view-session.test.ts](../packages/retroplug/test/ui/view-session.test.ts)), and what the
    component draws is proved by a `test:ui` case in the shell, where the display is - which needs a product to list the
    package, since the UI test binary embeds the production bundle. A plain-TypeScript view needs none of that: its own tests
    live in the package's `ts/test/` over a fake host, as
    [ui-views.test.ts](../packages/lsdj/ts/test/ui-views.test.ts) does. The registry's check refuses a duplicate view
    id (naming both packages), a placement or body kind the shell has not, a session body with no `open` or a component
    body with no `component`, a side view with no `openFor`, and a `visible` on a window view.
    The `lvgljs-ui` widgets a component draws through are the
    SHELL's type slice ([lvgljs-ui.d.ts](../packages/retroplug/ui/types/lvgljs-ui.d.ts)), since the package ships
    TypeScript source and the slice is what `tsc` reads: a component pack that needs a widget the slice lacks extends
    that shell file, which is the one thing about a component view a package cannot do alone.
13. An **action** is a key binding the package owns (`defineUi({ actions })`): `{ id, label, keys?, pad?, run }`. Its id
    is prefixed by its own package's manifest name (`lsdj.debug-overlay`), because a stored binding profile keeps
    ids and a user's profile must name the owner; `label` is the bindings menus' row text, `keys`/`pad` are the
    DEFAULTS (a missing entry reads `-`), and `run(host, ctx)` gets the UI host and the focused system's id (null on the
    start screen). The registry's check refuses a duplicate action id, an id not prefixed by its package's name, a
    default key `resolveKeyName` cannot resolve, a single uppercase letter as a default (the hosts deliver letters
    unshifted, so `F` would bind and never fire, and the refusal names the lowercase key), a default pad name outside
    `GAMEPAD_BUTTON_NAMES` (SDL's button set), and a default that collides with a shell default or a Game Boy button's (a
    key on both would fire the action and the joypad). Two packages may share a default key; that is how one backtick
    still flips both debug overlays.

**A console package's native part.** A package whose console the engine runs is a native entry like any other, plus
three rules a console package follows (`sameboy` here; a console pack's native part follows them too, against the
SDK's `system`) (F2,
[modular-graph-phase-f2-design.md](../docs/modular-graph-phase-f2-design.md) section 2):

- It declares `@retroplug/system` and `@retroplug/node-sdk` beside whatever else it needs (a NES pack that emulates
  the N8's FIFO declares `n8-wire`, whose reliable-link header that FIFO speaks). Its target is a
  `retroplug_package_library` linking
  `retroplug-system`, `retroplug-node-sdk` and its third-party library (`sameboy`), and its include root
  is `src/`, so a moved source keeps the include text it had.
- Its node type carries `static constexpr SystemBuildFn kBuild`, the package's own build function (section 3 of
  [modular-graph-phase-f2-design.md](../docs/modular-graph-phase-f2-design.md)), which the request hands to
  `rp.host.systems/3`; the engine knows no console. It declares `category = "system"`: that is what the engine
  recognises a system node by, and the `SystemNode<Self, Core, Settings>` template (`system/SystemNode.hpp`) refuses a
  type built on it that does not, at compile time (a constexpr string comparison in `activate`). The engine also holds a
  type that declares the category to a built core: a plan whose slot stayed null is refused before it is published, and
  a type that builds a core but declares no category is refused at that build, naming the type.
- Its settings struct carries `system`, the `rom` / `sram` / `state` resource refs, an optional `romName` (the file stem
  a Master System or Game Gear stages its ROM under) and a `key()` of the fields a rebuild depends on; its
  `Settings::Applied` with `liveKnobs()` holds the live knobs alone and is trivially copyable, since the block thread
  copies it. Beside those the type supplies `config(const Settings&)`, its lanes and its knobs' application; the
  console's knob helpers stay beside it.
- What it computes is its own: the console's ROM gate (magic bytes, not the extension) and its button table live in the
  package, and so does its audio path. A case that builds its core directly needs no `Engine`, so it belongs in the
  package's own test binary (`retroplug-sameboy-test`), built by
  `retroplug_add_test_binary` and listed in `pnpm test:plugin` when the package lives here; a case that drives an `Engine` stays in the shell's `retroplug-audio-test`.
- Two shell edits a new console makes, because neither list is generated: the new package targets go on
  [packages/native/cmake/warnings.cmake](../packages/native/cmake/warnings.cmake)'s `_rp_werror_targets` (Windows' `/W4
  /WX`; the console test binaries are deliberately off it until a Windows run decides), and its test binary's name goes
  in `test:plugin`'s two lists, [packages/retroplug/package.json](../packages/retroplug/package.json)'s script and
  [run-plugin-tests.mjs](../packages/retroplug/scripts/run-plugin-tests.mjs), which is what builds and runs it.

**A portable core is proved by a scenario, if the package is not itself a pack.** `build-device-pack.mjs --scenario
<file.ts>` bundles a scenario instead of a node entry: under the same allow list (which a scenario may widen to the
package's declared dependencies, since a bridge's scenario is how it proves its half), lowered to ES5, scanned for the
library calls MicroQuickJS lacks both as the scenario and over the package's whole portable core (every module under
its `ts/` but its tests and the control plane's modules, item 10 above), then run under Node and on
`retroplug-mqjs-run` with byte-identical transcripts required inside `--heap-bytes`; it writes no pack. A package's scenario test runs it from
`pnpm test`, so a library call the engine lacks on the path the scenario takes fails there rather than on the box. The
launchpad pack and its LSDj bridge are the two that have one (budgets 76800 and 184320 bytes, each measured by
bisecting the heap, and neither a claim that the box's 64 KiB arena fits the core). The toolchain's other consequence
for a package's sources is item 10's: a zod-using control-plane module has to BE the manifest's `app` module.

## Hosts → test tiers

Three of the C++ hosts (see [01-architecture.md](01-architecture.md)) each back a headless TS test
tier; `test:plugin` is a fourth tier with no TS runner at all.
The TS runners live in `packages/retroplug/scripts/`; every runner discovers
`*.test.ts` files, bundles each with esbuild (es2020, one process per file), and reports TAP with
a nonzero exit on failure. Slugs accept slash or dash form, and a prefix runs everything under it (e.g.
`pnpm test paths` or `paths-rebase`): in slash form a prefix must be a whole directory, while in dash form it may
end at any dash, so `parity-blocks-tiny` runs the three `parity/blocks-tiny-*` files and `parity/blocks-tiny`
matches nothing.

On Windows the suites run through `test.bat` (alone it runs all four; `test.bat native ui` a subset): it enters the
MSVC env the `cmake-build` step needs and pins pnpm through corepack, because pnpm strips `PATH` for the children it
spawns on Windows. Without it the scripts die on `spawnSync cmake ENOENT`, which looks like a broken tree but is not.

### Skips are reported, and ratcheted

A test that rides a cart is not a shell test, and the rule for it is data:
[scripts/cart-tests.json](../packages/retroplug/scripts/cart-tests.json) lists every such file per cart and tier
(`carts.<id>.{ts,native,ui,cli,helpers}`), plus the few `mentions` allowed to spell a cart id as data, and
`test/source-literals/cart-tests.test.ts` (scanning with `cart-scan.mjs`, whose header defines "rides") fails on a
riding file in no list, a cart file missing from a cart its imports or literals name, a listed file that does not
exist, a path in two lists, and a `pending` key (every shell test is off the carts). A shell test uses LSDj, mGB or
`trackfix` instead; a cart's tests leave with the cart by deleting that cart's list and its files. smsggdj's entry is
gone with its package, and so is risa's. `cart-tests.json` lists no cart today (`"carts": {}`): every cart's tests
left with its package, and the file's guard still fails a shell test that rides a departed cart. A dev standalone gets
a cart's pack from the index (or Settings > Packs > Install from File).

A case that cannot run — a fixture that is not checked out, a counter only a profile host exposes —
calls `skip(reason)` from [testing/harness.ts](../packages/testing/ts/harness.ts) (the CLI SDK exports it too) and is
reported as TAP `ok N - name # SKIP reason`, counted separately from a pass. It **throws**, so it
works from inside a helper or a loop (several files delegate a whole case to a shared helper), and
`return skip(...)` type-checks anywhere. Call it only from code the test body runs or awaits: any
`catch` between it and the harness swallows it, which is why `toThrow` re-throws a skip.

The runners parse that TAP rather than reading only the exit code, which also lets them fail a file
that **reported nothing at all** — the harness schedules its report from inside `test()`, so a file
registering no cases prints nothing and exits 0.

Which files may skip is pinned by
[scripts/skip-baseline.json](../packages/retroplug/scripts/skip-baseline.json), keyed suite → slug →
`{skipped, total}`. A file may skip only if listed and only up to its listed count, and may not drop
below its recorded `total` (deleting cases from a skipping file lowers its skip count, which would
otherwise read as an improvement). Skipping **fewer** is never an error: the baseline is generated
with the sibling fixture trees absent, which is CI's worst case, so a dev box that owns the fixtures
simply runs more of the suite. Regenerate with `--update-skip-baseline` (refused on a filtered run,
which has no reading for the files it did not execute), and set `RP_FAIL_ON_SKIP=1` to demand zero
skips on a machine with a complete fixture set.

The pack modes have their own suite keys, `native-packs` and `ui-packs`, recorded fixture-less like the others: the same
files and counts as the desktop modes' (`engine-run`'s recorded total in the desktop key is stale, 5 against the
actual 13; that is not a pack difference).

Fixtures are reached through injected paths, never a literal. A native test imports them from
`test-native/_defines.ts`, which declares each define the native runner injects and exports it under a plain name:
`RESOURCES_DIR` (the sibling resources tree, `RETROPLUG_RESOURCES_DIR`), `MGB_ROM` (the mGB synth's committed ROM,
`packages/mgb/rom/mGB.gb`), `CONFIG_DIR` (the file's scratch user config), the fixture pack folders and the golden
files' paths. The runner builds the whole map in `nativeDefines` (`scripts/lib/nativeBundle.mjs`), so a new define is
added there and in `_defines.ts`; `tools/bundle-native-test.mjs` uses the same function, with a config dir of its
caller's choosing. A bundle whose builder does not supply every one of them (`tools/author-rplg.js`,
`tools/author-lsdj-rplg.js`) must not reach `_defines.ts`: what it bundles keeps its own `declare const`, because a
free `__X__` that is never defined throws at load. The pure runner injects only `__RESOURCES_DIR__`, which the one pure
test that needs it declares itself. Pointing `RETROPLUG_RESOURCES_DIR` at a nonexistent directory is how the CI picture
is reproduced locally.

Runners execute their per-file (and, for `test:plugin`, per-binary) work in a **bounded parallel
pool** — each unit is an isolated child process (its own `mkdtemp` config dir; UI runs an in-process
software display), so concurrency is safe and needs no coordination. Concurrency defaults to **half
the logical threads**; override with `--jobs N` / `-j N` on the runner or the `TEST_JOBS` env, and
`TEST_JOBS=1` restores serial one-at-a-time output. Output is buffered per child and flushed as a
labelled `# <slug>` block on completion (rather than live-interleaved). The shared pool/spawn helper
is [scripts/lib/testPool.mjs](../packages/retroplug/scripts/lib/testPool.mjs). Work is dispatched
LONGEST-FIRST from durations the previous run recorded under `packages/retroplug/.test-timings/`, so
the wall clock is bounded by the slowest FILE rather than by when the pool happened to reach it.

So a slow suite is nearly always one slow file, not the pool: read `.test-timings/native.json` (the directory is
gitignored), and if its top entry is near the whole wall clock, raising `--jobs` does nothing. Two traps put a file
there, each of which has cost `test:native` a 10x factor. `audio.renderAudio(ms)` takes MILLISECONDS, not frames
(`renderAudio(44100)` is 44 seconds of emulated audio). And a system a test builds and never removes is emulated by
every later test in that file, since `renderAudio` advances every live system in the host process, so a file's cost
grows with the square of its boots: remove each system once its state has been read,
`s.project.systems.removeSystem(id)` for one the stores built, `graph.remove(id)` for one a `DirectGraph` placed, or
`LsdjProbe.closeAll()`, which the probe-based files call at the TOP of each test so an early return still cleans up. A
file whose realtime factor degrades case by case has this.

The `reaper:*` tiers are parallel too, by a different mechanism — see
[Running the Reaper leg in parallel](#running-the-reaper-leg-in-parallel).

### The parity baseline (`test-native/parity/`)

Exact output, not levels. Every other audio test asserts RMS, peaks or timing tolerances, which a
refactor can move without failing one. The parity suite renders 116 scripted cases in 17 groups on the
real engine and records, per case, a hash of every output lane of every segment, the host MIDI out, and
each system's SRAM and work RAM at the end; one changed bit fails it. It is the gate Phase B of the
modular graph engine is held to ([docs/modular-graph-phase-b0-design.md](../docs/modular-graph-phase-b0-design.md)).
The suite is 21 files: a file per group, and four with no baseline of their own (`comparator`,
`determinism`, `host-midi-order` and `render-blocks`).

Every group here boots a Game Boy. The groups whose subject is another console are its pack's repo's: a NES pack's
(the Mesen repo's `test/parity`, on the CLI SDK's `retroplug-cli`,
[the part 3 design](../docs/downloadable-packs-part3-design.md), with `determinism`'s NES and smsggdj cases and
`host-midi-order`'s NES case), risa's (`risa` and `blocks-tiny-risa`, its repo's `test/parity`, the ROM cases in its
full run) and smsggdj's (`sync-sms`, `test/parity/sync-sms.test.ts` in
[its repo](https://github.com/tommitytom/RetroPlug-smsggdj) on its `baseline/sync-sms.json`, moved byte for byte,
exact on the same target and under the same variables). Each runs in its repo's CI and in the index repo's
`packs-ci`, never here.
The mixed groups are Game Boy groups: `routing-*`, `midi-routing`, `render-shapes`' `perSystem-mixed`,
`routing-split`'s two-system case and `edits-structure`'s `replace-mid-run` run the embedded mGB and one copied mGB file
loaded again, its instances told apart by sav suffix and every slot by gain, and a sum or a replace across cores is held
nowhere (the user's decision, 2026-12-05).

- **Cases are driven through the stores**, as the UI drives them, so they survive the engine moving
  underneath. [parity/rig.ts](../packages/retroplug/test-native/parity/rig.ts) boots the app's own control
  plane and resets it before each case; [parity/scenes.ts](../packages/retroplug/test-native/parity/scenes.ts)
  holds the systems and stimuli the groups share; each `parity/<group>.test.ts` is a table of cases.
- **Scenes use `rig.press` and `rig.writeFile`** for input and files, so a change to the engine under them
  edits only `rig.ts` and `bootSession` (plus `render-blocks.test.ts`, which tests `renderBlocks` itself:
  it builds its systems, their roles and the MIDI routing through a `DirectGraph` sharing the session's
  graph, with `setPipeline` and `setMidiRouting`, the document `setPipeline` publishes carrying an LSDj's
  serial-out capture as its Game Boy node's setting, as the stores' does).
- **Two traps for a new case.** mGB ignores MIDI for its first 1.5 s, so a case sends nothing before `BOOT_MS`
  ([parity/scenes.ts](../packages/retroplug/test-native/parity/scenes.ts)); and a second instance of one ROM path
  gets a fresh `-2.sav` battery slot, so two systems that each need a battery each need their own copy
  (`rig.rom(src, prefix)`).
- **Rendering goes through `renderBlocks`**, a harness-facet driver call that repeats `PluginDSP::run`'s
  order for every host block: stage MIDI at its frame, drain the command ring, apply transport,
  `processBlock` at 2/4/6/8 lanes (the host shape `multi(outputs)`, which TS's audio driver sets around
  the call with `withShape`), take the MIDI out. The
  `render-shapes` group covers the other two shapes, `renderAudioPerSystem` and
  `renderAudioPerChannel`. The rig fails any render after which the graph has dropped a message on a
  full queue (`audio.droppedMessages()`, the engine's count), so every case runs with nothing dropped.
- **Block sizes.** The `blocks-*` groups render the same scenes in 64, 199, 512, 1024 and 8192-frame
  blocks and a mixed cycle; the mGB cases end with an edge segment of irregular blocks, a 7-frame
  one among them. The three `blocks-tiny-*` groups
  ([parity/blocks-tiny.ts](../packages/retroplug/test-native/parity/blocks-tiny.ts)) take the partitions
  a splitting host hands a plugin: 1-frame blocks, the ragged cycle `[33, 1, 222, 1, 7, 4096, 2]` (`fl`)
  and FL Studio's own shape, a 256-frame buffer split inside at automation points (`fl256`), each at
  44.1 and 48 kHz for mGB (fixture-free), with notes and automation CCs on a block's first
  and last frame and on a 1-frame block's only one; and, from the sibling fixtures, LSDj's MIDI sync,
  Arduinoboy, MI.OUT and master sync (master sync in `blocks-tiny-lsdj-master`, so the two LSDj files run in
  parallel) in the same partitions, their tempo and transport points on 1-frame blocks (risa's host sync is its repo's
  `blocks-tiny-risa`).
  `host-midi-order` pins the one behaviour B3a changed on purpose
  ([modular-graph-phase-b3a-design.md](../docs/modular-graph-phase-b3a-design.md) section 3.4): host MIDI
  staged out of frame order, as the plugin stages a block (the DAW's notes, then each moved automation
  slot's CC at frame 0), renders on mGB exactly as the same messages staged in frame order do (the NES
  case is the Mesen repo's), since `rp.host.midi-in` stable-sorts the staging. `renderBlocks` refuses
  unsorted MIDI, so it stages through `stageMidiIn`.
- **Cores power on in a fixed state.** The runner sets `RETROPLUG_DETERMINISTIC=1` for `parity/` files and
  for every file marked `deterministic` in `test-native/_files.mjs`
  ([util/Determinism.hpp](../packages/system/native/src/util/Determinism.hpp)): SameBoy's power-on randomness
  off (a console pack that reads the same switch, through `system`'s header in the SDK, powers on fixed too). The app
  keeps the random power-on.
- **Baselines** are `parity/baseline/<group>.json`, one value per line, each lane `<fnv> <rms>`, so a
  re-record diffs readably. Audio is compared exactly only on the target a baseline was recorded on
  (`linux-x64-gnu13`: the devcontainer and CI's linux-x64 job, both GCC 13.3), because float output is
  bit-stable only for one compiler on one architecture. On any other target each case renders twice and
  must agree with itself, and its MIDI out, SRAM and work RAM are still held to the baseline. CI's
  linux-x64 `test:native` step sets `RP_PARITY_REQUIRE_TARGET=1`: there a host that is not the baseline's
  target FAILS instead of falling back, so exact checking cannot fade out after a toolchain change.
  Moving the target is one commit: set `PARITY_TARGET` in `parity/group.ts` to the new host's
  `buildTarget()`, re-record every group unfiltered on that host with the fixtures present (each baseline
  naming the old target is re-labelled with every digest recorded fresh; a re-label is refused under
  `RP_PARITY_ONLY` or when any case skips, so no old-target digest survives), and move CI's linux-x64
  runner image to that toolchain in the same commit, since its `RP_PARITY_REQUIRE_TARGET` step fails on
  any other.
  The Mesen repo's goldens are the same target's bytes, held there by its own `tools/ci.sh`, which first refuses a
  pack built by another compiler than the SDK's (`retroplug-sdk.json`'s `compiler` against the pack build's
  `compiler.txt`, ID and major version); no RetroPlug job runs them.
- **Re-record** with `RP_PARITY_UPDATE=1 pnpm test:native parity/<group>` (`RP_PARITY_ONLY=<case>` for one
  case; several groups by a dash prefix, `parity-blocks-tiny`). A recording is refused: on any host but
  `PARITY_TARGET`; for a case whose hashes change when it is re-run alone in a fresh process (it would
  depend on the cases before it); for a case whose `audible` lanes are silent after its first (boot)
  segment; and for a case whose MIDI, controller traffic and
  transport change nothing (a stimulus sent before a cart finished booting records only the boot).
  The alone-run child gets its own config dir, so it shares no disk state with the run being checked. A
  filtered recording (`RP_PARITY_ONLY`) skips the alone-run check: its case runs first in its process, so it
  is alone by construction, and the next unfiltered check compares it with the group order.
  `RP_PARITY_ONLY` can be given to the whole suite (`RP_PARITY_ONLY=<case> pnpm test:native parity`): every
  group without that case runs nothing and passes with a note.
  A failing case names the first segment and lane that differ, then gives its whole actual digest as one
  line of JSON, so a CI failure carries CI's output and not only the difference.
  `RP_PARITY_DUMP=<dir>` writes every case a check runs, passing or failing, to `<dir>/<group>/<case>/`:
  its lanes as float WAVs and its MIDI out as JSON, so the same run at an older commit (where the case still
  passes) gives the files to compare against. An
  intentional audio change re-records the groups it moves in the same commit, and that diff is the record
  of what moved.
- **A RetroPlug change that moves a pack's golden** fails no job here: the index repo's `packs-ci` meets it, on a run
  dispatched with the change's commit (whose `build.yml` run made its SDK) or once that commit is the newest green one,
  and the pack re-records in its own repo against that SDK, as a real change. Dispatch `packs-ci` on a branch's commit
  before merging a change to the sync, render, kit or N8 paths the packs ride.
- **Recorded defects.** The baseline pins one engine defect on purpose; fixing it is its own change
  with a deliberate re-record: Arduinoboy MIDI sync plays only in some host block partitions (at divisor
  1 silent at 128 to 768 frames, in 1-frame blocks and in `fl256`, playing in `fl`, most of whose blocks
  carry almost no clock tick; at divisor 4 silent at 1024 too). Details in design section 2.5
  ([modular-graph-phase-b0-design.md](../docs/modular-graph-phase-b0-design.md)). Four more were pinned and
  fixed: a single NES under a split routing on a host narrower than the split (the capture tap armed over the mix,
  which drifted ~25 frames per block at 48 kHz / 512; the core now steps on the ring the block drains, so the
  narrow host hears the mix, and its cases, now the Mesen repo's, were re-recorded with that fix, design section 2.5 and
  [modular-graph-phase-c4-design.md](../docs/modular-graph-phase-c4-design.md) section 10), LSDj master sync
  silent at 48 kHz together with its decoder reading a stopped LSDj as clocks in small blocks
  ([lsdj-master-sync-fix-design.md](../docs/lsdj-master-sync-fix-design.md)), and MI.OUT's decoded notes depending
  on the host sample rate (the capture fed the Game Boy 1s where an Arduinoboy holds its serial input at 0, so the
  bits it clocked between LSDj's writes read as start bits; the four MI.OUT cases were re-recorded with the fix,
  their MIDI out and work RAM alone; [lsdj.md](../docs/lsdj.md) says why SIN is fed 0). The MI.OUT and
  master-sync cases (`lsdj-modes`' `midiOut` and two `masterSync`, all six of
  `blocks-tiny-lsdj-master`, `blocks-tiny-lsdj`'s three `midiOut-*`) record the host MIDI out of
  `rp.lsdj.serial-out`, after the Game Boy ([lsdj-serial-out-design.md](../docs/lsdj-serial-out-design.md) sections
  7 and 12): each message at its byte's frame in the block the core captured it, which here lies off frame 0 but in
  the 1-frame splits and for one message of 85, a clock, in each master-sync `fl256` case, whose byte the core
  completed at its block's first frame.
- LSDj and the controller cases need the sibling fixtures (`RETROPLUG_RESOURCES_DIR`), so
  those groups skip in CI, counted in the skip baseline. CI therefore runs only the 118 fixture-free cases
  (every MIDI-out, controller and LSDj case is fixture-only, LSDj's link-cable cases among
  them: 38 of the 157 skip without the fixtures, and one `render-blocks` case besides), so a Phase B step is
  accepted only on a run with the fixtures present and `RP_FAIL_ON_SKIP=1`
  (`RP_FAIL_ON_SKIP=1 RETROPLUG_RESOURCES_DIR=<resources> pnpm test:native parity`).

### The kit baselines (`kit-baseline`, `kit-compile`)

Exact kit bytes, not structure and audibility. A compiled bank is what LSDj and risa play, and these two goldens are
the gate: D1 recorded 39 banks from the compiler native then had, D2's TypeScript compiler had to reproduce them
through real offline jobs before any caller moved, and they are still the oracle now that native's compiler is gone
([modular-graph-phase-d1-design.md](../docs/modular-graph-phase-d1-design.md),
[modular-graph-phase-d2-design.md](../docs/modular-graph-phase-d2-design.md) section 11).

- **The compiler.** LSDj's [`ts/kitFormat.ts`](../packages/lsdj/ts/kitFormat.ts) and tracker's
  [`nes/dmcKitFormat.ts`](../packages/tracker/ts/nes/dmcKitFormat.ts) (over dsp's
  [`kitJobs.ts`](../packages/dsp/ts/kitJobs.ts)) compiles a spec as chains of offline graph jobs (D2):
  each pass of a slot is a graph document the `rp.dsp` nodes run, native does every float the bytes depend on, and
  TypeScript cuts the buffers, packs the codes and bits and assembles the bank.
- **Matrix.** The kit baseline
  ([kit-baseline.test.ts](../packages/retroplug/test-native/kit-baseline.test.ts), run by `pnpm test:native`)
  synthesises every source in the test (two sines, a quiet sine, a chirp, seeded noise and silence at 22.05, 44.1 and
  48 kHz, plus a 600-frame source shorter than one resampler chunk), writes each as a 32-bit float WAV in a temp dir,
  and compiles it through real offline jobs, so `SampleCache` and miniaudio's decode are in the loop and the suite
  needs no fixtures. 39 cases: LSDj has no effect, gain, normalise (a silent source too), a quiet source normalised at
  every rate and through a dither, a negative gain, each of the eight filters, a 10 Hz high-pass at Q 20 and a 30 dB
  shelf, each of the five dithers, rotate on and off, a filter-gain-dither chain, the short source and a two-slot
  bank; the NES DMC bank (cases keyed `nes-dmc/*`, compiled from the shared modules alone by
  [dmcKitFormat.ts](../packages/tracker/ts/nes/dmcKitFormat.ts), the module risa and BlipToaster register; the
  records are the ones the `risa/*` keys held) has five DMC
  rate indices, normalise off, loop on,
  a silent normalise at two rates, the short source and a two-slot bank. The two-slot banks add a second sample named
  SNR with its own effects (on the DMC bank, a rate index of its own too) and, on the LSDj one, a lowercase over-long
  bank name, so the assembler's offset accumulation past slot 0, a second sample name and `writeString`'s uppercase and
  truncation are held by a hash too (the 15-slot loop is in every case already). `SOURCE_HASHES` binds the
  synthesised sources to the ones the retired C++ suite wrote, on the target where their `sin` values were recorded.
- **The edge banks.** [kit-compile.test.ts](../packages/retroplug/test-native/kit-compile.test.ts) holds a second
  golden, [kit-edges.json](../packages/native/test/audio/golden/kit-edges.json), 12 banks past the baseline's matrix:
  a full 15-slot and a 16-slot kit, samples past the slot count, clipped and empty slots, filled defaults, rotate on,
  and a filter-normalise-dither chain, each beside the refusal cases. (The byte rule for names outside ASCII is not a
  golden: `test/kit/kit.test.ts`'s case pins it.)
- **What a case records.** The baseline records `{hash, size, slot}`: the bank's FNV-1a-64 in lowercase hex, its size,
  and slot 0's length. The edge golden records `{hash, size}` only, because `kit-compile` refuses slots by design. Each
  suite asserts that every case's bank compiles (a refused slot included), that the bank carries every slot it
  compiles, and that the case names equal the golden's keys exactly, so a broken case cannot pin a stable empty bank.
- **Targets.** As parity: exact bytes only on `linux-x64-gnu13` (float arithmetic is bit-stable only per compiler and
  architecture); elsewhere a case compiles twice and must agree with itself, and `size` / `slot` are still compared.
  `RP_KIT_GOLDEN_REQUIRE_TARGET=1` makes a foreign host fail instead, and CI's linux-x64 job sets it on its
  `test:native` step. Off that target (CI's arm64, macOS and Windows jobs) the banks are therefore held only by each
  case's self-agreement and the structural asserts; the native comparison that used to make every edge bank exact on
  every host went with the compiler.
- **Re-record** with `RP_KIT_GOLDEN_UPDATE=1` on either runner (`pnpm test:native kit-baseline`, `... kit-compile`).
  It refuses on any other host and refuses a case whose two compiles disagree (that case depends on something outside
  its input), and the file is written through a sibling temp file and renamed into place, so a failed write leaves the
  committed golden as it was. Without the variable the files are only ever read. The C++ `[kit-baseline]` suite went
  with native's compiler: no case carries that tag now, so `retroplug-audio-test "[kit-baseline]"` exits 2 (Catch2's
  "no tests ran").
- **The SDK's kit compile.** `AudioDriver.compileKitFormat(id, spec)` (the format a pack registered under `id`) and
  `Backend.offlineRun(request)` (the offline job it runs on) are declared by `retroplug-cli`, so a pack's tests reach
  them. trackfix holds the shell's half (the dispatch to a pack's format, section 9g of the CLI leg); risa's
  [kit-parity.test.ts](https://github.com/tommitytom/RetroPlug-risa/blob/main/test/parity/kit-parity.test.ts) is its
  repo's: it compiles each spec through risa's registered
  format and through the app part's `compileNesDmcKit`, compares the two banks, then holds them to its copy of the
  edge golden's two `nes-dmc` rows, exact on the target as above and needing no resources tree
  (`RP_KIT_GOLDEN_REQUIRE_TARGET=1` on its repo's linux-x64 leg).
- **A trap.** The baseline is a 4-bit view: a one-ulp change in a dither's arithmetic can move no code across every
  case (D1's Sierra Lite mutation), and `kit-edges` is the same view. That is why the kernels have `[dsp]`'s verbatim
  references at 16 bits and the buffered nodes `[dsp-buffer-nodes]`' own. Treat a kit golden failure as a real change
  to the bytes, and do not re-record it to make a refactor pass.

### The render baseline (`render-baseline`, `render-chunks`, `render-cli`)

Exact render bytes, the way the kit baseline holds kit bytes. A render is an engine job
([11-ui-rendering.md](11-ui-rendering.md), [modular-graph-phase-d3-design.md](../docs/modular-graph-phase-d3-design.md)
section 10) and these files hold what it writes.

- **Matrix.** [render-cases.ts](../packages/retroplug/test-native/render-cases.ts) defines 10 cases and
  [render-baseline.test.ts](../packages/retroplug/test-native/render-baseline.test.ts) renders each through `engineRun`,
  reads the WAVs back and compares each with `golden/render-baseline.json` (`{ms, files: [{file, hash, size}]}` a case):
  6 fixture-free (trackfix, the fixture tracker cart on the fixture console
  ([spec/02](02-native-host.md)), playing songs written into its battery: `trackfix/index-0/mix`,
  `trackfix/name-ping/mix-48000`, `trackfix/index-1/channels`, `trackfix/index-0/pins` (the console's pins split, the
  one fixture-free pins render) and the host-synced
  `trackfix/sync/transport-120bpm` (the `trackfix-sync` metronome, no song), and `sameboy/mgb-sgb/no-start/mix`, mGB
  as a Super Game Boy whose boot jingle sounds with no MIDI) and 4 LSDj (tripledipper fixed 5 s as mix and 4 stems;
  telemelt's MACHETE auto-detected, by name as a mix and by index as 4 stems). risa's renders are its repo's
  ([render-baseline.test.ts](https://github.com/tommitytom/RetroPlug-risa/blob/main/test/parity/render-baseline.test.ts):
  four cases, the NTSC one through `--role`, and the pull case through `--pull-ms`), held to its own
  `golden/render-baseline.json` under the same rules, the ROM cases in its full run. smsggdj's 4 rows (songs authored
  into its battery, loaded by index and by name on an SMS and a Game Gear, one host-synced) are its repo's own
  ([render-baseline.test.ts](https://github.com/tommitytom/RetroPlug-smsggdj/blob/main/test/parity/render-baseline.test.ts),
  spawning the CLI's `render` with `RETROPLUG_DETERMINISTIC=1`), held to its `test/parity/golden/render-baseline.json`,
  whose records are the ones the old golden held, on the same target
  and variables; its two pull cases are `render-chunks`' trackfix ones (the CLI has no `--pull`). They need only the
  repo's ROMs, and run in the CLI tier. The hash is the kit baseline's FNV-1a-64 over the whole WAV, header included.
  Every case must sound (and every file, but the ones a case lists as silent).
- **Targets.** Length and size are compared everywhere; the hash only on `linux-x64-gnu13`, elsewhere a case renders
  twice and must agree with itself. `RP_RENDER_GOLDEN_REQUIRE_TARGET=1` makes a foreign host fail instead; CI's
  linux-x64
  `test:native` step sets it ([build.yml](../.github/workflows/build.yml)). `RP_RENDER_GOLDEN_UPDATE=1` re-records
  (`pnpm test:native render-baseline`) and is refused off the target, for a case that disagrees with itself and for a
  run that did not render every case (fixtures absent). The runner gives these files `RETROPLUG_DETERMINISTIC=1`.
- **Fixtures and CI.** The LSDj cases need `RETROPLUG_RESOURCES_DIR` (`RESOURCES_DIR`), so
  CI runs the 6 fixture-free cases (2 of the 4 test cases in the file; the rest skip, counted in the skip baseline),
  and a change to the render path is accepted on a run with fixtures and `RP_FAIL_ON_SKIP=1`. CI's coverage of the
  continuous path in this suite is trackfix and the SGB jingle only (none of a NES, a split render or a Game Boy's
  stems until renders can be fed MIDI); CI's one fixture-free per-channel render is C++'s, `[engine-jobs]` rendering
  mGB's stems driven through `rp.mgb.midi` (`EngineJobs.test.cpp`).
- **`render-chunks`** holds the chunk independence (5 cases): the host-synced trackfix render, a fixed trackfix render,
  its pins split, and LSDj stems each write the same files (risa's pins are its repo's `render-baseline`) at pulls of
  100, 37 and 250 ms (`RenderOpts.pullMs`), and an auto-detect render writes the same samples and ends within one
  pull. Forcing engine jobs back to exact blocks fails exactly the host-synced case. **`render-cli`** (6 cases) runs
  the CLI's `render` tool in the test host against the same
  golden, and the real binary's leg is `tools/run-cli-ts-tests.sh` (`pnpm test:cli-ts`: relative paths, the golden's
  size and hash, errors, SIGINT leaving no file, and `--role` and `--pull-ms` reaching the render, proved on the
  fixture console's render leg, without risa).
- **A trap.** An intentional change to the render path's audio re-records in the same commit, and the diff is the
  record of what moved; treat a failure as a real change to the bytes. Hashing in QuickJS is the long pole (about 150
  ns a byte): the baseline takes about 60 s with fixtures.

### The recorded menus, consoles and CLI help

Goldens of the mock tier, held on every host: they record what the shell builds, so no compiler moves them. A failure is
a real change to what a user or the engine is given; an intentional one re-records the cases it moves in the same
commit, and the file's diff is what to review.

| Golden (under `packages/retroplug/test/`) | What it holds | Re-record |
|---|---|---|
| `menu/recorded-matrix.json` | each case's menu tree, what every cycler step writes and stages, and the card dialogs | `RP_MENU_MATRIX_UPDATE=1 pnpm test menu/recorded-trees` |
| `menu/menu-dump.json` | every field of every row, over those cases and more | `RP_MENU_DUMP_UPDATE=1 pnpm test menu/menu-dump` |
| `consoles/recorded.ts` | the console registry's answers: tables `classify`, `battery`, `knobs`, `streams` | `RP_CONSOLE_RECORD_UPDATE=1 pnpm test consoles/registry` |
| `cli/recorded-help.json`, `cli/recorded-index.json` | each CLI tool's help, and the command index | `RP_CLI_HELP_UPDATE=1 pnpm test cli/cli` |
| `graph/golden/build-graph.json`, `build-graph-roles.json` | the documents `buildGraph` builds | `RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-goldens` (and `graph/build-graph-role-goldens`) |

`1` re-records every case; `<case>[,<case>...]` in its place re-records those alone (the graph goldens, whose cases
share documents, re-record whole). Every one is refused in CI, where `CI` is set
([_rerecord.ts](../packages/retroplug/test/_rerecord.ts)). The run that re-records a menu, console or help golden
still fails for each case that moved, showing how, and the plain rerun is the check.

### The test tiers

| Tier | Backend under test | Command | Runner | Test dir |
|---|---|---|---|---|
| **mock TS** | [`testing/mockBackend.ts`](../packages/retroplug/testing/mockBackend.ts) (in-memory, no native, no emulator) | `pnpm test` | [run-tests.mjs](../packages/retroplug/scripts/run-tests.mjs) on the `tjs` binary | `test/` |
| **real host** | the real Backend RPC surface (fs/config/codec + a live `SameBoySystem` on the real engine graph, the protocol script nodes running in its script host) | `pnpm test:native` | [run-native-tests.mjs](../packages/retroplug/scripts/run-native-tests.mjs) on `retroplug-host` | `test-native/` |
| **LVGL React UI** | the real UI bundle on a software LVGL display driven by `UiHarness` | `pnpm test:ui` | [run-ui-tests.mjs](../packages/retroplug/scripts/run-ui-tests.mjs) on `retroplug-ui-test` | `test-ui/` |
| **C++ unit** | native classes directly, no TS in the loop | `pnpm test:plugin` | [run-plugin-tests.mjs](../packages/retroplug/scripts/run-plugin-tests.mjs) over the Catch2 binaries it lists | `packages/native/test/`, and each package's `native/test/` |

**The native and UI tiers' two modes.** Both runner modes bundle the pack way: against their mode's product tree, with the
render set's shared modules external and a prelude (`_packsPrelude.ts`) that awaits the launch packs' parts and fails,
naming why, unless every pack of the mode loaded (the runners' `__MODE_PACKS__` define names them, and
`packs-settings` holds the Packs page to that set rather than to the host's own report). The default mode runs on the
shipped `desktop` list with no launch pack: a file in a runner's fixture table gets `consolefix` or `trackfix` on
`RETROPLUG_PACK_PATH` ([the fixture console](#the-fixture-console-consolefix)). `--packs` runs every file on `desktop`
again (`retroplug-host-packs`, `retroplug-ui-test-packs`) with the fixture console on `RETROPLUG_PACK_PATH`, the mode's
one pack (`consolefix`, which the prelude requires), so every case runs with a console that came as a pack; a
`packless/` file meets a host with none. Both modes set `RETROPLUG_NO_BUNDLED_PACKS=1`, so no file meets a pack a
build left beside a host. `retroplug-host` loads the launch packs in both.

**No shell test rides an outside pack.** No cart test is left in this tree, and no console pack's either: a NES pack's
tests are its own repo's, and BlipToaster's, smsggdj's and risa's tests are their repos'. BlipToaster's 11 test files
are its pack's own, run in its repo's CI by the `pack` job and by its scheduled check, against the SDK. **risa's tests
are its repo's own**: its 47 files (`test/cli`, 43, and `test/parity`, 4), SDK-only like smsggdj's, run in its repo's
CI on all four platforms (the public set, each gated file its count of skips) and in the index repo's `packs-ci`; the
ROM cases and the goldens that need them run in the full run by hand, with the resources tree on `linux-x64-gnu13`.
Its structural cases run on synthetic saves the pack's own codec writes (at the record versions the real saves held),
so a public run needs no risa file; its ROM cases and its oracle cases read the local resources tree
(`<resources>/roms/risa`), which is in no repo, through `-- --resources`. smsggdj's tests are its repo's own too
(`test/cli`, 21 files, and `test/parity`, 2), SDK-only (importing `retroplug-cli`, `pack:smsggdj/*` and their flat
siblings): its CI runs all 23 on all four platforms, and the index repo's `packs-ci` runs them against a RetroPlug SDK
and the Mesen pack it built first ([the part 6 design](../docs/downloadable-packs-part6-design.md) section 7). Every
other case that touched a NES, SMS or GBA either moved to the Mesen repo's own tests or rides mGB,
[`consolefix`](#the-fixture-console-consolefix), `trackfix` or the stub `nes` console, so no RetroPlug shell test
depends on an outside console pack. The stub (`packages/retroplug/test/_stubNes.ts`, node type `rp.stubnes.nes`, core
`stubnes`) is a pure-TS console descriptor claiming platform `nes`, with no native part and in no product: the N8
packages (`n8`, `n8-wire`) act whenever some pack claims `nes`, so their tests plan against it in the pure tier, where
no core runs. In the C++ tier `retroplug-products-test` links the `desktop` list's packages for the product table and
runs no core, and `retroplug-engine-graph-test`, `retroplug-audio-test`, `retroplug-packs-test` and
`retroplug-packs-heap-test` load no outside pack (the cases that rode a NES ride `consolefix` or mGB; the
Mesen-subject ones are the Mesen repo's own).

Each pnpm script first builds its runner via `cmake-build.js` (mock → `tjs-cli`; native →
`retroplug-host`; UI → `retroplug-ui-test`), so a `pnpm test*`
invocation is self-contained. The mock tier is decoupled from the C++ plugin build entirely — it
needs only the `tjs` binary and esbuild, which is what lets the whole application layer (project /
systems / paths / recent / config / SRAM / kits) be tested without an emulator in the loop.
The script nodes are tested there too, each over a `Block` stand-in, in the package whose node it is
([lsdj/ts/test/lsdjSerialOut.test.ts](../packages/lsdj/ts/test/lsdjSerialOut.test.ts),
[mgb/ts/test/mgbMidi.test.ts](../packages/mgb/ts/test/mgbMidi.test.ts) and each cart's beside them, where the role
tests that drove the DSP kernel moved when it was deleted; the controller session's stays with the shell, in
[test/script/nodes/](../packages/retroplug/test/script/nodes): `lsdjSerialOut.test.ts` holds MI.OUT's and
master sync's messages each at its frame in its own block, and master sync's stop 200 ms after its byte across a
change in the host's rate, read off each block's transport), and so are the pure functions they run (`test/dsp/`,
and the carts' own, where [lsdjArduinoboy.test.ts](../packages/lsdj/ts/test/lsdjArduinoboy.test.ts) feeds the MI.OUT
and master-sync decoders one byte stream cut into 1-frame, FL-style
ragged, FL's split 256-frame, longer ragged and 1024-frame blocks and holds every cut to the same messages at the
same absolute frames, so the decoders add no dependence on the split, MI.OUT's stream spanning 10155 frames so that
every cut lands at places of its own; holds master sync's stop 200 ms after its byte across a drop and a rise in the
host's rate and two changes inside one silence, and at a block's first frame where a rise leaves it overdue; and
holds the emit's five arguments, 0 past the length, for every length each decoder sends), with the zod-free settings
schema held to zod's own output (`test/graph/settings-schema.test.ts`) and the script-node bundle held free of zod
(`test/script/bundle-no-zod.test.ts`, which builds it with the build's own options in a `node` child (the runner's
`RP_NODE`) and reads esbuild's metafile, with a 200 KB bound on the bundle). The protocol nodes' port names are held
to their modules by `test/graph/protocol-nodes.test.ts`, which holds a type that reads a system's `serialOut` to
being some role's `out` too, and an `out` to reading neither routed MIDI nor launches; and `buildGraph`'s documents
with roles to `golden/build-graph-roles.json` by `test/graph/build-graph-role-goldens.test.ts`, which holds every
wire of them to run forward and none to be a feedback wire, and which `RP_GOLDEN_UPDATE=1` re-records.

In the real-host tier, beside parity, a few files hold timing to tolerances the baseline's bits cannot state:
`lsdj-mastersync` holds master sync to one story in 1-frame, FL-style ragged and 1024-frame blocks at 44.1 and 48 kHz,
and its clocks to LSDj's tempo in absolute frames in every split (consecutive clocks of a run within 3% of a tempo
period, a run's first gap, which LSDj sends early, within 30%), which a decoder sending at a block's frame 0 fails in
the ragged and 1024-frame splits; `lsdj-midiout` holds MI.OUT's messages to frames inside their blocks, most past frame
0. `dsp-bench`, in a profile host only, holds an mGB window and a playing LSDj's master-sync and MI.OUT windows to zero
allocations a block (`RP_BENCH_LSDJ=0` leaves the LSDj windows out; [08-profiling.md](08-profiling.md)). CI decodes no
real LSDj's MI.OUT: the fixture-free `HostIo.test.cpp` cases hold the capture's wiring, that mGB's idle line decodes to
nothing, and a real mGB capture clocked through a master-sync decoder, while the real decode is the fixture-gated
`lsdj-midiout` files' and parity's, and the clock path's one real-LSDj case is `lsdj-midiout`'s N command of 0x7F
([docs/lsdj.md](../docs/lsdj.md)); its other cases are the decoder's unit test, `lsdjArduinoboy.test.ts`.

The C++ unit tier's binaries are the [`pnpm scripts`](#pnpm-scripts) table's `test:plugin` row, which says
what each case holds; four carry most of the engine's work, and each has a line here:

- `retroplug-engine-graph-test` (`packages/native/test/engine-graph/*.test.cpp`) holds the engine's graph to the cores
  it wraps, bit for bit; its tags include `[alloc]`, `[video]`, `[input-drops]`, `[devices]`, `[capability]`,
  `[n8-node]`, `[n8-adapters]` (`N8Adapters.test.cpp`), `[launchpad]`, `[stage]`, `[offline]` (`OfflineJobs.test.cpp`),
  `[storage]` (`HostFolderStorage.test.cpp`, the engine's emulated card over a core's folder: the path rule, a symlink
  or dangling link out of the folder refused, a missing root listing empty, a write's parent folders, the delete rule,
  and `Capabilities.test.cpp`'s storage jobs), `[engine-jobs]`, `[script]`, `[packs]`, the hidden `[bench]` and
  `[offline-bench]`, and a profile build's `[profile]`.
  The detail is the designs': C2 section 6, C3 7, C4 6, C5 10, F2 8, D2 3 and 11, D3 10, B3a 7.3, C1 9, B3b 6 and 9, and
  the serial-out move's 8 and 12.
- `retroplug-graph-test` holds the DSP library and its nodes (`[dsp]` with `[dsp][dpcm]`, `[dsp-nodes]`,
  `[dsp-resample]`, `[dsp-buffer-nodes]`; the D1 design's sections 6 and 10) beside the graph's foundations.
- `retroplug-dynparams-test` is the odd one out: it compiles DPF's format-neutral core (`DistrhoPlugin.cpp`) with
  its OWN `DistrhoPluginInfo.h` first on the include path, building no plugin format, to drive
  `PluginExporter::reinitParameters` over a toy plugin.
- `retroplug-device-mode-test` holds the node SDK built for the RP2350 to the desktop's (the E1 design's section 8,
  E3's 8, E4's 7): `rp.core` and `rp.dsp`, and in the `[device-check]` cases `rp.n8.nes`, `rp.launchpad.surface-in` /
  `-out`, `rp.device.midi-in` and `rp.devtest`, compiled with `RP_DEVICE`, `-fno-exceptions` and `-fno-rtti` into an
  object library that also builds the box's link in device mode (`BoxCartLink`). `[script-pack]` has 51 cases (its
  fixture packs in `test/device-mode/script-packs`), `[n8-policy]` holds the policy's heap over 64 full blocks,
  `[plan]` the loader (an exported document loaded into an arena runs bit for bit as GraphHost does), `[mutation]` every
  bit of three of the four plan blob goldens that pin the format (`plan-blob.hex`, `box-plan.hex`,
  `device-check-plan.hex`; the fourth, `device-check-script-plan.hex`, is the device check's script plan), all recorded
  with `RP_PLAN_BLOB_UPDATE=1`, `rp.device.midi-in` has four cases (`DeviceIo.test.cpp`, tagged `[device-io]`, as the
  box bridge plan case also is), and `[box]` has the `retroplug-export-plan` tool run as a process, which is why the
  binary depends on it. The device check's digest literal is compared only on `linux-x64-gnu13`. Its configure runs five
  refused-source checks (`test/device-mode/refused/`: `HeapType`, `PointerSettings`, `UnguardedValidate`,
  `UnguardedLayout` and, under libstdc++ only, `HeapHeader`), none on MSVC.

The native and UI runners each hand every test a fresh temp dir as `RETROPLUG_USER_CONFIG_DIR`
(isolated real disk). The native runner also injects the resources dirs so tests can locate ROMs by
absolute path; the script nodes need no injection, since every Engine embeds their bundle. The UI runner aliases `import ... from "ui-harness"` to the build's
own [test-ui/uiHarness.ts](../packages/retroplug/test-ui/uiHarness.ts).

## pnpm scripts

Root [package.json](../package.json). Each builds its CMake target(s) first, then runs.

| Script | Builds | Does |
|---|---|---|
| `test` | `tjs-cli` | Mock-backend TS suite (C3's `test/systems/store-resources.test.ts`: each verb's resource and publish order, rollback after a refusal, the construct-time reset, DirectGraph, every put balanced; C5's `test/capability/capability.test.ts` and `test/graph/build-graph.test.ts`'s placement and fan-out cases; `test/capability/storage.test.ts`, the storage ops and `systems.storages` over the mock's emulated card; and the side views and Files' pure parts, `test/ui/grid-cells.test.ts` (the cell order and hit test), `browse-tree.test.ts`, `files-tree.test.ts` and `files-state.test.ts`). |
| `test:native` | `retroplug-host` | Real-host suite, with no launch pack (C3's `test-native/app-construct-edit.test.ts`: a construct-time edit reaches the core with no Reset, and a project with one unreadable ROM loads the rest; C5's `test-native/capability.test.ts` and `test-native/stage-node-midi.test.ts`; `test-native/core-counters.test.ts`: a core's counter comes back by name and grows as it runs (the fixture console's `consolefix.blocks`), and a core that counts nothing and a dead id answer the empty record). |
| `test:n8` | `retroplug-n8-test` + `retroplug-serial-test` | The Everdrive N8 pack's protocol and serial checks (built from `packages/n8/native/test/`; `test:plugin` runs both too, which puts them in CI and `test.bat`): the one Edio held to its byte-level golden (`edio-golden.json`, 28 cases), every status code, one write per frame, a cancel at each step of `bootRom`, the menu commands and operations over `FakeN8`, the facet's sessions and link methods (`[n8-rpc]`, the port guard both ways), the provider (`[n8-provider]`), and `[cart-jobs]` and `[cart-release]` since C5: the link's pause for a job, the SD card's battery file, an upload's stopped streaming, and the note-offs a leaving cart node's held notes get from the serial thread; and `[storage]` (`N8CartStorage.test.cpp`, the cart's SD card as `rp.system.storage/1` over `FakeN8`: each op at the menu, the refusal while a game runs, a path outside the root, a failed transfer's closed file, nested `mkdir`, the not-empty refusal, a job's progress); the serial test also holds a POSIX port exclusive (`TIOCEXCL`: a second open fails busy), on Linux only, where its cases are. |
| `test:ui` | `retroplug-ui-test` | LVGL React UI suite, with no launch pack. `test-ui/files.test.ts` runs the fixture console (`consolefix`, `tone.rpfix`, its card picked through System > SD Card with the file dialog stubbed) with Files open beside it, every action run against the card and checked on disk, then a second card picked and the view checked to follow the rebuilt system; `side-views.test.ts` holds the side-cell layout and remount rules. |
| `test:native:packs` | `retroplug-host-packs` | The native tier again with the console fixture loaded as a pack (`run-native-tests.mjs --packs`): files bundle against the `desktop` registries with the render set's shared modules (zod among them) external, a prelude awaits `loadAppPacks()` and fails unless the mode's pack (`consolefix`) is loaded, and `RETROPLUG_PACK_PATH` names `build/packs/consolefix/<version>` then a fixture file's other fixture packs, with the bundled lookup off. Proves the whole tier runs with a console pack loaded at run time. Files under `test-native/packless/` run in this mode only, with no prelude and no pack on the path: they load what they need through `loadPackNow` from the folders the runner defines (`CONSOLEFIX_PACK`, `PACKS_BUILD_DIR`), which is what proves a project naming missing packs (`missing-packs.test.ts`, `live-load.test.ts`). The script also builds `retroplug-ts-fixture-packs` and `retroplug-packfixture-api-older-pack`, the fixture packs those cases load. Linux CI only. |
| `test:ui:packs` | `retroplug-ui-test-packs` | The UI tier again, the same way (`run-ui-tests.mjs --packs`, the app set external, target es2022 for the prelude's top-level await). The prelude goes only to a file whose bundle reaches the shell's `src/` (a metafile pass decides): a second copy of the shell in the UI's context displaced the device tests' fakes. Linux CI only. |
| `test:plugin` | the Catch2 binaries [run-plugin-tests.mjs](../packages/retroplug/scripts/run-plugin-tests.mjs) lists | Pure-C++ unit checks (no TS runner; exit code is pass/fail; the N8 pair is `test:n8`'s, below, and the serial test runs on Linux only): the per-context routing behind PluginUI's `__rp_*` window hooks ([ContextTargets.hpp](../packages/native/plugin/ContextTargets.hpp), proven on two live `JSContext`s so concurrent instances never cross-route), DPF's dynamic-parameter diff classifier, the class-id counter sync that keeps the DAW-hosted editor from rendering blank, the shared-module loader (`registerSharedModules` over a fixture table: dependencies read first, one copy of a module across two hosts, idempotent per context), the per-channel audio split (the Game Boy package's own cases are `-sameboy-test`, which builds its core directly and links no shell target), the efsw file watcher, MIDI in/out, the control-surface pack's transport, provider and facet (`retroplug-launchpad-test`: a claim's generation and close bytes, the writer thread and its UI queue, `PortClaim` and `MidiPortPool`'s held edge, the port filter, the provider's `wake`, and the facet's twelve methods over a scripted device), the Lottie decoder, the packs (`retroplug-packs-test`: the folder model, the loader's refusals, a launch, packs in running Engines and the fixture console as a pack, [spec/02](02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)), the node-graph engine's foundations (`retroplug-graph-test`, the fixed-capacity settings types `[settings-types]`, the field walk `[fields]` and the enum scan `[enums]` among them), the node SDK built for the device (`retroplug-device-mode-test`, below), and the engine on that graph (`retroplug-engine-graph-test`): each system node rendering what its core renders driven directly, bit for bit, its inputs, settings and params included (every setting reaching its core at the next block through its value guard and all of them at activation, a param at the node's first block, `Engine::setParam`, and an LSDj's capture switching in the block its decoder first runs in the new mode: [modular-graph-phase-c2-design.md](../docs/modular-graph-phase-c2-design.md)); each system node builds its core at activation from the resources its settings name (C3, [modular-graph-phase-c3-design.md](../docs/modular-graph-phase-c3-design.md)): its ROM and seed bytes as resources, its construct-time fields, each console's bits held against a directly built core, and a refused plan unwinding the cores and pins it built (the resource pins themselves in `retroplug-graph-test`); a warmed core's whole block allocates and frees nothing, emulation included, and does so with a block's host input staged into it too (C4, [modular-graph-phase-c4-design.md](../docs/modular-graph-phase-c4-design.md)): the whole block for a Game Boy and for the fixture console, each also through the Engine across its state publishes, with every counted window carrying a block's host input (the Engine's being what the host staged between blocks) and holding that none of it was refused (`inputDropped()` unchanged, and each non-press door's accepted count checked exactly), the node-level ones proved to have emulated by the frames they captured and the Engine one by its work RAM, a live arm sizing nothing (on the fixture console), a re-activation growing a Game Boy core's block buffers, and a node sizing its core to its plan rather than the engine's default (the suite's `CountingAllocator` counts the C library's blocks on request, glibc only and never under a sanitizer, so the arm's case skips where `countsCAllocations()` is false, and the whole-block cases prove the operator-new half where it cannot); a freshly built core's first block costing the boot savestate capture and nothing else (a Game Boy built directly and by the Engine); the ingress queues a block's input lands in bounded and sized when the core is built (a `[input-drops]` case per queue kind, the bounds held to the four declarations `ports.ts` makes (a Game Boy's `serialOut` capacity is native), and `FixedQueue` / `FixedByteRing` / `SortScratch` unit cases in `retroplug-graph-test`, the sort's bound (a full reversed queue, about n * (ceil(log2 n) + 1) moves) counted rather than timed); each console's published frames held to recorded hashes (`[video]`, a frame's buffers being reused); the tap a capability a console declares, the fixture console's and not the Game Boy's (the engine's tap and build check name no console: it arms through `SystemBase::channelTap()`, and since C5 it makes no console check at all), the engine's build seam (F2: a request that names no build function refused, claiming nothing; a fixture console package the engine places, builds, slots, runs and frees with no console named; and a plan whose system slot would stay null refused before it is published, the running plan untouched); the engine placing, re-arming and freeing what the documents TS builds say, the idle seam both host loops call (`HostServices::reclaimOnIdle`) freeing a replaced plan with blocks running, and `host/IdleReclaimProbe` (which the two host smokes arm) driven to its pass over an audio thread; a core joining and leaving beside a plan that publishes its state every block, and a snapshot claim that shares no memory with a state publish on another thread (the registry driven from two threads, which the thread sanitizer holds); the host MIDI I/O nodes moving what the hosts stage and drain (the staging sorted and taken with no allocation); C5's hardware nodes ([modular-graph-phase-c5-design.md](../docs/modular-graph-phase-c5-design.md)): device links over fake devices, a host that owns no device and the state its handles answer, the expansion volume through the interface, acquire and release across a reactivate and a teardown, a handover that never leaves the link with no holder, a warmed block touching both links allocating and freeing nothing, the capability jobs on each emulated console against the system-id RPCs and the ROM file (the ROM title stopping at its first non-printable byte), a node that presents no capability, a battery dump holding what `readSram` answers, a write completing at the block that publishes it (or in the call while no audio thread runs), a node removed or a plan replaced under a job, the engine's 64-job bound, a real device thread's progress, a warmed block with writes in flight, one guard holding the engine's audio-thread ownership bit per case, `rp.n8.nes` receiving from one source what a system node receives, in order and at their frames, its expansion volume, its owed note-offs, the held notes it hands its link when it leaves the plan (an idle reclaim with blocks running freeing the replaced plan with no further publish, and allocating nothing when nothing came back), and its job refusals and abandonment, its being `unique`, the node behind a real Engine driving the production adapters (`N8CartLink`, `N8Host`, `N8Link`) down to a fake serial port, the jobs and a host's teardown with a note held each in a section of its own (`N8Adapters.test.cpp`), the surface's two nodes (the drain at frame 0, the queue's bound, the first-block discard, uniqueness, the link taken once each), a staged message reaching the node the running plan places under its id (in both orders relative to the swap that changes which plan runs), and every golden document planned and run with the device nodes in place, the driven role runs comparing each cart node's pushes byte for byte with what the system it drives accepted (the fixture console's cart; one cart per document, the matrix's quiet block comparing empty to empty; a row naming the stub console's `rp.stubnes.nes` is left out, as no binary here plans it); TS nodes behind the C ABI in the script host (marshalling, the JS-owned audio copies, promise jobs, reshape, creation at adoption and release at reclaim, a throw's count (a failed write onto what a node holds among them, while one node's prototype setters charge no other, its prototype methods are adopted by none and it replaces no method of the frozen `Block` prototype), the CPU-time call deadline, an audio thread running them while the control thread replans; a profile build adds eight `[profile]` cases, which `tools/run-profile.sh unit` runs); script node packs beside the built-in one ([ScriptPacks.test.cpp](../packages/native/test/engine-graph/ScriptPacks.test.cpp) and [ScriptPackReloads.test.cpp](../packages/native/test/engine-graph/ScriptPackReloads.test.cpp), [modular-graph-phase-c1-design.md](../docs/modular-graph-phase-c1-design.md)), each in runtimes of its own (a getter on `Object.prototype`, a replaced `Array.prototype.push` and a global reaching no other pack's node), its promise jobs and memory limit faulting only its own nodes, loaded, reloaded and freed while an audio thread runs blocks, each refusal changing neither the types a document can name nor the running plan, a reload's replan carrying the running plan's tap as it is, and the control thread's calls into a pack held to the call deadline; the protocol script nodes, in the documents `buildGraph` builds (read from its role goldens, the systems stood in for by probes, the script nodes run in `buildGraph`'s plan order), held to the digests of what the DSP kernel they replaced was recorded sending, block by block, but for the host MIDI out of MI.OUT and master sync, which `rp.lsdj.serial-out` sends at each byte's frame by design, three cases holding that decoder's recorded digests, and every case that records digests a second one over its system inputs alone, equal to what the rig gave at the commit before the decoder moved, so the move changed no system input ([ProtocolNodes.test.cpp](../packages/native/test/engine-graph/ProtocolNodes.test.cpp): every routing, every LSDj sync mode, a controller session, its launches behind routed MIDI and its host MIDI out merged by frame with two LSDjs' in an exact interleave, state across structure changes, a throw stopping only its own node, and a block that fills `rp.host.midi-in` reaching an mGB and a NES whole; and, checked directly, a controller's session kept through a system added behind it, and every structure's script nodes running in `buildGraph`'s order), a Game Boy's serial input hashed byte by byte so how a node groups same-frame bytes moves no recorded value; `rp.host.midi-out`'s systems form, each message under its input's system, its inputs merged by frame with ties in input order, and nothing handed out earlier than a frame already handed out or past the block's last frame whatever an input's queue holds (`HostIo.test.cpp`, the guard through a test node that writes its own queue out of order and past the block), and `Engine::setGraph` refusing a second `rp.host.midi-out` as it refuses a second host input, while a second device node is the planner's `unique` flag; `rp.lsdj.serial-out` on an engine, decoding what an mGB core captures on its link port into host MIDI inside each block and at each byte's frame, the one fixture-free run of a real capture through the real decoder, and sending master sync's stop at the first frame past 200 ms after `Engine::setSampleRate` drops the rate during a run; and every document in `buildGraph`'s goldens planned on the engine with real cores and run for a block with no node faulting (`Engine::faultCount`), no script node throwing, no message dropped and no system node's settings naming a field its type does not read (a C++ node ignores one, so a misspelt knob would plan and do nothing), the 33-system `perSystem` ones refused for having more buses than `rp.host.audio-out` takes; the role goldens (`golden/build-graph-roles.json`, `buildGraph`'s own record of documents with every protocol node type, a controller each way and every MIDI routing) run twenty blocks each, the transport playing, host MIDI and a control surface's press staged, and a controller must send its surface something and, driving a real Game Boy, the host its launch. The DSP library and its nodes (D1, [modular-graph-phase-d1-design.md](../docs/modular-graph-phase-d1-design.md)): `retroplug-graph-test`'s `[dsp]` holds each kernel to the same input split any way (the resampler's chunking, every block split, 1- to 16-bit dither), a `process` allocating and freeing nothing once warmed with the resampler counted from its first chunk, the verbatim references of every dither algorithm and of both padded error diffusions, the DPCM kernel against a verbatim copy of the retired codec (`[dsp][dpcm]`), and the dither seed's golden; `[dsp-nodes]` holds each node's output to its kernel through a real plan (ragged splits, the gain ramp and snap, the biquad's sweep, type change and its state guard when a sweep passes Nyquist, the dither's seed, per-channel noise, non-finite-input restart and per-channel sizing, a descriptor golden per type, the clamp at each widened bound with the asked value's stream proved different, and the three types planning on the Pico); `[dsp-resample]` holds a 22.05 kHz buffer played into a 48 kHz plan and a 48 kHz one into the kit rate, at six splits, to its kernel's stream, a loop committed after the buffer ran out, a rate change, a re-activation past the buffer's end that wraps with `loop` and clamps to silence without it, a block counted from the plan's first block allocating nothing and the Pico `capability` refusal, the node itself also absent at link time; and `retroplug-audio-test`'s `[dither]` holds the TPDF seed (the compiled banks are `test:native`'s, see [the kit baselines](#the-kit-baselines-kit-baseline-kit-compile)); `[dsp-buffer-nodes]` holds the three buffer-reading nodes to the kit arithmetic (normalize whole and split, its peak and a committed gain, a dither's `seedFrom` and a committed seed, the DPCM's bits and its rebuild, a block counted from the plan's first block, the refusals, and the Pico plan), D3's engine jobs are `[engine-jobs]` in the same binary (`test/engine-graph/EngineJobs.test.cpp`: a render as a job against the same render run directly, the worker budget and first-in-first-out order, cancel at boot, mid-render and after the body, an engine destroyed with renders in flight, a flush-to-zero submitter, continuous blocks and the carry's keys, per-channel stems; `[engine-jobs-hff]` is the fixture-gated auto-detect case), and D2's offline pool is `retroplug-engine-graph-test`'s `[offline]` (a document run to completion against the same nodes run directly, the pool's workers and bound, a cancel, a teardown's abandonment, the RPC's samples, both windows and the cap arithmetic, the file input against `SampleCache`, the live plan unchanged beside a job, the guard count and non-finite flag, the FP environment, and a hidden `[offline-bench]`). A hidden bench in it, `ScriptBench`, times a script node per block, and the protocol nodes in their plan (an LSDj in MIDI sync, and one decoding MI.OUT, its decoder after the systems), at 1, 64 and 512 frames (`build/bin/retroplug-engine-graph-test "[bench]"`). E1's `retroplug-device-mode-test` ([modular-graph-phase-e1-design.md](../docs/modular-graph-phase-e1-design.md) section 8) compiles `rp.core` and `rp.dsp` with `RP_DEVICE`, `-fno-exceptions` and `-fno-rtti` into an object library reached through the C ABI and holds 96 cases in eight files: a device-mode node created from msgpack renders bit for bit what a desktop-mode node renders from the same settings as JSON, for every portable type over a table of settings, allocating nothing in create, process or destroy; the desktop reads msgpack the same; the decode defaults a missing field, skips an unknown one and refuses what JSON refuses in the same words, naming the field (two inputs part by choice, pinned: design section 6); the JSON to msgpack converter; and nineteen `[device-check]` cases that hold the image's cases to the manifests' device entries, run the whole check in the image's arena with no allocation, stop it at each of its failure steps, judge its 10-node plan and run the devtest script pack's side (its types, a bench, a 4-node script plan held to the desktop's digest, the clock a node's deadline is read from, the deadline case's loops over a builtin in the box's pack's heap, the policy case's worst blocks); the script host (E4, [modular-graph-phase-e4-design.md](../docs/modular-graph-phase-e4-design.md), `[script-pack]`, 51 cases in the `ScriptPack*.test.cpp` files, `N8MidiPolicy.test.cpp` and `DeviceCheck.test.cpp`): a TypeScript node on MicroQuickJS in both builds of the host, its block API, every fault (a throw, a deadline, a loop over a builtin held to it, the bytes a comparison reads and a callback's returns counted toward the next poll, the calls `call`, `apply` and a bound function hand on polled, a heap running out silencing only its pack, the engine's dropped exceptions, a getter the host reads, the re-entry cap), a warmed block allocating nothing, a plan exported and loaded over the device-mode builds digest-identical to GraphHost and the loader's package memory, with `[n8-policy]` holding `rp.n8.midi-policy` to `rp.core.midi-filter` message for message and `[debug-gc]` running the packs on an engine that collects at every allocation; the plan loader (`[plan]`: an exported document loaded into an arena equals GraphHost's run bit for bit, every refusal, every bit of three of the blob goldens flipped (`[mutation]`), four blob goldens pinning the format), `rp.device.midi-in` (`[device-io]`), the box's host pieces (`[box]`) and `UsbCdcTransport` over a fake TinyUSB (`[usb-cdc]`). Its configure also runs five refused-source checks (a heap type, a pointer in `Settings`, an unguarded `validate`, an unguarded `adjust_layout` and a heap header must each fail in device mode with their own reason; the heap header is skipped under libc++, and none runs under MSVC). The engine-graph binary's `[packages]` holds each product's generated registration to a golden list, and an engine's registry to that list plus the built-in script pack's types and nothing else. The configure holds the products too: `retroplug_check_products` (deferred to the root's end) refuses a binary that links a library carrying the engine, computed outward from `retroplug-backend`, and is no product; `retroplug_check_runtime_libraries` beside it refuses a target that is no host of the txiki runtime or the file watcher and reaches `tjs`, `uv_a` or `efsw-static` by any path, naming the chain. |
| `screenshot` | `retroplug-jack` | Boots the standalone headlessly → `/tmp/retroplug.png`, and fails unless the plugin editor's idle reclaimed the plan the audio thread handed back (`host/IdleReclaimProbe`, the only check that the plugin's frame hook still calls `HostServices::reclaimOnIdle`). Needs Xvfb + jackd; not in CI. |
| `sdl:smoke` | `retroplug-sdl` | Headless SDL-standalone boot + shutdown, the frame loop's idle reclaim among the checks (the same probe) and `--perf-defaults` reaching the control plane's graph; needs no display server or audio server. It runs under a `mktemp -d` config dir of its own and the test-only port filter set to a name no port has (`RP_MIDI_PORT_ALLOW=RP_NO_PORT`), so a saved `controlSurface` is never claimed and no real MIDI port is listed or opened (see `sdl:controller`). It pins the `null` audio backend and puts the tracked `/dev/snd` guard in front of `LD_PRELOAD` itself. In CI. |
| `sdl:controller` | `retroplug-sdl` | [tools/run-sdl-controller.sh](../tools/run-sdl-controller.sh): the control surface through the REAL standalone against an ALSA fake Pro MK3 ([tools/fixtures/fake-launchpad.c](../tools/fixtures/fake-launchpad.c)), five legs that each fail if the thing they name is broken (nothing selected and the fake's notes reach the shared stream; a restored pair claimed before the audio device opens and before the stream opens a hardware port (and the notes not reaching it); the device lifecycle's order, Programmer mode first and the release last; a real frame-polled scan persisted and claimed mid-session beside a second device; a second process refused the claim). Linux only (an ALSA sequencer), not in CI, needs `libasound2-dev`. It runs under the TEST-ONLY port filter `RP_MIDI_PORT_ALLOW` (a comma-separated list of port-name substrings, honoured by the pack's lister, opener, pool and link and by `MidiStream`, so a filtered process can neither list nor open a port outside it), which it sets to its two fakes' WHOLE port names - `RPFakeLPProMK3:LPProMK3 MIDI 128:0` and `RPTestKeys:RPTestKeys 129:0`, the fake's client name being one no real device has - itself, refusing to run if a caller set the variable at all. Its listing pass, before anything is claimed or probed, fails if any other device appears AND if a listed port that is not a fake is named like a Launchpad, so a real Pro MK3 stops the run even if the list is loosened later. It pins `null` as its audio backend and puts the tracked `/dev/snd` guard ([tools/sdl-audio-guard](../tools/sdl-audio-guard)) in front of `LD_PRELOAD` itself. |
| `device:check` | `rp-device-check` | [tools/build-device-check.sh](../tools/build-device-check.sh): builds the cases generator and `retroplug-export-plan` in the desktop build (configured first), then the RP2350 image of every portable node type of `core dsp n8 launchpad device-io devtest` (26 types, the devtest pack's three script types among them, n8's `rp.n8.midi-policy` beside `rp.n8.nes` and the control surface's two), the N8 pack's Edio run over a scripted cart, a 10-node plan exported at build time and run through the loader on a 4 KB stack guarded by `MSPLIM`, and the devtest script pack on MicroQuickJS (a bench, the deadline case's loops over a builtin and a 4-node script plan, whose stack is judged in two phases), with `-Werror=stack-usage=1024` on every compile (Pico SDK 2.1.1 via `PICO_SDK_PATH`, falling back to `/workspaces/pico-sdk` when unset; `arm-none-eabi-g++` 13; reflect-cpp's headers at the desktop's pin; `build-device/`) with a link trap on the heap, on exceptions and on RTTI (87 `--wrap`ped symbols with arm-none-eabi GCC 13.2.1's libstdc++), the trap probe (a program that does `new int(1)` and `std::malloc(16)`, which must FAIL to link naming both), and prints the sizes by owner. The image is built, never run. In CI (linux-x64). |
| `device:box` | `n8_host` (PIO-USB and `RP_NATIVE_USB`) | [tools/build-box.sh](../tools/build-box.sh): builds the Pico box's firmware ([pico/n8-host](../pico/n8-host)), C++ on the N8 pack's Edio and, since E3, a graph host (`pico/host/`) whose bridge is `plan.json` (`rp.device.midi-in` to the `n8` policy, a TypeScript node on MicroQuickJS, to `rp.n8.nes`), exported by `retroplug-export-plan` (built first) into a 64 KiB static arena with `PICO_HEAP_SIZE=0` and `-Werror=stack-usage=1024`, in both USB variants in `build-box/{pio,native}/`, each linked under the same 87-symbol trap over the whole image (TinyUSB and Pico-PIO-USB included) and with its own `n8_host_trap_probe` that must FAIL to link naming `__wrap__Znwj` and `__wrap_malloc`, and prints each image's flash, data and bss. Needs the SDK's TinyUSB submodule (`PICO_SDK_PATH` when it carries one, else `/workspaces/pico-sdk`, said aloud) and a Pico-PIO-USB checkout at 5a37a66 (`PICO_PIO_USB_PATH`, default `/workspaces/Pico-PIO-USB`); no UF2 (`PICO_NO_PICOTOOL`). Built, never run: the rig's gate is `pico/n8-host/loop.sh`, `stress.sh` and `faults.sh`. In CI (linux-x64, beside `device:check`). |
| `sdl:pipewire` | `retroplug-sdl` | [tools/run-sdl-pipewire.sh](../tools/run-sdl-pipewire.sh): stands up a private PipeWire server (its own `XDG_RUNTIME_DIR`, three null sinks, a `default` metadata object, no session manager) and asserts WHICH output device the host opens in BOTH audio modes - an AUTO leg first (no backend flag, the section `auto`, the state a user's config is in: PortAudio's PipeWire host API on the session default), then PortAudio's session-default / explicit-pick / stale-warn / explicit-driver cases, a libpipewire-less run degrading (its `default` a private `ALSA_CONFIG_PATH` config's null PCM; here the host falls back to `null` with a status, and the leg holds exactly that: no card's playback node attempted), 8 channels against a stereo sink (PortAudio: 8 ports, pair 1 linked; SDL reports 8 at the API but its PipeWire node shows 2 ports (only pair 1 reaches the sink), which the backend warns about), and a live menu build over a running SDL stream. The configuration is a `config.json` `audio` block (additive, so unstamped); a leg pins its backend with `--audio-backend`. The SDL and wide legs start wireplumber on a private dbus with its ALSA, v4l2 and libcamera device monitors disabled (the script checks the copied config, and the daemon's log for a loaded one: those monitors are what would open the capture card on `/dev/video0` and mirror the MIDI interfaces), and a missing wireplumber is reported as SKIP (counted, not silent). The whole script runs under the tracked device guard ([tools/sdl-audio-guard](../tools/sdl-audio-guard)) with `NOSND_LOG`, which records every refused device path and every audio-library dlopen, so the run proves no real sound card, capture card or serial device was opened; the guard is built from its source into the run's own scratch directory and self-tests before anything starts. The kit runs it as the guarded `pipewire` leg. Not in CI (the runners have no PipeWire). |
| `audiolink` (`pnpm check:audio-linkage`) | `retroplug-cli`, `retroplug-host`, the Node addon, `retroplug-ui-test`, `retroplug-render-host-test` | [tools/check-audio-linkage.sh](../tools/check-audio-linkage.sh): `readelf -d`/`otool -L` plus `nm -g` hold the products that name no audio backend to naming neither backend (no `rp_portaudio_backend` / `rp_sdl_backend` factory symbol and no `Pa_*`, no audio-library dependency - SDL2 alone would prove nothing, since the window needs it), and `retroplug-sdl`'s backends to staying static. A binary with an empty symbol table fails rather than passing vacuously. |
| `gen:sdk-types` | nothing | [tools/gen-sdk-types.mjs](../tools/gen-sdk-types.mjs) writes the generated region of `cli/sdk-types.d.ts` ([The pack SDK](#the-pack-sdk)); `typecheck` runs it with `--check`. |
| `test:cli-ts` | `retroplug-cli` | Runs a directory of `.ts` tests through the CLI's own embedded stripper + harness - the consumer-kit path ([09-cli-debugging.md](09-cli-debugging.md)); no mode reads packs beside the CLI, so a leg loads only the packs it names. In CI. |
| `test:cli-ts:packs` | `retroplug-cli-packs`, the two packs (`consolefix`, `trackfix`) and their archives, the fixture packs | `tools/run-cli-ts-tests.sh --packs`: the same suite on the `desktop` CLI again, with the fixture console and `trackfix` packs installed from their `.rppack` archives (at their `pack.json` versions) into its scratch data root, so a session's fixture-console and menu-model cases (sections 9b and 9c) run on pack-loaded code; section 10 ([the pack archive](#the-pack-archive)) runs in both modes. In CI, on the linux x86 job (`RP_RENDER_GOLDEN_REQUIRE_TARGET=1`). |
| `validate` | `-clap` + `-vst3` | `clap-validator` + `pluginval` against the built binaries via the shared [validate-plugins.sh](../tools/validate-plugins.sh). Fails if a validator is missing rather than skipping it. |
| `reaper:mgb-smoke-author` | `-vst3` | Authors + bakes the `.rplg` fixture for the Reaper render. |
| `reaper:mgb-smoke` | `-vst3` | Renders `examples/reaper/mgb_smoke.rpp` through real Reaper — end-to-end DAW proof. The `.rpp` fixtures are gitignored and derived: every `reaper:*` run re-authors its own before rendering, so a fresh clone needs no `examples/`. |
| `reaper:all` | `-vst3` | Builds + authors once, then runs the **whole** Reaper leg - **11 checks: 5 audio renders + 6 editor/host checks** - concurrently, with a PASS/FAIL summary ([run-reaper-suite.sh](../tools/run-reaper-suite.sh)). The scenarios, which the single `reaper:*` scripts run too, are listed in [reaper-scenarios.sh](../tools/reaper-scenarios.sh); [run-reaper-suite.ps1](../tools/run-reaper-suite.ps1) carries its own copy. |

`pnpm test` runs the mock-backend TS suite; the native, UI, plugin, and Reaper tiers are invoked
explicitly by their own scripts.

### Running the Reaper leg in parallel

Each Reaper check boots its own headless stack (Xvfb + openbox + dummy JACK + isolated Reaper
config + the built VST3). Individually those are the `reaper:*` scripts; to run the entire leg at
once, `pnpm reaper:all` fans all eleven out concurrently: the 5 render scenarios
(`mgb-smoke`, `mgb-midi-timing`, `lsdj-midi-metro`, `lsdj-arduinoboy-metro`,
`lsdj-midi-drift`) and the 6 editor/host ones (`editor`,
`editor-reopen`, `editor-autoload`, `params-vst3`, `params-clap`, `params-autoload`). The two
multi-instance checks (`reaper:two-instances`, `-load`) are deliberately outside the suite: they
stand up several plugin instances in one host and are run on their own. `params-autoload` loads mGB's ROM file and
needs no pack. The shared bring-up/tear-down lives in one
sourced helper, [tools/reaper-env.sh](../tools/reaper-env.sh), which keys every otherwise-shared
resource off `RP_JOB_TAG` — a **uniquely named JACK server** (`jackd -n` + `JACK_DEFAULT_SERVER`,
the thing that actually lets two Reapers coexist), a per-tag config dir, a `-displayfd`-allocated
Xvfb display, and per-tag logs (under `build/reaper-cfg-<tag>/logs/`). It also sources the tracked device guard
([tools/sdl-audio-guard](../tools/sdl-audio-guard)) before Xvfb and jackd, so a BARE `pnpm reaper:*` is guarded
rather than only a kit's copy: jackd's ALSA backend opens every card's control node at startup, and this machine's
ALSA default is a real card. Each leg's teardown prints the guard log's counts and fails the run on any refused
card playback, video or serial node (the control-node refusals are the ALSA probe and are only reported). A bare
`reaper:*` run
defaults the tag to the scenario, so single runs are unchanged, and the same keying is what makes two individual
`reaper:*` scripts safe to run in parallel. The renders are
NOT bit-repeatable run to run, even with cores powered on in a fixed state: measured over two
runs of two re-authored passes each, four and then five of the nine legs rendered different PCM in
consecutive passes, and which legs changed from run to run (why is not yet known). So the analyzers judge timing and level with
tolerances, and the bit-exact engine baseline is the headless one ([The parity
baseline](#the-parity-baseline-test-nativeparity)). Cap concurrency with
`RP_SUITE_JOBS`; the default is whatever `/dev/shm` can back (each jackd mmaps ~107 MB), capped at 8,
because a dev container's common 512 MB fits only four and the fifth jackd dies with a bus error while
its Reaper waits forever. Skip the rebuild + fixture regen with `RP_SUITE_NO_BUILD=1`. Not in CI
— it needs a full DAW + X stack.

## The dpf.js seam

The generic framework (DPF, lv_binding_js → LVGL/txiki, rpcpp, msgpack-c, dpf-widgets) lives in the
nested `deps/dpf.js` submodule (documented in its own README), consumed through this seam:

1. **Submodule** - `.gitmodules` registers `deps/dpf.js` (clone with `--recursive`).
2. **pnpm link** - `"dpf.js": "link:./deps/dpf.js"` in the root [package.json](../package.json) `devDependencies`;
   `pnpm install` wires it before the first configure. lv_binding_js has its own pnpm workspace
   (react/react-reconciler/lvgljs-ui) that needs its own `pnpm install` in `deps/dpf.js/deps/lv_binding_js` after a
   fresh checkout, or the UI bundle cannot resolve `react`.
3. **CMake resolve + add_subdirectory** — the root runs `node -e "require.resolve('dpf.js/package.json')"` → `DPFJS_PATH`, then `add_subdirectory("${DPFJS_PATH}" ...)` defines `dpf_add_plugin`, `dpfjs::core`, `lvgl-js-native`, `tjs`, `tjsc`, `tjs-cli`, `rpcpp`, `miniz`.
4. **Use of `${DPFJS_PATH}`**: the shell's `retroplug-tjs-runtime` library compiles the shared txiki host `TjsHostRuntime.cpp` and links `tjs`; the backend takes the bare QuickJS headers (`quickjs.h`) and links `qjs`; the plugin embeds the generic `dpf-widgets/generic/LVGL.cpp` and links `dpfjs::core` + `lvgl-js-native` + `retroplug-tjs-runtime`. All in [packages/native/CMakeLists.txt](../packages/native/CMakeLists.txt).
5. **React resolution** — the UI ([ui/main.tsx](../packages/retroplug/ui/main.tsx)) is bundled by the shared build ([tools/build-shared-modules.mjs](../tools/build-shared-modules.mjs), over the options of [tools/build-ui.js](../tools/build-ui.js)), which resolves `react`/`react-reconciler`/`lvgljs-ui` from dpf.js's own pnpm workspace under `deps/dpf.js/deps/lv_binding_js/node_modules`.

**The txiki fork's own patches.** The nested `deps/dpf.js/deps/lv_binding_js/deps/txiki` is a fork of
`tommitytom/txiki.js` (MSVC fixes on top of upstream), and RetroPlug carries one patch of its own there: the embedder
exit hook (`TJS_SetExitHook` / `TJS_StopRequested` / `TJS_ExitTaken`, `src/tjs.h`, `src/private.h`, `src/mod_os.c`,
`src/eval.c`, `src/utils.c`, `src/vm.c`), which is what lets a session's `tjs.exit` unwind instead of ending the
process inside the call ([spec/14](14-hosts-harnesses.md#retroplug-cli-as-a-test-harness)); `deps/dpf.js`'s own
`TjsHostRuntime.cpp` matches it, skipping the bytecode module's `load` event once an exit has been taken (the module
counts as evaluated, and no JS runs after the exit). The fork also fixes one upstream bug in `src/vm.c`: the
unhandled-rejection dispatch takes each entry off its list before the event goes out, because a listener that handles a
promise (`e.promise.catch()`, or a `.catch` on one still queued) makes the tracker free that entry, which the old
in-place walk then used and freed again (a segfault; `pnpm test:cli-ts` section 6h holds it). A pointer bump reaches all
of that in three commits - txiki, then `dpf.js/deps/lv_binding_js`, then `deps/dpf.js` - because each nested submodule
records the one below it; nothing is pushed without the owner's word, and until the fork's commit is pushed CI cannot
check out the RetroPlug one.
With no hook installed (the plugin, the SDL standalone, the stock `tjs`) the exit is upstream's `exit()`. A change to the
fork's exit or rejection paths is proved by a by-hand leg as well as `pnpm test:cli-ts`: the release CLI is `NDEBUG`, so
a JS reference such a path leaks is invisible to it, and only an assertions build's `JS_FreeRuntime` gc-list check aborts
on one. Build `retroplug-cli` in `build-dbg/` (`cmake -B build-dbg -DCMAKE_BUILD_TYPE=Debug`) and run
`RETROPLUG_CLI=build-dbg/bin/retroplug-cli tools/run-cli-ts-tests.sh`; CI has no Debug tree, so this is not CI
([A session's exit](14-hosts-harnesses.md#a-sessions-exit)).

The shared C++ contract (`SystemBase`, the capabilities, the build request) is `retroplug-system`'s, and each console's
core is its package's (`retroplug-sameboy`); the transport primitives the cores and the host share
are `system`'s too (`packages/system/native/src/transport/`), while the shell keeps `SampleCache`, `FileSync` and
lodepng, beside `retroplug-graph`, the graph the engine runs on. The product links the packages it lists
([cmake/packages.cmake](../cmake/packages.cmake)). See [01-architecture.md](01-architecture.md) for the "shared core"
boundary.

## The headless verification loop — which command proves which change

Pick the cheapest tier that actually exercises the code you touched. Trust-but-verify: a claim that
"tests pass" should be backed by an exit-zero from one of these.

| You changed… | Prove it with | Why this tier |
|---|---|---|
| **Application-layer logic** — stores, project model, path/sibling/suffix resolution, config schemas, routing, recent, kit selection | `pnpm test [slug]` | Runs the real TS against the mock backend on `tjs`. No emulator, ~instant. The canonical first stop for anything in `packages/retroplug/src` that doesn't need a live core. |
| **The engine's output, bit for bit**: routing, block handling, MIDI staging, sync, anything Phase B moves | `pnpm test:native parity` | The parity baseline: one changed bit in any lane, MIDI byte or RAM byte fails, which RMS-based tests never see. |
| **A kit compile**: `src/kit`'s chains, the packing, the bank, and the offline seam they run on | `pnpm test:native kit` (`kit-baseline`, `kit-compile`, `kit-dither`) and `pnpm test:native offline-run`; `pnpm test:ui kit-compile` for the plugin's facets | The 39 baseline banks and the 12 edge banks, exact bytes on `linux-x64-gnu13` and each case's self-agreement plus the structural asserts elsewhere ([the kit baselines](#the-kit-baselines-kit-baseline-kit-compile)); `offline-run` is the promise side over the real host, and the UI case settles a whole compile from frame pumps on the plugin's own registration. |
| **A render**: the render library, engine jobs, the CLI's `render`, the Render menu and its badge | `pnpm test:native render` (`render-baseline`, `render-chunks`, `render-cli`; `engine-run` by name) with `RETROPLUG_RESOURCES_DIR` and `RP_FAIL_ON_SKIP=1`, `retroplug-engine-graph-test "[engine-jobs]"` (under `build-tsan` / `build-asan` for the pool), `pnpm test render`, `pnpm test:ui` (`render-menu`, `render-badge`, `render-job`), `pnpm test:cli-ts` | The baseline holds the bytes (exact on `linux-x64-gnu13`), `[engine-jobs]` the pool's threading and the continuous blocks, the UI cases the submission and the badge on a scripted backend and on a real 3 s render, and `test:cli-ts` the real binary's output, exit codes and Ctrl-C. |
| **The DSP kernels/nodes**: the chain's effects and resample, the buffers the kit passes read | `pnpm test:plugin` (`[dsp]`, `[dsp-nodes]`, `[dsp-resample]`, `[dsp-buffer-nodes]`, and `[offline]` for the pool) | The `[dsp]` cases hold the kernels to their padded references at 16 bits where a 4-bit code cannot see a one-ulp move; the nodes' cases hold each node to its kernel, the state guards, the dither's per-channel noise and the buffer-reading nodes' peaks and seeds; `[offline]` holds the job pool. |
| **DSP behaviour / cores / the command-ring & snapshot seam**: the protocol nodes and their wires, MIDI/serial, transport, actual emulator output | `pnpm test:native [slug]` | Runs the **real** Backend RPC surface with a live `SameBoySystem` on the real engine graph, the protocol nodes running in the script host every Engine embeds. Can read emulator state and branch on it. This is the tier that proves audio actually flows. |
| **The pack path**: a pack's folder (`TS_PARTS`, `build-pack-parts.mjs`), the pack hosts, `ensureLaunchPacks`, a shared module set, a dormant cart | `pnpm test:native:packs && pnpm test:ui:packs` | The whole native and UI tiers against the fixture console loaded as a pack; the two scripts build the pack hosts and the pack folders by name first (`retroplug-host-packs` or `retroplug-ui-test-packs`, and `retroplug-consolefix-pack`). A change to a pack's parts (`tools/build-pack-parts.mjs`, `PACK_BUNDLED`, a part's source) is proved by `pnpm test script/build-pack-parts`, `retroplug-packs-test "[packs-script]"` and the two pack modes, and a change to what the SDK stages (`cmake/sdk/stage-sdk.cmake`) by `packages/native/test/packs/console-fixture/tools/ci.sh` against a freshly staged SDK (`build.yml`'s `sdk-fixture` job). |
| **The index client and resolver**: `src/packs/index/`, `src/packs/resolve/`, the CLI's `pack search`, `install <id>`, `for-rom` and `update`, the fixture index, the rule grammar (also in the index repo: change both) | `pnpm test packs` (the `packs/` files above), `pnpm test:native host-fetch` (`fetch` and `tjs.serve` on the host), `pnpm test:cli-ts` (sections 10b and 10c), and `npm test` in the index repo for its tools | The client's cases run the real TS on `tjs` against a signed fixture index and a local server; the native case proves the runtime's `fetch` completes; sections 10b and 10c are the binary's own output and exit codes, by path and over HTTP. |
| **React/LVGL UI** — App/SystemGrid/tiles/Menu, input, layout | `pnpm test:ui [slug]` | Boots the real UI bundle on a software LVGL display and asserts on the live widget tree (structure, not just pixels). |
| **Anything you want to eyeball** in the standalone | `pnpm screenshot` → Read `/tmp/retroplug.png` | Runs the JACK standalone under Xvfb + dummy jackd and dumps the LVGL screen. Drive input mid-run with `tools/standalone-key.sh` using `RETROPLUG_WINDOW_NAME="RetroPlug"`. |
| **The audio-thread / control-thread seam**: `QueuedInvoker`, the command ring, plan swaps, `SnapshotRegistry` publish/read, the release-ring ownership handoff | `tools/run-sanitizer.sh thread` and `… address` | Builds `retroplug-host` instrumented into `build-tsan/` / `build-asan/` (the load-bearing `build/` is untouched) and reruns the audio-thread native tests under TSan / ASan. `thread` proves the seam is race-free; `address` proves the cross-thread ownership handoff (a node builds its core at activation; remove → the replaced plan handed back → the core destroyed and its pins dropped at `reclaim` / `drainReleased`) has no use-after-free or leak. Both are expected to need **no** new suppressions. |
| **DPF wrapper / plugin-format / state-restore behaviour** | `pnpm validate` | `clap-validator` + `pluginval` against the `.clap`/`.vst3`. Catches ABI / state-restore / threading regressions in the format adapters. |
| **The control surface**: the pack's link, claim, pool and facet, the menu's device rows, and TS's restore/scan | `pnpm test:plugin` (`retroplug-launchpad-test`), `pnpm test:native launchpad` (`launchpad-facet`, `launchpad-devices`, over the headless host's scripted device), `pnpm test launchpad`, and `pnpm sdl:controller` (Linux, not CI) for the standalone against a fake device | The pack's binary holds the transport and the facet to its promises (generations, close bytes, one claim per port, the writer never blocking the UI); the native cases drive `packages/launchpad/ts/ui/launchpadDevices.ts` over the real facet, a second PROCESS included; `sdl:controller` is the only check of the whole seam in a product (port filter on). |
| **End-to-end inside a real DAW** | `pnpm reaper:mgb-smoke` | Instantiates `retroplug.vst3` in headless Reaper 7.x, plays mGB, renders audio. The first proof the plugin works in a host (not just the harness, which bypasses DPF). |

### The device build

`pnpm device:check` ([tools/build-device-check.sh](../tools/build-device-check.sh)) builds `rp-device-check`
([packages/graph-runtime/device-check/](../packages/graph-runtime/device-check)), the RP2350 image that runs each
portable type of six packages (`core dsp n8 launchpad device-io devtest`, 26 types, the devtest pack's three script
types among them, n8's `rp.n8.midi-policy` beside `rp.n8.nes` and the control surface's two) once in `RP_DEVICE` mode from its default settings as msgpack, in a
static 400 KiB arena, and then the N8 pack's Edio, menu commands and operations over a scripted cart (`N8Protocol.cpp`:
a boot, a file read, a cancelled boot, every primitive, held on the desktop by a `[device-check]` case), reporting on
the UART. It links with `--wrap` on 87 symbols (with arm-none-eabi GCC 13.2.1; the malloc family, `sbrk`,
`__cxa_guard_*`, every `operator new` / `delete` and `std::__throw_*` the device `libstdc++.a` defines, the throw entry
points, and the exception-handling and RTTI runtime: the personality routine, the catch and cleanup entries,
`__dynamic_cast` and the class `type_info` vtables), so any heap use or throw in what it links is a link error naming
the object, as is an object built with exceptions or RTTI that keeps a handler, a cleanup or a polymorphic class's
`type_info`; a post-link check also refuses an image that defines a wrapper or refers to one. The Pico SDK's
`pico_malloc` is taken out of `pico_runtime` in place, the one part of this image's runtime the trap cannot have (stdio
over the UART links under it); the box's firmware, whose Pico-PIO-USB host makes an alarm pool on the heap, needs more
(below). The pin, the trap list and the in-place `pico_malloc` removal are shared with the firmware through
`cmake/reflectcpp-pin.cmake`, `cmake/device-image.cmake` and `cmake/check-trap.cmake`. The script also links a probe
that allocates and requires it to fail naming `__wrap__Znwj` and `__wrap_malloc`, on every run, so the trap cannot
silently stop reaching the link. It needs `arm-none-eabi-g++` and a Pico SDK (no submodules), and building it needs no
hardware; the CI
linux-x64 job installs `gcc-arm-none-eabi libnewlib-arm-none-eabi libstdc++-arm-none-eabi-newlib`, clones SDK 2.1.1 into
`$RUNNER_TEMP` and runs the script. The image is not run in CI; the controller flashes it once on the rig, where it
prints, in order: the per-type pass (26 types: rp.core, rp.dsp, `rp.n8.nes`, `rp.n8.midi-policy`, the control surface's two,
`rp.device.midi-in` and the `rp.devtest` nodes, the script pack's three among them), the protocol pass, a plan pass, a
script bench pass (a first block, an empty block, a note and a 64-byte SysEx, in cycles and microseconds at 150 MHz from
flash, with the XIP cache's hits), a script deadline pass (`rp.devtest.script-loop`'s ten loops over a builtin, five
after plain code, in a context of the box's pack's heap, each entered, which its line counts, and faulted by its 10 ms
deadline, the worst block judged against a third of the box's 3 s watchdog), a script policy heap pass
(`rp.n8.midi-policy` in a context of the box's heap less 4 KB, over the blocks that fill its heap most: SysEx
left at each place in turn, a 4 KB SysEx after 63 short ones, full queues of SysEx), a script plan pass (4 nodes through
`rp.device.midi-in` and a deep `replace` nest, judged by its digest against the desktop's exactly), the script pack's
report (its memory and the heap in use) and the stack's measured high-water mark, in two phases (the load and the
blocks) for the script plan, each kept 512 bytes under the 4 KB stack. The plan pass loads a 10-node plan (a coupled
pair, a feedback wire, a wired param, eight moves) that `retroplug-export-plan` wrote at build time, through the loader
in the arena, runs 48000 frames in ragged blocks and judges it (within the export's estimate, every move pushed, no
drops, a digest that heard sound); the desktop's digest is printed beside the device's and not judged (FMA contraction
may differ). The script builds the exporter in the desktop build first (`build/` must be configured; its `--packages`
names the packages an image's plan may use), and the image's 4 KB stack with `MSPLIM` as a guard
(`PICO_USE_STACK_GUARDS`) is in its CMakeLists, and `-Werror=stack-usage=1024` comes from `cmake/device-image.cmake`.
Release sizes: core, dsp and the executor were about 42 KB of flash and no static RAM; the whole image is 302 KB flash
(MicroQuickJS 100 KB, the script host 20.5 KB, the executor and the loader about 25 KB, the devtest script pack 22.5 KB,
the N8 pack's nodes and Edio about 14 KB, the devtest nodes 7.5 KB, the n8 script pack 7 KB) and about 424 KB
RAM (data and bss), almost all of it the arena. The image takes a script pack's heap from `RP_SCRIPT_HEAP_BYTES_devtest`
(45056) in its registration (`RP_SCRIPT_HEAP_BYTES_<package>` sets a pack's heap in one image, and is refused in any
build but a device build given `RP_DESKTOP_BUILD_DIR`, or for a package with no script pack), links n8's
script pack's bytecode for its policy case (which registers it at 20480, the box's 24576 less 4096), and `RP_DESKTOP_BUILD_DIR`
(derived from `RP_EXPORT_PLAN_TOOL`) names the desktop build whose generated pack sources it embeds.

`pnpm device:box` ([tools/build-box.sh](../tools/build-box.sh)) builds the Pico box's firmware under the same trap.
The firmware is `retroplug_product(n8-host DEVICE PACKAGES core device-io n8 TARGETS n8_host)`: C++ on the
N8 pack and, since E3, a graph host (`pico/host/`): `plan.json` is exported by `retroplug-export-plan` (built first by
the script, found through `RP_EXPORT_PLAN_TOOL`; `--arena 65536 --sample-rate 48000 --max-frames 256 --header
kBuiltInPlan --packages core,device-io,n8`), embedded as a generated header and loaded at boot into a 64
KiB static arena, with the `n8` script pack's context (MicroQuickJS, wrapped by `rp_mqjs_engine.c` and compiled at
-Os) set up inside it from 32-bit bytecode that stays in flash until the pack's setup copies it. The packages are
compiled with `RP_DEVICE`, `-fno-exceptions` and `-fno-rtti`, linking no allocator (`PICO_HEAP_SIZE=0`, so no `.heap`
reservation), and every compile of the image, the SDK's and TinyUSB's included, takes `-Werror=stack-usage=1024`.
Pico-PIO-USB's SOF timer was an alarm pool made with `malloc`, so the firmware sets `skip_alarm_pool`, runs a static
SOF timer of its own on hardware alarm 2 (`SofTimer.cpp`) and links with `--wrap=alarm_pool_create_on_timer`, since
the config flag alone leaves the function (and the heap) linked; the unreachable wrapper panics. The main stack is 4
KB (`PICO_STACK_SIZE=0x1000`; the PIO-USB image, which links `pico_multicore`, keeps core 1's 2 KB reservation, the
native one has none), asserted only as a reservation of SCRATCH_Y. Both variants, PIO-USB (the rig's; the N8 on
GP2/GP3) and `RP_NATIVE_USB=ON`, link under the trap, each with a probe that must fail to link; the sizes in flash /
data / bss are 199536 / 46120 / 120600 and 199920 / 32084 / 114368, the image running from SRAM (`copy_to_ram`: 358704
and 338824 bytes of the 512 KiB; E3's were 101200 / 23832 / 188020 and 101576 / 9836 / 181788, 312484 and 292636,
before MicroQuickJS, the pack and the halved arena; E2's were 48796 / 15324 / 32360 and 48756 / 1560 / 26128). The
boot prints `[host] plan loaded: 3 nodes, <N> of 65536 arena bytes, 48000 Hz, 256 frames a block`, a line per node, a
`[host]   pack n8, <bytes> bytes` line and, after the first block, the pack's heap in use against its
declaration with the load's and the first block's times, the proof that the plan and the script pack loaded. CI
installs TinyUSB and clones Pico-PIO-USB at 5a37a66 for it. The hardware gate (`loop.sh`, `stress.sh`, `faults.sh`) is
run by hand on the rig with BlipToaster; it is not CI.

**The MicroQuickJS pin is guarded.** The engine's sources in `deps/mquickjs` are upstream's, unpatched; its fixes are
wrappers in [rp_mqjs_engine.c](../packages/graph-runtime/native/src/script/rp_mqjs_engine.c), and a configure-time hash
in [cmake/mquickjs.cmake](../cmake/mquickjs.cmake) guards each upstream span a wrapper replaces or rests on (with
counted mentions of the names it relies on). A bump of the pin that changes one fails the configure, naming the
wrapper: the fix is regenerating the wrapper (re-reviewing it against the new text, then recording the new hash), never
loosening the guard. The wrapper's first fix (the name table's growth under a collection) is guarded by that hash alone,
since no test reaches it. In a device image the engine is compiled at -Os and passes the link trap with `abort` wrapped
(`LINKER:--wrap=abort` on `retroplug-mqjs-engine`, whose wrapper calls the SDK's panic).

**What the desktop's device objects prove.** The `<target>-device` object libraries and the device-mode test's
objects are compiled with `-fno-exceptions` on GCC and Clang, but MSVC keeps its `/EHsc` (a second `/EH` flag is
`D9025`), so only the GCC and Clang builds prove the no-exceptions build.

### Sanitizer specifics

[run-sanitizer.sh](../tools/run-sanitizer.sh) is **not** a pnpm script — run it
directly: `tools/run-sanitizer.sh <thread|address> [slug]`. It configures a separate
`build-tsan/` / `build-asan/` with `-DRETROPLUG_SANITIZE=…`, builds the instrumented host, then
drives it via `run-native-tests.mjs` with `RETROPLUG_HOST` pointed at the instrumented
binary. Default slugs are `dsp-threaded` + `dsp-lifecycle`. Thread mode reuses the Catch2
suppression file ([tsan.supp](../packages/native/test/sanitizer/tsan.supp)), which names only efsw's teardown: the
triple-buffer seqlock needs no entry, since its reader's copy ignores its own racing read under TSan and records the
write of its destination ([SeqlockCopy.hpp](../packages/system/native/src/transport/SeqlockCopy.hpp)); a clean run **is** the
proof that the cores and the built-in script pack's audio runtime are touched only by the thread that runs
blocks. It loads no other script pack: a loaded script pack's runtimes are made, loaded and freed on the control thread
while an audio thread runs blocks in the others, which those slugs never do. The Catch2 cases that do,
`retroplug-engine-graph-test "[packs]"`, are built by name in `build-tsan/` and `build-asan/` and run with the
same options (the C1 design's section 9). The script also runs, in both modes, `retroplug-classid-test
"[pack-followers]"` (the follower registry over two real contexts) and a live load while the audio thread runs
([`test-native/packless/live-load-audio`](../packages/retroplug/test-native/packless/live-load-audio.test.ts) on
`retroplug-host-packs` with the fixture packs built instrumented into `build-<san>/packs`;
`RETROPLUG_PACKS_BUILD` names that folder, as `PACKS_BUILD_DIR` does in the pack mode). Any finding aborts
the host → nonzero exit. The thread run also builds and runs `retroplug-launchpad-test`, `retroplug-midi-test`
and `retroplug-audio-host-test` under ThreadSanitizer after the native slugs, and both runs build and run
`retroplug-packs-test` (a pack loaded on one thread while another plans and a third renders, and the loader's libraries
and held folders; the address run also holds the fixture console's static build and its pack, two copies of one core,
in one process). `retroplug-device-mode-test`'s `[mutation]` bounds checks bite only under `build-asan`, which is run
by hand: no CI or `test:plugin` leg builds that binary there.

**Address mode under the device guard.** A harness that can reach a device runs under
[tools/sdl-audio-guard](../tools/sdl-audio-guard) with the guard in `LD_PRELOAD`, and an ASan-instrumented binary refuses
to start with a preload ahead of its runtime (`ASan runtime does not come first in initial library list`). Two
consequences: the configure and build steps run OUTSIDE the guard (a build opens no device; the instrumented codegen
tools it runs trip the same check), and the runs set
`ASAN_OPTIONS=abort_on_error=1:detect_leaks=1:verify_asan_link_order=0`, which is ASan's own switch for a deliberate
preload order. The run is still guarded in the sense that matters: the guard's interposers are loaded, and its
self-test passes before the binary starts. `tools/run-sanitizer.sh address` cannot be used unchanged under the guard for
that reason: run its two steps by hand.

```
# 1. configure and build, OUTSIDE the guard (a build opens no device; its instrumented codegen tools trip the check)
cmake -B build-asan -DCMAKE_BUILD_TYPE=RelWithDebInfo -DBUILD_TESTING=ON -DRETROPLUG_SANITIZE=address \
    -DCMAKE_C_COMPILER=gcc -DCMAKE_CXX_COMPILER=g++
cmake --build build-asan -j$(nproc) --target retroplug-host

# 2. run guarded, with ASan's link-order check off for the deliberate preload
TMP="$(mktemp -d)"; REPO_DIR="$PWD"
. tools/sdl-audio-guard/guard-env.sh "$TMP/guard"          # (it PROVES the guard is live, and exits if not)
export NOSND_LOG="$TMP/nosnd.log"
export RETROPLUG_HOST="$PWD/build-asan/bin/retroplug-host"
export ASAN_OPTIONS="abort_on_error=1:detect_leaks=1:verify_asan_link_order=0"
node packages/retroplug/scripts/run-native-tests.mjs dsp-threaded
node packages/retroplug/scripts/run-native-tests.mjs dsp-lifecycle
```

## Build gotchas

- **`.pnpmfile.cjs` is hashed into the lockfile.** The root hook turns a RetroPlug package's `retroplug.requires` and
  `devRequires` into `workspace:*` dependencies as pnpm reads its manifest, for `@retroplug/*` names only. The lockfile
  records the file's checksum (`pnpmfileChecksum`), so an edit to the hook is a change to `pnpm-lock.yaml`: run
  `pnpm install` and commit the lockfile with it, or a frozen install fails.
- **`deps/sameboy` is patched at configure, three times.** `cmake/sameboy.cmake` applies three tracked patches
  idempotently (`git apply --reverse --check` no-ops one already present):
  `cmake/patches/sameboy-per-channel-audio.patch` (the per-channel audio tap, `Core/apu.{c,h}`), then
  `cmake/patches/sameboy-process-statics.patch` (the power-on random seed and its enable flag as relaxed atomics in
  `Core/random.c`, the camera's noise seed in `Core/camera.c`, and the SGB's `fm_sin` table built by a load-time
  constructor in `Core/sgb.c`, so that parallel Game Boy cores in engine jobs do not race; it uses GNU `__atomic`
  builtins, which every compiler of the core has: GCC, Clang, and clang-cl on Windows, where `cl` never builds it),
  and then `cmake/patches/sameboy-idle-advance.patch` (the wait-loop seam, `Core/gb.{c,h}`: `GB_idle_advance` asserts
  and clamps a chunk to 32 cycles and `GB_idle_can_skip` reports IME set with no `ei` delay, an enabled interrupt with
  none pending, ordinary run mode, no DMA, no speed switch and no rewind buffer; the wrapper replays a verified wait
  loop one recorded instruction at a time through it, so 32 is only the split size of a step). After any configure
  `git status` shows seven modified files in `deps/sameboy`: expected. The parent repo tracks only the pinned submodule
  pointer, so the patched files are committed nowhere: never reset, stash or commit them, or bump the pointer to absorb
  them. A bump that invalidates any patch fails loudly at configure. The fix is to regenerate the patch.
- **PGO for SameBoy is opt-in, GCC only, and lives in one build directory (`-DRETROPLUG_PGO=off|gen|use`).**
  [tools/pgo-build.sh](../tools/pgo-build.sh) `<dir>` drives it: `off` configures, builds and times the CLI workload
  ([tools/pgo/train.ts](../tools/pgo/train.ts)), `gen` compiles the `sameboy` core and its `retroplug-sameboy` wrapper
  with `-fprofile-generate -fprofile-update=single` and runs the same workload for the profile only, and `use`
  recompiles them with `-fprofile-use -fprofile-correction -fprofile-partial-training -Wno-missing-profile`. Nothing
  else is profiled: the option and `retroplug_pgo()` live in the root `CMakeLists.txt`, which the pack SDK does not
  ship, so no pack is built with them. Every phase reuses the directory because each object's `.gcda` is written beside
  it; the flags also ride the consumers' link line, which is what pulls `libgcov` in. The phase switch is proved, and
  the script fails without it: `__gcov` symbols in the CLI are non-zero after `gen` and zero after `use`, and the
  hottest profiled TU recompiled by its own `compile_commands.json` command with `-o` moved (where GCC finds no
  `.gcda`) must differ from the `use` object. The `.cold` counts are printed and gate nothing. The workload loads no
  pack (its config, packs, cache and index point into the build dir): mGB on its three voices, and the fixture tree's
  LSDj carts (`RETROPLUG_RESOURCES_DIR`) when they are there, each with `idleSkip` on and off. One LSDj song is
  measured and never trained on (`/held-out`). [tools/pgo/report.ts](../tools/pgo/report.ts) prints off against use per
  scenario, flags a slower one, and fails if any scenario's PCM hash moved: PGO may change speed, never output. On the
  host the `use` build measured +9.8% weighted (the held-out LSDj song +11.6% with the skip off and +8.2% with it on),
  no scenario slower and the PCM unchanged. The workload runs as a bundle by path, never through `retroplug-cli run`,
  whose child spawn has no aarch64 binfmt handler under qemu-user. A cross build dir configured by
  `tools/arm-build.sh` trains under `qemu-aarch64-static` through `<dir>/pgo-qemu-root`, a merged loader tree of the
  sysroot and the cross toolchain's target root. It trains the same six scenarios as the host (the held-out song is
  never trained), skips the timing (the device is the measurement) and still compares the gen and use hashes, which
  match. Every scenario boots in 100 ms renders before its savestate is taken: after one long render the state saved
  is the registry's last coarse snapshot, half a second behind, and every pass would re-enter a cart still starting
  up. So `RP_PGO_MS` (the per-scenario window, 1500 ms by default) may go as low as its 200 ms floor. A training run in
  which a scenario printed `SKIP` (no fixture tree) fails the script unless `PGO_ALLOW_SKIP=1`, since a profile without
  LSDj is not the handheld's, and the report fails on a scenario that only one of the two logs holds. The script
  refuses `build/`, and leaves its dir at `use`, where a rebuild after a source edit fails on the stale profile (`-Werror=coverage-mismatch`): it says so at the end, and
  `tools/arm-build.sh` passes `-DRETROPLUG_PGO="${RETROPLUG_PGO:-off}"`, so a plain run puts `build-arm/` back to an
  ordinary build ([docs/arm64-cross-build.md](../docs/arm64-cross-build.md)). No CI or release workflow passes the
  option ([spec/07](07-remaining-work.md#releaseyml-has-no-pgo)); a non-GCC configure refuses it.
- **reflect-cpp carries a tracked patch for MSVC 14.52.** `cmake/reflectcpp-patch.cmake` applies
  `cmake/patches/reflectcpp-msvc-auto-decltype.patch` to the CPM checkout (`reflectcpp_SOURCE_DIR`) the way the SameBoy
  patches are (idempotent); it rewrites `invoke_result_t<decltype(auto_fn<...>), A>` aliases to `decltype(fn(declval))`.
  A pin bump in rpcpp that breaks it fails the configure: regenerate the patch.
- **A pack carries its own licence.** A `LICENSE` file beside its manifest (the fixture console's
  [LICENSE](../packages/native/test/packs/console-fixture/LICENSE)) is copied into the pack's folder by
  `retroplug_pack_module()`, which `retroplug_pack()` calls, so every copy and archive of the pack carries it.
- **No release ships a pack.** Each release job fails if a `packs/` folder reaches `dist/` (`release.yml`'s packaging
  steps); a console beyond the Game Boy reaches a user as an installed pack.
- **The Windows build is `/W4 /WX` on RetroPlug's OWN targets.**
  [packages/native/cmake/warnings.cmake](../packages/native/cmake/warnings.cmake), included at the end of
  [packages/native/CMakeLists.txt](../packages/native/CMakeLists.txt), puts it on the `_rp_werror_targets` list; the
  vendored subtrees keep their own levels, and `RETROPLUG_WERROR=OFF` opts out of `/WX`. Windows is the one platform
  whose compiler sees the `#if defined(_WIN32)` half of a platform guard, so it is where a rotted guard shows up. When a
  warning fires, fix our code; suppress only what we do not own, by number, each `/wd` pinned to the one header that
  raises it, so a new warning class still fails. A level cannot be lowered with `/W0` or `/w`: a second `/W`-family flag
  trips command-line warning `D9025`, which cannot itself be suppressed. That is why GNU/Clang's lever,
  `retroplug_silence_dep_warnings()` in the root [CMakeLists.txt](../CMakeLists.txt) putting `-w` on a dependency's own
  target, is not Windows': that form trips `D9025` on MSVC. A vendored `.cpp` compiled straight into one of our targets
  (lodepng, dpf-widgets' `LVGL.cpp`) takes a per-source `/wd` list through `set_source_files_properties`, appended after
  the target's options so it wins over `/W4`; a whole vendored translation unit with no reason to sit under our level
  gets a target of its own, kept off `_rp_werror_targets` and given the deps' `-w` on GNU/Clang
  (`retroplug-r8brain-base`). Both Windows CI jobs run `windows-2025-vs2026` (VS 2026, MSVC 14.51) to match the dev box:
  plain `windows-2025` ships the same VS 2022 17.14 / MSVC 14.44 as `windows-2022`, and 14.44 and 14.51 disagree about
  which warnings exist, so with the compilers matched a warning CI raises also fails the dev box's build: fix it there,
  in the code, never by a change that only one compiler accepts.
- **arm64 Linux binaries target ARMv8.0-A, and CI proves it.** The Cortex-A53 handhelds and the Raspberry Pi 3/4 lack
  ARMv8.1's LSE atomics; txiki's mimalloc turns its `MI_OPT_ARCH` (`-march=armv8.1-a`) on for every arm64 target,
  which puts an inline `casal` in its startup constructor, so the binary dies with SIGILL before `main` on those cores
  while passing every test on CI's `ubuntu-24.04-arm` runner, whose cores have LSE. The root
  [CMakeLists.txt](../CMakeLists.txt) defaults `MI_NO_OPT_ARCH=ON` (a cache default set before dpf.js is added) on
  every non-Apple arm64 target, so no fresh configure can forget it (a build tree configured before that default
  has `MI_NO_OPT_ARCH:BOOL=OFF` cached and needs `-DMI_NO_OPT_ARCH=ON` once); the compiler's baseline atomics then go
  through libgcc's outline helpers (`__aarch64_*`, LSE only when the core has it). No CI job passes `-mcpu`: the
  baseline is generic ARMv8.0-A, and `-mcpu=cortex-a53` is the local cross build's tuning for one core
  ([docs/arm64-cross-build.md](../docs/arm64-cross-build.md)).
  [tools/check-arm64-baseline.sh](../tools/check-arm64-baseline.sh) `[file-or-dir ...]` disassembles every aarch64 ELF
  under its arguments (default `build/bin`) and fails on any instruction above ARMv8.0-A: LSE, the later extensions
  (RDM, dot product, RCpc, FP16 arithmetic, non-hint pointer authentication, MTE, SVE), the crypto extension a Pi 3/4
  lacks, and CRC32, which ARMv8.0 leaves optional. It allows only code that dispatches at
  run time, by function and only for that class: libgcc's `__aarch64_*` helpers (LSE) and mbedtls's `mbedtls_aesce_*`
  (AES behind its `HWCAP_AES` check). `build.yml`'s `linux-arm64` job runs it on `build/bin` and the staged SDK, and
  `release.yml`'s on `build/bin` before packaging; a run that finds no aarch64 ELF fails. Locally,
  `tools/check-arm64-baseline.sh build-arm/bin` checks a cross build.
- **`NativeFileWatcher`'s `efsw::FileWatcher` member is its LAST**, so the efsw thread is joined before the state its
  callback touches goes; a member declared after it would be destroyed while the thread still runs.
- **The embedded bundles are derived — never commit them.** `app-modules_data.c`, `cp-bundle_data.c` and
  `ui-bundle_data.c` are CMake `BYPRODUCTS` under `build/native/` of the `retroplug-app-modules` custom target,
  regenerated from [tools/build-shared-modules.mjs](../tools/build-shared-modules.mjs) on each build (the CLI's
  `cli-modules_data.c` and `cli-bundle_data.c` from `retroplug-cli-bundle`).
- **`retroplug-ui-test` rebuilds the UI bundle; `run-ui-tests.mjs` alone does not.**
  The UI app bytecode (`rp_ui_bundle`, with the app set's table `rp_app_modules`) is embedded **in the test binary**,
  and the target's `add_dependencies` on `retroplug-app-modules` rebuild it. `pnpm
  test:ui` therefore always tests a fresh bundle. But invoking
  `run-ui-tests.mjs` directly (skipping the `cmake-build.js` step) reuses whatever binary already
  exists — a **stale** UI bundle if you edited `ui/` since. The runner only re-bundles the *test
  file*, not the app. Rebuild the target, or use the pnpm script.
- **`--target retroplug` does not rebuild the standalone.** The umbrella
  `retroplug` builds the plugin libs + regenerates the app module set, but the standalone
  binary `build/bin/retroplug` is produced by `retroplug-jack`. To verify a UI
  change in the standalone, build with a bare `cmake --build build -j$(nproc)` (no `--target`) or
  `--target retroplug-jack` — otherwise the screenshot shows old behaviour against a fresh
  bundle.
- **Don't `rm -rf build` to "fix" CMake.** The configured `build/` is load-bearing for the dev loop;
  the sanitizer dirs (`build-tsan/`/`build-asan/`) are the only ones that get reconfigured freely.
- **A checkout that once held the Mesen submodule keeps `packages/mesen/` as untracked files** after it moves to a
  commit without it (git leaves a submodule's work tree in place). Delete the folder by hand; never let `pnpm install`
  or a configure read it (`packages/*` would sweep a stray `package.json` into the workspace).
- **A build tree from before Mesen left keeps its Mesen copies**: `build/bin/packs/mesen/<version>` and each plugin
  bundle's `packs/mesen` (e.g. `build/bin/retroplug.vst3/Contents/<arch>/packs/mesen`). The standalone, CLI and plugin
  still load that copy as a development pack, which overrides an installed one, so delete `build/bin/packs` and each
  plugin bundle's `packs/` by hand once (never `rm -rf build`).

## Key files

- [CMakeLists.txt](../CMakeLists.txt) — the root configure: deps, the vendored cores, and the single `add_subdirectory(packages/native native)`.
- [packages/native/CMakeLists.txt](../packages/native/CMakeLists.txt) — every native target (backend, hosts, bundles, plugin, ui-test, the Catch2 binaries).
- [package.json](../package.json) — the pnpm scripts.
- [scripts/run-tests.mjs](../packages/retroplug/scripts/run-tests.mjs) / [run-native-tests.mjs](../packages/retroplug/scripts/run-native-tests.mjs) / [run-ui-tests.mjs](../packages/retroplug/scripts/run-ui-tests.mjs) / [run-plugin-tests.mjs](../packages/retroplug/scripts/run-plugin-tests.mjs) — the four test-tier runners.
- [scripts/lib/testPool.mjs](../packages/retroplug/scripts/lib/testPool.mjs) / [skipBaseline.mjs](../packages/retroplug/scripts/lib/skipBaseline.mjs) — the shared pool, the TAP parser, and the skip ratchet.
- [testing/mockBackend.ts](../packages/retroplug/testing/mockBackend.ts) — the in-memory Backend double for the mock tier.
- [tools/run-sanitizer.sh](../tools/run-sanitizer.sh) — TSan/ASan over the native host.
- [tools/run-standalone.sh](../tools/run-standalone.sh) — headless standalone + screenshot.
