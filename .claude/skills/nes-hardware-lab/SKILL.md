---
name: nes-hardware-lab
description: >-
  Control the physical NES + Everdrive N8 Pro wired to this dev container, and run code on the
  real console. Use whenever the task involves the REAL hardware (not the emulator): load / boot /
  live-patch a .nes ROM on the N8 over USB, read a running game's live state (APU/PPU/CHR/save),
  record the NES audio off the Zoom L6 capture interface, grab NES video frames off the USB capture
  card, or power-cycle the console via Home Assistant. Triggers on "on the real NES/N8", "load a ROM
  on hardware", "record the NES audio", "screenshot/grab the NES screen", "power-cycle the console",
  "is it actually playing on hardware".
---

# NES hardware lab

A real NES with an Everdrive N8 Pro cartridge is wired to this container. Four things are passed
through and controllable from the shell:

- **N8 over USB** - load/boot/patch ROMs and read live game state (`retroplug-cli` / `retroplug-n8-hwtest`).
- **Audio** - the NES analog output is captured by a Zoom L6 USB interface (ALSA `hw:L6`).
- **Video** - the NES video feed is on a USB capture card (`/dev/video0`, V4L2).
- **Power** - the console's mains plug is a Home Assistant switch (`/workspaces/.nes-power.sh`).

You can't see or hear the console directly - **capture audio/video to observe it**. When you claim
something plays or shows on screen, back it with a recording/frame, not an assumption.

The rig is shared by the **RetroPlug** and **BlipToaster** dev containers - both pass the same four
devices through, and both see the same `/workspaces` mount (so the power script and its token are
already there). Only the binary location differs; see [Prereqs](#0-prereqs).

> **NEVER use Python. Under any circumstances.** No `python`/`python3`, no numpy, no venv, no inline
> `-c` snippets - not for audio analysis, not for MIDI bytes, not for "just a quick check". Everything
> here is `retroplug-cli` plus ordinary shell tools (`arecord`, `ffmpeg`, `dd`). If a measurement
> looks like it needs Python, it needs a `retroplug-cli` subcommand instead - see
> [Adding a measurement](#adding-a-measurement) for how, from either repo. That keeps every hardware
> measurement reproducible, reviewable and shared with the emulator-side tests.

## 0. Prereqs

This skill works from **either** repo on this machine, and the only difference is where the two
binaries come from. Set `RPBIN` once and every command below is copy-pasteable:

| you are in | binaries | how to get them |
|---|---|---|
| a **RetroPlug** worktree | `build/bin/` | `./build.sh`, plus `cmake --build build --target retroplug-n8-hwtest -j$(nproc)` (it's `EXCLUDE_FROM_ALL`) |
| the **BlipToaster** repo | `retroplug-cli/bin/` | prebuilt + gitignored; populate from a RetroPlug checkout with `tools/sync-cli-to-bliptoaster.sh`. **That image has no C++ toolchain - you cannot build them here.** |

```sh
RPBIN=build/bin            # RetroPlug worktree
RPBIN=retroplug-cli/bin    # BlipToaster repo
```

- Both binaries auto-detect the N8 (VID:PID `38df:0017`), so `--serial` is usually optional; pass
  `--serial /dev/ttyACM0` (or your N8 node) if auto-detect fails.
- **"no Everdrive N8 Pro found" while `lsusb` lists `38df:0017`** means the container has no device
  node, not that the N8 is gone. RetroPlug's container does not pass the devices with `--device`; its
  postStart `hw-usb-perms.sh` mknods whatever the host has, ONCE. So a power-cycle that re-enumerates
  the N8 after the container started leaves no `/dev/ttyACM*` (the capture card and the L6 can go the
  same way). Re-run `bash .devcontainer/hw-usb-perms.sh` from the RetroPlug repo - no rebuild - and
  `n8-load --info` answers again.
- On boot the N8 sits at its **file-browser menu**; no game auto-runs. `n8-load` boots one.
- **The N8 serial is exclusive.** Both dev containers pass `/dev/ttyACM0` through, but only one
  process can hold it. `Edio: serial read timeout` can therefore also mean "the other container is
  driving the N8", not just "a game is running".

## 1. Power (Home Assistant)

`/workspaces/.nes-power.sh {status|on|off|reset [secs]}`

- `reset` cycles the plug (off, wait, on). After a reset the N8 takes **~30 s** to reach its menu -
  `sleep 35` before talking to it. The N8's USB re-enumerates on power, so a stale `/dev/ttyACM*`
  node may change (auto-detect handles it).
- Use `reset` to recover a **wedged/crashed game** or a **dirty N8 menu** (see the OOM gotcha below).
- The HA token lives at `/workspaces/.ha_token` and is a **secret** - never print or commit it; the
  script reads it for you.

## 2. Run code on the NES (Everdrive N8 over USB)

`$RPBIN/retroplug-cli n8-load [options] [<rom.nes>]` drives the N8's on-device menu to load + boot a
ROM. The N8 firmware parses the iNES header and sources the mapper core from its own SD card.

- **Boot a local ROM:** `$RPBIN/retroplug-cli n8-load path/to/game.nes` (uploads to `usb-games/` and
  boots). From BlipToaster the ROM is `build/bliptoaster.nes` or a mapper variant
  (`make MAPPER=s5b clean all` -> `build/bliptoaster-s5b.nes`).
- **Boot a ROM already on the SD:** `n8-load --sd-path usb-games/game.nes`.
- **Device info:** `n8-load --info` (serial, firmware, form factor, flash, voltages) - a quick "is
  the N8 alive over USB" check.
- **List / read / write SD files:** `--ls <dir>` (use `/` for root), `--get-file <sd-path> <local>`,
  `--put-file <local> <sd-path>` (creates parent dirs; the way to put a DATA file on the card - `--srm`
  goes to the fixed 64 KB per-game save slot), `--mkdir` / `--rm`, `--df`
  (free space), `--mkdir <path>`, `--rm <path>` (permanent).
- **GOTCHA - dirty menu OOM:** if a load fails with "out of memory", the menu heap is dirty from a
  prior failed load -> **power-cycle** (`nes-power.sh reset`) to a fresh menu and retry.

### Observing / introspecting a running game

A game must be running for these (the sniffer is off at the menu).

> **Reading CART memory takes the bus off the console.** Anything touching PRG / CHR / SRM
> (`--dump-chr`, `--patch-chr`, `--patch-prg`, `--dump-sram`, `--show-song`, and `hwtest
> peek/poke/memwr` at those addresses) is a USB DMA, and the FPGA hands that memory controller to
> the DMA for the whole command - the console loses the chip meanwhile, and the PPU reads `0x00`.
> A timing-sensitive game may not survive it: measured on a mapper-30 CHR-RAM ROM, a single
> **16-byte** read wedges it until a power-cycle (an NROM CHR-ROM game is unaffected). Chunking does
> not help - 40 one-byte reads wedge it too.
>
> Reads of the **system region** (`0x1800000`+: config, sniffer, FIFO) are not a DMA and never touch
> the cart bus, so `--sniff` and `--info` are always safe. **Poll a running game with `--sniff`, and
> observe it on the video capture card** - neither perturbs it. If you must dump cart memory, expect
> to do it once and then power-cycle.

- **Live APU/PPU/OAM state:** `n8-load --sniff` (decoded) or `--sniff-raw <file>` (raw 512 B). This is
  the ground-truth of what the game is actually driving - use it to confirm a note is playing, a
  register is set, etc., independent of the audio/video capture.
- **Menu screenshot over USB:** `n8-load --screenshot <out.png>` (only while the **menu** is showing;
  for a running game use the video capture card instead - see below).
- **Cart configuration:** `--sniff` also prints what the FPGA is configured for - mapper index,
  PRG/CHR/SRAM sizes, mirroring, and whether **CHR is RAM or ROM**. That last one decides where the
  game's tiles physically live, so check it before reasoning about any CHR read.
- **Graphics:** `--dump-chr <out.png>` (the 8 KB bank the PPU is fetching *right now*; add
  `--color [--palette N]` for real colours), `--patch-chr <hexoff> <file>` (live-patch graphics at
  an offset into that same bank, shows next frame). Both need a **running game** - at the menu the
  CHR chip holds the N8 OS font, and `--dump-chr` errors rather than hand it back. On a multi-bank
  cart the bank is read from the live mapper registers; if that mapper isn't decoded yet, the
  command says so and you pass `--chr-bank <n>` (which also reaches the banks that aren't on
  screen). A CHR-RAM cart's RAM is NOT at `ADDR_CHR` - it is at `+0x400000`, the upper 4 MB of the
  chip - which the tool now handles; the decode lives in RetroPlug's
  `packages/n8/ts/mapConfig.ts`.
- **Code:** `--patch-prg <hexoff> <file>` live-patches PRG (a bad patch crashes the game ->
  power-cycle to recover). `--savestate <sd-path>` decodes a full N8 save-state.
- **Saves:** `--dump-sram <file>` reads cart battery RAM; `--srm <save.srm>` restores one on boot.

### Low-level access (`retroplug-n8-hwtest`)

`$RPBIN/retroplug-n8-hwtest <peek|poke|read|write|vramdump|sniff|memwr|fifowr|fiford|info|fstest|link|linkdbg|timing>
<addr|path|count> [len|byte|dest] [port]`
- `dump <rom-name> <dest.srm>` / `restore <rom-name> <save.srm>` - the cart's battery file through the same
  `N8Host` job path the cart node reaches (the UI's cart menu does this), so the cart must be at its menu.
  `<rom-name>` is a bare file name, not a path: it names the ROM whose `EDN8/gamedata/<name>/bram.srm` is the file.
- `load <rom.nes>` - upload + boot a ROM through the same job path (the cart must be at its menu).

Direct device memory + FIFO. Key N8 addresses: PRG `0x0000000`, CHR `0x0800000` (CHR-**RAM** carts:
`0x0C00000`), cart battery RAM `0x1000000`, mapper-config block `0x1800020` (16 B, read/write),
live sniffer region `0x1802000`, cart FIFO `0x1810000` (a running ROM reads it at `$40F0/$40F1`).
- `peek <hexaddr> <len>` / `poke <hexaddr> <byte>` - read/write device memory. The address is
  **hex**, with or without an `0x` prefix (it used to parse base-0, so a bare `1800020` silently
  read decimal `0x1B7754` and came back as bus noise - that is how the config block got written off
  as write-only). `len` and `byte` are still base-0, so decimal unless you prefix them.
- `memwr <hexaddr> <file>` - write a file's bytes to an address, **with a readback verify** (for
  live-patching CHR/PRG).
- `fifowr <file>` - push bytes into the cart FIFO. Use this, NOT `memwr 0x1810000`: `memwr` always
  verifies by reading back, and a FIFO is drained by the NES, so that verify can never pass.
  (`n8-play file:<path>` / `raw:` / `sysex:` do the same from the scripted tool, so a check that
  mixes notes and raw bytes is one command.)
- `fiford <count> [timeout-ms]` - read the other direction: bytes the running ROM sent host-ward
  with `CMD_USB_WR`, which the MCU forwards straight out of the USB port. The cartridge **can** talk
  back (fifo_b in `edn8-pro-pub` `fpga/base_sv/base_io.sv`; the ROM sees its empty flag as `$40F1`
  bit 6, `FIFO_ARM_RXF`) - so a host streaming data in can pace itself to what the ROM actually
  consumed rather than guessing at a safe rate. Unlike every other op this does **no handshake**:
  `connect` starts with a `flushInput` that would throw away bytes the ROM had already queued, so a
  wrong port times out instead of reporting "no device". Develop against the emulator first - the
  same bytes come out of `backend.drainCoreBytes(id)` there.
- `read <sd-path> <local>` / `write <local> <sd-path>` - pull a file off the SD card, or put one on
  it (creating parent dirs). `write` is how a data file gets onto the card; `retroplug-cli n8-load
  --put-file <local> <sd-path>` is the same thing from the scripted tool. Neither needs a reboot.
- `sniff` / `info` - same data as the CLI, bare.

## 2b. Drive a ROM with MIDI (`n8-play`)

`$RPBIN/retroplug-cli n8-play [--serial <port>] [--exp-vol <0-255>] <step>...` plays a **scripted** MIDI
sequence into the cart FIFO, so a BlipToaster check is one reproducible command with no controller
attached. (`n8-bridge` is the live twin, and needs a real MIDI input port.)

Steps are 1-based on MIDI channel, matching the BlipToaster monitor's `CH` column:
`on:<ch>:<note>[:<vel>]`, `off:<ch>:<note>`, `cc:<ch>:<num>:<val>`, `wait:<ms>`, plus raw bytes:
`raw:<hex,...>` (verbatim - `raw:ff` is the panic byte), `sysex:<hex,...>` (a 7-bit payload wrapped in
F0..F7), `file:<path>` (a file's bytes, what `retroplug-n8-hwtest fifowr` sends).

```sh
# hold a 2 s A4 on the S5B's Square A with the hardware envelope on
$RPBIN/retroplug-cli n8-play --exp-vol 128 cc:6:29:80 cc:6:28:64 cc:6:20:127 on:6:69 wait:2000 off:6:69
# N163 build: hold a note, then (from the SAME command) upload a flat wave over SysEx and restore the bank
$RPBIN/retroplug-cli n8-play --rom build/bliptoaster-n163.nes on:6:57 wait:2500 \
    sysex:7d,42,01,00,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08,08 \
    wait:2000 sysex:7d,42,02 wait:2000 off:6:57
```

- **`--exp-vol` is REQUIRED for expansion audio** (VRC6 / VRC7 / N163 / S5B / MMC5). It writes the
  FPGA master volume (`0x1800023`, 0 mute / 128 unity / 255 2x), which the N8 mixes expansion audio
  through. Get it wrong and every expansion voice is silent no matter how correct the ROM is - a
  trap that reads exactly like a chip bug. Write-only and live-only (applies to the running cart).
  `--rom <rom.nes>` (the ROM that is running) defaults it to 128 when the mapper carries expansion
  audio (5, 19, 24, 26, 69, 85); with neither flag the run WARNS that the register was left alone.
- **Nothing is reset between invocations**: a note held by one `n8-play` keeps sounding through the
  next, so a check can hold a note with one command and push a SysEx or start a capture with another.
- BlipToaster **drops its first MIDI message after boot**; `n8-play` sends a priming CC automatically
  (`--prime off` to skip - do skip it on a follow-up call while a note is held).
- **Confirm receipt independently of audio:** grab a video frame while a note is held. The BlipToaster
  monitor lights the channel's note dot and shows `KEY`/`LEVEL`, which proves the FIFO -> parse path
  worked even when you hear nothing.

## 3. Capture the NES audio (Zoom L6)

The NES analog audio is on the **Zoom L6** USB interface: ALSA card `hw:L6,0`, format **S32_LE**,
**48000 Hz**, up to **12 channels**. Two SEPARATE feeds are wired:

| capture channel | carries |
|---|---|
| **ch3** | the **2A03**'s first output pin: **pulse 1 / 2** |
| **ch4** | the **2A03**'s second output pin: **triangle, noise, DMC** (a triangle note leaves ch3 at its floor - verified 2026-09-05) |
| **ch5** | the **expansion audio** (VRC6 / VRC7 / N163 / S5B / MMC5, off the N8) |

**Look at ch5 for expansion chips.** They are NOT mixed into ch3 - an expansion note reads as pure
silence on ch3 while sitting at a healthy level on ch5, which looks exactly like "the chip is broken"
and is not. Idle levels tell the channels apart: ch3/ch4 rest at ~-76 dBFS, ch5 at ~-80 dBFS, and a
genuinely unconnected input sits near -107. When unsure which feed a voice is on, run
`analyze-capture` with NO `--channel` - the survey shows every channel at once and the answer is
obvious.

The L6 offers **only `S32_LE` and `FLOAT_LE`** - `S16_LE` fails with "Sample format non available".
Record a few seconds while something plays, then measure it with `analyze-capture`:

```sh
arecord -D hw:L6,0 -f S32_LE -r 48000 -c 12 -d 5 /tmp/nes.wav
$RPBIN/retroplug-cli analyze-capture /tmp/nes.wav                    # level survey of all 12 channels
$RPBIN/retroplug-cli analyze-capture /tmp/nes.wav --channel 3 --expect-hz 440
$RPBIN/retroplug-cli analyze-capture /tmp/nes.wav --channel 5 --trim 3.2:5.0   # one window, not the whole capture
```

`analyze-capture` reports level, fundamental (`detectPitch`, with cents error vs `--expect-hz`), a
short-time **envelope** (min/max/swing over the sounding part), and `--band lo:hi` energy. It shares
RetroPlug's DSP helpers (`packages/retroplug/cli/pitch.ts`, `cli/spectral-metrics.ts`) with the
emulator-side tests, so a hardware number is comparable with a rendered one.

- **The envelope swing is the point for hardware-envelope chips.** A flat tone and one pulsing under
  the Sunsoft 5B's envelope generator have the SAME rms - only the swing separates them.
- **A silent capture reads as ~-76 dBFS** on ch3/ch4 (the real analog noise floor with the console
  idle); genuinely unconnected inputs sit near -107. So "-76" means connected-but-silent, and the
  default `--floor -70` treats anything above it as sounding.
- **The pitch is gated on that floor.** The detector always finds something - an idle ch3 used to come
  back as "750 Hz, confidence 1.00" (2026-09-05) and made a triangle look like it was on the wrong
  input. A window under `--floor` now prints `pitch: silent` and the detector is not run; confidence
  says nothing about level, so read the rms line first either way.
- To record and drive at once, background the `arecord` and give it ~0.5 s before `n8-play`.

**Verification discipline:** a real NES tone TRACKS what you play - if you inject different
notes, the measured pitch must move. A fixed tone that doesn't change with input is a capture
artifact or a stuck note, NOT proof the game is playing. Cross-check pitch against `--sniff`
(the APU timer): `f = 1662607 / (16 * (timer + 1))`, because **this console is PAL**.

> **This console is PAL: pass `--pal` to `--sniff`.** The sniffer cannot tell the region, and without
> the flag the APU timers decode at the NTSC clock (`decodeSniffer()`'s default,
> [packages/n8/ts/sniffer.ts](../../../packages/n8/ts/sniffer.ts)), so the Hz read ~7.6% HIGH: a capture
> measuring 440 Hz against a sniff reading 474 Hz is **agreement, not a tuning bug** (474 x
> 1662607/1789773 = 440.3). `n8-load --sniff --pal` decodes at 1.6626 MHz and prints which clock it used;
> without `--pal` the output reminds you.

## 4. Capture the NES video (USB capture card)

The NES video is on a UVC USB capture card at **`/dev/video0`** (YUYV, 720x576 @ 25fps and
720x480 @ 30fps). Grab a frame to see the current screen (menu or game):
```sh
$RPBIN/retroplug-cli grab-frame /tmp/nes.png        # PAL 720x576, keeps the 30th frame, checks it is not black
```
Read `/tmp/nes.png` to see the N8 menu or the running game. Use this to confirm a ROM booted, read
on-screen text, or watch a game's state. (`/dev/video1` is the same card's second node.)

**Why a subcommand and not `-frames:v 1`:** the card's first frames after the device is (re)opened - and
for a while after a power-cycle - come back as flat black (every pixel luma 16) with no error, which is
indistinguishable from a console showing nothing. Three "black screen" boots on 2026-09-04 were this
artefact; the ROMs were fine. `grab-frame` runs ffmpeg for a run of frames keeping only the last
(`-frames:v 30 -update 1`), then DECODES the PNG and measures it: a flat-black result is retried with a
longer run and, if it stays black, reported as `WARNING: ... flat black` rather than handed back as the
screen (`--fail-on-black` makes that exit 1). The raw ffmpeg line it wraps, if you need it:
`ffmpeg -y -f v4l2 -standard PAL -input_format yuyv422 -video_size 720x576 -i /dev/video0 -frames:v 30 -update 1 /tmp/nes.png`.

## 3b. The Pico box (standalone MIDI to N8, no PC)

`pico/n8-host` is a Pico 2 that boots a ROM through the N8 menu and forwards MIDI to the cart FIFO
by itself. Its firmware is C++ on the N8 pack (`packages/n8`), so it runs the SAME Edio as
`retroplug-cli`'s n8-* tools; `pico/n8-host`'s README has the box's behaviour (LED, watchdog, ROM
staging, the SysEx `7D 50` pick). Notes for running it:

- **The N8's USB belongs to the Pico while a box test runs** (the SD card is reachable only through
  it), so no CLI session may hold the port at the same time. Drive it only through `pico/n8-host`'s
  scripts, from that directory (`cd` in a subshell): `./loop.sh --rom
  /workspaces/bliptoaster/build/bliptoaster.nes --until 'booted by the Pico' --fail "no 'k'|FAILED"`
  (stages the ROM, builds, flashes over SWD, power-cycles the NES and watches the console),
  `./stress.sh --rom /workspaces/bliptoaster/build/bliptoaster.nes` (a MIDI flood through the Pico,
  counters and latency) and `./faults.sh --rounds 8` (random NES power cuts, each round must boot
  again and play an A4). The Debug Probe and its console (`/dev/ttyDbgProbe`, 115200) are the
  Pico's; the lab's power rules above apply to the NES.
- **Box tests boot BlipToaster, never `n8-midi.nes`.** Stage the ROM with `--rom <file.nes>` (it is written into the
  Pico's flash and copied to `usb-games/pico/<name>.nes`). `n8-midi.nes` is the older MIDI ROM (it drops its first
  message, hangs on a Launchpad's flood and is broken on ch2). A bare flash with no `--rom` boots `N8_ROM_PATH`,
  `usb-games/bliptoaster.nes` by default: whatever build the card holds there, not the one under test.
- **The boot line to match.** The console prints `[n8-host] USB host up (PIO-USB D+=GP2, D-=GP3)
  ...`, then `[host] plan loaded: 3 nodes, <N> of 65536 arena bytes, 48000 Hz, 256 frames a block` (N near 57,150), a
  `[host] node ...` line per node (three spaces after `[host]`), `[host]   pack n8, 32016 bytes` and, after
  the first block, `[host]   pack n8: heap <X> of 24576 bytes in use after the first block; the load took <us>
  us and the first block <us> us` (X near 11,600, about 10.7 ms and 1.0 ms): the box runs its bridge as a built-in plan,
  and its MIDI policy is a TypeScript node on MicroQuickJS, so a node that faults prints `[host] node ... faulted` and
  its words on the next `[host]` line (a refused plan prints `the built-in plan was
  refused` and forwards nothing), and a good boot ends `[n8-host] usb-games/pico/bliptoaster.nes booted by the
  Pico - no PC used.`, about 12 s after the reset from the saved choice with the CRC skip (`[box]
  already on the SD ... - no upload`), an upload adds about 5 s for a 290 KB ROM. At every connect the console also
  prints `[n8-host] cart link: expansion volume 128 written (reads back 128)` (the register is 128 on every game, not
  the N8 OS's 129-130); a volume write that did not go through prints `expansion volume N: write did not go through,
  trying again each second`, which the fail pattern does not match. The pass pattern is `booted by the Pico`; fail on
  `no 'k'` or `FAILED`, and on `the built-in plan was refused`. The firmware's build needs the desktop's
  `retroplug-export-plan` brought up to date first (`cmake --build build --target retroplug-export-plan-current
  -j$(nproc)`, which also stamps it for `loop.sh`'s staleness check; `loop.sh` reads `RP_DESKTOP_BUILD_DIR`, default
  `build/`, and refuses one configured from another checkout).
- **Read `[stats] lat=` per window.** The figure is the last window's average and maximum in us, not
  cumulative: the final line's 10 ms is the recovery window and the window holding a 40-byte SysEx peaks near 21 ms
  (the SysEx is about 13 ms on the wire; since E3 a SysEx is timed from its F7, so expect that window lower). Isolated
  notes sit near 0.6 to 0.7 ms average and 1.1 to 1.17 ms worst since E4's script node (E3: 0.6 / 1.1; a worst past
  about 1.2 ms, or an average past about 0.78 ms, is a regression, the worst being the primary signal since averages
  vary about 0.19 ms from run to run: two of the final gate's nine runs averaged 0.785 and 0.788 ms with every worst
  under 1.17 ms, and passed; an isolated 8 to 12 ms worst is the `[stats]` print's stall). `[stats]` also
  carries `linkfull=` and `skipped=`
  (`skipped` is frames the block driver dropped past its carry of four blocks, cumulative since boot: a boot or a
  recovery adds hundreds of thousands and each stress rerun about 150 to 1,100, so judge it by its growth across a
  case, which `stress.sh` does not do; `linkfull` stays 0), and `filtered` counts what the plan's policy node dropped
  (aftertouch, system common, real time) among other things.
- **`pnpm device:box` needs no hardware**: it proves the firmware links under the heap/exception/RTTI trap and is CI's
  check; the scripts above are what prove it behaves.

## Typical loop

1. `/workspaces/.nes-power.sh reset` -> `sleep 35` (fresh menu).
2. `$RPBIN/retroplug-cli n8-load game.nes` -> ROM boots on the real NES.
3. Grab `/dev/video0` frame to confirm it's on screen; `--sniff` for live register state.
4. Background `arecord ... hw:L6,0`, drive it with `n8-play` (MIDI ROMs) or just let it run, then
   `$RPBIN/retroplug-cli analyze-capture <wav> --channel 3`.
5. If it wedges or the menu goes OOM: `/workspaces/.nes-power.sh reset` and retry.

Always take a **known-good control** in the same session before believing a negative. For BlipToaster
that's a 2A03 note (`n8-play on:1:69 wait:2500 off:1:69` -> ch3 should read ~440 Hz within a few
cents): it proves the FIFO, the ROM, the analog path and the capture all work, so a silent expansion
chip is a real finding and not a broken rig. For an **expansion** chip take the control on that side
too - a known-good VRC6 note on ch5 - before concluding a chip is dead.

**Loading a second ROM needs a power-cycle, and no USB command can avoid it.** `n8-load` drives the
N8's file-browser MENU, and a running game isn't the menu: the load fails with `Edio: serial read
timeout (no N8 response)`. That timeout means "a game is running", not "the N8 is broken".
`/workspaces/.nes-power.sh reset` -> `sleep 40` -> load. There is deliberately no `n8-load --to-menu`:
the menu commands (`t`/`n`/`s`/`r`) are answered by the N8 OS, which is not running while a game is,
and the cartridge cannot reset the console - in the N8 Pro FPGA `sys_rst` is DETECTED (the CPU's M2
clock stopping) and only then does it switch to the OS mapper (edn8-pro-pub `var.sv`, `everdrive.sv`).
Writing the OS mapper index into the config block over USB while a game runs would just crash it.

## Adding a measurement

A hardware number that `analyze-capture` / `--sniff` can't produce yet is a **missing
`retroplug-cli` subcommand**, never a Python script. How you add one depends on where you are:

- **In a RetroPlug worktree:** write it as `packages/retroplug/cli/sessions/*.ts`, register it in
  `cli/tools.ts` (the only place a tool is registered), then
  `cmake --build build --target retroplug-cli -j$(nproc)`.
- **In the BlipToaster repo:** you can't - that image carries no C++ toolchain, and the binaries are
  synced artefacts. Do the work on the RetroPlug side (the `cli-debug` skill covers the handoff),
  then re-sync with `tools/sync-cli-to-bliptoaster.sh` and re-run here. **Do not** work around the
  gap with a throwaway script.

Either way the new subcommand is shared with the emulator-side tests, which is the whole point: the
hardware measurement and the rendered one stay comparable.
