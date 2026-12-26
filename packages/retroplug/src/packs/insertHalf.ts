// A pack's `inserts` member as the live audio-insert table's additions (docs/downloadable-packs-part3-design.md): each
// insert held to the native descriptor the host's trial load read, so an insert the planner could not wire is the
// pack's refusal and not every document's. The table's own checks (contributions/insertRegistries.ts) run at the
// commit.
import type { Addition } from "../contributions/registry";
import { audioInsertsRegistry, type InsertEntry } from "../contributions/insertRegistries";
import type { PackInserts } from "./packHost";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** One stereo audio port of the descriptor, of the direction given, or the refusal. */
function checkPort(where: string, role: "input" | "output", id: unknown, ports: readonly unknown[]): void {
  if (typeof id !== "string" || id === "") throw new Error(`${where}'s ${role} is not a port name`);
  const port = ports.find((p) => isObject(p) && p.id === id) as Record<string, unknown> | undefined;
  if (!port) throw new Error(`${where}'s ${role} ${id} is not a port of its node`);
  const dir = role === "input" ? "in" : "out";
  if (port.dir !== dir) throw new Error(`${where}'s ${role} ${id} is not an ${dir === "in" ? "input" : "output"} port`);
  if (port.kind !== "audio") throw new Error(`${where}'s ${role} ${id} is not an audio port`);
  const ch = port.channels;
  if (!isObject(ch) || ch.count !== 2 || ch.layout !== "stereo") {
    throw new Error(`${where}'s ${role} ${id} is not a stereo port`);
  }
}

export function insertAdditions(pkg: string, inserts: PackInserts | undefined): Addition<any>[] {
  if (!isObject(inserts)) throw new Error("its inserts member is not an object");
  const items: InsertEntry[] = [];
  for (const [kind, raw] of Object.entries(inserts)) {
    const where = `its insert ${kind}`;
    if (!isObject(raw)) throw new Error(`${where} is not an object`);
    if (typeof raw.node !== "string" || raw.node === "") throw new Error(`${where} names no node`);
    const descriptor = raw.descriptor;
    if (!isObject(descriptor) || !Array.isArray(descriptor.ports)) {
      throw new Error(`${where}'s node ${raw.node} has no descriptor with a ports list (the host did not load it)`);
    }
    checkPort(where, "input", raw.input, descriptor.ports);
    checkPort(where, "output", raw.output, descriptor.ports);
    if (raw.enable !== undefined && (typeof raw.enable !== "string" || raw.enable === "")) {
      throw new Error(`${where}'s enable is not a non-empty string`);
    }
    if (!Array.isArray(raw.params) || raw.params.some((p) => typeof p !== "string")) {
      throw new Error(`${where}'s params is not a list of names`);
    }
    const known = new Set(Array.isArray(descriptor.params)
      ? descriptor.params.filter(isObject).map((p) => p.id) : []);
    for (const p of raw.params as string[]) {
      if (!known.has(p)) throw new Error(`${where}'s param ${p} is not a param of its node ${raw.node}`);
    }
    items.push({ kind, node: raw.node, input: raw.input as string, output: raw.output as string,
      ...(raw.enable !== undefined ? { enable: raw.enable as string } : {}), params: raw.params as string[] });
  }
  return [{ registry: audioInsertsRegistry, pkg, items }];
}
