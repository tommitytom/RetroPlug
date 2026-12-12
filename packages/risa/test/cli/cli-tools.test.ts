// risa's CLI tools (risa-rom and n8-sync), which come with the pack's cli half: the shell's own CLI tests hold the
// registry without them. The pack's tools land after the shell's and the packages' (the index lists them last), and
// their summaries, help and index rows are the recorded ones (./recorded-help.json, the text and rows the binary
// printed before the tools left it). The tools are the cli half's default export; the index is a spawned `--help`.
// Moved from packages/retroplug/test/cli/cli-carts.test.ts (part 6d-1).
import { test, expect, bootSession } from "retroplug-cli";
import { cli, cliHalf, packFile } from "./rig.js";

const s = bootSession();
const recorded = packFile(s, "test/cli/recorded-help.json");

const CART_TOOLS = ["risa-rom", "n8-sync"];

/** The tools the pack's cli half contributes, in its order. */
const packTools = async (): Promise<{ name: string; summary: string; help: string }[]> =>
  [...(await cliHalf()).default];

/** The lines of the index a spawned `retroplug-cli --help` prints. */
async function indexLines(): Promise<string[]> {
  const r = await cli(["--help"]);
  expect(r.status, `--help: ${r.err}`).toBe(0);
  return r.out.split("\n");
}

test("the pack's tools close the index, risa-rom then n8-sync", async () => {
  expect((await packTools()).map((t) => t.name)).toEqual(CART_TOOLS);
  // The command rows of the index: the lines between "commands:" and the blank line after them.
  const lines = await indexLines();
  const from = lines.indexOf("commands:") + 1;
  const rows = lines.slice(from, from + lines.slice(from).indexOf(""));
  expect(rows.slice(-CART_TOOLS.length).map((r) => r.trim().split(/\s+/)[0])).toEqual(CART_TOOLS);
  expect(rows.slice(0, 6).map((r) => r.trim().split(/\s+/)[0]))
    .toEqual(["test", "run", "render", "analyze-capture", "grab-frame", "pack"]);
});

test("risa-rom lists build-kit / theme / kit subcommands in its help, and the index shows it", async () => {
  const risa = (await packTools()).find((t) => t.name === "risa-rom");
  expect(risa !== undefined).toBeTruthy();
  expect(risa!.summary.length > 0).toBeTruthy();
  expect(risa!.help.includes("build-kit")).toBeTruthy();
  expect(risa!.help.includes("import-theme")).toBeTruthy();
  expect(risa!.help.includes("import-kit")).toBeTruthy();
  expect((await indexLines()).some((l) => l.includes("risa-rom"))).toBeTruthy(); // auto-appears in the index
});

test("every cart tool's summary and help are the recorded ones", async () => {
  // Recorded in recorded-help.json, which holds each tool's own help text from before the carts left the CLI.
  expect(recorded.tools.map((t: { name: string }) => t.name)).toEqual(CART_TOOLS);
  const tools = await packTools();
  for (const want of recorded.tools) {
    const tool = tools.find((t) => t.name === want.name);
    expect(tool !== undefined, want.name).toBe(true);
    expect(tool!.summary, want.name).toEqual(want.summary);
    expect(tool!.help, want.name).toEqual(want.help);
  }
});

test("the index lists each cart tool's recorded row, after the others", async () => {
  // The rows are the old binary's, kept verbatim (the columns included); the index is padded to its longest name, so a
  // row equal to the record also holds the width the cart tools no longer widen.
  const lines = await indexLines();
  const at = recorded.indexRows.map((row: string) => lines.indexOf(row));
  for (const [i, row] of recorded.indexRows.entries()) expect(at[i] >= 0, row).toBe(true);
  expect([...at].sort((a: number, b: number) => a - b)).toEqual(at);
  const shell = lines.findIndex((l) => l.startsWith("  n8-play "));
  expect(at[0] > shell).toBe(true);
});
