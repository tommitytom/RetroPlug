# Downloadable packs, part 3: the pack SDK

Part 3 of [the loading design](downloadable-packs-loading-design.md)'s road: what a repo outside this one builds a pack
against, and the CI that builds and tests it there. Part 2 moved Mesen's code to `tommitytom/RetroPlug-mesen`, mounted
here at `packages/mesen`, but it still builds only inside RetroPlug's configure and its tests still live here. This part
gives it, and any later pack repo, an SDK, moves its tests to it, and adds the template an outside developer starts
from. It is built in three milestones: 3a (the SDK, and Mesen building and testing on its own), 3b (the tests move) and
3c (the template and signing).

Status: 3a is built ([its plan](downloadable-packs-part3a-plan.md)), and so is 3b, its C++ tier (3b-4) included: the
Mesen-subject C++ cases live in the Mesen repo, and `retroplug-part6-goldens-test` is the one Catch2 binary here that
runs a Mesen core until part 6 ([the plan](downloadable-packs-part3b-plan.md),
[3b-4's](downloadable-packs-part3b4-plan.md)). 3c is built ([its plan](downloadable-packs-part3c-plan.md)): the
contract declarations and `retroplug.requires`, the audio insert, the template with `pack new`, the hosts' entitlement,
and the Mesen repo typechecking against the SDK and signing its macOS pack once the user's secrets are set. Part 3 is
built.

## Where things stand (2026-12-05, after part 2)

- **What a pack compiles against is small.** Its native half links its own static copies of `node-sdk`, `system` and
  `n8-wire` (about 7 `.cpp` files and 55 headers) and reflect-cpp, which rpcpp's CPM fetches and
  `cmake/reflectcpp-patch.cmake` patches. Its TS halves are built by `tools/build-pack-halves.mjs` (esbuild, every
  contract and host module external, `PACK_BUNDLED` copied in). The CMake functions that build it
  (`retroplug_package_library`, `retroplug_pack`, `retroplug_add_test_binary`) live in RetroPlug's `cmake/`.
- **Mesen's `package.json` names its dependencies `workspace:*`**, which resolve only in RetroPlug's pnpm workspace.
- **Mesen's own tests are small**: `retroplug-mesen-test` (11 Catch2 files) and one pure TS test. RetroPlug's tiers
  carry the rest: about 82 `test-native` files, 9 `test-ui` files, about 110 parity cases and the CLI suite's real-ROM
  render boot a NES or SMS. They import the shell's internals (`realBackend` in 52 files, `audioDriver` 49, `appHost`
  and `projectStore` 27 each) and run on `retroplug-host`.
- **macOS signing and notarization exist** in `release.yml`, gated on six `MACOS_*` secrets set on RetroPlug. The
  standalone and the CLI are signed with the hardened runtime and no entitlements file, so library validation is on:
  they load only a dylib signed by the same team.
- **Nothing on this branch is released**, and the modular build is not to be seen on RetroPlug's releases page until it
  is.

## Decisions (the user's, 2026-12-05)

| Question | Decision |
|---|---|
| How an outside repo gets the SDK | An SDK archive per platform, made by RetroPlug's CI: the native SDK sources, a CMake package, the TS contract declarations, the halves tool and that platform's `retroplug-cli`. No submodule of RetroPlug in a pack repo (for Mesen it would be circular) and no RetroPlug build in a pack's CI |
| Where a pack repo's CI gets it while unreleased | `build.yml`'s workflow artifacts, pinned by RetroPlug commit in the pack repo's `sdk.json`. No prerelease and no release: unfinished work stays off the releases page. A release tag replaces the commit once RetroPlug releases |
| How much of the suite leaves RetroPlug | Everything that boots a NES, SMS or GBA. Cases about Mesen move to the Mesen repo; shell cases that only rode a NES are rewritten here on a Game Boy. RetroPlug's suite is SameBoy's but for the packages that stay until part 6 |
| What the moved tests run on | `retroplug-cli`'s SDK, the public surface BlipToaster and nesvj test through, grown wherever a case needs more. No moved case imports the shell's internals |
| Where the template lives | In this repo (`templates/pack/`), shipped in the SDK and scaffolded by `retroplug-cli pack new <id>`; no template repo while unreleased |

## 1. The SDK archive (3a)

- **`build.yml` makes one per platform**: each platform job uploads `retroplug-sdk-<platform>` (`linux-x64`,
  `linux-arm64`, `macos-universal`, `windows-x64`, the pack platform names) as a workflow artifact.
- **What it holds:**
  - `sdk.json`: the RetroPlug commit, the API level (`RP_API_LEVEL`) and the toolchain the platform's packs must use
    (the loading design's section 2: gcc 13 and libstdc++ at the glibc 2.35 floor, Apple clang and libc++, MSVC 14.5x
    with `/MT`).
  - The native SDK as **sources and headers**, not built libraries: `node-sdk`, `system`, `n8-wire`, the testing
    allocator, and the pinned reflect-cpp (patched) and Catch2. A pack compiles them in its own build, which is what
    "a pack links its own static copies" already requires, and no prebuilt library has to match a pack's toolchain.
  - A CMake package (`find_package(RetroPlugSDK)`) defining the SDK's targets and the same `retroplug_package_library`,
    `retroplug_pack` and `retroplug_add_test_binary` RetroPlug's own configure uses. The SDK keeps this
    repo's layout, so the shared files ship as they are and the two cannot drift.
  - The TS contract modules (`SHELL_IMPORTS`, `UI_IMPORTS`) as `.d.ts` declarations, the `PACK_BUNDLED` modules as
    source, and the halves tool bundled into one `.mjs` with the contract lists it reads. The shared libraries (`zod`,
    `react`) come from npm at the versions `sdk.json` names. (3c: 3a's out-of-tree build typechecks nothing, so the
    declarations come with the template.)
  - That platform's `retroplug-cli`, built from the `desktop` list (SameBoy built in, no Mesen).
- **A pack repo pins one** in a tracked `sdk.json` naming a RetroPlug commit. A resolver script finds the green
  `build.yml` run for that commit on `tommitytom/RetroPlug` and downloads its SDK artifacts into a gitignored
  `.retroplug-sdk/`. A pin is bumped deliberately, as a submodule pointer is.
  - Artifacts expire after 90 days, so an old pin needs that run re-run, or a bump.
  - Whether a public repo's artifacts can be downloaded from another repo's CI with its default token is the first
    thing 3a checks; if not, the pack repo gets a read-only token secret, which the user adds.
  - Once RetroPlug releases, `sdk.json` can name a release tag instead, through the same resolver.

## 2. Mesen builds in both places (3a)

- **One CMake tree, two entry points.** Inside RetroPlug, `retroplug_package(mesen)` includes
  `native/CMakeLists.txt` as today, so the dev loop, the submodule and every RetroPlug target that names
  `retroplug-mesen` are unchanged. As a top-level project, a new root `CMakeLists.txt` in the Mesen repo calls
  `find_package(RetroPlugSDK)` and includes the same file. `deps/mesen` is added the same way in both.
- **The contract dependencies leave npm's graph.** A pack names the RetroPlug packages it imports in a
  `retroplug.requires` member of its `package.json` rather than as `workspace:*` dependencies. RetroPlug's boundary
  check (`pnpm check:boundaries`, `cmake/packages.cmake`'s native rule) reads that member for a package in a submodule,
  and out of tree the SDK's `tsconfig` paths resolve the same specifiers to the declarations. (3c, with the
  declarations: 3a's build runs no package manager over a pack's `package.json`.)
- **The test ROMs** Mesen's cases use (`bliptoaster.nes`, the smsggdj `.sms` and `.gg`) are copied into the Mesen repo
  under their licences, so its Catch2 binary stops reading RetroPlug's `resources/roms`.

## 3. CI (3a)

- **The Mesen repo's own matrix**, one leg per pack platform: resolve the SDK, build the pack and its `.rppack`, run
  `retroplug-mesen-test`, and run its TS tests with `retroplug-cli --pack <built version folder> test`. Each leg uses
  `sdk.json`'s toolchain. The parity, kit and render goldens compare exact bytes on `linux-x64-gnu13` only, as here;
  elsewhere a case agrees with itself.
- **RetroPlug's downstream job**, on Linux x64, required: it takes the same run's `retroplug-sdk-linux-x64`, builds
  the `packages/mesen` submodule out of tree against it, as an outside repo would, and runs the Mesen suite with the
  SDK's CLI. A RetroPlug change that breaks Mesen fails RetroPlug's CI, and the job is the SDK's own proof on every
  change. The other platforms are the Mesen repo's matrix, so RetroPlug's run (45 to 49 minutes, bound by macOS) does
  not grow by three more pack builds.

## 4. The tests move (3b)

- **Cases about Mesen move to the Mesen repo**, rewritten onto `retroplug-cli`'s SDK: its cores, APU, stems and
  latency, the emulated N8, the NES, SMS and GBA parity groups, audio levels, cartridge accuracy, the Mesen settings and
  persistence, the NES channel renders and Mesen's UI rows. 3b's plan sorts every file that boots a NES, SMS or GBA
  into "moves", "rewritten on a Game Boy" and "stays until part 6".
- **The SDK grows, never the coupling.** Where a case needs what the CLI SDK lacks (a project's load and save, a
  system's settings, savestates, a role's config), the SDK gains a typed call, in `sdk-types.d.ts` and its surface
  check; a moved case imports `retroplug-cli` and its own pack, nothing else of RetroPlug's.
- **A moved golden renders the same bytes.** Each parity, kit or render golden that moves is compared against the
  bytes it had here before it is re-homed; a difference is a real change, never noise.
- **Shell cases that only rode a NES** (routing, persistence, sync, the graph) are rewritten here on a Game Boy (LSDj
  or mGB), keeping what they prove.
- **What stays until part 6**: risa's, smsggdj's and BlipToaster's emulator-backed cases, whose packages are still in
  this tree. They keep running here against the submodule's pack, the one reason RetroPlug's tiers still load Mesen.
  The skip baseline does not grow.
- **The user's decisions for 3b (2026-12-05).** No RetroPlug test depends on an outside console pack ("imagine that
  someone else completely unrelated to my work made a megadrive pack. would the tests be in my repo? nope."), so a shell
  case that needs some console pack runs on a fixture console RetroPlug owns, `consolefix`
  (`packages/native/test/packs/console-fixture/`: a two-voice square-wave console with a 16-byte ROM format, in no
  product and staged beside no binary, a test opting in per file), and Mesen stays loaded by RetroPlug's tiers only for
  the part 6 packages' cases. The GBA cases move to the Mesen repo and skip in its CI (nanoloop is a commercial ROM in
  the sibling resources tree), held to a count by `retroplug-cli test --fail-on-skip` and `--allow-skip <file>=<n>`.
  The routing parity groups become all Game Boy here, and the mixed SameBoy-plus-Mesen versions are kept nowhere. The
  C++ tier is its own milestone, 3b-4: RetroPlug's Catch2 binaries use Mesen deeply (the engine's tap arming, most of
  `SystemNode`'s cases, `BuildGraphGoldens`' plans, the heap test), so until 3b-4 `retroplug-audio-test`,
  `retroplug-engine-graph-test`, `retroplug-packs-test` and `retroplug-packs-heap-test` kept linking or loading Mesen;
  3b-4 grew `consolefix` a channel tap and more for them and moved the rest to the Mesen repo
  ([3b-4's plan](downloadable-packs-part3b4-plan.md)).

## 5. The template and signing (3c)

- **`templates/pack/`**, shipped in the SDK: a root CMake project over `find_package(RetroPlugSDK)`, a `pack.json`,
  one native node and one TS half, one `retroplug-cli` test, the resolver and a GitHub Actions matrix.
  `retroplug-cli pack new <id> [dir]` copies it out with the id filled in. RetroPlug's downstream job scaffolds it and
  builds and tests it against the fresh SDK on every change, so it cannot rot.
- **A pack can put an effect on a system's output: the audio insert** (the user's decision, 2026-12-07). The template's
  example is a native effect node, and planning found no way for a pack to put a native audio node into the app's graph,
  so a pack declares `retroplug.inserts` and the shell places the node on the system's mix
  ([spec/04](../spec/04-roles-protocol-nodes.md#audio-inserts-a-packs-effect-on-a-systems-mix)); the API level went to 4.
- **First-party packs are signed and notarized on macOS**, the Mesen repo's macOS leg reusing `release.yml`'s gated
  steps over the pack's module; the Mesen repo needs its own copies of the six `MACOS_*` secrets, which the user adds.
  A bare dylib cannot be stapled, so a notarized pack is checked online if it is ever quarantined.
- **The hosts accept other teams' packs.** The standalone and the CLI gain
  `com.apple.security.cs.disable-library-validation`; without it their hardened runtime refuses any pack signed by
  another team. A plugin runs under its DAW's entitlements. Trust in a third-party pack is part 4's signed index.
- **An outside developer needs no Apple account**: the linker ad-hoc signs a module, and a pack RetroPlug's installer
  unpacks carries no quarantine, so it loads.

## 6. Not in part 3

The index, downloads and the signed catalogue (part 4). Moving risa, smsggdj and BlipToaster out (part 6). The Node
addon loading packs (spec/07). Publishing an SDK or a pack as a release, before RetroPlug releases.

## 7. Docs

spec/06 (the SDK, its archive and the downstream job; the tiers after 3b), spec/09 (`pack new`), spec/14 (where the
moved legs run), the Mesen repo's `AGENTS.md` and README (how it builds and tests on its own), AGENTS.md (the pin rule
for `sdk.json`), the loading design's road ("Built (part 3)") and spec/07 (the part 3 item and what it leaves open).
