// The carts' half of buildGraph's role goldens (build-graph-role-goldens.test.ts holds the shell's, and its header says
// how the recording works): golden/build-graph-roles-carts.json is the document buildGraph builds for each model here,
// held to it case for case. Its one case is the protocol rig's "rig/risa-and-sms": a NES on the N8 and risa, smsggdj on
// an SMS and on a Game Gear, the structure ProtocolNodes.test.cpp's risa-and-smsggdj host-sync case plans (that C++
// case is built only while this file's golden exists). The case and its document are the ones build-graph-roles.json
// held before 3c3f7b43d, byte for byte. A cart file: it leaves with risa and smsggdj.
//
//   RP_GOLDEN_UPDATE=1 pnpm test graph/build-graph-role-goldens-carts
//
// re-records it from the case below.
import "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { canonicalJson } from "@retroplug/core/canonicalJson";
import { buildGraph, type GraphModel, type GraphSystem, type HostShape, type TapArm } from "../../src/graph/buildGraph";
import type { SystemNodeType } from "../../src/platform";
import { protocolPipeline } from "../../src/graph/protocolNodes";
import type { GraphController } from "@retroplug/launchpad/placer";
import type { RoleInstance } from "@retroplug/core/systemRoles";
import { CHANNEL_EXPORT_VALUES } from "@retroplug/mesen/enums";
import golden from "./golden/build-graph-roles-carts.json";

declare const tjs: { env: Record<string, string | undefined>; writeFile(path: string, data: string): Promise<void> };

const GOLDEN_PATH = "test/graph/golden/build-graph-roles-carts.json";

// The shell file's model helpers, as it builds its systems and models.
const PLATFORM: Record<SystemNodeType, GraphSystem["platform"]> = {
  "rp.sameboy.gb": "gb",
  "rp.mesen.nes": "nes",
  "rp.mesen.gba": "gba",
  "rp.mesen.sms": "sms",
};
const system = (id: number, type: SystemNodeType, roles: RoleInstance[]): GraphSystem => ({
  id,
  platform: PLATFORM[type],
  type,
  linkGroup: 0,
  exportMode: 0,
  resources: { rom: id },
  romName: `rom${id}`,
  pipeline: protocolPipeline(roles),
  ...(type === "rp.mesen.nes" ? { coreConfig: { channelExportMode: CHANNEL_EXPORT_VALUES[0] } } : {}),
});
const nes = (id: number, roles: RoleInstance[]) => system(id, "rp.mesen.nes", roles);
const sms = (id: number, roles: RoleInstance[]) => system(id, "rp.mesen.sms", roles);

const N8: RoleInstance = { kind: "nes-n8-midi", config: {} };
const RISA: RoleInstance = { kind: "risa-sync", config: {} };
const smsSync = (machine: "sms" | "gg"): RoleInstance => ({ kind: "sms-sync", config: { machine } });

const STEREO: HostShape = { kind: "multi", channels: 2 };
type CaseModel = GraphModel & { controller?: GraphController | null };
const translate = ({ controller, ...rest }: CaseModel): GraphModel => ({
  ...rest,
  models: controller ? { controller } : {},
});
const model = (systems: GraphSystem[], over: Partial<CaseModel> = {}): CaseModel => ({
  systems,
  routing: "stereo",
  shape: STEREO,
  midiRouting: "sendToAll",
  controller: null,
  ...over,
});

interface Case {
  name: string;
  model: CaseModel;
}

const CASES: Case[] = [
  // A NES on the N8 and risa, smsggdj on an SMS and on a Game Gear.
  {
    name: "rig/risa-and-sms",
    model: model([nes(1, [N8, RISA]), sms(2, [smsSync("sms")]), sms(3, [smsSync("gg")])], {
      midiRouting: "sendToAll",
      controller: null,
    }),
  },
];

interface GoldenCase {
  name: string;
  model: CaseModel;
  document: number;
  slots: number[];
  tapArm: TapArm | null;
}

/** The file as the shell's recorder lays it out: each distinct document once, then the cases, one to a line. */
function record(): string {
  const documents: string[] = [];
  const cases: GoldenCase[] = CASES.map(({ name, model }) => {
    const built = buildGraph(translate(model));
    const doc = canonicalJson(built.document);
    let index = documents.indexOf(doc);
    if (index < 0) index = documents.push(doc) - 1;
    return { name, model, document: index, slots: built.slots, tapArm: built.tapArm };
  });
  const lines = cases.map((c) => canonicalJson(c));
  return `{"documents":[\n${documents.join(",\n")}\n],"cases":[\n${lines.join(",\n")}\n]}\n`;
}

const goldens = golden as unknown as { documents: unknown[]; cases: GoldenCase[] };

test("the carts' goldens are what buildGraph builds for every case, and nothing else", async () => {
  const recorded = record();
  if (tjs.env.RP_GOLDEN_UPDATE === "1") {
    await tjs.writeFile(GOLDEN_PATH, recorded);
    console.log(`# recorded ${CASES.length} cases into ${GOLDEN_PATH}`);
    return;
  }
  expect(canonicalJson(goldens)).toBe(canonicalJson(JSON.parse(recorded)));
});

test("the carts' sync nodes are planned, each feeding its system's bytes", () => {
  const doc = goldens.documents[goldens.cases[0].document] as {
    nodes: { id: string; type: string }[];
    wires: { from: string; to: string }[];
  };
  const types = doc.nodes.map((n) => `${n.id} ${n.type}`);
  for (const t of ["sys-1/risa-sync rp.risa.sync", "sys-2/sms-sync rp.smsggdj.sync", "sys-3/sms-sync rp.smsggdj.sync"])
    expect(types.includes(t), t).toBe(true);
  for (const [from, to] of [
    ["sys-1/risa-sync.bytes", "sys-1.bytes"],
    ["sys-2/sms-sync.bytes", "sys-2.bytes"],
    ["sys-3/sms-sync.bytes", "sys-3.bytes"],
  ])
    expect(doc.wires.some((w) => w.from === from && w.to === to), `${from} -> ${to}`).toBe(true);
});
