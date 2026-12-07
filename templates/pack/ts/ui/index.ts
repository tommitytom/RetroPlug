// This pack's UI half: two rows on the System submenu, as declarative data. `enabled` is a toggle and `frequency` a
// range offered in steps (the nearest step shows for a value written elsewhere).
import { defineUi, type RoleRow } from "@retroplug/ui/contribution";

const FREQUENCIES = [1, 5, 15, 30, 60, 120, 250, 500, 1000, 2000];

export const RING_ROWS: readonly RoleRow[] = [
  {
    id: "sys-__ID__-enabled",
    label: "Ring Modulator",
    role: "__ID__",
    key: "enabled",
    toggle: true,
  },
  {
    id: "sys-__ID__-frequency",
    label: "Ring Frequency",
    role: "__ID__",
    key: "frequency",
    range: { steps: FREQUENCIES, labels: FREQUENCIES.map((hz) => `${hz} Hz`) },
  },
];

export default defineUi({ rows: RING_ROWS });
