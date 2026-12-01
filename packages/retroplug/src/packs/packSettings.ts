// Settings > Packs as plain data (docs/downloadable-packs-m4b-design.md section 2): the listing (packListing.ts)
// and the saved Development packs (config.json's packs.development) turned into the page's rows, and every
// answer's notice text, so the page (ui/screens/menu/packsMenu.ts), the Missing Packs notice and their tests read
// one function. Pure.
import type { PackListing, PackRow } from "./packListing";
import type { InstallPackResult } from "./installPack";
import type { LoadPackNowResult } from "./loadPackNow";
import { shortenMiddle } from "../pathUtil";

export type PackStatusWord = "loaded" | "refused" | "not loaded" | "update at next launch" | "removed at next launch";

export interface PackSettingsRow {
  readonly id: string;
  /** "<name or id> <version> - <status>" */
  readonly label: string;
  readonly status: PackStatusWord;
  /** Refused, not loaded, or waiting on the next launch. */
  readonly warn: boolean;
  /** The rows under it: "Status: ...", "Version: ...", "Licence: ...", ... */
  readonly details: readonly string[];
  /** It has a state.json entry not marked for removal. */
  readonly canRemove: boolean;
  /** It is marked for removal. */
  readonly canKeep: boolean;
}

export interface DevelopmentRow {
  /** The folder as saved. */
  readonly folder: string;
  /** "<folder, shortened> - <status>" */
  readonly label: string;
  /** The pack id it loaded or was refused as. */
  readonly id?: string;
  readonly status: "loaded" | "refused" | "not loaded";
  readonly warn: boolean;
  readonly details: readonly string[];
}

export interface PackSettingsPage {
  readonly packs: readonly PackSettingsRow[];
  readonly development: readonly DevelopmentRow[];
  /** Why state.json did not read, when it did not. */
  readonly warning?: string;
}

export interface Notice {
  readonly title: string;
  readonly body: string;
}

/** How long a development folder's label may be before its middle is shortened. */
const FOLDER_LABEL_WIDTH = 36;

/** A folder spelled one way for matching (native stores each pack folder lexically normalised): `\` as `/` (read as
 *  a separator on every platform; a POSIX name holding one is rare), no repeated or trailing separator, no `.`
 *  segment, `..` stepping up and stopping at a root (`/`, a drive such as `C:`, a UNC `//server/share`). A leading
 *  UNC prefix (two separators) is kept, so `//srv/share/p` is not `/srv/share/p`. No case folding and no symlink
 *  resolution. */
export function folderKey(p: string): string {
  const s = p.replace(/\\/g, "/");
  const unc = s.startsWith("//");
  const parts = (unc ? s.replace(/^\/+/, "") : s).split("/");
  const out: string[] = [];
  // How many leading segments are the root: "" for POSIX, the drive, or the UNC server and share.
  const rootLen = unc ? 2 : 1;
  const isRoot = (): boolean =>
    out.length < rootLen || (out.length === rootLen && (unc || out[0] === "" || /^[A-Za-z]:$/.test(out[0])));
  parts.forEach((seg, i) => {
    if (seg === "." || (seg === "" && i > 0)) return;
    if (seg === "..") {
      if (isRoot() && out.length > 0) return;
      if (out.length > 0 && out[out.length - 1] !== "..") {
        out.pop();
        return;
      }
    }
    out.push(seg);
  });
  const joined = out.join("/");
  if (unc) return `//${joined}`;
  return joined || (out.length > 0 ? "/" : ".");
}

function statusWord(row: PackRow): PackStatusWord {
  // A development folder loads at the next launch whatever its installed copy is doing.
  if (row.origin === "development") return row.status;
  if (row.remove) return "removed at next launch";
  if (row.pending) return "update at next launch";
  return row.status;
}

function packRow(row: PackRow, saved: ReadonlySet<string>): PackSettingsRow {
  const status = statusWord(row);
  const title = [row.name ?? row.id, row.version].filter((s) => s !== undefined && s !== "").join(" ");
  const details: string[] = [`Status: ${row.status}`];
  if (row.version) details.push(`Version: ${row.version}`);
  if (row.license) details.push(`Licence: ${row.license}`);
  if (row.source) details.push(`Source: ${row.source}`);
  details.push(
    row.origin === "installed" ? "From: installed" : `From: development folder${row.dir ? ` ${row.dir}` : ""}`,
  );
  if (row.reason) details.push(`Reason: ${row.reason}`);
  if (row.installed) {
    const next = row.remove ? " (removed at next launch)" : row.pending ? ` (${row.pending} at next launch)` : "";
    details.push(`Installed: ${row.installed}, behind this development folder${next}`);
  }
  if (row.origin === "development" && row.dir !== undefined && !saved.has(folderKey(row.dir))) {
    details.push(
      "Not on the Development Packs list: the next launch loads it only from --pack or RETROPLUG_PACK_PATH",
    );
  }
  if (row.origin === "installed") {
    if (row.pending) details.push(`Next launch: ${row.pending}`);
    if (row.remove) details.push("Next launch: removed");
  }
  const hasEntry = row.origin === "installed" || row.installed !== undefined;
  return {
    id: row.id,
    label: `${title} - ${status}`,
    status,
    warn: status !== "loaded",
    details,
    canRemove: hasEntry && row.remove !== true,
    canKeep: row.remove === true,
  };
}

function developmentRow(folder: string, listing: PackListing): DevelopmentRow {
  const key = folderKey(folder);
  const row = listing.rows.find((r) => r.origin === "development" && r.dir !== undefined && folderKey(r.dir) === key);
  const refusal = row ? undefined : listing.folders?.find((f) => folderKey(f.dir) === key);
  const id = row?.id ?? refusal?.id;
  const status: DevelopmentRow["status"] = row
    ? row.status === "loaded" ? "loaded" : row.status === "refused" ? "refused" : "not loaded"
    : refusal ? "refused" : "not loaded";
  const reason = row
    ? row.reason
    : refusal ? refusal.reason : "added since this launch, or not matched to a loaded folder";
  return {
    folder,
    label: `${shortenMiddle(folder, FOLDER_LABEL_WIDTH)} - ${status}`,
    ...(id !== undefined ? { id } : {}),
    status,
    warn: status !== "loaded",
    details: [
      `Folder: ${folder}`, `Pack: ${id ?? "(unknown)"}`, `Status: ${status}`, ...(reason ? [`Reason: ${reason}`] : []),
    ],
  };
}

/** The page: every listing row, then every saved folder in the order saved. */
export function packSettingsPage(listing: PackListing, development: readonly string[]): PackSettingsPage {
  return {
    packs: listing.rows.map((r) => packRow(r, new Set(development.map(folderKey)))),
    development: development.map((folder) => developmentRow(folder, listing)),
    ...(listing.state !== undefined ? { warning: listing.state } : {}),
  };
}

/** The notice an install from a file raises (Settings > Packs, the Missing Packs notice). */
export function installNotice(r: InstallPackResult): Notice {
  if ("refused" in r) return { title: "Install Failed", body: r.refused };
  const head = `${r.id} ${r.version}`;
  if (r.takesEffect === "restart") {
    const loaded = r.loadedVersion ? ` (${r.loadedVersion} is loaded)` : "";
    return { title: "Pack Installed", body: `${head} takes effect at the next launch${loaded}.` };
  }
  if ("refused" in r.load) {
    return { title: "Pack Installed", body: `${head} is installed, and did not load: ${r.load.refused}` };
  }
  return { title: "Pack Installed", body: `${head} is installed and loaded.` };
}

/** The notice a development folder's live load raises (Settings > Packs > Development Packs > Add Folder...). */
export function developmentNotice(folder: string, r: LoadPackNowResult): Notice {
  if ("refused" in r) {
    return { title: "Pack Not Loaded", body: `${folder} stays on the list, and did not load: ${r.refused}` };
  }
  return { title: "Pack Loaded", body: `${r.loaded} is loaded from ${folder}.` };
}
