// The recorded BlipToaster menu: the `inst-bliptoaster` subtree of three instance menus (a BlipToaster cart, one with a
// pinned setting, and one beside a plain NES), replayed through the SDK's menu model and held to
// ./recorded-menu.json. A record holds the subtree only (the shell's rows around it are RetroPlug's to record): its
// tree (every node's identity and gate, in order) and, for each cycler in it, the label it opens on and the steps of
// one full cycle (the label each step reads, what it stored in the project, what it staged at which node). The three
// records are the subtrees of the whole-tree records RetroPlug's menu matrix held before the carts moved out, and
// `.superpowers/part6/b1-compare-menu.mjs` held them equal at the move. All three of those records' `dialogs` were
// `{}` (the card rows are the N8's, outside this subtree), so there is no dialog case.
//
// A re-record is one run with the variable set, from the pack's folder:
// `RP_BT_MENU_UPDATE=1 retroplug-cli --pack <the pack> test test/cli menu-recorded -- --roms <dir>`; read the diff.
import { test, expect, bootSession, menuModel, type MenuNode } from "retroplug-cli";
import { findNode, flat } from "./menuRig.js";
import { envVar, packFile, stage } from "./rig.js";
import { blipToasterRom, loadableNesRom } from "./fixtures.js";

const s = bootSession();
const menu = await menuModel(s);
const systems = s.project.systems;

interface RecordedStep {
  label: string;
  stored: Record<string, unknown>;
  staged: { nodeId: string; bytes: readonly number[] }[];
}
interface RecordedRow {
  default: string;
  steps: RecordedStep[];
}
interface Recorded {
  tree: unknown;
  rows: Record<string, RecordedRow>;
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

const CASES: readonly Case[] = [
  { name: "bliptoaster", build: () => void add("rec-b.nes", blipToasterRom()) },
  {
    name: "bliptoaster-pinned",
    build: () => {
      const id = add("rec-bpin.nes", blipToasterRom());
      systems.setRoleConfig(id, "bliptoaster-assets", { settings: { theme: 2 } });
    },
  },
  {
    name: "nes-two-bliptoaster",
    build: () => {
      add("rec-bt.nes", blipToasterRom());
      add("rec-other.nes", loadableNesRom());
    },
  },
];

/** Every node of a tree, children first-consumed in document order. */
function walk(items: readonly MenuNode[], out: MenuNode[] = []): MenuNode[] {
  for (const i of items) {
    out.push(i);
    if (i.children) walk(i.children, out);
  }
  return out;
}

/** The project state a menu row can change: each system's role configs, by position so a run's allocated ids do not
 *  reach the record. */
function snapshot(): unknown {
  const out: Record<string, unknown> = {};
  systems.view().forEach((v, i) => {
    const roles: Record<string, unknown> = {};
    v.roles.forEach((r, j) => (roles[String(j)] = { kind: r.kind, config: r.config }));
    out[`sys${i}`] = { roles };
  });
  return { systems: out };
}

/** The user state a menu row must not touch: every file under the config folder (user config, bindings, the staged
 *  ROMs), by relative path, as a length and a checksum of its bytes. The project's own settings are held beside it by
 *  the model's `projectSettings()`. */
function userFiles(): Record<string, string> {
  const root = s.backend.configDir();
  const out: Record<string, string> = {};
  const scan = (rel: string): void => {
    for (const name of s.backend.listDir(rel ? `${root}/${rel}` : root)) {
      const sub = rel ? `${rel}/${name}` : name;
      if (name.endsWith("/")) {
        scan(sub.slice(0, -1));
        continue;
      }
      const bytes = s.backend.readFile(`${root}/${sub}`);
      let sum = 2166136261;
      for (const b of bytes ?? []) sum = Math.imul(sum ^ b, 16777619) >>> 0;
      out[sub] = bytes ? `${bytes.length}:${sum}` : "<unreadable>";
    }
  };
  scan("");
  return out;
}

/** A staging target by POSITION rather than by the id a run happened to allocate, so the record replays anywhere: a
 *  node a call aims at names its system ("sys-<id>", "cart-<id>"), and the record's system is its slot. */
function nodeKey(nodeId: string): string {
  const m = /^(sys|cart)-(\d+)$/.exec(nodeId);
  if (!m) return nodeId;
  const at = systems.view().findIndex((v) => v.id === Number(m[2]));
  return at < 0 ? nodeId : `${m[1]}${at}`;
}

/** The paths at which `after` differs from `before`, with the value each holds after the step. */
function diff(before: unknown, after: unknown, path: string, out: Record<string, unknown>): void {
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  const both =
    before !== null &&
    after !== null &&
    typeof before === "object" &&
    typeof after === "object" &&
    !Array.isArray(before) &&
    !Array.isArray(after);
  if (!both) {
    out[path] = after === undefined ? "<absent>" : after;
    return;
  }
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
    diff(a[key], b[key], path ? `${path}.${key}` : key, out);
}

/** One case: the subtree, then each cycler in it, stepped one full cycle and read the way a user reads it. */
async function recordCase(c: Case): Promise<Recorded> {
  for (const v of systems.view()) systems.removeSystem(v.id);
  c.build();
  try {
    // The anchored system is the first one added; a rebuild gives it a new id, so every read asks for its current one.
    const sub = (): MenuNode => findNode(menu.instance(systems.view()[0].id).items, "inst-bliptoaster")!;
    const tree = flat([sub()])[0];
    const rows: Record<string, RecordedRow> = {};
    for (const id of walk([sub()]).filter((i) => i.kind === "cycler").map((i) => i.id)) {
      if (rows[id]) continue;
      const start = walk([sub()]).find((i) => i.id === id)!.label;
      const steps: RecordedStep[] = [];
      for (let n = 0; n < 60; n++) {
        if (!walk([sub()]).find((i) => i.id === id)) break;
        const before = snapshot();
        const filesBefore = userFiles();
        const projectBefore = menu.projectSettings();
        const r = await menu.cycle(systems.view()[0].id, id, 1);
        const stored: Record<string, unknown> = {};
        diff(before, snapshot(), "", stored);
        // A row writes the project's roles (recorded above) and nothing of the user's: any file change here is a row
        // that wrote what the record does not list.
        const touched: Record<string, unknown> = {};
        diff(filesBefore, userFiles(), "", touched);
        if (Object.keys(touched).length > 0)
          throw new Error(`${c.name} ${id} wrote user files: ${JSON.stringify(touched)}`);
        const projectTouched: Record<string, unknown> = {};
        diff(projectBefore, menu.projectSettings(), "", projectTouched);
        if (Object.keys(projectTouched).length > 0)
          throw new Error(`${c.name} ${id} wrote project settings: ${JSON.stringify(projectTouched)}`);
        const staged = r.staged.map((call) => ({ nodeId: nodeKey(call.nodeId), bytes: call.bytes }));
        const next = walk([sub()]).find((i) => i.id === id);
        if (!next) {
          steps.push({ label: "<row gone>", stored, staged });
          break;
        }
        steps.push({ label: next.label, stored, staged });
        if (next.label === start) break;
      }
      rows[id] = { default: start, steps };
    }
    return { tree, rows };
  } finally {
    for (const v of systems.view()) systems.removeSystem(v.id);
  }
}

let recordedNow: Promise<Record<string, Recorded>> | undefined;
function now(): Promise<Record<string, Recorded>> {
  recordedNow ??= (async () => {
    const out: Record<string, Recorded> = {};
    for (const c of CASES) out[c.name] = await recordCase(c);
    return out;
  })();
  return recordedNow;
}

const recorded = (): Record<string, Recorded> => packFile(s, "test/cli/recorded-menu.json");

if (envVar("RP_BT_MENU_UPDATE") === "1") {
  test("re-record the menu cases", async () => {
    const text = JSON.stringify(await now(), null, 1) + "\n";
    if (!s.backend.writeFile("test/cli/recorded-menu.json", new TextEncoder().encode(text)))
      throw new Error("cannot write test/cli/recorded-menu.json (run from the pack's folder)");
  });
}

test("the records are exactly the cases", () => {
  expect(Object.keys(recorded()).sort()).toEqual(CASES.map((c) => c.name).sort());
});

for (const c of CASES) {
  test(`${c.name}: the inst-bliptoaster subtree is the recorded one`, async () => {
    expect((await now())[c.name].tree, `${c.name} tree`).toEqual(recorded()[c.name].tree);
  });

  test(`${c.name}: every cycler in it reads and writes what was recorded`, async () => {
    expect((await now())[c.name].rows, `${c.name} rows`).toEqual(recorded()[c.name].rows);
  });
}
