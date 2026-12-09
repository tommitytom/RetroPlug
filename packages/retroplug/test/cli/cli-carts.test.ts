// The carts' CLI tools (risa-rom, n8-sync and bliptoaster-rom), which come with their packs' cli halves: the
// shell's own cli.test.ts holds the registry without them. The halves are committed as the CLI's loader commits a
// pack's, so the tools land after the shell's and the packages' (the dev list's old order for the carts: risa, then
// BlipToaster), and their summaries, help and index rows are the recorded ones, moved verbatim from the shell's
// records.
import { commitCartCli } from "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import { topLevelHelp, tools } from "../../cli/tools";
import recorded from "./recorded-help-carts.json";

commitCartCli();

const CART_TOOLS = ["risa-rom", "n8-sync", "bliptoaster-rom"];

test("cli carts: the carts' tools follow the shell's and the packages' in the registry", () => {
  const names = tools().map((tool) => tool.name);
  expect(names.slice(-CART_TOOLS.length)).toEqual(CART_TOOLS);
  expect(names.slice(0, 6)).toEqual(["test", "run", "render", "analyze-capture", "grab-frame", "pack"]);
});

test("cli carts: risa-rom lists build-kit / theme / kit subcommands in its help, and the index shows it", () => {
  const risa = tools().find((t) => t.name === "risa-rom");
  expect(risa !== undefined).toBeTruthy();
  expect(risa!.summary.length > 0).toBeTruthy();
  expect(risa!.help.includes("build-kit")).toBeTruthy();
  expect(risa!.help.includes("import-theme")).toBeTruthy();
  expect(risa!.help.includes("import-kit")).toBeTruthy();
  expect(topLevelHelp(tools(), "RetroPlug v0.0.0").includes("risa-rom")).toBeTruthy(); // auto-appears in the index
});

test("cli carts: every cart tool's summary and help are the recorded ones", () => {
  // Moved verbatim from recorded-help.json, which recorded each tool's own help text before the carts left the CLI.
  expect(recorded.tools.map((t) => t.name)).toEqual(CART_TOOLS);
  for (const want of recorded.tools) {
    const tool = tools().find((t) => t.name === want.name);
    expect(tool !== undefined, want.name).toBe(true);
    expect(tool!.summary, want.name).toEqual(want.summary);
    expect(tool!.help, want.name).toEqual(want.help);
  }
});

test("cli carts: the index lists each cart tool's recorded row, after the others", () => {
  // The rows are the old binary's, kept verbatim (the columns included); the index is padded to its longest name, so a
  // row equal to the record also holds the width the cart tools no longer widen.
  const lines = topLevelHelp(tools(), "RetroPlug v0.8.0").split("\n");
  const at = recorded.indexRows.map((row) => lines.indexOf(row));
  for (const [i, row] of recorded.indexRows.entries()) expect(at[i] >= 0, row).toBe(true);
  expect([...at].sort((a, b) => a - b)).toEqual(at);
  const shell = lines.findIndex((l) => l.startsWith("  n8-play "));
  expect(at[0] > shell).toBe(true);
});
