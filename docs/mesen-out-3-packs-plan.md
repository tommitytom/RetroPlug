# Mesen out, part 3: retroplug-packs packs-ci Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** retroplug-packs gains `packs-ci`, the CI that RetroPlug's `mesen-downstream`, `smsggdj-downstream`,
`risa-downstream` jobs and `pack-index-live.yml` were: every index entry's `source` built and tested by its own
`tools/ci.sh` against a chosen RetroPlug commit's SDK, Mesen first and handed to the carts that ride it, plus the
live-index install on all four platforms (design `docs/mesen-out-design.md`, sections 2.4 and 4.4).

**Architecture:** One workflow, `.github/workflows/packs-ci.yml`, with a `plan` job (it picks the RetroPlug commit and
its `build.yml` run, and runs `node tools/packs-ci.mjs plan` to put the entries in levels from their newest version's
`provides` and `requires`), two level jobs that call a reusable workflow `.github/workflows/packs-ci-entry.yml` once
per entry (checkout `source`, fetch the SDK, unpack the packs the level before built as `RETROPLUG_<ID>_PACK` version
folders, run the pack's `tools/fetch-sdk.sh` and `tools/ci.sh`), and a `live` job moved from RetroPlug's
`pack-index-live.yml` whose versions and tags come from the live index through `node tools/packs-ci.mjs live`, not
from pinned tags. The data the order keys on is already in `packs/*.json`: nothing is added to the entry format.

**Tech Stack:** GitHub Actions (bash steps, `gh`, `jq`, reusable workflows), Node 20+ built-ins only (`node:test`,
`node:util` `parseArgs`), no npm dependencies, no Python.

## Review amendments

Made by the plan review; each is applied where it says.

- **The live job keeps `pack for-rom` before each install** (checked against RetroPlug's `pack-index-live.yml`: Mesen's
  `.nes`, smsggdj's `.sms` and risa's written iNES header are each named by `for-rom` before `pack install`). Task 5's
  `live` job already carries all three; no change.
- **The default branch input stays `feature/modularize`**, flagged for the user in Background and in Task 7 Step 1's
  report: it changes when RetroPlug's active line returns to `main`.
- **Every push, PR, merge and dispatch in Task 7 is its own stop-and-ask step**, never implied by an earlier answer.
- **The RetroPlug commit an acceptance run builds against** must be at or after the commit the Mesen repo's `main`
  pins in its `sdk.json` (Task 7 Step 2b): part 2's knob table imports `systemKnobs` and `droppedKnobs`, which
  RetroPlug's SDK exports only from its part 1 Task 0b commit on. If Mesen's `main` carries that table, a run against
  e337fdcac fails Mesen's `console-knobs` for a reason that is not packs-ci's.

---

## Background the implementer needs

- **Where the work happens:** `/workspaces/retroplug-packs`, branch `feature/packs-ci`, cut from `origin/main`. The
  local checkout is on `add-smsggdj-0.1.1` (23f5620) and its local `main` (e685d87) and `origin/main` ref (e639ceb)
  are stale; GitHub's `main` is 6717675 (the merge of 23f5620). Task 1 fetches first.
- **What moves, from `/workspaces/mesen-out/.github/workflows/build.yml` and `pack-index-live.yml`:**
  - `mesen-downstream`: Mesen's `tools/fetch-sdk.sh <dir> linux-x64` with `RETROPLUG_SDK_ARCHIVE` set, then
    `tools/ci.sh <sdk> <build>` with `RP_PARITY_REQUIRE_TARGET=1`, and the `mesen-*.rppack` uploaded for the carts.
    Its other two steps (the `pack new` template and `approach-c-pack`) are RetroPlug's own SDK proofs and stay in
    RetroPlug (part 4.5's `sdk-fixture` job); they are not part of this plan.
  - `smsggdj-downstream` (`RP_PARITY_REQUIRE_TARGET`, `RP_RENDER_GOLDEN_REQUIRE_TARGET`) and `risa-downstream` (those
    two and `RP_KIT_GOLDEN_REQUIRE_TARGET`): the Mesen archive unpacked with `cmake -E tar xf` into
    `<tmp>/mesen/<version>`, handed over as `RETROPLUG_MESEN_PACK`, then the cart's `tools/fetch-sdk.sh` and
    `tools/ci.sh`. They checked the cart out at the commit `.github/downstream/<cart>.json` pinned.
  - `pack-index-live.yml`: four platforms, the SDK from the newest green `build.yml` run on `feature/modularize` whose
    artifact is alive, Mesen/smsggdj/risa checked out at `MESEN_TAG` v0.3.1, `SMSGGDJ_TAG` v0.1.1, `RISA_TAG` v0.1.1.
- **The data the plan keys on.** Each `packs/<id>.json` version may carry `provides.platforms`, `requires.platforms`
  and `requires.packs` (equal to the archive's `pack.json`, enforced by `check.mjs`). Today: Mesen 0.3.1 provides
  `nes, sms, gg, gba`; smsggdj 0.1.1 requires `sms, gg`; risa 0.1.1 requires `nes`. So "smsggdj and risa need Mesen"
  is derived, not listed. A required platform no entry provides (Game Boy, say) is RetroPlug's own and needs nothing.
- **The hand-off contract** generalises what the carts already do: a pack's `tools/ci.sh` reads the version folder of
  each pack it needs from `RETROPLUG_<ID>_PACK` (`<ID>` = id upper-cased, `-` as `_`), which for Mesen is the
  existing `RETROPLUG_MESEN_PACK`. A built pack is `<build>/packs/<id>-<version>.rppack`, as all three `ci.sh` write.
- **Pins and tags.** The design says "its pins and tags move with it", but it also says each entry is built at its
  source's default branch. The two conflict for the pins: this plan builds the default branch and drops
  `.github/downstream/*.json`. A `source_refs` dispatch input (`risa=<branch>`) covers what the pins were for: running
  a RetroPlug change against a cart branch re-recorded for it. The tags are replaced by data: `packs-ci.mjs live`
  picks, per pack, the version RetroPlug's `chooseVersion` installs (the newest at exactly the SDK's `apiLevel` with
  an archive for the platform; `packages/retroplug/src/packs/index/chooseVersion.ts`) and its tag from that archive's
  URL. Against the live index today at API level 6 that is v0.3.1, v0.1.1, v0.1.1, the pinned tags exactly, and an
  API level no published Mesen matches still fails the job, as the pinned tags made it.
- **The golden env.** Every leg sets all three `RP_*_REQUIRE_TARGET` to `1`. That is what the downstream jobs did in
  effect: each variable only turns an off-target skip into a failure, the leg runs on the target (linux-x64,
  ubuntu-24.04, gcc 13), and no pack reads a variable it was not given there (Mesen's repo reads only
  `RP_PARITY_REQUIRE_TARGET`, smsggdj's reads no `RP_KIT_*`; checked with `git grep REQUIRE_TARGET` in each).
- **The RetroPlug commit.** `build.yml` keeps `retroplug-sdk-<platform>` 90 days. By hand, `retroplug_commit` names
  it; otherwise it is the newest green run on `retroplug_branch`, default **`feature/modularize`** (RetroPlug's
  GitHub default branch is `main`, but the active line is `feature/modularize`, as `pack-index-live.yml` already
  assumed). **Flag for the user:** when the active line returns to `main`, the input default and its fallback in
  packs-ci.yml both change. Only `push` and `workflow_dispatch` runs count: a `pull_request` run of `build.yml`
  checks out the merge commit, so its SDK's `retroplug-sdk.json` names a commit that is not the one asked for (the
  leg checks the SDK's commit against the plan's). Today the query below lists one run, 49693497277
  (`workflow_dispatch`, `feature/modularize`), its artifact alive until 2027-03-16, and it is also the newest green
  run on `feature/modularize`:

  ```bash
  runs="repos/tommitytom/RetroPlug/actions/workflows/build.yml/runs"
  gh api "$runs?status=success&head_sha=e337fdcac3f80dc6be7ef1caf8361f0276e65b14" \
    --jq '.workflow_runs[] | "\(.id) \(.event)"'
  ```
- **The token.** The pack repos read RetroPlug's artifacts with `GH_TOKEN: ${{ secrets.RETROPLUG_SDK_TOKEN ||
  github.token }}`, and none of them, nor retroplug-packs, sets `RETROPLUG_SDK_TOKEN` today (checked with
  `gh api repos/tommitytom/<repo>/actions/secrets`): the run's own token reads the public repo's artifacts, as their
  green CI shows. packs-ci reuses that expression, puts it on the download steps alone (never job-wide, so no pack's
  own scripts see it), and never prints it.
- **GitHub constraints that shape the gate.** `workflow_dispatch` (and `schedule`) only work once the workflow file is
  on the default branch. Before the merge, the `push` trigger on packs-ci's own files runs it on the branch, with the
  default commit resolution. Any merge to `main` also runs `publish.yml` (a re-signed index with a new sequence and
  the same packs).

## File Structure

All paths in `/workspaces/retroplug-packs`.

| File | Change | Responsibility |
|---|---|---|
| `tools/lib/format.mjs` | modify | export the existing `sourceParts` |
| `tools/lib/packsCi.mjs` | create | the plan (levels, hand-off, `source_refs`) and the live-index version choice |
| `tools/packs-ci.mjs` | create | the CLI: `plan` (GITHUB_OUTPUT lines) and `live` (GITHUB_ENV lines) |
| `testlib/helpers.mjs` | modify | `packVersion`, `packEntry` fixtures |
| `test/packs-ci-plan.test.mjs` | create | the library's tests |
| `test/packs-ci-cli.test.mjs` | create | the CLI's tests |
| `.github/workflows/packs-ci.yml` | create | plan, level-0, level-1, live |
| `.github/workflows/packs-ci-entry.yml` | create | one entry built and tested (reusable) |
| `README.md` | modify | the packs-ci section, the tools list, a line in "Adding a pack" |
| `AGENTS.md` | modify | three rules |

Out of scope: removing RetroPlug's jobs, pins and `pack-index-live.yml` (part 4.5), and repointing the pack repos'
`tools/ci.sh` comments and READMEs that name RetroPlug's downstream jobs (their own repos, parts 4.3 and 4.6).

## Rules for implementers

- Edit and create files with the Edit and Write tools only (no `sed -i`, no heredocs into tracked files).
- Stage by name (`git add <path> ...`), never `git add -A` or `git add .`; never `git stash`.
- Never push, open a pull request, merge, or dispatch a workflow without the user's explicit ask (Task 7 is that gate).
- Commits carry no `Co-Authored-By` trailer and no attribution of any kind.
- Obey `/workspaces/retroplug-packs/AGENTS.md`: Node built-ins only, no npm dependencies, no Python in any form, the
  Node 20 floor, no em dash characters, comments and docs wrapped at 120 columns, tests through `npm test`
  (`node --test`, no path argument) with fixtures built by the tests and no binaries committed, and the signing key
  never echoed, logged or printed.
- TDD: each code task writes its tests first and watches them fail for the stated reason before the code exists.

---

### Task 1: The branch and the baseline

**Files:** none changed.

- [ ] **Step 1: Fetch and cut the branch from GitHub's main**

```bash
git -C /workspaces/retroplug-packs fetch origin
git -C /workspaces/retroplug-packs status --short
git -C /workspaces/retroplug-packs switch -c feature/packs-ci origin/main
git -C /workspaces/retroplug-packs log --oneline -1
```

Expected: `status --short` prints nothing (clean), and the log line is
`6717675 Merge pull request #11 from tommitytom/add-smsggdj-0.1.1`. If `status` is not clean, stop and ask the user.

- [ ] **Step 2: Record the test baseline**

```bash
cd /workspaces/retroplug-packs && npm test 2>&1 | grep -E '^# (pass|fail)'
```

Expected: `# fail 0` and a `# pass N` line. Note N: after Task 4 it is N + 23.

---

### Task 2: The plan (levels and hand-off from provides and requires)

**Files:**
- Modify: `tools/lib/format.mjs` (line 41)
- Modify: `testlib/helpers.mjs` (append)
- Create: `tools/lib/packsCi.mjs`
- Test: `test/packs-ci-plan.test.mjs`

- [ ] **Step 1: Add the fixtures to `testlib/helpers.mjs`**

Append at the end of the file:

```js

// A version of pack `id` for the packs-ci tests: API level 6 unless `extra` says otherwise, and one archive per
// platform named, a release asset of https://github.com/o/<id>.
export function packVersion(id, version, extra = {}, platforms = ["linux-x64"]) {
  const archives = {};
  for (const p of platforms) {
    archives[p] = {
      url: `https://github.com/o/${id}/releases/download/v${version}/${id}-${version}.rppack`,
      sha256: "a".repeat(64),
      size: 10,
    };
  }
  return { version, apiLevel: 6, archives, ...extra };
}

// An entry of pack `id` whose source is https://github.com/o/<id>, holding `versions`.
export function packEntry(id, ...versions) {
  return { id, name: id, description: "a fixture", license: "MIT", source: `https://github.com/o/${id}`, versions };
}
```

- [ ] **Step 2: Write the failing tests, `test/packs-ci-plan.test.mjs`**

```js
// packs-ci's plan (tools/lib/packsCi.mjs): the entries in levels from their newest provides and requires, the packs
// each one is handed, and the source_refs input.
import { test } from "node:test";
import assert from "node:assert/strict";
import { envPart, handoffEnv, newestVersion, parseRefs, planPacksCi, sourceRepo } from "../tools/lib/packsCi.mjs";
import { packEntry, packVersion } from "../testlib/helpers.mjs";

// A console whose older version provides nothing, and two carts riding its platforms (cart-b also needs gb, which
// no entry provides).
const consolePack = () =>
  packEntry("console", packVersion("console", "1.0.0"),
    packVersion("console", "1.1.0", { provides: { platforms: ["nes", "sms"] } }));
const cartA = () =>
  packEntry("cart-a", packVersion("cart-a", "0.1.0", { requires: { platforms: ["nes"], packs: [] } }));
const cartB = () => packEntry("cart-b", packVersion("cart-b", "0.2.0", { requires: { platforms: ["sms", "gb"] } }));
// One planned entry from o/<id>, handed the packs `handoff` names, at `ref`.
const item = (id, handoff = [], ref = "") =>
  ({ id, repo: `o/${id}`, ref, handoff: handoff.map((h) => ({ id: h, env: handoffEnv(h) })) });

test("a pack is handed over as RETROPLUG_<ID>_PACK", () => {
  assert.equal(handoffEnv("mesen"), "RETROPLUG_MESEN_PACK");
  assert.equal(handoffEnv("my-pack2"), "RETROPLUG_MY_PACK2_PACK");
  assert.equal(envPart("cart-a"), "CART_A");
});

test("the newest version is by number, not by text or position", () => {
  const e = packEntry("console", packVersion("console", "0.9.0"), packVersion("console", "0.10.0"),
    packVersion("console", "0.2.0"));
  assert.equal(newestVersion(e).version, "0.10.0");
});

test("an entry's source names its repository", () => {
  assert.equal(sourceRepo("https://github.com/tommitytom/RetroPlug-mesen"), "tommitytom/RetroPlug-mesen");
  assert.throws(() => sourceRepo("https://gitlab.com/o/r"),
    { message: /is not https:\/\/github\.com\/<owner>\/<repo>$/ });
});

test("source_refs reads <id>=<ref> items split by spaces, commas or newlines", () => {
  assert.deepEqual(parseRefs(""), new Map());
  assert.deepEqual(parseRefs(undefined), new Map());
  assert.deepEqual(parseRefs(" cart-a=feature/x, cart-b=v1.2.0\nconsole=0123abc "),
    new Map([["cart-a", "feature/x"], ["cart-b", "v1.2.0"], ["console", "0123abc"]]));
});

test("source_refs refuses a malformed item and an id named twice", () => {
  for (const bad of ["cart-a", "=main", "cart-a=", "Cart=main", "cart-a=x;y", "cart-a=a=b"]) {
    assert.throws(() => parseRefs(bad), { message: /is not <pack id>=<branch, tag or commit>$/ }, bad);
  }
  assert.throws(() => parseRefs("cart-a=x cart-a=y"), { message: "source_refs: cart-a is named twice" });
});

test("a console is level 0, and the carts that need its platforms are level 1, handed it", () => {
  assert.deepEqual(planPacksCi([cartB(), consolePack(), cartA()]),
    [[item("console")], [item("cart-a", ["console"]), item("cart-b", ["console"])]]);
});

test("only the newest version's provides and requires count", () => {
  const stale = packEntry("console", packVersion("console", "1.0.0", { provides: { platforms: ["nes"] } }),
    packVersion("console", "1.1.0"));
  assert.deepEqual(planPacksCi([stale, cartA()]), [[item("cart-a"), item("console")], []]);
  const cartC = packEntry("cart-c", packVersion("cart-c", "0.1.0", { requires: { platforms: ["sms"] } }),
    packVersion("cart-c", "0.2.0"));
  assert.deepEqual(planPacksCi([consolePack(), cartC]), [[item("cart-c"), item("console")], []]);
});

test("every entry providing a required platform is handed over, and an entry never needs itself", () => {
  const other = packEntry("other", packVersion("other", "2.0.0", { provides: { platforms: ["nes"] } }));
  const selfish = packEntry("selfish", packVersion("selfish", "1.0.0",
    { provides: { platforms: ["gba"] }, requires: { platforms: ["gba"], packs: ["selfish"] } }));
  assert.deepEqual(planPacksCi([consolePack(), other, cartA(), selfish]),
    [[item("console"), item("other"), item("selfish")], [item("cart-a", ["console", "other"])]]);
});

test("a pack required by id is needed, and one the index does not list is refused", () => {
  const byId = packEntry("cart-c", packVersion("cart-c", "0.1.0", { requires: { packs: ["console"] } }));
  assert.deepEqual(planPacksCi([consolePack(), byId]), [[item("console")], [item("cart-c", ["console"])]]);
  const ghost = packEntry("cart-d", packVersion("cart-d", "0.1.0", { requires: { packs: ["ghost"] } }));
  assert.throws(() => planPacksCi([ghost]), { message: "cart-d requires pack ghost, which the index does not list" });
});

test("a cycle of needs is refused", () => {
  const a = packEntry("a", packVersion("a", "1.0.0", { requires: { packs: ["b"] } }));
  const b = packEntry("b", packVersion("b", "1.0.0", { requires: { packs: ["a"] } }));
  assert.throws(() => planPacksCi([b, a]), { message: "a cycle of needs: a -> b -> a" });
});

test("an entry above the last level is refused, and a deeper plan hands over what is needed through another", () => {
  const a = packEntry("a", packVersion("a", "1.0.0"));
  const b = packEntry("b", packVersion("b", "1.0.0", { requires: { packs: ["a"] } }));
  const c = packEntry("c", packVersion("c", "1.0.0", { requires: { packs: ["b"] } }));
  assert.throws(() => planPacksCi([a, b, c]),
    { message: /^packs-ci has jobs for levels 0 to 1, and c is at level 2 \(it needs b\): add a level-2 job/ });
  assert.deepEqual(planPacksCi([a, b, c], { maxLevels: 3 }),
    [[item("a")], [item("b", ["a"])], [item("c", ["a", "b"])]]);
});

test("source_refs sets an entry's ref, and naming an entry the index does not list is refused", () => {
  assert.deepEqual(planPacksCi([consolePack(), cartA()], { refs: new Map([["cart-a", "rerecord/api-7"]]) }),
    [[item("console")], [item("cart-a", ["console"], "rerecord/api-7")]]);
  assert.throws(() => planPacksCi([consolePack()], { refs: new Map([["ghost", "main"]]) }),
    { message: "source_refs: the index lists no pack ghost" });
});
```

- [ ] **Step 3: Run them and watch them fail**

```bash
cd /workspaces/retroplug-packs && node --test test/packs-ci-plan.test.mjs 2>&1 \
  | grep -E "ERR_MODULE_NOT_FOUND|^# (pass|fail)"
```

Expected: an `ERR_MODULE_NOT_FOUND` line naming `tools/lib/packsCi.mjs`, and `# fail 1` (the file fails to load).

- [ ] **Step 4: Export `sourceParts` from `tools/lib/format.mjs`**

Replace

```js
function sourceParts(source) {
```

with

```js
// { owner, repo } of a https://github.com/<owner>/<repo> source, or null.
export function sourceParts(source) {
```

- [ ] **Step 5: Write `tools/lib/packsCi.mjs`**

```js
// packs-ci's data (tools/packs-ci.mjs, .github/workflows/packs-ci.yml): which entries it builds in which order and
// which built packs each one is handed.
//
// The order comes from the entries alone. An entry needs every other entry whose newest version provides a platform
// its newest version requires, and every pack its newest version requires by id; a platform no entry provides is
// RetroPlug's own (Game Boy, say) and needs nothing. An entry that needs nothing is level 0, any other one level above
// the highest of what it needs, and it is handed every pack it needs, directly or through another, as the version
// folder RETROPLUG_<ID>_PACK names.

import { compareVersions, isPackId, sourceParts } from "./format.mjs";

// The levels packs-ci.yml has jobs for (level-0 and level-1).
export const MAX_LEVELS = 2;

// A source_refs ref: a branch, tag or commit, in characters no shell or URL reads specially.
const REF_RE = /^[A-Za-z0-9._/-]+$/;

const list = (v) => (Array.isArray(v) ? v : []);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The newest version of a valid entry, by MAJOR.MINOR.PATCH.
export function newestVersion(entry) {
  return entry.versions.reduce((a, b) => (compareVersions(a.version, b.version) >= 0 ? a : b));
}

// A pack id as part of an environment variable's name: upper case, '-' as '_'.
export function envPart(id) {
  return id.toUpperCase().replaceAll("-", "_");
}

// The variable a pack's tools/ci.sh reads for the version folder of a pack it needs: RETROPLUG_MESEN_PACK for mesen.
export function handoffEnv(id) {
  return `RETROPLUG_${envPart(id)}_PACK`;
}

// "<owner>/<repo>" of an entry's source.
export function sourceRepo(source) {
  const p = sourceParts(source);
  if (!p) throw new Error(`${JSON.stringify(source)} is not https://github.com/<owner>/<repo>`);
  return `${p.owner}/${p.repo}`;
}

// The source_refs input, "<id>=<ref>" items split by spaces, commas or newlines, as a Map; empty text is none.
export function parseRefs(text) {
  const out = new Map();
  for (const item of String(text ?? "").split(/[\s,]+/).filter(Boolean)) {
    const at = item.indexOf("=");
    const id = item.slice(0, at);
    const ref = item.slice(at + 1);
    if (at < 1 || !isPackId(id) || !REF_RE.test(ref)) {
      throw new Error(`source_refs: ${JSON.stringify(item)} is not <pack id>=<branch, tag or commit>`);
    }
    if (out.has(id)) throw new Error(`source_refs: ${id} is named twice`);
    out.set(id, ref);
  }
  return out;
}

// The valid entries in `maxLevels` levels, each sorted by id: { id, repo, ref, handoff }, where ref is the source_refs
// override or "" (the source's default branch) and handoff is [{ id, env }] for every pack the entry needs, directly
// or through another, sorted by id. Throws on a ref for an id the entries do not hold, a pack required by id that
// they do not hold, a cycle, or an entry above the last level.
export function planPacksCi(entries, { refs = new Map(), maxLevels = MAX_LEVELS } = {}) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  for (const id of refs.keys()) {
    if (!byId.has(id)) throw new Error(`source_refs: the index lists no pack ${id}`);
  }
  const newest = new Map(entries.map((e) => [e.id, newestVersion(e)]));
  const needs = new Map();
  for (const e of entries) {
    const v = newest.get(e.id);
    const want = new Set();
    for (const platform of list(v.requires?.platforms)) {
      for (const o of entries) {
        if (o.id !== e.id && list(newest.get(o.id).provides?.platforms).includes(platform)) want.add(o.id);
      }
    }
    for (const id of list(v.requires?.packs)) {
      if (!byId.has(id)) throw new Error(`${e.id} requires pack ${id}, which the index does not list`);
      if (id !== e.id) want.add(id);
    }
    needs.set(e.id, [...want].sort(byText));
  }

  const level = new Map();
  const path = [];
  const levelOf = (id) => {
    if (level.has(id)) return level.get(id);
    const at = path.indexOf(id);
    if (at >= 0) throw new Error(`a cycle of needs: ${[...path.slice(at), id].join(" -> ")}`);
    path.push(id);
    const l = needs.get(id).reduce((m, n) => Math.max(m, levelOf(n) + 1), 0);
    path.pop();
    level.set(id, l);
    return l;
  };
  const allNeeds = (id) => {
    const seen = new Set();
    const walk = (x) => {
      for (const n of needs.get(x)) {
        if (!seen.has(n)) {
          seen.add(n);
          walk(n);
        }
      }
    };
    walk(id);
    return [...seen].sort(byText);
  };

  const levels = Array.from({ length: maxLevels }, () => []);
  for (const e of [...entries].sort((a, b) => byText(a.id, b.id))) {
    const l = levelOf(e.id);
    if (l >= maxLevels) {
      throw new Error(
        `packs-ci has jobs for levels 0 to ${maxLevels - 1}, and ${e.id} is at level ${l} (it needs ` +
          `${needs.get(e.id).join(", ")}): add a level-${l} job to .github/workflows/packs-ci.yml and raise ` +
          "MAX_LEVELS in tools/lib/packsCi.mjs",
      );
    }
    levels[l].push({
      id: e.id,
      repo: sourceRepo(e.source),
      ref: refs.get(e.id) ?? "",
      handoff: allNeeds(e.id).map((id) => ({ id, env: handoffEnv(id) })),
    });
  }
  return levels;
}
```

- [ ] **Step 6: Run the tests and the suite**

```bash
cd /workspaces/retroplug-packs && node --test test/packs-ci-plan.test.mjs 2>&1 | grep -E '^# (pass|fail)'
cd /workspaces/retroplug-packs && npm test 2>&1 | grep -E '^# (pass|fail)'
```

Expected: `# pass 12` and `# fail 0` for the file; `# pass N+12` and `# fail 0` for the suite.

- [ ] **Step 7: Commit**

```bash
cd /workspaces/retroplug-packs
git add tools/lib/format.mjs tools/lib/packsCi.mjs testlib/helpers.mjs test/packs-ci-plan.test.mjs
git commit -m "packs-ci: the plan, the entries in levels from their newest provides and requires"
```

---

### Task 3: The version a client installs from the live index

**Files:**
- Modify: `tools/lib/packsCi.mjs` (append)
- Test: `test/packs-ci-plan.test.mjs` (import line, append)

- [ ] **Step 1: Write the failing tests**

In `test/packs-ci-plan.test.mjs` replace the import line

```js
import { envPart, handoffEnv, newestVersion, parseRefs, planPacksCi, sourceRepo } from "../tools/lib/packsCi.mjs";
```

with

```js
import {
  envPart, handoffEnv, liveChoice, newestVersion, parseRefs, planPacksCi, sourceRepo,
} from "../tools/lib/packsCi.mjs";
```

and append:

```js

// A pack at two API levels, its older level-6 version alone carrying a windows-x64 archive.
const twoLevels = () =>
  packEntry("console",
    packVersion("console", "0.1.0", {}, ["linux-x64", "windows-x64"]),
    packVersion("console", "0.3.0", { apiLevel: 7 }),
    packVersion("console", "0.2.0"));

test("live: the newest version at the API level, and the release tag its archive's URL names", () => {
  assert.deepEqual(liveChoice(twoLevels(), 6, "linux-x64"), { version: "0.2.0", tag: "v0.2.0" });
  assert.deepEqual(liveChoice(twoLevels(), 7, "linux-x64"), { version: "0.3.0", tag: "v0.3.0" });
  const e = twoLevels();
  e.versions[2].archives["linux-x64"].url = "https://github.com/o/console/releases/download/console-r2/c.rppack";
  assert.deepEqual(liveChoice(e, 6, "linux-x64"), { version: "0.2.0", tag: "console-r2" });
});

test("live: an older version at the level serves a platform the newer one has no archive for", () => {
  assert.deepEqual(liveChoice(twoLevels(), 6, "windows-x64"), { version: "0.1.0", tag: "v0.1.0" });
});

test("live: no version at the level, or none with the platform's archive, is refused", () => {
  assert.deepEqual(liveChoice(twoLevels(), 5, "linux-x64"),
    { refused: "console has no version for API level 5 (the newest, 0.3.0, is level 7)" });
  assert.deepEqual(liveChoice(twoLevels(), 6, "macos-universal"),
    { refused: "console has no archive for macos-universal at API level 6" });
});
```

- [ ] **Step 2: Run them and watch them fail**

```bash
cd /workspaces/retroplug-packs && node --test test/packs-ci-plan.test.mjs 2>&1 \
  | grep -E "does not provide an export named 'liveChoice'|^# (pass|fail)"
```

Expected: a `SyntaxError` line `does not provide an export named 'liveChoice'`, and `# fail 1`.

- [ ] **Step 3: Append `liveChoice` to `tools/lib/packsCi.mjs`**

```js

// The version of an entry a client at `apiLevel` on `platform` installs when no version is named (RetroPlug's
// chooseVersion, packages/retroplug/src/packs/index/chooseVersion.ts): the newest at exactly that API level with an
// archive for the platform, and the release tag that archive's URL names. { refused } when there is none.
export function liveChoice(entry, apiLevel, platform) {
  const sorted = [...entry.versions].sort((a, b) => compareVersions(b.version, a.version));
  const fitting = sorted.filter((v) => v.apiLevel === apiLevel);
  if (fitting.length === 0) {
    const n = sorted[0];
    const newest = `the newest, ${n.version}, is level ${n.apiLevel}`;
    return { refused: `${entry.id} has no version for API level ${apiLevel} (${newest})` };
  }
  for (const v of fitting) {
    if (Object.prototype.hasOwnProperty.call(v.archives, platform)) {
      // A valid URL is https://github.com/<owner>/<repo>/releases/download/<tag>/<asset>.
      return { version: v.version, tag: new URL(v.archives[platform].url).pathname.split("/")[5] };
    }
  }
  return { refused: `${entry.id} has no archive for ${platform} at API level ${apiLevel}` };
}
```

- [ ] **Step 4: Run the tests and the suite**

```bash
cd /workspaces/retroplug-packs && node --test test/packs-ci-plan.test.mjs 2>&1 | grep -E '^# (pass|fail)'
cd /workspaces/retroplug-packs && npm test 2>&1 | grep -E '^# (pass|fail)'
```

Expected: `# pass 15`, `# fail 0`; the suite `# pass N+15`, `# fail 0`.

- [ ] **Step 5: Commit**

```bash
cd /workspaces/retroplug-packs
git add tools/lib/packsCi.mjs test/packs-ci-plan.test.mjs
git commit -m "packs-ci: the version a client installs from the live index, and its release tag"
```

---

### Task 4: `tools/packs-ci.mjs`, the plan and live commands

**Files:**
- Create: `tools/packs-ci.mjs`
- Test: `test/packs-ci-cli.test.mjs`

- [ ] **Step 1: Write the failing tests, `test/packs-ci-cli.test.mjs`**

```js
// tools/packs-ci.mjs: `plan` prints the levels as GITHUB_OUTPUT lines, `live` the chosen versions as GITHUB_ENV lines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, packEntry, packVersion, runNode, scratch, writeEntry } from "../testlib/helpers.mjs";

const consolePack = () => packEntry("console", packVersion("console", "1.1.0", { provides: { platforms: ["nes"] } }));
const cartA = () => packEntry("cart-a", packVersion("cart-a", "0.1.0", { requires: { platforms: ["nes"] } }));
const liveConsole = () =>
  packEntry("console", packVersion("console", "0.2.0"), packVersion("console", "0.3.0", { apiLevel: 7 }));

function packsDir(t, ...entries) {
  const dir = join(scratch(t), "packs");
  for (const e of entries) writeEntry(dir, e);
  return dir;
}

function indexFile(t, ...entries) {
  const file = join(scratch(t), "index.json");
  writeFileSync(file, JSON.stringify({ schema: 1, sequence: 1, packs: entries }));
  return file;
}

const packsCi = (args) => runNode("tools/packs-ci.mjs", args);

test("plan prints the levels as GITHUB_OUTPUT lines, each handoff as JSON text", (t) => {
  const dir = packsDir(t, consolePack(), cartA());
  const want =
    'level0=[{"id":"console","repo":"o/console","ref":"","handoff":"[]"}]\n' +
    'level1=[{"id":"cart-a","repo":"o/cart-a","ref":"",' +
    '"handoff":"[{\\"id\\":\\"console\\",\\"env\\":\\"RETROPLUG_CONSOLE_PACK\\"}]"}]\n';
  for (const args of [["plan", "--packs", dir], ["plan", "--packs", dir, "--refs="]]) {
    const r = packsCi(args);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, want);
  }
});

test("plan takes --refs, and refuses an unknown ref id and an unreadable entry", (t) => {
  const dir = packsDir(t, consolePack(), cartA());
  const r = packsCi(["plan", "--packs", dir, "--refs", "cart-a=rerecord/x"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^level1=\[\{"id":"cart-a","repo":"o\/cart-a","ref":"rerecord\/x",/m);
  const unknown = packsCi(["plan", "--packs", dir, "--refs", "ghost=main"]);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /source_refs: the index lists no pack ghost/);
  writeFileSync(join(dir, "broken.json"), "{");
  const broken = packsCi(["plan", "--packs", dir]);
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /broken\.json: not valid JSON/);
  assert.equal(broken.stdout, "");
});

test("plan refuses a cycle", (t) => {
  const a = packEntry("a", packVersion("a", "1.0.0", { requires: { packs: ["b"] } }));
  const b = packEntry("b", packVersion("b", "1.0.0", { requires: { packs: ["a"] } }));
  const r = packsCi(["plan", "--packs", packsDir(t, a, b)]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /a cycle of needs: a -> b -> a/);
});

test("plan over this repo's packs places every entry exactly once", () => {
  const r = packsCi(["plan", "--packs", join(ROOT, "packs")]);
  assert.equal(r.status, 0, r.stderr);
  const placed = r.stdout.trim().split("\n")
    .flatMap((line) => JSON.parse(line.slice(line.indexOf("=") + 1)).map((i) => i.id));
  const files = readdirSync(join(ROOT, "packs")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  assert.deepEqual(placed.sort(), files.sort());
});

test("live prints <ID>_VERSION, <ID>_TAG and <ID>_REPO for each id named", (t) => {
  const file = indexFile(t, liveConsole(), cartA());
  const r = packsCi(["live", "--index", file, "--api-level", "6", "--platform", "linux-x64", "console", "cart-a"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout,
    "CONSOLE_VERSION=0.2.0\nCONSOLE_TAG=v0.2.0\nCONSOLE_REPO=o/console\n" +
    "CART_A_VERSION=0.1.0\nCART_A_TAG=v0.1.0\nCART_A_REPO=o/cart-a\n");
});

test("live refuses a pack the index does not list, and one with no version at the API level", (t) => {
  const file = indexFile(t, liveConsole());
  const args = ["live", "--index", file, "--platform", "linux-x64"];
  const ghost = packsCi([...args, "--api-level", "6", "ghost"]);
  assert.equal(ghost.status, 1);
  assert.match(ghost.stderr, /the index lists no pack ghost/);
  const old = packsCi([...args, "--api-level", "5", "console"]);
  assert.equal(old.status, 1);
  assert.match(old.stderr, /console has no version for API level 5 \(the newest, 0\.3\.0, is level 7\)/);
  assert.equal(old.stdout, "");
});

test("live refuses an entry the format refuses", (t) => {
  const bad = liveConsole();
  bad.source = "https://example.com/o/console";
  const r = packsCi(["live", "--index", indexFile(t, bad), "--api-level", "6", "--platform", "linux-x64", "console"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /console: source: must be https:\/\/github\.com\/<owner>\/<repo>/);
});

test("a usage error exits 2", () => {
  const cases = [
    [],
    ["nope"],
    ["plan"],
    ["plan", "--packs", "packs", "extra"],
    ["plan", "--bogus"],
    ["live", "--index", "i.json", "--platform", "linux-x64", "console"],
    ["live", "--index", "i.json", "--api-level", "six", "--platform", "linux-x64", "console"],
    ["live", "--index", "i.json", "--api-level", "6", "--platform", "linux-x64"],
  ];
  for (const args of cases) {
    const r = packsCi(args);
    assert.equal(r.status, 2, JSON.stringify(args));
    assert.match(r.stderr, /^usage: packs-ci\.mjs plan/, JSON.stringify(args));
  }
});
```

- [ ] **Step 2: Run them and watch them fail**

```bash
cd /workspaces/retroplug-packs && node --test test/packs-ci-cli.test.mjs 2>&1 | grep -E '^# (pass|fail)'
```

Expected: `# pass 0` and `# fail 8` (node cannot find `tools/packs-ci.mjs`, so every run exits 1 with no output).

- [ ] **Step 3: Write `tools/packs-ci.mjs`**

```js
// packs-ci.mjs plan --packs <dir> [--refs "<id>=<ref> ..."]
//   The entries packs-ci builds (tools/lib/packsCi.mjs), as GITHUB_OUTPUT lines level0=<json> and level1=<json>: each
//   a matrix list of { id, repo, ref, handoff }, handoff being the JSON text of [{ id, env }] (exactly "[]" when the
//   entry needs nothing). Fails on an invalid entry, a --refs id the entries do not hold, a pack required by id that
//   they do not hold, a cycle, or an entry above the last level.
// packs-ci.mjs live --index <index.json> --api-level <n> --platform <platform> <id>...
//   For each id, the version a client at that API level on that platform installs from the index, as GITHUB_ENV lines
//   <ID>_VERSION, <ID>_TAG (its release tag) and <ID>_REPO (its source's owner/repo), <ID> being the id in upper case
//   with '-' as '_'. Fails when the index lists no such pack, the entry is not valid, or it has no fitting version.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadEntries } from "./build-index.mjs";
import { validateEntry } from "./lib/format.mjs";
import { isMain } from "./lib/main.mjs";
import { envPart, liveChoice, parseRefs, planPacksCi, sourceRepo } from "./lib/packsCi.mjs";

const USAGE = [
  'usage: packs-ci.mjs plan --packs <dir> [--refs "<id>=<ref> ..."]',
  "       packs-ci.mjs live --index <index.json> --api-level <n> --platform <platform> <id>...",
].join("\n");

function usage() {
  console.error(USAGE);
  return 2;
}

function plan(args) {
  const { values, positionals } = parseArgs({
    args,
    options: { packs: { type: "string" }, refs: { type: "string" } },
    allowPositionals: true,
  });
  if (!values.packs || positionals.length > 0) return usage();
  const { entries, errors } = loadEntries(values.packs);
  if (errors.length > 0) {
    for (const e of errors) console.error(e);
    return 1;
  }
  let levels;
  try {
    levels = planPacksCi(entries, { refs: parseRefs(values.refs ?? "") });
  } catch (e) {
    console.error(e.message);
    return 1;
  }
  levels.forEach((items, i) => {
    const matrix = items.map((it) => ({ ...it, handoff: JSON.stringify(it.handoff) }));
    process.stdout.write(`level${i}=${JSON.stringify(matrix)}\n`);
  });
  return 0;
}

function live(args) {
  const { values, positionals } = parseArgs({
    args,
    options: { index: { type: "string" }, "api-level": { type: "string" }, platform: { type: "string" } },
    allowPositionals: true,
  });
  const apiLevel = values["api-level"];
  if (!values.index || !values.platform || !/^[0-9]+$/.test(apiLevel ?? "") || positionals.length === 0) {
    return usage();
  }
  let index;
  try {
    index = JSON.parse(readFileSync(values.index, "utf8"));
  } catch {
    console.error(`${values.index}: not a readable JSON index`);
    return 1;
  }
  if (!Array.isArray(index?.packs)) {
    console.error(`${values.index}: has no packs list`);
    return 1;
  }
  const lines = [];
  const problems = [];
  for (const id of positionals) {
    const entry = index.packs.find((p) => p?.id === id);
    if (!entry) {
      problems.push(`the index lists no pack ${id}`);
      continue;
    }
    const bad = validateEntry(entry, id);
    if (bad.length > 0) {
      problems.push(...bad.map((b) => `${id}: ${b}`));
      continue;
    }
    const chosen = liveChoice(entry, Number(apiLevel), values.platform);
    if (chosen.refused) {
      problems.push(chosen.refused);
      continue;
    }
    const p = envPart(id);
    lines.push(`${p}_VERSION=${chosen.version}`, `${p}_TAG=${chosen.tag}`, `${p}_REPO=${sourceRepo(entry.source)}`);
  }
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    return 1;
  }
  process.stdout.write(lines.join("\n") + "\n");
  return 0;
}

function main(argv) {
  const [command, ...rest] = argv;
  try {
    if (command === "plan") return plan(rest);
    if (command === "live") return live(rest);
  } catch (e) {
    if (typeof e?.code === "string" && e.code.startsWith("ERR_PARSE_ARGS")) return usage();
    throw e;
  }
  return usage();
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
```

- [ ] **Step 4: Run the tests and the suite**

```bash
cd /workspaces/retroplug-packs && node --test test/packs-ci-cli.test.mjs 2>&1 | grep -E '^# (pass|fail)'
cd /workspaces/retroplug-packs && npm test 2>&1 | grep -E '^# (pass|fail)'
```

Expected: `# pass 8`, `# fail 0`; the suite `# pass N+23`, `# fail 0`.

- [ ] **Step 5: The plan over the real entries**

```bash
cd /workspaces/retroplug-packs && node tools/packs-ci.mjs plan --packs packs --refs=
```

Expected, exactly:

```
level0=[{"id":"mesen","repo":"tommitytom/RetroPlug-mesen","ref":"","handoff":"[]"}]
level1=[{"id":"risa","repo":"tommitytom/RetroPlug-risa","ref":"","handoff":"[{\"id\":\"mesen\",\"env\":\"RETROPLUG_MESEN_PACK\"}]"},{"id":"smsggdj","repo":"tommitytom/RetroPlug-smsggdj","ref":"","handoff":"[{\"id\":\"mesen\",\"env\":\"RETROPLUG_MESEN_PACK\"}]"}]
```

- [ ] **Step 6: The live choice over the published index equals the tags pack-index-live.yml pins**

```bash
d="$(mktemp -d)" && curl -fsSL --retry 3 -o "$d/index.json" https://tommitytom.github.io/retroplug-packs/index.json \
  && node /workspaces/retroplug-packs/tools/packs-ci.mjs live --index "$d/index.json" --api-level 6 \
       --platform linux-x64 mesen smsggdj risa; rm -rf "$d"
```

Expected, exactly (the pinned `MESEN_TAG` v0.3.1, `SMSGGDJ_TAG` v0.1.1 and `RISA_TAG` v0.1.1):

```
MESEN_VERSION=0.3.1
MESEN_TAG=v0.3.1
MESEN_REPO=tommitytom/RetroPlug-mesen
SMSGGDJ_VERSION=0.1.1
SMSGGDJ_TAG=v0.1.1
SMSGGDJ_REPO=tommitytom/RetroPlug-smsggdj
RISA_VERSION=0.1.1
RISA_TAG=v0.1.1
RISA_REPO=tommitytom/RetroPlug-risa
```

If the index has moved on (a newer version at level 6), the lines name it instead; that is the job taking data over
pins, not a failure. Say so in the task report.

- [ ] **Step 7: Commit**

```bash
cd /workspaces/retroplug-packs
git add tools/packs-ci.mjs test/packs-ci-cli.test.mjs
git commit -m "packs-ci: tools/packs-ci.mjs, the plan and live commands"
```

---

### Task 5: The workflows

**Files:**
- Create: `.github/workflows/packs-ci-entry.yml`
- Create: `.github/workflows/packs-ci.yml`

- [ ] **Step 1: Write `.github/workflows/packs-ci-entry.yml`**

```yaml
# One index entry, for packs-ci.yml, which calls this once per entry and level: the entry's source (its default
# branch, or the ref source_refs named), the chosen RetroPlug commit's linux-x64 SDK, each pack it needs handed over as
# the version folder RETROPLUG_<ID>_PACK names (built by the level before, in this run), then the pack's own
# tools/fetch-sdk.sh and tools/ci.sh with every golden held exact. linux-x64 alone: it is the target the goldens are
# exact on, and each pack's own CI covers the other platforms. The .rppack it builds is kept as packs-ci-<id> for the
# next level.
#
# The token that reads RetroPlug's artifacts is set on the download step alone: the pack's own scripts never see it.
name: packs-ci-entry

on:
  workflow_call:
    inputs:
      id:
        type: string
        required: true
      repo:
        type: string
        required: true
      ref:
        type: string
        required: false
        default: ""
      handoff:
        type: string
        required: true
      sdk_run:
        type: string
        required: true
      sdk_commit:
        type: string
        required: true
    secrets:
      RETROPLUG_SDK_TOKEN:
        required: false

jobs:
  pack:
    name: ${{ inputs.id }}
    runs-on: ubuntu-24.04
    timeout-minutes: 120
    permissions:
      contents: read
      actions: read
    defaults:
      run:
        shell: bash
    env:
      RETROPLUG_REPO: tommitytom/RetroPlug
      PACK_ID: ${{ inputs.id }}
      PACK_REPO: ${{ inputs.repo }}
      HANDOFF: ${{ inputs.handoff }}
      SDK_RUN: ${{ inputs.sdk_run }}
      SDK_COMMIT: ${{ inputs.sdk_commit }}
    steps:
      # An empty ref is the repository's default branch.
      - name: Check out the entry's source
        uses: actions/checkout@v7
        with:
          repository: ${{ inputs.repo }}
          ref: ${{ inputs.ref }}
          path: pack
          persist-credentials: false

      - name: Install build tools (and the CLI's libasound, libffi)
        run: |
          sudo apt-get update -qq
          sudo apt-get install -yqq --no-install-recommends cmake ninja-build libasound2t64 libffi8

      - uses: actions/setup-node@v6
        with:
          node-version: 22

      - name: Check the source is the entry's pack and keeps packs-ci's scripts
        run: |
          got="$(node -p 'require(require("path").resolve("pack/pack.json")).id')"
          if [ "$got" != "$PACK_ID" ]; then
            echo "::error::$PACK_REPO's pack.json names id $got, not $PACK_ID"
            exit 1
          fi
          for script in tools/fetch-sdk.sh tools/ci.sh; do
            if [ ! -f "pack/$script" ]; then
              echo "::error::$PACK_REPO has no $script, which packs-ci runs (README's packs-ci section)"
              exit 1
            fi
          done
          echo "$PACK_ID: $PACK_REPO at $(git -C pack rev-parse HEAD)" | tee -a "$GITHUB_STEP_SUMMARY"

      - name: Download the SDK of the chosen build.yml run
        env:
          GH_TOKEN: ${{ secrets.RETROPLUG_SDK_TOKEN || github.token }}
        run: gh run download "$SDK_RUN" -R "$RETROPLUG_REPO" -n retroplug-sdk-linux-x64 -D "$RUNNER_TEMP/sdk-archive"

      - name: Download the packs the level before built
        if: inputs.handoff != '[]'
        uses: actions/download-artifact@v8
        with:
          pattern: packs-ci-*
          path: ${{ runner.temp }}/provided-archives

      # Each archive unpacked as the version folder --pack takes, <tmp>/provided/<id>/<version>, and named by the
      # variable the pack's tools/ci.sh reads (RETROPLUG_MESEN_PACK for Mesen).
      - name: Hand them over as the version folders RETROPLUG_<ID>_PACK names
        if: inputs.handoff != '[]'
        run: |
          while read -r id var; do
            set -- "$RUNNER_TEMP/provided-archives/packs-ci-$id"/*.rppack
            if [ "$#" != 1 ] || [ ! -f "$1" ]; then
              echo "::error::no single built $id pack was handed over (packs-ci-$id from the level before)"
              exit 1
            fi
            unpacked="$RUNNER_TEMP/provided/$id-unpacked"
            mkdir -p "$unpacked"
            (cd "$unpacked" && cmake -E tar xf "$1")
            version="$(jq -r .version "$unpacked/pack.json")"
            mkdir -p "$RUNNER_TEMP/provided/$id"
            mv "$unpacked" "$RUNNER_TEMP/provided/$id/$version"
            echo "$var=$RUNNER_TEMP/provided/$id/$version" >> "$GITHUB_ENV"
            echo "$var: $id $version" | tee -a "$GITHUB_STEP_SUMMARY"
          done < <(jq -r '.[] | "\(.id) \(.env)"' <<<"$HANDOFF")

      - name: Build and test the pack with its own scripts, every golden held exact
        env:
          RETROPLUG_SDK_ARCHIVE: ${{ runner.temp }}/sdk-archive/retroplug-sdk-linux-x64.tar.gz
          # The goldens are exact bytes on linux-x64-gnu13, this runner's target. Each variable only turns a check that
          # is skipped off the target into a failure, so all three for every pack is what RetroPlug's downstream jobs
          # set (Mesen's one, smsggdj's two, risa's three): no pack reads one it was not given there. With
          # RP_PARITY_REQUIRE_TARGET a pack's tools/ci.sh may also refuse a compiler other than the SDK's.
          RP_PARITY_REQUIRE_TARGET: "1"
          RP_RENDER_GOLDEN_REQUIRE_TARGET: "1"
          RP_KIT_GOLDEN_REQUIRE_TARGET: "1"
        run: |
          pack/tools/fetch-sdk.sh "$RUNNER_TEMP/retroplug-sdk" linux-x64
          got="$(jq -r .commit "$RUNNER_TEMP/retroplug-sdk/retroplug-sdk.json")"
          if [ "$got" != "$SDK_COMMIT" ]; then
            echo "::error::the SDK names RetroPlug $got, and the plan chose $SDK_COMMIT"
            exit 1
          fi
          pack/tools/ci.sh "$RUNNER_TEMP/retroplug-sdk" "$RUNNER_TEMP/build"

      - name: Keep the built pack for the next level
        uses: actions/upload-artifact@v7
        with:
          name: packs-ci-${{ inputs.id }}
          path: ${{ runner.temp }}/build/packs/*.rppack
          if-no-files-found: error
          retention-days: 1
```

- [ ] **Step 2: Write `.github/workflows/packs-ci.yml`**

```yaml
# packs-ci: every pack the index lists, built and tested by its own repo's scripts against a RetroPlug SDK, and the
# live index installed and run the way a user would. RetroPlug's own CI builds no real pack: this is where a RetroPlug
# change that breaks one, or an entry whose source no longer builds, shows up. README's packs-ci section is the full
# account, and the contract a pack repo keeps for it.
#
# plan: the RetroPlug commit (retroplug_commit, else the newest green push or workflow_dispatch build.yml run on
# retroplug_branch) whose run still holds its SDK artifacts, and the entries in levels (tools/packs-ci.mjs plan): an
# entry needs each entry whose newest version provides a platform its newest version requires, or that it requires by
# id. level-0 and level-1: each entry through packs-ci-entry.yml, the packs it needs being the ones the level before
# built in this run. live: the published index, on every pack platform.
#
# The schedule and workflow_dispatch only work once this file is on the default branch; the push trigger on packs-ci's
# own files runs it on the branch that changes them.
name: packs-ci

on:
  schedule:
    - cron: "23 4 * * *"
  workflow_dispatch:
    inputs:
      retroplug_commit:
        description: The RetroPlug commit (a hash) whose build.yml SDK to use; empty for the branch's newest green one
        default: ""
      retroplug_branch:
        description: The RetroPlug branch whose newest green commit is used when no commit is named
        default: feature/modularize
      source_refs:
        description: Refs to build instead of a source's default branch, as <id>=<ref> items (risa=rerecord-x)
        default: ""
  pull_request:
    paths:
      - "packs/**"
      - ".github/workflows/packs-ci.yml"
      - ".github/workflows/packs-ci-entry.yml"
      - "tools/packs-ci.mjs"
      - "tools/lib/packsCi.mjs"
  push:
    paths:
      - ".github/workflows/packs-ci.yml"
      - ".github/workflows/packs-ci-entry.yml"
      - "tools/packs-ci.mjs"
      - "tools/lib/packsCi.mjs"

concurrency:
  group: packs-ci-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read
  actions: read

defaults:
  run:
    shell: bash

env:
  RETROPLUG_REPO: tommitytom/RetroPlug
  LIVE_INDEX: https://tommitytom.github.io/retroplug-packs/index.json

jobs:
  plan:
    runs-on: ubuntu-24.04
    outputs:
      sdk_run: ${{ steps.sdk.outputs.sdk_run }}
      sdk_commit: ${{ steps.sdk.outputs.sdk_commit }}
      level0: ${{ steps.plan.outputs.level0 }}
      level1: ${{ steps.plan.outputs.level1 }}
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false

      - uses: actions/setup-node@v6
        with:
          node-version: 22

      - name: Plan the entries' levels and hand-offs
        id: plan
        env:
          SOURCE_REFS: ${{ inputs.source_refs }}
        run: node tools/packs-ci.mjs plan --packs packs --refs="$SOURCE_REFS" | tee -a "$GITHUB_OUTPUT"

      - name: Choose the RetroPlug commit and the build.yml run that holds its SDK
        id: sdk
        env:
          GH_TOKEN: ${{ secrets.RETROPLUG_SDK_TOKEN || github.token }}
          COMMIT_INPUT: ${{ inputs.retroplug_commit }}
          RETROPLUG_BRANCH: ${{ inputs.retroplug_branch || 'feature/modularize' }}
        run: |
          name=retroplug-sdk-linux-x64
          runs="repos/$RETROPLUG_REPO/actions/workflows/build.yml/runs"
          if [ -n "$COMMIT_INPUT" ]; then
            if ! [[ "$COMMIT_INPUT" =~ ^[0-9a-f]{7,40}$ ]]; then
              echo "::error::retroplug_commit must be a commit hash (7 to 40 lowercase hex digits)"
              exit 1
            fi
            sha="$(gh api "repos/$RETROPLUG_REPO/commits/$COMMIT_INPUT" --jq .sha)"
            query="$runs?head_sha=$sha&status=success&per_page=50"
            where="for $sha"
          else
            if ! [[ "$RETROPLUG_BRANCH" =~ ^[A-Za-z0-9._/-]+$ ]]; then
              echo "::error::retroplug_branch is not a branch name"
              exit 1
            fi
            query="$runs?branch=$RETROPLUG_BRANCH&status=success&per_page=50"
            where="on $RETROPLUG_BRANCH"
          fi
          # Newest first. A pull_request run of build.yml builds the merge with its base, not the commit itself, so
          # only push and workflow_dispatch runs count; the first whose SDK artifact has not expired (90 days) wins.
          run=""
          for candidate in $(gh api "$query" --jq '.workflow_runs[] | select(.event != "pull_request") | .id'); do
            live="$(gh api "repos/$RETROPLUG_REPO/actions/runs/$candidate/artifacts?name=$name" \
              --jq '[.artifacts[] | select(.expired == false)] | length')"
            if [ "$live" != 0 ]; then run="$candidate"; break; fi
          done
          if [ -z "$run" ]; then
            echo "::error::no green push or workflow_dispatch build.yml run $where still holds $name"
            exit 1
          fi
          commit="$(gh api "repos/$RETROPLUG_REPO/actions/runs/$run" --jq .head_sha)"
          echo "sdk_run=$run" >> "$GITHUB_OUTPUT"
          echo "sdk_commit=$commit" >> "$GITHUB_OUTPUT"
          echo "RetroPlug $commit, build.yml run $run ($where)" | tee -a "$GITHUB_STEP_SUMMARY"

  # The entries that need no other: Mesen today.
  level-0:
    name: level 0 (${{ matrix.id }})
    needs: plan
    if: needs.plan.outputs.level0 != '[]'
    strategy:
      fail-fast: false
      matrix:
        include: ${{ fromJSON(needs.plan.outputs.level0) }}
    uses: ./.github/workflows/packs-ci-entry.yml
    with:
      id: ${{ matrix.id }}
      repo: ${{ matrix.repo }}
      ref: ${{ matrix.ref }}
      handoff: ${{ matrix.handoff }}
      sdk_run: ${{ needs.plan.outputs.sdk_run }}
      sdk_commit: ${{ needs.plan.outputs.sdk_commit }}
    secrets:
      RETROPLUG_SDK_TOKEN: ${{ secrets.RETROPLUG_SDK_TOKEN }}

  # The entries riding a level-0 pack: smsggdj and risa today, handed the Mesen level-0 built. A failed level-0 leg
  # skips this level rather than failing it: the run is red either way, but the results that rode it are missing.
  level-1:
    name: level 1 (${{ matrix.id }})
    needs: [plan, level-0]
    if: needs.plan.outputs.level1 != '[]'
    strategy:
      fail-fast: false
      matrix:
        include: ${{ fromJSON(needs.plan.outputs.level1) }}
    uses: ./.github/workflows/packs-ci-entry.yml
    with:
      id: ${{ matrix.id }}
      repo: ${{ matrix.repo }}
      ref: ${{ matrix.ref }}
      handoff: ${{ matrix.handoff }}
      sdk_run: ${{ needs.plan.outputs.sdk_run }}
      sdk_commit: ${{ needs.plan.outputs.sdk_commit }}
    secrets:
      RETROPLUG_SDK_TOKEN: ${{ secrets.RETROPLUG_SDK_TOKEN }}

  # The live proof of the index, moved from RetroPlug's pack-index-live.yml: the chosen run's CLI resolves an smsggdj
  # ROM to its set in the published index, installs it (Mesen comes with it), plays NES on the installed Mesen and runs
  # the cart's roles test on the installed pair; then, in a second fresh home, it resolves a risa ROM header to risa's
  # set, installs it and runs risa's roles test there.
  #
  # The steps are what a user does: fresh pack roots, no index or key override (the built-in index URL and key),
  # `pack for-rom` on the cart's ROM, then `pack install <cart> --yes` (which also probes GitHub's release redirect
  # through txiki's fetch on each platform), then Mesen's app-play-nes CLI test and each cart's roles test, run against
  # the INSTALLED packs alone (no --pack, no bundled packs). Each repo is checked out at the release tag of the version
  # a client at the SDK's API level installs from the live index (tools/packs-ci.mjs live), so a RetroPlug API level no
  # published Mesen matches fails this job until Mesen republishes at it, and that failure is the reminder, not noise.
  # No risa ROM can be published, so risa's for-rom reads a 16-byte iNES header the job writes (a PAL release's header;
  # the rule reads bytes 0 to 3, 6, 7 and 10 alone); risa's set gets a home of its own because once Mesen is installed
  # (smsggdj's set brings it) a cart's set no longer lists it. No pull request runs it: its entries are not live yet.
  live:
    name: live (${{ matrix.platform }})
    needs: plan
    if: github.event_name != 'pull_request'
    strategy:
      fail-fast: false
      matrix:
        include:
          - { platform: windows-x64, os: windows-2025-vs2026 }
          - { platform: macos-universal, os: macos-15 }
          - { platform: linux-x64, os: ubuntu-24.04 }
          - { platform: linux-arm64, os: ubuntu-24.04-arm }
    runs-on: ${{ matrix.os }}
    timeout-minutes: 30
    env:
      SDK_RUN: ${{ needs.plan.outputs.sdk_run }}
      PLATFORM: ${{ matrix.platform }}
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false

      - uses: actions/setup-node@v6
        with:
          node-version: 22

      - name: Install the CLI's run-time libraries (Linux)
        if: runner.os == 'Linux'
        run: |
          sudo apt-get update -qq
          sudo apt-get install -yqq --no-install-recommends libasound2t64 libffi8

      - name: Download the SDK of the chosen build.yml run
        env:
          GH_TOKEN: ${{ secrets.RETROPLUG_SDK_TOKEN || github.token }}
        run: |
          name="retroplug-sdk-$PLATFORM"
          mkdir -p "$RUNNER_TEMP/sdk-download" "$RUNNER_TEMP/sdk"
          gh run download "$SDK_RUN" -R "$RETROPLUG_REPO" -n "$name" -D "$RUNNER_TEMP/sdk-download"
          # Both the archive and the target by relative names from their common parent: GNU tar reads a Windows drive
          # letter (D:...) as a remote host, in -f's argument and in -C's.
          (cd "$RUNNER_TEMP" && tar -xzf "sdk-download/$name.tar.gz" -C sdk --strip-components=1)
          cat "$RUNNER_TEMP/sdk/retroplug-sdk.json"

      - name: The versions a client at the SDK's API level installs, from the live index
        run: |
          (cd "$RUNNER_TEMP" && curl -fsSL --retry 3 -o live-index.json "$LIVE_INDEX")
          sdk_json="$RUNNER_TEMP/sdk/retroplug-sdk.json"
          api="$(node -p 'require(require("path").resolve(process.argv[1])).apiLevel' "$sdk_json")"
          node tools/packs-ci.mjs live --index "$RUNNER_TEMP/live-index.json" --api-level "$api" \
            --platform "$PLATFORM" mesen smsggdj risa | tee -a "$GITHUB_ENV"

      - name: Check out Mesen at its release tag
        uses: actions/checkout@v7
        with:
          repository: ${{ env.MESEN_REPO }}
          ref: ${{ env.MESEN_TAG }}
          path: mesen
          persist-credentials: false

      - name: Check out smsggdj at its release tag
        uses: actions/checkout@v7
        with:
          repository: ${{ env.SMSGGDJ_REPO }}
          ref: ${{ env.SMSGGDJ_TAG }}
          path: smsggdj
          persist-credentials: false

      - name: Check out risa at its release tag
        uses: actions/checkout@v7
        with:
          repository: ${{ env.RISA_REPO }}
          ref: ${{ env.RISA_TAG }}
          path: risa
          persist-credentials: false

      - name: Search, resolve and install the smsggdj set from the live index
        run: |
          exe=""
          if [ "$PLATFORM" = windows-x64 ]; then exe=".exe"; fi
          cli="$RUNNER_TEMP/sdk/bin/retroplug-cli$exe"
          # Fresh roots; no RETROPLUG_PACK_INDEX or RETROPLUG_PACK_INDEX_KEY (the built-in ones), no bundled packs.
          home="$RUNNER_TEMP/live-home"
          rm -rf "$home"
          mkdir -p "$home"
          {
            echo "RETROPLUG_PACKS_DIR=$home/packs"
            echo "RETROPLUG_PACKS_CACHE_DIR=$home/packs-cache"
            echo "RETROPLUG_USER_CONFIG_DIR=$home/config"
            echo "RETROPLUG_NO_BUNDLED_PACKS=1"
          } >> "$GITHUB_ENV"
          export RETROPLUG_PACKS_DIR="$home/packs" RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache"
          export RETROPLUG_USER_CONFIG_DIR="$home/config" RETROPLUG_NO_BUNDLED_PACKS=1
          "$cli" pack search mesen | tee "$home/search.txt"
          grep -qi mesen "$home/search.txt"
          # The index's ROM rules name Mesen for a .nes before it is installed; for-rom exits 0 with or without a
          # match, so the grep is the proof.
          "$cli" pack for-rom mesen/test/roms/bliptoaster.nes | tee "$home/for-rom.txt"
          grep -q "mesen opens .* as nes" "$home/for-rom.txt"
          # The cart's ROM before anything is installed: the cart's rule names smsggdj, with Mesen in its set (once
          # Mesen is installed, sms is provided and no set prints).
          "$cli" pack for-rom smsggdj/test/roms/smsggdj_v0_45.sms | tee "$home/for-rom-sms.txt"
          # The cart's own block alone, from its head to its install line: Mesen's console block ("mesen opens ... as
          # sms") lists Mesen too, so a grep over the whole output would not prove the cart's set holds it.
          awk '/^smsggdj matches .* as its cart$/ { f = 1 } f { print } f && /^  install: / { exit }' \
            "$home/for-rom-sms.txt" > "$home/cart-block.txt"
          grep -q "smsggdj matches .* as its cart" "$home/cart-block.txt"
          grep -Eq "^  mesen $MESEN_VERSION " "$home/cart-block.txt"
          grep -Eq "^  smsggdj $SMSGGDJ_VERSION " "$home/cart-block.txt"
          grep -qx "  install: retroplug-cli pack install smsggdj" "$home/cart-block.txt"
          # A set install from CI takes --yes (a non-TTY stdin without it is refused).
          "$cli" pack install smsggdj --yes | tee "$home/install.txt"
          grep -q "installing smsggdj needs:" "$home/install.txt"
          grep -q "mesen $MESEN_VERSION installed" "$home/install.txt"
          grep -q "smsggdj $SMSGGDJ_VERSION installed" "$home/install.txt"
          "$cli" pack list | tee "$home/list.txt"
          grep -i mesen "$home/list.txt" | grep -qi loaded
          grep -i smsggdj "$home/list.txt" | grep -qi loaded

      - name: Play NES through the installed pack (Mesen's app-play-nes)
        working-directory: mesen
        run: |
          exe=""
          if [ "$PLATFORM" = windows-x64 ]; then exe=".exe"; fi
          # No --pack and no RETROPLUG_PACK_PATH: the pack in play is the one the install put in RETROPLUG_PACKS_DIR.
          "$RUNNER_TEMP/sdk/bin/retroplug-cli$exe" test test/cli app-play-nes.test \
            --out "$RUNNER_TEMP/play-out" --fail-on-skip

      - name: smsggdj's roles on the installed pair (the cart's own test)
        working-directory: smsggdj
        run: |
          exe=""
          if [ "$PLATFORM" = windows-x64 ]; then exe=".exe"; fi
          # No --pack: smsggdj and Mesen are the ones the set install put in RETROPLUG_PACKS_DIR.
          "$RUNNER_TEMP/sdk/bin/retroplug-cli$exe" test test/cli roles --out "$RUNNER_TEMP/roles-out" \
            --fail-on-skip -- --roms test/roms

      - name: Resolve and install the risa set from the live index, in a home of its own
        run: |
          exe=""
          if [ "$PLATFORM" = windows-x64 ]; then exe=".exe"; fi
          cli="$RUNNER_TEMP/sdk/bin/retroplug-cli$exe"
          # A second fresh home: smsggdj's set installed Mesen in the first, and once Mesen is installed a cart's set
          # no longer lists it.
          home="$RUNNER_TEMP/live-home-risa"
          rm -rf "$home"
          mkdir -p "$home"
          export RETROPLUG_PACKS_DIR="$home/packs" RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache"
          export RETROPLUG_USER_CONFIG_DIR="$home/config" RETROPLUG_NO_BUNDLED_PACKS=1
          # No risa ROM can be published: a PAL release's 16-byte header (iNES 2.0, mapper 5 with its battery, 64 KB of
          # PRG-NVRAM; the rule reads bytes 0 to 3, 6, 7 and 10 alone), written by a relative name every platform's
          # CLI reads.
          printf '\x4e\x45\x53\x1a\x20\x04\x53\x08\x00\x00\xa0\x00\x01\x00\x00\x00' > risa-header.nes
          "$cli" pack for-rom risa-header.nes | tee "$home/for-rom-risa.txt"
          # The cart's own block alone, from its head to its install line (Mesen's console block lists Mesen too).
          awk '/^risa matches .* as its cart$/ { f = 1 } f { print } f && /^  install: / { exit }' \
            "$home/for-rom-risa.txt" > "$home/cart-block.txt"
          grep -q "risa matches .* as its cart" "$home/cart-block.txt"
          grep -Eq "^  mesen $MESEN_VERSION " "$home/cart-block.txt"
          grep -Eq "^  risa $RISA_VERSION " "$home/cart-block.txt"
          grep -qx "  install: retroplug-cli pack install risa" "$home/cart-block.txt"
          "$cli" pack install risa --yes | tee "$home/install.txt"
          grep -q "installing risa needs:" "$home/install.txt"
          grep -q "mesen $MESEN_VERSION installed" "$home/install.txt"
          grep -q "risa $RISA_VERSION installed" "$home/install.txt"
          "$cli" pack list | tee "$home/list.txt"
          grep -i mesen "$home/list.txt" | grep -qi loaded
          grep -i risa "$home/list.txt" | grep -qi loaded

      - name: risa's roles on the installed pair (the cart's own test)
        working-directory: risa
        run: |
          exe=""
          if [ "$PLATFORM" = windows-x64 ]; then exe=".exe"; fi
          home="$RUNNER_TEMP/live-home-risa"
          # No --pack: risa and Mesen are the ones the set install put in risa's home (set here, over the first
          # home's variables the smsggdj step exported for the job).
          RETROPLUG_PACKS_DIR="$home/packs" RETROPLUG_PACKS_CACHE_DIR="$home/packs-cache" \
            RETROPLUG_USER_CONFIG_DIR="$home/config" RETROPLUG_NO_BUNDLED_PACKS=1 \
            "$RUNNER_TEMP/sdk/bin/retroplug-cli$exe" test test/cli roles --out "$RUNNER_TEMP/risa-roles-out" \
            --fail-on-skip
```

- [ ] **Step 3: Check the workflows statically**

No YAML parser ships with Node and the repo takes no dependencies, so the checks are: GitHub parses the files on the
push (Task 7), and here, by eye and grep, that nothing interpolates an input or matrix value into a `run:` script
(every such value reaches a script through `env:`), and that no token is set job-wide or printed:

```bash
cd /workspaces/retroplug-packs
grep -nE '\$\{\{ *(inputs|matrix)\.' .github/workflows/packs-ci*.yml
grep -nE '^\s{4,6}GH_TOKEN' .github/workflows/packs-ci*.yml
grep -nE 'echo .*(GH_TOKEN|RETROPLUG_SDK_TOKEN)' .github/workflows/packs-ci*.yml
grep -c $'\t' .github/workflows/packs-ci.yml .github/workflows/packs-ci-entry.yml
```

Expected: every line the first grep prints is a `name:`, an `if:`, a key under a `with:` or `env:` block, or the
`include:` of a matrix; none sits inside a `run:` script (each such value reaches a script through `env:`). The
second and third print nothing (every `GH_TOKEN` sits in a step's `env:`, indented 10 spaces). The tab count is `0`
for both files. If `actionlint` is on the PATH (`command -v actionlint`), also run
`actionlint .github/workflows/packs-ci.yml .github/workflows/packs-ci-entry.yml` and expect no output; do not install
it.

- [ ] **Step 4: The suite still passes**

```bash
cd /workspaces/retroplug-packs && npm test 2>&1 | grep -E '^# (pass|fail)'
```

Expected: `# pass N+23`, `# fail 0`.

- [ ] **Step 5: Commit**

```bash
cd /workspaces/retroplug-packs
git add .github/workflows/packs-ci.yml .github/workflows/packs-ci-entry.yml
git commit -m "packs-ci: the workflow, each entry built against a RetroPlug SDK, and the live-index job"
```

---

### Task 6: README and AGENTS

**Files:**
- Modify: `README.md`
- Modify: `AGENTS.md`

- [ ] **Step 1: A line in README's "Adding a pack or a version"**

Replace

```md
`node tools/check.mjs <base-packs-dir> <packs-dir>`.

A pull request that touches
```

with

```md
`node tools/check.mjs <base-packs-dir> <packs-dir>`.

The pull request also runs packs-ci (below), which builds the pack's `source` against a RetroPlug SDK: its repo keeps
what packs-ci needs.

A pull request that touches
```

- [ ] **Step 2: The packs-ci section, before "## Tools"**

Replace

```md
## Tools (Node 20+, no dependencies)
```

with

```md
## packs-ci: every entry built against a RetroPlug SDK

RetroPlug's own CI builds no real pack. `.github/workflows/packs-ci.yml` proves that the packs this index lists still
build and pass their own tests against a RetroPlug SDK, and that the live index installs and runs. It runs daily
(04:23 UTC), by hand (`workflow_dispatch`), on a pull request that touches `packs/` or packs-ci's own files, and on a
push that changes packs-ci's own files.

- **The SDK** is the `retroplug-sdk-<platform>` artifacts of a green `build.yml` run of tommitytom/RetroPlug (kept 90
  days). By hand, `retroplug_commit` names the commit; otherwise it is the newest green run on `retroplug_branch`
  (default `feature/modularize`, RetroPlug's active line) whose artifacts have not expired. A pull_request run of
  `build.yml` builds a merge commit, not the commit itself, so only push and workflow_dispatch runs count: to test a
  RetroPlug branch, dispatch its `build.yml` first.
- **The plan** (`node tools/packs-ci.mjs plan`) orders the entries from their newest version's `provides` and
  `requires`: an entry needs each other entry whose newest version provides a platform it requires, and each pack it
  requires by id. A platform no entry provides is RetroPlug's own and needs nothing. An entry that needs nothing is
  level 0, any other one above the highest it needs; packs-ci has jobs for levels 0 and 1, and the plan refuses a
  cycle or a third level.
- **Each entry** (`packs-ci-entry.yml`, on linux-x64, the target the goldens are exact on) is its `source` at its
  default branch, or at the ref the `source_refs` input names (`<id>=<ref>` items, for a run by hand against, say, a
  cart branch re-recorded for a RetroPlug change). Its `tools/fetch-sdk.sh <dir> linux-x64` runs with
  `RETROPLUG_SDK_ARCHIVE` set, then `tools/ci.sh <sdk dir> <build dir>` with `RP_PARITY_REQUIRE_TARGET`,
  `RP_RENDER_GOLDEN_REQUIRE_TARGET` and `RP_KIT_GOLDEN_REQUIRE_TARGET` all `1`. Each pack it needs (directly or
  through another) is the one the level before built in the same run, unpacked as a version folder named by
  `RETROPLUG_<ID>_PACK` (`<ID>` is the id in upper case, `-` as `_`): smsggdj and risa get `RETROPLUG_MESEN_PACK`.
- **The live index** (the `live` job, on all four platforms, never on a pull request) is what a user does, with the
  chosen run's CLI, fresh pack roots and the built-in index and key: `pack for-rom`, `pack install <cart> --yes`,
  then Mesen's `app-play-nes` test and each cart's `roles` test on the installed packs. Each repo is checked out at
  the release tag of the version a client at the SDK's API level installs (`node tools/packs-ci.mjs live`), so an API
  level no published Mesen matches fails it until Mesen republishes.

### What a pack repo keeps for packs-ci

- `pack.json`'s `id` equal to the entry's.
- `tools/fetch-sdk.sh <out dir> <platform>`, which unpacks `RETROPLUG_SDK_ARCHIVE` when it is set.
- `tools/ci.sh <sdk dir> <build dir>`, which builds and tests the pack and leaves
  `<build dir>/packs/<id>-<version>.rppack`.
- For each pack it needs, `RETROPLUG_<ID>_PACK` read as that pack's version folder, in place of a released one.

### The token

Reading RetroPlug's artifacts takes a token: the run's own, or `RETROPLUG_SDK_TOKEN` (a read-only token for
tommitytom/RetroPlug) when the repository sets one, as the pack repos' CI does. It is set on the download steps alone,
so no pack's own scripts see it, and it is never printed.

## Tools (Node 20+, no dependencies)
```

- [ ] **Step 3: The tools list**

Replace

```md
  JSON for a version.
- `npm test`
```

with

```md
  JSON for a version.
- `node tools/packs-ci.mjs plan --packs <dir> [--refs "<id>=<ref> ..."]`: packs-ci's levels, as GITHUB_OUTPUT lines.
- `node tools/packs-ci.mjs live --index <index.json> --api-level <n> --platform <platform> <id>...`: the version,
  release tag and repository of each pack a client at that API level installs, as GITHUB_ENV lines.
- `npm test`
```

- [ ] **Step 4: Three rules in AGENTS.md**

Replace

```md
- A pull request touching `tools/`, `testlib/`, `package.json` or `.github/` is a code review: the check runs its own
  code. `INDEX_SIGNING_KEY` is an environment secret of `github-pages`, not a repository secret.
```

with

```md
- A pull request touching `tools/`, `testlib/`, `package.json` or `.github/` is a code review: the check runs its own
  code. `INDEX_SIGNING_KEY` is an environment secret of `github-pages`, not a repository secret.
- packs-ci (`.github/workflows/packs-ci.yml`, `packs-ci-entry.yml`, `tools/packs-ci.mjs`) builds every entry's
  `source` against a RetroPlug SDK. Its order and hand-off come from the entries' `provides` and `requires`, never a
  list of ids, and the live job's versions from the live index, never pinned tags. README's packs-ci section says what
  a pack repo keeps for it.
- The token packs-ci reads RetroPlug's artifacts with (`RETROPLUG_SDK_TOKEN`, else the run's own) is set on its
  download steps alone, never job-wide (a pack's own scripts run without it), and is never echoed.
- `feature/modularize` is packs-ci's default RetroPlug branch (the input's default and its fallback, both in
  `packs-ci.yml`) until RetroPlug's active line is `main` again.
```

- [ ] **Step 5: Check the docs' wrap and characters**

```bash
cd /workspaces/retroplug-packs
awk 'length > 120 { print FILENAME ":" FNR ": " length }' README.md AGENTS.md
LC_ALL=C.UTF-8 grep -nP '\x{2014}' README.md AGENTS.md tools/packs-ci.mjs tools/lib/packsCi.mjs \
  .github/workflows/packs-ci*.yml test/packs-ci-*.test.mjs
```

Expected: the awk prints only lines that were over 120 before this task (compare with
`git show HEAD:README.md | awk 'length > 120'`), and the grep prints nothing.

- [ ] **Step 6: Commit**

```bash
cd /workspaces/retroplug-packs
git add README.md AGENTS.md
git commit -m "packs-ci: README and AGENTS"
```

---

### Task 7: The acceptance gate (only when the user asks)

**Files:** none changed. Steps 3, 4 and 5 push, open a PR or dispatch: each is preceded by its own STOP, and an answer
to one is not an answer to the next. Long waits run with `run_in_background` (never a bare `&`).

- [ ] **Step 1: STOP: report and ask**

Report the branch's five commits (`git -C /workspaces/retroplug-packs log --oneline origin/main..HEAD`), the expected
run below, and the flag that `retroplug_branch` defaults to `feature/modularize` (it changes when RetroPlug's active
line returns to `main`). Ask whether to push `feature/packs-ci`. Do nothing further until the user answers.

- [ ] **Step 2: Confirm what the branch's push run will build against**

```bash
runs="repos/tommitytom/RetroPlug/actions/workflows/build.yml/runs"
gh api "$runs?branch=feature/modularize&status=success&per_page=50" \
  --jq '[.workflow_runs[] | select(.event != "pull_request")][0] | "\(.id) \(.head_sha)"'
```

Expected: `49693497277 e337fdcac3f80dc6be7ef1caf8361f0276e65b14`. If another run leads, tell the user: the push run
will build against that newer green commit, and a run pinned to e337fdcac needs the workflow on `main` first
(Step 5).

- [ ] **Step 2b: The commit is new enough for each entry's own pin**

```bash
gh api repos/tommitytom/RetroPlug-mesen/contents/sdk.json --jq '.content' | base64 -d
```

Note the `commit` it prints. If it is not `9b32598b3d3f75066e82abf36a011a56da8e83bf` (Mesen 0.3.1's pin, which
e337fdcac follows), Mesen's `main` has moved its pin (part 2's knob table moves it to RetroPlug's knob-export commit):
check that commit is an ancestor of the one Step 2 printed (`gh api
repos/tommitytom/RetroPlug/compare/<pinned>...<step 2's sha> --jq .status` answers `ahead` or `identical`). If it is
not, tell the user: the push run will fail Mesen's tests that need the newer SDK, and the run to accept is Step 5's
dispatch with `retroplug_commit` set to the pinned commit (or a later green one).

- [ ] **Step 3: STOP, then push the branch (only on the user's word)**

```bash
git -C /workspaces/retroplug-packs push -u origin feature/packs-ci
```

The push trigger (packs-ci's own files changed) starts packs-ci on the branch. Find and watch it:

```bash
id="$(gh run list -R tommitytom/retroplug-packs --workflow packs-ci.yml --branch feature/packs-ci --limit 1 \
  --json databaseId --jq '.[0].databaseId')"
echo "packs-ci run $id"
gh run watch "$id" -R tommitytom/retroplug-packs --exit-status
```

Expected, a green run with:
- `plan`'s summary `RetroPlug e337fdcac3f80dc6be7ef1caf8361f0276e65b14, build.yml run 49693497277 (on
  feature/modularize)` (or the commit Step 2 printed), and its log the two level lines of Task 4 Step 5;
- `level 0 (mesen) / mesen`, with `mesen: tommitytom/RetroPlug-mesen at <main's head>` in the summary and `ci: passed
  (linux-x64)` in the log;
- `level 1 (risa) / risa` and `level 1 (smsggdj) / smsggdj`, each summary naming
  `RETROPLUG_MESEN_PACK: mesen 0.3.1` and each log ending `ci: passed (linux-x64)`;
- `live (windows-x64)`, `live (macos-universal)`, `live (linux-x64)`, `live (linux-arm64)`, each log showing
  `MESEN_TAG=v0.3.1`, `SMSGGDJ_TAG=v0.1.1` and `RISA_TAG=v0.1.1`.

A red leg: read its log (`gh run view <id> -R tommitytom/retroplug-packs --log-failed`) and debug with
superpowers:systematic-debugging. A failure inside a pack's own `tools/ci.sh` is that repo's to fix (or the SDK's):
report it to the user rather than changing another repo. A failure in packs-ci's own code is fixed on this branch
with a new commit (TDD for the tools), and the push repeats on the user's word.

- [ ] **Step 4: STOP, then the pull request (only on the user's word)**

Ask whether to open a pull request; if the user wants one: `gh pr create -R tommitytom/retroplug-packs --base main --head feature/packs-ci` with a title
`packs-ci: every entry built against a RetroPlug SDK, and the live-index job` and a body that says what packs-ci does
and links the green push run, with no attribution line. `check.yml` and packs-ci (`pull_request`, no live job) run on
it; both must be green.

- [ ] **Step 5: STOP, then the pinned acceptance run (after the user merges, only on their word)**

Merging is the user's; it also runs `publish.yml` (the same packs, re-signed with a new sequence). Once `main` holds
the workflow, ask the user before dispatching. The commit is e337fdcac unless Step 2b found Mesen's `main` pinned
later: then use that pinned commit (or a later green one), and expect the summary below to name it instead.

```bash
gh workflow run packs-ci.yml -R tommitytom/retroplug-packs --ref main \
  -f retroplug_commit=e337fdcac3f80dc6be7ef1caf8361f0276e65b14
id="$(gh run list -R tommitytom/retroplug-packs --workflow packs-ci.yml --event workflow_dispatch --limit 1 \
  --json databaseId --jq '.[0].databaseId')"
echo "packs-ci run $id"
gh run watch "$id" -R tommitytom/retroplug-packs --exit-status
```

Expected: green, as Step 3, with `plan`'s summary `RetroPlug e337fdcac3f80dc6be7ef1caf8361f0276e65b14, build.yml run
49693497277 (for e337fdcac3f80dc6be7ef1caf8361f0276e65b14)`. This run is design section 5's 4.4 gate. If Step 2
printed e337fdcac and Step 3's run was green, that push run already built against the same commit; Step 5 then only
confirms the dispatch path.

---

## Spec coverage

| Requirement | Where |
|---|---|
| schedule (off-:00), workflow_dispatch with a commit input, pull_request on `packs/` | Task 5 Step 2 (`23 4 * * *`) |
| Default commit: newest green `build.yml` on a branch input, default stated and flagged | Task 5 Step 2, Background |
| Each entry: `source` at its default branch, the commit's SDK, its own `tools/ci.sh` | Task 5 Step 1 |
| Mesen first, handed to who needs it, derived from data | Tasks 2 and 4, Task 5 level jobs |
| Golden env as the downstream jobs set it | Task 5 Step 1, Background |
| The live-index job, tags from data | Tasks 3 and 4, Task 5 `live` |
| Node tools with tests, TDD, no Python | Tasks 2 to 4 |
| README and AGENTS | Task 6 |
| The gate: push and runs only on the user's ask, against e337fdcac / run 49693497277 | Task 7 |
| The token: reuse the pack repos' `RETROPLUG_SDK_TOKEN || github.token`, never printed | Task 5, Task 6 Step 4 |
