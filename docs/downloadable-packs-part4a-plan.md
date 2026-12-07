# Downloadable packs part 4a: fetch, the index client, the CLI's commands and the index repo's tools. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `retroplug-cli pack search`, `pack install <id>[@version]` and `pack update [id]` fetch a signed pack index,
verify it and the archive it names, and install through part 1's installer; `pack list` marks an available update;
`fetch` works on every txiki host instead of aborting; and the index repo's tools (check, build, sign, publish) exist as
a local repo ready for 4c to create on GitHub.

**Architecture:**
- **The `fetch` fix is a txiki commit carried up the usual chain** (txiki, lv_binding_js, dpf.js, all on
  `retroplug-exit-hook`, then RetroPlug's `deps/dpf.js` pointer), pushed for CI right after Task 2 so Windows and macOS
  see `fetch`, `tjs.serve` and Ed25519 early. Pushing existing branches for CI is pre-approved for part 4 (the user,
  2026-12-08); anything new and public waits for 4c.
- **The client is TypeScript in `packages/retroplug/src/packs/index/`**, shared by the CLI now and Settings in 4b, using
  only what the runtime has: txiki's `fetch`, `crypto.subtle` (Ed25519, SHA-256) and `tjs` file calls.
- **Native grows two small things**: a `__rp_packHost` hook (the platform name and the pack roots, which TS cannot learn
  today) and an expected `{id, version}` on `__rp_packInstall`, refused before anything is written.
- **The built-in key list is empty in 4a.** The production key is made in 4c. Until then every index is refused before
  any fetch unless `RETROPLUG_PACK_INDEX_KEY` names a key, which is what every test does.
- **The index repo is built locally** at `/workspaces/retroplug-packs` (a new git repo, not pushed in 4a), Node only, no
  dependencies, tested with `node --test`.

**Tech Stack:** C (txiki), C++20, TypeScript, Bash, Node 20+ (the index repo), GitHub Actions (written, not run, for the
index repo).

---

## Where this sits

[The part 4 design](downloadable-packs-part4-design.md) sections 1 to 4 and 7, and the fetch prerequisite. 4b
(Settings' Available section, the Update button, the opt-in launch check, a UI-host fetch smoke) and 4c (going live) are
later plans. The surveys are `.superpowers/part4/survey-install-cli.md` and `survey-tests.md`; the review that reshaped
this plan is `.superpowers/part4/plan-review.md` (its B/I/M numbers are cited below). Every file:line here was checked
against the tree on 2026-12-08 (RetroPlug `b6ab020ea`).

**The user's decisions (2026-12-08):** archives on each pack repo's GitHub Releases; a public index repo
`tommitytom/retroplug-packs` whose CI signs `index.json` with an Ed25519 key in a secret and publishes it to Pages; part
4 builds install, search, update and the browser; the launch check is opt-in, off by default; pushing existing branches
to run CI is allowed throughout part 4.

## Decisions this plan makes

- **The fetch fix is txiki's, not our bootstrap's** (a departure from the design's section 3, which Task 12 corrects).
  `tjs__lws_init` (`txiki/src/lws-utils.c:423-425`) asserts on a cookie-jar path only txiki's own `run-main` sets
  (`src/js/run-main/index.js:28`). libwebsockets creates the jar only when a path is set and guards every cookie send
  and parse (`lib/core/context.c:1578-1602`, `roles/http/cookie.c:507-511`, :650-652, :322-324; review question 1), so
  the check goes and a runtime with no path runs with no jar. That covers every txiki runtime (`TjsHostRuntime` in the
  CLI, standalone, plugin and SDL, and lv_binding_js's) and writes no cookie file. `tjs.serve` goes through the same init
  (`httpserver.c:1377`), so the same line fixes it. The render worker's bare QuickJS runtime has no `fetch` at all.
- **The web globals are declared locally (B1).** The packages' runtime contract (`packages/core/ts/runtime.d.ts:7-20`,
  `tsconfig.base.json` `"types": []`) declares only `console`, `TextEncoder` and `TextDecoder`, and stays so: the device's
  mquickjs has no `fetch`. `src/packs/index/webGlobals.d.ts` declares exactly what the client and its tests use.
- **`__rp_packHost()`** returns `{"platform":"linux-x64","data":"<root>","cache":"<root>"}` from `currentPlatform()`
  (`PackDirs.hpp:30`, a `string_view`) and `defaultPackRoots()` (`PackDirs.cpp:89-116`), paths through
  `packs::displayPath` (`PackDirs.hpp:77`), empty strings where native has none. Registered in the `if (refusals)` block
  (`PackLoaderCore.cpp:394-411`), so bare runtimes do not get it. The API level stays the generated `API_LEVEL`
  (`src/generated/apiLevel.ts`), compiled from the same header as `RP_API_LEVEL`.
- **The expected id and version**: `installPack(roots, archive, table, why, limits = {}, expect = nullptr)` with
  `struct InstallExpect { std::string id, version; }`, checked right after `PackArchive::open` (`PackInstall.cpp:62`),
  before `readPackState` and the staging folder, so nothing is on disk yet. The hook treats any second argument as an
  expectation and then requires both id and version as strings (I7: no fail-open two-argument call).
- **The cache root's own folders start with a dot**, `.index/` and `.downloads/`, which no pack id can be, so nothing
  that walks `<cache>/<id>/` takes them for a pack (a departure from the design's `index/` and `downloads/`, which Task 12
  corrects).
- **The cached index is one file, written by one rename (I1).** `<cache>/.index/signed` holds the base64 signature, a
  newline, then the index's exact bytes. It is written to `signed.<randomUUID>.tmp` beside it and renamed over, so no
  reader ever sees an index with another index's signature, two processes never share a temp file, and a crash leaves
  the old pair or the new. A failed cache write is not fatal: the fetched, verified index is still the answer.
- **The index format (schema 1)**, the same in both repos:

  ```json
  { "schema": 1, "sequence": 1765190000,
    "packs": [ { "id": "tsfix", "name": "TS fixture", "description": "…", "license": "MIT",
                 "source": "https://github.com/o/r",
                 "versions": [ { "version": "1.0.0", "apiLevel": 4,
                                 "archives": { "linux-x64": { "url": "…", "sha256": "<64 hex>", "size": 1234 } } } ] } ] }
  ```

  `index.json.sig` is the base64 of the 64-byte Ed25519 signature over `index.json`'s exact bytes, with an optional
  trailing newline. A key is the base64 of the 32-byte raw public key. A field the client does not know is ignored, and
  so is an archive under a platform name it does not know (I4: a fifth platform must not break older clients); a
  `schema` other than 1 is refused. The index repo stays strict about platform names.
- **Where the index comes from**: `RETROPLUG_PACK_INDEX` when set (an `http(s)://` URL, a `file://` URL or a plain path
  to `index.json`), else `https://tommitytom.github.io/retroplug-packs/index.json`; the signature is the same location
  plus `.sig`. A local location is read with `tjs.readFile`, never `fetch("file://…")`, which slices the prefix and
  leaves `/C:/…` on Windows; a `file://` URL is `decodeURIComponent`ed (M7).
- **`http://127.0.0.1` archive URLs are accepted only when the location is not `DEFAULT_INDEX_URL`** (M4); otherwise
  every archive URL is `https://`.
- **Which keys are trusted**: `RETROPLUG_PACK_INDEX_KEY` when set (one key, replacing the list), else `PACK_INDEX_KEYS`
  (empty in 4a). An empty list refuses before anything is fetched (M3).
- **Fetching the pair (I3)**: a fresh pair whose signature does not verify is fetched once more with a cache-busting
  query (`?t=<Date.now()>` on both), since Pages' CDN or a mid-deploy fetch can serve an index and a signature from two
  publishes. Still not verifying, or any HTTP or network failure, falls back to the verified cache with an `offline`
  note; with no verified cache it is a refusal. The index is capped at 8 MiB and the signature at 1 KiB (M2).
- **Rollback**: the verified cached index's `sequence` is the floor; a fetched index below it is refused (and the cache
  kept). Deleting the cache resets the floor (accepted: the cache is the user's to clear, and a fresh install has none).
- **Downloads** stream through `res.body.getReader()` into `<cache>/.downloads/<id>-<version>-<randomUUID>.rppack`,
  refused as soon as the running total passes the index's `size`, with `Accept-Encoding: identity` (M1: a gzipped
  response's `Content-Length` is the encoded size), an `AbortController` timeout of 60 s without progress, and the file
  removed in a `finally`. Leftovers older than an hour in `.downloads/` are swept at the start (M6).
- **Versions** are `MAJOR.MINOR.PATCH` as native's `isPackVersion` reads them (`PackManifest.cpp:280-295`, no
  prerelease), compared numerically. **Ids** in the index are native's `isPackId` grammar (`PackManifest.cpp:383-388`,
  M11), mirrored in `isIndexPackId`.
- **The network verbs keep the CLI alive (B4).** `search`, `install <id>` and `update` call `keepAlive()` as
  `render.ts:41` does, end with `tjs.exit`, and register `onInterrupt` to delete a partial download and exit 130;
  otherwise the launcher's 10 s backstop (`cli/main.cpp:403-416`) ends a slow download as "session did not complete".
- **The CLI tells a file from an id**: the parser returns `{ verb: "install", arg }`, and `run` decides: an argument
  naming an existing file, containing `/` or `\`, or ending `.rppack` is a file (today's install); one matching
  `<id>` or `<id>@<version>` (native's id grammar, a pack version) is an id; anything else is a usage error (M10).
- **The index repo's sequence (I2)** is `max(live sequence + 1, the UTC time in seconds)`, computed by `build-index.mjs`
  after fetching the live index, which refuses to go backwards; `publish.yml` runs in a `pages` concurrency group that
  never cancels. A renamed workflow or two merges finishing out of order cannot lower it.
- **The index repo checks an archive with `unzip`** (`-p file pack.json`, `-Z1 file`), present on GitHub's Ubuntu
  runners and in this devcontainer, rather than a zip reader of its own.

## File structure

RetroPlug:

| File | Responsibility |
|---|---|
| `packages/native/src/host/packs/PackInstall.{hpp,cpp}` | `InstallExpect`, the check |
| `packages/native/src/host/js/PackLoaderCore.{hpp,cpp}` | `__rp_packHost`, the install hook's id and version |
| `packages/retroplug/src/packs/installPack.ts` | `installPack(file, builders?, expect?)` |
| `packages/retroplug/src/packs/index/webGlobals.d.ts` | the web globals the client uses (B1) |
| `packages/retroplug/src/packs/index/packVersion.ts` | `isPackVersion`, `comparePackVersions`, `isIndexPackId` |
| `packages/retroplug/src/packs/index/indexFormat.ts` | the schema-1 types and `parseIndex` |
| `packages/retroplug/src/packs/index/indexKeys.ts` | `PACK_INDEX_KEYS` (empty), `trustedKeys()` |
| `packages/retroplug/src/packs/index/indexTrust.ts` | `verifyIndex(bytes, sig, keys, opts)` |
| `packages/retroplug/src/packs/index/packHostInfo.ts` | `packHostInfo()` over `__rp_packHost` |
| `packages/retroplug/src/packs/index/fetchIndex.ts` | `indexLocation()`, `fetchIndex()`, `readCachedIndex()` |
| `packages/retroplug/src/packs/index/chooseVersion.ts` | `chooseVersion`, `updatesFor` |
| `packages/retroplug/src/packs/index/downloadPack.ts` | `downloadPack(id, want?, opts?)` |
| `packages/retroplug/cli/sessions/pack.ts` | `search`, `install <id>`, `update`, the list mark |
| `packages/retroplug/test/packs/{pack-version,index-trust,fetch-index,choose-version,download-pack}.test.ts` | the client |
| `packages/retroplug/test/packs/indexFixture.ts` | keypair, signed index, a private scratch folder, a local server |
| `packages/retroplug/test-native/host-fetch.test.ts` | `fetch` and `tjs.serve` on `retroplug-host`, every platform |
| `tools/fixtures/pack-index/make-index.js`, `serve.js` | the CLI tier's signed index and server (plain `.js`, I6) |
| `tools/run-cli-ts-tests.sh` | section 10's new cases |
| `packages/retroplug/scripts/run-tests.mjs`, `run-native-tests.mjs` | clear the two index variables from the child env |

The index repo, `/workspaces/retroplug-packs`:

| File | Responsibility |
|---|---|
| `package.json` | `"type": "module"`, `"engines": { "node": ">=20" }`, scripts, no dependencies |
| `tools/lib/format.mjs` | entry and index validation, the id, version and platform grammar |
| `tools/lib/archive.mjs` | `sha256File`, `readPackJson`, `listEntries` via `unzip`, a capped download |
| `tools/check.mjs` | a PR's checks over the entries it adds or changes |
| `tools/build-index.mjs` | `packs/*.json` to `index.json`, the sequence rule |
| `tools/sign-index.mjs` | `index.json` to `index.json.sig` with `INDEX_SIGNING_KEY` |
| `tools/keygen.mjs` | a keypair: the private half to a 0600 file, the public half printed |
| `test/*.test.mjs` | `node --test` |
| `.github/workflows/check.yml`, `publish.yml` | PR checks; main builds, signs and deploys Pages |
| `README.md`, `AGENTS.md` | how to add a pack; the repo's rules |

---

### Task 1: txiki runs without a cookie jar, carried up the chain

**Files:**
- Modify: `deps/dpf.js/deps/lv_binding_js/deps/txiki/src/lws-utils.c:423-425`
- Pointer commits: `deps/dpf.js/deps/lv_binding_js` (txiki), `deps/dpf.js` (lv_binding_js), RetroPlug (`deps/dpf.js`)

- [ ] **Step 1: Prove the abort.** From the RetroPlug root:

```bash
mkdir -p .superpowers/part4
cat > .superpowers/part4/fetch-probe.js <<'EOF'
const server = tjs.serve({ port: 0, listenIp: "127.0.0.1", fetch: () => new Response("pong") });
const r = await fetch(`http://127.0.0.1:${server.port}/`);
console.log("fetch-probe", r.status, await r.text());
await server.close();
tjs.exit(0);
EOF
timeout 30 build/bin/retroplug-cli .superpowers/part4/fetch-probe.js; echo "exit $?"
```

Expected: an assertion naming `lws-utils.c:424` and a non-zero exit. (A `.js` file is run by the launcher itself; `run`
on a `.ts` would strip it into a tracked folder.)

- [ ] **Step 2: The fix.** In `lws-utils.c` replace

```c
    /* Cookie jar is context-level in lws, must be set here. */
    CHECK_NOT_NULL(qrt->lws.cookie_jar_path);
    info.http_nsc_filepath = qrt->lws.cookie_jar_path;
```

with

```c
    /* Cookie jar is context-level in lws, must be set here. An embedder that never called setCookieJarPath runs with
     * no cookie jar (lws creates none for a null path, and every cookie send and parse checks for one) rather than
     * aborting at its first fetch. */
    info.http_nsc_filepath = qrt->lws.cookie_jar_path;
```

- [ ] **Step 3: Rebuild and prove it.** `cmake --build build --target retroplug-cli tjs-cli -j$(nproc)`, then Step 1's
command: `fetch-probe 200 pong`, `exit 0`. Then txiki's own tests on the standalone `tjs`
(`build/dpfjs/deps/lv_binding_js/deps/txiki/tjs`), from the txiki folder, the way its own CI runs one file (read its
`Makefile` or `.github/workflows` for the form, e.g. `tjs test tests/test-fetch.js`): `test-fetch.js`,
`test-fetch-file-uri.js` and `test-httpserver-misc.js` exit 0.

- [ ] **Step 4: Commit the chain**, each in its repo's message style (`git log -3` there), staging by name:
  - txiki: `fix: run without a cookie jar when the embedder sets no path`
  - lv_binding_js: `chore: txiki runs without a cookie jar when the embedder sets no path`
  - dpf.js: `chore: lv_binding_js with txiki running without a cookie jar`
  - RetroPlug: `deps: dpf.js with txiki's fetch working in every host` (stages `deps/dpf.js` only; `deps/sameboy` stays
    dirty and unstaged).

  Before each pointer commit, `git -C <child> log --oneline -1` shows the commit just made and `git -C <child> status
  --short` is empty.

### Task 2: `fetch` on every host, proven on every platform, early

**Files:**
- Create: `packages/retroplug/test-native/host-fetch.test.ts`

`test:native` runs on `retroplug-host` (a `TjsHostRuntime`, as the CLI, standalone and SDL are) on all four CI platforms.

- [ ] **Step 1: Write the test** (its own declarations: Task 5's `webGlobals.d.ts` does not exist yet):

```ts
// fetch and tjs.serve on a TjsHostRuntime host: txiki aborted at the first fetch until it ran without a cookie jar
// (docs/downloadable-packs-part4a-plan.md Task 1). The pack index client depends on both.
import { test, expect } from "@retroplug/testing";

interface HostResponse {
  readonly status: number;
  text(): Promise<string>;
}
declare const fetch: (url: string) => Promise<HostResponse>;
declare const Response: new (body: string, init?: { status: number }) => unknown;
declare const tjs: {
  serve(o: { port: number; listenIp: string; fetch: (r: { url: string }) => unknown }): {
    readonly port: number;
    close(): Promise<void>;
  };
};
declare const __rp_keepAlive: () => void;

__rp_keepAlive(); // retroplug-host spins UV_RUN_NOWAIT turns with no sleep; a socket round trip can outlast them

test("fetch reaches a local tjs.serve and reads its body", async () => {
  const server = tjs.serve({
    port: 0,
    listenIp: "127.0.0.1",
    fetch: (r) => new Response(`got ${r.url.slice(r.url.indexOf("/", 8))}`),
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.port}/index.json`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("got /index.json");
  } finally {
    await server.close();
  }
});

test("a 404 is an answer, not a throw", async () => {
  const server = tjs.serve({ port: 0, listenIp: "127.0.0.1", fetch: () => new Response("no", { status: 404 }) });
  try {
    expect((await fetch(`http://127.0.0.1:${server.port}/x`)).status).toBe(404);
  } finally {
    await server.close();
  }
});
```

Check `test-native/session-pump.test.ts:48-51` for how a test-native file declares and calls `__rp_keepAlive` and how
the runner ends a kept-alive file, and follow it exactly.

- [ ] **Step 2: Run it.** `pnpm test:native host-fetch` (one filter, no `--`: B3). Expected: 2 passed. Then `pnpm
typecheck`: exit 0.
- [ ] **Step 3: Commit** `test: fetch and tjs.serve on retroplug-host`.
- [ ] **Step 4: Early CI (I9).** Push, in order, txiki, lv_binding_js and dpf.js `retroplug-exit-hook`, then RetroPlug
`feature/modularize` (never force; check `git status` and `git log origin/<branch>..` first). Watch `build.yml` in the
background (`gh run watch` or a polling loop that exits on completion); record the run id and each job's conclusion
in `.superpowers/part4/early-ci.txt`. A failure on any platform is diagnosed before Task 3.

### Task 3: native: `__rp_packHost` and the expected id and version

**Files:**
- Modify: `packages/native/src/host/packs/PackInstall.hpp:36-37`, `PackInstall.cpp:54-69`
- Modify: `packages/native/src/host/js/PackLoaderCore.cpp:259-300`, :394-411; `PackLoaderCore.hpp:22-26`, :43-47
- Test: `packages/native/test/packs/PackInstall.test.cpp` (tag `[packs-install]`, fixture pack `instfix`)

- [ ] **Step 1: Failing Catch2 cases**, beside the hook cases (:301-313, :572-599), with the file's archive helpers and
its `call("…")` lambda:
  - `installPack` with `InstallExpect{"instfix", <its version>}` installs (Now).
  - With the version bumped by one patch it refuses with `the archive is instfix <v>, not the instfix <v'> the index
    named`; the data root's sorted recursive listing is identical before and after and no `.install` staging folder is
    left.
  - With `InstallExpect{"other", <v>}` the same refusal shape.
  - `__rp_packInstall('<file>', 'instfix', '<v'>')` answers that refusal as `{"refused":…}`; with one argument it
    behaves as today; with two (`'<file>', 'instfix'`) or a non-string third it throws `TypeError` naming
    `__rp_packInstall(file, id, version)`.
  - `__rp_packHost()` parses as JSON with `platform` equal to `std::string(currentPlatform())` and `data`/`cache`
    equal to `displayPath` of the roots under the test's `RETROPLUG_PACKS_DIR`/`RETROPLUG_PACKS_CACHE_DIR`.

Run `cmake --build build --target retroplug-packs-test -j$(nproc) && build/bin/retroplug-packs-test "[packs-install]"`:
the new cases fail to compile or fail.

- [ ] **Step 2: Implement.** In `PackInstall.hpp`:

```cpp
// What an index promised the archive is (docs/downloadable-packs-part4-design.md section 2): an archive naming another
// id or version is refused before anything is written.
struct InstallExpect {
    std::string id, version;
};

std::optional<InstallResult> installPack(const PackRoots& roots, const std::filesystem::path& archive,
                                         const PackTable& table, std::string* why, const InstallLimits& limits = {},
                                         const InstallExpect* expect = nullptr);
```

In `PackInstall.cpp`, right after `const PackManifest& m = pack->manifest();`:

```cpp
    if (expect && (m.id != expect->id || m.version != expect->version))
        return refuse(why, "the archive is " + m.id + " " + m.version + ", not the " + expect->id + " " +
                               expect->version + " the index named"),
               std::nullopt;
```

In `PackLoaderCore.cpp`'s `packInstall`: when `argc >= 2`, first check `JS_IsString(argv[1]) && argc >= 3 &&
JS_IsString(argv[2])` and otherwise throw `TypeError("__rp_packInstall(file, id, version) takes the id and version
together, as strings")` before converting anything; then convert all three with `JS_ToCString` and free id and version
on every path (`answer()` at :259-271 frees only the file's string). Pass `&expect` to `installPack`. Declare arity 3 at
its `JS_NewCFunction`. Beside `packKeep`, `packHost` builds `{"platform":…,"data":…,"cache":…}` with the file's
`jsonString` (:103) and `packs::displayPath`, an empty string for an empty root, registered as `__rp_packHost` (arity 0)
inside the `if (refusals)` block. Update the comments at :273-276 and in `PackLoaderCore.hpp`.

- [ ] **Step 3: Run.** The Step 1 command, then the whole `build/bin/retroplug-packs-test`: exit 0.
- [ ] **Step 4: Commit** `packs: the installer takes the id and version an index promised, and __rp_packHost`.

### Task 4: `installPack`'s expectation in TS, and versions

**Files:**
- Modify: `packages/retroplug/src/packs/installPack.ts:30-58`
- Create: `packages/retroplug/src/packs/index/packVersion.ts`
- Test: `packages/retroplug/test/packs/install-pack.test.ts`; create `test/packs/pack-version.test.ts`

- [ ] **Step 1: Failing tests.** In `install-pack.test.ts`: a stub `__rp_packInstall` recording its arguments;
`installPack("/tmp/x.rppack", undefined, { id: "tsfix", version: "1.0.1" })` calls it with `("/tmp/x.rppack",
"tsfix", "1.0.1")`, and `installPack("/tmp/x.rppack")` with exactly one argument. `pack-version.test.ts`:

```ts
import { test, expect } from "@retroplug/testing";
import { comparePackVersions, isIndexPackId, isPackVersion } from "../../src/packs/index/packVersion";

test("the version grammar is native's", () => {
  for (const v of ["0.0.0", "1.2.3", "10.20.30", "999999999.0.1"]) expect(isPackVersion(v)).toBe(true);
  for (const v of ["", "1", "1.2", "1.2.3.4", "01.2.3", "1.02.3", "1.2.3-beta", " 1.2.3", "1.2.x", "1000000000.0.0"])
    expect(isPackVersion(v)).toBe(false);
});

test("versions compare numerically, not as strings", () => {
  expect(comparePackVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
  expect(comparePackVersions("1.2.3", "1.2.3")).toBe(0);
  expect(comparePackVersions("0.9.0", "1.0.0")).toBeLessThan(0);
});
```

plus an `isIndexPackId` case whose accepted and refused ids are read off native's `isPackId`
(`PackManifest.cpp:383-388`): its shortest and longest legal ids pass, one longer and one with an uppercase letter,
an underscore, a leading digit and a leading dash fail (write the cases from that function, not from memory).

Run `pnpm test packs/pack-version`, then `pnpm test packs/install-pack` (one filter per run: B3): both fail.

- [ ] **Step 2: Implement** `packVersion.ts`:

```ts
// Pack versions and ids as native reads them (host/packs/PackManifest.cpp isPackVersion and isPackId): versions are
// MAJOR.MINOR.PATCH, decimal, no leading zero, each part at most nine digits, no prerelease. The index client orders
// versions and checks ids with these.
const PART = "(0|[1-9][0-9]{0,8})";
const VERSION = new RegExp(`^${PART}\\.${PART}\\.${PART}$`);

export function isPackVersion(v: string): boolean {
  return VERSION.test(v);
}

/** Negative, zero or positive as `a` is older than, equal to or newer than `b`; both must be pack versions. */
export function comparePackVersions(a: string, b: string): number {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
```

and `isIndexPackId(id)` as a regex transcribing `isPackId` exactly. In `installPack.ts`: the hook type `(file: string,
id?: string, version?: string) => string`, a third parameter `expect?: { readonly id: string; readonly version: string
}` documented as "what an index promised the archive is", and `expect ? hook(file, expect.id, expect.version) :
hook(file)`.

- [ ] **Step 3: Run** both Step 1 commands: pass. **Commit** `packs: installPack passes an index's id and version; pack
  versions compare`.

### Task 5: the web globals, the index format, the keys and the signature

**Files:**
- Create: `src/packs/index/webGlobals.d.ts`, `indexFormat.ts`, `indexKeys.ts`, `indexTrust.ts` (under
  `packages/retroplug/`)
- Create: `packages/retroplug/test/packs/indexFixture.ts`, `test/packs/index-trust.test.ts`

- [ ] **Step 1: `webGlobals.d.ts` (B1).** An ambient declaration file (no imports or exports, so its declarations are
global), included by `packages/retroplug/tsconfig.json`'s `src` glob. It declares exactly what Tasks 5 to 10 use, typed
from txiki's polyfills (`txiki/src/js/polyfills/fetch/*.js`, `crypto/*.js`, `abort-controller` if present):
`fetch(input: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }): Promise<Response>`;
`Response` (`status`, `ok`, `headers.get(name)`, `text()`, `arrayBuffer()`, `body: { getReader(): { read():
Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } } | null`, and a constructor `(body?: string
| Uint8Array | null, init?: { status?: number; headers?: Record<string, string> })` for test servers); `Request` (`url`,
`method`); `AbortController`/`AbortSignal`; `crypto` (`randomUUID()`, `subtle.generateKey`, `exportKey("raw", …)`,
`importKey("raw", …)`, `sign`, `verify`, `digest`), `CryptoKey`, `CryptoKeyPair`; `atob`, `btoa`. Head comment: these
are txiki's, declared for the shell only; `packages/core/ts/runtime.d.ts` stays the packages' runtime contract, which
the device's mquickjs (no `fetch`) also meets. Run `pnpm typecheck`: exit 0.

- [ ] **Step 2: The test helper** `indexFixture.ts` (used by Tasks 5 to 8):

```ts
// A signed pack index for the client's tests: a fresh Ed25519 keypair per call, so no private key is ever committed.
// scratchDir() gives each caller a folder of its own: the pure tier runs files in parallel (run-tests.mjs:38-43).
declare const tjs: {
  env: Record<string, string | undefined>;
  makeDir(p: string, o?: { recursive?: boolean }): Promise<void>;
};

export interface SignedIndex {
  readonly bytes: Uint8Array;
  readonly sig: string;       // base64 of the 64-byte signature, as index.json.sig holds it
  readonly key: string;       // base64 of the 32-byte raw public key, as RETROPLUG_PACK_INDEX_KEY takes it
  sign(other: Uint8Array): Promise<string>;
}

const b64 = (u: Uint8Array): string => btoa(String.fromCharCode(...u));

export async function signedIndex(index: unknown, kp?: CryptoKeyPair): Promise<SignedIndex> {
  const pair = kp ?? ((await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const sign = async (b: Uint8Array): Promise<string> =>
    b64(new Uint8Array(await crypto.subtle.sign("Ed25519", pair.privateKey, b)));
  const bytes = new TextEncoder().encode(JSON.stringify(index, null, 2) + "\n");
  return { bytes, sig: await sign(bytes), key: b64(raw), sign };
}

export function indexOf(packs: unknown[], sequence = 1): unknown {
  return { schema: 1, sequence, packs };
}

export async function scratchDir(slug: string): Promise<string> {
  const base = (tjs.env.RETROPLUG_PACKS_CACHE_DIR ?? "/tmp").replace(/[\\/][^\\/]*$/, "");
  const dir = `${base}/${slug}-${crypto.randomUUID()}`;
  await tjs.makeDir(dir, { recursive: true });
  return dir;
}
```

plus `serveFiles(files: Map<string, Uint8Array | number>)`, a `tjs.serve` on `127.0.0.1:0` answering a mapped path with
its bytes, a mapped number with that status, anything else 404, and counting requests per path (Tasks 6 and 8 assert on
the counts); it returns `{ base: "http://127.0.0.1:<port>", hits, close() }`.

- [ ] **Step 3: Failing tests** in `index-trust.test.ts`, each `verifyIndex(bytes, sig, keys, { allowLocal })` expecting
`{ index }` or `{ refused }` with exactly these texts:
  - a good index under its key verifies, and `index.packs[0].id` reads back; a signature with a trailing `\n` verifies;
  - one byte of the index changed: `the index's signature does not verify`; a signature from another key: the same;
    two keys, the second the right one: verifies (rotation);
  - an empty key list: `this RetroPlug trusts no index key yet (set RETROPLUG_PACK_INDEX_KEY to use a test index)`;
  - a signature that is not base64 of 64 bytes: `the index's signature is not an Ed25519 signature`; a key that is not
    base64 of 32 bytes: `a trusted index key is not an Ed25519 public key`;
  - a good signature over `{"schema":2,…}`: `this RetroPlug reads index schema 1; update RetroPlug to read this index`;
  - good signatures over JSON missing `sequence`, with pack id `Bad_Id`, version `1.2`, a 63-character `sha256`, a
    `size` of 0, an `apiLevel` of `"4"`, two versions both `1.0.0`, or an `http://` archive URL without `allowLocal`:
    each `the index is malformed: <path>: <what>` (assert the prefix and the path, e.g.
    `packs[0].versions[0].version`); the same `http://127.0.0.1:…` URL with `allowLocal` is accepted;
  - an archive under platform `beos-ppc` beside a good `linux-x64` one: accepted, and the parsed version's `archives`
    has `linux-x64` only (I4).

Run `pnpm test packs/index-trust`: fails.

- [ ] **Step 4: Implement.** `indexFormat.ts`: the types `PackIndex`, `IndexEntry`, `IndexVersion`, `IndexArchive`, the
known platforms `linux-x64`, `linux-arm64`, `macos-universal`, `windows-x64`, and `parseIndex(bytes, { allowLocal })`
returning `{ index } | { refused }`, validating by hand (the grammar is small; a zod schema in the shell bundle buys
nothing here): `schema === 1`; `sequence` a non-negative safe integer; `packs` an array of entries with
`isIndexPackId(id)`, strings `name`, `description`, `license`, and `source` starting `https://`; `versions` a non-empty
array, no version twice, each `{ version: isPackVersion, apiLevel: non-negative integer, archives: object }`; every
archive `{ url, sha256: 64 lowercase hex, size: positive safe integer }`, its URL `https://` (or `http://127.0.0.1:`
under `allowLocal`); archives under unknown platforms dropped after their shape is checked. Unknown fields are ignored.

`indexKeys.ts`:

```ts
// The index keys this RetroPlug trusts (docs/downloadable-packs-part4-design.md section 2): base64 of each 32-byte raw
// Ed25519 public key. A list, so a new key can ship before the old one is retired. Empty until part 4c makes the key.
export const PACK_INDEX_KEYS: readonly string[] = [];

declare const tjs: { env: Record<string, string | undefined> } | undefined;

/** RETROPLUG_PACK_INDEX_KEY replaces the list when set: no weaker than RETROPLUG_PACK_PATH, which loads any code. */
export function trustedKeys(): readonly string[] {
  const k = typeof tjs !== "undefined" ? tjs.env.RETROPLUG_PACK_INDEX_KEY : undefined;
  return k ? [k.trim()] : PACK_INDEX_KEYS;
}
```

`indexTrust.ts`: `verifyIndex(bytes, sig, keys, opts)` refuses an empty list, decodes the signature (`atob` of the
trimmed text, 64 bytes), imports each key (`importKey("raw", …, { name: "Ed25519" }, false, ["verify"])`, 32 bytes),
accepts on the first that verifies, and only then calls `parseIndex`: nothing reads an unverified index.

- [ ] **Step 5: Run** `pnpm test packs/index-trust` and `pnpm typecheck`: pass. **Commit** `packs: the index format and
  its signature`.

### Task 6: `packHostInfo`, `fetchIndex` and the cache

**Files:**
- Create: `src/packs/index/packHostInfo.ts`, `fetchIndex.ts`; `test/packs/fetch-index.test.ts`
- Modify: `packages/retroplug/scripts/run-tests.mjs` (beside :42), `run-native-tests.mjs` (its env setup)

- [ ] **Step 1: The runners clear the index variables** from the child environment, as `run-tests.mjs:42` clears
`RETROPLUG_PACK_PATH`, so a developer's shell cannot colour a run (M7).

- [ ] **Step 2: Failing tests** in `fetch-index.test.ts`. Each case makes its own `scratchDir("fetch-index")`, stubs
`globalThis.__rp_packHost` to answer `{"platform":"linux-x64","data":"<dir>/data","cache":"<dir>/cache"}`, and passes
`{ location, keys }` explicitly, with `serveFiles` serving `index.json` and `index.json.sig`:
  - a good index: `{ index, fetched: "network" }`, and `<cache>/.index/signed` holds the signature line and the served
    bytes;
  - a later index with a higher `sequence` (same key) replaces the cache; one with a lower `sequence` answers
    `{ refused: "the index's sequence 3 is older than the 5 this RetroPlug already has, so it may be a stale copy" }`
    and the cache keeps 5;
  - a served signature that does not match the index on the first request and matches on the second (the server
    answers by hit count): `{ index, fetched: "network" }`, the `.sig` and the index each fetched twice, the second
    time with a `t=` query (I3);
  - a mismatched pair on both requests, with a verified cache: `{ index: <cached>, fetched: "cache", offline: "the
    index's signature does not verify" }`; with no cache: `{ refused: "the index's signature does not verify" }`;
  - the `.sig` answering 404 with a verified cache: `fetched: "cache"` and an `offline` naming `HTTP 404` and the URL;
    with no cache: `{ refused: "the index could not be fetched (HTTP 404 from <url>)" }` (M5);
  - the server closed and a verified cache: `fetched: "cache"` with an `offline` reason; the cached `signed` file
    edited by one byte and the server closed: `{ refused: "the index could not be fetched (<reason>), and the cached
    copy's signature does not verify" }`;
  - an index larger than 8 MiB served: refused as `the index is larger than 8 MiB`;
  - a plain path and a `file://` URL (built from the scratch path, with a space in a folder name, percent-encoded in
    the URL) to a written `index.json` and `.sig`: `fetched: "network"` (the word names a fetch, not the cache);
  - an empty key list: `{ refused: "this RetroPlug trusts no index key yet …" }` and the server saw no request (M3);
  - `readCachedIndex()` answers the verified cached index, or `undefined` with none, and the server sees no request;
  - `__rp_packHost` absent, or its `cache` empty: `{ refused: "this host keeps no pack index" }`;
  - `indexLocation()` with nothing set is `DEFAULT_INDEX_URL` (the runner cleared the variables).

Run `pnpm test packs/fetch-index`: fails.

- [ ] **Step 3: Implement.** `packHostInfo.ts`:

```ts
// This host's pack platform and roots (__rp_packHost, host/js/PackLoaderCore.cpp), or undefined on a host that
// installs no pack (a bare runtime; the pure test tier without a stub).
export interface PackHostInfo {
  readonly platform: string;
  readonly data: string;
  readonly cache: string;
}

export function packHostInfo(): PackHostInfo | undefined {
  const hook = (globalThis as { __rp_packHost?: () => string }).__rp_packHost;
  if (!hook) return undefined;
  try {
    return JSON.parse(hook()) as PackHostInfo;
  } catch {
    return undefined;
  }
}
```

`fetchIndex.ts`:

```ts
export const DEFAULT_INDEX_URL = "https://tommitytom.github.io/retroplug-packs/index.json";

export interface IndexOptions {
  readonly location?: string;          // default indexLocation()
  readonly keys?: readonly string[];   // default trustedKeys()
}

export type FetchIndexResult =
  | { readonly index: PackIndex; readonly fetched: "network" | "cache"; readonly offline?: string }
  | { readonly refused: string };

export function indexLocation(): string;                                         // RETROPLUG_PACK_INDEX or the default
export async function fetchIndex(opts?: IndexOptions): Promise<FetchIndexResult>; // never rejects
export async function readCachedIndex(opts?: IndexOptions): Promise<PackIndex | undefined>;
```

Order in `fetchIndex`: keys (empty refuses), `packHostInfo()` (no cache root refuses), the verified cache (its sequence
is the floor), then the pair: `http(s)` through `fetch` with a 30 s `AbortController` timeout (non-2xx is a failure
naming status and URL; bodies read through the reader with the 8 MiB and 1 KiB caps), anything else a file (`file://`
stripped and decoded, a leading `/` before a Windows drive letter dropped) through `tjs.readFile`. A verify failure on a
fetched pair retries once with `?t=<Date.now()>` appended to both URLs (local files are not retried). Failure with a
verified cache falls back to it with `offline`; without one it is the refusal. A verified pair below the floor is the
rollback refusal. Success writes the cache as Decisions describe (one file, a unique temp, one rename; a write failure
ignored) and answers `fetched: "network"`. `allowLocal` is `location !== DEFAULT_INDEX_URL`.

- [ ] **Step 4: Run** `pnpm test packs/fetch-index` and `pnpm typecheck`: pass. **Commit** `packs: fetch the signed
  index, cache it and refuse a rollback`.

### Task 7: `chooseVersion` and `updatesFor`

**Files:**
- Create: `src/packs/index/chooseVersion.ts`; `test/packs/choose-version.test.ts`

- [ ] **Step 1: Failing tests** over hand-built entries, with `API_LEVEL` from `src/generated/apiLevel.ts` (the cases
say `API_LEVEL` and `API_LEVEL + 1`, never a literal level):
  - 1.0.0, 1.2.0 and 1.10.0 at the host's level with `linux-x64` archives: `chooseVersion(e, undefined, "linux-x64")`
    answers 1.10.0 and its archive; 1.10.0 at `API_LEVEL + 1`: 1.2.0;
  - every version at another level: `tsfix has no version for API level <L> (the newest, 1.10.0, needs level <L+1>)`;
  - versions at the level but none for `windows-x64`: `tsfix has no archive for windows-x64`;
  - `want` 1.2.0 answers it; `want` 9.9.9: `tsfix has no version 9.9.9`; `want` at the wrong level: `tsfix 1.10.0 needs
    API level <L+1>, and this RetroPlug is <L>`; `want` without the platform: `tsfix 1.2.0 has no archive for
    windows-x64`;
  - an empty platform: `this platform has no pack archives`;
  - `updatesFor(index, [{ id: "tsfix", version: "1.0.0" }], "linux-x64")` is a map `tsfix -> 1.10.0`; an installed
    1.10.0 gives nothing; an id not in the index gives nothing.

Run `pnpm test packs/choose-version`: fails.

- [ ] **Step 2: Implement:**

```ts
export type Chosen =
  | { readonly version: string; readonly archive: IndexArchive }
  | { readonly refused: string };

export function chooseVersion(entry: IndexEntry, want: string | undefined, platform: string): Chosen;

/** id to the newest fitting version newer than the given one, for each given id the index carries. The caller passes
 *  each installed pack's newer of its active and pending versions. */
export function updatesFor(index: PackIndex, installed: readonly { id: string; version: string }[],
                           platform: string): Map<string, string>;
```

Sort a copy of `entry.versions` with `comparePackVersions`, newest first; the first at `API_LEVEL` carrying `platform`
wins; the refusal texts are exactly Step 1's.

- [ ] **Step 3: Run** `pnpm test packs/choose-version`: pass. **Commit** `packs: choose an index version for this host`.

### Task 8: `downloadPack`

**Files:**
- Create: `src/packs/index/downloadPack.ts`; `test/packs/download-pack.test.ts`

- [ ] **Step 1: Failing tests.** Each case: its own `scratchDir("download-pack")`, the stubbed `__rp_packHost`, a stub
`__rp_packInstall(file, id, version)` that records its arguments, reads the file (asserting it exists and holds the
served bytes) and answers `{"id","version","dir","takesEffect":"restart"}`; the archive is a fixed 1024-byte
`Uint8Array` (the stub never unzips), its real size and SHA-256 in the index, everything served by `serveFiles`:
  - a good download installs: the stub saw the id and version, the answer is `installPack`'s, `.downloads/` is empty
    afterwards, and the archive request carried `Accept-Encoding: identity`;
  - `downloadPack("tsfix", "1.0.0")` installs that version;
  - 1025 bytes served: `{ refused: "tsfix 1.0.0's archive is larger than the 1024 bytes the index named" }`, the stub
    never called, `.downloads/` empty; 1023 bytes: `tsfix 1.0.0's archive is 1023 bytes, not the 1024 the index named`;
  - the right size, one byte changed: `tsfix 1.0.0's archive does not have the SHA-256 the index named`;
  - the archive URL answering 500: `tsfix 1.0.0's archive could not be downloaded (HTTP 500 from <url>)`;
  - `nope`: `the index has no pack named nope`; no key: the index's refusal;
  - the stub refusing (`the archive is tsfix 1.0.0, not …`): that refusal, `.downloads/` empty;
  - a file in `.downloads/` with an mtime two hours old is gone after any call; one a minute old stays (M6);
  - `opts.index` given: no index request reaches the server (M8: `update` verifies once).

Run `pnpm test packs/download-pack`: fails.

- [ ] **Step 2: Implement:**

```ts
export type DownloadPackResult = InstallPackResult;

/** Download `id` (or `id` at `want`) from the index, verify it and install it. Never rejects: a refusal is the answer.
 *  `opts.index` is an index the caller already verified (pack update); `opts.signal` cancels (the CLI's Ctrl-C). */
export async function downloadPack(id: string, want?: string, opts?: IndexOptions & {
  readonly index?: PackIndex;
  readonly signal?: AbortSignal;
  readonly builders?: Partial<Record<HalfKind, HalfBuilder>>;
}): Promise<DownloadPackResult>;
```

Order: `packHostInfo()`; sweep `.downloads/`; the index (`opts.index` or `fetchIndex(opts)`); the entry;
`chooseVersion(entry, want, info.platform)`; fetch the archive with `Accept-Encoding: identity`, the caller's signal and
a 60 s no-progress timeout; refuse a non-2xx; read through the reader into the open download file, refusing (and
`cancel()`ing the reader) as soon as the running total passes `size`; compare the final size; digest the written bytes
(read back with `tjs.readFile`, or kept in one buffer when the size is under the index's cap: choose one and say why
in a comment) and compare lowercase hex; `installPack(file, opts?.builders, { id, version })`; remove the file in a
`finally`. An archive URL is only ever fetched from a verified index.

- [ ] **Step 3: Run** `pnpm test packs/download-pack`, then the whole tier `pnpm test` and `pnpm typecheck`: exit 0, the
skip baseline unchanged. **Commit** `packs: download, verify and install a pack from the index`.

### Task 9: the CLI's `search`, `install <id>`, `update` and the list mark

**Files:**
- Modify: `packages/retroplug/cli/sessions/pack.ts` (`PackArgs` :22-26, `USAGE` :28, `parsePackArgs` :33-57, `noteOf`
  :66-74, `HELP` :214-232, `run` :234-264)
- Modify: `packages/retroplug/test/cli/pack-tool.test.ts`, `test/cli/recorded-help.json:62-66`,
  `test/cli/recorded-index.json` (the `pack` row)

- [ ] **Step 1: Failing pure tests** in `pack-tool.test.ts`:
  - `parsePackArgs(["install", "tsfix"])` is `{ verb: "install", arg: "tsfix" }`; any single argument parses the same
    way; `["install"]` and `["install", "a", "b"]` throw `pack install: expected a .rppack file or a pack id
    (<id> or <id>@<version>)`;
  - `installTarget(arg, exists)` (pure; `run` passes a real file check): `("./x.rppack", false)`, `("x.rppack",
    false)`, `("dir/x", false)`, `("dir\\x", false)` and `("tsfix", true)` are `{ file }`; `("tsfix", false)` is `{ id:
    "tsfix" }`; `("tsfix@1.0.1", false)` adds `version: "1.0.1"`; `("Bad!", false)` and `("tsfix@1.2", false)` are
    `{ usage: <the install usage> }`;
  - `["search"]` is `{ verb: "search", text: "" }`, `["search", "nes", "gb"]` joins with a space;
  - `["update"]` is `{ verb: "update" }`; `["update", "tsfix"]` adds the id; `["update", "a", "b"]` throws `pack
    update: expected at most one pack id`;
  - `USAGE` reads `pack: expected install <file.rppack|id[@version]>, search [text], update [id], list [--json], remove
    <id> or new <id> [dir]`;
  - `formatSearch(rows)` over `{ id, version?, license, source, note }` pads columns as `formatListing` does (`-` for a
    missing version, the source after the licence: M9); `[]` prints `no packs match`;
  - `noteOf` on a row with `update: "1.0.1"` ends with `update available: 1.0.1`.

Run `pnpm test cli/pack-tool`: fails.

- [ ] **Step 2: Implement.**
  - `install`: `installTarget(arg, <tjs.stat succeeds>)`; a file installs as today; an id: `keepAlive()`,
    `onInterrupt` aborting an `AbortController` passed as `opts.signal` (the download is removed by `downloadPack`'s
    `finally`) and then `tjs.exit(130)`, `downloading <id>…` on stderr, `downloadPack(id, version, { signal })`, then
    exactly today's `installLines` and refusal texts (so e2e strings match file installs), and `tjs.exit` with the
    result's code.
  - `search`: `keepAlive()`, `fetchIndex()`; a refusal throws `pack search: <reason>`; an `offline` answer prints
    `using the cached index (<reason>)` on stderr first; each entry whose id, name or description contains the text
    (case-insensitive; every entry when empty) is a row: `chooseVersion` gives the version and `note: name`, or no
    version and `note: <its refusal>`.
  - `update [id]`: `keepAlive()`, `fetchIndex()` once; the rows from `packListing()`; only installed packs count (a row
    whose `origin` is `installed`, or a development row's installed version), rows marked for removal are skipped, and
    each counts at the newer of its active and pending versions (M8); an id given but not installed throws `pack
    update: <id> is not installed`; `updatesFor`, then `downloadPack(id, newest, { index, signal })` for each,
    printing each result's `installLines` or `pack update: <id>: <refusal>` and carrying on; exit 1 if any refused;
    none to do: `every installed pack is up to date`.
  - The list mark: `readCachedIndex()` once (never a fetch), `updatesFor` with `packHostInfo()?.platform`, attached as
    `update` on the printed rows; `--json` carries `"update"` only when present.
  - `HELP` gains the three verbs, the two environment variables and a line saying the index is fetched only by
    `search`, `install <id>` and `update`; the summary becomes `install, search, update, list, remove and scaffold
    packs`. `recorded-help.json` and `recorded-index.json` are updated byte for byte to match.

- [ ] **Step 3: Run** `pnpm test cli/pack-tool`, then `pnpm test cli/cli` (the recorded help), then `pnpm typecheck`:
  pass. **Commit** `cli: pack search, install <id>, update and the list's update mark`.

### Task 10: the CLI's end-to-end cases

**Files:**
- Create: `tools/fixtures/pack-index/make-index.js`, `tools/fixtures/pack-index/serve.js`
- Modify: `tools/run-cli-ts-tests.sh` section 10, as a new block after the file-install cases (:1015-1071)

Both fixtures are plain `.js` files the launcher runs in-process (`"$CLI" file.js args…`), as the script's Ctrl-C cases
are (:648-680): `run` on a `.ts` strips into a tracked folder (M12) and runs a child a signal never reaches (I6).
Arguments come from `globalThis.__rp_hostArgs` or however `cli/session.ts:30`'s `hostArgs()` reads them (check and
follow it).

- [ ] **Step 1: The fixtures.**
  - `make-index.js <outdir> <base-url> <api-level> <sequence> <keyfile> <id> <version> <archive> [<id> <version>
    <archive>]…`: if `<keyfile>` exists, the keypair is read from it (PKCS#8 private and raw public, base64, one per
    line), otherwise generated and written there (so a case can reuse a key and show the floor: M14); for each triple
    the archive's size and SHA-256; an entry per id, `{ id, name: id, description: "fixture", license: "MIT", source:
    "https://github.com/retroplug/fixture", versions: [...] }`, each version `{ version, apiLevel, archives: <the same
    `{ url: <base-url>/<archive file name>, sha256, size }` under all four platforms> }`; writes `index.json` (two-space
    JSON and a newline) and `index.json.sig`; prints `key <base64 raw public key>`; `tjs.exit(0)`.
  - `serve.js <dir> <portfile>`: `__rp_keepAlive()`, `tjs.serve` on `127.0.0.1:0` answering `/<name>` with that file
    of `<dir>` (404 otherwise, no `..`), writes the port to `<portfile>`, prints `ready`.

- [ ] **Step 2: The cases**, with the script's `check`, `contains`, `contains_line`, `wait_ready` (:642-647) and the
section's `mkpack`/`retag` archives (tsfix 1.0.0 and 1.0.1), all on fresh roots: a wrapper `pki()` setting
`RETROPLUG_PACKS_DIR="$PK2"`, `RETROPLUG_PACKS_CACHE_DIR="$PK2C"` (I5), `RETROPLUG_PACK_PATH=""`,
`RETROPLUG_NO_BUNDLED_PACKS=1`. The API level comes from `sed -n 's/.*"apiLevel": *\([0-9]*\).*/\1/p'
"$PACKS/tsfix/1.0.0/pack.json"` (M13). At the top of the block one `serve.js` serves `$AR` and the index folders (B2),
started in the background, `wait_ready`, port read from its file; killed and `wait`ed at the block's end (also on the
script's `EXIT` trap).
  - **By path, archives over HTTP:** an index over tsfix 1.0.0 (`RETROPLUG_PACK_INDEX="$IDX1/index.json"`, the key
    printed by `make-index.js`): `pack search` lists `tsfix 1.0.0 MIT https://github.com/retroplug/fixture tsfix`; `pack
    search nomatch` prints `no packs match`; `pack install tsfix`: exit 0, `tsfix 1.0.0 installed`, `loaded`; then `pki
    tsfix-hello` prints `hello from the ts fixture pack`.
  - **Update:** a second index over 1.0.0 and 1.0.1, same key file, a higher sequence: `pack list` (fetching nothing)
    shows no update; `pack search` caches the new index; `pack list` then shows `update available: 1.0.1`; `pack
    update` prints `takes effect at the next launch (1.0.0 is loaded)`; `pack update` again: `every installed pack is up
    to date`.
  - **Rollback:** the first index (lower sequence, same key) as the location: `pack search` exits 1 with `older than
    the`.
  - **Over HTTP:** `pack install tsfix@1.0.0` into another fresh root through `http://127.0.0.1:$port/<idx>/index.json`:
    installed.
  - **Refusals**, each exit 1 with the data root's `find | sort` identical before and after and `$PK2C/.downloads`
    empty: a key from another file (`the index's signature does not verify`); `index.json` edited after signing (same);
    an archive whose bytes differ from the index's (`does not have the SHA-256 the index named`); an index naming tsfix
    1.0.1 whose URL, size and hash are tsfix-1.0.0.rppack's (`the archive is tsfix 1.0.0, not the tsfix 1.0.1 the index
    named`: I8); `pack install nope` (`the index has no pack named nope`); no `RETROPLUG_PACK_INDEX_KEY` (`trusts no
    index key yet`).
  - `pack install "$AR/tsfix-1.0.0.rppack"` still installs from the file.

- [ ] **Step 3: Run** `pnpm test:cli-ts`: exit 0, the new `ok` lines present, and no `serve.js` process left
  (`pgrep -f pack-index/serve.js` finds none). **Commit** `test: the index commands end to end, by path and over HTTP`.

### Task 11: the index repo's tools

**Files:** a new repo at `/workspaces/retroplug-packs` (`git init -b main`; outside RetroPlug; not pushed in 4a).

- [ ] **Step 1: Tests first** (`test/*.test.mjs`, run by `node --test` with no path argument, which behaves the same
on Node 20 and 22), fixtures built by the tests themselves with `zip` from a written `pack.json` (and, for native
cases, an empty file at `native/<platform>/<lib>`), no binaries committed:
  - `format`: a good entry passes; an id not its file name, a bad id, a bad version, a duplicate version, an unknown
    platform, a 63-character `sha256`, and a URL outside `https://github.com/<owner>/<repo>/releases/download/` of the
    entry's own `source`, each refused with a path and a reason.
  - `check` (base and head copies of `packs/`; archives served by a local `node:http` server, the URL rule relaxed only
    by the test's `--allow-local`): a new version whose archive has the right size and hash and whose `pack.json`
    names the entry's id, version and `apiLevel` passes; a hash mismatch, a size mismatch, a `pack.json` naming
    another id, a native-carrying archive listed under a platform whose library (`halves.native` under
    `native/<platform>/`) it lacks, a TS-only archive not listed under all four platforms, and a download past the cap
    (256 MiB, set lower by the test) each fail; a published version changed or removed fails with `a published version
    never changes: ship a new version`; a changed `source` fails (`source never changes once a version is published`);
    a head with no base `packs/` folder (the first PR) checks every entry as new.
  - `build-index`: two entries give `{ "schema": 1, "sequence": <n>, "packs": [...] }` sorted by id, two-space JSON
    and a final newline, byte-stable for one sequence; the sequence is `max(live + 1, now in seconds)`; given a live
    sequence above now, it is live + 1; `--live` naming an index whose sequence is not below the chosen one fails (I2).
  - `sign-index`: with a key from `keygen`, the signature verifies with `node:crypto`'s `verify(null, …)` against the
    printed public key; a missing `INDEX_SIGNING_KEY` exits 1 naming it, and no output contains key material.
  - `keygen <file>`: writes the private key (PKCS#8 DER, base64) with mode 0600, prints only `public <base64 raw 32
    bytes>`, refuses to overwrite.

- [ ] **Step 2: Implement** with `node:crypto` (`generateKeyPairSync("ed25519")`, `sign(null, bytes, key)`, the raw
public key as the SPKI DER's last 32 bytes), `node:fs`, `node:child_process` (`execFileSync("unzip", ["-p", file,
"pack.json"])`, `["-Z1", file]`), `fetch` with a byte cap for downloads. `check.mjs <base-dir> <head-dir>
[--allow-local]`. `build-index.mjs --out <dir> [--live <url-or-file>]`.

- [ ] **Step 3: The workflows.** `check.yml` (`pull_request`): checkout with `fetch-depth: 0`, Node 22, `npm test`,
then the base tree extracted with `mkdir -p "$RUNNER_TEMP/base" && (git archive origin/main packs | tar -x -C
"$RUNNER_TEMP/base") || true` (no `packs/` on main yet is fine: M17), then `node tools/check.mjs "$RUNNER_TEMP/base/packs"
packs`. `publish.yml` (`push` to main and `workflow_dispatch`): `concurrency: { group: pages, cancel-in-progress: false
}`; `permissions: { contents: read, pages: write, id-token: write }`; one job with `environment: { name: github-pages,
url: ${{ steps.deployment.outputs.page_url }} }`; steps `actions/checkout`, `actions/setup-node` (22), `npm test`,
`actions/configure-pages`, `node tools/build-index.mjs --out site --live
https://tommitytom.github.io/retroplug-packs/index.json` (a missing live index on the first publish is fine), `node
tools/sign-index.mjs site/index.json` with `INDEX_SIGNING_KEY: ${{ secrets.INDEX_SIGNING_KEY }}` on that step only,
`actions/upload-pages-artifact` (`path: site`), `actions/deploy-pages` (`id: deployment`) (M18). Pin each action at the
major the RetroPlug workflows use where they share one; read the current majors for the Pages actions from their
READMEs.

- [ ] **Step 4: Docs.** `README.md`: what the index is; the entry format with an example; adding a pack or a version
by pull request; a published version and a pack's `source` never change; TS-only packs list one archive under every
platform; where the index is served; the sequence rule. `AGENTS.md`: the signing key is a secret, never echoed or
committed; no Python; no attribution trailers in commits; the format is RetroPlug's
`packages/retroplug/src/packs/index/indexFormat.ts` too and changes in both together.

- [ ] **Step 5: Run** `npm test` in `/workspaces/retroplug-packs`: exit 0. Commit there (`index: the entry format, the
checks, the build, signing and the workflows`); record the commit in `.superpowers/part4/index-repo.txt`.

### Task 12: docs

**Files:** `spec/02-native-host.md` (the install hook's id and version, `__rp_packHost`), `spec/06-build-test.md` (the
index client and its cache, `RETROPLUG_PACK_INDEX` and `RETROPLUG_PACK_INDEX_KEY`, the index repo and its CI, the new
tests), `spec/07-remaining-work.md` (part 4a built; the open items below), `docs/downloadable-packs-loading-design.md`'s
road (part 4 in progress), `docs/downloadable-packs-part4-design.md` (status: 4a built; and its section 3's fetch
sentence, `<cache>/index/` and `<cache>/downloads/`, and section 2's cache description corrected to what was built:
the txiki fix, the dot folders, the one-file cache, the retry, unknown platforms ignored: M20), `AGENTS.md` only if a
rule is needed (the index's signing key is the user's secret; one line, linking spec/06).

- [ ] **Step 1:** Write them. Docs and comments wrap at 120 columns, no em dashes, no "step N".
- [ ] **Step 2: Commit** `docs: part 4a is built: the index client, the CLI's commands and the index repo's tools`.

### Task 13: Gate A

- [ ] **Step 1: The local verify set**, each command's exit code recorded in `.superpowers/part4/gate-a-local.txt`:
`./build.sh`, `pnpm typecheck`, `pnpm check:boundaries`, `pnpm test`, `pnpm test:native`, `pnpm test:native:packs`,
`pnpm test:plugin`, `pnpm test:ui`, `pnpm test:ui:packs`, `pnpm test:cli-ts`, `pnpm test:cli-ts:packs`,
`build/bin/retroplug-packs-test`, and `npm test` in the index repo. All exit 0.
- [ ] **Step 2: Push** RetroPlug `feature/modularize` (pre-approved for CI), watch `build.yml` in the background, and
record the run and each job's conclusion in `.superpowers/part4/gate-a-ci.txt`. A failure is diagnosed and fixed, never
re-run away without a reason.

## Open questions this plan leaves (to spec/07 when found true)

- The index format is written twice (RetroPlug's `indexFormat.ts`, the index repo's `format.mjs`); only review keeps them
  together until a shared fixture is checked by both.
- Rollback protection lasts as long as the cache: clearing it accepts any signed index once.
- `pack list`'s mark is as fresh as the last `search`, `install` or `update`; nothing refreshes the cache on its own until
  4b's opt-in check.
- The design's per-host fetch smoke is proven on `retroplug-host` (CLI, standalone and SDL share `TjsHostRuntime`); the
  UI host's, which 4b's Settings fetches from, is 4b's first item.
- `tools/run-cli-ts-tests.sh` still calls `python3` in its render-golden cases (:412, :418, :442), and
  `tools/arm-sysroot.sh` and `tools/run-sdl-controller.sh` use it too, against the no-Python rule; not 4a's, listed for
  the user. The script's `run … --out` after the path (:288) is the same stripping bug M12 avoids.
