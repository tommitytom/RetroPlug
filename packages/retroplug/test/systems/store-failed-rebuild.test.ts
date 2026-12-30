// A rebuild or swap that fails leaves the running cart as it was, the working song still waiting to be put back into
// it among what it keeps. On trackfix, whose song lives in work RAM: a reset parks the song under the new id, and each
// verb that lifts it is made to fail before the cart has booted.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { warned } from "../_warnings";
import type { RoleType } from "@retroplug/core/systemRoles";
import { MockBackend } from "../../testing/mockBackend";
import { SystemsStore } from "../../src/systemsStore";
import { buildAppRegistry } from "../../src/appHost";
import { trackfixRam, trackfixRom } from "../_trackfix";

const NOTE = 15; // the fixture's RAM: the working song's note
const ROM = "/roms/trackfix.rpfix";
const JUNK = "/roms/junk.bin";

/** A role kind with a construct hook, which is what makes a late or arrived role rebuild its system. */
const hooked = (kind: string): RoleType =>
  ({ kind, category: "feature", schema: { parse: (raw: unknown) => raw }, onConstruct: (spec: object) => spec }) as unknown as RoleType;

/** A trackfix cart inside a reset's boot window: its song (note 71) parked, the cart itself not up yet. */
function carrying(storedRoles?: { kind: string; config: Record<string, unknown> }[]) {
  const be = new MockBackend("/cfg");
  const registry = buildAppRegistry();
  const systems = new SystemsStore(be, () => {}, registry);
  be.seed(ROM, trackfixRom("TRAKFIX1"));
  be.seed(JUNK, new Uint8Array(64));
  const first = storedRoles ? systems.adopt({ romPath: ROM, roles: storedRoles })! : systems.addSystem(ROM)!;
  be.setRam(first, trackfixRam({ booted: true, edited: true, name: "CARR", note: 71 }));
  const id = systems.reset(first)!;
  be.setRam(id, trackfixRam({ booted: false }));
  expect(systems.pendingCarry(id)?.block).toEqual(Uint8Array.of(71));
  return { be, registry, systems, id };
}

/** Refuse every document that places a system other than `id`. */
function refuseOthers(be: MockBackend, id: number): () => void {
  const setGraph = be.setGraph.bind(be);
  be.setGraph = (request) => {
    if (request.slots.every((s) => s === id)) return setGraph(request);
    return { ok: false, errors: [{ nodeId: "", port: "", code: "activate-failed", message: "refused" }] };
  };
  return () => {
    be.setGraph = setGraph;
  };
}

/** The cart is still the one running, its song still parked, and the song is in it once it has booted. */
function lands({ be, systems, id }: ReturnType<typeof carrying>): void {
  expect(systems.systems().map((e) => e.id)).toEqual([id]);
  expect(systems.pendingCarry(id)?.block).toEqual(Uint8Array.of(71));
  be.setRam(id, trackfixRam({ booted: true }));
  systems.settleCarries();
  expect(systems.hasCarries()).toBe(false);
  expect(be.readRam(id)![NOTE]).toBe(71);
}

type Carrying = ReturnType<typeof carrying>;

/** Fail `verb` on a carrying cart by refusing its document. */
function refused(c: Carrying, verb: () => unknown, answer: unknown): void {
  const restore = refuseOthers(c.be, c.id);
  expect(verb()).toBe(answer);
  restore();
  lands(c);
}

test("swapRom to a file that does not classify keeps the song", () => {
  const c = carrying();
  expect(c.systems.swapRom(c.id, JUNK)).toBe(null);
  lands(c);
});

test("swapRom whose document is refused keeps the song", () => {
  const c = carrying();
  c.be.seed("/roms/other.rpfix", trackfixRom("TRAKFIX2"));
  refused(c, () => c.systems.swapRom(c.id, "/roms/other.rpfix"), null);
});

test("replaceSystem with a file that does not classify keeps the song", () => {
  const c = carrying();
  expect(c.systems.replaceSystem(c.id, JUNK)).toBe(null);
  lands(c);
});

test("a reset whose document is refused keeps the song", () => {
  const c = carrying();
  refused(c, () => c.systems.reset(c.id), null);
});

test("a reset that cannot read the ROM keeps the song", () => {
  const c = carrying();
  c.be.unseed(ROM);
  expect(c.systems.reset(c.id)).toBe(null);
  c.be.seed(ROM, trackfixRom("TRAKFIX1"));
  lands(c);
});

test("a reload whose document is refused keeps the song", () => {
  const c = carrying();
  refused(c, () => c.systems.reloadSystem(c.id), null);
});

test("a construct-time role edit whose document is refused keeps the song", () => {
  const c = carrying();
  refused(c, () => c.systems.setRoleConfig(c.id, "consolefix", { layout: "split" }), false);
});

test("a late role's refused rebuild keeps the song", () => {
  const c = carrying([{ kind: "carry-late", config: {} }]);
  c.registry.registerRole(hooked("carry-late"));
  refused(c, () => c.systems.rebuildLateRoles(), false);
});

test("an arrived role's refused rebuild keeps the song", () => {
  const c = carrying();
  c.registry.registerRole(hooked("carry-arrived"));
  c.registry.registerRomProvider(() => [{ kind: "carry-arrived", config: {} }]);
  refused(c, () => c.systems.rebuildForArrivedRoles(), false);
});

/** `verb` rebuilt the carrying cart: the song is carried on to its new id, and lands there. */
function carriedOn(c: Carrying, verb: () => boolean): void {
  expect(verb()).toBe(true);
  const id = c.systems.systems()[0].id;
  expect(id === c.id).toBe(false);
  lands({ ...c, id });
}

test("a late role's rebuild carries the song on", () => {
  const c = carrying([{ kind: "carry-late", config: {} }]);
  c.registry.registerRole(hooked("carry-late"));
  carriedOn(c, () => c.systems.rebuildLateRoles());
});

test("an arrived role's rebuild carries the song on", () => {
  const c = carrying();
  c.registry.registerRole(hooked("carry-arrived"));
  c.registry.registerRomProvider(() => [{ kind: "carry-arrived", config: {} }]);
  carriedOn(c, () => c.systems.rebuildForArrivedRoles());
});

test("a reset whose publish throws keeps the song", () => {
  const c = carrying();
  const setGraph = c.be.setGraph.bind(c.be);
  c.be.setGraph = (request) => {
    if (request.slots.every((s) => s === c.id)) return setGraph(request);
    throw new Error("the engine is gone");
  };
  expect(() => warned(() => c.systems.reset(c.id))).toThrow();
  c.be.setGraph = setGraph;
  lands(c);
});

test("a reset whose resource put throws keeps the song", () => {
  const c = carrying();
  const putResource = c.be.putResource.bind(c.be);
  c.be.putResource = () => {
    throw new Error("the engine is gone");
  };
  expect(() => c.systems.reset(c.id)).toThrow();
  c.be.putResource = putResource;
  lands(c);
});

/** Make the store's own read of the ROM answer as `read` does, the boot still reading the file. */
function ownRead({ be }: Carrying, read: () => Uint8Array | null): () => void {
  const readFile = be.readFile.bind(be);
  const putResource = be.putResource.bind(be);
  let booting = false;
  be.putResource = (spec) => {
    booting = true;
    try {
      return putResource(spec);
    } finally {
      booting = false;
    }
  };
  be.readFile = (path) => (path === ROM && !booting ? read() : readFile(path));
  return () => {
    be.readFile = readFile;
    be.putResource = putResource;
  };
}

const carriers: [string, (systems: SystemsStore, id: number) => unknown][] = [
  ["reset", (systems, id) => systems.reset(id)],
  ["reload", (systems, id) => systems.reloadSystem(id)],
  ["ROM swap", (systems, id) => systems.swapRom(id, ROM)],
  ["duplicate", (systems, id) => systems.duplicateSystem(id)],
];

for (const [verb, run] of carriers) {
  test(`a ${verb} that cannot read the ROM to carry the song by fails, and keeps it`, () => {
    const c = carrying();
    const restore = ownRead(c, () => null);
    const { result, warnings } = warned(() => run(c.systems, c.id));
    restore();
    expect(result).toBe(null);
    expect(warnings).toEqual([`[systems] ${ROM}: cannot be read to carry the working song`]);
    lands(c);
  });

  test(`a ${verb} whose read of the ROM to carry the song by throws keeps it`, () => {
    const c = carrying();
    const restore = ownRead(c, () => {
      throw new Error("the disk is gone");
    });
    expect(() => run(c.systems, c.id)).toThrow();
    restore();
    lands(c);
  });
}

test("the song a failed swap kept goes when the cart is then replaced on purpose", () => {
  const c = carrying();
  expect(c.systems.swapRom(c.id, JUNK)).toBe(null);
  const next = c.systems.newSram(c.id)!;
  expect(c.systems.hasCarries()).toBe(false);
  c.be.setRam(next, trackfixRam({ booted: true }));
  c.systems.settleCarries();
  expect(c.be.readRam(next)![NOTE]).toBe(trackfixRam({ booted: true })[NOTE]);
});

// --- what an observer of the change finds --------------------------------------------------------------

/** A trackfix cart with a song in work RAM, in a store that runs `onChange` at each edit. */
function observed(onChange: (systems: SystemsStore) => void) {
  const be = new MockBackend("/cfg");
  let watching = false;
  const systems: SystemsStore = new SystemsStore(be, () => watching && onChange(systems), buildAppRegistry());
  be.seed(ROM, trackfixRom("TRAKFIX1"));
  be.seed("/roms/other.rpfix", trackfixRom("TRAKFIX2"));
  const id = systems.addSystem(ROM)!;
  be.setRam(id, trackfixRam({ booted: true, edited: true, name: "CARR", note: 71 }));
  watching = true;
  return { be, systems, id };
}

const rebuilds: [string, (systems: SystemsStore, id: number) => unknown][] = [
  ["reset", (systems, id) => systems.reset(id)],
  ["ROM swap", (systems, id) => systems.swapRom(id, "/roms/other.rpfix")],
  ["duplicate", (systems, id) => systems.duplicateSystem(id)],
];

/** The system a rebuild, swap or duplicate has just made: the last in the list. */
const newest = (systems: SystemsStore): number => systems.systems()[systems.systems().length - 1].id;

for (const [verb, run] of rebuilds) {
  test(`at a ${verb}'s change the song is already carried under the new id`, () => {
    const seen: (number | undefined)[] = [];
    const { systems, id } = observed((s) => seen.push(s.pendingCarry(newest(s))?.block[0]));
    run(systems, id);
    expect(seen).toEqual([71]);
  });

  test(`a ${verb} whose change observer throws keeps the song`, () => {
    const { systems, id } = observed(() => {
      throw new Error("observer");
    });
    expect(() => run(systems, id)).toThrow();
    expect(systems.pendingCarry(newest(systems))?.block).toEqual(Uint8Array.of(71));
  });
}
