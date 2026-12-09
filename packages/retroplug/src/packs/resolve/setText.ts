// A resolved set as lines for the CLI and the UI.
import type { SetAnswer } from "./resolve";

const joinNames = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** One line per member, `<id> <version>  <license>  <source>`, the id and version padded as one column and the license
 *  as another; a refusal or a choice as one line (`cannot install: <reason>`; `<platform> is provided by <a> and <b>;
 *  install one of them first: retroplug-cli pack install <a>`). */
export function setLines(answer: SetAnswer): string[] {
  if ("refused" in answer) return [`cannot install: ${answer.refused}`];
  if ("choice" in answer) {
    const { platform, packs } = answer.choice;
    const head = `${platform} is provided by ${joinNames(packs)}; install one of them first`;
    return [`${head}: retroplug-cli pack install ${packs[0]}`];
  }
  const names = answer.members.map((m) => `${m.id} ${m.version}`);
  const nameW = Math.max(0, ...names.map((n) => n.length));
  const licW = Math.max(0, ...answer.members.map((m) => m.license.length));
  return answer.members.flatMap((m, i) => [
    `${names[i].padEnd(nameW)}  ${m.license.padEnd(licW)}  ${m.source}`,
    ...(m.roms ?? []).map((r) => `  ROM: ${r.name} (${r.license})`),
  ]);
}
