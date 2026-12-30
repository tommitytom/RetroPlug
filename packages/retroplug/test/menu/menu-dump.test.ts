// Every menu of a fixed set of contexts, held line for line to ./menu-dump.json. recorded-trees.test.ts holds a row's
// id, kind, label, `disabled` flag and children; this holds EVERY field of a row (keepOpen, warn, a prompt's title,
// hint and casing, an inline row's verbs, a capture's source, which closures it carries) and the tree's title, over the
// recorded cases and the contexts they do not reach: a placeholder, Recent rows, From Installed Packs, Suggested Pack,
// the Songs menu's guards over unsaved work, an embedded ROM, an unsupported tracker version, and the settings,
// bindings and project pages with non-default values. A closure is written "fn": what one does is its own test's.
//
// A failure is a real change to a menu. An intentional one re-records the cases it moves in the same commit, and the
// file's diff is what to review:
//
//   RP_MENU_DUMP_UPDATE=1 pnpm test menu/menu-dump                  every case
//   RP_MENU_DUMP_UPDATE=<case>[,<case>...] pnpm test menu/menu-dump  those alone
//
// It is refused in CI (../_rerecord.ts), and the plain rerun is the check.
import { test } from "@retroplug/testing";
import { tjs } from "@retroplug/testing/tjs";
import recorded from "./menu-dump.json";
import { add, CASES, mounted, type RecordedCase } from "./recorded-cases";
import { mergeRecord, onRerecord } from "../_rerecord";
import { MockBackend } from "../../testing/mockBackend";
import { composeAppStores, type AppStores } from "../../src/appStores";
import { defaultBindingMap } from "../../src/bindingMap";
import { buildInstanceMenu, buildStartMenu, type MenuContext } from "../../ui/screens/menu/menuDefs";
import { noteStorages } from "../../ui/views/files/filesState";
import type { PackRomsView } from "../../ui/app/packRoms";
import type { MenuTree } from "@retroplug/ui/menu";
import { loadSongToWorking, savFrom, injectSong, type SavInput } from "@retroplug/lsdj";
import { gbRom, gbRomBattery, lsdjRom } from "../systems/fixtures";
import { stubNesRom } from "../_stubNes";
import { packSongs, trackfixRam, trackfixRom } from "../_trackfix";
import { menuCtx } from "./_menuCtx";

interface DumpCase extends RecordedCase {
  /** What the case's context holds beyond the stores' views. */
  ctx?: (stores: AppStores) => Partial<MenuContext>;
  /** The slot the instance menu is built for (0 unless given). */
  slot?: number;
}

const song = {
  formatVersion: 22,
  rows: [{ chains: [0] }],
  chains: [{ phrases: [0] }],
  phrases: [{ notes: [1], instruments: [0] }],
  instruments: [{ type: "pulse" as const }],
};
const twoSongSav = (): Uint8Array =>
  savFrom({
    activeProjectIndex: 0,
    projects: [{ name: "GRUB", version: 0, song }, { name: "INTRO", version: 0, song }],
  } as SavInput);

/** An LSDj cart at `path` holding `sav`. */
function lsdjCart(be: MockBackend, stores: AppStores, path: string, sav: Uint8Array): void {
  const id = add(be, stores, path, lsdjRom("LSDJ-V9.4.2"));
  be.setSram(id, sav);
}

/** A trackfix cart at `path` with `songs` saved and a song typed into work RAM that no slot holds. */
function dirtyTrackfix(be: MockBackend, stores: AppStores, path: string, songs: string[]): void {
  const id = add(be, stores, path, trackfixRom("TRAKFIX1"));
  be.setSram(id, packSongs(songs.map((name, i) => ({ name, note: 60 + i }))));
  be.setRam(id, trackfixRam({ booted: true, edited: true, name: "NEWS", note: 70 }));
}

const packRoms = (): PackRomsView => ({
  root: "/data/roms",
  groups: ["cart", "other"].map((id) => ({
    id,
    name: `${id} pack`,
    version: "1.0.0",
    dir: `/packs/${id}`,
    roms: [{ file: "roms/r.gb", name: id, license: "MIT", licenseFile: "LICENSE", path: `/packs/${id}/roms/r.gb` }],
  })),
});

const member = (id: string) => ({ id, name: id, version: "1.0.0", license: "MIT", source: `https://x.test/${id}` });
const packHints = (path: string) => ({
  path,
  sha: "ab".repeat(32),
  suggestions: [{ id: "cart", name: "Cart Pack", version: "2.0.0", members: [member("console"), member("cart")] }],
});

/** A project whose second system is a placeholder and whose first has a role no installed pack provides. */
function heldProject(be: MockBackend, stores: AppStores): void {
  be.seed("/roms/a.gb", gbRomBattery());
  const doc = {
    schemaVersion: "4",
    settings: {},
    systems: [
      { platform: "gb", core: "sameboy", romPath: "/roms/a.gb",
        roles: [{ kind: "sameboy", config: {} }, { kind: "mpui-role", config: {} }],
        provenance: { roles: { "mpui-role": { id: "mpui-roles", name: "MPUI Roles" } } } },
      { platform: "mpui-platform", core: "mpui-core", romPath: "/roms/tune.mpui",
        provenance: { platform: { id: "mpui-console", name: "MPUI Console", version: "3.1.0" } } },
    ],
  };
  be.seed("/proj/mpui.rplg", JSON.stringify(doc));
  stores.project.load("/proj/mpui.rplg");
}

/** Every setting a menu row shows, moved off its default. */
function changedSettings(stores: AppStores): void {
  const user = stores.userConfig;
  user.setRenderOutputDir("/renders/a/folder/with/a/path/too/long/for/one/row");
  user.setUseNativeFileDialogs(false);
  user.setDefaultZoom(5);
  stores.bindings.saveProfile("alt", { ...defaultBindingMap(), name: "alt", keyboard: { A: ["Space", "Z"] } });
  user.setActiveKeyboardBindings("alt");
  stores.project.setName("Named");
  stores.project.setZoom(3);
}

const contributed = [{ pkg: "test", action: { id: "test.act", label: "Test Action", keys: ["F9"], run: () => {} } }];

const EXTRA: readonly DumpCase[] = [
  { name: "held-live", menu: "instance", build: heldProject, ctx: (s) => ({ systems: s.project.systems.slotView() }) },
  {
    name: "held-placeholder",
    menu: "instance",
    slot: 1,
    build: heldProject,
    ctx: (s) => ({ systems: s.project.systems.slotView(), version: "9.9" }),
  },
  {
    name: "recent",
    menu: "start",
    build: (be, s) => {
      be.seed("/music/here.rplg", "{}");
      s.recent.add("/music/here.rplg", "here.sav [here]");
      s.recent.add("/music/here.rplg", "here.sav [here]", "DEMO");
      s.recent.add("/music/gone.rplg", "gone.sav [gone]", "LOST");
      be.seed("/music/plain.rplg", "{}");
      s.recent.add("/music/plain.rplg", "plain.sav [plain]");
    },
    ctx: () => ({ version: "9.9" }),
  },
  {
    name: "pack-roms-start",
    menu: "start",
    standalone: true,
    build: () => {},
    ctx: () => ({ packRoms }),
  },
  {
    name: "pack-roms-instance",
    menu: "instance",
    standalone: true,
    build: (be, s) => {
      add(be, s, "/roms/pa.gb", gbRom());
      add(be, s, "/roms/pb.gb", gbRom());
    },
    ctx: () => ({ packRoms, packHints }),
  },
  {
    name: "pack-roms-unsaved",
    menu: "instance",
    build: (be, s) => {
      dirtyTrackfix(be, s, "/roms/pu.rpfix", ["ONE"]);
      add(be, s, "/roms/pc.gb", gbRom());
    },
    ctx: () => ({ packRoms }),
  },
  {
    name: "songs-dirty-linked",
    menu: "instance",
    build: (be, s) => {
      const sav = loadSongToWorking(twoSongSav(), 0)!;
      sav[0x100] ^= 0xff;
      lsdjCart(be, s, "/roms/dl.gb", sav);
    },
  },
  {
    name: "songs-dirty-unlinked",
    menu: "instance",
    build: (be, s) => {
      const projects = [{ name: "GRUB", version: 0, song }];
      lsdjCart(be, s, "/roms/du.gb", savFrom({ workingSong: { settings: { tempo: 150 } }, projects } as SavInput));
    },
  },
  {
    name: "songs-full",
    menu: "instance",
    build: (be, s) => {
      const body = savFrom({ workingSong: { settings: { tempo: 120 } } }).subarray(0, 0x8000).slice();
      let sav = savFrom({ workingSong: { settings: { tempo: 150 } } });
      for (let i = 0; i < 32; i++) sav = injectSong(sav, i, `S${i}`, 0, body) ?? sav;
      lsdjCart(be, s, "/roms/full.gb", sav);
    },
  },
  {
    name: "songs-outside-battery",
    menu: "instance",
    build: (be, s) => dirtyTrackfix(be, s, "/roms/ob.rpfix", ["ONE", "TWO"]),
  },
  {
    name: "songs-outside-battery-pair",
    menu: "instance",
    build: (be, s) => {
      dirtyTrackfix(be, s, "/roms/op.rpfix", ["ONE"]);
      add(be, s, "/roms/op.gb", gbRom());
    },
  },
  {
    name: "songs-outside-battery-full",
    menu: "instance",
    build: (be, s) => dirtyTrackfix(be, s, "/roms/of.rpfix", ["ONE", "TWO", "SIX", "TEN"]),
  },
  {
    name: "tracker-unsupported",
    menu: "instance",
    build: (be, s) => void add(be, s, "/roms/old.rpfix", trackfixRom("TRAKFIX0")),
  },
  {
    name: "embedded",
    menu: "instance",
    build: (_be, s) => void s.project.systems.loadEmbedded("mgb"),
    ctx: () => ({ version: "9.9" }),
  },
  {
    name: "settings-changed",
    menu: "instance",
    standalone: true,
    midi: true,
    audio: true,
    build: (be, s) => {
      const id = add(be, s, "/roms/set.gb", gbRomBattery());
      changedSettings(s);
      s.userConfig.setRenderDir(id, "/session/renders");
      s.userConfig.setRenderFilename(id, "typed_name");
      noteStorages(id, 1);
      s.project.save("/proj/named.rplg");
    },
    ctx: () => ({ version: "9.9", actions: contributed }),
  },
  {
    name: "settings-changed-start",
    menu: "start",
    build: (_be, s) => changedSettings(s),
    ctx: () => ({ version: "9.9", actions: contributed }),
  },
  {
    name: "nes-pair",
    menu: "instance",
    build: (be, s) => {
      add(be, s, "/roms/n1.nes", stubNesRom());
      add(be, s, "/roms/n2.nes", stubNesRom());
    },
  },
];

/** A value as one line of text: keys sorted, a closure as "fn", an absent field left out. */
function text(value: unknown): string {
  if (typeof value === "function") return '"fn"';
  if (Array.isArray(value)) return `[${value.map(text).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  entries.sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${text(v)}`).join(",")}}`;
}

// No menu nests this deep: a submenu that contains itself fails here rather than hanging the run.
const DEPTH_MAX = 8;

/** A row per line, its children indented under it. A submenu whose whole block an earlier one printed is written as a
 *  reference to it, which keeps the record of the pages every menu repeats (Settings, Bindings, Project) to one
 *  copy. */
function lines(tree: MenuTree, where: string, seen: Map<string, string>): string[] {
  const block = (items: MenuTree["items"], path: string, depth: number): string[] => {
    if (depth > DEPTH_MAX) throw new Error(`the menu under ${path} is deeper than ${DEPTH_MAX}`);
    return items.flatMap((item) => {
      const { children, ...row } = item;
      const head = text(row);
      if (!children) return [head];
      const under = block(children, `${path}/${item.id}`, depth + 1);
      const key = under.join("\n");
      const first = seen.get(key);
      if (first !== undefined && under.length > 1) return [head, `  = the rows under ${first}`];
      seen.set(key, `${path}/${item.id}`);
      return [head, ...under.map((line) => `  ${line}`)];
    });
  };
  return [`title ${JSON.stringify(tree.title)}`, ...block(tree.items, where, 0)];
}

const DUMP_CASES: readonly DumpCase[] = [...CASES, ...EXTRA];

function dump(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const seen = new Map<string, string>();
  for (const c of DUMP_CASES) {
    out[c.name] = mounted(c, () => {
      const be = new MockBackend("/cfg");
      const stores = composeAppStores({ backend: be });
      c.build(be, stores);
      const ctx = menuCtx(stores, c.ctx?.(stores));
      const system = (ctx.systems ?? [])[c.slot ?? 0];
      const tree = c.menu === "start" ? buildStartMenu(ctx) : buildInstanceMenu({ ...ctx, system });
      return lines(tree, c.name, seen);
    });
  }
  return out;
}

onRerecord("RP_MENU_DUMP_UPDATE", DUMP_CASES.map((c) => c.name), async (names) => {
  const merged = mergeRecord(recorded as Record<string, string[]>, dump(), names);
  await tjs.writeFile("test/menu/menu-dump.json", JSON.stringify(merged, null, 1) + "\n");
});

test("every menu of the dumped contexts is the recorded one, field for field", () => {
  const fresh = dump();
  const want = recorded as Record<string, string[]>;
  const names = new Set([...Object.keys(want), ...Object.keys(fresh)]);
  const differences: string[] = [];
  for (const name of names) {
    const a = want[name] ?? [];
    const b = fresh[name] ?? [];
    let at = 0;
    while (at < a.length && at < b.length && a[at] === b[at]) at++;
    if (at === a.length && at === b.length) continue;
    differences.push(`${name} line ${at + 1}\n  recorded: ${a[at] ?? "<none>"}\n  built:    ${b[at] ?? "<none>"}`);
  }
  if (differences.length > 0) throw new Error(`the menu dump differs:\n${differences.join("\n")}`);
});
