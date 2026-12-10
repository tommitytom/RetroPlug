// A session composes a system's instance menu from its packs' ui halves, and runs its rows (menuModel, the SDK's
// headless menu model; docs/downloadable-packs-part6b1-plan.md), on the real backend. Run by
// tools/run-cli-ts-tests.sh section 9c against the default CLI (the console and trackfix on the pack path) and, in its
// pack mode, against one that installed them, so a session child that loaded no pack's ui half fails here. RP_TF_ROM
// names trackfix's ROM (trackfix.rpfix) and RP_FIX_ROM the fixture console's (tone.rpfix); each is copied into the
// config folder, so a row that writes the ROM or a file writes a scratch copy.
import { test, expect, bootSession, menuModel, type MenuNode } from "retroplug-cli";

declare const tjs: { env: Record<string, string | undefined> };

// What crosses the RPC channel from here on, by method: the device seams (the N8 link, the Launchpad scan) reach their
// hosts through it, so a menu that probed a device would show here whether or not one is attached.
const plugin = (globalThis as Record<symbol, { __rpcSend: (request: unknown) => unknown }>)[Symbol.for("plugin")];
const methods: string[] = [];
const send = plugin.__rpcSend;
plugin.__rpcSend = (request: unknown): unknown => {
  methods.push((request as { method?: string }).method ?? "");
  return send(request);
};

const s = bootSession();
const model = menuModel(s);
// Each case awaits the model; a refusal (a pack whose ui half did not load) fails the first, naming the pack.
const cfg = (name: string): string => `${s.backend.configDir()}/${name}`;

function stage(src: string | undefined, name: string): string {
  const bytes = s.backend.readFile(src ?? "");
  if (bytes === null) throw new Error(`${src}: the ROM this leg is given does not read`);
  const dest = cfg(name);
  if (!s.backend.writeFile(dest, bytes)) throw new Error(`${dest}: not written`);
  return dest;
}

// addSystem adds beside the systems already open; loadRom is the project loader and replaces them.
function load(path: string): number {
  const id = s.project.systems.addSystem(path);
  if (id === null) throw new Error(`${path} did not load`);
  return id;
}

const rowOf = (items: readonly MenuNode[], id: string): MenuNode | undefined => {
  for (const i of items) {
    if (i.id === id) return i;
    const below = i.children ? rowOf(i.children, id) : undefined;
    if (below) return below;
  }
  return undefined;
};

const ids = (items: readonly MenuNode[]): string[] =>
  items.flatMap((i) => [i.id, ...(i.children ? ids(i.children) : [])]);

/** A trackfix system on a scratch copy of its ROM. */
const trackfix = (name: string): { id: number; rom: string } => {
  const rom = stage(tjs.env.RP_TF_ROM, `${name}.rpfix`);
  return { id: load(rom), rom };
};

const rolesOf = (id: number): { kind: string; config: Record<string, unknown> }[] =>
  s.project.systems.view().find((v) => v.id === id)?.roles ?? [];

const overridesOf = (id: number): unknown[] => {
  const raw = rolesOf(id).find((r) => r.kind === "trackfix-assets")?.config.overrides;
  return Array.isArray(raw) ? raw : [];
};

test("menuModel loads the packs' ui halves, and pins the devices off", async () => {
  const menu = await model;
  const tf = trackfix("tf-ids");
  const fix = load(stage(tjs.env.RP_FIX_ROM, "tone.rpfix"));
  // A loadable iNES image (1 x 16 KB PRG, NROM, JMP $C000 at the reset vector): the system an N8 row would appear on,
  // since the CLI mounts the N8 facet and the row shows once a physical N8 is detected.
  const nes = new Uint8Array(0x10 + 0x4000);
  nes.set([0x4e, 0x45, 0x53, 0x1a, 0x01, 0x00, 0x12, 0x00], 0);
  nes.set([0x4c, 0x00, 0xc0], 0x10);
  nes.set([0x00, 0xc0], 0x10 + 0x3ffc);
  const nesPath = cfg("image.nes");
  expect(s.backend.writeFile(nesPath, nes)).toBe(true);
  const nesId = load(nesPath);
  try {
    const mark = methods.length;
    expect(typeof menu.projectSettings()).toBe("object");
    const own = ids(menu.instance(tf.id).items);
    expect(own.includes("inst-trackfix")).toBe(true);
    const sub = rowOf(menu.instance(tf.id).items, "inst-trackfix")!;
    const inner = ids(sub.children ?? []);
    const wanted = [
      "trackfix-songs", "trackfix-patchs", "trackfix-waves", "trackfix-patch-rom", "trackfix-export-patched-rom",
    ];
    for (const id of wanted) {
      expect(inner.includes(id), `trackfix's menu has ${id}`).toBe(true);
    }
    expect(ids(menu.instance(fix).items).includes("inst-trackfix")).toBe(false);
    expect(ids(menu.instance(nesId).items).some((id) => /^n8/.test(id))).toBe(false);
    // The pins, which a machine with no N8 attached still shows: the model sets both seams to "no client", and a
    // build that left them unset would probe over the channel (and a host's N8 would then list its ports).
    const g = globalThis as Record<string, unknown>;
    expect(g.__rp_n8LinkClient).toBe(null);
    expect(g.__rp_launchpadClient).toBe(null);
    const probed = methods.slice(mark).filter((m) => /^(n8|launchpad)/i.test(m));
    expect(probed, "the menu reached a device over the channel").toEqual([]);
  } finally {
    for (const id of [tf.id, fix, nesId]) s.project.systems.removeSystem(id);
  }
});

test("a wave Select pins the role and keeps the menu open", async () => {
  const menu = await model;
  const { id } = trackfix("tf-wave");
  let r: Awaited<ReturnType<typeof menu.select>> | null = null;
  try {
    r = await menu.select(id, "trackfix-wave-1");
    expect(r.keepOpen).toBe(true);
    const config = rolesOf(r.system ?? id).find((x) => x.kind === "trackfix-assets")?.config as
      { settings?: { wave?: number } } | undefined;
    expect(config?.settings?.wave).toBe(1);
  } finally {
    s.project.systems.removeSystem(r?.system ?? id);
  }
});

test("an Export with a browse answer writes the file, and its dialog is recorded", async () => {
  const menu = await model;
  const { id } = trackfix("tf-export");
  const out = cfg("p0.tfpatch");
  let r: Awaited<ReturnType<typeof menu.select>> | null = null;
  try {
    r = await menu.select(id, "trackfix-patch-0-export", { browse: out });
    const bytes = s.backend.readFile(out);
    expect(bytes === null, "the file was written").toBe(false);
    expect(new TextDecoder().decode(bytes!.subarray(0, 4))).toBe("TFPA");
    expect(r.dialogs.length).toBe(1);
    expect(r.dialogs[0].patterns).toEqual(["*.tfpatch"]);
  } finally {
    s.project.systems.removeSystem(r?.system ?? id);
  }
});

test("a Replace with a bad file records nothing", async () => {
  const menu = await model;
  const { id } = trackfix("tf-bad");
  const bad = cfg("bad.tfpatch");
  expect(s.backend.writeFile(bad, Uint8Array.from([1, 2, 3]))).toBe(true);
  let r: Awaited<ReturnType<typeof menu.select>> | null = null;
  try {
    r = await menu.select(id, "trackfix-patch-0-replace", { browse: bad });
    expect(r.dialogs.length).toBe(1);
    expect(overridesOf(r.system ?? id)).toEqual([]);
  } finally {
    s.project.systems.removeSystem(r?.system ?? id);
  }
});

test("Patch ROM in Place confirms and writes the ROM", async () => {
  const menu = await model;
  const { id, rom } = trackfix("tf-bake");
  const deleted = await menu.select(id, "trackfix-patch-0-delete");
  const system = deleted.system!;
  try {
    expect(rowOf(menu.instance(system).items, "trackfix-patch-rom")?.disabled, "the bake row is live").toBeFalsy();
    const r = await menu.confirm(system, "trackfix-patch-rom", "");
    expect(r.error).toBe(null);
    expect(s.backend.readFile(rom)![7]).toBe(1);
    const after = r.system ?? system;
    const bake = rowOf(menu.instance(after).items, "trackfix-patch-rom");
    expect(bake?.disabled, "the bake row is disabled again").toBe(true);
    if (r.system !== null) s.project.systems.removeSystem(r.system);
  } catch (e) {
    for (const v of s.project.systems.view()) s.project.systems.removeSystem(v.id);
    throw e;
  }
});
