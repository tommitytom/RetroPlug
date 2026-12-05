// M3 end to end (docs/downloadable-packs-m3-design.md section 9), on retroplug-host-packs with no pack on the path, so
// the host links no console pack: a project with a fixture-console system (consolefix, RetroPlug's own test console,
// storing a role of the TS-only cart pack and one of the render pack), a Game Boy system and a system on a pack refused
// for its API level opens with the Game Boy running and the other two placeholders; it saves to identical bytes; the
// cart pack loaded BEFORE its console is refused for the missing platform, then the console loaded live brings the
// fixture system up with its ROM and roles in its slot, then the cart pack and the render pack arrive and it renders;
// the API-level fixture gives the refused reason; and a role whose pack the Engine refuses is left out while its system
// runs.
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../../src/bootSession";
import { loadPackNow } from "../../src/packs/loadPackNow";
import { packStatus } from "../../src/packs/loadPacks";

declare const __CONFIG_DIR__: string;
declare const __CONSOLEFIX_PACK__: string;
declare const __CONSOLEFIX_CART_PACK__: string;
declare const __CONSOLEFIX_ROMS__: string;
declare const __PACKS_BUILD_DIR__: string;

const versionOf = (dir: string): string => dir.slice(dir.lastIndexOf("/") + 1);

test("a project naming missing packs opens, saves back unchanged, and comes alive as the packs arrive", async () => {
  const s = bootSession();
  const be = s.backend;
  const CF = { id: "consolefix", name: "Console fixture", version: versionOf(__CONSOLEFIX_PACK__) };
  const CART = { id: "consolefix-cart", name: "Console fixture cart", version: versionOf(__CONSOLEFIX_CART_PACK__) };
  const RENDER = { id: "tsfix-render", name: "TS fixture pack (render)", version: "1.0.0" };
  const PROTO_KIND = { id: "tsfix-proto-kind", name: "TS fixture variant tsfix-proto-kind", version: "1.0.0" };
  const OLD = { id: "packfixture-api-older", name: "Pack fixture (packfixture-api-older)", version: "1.0.0" };
  const fixture = {
    platform: "fixture",
    core: "consolefix",
    romPath: `${__CONSOLEFIX_ROMS__}/tone.rpfix`,
    roles: [
      { kind: "consolefix", config: {} },
      { kind: "consolefix-midi", config: {} },
      { kind: "consolefix-cart", config: {} },
      { kind: "tsfix-render", config: {} },
    ],
    provenance: {
      platform: CF,
      roles: { consolefix: CF, "consolefix-midi": CF, "consolefix-cart": CART, "tsfix-render": RENDER },
    },
  };
  const old = {
    platform: "m3-old",
    core: "m3-old",
    romPath: `${__CONSOLEFIX_ROMS__}/tone.rpfix`,
    provenance: { platform: OLD },
  };
  const gb = {
    platform: "gb",
    core: "sameboy",
    embeddedRom: "mgb",
    roles: [{ kind: "sameboy", config: {} }, { kind: "mgb", config: {} }, { kind: "tsfix-proto-kind", config: {} }],
    provenance: { roles: { "tsfix-proto-kind": PROTO_KIND } },
  };
  const path = `${__CONFIG_DIR__}/m3.rplg`;
  const doc = { schemaVersion: "4", settings: {}, systems: [gb, fixture, old] };
  expect(be.writeFile(path, new TextEncoder().encode(JSON.stringify(doc)))).toBe(true);

  // It opens: the Game Boy runs, the other two are placeholders, and the outcome names every pack it needs.
  const outcome = s.project.load(path);
  expect(outcome.kind).toBe("loaded");
  if (outcome.kind !== "loaded") return;
  expect(outcome.systems).toBe(1);
  expect(outcome.missingPacks?.map((p) => p.id)).toEqual([
    "tsfix-proto-kind",
    "consolefix",
    "consolefix-cart",
    "tsfix-render",
    "packfixture-api-older",
  ]);
  expect(outcome.missingPacks?.map((p) => [p.id, p.status, p.systems, p.roles])).toEqual([
    ["tsfix-proto-kind", "missing", 0, 1],
    ["consolefix", "missing", 1, 0],
    ["consolefix-cart", "missing", 1, 0],
    ["tsfix-render", "missing", 1, 0],
    ["packfixture-api-older", "missing", 1, 0],
  ]);
  const opened = s.project.systems.slotView();
  expect(opened.map((v) => v.placeholder !== undefined)).toEqual([false, true, true]);
  s.audio.renderAudio(200);
  expect(be.readState(opened[0].id) !== null).toBe(true);
  expect(s.project.isDirty()).toBe(false);

  // It saves to identical bytes, the placeholders as written.
  expect(s.project.save(`${__CONFIG_DIR__}/m3-one.rplg`)).toBe(true);
  expect(s.project.load(`${__CONFIG_DIR__}/m3-one.rplg`).kind).toBe("loaded");
  expect(s.project.save(`${__CONFIG_DIR__}/m3-two.rplg`)).toBe(true);
  const one = new TextDecoder().decode(be.readFile(`${__CONFIG_DIR__}/m3-one.rplg`)!);
  expect(new TextDecoder().decode(be.readFile(`${__CONFIG_DIR__}/m3-two.rplg`)!)).toBe(one);
  const saved = JSON.parse(one) as { systems: unknown[] };
  expect(saved.systems[1]).toEqual(fixture);
  expect(saved.systems[2]).toEqual(old);
  const ids = s.project.systems.slotView().map((v) => v.id);

  // The API-level fixture is refused, and its placeholder says it needs updating.
  const refused = await loadPackNow(`${__PACKS_BUILD_DIR__}/packfixture-api-older/1.0.0`);
  expect("refused" in refused && refused.refused.includes("API level")).toBe(true);
  const oldNeed = s.project.systems.slotView()[2].placeholder?.needs[0];
  expect(oldNeed?.status).toBe("refused");
  expect(oldNeed?.needsUpdate).toBe(true);
  expect(oldNeed?.reason).toBe("refused" in refused ? refused.refused : undefined);

  // The cart pack requires the fixture platform, which no loaded console provides yet: refused, and the system stays a
  // placeholder.
  const early = await loadPackNow(__CONSOLEFIX_CART_PACK__);
  expect("refused" in early && early.refused.includes("it requires the platform fixture")).toBe(true);
  expect(s.project.systems.slotView()[1].placeholder !== undefined).toBe(true);

  // The console arrives: the fixture system comes up in its slot, under its id, its roles as stored; the cart pack's
  // and the render pack's are missing.
  expect(await loadPackNow(__CONSOLEFIX_PACK__)).toEqual({ loaded: "consolefix" });
  let now = s.project.systems.slotView();
  expect(now[1].placeholder).toBe(undefined);
  expect(now[1].id).toBe(ids[1]);
  expect(now[1].platform).toBe("fixture");
  expect(now[1].romPath).toBe(fixture.romPath);
  expect(now[1].roles.map((r) => r.kind)).toEqual(["consolefix", "consolefix-midi", "consolefix-cart", "tsfix-render"]);
  expect(now[1].missingRoles?.map((n) => n.key)).toEqual(["consolefix-cart", "tsfix-render"]);
  expect(s.project.isDirty()).toBe(false);

  // The cart pack arrives, then the render pack: nothing is missing on the fixture system, and it renders.
  expect(await loadPackNow(__CONSOLEFIX_CART_PACK__)).toEqual({ loaded: "consolefix-cart" });
  expect(await loadPackNow(`${__PACKS_BUILD_DIR__}/tsfix-render/1.0.0`)).toEqual({ loaded: "tsfix-render" });
  now = s.project.systems.slotView();
  const fixtureNow = now[1].id;
  expect(now[1].missingRoles).toBe(undefined);
  expect(now[1].roles.map((r) => r.kind)).toEqual(["consolefix", "consolefix-midi", "consolefix-cart", "tsfix-render"]);
  s.audio.renderAudio(500);
  expect(be.readState(fixtureNow) !== null).toBe(true);
  expect(be.getFrame(fixtureNow)?.published).toBe(true);
  expect(s.project.isDirty()).toBe(false);

  // A pack every running Engine refuses (its kind items wait for a launch): its role stays missing, now refused, and
  // the Game Boy still runs.
  const gbBefore = be.readState(s.project.systems.slotView()[0].id);
  expect(gbBefore !== null).toBe(true);
  expect(await loadPackNow(`${__PACKS_BUILD_DIR__}/tsfix-proto-kind/1.0.0`)).toEqual({ loaded: "tsfix-proto-kind" });
  const gbNow = s.project.systems.slotView()[0];
  expect(gbNow.missingRoles?.map((n) => [n.key, n.status])).toEqual([["tsfix-proto-kind", "refused"]]);
  // The reason is the Engine's (its setGraph answer listed the pack), not only the planner's unknown-type.
  const engineWhy = packStatus().engine["tsfix-proto-kind"];
  expect(engineWhy !== undefined && engineWhy.length > 0).toBe(true);
  expect(gbNow.missingRoles?.[0].reason).toBe(engineWhy);
  s.audio.renderAudio(700);
  const gbAfter = be.readState(gbNow.id);
  expect(gbAfter !== null).toBe(true);
  expect(gbAfter!.join(",") !== gbBefore!.join(",")).toBe(true); // the same system kept running past the refusal
  expect(s.project.isDirty()).toBe(false);
  s.project.newProject();
});
