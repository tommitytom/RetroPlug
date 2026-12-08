# 07 - Remaining work

This file lists open work only. The commit that finishes an item deletes it, its checklist line and its detail entry
together: never tick an item and leave it. The design docs and the git log are the history, and nothing here records
what was done. Each entry says what is missing and why it matters, and links the design section that found or
deferred it; another spec doc names a gap in a line and links its entry here. Deferred, last, records intent rather
than work.

## Checklist

**Before merge**
- [ ] [The N8 menu's back-channel](#the-n8-menus-back-channel)
- [ ] [The Launchpad real-device checklist](#the-launchpad-real-device-checklist)
- [ ] [The Launchpad's Windows items on a real device](#the-launchpads-windows-items-on-a-real-device)
- [ ] [The overlay strip placement on a real host](#the-overlay-strip-placement-on-a-real-host)

**Package split**
- [ ] [A real component view on a host](#a-real-component-view-on-a-host)
- [ ] [A UI kit compile](#a-ui-kit-compile)
- [ ] [Gamepad axis tokens as action bindings](#gamepad-axis-tokens-as-action-bindings)
- [ ] [Downloadable packs](#downloadable-packs)
- [ ] [The Node addon loads no pack](#the-node-addon-loads-no-pack)
- [ ] [No app caller of loadScriptPack](#no-app-caller-of-loadscriptpack)
- [ ] [The template gaps a second pack meets](#the-template-gaps-a-second-pack-meets)
- [ ] [The N8 provider named by plugin.cmake and the test host](#the-n8-provider-named-by-plugincmake-and-the-test-host)
- [ ] [The view reopen key's width](#the-view-reopen-keys-width)
- [ ] [One owner for the `rp.midi` family](#one-owner-for-the-rpmidi-family)
- [ ] [A config section paired with its UI service](#a-config-section-paired-with-its-ui-service)
- [ ] [F5a's other leftovers](#f5as-other-leftovers)

**Engine**
- [ ] [DAW automation of node params](#daw-automation-of-node-params)
- [ ] [P3: cores borrow their pinned ROM](#p3-cores-borrow-their-pinned-rom)
- [ ] [P4: the snapshot registry's double copy](#p4-the-snapshot-registrys-double-copy)
- [ ] [P7: the rest of the capability split](#p7-the-rest-of-the-capability-split)
- [ ] [SameBoy publishes a no-battery cart's RAM as its battery](#sameboy-publishes-a-no-battery-carts-ram-as-its-battery)
- [ ] [Allocations left on the block thread](#allocations-left-on-the-block-thread)
- [ ] [Input-drop counters beside the graph's](#input-drop-counters-beside-the-graphs)
- [ ] [The host MIDI-in staging](#the-host-midi-in-staging)
- [ ] [Script packs: isolation, reloads, refusals, memory](#script-packs-isolation-reloads-refusals-memory)
- [ ] [Dead code and the kernel test names](#dead-code-and-the-kernel-test-names)
- [ ] [The tap's mode bound](#the-taps-mode-bound)
- [ ] [A narrow host still arms the tap](#a-narrow-host-still-arms-the-tap)
- [ ] [Threaded engine cases are smoke runs](#threaded-engine-cases-are-smoke-runs)
- [ ] [The NES split-render drift case fails on macOS now and then](#the-nes-split-render-drift-case-fails-on-macos-now-and-then)
- [ ] [A plugin with its editor closed has no idle reclaim](#a-plugin-with-its-editor-closed-has-no-idle-reclaim)
- [ ] [A silent plugin after an editor-close suspend](#a-silent-plugin-after-an-editor-close-suspend)
- [ ] [A rate change with the editor closed parks the plugin](#a-rate-change-with-the-editor-closed-parks-the-plugin)
- [ ] [The script node Block has no resource accessor](#the-script-node-block-has-no-resource-accessor)
- [ ] [The command ring and the adoption wait](#the-command-ring-and-the-adoption-wait)
- [ ] [Serial capacities past large blocks](#serial-capacities-past-large-blocks)
- [ ] [A feedback source's capacity change](#a-feedback-sources-capacity-change)
- [ ] [A custom reflector in the device decode](#a-custom-reflector-in-the-device-decode)
- [ ] [A stale tracker sync role stays placed](#a-stale-tracker-sync-role-stays-placed)

**Renders and kits**
- [ ] [A plugin kit row](#a-plugin-kit-row)
- [ ] [The kit patcher's latency budget](#the-kit-patchers-latency-budget)
- [ ] [CI sees 5 of 13 render cases](#ci-sees-5-of-13-render-cases)
- [ ] [A GBA render case](#a-gba-render-case)
- [ ] [A sanitizer leg for renders](#a-sanitizer-leg-for-renders)
- [ ] [Render residuals](#render-residuals)
- [ ] [The behavioural render tests run in-process](#the-behavioural-render-tests-run-in-process)
- [ ] [The statics patch's camera half has no test](#the-statics-patchs-camera-half-has-no-test)

**Pico**
- [ ] [Audio on the box](#audio-on-the-box)
- [ ] [Live plan upload](#live-plan-upload)
- [ ] [A controller path on the box](#a-controller-path-on-the-box)
- [ ] [A 32-bit runner in the build](#a-32-bit-runner-in-the-build)
- [ ] [The box's stats print can stall a message](#the-boxs-stats-print-can-stall-a-message)
- [ ] [A SysEx past 3 bytes allocates](#a-sysex-past-3-bytes-allocates)
- [ ] [The `RP_NATIVE_USB` box image on hardware](#the-rp_native_usb-box-image-on-hardware)

**Feature gaps and SDL**
- [ ] [Raw LSDj Keyboard sync mode](#raw-lsdj-keyboard-sync-mode)
- [ ] [The CLI's N8 tools stream unframed and unguarded](#the-clis-n8-tools-stream-unframed-and-unguarded)
- [ ] [The desktop N8 link stays raw on a late sync](#the-desktop-n8-link-stays-raw-on-a-late-sync)
- [ ] [NES per-mapper expansion sub-channels](#nes-per-mapper-expansion-sub-channels)
- [ ] [The standalone reopens the last project](#the-standalone-reopens-the-last-project)
- [ ] [Live memory-region subscription](#live-memory-region-subscription)
- [ ] [MIDI out past 4 bytes](#midi-out-past-4-bytes)
- [ ] [Mesen .mlb labels in the CLI debugger](#mesen-mlb-labels-in-the-cli-debugger)
- [ ] [SDL host MIDI out at block time](#sdl-host-midi-out-at-block-time)
- [ ] [SDL MIDI-in at frame 0](#sdl-midi-in-at-frame-0)
- [ ] [Per-device MIDI routing](#per-device-midi-routing)
- [ ] [The handheld-perf rebase and the muOS run](#the-handheld-perf-rebase-and-the-muos-run)
- [ ] [The n8-bridge sessions on a real N8](#the-n8-bridge-sessions-on-a-real-n8)
- [ ] [SDL on a real Windows machine](#sdl-on-a-real-windows-machine)
- [ ] [macOS on a real machine](#macos-on-a-real-machine)
- [ ] [Device hotplug and MIDI clock phase lock](#device-hotplug-and-midi-clock-phase-lock)
- [ ] [A really removed audio device](#a-really-removed-audio-device)
- [ ] [SDL's PipeWire node for a wide request](#sdls-pipewire-node-for-a-wide-request)
- [ ] [The PipeWire data loop's RT pin](#the-pipewire-data-loops-rt-pin)
- [ ] [No DAW check records LSDj's MIDI out](#no-daw-check-records-lsdjs-midi-out)
- [ ] [A plain-ROM controller target](#a-plain-rom-controller-target)
- [ ] [DAW MIDI to a cart with no NES system](#daw-midi-to-a-cart-with-no-nes-system)

## Before merge

What `feature/modularize` owes before it merges to main.

### The N8 menu's back-channel

The menu guard tells a menu from a game by the menu's answer to its probe, a `k` on the back-channel outside an ack,
and at the menu writes nothing and watches the FPGA config block
([spec/13](13-subsystems.md#the-everdrive-n8-bridge), [the config watch](../docs/n8-menu-guard-config-watch-design.md),
whose section 1 has what the lab's cart showed: an idle menu silent and answering in 7-13 ms, browsing harmless, a
probe during a browser start ERROR:40, the block's clear on every start). Still owed on the cart: the config watch's
acceptance (its section 5: the block's clear timed at 10 ms on three ROM sizes, then five browser starts each of
BlipToaster and Akumajou Densetsu under `retroplug-n8-hwtest menuguard ... follow`, framed and raw, no ERROR); and a
job submitted right after a power-cycle or a RESET to the menu, accepted and promptly.

### The Launchpad real-device checklist

Design section 8's ten steps, about ten minutes on the desk with the Pro MK3 and LSDj in a ROM, have never run; they
cover the claim and the scan on a real device, which the ALSA fakes stand in for. ([F3
design](../docs/modular-graph-phase-f3-design.md) section 8.)

### The Launchpad's Windows items on a real device

CI's windows job builds and unit-tests the pack but touches no device, so the Windows items are owed on hardware: an
input's exclusivity (a scan's held edge suspends the shared stream's inputs), the unshared `CreateFile` claim (a second
process refused), and the writer thread under WinMM (a bulk repaint does not freeze the UI frame). The held edge is
untested in place: `suspend_hardware_inputs` is a real lever under `_WIN32` alone (`scanSuspendsInputs` in
[PortFilter.hpp](../packages/midi/native/src/midi/PortFilter.hpp); an ALSA sequencer input and a CoreMIDI endpoint are
shared), and the ALSA legs assert only that it does nothing there. `ControllerLink::disconnect()` under WinMM belongs to
the same run: a claim, a release or the provider's stop runs it on the UI thread, which joins a writer that may be
mid-drain of up to 32 messages from the send ring plus the 16 the UI queue holds (about 170 ms each under WinMM), then
flushes the ring and writes the close bytes itself. A swap cannot dodge the wait, since the old pair's ports must be
closed before the new pair opens; measure it with a full repaint queued and, if it is too long, hand the farewell to the
writer. ([F3 design](../docs/modular-graph-phase-f3-design.md) sections 8 and 12.)

### The overlay strip placement on a real host

F4c's overlay strip (edge E4: its z-order against the focus border and the render badge) has been seen only in the
headless UI host. ([F4c design](../docs/modular-graph-phase-f4c-design.md) section 13.)

## Package split

### A real component view on a host

The `component` view kind and its fixture ship, but no real `component` view runs on a host: only `packages/ui-fixture`,
listed by no product, calls `reactView`. A real `component` view comes with the first package that needs React for one,
proved on a host with the `test:ui` case that lands with it. ([F4c design](../docs/modular-graph-phase-f4c-design.md)
section 11.)

### A UI kit compile

The UI host offers no `kits` group ([uiHost.ts](../packages/retroplug/ui/host/uiHost.ts): the UI composes no audio
driver). A kit compile (`host.kits` in the UI host) is owed when a UI feature needs one. ([F4b
design](../docs/modular-graph-phase-f4b-design.md) section 10, [F4c](../docs/modular-graph-phase-f4c-design.md) section
11.)

### Gamepad axis tokens as action bindings

The gamepad-axis bus dispatches no app action, and the generator refuses a binding name that is not a button
(`GAMEPAD_BUTTON_NAMES`), so gamepad axis tokens as action bindings wait for a package that wants a stick-driven action.
([F4c design](../docs/modular-graph-phase-f4c-design.md) section 11.)

### Downloadable packs

Part 1 of [downloadable-packs-loading-design.md](../docs/downloadable-packs-loading-design.md) is built, in milestones:
M5d (every plugin instance follows a live load, concurrent installs, the sanitizer legs and
`retroplug-plugin-packs`; [its plan](../docs/downloadable-packs-m5d-plan.md)), M4b (Settings > Packs, its Keep, the
Missing Packs notice's install and the Development packs list an app host's launch loads;
[its plan](../docs/downloadable-packs-m4b-plan.md)) and M4a (`.rppack` archives, the installer, the
CLI's `pack` command and `--pack`, and the plugin's latency report; [its plan](../docs/downloadable-packs-m4a-plan.md)),
M5a (no heap ownership across the boundary), M5b (Mesen as a
whole pack, both tiers passing against it on the `packs-desktop` product) and M5c (BlipToaster as a whole pack, both
tiers passing against both) are done. Open from M5d ([its plan](../docs/downloadable-packs-m5d-plan.md)'s design questions): an instance with its editor open is stepped only by its own editor's idle, so with two editors open each follows on its own frame, not the loading editor's (an editor's pass skipping another's open instance is what keeps its LVGL instance the current one); a catch-up in flight when the last open editor closes waits for the next editor to open or for that instance's `setState`, since nothing else pumps an editor-less context; a `setState` that times out its catch-up (`kHostReadyDeadline`) loads the project anyway, so a system on a pack still loading opens as a placeholder and comes up at the next pass; each instance loads a pack's TS halves into its own context, so N instances pay a pack's script memory N times (as M2e noted for protocol halves); `reaper:two-instances-pack` judges the instances that never opened an editor (`editor=0`) by their output peak during a realtime play, not a rendered file, so a host that plays offline only would need another judge; Reaper's cold scan leaves an instance alive that also autoloads and must catch up, so the leg's instance count is the editor-less ones; a TS loader's refusal recorded in the table (`__rp_packRefused`) moves the revision, so every other instance runs a catch-up that loads nothing and only moves its status; an `editor`-scope catch-up in flight when that editor closes is finished by another editor's pass, which has the wrong LVGL instance current, so a `ui` or `views` half that calls `lv_*` at module scope would hit the wrong instance (harmless unless a pack does that; the halves are imported at the first mount today); the seam case in `PackInstall.test.cpp` is structural: the old window between the unpack's `mkdir` and the lock is unreachable from a post-unpack seam, so the case holds the new order (the id's folder made inside the hold) and not a race, and the forked concurrent case does not run on Windows (the hold case does, with `LockFileEx`); `retroplug-launchpad-test` failed once in a 16-job parallel `test:plugin` run and passed 15 of 15 alone, with no launchpad code touched by M5d: a parallel-only flake, not diagnosed; the Reaper leg's cold scan leaves an extra live instance whose editor never opens, so the leg judges every `editor=0` instance and a host that scans differently changes how many that is; both plugin bundles share `DistrhoPluginInfo.h` and so one VST3 and CLAP id, so a host that sees both `retroplug-plugin-packs` and the main plugin would take one for the other. Open from M4b ([its plan](../docs/downloadable-packs-m4b-plan.md)'s design questions): a keep reaches a removal only in a process that has not launched since the mark (every launch settles), so the CLI has none, and a remove made in the standalone is applied by any process launched afterwards before another running host could keep it; a keep does not restore the pending version the remove cleared; folders are matched lexically (no case folding on Windows or macOS, no symlink resolution), so a folder saved under another spelling of the folder that loaded shows "not loaded"; the saved list dedupes by exact string, so `/a/b` and `/a/b/` are two entries; `folderKey` keeps a leading `//` on POSIX, which `lexically_normal` drops (a picker never produces one); `keepPack` and `removePack` answer "not installed" when `state.json` cannot be looked for; Remove from List leaves the pack loaded until the next launch, and adding the folder back in the same run answers the earlier load (the table's same-folder branch); a Settings install or a folder's live load reaches every instance in the process, not other processes (a process's table is its own); the page reads `state.json` when it opens or the status moves, not when another process installs or removes (no watch on `state.json`); a Windows folder picker opens a file dialog, so Add Folder... takes a picked `pack.json`'s folder; `packs` is the one shell field written to `config.json` only while it lists a folder; and the node addon loads no pack at all, so `feature/web` must call `ensureAppLaunchPacks` where it calls the launch load at its merge. Open from M3 ([its plan](../docs/downloadable-packs-m3-plan.md)'s design questions): a placeholder holds its MIDI channel and its buses, so the channels a per-instance routing sends it and the host channels it would sum into carry nothing while its pack is missing, and a `renderAudioPerSystem` returns its slot silent (should the card say which channel it holds?); one project store is registered per module set (`followPacks`), so a host holding two live projects in one module set would need the registration to be a list; a placeholder whose ROM file is gone is not offered for relink and stays a placeholder after its pack arrives, since adopt refuses the missing file (should the relink scan include placeholders?); a v1 file's system with an unknown platform is still dropped, its core never being backfilled; the reactive leave-out costs one refused `setGraph` after each re-resolve while an Engine refuses a pack; an Engine never takes a refusal back, so a pack refused by one plugin instance's Engine reads refused in that instance only; a live load's kinds half waits for the next launch in every running Engine, so a pack with one shows refused until a relaunch; a control-plane load while the editor is open (a DAW `setState`, `__rp_loadProjectPath`) raises no missing-packs notice until the next editor open (a revision watch on the project channel would cover both); a store not registered with `followPacks` never places a late role's node; a rebuild the engine refuses for a late role's construct hook is retried, at a boot's cost, on every later re-resolve; and a per-system render cannot catch a plan wider than the slots, since the pull is sized by the plan. Open from M4a ([its plan](../docs/downloadable-packs-m4a-plan.md)'s design questions): case folding in an archive's names is ASCII, so two names a disk folds by Unicode rules (macOS, NTFS) are not caught; file modes are not restored, so a pack shipping a helper executable would need its mode back; a Now install replaces `active` under another running process that loaded the old version, which keeps its hold and loads the new one at its next launch; the CLI's `pack` boots a session for a list, which a lighter route could skip; a load refused after an install exits 1 with the pack still installed (should `pack install` offer `--no-load`?); the pack mode installs Mesen before BlipToaster because a live load sees only what it has loaded (installs made as a set are answered: `downloadSet` installs providers first, so a cart's live load finds its platform; a set install answers a cart before its console, and a file install of a cart alone still waits for its console, so whether a live load should wait for a platform's pack, as a launch's ordering does, is open); a development folder whose `pack.json` does not read is named by its folder's id (`packFolderId`), which is a version's parent only when the folder is a version folder, so the Development Packs row shows the folder and the pack rows and `pack list` still name it by that segment; a development pack that overrides an installed one and is refused natively shows on the installed row with the development folder's reason (the refusal now carries `dir` and the Development Packs row is right, but the installed row still reads the id's last refusal); on Windows the module's PDB (and in Debug its `.ilk`, `.exp` and `.lib`) likely sit beside the DLL and go into the archive; `removePack` on a root whose `state.json` cannot be looked for answers "not installed" rather than the read error; a `loadInstalledNow` that threw after a successful install would answer refused for an installed pack; `finishLiveLoad`'s `status.loaded[id]` lookup reads inherited keys, as the listing's did; and a latency answer of "inf", or one huge enough, overflows the frames cast (the old code did too). No test refuses an id before its library opens (an API-level refusal, say) and then installs over it; the Now path for a refused id is covered only by a never-loaded one. Open from the CLI milestone ([its plan](../docs/downloadable-packs-cli-plan.md)'s design questions): every session child now loads the launch packs, a cost of about 6 ms on the suite's smallest session (0.110 s to 0.116 s with Mesen and BlipToaster), which a lazy load would avoid; the Node SDK (`build/cli-sdk`) loads no pack, so the Node addon's sessions see none (see the Node addon entry below); a session that does not import the SDK still loads the packs' native halves and no TS half (should it load neither?); a session's refusals are its own stderr lines, as the dispatcher's are; `--pack` pins a run's development packs, but a consumer repo has no pack list of its own to pin (it names its pack set in `RETROPLUG_PACKS_DIR` and `RETROPLUG_PACK_PATH`); and the embedded SDK's hash now follows the cli set's split, so a dispatcher-only change can move it and rewrite a consumer's materialized `.d.ts` stamp (should the stamp hash only the declarations?). Open from M5c ([its plan](../docs/downloadable-packs-m5c-plan.md)'s design questions): a pack's bundled copy of a `PACK_BUNDLED` module is its build's, so a fix reaches a pack only when it is rebuilt (accepted; a library pack is the route if the shared code grows large, holds state or ships on its own schedule); `PACK_BUNDLED` is held to its imports, not to purity, so a listed module that grew module state would be copied into every pack (should a check read the listed modules for top-level mutable state?); two packs requiring each other's platforms both wait and the leftover pass loads them in the order given, the TS loader refusing whichever finds its platform missing (should the table refuse them as a cycle, as it does for `requires.packs`?); `--script-from` copies the toolchain output a configured product builds, so an SDK repo building a pack runs the toolchain through the tool instead, and the two paths' bytes are equal only while the toolchain names its source after the pack's id; and a TS-only pack is declared from the root, since a package with no `native/` folder has no CMakeLists to call `retroplug_pack()` from (should `retroplug_package()` build a pack for any package with a `pack.json`?). Open from M5b ([its plan](../docs/downloadable-packs-m5b-plan.md)'s design questions): a pack's consoles register after the product's, so menus and extension lists order differently from a product linking the console, and whether a product wants a pack's console placed where a built-in one was is open; zod's version is the API's, so a host moving its major version breaks every pack and `RP_API_LEVEL` must move with it; a UI-tier test importing the shell's stores loads the packs into its own registries beside the UI bundle's; the pack hosts run on Linux CI only; a project naming a dormant real cart's platform before its pack is installed holds the system as a placeholder (M3), so it neither places without the cart nor loses its data; a native test importing a UI contract module keeps its own copy in the pack mode; any bundle beside the UI that carries its own shell copy can displace a global hook; `zod/v4` and other zod subpaths are not shared modules, so a pack importing one would not resolve; the full build now builds `packs-desktop`'s app modules too; and no registration-order failure appeared, so whether a UI test should pin the order a pack's console lands in is open. Open from M5a ([its plan](../docs/downloadable-packs-m5a-plan.md)'s design questions): the core's deleter is its vtable, so a C system ABI needs an explicit destroy; the host runs `SystemBase`'s non-virtual snapshot members on a pack's core and so reads its object layout; a `Sink<T>`'s records hold strings, so their layout must match on both sides; whether M5b loads packs in `retroplug-sdl`, which links `-static-libstdc++`; the heap test covers `operator new`, not `malloc`; no heap test on macOS; the Linux heap module needs a PIC `libstdc++.a`; other branches' cores need this conversion when they merge; the build copies the ROM in the build function, so cores borrowing their pinned ROM wait on the pin's lifetime; the Linux heap leg cannot see a by-value owning parameter, which the contract scan and the Windows CI gate hold. Open from M2f ([its plan](../docs/downloadable-packs-m2f-plan.md)'s design questions): a pack's kind items installed live wait for the next launch; the registrar and the trial hold a kinds half's ids to its manifest, which catches a pack's mistakes, not one set on going around them; a kinds half carries its own copies of the modules its runtime imports; a pack declaring a kind stays refused; the host order is held by reading; the contract list is both the shell's and a pack's, so a type only packs need cannot be listed (the launchpad's registry and `packageContributions`, its apps' runtime types, tracker's `playbackModel`); lsdj-launchpad's app half cannot yet build as a pack (it value-imports `@retroplug/launchpad` for `MAX_PAGE` and `QUANTISE_VALUES`; a leaf module for them unblocks it); a pack's app half bundles its own zod (about 548 KB) and mixes two zod instances with the host's `configFields`, so whether zod should be a host module is open; a kinds half bundling a module that holds state gets a private instance; every Engine, render jobs included, runs every loaded pack's kinds half in two contexts, the cost growing per pack against the built-in pack's memory limit, and one failed half drops every pack's kind items in that Engine; a kinds pack refused later in `syncPacks` keeps its kind items live; the script-node guard compares only the definitions' count; a product declaring three or more kinds has no seed regression test; the plugin product declares no `controllerApps` kind, so a kind-carrying pack is refused wholesale there (should such a kinds half be skipped instead?); a pack refused in TS keeps its kind items' runtimes registered and its ids taken in every Engine's registrar; the control plane still offers a pack's app when its Engine refused the pack, and the session finds no app (TS now learns of an Engine's refusal of a pack, through `refusedPacks`, but nothing yet withholds the app on it); the registrar checks only an item's id, so a malformed runtime fails at block time (should a kind declare a runtime validator?); and native accepts a kinds half with no app half, which the TS loader always refuses (should the manifest require one?). Open from M2e ([its plan](../docs/downloadable-packs-m2e-plan.md)'s design questions): each Engine loads each pack's protocol bundle into a runtime pair of its own, so a plugin with many instances pays a pack's script memory once per instance; a pack refused in TS keeps its protocol node types in every Engine; the trial loads the built-in script nodes once per protocol pack at launch; span labels can differ between Engines when one refuses a pack another took; the protocol checks exist twice (the generator's and `protocolSpec.ts`'s); a protocol half's memory limit is the script host's default; the half's `@retroplug/core` copy is the pack's build's, not the host's; a pack's placer runs only when a project service publishes a non-null model under its key, and the loader holds a pack's placer key to one of its app half's project sections where a built-in package is not held to that (the shell's placer-key check exempts a package with no project sections); and the checks refuse neither an `out` naming itself, an `out` with its own `out`, nor a role placed as an out decoder (the generator does not either); the API level's rule names the C ABI, `SystemBase`, the contract headers and the TS contract modules, but a protocol half bundles its own `@retroplug/core` and so depends on the script host's definition shape (`__rp_scriptNodes`) and block API, which the rule might name; the span-label case runs only in a `RETROPLUG_PROFILE` build, which no CI leg builds; a pack's protocol node types have no namespace rule (only the clash checks), as native pack types have none, and a downloaded pack's types might be held to a prefix of its own once part 6 moves risa and smsggdj (`rp.risa.sync`, `rp.sms.sync`). Open from M2d ([its plan](../docs/downloadable-packs-m2d-plan.md)'s design questions): a script half is compiled at every launch and a TS half at every import (there is no bytecode cache yet); a script half refused after its registration (a type clash the early check missed) keeps one of the desktop's 32 MicroQuickJS pack slots; the render worker's guard is the shell contracts' alone, so an `app` half that imports a UI contract loads in the control plane and is refused in a render, and no rule keeps app halves from UI modules; a render's refusals are console lines, not in the table, so Settings > Packs does not show a pack refused only there; a render has no pack budget (a half that never settles ends the render with no result, and one stuck in a synchronous loop is ended only by the job's cancel interrupt); the script half's toolchain checks (ES5 lowering, the library-call scan, the transcript and heap runs) run at the pack's build only; the built-in device packs are compiled by `mqjs` against upstream's `mqjs_stdlib` and run over `rp_mqjs_stdlib`, relying on the relocator's atom matching, and whether the toolchain should compile against RetroPlug's library (as a loaded pack now is) is open. Open from M2c: a pack-carried ROM is refused by name and needs a rule of its own and a place in the pack; M5's real package needs an esbuild metafile-derived DEPFILE, since the fixture's CMake DEPENDS covers only top-level `ts/*.ts`; a pack's import guard trusts the `pack:` module name and
does not judge code a pack evaluates; the app's shared set hands a pack `@retroplug/testing` (the test harness) beside
`react` and `lvgljs-ui`, and whether it belongs in a pack's reach is undecided; a pack refused in a later context
keeps an earlier one's commit, and a pack refused in TS keeps its native node types registered; a half stuck in a
synchronous loop hangs its host until the runtimes set `JS_SetInterruptHandler`; and two QuickJS-ng defects the loader
works around, to port or raise upstream: it frees module structs while a pending async module's callback still holds
a reference (bellard/quickjs#280, worked around by the teardown GC in `PackHostRuntime`; Bellard's module refcounting
would remove it, and a chain held only by a global or a module scope still depends on free order), and
`js_execute_sync_module` leaves an unreachable rejected promise when a module body throws synchronously (the loader
cancels the report by reason). Open from part 2b ([its plan](../docs/downloadable-packs-part2b-plan.md)'s "After the
reviews"): the branches that edit Mesen (`feature/snes`, `feature/wonderswan`, `feature/mesen-sms`, `feature/web`) port
their Mesen commits into the Mesen repo through `tools/mesen-history-filter.sh` and bump the pointer when they merge; a
worktree switching between a branch from before the swap and one after it collides on `packages/mesen`; and spec/ links
into `packages/mesen/...` resolve in a checkout but not on GitHub's web view. Open from part 2a ([its
plan](../docs/downloadable-packs-part2a-plan.md)): the authoring tools and example sessions bundle against the shell's
tree (the `dev` list), so their Mesen TS halves are their own copies while the native half comes from the pack the host
loads, and they run `retroplug-host` with no `RETROPLUG_PACKS_DIR`, so they read the user's installed packs too (works,
and no tier exercises it); a bundled folder stands in for an installed pack of its id, so a developer's installed Mesen
is shadowed by the build's; the SDL smoke proves the pack loaded and its NES loaded the ROM, not that audio played, and
`retroplug-sdl`'s static libstdc++ beside the pack's own is held only by that case, the handheld's Mesen speed (LTO,
PGO) now being the pack build's; Windows cannot replace a pack DLL a running DAW or test holds, so a rebuild's staging
fails while one is open (reasoned, not yet seen); a release builds no Mesen, so `RETROPLUG_MESEN_LTO` is moot there; the
licence wording no longer calls the binaries GPLv3 as a whole, and whether mGB's GPL-2.0 ROM, embedded by its author's
grant, needs other wording is the user's call before a release; no tier runs Mesen statically linked any more except the
`dev` Catch2 binaries and the Node addon; the `dev` list's shell-tree bundle set is built by `all` though no shipped
binary embeds it; and a CLAP or VST3 reached through a symlink resolves to its real file, so its packs are looked for
beside that file. Part 3 is
[designed](../docs/downloadable-packs-part3-design.md), in three milestones: 3a (the SDK, and Mesen building and testing
on its own; [its plan](../docs/downloadable-packs-part3a-plan.md)) is built; 3b is in four milestones ([its
plan](../docs/downloadable-packs-part3b-plan.md): the NES, SMS and GBA tests move to the Mesen repo onto the CLI SDK,
and the shell's NES-riding cases move to a Game Boy or to `consolefix`, RetroPlug's own fixture console pack), of which
3b-1 (the SDK's new calls, the CLI's skip count and UI modules, `consolefix`, and the shell cases riding it or mGB),
3b-2 (the single-file tests move to the Mesen repo, `retroplug-mesen-test` leaves `test:plugin`) and 3b-3 (the
parity groups move, and the mixed groups are Game Boy groups) are built, and so is 3b-4 (`consolefix` grows and the shell's C++ cases ride it, the Mesen-subject C++ cases live in the
Mesen repo's `retroplug-mesen-test` or on the SDK's node rig, and `retroplug-part6-goldens-test` is the one Catch2
binary here that runs a Mesen core until part 6, which deletes it with its rows; `retroplug-products-test` links Mesen
for the product table and runs no core); and
3c is built too ([its plan](../docs/downloadable-packs-part3c-plan.md): `templates/pack/` and `retroplug-cli pack
new`, the contract declarations and `retroplug.requires`, the audio insert, the hosts' library-validation entitlement,
and the Mesen repo naming its contracts in `retroplug.requires`, typechecking against the SDK and signing its macOS
pack), so part 3 is built. Open from 3c: the hosts' entitlement is proven only at the first release that carries it;
a pack's own tests are not typechecked, since the
`pack:<id>/*` modules a test imports have no declarations (Mesen's `test/` is left out of its typecheck), and inside
RetroPlug's tree a submodule pack's typecheck resolves through the workspace links, so only an out-of-tree run (its own
CI, the downstream job) holds it to the contracts; Mesen's `nes-capture-mix-drain` split-render drift case flaked once
on Windows (the armed and plain mixes parted at sample 314; a rerun matched), which wants its cause found, not a
looser check; an insert places on the mix alone, so a
`valid` split or `perChannel` routing (which read streams) stays dry, and an insert per stream is not built; and the
halves tool still ships as three files (`build-pack-halves.mjs`, `ts-options.js`, `depfile.js`), not one bundled `.mjs`.
Open from 3a: a pack repo's SDK is a workflow
artifact, so a pin older than 90 days needs its run re-run; the SDK's packages.cmake cannot build a script half
(`retroplug.script` runs `packages/retroplug/scripts/build-device-pack.mjs`, which the SDK does not carry); the
downstream job is Linux x64 only; two by-hand legs with Mesen as their subject stay in RetroPlug until the SDK carries a
profiling CLI and a plugin (`nes-bench`, a real-time-factor bench, and `reaper:n8-midi-timing`, a DAW timing render); Mesen's `test/roms/smsggdj_v0_45.sav` is load-bearing (`addSystem`
adopts a sibling `.sav`, so a case that changes SRAM would rewrite a tracked file; 3b's cases should boot copies); and
part 4 is [built](../docs/downloadable-packs-part4-design.md) in three milestones
([4a](../docs/downloadable-packs-part4a-plan.md), [4b](../docs/downloadable-packs-part4b-plan.md),
[4c](../docs/downloadable-packs-part4c-plan.md)). Open from 4a:
`TJS_FreeRuntime` can block its thread up to 2 s per runtime (it drains the requests in flight before freeing the
context; one that cannot finish, such as a write on a stalled stream, uses the whole budget and then leaks the runtime,
so N instances can block N x 2 s; a per-runtime cancel list with `uv_cancel` for queued thread-pool requests would
shorten it); the index format is written in two places (`indexFormat.ts` here, `tools/lib/format.mjs` in the index
repo), kept together by review beyond the ROM rule grammar, which a shared case file holds (see 5a below); rollback protection lasts as long as the cache, so
clearing it accepts any signed index once, and the cache is one file shared by every index location (a test index
replaces the real one's cache, and `pack list`'s mark reads the cache against the current location, so a cached test
index with loopback URLs shows no mark without `RETROPLUG_PACK_INDEX` set); `pack list`'s update mark is only as fresh
as the last `search`, `install <id>` or `update` (the UI's Check Now and opt-in launch check refresh the same cache; the
CLI's `list` never does); txiki's uncaught-error stop is queued, not immediate (`TJS_Stop` queues an async stop), so a
thread-pool completion in the same loop turn can still run its continuation, and one that calls `tjs.exit(0)` ends the
process with 0 after an uncaught error (seen in about 1 run in 20 with a small file read in flight; outside the runtime
free, which runs no JS); and `tools/run-cli-ts-tests.sh` (its render-golden cases), `tools/arm-sysroot.sh` and
`tools/run-sdl-controller.sh` still call `python3`, against the no-Python rule (not 4a's, listed for the user).
Open from 4b: each plugin instance in a DAW runs its own launch check (one fetch per instance's first editor open, as the
check is once per JS context); the state row's age text does not tick while the menu stays open (it is read when the menu
renders); one download runs at a time and there is no queue; an editor closed mid-download in the plugin stops the
loop, and the download's own stall timer may refuse it on reopen as a refusal on the state row; and an older build
rewriting config.json drops `packs.checkUpdatesAtLaunch` (its schema does not know the key), so the setting reverts to
off. Open from 4c: the live workflow's weekly schedule runs only once `pack-index-live.yml` is on the default
branch, so until then only its dispatch and its push trigger run it; it takes its CLI from the newest successful
`build.yml` run, so a run that starts before a change's own build is green tests the previous build (its first run
failed so, against a CLI from before the key) and is re-run once that build passes; and a future `RP_API_LEVEL` bump
makes it fail until Mesen republishes at the new level (the reminder, not noise). Part 5 (resolution) is
[designed](../docs/downloadable-packs-part5-design.md) in three milestones, and 5a (the rule grammar, the index's
fields, the resolver, the CLI's `pack for-rom` and set install, the index repo's tools; [its
plan](../docs/downloadable-packs-part5a-plan.md)) is built; 5b (the offers in the UI) and 5c (Mesen's rules, 0.1.1, its
index entry and the live proof) remain, and the index repo's `rom-rules` branch is unpushed. Open from 5a: the rule
grammar is written twice (`romRules.ts`, the index repo's `romRules.mjs`), held together only by one case file copied
into both repos, so a change to one side passes each repo's own tests until the copies differ; a pack with no TS halves
never runs the halves tool, so its build does not check its rules (the index repo's check still does); a rule matches
what a pack declares, not what its detectors do (5c's Mesen test holds Mesen's to agree); the terminal prompt is proven
on Linux only (`script(1)`), and the CLI tier runs only on the Linux x64 CI job, so macOS and Windows terminals and the
printf-made ROMs are untested there; `pack for-rom` lists a console match only for a platform not provided, so a ROM
some installed pack opens wrongly (a detector misfire) gets no offer; the could-not-load hint names one pack (the first
cart match with a set, else the first console match) where two match; `pack update` does not resolve a new version's
`requires` (an update newly needing a platform installs and is refused at the next launch); a pack marked for removal
counts as not installed, so a set may download it again; the index and client hold platform ids to
`^[a-z][a-z0-9-]{0,31}# 07 - Remaining work

This file lists open work only. The commit that finishes an item deletes it, its checklist line and its detail entry
together: never tick an item and leave it. The design docs and the git log are the history, and nothing here records
what was done. Each entry says what is missing and why it matters, and links the design section that found or
deferred it; another spec doc names a gap in a line and links its entry here. Deferred, last, records intent rather
than work.

## Checklist

**Before merge**
- [ ] [The N8 menu's back-channel](#the-n8-menus-back-channel)
- [ ] [The Launchpad real-device checklist](#the-launchpad-real-device-checklist)
- [ ] [The Launchpad's Windows items on a real device](#the-launchpads-windows-items-on-a-real-device)
- [ ] [The overlay strip placement on a real host](#the-overlay-strip-placement-on-a-real-host)

**Package split**
- [ ] [A real component view on a host](#a-real-component-view-on-a-host)
- [ ] [A UI kit compile](#a-ui-kit-compile)
- [ ] [Gamepad axis tokens as action bindings](#gamepad-axis-tokens-as-action-bindings)
- [ ] [Downloadable packs](#downloadable-packs)
- [ ] [The Node addon loads no pack](#the-node-addon-loads-no-pack)
- [ ] [No app caller of loadScriptPack](#no-app-caller-of-loadscriptpack)
- [ ] [The template gaps a second pack meets](#the-template-gaps-a-second-pack-meets)
- [ ] [The N8 provider named by plugin.cmake and the test host](#the-n8-provider-named-by-plugincmake-and-the-test-host)
- [ ] [The view reopen key's width](#the-view-reopen-keys-width)
- [ ] [One owner for the `rp.midi` family](#one-owner-for-the-rpmidi-family)
- [ ] [A config section paired with its UI service](#a-config-section-paired-with-its-ui-service)
- [ ] [F5a's other leftovers](#f5as-other-leftovers)

**Engine**
- [ ] [DAW automation of node params](#daw-automation-of-node-params)
- [ ] [P3: cores borrow their pinned ROM](#p3-cores-borrow-their-pinned-rom)
- [ ] [P4: the snapshot registry's double copy](#p4-the-snapshot-registrys-double-copy)
- [ ] [P7: the rest of the capability split](#p7-the-rest-of-the-capability-split)
- [ ] [SameBoy publishes a no-battery cart's RAM as its battery](#sameboy-publishes-a-no-battery-carts-ram-as-its-battery)
- [ ] [Allocations left on the block thread](#allocations-left-on-the-block-thread)
- [ ] [Input-drop counters beside the graph's](#input-drop-counters-beside-the-graphs)
- [ ] [The host MIDI-in staging](#the-host-midi-in-staging)
- [ ] [Script packs: isolation, reloads, refusals, memory](#script-packs-isolation-reloads-refusals-memory)
- [ ] [Dead code and the kernel test names](#dead-code-and-the-kernel-test-names)
- [ ] [The tap's mode bound](#the-taps-mode-bound)
- [ ] [A narrow host still arms the tap](#a-narrow-host-still-arms-the-tap)
- [ ] [Threaded engine cases are smoke runs](#threaded-engine-cases-are-smoke-runs)
- [ ] [The NES split-render drift case fails on macOS now and then](#the-nes-split-render-drift-case-fails-on-macos-now-and-then)
- [ ] [A plugin with its editor closed has no idle reclaim](#a-plugin-with-its-editor-closed-has-no-idle-reclaim)
- [ ] [A silent plugin after an editor-close suspend](#a-silent-plugin-after-an-editor-close-suspend)
- [ ] [A rate change with the editor closed parks the plugin](#a-rate-change-with-the-editor-closed-parks-the-plugin)
- [ ] [The script node Block has no resource accessor](#the-script-node-block-has-no-resource-accessor)
- [ ] [The command ring and the adoption wait](#the-command-ring-and-the-adoption-wait)
- [ ] [Serial capacities past large blocks](#serial-capacities-past-large-blocks)
- [ ] [A feedback source's capacity change](#a-feedback-sources-capacity-change)
- [ ] [A custom reflector in the device decode](#a-custom-reflector-in-the-device-decode)
- [ ] [A stale tracker sync role stays placed](#a-stale-tracker-sync-role-stays-placed)

**Renders and kits**
- [ ] [A plugin kit row](#a-plugin-kit-row)
- [ ] [The kit patcher's latency budget](#the-kit-patchers-latency-budget)
- [ ] [CI sees 5 of 13 render cases](#ci-sees-5-of-13-render-cases)
- [ ] [A GBA render case](#a-gba-render-case)
- [ ] [A sanitizer leg for renders](#a-sanitizer-leg-for-renders)
- [ ] [Render residuals](#render-residuals)
- [ ] [The behavioural render tests run in-process](#the-behavioural-render-tests-run-in-process)
- [ ] [The statics patch's camera half has no test](#the-statics-patchs-camera-half-has-no-test)

**Pico**
- [ ] [Audio on the box](#audio-on-the-box)
- [ ] [Live plan upload](#live-plan-upload)
- [ ] [A controller path on the box](#a-controller-path-on-the-box)
- [ ] [A 32-bit runner in the build](#a-32-bit-runner-in-the-build)
- [ ] [The box's stats print can stall a message](#the-boxs-stats-print-can-stall-a-message)
- [ ] [A SysEx past 3 bytes allocates](#a-sysex-past-3-bytes-allocates)
- [ ] [The `RP_NATIVE_USB` box image on hardware](#the-rp_native_usb-box-image-on-hardware)

**Feature gaps and SDL**
- [ ] [Raw LSDj Keyboard sync mode](#raw-lsdj-keyboard-sync-mode)
- [ ] [The CLI's N8 tools stream unframed and unguarded](#the-clis-n8-tools-stream-unframed-and-unguarded)
- [ ] [The desktop N8 link stays raw on a late sync](#the-desktop-n8-link-stays-raw-on-a-late-sync)
- [ ] [NES per-mapper expansion sub-channels](#nes-per-mapper-expansion-sub-channels)
- [ ] [The standalone reopens the last project](#the-standalone-reopens-the-last-project)
- [ ] [Live memory-region subscription](#live-memory-region-subscription)
- [ ] [MIDI out past 4 bytes](#midi-out-past-4-bytes)
- [ ] [Mesen .mlb labels in the CLI debugger](#mesen-mlb-labels-in-the-cli-debugger)
- [ ] [SDL host MIDI out at block time](#sdl-host-midi-out-at-block-time)
- [ ] [SDL MIDI-in at frame 0](#sdl-midi-in-at-frame-0)
- [ ] [Per-device MIDI routing](#per-device-midi-routing)
- [ ] [The handheld-perf rebase and the muOS run](#the-handheld-perf-rebase-and-the-muos-run)
- [ ] [The n8-bridge sessions on a real N8](#the-n8-bridge-sessions-on-a-real-n8)
- [ ] [SDL on a real Windows machine](#sdl-on-a-real-windows-machine)
- [ ] [macOS on a real machine](#macos-on-a-real-machine)
- [ ] [Device hotplug and MIDI clock phase lock](#device-hotplug-and-midi-clock-phase-lock)
- [ ] [A really removed audio device](#a-really-removed-audio-device)
- [ ] [SDL's PipeWire node for a wide request](#sdls-pipewire-node-for-a-wide-request)
- [ ] [The PipeWire data loop's RT pin](#the-pipewire-data-loops-rt-pin)
- [ ] [No DAW check records LSDj's MIDI out](#no-daw-check-records-lsdjs-midi-out)
- [ ] [A plain-ROM controller target](#a-plain-rom-controller-target)
- [ ] [DAW MIDI to a cart with no NES system](#daw-midi-to-a-cart-with-no-nes-system)

## Before merge

What `feature/modularize` owes before it merges to main.

### The N8 menu's back-channel

The menu guard tells a menu from a game by the menu's answer to its probe, a `k` on the back-channel outside an ack,
and at the menu writes nothing and watches the FPGA config block
([spec/13](13-subsystems.md#the-everdrive-n8-bridge), [the config watch](../docs/n8-menu-guard-config-watch-design.md),
whose section 1 has what the lab's cart showed: an idle menu silent and answering in 7-13 ms, browsing harmless, a
probe during a browser start ERROR:40, the block's clear on every start). Still owed on the cart: the config watch's
acceptance (its section 5: the block's clear timed at 10 ms on three ROM sizes, then five browser starts each of
BlipToaster and Akumajou Densetsu under `retroplug-n8-hwtest menuguard ... follow`, framed and raw, no ERROR); and a
job submitted right after a power-cycle or a RESET to the menu, accepted and promptly.

### The Launchpad real-device checklist

Design section 8's ten steps, about ten minutes on the desk with the Pro MK3 and LSDj in a ROM, have never run; they
cover the claim and the scan on a real device, which the ALSA fakes stand in for. ([F3
design](../docs/modular-graph-phase-f3-design.md) section 8.)

### The Launchpad's Windows items on a real device

CI's windows job builds and unit-tests the pack but touches no device, so the Windows items are owed on hardware: an
input's exclusivity (a scan's held edge suspends the shared stream's inputs), the unshared `CreateFile` claim (a second
process refused), and the writer thread under WinMM (a bulk repaint does not freeze the UI frame). The held edge is
untested in place: `suspend_hardware_inputs` is a real lever under `_WIN32` alone (`scanSuspendsInputs` in
[PortFilter.hpp](../packages/midi/native/src/midi/PortFilter.hpp); an ALSA sequencer input and a CoreMIDI endpoint are
shared), and the ALSA legs assert only that it does nothing there. `ControllerLink::disconnect()` under WinMM belongs to
the same run: a claim, a release or the provider's stop runs it on the UI thread, which joins a writer that may be
mid-drain of up to 32 messages from the send ring plus the 16 the UI queue holds (about 170 ms each under WinMM), then
flushes the ring and writes the close bytes itself. A swap cannot dodge the wait, since the old pair's ports must be
closed before the new pair opens; measure it with a full repaint queued and, if it is too long, hand the farewell to the
writer. ([F3 design](../docs/modular-graph-phase-f3-design.md) sections 8 and 12.)

### The overlay strip placement on a real host

F4c's overlay strip (edge E4: its z-order against the focus border and the render badge) has been seen only in the
headless UI host. ([F4c design](../docs/modular-graph-phase-f4c-design.md) section 13.)

## Package split

### A real component view on a host

The `component` view kind and its fixture ship, but no real `component` view runs on a host: only `packages/ui-fixture`,
listed by no product, calls `reactView`. A real `component` view comes with the first package that needs React for one,
proved on a host with the `test:ui` case that lands with it. ([F4c design](../docs/modular-graph-phase-f4c-design.md)
section 11.)

### A UI kit compile

The UI host offers no `kits` group ([uiHost.ts](../packages/retroplug/ui/host/uiHost.ts): the UI composes no audio
driver). A kit compile (`host.kits` in the UI host) is owed when a UI feature needs one. ([F4b
design](../docs/modular-graph-phase-f4b-design.md) section 10, [F4c](../docs/modular-graph-phase-f4c-design.md) section
11.)

### Gamepad axis tokens as action bindings

The gamepad-axis bus dispatches no app action, and the generator refuses a binding name that is not a button
(`GAMEPAD_BUTTON_NAMES`), so gamepad axis tokens as action bindings wait for a package that wants a stick-driven action.
([F4c design](../docs/modular-graph-phase-f4c-design.md) section 11.)

### Downloadable packs

Part 1 of [downloadable-packs-loading-design.md](../docs/downloadable-packs-loading-design.md) is built, in milestones:
M5d (every plugin instance follows a live load, concurrent installs, the sanitizer legs and
`retroplug-plugin-packs`; [its plan](../docs/downloadable-packs-m5d-plan.md)), M4b (Settings > Packs, its Keep, the
Missing Packs notice's install and the Development packs list an app host's launch loads;
[its plan](../docs/downloadable-packs-m4b-plan.md)) and M4a (`.rppack` archives, the installer, the
CLI's `pack` command and `--pack`, and the plugin's latency report; [its plan](../docs/downloadable-packs-m4a-plan.md)),
M5a (no heap ownership across the boundary), M5b (Mesen as a
whole pack, both tiers passing against it on the `packs-desktop` product) and M5c (BlipToaster as a whole pack, both
tiers passing against both) are done. Open from M5d ([its plan](../docs/downloadable-packs-m5d-plan.md)'s design questions): an instance with its editor open is stepped only by its own editor's idle, so with two editors open each follows on its own frame, not the loading editor's (an editor's pass skipping another's open instance is what keeps its LVGL instance the current one); a catch-up in flight when the last open editor closes waits for the next editor to open or for that instance's `setState`, since nothing else pumps an editor-less context; a `setState` that times out its catch-up (`kHostReadyDeadline`) loads the project anyway, so a system on a pack still loading opens as a placeholder and comes up at the next pass; each instance loads a pack's TS halves into its own context, so N instances pay a pack's script memory N times (as M2e noted for protocol halves); `reaper:two-instances-pack` judges the instances that never opened an editor (`editor=0`) by their output peak during a realtime play, not a rendered file, so a host that plays offline only would need another judge; Reaper's cold scan leaves an instance alive that also autoloads and must catch up, so the leg's instance count is the editor-less ones; a TS loader's refusal recorded in the table (`__rp_packRefused`) moves the revision, so every other instance runs a catch-up that loads nothing and only moves its status; an `editor`-scope catch-up in flight when that editor closes is finished by another editor's pass, which has the wrong LVGL instance current, so a `ui` or `views` half that calls `lv_*` at module scope would hit the wrong instance (harmless unless a pack does that; the halves are imported at the first mount today); the seam case in `PackInstall.test.cpp` is structural: the old window between the unpack's `mkdir` and the lock is unreachable from a post-unpack seam, so the case holds the new order (the id's folder made inside the hold) and not a race, and the forked concurrent case does not run on Windows (the hold case does, with `LockFileEx`); `retroplug-launchpad-test` failed once in a 16-job parallel `test:plugin` run and passed 15 of 15 alone, with no launchpad code touched by M5d: a parallel-only flake, not diagnosed; the Reaper leg's cold scan leaves an extra live instance whose editor never opens, so the leg judges every `editor=0` instance and a host that scans differently changes how many that is; both plugin bundles share `DistrhoPluginInfo.h` and so one VST3 and CLAP id, so a host that sees both `retroplug-plugin-packs` and the main plugin would take one for the other. Open from M4b ([its plan](../docs/downloadable-packs-m4b-plan.md)'s design questions): a keep reaches a removal only in a process that has not launched since the mark (every launch settles), so the CLI has none, and a remove made in the standalone is applied by any process launched afterwards before another running host could keep it; a keep does not restore the pending version the remove cleared; folders are matched lexically (no case folding on Windows or macOS, no symlink resolution), so a folder saved under another spelling of the folder that loaded shows "not loaded"; the saved list dedupes by exact string, so `/a/b` and `/a/b/` are two entries; `folderKey` keeps a leading `//` on POSIX, which `lexically_normal` drops (a picker never produces one); `keepPack` and `removePack` answer "not installed" when `state.json` cannot be looked for; Remove from List leaves the pack loaded until the next launch, and adding the folder back in the same run answers the earlier load (the table's same-folder branch); a Settings install or a folder's live load reaches every instance in the process, not other processes (a process's table is its own); the page reads `state.json` when it opens or the status moves, not when another process installs or removes (no watch on `state.json`); a Windows folder picker opens a file dialog, so Add Folder... takes a picked `pack.json`'s folder; `packs` is the one shell field written to `config.json` only while it lists a folder; and the node addon loads no pack at all, so `feature/web` must call `ensureAppLaunchPacks` where it calls the launch load at its merge. Open from M3 ([its plan](../docs/downloadable-packs-m3-plan.md)'s design questions): a placeholder holds its MIDI channel and its buses, so the channels a per-instance routing sends it and the host channels it would sum into carry nothing while its pack is missing, and a `renderAudioPerSystem` returns its slot silent (should the card say which channel it holds?); one project store is registered per module set (`followPacks`), so a host holding two live projects in one module set would need the registration to be a list; a placeholder whose ROM file is gone is not offered for relink and stays a placeholder after its pack arrives, since adopt refuses the missing file (should the relink scan include placeholders?); a v1 file's system with an unknown platform is still dropped, its core never being backfilled; the reactive leave-out costs one refused `setGraph` after each re-resolve while an Engine refuses a pack; an Engine never takes a refusal back, so a pack refused by one plugin instance's Engine reads refused in that instance only; a live load's kinds half waits for the next launch in every running Engine, so a pack with one shows refused until a relaunch; a control-plane load while the editor is open (a DAW `setState`, `__rp_loadProjectPath`) raises no missing-packs notice until the next editor open (a revision watch on the project channel would cover both); a store not registered with `followPacks` never places a late role's node; a rebuild the engine refuses for a late role's construct hook is retried, at a boot's cost, on every later re-resolve; and a per-system render cannot catch a plan wider than the slots, since the pull is sized by the plan. Open from M4a ([its plan](../docs/downloadable-packs-m4a-plan.md)'s design questions): case folding in an archive's names is ASCII, so two names a disk folds by Unicode rules (macOS, NTFS) are not caught; file modes are not restored, so a pack shipping a helper executable would need its mode back; a Now install replaces `active` under another running process that loaded the old version, which keeps its hold and loads the new one at its next launch; the CLI's `pack` boots a session for a list, which a lighter route could skip; a load refused after an install exits 1 with the pack still installed (should `pack install` offer `--no-load`?); the pack mode installs Mesen before BlipToaster because a live load sees only what it has loaded (installs made as a set are answered: `downloadSet` installs providers first, so a cart's live load finds its platform; a single `pack install` of a cart pack before its console's is still refused, and whether a live load should wait for a platform's pack, as a launch's ordering does, is open); a development folder whose `pack.json` does not read is named by its folder's id (`packFolderId`), which is a version's parent only when the folder is a version folder, so the Development Packs row shows the folder and the pack rows and `pack list` still name it by that segment; a development pack that overrides an installed one and is refused natively shows on the installed row with the development folder's reason (the refusal now carries `dir` and the Development Packs row is right, but the installed row still reads the id's last refusal); on Windows the module's PDB (and in Debug its `.ilk`, `.exp` and `.lib`) likely sit beside the DLL and go into the archive; `removePack` on a root whose `state.json` cannot be looked for answers "not installed" rather than the read error; a `loadInstalledNow` that threw after a successful install would answer refused for an installed pack; `finishLiveLoad`'s `status.loaded[id]` lookup reads inherited keys, as the listing's did; and a latency answer of "inf", or one huge enough, overflows the frames cast (the old code did too). No test refuses an id before its library opens (an API-level refusal, say) and then installs over it; the Now path for a refused id is covered only by a never-loaded one. Open from the CLI milestone ([its plan](../docs/downloadable-packs-cli-plan.md)'s design questions): every session child now loads the launch packs, a cost of about 6 ms on the suite's smallest session (0.110 s to 0.116 s with Mesen and BlipToaster), which a lazy load would avoid; the Node SDK (`build/cli-sdk`) loads no pack, so the Node addon's sessions see none (see the Node addon entry below); a session that does not import the SDK still loads the packs' native halves and no TS half (should it load neither?); a session's refusals are its own stderr lines, as the dispatcher's are; `--pack` pins a run's development packs, but a consumer repo has no pack list of its own to pin (it names its pack set in `RETROPLUG_PACKS_DIR` and `RETROPLUG_PACK_PATH`); and the embedded SDK's hash now follows the cli set's split, so a dispatcher-only change can move it and rewrite a consumer's materialized `.d.ts` stamp (should the stamp hash only the declarations?). Open from M5c ([its plan](../docs/downloadable-packs-m5c-plan.md)'s design questions): a pack's bundled copy of a `PACK_BUNDLED` module is its build's, so a fix reaches a pack only when it is rebuilt (accepted; a library pack is the route if the shared code grows large, holds state or ships on its own schedule); `PACK_BUNDLED` is held to its imports, not to purity, so a listed module that grew module state would be copied into every pack (should a check read the listed modules for top-level mutable state?); two packs requiring each other's platforms both wait and the leftover pass loads them in the order given, the TS loader refusing whichever finds its platform missing (should the table refuse them as a cycle, as it does for `requires.packs`?); `--script-from` copies the toolchain output a configured product builds, so an SDK repo building a pack runs the toolchain through the tool instead, and the two paths' bytes are equal only while the toolchain names its source after the pack's id; and a TS-only pack is declared from the root, since a package with no `native/` folder has no CMakeLists to call `retroplug_pack()` from (should `retroplug_package()` build a pack for any package with a `pack.json`?). Open from M5b ([its plan](../docs/downloadable-packs-m5b-plan.md)'s design questions): a pack's consoles register after the product's, so menus and extension lists order differently from a product linking the console, and whether a product wants a pack's console placed where a built-in one was is open; zod's version is the API's, so a host moving its major version breaks every pack and `RP_API_LEVEL` must move with it; a UI-tier test importing the shell's stores loads the packs into its own registries beside the UI bundle's; the pack hosts run on Linux CI only; a project naming a dormant real cart's platform before its pack is installed holds the system as a placeholder (M3), so it neither places without the cart nor loses its data; a native test importing a UI contract module keeps its own copy in the pack mode; any bundle beside the UI that carries its own shell copy can displace a global hook; `zod/v4` and other zod subpaths are not shared modules, so a pack importing one would not resolve; the full build now builds `packs-desktop`'s app modules too; and no registration-order failure appeared, so whether a UI test should pin the order a pack's console lands in is open. Open from M5a ([its plan](../docs/downloadable-packs-m5a-plan.md)'s design questions): the core's deleter is its vtable, so a C system ABI needs an explicit destroy; the host runs `SystemBase`'s non-virtual snapshot members on a pack's core and so reads its object layout; a `Sink<T>`'s records hold strings, so their layout must match on both sides; whether M5b loads packs in `retroplug-sdl`, which links `-static-libstdc++`; the heap test covers `operator new`, not `malloc`; no heap test on macOS; the Linux heap module needs a PIC `libstdc++.a`; other branches' cores need this conversion when they merge; the build copies the ROM in the build function, so cores borrowing their pinned ROM wait on the pin's lifetime; the Linux heap leg cannot see a by-value owning parameter, which the contract scan and the Windows CI gate hold. Open from M2f ([its plan](../docs/downloadable-packs-m2f-plan.md)'s design questions): a pack's kind items installed live wait for the next launch; the registrar and the trial hold a kinds half's ids to its manifest, which catches a pack's mistakes, not one set on going around them; a kinds half carries its own copies of the modules its runtime imports; a pack declaring a kind stays refused; the host order is held by reading; the contract list is both the shell's and a pack's, so a type only packs need cannot be listed (the launchpad's registry and `packageContributions`, its apps' runtime types, tracker's `playbackModel`); lsdj-launchpad's app half cannot yet build as a pack (it value-imports `@retroplug/launchpad` for `MAX_PAGE` and `QUANTISE_VALUES`; a leaf module for them unblocks it); a pack's app half bundles its own zod (about 548 KB) and mixes two zod instances with the host's `configFields`, so whether zod should be a host module is open; a kinds half bundling a module that holds state gets a private instance; every Engine, render jobs included, runs every loaded pack's kinds half in two contexts, the cost growing per pack against the built-in pack's memory limit, and one failed half drops every pack's kind items in that Engine; a kinds pack refused later in `syncPacks` keeps its kind items live; the script-node guard compares only the definitions' count; a product declaring three or more kinds has no seed regression test; the plugin product declares no `controllerApps` kind, so a kind-carrying pack is refused wholesale there (should such a kinds half be skipped instead?); a pack refused in TS keeps its kind items' runtimes registered and its ids taken in every Engine's registrar; the control plane still offers a pack's app when its Engine refused the pack, and the session finds no app (TS now learns of an Engine's refusal of a pack, through `refusedPacks`, but nothing yet withholds the app on it); the registrar checks only an item's id, so a malformed runtime fails at block time (should a kind declare a runtime validator?); and native accepts a kinds half with no app half, which the TS loader always refuses (should the manifest require one?). Open from M2e ([its plan](../docs/downloadable-packs-m2e-plan.md)'s design questions): each Engine loads each pack's protocol bundle into a runtime pair of its own, so a plugin with many instances pays a pack's script memory once per instance; a pack refused in TS keeps its protocol node types in every Engine; the trial loads the built-in script nodes once per protocol pack at launch; span labels can differ between Engines when one refuses a pack another took; the protocol checks exist twice (the generator's and `protocolSpec.ts`'s); a protocol half's memory limit is the script host's default; the half's `@retroplug/core` copy is the pack's build's, not the host's; a pack's placer runs only when a project service publishes a non-null model under its key, and the loader holds a pack's placer key to one of its app half's project sections where a built-in package is not held to that (the shell's placer-key check exempts a package with no project sections); and the checks refuse neither an `out` naming itself, an `out` with its own `out`, nor a role placed as an out decoder (the generator does not either); the API level's rule names the C ABI, `SystemBase`, the contract headers and the TS contract modules, but a protocol half bundles its own `@retroplug/core` and so depends on the script host's definition shape (`__rp_scriptNodes`) and block API, which the rule might name; the span-label case runs only in a `RETROPLUG_PROFILE` build, which no CI leg builds; a pack's protocol node types have no namespace rule (only the clash checks), as native pack types have none, and a downloaded pack's types might be held to a prefix of its own once part 6 moves risa and smsggdj (`rp.risa.sync`, `rp.sms.sync`). Open from M2d ([its plan](../docs/downloadable-packs-m2d-plan.md)'s design questions): a script half is compiled at every launch and a TS half at every import (there is no bytecode cache yet); a script half refused after its registration (a type clash the early check missed) keeps one of the desktop's 32 MicroQuickJS pack slots; the render worker's guard is the shell contracts' alone, so an `app` half that imports a UI contract loads in the control plane and is refused in a render, and no rule keeps app halves from UI modules; a render's refusals are console lines, not in the table, so Settings > Packs does not show a pack refused only there; a render has no pack budget (a half that never settles ends the render with no result, and one stuck in a synchronous loop is ended only by the job's cancel interrupt); the script half's toolchain checks (ES5 lowering, the library-call scan, the transcript and heap runs) run at the pack's build only; the built-in device packs are compiled by `mqjs` against upstream's `mqjs_stdlib` and run over `rp_mqjs_stdlib`, relying on the relocator's atom matching, and whether the toolchain should compile against RetroPlug's library (as a loaded pack now is) is open. Open from M2c: a pack-carried ROM is refused by name and needs a rule of its own and a place in the pack; M5's real package needs an esbuild metafile-derived DEPFILE, since the fixture's CMake DEPENDS covers only top-level `ts/*.ts`; a pack's import guard trusts the `pack:` module name and
does not judge code a pack evaluates; the app's shared set hands a pack `@retroplug/testing` (the test harness) beside
`react` and `lvgljs-ui`, and whether it belongs in a pack's reach is undecided; a pack refused in a later context
keeps an earlier one's commit, and a pack refused in TS keeps its native node types registered; a half stuck in a
synchronous loop hangs its host until the runtimes set `JS_SetInterruptHandler`; and two QuickJS-ng defects the loader
works around, to port or raise upstream: it frees module structs while a pending async module's callback still holds
a reference (bellard/quickjs#280, worked around by the teardown GC in `PackHostRuntime`; Bellard's module refcounting
would remove it, and a chain held only by a global or a module scope still depends on free order), and
`js_execute_sync_module` leaves an unreachable rejected promise when a module body throws synchronously (the loader
cancels the report by reason). Open from part 2b ([its plan](../docs/downloadable-packs-part2b-plan.md)'s "After the
reviews"): the branches that edit Mesen (`feature/snes`, `feature/wonderswan`, `feature/mesen-sms`, `feature/web`) port
their Mesen commits into the Mesen repo through `tools/mesen-history-filter.sh` and bump the pointer when they merge; a
worktree switching between a branch from before the swap and one after it collides on `packages/mesen`; and spec/ links
into `packages/mesen/...` resolve in a checkout but not on GitHub's web view. Open from part 2a ([its
plan](../docs/downloadable-packs-part2a-plan.md)): the authoring tools and example sessions bundle against the shell's
tree (the `dev` list), so their Mesen TS halves are their own copies while the native half comes from the pack the host
loads, and they run `retroplug-host` with no `RETROPLUG_PACKS_DIR`, so they read the user's installed packs too (works,
and no tier exercises it); a bundled folder stands in for an installed pack of its id, so a developer's installed Mesen
is shadowed by the build's; the SDL smoke proves the pack loaded and its NES loaded the ROM, not that audio played, and
`retroplug-sdl`'s static libstdc++ beside the pack's own is held only by that case, the handheld's Mesen speed (LTO,
PGO) now being the pack build's; Windows cannot replace a pack DLL a running DAW or test holds, so a rebuild's staging
fails while one is open (reasoned, not yet seen); a release builds no Mesen, so `RETROPLUG_MESEN_LTO` is moot there; the
licence wording no longer calls the binaries GPLv3 as a whole, and whether mGB's GPL-2.0 ROM, embedded by its author's
grant, needs other wording is the user's call before a release; no tier runs Mesen statically linked any more except the
`dev` Catch2 binaries and the Node addon; the `dev` list's shell-tree bundle set is built by `all` though no shipped
binary embeds it; and a CLAP or VST3 reached through a symlink resolves to its real file, so its packs are looked for
beside that file. Part 3 is
[designed](../docs/downloadable-packs-part3-design.md), in three milestones: 3a (the SDK, and Mesen building and testing
on its own; [its plan](../docs/downloadable-packs-part3a-plan.md)) is built; 3b is in four milestones ([its
plan](../docs/downloadable-packs-part3b-plan.md): the NES, SMS and GBA tests move to the Mesen repo onto the CLI SDK,
and the shell's NES-riding cases move to a Game Boy or to `consolefix`, RetroPlug's own fixture console pack), of which
3b-1 (the SDK's new calls, the CLI's skip count and UI modules, `consolefix`, and the shell cases riding it or mGB),
3b-2 (the single-file tests move to the Mesen repo, `retroplug-mesen-test` leaves `test:plugin`) and 3b-3 (the
parity groups move, and the mixed groups are Game Boy groups) are built, and so is 3b-4 (`consolefix` grows and the shell's C++ cases ride it, the Mesen-subject C++ cases live in the
Mesen repo's `retroplug-mesen-test` or on the SDK's node rig, and `retroplug-part6-goldens-test` is the one Catch2
binary here that runs a Mesen core until part 6, which deletes it with its rows; `retroplug-products-test` links Mesen
for the product table and runs no core); and
3c is built too ([its plan](../docs/downloadable-packs-part3c-plan.md): `templates/pack/` and `retroplug-cli pack
new`, the contract declarations and `retroplug.requires`, the audio insert, the hosts' library-validation entitlement,
and the Mesen repo naming its contracts in `retroplug.requires`, typechecking against the SDK and signing its macOS
pack), so part 3 is built. Open from 3c: the hosts' entitlement is proven only at the first release that carries it;
a pack's own tests are not typechecked, since the
`pack:<id>/*` modules a test imports have no declarations (Mesen's `test/` is left out of its typecheck), and inside
RetroPlug's tree a submodule pack's typecheck resolves through the workspace links, so only an out-of-tree run (its own
CI, the downstream job) holds it to the contracts; Mesen's `nes-capture-mix-drain` split-render drift case flaked once
on Windows (the armed and plain mixes parted at sample 314; a rerun matched), which wants its cause found, not a
looser check; an insert places on the mix alone, so a
`valid` split or `perChannel` routing (which read streams) stays dry, and an insert per stream is not built; and the
halves tool still ships as three files (`build-pack-halves.mjs`, `ts-options.js`, `depfile.js`), not one bundled `.mjs`.
Open from 3a: a pack repo's SDK is a workflow
artifact, so a pin older than 90 days needs its run re-run; the SDK's packages.cmake cannot build a script half
(`retroplug.script` runs `packages/retroplug/scripts/build-device-pack.mjs`, which the SDK does not carry); the
downstream job is Linux x64 only; two by-hand legs with Mesen as their subject stay in RetroPlug until the SDK carries a
profiling CLI and a plugin (`nes-bench`, a real-time-factor bench, and `reaper:n8-midi-timing`, a DAW timing render); Mesen's `test/roms/smsggdj_v0_45.sav` is load-bearing (`addSystem`
adopts a sibling `.sav`, so a case that changes SRAM would rewrite a tracked file; 3b's cases should boot copies); and
part 4 is [built](../docs/downloadable-packs-part4-design.md) in three milestones
([4a](../docs/downloadable-packs-part4a-plan.md), [4b](../docs/downloadable-packs-part4b-plan.md),
[4c](../docs/downloadable-packs-part4c-plan.md)). Open from 4a:
`TJS_FreeRuntime` can block its thread up to 2 s per runtime (it drains the requests in flight before freeing the
context; one that cannot finish, such as a write on a stalled stream, uses the whole budget and then leaks the runtime,
so N instances can block N x 2 s; a per-runtime cancel list with `uv_cancel` for queued thread-pool requests would
shorten it); the index format is written in two places (`indexFormat.ts` here, `tools/lib/format.mjs` in the index
repo), kept together by review beyond the ROM rule grammar, which a shared case file holds (see 5a below); rollback protection lasts as long as the cache, so
clearing it accepts any signed index once, and the cache is one file shared by every index location (a test index
replaces the real one's cache, and `pack list`'s mark reads the cache against the current location, so a cached test
index with loopback URLs shows no mark without `RETROPLUG_PACK_INDEX` set); `pack list`'s update mark is only as fresh
as the last `search`, `install <id>` or `update` (the UI's Check Now and opt-in launch check refresh the same cache; the
CLI's `list` never does); txiki's uncaught-error stop is queued, not immediate (`TJS_Stop` queues an async stop), so a
thread-pool completion in the same loop turn can still run its continuation, and one that calls `tjs.exit(0)` ends the
process with 0 after an uncaught error (seen in about 1 run in 20 with a small file read in flight; outside the runtime
free, which runs no JS); and `tools/run-cli-ts-tests.sh` (its render-golden cases), `tools/arm-sysroot.sh` and
`tools/run-sdl-controller.sh` still call `python3`, against the no-Python rule (not 4a's, listed for the user).
Open from 4b: each plugin instance in a DAW runs its own launch check (one fetch per instance's first editor open, as the
check is once per JS context); the state row's age text does not tick while the menu stays open (it is read when the menu
renders); one download runs at a time and there is no queue; an editor closed mid-download in the plugin stops the
loop, and the download's own stall timer may refuse it on reopen as a refusal on the state row; and an older build
rewriting config.json drops `packs.checkUpdatesAtLaunch` (its schema does not know the key), so the setting reverts to
off. Open from 4c: the live workflow's weekly schedule runs only once `pack-index-live.yml` is on the default
branch, so until then only its dispatch and its push trigger run it; it takes its CLI from the newest successful
`build.yml` run, so a run that starts before a change's own build is green tests the previous build (its first run
failed so, against a CLI from before the key) and is re-run once that build passes; and a future `RP_API_LEVEL` bump
makes it fail until Mesen republishes at the new level (the reminder, not noise). Part 5 (resolution) is
[designed](../docs/downloadable-packs-part5-design.md) in three milestones, and 5a (the rule grammar, the index's
fields, the resolver, the CLI's `pack for-rom` and set install, the index repo's tools; [its
plan](../docs/downloadable-packs-part5a-plan.md)) is built; 5b (the offers in the UI) and 5c (Mesen's rules, 0.1.1, its
index entry and the live proof) remain, and the index repo's `rom-rules` branch is unpushed. Open from 5a: the rule
grammar is written twice (`romRules.ts`, the index repo's `romRules.mjs`), held together only by one case file copied
into both repos, so a change to one side passes each repo's own tests until the copies differ; a pack with no TS halves
never runs the halves tool, so its build does not check its rules (the index repo's check still does); a rule matches
what a pack declares, not what its detectors do (5c's Mesen test holds Mesen's to agree); the terminal prompt is proven
on Linux only (`script(1)`), and the CLI tier runs only on the Linux x64 CI job, so macOS and Windows terminals and the
printf-made ROMs are untested there; `pack for-rom` lists a console match only for a platform not provided, so a ROM
some installed pack opens wrongly (a detector misfire) gets no offer;  while native accepts any printable id; the hint's wait (2 s) counts against the bounded pump's 10 s
backstop, so a session failing near the deadline may also print "session did not complete"; and `retroplug-cli
render` loads its ROM in an engine job's own store, so its "could not load ROM" gets no hint. After
part 5a the road is the design's parts 5b, 5c and 6, and the authoring loop, downloads and unloading a script pack (the `Engine` has `loadScriptPack` and no unload;
native code is never unloaded) are what downloadable packs still need (the C1 design's section 8). A pack's controller
app now loads (M2f); what is still missing is a pack declaring a kind of its own.
Menu rows a pack contributes go through the live UI registry. And a provider cannot be downloaded either, since it is
reached only through the generated static table, and which of a pack's facet methods a product mounts is not yet scoped.
Whether a downloaded pack's bytecode is stripped is the format's to say: a pack compiled from source keeps its debug
information, about a quarter more memory than stripped code. ([C1 design](../docs/modular-graph-phase-c1-design.md)
sections 8, 12 and 13, [E1](../docs/modular-graph-phase-e1-design.md) section 10,
[E2](../docs/modular-graph-phase-e2-design.md) section 13.8, [F3](../docs/modular-graph-phase-f3-design.md) section 11,
[F5a](../docs/modular-graph-phase-f5a-design.md) section 12.)

### The Node addon loads no pack

The Node addon (`packages/native/node`) and the Node SDK (`build/cli-sdk`) load no pack, so the addon's sessions see
none. A native load is the launch's (`ensureLaunchPacks` on the addon's own process, before its first Engine); the TS
halves need a `module.register` hook that resolves a pack's halves, whose `pack:<id>/<half>` imports and shared
modules (`react`, `zod`, the contract modules) it points at the shell's own copies, as the txiki hosts' loader does; and
the proof is a PCM parity case: the addon with Mesen and BlipToaster as packs renders what QuickJS renders with them,
bit for bit, as it does built in (the parity case runs two mGBs today, its NES leg having gone with the NES in the
packs). `feature/web` calls `ensureAppLaunchPacks` where it calls the launch load at its merge, which stays where it is.
([The loading design](../docs/downloadable-packs-loading-design.md) section 5's "Each host", [M5d's
design](../docs/downloadable-packs-m5d-design.md) section 5.)

### No app caller of loadScriptPack

`backend.loadScriptPack` exists on every host, but no non-test caller uses it. (Loading a device script pack into every
Engine, and a pack's protocol nodes reaching every Engine, render jobs' included, are built: both go through `Engine::syncPacks`.) ([C1 design](../docs/modular-graph-phase-c1-design.md) section 12.)

### The template gaps a second pack meets

The E2 template gaps remain, and a second pack meets three: an RPC method name is global, so a repeat replaces the first
pack's without a word ([spec/02](02-native-host.md)); a pack cannot add a capability beyond `rp.system.memory/sram/rom`
(the engine refuses an unknown capability); and the test host has no seam for a pack's test provider
([main.cpp](../packages/native/src/main.cpp) calls the N8's and the Launchpad's factories by name). ([E2
design](../docs/modular-graph-phase-e2-design.md) section 13.8.)

### The N8 provider named by plugin.cmake and the test host

`plugin.cmake` links `retroplug-n8-desktop` by name, because the DSP library's own sources include the product's
providers header; and the test host's `main.cpp` names the provider (it includes `FakeN8.hpp` and calls
`rp::n8::createProvider` and `rp_n8_provider`), the same root as the missing test-provider seam. ([E2
design](../docs/modular-graph-phase-e2-design.md) section 13.6.)

### The view reopen key's width

The view reopen key keys on the `roles` array's identity, so any role write reopens every view of that system (edge E5,
one visible case: a blink; [viewSession.ts](../packages/retroplug/ui/views/viewSession.ts)). Still open: whether the
reopen key narrows (an optional `reopenOn?(sys)` per view, not built). ([F4c
design](../docs/modular-graph-phase-f4c-design.md) sections 10.4 and 11.)

### One owner for the `rp.midi` family

`core` owns `rp.midi.route` alone (exempt in the literal scanner through `--node-exempt`), the `midi` package every
other `rp.midi.*` type. Decide one owner before the per-device MIDI routing adds node types. ([F5b
design](../docs/modular-graph-phase-f5b-design.md) section 12.)

### A config section paired with its UI service

No check pairs a config section's key with the UI service that reads it, so a typo is silent: the generator pairs a
placer with a project section but checks config sections only against the shell's keys and duplicates (F5a's
pairing-check item, one more key). ([F5b design](../docs/modular-graph-phase-f5b-design.md) section 12.)

### F5a's other leftovers

The F5a design's section 12 lists what no other entry carries: a `ui` module may still import React (no rule); a
per-header device check for header-only packages, and a header-only package's device manifest form; the plugin list
carrying `n8-wire` is held by hand (`order()` cannot hold a native-only package); comment edits move the desktop's
bundle bytes; `Placement.wires` reads `PlaceSpec.launches` only; `retroplug-launchpad-test`'s mid-drain swap case is
load-sensitive; contribution checks run at load (a malformed pack takes the control plane down, and the controller
registry has no unregister); and a project service is tied to `@retroplug/tracker` and the editor's song watch. ([F5a
design](../docs/modular-graph-phase-f5a-design.md) sections 12 and 14.)

## Engine

### DAW automation of node params

The plugin's parameters are an output gain and a pool of MIDI CC slots; none maps onto a node param through
`Engine::setParam`, though params make that possible, as its own work. ([C2
design](../docs/modular-graph-phase-c2-design.md) section 9.)

### P3: cores borrow their pinned ROM

Each system holds one more full copy of its ROM: the `rom` resource a node pins for the system's life is on top of the
vector the build hands the core and Mesen's own copies, so a 32 MB GBA ROM is +32 MB per system, per plugin instance.
Phase C's P3, cores borrowing their node's pinned ROM bytes, would remove it; it needs a regenerated SameBoy patch, and
a Master System re-reads its staged file on reset. ([C3 design](../docs/modular-graph-phase-c3-design.md) section 11,
[C4](../docs/modular-graph-phase-c4-design.md) section 12.)

### P4: the snapshot registry's double copy

The read door copies from each core's own tear-free triple into a registry-owned buffer, because the shared `SystemBase`
cannot yet publish straight into the registry
([SnapshotRegistry.hpp:23](../packages/native/src/host/engine/SnapshotRegistry.hpp#L23)). P4 removes the snapshot
registry's double copy: a documented redundancy, not a bug, and a `SystemBase` refactor, not urgent. ([C4
design](../docs/modular-graph-phase-c4-design.md) section 12.)

### P7: the rest of the capability split

C5 built three capabilities (`rp.system.memory/1`, `.sram/1`, `.rom/1`). P7's remainder is the rest of the `SystemBase`
capability split: video, buttons and debug are still `SystemBase` virtuals (`framebuffer()`, `pressButton`,
`getCpuRegisters` / `readCpuByte` / `debugTarget`), and `state/1` is still the system-id RPC (`readState(id)`), the tap
is still `ChannelTap` rather than `rp.system.tap/1`, and there is one node file per package, not one node file per
console (`MesenNode.cpp` holds all three Mesen consoles' nodes). ([Main design](../docs/modular-graph-design.md) section
6.4, [C4](../docs/modular-graph-phase-c4-design.md) section 12, [C5](../docs/modular-graph-phase-c5-design.md) section
11.)

### SameBoy publishes a no-battery cart's RAM as its battery

`rp.system.sram/1` is the cartridge's battery RAM, and a core presents it to say it has a battery the registry publishes
([SystemCapabilities.hpp](../packages/system/native/src/system/SystemCapabilities.hpp)); a no-battery cart reports empty,
gets no slot, and `readSram` stays null (SnapshotRegistry.cpp:74). SameBoy does not follow it: `SameBoySystem::
stateSnapshotRegions` slices `GB_DIRECT_ACCESS_CART_RAM` (all of the MBC's RAM) without consulting `has_battery`, and
`SameBoySystem::sram()` is not gated on the battery either (the console fixture's is, ConsoleFixture.hpp:73), while
SameBoy's own `GB_save_battery_size` returns 0 for such a cart. mGB, whose header byte 0x147 is 0x02 (MBC1+RAM, no
battery), shows it: `readSram` and the `sram.dump` job answer its 32 KB, and the row's `battery` flag is false. A fix
gates `stateSnapshotRegions` and `sram()` on the cart's battery, which changes what an mGB project saves: it would
write no `.sav` for mGB, and a project saved before the fix carries one that the load then ignores. The shell tests
that run on mGB (`capability`, tools/fixtures/ts-harness-sdk's surface-3b) call these without pinning the answer, so the
fix needs no test to move beyond the `sram.dump` and `readSram` agreement.

### Allocations left on the block thread

A warmed block allocates nothing; these are the exceptions:
- A Mesen core's 0.5 s state publish allocates inside its streaming serializer, every 24 k frames at 48 kHz, so every
  `[alloc]` case on an Engine-built Mesen core charges a whole interval uncounted first.
- The N8 firmware's SD path still allocates, in the emulated cart (`std::string` and `std::filesystem` in its command
  handlers, a bigger directory listing), and its `_txQueue`'s unbounded growth when a ROM writes `CMD_USB_WR` and no
  host drains it is the other half; bounding it would change the "never drop a byte the device would deliver" contract.
  No block test drives an SD command, so the SD path's allocations are ROM-dependent. The same queue is a `std::vector`
  the debug `drainCoreBytes` RPC swaps empty, so a non-link ROM's next write after a drain grows it.
- A Game Boy's `serialOutLog_` is cleared each block but grows to the largest block's capture while MI.OUT capture is
  armed (off the steady-state path the `[alloc]` cases hold).
- `rp.host.midi-out` appends a `std::vector` per message to the engine's host output (`Engine::midiOut_`, the
  `rp.engine.host-io/3` service): an allocation for every message out; a flat arena, as the staging has, would remove
  the vector per message.
- A retained generation of a script pack is freed only at a reclaim (see the closed-editor entry below).

([B3a design](../docs/modular-graph-phase-b3a-design.md) section 10, [C4](../docs/modular-graph-phase-c4-design.md)
section 12, [C5](../docs/modular-graph-phase-c5-design.md) section 11.)

### Input-drop counters beside the graph's

The cores' input-drop counters are not surfaced beside the graph's: each core's `inputAccepted()` / `inputDropped()` and
the FIFO's `coreTransportStats().droppedBytes` have no host caller, and `rp_process` carries no instance-drop pointer,
so an input-drop service on the node seam is its own change. ([C4 design](../docs/modular-graph-phase-c4-design.md)
section 12.)

### The host MIDI-in staging

`rp.host.midi-in`'s sort merges two frame runs in linear time (what real plugin hosts stage: the DAW's events, then the
automation CCs at frame 0); three or more runs fall back to an in-place insertion sort, quadratic, on the block thread.
The staging has no count cap either (past its reserved room it grows), so a host staging many messages out of order pays
for every one, though the input node's queue keeps 2048. A cap at what the input node carries, or a k-run merge, would
bound it ([Engine.cpp](../packages/native/src/host/engine/Engine.cpp) `Staging::takeSortedInto`). ([B3a
design](../docs/modular-graph-phase-b3a-design.md) sections 3 and 3.4.)

### Script packs: isolation, reloads, refusals, memory

What the script packs leave, from isolation inside a pack to a re-plan's two instances:

- **Isolation inside a pack.** Nodes of one pack share its realm, so one node's code can change what another's reads
  through (an accessor on `Object.prototype` or `Array.prototype`, a global, a definition in `__rp_scriptNodes`).
  Freezing a pack's intrinsics after its load (an SES-style lockdown) would close it, at the price of code that writes
  over an inherited property.
- **A node's state across a reload.** A reloaded pack's nodes restart clean; a `snapshot` / `restore` pair would carry
  it.
- **A failing node refusing the whole document.** A node whose settings check fails refuses every document placing it,
  so no other edit lands while it is placed. A per-node "invalid" state, the document planning without the node, is a
  choice for the authoring work.
- **A pack's memory limit counts garbage.** An allocation past the limit is refused with no collection first, so a pack
  whose reachable heap is above about two thirds of its limit can be faulted for garbage: the limit ends up counting
  garbage as well as reachable bytes.
- **A re-plan holds two instances.** On the desktop's MicroQuickJS host a re-plan holds two instances of a pack at once
  (contexts are 4x `heapBytes` with a 1 MiB floor, and a dead pack is revived), so a re-plan behind a large source can
  still run a pack out until the replaced instance is reclaimed.

([C1 design](../docs/modular-graph-phase-c1-design.md) section 12, [E4](../docs/modular-graph-phase-e4-design.md)
section 11.8.)

### Dead code and the kernel test names

- `routeBlockInto` in [midiRouting.ts](../packages/core/ts/midiRouting.ts) has had no caller since B3b: the routing node
  routes each message with `routeTarget`, the same arithmetic, and `routeBlock`, its pure twin, stays as the reference
  the routing node's test holds every mode to. It can be deleted.
- `packages/native/src/lsdj/OffsetLookup.hpp` is dead (nothing includes it); `src/lsdj/` is otherwise test-reference
  code.
- The vendored `deps/enkiTS` is tracked but neither built nor linked; a cleanup decides whether it goes.
- Some test-native case names still say "the kernel" (in `dsp-lsdj-midisync`, `dsp-risa-sync`, `dsp-sms-sync` and
  `plugin-controlplane`) where they mean the protocol nodes; B3b kept every test identity it did not have to change.

([B3b design](../docs/modular-graph-phase-b3b-design.md) sections 1 and 7,
[D2](../docs/modular-graph-phase-d2-design.md) sections 9 and 11.)

### The tap's mode bound

The tap's 1-to-3 mode bound is the engine's, not the capability's: `Engine::setGraph` still validates 1 to 3 (the NES
numbering), a number TS owns. `maxMode()` on `ChannelTap`, which declares only `exportMode` / `setExportMode`, is the
later move. ([C4 design](../docs/modular-graph-phase-c4-design.md) section 12.)

### A narrow host still arms the tap

A split routing on a host too narrow for it still arms the tap, paying for the capture, its resamplers and the per-block
discard. Not arming it is a CPU-only change `buildGraph` could make from the lane budget (`tapArmOf` checks one system,
a split and a tappable core). ([C4 design](../docs/modular-graph-phase-c4-design.md) section 10.)

### Threaded engine cases are smoke runs

The engine-level threaded cases are smoke runs, not race detectors. Against a snapshot registry whose claim freed a
buffer the publish wrote, `EngineGraph.test.cpp`'s GBA beside a publishing Game Boy reported nothing in three runs under
each sanitizer, though ad hoc runs at 256-frame blocks caught it and the registry-level case fails on it. The C3 case (a
system joining and leaving beside an audio thread) was never run against it, and alternates one Game Boy with an empty
plan, so no claim grows beside a publishing plan. Why the GBA case stays silent is unproven: ThreadSanitizer sees an
ordering between the `setGraph` path and the block thread (a probe written each block stopped racing at
`GraphHost::reclaim`), but the pairing release was not found, so "an Engine hides the race" is a reading, not a finding,
and until it is understood these are weak race detectors. ([D2 design](../docs/modular-graph-phase-d2-design.md) section
11.)

### The NES split-render drift case fails on macOS now and then

`nes-capture-mix-drain`'s drift case (a NES split export's 1500 ms mix settle against an unarmed one) failed once on
macOS CI (run 45833854438, first attempt: first difference at sample 314, expected none) and passed on the rerun, on
three earlier macOS runs and 10 of 10 local Linux runs. The cause is not found. One reading is that NES work RAM powers
on random and the case assumes it never reaches the sound, which this would be the first counterexample to; another is
a real drift that depends on timing. Until it is run down a red macOS native tier on this case is not proof of a
change, and is not proof of noise either.

### A plugin with its editor closed has no idle reclaim

A plugin whose editor is closed has no idle reclaim (DPF gives a plugin no idle callback), so a plan a DAW's `setState`
replaced while the transport plays keeps its nodes, a cart node's held notes, a core and their pinned resources until
the next publish, the editor opening or a deactivate. ([C5 design](../docs/modular-graph-phase-c5-design.md) section
11.)

### A silent plugin after an editor-close suspend

A foreign deactivate (VST3's `setProcessing(false)` on the processing thread, which DPF turns into `deactivate()`) only
requests the park; a control-thread tick that comes more than the 250 ms grace later settles it, taking the engine and
keeping it suspended (the lifecycle thread rule in [spec/02](02-native-host.md#queuedinvoker)). If the editor closes
before a foreign `activate` follows (DPF's `run()` auto-activate on a host that processes without activating, or
`setProcessing(true)`), that activate only requests the give and there is no control-thread entry left to make it: the
plugin parks, silent, until the next `getState`/`setState` or the editor reopens, and a host that does neither again
leaves it mute. The give cannot be made on the foreign thread: handing the engine to a thread that is already running
would put two threads in the command and release rings, and the policy cannot tell a host with no tick from one between
blocks. A fix would need a way to take the engine there that is safe for both rings, or a tick the format promises.
([Known bugs batch 4 design](../docs/known-bugs-batch-4-design.md) section 3.)

### A rate change with the editor closed parks the plugin

A sample-rate change, or a buffer size above the plan's (`Engine::kDefaultMaxBlockFrames`), that a host makes off the
plugin's control thread parks `run()`, silent with its MIDI held, until the control thread's idle tick applies it
(`packages/native/plugin/LifecycleHandoff.hpp`). That tick is the editor's per-frame `reclaimReleased`, so with the
editor closed only the DAW's next `getState`/`setState` applies it, and a park nobody applies is only reported after a
second. The formats that can deliver the change off the control thread are VST2 (whichever thread its host dispatches
the sample-rate, block-size and suspend opcodes on) and DPF's JACK target (from JACK's notification callback, but that
target is the standalone, whose window keeps the tick running); CLAP, VST3 and AU make these calls on the control
thread. Two steps, in order: measure first, with the VST2 build in the Reaper and Renoise harnesses (spec/14), the
editor closed, a project rate change, and which thread each lifecycle call arrives on and whether the output goes
silent; and only if a host is found calling off its main thread, have the DPF fork's VST2 wrapper ask that host for
main-thread idle while a park is pending (`audioMasterNeedIdle`, then `effIdle`, which it does not handle today: it
forwards only `effEditIdle`, with an editor) and run the handoff's tick from it, a change to the vendored DPF that needs
a deliberate dpf.js pointer bump. Neither a plugin-owned thread nor the audio thread may apply the park: it flips the
engine's owner, drains, reclaims and runs the control plane's JS, which race the DAW's own state calls on its main
thread.

### The script node Block has no resource accessor

The script node `Block` ([defineNode.ts](../packages/core/ts/defineNode.ts)) has no resource accessor and no link peers,
though a `PortSpec` can declare resource and link ports. (Found building B3a; [section
2.3](../docs/modular-graph-phase-b3a-design.md) is the Block's marshalling.)

### The command ring and the adoption wait

Commits to script nodes never make `setGraph` wait (their prepare is stateless), so the GraphHost command ring (256
slots, 255 usable, shared with params and the engine's commands) bounds edits while no block runs: each edit queues a
plan holding its buffers, and a full ring answers busy; the publisher keeps its model, so the next publish lands the
latest. Coalescing queued, unadopted plans is the alternative, should it bite. The adoption wait is global: one commit
to a type without `RP_TYPE_STATELESS_PREPARE` holds back an edit touching only stateless nodes (a gate per instance is
possible), and every `node.hpp` node without `needs_rebuild` already prepares statelessly, so for C++ nodes the flag
could be derived. ([B3a design](../docs/modular-graph-phase-b3a-design.md) sections 2.4 and 10.)

### Serial capacities past large blocks

A Game Boy clocking its own serial port (a CGB on its fast clock, a captured byte every 8 frames) can send more in a
block past about 12000 frames (6000 in double speed) than its fixed `serialOut` holds; the rest is dropped and counted
(`kSerialOutCapacity` in [SameBoyNode.cpp](../packages/sameboy/native/src/system/sameboy/SameBoyNode.cpp)).
`rp.lsdj.serial-out`'s `midiOut` (`MIDI_OUT` in [ports.ts](../packages/core/ts/ports.ts), 1024 messages and 8192 bytes)
is sized for a decoded MI.OUT stream at its densest up to 8192-frame blocks, while `serialOut` is sized for 65536-frame
blocks; in a larger block the rest is dropped and counted. ([B3a design](../docs/modular-graph-phase-b3a-design.md)
sections 3.2 and 4.1.)

### A feedback source's capacity change

A feedback source whose queue capacity changes while an audio thread runs gets a fresh, empty front: the block in flight
is lost and `droppedMessages` never counts it, since the carry and its count run only while quiescent
([Planner.cpp](../packages/graph-runtime/native/src/graph/Planner.cpp) `front`). Nothing triggers it today. ([B3a
design](../docs/modular-graph-phase-b3a-design.md) section 2.6.)

### A custom reflector in the device decode

A custom `rfl::Reflector<E>` is not seen by the device decode; `rfl::internal::has_read_reflector<E>` would refuse it in
one line. No node has one. ([E1 design](../docs/modular-graph-phase-e1-design.md) section 12.3.)

### A stale tracker sync role stays placed

A ROM swapped in place keeps the roles it no longer earns, by design: nothing is deleted, so a ROM swapped back gets its
settings back. A marker role is harmless to a NODE, because `resolveTracker` reads the system's own order, but a role
WITH a node is placed whenever nothing else writes its input. A NES system that once held risa keeps `risa-sync` after
its path holds BlipToaster: `rp.risa.sync` writes `bytes`, a BlipToaster system has no sync role, so the pipeline places
it and fans risa's host-sync stream (the `F9 52` arm, `FA`/`FC` and `F8` clocks) into the cart's FIFO, where a synth
reads it as MIDI transport traffic and as whatever its parser makes of the arm's data bytes. Nothing patches the ROM and
nothing crashes, but a cart is sent a protocol it never asked for. A reload keeps the marker half of that stale order:
when a ROM file changes, `fileWatcher` calls `reloadSystem` and `rebuildInPlace` keeps `src.roles`
([`systemsStore.ts`](../packages/retroplug/src/systemsStore.ts),
[`fileWatcher.ts`](../packages/retroplug/src/fileWatcher.ts)), so a risa ROM replaced by a BlipToaster ROM at the same
path still resolves risa, with none of the roles the new ROM earns added, until a save and a load re-runs the
suggestion. A fix would let a role's placement, and a reload's, read the cart the ROM earns, not only its kind and
order ([`protocolPipeline`](../packages/retroplug/src/graph/protocolNodes.ts),
[04-roles-protocol-nodes.md](04-roles-protocol-nodes.md#the-protocol-nodes)). ([Known bugs batch 4
design](../docs/known-bugs-batch-4-design.md) section 1.)

## Renders and kits

### A plugin kit row

A plugin kit row is possible and not built: no UI row compiles kits in the plugin. It would call the cart's `kitFormat`,
found through the shell's `kitFormat(id)` registry, with the stores' backend as its job runner, not
`AudioDriver.compileKitFormat`, whose native wait would block the UI frame. Each Engine parks up to 8 normal-priority
offline workers for life once it has run a job, so N instances in a DAW hold 8N threads; the row should lower the
ceiling of the 8 offline workers or retire idle ones (a compile briefly puts 8 busy threads beside the audio thread).
([D2 design](../docs/modular-graph-phase-d2-design.md) section 9.)

### The kit patcher's latency budget

Interactive kit patching misses the kit patcher's latency budget, a knob change heard almost at once: the TypeScript
compile costs about 23 ms typical and 83 ms worst for a 15-slot kit (native was 1.7 and 4.9 ms), nearly all of it
buffers crossing the JS thread between passes. When a patcher UI lands, chain a slot's passes inside one job or keep the
intermediates native behind handles, and recompile only the slot a knob touched. ([D2
design](../docs/modular-graph-phase-d2-design.md) section 9.)

### CI sees 5 of 13 render cases

CI sees 5 of 13 render-baseline cases (mGB as a Super Game Boy and four smsggdj songs); the LSDj and risa cases need
fixtures, and nothing of a NES, a split render or a Game Boy's stems runs there. MIDI-driven renders (an mGB or
BlipToaster render fed a MIDI file) would close it and are not built. ([D3
design](../docs/modular-graph-phase-d3-design.md) section 10.)

### A GBA render case

A GBA render case is missing: without a BIOS the repo's GBA ROM renders exact silence. ([D3
design](../docs/modular-graph-phase-d3-design.md) section 10.)

### A sanitizer leg for renders

A sanitizer leg for renders is missing: `tools/run-sanitizer.sh` has no render leg, so the pool's thread and address
checks are `[engine-jobs]` built in `build-tsan` / `build-asan` by hand (a script leg would make them routine). ([D3
design](../docs/modular-graph-phase-d3-design.md) section 10.)

### Render residuals

The D3 design's residual list, extended after its final review:
- An auto-detect render's length is quantised to its 100 ms poll, and acts between the library's calls land at the next
  block boundary; block-granular probes or an autonomous recipe would remove both (D3 section 8).
- An interrupt that lands in a pending promise job is also printed as a script error before the loop re-checks
  `interrupted_` (`RenderHost.cpp`, the job loop's `r < 0` branch); only a script working in promise jobs reaches it.
- An interrupt after the script reported `done` keeps its `outputs` under `cancelled` (only `message` is cleared);
  reachable only if the cancel has waited out `kCancelGrace` by the time the worker's post-result JS runs.
- A failed `.part` sync reads as a failed move in `render.ts`'s error ("could not replace X"), pointing at a locked
  target rather than a disk error.
- `foldsCase` trusts a single probe (the first entry with a cased letter), so a broken symlink or a non-simple case swap
  reads a folding filesystem as case-sensitive.
- A battery cart whose live SRAM reads null still boots the sibling `.sav` silently in `ui/host/render.ts` (it sets the
  spec's `sav` only when `readSram` answers); a running battery core should always answer `readSram`, so refusing, as
  the unwritable-snapshot case does, is open.
- Wedged jobs: a script missing its cancel is interrupted after `RenderHost::kCancelGrace` (2 s), but a core wedged in
  one native call hangs the CLI (a second Ctrl-C kills it, possibly leaving its `.part` files) and an instance's
  teardown.
- Cores print straight to the process: Mesen's load log goes to fd 1 while the job's console lines arrive through the
  drain, so in the CLI the two can interleave differently.

([D3 design](../docs/modular-graph-phase-d3-design.md) sections 8 and 10.)

### The behavioural render tests run in-process

Some behavioural render tests (among them `risa-render`, `sms-render`, and the pure tier's `start-truncation` and
`risa-autodetect`) call `runRenderJob` on an exact-blocks engine, and `audio-render` and `render-guard` drive the audio
driver's renders in-process: paths no production caller uses. Their assertions reach engine jobs only through the render
baseline and `engine-run`. ([D3 design](../docs/modular-graph-phase-d3-design.md) section 10.)

### The statics patch's camera half has no test

The SameBoy camera half of `cmake/patches/sameboy-process-statics.patch` has no red-green test: there is no Game Boy
Camera ROM in the repo or the fixtures. ([D3 design](../docs/modular-graph-phase-d3-design.md) section 10.)

## Pico

### Audio on the box

The box has no audio: a codec and its DMA driver, a fixed-cadence block driver and the float tolerance against the
desktop are unbuilt (`pico/host` has only `ElapsedDriver`), and a time-reading plan on the elapsed driver loses the time
its carry bound skips under load. A fixed cadence cannot run from the box's main loop, which blocks for every N8 call (5
ms a FIFO write, up to about 200 ms draining a full ring, 2.5 ms a sniff or health read, 13.7 ms a `[stats]` line), so
blocks move off it; then the staging and the cart link's ring become single-producer / single-consumer (or the N8 calls
non-blocking), and `frameOf` moves onto `BlockDriver`. ([E3 design](../docs/modular-graph-phase-e3-design.md) sections
10 and 12.8.)

### Live plan upload

The loader trusts the blob, so a live plan upload needs a per-node port signature carried in the blob and checked at
load; the same check would replace `loop.sh`'s guard against a stale `retroplug-export-plan` (a blob from an exporter
built before a port changed loads and reads the wrong views). A pack in a plan that is not built in also needs a trust
model for bytecode MicroQuickJS does not verify. No plan file on the SD card and no resources on the device exist yet.
([E3 design](../docs/modular-graph-phase-e3-design.md) sections 10 and 12.8,
[E4](../docs/modular-graph-phase-e4-design.md) section 9.)

### A controller path on the box

The Pico has no controller path: the box's one root port is the N8's, `UartMidi` is input only, and there is no Game Boy
on the box for MI.MAP to drive. The launchpad core alone needs at least 61440 bytes (budget 76800), past the box's 64
KiB arena, and the bridge with MI.MAP at least 144960 (budget 184320). The pack declares no `script` member: its
scenarios prove the core runs on MicroQuickJS, and making it a device pack (bytecode at both widths, a `heapBytes`) is
the Pico controller's work. ([F3 design](../docs/modular-graph-phase-f3-design.md) sections 6, 11 and 12.)

### A 32-bit runner in the build

No 32-bit runner is in the build: the 32-bit bytecode runs nowhere in CI, so the 3/2 sizing of a 64-bit device build is
a heuristic, and the box's boot line and the device check's policy case are the authority. ([E4
design](../docs/modular-graph-phase-e4-design.md) sections 11.6 and 11.8.)

### The box's stats print can stall a message

The box's `[stats]` print can still stall a message for ~13.7 ms, as E2's did; a ring console would cost about 100 us at
every message's worst, so it is recorded, not fixed. ([E3 design](../docs/modular-graph-phase-e3-design.md) section
12.8.)

### A SysEx past 3 bytes allocates

A SysEx past 3 bytes allocates a view per message (dying with its block), and at 32 bits a non-whole number read
allocates, so a SysEx stream makes the box collect in the MIDI path; the policy's worst block fits with 4 KB spare. ([E4
design](../docs/modular-graph-phase-e4-design.md) section 11.8.)

### The `RP_NATIVE_USB` box image on hardware

`RP_NATIVE_USB` has never run on hardware: the image (af36f223 at E4) is still unflashed, built under the link trap
only. The Pico-PIO-USB image is the one the rig runs and the one accepted on hardware; the native one is an option
nothing needs (it was a candidate fix for a FIFO write that turned out to be the probe's own SRAM read), kept for what
it would bring: no RP2350-E9 pull-downs, no forced 120 MHz clock, about 19 KB less RAM. Running it means the N8 on the
Pico's micro-USB through an OTG adapter and 5 V fed into VBUS ([the box's README](../pico/n8-host/README.md),
"Native-USB toggle"). ([E3 design](../docs/modular-graph-phase-e3-design.md) section 12.8,
[E4 design](../docs/modular-graph-phase-e4-design.md) sections 11.7 and 11.8.)

## Feature gaps and SDL

Feature gaps a user could reasonably expect, and the SDL standalone's unbuilt or unverified pieces. None block shipping.

### The CLI's N8 tools stream unframed and unguarded

`retroplug-cli n8-bridge` and `n8-play`, and risa's `n8-sync`, write the cart FIFO straight through Edio
([bridge.ts](../packages/n8/ts/bridge.ts), [n8Play.ts](../packages/n8/ts/cli/n8Play.ts)), not through `N8Link`: they get
neither the framed link nor the menu guard, whatever the ROM. `n8-play` is a scripted test tool and fine as it is;
`n8-bridge` is a performance path, so on an NTSC console it loses bytes to the DMC DMA (missed, off-grid and stuck notes
on the lab's Famicom, [the box's design](../docs/pico-box-framed-link-design.md) section 1) and a console RESET
mid-song can leave the N8 OS at ERROR:40. Move the bridge
onto the native link (the N8 facet's streaming), or state the limit in its help. ([the menu guard's
design](../docs/n8-menu-guard-reset-design.md) section 7.)

### Raw LSDj Keyboard sync mode

`lsdj-sync` runs every mode but raw Keyboard (`keyboard`, LsdjSyncMode 4): MidiSync, MidiSyncArduinoboy, MidiMap,
KeyboardMidi and MidiPassthrough in [lsdjSyncNode.ts](../packages/lsdj/ts/lsdjSyncNode.ts), MidiOut (ArduinoboyMaster)
and MasterSync in [lsdjSerialOutNode.ts](../packages/lsdj/ts/lsdjSerialOutNode.ts), the role's second node, after its
Game Boy. Raw Keyboard sends nothing because it needs a per-block **`keys` feed**: `rp.lsdj.sync` has no `keys` input
and no host stages any. A `keys` input on the node and a host I/O node that feeds it unblock Raw LSDj Keyboard sync.
([04-roles-protocol-nodes.md](04-roles-protocol-nodes.md#not-yet-built--deferred).)

### The desktop N8 link stays raw on a late sync

The desktop's `N8Link` stays raw if BlipToaster reads the connect's sync after the 100 ms probe window: the box's link
([BoxCartLink.hpp](../pico/n8-host/BoxCartLink.hpp)) probes once more when it hears an ack on a raw link, `N8Link` does
not.

### NES per-mapper expansion sub-channels

Per-console channel output ships end to end ([10-multichannel-audio-out.md](10-multichannel-audio-out.md), steps 1–7).
The open piece is the per-mapper expansion voices (VRC6 pulse and saw, VRC7's six FM channels, N163, MMC5, FDS, S5B),
which live inside each mapper's audio class before they sum into the chip's `AudioChannel` delta, so they need a
per-mapper audio tap deeper than the `NesSoundMixer` edit; VRC7's emu2413 core is the one large tap. Test material is
not the obstacle: `resources/roms/bliptoaster-{vrc6,vrc7,n163,mmc5,s5b}.nes` are committed, and `reaper:params-vrc7`
drives one. ([10-multichannel-audio-out.md](10-multichannel-audio-out.md) section 3b.)

### The standalone reopens the last project

In a DAW the host chunk is authoritative. The standalone starts empty unless `RETROPLUG_AUTOLOAD_PROJECT` seeds it;
reopening the last project on launch from disk is not built.
([05-data-persistence.md](05-data-persistence.md#not-yet-built--deferred).)

### Live memory-region subscription

There is no live "watch RAM" streaming path: reads are one-shot through the `SnapshotRegistry` read door, and the
consumers that want live memory poll it, the LSDj overlay per frame and the HD player
([hdView.ts](../packages/lsdj/ts/ui/hdView.ts)) on a frame divider, because a 128 KiB WRAM copy plus a song decode is
too costly every frame. A cost question, not a capability one: an arming seam would let those two read a few hundred
bytes instead of copying the whole image. ([02-native-host.md](02-native-host.md#not-yet-built--deferred).)

### MIDI out past 4 bytes

MIDI in takes every size (`PluginDSP.cpp:331` reads `dataExt` when a message outgrows the inline `data[4]`), so a DAW
can upload an N163 wave the way the CLI does. The out path drops anything past 4 bytes: `PluginDSP.cpp:369` skips events
over `MidiEvent::kDataSize`. Lifting it is not one line: the plugin never sets `dataExt`, and DPF's VST3 writer reads it
for a size over `kDataSize`, so removing the guard is a null dereference. It also buys little: VST2 drops over 4 bytes,
CLAP drops over 3, VST3 drops SysEx regardless; only the JACK standalone gains. ([F3
design](../docs/modular-graph-phase-f3-design.md) section 11.)

### Mesen .mlb labels in the CLI debugger

The debug facet is built out ([09-cli-debugging.md](09-cli-debugging.md)); the one remaining item is Mesen's native
`.mlb` label files, which need a new parser (Mesen's C# one isn't vendored). A CLI-only nicety.

### SDL host MIDI out at block time

The SDL standalone sends host MIDI at block time: its RtMidi out takes no timestamp, so the audio callback sends each
block's `Engine::midiOut` as the block renders, its frames dropped, where the plugin hands the DAW each message at its
frame. Scheduling it is the standalone's own work. ([LSDj serial-out design](../docs/lsdj-serial-out-design.md) section
11.) The record a `PortWriter`'s ring carries is its length only (`sizeof(std::uint32_t)`): section 6 of the batch's
design said the header would also carry the frame and the block time for this scheduling, and the plan does not record
the departure, so scheduling has to extend the header and `push()` (and `MidiStream::send`, which takes no timestamp
today) or carry the time beside the ring.

### SDL MIDI-in at frame 0

MIDI-in frame offsets: every SDL hardware MIDI message still stages at frame 0, up to a block of jitter. ([F5b
design](../docs/modular-graph-phase-f5b-design.md) section 12.)

### Per-device MIDI routing

Per-device MIDI routing, the user's next want: each port its own source and destination, `rp.host.midi-in` / `-out` per
port (so `rp.engine.host-io` takes a new version), `buildGraph`'s routing keyed by saved name, and the menus.
`MidiStream` merges every input into one ring today, so a staged message carries no port, and a per-port node needs a
node target in the `midi` package, whose only manifest item is a provider. The `midi` section is ready: each entry is an
object with room for a routing field, so adding one needs no version bump. The `rp.midi.*` node family and `MidiStream`
are the layer that follow-up extends. ([F5b design](../docs/modular-graph-phase-f5b-design.md) sections 12 and 14.)

### The handheld-perf rebase and the muOS run

The `feature/handheld-perf` rebase onto F5b: its render-ahead (4b9e39ea8) is `AudioHost`'s now, so its `main.cpp` hunk
reduces to the muOS launcher flags. Then the muOS device run that proves render-ahead (xRT, underruns, fps) at the
quantum the server locks, confirming the PortAudio [PipeWire] line. ([F5b
design](../docs/modular-graph-phase-f5b-design.md) sections 12 and 14.)

### The n8-bridge sessions on a real N8

The n8-bridge sessions through the CLI's real RtMidi facet have not run on a real N8; only the headless host's
fake-backed facet is tested. ([F5b design](../docs/modular-graph-phase-f5b-design.md) section 12.)

### SDL on a real Windows machine

CI builds and unit-tests the SDL packages on Windows but lists no real device: WinMM's port names for `portMatch`'s
table (rows unverified; two identical devices resolve to nothing; a refused exclusive input stays refused until a real
apply), where WASAPI Auto lands for PortAudio now that AutoConvert is set, and the send wait the output-set swap bounds
(a `MidiPort` destructor cannot wait for an in-flight WinMM callback). ([F5b
design](../docs/modular-graph-phase-f5b-design.md) sections 8, 12 and 14.)

### macOS on a real machine

CI compiles both audio backends on macOS and runs the unit tests; CoreMIDI and CoreAudio on a real machine, the
framework build and `sdl:smoke`'s legs are owed. ([F5b design](../docs/modular-graph-phase-f5b-design.md) sections 12
and 14.)

### Device hotplug and MIDI clock phase lock

There is no hotplug: a PortAudio device list is fixed at `Pa_Initialize`, and MIDI ports are read when asked. MIDI clock
phase lock is unbuilt too. ([F5b design](../docs/modular-graph-phase-f5b-design.md) section 12.)

### A really removed audio device

`lost()` on a really removed device is unproved for both backends (the leg would be a `pw-cli destroy` of the open sink
mid-run, then the muted line), and a watchdog trip stays muted with no backoff retry. ([F5b
design](../docs/modular-graph-phase-f5b-design.md) section 12, R10.)

### SDL's PipeWire node for a wide request

SDL's PipeWire node has 2 output ports for a wide request while the host renders the requested width (R11, the cause not
established). ([F5b design](../docs/modular-graph-phase-f5b-design.md) section 12.)

### The PipeWire data loop's RT pin

The PipeWire data loop is still RT-pinned through rtkit's overrides: `AudioHost` applies `SCHED_FIFO` and a core pin to
any non-null device's callback thread; tune it only on ALSA, per the release list. ([F5b
design](../docs/modular-graph-phase-f5b-design.md) section 12.)

### No DAW check records LSDj's MIDI out

No DAW check records LSDj's host MIDI out (the plugin's `writeMidiEvent`); a Reaper leg that records the plugin's MIDI
out would close it. ([LSDj serial-out design](../docs/lsdj-serial-out-design.md) section 11.)

### A plain-ROM controller target

No row says a plain-ROM target has nothing to drive: a controller aimed at a system whose graph places no cart sync node
shows no `Cart: <app>` row at all; an info row would say why. ([Known bugs batch 2
design](../docs/known-bugs-batch-2-design.md) section 5.)

### DAW MIDI to a cart with no NES system

No project-level fallback forwards DAW MIDI to the real cart without a NES system: a card job addresses a node, and a
project with no system places none, so driving a MIDI cart with no NES in the project has no UI path. ([C5
design](../docs/modular-graph-phase-c5-design.md) section 10.)

## Deferred

Intentionally not planned; listed so the intent isn't lost. These are decisions, not work, so they have no checklist
line.

- **About panel**: dropped (it offered little); the one menu item still marked deferred in
  [menuDefs.ts](../packages/retroplug/ui/screens/menu/menuDefs.ts).
- **LV2**: deferred indefinitely; its out-of-process DSP/UI split does not fit RetroPlug.
- **The `ui?` render descriptor and a third-party extension model**: a role's own settings UI (the field is still on
  `RoleType`, unconsumed), and registering role types, ROM providers and behaviours from outside the tree, which
  [Downloadable packs](#downloadable-packs) would carry.
- **Savestate slots and a sav inspector**: never built; the state-snapshot machinery and the pure-TS sav codec exist, a
  multi-slot feature and a React sav view do not.
- **A web / Emscripten port**: design only ([modular-graph-design.md](../docs/modular-graph-design.md) section 11). The
  web host must register the app set's table (`rp_app_modules`) before it evaluates `rp_cp_bundle`, and its CMake must
  depend on `retroplug-app-modules-web` rather than the removed `retroplug-cp-bundle` / `-ui-bundle` targets
  (`feature/web` still uses them); `tools/web-build.sh` must pass `-DRP_MODC_EXECUTABLE` beside
  `-DTJSC_EXECUTABLE`, since an Emscripten configure is a cross build and refuses to go on without it.
- **`MemoryType` stays a closed wire enum, F2's item**, of nine regions
  ([MemoryType.hpp](../packages/system/native/src/system/MemoryType.hpp)): a tenth changes the wire, the debug RPCs and
  the TS mirror together, and it is not a build seam ([F2 design](../docs/modular-graph-phase-f2-design.md) section 10).
- **One Mesen library for every product**, built with the package's cache defaults: a product that wants fewer consoles,
  or an embedder who wants SNES back, flips a cache variable (`tools/build-mesen-all-consoles.sh` proves the ON build);
  a library per console set is a later question the compile-out filter's table is written to make cheap
  ([F2 design](../docs/modular-graph-phase-f2-design.md) section 10).
- **A standing note**: `deferredProject` in [systemsStore.ts](../packages/retroplug/src/systemsStore.ts) is the
  sibling-`.rplg` load-handoff concept, an intentional domain term, not incomplete work.
