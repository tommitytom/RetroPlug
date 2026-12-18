// buildGraph against the B1 native translator, case for case: golden/build-graph.json is what the translator
// built for every model in a matrix of system sets, routings and host shapes (written by
// packages/native/test/engine-graph/TranslatorGoldens.test.cpp while it existed). Node order, wire order and
// settings must all agree: document order is plan order on ties, and wire order is each add's input order.
// Once the translator is deleted, buildGraph is the record and nothing generates golden/build-graph.json: an
// intentional change to the document it writes rewrites the file's documents by hand (a short script mapping
// each case's model through buildGraph), and says why in its commit. B3a did so for the DSP kernel and the host
// I/O around the audio (every model gained an empty kernel structure), and B3b for the script nodes that replaced
// the kernel (every model routes the host's MIDI to all its systems, with no controller and no roles, so each
// document places the routing node and no protocol node), and C2 for the system nodes' knobs (every Game Boy's node
// carries its serial-out capture, off with no lsdj-sync placed); C3 for the resources they boot from (every case's
// model now carries its `platform`, its `resources`, whose ids are the model's resource ids, and its `romName`, a NES's
// `coreConfig` with the export-mode label its `exportMode` names, and a Game Gear's `gameGear` setting); and C5 for the
// hardware nodes (a NES's cart is `cart-<id>` with the expansion volume its core config names, an `rp.n8.nes` instead
// of the plan-level mirror, and no host controller nodes at all: the surface is placed only where a controller is, and
// no model here has one). A NES whose
// model differed only by `exportMode` used to build a byte-identical document; it now carries that label in its node,
// so the 840 cases point at 298 documents instead of 238, and 714 of them moved index. The documents are still each
// system node's settings and the wiring around them, and the audio of every document is the translator's still.
// Documents with roles and a controller are buildGraph's own record, golden/build-graph-roles.json
// (build-graph-role-goldens.test.ts). Not every golden document plans: the thirty-three systems under perSystem give
// rp.host.audio-out 33 buses, past the 32 it takes.
// The 84 rows of the old gba and sms sets ride the fixture console (rp.consolefix.tone): fixture/ built in `mix` and
// fixture-built-split/ built in `split`, so its split routings carry tap arms with no cart behind them. The NES rows
// followed when Mesen left RetroPlug (docs/mesen-out-design.md): nes/ and nes-built-pins/ went (fixture/ and
// fixture-built-split/ are their shapes), nes-built-pins-ref/ and nes-built-channels/ became fixture-built-split-ref/
// and fixture-built-voices/, gb-nes/ and lone-nes-id-4/ became gb-fixture/ and lone-fixture-id-4/, and every other
// set's NES, GBA and Master System is a fixture console in the layout its export mode named. No fixture cart is
// registered here, so no row places a cart: the cart's fan-out is build-graph-roles.json's (fixture/real-cart).
// Since then buildGraph records this file: RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-goldens writes it from the
// recorded models.
// packages/native/test/engine-graph/BuildGraphGoldens.test.cpp plans every other one on the engine.
import { test, expect } from "@retroplug/testing";
import { canonicalJson } from "@retroplug/core/canonicalJson";
import { buildGraph, type GraphModel, type TapArm } from "../../src/graph/buildGraph";
import { commitContributions } from "../../src/contributions/registry";
import { consolesRegistry } from "../../src/contributions/consoleRegistries";
import { TONE } from "../../../native/test/packs/console-fixture/ts/consoles";
import golden from "./golden/build-graph.json";

// The fixture console's rows (fixture/ and fixture-built-split/) name a console no built-in list carries: register
// its descriptor, as a pack's would be at load.
commitContributions([{ registry: consolesRegistry, pkg: "consolefix", items: [TONE] }]);

interface GoldenCase {
  name: string;
  model: GraphModel;
  document: number;
  slots: number[];
  tapArm: TapArm | null;
}

const goldens = golden as unknown as { documents: unknown[]; cases: GoldenCase[] };

declare const tjs: { env: Record<string, string | undefined>; writeFile(path: string, data: string): Promise<void> };

const GOLDEN_PATH = "test/graph/golden/build-graph.json";

/** The file as buildGraph builds it from the recorded models, laid out as build-graph-roles.json is: each distinct
 *  document once, in the order the cases first build it, one to a line, then the cases, one to a line, each naming
 *  its document by index. */
function record(cases: readonly GoldenCase[]): string {
  const documents: string[] = [];
  const out = cases.map(({ name, model }) => {
    const built = buildGraph(model);
    const doc = canonicalJson(built.document);
    let index = documents.indexOf(doc);
    if (index < 0) index = documents.push(doc) - 1;
    return { name, model, document: index, slots: built.slots, tapArm: built.tapArm };
  });
  return `{"documents":[\n${documents.join(",\n")}\n],"cases":[\n${out.map((c) => canonicalJson(c)).join(",\n")}\n]}\n`;
}

test("the goldens cover the matrix", () => {
  expect(goldens.cases.length).toBe(756);
});

test("buildGraph builds the translator's document, slots and tap for every golden model", async () => {
  if (tjs.env.RP_GOLDEN_UPDATE === "1") {
    await tjs.writeFile(GOLDEN_PATH, record(goldens.cases));
    console.log(`# recorded ${goldens.cases.length} cases into ${GOLDEN_PATH}`);
    return;
  }
  const wrong: string[] = [];
  for (const c of goldens.cases) {
    const built = buildGraph(c.model);
    if (canonicalJson(built.document) !== canonicalJson(goldens.documents[c.document])) wrong.push(`${c.name}: document`);
    if (canonicalJson(built.slots) !== canonicalJson(c.slots)) wrong.push(`${c.name}: slots`);
    if (canonicalJson(built.tapArm) !== canonicalJson(c.tapArm)) wrong.push(`${c.name}: tapArm`);
  }
  expect(wrong).toEqual([]);
});
