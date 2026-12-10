// CHARACTERIZATION of BlipToaster's asset Export / Replace file actions, on the SDK's menu model: the cart's own asset
// kinds (themes carried inline, a .chr font bank, a kit bank). RetroPlug's menu tests hold the shell's half of the
// browse -> read -> validate -> build-override -> persist path on trackfix's patches, and the shared asset branches'
// own tests hold the kinds trackfix lacks; these cases pin what is BlipToaster's: what bytes land on disk, what
// override is recorded, and - as much as anything - what happens on the malformed inputs, since a silent `return` is
// this code's entire error-handling strategy and a refactor that turned one into a throw or a write would look green
// everywhere else. The images are synthetic ones, so Mesen logs "Game has crashed" for them: expected.
import { test, expect, bootSession, menuModel } from "retroplug-cli";
import { actionsOf, childrenOf } from "./menuRig.js";
import { stage } from "./rig.js";
import { blipToasterRom } from "./fixtures.js";

const s = bootSession();
const menu = await menuModel(s);
const systems = s.project.systems;

const cfg = (name: string): string => `${s.backend.configDir()}/${name}`;

type Override = { type: string; slot: number; name?: string; path?: string; theme?: unknown };

interface Harness {
  /** The base ROM's path. */
  path: string;
  /** A verb on an asset row, e.g. fire("theme", 0, "export", out): `browse` answers the dialog it opens. */
  fire(kind: string, slot: number, verb: string, browse?: string | null): Promise<void>;
  overrides(): Override[];
}

/** A fresh BlipToaster system on a staged copy of the fixture, handed to `body`; every system goes after. */
async function boot(name: string, body: (h: Harness) => Promise<void>): Promise<void> {
  const path = stage(s, `${name}.nes`, blipToasterRom());
  if (systems.addSystem(path) == null) throw new Error(`${name} did not load`);
  // Re-read the system every time rather than capturing its id: writing an override ends in a rebuild under a NEW id,
  // so a captured id goes stale after the first Replace. The menu has the same property.
  const sys = () => systems.view()[0];
  const h: Harness = {
    path,
    async fire(kind, slot, verb, browse) {
      const sub = childrenOf(childrenOf(menu.instance(sys().id).items, "inst-bliptoaster"), `bliptoaster-${kind}s`);
      const id = `bliptoaster-${kind}-${slot}-${verb}`;
      const verbs = actionsOf(sub, `bliptoaster-${kind}-${slot}`);
      expect(verbs.some((a) => a.id === id), `${kind} ${slot} has a ${verb} verb`).toBeTruthy();
      await menu.select(sys().id, id, { browse: browse ?? null });
    },
    overrides() {
      const cfgOf = sys().roles.find((r) => r.kind === "bliptoaster-assets")?.config;
      const raw = (cfgOf as { overrides?: unknown } | undefined)?.overrides;
      return Array.isArray(raw) ? (raw as Override[]) : [];
    },
  };
  try {
    await body(h);
  } finally {
    for (const v of systems.view()) systems.removeSystem(v.id);
  }
}

// ---- Export -----------------------------------------------------------------------------------------------------

test("Export theme writes the base ROM's theme as readable .rit JSON", async () => {
  await boot("files-theme", async (h) => {
    const out = cfg("theme0.rit");
    await h.fire("theme", 0, "export", out);

    const written = s.backend.readFile(out);
    expect(written != null, "a file was written").toBeTruthy();
    const parsed = JSON.parse(new TextDecoder().decode(written!)) as Record<string, unknown>;
    expect(typeof parsed, "the .rit is a JSON object").toBe("object");
    // Trailing newline: these are hand-editable files, and losing it is the kind of thing a rewrite does.
    expect(new TextDecoder().decode(written!).endsWith("\n"), "trailing newline").toBeTruthy();
  });
});

test("Export font/kit writes the base ROM's bank verbatim", async () => {
  await boot("files-font", async (h) => {
    const out = cfg("font0.chr");
    await h.fire("font", 0, "export", out);
    const font = s.backend.readFile(out);
    expect(font != null, "a font bank was written").toBeTruthy();
    expect(font!.length, "a .chr is exactly one 8 KB CHR bank").toBe(0x2000);
  });
});

// Kits and fonts are BOTH linked by path, and both export branches read the link. Covering only one leaves the other
// free to silently fall back to the base ROM.
test("Export of an OVERRIDDEN kit returns the linked bank, not the ROM's", async () => {
  await boot("files-kit", async (h) => {
    // Round-trip the cart's own kit 0 so the bank is guaranteed populated for this build, then mark it.
    await h.fire("kit", 0, "export", cfg("base.rkit"));
    const base = s.backend.readFile(cfg("base.rkit"));
    expect(base != null, "the base kit exported").toBeTruthy();
    const linked = new Uint8Array(base!);
    linked[linked.length - 1] = 0x5a; // a byte the base bank does not end on
    const custom = stage(s, "custom.rkit", linked);
    await h.fire("kit", 0, "replace", custom);
    expect(h.overrides().some((o) => o.type === "kit" && o.slot === 0), "the kit override took").toBeTruthy();

    await h.fire("kit", 0, "export", cfg("kit-roundtrip.rkit"));
    const out = s.backend.readFile(cfg("kit-roundtrip.rkit"));
    expect(out != null, "the override round-tripped").toBeTruthy();
    expect(out![out!.length - 1], "the last byte came from the linked bank").toBe(0x5a);
  });
});

test("Export of an OVERRIDDEN font returns the linked file, not the ROM's bank", async () => {
  await boot("files-fontov", async (h) => {
    const custom = stage(s, "custom.chr", new Uint8Array(0x2000).fill(0xab));
    await h.fire("font", 0, "replace", custom);

    await h.fire("font", 0, "export", cfg("roundtrip.chr"));
    const out = s.backend.readFile(cfg("roundtrip.chr"));
    expect(out != null, "the override round-tripped").toBeTruthy();
    expect(out![0], "byte 0 came from the linked file").toBe(0xab);
  });
});

// A linked .chr / .rkit is a path, and the user is free to move it afterwards. Export then falls back to the base
// ROM's own bank - the asset the cart will boot with once the dead override is removed - which is what the LSDj copy of
// these actions has always done. It used to write nothing at all, silently.
test("Export of an override whose linked file is GONE falls back to the base ROM", async () => {
  await boot("files-gone", async (h) => {
    const moved = stage(s, "moved.chr", new Uint8Array(0x2000).fill(0xcd));
    await h.fire("font", 0, "replace", moved);
    expect(s.backend.deleteFile(moved), "the user moved it after linking").toBe(true);

    await h.fire("font", 0, "export", cfg("stale.chr"));
    const out = s.backend.readFile(cfg("stale.chr"));
    expect(out != null, "the base ROM's bank is written rather than nothing").toBeTruthy();
    expect(out!.length, "and it is a whole CHR bank").toBe(0x2000);
    expect(out![0] === 0xcd, "not the dead link's content").toBeFalsy();
  });
});

// ---- Replace ----------------------------------------------------------------------------------------------------

test("Replace font records an override BY PATH and leaves the .nes on disk untouched", async () => {
  await boot("files-replace", async (h) => {
    const before = s.backend.readFile(h.path)!;
    const good = stage(s, "good.chr", new Uint8Array(0x2000).fill(7));
    await h.fire("font", 0, "replace", good);

    const ov = h.overrides().find((o) => o.type === "font" && o.slot === 0);
    expect(ov != null, "an override was recorded").toBeTruthy();
    expect(ov!.path, "fonts are linked by path, never inlined").toBe(good);
    expect([...s.backend.readFile(h.path)!], "the base ROM is never written").toEqual([...before]);
  });
});

test("Replace theme records the parsed theme INLINE, not a path", async () => {
  await boot("files-themeinline", async (h) => {
    // Round-trip the cart's own theme 0 so the .rit is guaranteed well-formed for this build.
    await h.fire("theme", 0, "export", cfg("t.rit"));
    const mine = stage(s, "mine.rit", s.backend.readFile(cfg("t.rit"))!);
    await h.fire("theme", 1, "replace", mine);

    const ov = h.overrides().find((o) => o.type === "theme" && o.slot === 1);
    expect(ov != null, "an override was recorded").toBeTruthy();
    expect(ov!.theme != null, "themes are carried inline").toBeTruthy();
    expect(ov!.path, "and never by path").toBe(undefined);
  });
});

// Every rejection path. A silent `return` is this code's whole error strategy, so each of these asserts the ABSENCE of
// an override: the only observable the caller gets.
test("Replace rejects a malformed .rit, a wrong-size .chr and a wrong-size kit, silently", async () => {
  await boot("files-reject", async (h) => {
    await h.fire("theme", 0, "replace", stage(s, "bad.rit", new TextEncoder().encode("{ not json")));
    expect(h.overrides().length, "malformed JSON records nothing").toBe(0);

    await h.fire("font", 0, "replace", stage(s, "short.chr", new Uint8Array(0x1000))); // half a bank
    expect(h.overrides().length, "a wrong-size .chr records nothing").toBe(0);

    // right size, all zero = unpopulated
    await h.fire("kit", 0, "replace", stage(s, "empty.rkit", new Uint8Array(0x2000)));
    expect(h.overrides().length, "an unpopulated kit bank records nothing").toBe(0);
  });
});

test("Replace on a slot that already has an override replaces it rather than stacking", async () => {
  await boot("files-restack", async (h) => {
    const a = stage(s, "a.chr", new Uint8Array(0x2000).fill(1));
    const b = stage(s, "b.chr", new Uint8Array(0x2000).fill(2));
    await h.fire("font", 0, "replace", a);
    await h.fire("font", 0, "replace", b);

    const fonts = h.overrides().filter((o) => o.type === "font" && o.slot === 0);
    expect(fonts.length, "one override per slot").toBe(1);
    expect(fonts[0].path).toBe(b);
  });
});

test("a cancelled browse records nothing and writes nothing", async () => {
  await boot("files-cancel", async (h) => {
    await h.fire("font", 0, "replace", null); // the user cancelled the dialog
    expect(h.overrides().length, "cancel is not an edit").toBe(0);

    await h.fire("font", 0, "export", null);
    expect(s.backend.readFile(cfg("never.chr"))).toBe(null);
  });
});
