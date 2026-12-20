// A speed knob's Auto says what it runs as on this host (graph/speedKnobs.ts): the System menu shows `Auto (Fast)` under
// the performance defaults and `Auto (Exact)` everywhere else, from the knob's own choice labels, while the value a
// project stores stays `auto`. A row with no Auto choice, or one whose resolved value it has no choice for, is unchanged.
import { test, expect } from "@retroplug/testing";
import "../_trackfix";
import { roleRowItems, withAutoShown } from "../../ui/screens/menu/configRows";
import { speedAutoValues } from "../../src/graph/buildGraph";
import type { RoleType } from "@retroplug/core/systemRoles";
import type { RoleRow } from "@retroplug/ui/contribution";

const roleType = (kind: string): RoleType | undefined =>
  kind === "auto-role"
    ? ({ kind, schema: { parse: (v: Record<string, unknown>) => ({ video: "auto", ...v }) } } as unknown as RoleType)
    : undefined;

const VIDEO: RoleRow = {
  id: "row-video",
  label: "Video",
  role: "auto-role",
  key: "video",
  choices: [
    { value: "auto", label: "Auto" },
    { value: "exact", label: "Exact" },
    { value: "fast", label: "Fast" },
  ],
};

const labels = (row: RoleRow): string[] => (row.choices ?? []).map((c) => c.label);

test("an Auto choice is labelled with the choice it resolves to", () => {
  expect(labels(withAutoShown(VIDEO, "fast"))).toEqual(["Auto (Fast)", "Exact", "Fast"]);
  expect(labels(withAutoShown(VIDEO, "exact"))).toEqual(["Auto (Exact)", "Exact", "Fast"]);
});

test("a row is unchanged with nothing resolved, a value it has no choice for, or no Auto choice", () => {
  expect(withAutoShown(VIDEO, undefined)).toBe(VIDEO);
  expect(withAutoShown(VIDEO, "warp")).toBe(VIDEO);
  const noAuto: RoleRow = { ...VIDEO, choices: VIDEO.choices!.slice(1) };
  expect(withAutoShown(noAuto, "fast")).toBe(noAuto);
  const toggle: RoleRow = { id: "row-t", label: "T", role: "auto-role", key: "t", toggle: true };
  expect(withAutoShown(toggle, "fast")).toBe(toggle);
});

test("the System rows show the resolved Auto, and the stored value is still auto", () => {
  const sys = { platform: "gb", roles: [{ kind: "auto-role", config: {} }] };
  const applied: unknown[] = [];
  const means = (role: string, key: string): string | undefined =>
    role === "auto-role" && key === "video" ? "fast" : undefined;
  const [item] = roleRowItems([VIDEO], sys, roleType, (_r, _k, v) => applied.push(v), means);
  expect(item.label).toBe("Video: Auto (Fast)");
  const [plain] = roleRowItems([VIDEO], sys, roleType, () => {});
  expect(plain.label).toBe("Video: Auto");
});

test("speedAutoValues resolves each of a console's speed knobs for the host", () => {
  expect(speedAutoValues("rp.consolefix.tone", {}, false)).toEqual({ pace: "exact" });
  expect(speedAutoValues("rp.consolefix.tone", {}, true)).toEqual({ pace: "fast" });
  expect(speedAutoValues("rp.consolefix.tone", undefined, true)).toEqual({ pace: "fast" });
});
