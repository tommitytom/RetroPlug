// `retroplug-cli pack` (docs/downloadable-packs-m4a-design.md section 4): install a .rppack, list the packs, remove
// one at the next launch. A shell tool: it runs in the dispatcher's own process, whose launch packs loaded first, so a
// pack this process has loaded (installed before, or on --pack) takes a new version at the next launch, which the
// output says.
import type { CliTool } from "../tools";
import { installPack, removePack, type InstallPackResult } from "../../src/packs/installPack";
import { packListing, type PackListing, type PackRow } from "../../src/packs/packListing";

/** The txiki filesystem calls `pack new` uses. */
declare const tjs: {
  readonly env: Record<string, string | undefined>;
  readonly exePath: string;
  stat(path: string): Promise<{ isDirectory: boolean }>;
  readDir(path: string): Promise<AsyncIterable<{ name: string; isDirectory: boolean }> & { close(): Promise<void> }>;
  makeDir(path: string, options?: { recursive?: boolean }): Promise<void>;
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: string | Uint8Array): Promise<void>;
  chmod(path: string, mode: number): Promise<void>;
  remove(path: string, options?: { recursive?: boolean }): Promise<void>;
};

export type PackArgs =
  | { readonly verb: "install"; readonly file: string }
  | { readonly verb: "list"; readonly json: boolean }
  | { readonly verb: "remove"; readonly id: string }
  | { readonly verb: "new"; readonly id: string; readonly dir: string };

const USAGE = "pack: expected install <file.rppack>, list [--json], remove <id> or new <id> [dir]";

const ID_PATTERN = /^[a-z][a-z0-9-]{1,30}$/;

/** Parse `pack`'s arguments. Pure; a usage error throws. */
export function parsePackArgs(args: readonly string[]): PackArgs {
  const [verb, ...rest] = args;
  if (verb === undefined) throw new Error(USAGE);
  if (verb === "new") {
    if (rest.length < 1 || rest.length > 2) throw new Error("pack new: expected <id> [dir]");
    const id = rest[0];
    if (!ID_PATTERN.test(id)) {
      throw new Error(`pack new: the id ${id} must be 2 to 31 characters of a-z, 0-9 and -, starting with a letter`);
    }
    return { verb, id, dir: rest[1] ?? `./${id}` };
  }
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

/** The template's placeholders: `__ID_C__` (the C identifier form of the id) and `__ID__`. */
export function fillPlaceholders(text: string, id: string): string {
  return text.split("__ID_C__").join(id.replace(/-/g, "_")).split("__ID__").join(id);
}

const dirOf = (path: string): string => {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut < 0 ? "." : path.slice(0, cut);
};

const exists = async (path: string): Promise<boolean> => {
  try {
    await tjs.stat(path);
    return true;
  } catch {
    return false;
  }
};

/** A folder the scaffold writes into: absent, or empty. */
async function requireEmpty(dir: string): Promise<void> {
  if (!(await exists(dir))) return;
  if (!(await tjs.stat(dir)).isDirectory) throw new Error(`pack new: ${dir} exists and is not a folder`);
  const entries = await tjs.readDir(dir);
  let any = false;
  for await (const _entry of entries) {
    any = true;
    break;
  }
  await entries.close();
  if (any) throw new Error(`pack new: ${dir} is not empty`);
}

/** Where the template lives: RP_TEMPLATE_DIR, else beside the CLI (<sdk>/bin/../templates/pack, which the build tree
 *  mirrors at build/templates/pack). */
async function templateDir(): Promise<string> {
  const set = tjs.env.RP_TEMPLATE_DIR;
  const dir = set !== undefined && set !== "" ? set : `${dirOf(tjs.exePath)}/../templates/pack`;
  if (!(await exists(`${dir}/pack.json`))) {
    throw new Error(`pack new: no pack template at ${dir}; use the CLI of a RetroPlug SDK (it ships templates/pack)`);
  }
  return dir;
}

/** A file's bytes with the placeholders filled: the original bytes when it is not UTF-8 text or names no placeholder. */
function rewritten(bytes: Uint8Array, id: string): Uint8Array | string {
  if (bytes.includes(0)) return bytes;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return bytes;
  }
  return text.includes("__ID") ? fillPlaceholders(text, id) : bytes;
}

async function copyTemplate(from: string, to: string, id: string): Promise<string[]> {
  const scripts: string[] = [];
  await tjs.makeDir(to, { recursive: true });
  const entries = await tjs.readDir(from);
  const names: { name: string; isDirectory: boolean }[] = [];
  for await (const e of entries) names.push({ name: e.name, isDirectory: e.isDirectory });
  names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of names) {
    const target = `${to}/${fillPlaceholders(e.name, id)}`;
    if (e.isDirectory) {
      for (const s of await copyTemplate(`${from}/${e.name}`, target, id)) scripts.push(s);
      continue;
    }
    const source = `${from}/${e.name}`;
    try {
      const bytes = await tjs.readFile(source);
      await tjs.writeFile(target, rewritten(bytes, id));
    } catch (err) {
      throw new Error(`pack new: copying ${source}: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (/\/tools\/[^/]+\.sh$/.test(target)) scripts.push(target);
  }
  return scripts;
}

/** The SDK's commit, from the `retroplug-sdk.json` beside the CLI's `bin/`; undefined from a build tree. */
async function sdkInfo(): Promise<{ commit: string; dirty: boolean } | undefined> {
  const file = `${dirOf(tjs.exePath)}/../retroplug-sdk.json`;
  if (!(await exists(file))) return undefined;
  let j: { commit?: unknown; dirty?: unknown };
  try {
    j = JSON.parse(new TextDecoder().decode(await tjs.readFile(file)));
  } catch (err) {
    throw new Error(`pack new: ${file} is not readable JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (typeof j.commit !== "string" || j.commit === "") throw new Error(`pack new: ${file} names no commit`);
  return { commit: j.commit, dirty: j.dirty === true };
}

/** `pack new`: scaffold a pack repo from the template into `dir`. Returns the lines to print. */
async function scaffold(id: string, dir: string): Promise<string[]> {
  await requireEmpty(dir);
  const from = await templateDir();
  const sdk = await sdkInfo();
  const created = !(await exists(dir));
  try {
    const scripts = await copyTemplate(from, dir, id);
    for (const s of scripts) await tjs.chmod(s, 0o755);
  } catch (err) {
    if (created) await tjs.remove(dir, { recursive: true }).catch(() => undefined);
    throw err;
  }
  const out = [`${id} created in ${dir}`];
  if (sdk !== undefined) {
    const json = JSON.stringify({ repo: "tommitytom/RetroPlug", commit: sdk.commit }, null, 2);
    await tjs.writeFile(`${dir}/sdk.json`, `${json}\n`);
    if (sdk.dirty) out.push(`warning: this SDK was built from a dirty tree; sdk.json pins ${sdk.commit}, without it`);
  } else {
    out.push("no sdk.json: this CLI is not from an SDK, so tools/fetch-sdk.sh then needs RETROPLUG_SDK_ARCHIVE");
  }
  out.push("", "next:", `  cd ${dir}`, "  tools/fetch-sdk.sh .retroplug-sdk", "  tools/ci.sh .retroplug-sdk build-ci");
  return out;
}

const HELP = [
  "usage: retroplug-cli pack install <file.rppack>",
  "       retroplug-cli pack list [--json]",
  "       retroplug-cli pack remove <id>",
  "       retroplug-cli pack new <id> [dir]",
  "",
  "  install  check a .rppack whole, unpack it into the packs folder and load it now; a pack this process",
  "           has loaded already takes the new version at the next launch. The same version again is",
  "           refused: a fix ships as a new version.",
  "  list     every pack: its version, where it came from (installed, or a development folder from",
  "           --pack or RETROPLUG_PACK_PATH), whether it loaded or why not, and what the next launch changes",
  "  remove   remove an installed pack at the next launch",
  "  new      scaffold a pack repo from the SDK's template into <dir> (default ./<id>), which must be absent or",
  "           empty. <id> is a-z, 0-9 and -, 2 to 31 characters, starting with a letter. The template is",
  "           RP_TEMPLATE_DIR when set, else the SDK's templates/pack beside bin/.",
  "",
  "  The packs folder is RETROPLUG_PACKS_DIR when set. --pack <dir> before the command loads a development",
  "  pack folder for this run.",
].join("\n");

export const packTool: CliTool = {
  name: "pack",
  summary: "install, list, remove and scaffold packs (.rppack archives)",
  help: HELP,
  run: async (_session, args) => {
    const parsed = parsePackArgs(args);
    if (parsed.verb === "new") {
      for (const line of await scaffold(parsed.id, parsed.dir)) console.log(line);
      return;
    }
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
