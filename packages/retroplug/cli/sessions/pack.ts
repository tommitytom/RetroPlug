// `retroplug-cli pack` (docs/downloadable-packs-m4a-design.md section 4, docs/downloadable-packs-part4-design.md):
// install a .rppack or a pack from the signed index, search and update from that index, list the packs, remove one at
// the next launch, scaffold a pack repo. The index is fetched only by search, install <id> and update. A shell tool:
// it runs in the dispatcher's own process, whose launch packs loaded first, so a pack this process has loaded
// (installed before, or on --pack) takes a new version at the next launch, which the output says.
import type { CliTool } from "../tools";
import { installPack, removePack, type InstallPackResult } from "../../src/packs/installPack";
import { packListing, type PackListing, type PackRow } from "../../src/packs/packListing";
import { keepAlive, onInterrupt } from "../session";
import { fetchIndex, readCachedIndex } from "../../src/packs/index/fetchIndex";
import { chooseVersion, updatesFor } from "../../src/packs/index/chooseVersion";
import { downloadPack } from "../../src/packs/index/downloadPack";
import { packHostInfo } from "../../src/packs/index/packHostInfo";
import { comparePackVersions, isIndexPackId, isPackVersion } from "../../src/packs/index/packVersion";
import type { PackIndex } from "../../src/packs/index/indexFormat";

/** The txiki calls the pack verbs use: the filesystem (`pack new`, the file check) and exit (the network verbs). */
declare function setTimeout(fn: () => void, ms: number): unknown; // txiki's timers

declare const tjs: {
  readonly env: Record<string, string | undefined>;
  readonly exePath: string;
  exit(code: number): void;
  stat(path: string): Promise<{ isDirectory: boolean; isFile: boolean }>;
  readDir(path: string): Promise<AsyncIterable<{ name: string; isDirectory: boolean }> & { close(): Promise<void> }>;
  makeDir(path: string, options?: { recursive?: boolean }): Promise<void>;
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: string | Uint8Array): Promise<void>;
  chmod(path: string, mode: number): Promise<void>;
  remove(path: string, options?: { recursive?: boolean }): Promise<void>;
};

export type PackArgs =
  | { readonly verb: "install"; readonly arg: string }
  | { readonly verb: "search"; readonly text: string }
  | { readonly verb: "update"; readonly id?: string }
  | { readonly verb: "list"; readonly json: boolean }
  | { readonly verb: "remove"; readonly id: string }
  | { readonly verb: "new"; readonly id: string; readonly dir: string };

const USAGE =
  "pack: expected install <file.rppack|id[@version]>, search [text], update [id], list [--json], " +
  "remove <id> or new <id> [dir]";

const INSTALL_USAGE = "pack install: expected a .rppack file or a pack id (<id> or <id>@<version>)";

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
    if (rest.length !== 1) throw new Error(INSTALL_USAGE);
    return { verb, arg: rest[0] };
  }
  if (verb === "search") return { verb, text: rest.join(" ") };
  if (verb === "update") {
    if (rest.length > 1) throw new Error("pack update: expected at most one pack id");
    return rest.length === 1 ? { verb, id: rest[0] } : { verb };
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

/** What `pack install`'s argument names: a file (it exists, has a path separator or ends .rppack), or an index id with
 *  an optional version. Pure: `exists` is the caller's file check. */
export function installTarget(
  arg: string,
  exists: boolean,
): { file: string } | { id: string; version?: string } | { usage: string } {
  if (exists || arg.includes("/") || arg.includes("\\") || arg.endsWith(".rppack")) return { file: arg };
  const at = arg.indexOf("@");
  const id = at < 0 ? arg : arg.slice(0, at);
  if (!isIndexPackId(id)) return { usage: INSTALL_USAGE };
  if (at < 0) return { id };
  const version = arg.slice(at + 1);
  return isPackVersion(version) ? { id, version } : { usage: INSTALL_USAGE };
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
  if (row.update) notes.push(`update available: ${row.update}`);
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

export interface SearchRow {
  readonly id: string;
  readonly version?: string;
  readonly license: string;
  readonly source: string;
  readonly note: string;
}

/** Control characters become spaces: an index is signed, but not trusted to keep escapes out of a terminal. */
const plain = (s: string): string => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");

/** Search results as columns: id, version, licence, source, then the note. */
export function formatSearch(rows: readonly SearchRow[]): string {
  if (rows.length === 0) return "no packs match";
  const cells = rows.map((r) => [r.id, r.version ?? "-", r.license, r.source, r.note].map(plain));
  const widths = [0, 1, 2, 3].map((c) => Math.max(...cells.map((row) => row[c].length)));
  return cells
    .map((row) => row.map((cell, c) => (c < 4 ? cell.padEnd(widths[c]) : cell)).join("  ").trimEnd())
    .join("\n");
}

/** The installed packs and the version each counts at: the newer of the active and the pending one, a development
 *  row standing for the installed version behind it. Rows marked for removal are left out. */
export function installedVersions(rows: readonly PackRow[]): { id: string; version: string }[] {
  const out: { id: string; version: string }[] = [];
  for (const r of rows) {
    if (r.remove) continue;
    const active = r.origin === "installed" ? r.version : r.installed;
    if (active === undefined) continue;
    const newer = r.pending !== undefined && comparePackVersions(r.pending, active) > 0 ? r.pending : active;
    out.push({ id: r.id, version: newer });
  }
  return out;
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
  "usage: retroplug-cli pack install <file.rppack|id[@version]>",
  "       retroplug-cli pack search [text]",
  "       retroplug-cli pack update [id]",
  "       retroplug-cli pack list [--json]",
  "       retroplug-cli pack remove <id>",
  "       retroplug-cli pack new <id> [dir]",
  "",
  "  install  check a .rppack whole, unpack it into the packs folder and load it now; a pack this process",
  "           has loaded already takes the new version at the next launch. The same version again is",
  "           refused: a fix ships as a new version. A pack id (optionally id@version) downloads it from the",
  "           pack index first, checks the signature and the archive's hash, then installs it the same way.",
  "  search   the packs the index offers whose id, name or description contains the text (all when empty),",
  "           with the version this RetroPlug would install, the licence and the source",
  "  update   install the newer version of every installed pack the index has one for (or of <id>); it",
  "           takes effect at the next launch when the pack is loaded now",
  "  list     every pack: its version, where it came from (installed, or a development folder from",
  "           --pack or RETROPLUG_PACK_PATH), whether it loaded or why not, and what the next launch changes;",
  "           an update the last fetched index offers is marked",
  "  remove   remove an installed pack at the next launch",
  "  new      scaffold a pack repo from the SDK's template into <dir> (default ./<id>), which must be absent or",
  "           empty. <id> is a-z, 0-9 and -, 2 to 31 characters, starting with a letter. The template is",
  "           RP_TEMPLATE_DIR when set, else the SDK's templates/pack beside bin/.",
  "",
  "  The packs folder is RETROPLUG_PACKS_DIR when set. --pack <dir> before the command loads a development",
  "  pack folder for this run.",
  "  The index is RETROPLUG_PACK_INDEX (a URL or a file path) when set, else the published one; it is",
  "  trusted only when signed by RETROPLUG_PACK_INDEX_KEY (a base64 public key) or a key built in. The index is",
  "  fetched only by search, install <id> and update; list reads the copy the last of them cached.",
].join("\n");

/** How long a Ctrl-C waits for the body to wind down (its download closes and removes its file) before exiting. */
const INTERRUPT_GRACE_MS = 2000;

/** Run `body` as a network verb: the CLI stays alive for it, a Ctrl-C cancels its download and lets the body settle
 *  (a backstop ends the process if it does not), then exits 130; otherwise the process ends with the body's code. A
 *  throw is reported as a session's is. `verb` names the cancellation. */
async function networked(verb: string, body: (signal: AbortSignal) => Promise<number>): Promise<void> {
  keepAlive();
  const abort = new AbortController();
  onInterrupt(() => {
    abort.abort();
    setTimeout(() => {
      console.error(`${verb}: cancelled`);
      tjs.exit(130);
    }, INTERRUPT_GRACE_MS);
  });
  let code: number;
  try {
    code = await body(abort.signal);
  } catch (err) {
    if (!abort.signal.aborted) throw err;
    code = 130;
  }
  if (abort.signal.aborted) {
    console.error(`${verb}: cancelled`);
    code = 130;
  }
  tjs.exit(code);
}

/** Print an install's result as `pack install` does; the refusals throw. */
function reportInstall(r: Awaited<ReturnType<typeof downloadPack>>, verb: string): void {
  if ("refused" in r) throw new Error(plain(`${verb}: ${r.refused}`));
  if (r.takesEffect === "now" && "refused" in r.load) {
    console.log(`${r.id} ${r.version} installed`);
    throw new Error(plain(`${verb}: ${r.id} ${r.version} is installed, and did not load: ${r.load.refused}`));
  }
  for (const line of installLines(r)) console.log(line);
}

async function search(text: string): Promise<number> {
  const fetched = await fetchIndex();
  if ("refused" in fetched) throw new Error(plain(`pack search: ${fetched.refused}`));
  if (fetched.offline !== undefined) console.error(plain(`using the cached index (${fetched.offline})`));
  const platform = packHostInfo()?.platform ?? "";
  const want = text.toLowerCase();
  const rows: SearchRow[] = [];
  for (const e of fetched.index.packs) {
    if (!`${e.id}\n${e.name}\n${e.description}`.toLowerCase().includes(want)) continue;
    const chosen = chooseVersion(e, undefined, platform);
    rows.push("refused" in chosen
      ? { id: e.id, license: e.license, source: e.source, note: chosen.refused }
      : { id: e.id, version: chosen.version, license: e.license, source: e.source, note: e.name });
  }
  console.log(formatSearch(rows));
  return 0;
}

async function update(id: string | undefined, signal: AbortSignal): Promise<number> {
  const have = installedVersions(packListing().rows);
  const platform = packHostInfo()?.platform ?? "";
  if (platform === "") throw new Error("pack update: this platform has no pack archives");
  if (id !== undefined && !have.some((h) => h.id === id)) throw new Error(`pack update: ${id} is not installed`);
  const fetched = await fetchIndex();
  if ("refused" in fetched) throw new Error(plain(`pack update: ${fetched.refused}`));
  if (fetched.offline !== undefined) console.error(plain(`using the cached index (${fetched.offline})`));
  const index: PackIndex = fetched.index;
  const mine = id === undefined ? have : have.filter((h) => h.id === id);
  const updates = updatesFor(index, mine, platform);
  if (updates.size === 0) {
    console.log("every installed pack is up to date");
    return 0;
  }
  let code = 0;
  for (const [pack, newest] of updates) {
    if (signal.aborted) break;
    console.error(`downloading ${pack} ${newest}...`);
    const r = await downloadPack(pack, newest, { index, signal });
    if ("refused" in r) {
      if (signal.aborted) break; // networked says "cancelled" once, rather than a refusal per pack
      console.error(plain(`pack update: ${pack}: ${r.refused}`));
      code = 1;
      continue;
    }
    try {
      reportInstall(r, "pack update");
    } catch (err) {
      console.error(plain(err instanceof Error ? err.message : String(err)));
      code = 1;
    }
  }
  return code;
}

/** `pack list`'s rows with the cached index's updates marked; the index is read, never fetched. */
async function markedRows(rows: readonly PackRow[]): Promise<readonly PackRow[]> {
  const cached = await readCachedIndex();
  if (cached === undefined) return rows;
  const updates = updatesFor(cached, installedVersions(rows), packHostInfo()?.platform ?? "");
  return rows.map((r) => (updates.has(r.id) ? { ...r, update: updates.get(r.id) } : r));
}

export const packTool: CliTool = {
  name: "pack",
  summary: "install, search, update, list, remove and scaffold packs (.rppack archives)",
  help: HELP,
  run: async (_session, args) => {
    const parsed = parsePackArgs(args);
    if (parsed.verb === "new") {
      for (const line of await scaffold(parsed.id, parsed.dir)) console.log(line);
      return;
    }
    if (parsed.verb === "list") {
      const listing = packListing();
      const marked = { ...listing, rows: await markedRows(listing.rows) };
      console.log(parsed.json ? JSON.stringify(marked.rows, null, 2) : formatListing(marked));
      if (listing.state !== undefined && parsed.json) console.error(`warning: ${listing.state}`);
      return;
    }
    if (parsed.verb === "remove") {
      const r = removePack(parsed.id);
      if ("refused" in r) throw new Error(`pack remove: ${r.refused}`);
      console.log(`${r.removed} is removed at the next launch`);
      return;
    }
    if (parsed.verb === "search") return networked("pack search", () => search(parsed.text));
    if (parsed.verb === "update") return networked("pack update", (signal) => update(parsed.id, signal));
    const isFile = await tjs.stat(parsed.arg).then((s) => s.isFile, () => false);
    const target = installTarget(parsed.arg, isFile);
    if ("usage" in target) throw new Error(target.usage);
    if ("file" in target) {
      const shadowed = installTarget(parsed.arg, false);
      if (isFile && "id" in shadowed) {
        console.error(
          `pack install: installing the file ${parsed.arg}; ` +
            `run from another folder to install ${shadowed.id} from the index`,
        );
      }
      reportInstall(await installPack(target.file), "pack install");
      return;
    }
    return networked("pack install", async (signal) => {
      console.error(`downloading ${target.id}...`);
      reportInstall(await downloadPack(target.id, target.version, { signal }), "pack install");
      return 0;
    });
  },
};
