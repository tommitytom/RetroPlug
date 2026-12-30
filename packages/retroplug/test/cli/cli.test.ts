// Guards the CLI dispatcher's top-level help: it must render straight from each tool's own name + summary
// (the registry), so adding a tool auto-appears in the index with no C++ / dispatcher edits. The routing
// itself (reading hostArgs, exit codes) is exercised end-to-end against the built binary; here we cover the
// pure formatting + that the real registry is wired.
import { test, expect } from "@retroplug/testing";
import { composeTools, topLevelHelp, tools, type CliTool } from "../../cli/tools";
import { tjs } from "@retroplug/testing/tjs";
import { mergeRecord, onRerecord } from "../_rerecord";
import recordedHelp from "./recorded-help.json";
import recordedIndex from "./recorded-index.json";

// What the CLI prints, held byte for byte: recorded-help.json is each tool's name, summary and help text, and
// recorded-index.json the command index (under the banner INDEX_VERSION). A failure is a real change to what a user
// reads. An intentional one re-records the tools it moves in the same commit, and the files' diff is what to review:
//
//   RP_CLI_HELP_UPDATE=1 pnpm test cli/cli                  every tool, and the lines around the index's rows
//   RP_CLI_HELP_UPDATE=<tool>[,<tool>...] pnpm test cli/cli  those tools' help and index rows alone
//
// Each record keeps its rows' order, a new tool's going last. It is refused in CI (../_rerecord.ts), and the plain
// rerun is the check.
const INDEX_VERSION = "RetroPlug v0.8.0";

interface HelpRecord {
  name: string;
  summary: string;
  help: string;
}

/** A printed index's rows by tool, and the text either side of them. */
function indexParts(index: string): { head: string[]; rows: Record<string, string>; tail: string[] } {
  const lines = index.split("\n");
  const isRow = (line: string): boolean => /^ {2}\S/.test(line);
  const first = lines.findIndex(isRow);
  const last = lines.length - 1 - [...lines].reverse().findIndex(isRow);
  const rows = Object.fromEntries(lines.filter(isRow).map((line) => [line.trim().split(/\s+/)[0], line]));
  return { head: lines.slice(0, first), rows, tail: lines.slice(last + 1) };
}

onRerecord("RP_CLI_HELP_UPDATE", tools().map((t) => t.name), async (names) => {
  const byName = (list: readonly HelpRecord[]) =>
    Object.fromEntries(list.map(({ name, summary, help }) => [name, { name, summary, help }]));
  const help = mergeRecord(byName(recordedHelp as HelpRecord[]), byName(tools()), names);
  // The file is ASCII: a character past it is its \u escape.
  const text = JSON.stringify(Object.values(help), null, 2).replace(
    /[^\x00-\x7f]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  await tjs.writeFile("test/cli/recorded-help.json", text + "\n");
  const was = indexParts(recordedIndex);
  const now = indexParts(topLevelHelp(tools(), INDEX_VERSION));
  const around = names.length === tools().length ? now : was;
  const rows = Object.values(mergeRecord(was.rows, now.rows, names));
  const index = [...around.head, ...rows, ...around.tail].join("\n");
  await tjs.writeFile("test/cli/recorded-index.json", JSON.stringify(index) + "\n");
});

const fakeTool = (name: string, summary: string): CliTool => ({ name, summary, help: "", run: () => {} });

test("cli: topLevelHelp shows the version banner + every tool's name + summary, column-aligned", () => {
  const out = topLevelHelp([fakeTool("render", "Render a ROM to WAV"), fakeTool("x", "Short one")], "RetroPlug v9.9.9");
  expect(out.startsWith("RetroPlug v9.9.9")).toBeTruthy(); // version banner first
  expect(out.includes("render  Render a ROM to WAV")).toBeTruthy();
  // "x" is padded to the width of the longest name ("render", 6) so summaries line up.
  expect(out.includes("x       Short one")).toBeTruthy();
  expect(out.includes("Run 'retroplug-cli <command> --help'")).toBeTruthy();
});

test("cli: the command index is the shell's six, then the packages' in product order", () => {
  // The order: the shell's own commands come first, then each package's in
  // `retroplug.products.desktop` order (launchpad, lsdj, n8), which is the same order the menus' contributed entries
  // land in. The carts' tools (risa-rom and n8-sync) are risa's pack's (test/cli/cli-tools.test.ts); bliptoaster-rom
  // is its pack's (BlipToaster's repo: retroplug/test/cli/tool.test.ts).
  expect(tools().map((tool) => tool.name)).toEqual([
    "test", "run", "render", "analyze-capture", "grab-frame", "pack",
    "launchpad-probe", "lsdj-rom",
    "n8-load", "n8-bridge", "n8-play",
  ]);
});

test("cli: the real registry exposes render with a summary and non-empty help", () => {
  const render = tools().find((t) => t.name === "render");
  expect(render !== undefined).toBeTruthy();
  expect(render!.summary.length > 0).toBeTruthy();
  expect(render!.help.includes("--split")).toBeTruthy(); // the detailed help reached the tool
  expect(topLevelHelp(tools(), "RetroPlug v0.0.0").includes(render!.summary)).toBeTruthy();
});

test("cli: every tool's summary and help are the recorded ones", () => {
  // The order of the index is not part of this record; the lines themselves are.
  const recorded = recordedHelp as HelpRecord[];
  expect(tools().length).toBe(recorded.length);
  for (const want of recorded) {
    const tool = tools().find((t) => t.name === want.name);
    expect(tool !== undefined, want.name).toBe(true);
    expect(tool!.summary, want.name).toEqual(want.summary);
    expect(tool!.help, want.name).toEqual(want.help);
  }
});

test("cli: the whole command index is the recorded rows, in the registry's order", () => {
  // The recording's order differs from the registry's, which the names test above pins; rebuilding the index from the record in the registry's order holds every row's
  // own text (the columns included) to the recording, and fails for a row the record lacks or one no tool answers to.
  const recorded = indexParts(recordedIndex);
  const rows = tools().map((tool) => {
    expect(tool.name in recorded.rows, tool.name).toBe(true);
    return recorded.rows[tool.name];
  });
  // Every recorded row is one a tool answers to, so no row can sit unused in the record.
  expect(Object.keys(recorded.rows).length).toBe(tools().length);
  expect([...recorded.head, ...rows, ...recorded.tail].join("\n")).toEqual(topLevelHelp(tools(), INDEX_VERSION));
});

test("cli: a contributed tool whose name a shell tool has is refused", () => {
  // The dispatcher finds the first tool by name, so a package's `render` would be shadowed silently.
  expect(() => composeTools([fakeTool("render", "shell")], [fakeTool("render", "package")])).toThrow(
    "a package declares the CLI tool render, which the shell already has",
  );
});
