# Downloadable packs part 6a-3: the fixture tracker cart, the shell's tests off the carts, the carts out, Mesen 0.2.0. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**This milestone is split in two.** **6a-3a** (written here in full) builds the fixture tracker cart `trackfix` and
rewrites every shell-subject test that rides BlipToaster, smsggdj or risa onto LSDj, mGB or `trackfix`, while the carts
are still linked, so each commit is green on the tree as it is. **6a-3b** (an outline with its task list, at the end)
takes the carts out of every product list, builds them as in-tree packs that the cart-subject tests load, deletes
`retroplug-part6-goldens-test`, and releases Mesen 0.2.0 at API level 5 with its goldens re-recorded on Mesen alone, its
index entry merged and the live workflow on 0.2.0. 6a-3b gets a plan of its own, written once 6a-3a is built.

**Goal (6a-3a):** no shell-subject test in any tier imports a cart package, boots a cart ROM or names a cart role; the
shell's tracker features (song catalog, working song in and out of the battery, recents, song requests, asset lists with
action-cycler rows, ROM patching, render with a song, a host-synced render) each keep a fixture-free vehicle in CI; the
render baseline's fixture-free CI cases stay at five; and a data file names every test that still rides a cart, held by
a test, so 6b-6d delete a cart's tests by reading one list.

**Architecture:**
- **The fixture console learns one ROM flag.** Flags bit 1 (`tracker`) turns on three behaviours in
  `ConsoleFixture.cpp`, and nothing else changes for a ROM without it: the core writes none of the battery, a boot
  window (RAM byte 9 reads 0 for the first 9600 frames, then the core clears bytes 10 to 15 and sets byte 9 to 1, as a
  cart's `song_new` and its "boot finished" latch), and button 0 is a play toggle (a press starts RAM byte 15's note,
  the next press stops it). So a working song written into RAM by `writeRam` is what a press plays, deterministically,
  with no MIDI.
- **`trackfix` is a TS-only pack beside `consolefix-cart`** (`packages/native/test/packs/console-fixture/tracker/`),
  requiring the `fixture` platform: a marker role and ROM provider, a tracker integration (a song catalog with the
  working song in work RAM, as smsggdj's is, a patch asset list with action-cycler rows, render hooks, a battery
  listing), an assets role that folds overrides into the ROM, a sync role whose protocol node `rp.trackfix.sync` plays a
  beat metronome into the core while the host transport runs, and ui and views halves (the Songs and Patches menus, a
  debug overlay and its action). Its ROMs are generated at build time by `make-rom.mjs --tracker`; nothing binary is
  committed.
- **One file names the tests that ride a cart:** `packages/retroplug/scripts/cart-tests.json`, per cart and tier, plus a
  `pending` section of shell files not yet rewritten. A pure-tier guard (`test/source-literals/cart-tests.test.ts`)
  scans every test tree and fails on a file that rides a cart and is not listed, or a listed file that does not exist.
  Each rewrite task empties its files out of `pending`; 6a-3a ends with `pending` empty.
- **Cart-subject tests stay where they are** (no file moves, so slugs, timings and skip-baseline keys hold), listed
  under their cart. 6a-3b loads the carts as in-tree packs for exactly those files; 6b-6d delete a cart's list entry and
  files.

**Tech Stack:** C++ (the fixture console), TypeScript (txiki, the pure tier, test-native, test-ui), Node 22+ (the ROM
and sav generators, the guard's scanner), CMake, Bash (`tools/run-cli-ts-tests.sh`).

---

## Where this sits

[The part 6 design](downloadable-packs-part6-design.md) sections 4 and 5 and their share of section 9's 6a gate. 6a-1
([plan](downloadable-packs-part6a1-plan.md)) and 6a-2 ([plan](downloadable-packs-part6a2-plan.md)) are built; tip
`7c82145ad`. Every file:line here was read at `7c82145ad` on 2026-12-09. The survey is `.superpowers/part6/survey.md`
(its section 4 is the starting point of the inventory below, which supersedes its counts).

**The user's decisions (2026-12-09):** shell-subject tests that ride a cart are rewritten on LSDj, mGB or a new fixture
tracker cart beside `consolefix-cart`, built from RetroPlug's own fixtures with nothing binary committed, so no coverage
is lost and render-baseline's fixture-free CI cases stay at five; cart-subject tests stay with their package and leave
with it in 6b-6d, running meanwhile against the in-tree pack; `retroplug-part6-goldens-test` is deleted with its
`BuildGraphGoldens` Mesen rows; the carts become in-tree packs and no product links them; Mesen re-releases once
(0.2.0) at the end. Pushes, the Mesen release and merging the index PR once its check is green are pre-approved.

**What is already true:** `RP_API_LEVEL` is 5 (`packages/node-sdk/native/src/graph/rp_pack.h:35`, commit `e34d1dcfc`);
the halves tool builds risa and smsggdj as packs (`test/script/build-pack-halves.test.ts:259-326`) but neither has a
`pack.json`; `packages/mesen` is at `04d5c00` ("Mesen 0.1.1", level 4 SDK pin `ad015c894`); `pack-index-live.yml` is red
against level 5 builds (spec/07, "The live index proof waits on Mesen 0.2.0").

## Why split

6a-3 is about 45 commits' worth of work over three repos with one public release in the middle. The two halves have
different risks and different proofs: 6a-3a is RetroPlug-only test work that is green at every commit with the carts
still linked, and leaves the tree in a state worth pushing on its own (the inventory held as data, no shell test on a
cart); 6a-3b is the irreversible part (the products change, the SDK's CLI loses the carts, Mesen's goldens move, a
release goes out), and it needs 6a-3a's inventory to route the cart tests. Writing 6a-3b in full now would plan against
file contents 6a-3a is about to rewrite.

## The inventory

Grepped at `7c82145ad` for `bliptoaster|smsggdj|risa|sms-sync|smsSync|evermidi` (case-insensitive) over every tier, plus
the cart packages' imports, the Catch2 sources, the CLI legs, the Reaper legs and the Mesen repo's tests. Classes:
**cart** (its subject is the cart's own code: codec, catalog, roles, ROM patcher, detector, sync node, CLI tool, render
hooks; or a shell flow whose proof is a real cart's own behaviour, such as smsggdj's boot timing or its multi-block
FILES SAVE; stays, listed, leaves with the cart), **shell** (a shell feature that uses a cart as its vehicle; rewritten
here on the named vehicle, or written anew beside a cart file that keeps the cart's half), **split** (cart cases and
shell cases in one file; separated here), **mention** (a comment, a test name, or a string that needs no cart
registered; no change, or a one-word edit).

### Pure tier (`packages/retroplug/test`, 71 files: 12 cart, 2 split, 36 shell including 4 helpers, 21 mention)

| File | Class | Vehicle / note |
|---|---|---|
| `bliptoaster/rolesForRom` | cart (bliptoaster) | the shell's half of BlipToaster detection |
| `menu/bliptoaster` | cart (bliptoaster) | its instance submenu |
| `systems/bliptoaster-assets` | cart (bliptoaster, risa) | its assets role (it imports `@retroplug/risa/rom`) |
| `menu/risa` | cart (risa) | its instance submenu |
| `systems/risa-assets` | cart (risa) | its assets role |
| `risa/detect` | cart (risa) | its header fingerprint and provider |
| `dsp/sms-sync` | cart (smsggdj) | its port encodings and provider |
| `tracker/smsggdj-catalog` | cart (smsggdj, risa) | its catalog and version gate (it imports risa's catalog too) |
| `tracker/working-song-fuzz` | cart (smsggdj) | stays whole: its model is smsggdj's own (FILES SAVE / LOAD across blocks, `rss_free_old`, the flag cleared last); its one edit is the `cartFixtures` import (Task 6). The trackfix fuzz is a new file, `tracker/working-song-fuzz-trackfix` (Task 8) |
| `tracker/working-song-save` | cart (smsggdj) | stays whole: many cases are smsggdj's catalog and codec (`ensureSongDirectory` :69, the old SMDJ format :79, echoes :89/:713/:732/:802, a directory hole :171, OPTIONS :191, FILES CLEAR :444, backup relocation :789/:947, groove drift :916/:1019, CONT-only :959); its one edit is the import. The shell cases are written anew in `tracker/working-song-save-trackfix` (Task 7) |
| `hosts/battery-listing` | split | the risa listing case to `hosts/battery-listing-risa` (cart, risa); the rest on trackfix and LSDj, the refusal line derived from the registered listings (it moves again in 6a-3b) |
| `midi/parameterMap` | split | the per-chip BlipToaster cases to `midi/parameterMap-bliptoaster` (cart); the rest on mGB and a test-local role |
| `script/build-pack-halves` | cart (risa, smsggdj) | a shared cart file: its two cart cases are deleted in 6a-3b B1, when the pack targets build them, and it leaves the lists then |
| `consoles/cases.ts` | shell (helper) | plain `smsRom()` / `ggRom()` headers and `nesRom()` |
| `_featureRoles.ts` | shell (helper) | drops `RISA_SYNC_ROLE`, `SMS_SYNC_ROLE` in Task 10, where the cart files that used them register their role themselves |
| `menu/recorded-cases.ts` | shell (helper) | its six cart cases (`risa` :300, `smsggdj` :301, `bliptoaster` :303, `risa-songs` :388, `bliptoaster-pinned` :408, `nes-two-bliptoaster` :428) become `trackfix`, `trackfix-songs`, `trackfix-pinned`, `two-trackfix`; re-recorded |
| `systems/fixtures.ts` | shell (helper) | the cart builders move to `systems/cartFixtures.ts` (cart helper, listed under all three) |
| `controller/sync-latency` | shell | drops the two cart kinds; adds `trackfix-sync` |
| `graph/build-graph-role-goldens` (+ `golden/build-graph-roles.json`) | shell | cart sync roles leave the cases; re-recorded |
| `graph/build-graph` | shell | drops the cart protocol modules |
| `graph/protocol-nodes` | shell | drops the cart protocol modules |
| `graph/placed-roles` | shell | trackfix |
| `kit/kit-formats` | shell | LSDj's format and a test-local one |
| `kit/kit` | shell | the NES DMC compile from `test/kit/nesDmcKit.ts` (shared modules only) |
| `menu/asset-file-actions` | shell | trackfix Patches |
| `menu/leaves` | shell | `smsRom()` / `ggRom()` |
| `menu/pack-roms` | shell | `gbRomBattery()` and trackfix |
| `menu/recent-rows` | shell | trackfix |
| `menu/rom-patch` | shell | trackfix Patches |
| `menu/song-import` | shell | trackfix and LSDj's committed savs |
| `project/recent-tracker` | shell | trackfix |
| `project/song-request` | shell | trackfix |
| `render/render-classify` | shell | trackfix |
| `render/risa-autodetect` | cart (risa) | stays whole (its probe is risa's sequencer flag); the render loop's own case is written anew on trackfix's probe as `render/autodetect` (Task 6) |
| `render/rom-read` | shell | trackfix |
| `render/ui-seam` | shell | trackfix (its song outside the battery) |
| `script/bundle-no-zod` | shell | drops the two cart node files |
| `system-settings/registry` | shell | trackfix and `nesRom()` |
| `systems/role-derive` | shell | a test-local role with a ROM-derived config |
| `systems/store-graph` | shell | trackfix, and a second test-local integration for the two-marker cases |
| `systems/store-role-union` | shell | `trackfix-sync` |
| `tracker/assetCatalog` | shell | LSDj and trackfix |
| `tracker/live-sav` | shell | trackfix |
| `tracker/playback-absent` | shell | trackfix (it has no `playback`) |
| `tracker/romName` | shell | LSDj and trackfix |
| `tracker/saveWorking` | shell | LSDj and trackfix |
| `tracker/songCatalog` | shell | trackfix |
| `tracker/workingSongDirty` | shell | LSDj and trackfix |
| `graph/extension` | shell (one word) | its marker string `"risa"` becomes `"trackfix"` |
| `cli/cli` | shell, in 6a-3b | the tool list loses `risa-rom` and `bliptoaster-rom` when the carts leave `dev` |
| `script/shared-modules` | shell, in 6a-3b | its BlipToaster assertion becomes "no package outside the list" |
| `config/bindings`, `input/app-actions`, `input/gamepad`, `input/keymap` | mention | `"risa.debug-overlay"` as action-id data |
| `file-selection/route`, `menu/lsdj-assets`, `menu/lsdj-songs`, `menu/n8-sd-ops`, `menu/prompt-casing`, `menu/recorded-trees`, `midi/role-parameters`, `recent/list`, `systems/battery`, `systems/store-mutate`, `system-settings/rom-providers` | mention | comments or test names |
| `packs/match-rom`, `packs/pack-settings` | mention | `"RISA V"` and `"BlipToaster"` as grammar and label data |
| `project/migrate-role-rename` | mention | raw-JSON role kinds; 6a-3b checks it passes with no cart registered |
| `source-literals/no-cart-literals`, its fixture `literals-ui/.../useRisaRuntime.ts` | mention | the literals guard's own data |

Package-local tests travel with their packages unchanged: `packages/risa/ts/test` (16 files), `packages/smsggdj/ts/test`
(4), `packages/bliptoaster/ts/test` (3).

### Native tier (`packages/retroplug/test-native`, 52 files: 35 cart, 9 shell, 8 mention)

- **cart, bliptoaster (2):** `bliptoaster-rom`, `bliptoaster-rom-cli` (the second listed under risa too: it imports
  `@retroplug/risa/rom`).
- **cart, smsggdj (14):** `app-song-recents-sms` (stays whole: its proof is the shipped v0.45 boot; the trackfix twin is
  the new `app-song-recents-trackfix`), `sms-boot-timeline`, `sms-layout`, `sms-live-song-load`, `sms-render`,
  `sms-repaint`, `sms-sram`, `sms-working-song-dirty`, `sms-working-song-save`, `dsp-sms-sync`, `dsp-sms-sync-drift`,
  `parity/sync-sms`, and the helpers `smsSyncSong.ts`, `author-sms-rplg.ts` (the Reaper leg's author).
- **cart, risa (19):** `risa-220-layout`, `risa-230-layout`, `risa-kit`, `risa-load`, `risa-render`, `risa-render-hff`,
  `risa-render-region`, `risa-rom`, `risa-rom-cli`, `risa-runtime`, `risa-songs`, `dsp-risa-sync`,
  `dsp-risa-sync-grid`, `dsp-risa-sync-locate`, `parity/risa`, `parity/blocks-tiny-risa`, and the helpers
  `risa-render-lib.ts`, `risaSyncSong.ts`, `author-risa-rplg.ts`.
- **shell (9):** `render-baseline`, `render-cases.ts`, `render-chunks`, `render-cli` (trackfix; the risa rows split to
  a new cart file `risa-render-baseline`); `kit-baseline`, `kit-compile` (the NES DMC compile, golden keys renamed);
  `app-song-recents-trackfix` (new, beside the smsggdj file); `project-role-union` (`trackfix-sync`);
  `tracker-working-dirty` (split: its risa case to `risa-working-dirty`, cart; the LSDj case stays); `parity/scenes.ts`
  (the smsggdj and risa scenes move to `parity/cartScenes.ts`, a cart helper).
- **mention (8):** `author-nes-rplg.ts` and `nes-bench` (Mesen and n8 subjects on the ROM file, by hand; `nes-bench`
  spells `/roms/bliptoaster.nes`, so it is in `mentions`), `kit-dither`,
  `_packsPrelude.ts`, `parity/blocks-tiny.ts`, `parity/render-shapes`, `parity/split.ts`, `parity/rig.ts`.

### UI tier (`packages/retroplug/test-ui`, 9 files: 5 cart, 3 shell, 1 mention)

- **cart:** `bliptoaster-settings` (bliptoaster), `risa-overlay` (risa); `recent-smsggdj` and `working-song-smsggdj`
  (smsggdj: they stay whole as the real-ROM flows; their trackfix twins are new files, `recent-trackfix` and
  `working-song-trackfix`); `packs-settings` (bliptoaster: its pack-mode case, `:50`, needs the BlipToaster pack, which
  6a-3b routes and then rewrites).
- **shell:** `menu-action-cycler`, `menu-action-cycler-mouse` (trackfix Patches); `overlay-actions` (LSDj and trackfix
  overlays). New: `recent-trackfix`, `working-song-trackfix` (the FM toggle's twin is the construct-time `layout` field,
  a reset plus a carry, `systemsStore.ts:1398-1404`).
- **mention:** `_packsPrelude.ts`.

### CLI tier (`tools/run-cli-ts-tests.sh`, `tools/fixtures/ts-harness-*`)

| Leg (lines) | Class | Vehicle |
|---|---|---|
| 6d, the render tool on `smsggdj_v0_45.sms` with `render-smsggdj.sav` (396-519) | shell | trackfix, its battery written by `tracker/tools/make-sav.mjs`; `tools/fixtures/render-smsggdj.sav` is deleted; the Ctrl-C case (486-516) moves to `packages/mgb/rom/mGB.gb`, since a fixture render of 600 s may finish before the signal; in Task 13, with the golden key it reads |
| section 8, `rom.sms` rendered with no pack, `tsfix-render`, `tsfix-throws` (909-935) | shell | trackfix with `--sav` and `--song-index 0` (a blank trackfix renders silence), consolefix and trackfix on every invocation's `RETROPLUG_PACK_PATH` beside the tsfix pack `packpath` adds |
| section 8, `proto_render_leg smsggdj` (969-975) | shell | trackfix, as above (the leg that compares real audio) |
| section 9, `ts-harness-console/tests/console.test.ts` (983-985) | split | its Mesen half (`nes`/`sms`, core `mesen`, `nes-n8-midi`) on a loadable iNES image (the 16-byte header and 16 KiB of PRG, as `nesRomBattery()`) and a plain SMS file; its cart-role half to `ts-harness-console/tests/cart-roles.test.ts` (cart, bliptoaster and smsggdj) |
| section 9, `bliptoaster-rom info` (987-990) | cart (bliptoaster) | stays |
| pack mode, `--help` lists `bliptoaster-rom` once installed (991-997) | shell | deleted: `tsfix-hello` (864-885, 1041) holds the same rule |
| pack mode, the install loop `mesen bliptoaster consolefix` (43-53) | shell | gains `trackfix` in 6a-3a (Task 14, its archive built by the script); loses `bliptoaster` for the cart legs' own path in 6a-3b |

### C++ (Catch2)

| Source | Class | What happens |
|---|---|---|
| `engine-graph/BuildGraphGoldens.test.cpp` Mesen rows (`RP_TEST_MESEN_ROWS`), `retroplug-part6-goldens-test` (`tests.cmake:230-247`), `GraphDocs.hpp:63-65` ROM paths | cart (Mesen rows over cart ROMs) | deleted in 6a-3b |
| `engine-graph/ProtocolNodes.test.cpp:837-838` ("drives risa and smsggdj host sync", structure `risa-and-sms`) | cart | deleted here with its structure; the shell half (a per-role node fed by the transport) is held by the `lsdj-modes` and `controller/*` cases |
| `ProtocolNodes.test.cpp:1038, 1162, 1208-1216` (structures naming `risa-sync`) | shell | follow the re-recorded role goldens; the state case's recorded `matches` constant (`:1068`) moves (NES 4 sends no risa bytes) and is re-derived, the stress and order cases (`:1162`, `:1214`) record nothing |
| `engine-graph/ScriptNodes.test.cpp:2553-2567, 2845-2856` (the eight embedded types) | shell, in 6a-3b | six types when the bundle loses the cart nodes |
| `packs/PackScript.test.cpp:197-215` (BlipToaster carries no script half) | shell | on `trackfix` |
| `packs/PackInstall.test.cpp:543` (installs `bliptoaster-0.1.0.rppack`) | shell | on `trackfix-1.0.0.rppack` |
| `tests.cmake:339-341` (`retroplug-packs-test` depends on the BlipToaster pack) | shell | depends on `retroplug-trackfix-pack` |

### Reaper legs (by hand, spec/14)

`reaper:sms-sync`, `reaper:gg-sync` (smsggdj), `reaper:risa-sync` (risa), `reaper:params-vrc7` and `reaper:win-params`
(bliptoaster) are cart legs: they stay, and in 6a-3b their scripts put the cart pack on `RETROPLUG_PACK_PATH`.
`reaper:n8-midi-timing` is Mesen's and n8's (NES MIDI through `nes-n8-midi`) on the `bliptoaster.nes` file; it stays,
and 6b records its ROM's move in spec/07.

### Mesen repo (`packages/mesen`, 6a-3b)

`test/parity` groups `blocks-sms`, `blocks-gg` and `determinism`'s smsggdj case boot smsggdj ROMs, whose `sms-sync` role
places `rp.smsggdj.sync` through the SDK's CLI today (silent while the transport is stopped; whether its absence moves
the bytes is settled by running them). The NES groups boot BlipToaster ROMs, whose roles place no node. `test/cli/
construct-edit.test.ts:117` names `sms-sync`. README:45-47 and AGENTS.md's last paragraph describe the coupling.

---

## Decisions this plan makes

- **Split 6a-3a / 6a-3b** as above.
- **The fixture tracker cart is a pack, `trackfix`**, at `packages/native/test/packs/console-fixture/tracker/`, version
  `1.0.0`, id `trackfix`, `requires.platforms ["fixture"]`, roles `trackfix` (marker), `trackfix-assets`,
  `trackfix-sync`, node type `rp.trackfix.sync`, `romRules [{ extensions [".rpfix"], find { text "TRAKFIX", within [8,
  16] } }]`, `provides.nodeTypes ["rp.trackfix.sync"]` (the halves tool holds a pack's protocol types to that list,
  `tools/build-pack-halves.mjs:245-249`), `roms`: `roms/trackfix.rpfix` ("Tracker fixture", title `TRAKFIX1`) and
  `roms/trackfix-2.rpfix` ("Tracker fixture 2", title `TRAKFIX2`), both with flags `0x03` (battery and tracker), licence
  `roms/LICENSE` (the console fixture's `LICENSE`). It is the design's "small fixture tracker cart": not a workspace
  package, in no product, staged only under `build/packs/trackfix/1.0.0` (target `retroplug-trackfix-pack`), and
  archived unconditionally (`_retroplug_pack_archive`, target `retroplug-trackfix-pack-archive`,
  `build/packs/trackfix-1.0.0.rppack`): the CLI pack mode and `PackInstall` install it. `consolefix-cart` has no archive
  (`console-fixture/CMakeLists.txt:41-53`), so this is the console's own pattern (`:22`), not the cart's.
- **Its working song lives in work RAM, as smsggdj's does.** That model reaches the most shell code no other
  fixture-free cart reaches: `workingSongOutsideBattery`, the boot latch the song request and the owed Recent row wait
  on, the close prompt's song item, the reset carry and the project archive's `RPWS` image. LSDj keeps the in-battery
  model (its pure savs are committed; its real-core cases stay fixture-gated, as today).
- **The fixture console's tracker flag (flags bit 1)**, in `ConsoleFixture.cpp` only for ROMs that set it:
  - RAM byte 9 is the boot latch: 0 from construction until the block in which the core's frame count
    (`framesRun_`, advanced by every block's frames) reaches `kTrackerBootFrames = 9600`; at the end of that block the
    core zeroes RAM bytes 10 to 15 (a blank working song) and sets byte 9 to 1. The only per-frame loop runs while the
    gate is open (`ConsoleFixture.cpp:102-123`), so the flip is a block-end check. The engine runs whole blocks whatever
    a render pulls (`render-chunks.test.ts:1-9`), so a render sees the same flip at every pull size.
  - **A tracker ROM's state is `RPFXST02`, 68 bytes**: today's 64 and the frame count, LE32 at 64 (saturating, with
    explicit casts for `/W4 /WX`). Every other ROM keeps `RPFXST01` and 64 bytes exactly as today
    (`test/ConsoleFixture.test.cpp:275-276`, README :87 unchanged). A tracker ROM loading an `RPFXST01` state takes the
    count as 9600 when RAM 9 is 1, else 0.
  - Button 0 is a play toggle, as a tracker's Start is: a press (down) while the gate is closed and `ram_[15] & 0x7f` is
    non-zero opens the gate on that note itself (`note_`, `played_`, `gate_`, phase 0, `retune()`, `mirror()`), not
    through `noteOn`; a press while the gate is open closes it; a release does nothing.
  - **A tracker ROM's battery is the cart's alone**: the core writes none of it (no note-on count, from the toggle or
    from MIDI), as a real tracker's Play writes no save. So playing never moves the SRAM image the close prompt and the
    loose `.sav` auto-save hash, and a played blank cart stays blank. MIDI note-on and note-off otherwise act as today.
  - Nothing reads RAM bytes 10 to 14; they are the cart's (edited flag, 4-character name).
  - A ROM without the flag behaves byte for byte as today (state format, battery count, button 0's retrigger): every
    existing consolefix golden and case holds unchanged.
- **trackfix's formats** (`tracker/ts/format.ts`, no imports, the one codec the cart, its tools and the tests share):
  - **RAM** (the fixture's 16 bytes): 9 booted, 10 edited (1 = unsaved changes), 11-14 name (4 printable ASCII, space
    padded), 15 note (0 = no song).
  - **Battery** (32 bytes): 0-2 reserved (a tracker ROM's core writes none of the battery, so they stay as seeded; never
    read by the cart), 3-4 the magic `TF`, 5-24 four slots of 5 bytes (name 4, note 1; a slot is empty when its note is
    0), 25 the tracked slot (0xFF none), 26-31 zero. **Blank** is bytes 3 to 31 all zero (a fresh cart, whatever bytes 0
    to 2 hold); `isValidSav` is true for a 32-byte battery that is blank or carries the magic, false for any other
    length or content.
  - **The working-song image** (`WorkingSongImage`, `packages/tracker/ts/songCatalog.ts:34-49`): `block` is the one note
    byte, `name` the 4 name bytes padded with spaces to 8, `echo` 8 zero bytes, `edited` RAM 10; no `settings`, no
    `playing`. `encodeWorkingSong` writes name and echo at 8 bytes each (`workingSongBlob.ts:23-24,39-41`), so an image
    of any other length would not round-trip byte for byte through a project archive.
  - A **song file** (`.tfsong`, the Songs menu's Export/Replace/Add): `TFSG` then the 5 slot bytes, 9 bytes.
  - A **patch** (`.tfpatch`, the Patches asset): `TFPA` then a 4-character name, 8 bytes.
- **The catalog** implements every `SongCatalog` member the rewritten tests call, the outside-battery set included:
  `list`, `isValidSav`, `importSongs`, `workingName` (the RAM name once booted and the note is non-zero, else null),
  `load`, `delete`, `reorder`, `workingSongReady` (RAM 9), `workingSongOutsideBattery: true`, `workingSongDirty`
  (booted, a song, edited), `readWorkingSong`, `workingSongImageDirty`, `commitWorkingSong` (into the tracked slot, else
  the first free), `trackSlot`, `slotOfCleanSong`, `fingerprintOf`, `workingSongSavedWrites` (clear RAM 10),
  `saveWorkingToSlot`, `slotImage(sav, index)` (the image a slot loads as: what `loadSongLive` expects while the write
  lands, `src/tracker/liveSav.ts:127`), and `directorySignal(sav)` (a number over bytes 3 to 25, which changes whenever
  a slot or the tracked slot does: the watcher's re-check, `src/systemsStore.ts:1067-1109`). `isBatteryBusy` and
  `isPlaybackDrift` are absent by design: trackfix writes a slot in one write and playback rewrites nothing. The
  integration's `liveLoad(rom, sav, index, ram)` writes the slot's name and note into RAM 11 to 15 and clears 10, and
  its `restoreWorkingSong(rom, song, ram)` writes the image's name, note and edited flag into RAM 10 to 15 (the reset,
  reload and layout-rebuild carry: `SystemsStore.carryWorkingSong` refuses a cart without it,
  `src/systemsStore.ts:1239-1249`); both return null before the latch. `romName` is the title trimmed and lowercased
  (`trakfix1`); `isVersionSupported` is true; `batteryListing` describes the four slots; no `playback` member (so
  `playback-absent`'s case is trackfix's own shape).
- **The render hooks:** `listSongs`, `songNameLength: 4`, `loadSong` (wait for the latch, then `writeRam` the slot),
  `pressPlay` (button 0 down for `PLAY_HOLD_MS`, then up, as LSDj's Start: the toggle starts the song and it plays until
  the next press), `playingProbe` (RAM 1, the gate: playing while it reads 1; the mock tier's `render/autodetect` clears
  it at a chosen chunk to end the song). `seedSong` is absent: the song goes in live, as smsggdj's does.
- **The sync role**: `trackfix-sync` (config `{ note: 60 }`, 0 to 127), attached by the provider to every trackfix ROM;
  its node `rp.trackfix.sync` (a protocol half importing `@retroplug/core` only, `defineNode` with the clock, writes
  `["bytes"]`) sends `0x90 note 0x7f`
  on each quarter note while the transport plays and `0x80 note 0` an eighth later; nothing while stopped. So a
  host-synced render is a metronome the transport drives, which `rp.consolefix.midi` does not provide (it passes MIDI
  in, not the clock).
- **The assets:** one kind, `patch` (`title "Patches"`, `noun "patch"`, `patterns ["*.tfpatch"]`, `ext ".tfpatch"`,
  `addable true`, `maxSlots 4`), two base slots for every tracker ROM (`[0] SQR`, `[1] PLS`). `trackfix-assets` keeps
  `overrides` (the shared `readAssetOverrides` shape); `applyRoleConfig` returns the ROM with byte 7 set to the number
  of effective patches (the console never reads byte 7, so the effective ROM boots as the base does and Patch ROM in
  Place writes a ROM that differs by one byte).
- **The ui and views halves:** `TrackerUi { id: "trackfix", song, asset }` with `.tfsong` and `.tfpatch` file actions,
  modelled on smsggdj's and BlipToaster's `ui/index.ts`; an action `trackfix.debug-overlay` bound to backtick by default
  and a view `trackfix-overlay` showing `TRACKFIX <name>`, modelled on risa's debug overlay, so `overlay-actions` keeps
  two packages' actions on one key.
- **`packages/native/package.json` gains `@retroplug/tracker`, `@retroplug/ui` and `@retroplug/ui-react` as
  devDependencies**, so the fixture's TS resolves them as `consolefix` resolves `@retroplug/core` (`packages/native/
  node_modules/@retroplug`); `pnpm install` and `pnpm-lock.yaml` are committed with it.
- **The inventory is data, held by a test.** `packages/retroplug/scripts/cart-tests.json` (its shape below). A file
  **rides a cart** when, with comments stripped, it imports a specifier beginning `@retroplug/bliptoaster`,
  `@retroplug/smsggdj` or `@retroplug/risa`; imports a cart helper (a path in some `carts.<id>.helpers`); holds a string
  literal containing `bliptoaster` and ending `.nes`, containing `smsggdj_v0_45`, containing `/roms/risa`, equal to
  `risa.nes`, or naming `__RISA_SRC__`; or holds a string literal equal to a cart role kind or node type (`bliptoaster`,
  `bliptoaster-assets`, `sms-sync`, `risa`, `risa-assets`, `risa-sync`, `rp.risa.sync`, `rp.smsggdj.sync`). The guard
  fails on a riding file in no list (a cart's lists, `pending` or `mentions`), a cart file not listed under every cart
  its direct reasons name (a cart import or literal; a helper import names no cart, since `cartFixtures.ts` serves all
  three), a listed file that does not exist, a file in two of a cart's lists, `pending` and `mentions`, and a `mentions`
  file with an import reason. `mentions` holds the files allowed to spell a cart id as data
  (`project/migrate-role-rename`, `source-literals/no-cart-literals` and its fixture, `test-native/nes-bench`), each
  with no import of a cart. Every entry is a repo-relative path (a test or a helper alike; 6a-3b's runners turn a test's
  path into its slug), and the shape is `{ "carts": { "<id>": { "ts", "native", "ui", "cli", "helpers" } }, "pending": {
  "ts", "native", "ui", "cli", "helpers" }, "mentions": [] }`, each a list of paths. A cart file is listed under every
  cart its scan reasons name (`tracker/smsggdj-catalog` under smsggdj and risa), so 6a-3b's routing loads every pack it
  needs and 6b-6d delete it with the first cart that leaves.
- **Cart-subject tests do not move**, except where a shell file holds cart cases (the splits above), which get a new
  cart file beside it. **A shell flow whose existing file proves a real cart's behaviour keeps that file whole as a cart
  test, and its trackfix version is a new file**: `tracker/working-song-fuzz` and `tracker/working-song-save` (pure),
  `app-song-recents-sms` (native), `recent-smsggdj` and `working-song-smsggdj` (UI) stay, listed under smsggdj, and
  gain `-trackfix` twins. So smsggdj's multi-block FILES SAVE and its shipped-ROM boot timing stay held in RetroPlug
  until 6c moves them to its repo.
- **The kit goldens' `risa/*` cases ride `test/kit/nesDmcKit.ts`**, a test-only compile of the NES DMC bank from shared
  modules only (dsp's `kitJobs`, `chain`, `pack` and tracker's `nes/kitBank`, `nes/kitSpec`, `nes/constants`, the same
  composition `packages/risa/ts/kitFormat.ts:30-58` makes), so the dsp DMC pass keeps its byte baseline after risa
  leaves. The golden keys become `nes-dmc/*` with their records unchanged (proven by a key-renaming comparison).
- **Render-baseline**: four trackfix cases replace the four smsggdj ones (`trackfix/index-0/mix` 4000 ms,
  `trackfix/name-ping/mix-48000` 3000 ms at 48 kHz, `trackfix/index-1/channels` 3000 ms split by channels,
  `trackfix/sync/transport-120bpm` 4000 ms with `trackfix-sync`); with `sameboy/mgb-sgb/no-start/mix` that is five
  fixture-free cases, as CI runs today. The four risa cases and render-chunks' risa case move verbatim (records and
  target) to `test-native/risa-render-baseline.test.ts` with `golden/risa-render-baseline.json`. The LSDj cases' records
  do not move.
- **The rewritten tests keep their assertions' intent, not their numbers.** A case's expected value is re-derived for
  trackfix (a 4-character name, four slots). No case is dropped: one with no trackfix form stays in its cart file.
- **No pack is staged beside a development binary for the carts** (6a-3b): a dev standalone has no cart until the user
  adds `build/packs/<id>/<version>` as a development pack, as a released build has none until the index lists them.
  `tools/sync-cli-to-bliptoaster.sh` copies the in-tree BlipToaster pack to its consumer.

## Global rules

Every implementer reads `.superpowers/part6/implementer-rules.md` first (Task 0 adds the 6a-3 lines). Each task is one
commit, made by the implementer, staging files by name, with the message the task gives and no attribution. Comments
and docs wrap at 120 columns, use no em dash, and never say "step N" or "Task N". No Python. No binary is committed.

**The shared rewrite rules** (every task that rewrites a test applies them):
- A rewritten file imports no `@retroplug/{bliptoaster,smsggdj,risa}` module, no cart helper, and boots no cart ROM;
  afterwards its path leaves `pending` in `cart-tests.json` in the same commit, and a new cart file a split creates
  joins its cart's list there.
- The pure tier reaches trackfix through `test/_trackfix.ts` (Task 3), never by building a registry by hand in the file.
- The native tier reaches it through the runner's fixture route (Task 5): the file's slug in `CONSOLE_FIXTURE_FILES`
  with `["consolefix", "trackfix"]`; the UI tier through `PACK_TESTS` / `MUST_LOAD`.
- No test file is renamed: a twin is a new file, and a cart file keeps its slug, so its skip-baseline and timing keys
  hold. A new file that skips gets its skip-baseline entry by `--update-skip-baseline` on a full run, the diff read.
- No task leaves a file it does not rewrite unable to bundle or failing: a task that moves a shared helper repoints
  every importer in the same commit, pending files included, and its verify set runs them.
- Every system a test builds is removed once its state is read; a case keeps its header comment's "what it proves",
  restated for the vehicle.

## File map

| Area | Files |
|---|---|
| inventory | `packages/retroplug/scripts/cart-tests.json` (new), `test/source-literals/cart-tests.test.ts` (new), `test/source-literals/cart-scan.mjs` (new) |
| fixture console | `packages/native/test/packs/console-fixture/{ConsoleFixture.hpp,ConsoleFixture.cpp,README.md,cart/tools/make-rom.mjs,test/ConsoleFixture.test.cpp}` |
| trackfix | `console-fixture/tracker/{package.json,pack.json,ts/format.ts,ts/catalog.ts,ts/assets.ts,ts/integration.ts,ts/roles.ts,ts/app.ts,ts/syncNode.ts,ts/protocol.ts,ts/ui/index.ts,ts/ui/overlay.tsx,ts/ui/views.ts,tools/make-sav.mjs}`, `console-fixture/CMakeLists.txt`, `packages/native/package.json`, `pnpm-lock.yaml` |
| harness | `packages/retroplug/test/_trackfix.ts` (new), `test/fixtures-console/trackfix*.test.ts` (new), `scripts/run-native-tests.mjs`, `scripts/run-ui-tests.mjs`, `tools/run-cli-ts-tests.sh`, root `package.json` scripts |
| rewrites | the shell files in the inventory; new twins `test/tracker/{working-song-save,working-song-fuzz}-trackfix.test.ts`, `test/render/autodetect.test.ts`, `test-native/app-song-recents-trackfix.test.ts`, `test-ui/{recent,working-song}-trackfix.test.ts`; new cart files from the splits (`hosts/battery-listing-risa`, `midi/parameterMap-bliptoaster`, `test-native/{risa-working-dirty,risa-render-baseline}`, `tools/fixtures/ts-harness-console/tests/cart-roles.test.ts`) |
| C++ | `packages/native/test/engine-graph/ProtocolNodes.test.cpp`, `packages/native/test/packs/{PackScript,PackInstall}.test.cpp`, `packages/native/cmake/tests.cmake` |
| docs | spec/02 (the fixture console's tracker flag), spec/06 (the render baseline's cases, the kit golden keys, `cart-tests.json`), spec/07, spec/14 (the CLI legs), the part 6 design's status and section 4 |

---

# 6a-3a: the fixture tracker cart and the shell's tests

### Task 0: the plan and the rules (controller)

- [ ] **Commit this plan:** `git add docs/downloadable-packs-part6a3-plan.md && git commit -m "docs: part 6a-3's plan"`.
- [ ] Append to `.superpowers/part6/implementer-rules.md` (gitignored):

```markdown
## 6a-3 additions

- A test that rides a cart is listed in packages/retroplug/scripts/cart-tests.json; a rewrite removes its file from
  `pending` in the same commit, and `pnpm test source-literals/cart-tests` must pass after every task.
- Re-record a golden only with the variable the task names, on this machine (linux-x64-gnu13, gcc 13): RP_GOLDEN_UPDATE
  (role goldens), RP_MENU_MATRIX_UPDATE=<case>[,<case>], RP_KIT_GOLDEN_UPDATE, RP_RENDER_GOLDEN_UPDATE.
  Then run again without it. Read the diff; a record the task does not predict to move is reported, not committed.
- The fixture-gated runs use RETROPLUG_RESOURCES_DIR=/workspaces/resources (LSDj and risa fixtures are there).
- `pnpm install` is allowed in the task that adds devDependencies; commit pnpm-lock.yaml with it.
```

### Task 1: the inventory as data, held by a test

**Files:** create `packages/retroplug/scripts/cart-tests.json`, `packages/retroplug/test/source-literals/cart-scan.mjs`,
`packages/retroplug/test/source-literals/cart-tests.test.ts`.

- [ ] **The data.** Write `cart-tests.json` from "The inventory" above, every entry a repo-relative path:
  - `carts.<id>.ts|native|ui`: the cart files of each tier, a file under every cart its direct reasons name
    (`tracker/smsggdj-catalog` and `systems/bliptoaster-assets` under risa too, `bliptoaster-rom-cli` under risa too,
    `script/build-pack-halves` under risa and smsggdj); the five whole-kept smsggdj files (`tracker/working-song-fuzz`,
    `tracker/working-song-save`, `app-song-recents-sms`, `recent-smsggdj`, `working-song-smsggdj`) and
    `test-ui/packs-settings` (bliptoaster) included.
  - `carts.<id>.cli`: none yet (`cart-roles.test.ts` joins in Task 14).
  - `carts.<id>.helpers`: `test-native/smsSyncSong.ts`, `author-sms-rplg.ts` (smsggdj); `risaSyncSong.ts`,
    `risa-render-lib.ts`, `author-risa-rplg.ts` (risa).
  - `pending.ts|native|ui|cli`: every shell and split test file of the inventory (the 36 pure shell less the 4 helpers,
    the 2 pure splits, the 9 native shell less `render-cases.ts` and `parity/scenes.ts`, the 3 UI shell files,
    `tools/fixtures/ts-harness-console/tests/console.test.ts`).
  - `pending.helpers`: `test/systems/fixtures.ts`, `test/_featureRoles.ts`, `test/consoles/cases.ts`,
    `test/menu/recorded-cases.ts`, `test-native/render-cases.ts`, `test-native/parity/scenes.ts`.
  - `mentions`: `test/project/migrate-role-rename.test.ts`, `test/source-literals/no-cart-literals.test.ts`, its
    fixture `useRisaRuntime.ts`, `test-native/nes-bench.test.ts`.
  Then run the scanner and reconcile: a riding file it names that the inventory missed is classified and added (and
  reported); a listed file it does not name is a mention-class file and is removed. The test must pass at this commit.
  A file that still rides at Task 18 is a cart file by then (`build-pack-halves`, `packs-settings`); `cli/cli` and
  `script/shared-modules` do not ride by these rules (they spell `"risa-rom"` and a path) and are 6a-3b's.
- [ ] **The scanner** `cart-scan.mjs` (Node, no dependencies beyond `node:fs`/`node:path`): walks
  `packages/retroplug/{test,test-native,test-ui}` and `tools/fixtures/ts-harness-*/tests` for `.ts`/`.tsx`, strips
  comments (block and line, outside strings: a small state machine over `'`, `"` and `` ` ``, enough for this tree), and
  prints JSON `{ riding: { "<path>": ["<reason>", ...] } }` by the four rules in "Decisions" (a cart helper import is
  any relative import resolving to a path in some `carts.<id>.helpers`; a `pending.helpers` file is no cart helper, so
  importing `systems/fixtures.ts` makes no file ride). Its header says what it holds and why it is a scan, not a
  compiler pass (the trees are not judged by the boundary check, `check-boundaries.mjs:9`).
- [ ] **The test** `cart-tests.test.ts`, shaped as `no-cart-literals.test.ts:115-145` (it spawns `tjs.env.RP_NODE`):
  1. every riding file is listed somewhere, and the failure names the file and its reasons;
  2. every listed path exists;
  3. no path is in two of `pending`, `mentions` and the carts' lists (a cart file or helper may sit under several
     carts);
  4. a cart file is under every cart its direct reasons name;
  5. a `mentions` file has no import reason.
- [ ] **Verify** (exit 0): `pnpm test source-literals/cart-tests`; then add a scratch `test/tmp-ride.test.ts` importing
  `@retroplug/risa` and see the case fail naming it; delete it.
- [ ] **Commit:** `test: the tests that ride a cart, listed in cart-tests.json and held by a scan`

### Task 2: the fixture console's tracker flag (C++)

**Files:** `packages/native/test/packs/console-fixture/{ConsoleFixture.hpp,ConsoleFixture.cpp,README.md,
cart/tools/make-rom.mjs,test/ConsoleFixture.test.cpp}`.

- [ ] **Read** `ConsoleFixture.cpp:33-43` (construction, `battery_` from `rom[6] & 1`), `:169-185` (`applyPresses`),
  `:293-302` (`mirror`), `:329-370` (the state), the README's "The ROM" and "RAM" tables, and the existing cases in
  `test/ConsoleFixture.test.cpp`.
- [ ] **Write the failing cases** in `ConsoleFixture.test.cpp` (tag `[consolefix][tracker]`):
  - a tracker ROM (flags `0x03`) reads RAM 9 = 0 until the block whose end reaches frame 9600 and 1 from that block's
    end, in blocks of 64 (1 after block 150), of 1000 (1 after block 10) and of one block of 12000 (1 after it);
  - at the flip RAM 10 to 15 read 0 even when a test wrote them before it (`writeRam` into the window is erased, as a
    cart's boot erases it);
  - after the flip, RAM 15 = 64 written, button 0 down then up: the gate opens at note 64 (RAM 0 = 64, RAM 1 = 1), the
    output is non-silent and stays so after the release; a second press closes the gate;
  - after the flip with RAM 15 = 0, button 0 sounds nothing (as today with no note played);
  - a tracker ROM's battery is untouched by the toggle and by MIDI note-ons (all 32 bytes as seeded);
  - a tracker ROM's savestate is `RPFXST02`, 68 bytes, and restores RAM 9 to 15 and the frame count (no second flip
    after load); an `RPFXST01` state (64 bytes, written by hand in the test) loads on a tracker ROM, booted;
  - a ROM with flags `0x01` behaves as today: its state is `RPFXST01` and 64 bytes (the existing case at `:275-276`
    holds unedited), RAM 9 stays 0 forever, button 0 with RAM 15 set sounds nothing, a MIDI note-on counts in the
    battery, and after it button 0 retriggers while held and its release closes the gate.
- [ ] **Implement:** `tracker_` from `rom[6] & 2`; `kTrackerBootFrames = 9600` and a `std::uint64_t framesRun_`; at the
  end of `finishBlock` (`ConsoleFixture.cpp:100`) add `info.frames`, and when `tracker_ && !booted_` and the count has
  reached the constant, zero `ram_[10..15]`, set `ram_[9] = 1`, `booted_ = true`. In `applyPresses`, for a tracker ROM
  button 0 is the toggle of "Decisions" (down with the gate open: close it; down with it closed and `ram_[15] & 0x7f`
  non-zero: set `note_`, `played_`, `gate_`, phase 0, `retune()`, `mirror()`, writing no SRAM; up: nothing); for any
  other ROM the branch is today's. `noteOn`'s battery count (`:244-250`) is skipped for a tracker ROM. The state: a
  tracker ROM writes `RPFXST02`, 68 bytes, the frame count LE32 at 64 (saturating, explicit `static_cast`s), and reads
  02 (68) or 01 (64, the count 9600 when RAM 9 is 1, else 0); every other ROM writes and reads `RPFXST01` / 64 as today.
  `booted_` follows RAM 9 on load. `mirror()` never writes bytes 9 to 15.
- [ ] **make-rom.mjs:** a `--tracker` flag that sets bit 1; the usage line and header name both flags.
- [ ] **README:** the ROM table's flags row (bit 0 battery, bit 1 tracker), a "Tracker ROMs" paragraph (the latch, the
  blank song, the press), the RAM table's bytes 9 to 15 (the cart's for a tracker ROM, else unused), the state layout.
- [ ] **Verify** (exit 0): `cmake --build build --target retroplug-consolefix-test retroplug-consolefix-pack
  -j$(nproc)`, `build/bin/retroplug-consolefix-test`, `pnpm test:native` filtered to the consolefix files (`for f in
  param-republish app-construct-edit stage-node-midi app-empty-sav insert-ring; do pnpm test:native $f; done`), `pnpm
  test graph/build-graph-goldens`, `node packages/retroplug/scripts/run-plugin-tests.mjs consolefix`.
- [ ] **Commit:** `consolefix: a tracker ROM boots into a latch and plays its working song's note`

### Task 3: the trackfix pack's app and protocol halves

**Files:** create `console-fixture/tracker/{package.json,pack.json,ts/format.ts,ts/catalog.ts,ts/assets.ts,
ts/integration.ts,ts/roles.ts,ts/app.ts,ts/syncNode.ts,ts/protocol.ts}`, `packages/retroplug/test/_trackfix.ts`,
`packages/retroplug/test/fixtures-console/trackfix-format.test.ts`, `trackfix-catalog.test.ts`; modify
`console-fixture/CMakeLists.txt`, `packages/native/package.json`, `pnpm-lock.yaml`.

- [ ] **Read** the models: `packages/smsggdj/ts/{app.ts,romProvider.ts,smsggdjSongCatalog.ts,smsggdjIntegration.ts,
  smsSyncNode.ts,protocol.ts}`, `packages/bliptoaster/ts/{bliptoasterAssetCatalog.ts,bliptoasterAssetsRole.ts}`,
  `packages/tracker/ts/{trackerIntegration.ts,songCatalog.ts,assetCatalog.ts,trackerRender.ts}`, `console-fixture/
  {ts/app.ts,cart/**}`, `CMakeLists.txt:24-53`, and `test/graph/build-graph-goldens.test.ts:32-40` (how the pure tier
  commits a fixture's contributions).
- [ ] **devDependencies:** add `@retroplug/tracker`, `@retroplug/ui`, `@retroplug/ui-react` to
  `packages/native/package.json`'s `devDependencies`; `pnpm install`; check `packages/native/node_modules/@retroplug/
  tracker` exists.
- [ ] **`format.ts`** (no imports): the constants and pure functions of the layouts in "Decisions": `TF_RAM`
  offsets, `TF_SAV` offsets, `encodeSlot`, `decodeSlots(sav)`, `writeSlot(sav, i, slot)`, `blankSav()`,
  `encodeSongFile`/`decodeSongFile`, `encodePatch`/`decodePatch`, `trackfixRom(title, flags = 3)` (the 16 bytes),
  `isTrackfixRom(bytes)` (magic, version 1, bit 1, title starting `TRAKFIX`), `isBlankSav(sav)` (bytes 3 to 31 zero),
  `imageOf(name, note, edited)` and `imageWrites(image)` (the `WorkingSongImage` of "Decisions": a 1-byte block, the
  name padded with spaces to 8, an 8-byte zero echo). Names are 4 printable ASCII characters, space padded; a name read
  back is trimmed.
- [ ] **`catalog.ts`** (every member "Decisions" names, `slotImage` and `directorySignal` among them),
  **`integration.ts`** (`liveLoad`, `restoreWorkingSong`, the render hooks, the battery listing), **`assets.ts`**,
  **`roles.ts`** (the three roles with hand-written `parse`, as `console-fixture/ts/app.ts:14-28`; the provider
  attaching `trackfix`, `trackfix-assets { overrides: [] }` and `trackfix-sync { note: 60 }` to a fixture ROM for which
  `isTrackfixRom(header)` holds), **`syncNode.ts`** (as `smsSyncNode.ts`, writes `bytes`, the metronome of "Decisions";
  `process` returns before writing while stopped), **`protocol.ts`** (it imports `@retroplug/core` only, the halves
  tool's rule for a protocol half), **`app.ts`** (`definePackage({ roles, romProviders, trackerIntegrations:
  [trackfixIntegration] })` with `import type {} from "@retroplug/tracker/packageContributions"`). Every file's header
  says it is a test fixture, what of the shell it exists to reach, and which cart's shape it copies.
- [ ] **`package.json`** (`@retroplug-test/console-fixture-tracker`, private; `retroplug.app`, `retroplug.protocol`
  `{ module, nodes: [{ type: "rp.trackfix.sync", midiIn: null, writes: ["bytes"] }], roles: { "trackfix-sync":
  "rp.trackfix.sync" } }`, with a `label` only if the halves tool requires one for a pack's protocol node; read
  `tools/build-pack-halves.mjs` around `:206-213` and the smsggdj entry) and **`pack.json`** as in "Decisions" (no `ui`
  or `views` yet; Task 4 adds them), `provides.nodeTypes ["rp.trackfix.sync"]` and `provides.roles` the three kinds.
- [ ] **CMake:** in `console-fixture/CMakeLists.txt`, after the cart, the same shape: a custom command writing
  `tracker-roms/trackfix.rpfix` (`TRAKFIX1 --battery --tracker`) and `trackfix-2.rpfix` (`TRAKFIX2 --battery
  --tracker`), `retroplug-trackfix-rom-files`, `retroplug_pack_module(retroplug-trackfix-pack MANIFEST
  .../tracker/pack.json NO_LIBRARY TS_HALVES .../tracker ROMS <the two> .../LICENSE)`, the `-roms` dependency, the
  wrapper target, and `_retroplug_pack_archive(retroplug-trackfix-pack .../tracker/pack.json)` unconditionally, as the
  console's own pack makes its archive (`console-fixture/CMakeLists.txt:22`; the cart has none): the CLI pack mode
  (Task 14) and `PackInstall` (Task 17) install `build/packs/trackfix-1.0.0.rppack`.
- [ ] **`test/_trackfix.ts`**: commits, once per bundle and synchronously, in one `commitContributions`: the fixture
  console's consoles half (`TONE`) and its app half and trackfix's app half through the shell's own builders
  (`APP_BUILDERS.consoles`, `APP_BUILDERS.app`), and the two packages' protocol tables as plain items, as
  `test/graph/protocol-live.test.ts:28-31` commits them: `{ registry: protocolNodesRegistry, pkg, items: <package.json
  protocol.nodes> }` and `{ registry: roleNodesRegistry, pkg, items: <protocol.roles as { kind, node }> }`, the two
  package.json files imported as JSON. Not `protocolAdditions`: it refuses a wired node with no descriptor
  (`src/packs/protocolHalf.ts:19-23`), and both `rp.consolefix.midi` and `rp.trackfix.sync` are wired
  (`src/graph/protocolSpec.ts:61-63`); the pure tier has no host to read descriptors from. It re-exports the format's
  builders (`trackfixRom`, `blankSav`, `writeSlot`, ...) and adds `trackfixRam({ booted, edited, name, note })` (16
  bytes) for MockBackend's `setRam`. A test that needs trackfix imports it first.
- [ ] **The fixture's own tests** (pure tier, under `test/fixtures-console/`): `trackfix-format` (round trips of every
  encoder, a battery written by `writeSlot` then decoded, the blank cart, a bad magic, names of 1 to 4 characters, a
  14-byte or 17-byte ROM refused by `isTrackfixRom`); `trackfix-catalog` (each catalog member on hand-built savs and
  RAMs: list, load, delete, reorder, import, working name before and after the latch, dirty, commit into the tracked
  slot and into the first free one, the clean slot's fingerprint, `slotImage` equal to what `liveLoad` then
  `readWorkingSong` give, `directorySignal` moving on a slot edit and on the tracked slot and not on bytes 0 to 2;
  `liveLoad` and `restoreWorkingSong` refused before the latch and writing bytes 10 to 15 after, the restore keeping the
  image's edited flag; an image through `encodeWorkingSong`/`decodeWorkingSong` round-trips byte for byte; a blank
  battery with bytes 0 to 2 set is still blank and valid; `resolveTracker` over the provider's roles names `trackfix`;
  the sync node sends nothing while stopped and the note-on/off pair per beat at 120 bpm, driven as
  `test/script/nodes/sms-sync.test.ts` drives smsggdj's).
- [ ] **Verify** (exit 0): `cmake --build build --target retroplug-trackfix-pack -j$(nproc)` (the staged folder holds
  `pack.json`, `js/app.js`, `js/protocol.js`, `roms/trackfix.rpfix`, `roms/trackfix-2.rpfix`, `roms/LICENSE`; `xxd` the
  ROM: `5250 4658 1a01 0300 5452 414b 4649 5831`); `pnpm test fixtures-console`; `pnpm typecheck`;
  `pnpm check:boundaries`; `pnpm test source-literals`.
- [ ] **Commit:** `test: trackfix, a fixture tracker cart on the fixture console, with its songs in work RAM`

### Task 4: trackfix's ui and views halves

**Files:** create `console-fixture/tracker/ts/ui/{index.ts,overlay.tsx,views.ts}`,
`packages/retroplug/test/menu/trackfix.test.ts`; modify `tracker/package.json`, `tracker/pack.json`,
`test/_trackfix.ts`.

- [ ] **Read** `packages/smsggdj/ts/ui/index.ts` (the song spec), `packages/bliptoaster/ts/ui/index.ts:85-96` (the asset
  spec over the shared file actions), `packages/risa/ts/ui/{index.ts,debugOverlay.ts,overlayView.tsx,views.ts}` (the
  overlay action and view), `ui/screens/menu/menuDefs.ts:619-675` (`assetRow`, `assetMenu`), `:886-1056` (`songMenu`),
  and `test/menu/bliptoaster.test.ts` (how a menu test composes stores).
- [ ] **`ui/index.ts`**: `defineUi({ trackers: [{ id: "trackfix", song: SONGS, asset: PATCHES }], actions: [...] })`:
  the song spec's `exportSong`/`replaceSong`/`addSong` over `.tfsong` (the file dialog actions smsggdj's use), its
  `commitWorking`; the asset spec's `exportAsset`/`replaceAsset` over `.tfpatch`; the action `trackfix.debug-overlay`
  (default key backtick, pad `misc1`, as risa's) toggling a flag the view reads.
- [ ] **`overlay.tsx`** and **`views.ts`**: a one-line overlay `TRACKFIX <working name>` (read from RAM through the
  views' host, as risa's overlay reads its runtime), hidden by default.
- [ ] **Manifests:** `retroplug.ui`, `retroplug.views` in `package.json`; `pack.json` needs no change if the halves tool
  stamps `halves` (check the staged `pack.json` after the build; `consolefix-cart`'s source manifest says `halves {}`).
- [ ] **`test/menu/trackfix.test.ts`** (pure): with `_trackfix` and the UI registries committed as the menu tests do
  (`test/_trackfix.ts` gains `commitTrackfixUi()` for the ui half's contribution): the instance menu of a trackfix
  system shows `Trackfix >` with `Songs` and `Patches`; Songs lists the battery's slots and the working song row;
  Patches shows `[0] SQR` and `[1] PLS` as action cyclers whose verbs are Export..., Replace..., Delete (the kind is
  addable) and `Add...` first; an override adds `Remove Override`; Patch ROM in Place and Export Patched ROM... are
  present.
- [ ] **Verify** (exit 0): `cmake --build build --target retroplug-trackfix-pack -j$(nproc)` (staged `js/ui.js`,
  `js/views.js`); `pnpm test menu/trackfix`; `pnpm typecheck`; `pnpm check:boundaries`.
- [ ] **Commit:** `test: trackfix's Songs and Patches menus and its debug overlay`

### Task 5: the runners load trackfix; a real-core proof

**Files:** `packages/retroplug/scripts/{run-native-tests.mjs,run-ui-tests.mjs}`, root `package.json` (the `test:*` build
lists), create `packages/retroplug/test-native/trackfix-boot.test.ts`,
`packages/retroplug/test-ui/trackfix-menu.test.ts`.

- [ ] **Native runner:** `CONSOLE_FIXTURE_FILES` becomes a map `slug -> packs` (`["consolefix"]` for today's five); a
  new `TRACKFIX_PACK = join(PACKS_BUILD_ROOT, "trackfix", "1.0.0")` and define `__TRACKFIX_PACK__`; the path for a slug
  mapped to `["consolefix", "trackfix"]` lists both (consolefix first is not needed: the table orders by
  `requires.platforms`, `PackTable.cpp:201-228`, as the cart's `missing-packs` case shows); `__MODE_PACKS__` gains them;
  the built-check names `retroplug-trackfix-pack` when a mapped slug runs.
- [ ] **UI runner:** `PACK_TESTS` / `MUST_LOAD` accept `trackfix`; `fixtureFolder("trackfix")` resolves to the staged
  folder; the ROM staging copies `build/packs/trackfix/1.0.0/roms/trackfix.rpfix` and `trackfix-2.rpfix` into the ROM
  dir when the pack is built (as `tone.rpfix` is copied, `run-ui-tests.mjs:285`).
- [ ] **Scripts:** `test:native`, `test:native:packs`, `test:ui`, `test:ui:packs`, `test:cli-ts`, `test:cli-ts:packs`
  add `retroplug-trackfix-pack` (and `-archive` where the consolefix archive is built).
- [ ] **`test-native/trackfix-boot.test.ts`** (mapped to consolefix and trackfix): the ROM copied into
  `backend.configDir()` with a battery of two songs (`PING` note 69, `PONG` note 76) beside it; the system's roles are
  the provider's (`trackfix`, `trackfix-assets`, `trackfix-sync`, `consolefix-midi`, `consolefix`); the latch reads 0,
  then 1 after 0.25 s of advance; `workingName` is null on the blank song; `liveLoad` of slot 0 then advance: the name
  reads `PING`; a tap of button 0: the mix is non-silent at 440 Hz (count zero crossings over 4800 frames, within 2%);
  the song request from the store (`requestSong`) issued before the latch lands once the cart is up. Remove the system.
- [ ] **`test-ui/trackfix-menu.test.ts`** (`PACK_TESTS`/`MUST_LOAD` `["consolefix", "trackfix"]`): drop
  `trackfix.rpfix`; `navTo("Trackfix")`, `navTo("Patches")`, `navTo("[0] ")` finds `[0] SQR < Export... >`. This is the
  UI tier's proof that the pack's ui half loads; Task 14 builds on it.
- [ ] **Verify** (exit 0): `pnpm test:native trackfix-boot`, `pnpm test:native:packs trackfix-boot`,
  `pnpm test:ui trackfix-menu`, `pnpm test:ui:packs trackfix-menu`, and the five consolefix native files as in Task 2.
- [ ] **Commit:** `test: the runners load trackfix, and a real fixture core boots, loads and plays its song`

### Task 6: the tracker layer's pure tests ride LSDj and trackfix

**Files:**
`test/tracker/{assetCatalog,songCatalog,saveWorking,workingSongDirty,playback-absent,romName,live-sav}.test.ts`,
`test/graph/{placed-roles,extension}.test.ts`, `test/render/{render-classify,rom-read,ui-seam}.test.ts`, create
`test/render/autodetect.test.ts`, `test/systems/fixtures.ts`, create `test/systems/cartFixtures.ts`,
`test/consoles/cases.ts`, `cart-tests.json`, and every file whose import of `systems/fixtures` names a moved builder
(`grep -rln "systems/fixtures" packages/retroplug/test packages/retroplug/test-native packages/retroplug/test-ui`, then
each file's imported names): cart files and pending shell files alike.

- [ ] **Fixtures:** move `smsggdjRom`, `smsggdjRam` and the risa and BlipToaster re-exports from `systems/fixtures.ts`
  to `systems/cartFixtures.ts` (a cart helper, listed under all three carts' `helpers`); `fixtures.ts` gains `smsRom()`
  and `ggRom()` (the `TMR SEGA` header with region nibble 4 or 6, no marker, as `recorded-cases.ts`'s `segaRom`) and
  imports no cart. Repoint every importer of a moved builder at `cartFixtures` in this commit: the cart files and the
  pending shell files (`menu/{recorded-cases,recent-rows,pack-roms,asset-file-actions,rom-patch,song-import,leaves}`,
  `project/{recent-tracker,song-request}`, `render/{render-classify,rom-read}`, `system-settings/registry`,
  `systems/{role-derive,store-graph,store-role-union}`, `tracker/{live-sav,working-song-save,working-song-fuzz}`, and
  any other the grep names). A pending file now also rides by the helper rule and stays in `pending` until its own task;
  `fixtures.ts` leaves `pending.helpers`, and `consoles/cases.ts` leaves it too (below).
- [ ] **`consoles/cases.ts`:** the three cart ROMs become `smsRom()`, `ggRom()` and `nesRomBattery()` with the same
  expected platforms. `_featureRoles.ts` is not touched here (Task 10 does it, with the files that use its cart roles).
- [ ] **Rewrite each file** by the rewrite rules: the LSDj halves stay; each risa or smsggdj half becomes trackfix's,
  re-deriving its numbers (`assetCatalog`: trackfix's base slots and an override merge; `songCatalog`: list and
  `workingName` over a `writeSlot` battery; `saveWorking` and `workingSongDirty`: the catalog's commit and dirty over
  battery plus RAM, the headline "no false positive right after a load" kept; `playback-absent`: a trackfix battery as
  "a battery that is not the cart's"; `romName`: `trakfix1`; `live-sav`: `mutateLiveSav` and `loadSongByName` over a
  trackfix system on the MockBackend with `setRam`; `placed-roles`: `resolveTracker` on trackfix's roles;
  `render-classify`: a song the cart cannot promote, on trackfix with an empty slot; `rom-read`: trackfix's hooks read
  the ROM once; `ui-seam`: a cart whose song is outside the battery snapshots its state, on trackfix; the new
  `autodetect`: the render loop's cases of `risa-autodetect` (the stop seen per chunk, the trim, the cap) on trackfix's
  probe, driven on the mock by clearing RAM 1 at a chosen chunk; `risa-autodetect` stays, listed under risa;
  `extension`: the marker string).
- [ ] **Verify** (exit 0): `pnpm test` (the whole pure tier: the repointed files are spread over it), `pnpm test:native`
  and `pnpm test:ui` if the grep named a file of theirs, `pnpm typecheck`.
- [ ] **Commit:** `test: the tracker layer's pure tests ride LSDj and trackfix, not risa or smsggdj`

### Task 7: the working song, the song request and Recent ride trackfix (pure)

**Files:** create `test/tracker/working-song-save-trackfix.test.ts`,
`test/project/{recent-tracker,song-request}.test.ts`, `test/menu/{recent-rows,pack-roms}.test.ts`, `cart-tests.json`.
`test/tracker/working-song-save.test.ts` is not edited (it is an smsggdj cart file; Task 6 repointed its import).

- [ ] **Read** each file whole first, `working-song-save` included; list in `.superpowers/part6/t7-cases.txt` every
  case with its class: shell (written anew on trackfix) or smsggdj's own (it stays in the cart file; the review's list:
  `ensureSongDirectory` :69, the old SMDJ format :79, echoes :89/:713/:732/:802, a directory hole :171, OPTIONS :191,
  FILES CLEAR :444, backup relocation :789/:947, groove drift :916/:1019, CONT-only :959).
- [ ] **`working-song-save-trackfix`**: the shell cases on trackfix: Save into the live battery and its CAS; the
  unsaved-changes list and the close prompt's song item; the reset, reload and layout-rebuild carry through
  `restoreWorkingSong`, still unsaved after it; the song request into a booting cart; the project export's `RPWS`
  window, round-tripping byte for byte; the tracked slot kept across a save and a reload.
- [ ] **Rewrite** `recent-tracker`, `song-request`, `recent-rows`, `pack-roms` by the rules: the MockBackend's RAM is
  `trackfixRam(...)`; "the cart has not booted" is `booted: false`; the project row owed at save and paid by
  `syncRecent` on the first booted tick; the song request parked, guarded at apply, its Recent row recorded. `pack-roms`
  uses `gbRomBattery()` where it used an smsggdj ROM as "a ROM that is not the pack's", and trackfix where it needed a
  tracker.
- [ ] **Verify** (exit 0): `pnpm test tracker/working-song-save` (both files), `pnpm test project`, `pnpm test menu`,
  `pnpm test source-literals/cart-tests`.
- [ ] **Commit:** `test: the working song, song requests and Recent ride trackfix`

### Task 8: a working-song fuzz of trackfix, beside smsggdj's

**Files:** create `test/tracker/working-song-fuzz-trackfix.test.ts`, `cart-tests.json` (nothing to move: the new file
rides nothing). `test/tracker/working-song-fuzz.test.ts` stays whole as an smsggdj cart file: its model of FILES SAVE
and LOAD across blocks is the cart's own behaviour.

- [ ] **Read** `working-song-fuzz.test.ts` whole. The new file keeps its frame: a seeded random walk over host
  operations, a model with its own ground truth (which song the user has, whether it is unsaved, which battery slot it
  came from), and the four checks after every step (no silent loss, no false prompt, the right name, the battery
  intact), with a model of trackfix: one-block writes (no FILES SAVE free-then-write), the latch from the format, slots
  of 5 bytes, four slots. Keep every host operation the file drives (Save into the live battery, the reset / reload /
  layout-rebuild carries, Songs-menu rows, Load SRAM / Load State / New SRAM, song requests by index and name, project
  export and import, two instances), with the layout rebuild standing for the FM toggle, and the same knobs
  (`FUZZ_SEED`, `FUZZ_ITER`, `FUZZ_LEN`, `FUZZ_MS`, the minimizer). Keep the original's seed list and step budget unless
  the run exceeds 60 s on this machine; then halve the seeds and say so in the header.
- [ ] **Verify** (exit 0): `pnpm test tracker/working-song-fuzz` (both files), and `FUZZ_SEED=3 FUZZ_ITER=1 pnpm test
  tracker/working-song-fuzz-trackfix`.
- [ ] **Commit:** `test: a working-song fuzz of trackfix, beside smsggdj's`

### Task 9: menus, ROM patching and song import ride trackfix; the recorded trees follow

**Files:** `test/menu/{rom-patch,asset-file-actions,song-import,leaves,recorded-cases.ts}.test.ts`,
`test/menu/recorded-matrix.json`, `test/hosts/battery-listing.test.ts`, create
`test/hosts/battery-listing-risa.test.ts`, `cart-tests.json`.

- [ ] **rom-patch, asset-file-actions:** the two consoles' rows become trackfix's Patches (the characterization's every
  validation and error path held on `.tfpatch`); `song-import`: trackfix and LSDj's committed savs.
- [ ] **leaves:** `smsRom()` / `ggRom()` for the Audio Routing cases.
- [ ] **battery-listing:** the risa case moves verbatim to `battery-listing-risa` (cart, risa); the rest asserts
  trackfix's listing lines, and the refusal line is derived from the registered listings in rank order (read from the
  integrations registry in the test), not spelled: today it reads "not a risa or LSDj save" (`:22-24`), with trackfix it
  gains trackfix, and in 6a-3b it loses risa.
- [ ] **recorded-cases:** its six cart cases go: `risa` (:300), `smsggdj` (:301), `bliptoaster` (:303), `risa-songs`
  (:388), `bliptoaster-pinned` (:408, a pinned asset setting) and `nes-two-bliptoaster` (:428, two NES systems, one a
  cart). Four replace them: `trackfix` (a trackfix instance menu), `trackfix-songs` (its Songs over a two-song battery),
  `trackfix-pinned` (a `trackfix-assets` override, pinned) and `two-trackfix` (a trackfix system beside a plain
  `tone.rpfix`). Re-record only those:
  `RP_MENU_MATRIX_UPDATE=trackfix,trackfix-songs,trackfix-pinned,two-trackfix pnpm test menu/recorded-trees`, remove the
  six old cases' records, run again without the variable. The diff is those ten records alone.
- [ ] **Verify** (exit 0): `pnpm test menu`, `pnpm test hosts`, `pnpm test source-literals/cart-tests`.
- [ ] **Commit:** `test: the asset, ROM-patch and song-import menus ride trackfix; the recorded trees follow`

### Task 10: the registry, store, graph and kit tests leave the carts

**Files:** `test/system-settings/registry.test.ts`, `test/systems/{store-graph,store-role-union,role-derive}.test.ts`,
`test/midi/parameterMap.test.ts`, create `test/midi/parameterMap-bliptoaster.test.ts`,
`test/controller/sync-latency.test.ts`, `test/graph/{build-graph,protocol-nodes}.test.ts`,
`test/script/bundle-no-zod.test.ts`, `test/kit/{kit-formats,kit}.test.ts`, create `test/kit/nesDmcKit.ts`,
`test/_featureRoles.ts`, the cart files that call `registerFeatureRoles` for a cart role (`dsp/sms-sync`,
`systems/risa-assets`, and any other `grep -rln registerFeatureRoles packages/retroplug/test` names that needs one),
`cart-tests.json`.

- [ ] **`_featureRoles.ts`:** drops `RISA_SYNC_ROLE` and `SMS_SYNC_ROLE` and its header's list. In the same commit each
  cart file that relied on them registers the one it needs itself (`registry.registerRole(SMS_SYNC_ROLE)` beside its
  `registerFeatureRoles` call), which is the only edit to a cart file here. `_featureRoles.ts` leaves
  `pending.helpers`.

- [ ] **registry:** the role order cases on trackfix (`consolefix`, `consolefix-midi`, `trackfix`, `trackfix-assets`,
  `trackfix-sync`) and on `nesRom()` (`mesen`, `nes-n8-midi`); the `RISA230` marker case is risa's and moves to
  `risa/detect` (a cart file) unchanged.
- [ ] **store-graph:** the BlipToaster-assets case on `trackfix-assets`; the two-marker cases ("of two tracker markers,
  a loaded system resolves the one its ROM earns") on trackfix plus a second test-local integration committed in the
  file with its own marker on the fixture platform. **store-role-union:** a trackfix project saved without
  `trackfix-sync` gains it on load. **role-derive:** a test-local role whose `derive` reads ROM bytes 8 to 15, keeping
  the file's four properties (re-derived at every build, the read sized by the role's ask, no read for a role that does
  not ask, a ROM that is not the role's never read deeper than its header).
- [ ] **parameterMap:** the per-chip BlipToaster cases move to `parameterMap-bliptoaster` (cart); the slot arithmetic,
  reachability and budget cases ride mGB's parameters and a test-local role's.
- [ ] **sync-latency, build-graph, protocol-nodes, bundle-no-zod:** drop the cart modules and kinds; add `trackfix-sync`
  where a case wants "a sync role with no host-locked playback".
- [ ] **kit:** `nesDmcKit.ts` exports `compileNesDmcKit(runner, spec)`, the composition of `risa/ts/kitFormat.ts:30-58`
  over the shared modules, its header naming that file as the cart's copy of the same composition and saying why the
  test keeps its own (the DMC pass's baseline outlives the carts). `kit.test.ts` calls it; `kit-formats` registers
  LSDj's format and a test-local format.
- [ ] **Verify** (exit 0): `pnpm test` (the whole pure tier: `_featureRoles` has importers across it).
- [ ] **Commit:** `test: the registry, store, graph and kit tests leave the carts`

### Task 11: the role goldens drop the cart sync roles (TS and C++)

**Files:** `test/graph/build-graph-role-goldens.test.ts`, `test/graph/golden/build-graph-roles.json`,
`packages/native/test/engine-graph/ProtocolNodes.test.cpp`, `cart-tests.json`.

- [ ] **Read** the cases naming `RISA`, `smsSync` (`build-graph-role-goldens.test.ts:78-79, 147-200`) and the C++ uses
  of their structures (`ProtocolNodes.test.cpp:837-838, 1038, 1162, 1208-1216`).
- [ ] **TS:** every case keeps its systems; a NES's roles lose `risa-sync` (its `nes-n8-midi` stays), an SMS or GG loses
  `sms-sync`; the case `rig/risa-and-sms` is deleted; rename a case whose name says risa or sms. Re-record:
  `RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-role-goldens`, run without. The diff: only the edited and deleted
  cases, and in them no `rp.risa.sync` or `rp.smsggdj.sync` (check `grep -c "rp.risa.sync\|rp.smsggdj.sync"` on the
  golden is 0).
- [ ] **C++:** delete the `risa-and-sms` case at `:837` (its record at `:833` goes with it). The other structures follow
  the golden by name, but a case's recorded `rig.matches({...})` constant moves when what its structures send moves.
  Before running, write the prediction into `.superpowers/part6/t11-records.txt`: the state case (`:1026-1069`, its
  record at `:1068`) moves if its `state/nes-added` NES sent risa bytes under the case's transport (read its `play`
  setup to decide); `:735` (mgb-and-n8) and `:854` (lsdj-modes) do not; the order and stress cases (`:1162`, `:1214`)
  record nothing. Run, read each failing case's `INFO("sent ...")`, replace exactly the predicted constants with the
  sent values, and name each in the commit body. A constant that moves unpredicted is reported, not committed.
- [ ] **Verify** (exit 0): `cmake --build build --target retroplug-engine-graph-test retroplug-part6-goldens-test
  -j$(nproc)`, `node packages/retroplug/scripts/run-plugin-tests.mjs engine-graph-test part6-goldens-test`,
  `pnpm test graph`.
- [ ] **Commit:** `test: the role goldens drop the cart sync roles, and the risa-and-sms rig case goes`

### Task 12: the kit goldens' NES DMC cases ride the shared modules

**Files:** `test-native/kit-baseline.test.ts`, `test-native/kit-compile.test.ts`,
`packages/native/test/audio/golden/{kit-baseline.json,kit-edges.json}`, `cart-tests.json`.

- [ ] **Edit:** `compileRisaKit` becomes `compileNesDmcKit` from `../test/kit/nesDmcKit`; `codec: "risa"` becomes
  `"nes-dmc"`; case names `risa/...` become `nes-dmc/...`; messages that quote the risa format's reason strings keep
  them only if the shared modules produce them (the "the risa kit bank holds 16 samples" text comes from `compileSlots`'
  label argument: pass `"NES DMC kit"` and update the expectation).
- [ ] **Re-key, then prove:** `RP_KIT_GOLDEN_UPDATE=1 pnpm test:native kit-baseline` and `... kit-compile`, then
  without. Then prove the records did not move: `node -e` comparing `git show HEAD:<golden>` with the new file, mapping
  `risa/` keys to `nes-dmc/`, deep-equal on every record (print `same` or the first difference). Anything but `same` is
  reported, not committed.
- [ ] **Verify** (exit 0): `RP_KIT_GOLDEN_REQUIRE_TARGET=1 pnpm test:native kit-baseline`, `... kit-compile`,
  `pnpm test:native kit-dither`, `pnpm test kit`.
- [ ] **Commit:** `test: the kit goldens' DMC cases compile through the shared modules, keyed nes-dmc`

### Task 13: the render baseline's fixture-free cases ride trackfix

**Files:** `test-native/{render-cases.ts,render-baseline.test.ts,render-chunks.test.ts,render-cli.test.ts}`,
`test-native/golden/render-baseline.json`, create `test-native/{risa-render-cases.ts,risa-render-baseline.test.ts}`,
`test-native/golden/risa-render-baseline.json`, `scripts/run-native-tests.mjs` (`DETERMINISTIC_FILES`, the risa golden
define, the trackfix mapping for the four render files), create `console-fixture/tracker/tools/make-sav.mjs`,
`test/fixtures-console/trackfix-make-sav.test.ts`, `tools/run-cli-ts-tests.sh` (the 6d leg), delete
`tools/fixtures/render-smsggdj.sav`, spec/14 (the 6d leg's vehicle), `cart-tests.json`.

The golden key the CLI's 6d leg reads (`smsggdj/sms/index-0/mix`, `run-cli-ts-tests.sh:426-438`) leaves the golden here,
so the leg moves in this commit too: otherwise `test:cli-ts` reads an empty `want` and fails until the next task.

- [ ] **The battery tool:** `make-sav.mjs <out> <NAME:note>...` writes a trackfix battery through `format.ts`
  (transpiled with esbuild as `tools/stage-pack-roms.mjs` loads `packRoms.ts`); `trackfix-make-sav` (pure) spawns it
  with `RP_NODE` and holds its bytes equal to `writeSlot`'s for `PING:69 PONG:76`.
- [ ] **The cases:** in `render-cases.ts`, the four smsggdj cases and their scratch batteries become the four trackfix
  cases of "Decisions" (battery `PING:69 PONG:76` beside a copy of `trackfix.rpfix`; the sync case `trackfix-sync` `{
  note: 60 }`, transport, 120 bpm); `fixture: "none"`. The four risa cases move to `risa-render-cases.ts`, with the risa
  fixture kind (`type Fixture`'s `"risa"` member, `render-cases.ts:40`) and `missingFixture`'s risa branch and file list
  (`:169`): `render-cases.ts` keeps `"none" | "lsdj"` and no literal the scan flags, so it leaves `pending.helpers`
  here, and `risa-render-cases.ts` joins `carts.risa.helpers`.
- [ ] **render-baseline:** its fixture-free test's title names trackfix and the SGB jingle. Re-record:
  `RETROPLUG_RESOURCES_DIR=/workspaces/resources RP_RENDER_GOLDEN_UPDATE=1 pnpm test:native render-baseline`, then
  without the update variable and with `RP_FAIL_ON_SKIP=1 RP_RENDER_GOLDEN_REQUIRE_TARGET=1`. The golden diff: the four
  smsggdj entries and the four risa entries gone, four trackfix entries added, the mGB and LSDj entries byte-identical
  (`node -e` deep-equal on those five keys against `HEAD`). Every trackfix file is non-silent (the sync case sounds
  from its first beat).
- [ ] **risa-render-baseline** (cart, risa): the risa test and its record path, the golden written by moving the four
  entries and the target verbatim from `HEAD`'s golden (not recorded); render-chunks' risa case moves here. Runs and
  skips without the risa fixtures, as before; with them (`RETROPLUG_RESOURCES_DIR=/workspaces/resources`) it passes if
  the risa ROM is present, else it skips as before (report which).
- [ ] **render-chunks:** the two smsggdj tests become trackfix's (the synced case and case 1). **render-cli:** the tool
  renders `trackfix/index-0/mix` and matches the golden; the committed-sav check becomes "the battery make-sav.mjs
  writes for the 6d leg is the baseline case's", compared against the case's authored battery in the scratch dir, with
  the runner writing the tool's output beside it (add a `__TRACKFIX_RENDER_SAV__` define the runner fills by running
  make-sav.mjs once before the pool).
- [ ] **The 6d leg (`run-cli-ts-tests.sh:396-519`):** renders `trackfix.rpfix` (copied from
  `build/packs/trackfix/1.0.0/roms`) with a battery written by `make-sav.mjs` (`PING:69 PONG:76`), `--song-index 0
  --duration 4s`, consolefix and trackfix on `RETROPLUG_PACK_PATH`; the stdout line becomes `song "PING" (slot 0)`; the
  golden key `trackfix/index-0/mix`. The golden reads at `:426-438` and `:465` become `node -e` (no Python). The
  missing-ROM and bad `--split` cases keep their shape on trackfix. The Ctrl-C case (`:486-516`) renders
  `packages/mgb/rom/mGB.gb` (committed, at SameBoy speed: the 600 s cap stays far longer than the signal's wait; the
  fixture console renders so fast that its render could finish first) without `--sav metro.sav --song-index 0` (mGB has
  no song integration, so the song flag would refuse the render before any `.part` exists), its checks unchanged.
  `REPO_ROM` (`:401`) stays defined as it is, outside the rewritten block, because section 8 gates on it (`:911`,
  `:971`) and would print `skip` and still exit 0 without it; Task 14 replaces those two gates. `git rm
  tools/fixtures/render-smsggdj.sav`.
- [ ] **skip baseline:** `pnpm test:native --update-skip-baseline` on a full run; the diff is render-baseline's and
  render-chunks' counts and the new `risa-render-baseline` entry.
- [ ] **Verify** (exit 0): `pnpm test:native render`, `RETROPLUG_RESOURCES_DIR=/workspaces/resources RP_FAIL_ON_SKIP=1
  RP_RENDER_GOLDEN_REQUIRE_TARGET=1 pnpm test:native render-baseline`, `pnpm test fixtures-console`, `pnpm test:cli-ts`,
  `pnpm test:cli-ts:packs`.
- [ ] **Commit:** `test: render-baseline's fixture-free cases and the CLI's render leg ride trackfix, five in CI; risa's
  rows are its own file`

### Task 14: the CLI legs ride trackfix

**Files:** `tools/run-cli-ts-tests.sh`, `tools/fixtures/ts-harness-console/tests/console.test.ts`, create
`tools/fixtures/ts-harness-console/tests/cart-roles.test.ts`, `cart-tests.json`, spec/14.

- [ ] **Pack mode (`:43-53`, `:121-130`):** the install loop gains `trackfix` (its archive is built by
  `test:cli-ts:packs`, Task 5).
- [ ] **Section 8 (909-935, 969-975):** the two `[ -f "$REPO_ROM" ]` gates (`:911`, `:971`) become gates on the staged
  `trackfix.rpfix`, and `REPO_ROM` goes (check `grep -c REPO_ROM tools/run-cli-ts-tests.sh` is 0, and the run prints no
  section 8 `skip`). The no-pack / `tsfix-render` / `tsfix-throws` legs and `proto_render_leg` render
  the trackfix song: a `make-sav.mjs` battery beside the ROM copy and `--sav <it> --song-index 0` (a blank trackfix
  renders silence, so the `cmp` would compare nothing), and every invocation's `RETROPLUG_PACK_PATH` carries consolefix
  and trackfix beside the tsfix pack `packpath` adds (the "no pack" leg carries those two alone). `proto_render_leg`
  runs on mGB and trackfix, the smsggdj leg removed, the comment at 939-940 naming trackfix as the leg that compares
  real audio.
- [ ] **Section 9 (983-997):** `console.test.ts` keeps its Mesen half (a loadable NES image, the 16-byte iNES header and
  16 KiB of PRG holding a `JMP` loop as `nesRomBattery()` builds it, gets platform `nes`, core `mesen`, `nes-n8-midi`; a
  32 KiB SMS image with the `TMR SEGA` header gets `sms`), both written by the leg with `node -e`; its two cart-role
  assertions move to `cart-roles.test.ts` (cart, bliptoaster and smsggdj; listed under both, run from the same leg). The
  pack-mode `--help` / `bliptoaster-rom` leg is deleted with a comment pointing at `tsfix-hello`.
- [ ] **spec/14:** the section 8 and 9 legs' new vehicles.
- [ ] **Verify** (exit 0): `pnpm test:cli-ts`, `pnpm test:cli-ts:packs` (each prints its pass count; compare with the
  previous totals in `.superpowers/part6/t14-counts.txt`: the deleted `--help` leg is the only drop).
- [ ] **Commit:** `cli: the pack-render and console legs ride trackfix`

### Task 15: the native shell tests ride trackfix

**Files:** create `test-native/app-song-recents-trackfix.test.ts` (`app-song-recents-sms` stays whole, an smsggdj cart
file), `test-native/project-role-union.test.ts`, `test-native/tracker-working-dirty.test.ts`, create
`test-native/risa-working-dirty.test.ts`, `test-native/parity/scenes.ts`, create `test-native/parity/cartScenes.ts`,
`test-native/parity/{sync-sms,risa,blocks-tiny-risa}.test.ts` (their import only), `scripts/run-native-tests.mjs` (the
trackfix mapping), `cart-tests.json`.

- [ ] **app-song-recents-trackfix:** `app-song-recents-sms`'s flow on a real fixture core: the project row owed while
  booting, paid on the first booted tick; a Recent row's song request waits on the latch and lands (the name read back
  from RAM). The boot is 0.2 s, so the waits shrink; the header says the smsggdj real-ROM timing is held by
  `sms-boot-timeline` (cart).
- [ ] **project-role-union:** a trackfix project written before `trackfix-sync` (stamped current, `roles` without it)
  loads with it, and the transport clocks it: 2 s of transport at 120 bpm sounds the metronome (non-silent), stopped
  sounds nothing.
- [ ] **tracker-working-dirty:** the risa case moves verbatim to `risa-working-dirty` (cart); the LSDj case stays.
- [ ] **parity/scenes:** `smsggdj()`, `smsStart()`, `risa()`, `RISA_BOOT_MS` and the cart `ROMS` entries move to
  `cartScenes.ts` (cart helper); the three cart parity files import from it. No baseline moves (check `git diff --stat
  test-native/parity/baseline` is empty).
- [ ] **skip baseline:** update on a full run; the diff is the split's new file (if it skips) and nothing else.
- [ ] **Verify** (exit 0): `pnpm test:native app-song-recents-trackfix`, `project-role-union`, `tracker-working-dirty`,
  `RP_PARITY_REQUIRE_TARGET=1 pnpm test:native parity`, `pnpm test:native:packs app-song-recents-trackfix`.
- [ ] **Commit:** `test: the native Recent, role-union and working-dirty proofs ride trackfix`

### Task 16: the UI shell tests ride trackfix

**Files:** `test-ui/{menu-action-cycler,menu-action-cycler-mouse,overlay-actions}.test.ts`, create
`test-ui/{recent-trackfix,working-song-trackfix}.test.ts` (`recent-smsggdj` and `working-song-smsggdj` stay whole,
smsggdj cart files), `scripts/run-ui-tests.mjs` (`PACK_TESTS`/`MUST_LOAD`), `cart-tests.json`.

- [ ] **menu-action-cycler(-mouse):** drop `trackfix.rpfix`, expand `Trackfix > Patches`; every verb, arrow and mouse
  case on `[0] SQR` (addable, so Export / Replace / Delete); the second list expanded at once is Songs (the case that
  checked "ragged when two asset lists are expanded" needs two lists: add a second asset kind only if the case cannot be
  held with Patches and Songs, and say which in the header).
- [ ] **recent-trackfix:** `recent-smsggdj`'s reported flow on trackfix: no Recent row until the latch, one row, a song
  row replaces it, reopening by the row loads the song with no prompt (read off the window title).
- [ ] **working-song-trackfix:** `working-song-smsggdj`'s flow: an unsaved song (written into RAM through the real
  backend) survives the layout change (`consolefix` role `layout: split`, a construct-time rebuild), is named in the
  close prompt, and Save & Quit puts it in the `.sav` (decoded with `format.ts`).
- [ ] **overlay-actions:** LSDj and trackfix tiles (risa's overlay keeps its own test, `risa-overlay`); one backtick
  toggles both overlays; rebinding one leaves the other. It still skips without the LSDj ROM, as today (its
  skip-baseline entry holds).
- [ ] **skip baseline:** update the `ui` and `ui-packs` sections on full runs.
- [ ] **Verify** (exit 0): `pnpm test:ui` and `pnpm test:ui:packs` (full), and with
  `RETROPLUG_RESOURCES_DIR=/workspaces/resources pnpm test:ui overlay-actions` (it runs, not skips).
- [ ] **Commit:** `test: the action-cycler, Recent, working-song and overlay UI tests ride trackfix`

### Task 17: the C++ pack tests ride trackfix

**Files:** `packages/native/test/packs/{PackScript,PackInstall}.test.cpp`, `packages/native/cmake/tests.cmake`.

- [ ] **PackScript (197-215):** "a TS-only pack carries no script half" on `build/packs/trackfix/1.0.0` (the define for
  its folder as the BlipToaster one was made). **PackInstall (543):** installs `trackfix-1.0.0.rppack` and finds its
  `roms/` installed whole. **tests.cmake (339-341):** `retroplug-packs-test` depends on `retroplug-trackfix-pack` and
  its archive instead of BlipToaster's.
- [ ] **Verify** (exit 0): `cmake --build build --target retroplug-packs-test -j$(nproc)`,
  `node packages/retroplug/scripts/run-plugin-tests.mjs packs-test`.
- [ ] **Commit:** `test: the pack script and install cases ride trackfix`

### Task 18: docs, and `pending` is empty

**Files:** `cart-tests.json`, `test/source-literals/cart-tests.test.ts`, spec/02, spec/06, spec/07, the part 6 design.

- [ ] **The guard closes:** `pending` is removed from the file's shape; the test fails if the key comes back.
- [ ] **spec/02:** the fixture console's tracker flag, beside its ROM format. **spec/06:** the render baseline's cases
  (trackfix's four, the SGB jingle, LSDj's four; risa's file of its own), the kit golden's `nes-dmc` keys and why they
  stay, `cart-tests.json` and its guard as the rule for a test that rides a cart (one paragraph, linked from "Skips and
  the test-speed traps"). **spec/07:** part 6's entry says 6a-3a is built; nothing else closes. **The design:** status
  line "6a-3a is built"; section 4's "Built:" note naming `trackfix` and `cart-tests.json`.
- [ ] **Verify** (exit 0): `pnpm check:docs`, `pnpm test source-literals`.
- [ ] **Commit:** `docs: part 6a-3a is built: trackfix carries the shell's tracker tests`

## Gate A6-3a

`.superpowers/part6/gate-a3a.sh`, shaped as `gate-a2.sh`:

```bash
#!/usr/bin/env bash
# Gate A6-3a's local verify set: each command's exit code into gate-a3a-local.txt, logs beside it.
cd /workspaces/cuttlefish
out=.superpowers/part6/gate-a3a-local.txt
logs=.superpowers/part6/gate-a3a-logs
sdk=.superpowers/part6/sdk-gate3a
mkdir -p "$logs"
echo "Gate A6-3a local, $(date -u +%FT%TZ), RetroPlug $(git rev-parse --short HEAD)" > "$out"
run() {
	local name=$1; shift
	"$@" > "$logs/$name.log" 2>&1
	echo "$? $name: $*" >> "$out"
}
run build ./build.sh
run typecheck pnpm typecheck
run boundaries pnpm check:boundaries
run docs pnpm check:docs
run test pnpm test
run native pnpm test:native
run native-packs pnpm test:native:packs
run plugin pnpm test:plugin
run ui pnpm test:ui
run ui-packs pnpm test:ui:packs
run cli-ts pnpm test:cli-ts
run cli-ts-packs pnpm test:cli-ts:packs
run sdl-smoke pnpm sdl:smoke
fx="env RETROPLUG_RESOURCES_DIR=/workspaces/resources RP_FAIL_ON_SKIP=1"
run render-golden $fx RP_RENDER_GOLDEN_REQUIRE_TARGET=1 pnpm test:native render-baseline
run kit-golden env RP_KIT_GOLDEN_REQUIRE_TARGET=1 pnpm test:native kit-baseline
run kit-edges env RP_KIT_GOLDEN_REQUIRE_TARGET=1 pnpm test:native kit-compile
# Nothing but a cart test needs Mesen: run without it and hold the failures to cart-tests.json's lists.
for tier in native ui; do
	RP_TEST_WITHOUT_PACK=mesen pnpm test:$tier > "$logs/without-mesen-$tier.log" 2>&1
	node -e '
		const fs = require("fs");
		const [log, tier] = process.argv.slice(1);
		const m = fs.readFileSync(log, "utf8").match(/FAILED: (.*)$/m);
		const failed = m ? m[1].split(", ").map((s) => s.trim()) : [];
		const json = JSON.parse(fs.readFileSync("packages/retroplug/scripts/cart-tests.json", "utf8"));
		// The lists hold repo paths, the runner prints slugs: a path under test-<tier>/ (test-native/, test-ui/) is its slug.
		const slug = (p) => p.replace(/^.*\/test-(native|ui)\//, "").replace(/\.test\.tsx?$/, "");
		const carts = new Set(Object.values(json.carts).flatMap((c) => c[tier] ?? []).map(slug));
		// nes-bench is a bench of the Mesen core itself (a mention, not a cart test): it stays here until the SDK has a profiling CLI.
		const allowed = new Set(["nes-bench"]);
		const extra = failed.filter((s) => !carts.has(s) && !allowed.has(s));
		console.log(extra.length ? "NOT CART: " + extra.join(", ") : "only cart files failed: " + failed.length);
		process.exit(extra.length ? 1 : 0);
	' "$logs/without-mesen-$tier.log" "$tier" >> "$logs/without-mesen-$tier.check" 2>&1
	echo "$? without-mesen-$tier" >> "$out"
done
run sdk cmake --build build --target retroplug-sdk -j"$(nproc)"
rm -rf "$sdk"
run sdk-fetch env RETROPLUG_SDK_ARCHIVE="$PWD/build/sdk/retroplug-sdk-linux-x64.tar.gz" \
	packages/mesen/tools/fetch-sdk.sh "$sdk"
run mesen-downstream env CC=gcc-13 CXX=g++-13 RP_PARITY_REQUIRE_TARGET=1 \
	packages/mesen/tools/ci.sh "$sdk" .superpowers/part6/gate3a-mesen-build
run approach-c tools/fixtures/approach-c-pack/tools/ci.sh "$sdk" .superpowers/part6/gate3a-approach-c-build
echo done >> "$out"
```

Every line exits 0 (the without-Mesen lines' check prints how many cart files failed; the runner's own exit is 1 there
by design and is not recorded). Mesen's downstream run is unchanged in 6a-3a: the SDK's CLI still links the carts. Then
the controller pushes `feature/modularize`, dispatches `build.yml`, and waits for every job green; records both in
`.superpowers/part6/gate-a3a-ci.txt`. The live workflow is not touched (red until 6a-3b).

---

# 6a-3b: the carts leave the products; Mesen 0.2.0 (outline)

A full plan is written after Gate A6-3a, against the tree 6a-3a leaves. Its shape:

**Where cart tests run.** Each runner reads `cart-tests.json` (paths, turned into its slugs): a listed native or UI file
gets its carts' in-tree packs on `RETROPLUG_PACK_PATH` (and in `__MODE_PACKS__`) in both modes, beside Mesen (staged
beside the host in the default mode, on the path in the pack mode); a listed pure file imports `test/_cartPacks.ts`,
which commits the carts' app halves through `APP_BUILDERS.app` and their protocol tables as plain registry items from
each package.json, as `_trackfix.ts` does (not `protocolAdditions`, which needs descriptors the pure tier has none of);
a listed CLI test or leg puts the cart pack on the path. Files not listed run with no cart, which is the proof
that the rewrite is whole.

**The order.** The carts cannot be linked and loaded as packs at once (the registries refuse a second claim of a role),
so the lists and the routing change in one commit (B2). Mesen's goldens move with the SDK's CLI there, so B2 through B5
and the controller's `packages/mesen` bump to the re-recorded Mesen branch (B6) are pushed together, by the cross-repo
rule (`packages/mesen/AGENTS.md`, "A RetroPlug change that moves a golden here"): the commits between are red only on
the local `mesen-downstream`, and no push carries them alone.

**Carried from 6a-3a's review.** The action cycler's arrows lining up across two asset lists is a property of the shell's
`Menu.tsx`, held today only by `menu-action-cycler-bliptoaster` (the restored Fonts leg). Before BlipToaster leaves,
trackfix gains a second asset kind and a shell test holds the two-list alignment on it, so the property outlives the cart.

**Tasks:**
- B0 (controller): rules for the Mesen repo (branch `api-5` from `origin/main`) and the index repo (branch
  `add-mesen-0.2.0` from `origin/main`).
- B1: `packages/smsggdj/pack.json` (id `smsggdj`, `requires.platforms ["sms", "gg"]`, `provides.nodeTypes
  ["rp.smsggdj.sync"]`, roles `["sms-sync"]`) and `packages/risa/pack.json` (id `risa`, `["nes"]`, `["rp.risa.sync"]`,
  `["risa", "risa-assets", "risa-sync"]`), `retroplug_pack(smsggdj TS_HALVES)` and `retroplug_pack(risa TS_HALVES)`
  beside BlipToaster's (root `CMakeLists.txt:420`), the three carts given `retroplug_package()` outside
  `RP_DEV_PACKAGES` (`:401-403`) so the pack targets keep their package dirs; `build-pack-halves.test.ts`'s two cart
  cases deleted (the targets build them on every build). Carts still linked; nothing loads the new packs.
- B2: first, before any list changes, prove that the default mode loads a cart pack from the path whose platforms a
  pack beside the host provides (`PackTable.cpp:201-228` orders pending packs by `requires.platforms`; until now only
  the pack mode loaded BlipToaster, with Mesen on the path too): one cart file run with its pack on the path while the
  carts are still linked would clash, so the proof is a scratch run of `bliptoaster-rom` under
  `retroplug-host-packs` with Mesen staged beside it and BlipToaster alone on the path. Then the carts leave `dev`,
  `desktop`, `plugin` and the `packs-*` lists, and the cart tests load them as packs (the routing above,
  `test/_cartPacks.ts` imported by every listed pure file), in one commit with everything that names BlipToaster as
  the pack modes' pack: the runners' `MODE.packs ["mesen", "bliptoaster"]` (`run-native-tests.mjs:47`,
  `run-ui-tests.mjs:43`) become `["mesen"]` plus the listed files' carts; the root `test:*:packs` build lists gain the
  three cart packs and archives; `run-cli-ts-tests.sh:43`'s install loop; `tools/run-sanitizer.sh:126-130`;
  `build.yml:120-153`'s step names and comments; `plugin.cmake:135`'s comment. Also: `cli/cli` is split (its
  `risa-rom` help case, `:40-48`, to a cart file `cli/cli-risa`; the tool list case loses both cart tools) and
  `test/cli/recorded-help.json` and `recorded-index.json` are re-recorded by their variable; `script/shared-modules`;
  `test-ui/packs-settings` (BlipToaster in neither mode's linked set, then out of the cart lists);
  `ScriptNodes.test.cpp`'s eight types to six; `migrate-role-rename` checked with no cart registered;
  `battery-listing`'s derived refusal line loses risa with no edit; the generated registries; `pnpm typecheck`
  (`typecheck-products.mjs`) and `retroplug-products-test` (its golden records native types only: expected unchanged).
  The CLI consumers: every `tools/sync-cli-to-*.sh` copies `build/packs/bliptoaster/<version>` into the consumer's
  `bin/packs/bliptoaster/<version>`, beside the synced CLI, where its bundled lookup finds it as it finds Mesen's; the
  check is the consumer's `retroplug-cli --help` listing `bliptoaster-rom` and its harness tests passing (the
  BlipToaster repo's `retroplug-cli/` suite). risa's and smsggdj's tools have no consumer.
- B3: `retroplug-part6-goldens-test` deleted with `BuildGraphGoldens.test.cpp`'s `RP_TEST_MESEN_ROWS` rows,
  `GraphDocs.hpp`'s ROM paths and `run-plugin-tests.mjs`'s entry; spec/07's "Part 6" sentence about it removed.
- B4: `packs-desktop` and `packs-plugin` deleted (each now equals `desktop` / `plugin`; an equal list makes
  `retroplug_product` share the first list's bundle set and leaves `RP_BUNDLE_PACKAGES_packs-desktop` unset,
  `cmake/packages.cmake:2018-2035`); `retroplug-host-packs`, `retroplug-cli-packs`, `retroplug-ui-test-packs` and
  `retroplug-plugin-packs-vst3` build from `desktop` / `plugin`; the runners' `product` follows; `packs-host` stays (it
  is `plugin` plus the controller packages).
- B5: the cart Reaper legs (`sms-sync`, `gg-sync`, `risa-sync`, `params-vrc7`, `win-params`) export the cart pack on
  `RETROPLUG_PACK_PATH`; spec/14 says so. By hand; not in the gate.
- B6 (Mesen repo, branch `api-5`): against the SDK built from B2..B5 locally: `test/cli/construct-edit.test.ts:117`'s
  `sms-sync` case rewritten on a role Mesen owns or deleted with a line saying the smsggdj repo holds it; README:45-47
  and AGENTS.md's last paragraph rewritten (the goldens ride Mesen alone); `RP_PARITY_UPDATE=1 tools/ci.sh` for the
  groups that move (expected: `blocks-sms`, `blocks-gg`, `determinism` if the absent `rp.smsggdj.sync` moves them; the
  NES groups not), each re-recorded group named in the commit; the controller bumps `packages/mesen` to the branch
  commit in RetroPlug right after B2..B5 and pushes them together; `mesen-downstream` green.
- B7 (Mesen repo): `sdk.json` pins the green RetroPlug commit; `pack.json` and `package.json` `0.2.0`; push the branch;
  `gh workflow run ci.yml -R tommitytom/RetroPlug-mesen --ref api-5 -f dry_run=true` green (four legs, signing, four
  archives); `git push origin api-5:main` (fast-forward) and its run green; tag `v0.2.0`, push it; the release run
  publishes "Mesen 0.2.0"; assets recorded in `.superpowers/part6/mesen-0.2.0-assets.txt`. As part 5c's Task 2.
- B8 (index repo): `packs/mesen.json` gains 0.2.0 (`apiLevel` 5, the four archives, `provides`, `romRules` printed by
  `tools/fields.mjs`, identical across the four), 0.1.0 and 0.1.1 unchanged; `npm test` and `tools/check.mjs`; PR "Mesen
  0.2.0"; merged with `gh pr merge --merge` once its check is green (pre-approved); the publish run green. As part 5c's
  Task 3.
- B9 (RetroPlug): `packages/mesen` to `v0.2.0` (controller; `git -C packages/mesen log <B6 commit>..v0.2.0` is B7's
  commits only); `pack-index-live.yml` `MESEN_TAG: v0.2.0`, the install grep `mesen 0.2.0 installed`; spec/07's "The
  live index proof waits on Mesen 0.2.0" deleted and part 6's entry updated; spec/00 (the package layout: the carts are
  in-tree packs, in no product), spec/02, spec/06 (the cart routing, the downstream rule's part 6 sentence, the dev
  standalone's carts as development packs), spec/14; the design's status "6a is built" and section 5's "Built:" notes;
  the loading design's road.

**Gate A6-3b** (`.superpowers/part6/gate-a3b.sh`): Gate A6-3a's set, plus a check that no product list names a cart
(`node -e` over the root `package.json`), `RP_TEST_WITHOUT_PACK=mesen` failures held to the cart lists as before, the
SDK's `retroplug-cli --help` naming no `bliptoaster-rom` or `risa-rom`; `build.yml` green on every platform with
`mesen-downstream` on the pinned branch and then on `v0.2.0`; Mesen's dry run, `main` run and release run green; the
index PR's check and publish run green; `pack-index-live.yml` green on all four platforms with Mesen 0.2.0 installed.

---

## Open questions

None. Settled since the first draft: a dev standalone has no carts between 6a-3b and 6d unless the user adds an
in-tree cart pack as a development pack (the user: "i dont mind if they are not available to me"); smsggdj's
multi-block save behaviour survives as a cart test (the whole-kept `working-song-fuzz` and `working-song-save`).
