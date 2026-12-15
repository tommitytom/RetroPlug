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
| `667c0e978` | side views, and the SD card's file list beside the game | RetroPlug, RetroPlug-mesen |

The work ships as one RetroPlug change on `feature/modularize` plus one Mesen release, at a new API level.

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
- `NesN8FifoRole` installs the hook to its `NesEverdriveFifo` on attach. Without the role there is no hook, so no cart
  but an N8 one can see a difference.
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
- `FilesHost` gains `listDir(dir: string): string[]` (section 4.3), the backend's existing cross-host call, in the same
  bump.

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

### 4.2 Side views (RetroPlug's shell)

A third view kind in `@retroplug/ui`'s contract, beside `window` and `tile`:

```ts
/** A view in a grid cell of its own, right after the tile of each system `when` accepts. */
export interface SideView extends ViewBase {
  readonly placement: "side";
  /** Shown only while true; absent = always. A hidden side view takes no cell and opens no session. */
  readonly visible?: Readable<boolean>;
}
export type ViewDef = WindowView | TileView | SideView;
```

- The grid's layout (`ui/screens/grid/layout.ts`) places a shown side view's cell right after its system's tile, so
  the cell count is the tiles plus the shown side views; `SystemGrid.tsx` draws it through a `SideViews` component.
- A side view addresses its system by the id it was opened with, followed through `systems.currentId`, so a rebuild
  (an SD card pick) keeps it beside the same system.
- The views generator, its golden and `viewContributions.ts` take the new kind; spec/03's views section describes it.
- Tests: `test/ui/grid-cells.test.ts` (the cell order with one, two and no side views, and a hidden one taking none),
  the generator golden, and the recorded menu matrix.

### 4.3 SD Card Files (Mesen's views module)

The first side view, `mesen.sd-card-files`, for an NES system:

- A System menu row `SD Card Files` toggles it, per system, as session state (a project does not reopen it).
- It lists the card's folder, folders first and then files, each by name ignoring case, two levels deep (where a ROM
  keeps its data), hidden names left out, at most 256 entries; it reads through `FilesHost.listDir`, the backend's
  `listDir` (a trailing `/` marks a folder).
- It re-reads the listing every 30 frames while shown, so a file a host tool writes onto the card appears without a
  reopen.
- The listing is plain TypeScript (`ts/ui/sdCard.ts`), tested without a UI; `test-ui/sd-card-files.test.ts` boots an
  NES on a fixture card, opens the view, checks the listing, then picks another card and checks the view followed the
  rebuilt system.

## 5. Order and repos

1. RetroPlug-mesen, on a branch: the core hook, the FIFO's PRG backing and bus model, `coreCountersInto`'s override,
   the picker and the SD Card Files view, against an SDK built from the RetroPlug branch below.
2. RetroPlug `feature/modularize`: the level bump, `CoreCounter` and `getCoreCounters`, `FilesHost.listDir`, side
   views, the spec updates, and the `packages/mesen` pointer at the Mesen branch.
3. Mesen 0.3.0 released from that branch merged, and its index entry; then smsggdj's and risa's patch releases at
   level 6, their index entries, and their downstream pins.

## 6. Gate

- `build.yml` green on every leg with the new `packages/mesen` pointer and the moved downstream pins.
- The NES goldens unchanged, and risa's full run on `linux-x64-gnu13` passing at the new Mesen.
- A real-hardware check is not needed: the model describes what nesvj measured on the console (its
  `docs/audio.md`), and nothing here talks to the device.

## 7. Not in this work

- The private dev packs' own changes, which happen in their own repos.
- `feature/nesvj-2` itself stays as it is: superseded, not merged.
- The rest of the capability split (spec/07, P7), which would make `coreCountersInto` a capability; it is not needed
  for one readout.
