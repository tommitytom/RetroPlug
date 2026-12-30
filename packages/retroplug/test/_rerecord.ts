// Re-recording a golden of the mock tier from the current tree. A golden test names an environment variable and its
// cases; the variable set to `1` re-records every case, and to `<case>[,<case>...]` those alone. Never in CI, where a
// golden is only ever read: a run there that could rewrite what it checks would pass whatever it found.
import { test } from "@retroplug/testing";
import { tjs } from "@retroplug/testing/tjs";

/** Throws when `ci`, CI's own variable, is set. */
export function refuseInCi(variable: string, ci: string | undefined): void {
  if (ci && ci !== "false" && ci !== "0") throw new Error(`${variable} is refused in CI: re-record on a dev box`);
}

/** The cases of `known` that `value` (the variable's) asks for. Throws in CI, and for a name no case has. */
export function casesToRecord(
  variable: string,
  value: string,
  known: readonly string[],
  ci: string | undefined,
): readonly string[] {
  refuseInCi(variable, ci);
  if (value.trim() === "1") return known;
  const names = value.split(",").map((s) => s.trim()).filter((s) => s !== "");
  for (const name of names) if (!known.includes(name)) throw new Error(`${variable}: no recorded case is called ${name}`);
  return names;
}

/** Adds the test that re-records when `variable` is set. A golden is imported before it is written, so the run that
 *  re-records still fails for each case that moved, showing how; the plain rerun is the check. */
export function onRerecord(
  variable: string,
  known: readonly string[],
  write: (names: readonly string[]) => Promise<void>,
): void {
  const value = tjs.env[variable] ?? "";
  if (value.trim() === "") return;
  test(`re-record the cases ${variable} names`, () => write(casesToRecord(variable, value, known, tjs.env.CI)));
}

/** `recorded` with the cases `names` lists taken from `fresh`, each where it was. A new case goes last, and one that
 *  `fresh` no longer has is dropped. */
export function mergeRecord<T>(
  recorded: Readonly<Record<string, T>>,
  fresh: Readonly<Record<string, T>>,
  names: readonly string[],
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const name of Object.keys(recorded))
    if (name in fresh) out[name] = names.includes(name) ? fresh[name] : recorded[name];
  for (const name of names) out[name] = fresh[name];
  return out;
}
