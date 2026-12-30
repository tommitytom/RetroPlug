// The menus held to a record (docs/modular-graph-phase-f4b-design.md section 7.5, item 1), for the whole matrix the
// case file describes: the Game Boy, the fixture console and the stub NES, every tracker cart, a project that drives
// an N8 and one with a Launchpad running MI.MAP, a two-system project (the Link Group row), the start menu and the
// settings menus, a standalone host with a control-surface scan idle and in flight, the trackers with songs and a
// working song, an override and a pinned BlipToaster, a tracker whose ROM cannot be read, and the role and controller
// configs a hand-edited project can hold, a project whose roles lack the system's own core role among them (design
// section 6's E13 edge). The real carts' cases are their packs': risa's (risa's repo:
// `test/cli/menu-recorded.test.ts`), BlipToaster's (BlipToaster's repo: retroplug/test/cli/menu-recorded.test.ts) and
// smsggdj's (smsggdj's repo: `test/cli/menu-recorded.test.ts`).
//
// ./recorded-matrix.json is the record of ./recorded-cases.ts. Each case's tree carries every item's id, kind, label,
// `disabled` flag, children and an inline row's verbs in order; each cycler carries its starting label and, per step,
// the label it shows afterwards beside the project state the step wrote (a diff of the systems' role configs, the
// project settings and the user config) and the node MIDI it staged (by node position, and the bytes), so a row whose
// choice list is paired with the wrong values, whose step writes another value, or whose step aims a message at another
// node fails here even though its labels read the same. Each case's card rows also carry the file dialogs they open
// (the N8's Load ROM filter among them).
// RE-RECORDING is for a deliberate behaviour change, never a refactor: re-taking a record to hide a diff is the one
// thing this file cannot be used for. It is taken one named case at a time (see RP_MENU_MATRIX_UPDATE below).

import { test, expect } from "@retroplug/testing";
import { tjs } from "@retroplug/testing/tjs";
import recorded from "./recorded-matrix.json";
import { CASES, collect, type RecordedMatrix } from "./recorded-cases";
import "../_stubNes";

// One record for the whole file: rebuilding the matrix is the expensive part, and every case's own expectations are
// independent of the others (a case builds its own stores and stubs its own facets).
let recordedNow: RecordedMatrix | undefined;
function matrix(): RecordedMatrix {
  return (recordedNow ??= collect());
}

// A re-record is taken ONE NAMED CASE AT A TIME: `RP_MENU_MATRIX_UPDATE=<case>[,<case>...] pnpm test menu/recorded-trees`
// rewrites exactly the cases the variable names (and refuses a name the file does not have), leaving every other
// case's record as it is.
// An update run fails the cases it rewrites (the matrix is a static import, read before the write), so the plain rerun
// is the check.
const updateCases = (tjs.env.RP_MENU_MATRIX_UPDATE ?? "").split(",").map((s) => s.trim()).filter((s) => s !== "");

if (updateCases.length > 0) {
  test("re-record the cases the run names", async () => {
    const known = new Set(CASES.map((c) => c.name));
    for (const name of updateCases)
      if (!known.has(name)) throw new Error(`no recorded case is called ${name}`);
    const fresh = matrix();
    const merged = { ...(recorded as unknown as Record<string, unknown>) };
    for (const name of updateCases) merged[name] = fresh[name];
    await tjs.writeFile("test/menu/recorded-matrix.json", JSON.stringify(merged, null, 1) + "\n");
  });
}

test("the matrix records exactly the cases this file builds", () => {
  // A case renamed or deleted leaves its record behind, which no comparison reads: the keys and the cases must match.
  expect(Object.keys(recorded as unknown as RecordedMatrix).sort()).toEqual(CASES.map((c) => c.name).sort());
});

for (const c of CASES) {
  test(`${c.name}: the menu tree is the recorded one`, () => {
    const want = (recorded as unknown as RecordedMatrix)[c.name];
    expect(matrix()[c.name].tree, `${c.name} tree`).toEqual(want.tree);
  });

  test(`${c.name}: every cycler reads and writes what was recorded`, () => {
    const want = (recorded as unknown as RecordedMatrix)[c.name];
    expect(matrix()[c.name].rows, `${c.name} rows`).toEqual(want.rows);
  });

  test(`${c.name}: every card dialog offers what was recorded`, () => {
    const want = (recorded as unknown as RecordedMatrix)[c.name];
    expect(matrix()[c.name].dialogs, `${c.name} dialogs`).toEqual(want.dialogs);
  });
}
