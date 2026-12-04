# Agent guide: RetroPlug's Mesen pack

Rules only. How the pack loads, the hosts and the test tiers are RetroPlug's docs
(https://github.com/tommitytom/RetroPlug, `spec/`); this repo is mounted there at `packages/mesen` and builds only in
that checkout.

## Workflow

- **Don't push or open PRs without an explicit ask**, and commits carry no `Co-Authored-By` trailer and no attribution.
- **A change lands here first, then RetroPlug bumps its pointer**: commit on a branch here, push it, and commit the new
  `packages/mesen` pointer in RetroPlug in the change that needs it. RetroPlug never bumps the pointer without checking
  what it pulls in.
- **A commit that breaks the pack contract is RetroPlug's to version** (`RP_API_LEVEL`); the pack follows it.

## The core (`deps/mesen`)

- **It is SourMesen/Mesen2 at `b9fa69d`, trimmed to Core, Lua, SevenZip and Utilities, with no `.git` of its own.**
  `deps/mesen/CMakeLists.txt` is ours; everything else is upstream's.
- **Every edit to an upstream file carries a `RetroPlug:` comment** (`//`, or `/* */` where the file is C-style);
  `grep -rl RetroPlug: deps/mesen` lists them, plus `deps/mesen/CMakeLists.txt`, which is ours; the edits to upstream
  files are the rest.
- **An upstream merge re-applies the marked edits over the new snapshot, then runs both modes of RetroPlug's
  `tools/build-mesen-all-consoles.sh`** (from the RetroPlug checkout): the default ON mode builds every console, and
  `--off` catches a `#if MESEN_ENABLE_*` guard the merge dropped, which a Release link would otherwise fold away.
- **The consoles RetroPlug never runs are compiled out** (`MESEN_ENABLE_SNES` (with the Game Boy), `-PCE`, `-WS`, OFF
  by default in `native/CMakeLists.txt`). A call site into a dropped console is guarded `#if MESEN_ENABLE_*` with a
  `// RetroPlug:` marker.
- **LTO (`RETROPLUG_MESEN_LTO`) stays off in the dev loop and on in a release's pack build**: it makes every link of
  the static library re-run codegen over its objects.

## The package

- **The native half is the pack's, never a shipped binary's**: RetroPlug's shipped products do not list `mesen`, and a
  configure check refuses one that does.
- **No heap ownership crosses the pack's boundary**: a virtual the pack implements returns no owning type and takes one
  only by const reference (RetroPlug's `[packs-boundary]` tests hold it).
- **Comments never say "step N" or "Task N"**, wrap at 120 columns, and never use the em dash character.
