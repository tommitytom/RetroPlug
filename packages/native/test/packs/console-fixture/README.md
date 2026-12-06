# The fixture console (`consolefix`)

RetroPlug's own test console: a two-voice square-wave "console" with a 16-byte ROM format of its own, built here as a
pack so a test that needs SOME console pack, or one with a construct-time field, a publishing param or an output split,
does not depend on an outside one. It is not a demo and not the template for an outside pack's author.

It ships nowhere. Its targets are `EXCLUDE_FROM_ALL` (`packages/native/cmake/tests.cmake`), it is in no product list and
it is never staged beside a binary (not in `retroplug-dev-packs`): a test puts `build/packs/consolefix/1.0.0` on its
pack path or loads it with `loadPackNow`. A plain `cmake --build build` does not build it.

| Piece | What |
|---|---|
| `ConsoleFixture.hpp`, `.cpp` | the core (`ToneSystem`), its build function and the node type `rp.consolefix.tone` |
| `ts/` | the `app` (two roles, a ROM provider), `consoles` (one descriptor), `protocol` (`rp.consolefix.midi`) |
| `cart/` | `consolefix-cart`, a TS-only pack requiring the `fixture` platform, loaded live after `consolefix` |
| `roms/` | `tone.rpfix`, `tone-battery.rpfix`, `refused.rpfix` |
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

## The ROM

16 bytes: `"RPFX" 0x1A`, version (1 builds; anything else is refused), flags (bit 0 = battery), 0, then an 8-byte ASCII
title. The three ROMs are written with this command, and the committed bytes are its output:

```sh
printf 'RPFX\x1a\x01\x00\x00TONE    ' > roms/tone.rpfix
printf 'RPFX\x1a\x01\x01\x00TONEBATT' > roms/tone-battery.rpfix
printf 'RPFX\x1a\x00\x00\x00REFUSED ' > roms/refused.rpfix
```

## Build

```sh
node scripts/cmake-build.js retroplug-consolefix-pack retroplug-consolefix-cart-pack retroplug-consolefix-test
build/bin/retroplug-consolefix-test
```
