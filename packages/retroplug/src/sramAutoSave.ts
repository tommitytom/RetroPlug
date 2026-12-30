// The loose-`.sav` auto-save (mirror) policy. Flush a system's battery RAM to its sibling <rom>.sav the way most Game
// Boy emulators do: write when the SRAM changed since the last check, seeding (not
// rewriting) an identical sibling that was just loaded. Gated on the user's `sramAutoSave`
// preference: OnProjectSave writes at a save and when a cart closes, Continuous adds an idle mirror.
//
// This is pure decision logic over the live SRAM byte read: it reads SRAM via the
// existing backend.readSram(id) pump and resolves the target with resolveSavPath: no new
// native primitive. The pairing (path/suffix/override resolution) already lives in
// savPaths.ts; this is only the write policy.

import type { ControlPlaneBackend } from "./backend";
import type { SystemsStore } from "./systemsStore";
import type { UserConfigStore } from "./userConfigStore";
import { resolveSavPath } from "./savPaths";
import { trackerIntegrations } from "./trackerRegistry";

function fnvInto(h: number, bytes: Uint8Array): number {
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return h;
}

/** A stable FNV-1a (32-bit) hash of `bytes`. Used only for in-process dedup (never
 *  persisted), so it only has to
 *  hash live SRAM and on-disk `.sav` bytes with the same function. */
export function hashBytes(bytes: Uint8Array): number {
  return fnvInto(0x811c9dc5, bytes) >>> 0;
}

/** Change-detection signature for a system's SRAM: the first tracker integration that claims `bytes` names its own
 *  meaningful-change signature (LSDj's normalises its per-frame clock churn), else a whole-SRAM hash. The rule is the
 *  IMAGE's, not a role's - it never looked at a system, only at the bytes - so each integration is asked in product
 *  order, as the ROM sniffers are. Used only for the dirty/dedup decision; the bytes written to disk are always the
 *  live SRAM. */
export function sramSignature(bytes: Uint8Array): number {
  for (const t of trackerIntegrations()) {
    const sig = t.sramSignature?.(bytes);
    if (sig != null) return sig;
  }
  return hashBytes(bytes);
}

/** The per-system auto-save decision:
 *   - `lastHash === h`                          → unchanged, no write
 *   - `lastHash === null` and the on-disk file already hashes to `h` → seed, no write
 *   - otherwise                                 → write
 *  Always returns the current hash for the caller to adopt (after a successful write, or
 *  as the seed/unchanged value). */
export function decideAutoSave(
  savBytes: Uint8Array,
  lastHash: number | null,
  onDiskBytes: Uint8Array | null,
): { write: boolean; hash: number } {
  const hash = sramSignature(savBytes);
  if (lastHash !== null && lastHash === hash) return { write: false, hash };
  if (lastHash === null && onDiskBytes !== null && sramSignature(onDiskBytes) === hash) return { write: false, hash };
  return { write: true, hash };
}

/** The per-system fields the unsaved-SRAM check needs (SystemEntry / SystemView satisfy it). */
export interface SramTarget {
  id: number;
  romPath: string;
  savSuffix: number;
  savPath: string; // the paired-save override ("" = the suffix sibling)
  battery: boolean; // the cart has battery-backed save memory: a cart without one has no .sav to write
}

/** One system whose live battery is unsaved: which system, the `.sav` a save would write, and whether
 *  that file doesn't exist yet (vs existing but differing). The detail the unsaved-changes prompt lists. */
export interface DirtySram {
  id: number;
  savPath: string;
  isNew: boolean;
}

/** Every system whose LIVE battery differs MEANINGFULLY from its `.sav` on disk - the "unsaved SRAM"
 *  signal, with the target path + whether it's a new file. Uses sramSignature, which normalises LSDj's
 *  per-frame working-RAM churn (the ticking clock) away so a just-booted LSDj cart isn't reported dirty;
 *  non-LSDj batteries use a whole-SRAM hash. Embedded ROMs (no romPath) and empty batteries are never
 *  dirty; a missing `.sav` with a non-empty battery is.
 *
 *  A cart with NO battery is never dirty either, however much its save region reports: a core can publish
 *  a non-empty SaveRam for a cartridge that has none, and writing that produced a `.sav` next to a ROM
 *  that can't use one. Harmless-looking until a teardown flush makes it happen on every remove and reset. */
export function dirtySramTargets(backend: ControlPlaneBackend, systems: SramTarget[]): DirtySram[] {
  const out: DirtySram[] = [];
  for (const s of systems) {
    if (!s.romPath || !s.battery) continue;
    const savPath = resolveSavPath(s.romPath, s.savSuffix, s.savPath);
    if (!savPath) continue;
    const live = backend.readSram(s.id);
    if (!live || live.length === 0) continue;
    const disk = backend.readFile(savPath);
    if (!disk) out.push({ id: s.id, savPath, isNew: true }); // no .sav yet, but the battery has content
    else if (sramSignature(live) !== sramSignature(disk)) out.push({ id: s.id, savPath, isNew: false });
  }
  return out;
}

/** How many systems have a live battery that differs from its on-disk `.sav`. */
export function sramDirtyCount(backend: ControlPlaneBackend, systems: SramTarget[]): number {
  return dirtySramTargets(backend, systems).length;
}

/** Write every dirty system's live battery to its sibling `.sav` (UNGATED: an explicit "save on close",
 *  unlike the auto-save mirror, which only runs under Continuous). Returns the number written. */
export function flushDirtySram(backend: ControlPlaneBackend, systems: SramTarget[]): number {
  let n = 0;
  for (const t of dirtySramTargets(backend, systems)) {
    const live = backend.readSram(t.id);
    if (live && backend.writeFileAtomic(t.savPath, live)) n++;
  }
  return n;
}

/** Write ONE system's live battery to its own resolved `.sav` because its core is about to be destroyed
 *  (remove / replace / rebuild / project teardown). Returns whether anything was written.
 *
 *  Delegates the whole decision to dirtySramTargets, so an embedded ROM, a battery-less cart, an empty
 *  battery and a battery that already matches disk are all no-ops.
 *
 *  `named` is the file THIS OPERATION explicitly named: the sav being loaded, the savestate being
 *  booted, the file being created. When the system's own target IS that file, the flush is SKIPPED, and
 *  that skip is the point rather than an optimisation: the callers that write a sav and then cold-boot
 *  from it (tracker/liveSav.ts, a cart's song import, the Songs menu) leave the LIVE battery
 *  holding the PRE-edit bytes, so flushing it would overwrite the edit that was just saved with the
 *  state it replaced. That is the exact data loss this function exists to prevent, pointed backwards. */
export function flushBatteryForTeardown(
  backend: ControlPlaneBackend,
  sys: SramTarget,
  named?: string,
): boolean {
  if (named) {
    const own = resolveSavPath(sys.romPath, sys.savSuffix, sys.savPath);
    if (own && backend.canonicalize(own) === backend.canonicalize(named)) return false;
  }
  return flushDirtySram(backend, [sys]) === 1;
}

/** The backup a ROM swap leaves of the new ROM's own `.sav`: one per save, overwritten by the next swap that would
 *  lose one. Not the `.bak` of a battery edit (tracker/liveSav.ts), which the first edit after the swap would write
 *  the carried battery over. */
export function swapBackupPath(savPath: string): string {
  return savPath + ".swap.bak";
}

/** Copy the `.sav` that `sys`, about to boot from `carried`, will write that battery over. Nothing is copied when no
 *  save would be lost: no file, no battery, or the same content. Best-effort: a backup that cannot be written (a ROM
 *  on read-only media) is warned about and does not stop the swap. */
export function backupSavForSwap(backend: ControlPlaneBackend, sys: SramTarget, carried: Uint8Array | undefined): void {
  if (!sys.romPath || !sys.battery || !carried?.length) return;
  const savPath = resolveSavPath(sys.romPath, sys.savSuffix, sys.savPath);
  const disk = savPath ? backend.readFile(savPath) : null;
  if (!disk?.length || sramSignature(disk) === sramSignature(carried)) return;
  let written = false;
  try {
    written = backend.writeFile(swapBackupPath(savPath), disk);
  } catch {
    // written stays false
  }
  if (!written) console.warn(`[systems] ${savPath}: could not be backed up before the swapped-in battery replaces it`);
}

export class SramAutoSaver {
  // Persistent per-system hash of the last-written SRAM, used by pump() so the Continuous
  // idle-tick only writes on change. A non-persistent flush uses a fresh (null) hash instead.
  private hashes = new Map<number, number>();
  // Raw whole-battery hash of what each system looked like last tick: the cheap gate in front of the
  // semantic signature. sramSignature on an LSDj cart is a full encodeSong(decodeSong(...)) round-trip over
  // 32 KB, and the Continuous pump asks per system every couple of seconds; measured on a live cart the
  // battery does not move at all during playback, so this hash answers "nothing to do" nearly every time.
  // When the raw bytes DO move we fall through to the semantic signature, which still decides whether the
  // change is meaningful. Pump-only; a non-persistent flush always does the full comparison.
  private rawHashes = new Map<number, number>();
  // Round-robin position for pump(limit), so a bounded tick still services every system over time.
  private cursor = 0;

  constructor(
    private readonly backend: ControlPlaneBackend,
    private readonly systems: SystemsStore,
    private readonly userConfig: UserConfigStore,
  ) {}

  /** The Continuous idle-tick: writes each system's changed SRAM using its persistent
   *  hash (no write when unchanged). A no-op unless the preference is Continuous: under OnProjectSave
   *  the loose `.sav` is written by flushDirtySram at a save, and by flushBatteryForTeardown when a cart
   *  closes. The caller throttles the cadence. Returns the number of systems written this tick. */
  /** `limit` caps how many systems are examined this tick, round-robin across calls. Even the SKIP path
   *  costs a ~10 ms whole-battery hash on the plugin's JIT-less runtime, so a 4-cart project would spend
   *  ~40 ms in one frame - a visible stall - if every tick examined everything. The UI passes 1 to keep
   *  per-frame work bounded; each cart is then still mirrored within a few seconds.
   *  Callers wanting a full sweep (tests, an explicit flush) omit it. */
  pump(limit = Infinity): number {
    if (this.userConfig.sramAutoSave() !== "Continuous") return 0;
    this.pruneDeadHashes();
    const all = this.systems.systems();
    if (all.length === 0) return 0;
    const take = Math.min(all.length, limit);
    let written = 0;
    for (let n = 0; n < take; n++) {
      const sys = all[(this.cursor + n) % all.length];
      if (this.flushSystem(sys.id, sys.romPath, sys.savSuffix, sys.savPath, true)) written++;
    }
    this.cursor = (this.cursor + take) % all.length;
    return written;
  }

  // Resolve, read, decide, and (maybe) write one system's SRAM. `persistent` selects the
  // pump's cross-tick hash vs a fresh one. Returns whether it wrote.
  private flushSystem(id: number, romPath: string, savSuffix: number, savOverride: string, persistent: boolean): boolean {
    if (!romPath) return false; // embedded ROM: no sibling to mirror
    const savPath = resolveSavPath(romPath, savSuffix, savOverride);
    if (!savPath) return false;
    const savBytes = this.backend.readSram(id);
    if (!savBytes || savBytes.length === 0) return false;

    // Cheap gate (pump only): if not one byte of the battery moved since last tick, nothing can need
    // writing, and we skip the semantic signature's codec round-trip entirely. Only valid once this system
    // has been seen before - a first observation still has to consult the file on disk. Hashing 128 KB is
    // itself ~10 ms on the plugin's JIT-less runtime, so `raw` is computed AT MOST ONCE per call and reused
    // to reseed below rather than recomputed over the same unmutated buffer.
    let raw: number | null = null;
    if (persistent) {
      raw = hashBytes(savBytes);
      if (this.hashes.has(id) && this.rawHashes.get(id) === raw) return false;
    }

    const lastHash = persistent ? this.hashes.get(id) ?? null : null;
    // The on-disk file is only needed for the first-observation seed check.
    const onDisk = lastHash === null ? this.backend.readFile(savPath) : null;
    const decision = decideAutoSave(savBytes, lastHash, onDisk);

    if (decision.write && !this.backend.writeFileAtomic(savPath, savBytes)) return false; // retry next time
    if (persistent) {
      this.hashes.set(id, decision.hash);
      this.rawHashes.set(id, raw!); // seed/refresh the cheap gate for the next tick
    }
    return decision.write;
  }

  // Drop persistent hashes for systems that no longer exist (ids are monotonic, so this
  // only sheds removed/reloaded ones). A cold boot (reload / loadSram / a Songs-menu edit) allocates a NEW
  // id, so its state is shed here and the next tick re-seeds from the file on disk rather than writing a
  // stale snapshot back over it.
  private pruneDeadHashes(): void {
    const live = new Set(this.systems.systems().map((s) => s.id));
    for (const id of this.hashes.keys()) if (!live.has(id)) this.hashes.delete(id);
    for (const id of this.rawHashes.keys()) if (!live.has(id)) this.rawHashes.delete(id);
  }
}
