# The fixture console (`consolefix`)

RetroPlug's own test console: a two-voice square-wave "console" with a 16-byte ROM format of its own, built here as a
pack so a test that needs SOME console pack, or one with a construct-time field, a publishing param or an output split,
does not depend on an outside one. It is not a demo and not the template for an outside pack's author.

It ships nowhere. Its targets are `EXCLUDE_FROM_ALL` (`packages/native/cmake/tests.cmake`), it is in no product list and
it is never staged beside a binary: a test puts `build/packs/consolefix/1.0.0` on its
pack path or loads it with `loadPackNow`. A plain `cmake --build build` does not build it.

`tools/ci.sh <sdk dir> <build dir>` builds the same three packs and the core's Catch2 binary OUT of RetroPlug's tree,
against a pack SDK alone (`sdk/CMakeLists.txt` is that project), and runs the binary and the fixture's CLI cases
(`tools/fixtures/ts-harness-console/tests`) through the SDK's own `retroplug-cli`: `build.yml`'s `sdk-fixture` job runs
it on every build, so a file a pack's build needs and the SDK lacks fails before a merge.

| Piece | What |
|---|---|
| `ConsoleFixture.hpp`, `.cpp` | the core (`ToneSystem`), its build function and the node type `rp.consolefix.tone` |
| `ConsoleFixtureDebug.cpp` | the core's debug target (`ToneDebug`), over a pretend CPU |
| `FixtureCart.hpp`, `.cpp` | the real cart node `rp.consolefix.cart`, its process-wide log, and the bounded byte log |
| `ts/` | the `app` (two roles, a ROM provider), `consoles` (one descriptor), `protocol` (`rp.consolefix.midi`), `ui` (the System submenu's SD Card rows) |
| `cart/` | `consolefix-cart`, a TS-only pack requiring the `fixture` platform, loaded after `consolefix`; two ROMs |
| `roms/` | `tone.rpfix`, `tone-battery.rpfix`, `refused.rpfix`, `tone.labels` (the debug target's labels) |
| `test/ConsoleFixture.test.cpp` | `retroplug-consolefix-test`, the core's own cases |

Power-on state is deterministic: the level starts at 100 and everything else is zero, with no time and no randomness,
so it needs no `RETROPLUG_DETERMINISTIC`.

## The tap

The core has a channel tap whose modes mirror the NES's export modes. Only voices A and B are in the sound (the mix is
`(A + B) / 2`); C, D and E exist only as tap streams, so no recorded sound moves with a mode.

| Mode | Label | Streams | Lanes |
|---|---|---|---|
| 0 | `mix` | Mix (stereo) | `(A + B) / 2` on 0 and 1 |
| 1 | `split` | Voice A, Voice B | 0, 2 |
| 2 | `splitRef` | Voice A, Voice B, Mix ref | 0, 2, 4 |
| 3 | `voices` | Voice A to Voice E (A at the phase, each next one an octave up) | 0, 2, 4, 6, 8 |

A mode wider than the host's lanes writes the mix. `setExportMode` is a store: no allocation, no restart.

## The work RAM and the input

`getMemory(Ram)` is 16 bytes:

| Byte | What |
|---|---|
| 0 | the sounding note |
| 1 | 1 while a note sounds |
| 2 | the live tap mode |
| 3 | the transpose, int8 |
| 4 | the level, percent |
| 5 | the byte length of the last run received, capped at 255 |
| 6 | the count of runs received, mod 256 |
| 7 | the held-button mask (bit n for button n < 8) |
| 8 | the applied gain in dB, rounded and clamped to int8 |
| 9 to 15 | tracker ROMs only: boot latch (9), working song (10 to 15; 15's bit 7 is a groove the core ignores) |

MIDI (`onMidi`) and raw bytes (`pushCoreBytes`) share one allocation-free queue, sized to the midi and bytes inputs'
capacities and consumed when the block runs: the runs are sorted by frame (stably) and parsed message by message, so a
run of several messages sounds each. A flushing push empties the queue first, MIDI included, and a run that does not fit
is dropped whole. `inputAccepted()` and `inputDropped()` count the bytes and presses the queue took and refused.
Button 0 is audible: down re-opens the gate on the last note from phase 0, up closes it; any other button is
counted and does nothing. `gainDb()` reads back the dB `setGainDb` last applied.

## The card and the expansion volume

`sdRoot`, a `consolefix` role field kept only when a config sets it and construct-time on the node, is the folder the
core reports as its storage ("Fixture Card"); the UI half's "SD Card: ..." row picks it and "No SD Card" clears it,
each rebuilding the system. `expansionVolume`, kept only when a config sets it (whole percent, 0 to 200), is a param of
both `rp.consolefix.tone` (which ignores it: the fixture has no expansion chip) and `rp.consolefix.cart` (which logs
it), since buildGraph gives a driven cart its system's own value. A config with neither moves no document.

## The speed knob

`pace` is the console's speed knob (`ConsoleDescriptor.speedKnobs` in `ts/consoles.ts`), so the shell's whole `auto`
path has a vehicle with no outside pack. The `consolefix` role keeps it only when a config sets it (`auto`, `exact` or
`fast`), so no existing config moves; an absent field reads as `auto`. The graph build resolves `auto` per host
(`packages/retroplug/src/graph/speedKnobs.ts`): `fast` under `retroplug-sdl --perf-defaults`, `exact` everywhere else
and in every offline render. The node takes `exact` or `fast`, live, and refuses `auto`. The core records it
(`ToneSystem::pace()`) and reports it as the counter `consolefix.pace` (0 exact, 1 fast); neither value changes
anything it renders.

## The real cart

`rp.consolefix.cart` is the fixture console's stand-in for `rp.n8.nes`, so the shell's half of a real cart's path holds
end to end with no Mesen and no N8. The N8's `RealCart` is registered for the `nes` platform alone, which only a NES pack
registers, and the only emulated FIFO its bytes are held against is that pack's. The shell's half is generic though:
the `RealCart` registry (`ConsolesContribution.realCarts`), the platform's `realCartOptOut` field, `drivenCartSystem`,
`buildGraph`'s fan-out of each protocol node's `midi` and `bytes` to `cart-<id>`, and the planner. A cart on the
`fixture` platform runs exactly that.

- **The node** takes the inputs `rp.n8.nes` takes (`midi` and `bytes`) and its `expansionVolume` param, renders nothing,
  appends what each input carries to `rp::consolefix::fixtureCartLog()` and keeps the param's latest value there
  (`expansionVolume`, NaN until one arrives). The log holds the cart's midi, bytes and expansion volume behind a mutex
  (`clearFixtureCartLog()` empties it; one log per process, as a document places one cart at most). A `midi` message
  longer than `MidiEvent::kDataSize` is filed under `bytes`, as the system node hands it to `pushCoreBytes`, so the
  cart's two logs line up with the system's two by construction.
- **The emulated FIFO's log** is `ToneSystem::acceptedMidi()` and `acceptedBytes()`: the bytes `onMidi` and
  `pushCoreBytes` took, each in arrival order and before any parsing (a byte the core ignores still counts, as the N8
  FIFO counts its bytes). Each keeps `kLogCap` (65536) bytes and counts the rest (`acceptedMidiOver()`,
  `acceptedBytesOver()`). Read them after the engine has stopped: the audio thread appends.
- **`driveRealCart`** is the platform's opt-out (`realCartOptOut` in `ts/consoles.ts`), kept by the `consolefix` role's
  `parse` when it is a boolean and written nowhere else, so no existing config moves.
- **No shipped half registers the `RealCart`.** Shipped, the cart would be committed by `_trackfix.ts` in every pure file
  and by the pack in every native and UI fixture run, and a configless system would gain a cart. A test commits
  `{ platform: "fixture", cartNode: "rp.consolefix.cart" }` itself: `build-graph-role-goldens.test.ts` does, for its
  `fixture/real-cart` row (two trackfix systems, the first with `driveRealCart: false`, so `cart-2` is placed), and
  `BuildGraphGoldens.test.cpp` plans that row driven, then holds the cart's `midi` and `bytes` logs to the system's
  accepted logs byte for byte (both must be non-empty, neither past the cap).

## The ROM

16 bytes: `"RPFX" 0x1A`, version (1 builds; anything else is refused), flags (bit 0 = battery, bit 1 = tracker), 0, then
an 8-byte ASCII title. The four ROMs are written with this command, and the committed bytes are its output
(`tone-ring.rpfix` is the one a ROM provider attaches the `consolefix-ring` audio insert to, so no other ROM's role
list carries it):

```sh
printf 'RPFX\x1a\x01\x00\x00TONERING' > roms/tone-ring.rpfix
printf 'RPFX\x1a\x01\x00\x00TONE    ' > roms/tone.rpfix
printf 'RPFX\x1a\x01\x01\x00TONEBATT' > roms/tone-battery.rpfix
printf 'RPFX\x1a\x00\x00\x00REFUSED ' > roms/refused.rpfix
```

The cart's two ROMs (`cartfix.rpfix`, `cartfix-battery.rpfix`) are written at build time by
`cart/tools/make-rom.mjs` (`--battery` sets bit 0, `--tracker` bit 1), and its pack build stages them into `roms/` with
the fixture's `LICENSE` (no ROM of the cart is committed).

### Tracker ROMs

A ROM with flags bit 1 behaves as a tracker cart does, and nothing else changes for a ROM without it:

- **A boot latch.** RAM byte 9 reads 0 from construction until the end of the block in which the core's frame count
  reaches `kTrackerBootFrames` (9600); then the core zeroes RAM bytes 10 to 15 (a blank working song, as a cart's
  `song_new` does, so a write inside the window is erased) and sets byte 9 to 1. The check is at a block's end, so a
  render sees the same flip at every pull size.
- **Button 0 is a play toggle.** With the gate closed and `RAM[15] & 0x7f` non-zero, a press opens the gate on that note
  (no MIDI); a press with the gate open closes it; a release does nothing. With no song a press sounds nothing.
- **The song owns its voice while it plays.** The toggle's play state is its own: RAM byte 1 is that state for a tracker
  ROM (not the gate), and while it is on a MIDI note-on neither retunes the voice nor closes it and a note-off leaves it
  open, so a host sync's metronome is silent under a playing song. With the song stopped MIDI sounds as for any ROM.
  The play state rides bit 1 of the state's byte 13 (a plain `RPFXST01` record's gate is read as the play state).
- **The battery is the cart's alone.** The core writes none of it: no note-on count, from the toggle or from MIDI, as a
  real tracker's Play writes no save. MIDI note-on and note-off otherwise act as for any ROM.
- **The state is `RPFXST02`, 68 bytes**: the 64-byte record and the frame count, LE32 at 64, saturating. Loading a
  64-byte `RPFXST01` state takes the count as 9600 when RAM 9 is 1, else 0. Every other ROM keeps the 64-byte
  `RPFXST01` record.

Bytes 10 to 15 of the RAM are the cart's (the working song); the core never writes them after the latch.

A trackfix ROM's title is its build marker (the provider matches the `TRAKFIX` prefix): `TRAKFIX0` is the build its
integration does not support, so the shell greys the Trackfix submenu out as `Trackfix (Unsupported Version)`.

trackfix's app half also registers tracker's NES DMC kit format under its own id, the shell's pack-registered kit format
(`test-native/trackfix-kit`).

## Build

```sh
node scripts/cmake-build.js retroplug-consolefix-pack retroplug-consolefix-cart-pack retroplug-consolefix-test
build/bin/retroplug-consolefix-test
```

## The state ceiling, the debug target and the ROM name

`stateSnapshotSize()` is a ceiling, `kStateCeiling` (512 KiB, above a Game Boy's state); the live state stays the
64-byte `RPFXST01` record (a tracker ROM's is the 68-byte `RPFXST02`). The core keeps the request's ROM name as
`romName()`, in its own heap block when the name is long.

`debugTarget()` is a whole `IDebugTarget` over a pretend CPU whose payloads are heap-sized, so a test that counts what
crosses a pack's boundary has blocks to count. The program is the ROM's 16 bytes; the program counter steps once per
rendered block and once per `stepInstruction()`, modulo 16. The registers (`pc`, `note`, `gate` and one with a long
name), `getProgramCounter`, `readCpuByte`, `stepInstruction` and `drainCoreBytesInto` are the system's; labels come from
`roms/tone.labels`. The block thread's halves (the profile counters, a 64-line trace ring, 16 events) are fixed-size and
allocate nothing; the core-bytes echo is an arena reserved at construction, drained under a mutex.
