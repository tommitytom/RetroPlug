# Downloadable packs, part 4: the index and the installer

Part 4 of [the loading design](downloadable-packs-loading-design.md)'s road: a signed index of the packs anyone can
install, and RetroPlug downloading, verifying and installing one from it, from `retroplug-cli` and from Settings >
Packs. Part 1 built the installer for a `.rppack` file (`installPack`, [M4a](downloadable-packs-m4a-design.md)) and
Settings > Packs ([M4b](downloadable-packs-m4b-design.md)); part 3 made the Mesen repo build, test and sign its own
archives. This part adds the network in front of that installer. It is built in three milestones: 4a (the client, the
CLI and the index repo's tools, against a test index), 4b (Settings' browser, updates and the opt-in launch check) and
4c (going live: the index repo, its key, Mesen's first release and a real install proven in CI).

**Status: part 4 is built** ([4a's plan](downloadable-packs-part4a-plan.md),
[4b's](downloadable-packs-part4b-plan.md), [4c's](downloadable-packs-part4c-plan.md)). The sections below read
as built; where the build differs from the first design, the text says what was built.

## Where things stand (2026-12-08, after part 3)

- **The installer takes a file.** `installPack(file)` (`src/packs/installPack.ts` over `__rp_packInstall`,
  `host/packs/PackInstall`) checks the archive whole, unpacks it beside any loaded version and records it in
  `state.json`; a pack this process never loaded takes effect at once, one it loaded at the next launch (the pending
  version). `pack install <file>`, `pack list`, `pack remove` and Settings' Install from File... all go through it.
- **The runtime can verify.** Every host's txiki carries WebCrypto: `crypto.subtle` verifies an Ed25519 signature and
  digests SHA-256 (proven in a `retroplug-cli run` session).
- **The runtime could not download** (fixed in 4a). txiki's `fetch` (libwebsockets over mbedtls, with a CA bundle built
  in) aborted the process at its first call in our hosts: `tjs__lws_init` asserted on a cookie-jar path that txiki's
  own `run-main` sets (`core.setCookieJarPath`) and our hosts never do. The fix is in txiki (section 3).
- **The Mesen pack is signed and notarized** in its repo's CI (run 47930591822), its archives workflow artifacts. No
  pack has a public, stable URL yet.

## Decisions (the user's, 2026-12-08)

| Question | Decision |
|---|---|
| Where archives live | GitHub Releases on each pack's own repo, one `.rppack` per platform per version. No token is needed to download, the URLs are stable, and a third party hosts its own |
| How the index is published | A public index repo, `tommitytom/retroplug-packs`, one file per pack changed by pull request. On merge its CI builds `index.json`, signs it with an Ed25519 key held in a repo secret and publishes both to GitHub Pages. RetroPlug carries the public key |
| What part 4 builds | `pack install <id>[@version]` and `pack search`; Settings > Packs' Available section; updates (`pack update`, an Update button) |
| Whether RetroPlug touches the network unasked | Only when the user turns it on: a "Check for pack updates at launch" setting, off by default. Otherwise the index is fetched only by a pack command or by opening the browser |

Not part 4: ROM detection rules, platform-dependency resolution and the missing-packs download offer (part 5); cart
code leaving (part 6).

## 1. The index repo

- **One file per pack**, `packs/<id>.json`:

  ```json
  {
    "id": "mesen", "name": "Mesen", "description": "NES, Famicom, SMS, Game Gear and GBA (Mesen 2)",
    "license": "GPL-3.0-only", "source": "https://github.com/tommitytom/RetroPlug-mesen",
    "versions": [
      { "version": "0.1.0", "apiLevel": 4,
        "archives": {
          "linux-x64":       { "url": "https://github.com/.../releases/download/v0.1.0/mesen-0.1.0-linux-x64.rppack",
                               "sha256": "…", "size": 3598199 },
          "linux-arm64":     { "...": "…" }, "macos-universal": { "...": "…" }, "windows-x64": { "...": "…" } } }
    ]
  }
  ```

  The platform names are the pack platforms (`linux-x64`, `linux-arm64`, `macos-universal`, `windows-x64`). A version
  need not carry every platform; a TS-only pack lists its one archive under all four. The index repo is strict about
  platform names, and the client ignores one it does not know.
- **A pull request's CI checks every entry it adds or changes** (Node scripts, no other runtime):
  - the file's schema, and that its `id` is its file name;
  - each new archive: downloaded, its size and SHA-256 equal to the entry's, opened, its `pack.json` naming the entry's
    `id`, `version` and `apiLevel` and carrying a native library for the platform it is listed under (a TS-only pack
    carries none and is listed under every platform);
  - each URL is exactly `<source>/releases/download/<tag>/<asset>` of the entry's `source` repo (the tag has no `/`, and
    the URL no dot segment, escape, query or fragment), so a pack's archives come from the repo its users read; an entry
    holds no key beyond the format's, and an archive is at most 256 MiB;
  - a version already published is never changed or removed: a fix ships as a new version (the installer already
    refuses the same version twice).
- **A merge to main publishes.** CI rebuilds `index.json` from every file (`{ "schema": 1, "sequence": <n>,
  "packs": [...] }`, the packs sorted by id), signs its exact bytes with the key in the `INDEX_SIGNING_KEY` secret into
  `index.json.sig` (the 64 raw signature bytes, base64, with an optional trailing newline), and deploys both to GitHub
  Pages (`https://tommitytom.github.io/retroplug-packs/index.json`). `sequence` is `max(live sequence + 1, the UTC time
  in seconds)`, read from the live index, and only ever rises; the first publish has none to read and passes `--first`
  (the repo variable `FIRST_PUBLISH`). The key is an environment secret of `github-pages`, deployments are from `main`
  only, and only the tip of `main` publishes.
- **Review is the repo owner's.** A third party adds a pack by pull request; the merge is the trust decision. Naming
  rules (an id is lowercase `[a-z0-9-]`, a pack's node types and roles under its id) are checked by the CI where they
  can be and by review where they cannot.

## 2. Trust

- **RetroPlug carries the index's public key**, as a list (`packIndexKeys`), so a new key can ship in a release
  before the old one is retired.
- **An index is used only when its signature verifies** over the exact bytes fetched. A cached index is verified again
  each time it is read, so the cache is not trusted either. The cache is one file, `<cache>/.index/signed` (the base64
  signature, a newline, the index's exact bytes), written by one rename, so a reader never sees an index with another
  index's signature.
- **Rollback is refused**: a fetched index whose `sequence` is below the verified cached one's is refused, so a stale copy of the
  index (one still offering a withdrawn version) cannot be served in place of the current one. Deleting the cache resets the floor, which is accepted.
- **An archive is used only when its size and SHA-256 equal the index's**, checked before the installer sees it, and
  the installer is told which `id` and `version` the index promised: `__rp_packInstall` takes them and refuses an
  archive whose `pack.json` names another before it unpacks.
- **Overrides for tests**: `RETROPLUG_PACK_INDEX` (a URL or a file path) and `RETROPLUG_PACK_INDEX_KEY` (a base64 public
  key, replacing the list; the list, `PACK_INDEX_KEYS`, is empty until 4c). They are no weaker than what exists: `RETROPLUG_PACK_PATH` already loads any code it names,
  and whoever sets a process's environment already owns it.
- **macOS**: a downloaded archive's files carry no quarantine attribute (only an app that sets it does), and the hosts'
  library-validation entitlement (3c) lets them load a pack signed by another team. An unsigned dylib still has to be
  ad hoc signed to load on Apple silicon, which the pack's build does.

## 3. The client

TypeScript in `src/packs/` (beside `installPack.ts`), so the CLI and Settings share it:

- **`fetchIndex()`** downloads `index.json` and its signature, verifies both, refuses a rollback and writes them to the
  cache root (`<cache>/.index/signed`); a pair that does not verify is fetched once more with a cache-busting query (a
  CDN can serve two publishes' files), and a failed fetch, an index over 8 MiB or a pair still not verifying falls back
  to the cached copy, verified, and says it is offline. A `file://` URL or a plain path is read with `tjs.readFile`,
  not `fetch`.
- **`chooseVersion(entry, want?)`**: the newest version (semver order) whose `apiLevel` equals the host's
  `RP_API_LEVEL` and which carries this platform's archive; with `want`, that version or a refusal saying why (the
  wrong API level, no archive for this platform).
- **`downloadPack(id, want?)`** refuses an archive above 256 MiB before it asks, streams it into
  `<cache>/.downloads/<id>-<version>-<uuid>.rppack` (identity encoding, 60 s without progress, refused as soon as it
  passes the index's size), checks size and hash, calls `installPack` with the expected id and version, and deletes the download whatever the outcome. It never
  rejects: a refusal is the answer, as `installPack`'s is.
- **Updates** are the same call for a version newer than the installed one: the installer puts it beside the loaded
  version as pending, and the next launch switches to it.
- **The host prerequisite**: txiki's `tjs__lws_init` no longer asserts on a cookie-jar path, and libwebsockets creates
  no jar when none is set, so a runtime with no path runs with none and writes no cookie file (a departure from this
  design's first text, which set a path in each host's bootstrap). That covers every txiki host, and `tjs.serve` goes
  through the same init. Proven on `retroplug-host`, which the CLI, standalone and SDL share, and (4b) on the UI host.
- **The cache's folders start with a dot** (`.index/`, `.downloads/`), which no pack id can, so nothing that walks
  `<cache>/<id>/` takes them for a pack.

## 4. The CLI

- `pack search [text]`: the index's packs matching the text in id, name or description, each with the version this
  host would install, its licence and source, or why none fits (API level, platform).
- `pack install <id>[@version]`: download, verify, install. An argument naming an existing file keeps today's install
  from that file, so `pack install ./x.rppack` is unchanged.
- `pack update [id]`: each installed pack (or the one named) with a newer fitting version is installed as pending and
  reported as taking effect at the next launch.
- **Ctrl-C** during an install lets the download's cleanup settle, waiting up to 2 s: txiki's runtime free segfaults
  when a file request settles during teardown, which the wait sidesteps ([07](../spec/07-remaining-work.md#downloadable-packs)).
- `pack list` adds "update available: x.y.z" for an installed pack when a verified index is cached; it never fetches.

## 5. Settings > Packs (4b)

**Built** ([4b's plan](downloadable-packs-part4b-plan.md)); the build differs from the first text as follows.

- **Available**: a submenu of the Packs submenu (not a section on the page). Its first row is the state:
  `Index: checked 5 minutes ago`, `not checked yet`, `checking...` or the refusal's reason, with ` (offline: <reason>)`
  appended when the answer came from the cache after a failed fetch. Opening it reads the cached index and never
  fetches; **Check Now** (not "Refresh") fetches. Each index pack not installed is a submenu of its description,
  licence and source rows and then **Install x.y.z**, or the reason no version fits; `(Nothing Available)` stands in
  for an empty index. Until 4c every host shows the "trusts no index key yet" refusal on the state row.
- **Installed rows** gain **Update to x.y.z** inside their submenu when a newer fitting version is in the index (never
  on a development-only row), and the `Packs` row reads `Packs (Updates)` while one is known.
- **A download in progress** shows `Downloading 42%` (`Installing...` at 100%) on its row and leaves the rest of the
  page usable except the other download buttons: one download runs at a time and Install, Update and Check Now are
  disabled while it does. **Results are notices**: an install's or update's answer goes through the notice Install from
  File... raises, so a refusal reads the same; a fetch's refusal shows on the state row only.
- **"Check for Updates at Launch"** is a cycler in the Packs submenu (`packs.checkUpdatesAtLaunch` in config.json),
  off by default. It runs once per JS context at the first `StoreProvider` mount: the launch in the standalones, the
  first editor open in the plugin (nothing pumps an editor-less plugin's control plane), so each plugin instance runs
  its own. Turning it on takes effect at the next launch. It never holds up a project's load or the audio and never
  installs; an update it finds marks `Packs (Updates)`.

## 6. Going live (4c), as it happened

Each step created something public and was the user's to approve (they pre-approved the plan on 2026-12-08):

- **The index repo** `tommitytom/retroplug-packs` was created public WITHOUT a push, then set up in this order: Pages
  (workflow build type), the `github-pages` environment (deploys from `main` only), the `INDEX_SIGNING_KEY` secret,
  the `FIRST_PUBLISH` variable, and only then the push, so the first publish had everything it needed. The first
  publish (run 47985710159) was an empty index, sequence 1796703604, verified against the public key; `FIRST_PUBLISH`
  was deleted after it.
- **The signing key** was generated with the index repo's `tools/keygen.mjs`: the private half is the user's backup at
  `/workspaces/.retroplug-index-key/signing-key` and the environment secret, the public half is `PACK_INDEX_KEYS` in
  `indexKeys.ts`. The same commit pointed every test runner's default index at a missing file and dropped "yet" from
  the no-key refusal.
- **Mesen's release workflow**: `ci.yml` releases on a `v*` tag (LTO on, macOS signing required, a `release` job
  renaming the four archives to `mesen-<version>-<platform>.rppack`, a `dry_run` input). `v0.1.0` was tagged on
  `main` (release run 47986953399, four assets, apiLevel 4), and RetroPlug's `packages/mesen` pointer moved to it.
- **Mesen's index entry** is pull request #1 on the index repo (its check is green); the user reviews and merges it,
  which publishes Mesen.
- **The proof** is `.github/workflows/pack-index-live.yml`: on four platforms it installs Mesen from the live index
  and plays a NES through the installed pack ([spec/06](../spec/06-build-test.md#the-index-repo)).

## 7. Tests

- **The client**: TS tests against a fixture index signed with a test key (`RETROPLUG_PACK_INDEX_KEY`), served from
  `file://` paths and from a local HTTP server in the session: a good install; a bad signature; a signature over other
  bytes; a rollback; a size and a hash mismatch; an archive naming another id or version; no fitting version (API level,
  platform); `@version` naming a missing or unfit version; an offline fetch falling back to the verified cache, and a
  tampered cache refused.
- **The CLI**: `pack search`, `pack install <id>`, `pack install <file>` unchanged, `pack update`, `pack list`'s mark.
- **The index repo's CI**: its checks run against fixtures (a good entry, a hash mismatch, a foreign URL, a changed
  published version, a `pack.json` naming another id).
- **Settings**: a UI-tier case drives Available's Install and an Update against the fixture index.
- **Every host's `fetch`**: a smoke case per host that a fetch completes (against the local server) instead of
  aborting.

## 8. Docs

spec/02 (the installer's expected id and version), spec/03 or spec/13 (the client, Settings' Available section), spec/06
(the index repo, its CI and the overrides), spec/07 (part 4's open items as they are found), the loading design's road
(part 4 built), and AGENTS.md if a rule appears (the index key is a secret, never echoed).
