// The speed knobs' `auto` (docs/handheld-perf-design.md section 3). A console declares which of its setting fields are
// speed knobs (ConsoleDescriptor.speedKnobs); a project stores "auto" for one, and it is resolved HERE as a document is
// built, to a value the node takes: the knob's `perf` value on a host whose performance defaults are on (retroplug-sdl
// --perf-defaults, EngineGraph.setPerfDefaults), its `exact` value everywhere else. An offline render turns the
// defaults off for its own graph (render/render.ts), so it always renders the reference. A stored concrete value wins
// on every host. The node never sees "auto".
//
// An absent field (a project saved before the knob existed: a load keeps the stored core config as written) reads as
// "auto". Resolved exact it is written as nothing, since the core's own default is exact: a document built from a model
// that predates the knobs stays byte-identical. Once the defaults have ever been on (SpeedHost.everOn) it is written as
// the exact value instead: the node never applies a field missing from the document, so omitting it would leave a core
// that went fast running fast after the bit went off.
import type { SpeedKnob } from "@retroplug/core/consoles";

export const AUTO = "auto";

/** What a speed knob's resolution reads of the host and the system. */
export interface SpeedHost {
  /** The host's performance defaults: what `auto` means in this document. */
  readonly perfDefaults: boolean;
  /** The defaults have been on at some point in this graph: an absent field resolving exact is then written. */
  readonly everOn?: boolean;
  /** The system is in a link-cable group (a knob declaring exactWhenLinked runs exact there). */
  readonly linked: boolean;
}

/** What `auto` means for a knob on this host: its perf value under the performance defaults, else its exact one, and
 *  exact for a linked system when the knob says so. The menu shows it beside a row's Auto. */
export function autoValue(knob: SpeedKnob, host: Pick<SpeedHost, "perfDefaults" | "linked">): string {
  if (host.linked && knob.exactWhenLinked === true) return knob.exact;
  return host.perfDefaults ? knob.perf : knob.exact;
}

/** The value a speed knob's node setting carries, given what systemKnobs took for the field (undefined when the core
 *  config holds no value the node takes). Undefined means: write nothing, the core keeps its exact default. */
export function resolveSpeedKnob(knob: SpeedKnob, taken: unknown, host: SpeedHost): string | undefined {
  if (taken === undefined && !host.perfDefaults && host.everOn !== true) return undefined;
  if (host.linked && knob.exactWhenLinked === true) return knob.exact;
  if (taken === undefined || taken === AUTO) return autoValue(knob, host);
  return taken as string;
}
