# __ID__

A RetroPlug pack: a ring-modulator effect (`rp.__ID__.ring`, a native node) and the `__ID__` role that puts it on a
system's mix as an audio insert. It builds on its own against the RetroPlug pack SDK, which is what a pack author
installs; nothing of RetroPlug's source tree is needed.

## Layout

- `pack.json`: the pack's manifest (id, version, what it provides).
- `package.json`: the TypeScript halves (`retroplug.app`, `retroplug.ui`), the native half's target and entry, and the
  insert (`retroplug.inserts.__ID__`: the node, its ports, the field that switches it on and the field that is its
  param). The halves tool copies it into the stamped `pack.json`.
- `native/`: the node (`src/Ring.cpp`) and its Catch2 test.
- `ts/app.ts`: the `__ID__` role (`enabled`, `frequency`) and the provider that attaches it to every ROM.
- `ts/ui/index.ts`: the two System-menu rows.
- `test/cli/ring.test.ts`: a `retroplug-cli` test by audio: wet differs from dry, disabled equals dry.

A pack in another project's repo lives in `retroplug/` (`retroplug-cli pack new <id>` run inside the repo scaffolds
there, without `.github/`; its CI job runs with `working-directory: retroplug`), and a dedicated pack repo keeps it at
its root (`retroplug-cli pack new <id> .` in an empty clone).

## Build and test

You need CMake 3.27+, Ninja, a C++20 compiler (the MSVC environment on Windows), Node 22 and `gh` signed in.

    tools/fetch-sdk.sh .retroplug-sdk       # the SDK sdk.json pins, from RetroPlug's CI artifacts
    tools/ci.sh .retroplug-sdk build-ci     # typecheck, build, Catch2, the CLI tests, then the .rppack

The SDK artifacts last 90 days: when the fetch finds no run, bump `sdk.json`'s `commit` to a newer green RetroPlug
build.yml run. Without `gh` access, build RetroPlug's `retroplug-sdk` target and point `RETROPLUG_SDK_ARCHIVE` at its
`build/sdk/retroplug-sdk-<platform>.tar.gz`. The pack is `build-ci/packs/<id>-<version>.rppack`.

To check types in an editor, run `tools/fetch-sdk.sh` first: `tsconfig.json` extends the SDK's. `tools/ci.sh` writes
its own typecheck configuration into the build folder.

## Use it

    retroplug-cli pack install build-ci/packs/__ID__-0.1.0.rppack

A pack installed while RetroPlug is running reaches the systems already open at the next load, not at once: the role
attaches to a system when its project loads. A new system picks it up straight away.

## Sign it (macOS)

A pack's native module is signed with a Developer ID and notarized so a Mac loads it with library validation on.
`tools/sign-pack.sh <version folder>` does it, and `tools/ci.sh` runs it when `MACOS_SIGN_IDENTITY` is set. The CI
workflow's macOS leg does so when the repository holds these secrets (the names RetroPlug's release workflow uses):
`MACOS_CERTIFICATE` (a base64 .p12), `MACOS_CERTIFICATE_PWD`, `MACOS_SIGN_IDENTITY`, `MACOS_NOTARY_APPLE_ID`,
`MACOS_NOTARY_PASSWORD` and `MACOS_NOTARY_TEAM_ID`. Without them the leg builds unsigned and says so.

## Publish it

Edit `pack.json`'s `source` (a placeholder URL) to where the pack lives. Each CI leg uploads `__ID__-pack-<platform>`,
one `.rppack` per platform, which is what a release attaches.

## Licence

See `LICENSE`: the author's choice, to be filled in before the pack is published.
