// `retroplug-cli pack` (docs/downloadable-packs-m4a-design.md section 4): install a .rppack, list the packs, remove
// one at the next launch. A shell tool: it runs in the dispatcher's own process, whose launch packs loaded first, so a
// pack this process has loaded (installed before, or on --pack) takes a new version at the next launch, which the
// output says.
import type { CliTool } from "../tools";
import { installPack, removePack, type InstallPackResult } from "../../src/packs/installPack";
import { packListing, type PackListing, type PackRow } from "../../src/packs/packListing";

export type PackArgs =
  | { readonly verb: "install"; readonly file: string }
  | { readonly verb: "list"; readonly json: boolean }
  | { readonly verb: "remove"; readonly id: string };

const USAGE = "pack: expected install <file.rppack>, list [--json] or remove <id>";

/** Parse `pack`'s arguments. Pure; a usage error throws. */
export function parsePackArgs(args: readonly string[]): PackArgs {
  const [verb, ...rest] = args;
  if (verb === undefined) throw new Error(USAGE);
  if (verb === "install") {
    if (rest.length !== 1) throw new Error("pack install: expected one .rppack file");
    return { verb, file: rest[0] };
  }
  if (verb === "remove") {
    if (rest.length !== 1) throw new Error("pack remove: expected one pack id");
    return { verb, id: rest[0] };
  }
  if (verb === "list") {
    for (const a of rest) if (a !== "--json") throw new Error(`pack list: unknown option ${a}`);
    return { verb, json: rest.includes("--json") };
  }
  throw new Error(`pack: unknown verb ${verb}`);
}

/** An install's lines, for an install that was not refused. A refused load is the caller's error. */
export function installLines(r: Exclude<InstallPackResult, { refused: string }>): string[] {
  const head = `${r.id} ${r.version} installed`;
  if (r.takesEffect === "now") return [head, "loaded"];
  return [head, `takes effect at the next launch${r.loadedVersion ? ` (${r.loadedVersion} is loaded)` : ""}`];
}

const noteOf = (row: PackRow): string => {
  const notes: string[] = [];
  if (row.status === "refused" && row.reason) notes.push(row.reason);
  if (row.overridesInstalled) notes.push("overrides the installed one");
  if (row.installed && !row.overridesInstalled) notes.push(`installed ${row.installed} waits behind it`);
  if (row.pending) notes.push(`${row.pending} at the next launch`);
  if (row.remove) notes.push("removed at the next launch");
  return notes.join("; ");
};

/** The listing as a table: id, version, origin, status, then a note. */
export function formatListing(listing: PackListing): string {
  const lines: string[] = [];
  if (listing.rows.length === 0) {
    lines.push("no packs");
  } else {
    const cells = [["id", "version", "origin", "status"],
      ...listing.rows.map((r) => [r.id, r.version ?? "-", r.origin, r.status])];
    const widths = cells[0].map((_, c) => Math.max(...cells.map((row) => row[c].length)));
    cells.forEach((row, i) => {
      const note = i === 0 ? "" : noteOf(listing.rows[i - 1]);
      lines.push(`${row.map((cell, c) => cell.padEnd(widths[c])).join("  ")}${note ? `  ${note}` : ""}`.trimEnd());
    });
  }
  if (listing.state !== undefined) lines.push(`warning: ${listing.state}`);
  return lines.join("\n");
}

const HELP = [
  "usage: retroplug-cli pack install <file.rppack>",
  "       retroplug-cli pack list [--json]",
  "       retroplug-cli pack remove <id>",
  "",
  "  install  check a .rppack whole, unpack it into the packs folder and load it now; a pack this process",
  "           has loaded already takes the new version at the next launch. The same version again is",
  "           refused: a fix ships as a new version.",
  "  list     every pack: its version, where it came from (installed, or a development folder from",
  "           --pack or RETROPLUG_PACK_PATH), whether it loaded or why not, and what the next launch changes",
  "  remove   remove an installed pack at the next launch",
  "",
  "  The packs folder is RETROPLUG_PACKS_DIR when set. --pack <dir> before the command loads a development",
  "  pack folder for this run.",
].join("\n");

export const packTool: CliTool = {
  name: "pack",
  summary: "install, list and remove packs (.rppack archives)",
  help: HELP,
  run: async (_session, args) => {
    const parsed = parsePackArgs(args);
    if (parsed.verb === "list") {
      const listing = packListing();
      console.log(parsed.json ? JSON.stringify(listing.rows, null, 2) : formatListing(listing));
      if (listing.state !== undefined && parsed.json) console.error(`warning: ${listing.state}`);
      return;
    }
    if (parsed.verb === "remove") {
      const r = removePack(parsed.id);
      if ("refused" in r) throw new Error(`pack remove: ${r.refused}`);
      console.log(`${r.removed} is removed at the next launch`);
      return;
    }
    const r = await installPack(parsed.file);
    if ("refused" in r) throw new Error(`pack install: ${r.refused}`);
    if (r.takesEffect === "now" && "refused" in r.load) {
      console.log(`${r.id} ${r.version} installed`);
      throw new Error(`pack install: ${r.id} ${r.version} is installed, and did not load: ${r.load.refused}`);
    }
    for (const line of installLines(r)) console.log(line);
  },
};
