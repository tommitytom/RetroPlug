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
