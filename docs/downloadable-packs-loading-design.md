# Downloadable packs, part 1: loading a pack at run time

Every package is built in today: a product's package list is turned into generated registries and linked native
tables at build time ([spec/06](../spec/06-build-test.md#the-packages)), and spec/07's
[Downloadable packs](../spec/07-remaining-work.md#downloadable-packs) is the road that is left. This design is the
first part of that road: a pack, carrying native code and TypeScript, loaded into a running RetroPlug from a folder.

## The road, and where this part sits

The goal (decided 2026-11-22): only SameBoy ships in the RetroPlug binary. Mesen moves to a repo of its own, as do the
Mega Drive core and cart code such as BlipToaster's, so an emulator's licence travels with its pack and a developer
adds a project to RetroPlug without a pull request into this repo. The work is six parts, each its own design, plan
and build:

1. **Loading packs at run time** (this design): the pack format, the loader on every host, live registries.
2. **Mesen moves out** to its own repo (`RetroPlug-mesen`), mounted here as a submodule. Built
   ([2a's plan](downloadable-packs-part2a-plan.md), [2b's plan](downloadable-packs-part2b-plan.md)); its tests stay here
   until part 3, and the web build bakes Mesen in from the submodule at its merge.
3. **The pack SDK and template**: what an outside repo builds against, and a GitHub Actions matrix (Linux, macOS signed
   and notarized, Windows) that tests through `retroplug-cli`. Built ([its design](downloadable-packs-part3-design.md);
   3a the SDK and Mesen building on its own, [3a's plan](downloadable-packs-part3a-plan.md); 3b the tests move, its C++
   tier included, [3b's plan](downloadable-packs-part3b-plan.md); 3c the template, the audio insert and signing,
   [3c's plan](downloadable-packs-part3c-plan.md)). The Mesen pack is signed and notarized (its CI run 47930591822).
4. **The index and the installer**: a signed index repo, download, verify and install, `retroplug-cli pack install
   <id>`, the UI's pack browser. Designed ([its design](downloadable-packs-part4-design.md)) in three milestones: 4a
   (the index client, the CLI's `search`, `install <id>` and `update`, and the index repo's tools) is built ([4a's
   plan](downloadable-packs-part4a-plan.md)), 4b (Settings' browser, updates, the opt-in launch check; [4b's
   plan](downloadable-packs-part4b-plan.md)) and 4c (going live; [4c's plan](downloadable-packs-part4c-plan.md)) are
   built: part 4 is built, and part 6 is next.
5. **Resolution**: ROM detection rules in the index, platform dependencies (risa needs `nes`, which Mesen provides),
   a project naming packs that are not installed, and the download offer with the licences shown. Designed ([its
   design](downloadable-packs-part5-design.md)) in three milestones: 5a (the rule grammar in `pack.json`, the index's
   `provides`, `requires` and `romRules`, the resolver, the CLI's `pack for-rom` and set install, and the index repo's
   tools; [5a's plan](downloadable-packs-part5a-plan.md)), 5b (the offers in the UI; [5b's
   plan](downloadable-packs-part5b-plan.md)) and 5c (going live, Mesen 0.1.1 with its
   rules; [5c's plan](downloadable-packs-part5c-plan.md)) are built: part 5 is built.
6. **Cart code moves to its own repos**, BlipToaster first. Designed ([its design](downloadable-packs-part6-design.md));
   6a-1 (node types carry their pack id, the box policy is n8's, the SDK carries core's and dsp's sources, the
   out-of-tree proof) is built ([its plan](downloadable-packs-part6a1-plan.md)), as is 6a-2 (a pack carries ROMs:
   `roms`, From Installed Packs, `pack roms`; [its plan](downloadable-packs-part6a2-plan.md)), 6a-3a (the
   fixture tracker cart `trackfix` and the shell's tests off the carts; [its
   plan](downloadable-packs-part6a3-plan.md)) and 6a-3b (the carts out of every product as in-tree packs, Mesen 0.2.0;
   [its plan](downloadable-packs-part6a3b-plan.md)): 6a is built, and 6b to 6d are too (BlipToaster a private dev pack,
   smsggdj and risa public packs in the index; plans: [6b-1](downloadable-packs-part6b1-plan.md),
   [6c-1](downloadable-packs-part6c1-plan.md), [6c-2](downloadable-packs-part6c2-plan.md),
   [6d-1](downloadable-packs-part6d1-plan.md), [6d-2](downloadable-packs-part6d2-plan.md)): part 6 is built.
   *Built:* trackfix's songs live in work RAM and it has its own play gate; cart-only test files stay beside their
   carts, listed in `cart-tests.json`; the render baseline keeps five CI cases and the kit goldens are keyed `nes-dmc`.

Part 2 is built in two milestones. **Built (2a):** the shipped binaries carry no Mesen, and every host reads `packs/`
beside its binary ([its plan](downloadable-packs-part2a-plan.md)); 2b moves the repo.

## Decisions

| Question | Decision |
|---|---|
| What stays built in | SameBoy and its Game Boy carts (LSDj, mGB), the shared infrastructure (core, dsp, midi, audio, ui) and the hardware integrations (N8, Launchpad). Everything else becomes a pack: Mesen, the Mega Drive core, risa, smsggdj, BlipToaster. So part 1 loads native nodes, the app, consoles, UI and CLI halves and script nodes, and no device provider |
| The N8 and Mesen | The N8 package stays built in with the USB link, the real cart's `rp.n8.nes` node and the hardware tools; none of it uses Mesen's code. The emulated N8 (its FIFO, SD card and link model) is Mesen's and goes with the Mesen pack. Today `buildGraph` places the real cart's node beside the first NES system, and the opt-out (`driveRealCart`) is a field of Mesen's role, so a real cart is driven only alongside an emulated NES; whether part 2 keeps that or loosens it is part 2's to decide |
| Compatibility | An API level: one integer, bumped by hand in any commit that breaks packs (the C ABI, `SystemBase` and the contract headers, the TS contract modules). A pack records the level it was built against and is refused at any other. The TS contract is not frozen; the API level is what lets it move, and a downstream CI job (part 3) runs the first-party packs' tests against each RetroPlug change |
| When a pack takes effect | Installing takes effect at once, live; updating and removing take effect at the next launch (native code is never unloaded) |
| A project naming a missing pack | It opens; the missing parts become placeholders that keep their data and save it back unchanged, and come alive when the pack arrives |
| How a pack's code joins the host | One package format, two deliveries: the generated registries become the seed of live registries a pack adds to, the same package can still be built in, and a pack's TypeScript links against the host's own contract modules |
| CLI verbs | `retroplug-cli pack install`, `pack list`, `pack remove` (and later `pack update`, `pack search`, `pack for-rom`): one reserved noun, since packs add top-level commands of their own |

Rejected: regenerating the registries and re-bundling inside the app on install (it puts a bundler in the plugin, the
CLI and the web build, and a reload restarts the control plane), and running each pack in a JS context of its own
behind a message protocol (every contribution kind would need one, and the C1 design already put a pack's UI half in
the app's realm; it can be layered on later for untrusted packs).

## 1. The pack on disk

**Where packs live.** In a per-user data directory, so the plugin, the standalone and the CLI share one set. Packs are
installed data, not configuration, and the bytecode compiled from their bundles is a cache that can always be rebuilt,
so each goes where its platform keeps that kind of file (not in the config directory, `HostRpcService::configDir`,
which keeps the user's settings, the Development packs list among them):

| | Packs and `state.json` | Bytecode cache |
|---|---|---|
| Linux | `$XDG_DATA_HOME/retroplug/packs` (`~/.local/share/retroplug/packs`) | `$XDG_CACHE_HOME/retroplug/packs` (`~/.cache/retroplug/packs`) |
| macOS | `~/Library/Application Support/RetroPlug/packs` | `~/Library/Caches/RetroPlug/packs` |
| Windows | `%LOCALAPPDATA%\RetroPlug\packs` | `%LOCALAPPDATA%\RetroPlug\cache\packs` |

Windows takes the local profile, not the roaming `%APPDATA%`: a domain network copies the roaming profile between
machines at each logon, and a pack's native libraries are large and machine-specific.

```
packs/
  state.json              the installed packs, each one's active version, pending updates and removals
  mesen/
    1.2.0/                one folder per version
      pack.json
      native/linux-x64/rp-mesen.so      (a library per platform the archive carries)
      js/app.js  consoles.js  ui.js  cli.js  protocol.js  script.js
      assets/             embeds and other data files
      LICENSE
```

**Versioned folders make an update at restart work.** An update unpacks beside the loaded version and is recorded as
pending in `state.json`; the next launch switches to it. Each process holds a lock file in the version folder it
loaded, and a folder is deleted only once no lock is held. `state.json` is written atomically (a temporary file and a
rename), so a plugin and a standalone installing at the same moment cannot corrupt it.

**The manifest, `pack.json`:**

```json
{
  "id": "mesen", "name": "Mesen", "version": "1.2.0", "apiLevel": 3,
  "license": "GPL-3.0-only", "source": "https://github.com/.../RetroPlug-mesen",
  "requires": { "packs": [], "platforms": [] },
  "provides": { "platforms": ["nes", "sms", "gg", "gba"], "nodeTypes": ["rp.mesen.nes", "..."], "roles": ["mesen"] },
  "halves": { "native": "rp-mesen", "app": "js/app.js", "consoles": "js/consoles.js",
              "ui": "js/ui.js", "cli": "js/cli.js" }
}
```

A cart pack with QuickJS script nodes (a hypothetical `acme`) adds the `protocol` half and member, and a `placer`:

```json
{
  "id": "acme", "version": "1.0.0", "apiLevel": 3,
  "provides": { "nodeTypes": ["rp.acme.sync"], "roles": ["acme-sync"] },
  "halves": { "app": "js/app.js", "protocol": "js/protocol.js", "placer": "js/placer.js" },
  "protocol": { "nodes": [ { "type": "rp.acme.sync", "...": "the node's wiring" } ], "roles": { "acme-sync": "rp.acme.sync" } }
}
```

A pack contributing items to a contribution kind a built-in package declares (a controller app) adds the `kinds` half and
member:

```json
{
  "halves": { "app": "js/app.js", "kinds": "js/kinds.js" },
  "kinds": { "controllerApps": [ { "id": "acme-app", "syncOverride": { "...": "the kind's data keys" } } ] }
}
```

- `kinds` is the data of the pack's kind items, by kind, each entry an `id` and the data keys the kind declares; the control
  half is in the app half under the kind's name, and the runtime is the `kinds` half. The two members go together (one
  without the other is refused), and a pack declaring a kind of its own is refused.

- `protocol` is the wiring of a pack's QuickJS script nodes (each node's `type` and its `midiIn`, `writes`, `launches`,
  `serialOut`, `midiOut`, `capture` and `out`, no `label`: the script host numbers span labels at load) and the role kinds
  placed as them (`buildGraph` places a role's node from that role table); it goes with the `protocol` half. A `placer`
  half (an ES module default-exporting a `GraphPlacer`) places nodes for its project section's model, the unwired ones. A placer places a model only when the app half contributes a project service under its key that
  publishes a non-null model, and the key must be one of the app half's project sections.
- `apiLevel` must equal RetroPlug's, or the pack is refused with a message saying which side is out of date.
- `provides` is what part 5 resolves against, so the loader holds the pack to it: a pack that registers a platform, a
  node type or a role it does not declare is refused.
- `requires.platforms` is how a cart pack says "an NES" without naming Mesen; `requires.packs` names packs by id.
  Part 1 loads packs in dependency order and refuses one whose requirements no loaded pack (or built-in package)
  meets.
- A node type, role kind, kit format id or CLI command already registered is refused; naming conventions are the
  index's review (part 4).

**Development packs.** `retroplug-cli --pack <dir>`, a `RETROPLUG_PACK_PATH` environment variable and a "Development
packs" list in Settings each load a pack straight from a build folder (a version folder's layout). A development pack
overrides an installed one with the same id, and Settings > Packs says so.

**Pack archives.** A `.rppack` is a zip of one version folder, made by the SDK's packaging step (part 3). Unpacking
uses a small vendored zip reader (miniz, MIT): Mesen carries a copy today, which leaves with it.
**Built (M4a, [its plan](downloadable-packs-m4a-plan.md)):** the archive (`PackArchive`, checked whole before a byte is
written), the installer (`PackInstall`, the one `state.lock` hold, a pending version for a loaded pack, the remove at
the next launch) and the writers of `state.json` they add are in; `retroplug_pack()` writes the archives
(`retroplug-<package>-pack-archive`), and
[spec/02](../spec/02-native-host.md#packs-a-packages-native-half-loaded-at-run-time) describes them.

## 2. The native half

**The entry.** A pack's library exports one C function:

```c
const rp_package* const* rp_pack_entry(uint32_t* api_level, size_t* count);
```

It returns the same `rp_package` list a built-in package's generated table holds today
([Packages.hpp](../packages/graph-runtime/native/src/graph/Packages.hpp)). The loader reads `api_level` first and
uses nothing else from a pack at any other level.

**One load per process, never unloaded.** A process-wide table opens each pack's library once, and every engine in the
process uses it: every plugin instance, render jobs, the standalone. An engine created after a pack loaded registers
the built-in packages (`rp_register_packages`, in their load-bearing order) and then the loaded packs, in dependency
order. A pack loaded live is added to the existing engines through the path `Engine::loadScriptPack` takes (the
control thread that plans), so its node types exist from the next graph change.

**The boundary is C and C++.** Nodes cross through the C ABI (`rp_node.h`), but a console pack's systems are C++
objects: the engine, the snapshot registry and the debug and audio RPC services call a `SystemBase` through its
virtual functions. Wrapping `SystemBase` in C would be a large refactor, so the C++ boundary is accepted and pinned:

- **The SDK fixes the toolchain per platform**, the release ones: gcc 13 with libstdc++ on Linux at the glibc 2.35
  floor, Apple clang with libc++ on macOS, MSVC 14.5x with the static C runtime (`/MT`) on Windows, so each module has a heap of its own. `SystemBase` and the
  contract headers are covered by the API level.
- **Crossing rules.** No RTTI cast across the boundary (there is none today; a test keeps it so). No heap ownership crosses (decided
  2026-11-25, [the M5a plan](downloadable-packs-m5a-plan.md)): a container crosses only by const reference or view, read
  during the call; a result is handed to a sink the caller made (`system/Sink.hpp`); the build request is views. The one
  object that crosses is a core, deleted through its virtual destructor, whose deleting form is the pack's. No
  exception crosses the C entry.
- **A pack links its own static copies** of what it compiles against (node-sdk, system, n8-wire, reflect-cpp) and
  imports no symbol from RetroPlug: everything reaches the host through `rp_host` interfaces and vtables. Its symbols
  are hidden but for the entry, so two packs' copies, or a pack's and the plugin's, cannot clash.

**Platforms:** `linux-x64`, `linux-arm64`, `macos-universal`, `windows-x64`; the loader takes `native/<platform>/`. A
pack with a native half and no library for this platform is refused, naming the platform.

**The Pico does not change**: a package's `device: true` native target still compiles into the firmware at build time.

## 3. The TypeScript halves

**What a pack ships.** The SDK's build makes each half one ES module bundle (`app.js`, `consoles.js`, `protocol.js`,
`ui.js`, `cli.js`, `script.js`), leaving every `@retroplug/*` import and the host modules (`react`,
`react/jsx-runtime`, `lvgljs`, `lvgljs-ui`, `retroplug-cli`) external, so a pack never carries its own copy of the
contract. Bundles are JavaScript source, not bytecode: source runs on txiki's QuickJS, the web's QuickJS and Node alike. This holds for the `script` half too: its ES5 source is
compiled to MicroQuickJS bytecode at load, never shipped as bytecode.
The host compiles a bundle to bytecode at load and keeps it in the bytecode cache (section 1), keyed by the pack, its
version and the QuickJS version.

**How the imports resolve.** Each runtime serves the contract modules by their specifiers:

- **QuickJS** (the desktop, the CLI, the web): a module-loader hook answers each `@retroplug/*` specifier with the
  host's own module, as the CLI serves the bare `retroplug-cli` import to test files today. The host's bundles
  therefore publish those modules' namespaces in a table instead of only inlining them.
- **Node**: a `module.register` loader hook does the same.
- **The exposed set** is exactly what the boundary check already calls contracts (`SHELL_IMPORTS`, `UI_IMPORTS` and
  the host modules of [host-modules.json](../packages/retroplug/host-modules.json)). A pack importing anything else is
  refused by the SDK's build and again at load. That list is the contract the API level guards.

**Where each half loads.** `app`, `consoles` and `placer` into the control plane, the render worker and the CLI; `ui` into the UI's realm (the same
txiki runtime, as the [C1 design](modular-graph-phase-c1-design.md) section 8 set out); `cli` into the CLI; `script`
is a device script pack (MicroQuickJS), shipped as ES5 source and compiled at load
([docs/downloadable-packs-m2d-plan.md](downloadable-packs-m2d-plan.md)), and registered in every Engine; a pack's
QuickJS script nodes are its protocol nodes: the `protocol` half is global code, not a module, that every Engine loads at
`syncPacks` as `rp.<id>.protocol` (`ScriptHost::loadAppPack`, [the M2e plan](downloadable-packs-m2e-plan.md)), and its
wiring (pack.json's `protocol` member) commits into the live protocol registries in the control plane, the render worker
and the CLI, with the placer half. The `kinds` half is global code too, but it runs in the built-in script contexts, not a
pack's own: every Engine built on the embedded bundle loads each loaded pack's kinds chunk after the built-in bundle, from
construction ([the M2f plan](downloadable-packs-m2f-plan.md)), so every host loads its launch packs before it builds an Engine,
and a pack installed live gets its kind items at the next launch; its data and control half commit in the control plane, the
render worker and the CLI with the app half.

**Live registries.** A small `Registry` replaces each generated constant consumers read today: the ROM providers, the
roles, the tracker integrations, the kit formats, the config and project sections, the project services, the embeds,
the consoles, the placers, the menus, the views and the CLI tools (`romProviders.ts`, `trackerRegistry.ts`,
`configSections.ts`, `kitFormats.ts`, `embeds.ts`, `projectStore.ts`, `projectConfig.ts`, the userConfig modules, the
UI's generated menus and views, the CLI dispatcher). The generated modules seed it with the built-in entries;
`add(pack, items)` appends in dependency order after the built-ins, which keeps today's ROM-provider order (a cart pack
after the platform it needs); and a registry notifies on change, so the menus and views re-render when a pack arrives.

**One set of checks.** The generator's checks ([packages.mjs](../packages/retroplug/scripts/lib/packages.mjs)) move
into one module that both the build-time generator and the run-time loader call: a role kind, node type, kit format id,
embed id or marker role declared twice, a role naming a node no package wires, an embed's two halves unpaired, the
capture rules. The same mistake fails the same way at build time and at load.

**All or nothing.** A pack registers into a staging copy of every registry, and the copy is committed only once every
half and the native library have loaded and passed. A refused pack registers nothing and shows its reason in
Settings > Packs.

**Script-node span labels.** The built-in script nodes keep 16 to N. A loaded pack's script nodes take the next free
labels at load, fixed for the life of the process.

## 4. Missing packs, and managing packs

**Placeholders.** A project can name what no loaded pack provides: a node type, a role kind, a platform, an embed (the
pack is missing, refused for its API level, or waiting on an update).

- **The graph document.** A node whose type is not registered becomes a `rp.core.missing` node holding the original
  type and its settings untouched. The engine plans it as nothing (no ports, no work); its edges stay in the document
  and are left out of the plan. **Deferred to user-built graphs:** no saved file names a node type (the graph is derived
  from systems, roles and section models at every publish), so M3 built nothing here; a role whose node the Engine
  cannot place is left out of the document and kept in the config as a missing role.
- **The project config.** A system whose platform or roles nothing provides keeps its raw config exactly as read: its
  roles, its ROM path, its settings. The UI shows it as a card, "Needs the Mesen pack" (or "Mesen 1.2 needs updating
  for this RetroPlug"), with no core built. **Built (M3, [its plan](downloadable-packs-m3-plan.md)).**
- **Saving** writes every such raw part back byte for byte. Today's stores assume every role kind is registered, so this
  is a raw passthrough beside the parsed config, new work. **Built (M3):** a placeholder is a system in the systems
  store holding its JSON and zip entries, and each saved system names the package that provided what it uses
  (`provenance`).
- **When the pack arrives** (installed live, or a development pack added), the project re-resolves: the placeholder
  systems are built from their kept config as a project load builds them, and the placeholder nodes become real nodes
  at the next graph change. **Built (M3):** the live-load hook is `loadPackNow`, which `pack install` calls (M4a) and
  Settings > Packs does (M4b); a development pack folder loads through it now, from the CLI SDK, the plugin's bridge
  and the test hosts.
- **A project-level notice** lists the missing packs; part 5 hangs the download offer on it.

**Settings > Packs** lists every pack, installed and development: its version, licence and source link, and its status
(loaded; refused, with the reason; update or removal pending a restart). From there a pack is removed (at the next
launch), a development folder is added, and a `.rppack` is installed ("Install from file...").

**Install from a file is part 1's**, not part 4's: offline studios need it, it is how this repo's CI installs a pack,
and part 4's downloader becomes fetch, verify, install. `retroplug-cli pack install <file.rppack>` and Settings unpack
into `packs/<id>/<version>/` and load the pack live. **Built (M4a):** the CLI's `pack install`. **Built (M4b,
[plan](downloadable-packs-m4b-plan.md)):** Settings' half: Install from File... calls `installPack`, a development
folder added there calls `loadPackNow`, and Remove at Next Launch and Keep call `removePack` and `keepPack`.

**The CLI.** `pack install <file>`, `pack list`, `pack remove <id>`, `--pack <dir>`; a pack's CLI tools appear as
top-level commands, and one that collides with a built-in command is refused. **Built (M4a):** `pack install`,
`pack list [--json]`, `pack remove` and the leading `--pack <dir>` pairs
([spec/09](../spec/09-cli-debugging.md#the-pack-command-and---pack)). **Built (M4b,
[plan](downloadable-packs-m4b-plan.md)):** Settings > Packs, and its Development packs list (config.json's
`packs.development`), which an app host's launch passes to `ensureAppLaunchPacks` as `ensureLaunchPacks`'s `devDirs`;
the CLI loads none of it.

## 5. Tests

**The proof is real packages.** Part 1 builds Mesen and BlipToaster from this tree as packs and loads them at run time.
Between them they carry every half part 1 promises: Mesen native, app, consoles and ui; BlipToaster app, ui,
script and cli, and `requires.platforms: ["nes"]`. A test product (the desktop list without `mesen` and
`bliptoaster` in part 1; since part 2a the desktop list carries no mesen; the shared `n8` stays built in) loads both from `build/packs/`, and Mesen's and BlipToaster's existing
cases run against it and must pass unchanged: the parity baselines, the kits, the renders, the emulated N8,
BlipToaster's views and ROM patcher. A pack loaded at run time behaves byte for byte as a built-in package does. The
shipped desktop product does not change in part 1; part 2 drops Mesen from it.

**A fixture pack** in the tree, built in deliberately broken variants: the wrong API level, a duplicate role kind or
node type, a registration its `provides` does not declare, no library for this platform, a CLI command colliding with a
built-in, a half that throws while loading. Each is refused with its message and leaves nothing registered.

**Placeholders.** A project naming a missing pack saves back byte for byte; installing the pack live turns the
placeholder into a running system with its ROM and roles intact; a refused pack's systems show the "needs updating"
card. The proof is `test-native/packless/missing-packs.test.ts`, on a host that links neither Mesen nor BlipToaster: a
project with a BlipToaster NES system, a Game Boy system and a system on a pack refused for its API level opens with
the Game Boy running and the others placeholders, saves back to identical bytes, and comes alive as Mesen and
BlipToaster load live; the pure, UI and plugin tiers cover the rest.

**Each host.** The plugin: its instances in one process share one load, and a pack installed live reaches every one of
them (built, M5d, [its plan](downloadable-packs-m5d-plan.md): the follower registry, `[pack-followers]` in
`retroplug-classid-test`, and `retroplug-plugin-packs`, the VST3 that gets Mesen and BlipToaster as packs). The
standalone, DPF and SDL. The CLI: `pack install`, `list`, `remove`, `--pack`, a pack's tools as commands (built). The
Node addon loads the same packs, its PCM matching QuickJS's as today: it is not in part 1 (an entry in spec/07). The web
is unchanged: a build-time distribution, with no loader built.

**Concurrency and sanitizers.** Two processes installing into one `packs/` folder at once leave a valid `state.json`;
a live load while audio runs is clean under TSAN and ASAN. Built (M5d): installs stage under `.install/` and make the
id's folder inside the `state.lock` hold, and `tools/run-sanitizer.sh` runs `packless/live-load-audio` and the
followers under both sanitizers.

**Where each proof stands.** Mesen's and BlipToaster's are built (M5b, [its plan](downloadable-packs-m5b-plan.md), and M5c,
[its plan](downloadable-packs-m5c-plan.md)): the test product is `packs-desktop` (the desktop list without `mesen` and
`bliptoaster` in part 1; since part 2a, without `bliptoaster`), and both test tiers have a pack mode (`pnpm test:native:packs`, `pnpm test:ui:packs`) that loads both
packs and runs the whole tier against them. The CLI's is built ([its plan](downloadable-packs-cli-plan.md)):
`pnpm test:cli-ts:packs` runs the CLI suite on `retroplug-cli-packs`, a session child loads the launch packs, and the
smsggdj render golden holds on the Mesen pack. M5d's are built ([its plan](downloadable-packs-m5d-plan.md)): the
follower registry (`[pack-followers]`, two real contexts), the forked concurrent installs (`PackInstall.test.cpp`),
`packless/live-load-audio` under both sanitizers, and `pnpm reaper:two-instances-pack` (by hand).

## 6. Not in part 1

Device providers (N8 and Launchpad stay built in). The index, downloads and signing (part 4); ROM and project
resolution and the download offer (part 5); the SDK template, the CI matrix and notarization (part 3); moving source to
other repos (parts 2 and 6). Unloading native code, wasm packs and isolating packs from each other are not planned.
