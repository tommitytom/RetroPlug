# approach-c

A TS-only RetroPlug pack that proves "approach C": its protocol half bundles the node API (`@retroplug/core`) from the
SDK's source, its app half bundles dsp's packing and tracker's NES font and imports the host's kit jobs and kit chain
as contracts, and its CLI half imports the N8 bridge as a contract. It also carries one generated ROM
(`roms/approach-c.bin`, licence file the root `LICENSE`), staged through the SDK's `retroplug_pack(... ROMS ...)`,
listed by `retroplug-cli pack roms` and present in the archive.

It builds only against a RetroPlug pack SDK, never the repo's tree. To run it, fetch an SDK
(`RETROPLUG_SDK_ARCHIVE=<build>/sdk/retroplug-sdk-<platform>.tar.gz templates/pack/tools/fetch-sdk.sh <dir>
<platform>`, the archive a RetroPlug build's `retroplug-sdk` target writes) and run `tools/ci.sh <sdk dir> <build
dir>`. RetroPlug's CI does this on every build (`build.yml`'s `sdk-fixture` job).
