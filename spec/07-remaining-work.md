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
- [ ] [The cart repos say RetroPlug's pack support is unreleased](#the-cart-repos-say-retroplugs-pack-support-is-unreleased)
- [ ] [BlipToaster's harness on the SDK](#bliptoasters-harness-on-the-sdk)
- [ ] [The cart side of the N8 path outside RetroPlug](#the-cart-side-of-the-n8-path-outside-retroplug)
- [ ] [A Mesen test that failed once in CI](#a-mesen-test-that-failed-once-in-ci)
- [ ] [smsggdj's Save after a reboot cut off its own save](#smsggdjs-save-after-a-reboot-cut-off-its-own-save)
- [ ] [smsggdj's fuzz takes an append for a write-back](#smsggdjs-fuzz-takes-an-append-for-a-write-back)
- [ ] [The pack template has no .gitattributes](#the-pack-template-has-no-gitattributes)
- [ ] [A CLI test waiting on a child needs keepAlive()](#a-cli-test-waiting-on-a-child-needs-keepalive)
- [ ] [No test plans every golden NES document on Mesen](#no-test-plans-every-golden-nes-document-on-mesen)
- [ ] [The Windows Reaper wrappers and the cart packs](#the-windows-reaper-wrappers-and-the-cart-packs)
- [ ] [A UI test that depends on case order](#a-ui-test-that-depends-on-case-order)
- [ ] [Native built-in node types hold no prefix](#native-built-in-node-types-hold-no-prefix)
- [ ] [The authoring loop, and unloading a script pack](#the-authoring-loop-and-unloading-a-script-pack)
- [ ] [A pack declaring a kind of its own](#a-pack-declaring-a-kind-of-its-own)
- [ ] [lsdj-launchpad's app half as a pack](#lsdj-launchpads-app-half-as-a-pack)
- [ ] [A downloaded provider](#a-downloaded-provider)
- [ ] [A pack's facet is mounted whole](#a-packs-facet-is-mounted-whole)
- [ ] [A bytecode cache, and stripped pack code](#a-bytecode-cache-and-stripped-pack-code)
- [ ] [Pack ROM copies are never removed](#pack-rom-copies-are-never-removed)
- [ ] [The QuickJS-ng defects the loader works around](#the-quickjs-ng-defects-the-loader-works-around)
- [ ] [A pack half stuck in a synchronous loop](#a-pack-half-stuck-in-a-synchronous-loop)
- [ ] [txiki's runtime free and its uncaught-error stop](#txikis-runtime-free-and-its-uncaught-error-stop)
- [ ] [A refused pack keeps what it registered](#a-refused-pack-keeps-what-it-registered)
- [ ] [Pack checks still missing](#pack-checks-still-missing)
- [ ] [What a pack may reach](#what-a-pack-may-reach)
- [ ] [Pack tests still missing](#pack-tests-still-missing)
- [ ] [The device-pack toolchain compiles against upstream's library](#the-device-pack-toolchain-compiles-against-upstreams-library)
- [ ] [A render's pack refusals reach no listing](#a-renders-pack-refusals-reach-no-listing)
- [ ] [The installer's small defects](#the-installers-small-defects)
- [ ] [Windows archives may carry the PDB](#windows-archives-may-carry-the-pdb)
- [ ] [Resolution's gaps](#resolutions-gaps)
- [ ] [A download outliving the plugin editor](#a-download-outliving-the-plugin-editor)
- [ ] [A placeholder whose ROM is gone](#a-placeholder-whose-rom-is-gone)
- [ ] [The Missing Packs notice for a load while the editor is open](#the-missing-packs-notice-for-a-load-while-the-editor-is-open)
- [ ] [The pack SDK's gaps](#the-pack-sdks-gaps)
- [ ] [An audio insert per stream](#an-audio-insert-per-stream)
- [ ] [The scripts that still call python3](#the-scripts-that-still-call-python3)
- [ ] [The unmerged branches' Mesen and core commits](#the-unmerged-branches-mesen-and-core-commits)
- [ ] [The first release that carries packs](#the-first-release-that-carries-packs)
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
- [ ] [CI sees 6 of 10 render cases](#ci-sees-6-of-10-render-cases)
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
- [ ] [Files: streamed copies, rename and move](#files-streamed-copies-rename-and-move)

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

What the downloadable-packs road still needs, one entry each below: its last parts, and what its milestones left
open. What is built is the road in [the loading
design](../docs/downloadable-packs-loading-design.md#the-road-and-where-this-part-sits) and each part's design and
plan; the accepted limits are in the owning spec docs
([02](02-native-host.md#packs-a-packages-native-half-loaded-at-run-time),
[03](03-ts-layer.md#placeholders-and-the-live-load), [06](06-build-test.md#the-index-client)).

### The cart repos say RetroPlug's pack support is unreleased

BlipToaster's README and release notes say the NES through the Mesen pack, the N8 bridge and the BlipToaster pack with
`bliptoaster-rom` are in RetroPlug's development branch and not in a release; smsggdj's and risa's README and release
notes say the same of RetroPlug's pack support. The first RetroPlug release that carries it is followed by a commit in
each repo that removes the note. ([The part 6 design](../docs/downloadable-packs-part6-design.md) section 6.)

### BlipToaster's harness on the SDK

Its `retroplug-cli/` harness runs on a CLI and packs `tools/sync-cli-to-bliptoaster.sh` copies from a RetroPlug
checkout, so its ROM tests cannot run in its CI. On the SDK its `retroplug/sdk.json` pins (as the pack's tests run) they
could, and the sync would retire. ([The part 6 design](../docs/downloadable-packs-part6-design.md) section 6.)

### The cart side of the N8 path outside RetroPlug

Mesen's `n8-fifo-routed` holds a routed NES's N8 FIFO against what the emulation accepted, but nothing in the SDK
records what `rp.n8.nes` pushed to its `CartLink`: the recording link is the C++ test's `RecordingCart`. The CLI needs
an env-selected fake provider and an accessor for the bytes `rp.n8.nes` pushed, so the Mesen repo can hold the cart
node's pushes against the FIFO it already holds. ([6a-3b's plan](../docs/downloadable-packs-part6a3b-plan.md).)

### A Mesen test that failed once in CI

Mesen's `test/cli/nes-capture-mix-drain.test.ts` case "a NES split export's 1500 ms mix settle is the unarmed mix's, so
the render does not drift" failed once in CI (run 48557648483, `mesen-downstream`: the armed and the plain post-settle
mix first differing at sample 314 of 88200) and passed on rerun. It assumes two Mesen cores' sound is bit-identical
despite the NES's random power-on RAM. Work: find the nondeterminism and make the case deterministic, in the Mesen repo,
never by loosening it.

### smsggdj's Save after a reboot cut off its own save

A reboot that cuts off the cart's own FILES SAVE routine leaves a hole in its song directory, so `isBatteryBusy` stays
true and the shell's Save refuses until the cart rewrites its directory. Work: decide and implement how the pack
recovers (for example, treat a hole present at boot as not busy): the fix is in smsggdj's repo (its catalog's
`isBatteryBusy`, with a test in its `test/cli`), released as a new version and indexed.

### smsggdj's fuzz takes an append for a write-back

Its `working-song-fuzz` accepts a host Save of a clean tracked song that appends (`replaced: false`) where it should
replace the song's slot, so a lost tracking (as a dead `isPlaybackDrift` causes) passes it; the deterministic
working-song cases hold drift today. Work: an invariant that such a Save replaces its slot would let the fuzz hold it
too, in smsggdj's repo.

### The pack template has no .gitattributes

`templates/pack/` (and so every `pack new` scaffold) and the approach-c fixture ship `tools/*.sh` with no
`*.sh text eol=lf`, so a scaffolded repo's Windows CI checks them out CRLF and bash fails at their first line, as
Mesen's did before its `44c6883` and as smsggdj's repo avoids with its own file. Work: the template gains Mesen's lines
(and `pack new` copies them), with a test that the scaffold carries them.

### A CLI test waiting on a child needs keepAlive()

A `retroplug-cli test` file that awaits a spawned child (or any wait outside its pumps) without `keepAlive()` ends with
"session did not complete" after about 10 s on a slow host: the CLI's bounded pump gives up on a session that has not
asked to be kept alive. smsggdj's repo met it on Windows, where its render tests wait on the CLI's `render` child, and
its `cli()` helpers now call `keepAlive()` first. Work: sweep RetroPlug's own CLI tests that spawn children, or have
the SDK's harness opt in itself when a case awaits a spawn.

### No test plans every golden NES document on Mesen

Part 6 deleted the part 6 goldens binary, which planned each golden NES document on Mesen in one place. The Mesen
sessions that remain plan a subset, so a document whose plan breaks on Mesen alone is not seen unless one of them
carries it. A test that plans the whole set on Mesen is missing. ([6a-3b's
plan](../docs/downloadable-packs-part6a3b-plan.md).)

### The Windows Reaper wrappers and the cart packs

`run-reaper-render.ps1`, `run-reaper-author.ps1` and `run-reaper-suite.ps1` do not carry `RP_CART_PACKS`, so a cart's
Reaper leg on Windows loads no cart pack (the `sms-sync` and `gg-sync` authors need the pack too now, so those two legs
fail at their author on Windows until the wrapper builds it with `tools/smsggdj-pack.sh`);
`run-reaper-params.ps1` takes it but was never syntax-checked, as the dev box
has no pwsh. ([6a-3b's plan](../docs/downloadable-packs-part6a3b-plan.md).)

### A UI test that depends on case order

`menu-action-cycler.test.ts`'s second case continues the first's state, because the UI harness cannot boot twice in a
file, so a case run alone does not hold. Each case needs to reach its state itself.

### Native built-in node types hold no prefix

Host-io's `rp.host.midi-in/out`, graph-runtime's `rp.host.audio-out` and device-io's `rp.device.midi-in` sit outside
their package ids; they are named in C++ where no check reads them, so `product-registrations.json` alone holds them.
([6a-1's plan](../docs/downloadable-packs-part6a1-plan.md).)

### The authoring loop, and unloading a script pack

A fixed pack takes a restart: there is no reload of a UI half (re-import it, remount its views), no error boundary
around a pack's views, and no unload of a script pack (the `Engine` has `loadScriptPack` and no unload; native code is
never unloaded, by design). ([C1 design](../docs/modular-graph-phase-c1-design.md) sections 5, 8 and 12.)

### A pack declaring a kind of its own

A pack can contribute items to a contribution kind a built-in package declares (a controller app), but a pack that
declares a kind of its own is refused. The plugin product declares no `controllerApps` kind, so a kind-carrying pack is
refused there wholesale; skipping its kinds half would keep the rest. ([M2f's
plan](../docs/downloadable-packs-m2f-plan.md), [F3 design](../docs/modular-graph-phase-f3-design.md) section 11.)

### lsdj-launchpad's app half as a pack

lsdj-launchpad's app half cannot build as a pack: it value-imports `@retroplug/launchpad` for `MAX_PAGE` and
`QUANTISE_VALUES`, which a leaf module would unblock. Behind it, the contract list is both the shell's and a pack's, so
a type only packs need (the launchpad's registry, `packageContributions`, its apps' runtime types, tracker's
`playbackModel`) cannot be listed. ([M2f's plan](../docs/downloadable-packs-m2f-plan.md).)

### A downloaded provider

A device provider is reached only through the generated static table, so a downloaded pack cannot carry one
(`rp_provider.h` says so); it needs a dynamic path, as a script node pack has. ([E2
design](../docs/modular-graph-phase-e2-design.md) section 13.8.)

### A pack's facet is mounted whole

A product that lists a pack mounts every method of its facet (the N8's session half in the plugin, its link half in the
CLI), accepted while no untrusted code reaches a product's channel. Downloadable packs make it a question: an `rpc` list
with a scope per entry, and a facet split into a link and a session registration
([spec/02](02-native-host.md#packages-generated-registration-and-device-mode), [E2
design](../docs/modular-graph-phase-e2-design.md) section 6).

### A bytecode cache, and stripped pack code

A pack's script half is compiled at every launch and a TS half at every import: nothing caches the bytecode. Whether a
downloaded pack's code is compiled stripped is the format's to say: compiled from source it keeps its debug
information, about a quarter more memory than the stripped built-in bundle. ([C1
design](../docs/modular-graph-phase-c1-design.md) section 13, [M2d's plan](../docs/downloadable-packs-m2d-plan.md).)

### Pack ROM copies are never removed

From Installed Packs copies a pack's ROM into the user's roms folder and never deletes one: the folder only grows, and
nothing lists or removes a copy, or prunes those of an uninstalled pack
([spec/05](05-data-persistence.md#the-users-roms-folder)).

### The QuickJS-ng defects the loader works around

Two, to port a fix for or raise upstream ([spec/02](02-native-host.md#packs-a-packages-native-half-loaded-at-run-time)):
QuickJS-ng frees module structs while a pending async module's callback still holds one (bellard/quickjs#280; the
teardown collection in `PackHostRuntime` works around it, a chain held only by a global or a module scope still depends
on free order, and Bellard's module refcounting would remove it), and `js_execute_sync_module` leaves an unreachable
rejected promise when a module body throws synchronously (the loader cancels the report by reason).

### A pack half stuck in a synchronous loop

A pack half stuck in a synchronous loop hangs its host: the load budget bounds a half that never settles, not one that
never yields. The runtimes need `JS_SetInterruptHandler` (a render job's half is ended only by the job's cancel
interrupt). ([spec/02](02-native-host.md#packs-a-packages-native-half-loaded-at-run-time), [M2c's
plan](../docs/downloadable-packs-m2c-plan.md).)

### txiki's runtime free and its uncaught-error stop

`TJS_FreeRuntime` waits up to 2 s for the requests in flight, so N plugin instances with a stalled request block
N x 2 s; a per-runtime cancel list with `uv_cancel` for queued thread-pool requests would shorten it. And txiki's stop
after an uncaught error is queued (`TJS_Stop`), so a completion in the same loop turn that calls `tjs.exit(0)` exits 0
after the error (about 1 run in 20 with a small file read in flight). ([4a's
plan](../docs/downloadable-packs-part4a-plan.md).)

### A refused pack keeps what it registered

A pack refused in TS keeps its protocol node types, its kind items' runtimes and their ids in every Engine; a kinds pack
refused later in `syncPacks` keeps its kind items live; a script half refused after its registration keeps one of the
desktop's 32 MicroQuickJS pack slots. The one a user meets: the control plane still offers a pack's controller app when
its Engine refused the pack (TS hears of it through `refusedPacks`), and the session then finds no app. ([M2d's
plan](../docs/downloadable-packs-m2d-plan.md), [M2e's](../docs/downloadable-packs-m2e-plan.md),
[M2f's](../docs/downloadable-packs-m2f-plan.md).)

### Pack checks still missing

Two packs requiring each other's platforms load in the order given and one is refused, where the table could refuse
them as a cycle, as it does `requires.packs`; native accepts a kinds half with no app half, which the TS loader always
refuses; a kind item is checked by its id alone, so a malformed runtime fails at block time; the protocol checks exist
twice (the generator's and `protocolSpec.ts`'s) and refuse neither an `out` naming itself, an `out` with its own
`out`, nor a role placed as an out decoder; a built-in package's placer key is not held to its project sections, as
a pack's is; and the installer does not hold a pack's `roms` (the index check and the client's parse do).
([M2e's plan](../docs/downloadable-packs-m2e-plan.md), [M2f's](../docs/downloadable-packs-m2f-plan.md),
[M5c's](../docs/downloadable-packs-m5c-plan.md).)

### What a pack may reach

Undecided: whether `@retroplug/testing` belongs in a pack's reach (the app's shared set hands it over beside `react`);
a rule keeping an `app` half from UI modules (one that imports a UI contract loads in the control plane and is refused
in a render); a check that a `PACK_BUNDLED` module holds no top-level mutable state (it is held to its imports only);
and whether `RP_API_LEVEL`'s rule names the script host's definition shape (`__rp_scriptNodes`) and block API, which a
protocol half's bundled `@retroplug/core` (the SDK's source) depends on. ([M2c's
plan](../docs/downloadable-packs-m2c-plan.md), [M2d's](../docs/downloadable-packs-m2d-plan.md),
[M2e's](../docs/downloadable-packs-m2e-plan.md), [M5c's](../docs/downloadable-packs-m5c-plan.md).)

### Pack tests still missing

No test refuses an id before its library opens (an API-level refusal) and then installs over it; a product declaring
three or more kinds has no seed regression test; the protocol span-label case runs only in a `RETROPLUG_PROFILE` build,
which no CI leg builds; and `packs-cart-hint` checks the Suggested Pack row by name, since the UI harness cannot count
rows by text. The device check's `rp.n8.midi-policy` type case (the n8 script pack joined the check's image) is
unproven on hardware until the next rig run; no in-tree pack carries a script half built from a package's own script
pack, so `retroplug_pack`'s `--script-from` path is held by the halves tool's own cases alone. ([M4a's
plan](../docs/downloadable-packs-m4a-plan.md), [M2f's](../docs/downloadable-packs-m2f-plan.md),
[M2e's](../docs/downloadable-packs-m2e-plan.md), [5b's](../docs/downloadable-packs-part5b-plan.md),
[6a-1's](../docs/downloadable-packs-part6a1-plan.md).)

### The device-pack toolchain compiles against upstream's library

The built-in device packs are compiled by `mqjs` against upstream's `mqjs_stdlib` and run over `rp_mqjs_stdlib`,
relying on the relocator's atom matching; a loaded pack's script half is already compiled against RetroPlug's library,
and the toolchain should be too. ([M2d's plan](../docs/downloadable-packs-m2d-plan.md).)

### A render's pack refusals reach no listing

A render job's refusals are console lines, not in the table, so Settings > Packs and `pack list` do not show a pack
refused only in a render. ([M2d's plan](../docs/downloadable-packs-m2d-plan.md).)

### The installer's small defects

`removePack` and `keepPack` answer "not installed" when `state.json` cannot be read, not the read error; a
`loadInstalledNow` that throws after a good install answers refused for an installed pack; `finishLiveLoad`'s
`status.loaded[id]` reads inherited keys (an id such as `constructor`); a latency answer of "inf", or one huge enough,
overflows the frames cast (`LatencyReport.hpp`); and a development pack that overrides an installed one and is refused
natively shows its reason on the installed row too. ([M4a's plan](../docs/downloadable-packs-m4a-plan.md), [M4b's
plan](../docs/downloadable-packs-m4b-plan.md).)

### Windows archives may carry the PDB

On Windows the module's PDB (and in Debug its `.ilk`, `.exp` and `.lib`) likely sit beside the DLL and so go into the
`.rppack`; check, and leave them out ([spec/06](06-build-test.md#the-pack-archive)). ([M4a's
plan](../docs/downloadable-packs-m4a-plan.md).)

### Resolution's gaps

`pack update` does not resolve a new version's `requires`, so an update newly needing a platform installs and is
refused at the next launch; a dependency installed and refused at the version the index offers is skipped, so its
dependant installs and is refused at its live load without saying why; and an unknown ROM dropped together with its
`.sav` raises no offer (a pick pairs the save and offers). An `.sms` or `.gg` whose header names the other
machine is offered under its extension's platform (a rule cannot read the region nibble; the same pack either way). An
installed Mesen 0.1.0 provides nothing in the index's eyes (its index version has no fields) until it updates to 0.1.1,
so `for-rom` can offer Mesen to someone who has 0.1.0 installed but not loaded.
([5a's plan](../docs/downloadable-packs-part5a-plan.md),
[5b's](../docs/downloadable-packs-part5b-plan.md).)

### A download outliving the plugin editor

A download is driven by the editor's loop: closing the plugin editor mid-download stops it, and the download's stall
timer may refuse it at the reopen (a refusal on the state row); one that ends after the editor closed loses its result
notice (the store's state and Available's rows still show the truth). ([4b's
plan](../docs/downloadable-packs-part4b-plan.md), [5b's](../docs/downloadable-packs-part5b-plan.md).)

### A placeholder whose ROM is gone

A placeholder whose ROM file is gone is not offered for relink, and stays a placeholder after its pack arrives, since
adopt refuses the missing file; the relink scan could include placeholders. ([M3's
plan](../docs/downloadable-packs-m3-plan.md).)

### The Missing Packs notice for a load while the editor is open

A control-plane load while the editor is open (a DAW `setState`, `__rp_loadProjectPath`) raises no Missing Packs notice
until the next editor open ([spec/03](03-ts-layer.md#placeholders-and-the-live-load)); a revision watch on the project
channel would cover both. ([M3's plan](../docs/downloadable-packs-m3-plan.md).)

### The pack SDK's gaps

The SDK's `packages.cmake` cannot build a script half (`retroplug.script` runs `build-device-pack.mjs`, which the SDK
does not carry); a TS-only pack is declared from the root, since a package with no `native/` has no CMakeLists to call
`retroplug_pack()` from; a pack's own tests are not typechecked (the `pack:<id>/*` modules have no declarations); the
halves tool ships as three files, not one bundled `.mjs`; the downstream job is Linux x64 only; the embedded SDK's hash
follows the cli set's split, so a dispatcher-only change rewrites a consumer's `.d.ts` stamp; and `nes-bench` and
`reaper:n8-midi-timing` stay here until the SDK carries a profiling CLI and a plugin. ([3a's
plan](../docs/downloadable-packs-part3a-plan.md), [3c's](../docs/downloadable-packs-part3c-plan.md),
[M5c's](../docs/downloadable-packs-m5c-plan.md), [the CLI plan](../docs/downloadable-packs-cli-plan.md).)

### An audio insert per stream

An insert places on the mix alone, so a `valid` split or `perChannel` routing, which read streams, stays dry; an insert
per stream is not built ([spec/04](04-roles-protocol-nodes.md#audio-inserts-a-packs-effect-on-a-systems-mix), [3c's
plan](../docs/downloadable-packs-part3c-plan.md)).

### The scripts that still call python3

`tools/run-cli-ts-tests.sh` (its render-golden cases), `tools/arm-sysroot.sh` and `tools/run-sdl-controller.sh` still
call `python3`, against the no-Python rule. ([4a's plan](../docs/downloadable-packs-part4a-plan.md).)

### The unmerged branches' Mesen and core commits

The branches that edit Mesen (`feature/snes`, `feature/wonderswan`, `feature/mesen-sms`, `feature/web`) port their Mesen
commits into the Mesen repo through `tools/mesen-history-filter.sh` and bump the pointer when they merge, and their
cores take M5a's conversion (no heap ownership across the boundary, results through a sink). ([2b's
plan](../docs/downloadable-packs-part2b-plan.md), [M5a's](../docs/downloadable-packs-m5a-plan.md).)

### The first release that carries packs

The hosts' library-validation entitlement is proven only at the first release that carries it; and whether mGB's
GPL-2.0 ROM, embedded by its author's grant, needs other licence wording is the user's call before that release. ([3c's
plan](../docs/downloadable-packs-part3c-plan.md), [2a's](../docs/downloadable-packs-part2a-plan.md).)

### The Node addon loads no pack

The Node addon (`packages/native/node`) and the Node SDK (`build/cli-sdk`) load no pack, so the addon's sessions see
none. A native load is the launch's (`ensureLaunchPacks` on the addon's own process, before its first Engine); the TS
halves need a `module.register` hook that resolves a pack's halves, whose `pack:<id>/<half>` imports and shared
modules (`react`, `zod`, the contract modules) it points at the shell's own copies, as the txiki hosts' loader does; and
the proof is a PCM parity case: the addon with Mesen and a cart pack it can reach (smsggdj's, built by
`tools/smsggdj-pack.sh`, or a local BlipToaster build, since BlipToaster's pack is not built here)
renders what QuickJS renders with them,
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
- Some test-native case names still say "the kernel" (in `dsp-lsdj-midisync`,
  risa's `test/cli/dsp-risa-sync` in its repo, smsggdj's `test/cli/dsp-sms-sync` and `plugin-controlplane`, in its
  repo) where they mean the protocol nodes; B3b kept every
  test identity it did not have to change.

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
three earlier macOS runs and 10 of 10 local Linux runs; it has since failed the same way once on Windows, in the Mesen
repo's CI (the armed and plain mixes parted at sample 314 again; a rerun matched). The cause is not found. One reading is that NES work RAM powers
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

### CI sees 6 of 10 render cases

CI sees 6 of 10 render-baseline cases (five trackfix ones and mGB as a Super Game Boy); the LSDj cases need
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

Some behavioural render tests (among them the pure tier's `start-truncation` and `render/autodetect`) call
`runRenderJob` on an exact-blocks engine (smsggdj's, `test/cli/sms-render` in its repo,
spawns the CLI's `render` instead), and `audio-render` and `render-guard` drive the audio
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

### Files: streamed copies, rename and move

A storage job holds its file whole in memory and `RP_STORAGE_MAX_FILE` is 256 MiB, so a copy past that (a full-length
video clip) needs a streamed transfer through the storage capability, in pieces with progress. Files has no rename or
move either (a file is copied out and deleted, or added again), and it browses the two N8 cards only. Three gaps sit
on the real card's side, which the menu's file API serves. The emulated card has one of its own: its ops run
synchronously on the control thread, so a copy of a file near the 256 MiB cap stalls that thread for its whole length
(and Files' one-second poll costs a FIFO-mutex take and a folder listing); a streamed copy would also lift that.

- **No cancel.** A job on the cart's link has no cancel, and the menu's file read runs at about 1 KB/s, so a read at
  the 4 MiB device cap still pauses the cart's link for about an hour. A cancel is owed.
- **A running game still refuses read, write, mkdir and delete.** The pack's rule is that the host reaches the card
  through the menu's file API, which a running game has no menu for. A USB listing was measured safe with a game
  running (it answers, and the game keeps running), so `list` is allowed there; the other four are unmeasured and stay
  menu-only until a hardware check shows them safe too.
- **The real card's rates**, measured on an N8 Pro: the menu reads about 1 KB/s (4 KB in 4.0 s) and writes about
  1.9 KB/s (4 KB in 2.2 s). The physical card's transfers are capped at 4 MiB for that, a write refused at submission
  and a read by its listing's size before the open; a streamed copy and a cancel would lift the cap's reason.

([The SD card and DMA design](../docs/n8-sd-card-dma-design.md) sections 4.2, 6 and 7.)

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
