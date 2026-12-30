// RoleRepair: which roles a system gets. The defaults its ROM calls for, what a load places for the roles a project
// stored (repaired, completed and ordered, with a line for each thing it changed or left out), and the roles a running
// system gains when a pack arrives. It holds no state: SystemsStore owns the systems and does every edit.

import { droppedKnobs } from "./graph/buildGraph";
import { protocolNodeOf, protocolPipeline, protocolWrites, type SystemInput } from "./graph/protocolNodes";
import { systemNodeTypeFor, type Core, type Platform } from "./platform";
import { platformEntry } from "./consoles";
import { derivedRoleConfigs, rolesForRom, type RoleHeaderReader } from "./rolesForRom";
import type { SystemEntry } from "./systemsList";
import { trackerMarkers } from "./trackerRegistry";
import type { RoleRegistry, RoleInstance } from "@retroplug/core/systemRoles";

/** The role schema's parse of a stored role config: its fields as this build reads them, each defaulted, clamped or
 *  rounded. A load holds the stored config against it to note a key no build reads (coreConfigNote); the stored
 *  config itself stays as written, so a load in a build that knows a newer label keeps it. A role this registry does
 *  not register has no schema to parse by, and comes back as it is. */
function parsedRoleConfig(registry: RoleRegistry | undefined, role: RoleInstance): Record<string, unknown> {
  const rt = registry?.roleType(role.kind);
  return rt ? (rt.schema.parse(role.config) as Record<string, unknown>) : role.config;
}

/** The collision key every tracker marker shares: a marker kind has no node and no system input of its own, so the one
 *  place two of them meet is this. Beside `occupied`, which appends it, so the union that array has and the value
 *  cannot drift. */
const TRACKER_MARKER = "tracker-marker";

/** What a role kind competes for in RoleRepair.suggestedFirst: the system inputs its node writes, and - for a cart's
 *  tracker marker - one place every marker kind shares. Two markers on one system are one ROM swapped for another's,
 *  and resolveTracker reads the first of them in role order, so they collide the way two nodes writing one input do:
 *  the marker today's ROM earns is moved ahead of the stale one, never deleted. */
function occupied(kind: string): readonly (SystemInput | typeof TRACKER_MARKER)[] {
  const writes: readonly (SystemInput | typeof TRACKER_MARKER)[] = protocolWrites(kind);
  return trackerMarkers().has(kind) ? [...writes, TRACKER_MARKER] : writes;
}

/** What the roles are decided from: the system's console, its core and where its ROM is (`embeddedRom` for a baked-in
 *  one). */
export interface RomIdentity {
  core: Core;
  platform: Platform;
  romPath: string;
  embeddedRom: string;
}

export class RoleRepair {
  constructor(
    private readonly registry: RoleRegistry | undefined,
    private readonly reader: RoleHeaderReader,
  ) {}

  // The default roles for a freshly-built system: the core's config role, any feature roles the registry's providers
  // suggest for this ROM's header, and the config fields those roles derive from the file (src/rolesForRom.ts does the
  // whole read, and a render asks through the same function). Empty when no registry is wired (back-compat).
  defaults(rom: RomIdentity): RoleInstance[] {
    const { core, platform, romPath, embeddedRom } = rom;
    if (!this.registry) return [];
    return rolesForRom(this.registry, this.reader, { core, platform, romPath, embeddedRom });
  }

  /** What a load places for the roles a system was stored with: `roles` in the order they are placed, `savedOrder`
   *  where that is not the file's, and the lines to log once its core has built. */
  repairLoaded(
    identity: RomIdentity,
    stored: RoleInstance[] | undefined,
  ): { roles: RoleInstance[]; savedOrder?: number[]; notes: string[] } {
    const { core, romPath, embeddedRom } = identity;
    // Stored roles win, each config that reaches a protocol node parsed first (parsedForTheirNodes), but a
    // role kind they PREDATE is added (see withMissingFeatureRoles), and of two that collide the one this ROM
    // calls for is placed (suggestedFirst); a config that omits them entirely re-attaches defaults. Known
    // before the build so a role's load-time hook can seed the spec (e.g. an empty LSDj sav) before
    // instantiation. What the load repairs or leaves out is noted here and logged once the core has built,
    // so a failed build says nothing about a system that was never added.
    const rom = romPath || `the embedded ${embeddedRom}`;
    const notes: string[] = [];
    const suggested = this.defaults(identity);
    const parsed = stored?.length ? this.parsedForTheirNodes(stored, core, suggested, rom, notes) : null;
    // The order a save writes is the file's (docs/downloadable-packs-m3-design.md section 3): suggestedFirst moves a
    // role ahead for the pipeline and the tracker lookup, and savedOrder puts each role back where the file had it (a
    // role the load appended goes after the stored ones, where it was appended).
    const ordered = parsed
      ? this.suggestedFirst(
          this.withMissingFeatureRoles(parsed, core, suggested, romPath, embeddedRom).map((role, at) => ({
            kind: role.kind,
            role,
            at,
          })),
          suggested,
        )
      : null;
    const roles = ordered ? ordered.map((o) => o.role) : suggested;
    const savedOrder = ordered?.some((o, k) => o.at !== k) ? ordered.map((o) => o.at) : undefined;
    // A loaded system's roles can hold two whose nodes write one input, or a kind twice (graph/protocolNodes.ts,
    // beside the protocol tables), and every publish leaves the later one out of its pipeline, quietly; this notes it
    // for the log, which is written once the core has built, where the roles enter.
    protocolPipeline(roles, (r) =>
      notes.push(
        r.input === null
          ? `[systems] ${rom}: its second ${r.kind} role is not placed`
          : `[systems] ${rom}: its ${r.kind} role is not placed: its node would write ${r.input}, ` +
              `which its ${r.by} role's already does`,
      ),
    );
    return { roles, savedOrder, notes };
  }

  /** The core-config role among `stored`, with its schema's parse of it, which coreConfigNote holds it against.
   *  `parsed` is made before the boot, so a throw here leaves nothing put. */
  parseCoreConfig(
    stored: RoleInstance[] | undefined,
    core: Core,
  ): { role: RoleInstance; parsed: Record<string, unknown> } | undefined {
    const role = stored?.find((r) => r.kind === core);
    return role ? { role, parsed: parsedRoleConfig(this.registry, role) } : undefined;
  }

  /** The line a load logs for a core config this build does not read as written, or undefined.
   *
   *  The stored core config stays as written, so the system node leaves out a value its node would refuse (or a
   *  param's value that is not a finite number), and a key no build reads; its own default applies to each. Say which:
   *  the stored config and the document then disagree. */
  coreConfigNote(rom: RomIdentity, c: { role: RoleInstance; parsed: Record<string, unknown> }): string | undefined {
    const { core, platform, romPath, embeddedRom } = rom;
    const { role, parsed } = c;
    const refused = droppedKnobs(systemNodeTypeFor(platform), role.config);
    const reported = new Set(refused.map(([field]) => field));
    // The settings a console's platform gives its node for that platform alone (a Game Gear's `gameGear`) are
    // written by buildGraph from the platform, not read from the stored config, so the document carries them whether
    // or not the stored config does (and the role schema knows no such key).
    const supplied = Object.keys(platformEntry(platform)?.nodeSettings ?? {});
    const changes = [
      ...refused.map(([field, value]) => `dropped ${field} ${JSON.stringify(value)}`),
      ...Object.entries(role.config)
        .filter(
          ([field]) =>
            !supplied.includes(field) && !reported.has(field) && !Object.prototype.hasOwnProperty.call(parsed, field),
        )
        .map(([field, value]) => `dropped ${field} ${JSON.stringify(value)}`),
    ];
    if (!changes.length) return undefined;
    return (
      `[systems] ${romPath || `the embedded ${embeddedRom}`}: its stored ${core} config holds a value this build ` +
      `does not read as written: ${changes.join(", ")}`
    );
  }

  /** The role kinds of `e` that have a registered type now, though its build found none. */
  lateKinds(e: SystemEntry): string[] {
    return (e.builtWithout ?? []).filter((kind) => this.registry?.roleType(kind));
  }

  /** `e`'s roles with the late kinds' stored configs parsed for their nodes, as adopt parses them: a kind that
   *  arrived after the build was sent to its node as written. */
  withLateParsed(e: SystemEntry, late: readonly string[]): RoleInstance[] {
    const rom = e.romPath || `the embedded ${e.embeddedRom}`;
    const notes: string[] = [];
    const suggested = this.defaults(e);
    const parsed = this.parsedForTheirNodes(e.roles, e.core, suggested, rom, notes);
    for (const note of notes) console.warn(note);
    return e.roles.map((r, k) => (late.includes(r.kind) ? parsed[k] : r));
  }

  /** `e`'s roles with the feature roles today's providers suggest for its ROM that it lacks and whose kind is
   *  registered, composed as adopt composes a load's (withMissingFeatureRoles appends them, suggestedFirst moves one
   *  ahead of a stale role it collides with), and the save order that keeps the file's: so a running system gains what
   *  a reload of the project would give it, and it is as safe for the reason withMissingFeatureRoles gives. A suggested
   *  kind with no registered type waits for the commit that registers it. Null when nothing is to be added. */
  arrived(e: SystemEntry): { roles: RoleInstance[]; added: string[]; savedOrder?: number[] } | null {
    const registry = this.registry;
    if (!registry) return null;
    const suggested = this.defaults(e);
    const have = new Set(e.roles.map((r) => r.kind));
    const added = suggested.filter((r) => r.kind !== e.core && !have.has(r.kind) && registry.roleType(r.kind));
    if (!added.length) return null;
    const ordered = this.suggestedFirst(
      [...e.roles, ...added].map((role, at) => ({ kind: role.kind, role, at })),
      suggested,
    );
    // Each role's place in the file: a role it had keeps its own, an added one goes after them, as a load appends it.
    const fileAt = ordered.map((o) => (o.at < e.roles.length ? (e.savedOrder?.[o.at] ?? o.at) : o.at));
    return {
      roles: ordered.map((o) => o.role),
      added: added.map((r) => r.kind),
      ...(fileAt.some((at, k) => at !== k) ? { savedOrder: fileAt } : {}),
    };
  }

  /** `stored` with each config that reaches a protocol node parsed by its role's schema, as an edit's and a fresh
   *  system's already are. A node's settings are strict, and the planner refuses the whole document for one node's, so
   *  a value the file holds that this build does not read (a newer build's added mode, which is additive and so no
   *  version bump; a v2 file's out-of-range mode index, which the v3 step leaves for this schema; a hand edit) would
   *  silence the project. A field the schema's helpers repair (@retroplug/core/configFields: an unknown enum defaults,
   *  an integer
   *  clamps) is repaired. A config the schema refuses outright becomes what this ROM's providers suggest for the role
   *  (`suggested`: a Game Gear smsggdj's sms-sync is "gg", where the schema's default is "sms"), or the schema's
   *  defaults when they suggest none. A config it accepts keeps the value of every field the schema reads and gains
   *  only the defaults its node would fill anyway, but loses a key the schema does not read (a zod object strips it,
   *  as the node's settings ignore it), so the next save no longer carries it. Each repair and dropped key is noted in
   *  `notes`, which adopt logs once the core has built.
   *
   *  Only the roles with a protocol node: the core's config role must stay as written (withMissingFeatureRoles says
   *  why), and a role with no node never reaches the graph. A kind this registry does not register has no schema to
   *  parse by here, and stays as it is. */
  private parsedForTheirNodes(
    stored: RoleInstance[],
    core: Core,
    suggested: readonly RoleInstance[],
    rom: string,
    notes: string[],
  ): RoleInstance[] {
    const registry = this.registry;
    if (!registry) return stored;
    const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
    return stored.map((r) => {
      const rt = r.kind !== core && protocolNodeOf(r.kind) !== undefined ? registry.roleType(r.kind) : undefined;
      if (!rt) return r;
      let config: Record<string, unknown>;
      try {
        config = rt.schema.parse(r.config);
      } catch {
        const suggestion = suggested.find((d) => d.kind === r.kind)?.config;
        config = suggestion ? { ...suggestion } : rt.schema.parse({});
        notes.push(
          `[systems] ${rom}: its stored ${r.kind} config ${JSON.stringify(r.config)} is not one this build reads; ` +
            `using ${suggestion ? "what this ROM calls for" : "the defaults"}, ${JSON.stringify(config)}`,
        );
        return { kind: r.kind, config };
      }
      const given = r.config;
      const changes = [
        ...Object.keys(config)
          .filter((k) => has(given, k) && JSON.stringify(given[k]) !== JSON.stringify(config[k]))
          .map((k) => `repaired ${k} ${JSON.stringify(given[k])} to ${JSON.stringify(config[k])}`),
        ...Object.keys(given).filter((k) => !has(config, k)).map((k) => `dropped ${k}`),
      ];
      const what = `[systems] ${rom}: its stored ${r.kind} config holds what this build does not read`;
      if (changes.length) notes.push(`${what}: ${changes.join(", ")}`);
      return { kind: r.kind, config };
    });
  }

  /** `roles` with each role this ROM's providers suggest (`suggested`, defaults) moved ahead of the earliest role
   *  they do not suggest that competes for the same place (occupied: a system input its node writes, or the one place
   *  every tracker marker shares), so of two that collide the one today's ROM calls for comes first: the pipeline
   *  places the protocol (graph/protocolNodes.ts: of two writers of one input, the first is placed) and resolveTracker
   *  reads the first placed marker.
   *  Met when the file at a ROM path changes builds: a project stored with mgb whose path now holds LSDj gains
   *  lsdj-sync as a missing feature role, and first-wins would keep running mGB's protocol on an LSDj cart, whose menu
   *  then shows sync controls that do nothing (and the reverse on an mGB cart). Every other role keeps its place, so
   *  with no collision, or none the ROM settles (no registry, or neither role suggested), the order is as stored and
   *  the first wins. The move is in memory only: adopt records each role's stored place (SystemEntry.savedOrder) and
   *  a save writes that order. */
  private suggestedFirst<T extends { readonly kind: string }>(
    roles: readonly T[],
    suggested: readonly RoleInstance[],
  ): T[] {
    const wanted = new Set(suggested.map((r) => r.kind));
    const out = roles.slice();
    for (let i = 0; i < out.length; ++i) {
      if (!wanted.has(out[i].kind)) continue;
      const writes = occupied(out[i].kind);
      const collides = (q: T) => occupied(q.kind).some((w) => writes.includes(w));
      const j = out.findIndex((q, k) => k < i && !wanted.has(q.kind) && collides(q));
      if (j >= 0) out.splice(j, 0, ...out.splice(i, 1));
    }
    return out;
  }

  /** `stored`, plus any FEATURE role today's providers suggest for this ROM whose kind is missing.
   *
   *  Without this a project can never acquire a role that shipped after it was saved: the stored list
   *  won wholesale, so providers only ran for a project storing none. That is not a hypothetical - an
   *  smsggdj `.rplg` written before `sms-sync` existed loaded, booted, armed, showed WAIT and ignored
   *  the DAW transport forever, with nothing in the UI or logs naming the cause. Every future feature
   *  role would have inherited the same trap, and `risa-sync` already had.
   *
   *  Safe because a stored list is NOT a curated selection. `setRoleConfig` only edits a role's config;
   *  there is no removeRole anywhere in the codebase, so a stored list is simply what the providers
   *  produced when the project was created. Adding what they suggest now cannot override a user's
   *  decision, because no such decision is expressible. **If a "remove role" affordance is ever added
   *  that stops being true** - this would resurrect a removed role - and it will need a tombstone in the
   *  project schema. There is nothing to tombstone today. (A role insert or removal must also keep
   *  SystemEntry.savedOrder aligned with `roles`.)
   *
   *  Three deliberate limits:
   *
   *  - **Feature roles only.** The core-config role (kind === core) is skipped: its config is the emulator's, which
   *    a system node reads as its settings (graph/buildGraph.ts systemKnobs), and synthesising one here would
   *    write schema defaults into a project that stores none, where the node's own defaults already apply.
   *  - **A stored role is never touched** here, so a configured sync mode or a kit override survives
   *    (adopt has parsed one with a protocol node by its schema first, which keeps the value of every field
   *    the schema reads).
   *  - **Appended, not merged in place.** SystemsStore.graphSystems keeps this array's order for the DSP
   *    pipeline, and `defaults` itself emits core-role-then-providers, so appending
   *    reproduces the order a freshly added system would have. (adopt then moves a suggested
   *    role ahead of a stale one it collides with: suggestedFirst.)
   *
   *  A stored kind this registry does not register is left alone rather than pruned (and unparsed, as
   *  there is no schema to parse it by): dropping it would silently discard state belonging to a build
   *  the user might go back to. What the graph places is the protocol-node table's, not the registry's
   *  (graph/protocolNodes.ts): a kind with no node, a retired one among them, places nothing, so it is
   *  inert; a kind with a node is placed whether this registry registers it or not.
   *
   *  No schema change and no version bump: nothing migrates the file, and the augmented list only
   *  reaches disk if the user saves - at which point the project self-heals. */
  private withMissingFeatureRoles(
    stored: RoleInstance[],
    core: Core,
    suggested: readonly RoleInstance[],
    romPath: string,
    embeddedRom: string,
  ): RoleInstance[] {
    if (!this.registry) return stored;
    const have = new Set(stored.map((r) => r.kind));
    // `kind !== core` IS the system-role test: the registry emits it only via systemRoleFor(core), so
    // this excludes exactly that one entry. Testing `category === "feature"` instead would look more
    // explicit and be subtly worse - a provider suggesting a kind whose RoleType is not registered
    // would be dropped here while a freshly added system still received it, so the two paths would
    // disagree for a partially-wired registry.
    const missing = suggested.filter((r) => r.kind !== core && !have.has(r.kind));
    return this.withDerivedRoleFacts(missing.length ? [...stored, ...missing] : stored, romPath, embeddedRom);
  }

  /** Re-derive the role-config fields that are FACTS ABOUT THE ROM FILE rather than user choices, so a loaded project
   *  reflects the ROM on disk today. The same reasoning as a system's `battery`, which is re-derived at every build
   *  instead of being serialized - the difference is only that these live inside a role config, so they cannot simply
   *  be left out of the file.
   *
   *  Which fields those are is each role's own (`deriveConfig`, core/systemRoles): today BlipToaster's `chip`, which
   *  expansion build the ROM is. It decides which CC set the DAW parameter map exposes, and deriving it repairs the two
   *  cases a stored value gets wrong: a project written before the field existed (which would read as the 2A03 core and
   *  silently show none of the expansion lanes), and a ROM swapped for a different build at the same path. It is
   *  deliberately NOT covered by "a stored role is never touched" above: that rule protects configuration, and this is
   *  not configuration. (A fresh build derives the same fields in the same construct, through `defaults`.) */
  private withDerivedRoleFacts(roles: RoleInstance[], romPath: string, embeddedRom: string): RoleInstance[] {
    if (!this.registry) return roles;
    return derivedRoleConfigs(this.registry, this.reader, roles, { romPath, embeddedRom });
  }
}
