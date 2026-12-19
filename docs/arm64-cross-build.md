# Local aarch64 cross-build (the handheld, without CI)

Cross-build the handheld binaries **in the dev container at native x86 speed**, instead of round-tripping
through the `linux-arm64` CI job (`build.yml` / `release.yml`). The result is byte-compatible with the device
(Anbernic H616, Cortex-A53, muOS glibc 2.38): a sysroot of an older glibc (Ubuntu 22.04 = 2.35, at or below the
device's), same compiler (gcc-13, as the CI arm64 job; gcc-12 miscompiles reflect-cpp's settings parse on aarch64),
and the same ARMv8.0-A floor (the root `CMakeLists.txt` defaults `MI_NO_OPT_ARCH=ON` on arm64, so mimalloc emits no
LSE atomics). `-mcpu=cortex-a53` is this build's own tuning; CI builds generic ARMv8.0-A.
`tools/check-arm64-baseline.sh build-arm/bin` proves a cross build stays at that floor
([spec/06 build gotchas](../spec/06-build-test.md#build-gotchas)).

## One-time setup

```bash
sudo apt-get install -y g++-13-aarch64-linux-gnu qemu-user-static proot   # toolchain, tool runner, sysroot builder
tools/arm-sysroot.sh                                # assemble .arm64/sysroot (glibc-2.35 target libs)
```

`tools/arm-sysroot.sh` downloads the Ubuntu 22.04 arm64 base rootfs and populates it with the device's
`-dev` libraries (SDL2/ALSA/dbus/curl/ssl/ffi/png) — the same apt set as the CI job. It uses **proot +
qemu-aarch64-static** to `apt-get --download-only` the dependency closure, then
extracts the `.debs` with the host `dpkg-deb` and relativizes the `.so` symlinks. No root, no docker — proot
is userspace. `.arm64/` is git-ignored (~740 MB).

## Building

```bash
./build.sh                       # a HOST build first — provides the host-native tjsc + sameboy_pb12
tools/arm-build.sh               # cross-build retroplug-sdl -> build-arm/bin/retroplug-sdl
tools/arm-build.sh retroplug-host retroplug-cli   # any target(s)
RP_ARM_PROFILE=1 tools/arm-build.sh retroplug-host  # RETROPLUG_PROFILE build -> build-arm-prof/
```

`build-arm/` is a normal CMake build dir — after the first configure, iterate with
`cmake --build build-arm --target <t> -j$(nproc)`. A one-file change relinks in seconds.

`tools/pgo-build.sh build-arm` (PGO for the SameBoy core, trained under qemu-user; spec/06's
[Build gotchas](../spec/06-build-test.md#build-gotchas)) reuses this dir and leaves it at `RETROPLUG_PGO=use`, where a
rebuild after a source edit fails on the stale profile (`-Werror=coverage-mismatch`). `arm-build.sh` passes
`-DRETROPLUG_PGO="${RETROPLUG_PGO:-off}"` on every configure, so a plain `tools/arm-build.sh` returns the dir to an
ordinary build, and `RETROPLUG_PGO=use tools/arm-build.sh` keeps the profiled one while the tree still matches it.

Deploy:

```bash
scp build-arm/bin/retroplug-sdl root@<device-ip>:/mnt/mmc/MUOS/application/RetroPlug/retroplug-sdl
```

## How it works

- **Toolchain**: [cmake/toolchains/aarch64-cortex-a53.cmake](../cmake/toolchains/aarch64-cortex-a53.cmake) —
  the cross compilers, `CMAKE_SYSROOT` → `.arm64/sysroot`, `-mcpu=cortex-a53`, and pkg-config pointed at the
  sysroot. Only the emitted code is aarch64.
- **Host build-tools**: tjsc (bytecode), retroplug-modc (shared module bytecode) and sameboy_pb12 (boot-ROM logo) RUN during the build, so they
  can't be aarch64 — the cross build borrows the host-built ones from `build/` via `-DTJSC_EXECUTABLE=` /
  `-DRP_MODC_EXECUTABLE=` / `-DSAMEBOY_PB12_EXECUTABLE=` (all wired by `arm-build.sh`). rgbds + node/esbuild also run on the host.
- **Target build-tools under qemu**: MicroQuickJS's table generators (`mqjs_stdlib`, `<stdlib>-tool`), `mqjs` and
  `retroplug-mqjs-run` are built for the target and run during the build (the stdlib tables and the device script
  packs). The toolchain sets `CMAKE_CROSSCOMPILING_EMULATOR` to `qemu-aarch64-static -L /usr/aarch64-linux-gnu` (the
  cross toolchain's own target root: its libstdc++ needs a newer glibc than the sysroot's), which
  `cmake/mquickjs-table.cmake` and `build-device-pack.mjs --emulator` run them through, so qemu-user is a build
  requirement. What ships still links against the sysroot.
- **glibc floor = 2.38** (the device's version — it runs). Ubuntu's cross-gcc is `--with-sysroot=/`, so
  `--sysroot` doesn't relocate its built-in glibc headers (the host's newer 2.39). The toolchain file drops
  them (`-nostdinc` + an explicit ordered include list) so header-driven symbols stay pinned to the sysroot's
  2.35. It can't go all the way to 2.35 though: this 24.04 toolchain's own static libstdc++ needs
  `arc4random@2.36`, and `fmod/fmodf` bind `@2.38` at link — so the floor is 2.38. That matches the device
  exactly; the header pin just keeps the floor from drifting *above* 2.38 if the host toolchain's glibc bumps.
  Verify with `readelf -V build-arm/bin/retroplug-sdl | grep -oE 'GLIBC_[0-9.]+' | sort -uV | tail`.

**CI remains the source of truth for release artifacts** (the `linux-arm64` job builds natively on an
`ubuntu-24.04-arm` runner). This local path is for fast device iteration, not distribution.

## Verify it runs on the device

Smoke-test without a display session using the SDL host's env hooks:

```bash
scp build-arm/bin/retroplug-sdl root@<device>:/tmp/rp-test
ssh root@<device> 'RETROPLUG_SDL_EXIT_AFTER_FRAMES=120 RETROPLUG_SDL_SCREENSHOT=/tmp/f.bmp \
  RETROPLUG_USER_CONFIG_DIR=/tmp/rpcfg /tmp/rp-test'   # exit 0 + a saved BMP = SDL/LVGL came up
```

