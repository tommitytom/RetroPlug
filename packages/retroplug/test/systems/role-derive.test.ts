// A role's ROM-derived config (docs/modular-graph-phase-f4a-design.md section 4.5): a fact about the ROM FILE (a cart's
// build, BlipToaster's `chip` being the real one) is re-derived by the store at every build - the role says how much of
// the file it needs, and the read happens only for a role that asks for it. The vehicle is a test-local role,
// `derivefix`: a ROM marked DERIV at the header's byte 0x10 names its tag in the short header (mode T), or only in a
// label deep inside the file (mode L, which costs the deep read), and a ROM that is not marked is never read deeper
// than the short header.
// BlipToaster's own role over its own ROMs is the cart's (BlipToaster's repo: retroplug/test/cli/roles.test.ts).
//
// The behaviour held here is the one the provider's header read had: a fresh load of a labelled ROM gets the label's
// tag, and a cart that is not the role's pays no deep read. What changed is WHERE it is decided (the role's hook, not a
// NES branch in the shell) and that a fresh build now derives through the same function a loaded project does.
import { test, expect } from "@retroplug/testing";
import { z } from "zod";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { RoleRegistry, type RoleType } from "@retroplug/core/systemRoles";
import { registerCoreRoles } from "../_coreRoles";
import { registerFeatureRoles } from "../_featureRoles";
import { registerRomProviders } from "../../src/romProviders";
import { rolesForRom } from "../../src/rolesForRom";
import "../_trackfix";
import { toneRom } from "./fixtures";

/** The shell's short header: the most a provider is shown for a console whose header sits at the start of the file. */
const ROLE_HEADER_LEN = 0x150;
/** The deep prefix a labelled ROM's tag needs. */
const LABEL_SCAN_LEN = 0x4010;
const MARKER_AT = 0x10; // "DERIV", then the mode byte, then (mode T) the 4-byte tag
const MODE_AT = MARKER_AT + 5;
const TAG_AT = MARKER_AT + 6;
const LABEL_AT = 0x2f00; // a NUL-terminated tag (mode L)

const text = (bytes: Uint8Array, from: number, to: number): string => {
  let out = "";
  for (let i = from; i < to && bytes[i] !== 0; i++) out += String.fromCharCode(bytes[i]);
  return out;
};

const isLabelled = (header: Uint8Array): boolean => header[MODE_AT] === "L".charCodeAt(0);

/** The test-local role: its tag is derived from the file, never written by the provider. */
const DERIVEFIX_ROLE: RoleType = {
  kind: "derivefix",
  category: "feature",
  schema: z.object({ tag: z.string().default("") }),
  deriveConfig: {
    headerBytes: (short) => (isLabelled(short) ? Math.max(LABEL_SCAN_LEN, short.length) : short.length),
    derive: (header, config) => ({
      ...config,
      tag: isLabelled(header) ? text(header, LABEL_AT, header.length) : text(header, TAG_AT, TAG_AT + 4),
    }),
  },
};

/** A sibling role the provider does not suggest, so a stored one is kept as written: a re-derive must not reach it. */
const DERIVEFIX_SIDE_ROLE: RoleType = {
  kind: "derivefix-side",
  category: "feature",
  schema: z.object({ overrides: z.array(z.unknown()).default([]) }),
};

/** The provider: a fixture ROM marked DERIV earns the role. */
function registerDerivefix(reg: RoleRegistry): void {
  reg.registerRole(DERIVEFIX_ROLE);
  reg.registerRole(DERIVEFIX_SIDE_ROLE);
  reg.registerRomProvider(({ platform, header }) =>
    platform === "fixture" && text(header, MARKER_AT, MARKER_AT + 5) === "DERIV"
      ? [{ kind: "derivefix", config: {} }]
      : [],
  );
}

/** A marked ROM: mode T carries `tag` in the header, mode L carries it at the label offset. */
function derivRom(mode: "T" | "L", tag: string): Uint8Array {
  const b = new Uint8Array(0x4000);
  b.set(toneRom()); // the fixture header (bytes 0 to 15); DERIV sits just past it, at 0x10
  for (let i = 0; i < 5; i++) b[MARKER_AT + i] = "DERIV".charCodeAt(i);
  b[MODE_AT] = mode.charCodeAt(0);
  const at = mode === "T" ? TAG_AT : LABEL_AT;
  for (let i = 0; i < tag.length; i++) b[at + i] = tag.charCodeAt(i);
  return b;
}

/** A backend that records the longest prefix each ROM path was read at: the proof a deep read did or did not happen. */
class CountingBackend extends MockBackend {
  readonly longest = new Map<string, number>();
  override readFilePrefix(path: string, length: number): Uint8Array | null {
    const key = this.canonicalize(path);
    this.longest.set(key, Math.max(this.longest.get(key) ?? 0, length));
    return super.readFilePrefix(path, length);
  }
  longestFor(path: string): number {
    return this.longest.get(this.canonicalize(path)) ?? 0;
  }
}

function newStore(be: CountingBackend = new CountingBackend("/cfg")) {
  const reg = new RoleRegistry();
  registerCoreRoles(reg); // the consolefix system role
  registerFeatureRoles(reg); // the feature roles with a protocol node
  registerDerivefix(reg); // the role whose `deriveConfig` this file is about
  registerRomProviders(reg); // the product's providers
  return { be, store: new SystemsStore(be, () => {}, reg) };
}

/** The tag a built system's derivefix role carries. */
function tagOf(store: SystemsStore): unknown {
  return (store.view()[0].roles.find((r) => r.kind === "derivefix")?.config as { tag?: unknown } | undefined)?.tag;
}

test("a fresh load of a labelled ROM derives its tag, from the deep read its role asks for", () => {
  // The tag is in neither the header nor anything the provider sees, so the label deep in the file is the only source,
  // and the store reads that far.
  const { be, store } = newStore();
  be.seed("/roms/dv-label.rpfix", derivRom("L", "LBL"));
  expect(store.addSystem("/roms/dv-label.rpfix")).toBeTruthy();
  expect(tagOf(store)).toBe("LBL");
  expect(be.longestFor("/roms/dv-label.rpfix") >= LABEL_SCAN_LEN).toBe(true);
});

test("a ROM that names its tag in the header derives it, and pays no deep read", () => {
  const { be, store } = newStore();
  be.seed("/roms/dv-tagged.rpfix", derivRom("T", "HDR"));
  expect(store.addSystem("/roms/dv-tagged.rpfix")).toBeTruthy();
  expect(tagOf(store)).toBe("HDR");
  expect(be.longestFor("/roms/dv-tagged.rpfix")).toBe(ROLE_HEADER_LEN); // the tag is inside the short header
});

test("a cart that is not the role's is never read deeper than the short header", () => {
  // No role asks for more, so no fixture cart pays the 16 KB read: the provider's header is all anything reads.
  const { be, store } = newStore();
  be.seed("/roms/game.rpfix", toneRom());
  expect(store.addSystem("/roms/game.rpfix")).toBeTruthy();
  expect(store.view()[0].roles.some((r) => r.kind === "derivefix")).toBe(false);
  expect(be.longestFor("/roms/game.rpfix")).toBe(ROLE_HEADER_LEN);
});

test("rolesForRom, the render's entry to the derive, gives a marked ROM its tag and an unmarked one no role", () => {
  // src/rolesForRom.ts is what both a fresh system's build and a render's classification call; the reader here serves
  // whatever length is asked for, as the render's does, so the labelled ROM's deep read lands.
  const reg = new RoleRegistry();
  registerCoreRoles(reg);
  registerFeatureRoles(reg);
  registerDerivefix(reg);
  registerRomProviders(reg);
  const rolesOf = (rom: Uint8Array) =>
    rolesForRom(reg, { readFilePrefix: (_path, length) => rom.subarray(0, length) },
      { core: "consolefix", platform: "fixture", romPath: "/roms/synth.rpfix" });
  const tag = (rom: Uint8Array): unknown =>
    (rolesOf(rom).find((r) => r.kind === "derivefix")?.config as { tag?: unknown } | undefined)?.tag;
  expect(tag(derivRom("L", "LBL"))).toBe("LBL");
  expect(tag(derivRom("T", "HDR"))).toBe("HDR");
  expect(rolesOf(toneRom()).some((r) => r.kind === "derivefix")).toBe(false);
});

test("a project saved before the tag existed derives it on load", () => {
  const { be, store } = newStore();
  be.seed("/roms/dv-before.rpfix", derivRom("T", "NEW"));
  const id = store.adopt({
    core: "consolefix",
    romPath: "/roms/dv-before.rpfix",
    roles: [
      { kind: "consolefix", config: {} },
      { kind: "derivefix", config: {} },
    ],
  });
  expect(id).toBeTruthy();
  expect(tagOf(store)).toBe("NEW");
});

test("a loaded project re-derives the tag from the ROM on disk, over the stored value", () => {
  // The loaded path runs the same derivation: a project stored before the field existed, or with a stale value, reads
  // what the ROM says today, in the same construct.
  const { be, store } = newStore();
  be.seed("/roms/dv-late.rpfix", derivRom("L", "NEW"));
  const id = store.adopt({
    core: "consolefix",
    romPath: "/roms/dv-late.rpfix",
    roles: [
      { kind: "consolefix", config: {} },
      { kind: "derivefix", config: { tag: "OLD" } },
    ],
  });
  expect(id).toBeTruthy();
  expect(tagOf(store)).toBe("NEW");
});

test("re-deriving the tag leaves the rest of that role's config alone, and a sibling role's untouched", () => {
  // The derive replaces the field that is a fact about the file and nothing else: a key the role's config carries
  // beside it survives, and a sibling role's stored config is not re-derived at all.
  const { be, store } = newStore();
  be.seed("/roms/dv-keep.rpfix", derivRom("T", "NEW"));
  const id = store.adopt({
    core: "consolefix",
    romPath: "/roms/dv-keep.rpfix",
    roles: [
      { kind: "consolefix", config: {} },
      { kind: "derivefix", config: { tag: "OLD", keepMe: 7 } },
      { kind: "derivefix-side", config: { overrides: [{ type: "kit", slot: 3 }] } },
    ],
  });
  expect(id).toBeTruthy();
  const roles = store.view()[0].roles;
  expect(roles.find((r) => r.kind === "derivefix")?.config).toEqual({ tag: "NEW", keepMe: 7 });
  expect(roles.find((r) => r.kind === "derivefix-side")?.config).toEqual({ overrides: [{ type: "kit", slot: 3 }] });
});

/** A backend that answers only the classification's read (the fixture console's 16-byte tier): every longer prefix,
 *  the roles' header among them, comes back unreadable. */
class ClassifyOnlyBackend extends CountingBackend {
  override readFilePrefix(path: string, length: number): Uint8Array | null {
    return length <= 16 ? super.readFilePrefix(path, length) : null;
  }
}

test("a stored tag survives a ROM the backend cannot read", () => {
  // The old load path returned the stored roles unchanged when the read came back empty, and it must still: a
  // derivation run on zero bytes would write the fallback over the tag the project stored. The file classifies, but
  // no read past that lands, so it reaches the roles with nothing to read (the ROM on disk says NEW).
  const be = new ClassifyOnlyBackend("/cfg");
  const { store } = newStore(be);
  be.seed("/roms/dv-gone.rpfix", derivRom("T", "NEW"));
  let handed: readonly { kind: string; config: Record<string, unknown> }[] = [];
  (store as unknown as { boot: (spec: unknown, entry: { roles: typeof handed }) => null }).boot = (_spec, entry) => {
    handed = entry.roles;
    return null;
  };
  const id = store.adopt({
    core: "consolefix",
    romPath: "/roms/dv-gone.rpfix",
    roles: [
      { kind: "consolefix", config: {} },
      { kind: "derivefix", config: { tag: "KEEP" } },
    ],
  });
  expect(id === null).toBe(true); // the intercepted boot placed nothing; the roles it was handed are what this pins
  expect(handed.find((r) => r.kind === "derivefix")?.config.tag).toBe("KEEP");
});
