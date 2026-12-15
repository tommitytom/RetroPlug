# The N8's SD card and DMA, ported onto the pack tree (design)

## 1. Goal

`feature/nesvj-2` carries four commits that a ROM streaming off the Everdrive N8 Pro's SD card needs from RetroPlug,
written before Mesen became a pack (`packages/mesen`, the RetroPlug-mesen submodule) and before the views contract
(phase F5a). They are behind `feature/modularize` by about 870 commits, so they are redesigned onto it rather than
cherry-picked:

| Commit | What it did | Where it lands now |
|---|---|---|
| `5d1aeb683` | `CMD_F_FRD_MEM` from a running game writes PRG as well as CHR | RetroPlug-mesen |
| `01af81f96` | an `F_FRD_MEM` transfer holds the cart bus; reads inside it counted | RetroPlug-mesen, RetroPlug |
| `31ba64825` | System > `SD Card: <folder>` picks the `mesen` role's `sdRoot` | RetroPlug-mesen (its UI half) |
| `667c0e978` | side views, and the SD card's file list beside the game | RetroPlug, RetroPlug-mesen, the n8 pack |

The last one grows on the way: the SD card's read-only list becomes a generic Files side view, browsing and managing
any storage a system's nodes present (section 4), the emulated card and the physical N8 Pro's alike. The work ships as
one RetroPlug change on `feature/modularize` plus one Mesen release, at a new API level.

## 2. The emulation (RetroPlug-mesen)

### 2.1 F_FRD_MEM backs PRG

`NesEverdriveFifo`'s `CMD_F_FRD_MEM` reads a file off the emulated SD card into cartridge memory at a PI address, and
`MesenNesSystem`'s cart writer resolves the address to a Mesen buffer. Today only the CHR-RAM window is backed. As on
the device (verified from a running game on a real N8 Pro), an address below the CHR base names PRG, flat from the PRG
chip's base whatever the mapper banks: PI offset N is PRG offset N, so a 64 KB PRG's fixed bank 3 is at `+$C000`. The
writer copies into Mesen's `NesPrgRom` buffer, a plain write as the N8's core makes, never through the CPU bus, where
Mesen's flash model would only clear bits. SRAM and CHR-ROM stay refused, the whole range checked before a byte is
written. The cases move into `packages/mesen/test/cli/nes-core-bytes.test.ts`, beside the FIFO's existing ones: a DMA
into the fixed bank read back through `readMemory(id, Rom)` and by the running 6502, and a refused one.

### 2.2 The bus held during a transfer

On the device, the MCU owns the cartridge bus for the length of an `F_FRD_MEM` transfer. A ROM that keeps the DMC
playing across one hears a buzz, because the DMC's sample fetches from cartridge space get nothing. The model:

- A `RetroPlug:`-marked hook in the vendored core, `NesMemoryManager::SetCartReadHook(hook, ctx)`: one null check per
  read; when set, it sees every read at `$4020` and up, with the value the mapper answered, and whether it is a DMC
  fetch. It may replace the value.
- `NesN8FifoRole` attaches the FIFO (every NES does) and gives it a bus switch, which installs the hook only while a
  transfer's window is open: always on, the hook cost the render about 4%, installed on demand it costs 0.5%. The switch
  runs on the core's thread only, and a region reset closes an open window. Outside a window there is no hook, so
  nothing but a transfer can see a difference.
- While the FIFO's modelled transfer window (the `$40FF` wait it already models from the hardware rate) is open, a DMC
  fetch from cartridge space answers `$00`, an assumption, and is counted; an ordinary CPU read is counted and
  answered as normal. Outside the window, nothing changes.
- Both counters are cumulative for the run.

The NES parity, kit and render goldens cannot move (none of their carts runs an `F_FRD_MEM`); the change runs them to
show it, and risa's full run is done by hand on `linux-x64-gnu13` before the Mesen pin moves (AGENTS.md).

## 3. The counters, and the API level

The original commit added `dmcFetchesDuringDma` and `cartReadsDuringDma` to `CoreTransportStats` in `SystemBase.hpp`.
That struct crosses the pack boundary, and a pack can neither register an RPC method nor add a capability, so no
channel carries a core's own number to the SDK without a contract change. The change is made once, generically:

- `SystemBase` gains `virtual void coreCountersInto(rp::Sink<CoreCounter> out) const {}`, where `CoreCounter` is
  `{ const char* name; std::uint64_t value; }` and `name` is a string with static storage (no heap ownership crosses).
  A core reports what it counts under its own dotted names; Mesen's NES reports `n8.dmcFetchesDuringDma` and
  `n8.cartReadsDuringDma`.
- The debug facet serves it as `getCoreCounters(id) -> Record<string, number>` (empty for a core that counts nothing),
  through `backend.ts`, `realBackend.ts`, the mock backend, `sdk-types.d.ts` and `sdkSurfaceCheck.ts`; spec/09's
  transport row names it.
- `CoreTransportStats` is unchanged. The next core-specific counter is a new name, not a new level.
- The same bump carries the storage capability (section 4.2): its id in `rp_jobs.h`, the engine's capability list,
  `SystemBase`'s `storageRootInto` and `storageLabel` (the folder and the title an emulated core's storage has), the
  TS operation table, and `systems.storages(systemId)` and `systems.currentId(id)` on the UI host.

`RP_API_LEVEL` goes from 5 to 6. A pack loads only at exactly its host's level, so every pack is rebuilt at 6:

- Mesen 0.3.0 carries this work, and its index entry is added as 0.2.0's was.
- smsggdj and risa: a patch release each against the new SDK, their index entries, and their `.github/downstream`
  pins moved to the release commits once each cart's CI is green.
- The private dev packs are rebuilt by their own repos' CI.

## 4. The UI

### 4.1 The SD card picker (Mesen's UI half)

A `system.settings` builder in `packages/mesen/ts/ui/index.ts`, drawn for an NES system after its rows:

- `SD Card: <folder>` (the middle of a long path elided; `Scratch` when unset) opens the host's folder dialog
  (`FileBrowserOpts.directory`, starting at the current folder) and sets the `mesen` role's `sdRoot`.
- `Use Scratch SD Card`, shown only when a folder is set, empties it.

`sdRoot` is construct-time, so a pick rebuilds the system under a new id, carrying its battery; a ROM that reads its
card at boot reads the new one. It uses only the existing contract. Tested in `test/menu/leaves.test.ts` (both rows,
the label, and the `setRoleConfig` each sends).

### 4.2 The storage capability

A storage is a file system a node of the running graph reaches: an emulated cart's card, a real cart's card, later any
device's. It is a fourth capability beside memory, sram and rom (docs/modular-graph-phase-c5-design.md section 6),
`rp.system.storage/1`, run through the same job model: `systems.capability(nodeId, op, args, onProgress)`, one job at
a time per device, progress reported as it goes.

| Op | Args | Answers |
|---|---|---|
| `storage.info` | | `{ label, free, hostPath }` (below) |
| `storage.list` | `name` = a folder | `{ name, size, isDir }[]` |
| `storage.read` | `name` = a file | its bytes |
| `storage.write` | `name`, `bytes` | the file written whole, its parent folders made |
| `storage.mkdir` | `name` | the folder made ("already exists" is done) |
| `storage.delete` | `name` | a file or an empty folder removed (the N8's own rule) |

- `storage.info` answers what the Files view titles the storage, its free bytes (`null` when unknown), and the host
  folder behind it (`null` for a device's card).
- Every path is relative to the storage's root, `/`-separated; an absolute path, a `..` part or a NUL is refused at
  submission, so no storage reaches outside its root.
- `rp_job_request` keeps its fields: `name` carries the path, `bytes`/`size` the content. A result a job answers goes
  back as the existing ops' do (a list as `memory.regions`'s, bytes as `memory.read`'s).
- `systems.storages(systemId): Promise<{ nodeId, label, free, hostPath }[]>` lists the storages a system's nodes
  present: it asks `storage.info` of the system's own node (`sys-<id>`) and, when the system drives a cart, of the
  cart's node, and keeps what answers. The shell cannot ask a node's `get_interface`, and `info` is the one question
  every storage answers, so the shell names no platform, core or cart.
- A transfer holds the file in memory, as `rom.upload` does, and refuses one past 256 MB with that reason; a streamed
  copy (a full-length clip) is later work.

Two nodes present it now:

- **Mesen's NES node, while the N8 FIFO role is attached**: the emulated card, the `sdRoot` folder or, with none
  picked, a scratch card of the core's own (each build takes a fresh one, so a rebuild, a reset included, empties it:
  a card worth keeping is a picked folder). The engine answers at once on the control thread through the host's file
  calls; `hostPath` is the folder.
- **The n8 pack's `rp.n8.nes`**: the physical card, as link jobs like `rom.upload` (the link pauses, streaming
  resumes after), through `Edio`'s `listDir`, `readFile`, `writeFile`, `dirMake` and `fileDelete` (`freeSpace` is
  not used: the card's free space is not reported).
  `storage.info` answers at once, from nothing on the card (its label; `free` and `hostPath` null), while the cart's
  link is connected, and refuses `not connected` otherwise: an NES that drives a cart (the default) with none plugged
  in lists no second storage. A listing answers with a game running: the gate's hardware check measured it on the
  lab's N8 Pro, on BlipToaster idle and on nesvj streaming video by DMA, and both games kept running, also through
  the app path's menu probes, so a listing is not refused and is not probed for. Every other operation runs at the
  cart's menu and is refused while a game runs, as the battery jobs are: the n8 pack's own rule is that the host
  reaches the card through the menu's file API, and a running game has no menu, and only a listing was measured safe.
  The menu's rates were measured on the same card: about 1 KB/s reading (4 KB in 4.0 s) and about 1.9 KB/s writing
  (4 KB in 2.2 s), so a large copy off the real card is slow and shows its progress. The physical card's transfers
  are capped at 4 MiB (about an hour at the menu's read rate), a write refused at submission and a read by its
  listing's size before the open, with the reason `the N8's card moves at most 4194304 bytes a transfer (about an
  hour at the menu's measured rate of about 1 KB/s)`; the engine's 256 MiB bound stays for the emulated card.

### 4.3 Side views (RetroPlug's shell)

A third view kind in `@retroplug/ui`'s contract, beside `window` and `tile`:

```ts
/** A view in a grid cell of its own, right after the tile of each system it is open beside. */
export interface SideView extends ViewBase {
  readonly placement: "side";
  /** The systems it is open beside, by the id each had when it was opened; a closed one takes no cell and opens no
   *  session. Per system, so one system's panel opens without the others'. */
  readonly openFor: Readable<readonly number[]>;
}
export type ViewDef = WindowView | TileView | SideView;
```

- The grid's layout (`ui/screens/grid/layout.ts`) places each open side view's cell right after its system's tile, so
  the cell count is the tiles plus the open side views; `SystemGrid.tsx` draws it through a `SideViews` component.
- `openFor`'s ids are followed through `systems.currentId` (`SystemsHost` gains it), so a rebuild (an SD card pick)
  keeps the panel beside the same system.
- The views registry's checks (`ui/contributions/uiRegistries.ts`) take the new placement and refuse a side view with
  no `openFor`; `viewContributions.ts` lists the side views; spec/03's views section describes them.
- Tests: `test/ui/grid-cells.test.ts` (the cell order with one, two and no open side views, and the hit test over the
  cells), the registry's refusals in `packages-generator.test.ts`, and the recorded menu matrix.

### 4.4 Files (RetroPlug's shell)

The first side view, the shell's own `files`, for any system with a storage (`systems.storages()`): its own node's,
and the driven cart's when the system drives one.

- A System menu row `Files...`, shown for a system with a storage, opens it beside that system and gives it the
  keyboard (the menu closes); its own `Close Files` row closes it. Per system, as session state (a project does not
  reopen it). `storages()` is asynchronous and a menu builds synchronously, so the System submenu asks it as it opens
  and the row appears once a storage answers.
- **Input**: the cell's menu takes keys and pad input only while the cell has focus (opened, or clicked); Esc hands
  focus back to play and the cell stays. While it has focus, game input and the app's own key actions are off, as
  they are under the instance menu, so no press reaches both.
- **It is the in-app file browser's listing, shared.** `screens/menu/fileBrowserMenu.ts`'s builder is split into
  `buildBrowseTree(list, dir, mode, actions)`, which the modal picker and this view both call: the same navigation
  (a folder opens, `..` goes up), the same sort (folders first, then files, by name ignoring case), the same path
  joins, rendered by the `Menu` component that already draws inside a tile (`SystemGrid.tsx`). A system with two
  storages starts at a row per storage.
- **In each folder**, above its entries: `Add File...` (the file dialog, then `storage.write` into this folder),
  `New Folder...` (a name prompt, then `storage.mkdir`), `Refresh`, `Open in File Manager` (only a storage with a
  `hostPath`) and the free space.
- **On a file**: `Copy to Computer...` (a save dialog named as the file, then `storage.read` and `files.writeFile`)
  and `Delete File` (a confirm, then `storage.delete`). **A folder** opens on its row (a row with two actions would
  need a submenu for every folder); inside it, `Delete This Folder` (a confirm; an empty one only, and the refusal
  says so).
- A job in flight shows as a row with its progress and blocks a second action on that storage; a refusal or failure
  shows its reason in the row until the next action.
- It re-lists on entering a folder, on `Refresh` and after an action. A storage with a `hostPath` (the emulated card)
  also re-lists about once a second while shown, so a clip a host tool writes appears on its own; a device's is never
  polled, to keep its USB link quiet.
- Tests: `buildBrowseTree`'s unit tests (both modes, the action rows by storage kind), the modal picker's existing
  cases unchanged, and `test-ui/files.test.ts`: an NES on a fixture card, the view opened, every action run against
  the emulated card and checked on disk, then a new card picked and the view checked to follow the rebuilt system.

### 4.5 What Mesen and the n8 pack contribute

- Mesen: the picker (4.1) and the storage on its NES node (4.2). No view of its own.
- The n8 pack: the storage on `rp.n8.nes` (4.2), tested over `FakeN8` in `[cart-jobs]` (each op, a refusal while a
  game runs, a path outside the root refused, a job's progress), and its card submenu unchanged.

## 5. Order and repos

1. RetroPlug-mesen, on a branch: the core hook, the FIFO's PRG backing and bus model, `coreCountersInto`'s override,
   the picker and the NES node's storage, against an SDK built from the RetroPlug branch below.
2. RetroPlug `feature/modularize`: the level bump, `CoreCounter` and `getCoreCounters`, the storage capability and
   `systems.storages()`, the n8 pack's storage, side views, `buildBrowseTree` and Files, the spec updates, and the
   `packages/mesen` pointer at the Mesen branch.
3. Mesen 0.3.0 released from that branch merged, and its index entry; then smsggdj's and risa's patch releases at
   level 6, their index entries, and their downstream pins.

## 6. Gate

- `build.yml` green on every leg with the new `packages/mesen` pointer and the moved downstream pins.
- The NES goldens unchanged, and risa's full run on `linux-x64-gnu13` passing at the new Mesen.
- The bus model needs no hardware run: it describes what was measured on the console. The physical card's storage
  does, on the lab's N8 Pro (BlipToaster booted, never `n8-midi.nes`), through the app's own job path (a CLI session
  that places an NES driving the cart and runs the cart node's storage jobs, as the Files view does; the view's rows
  for a device's card, its progress, refusal and busy rows, are held by files-tree's unit tests, and the mock does not
  drive them):
  - at the menu: the card listed, a file added and read back byte for byte, a folder made, both deleted, and the
    write and read rates of a 64 KB file timed;
  - with a game running: every operation but a listing refused with its reason, the game still running after (a
    video frame);
  - with a game running, a USB listing: measured on the lab's N8 Pro, it answers and leaves the game running, on
    BlipToaster idle and on a streaming nesvj, also through the app path's menu probes. Section 4.2's refusal of a
    listing is lifted, and the rates and the 4 MiB device cap it sets are recorded there.

## 7. Not in this work

- The private dev packs' own changes, which happen in their own repos.
- `feature/nesvj-2` itself stays as it is: superseded, not merged.
- The rest of the capability split (spec/07, P7), which would make `coreCountersInto` a capability; it is not needed
  for one readout.
- A streamed copy past 256 MB, renaming and moving files, and a storage beyond the two N8 cards.
