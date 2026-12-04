# RetroPlug Mesen pack

RetroPlug's Mesen pack: the NES, GBA, SMS and Game Gear consoles, emulated by a vendored copy of
[SourMesen/Mesen2](https://github.com/SourMesen/Mesen2) (currently at upstream `b9fa69d`, with RetroPlug's marked
edits). It is one package of
[RetroPlug](https://github.com/tommitytom/RetroPlug), loaded at run time as a downloadable pack.

## Licence

`GPL-3.0-only` (see `LICENSE`). `deps/mesen/LICENSE` is the core's own, upstream's.

## Layout

- `package.json`, `pack.json`: the package and the pack manifest.
- `native/`: the `retroplug-mesen` library, its roles, the `rp.mesen.*` nodes, and `retroplug-mesen-test`.
- `ts/`: the app, UI and consoles halves.
- `examples/`: example scripts.
- `deps/mesen/`: the core, at upstream `b9fa69d` with RetroPlug's marked edits (`RetroPlug:` comments).

## How it builds

- Only inside a RetroPlug checkout, which mounts this repo at `packages/mesen`: `git clone --recursive
  https://github.com/tommitytom/RetroPlug`, then RetroPlug's `./build.sh`. Its `workspace:*` dependencies resolve
  only in RetroPlug's pnpm workspace.
- The build makes the pack at `build/packs/mesen/<version>/` and stages it beside the dev binaries.
- A standalone build of this repo on its own is not available yet.

## Where it came from

Cut from RetroPlug's `feature/modularize`, with its history. Each commit carries a `RetroPlug-commit:` trailer naming
the RetroPlug commit it was cut from. See `AGENTS.md` for the rules that apply to changes here.
