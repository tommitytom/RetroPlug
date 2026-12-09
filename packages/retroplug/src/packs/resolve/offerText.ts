// The UI's texts for a resolved set and its install (the CLI's are setText.ts). Pure; names, versions and ids come
// from data.
import type { DownloadSetResult } from "../index/downloadSet";
import { plain } from "../index/text";
import type { SetMember } from "./resolve";
import { installNotice, type Notice } from "../packSettings";

/** The notice a set's install raises: every member's notice body, then the refusal that stopped the set, then the
 *  asked pack when it was installed already. The title is `Install Failed` when nothing installed, `Install
 *  Incomplete` when something installed and a refusal then stopped the set, else `Pack Installed` for one and `Packs
 *  Installed` for more. Only the asked pack, installed already: `Pack Installed Already`. */
export function setInstallNotice(
  result: DownloadSetResult | { readonly refused: string },
  installedAsked?: { readonly id: string; readonly version: string },
): Notice {
  const installed = "installed" in result ? result.installed : [];
  const lines = installed.map((r) => installNotice(r).body);
  // A load refusal that stopped the set is the last member's notice body already: it reads once.
  if (result.refused !== undefined && result.refused !== lines[lines.length - 1]) lines.push(result.refused);
  if (installedAsked) {
    lines.push(`${installedAsked.id} ${installedAsked.version} is installed already; it loads at the next launch.`);
  }
  const title =
    installed.length === 0
      ? installedAsked && result.refused === undefined
        ? "Pack Installed Already"
        : "Install Failed"
      : result.refused !== undefined
        ? "Install Incomplete"
        : installed.length === 1
          ? "Pack Installed"
          : "Packs Installed";
  return { title, body: lines.join("\n") };
}

/** A member's rows in the offer: its name and version, then its licence and source, as the index states them. */
export function memberRows(m: SetMember): string[] {
  return [
    `${plain(m.name)} ${plain(m.version)}`,
    `License: ${plain(m.license)}`,
    `Source: ${plain(m.source)}`,
    ...(m.roms ?? []).map((r) => `ROM: ${plain(r.name)} (${plain(r.license)})`),
  ];
}

/** The lead over a choice of providers. */
export function choiceLead(platform: string): string {
  return `${plain(platform)} is provided by more than one pack:`;
}

/** The lead of the offer for a ROM no installed pack opens: with matches, with no index held or cached, or with an
 *  index that answers nothing. */
export function romOfferLead(fileName: string, state: "matches" | "noIndex" | "noMatch"): string[] {
  const lead = [`No installed pack opens ${plain(fileName)}.`];
  if (state === "noIndex") lead.push("No pack index is cached yet.");
  else if (state === "noMatch") lead.push("No pack in the index opens this file.");
  return lead;
}
