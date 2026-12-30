// buildGraph against its record, case for case: golden/build-graph.json is the document it builds for every model in a
// matrix of system sets, routings and host shapes. Node order, wire order and settings must all agree: document order
// is plan order on ties, and wire order is each add's input order. An intentional change to the document is re-recorded
// from the recorded models, and says why in its commit:
//
//   RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-goldens
//
// Each case's model carries its `platform`, its `resources` (whose ids are the model's resource ids), its `romName`
// and its core config. No model here has a role or a controller, so no document places a protocol node or a host
// controller node; those are golden/build-graph-roles.json's (build-graph-role-goldens.test.ts). Not every golden
// document plans: the thirty-three systems under perSystem give rp.host.audio-out 33 buses, past the 32 it takes. The
// consoles beside the Game Boy are the fixture console, in `mix` (fixture/) and in `split` (fixture-built-split*/,
// fixture-built-voices/), so the split routings carry tap arms with no cart behind them. No fixture cart is registered
// here, so no row places a cart: the cart's fan-out is build-graph-roles.json's (fixture/real-cart).
// packages/native/test/engine-graph/BuildGraphGoldens.test.cpp plans every other one on the engine.
import { test, expect } from "@retroplug/testing";
import { tjs } from "@retroplug/testing/tjs";
import { refuseInCi } from "../_rerecord";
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

test("buildGraph builds the recorded document, slots and tap for every golden model", async () => {
  if (tjs.env.RP_GOLDEN_UPDATE === "1") {
    refuseInCi("RP_GOLDEN_UPDATE", tjs.env.CI);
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
