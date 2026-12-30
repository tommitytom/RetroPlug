# Agent guide

This file holds rules and pointers only: how something works goes in the [spec/](spec/README.md) doc that owns the
topic, and a line here links to it. Keep it under 200 lines; a new rule cuts or moves one.

## Start here

- [README.md](README.md): what RetroPlug is, how to build, the project layout.
- [spec/README.md](spec/README.md): the architecture, one doc per concern. The shell is `packages/native/` (C++) and
  `packages/retroplug/` (TS and the UI); every other package is listed in spec/00's
  [Package layout](spec/00-overview.md#package-layout), and how packages work is spec/06's
  [The packages](spec/06-build-test.md#the-packages).
- [docs/lsdj.md](docs/lsdj.md): the LSDj domain reference, and how to test LSDj sync, DAW timing and audio quality
  headlessly.
- What is left to do is [spec/07-remaining-work.md](spec/07-remaining-work.md); the hosts and harnesses (Reaper,
  Renoise, the SDL legs, `retroplug-cli test`; `sdl:smoke` and `test:cli-ts` run in CI, the rest by hand) are
  [spec/14](spec/14-hosts-harnesses.md).

## Workflow rules

- **Don't push to remotes or open PRs without an explicit ask.** The user pushes their own work.
- **Commits carry no `Co-Authored-By` trailer and no attribution of any kind.**
- **When a commit finishes work listed in spec/07, it deletes that item there**: its checklist line and its detail
  entry, never a tick left in place ([spec/07](spec/07-remaining-work.md)).
- **Clone `--recursive`** (`deps/dpf.js` is a nested submodule), and after a fresh checkout also run `pnpm install` in
  `deps/dpf.js/deps/lv_binding_js`, or the UI bundle cannot resolve `react`
  ([the dpf.js seam](spec/06-build-test.md#the-dpfjs-seam)). Don't bump a submodule pointer (in any of these repos)
  without checking: they are managed deliberately.
- **`deps/sameboy` is dirty after a configure, and that is EXPECTED**: the configure applies RetroPlug's tracked
  patches. Never reset / stash / commit it, and never bump its pointer to absorb it; a bump that breaks a patch fails
  the configure, and the fix is regenerating the patch ([Build gotchas](spec/06-build-test.md#build-gotchas)).
- **Mesen is a third party's pack, and so are the carts that ride it (smsggdj, risa)**: RetroPlug's tree, build,
  tests and CI name none of them, and the only tie is their entries in the retroplug-packs index. RetroPlug proves
  its pack contract with its own fixture packs (`build.yml`'s `sdk-fixture` job among them); whether a real pack
  still builds and passes against a new SDK is retroplug-packs' `packs-ci`, whose pins and rules are that repo's
  AGENTS.md. A doc that needs a NES says "a NES pack" ([The pack SDK](spec/06-build-test.md#the-pack-sdk)).
- **A change to a path packs ride (sync, render, kit, the N8, the SDK contract) gets a green `packs-ci` run before it
  merges**: once its commit is pushed and its `build.yml` run is green, `packs-ci` is dispatched in retroplug-packs
  with `retroplug_commit` set to it, and every entry must pass ([The index repo](spec/06-build-test.md#the-index-repo)).
- **`deps/mquickjs` is upstream's, unpatched: a fix is a wrapper in `rp_mqjs_engine.c`**, and a pin bump that fails
  the configure's hash guard means regenerating the wrapper, not loosening the guard
  ([The device build](spec/06-build-test.md#the-device-build)).
- **A UI change to the standalone needs the bare `cmake --build build -j$(nproc)`**: `--target retroplug` does not
  rebuild it ([Build gotchas](spec/06-build-test.md#build-gotchas)).
- **Never `rm -rf build` to fix CMake**: investigate first. Build with `build.sh` / `build.bat`; a single target with
  `cmake --build build --target <t> -j$(nproc)` (always `-j`: the default is single-threaded)
  ([One configure](spec/06-build-test.md#one-configure)).
- **Windows is `/W4 /WX` on our own targets**: fix our code; suppress by NUMBER, and only what we do not own. CI's
  runner is `windows-2025-vs2026` to match the dev box's MSVC 14.51; keep it there (plain `windows-2025` ships 14.44,
  which disagrees about which warnings exist), so a CI-only warning is fixed, not explained away
  ([Build gotchas](spec/06-build-test.md#build-gotchas)).
- **Every package a product list names ships**: a package that may not reach a shipped binary (GPL code among them)
  is no list's; it is a pack of its own repo ([spec/06](spec/06-build-test.md#the-packages)).
- **`retroplug-sdl` is not in releases until the standalone is release-ready** (`release.yml`'s packaging steps are
  allowlists; [spec/13](spec/13-subsystems.md#retroplug-sdl--the-sdl2-standalone)).
- **Never commit derived artifacts**: the embedded bundle and module-table C arrays (`build/native/*_data.c`). The one
  exception is the generated region of `cli/sdk-types.d.ts`, which consumers read as it stands: `pnpm gen:sdk-types`
  writes it and `pnpm typecheck` refuses it stale.
- **A commit that breaks packs bumps `RP_API_LEVEL`** (graph/rp_pack.h): the C ABI, `SystemBase` and the contract
  headers, the TS contract modules ([spec/02](spec/02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)).
- **No heap ownership crosses a pack's boundary**: a virtual a pack implements returns no owning type (a result goes
  to a sink, `system/Sink.hpp`) and takes one only by const reference; `[packs-boundary]` and
  `retroplug-packs-heap-test` hold it ([spec/02](spec/02-native-host.md#packs-a-packages-native-part-loaded-at-run-time)).
- **Config migrations**: every config root is versioned raw JSON and keeps only its latest schema. A breaking change
  bumps the root's version constant and adds one raw, idempotent step to that root's migrations map, beside the constant
  (`PROJECT_MIGRATIONS` in `projectConfig.ts`; `migrate.ts` holds the shared machinery); an additive one needs no step.
  A newer stamp is refused and latched read-only
  ([spec/05-data-persistence.md](spec/05-data-persistence.md#persistence-policy-the-precise-statement)).
- **A `device: true` node keeps to the portable settings types and wraps its desktop hooks in `#ifndef RP_DEVICE`**
  ([spec/02](spec/02-native-host.md#packages-generated-registration-and-device-mode)).
- **A package imports only its declared dependencies and exports no wildcard, and the shell (`packages/retroplug/src`,
  `cli`, `ui`) imports only the contract modules `SHELL_IMPORTS` / `UI_IMPORTS` list and names no platform, ROM
  extension, core, node type or cart id** (`pnpm check:boundaries`, `test/source-literals`; `cmake/packages.cmake`
  holds a package's native targets to the same rule); adding a package follows spec/06's "Adding a package" checklist
  ([The packages](spec/06-build-test.md#the-packages)).
- **A pack names the RetroPlug packages it uses in `retroplug.requires` / `devRequires`, never as `workspace:*`
  dependencies**; an edit to `.pnpmfile.cjs` needs `pnpm install` and the lockfile committed
  ([The packages](spec/06-build-test.md#the-packages)).
- **A harness that can reach an audio, video or serial device runs under the self-tested device guard** (Linux only;
  elsewhere the run is unguarded)
  ([the device guard](spec/14-hosts-harnesses.md#the-device-guard)), and a MIDI harness sets `RP_MIDI_PORT_ALLOW` to
  its fakes' WHOLE port names and fails a listing pass, before anything is probed, if any other port appears
  ([`sdl:controller`](spec/06-build-test.md#pnpm-scripts)).
- **The pack index's signing key is the user's secret**: never echo, log or commit it (the tools print the public half
  only);
  its backup in `/workspaces/.retroplug-index-key/` is never read, printed, copied or moved by an agent
  ([The index client](spec/06-build-test.md#the-index-client)).
- **Hardware tests boot BlipToaster (`bliptoaster.nes`), never `n8-midi.nes`**; the rig scripts take it with `--rom`
  ([the N8 bridge](spec/13-subsystems.md#the-everdrive-n8-bridge)).

## Verification

- **Verify headlessly before claiming done: a "tests pass" claim needs an actual exit-zero.** Which command proves
  which change is
  [spec/06-build-test.md](spec/06-build-test.md#the-headless-verification-loop--which-command-proves-which-change); the
  host and harness checks are [spec/14](spec/14-hosts-harnesses.md).
- **On Windows, run the suites through `test.bat`**, not bare `pnpm test*`
  ([Hosts → test tiers](spec/06-build-test.md#hosts--test-tiers)).
- **A case that cannot run skips with `skip(reason)`, and the skip is counted**: it THROWS, so no `catch` may stand
  between it and the harness, and `packages/retroplug/scripts/skip-baseline.json` pins which files may skip
  ([Skips](spec/06-build-test.md#skips-are-reported-and-ratcheted)). No test reaches a fixture by a path
  literal: a native test imports the defines (`RESOURCES_DIR` and its siblings) from `test-native/_defines.ts`, a new
  one goes in `nativeDefines` (`scripts/lib/nativeBundle.mjs`) and that file, and the pure tier's `__RESOURCES_DIR__`
  is still a define (same section).
- **The test-speed traps**: a slow suite is nearly always one slow file, not the pool; `renderAudio` takes
  milliseconds, not frames; and every system a test builds is removed once its state is read
  (`s.project.systems.removeSystem(id)` for a store-built one)
  ([Skips and the test-speed traps](spec/06-build-test.md#skips-are-reported-and-ratcheted)).
- **A parity failure is a real change to the audio, never noise**; an intentional one re-records the groups it moves
  in the same commit ([the parity baseline](spec/06-build-test.md#the-parity-baseline-test-nativeparity)).
- **The parity, kit and render goldens compare exact bytes on `linux-x64-gnu13` only** (a re-record is refused
  elsewhere; elsewhere a case must agree with itself), **and their fixture-gated cases count only on a run with the
  fixtures present and `RP_FAIL_ON_SKIP=1`**: CI runs the fixture-free ones alone
  ([kit](spec/06-build-test.md#the-kit-baselines-kit-baseline-kit-compile),
  [render](spec/06-build-test.md#the-render-baseline-render-baseline-render-chunks-render-cli)).

## Gotchas

- **lv_binding_js ignores `insertChildBefore` (it always appends)**: wrap a swappable child in a stable per-id
  `StableSlot`, or re-key the parent on the visible set ([Framework gotchas](spec/03-ts-layer.md#framework-gotchas)).
- **The UI face is monospaced by symbol substitution**: switch faces by regenerating the font files, never in
  `lv_conf.h`; and no layout may depend on the face being monospaced
  ([Framework gotchas](spec/03-ts-layer.md#framework-gotchas)).
