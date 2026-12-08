// The UI's texts for a resolved set and its install (the CLI's are setText.ts). Pure; names, versions and ids come
// from data.
import type { DownloadSetResult } from "../index/downloadSet";
import { installNotice, type Notice } from "../packSettings";

/** The notice a set's install raises: every member's notice body, then the refusal that stopped the set, then the
 *  asked pack when it was installed already. The title is `Install Failed` when nothing installed, `Pack Installed`
 *  for one and `Packs Installed` for more. */
export function setInstallNotice(
  result: DownloadSetResult | { readonly refused: string },
  installedAsked?: { readonly id: string; readonly version: string },
): Notice {
  const installed = "installed" in result ? result.installed : [];
  const lines = installed.map((r) => installNotice(r).body);
  if (result.refused !== undefined) lines.push(result.refused);
  if (installedAsked) {
    lines.push(`${installedAsked.id} ${installedAsked.version} is installed already; it loads at the next launch.`);
  }
  return { title: installed.length === 0 ? "Install Failed" : installed.length === 1 ? "Pack Installed" : "Packs Installed", body: lines.join("\n") };
}
