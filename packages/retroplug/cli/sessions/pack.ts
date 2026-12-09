// `retroplug-cli pack` (docs/downloadable-packs-m4a-design.md section 4, docs/downloadable-packs-part4-design.md):
// install a .rppack or a pack from the signed index, search and update from that index, list the packs, remove one at
// the next launch, scaffold a pack repo. The index is fetched only by search, install <id>, update and for-rom. A shell
// tool:
// it runs in the dispatcher's own process, whose launch packs loaded first, so a pack this process has loaded
// (installed before, or on --pack) takes a new version at the next launch, which the output says.
import type { CliTool } from "../tools";
import { installPack, removePack, type InstallPackResult } from "../../src/packs/installPack";
import { packListing, type PackListing, type PackRow } from "../../src/packs/packListing";
import { keepAlive, onInterrupt } from "../session";
import { fetchIndex, readCachedIndex } from "../../src/packs/index/fetchIndex";
import { chooseVersion, installedVersions, updatesFor } from "../../src/packs/index/chooseVersion";
import { plain } from "../../src/packs/index/text";
import { downloadPack } from "../../src/packs/index/downloadPack";
import { packHostInfo } from "../../src/packs/index/packHostInfo";
import { isIndexPackId, isPackVersion } from "../../src/packs/index/packVersion";
import type { PackIndex } from "../../src/packs/index/indexFormat";
import { downloadSet } from "../../src/packs/index/downloadSet";
import { installSet, packsForRom, type SetAnswer } from "../../src/packs/resolve/resolve";
import { resolveContext } from "../../src/packs/resolve/context";
import { setLines } from "../../src/packs/resolve/setText";
import { fileRangeReader } from "../../src/packs/resolve/fileReader";
import { packRomGroups, type PackRomGroup } from "../../src/packs/roms/packRomList";
import { classifyRom } from "../../src/systemsStore";
import { platformEntry } from "../../src/consoles";
import type { Session } from "../session";

/** The txiki calls the pack verbs use: the filesystem (`pack new`, the file check) and exit (the network verbs). */
declare function setTimeout(fn: () => void, ms: number): unknown; // txiki's timers

declare const tjs: {
  readonly env: Record<string, string | undefined>;
  readonly cwd: string;
  readonly exePath: string;
  exit(code: number): void;
  stat(path: string): Promise<{ isDirectory: boolean; isFile: boolean }>;
  readDir(path: string): Promise<AsyncIterable<{ name: string; isDirectory: boolean }> & { close(): Promise<void> }>;
  makeDir(path: string, options?: { recursive?: boolean }): Promise<void>;
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: string | Uint8Array): Promise<void>;
  chmod(path: string, mode: number): Promise<void>;
  remove(path: string, options?: { recursive?: boolean }): Promise<void>;
  readonly stdin: {
    readonly isTerminal: boolean;
    getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; releaseLock(): void };
  };
  readonly stdout: { getWriter(): { write(data: Uint8Array): Promise<void>; releaseLock(): void } };
};

export type PackArgs =
  | { readonly verb: "install"; readonly arg: string; readonly yes?: true }
  | { readonly verb: "for-rom"; readonly file: string }
  | { readonly verb: "search"; readonly text: string }
  | { readonly verb: "update"; readonly id?: string }
  | { readonly verb: "list"; readonly json: boolean }
  | { readonly verb: "roms"; readonly id?: string }
  | { readonly verb: "remove"; readonly id: string }
  | { readonly verb: "new"; readonly id: string; readonly dir?: string };

const USAGE =
  "pack: expected install <file.rppack|id[@version]>, for-rom <file>, search [text], update [id], list [--json], " +
  "roms [id], remove <id> or new <id> [dir]";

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
    return rest[1] === undefined ? { verb, id } : { verb, id, dir: rest[1] };
  }
  if (verb === "install") {
    let yes = false;
    const operands: string[] = [];
    for (const a of rest) {
      if (a === "--yes" || a === "-y") yes = true;
      else if (a.startsWith("-") && a.length > 1) throw new Error(`pack install: unknown option ${a}`);
      else operands.push(a);
    }
    if (operands.length !== 1) throw new Error(INSTALL_USAGE);
    return yes ? { verb, arg: operands[0], yes } : { verb, arg: operands[0] };
  }
  if (verb === "for-rom") {
    if (rest.length !== 1) throw new Error("pack for-rom: expected one ROM file");
    return { verb, file: rest[0] };
  }
  if (verb === "search") return { verb, text: rest.join(" ") };
  if (verb === "update") {
    if (rest.length > 1) throw new Error("pack update: expected at most one pack id");
    return rest.length === 1 ? { verb, id: rest[0] } : { verb };
  }
  if (verb === "roms") {
    if (rest.length > 1) throw new Error("pack roms: expected at most one pack id");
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

/** `pack roms`'s lines: per group `<id> <version> (<name>)` then one row per ROM, `  <name>  <license>  <path>`
 *  with the name and licence padded to the group's widest, groups apart by a blank line. With an id: only that pack's
 *  group, or `<id> carries no ROM` when it has none; `loaded === false` is an error (the id is not loaded). */
export function romLines(groups: readonly PackRomGroup[], id?: string, loaded = true): string[] {
  if (id !== undefined) {
    if (!loaded) throw new Error(`pack roms: ${id} is not loaded`);
    const mine = groups.filter((g) => g.id === id);
    if (mine.length === 0) return [`${id} carries no ROM`];
    groups = mine;
  } else if (groups.length === 0) {
    return ["no loaded pack carries a ROM"];
  }
  const out: string[] = [];
  for (const g of groups) {
    if (out.length > 0) out.push("");
    out.push(`${g.id} ${g.version} (${g.name})`);
    const nameW = Math.max(...g.roms.map((r) => r.name.length));
    const licW = Math.max(...g.roms.map((r) => r.license.length));
    for (const r of g.roms) out.push(`  ${r.name.padEnd(nameW)}  ${r.license.padEnd(licW)}  ${r.path}`);
  }
  return out;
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

/** Search results as columns: id, version, licence, source, then the note. */
export function formatSearch(rows: readonly SearchRow[]): string {
  if (rows.length === 0) return "no packs match";
  const cells = rows.map((r) => [r.id, r.version ?? "-", r.license, r.source, r.note].map(plain));
  const widths = [0, 1, 2, 3].map((c) => Math.max(...cells.map((row) => row[c].length)));
  return cells
    .map((row) => row.map((cell, c) => (c < 4 ? cell.padEnd(widths[c]) : cell)).join("  ").trimEnd())
    .join("\n");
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

const isRoot = (dir: string): boolean => dir === "/" || /^[A-Za-z]:\/$/.test(dir);

/** A path with forward slashes, no trailing slash (but a root keeps its own), and `.` and `..` folded away; a
 *  relative `path` is taken against `cwd`. */
function absolutePath(path: string, cwd: string): string {
  const slashed = path.replace(/\\/g, "/");
  const drive = /^[A-Za-z]:/.test(slashed);
  const joined = slashed.startsWith("/") || drive ? slashed : `${cwd.replace(/\\/g, "/")}/${slashed}`;
  const prefix = /^[A-Za-z]:/.test(joined) ? joined.slice(0, 2) : "";
  const parts: string[] = [];
  for (const part of joined.slice(prefix.length).split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `${prefix}/${parts.join("/")}`;
}

const parentOf = (dir: string): string => {
  if (isRoot(dir)) return dir;
  const cut = dir.lastIndexOf("/");
  if (cut <= 0) return "/";
  return /^[A-Za-z]:$/.test(dir.slice(0, cut)) ? `${dir.slice(0, cut)}/` : dir.slice(0, cut);
};

/** The nearest folder at or above `from` holding a `.git` entry, a folder or a file (a worktree's or a submodule's),
 *  or undefined; the user's home (`home`, $HOME or %USERPROFILE%) is never taken as a root, so a dotfiles repo in
 *  the home does not capture every scaffold below it. `exists` is the caller's check, so the walk is testable. */
export async function enclosingRepo(
  from: string,
  home: string,
  exists: (path: string) => Promise<boolean>,
): Promise<string | undefined> {
  const homeDir = home === "" ? undefined : absolutePath(home, "/");
  let dir = absolutePath(from, "/");
  for (;;) {
    if (dir !== homeDir && (await exists(`${isRoot(dir) ? dir.slice(0, -1) : dir}/.git`))) return dir;
    const parent = parentOf(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** Where `pack new` writes and in which layout: no dir inside a work tree is <root>/retroplug, outside one ./<id>; a
 *  target below a work tree's root takes the in-repo layout; a target that is the root itself (`pack new <id> .` in a
 *  fresh clone) takes the whole template, as a dedicated pack repo. */
export async function newPackTarget(
  id: string,
  dir: string | undefined,
  cwd: string,
  home: string,
  exists: (path: string) => Promise<boolean>,
): Promise<{ dir: string; inRepo: boolean; repoRoot: boolean }> {
  if (dir === undefined) {
    const root = await enclosingRepo(cwd, home, exists);
    if (root !== undefined) return { dir: `${root.replace(/\/$/, "")}/retroplug`, inRepo: true, repoRoot: false };
    return { dir: absolutePath(`./${id}`, cwd), inRepo: false, repoRoot: false };
  }
  const target = absolutePath(dir, cwd);
  const root = await enclosingRepo(target, home, exists);
  if (root === undefined) return { dir: target, inRepo: false, repoRoot: false };
  const atRoot = root === target;
  return { dir: target, inRepo: !atRoot, repoRoot: atRoot };
}

/** A folder the scaffold writes into: absent, or empty. At a work tree's root (`repoRoot`) a lone `.git` entry is
 *  not content. */
async function requireEmpty(dir: string, repoRoot: boolean): Promise<void> {
  if (!(await exists(dir))) return;
  if (!(await tjs.stat(dir)).isDirectory) throw new Error(`pack new: ${dir} exists and is not a folder`);
  const entries = await tjs.readDir(dir);
  let any = false;
  for await (const entry of entries) {
    if (repoRoot && entry.name === ".git") continue;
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

async function copyTemplate(from: string, to: string, id: string, skipGithub = false): Promise<string[]> {
  const scripts: string[] = [];
  await tjs.makeDir(to, { recursive: true });
  const entries = await tjs.readDir(from);
  const names: { name: string; isDirectory: boolean }[] = [];
  for await (const e of entries) names.push({ name: e.name, isDirectory: e.isDirectory });
  names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of names) {
    if (skipGithub && e.isDirectory && e.name === ".github") continue;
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
async function scaffold(id: string, given: string | undefined): Promise<string[]> {
  const home = tjs.env.HOME ?? tjs.env.USERPROFILE ?? "";
  const target = await newPackTarget(id, given, tjs.cwd, home, exists);
  const dir = target.dir;
  await requireEmpty(dir, target.repoRoot);
  const from = await templateDir();
  const sdk = await sdkInfo();
  const created = !(await exists(dir));
  try {
    const scripts = await copyTemplate(from, dir, id, target.inRepo);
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
  if (target.inRepo) {
    const root = (await enclosingRepo(dir, home, exists)) ?? "";
    const rel = dir.slice(root.replace(/\/$/, "").length + 1);
    out.push(
      "the template's CI workflow is not written inside another repo (GitHub reads only the root's .github): add a",
      `job with working-directory: ${rel} that runs tools/fetch-sdk.sh and tools/ci.sh, as ` +
        "<template>/.github/workflows/ci.yml does",
    );
  }
  out.push("", "next:", `  cd ${dir}`, "  tools/fetch-sdk.sh .retroplug-sdk", "  tools/ci.sh .retroplug-sdk build-ci");
  return out;
}

const HELP = [
  "usage: retroplug-cli pack install <file.rppack|id[@version]> [--yes]",
  "       retroplug-cli pack for-rom <file>",
  "       retroplug-cli pack search [text]",
  "       retroplug-cli pack update [id]",
  "       retroplug-cli pack list [--json]",
  "       retroplug-cli pack roms [id]",
  "       retroplug-cli pack remove <id>",
  "       retroplug-cli pack new <id> [dir]",
  "",
  "  install  check a .rppack whole, unpack it into the packs folder and load it now; a pack this process",
  "           has loaded already takes the new version at the next launch. The same version again is",
  "           refused: a fix ships as a new version. A pack id (optionally id@version) downloads it from the",
  "           pack index first, checks the signature and the archive's hash, then installs it the same way.",
  "           A pack that needs others (a cart pack needing its console's) lists them all with their licences",
  "           and asks first; --yes installs them without asking.",
  "  for-rom  the packs in the index that open the file (its console's pack) or add to it (a cart pack), and",
  "           what installing each takes",
  "  search   the packs the index offers whose id, name or description contains the text (all when empty),",
  "           with the version this RetroPlug would install, the licence and the source",
  "  update   install the newer version of every installed pack the index has one for (or of <id>); it",
  "           takes effect at the next launch when the pack is loaded now",
  "  list     every pack: its version, where it came from (installed, or a development folder from",
  "           --pack or RETROPLUG_PACK_PATH), whether it loaded or why not, and what the next launch changes;",
  "           an update the last fetched index offers is marked",
  "  roms     the ROMs the loaded packs carry (or <id>'s): each one's name, licence and file in the pack's",
  "           folder. Load..., Add Instance and Replace Instance's From Installed Packs copies one into the",
  "           user's roms folder and opens the copy",
  "  remove   remove an installed pack at the next launch",
  "  new      scaffold a pack repo from the SDK's template into <dir> (default ./<id>, or retroplug/ at the root",
  "           of the git work tree it runs in; pack new <id> . in an empty clone makes a dedicated pack repo),",
  "           which must be absent or empty. A target inside a work tree gets the template without its",
  "           .github/ (GitHub reads only the root's), and the output says what job to add. <id> is a-z, 0-9",
  "           and -, 2 to 31 characters, starting with a letter. The template is RP_TEMPLATE_DIR when set,",
  "           else the SDK's templates/pack beside bin/.",
  "",
  "  The packs folder is RETROPLUG_PACKS_DIR when set. --pack <dir> before the command loads a development",
  "  pack folder for this run.",
  "  The index is RETROPLUG_PACK_INDEX (a URL or a file path) when set, else the published one; it is",
  "  trusted only when signed by RETROPLUG_PACK_INDEX_KEY (a base64 public key) or a key built in. The index is",
  "  fetched only by search, install <id>, update and for-rom; list reads the copy the last of them cached.",
].join("\n");

/** How long a Ctrl-C waits for the body to wind down (its download closes and removes its file) before exiting. */
const INTERRUPT_GRACE_MS = 2000;

/** Run `body` as a network verb: the CLI stays alive for it, a Ctrl-C cancels its download and lets the body settle
 *  (a backstop ends the process if it does not; the wait lets the download's `finally` remove its partial file), then
 *  exits 130; otherwise the process ends with the body's code. A throw is reported as a session's is. `verb` names the
 *  cancellation. */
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

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** `pack for-rom`: what the index offers for a ROM. Cart packs lead (their set carries the console's pack). */
async function forRom(session: Session, file: string): Promise<number> {
  const reader = fileRangeReader(file);
  try {
    try {
      await reader.read(0, 1);
    } catch (err) {
      const prefix = `could not read ${file}: `;
      const text = errorText(err);
      throw new Error(`pack for-rom: ${text.startsWith(prefix) ? text : prefix + text}`);
    }
    const fetched = await fetchIndex();
    if ("refused" in fetched) throw new Error(plain(`pack for-rom: ${fetched.refused}`));
    if (fetched.offline !== undefined) console.error(plain(`using the cached index (${fetched.offline})`));
    const platform = classifyRom(session.backend, file);
    if (platform !== "unknown") {
      console.log(plain(`${file} opens now as ${platformEntry(platform)?.label ?? platform}`));
    }
    const answer = await packsForRom(fetched.index, resolveContext(), file, reader);
    const block = (head: string, set: SetAnswer, id: string): void => {
      console.log(head);
      for (const line of setLines(set)) console.log(plain(`  ${line}`));
      if ("members" in set) console.log(`  install: retroplug-cli pack install ${id}`);
    };
    for (const m of answer.carts) block(plain(`${m.id} matches ${file} as its cart`), m.set, m.id);
    for (const m of answer.consoles) block(plain(`${m.id} opens ${file} as ${m.platform ?? ""}`), m.set, m.id);
    if (answer.carts.length === 0 && answer.consoles.length === 0) {
      console.log(plain(`no pack in the index ${platform === "unknown" ? "opens" : "adds to"} ${file}`));
    }
    return 0;
  } finally {
    await reader.close().catch(() => undefined);
  }
}

/** Ask a yes/no question on the terminal: the question goes to stdout without a newline, the answer is stdin up to
 *  its first newline (or its end). */
async function confirm(question: string): Promise<boolean> {
  const out = tjs.stdout.getWriter();
  try {
    await out.write(new TextEncoder().encode(question));
  } finally {
    out.releaseLock();
  }
  const input = tjs.stdin.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (!text.includes("\n")) {
      const { done, value } = await input.read();
      if (done || value === undefined) break;
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    input.releaseLock();
  }
  const answer = text.split("\n")[0].trim().toLowerCase();
  return answer === "y" || answer === "yes";
}

/** `pack install <id>` from the index: the pack's whole set, asked about when it is more than the pack. */
async function installFromIndex(
  id: string,
  version: string | undefined,
  yes: boolean,
  signal: AbortSignal,
): Promise<number> {
  const fetched = await fetchIndex();
  if ("refused" in fetched) throw new Error(plain(`pack install: ${fetched.refused}`));
  if (fetched.offline !== undefined) console.error(plain(`using the cached index (${fetched.offline})`));
  const index = fetched.index;
  const set = installSet(index, resolveContext(), id, version);
  if ("refused" in set) throw new Error(plain(`pack install: ${set.refused}`));
  if ("choice" in set) throw new Error(plain(`pack install: ${setLines(set)[0]}`));
  if (set.members.length === 1 && set.installedAsked === undefined) {
    console.error(`downloading ${id}...`);
    reportInstall(await downloadPack(id, version, { signal, index }), "pack install");
    return 0;
  }
  console.log(`installing ${id} needs:`);
  for (const line of setLines(set)) console.log(plain(line));
  if (!yes) {
    if (!tjs.stdin.isTerminal) {
      throw new Error(`pack install: ${id} needs more packs; run again with --yes to install them all`);
    }
    const question = set.members.length === 1 ? "Install this pack?" : `Install these ${set.members.length} packs?`;
    if (!(await confirm(`${question} [y/N] `))) {
      throw new Error("pack install: cancelled");
    }
  }
  const asked = set.installedAsked;
  const done = await downloadSet(set.members, {
    index,
    signal,
    onMember: (m) => console.error(`downloading ${m.id} ${m.version}...`),
    onInstalled: (_m, r) => {
      // A member whose live load was refused is only installed; the thrown refusal says why.
      const refusedLoad = r.takesEffect === "now" && "refused" in r.load;
      const lines = refusedLoad ? [`${r.id} ${r.version} installed`] : installLines(r);
      for (const line of lines) console.log(line);
    },
  });
  if (done.refused !== undefined) {
    const names = done.installed.map((r) => `${r.id} ${r.version}`).join(", ");
    const stayed = done.installed.length === 0 ? "" : ` (${names} stayed installed)`;
    throw new Error(plain(`pack install: ${done.refused}${stayed}`));
  }
  if (asked) console.log(plain(`${asked.id} ${asked.version} is installed already; it loads at the next launch`));
  return 0;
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
  run: async (session, args) => {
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
    if (parsed.verb === "roms") {
      const rows = packListing().rows;
      const groups = packRomGroups(rows, session.backend);
      const loaded = parsed.id === undefined || rows.some((r) => r.id === parsed.id && r.status === "loaded");
      for (const line of romLines(groups, parsed.id, loaded)) console.log(line);
      return;
    }
    if (parsed.verb === "remove") {
      const r = removePack(parsed.id);
      if ("refused" in r) throw new Error(`pack remove: ${r.refused}`);
      console.log(`${r.removed} is removed at the next launch`);
      return;
    }
    if (parsed.verb === "for-rom") return networked("pack for-rom", () => forRom(session, parsed.file));
    if (parsed.verb === "search") return networked("pack search", () => search(parsed.text));
    if (parsed.verb === "update") return networked("pack update", (signal) => update(parsed.id, signal));
    const isFile = await tjs.stat(parsed.arg).then((s) => s.isFile, () => false);
    const target = installTarget(parsed.arg, isFile);
    if ("usage" in target) throw new Error(target.usage);
    if ("file" in target) {
      if (parsed.yes) throw new Error("pack install: --yes applies to a pack id, not a file");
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
    return networked("pack install", (signal) =>
      installFromIndex(target.id, target.version, parsed.yes === true, signal));
  },
};
