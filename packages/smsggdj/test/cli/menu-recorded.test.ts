// The recorded smsggdj menu: the `inst-smsggdj` subtree of an smsggdj cart's instance menu, replayed through the SDK's
// menu model and held to ./recorded-menu.json. A record holds the subtree only (the shell's rows around it are
// RetroPlug's to record): its tree, every node's identity and gate, in order. It is the subtree of the whole-tree
// `smsggdj` record RetroPlug's menu matrix held before the cart moved out, and `.superpowers/part6/c1-compare-menu.mjs`
// held them equal at the move. That old record's `dialogs` were `{}` (the card rows are the N8's, outside this
// subtree), so there is no dialog case, and every cycler of it (Mesen's `sys-sms-fm`, the shell's System, Project and
// Settings rows) lies outside the subtree, where RetroPlug's own `sms` and `gg` records hold them.
//
// A re-record is one run with the variable set, from the pack's folder:
// `RP_SMSGGDJ_MENU_UPDATE=1 retroplug-cli --pack <the pack> test test/cli menu-recorded -- --roms <dir>`; read the
// diff.
import { test, expect, bootSession, menuModel, type MenuNode } from "retroplug-cli";
import { findNode, flat } from "./menuRig.js";
import { envVar, packFile, stage } from "./rig.js";
import { smsggdjRom } from "./fixtures.js";

const s = bootSession();
const menu = await menuModel(s);
const systems = s.project.systems;

interface Recorded {
  tree: unknown;
}

interface Case {
  name: string;
  build(): void;
}

function add(name: string, file: Uint8Array): number {
  const id = systems.addSystem(stage(s, name, file));
  if (id == null) throw new Error(`${name} did not load`);
  return id;
}

const CASES: readonly Case[] = [{ name: "smsggdj", build: () => void add("s.sms", smsggdjRom()) }];

/** Every node of a tree, children first-consumed in document order. */
function walk(items: readonly MenuNode[], out: MenuNode[] = []): MenuNode[] {
  for (const i of items) {
    out.push(i);
    if (i.children) walk(i.children, out);
  }
  return out;
}

/** The `inst-smsggdj` subtree of the first system's instance menu, as the case built it. */
function subtree(): MenuNode {
  const sub = findNode(menu.instance(systems.view()[0].id).items, "inst-smsggdj");
  if (!sub) throw new Error("the instance menu has no inst-smsggdj subtree");
  return sub;
}

function recordCase(c: Case): Recorded {
  for (const v of systems.view()) systems.removeSystem(v.id);
  c.build();
  try {
    return { tree: flat([subtree()])[0] };
  } finally {
    for (const v of systems.view()) systems.removeSystem(v.id);
  }
}

let recordedNow: Record<string, Recorded> | undefined;
function now(): Record<string, Recorded> {
  if (!recordedNow) {
    recordedNow = {};
    for (const c of CASES) recordedNow[c.name] = recordCase(c);
  }
  return recordedNow;
}

const recorded = (): Record<string, Recorded> => packFile(s, "test/cli/recorded-menu.json");

if (envVar("RP_SMSGGDJ_MENU_UPDATE") === "1") {
  test("re-record the menu cases", () => {
    const text = JSON.stringify(now(), null, 1) + "\n";
    if (!s.backend.writeFile("test/cli/recorded-menu.json", new TextEncoder().encode(text)))
      throw new Error("cannot write test/cli/recorded-menu.json (run from the pack's folder)");
  });
}

test("the records are exactly the cases", () => {
  expect(Object.keys(recorded()).sort()).toEqual(CASES.map((c) => c.name).sort());
});

for (const c of CASES) {
  test(`${c.name}: the inst-smsggdj subtree is the recorded one`, () => {
    expect(now()[c.name].tree, `${c.name} tree`).toEqual(recorded()[c.name].tree);
  });

  test(`${c.name}: the inst-smsggdj subtree has no cycler`, () => {
    // A cycler added here needs a recorded-steps case, as BlipToaster's menu-recorded had.
    for (const v of systems.view()) systems.removeSystem(v.id);
    c.build();
    try {
      expect(walk([subtree()]).filter((i) => i.kind === "cycler")).toEqual([]);
    } finally {
      for (const v of systems.view()) systems.removeSystem(v.id);
    }
  });
}
