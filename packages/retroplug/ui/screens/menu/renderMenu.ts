// The System > Render submenu.

import type { SystemView } from "../../../src/systemsStore";
import { RENDER_SAMPLE_RATES, RENDER_ON_EXISTS } from "../../../src/userConfig";
import type { SplitMode } from "../../../src/render";
import { resolveSavPath } from "../../../src/savPaths";
import { dirname, joinPath, sanitizeName } from "../../../src/pathUtil";
import { startSystemRender, renderBaseName, validSplits, formatDuration } from "../../host/render";
import type { MenuItem } from "@retroplug/ui/menu";
import { action, browseThen, cycler, separator, submenu } from "@retroplug/ui/menu";
import { hostOf, type MenuContext } from "./menuContext";
import { dirLabel } from "./menuHelpers";

const SPLIT_LABELS: Record<SplitMode, string> = { mix: "Mix", channels: "Channels", pins: "Pins" };

// The render folder to default to when neither a session override nor the Settings "Default Render Dir" is
// set: the folder the system's .sav lives in (a battery cart), else the ROM's own folder.
function renderDefaultDir(sys: SystemView): string {
  return sys.battery ? dirname(resolveSavPath(sys.romPath, sys.savSuffix, sys.savPath)) : dirname(sys.romPath);
}

// Build the System > Render submenu (a WAV background job on a COPY of the live SRAM/savestate — never the
// running core, like `retroplug-cli render`). NO dialog at render time: the output folder, filename,
// on-exists policy, and routing/rate/duration are explicit rows, and "Render" writes straight to
// <Output Dir>/<Filename>.wav (a prefix + _<channel> for splits). Only built for on-disk ROMs.
export function renderSubmenu(ctx: MenuContext, sys: SystemView): MenuItem {
  const userConfig = ctx.stores.userConfig;
  const r = ctx.userConfig.render;
  const splits = validSplits(sys);
  const split = splits.includes(r.split) ? r.split : "mix"; // clamp a stored pins/channels to this platform
  const rateIdx = Math.max(0, RENDER_SAMPLE_RATES.indexOf(r.sampleRate as never));
  const setMaxDur = (delta: number) => userConfig.setRenderMaxDurationSec(r.maxDurationSec + delta);
  // Effective output folder: a per-session override the user picked in this menu, else the Settings "Default
  // Render Dir", else the folder the .sav is in (a battery cart) or the ROM's folder. Filename: a session
  // override the user typed, else re-derived from the loaded song each time the menu opens.
  const effectiveDir = userConfig.renderDir(sys.id) ?? (r.outputDir || renderDefaultDir(sys));
  const curName = userConfig.renderFilename(sys.id) ?? sanitizeName(renderBaseName(ctx.stores.backend, sys));
  const onExistsIdx = Math.max(0, RENDER_ON_EXISTS.indexOf(r.onExists));

  const renderChildren: MenuItem[] = [
    // Output Dir: a native FOLDER picker (our DPF fork). The chosen folder persists to userConfig; the long
    // path is middle-elided to fit the row. keepOpen so the menu stays up to keep configuring after picking.
    {
      id: "sys-render-dir",
      label: dirLabel("Output Dir: ", effectiveDir),
      kind: "action",
      keepOpen: true,
      onSelect: () =>
        // A per-session override (setRenderDir) — deliberately NOT the persisted Settings default.
        browseThen(hostOf(ctx), { title: "Output Dir", patterns: [], directory: true, startDir: effectiveDir }, (p) =>
          userConfig.setRenderDir(sys.id, p),
        ),
    },
    // Filename: an editable text prompt seeded with the derived name; the typed value is remembered for this
    // session only (setRenderFilename), re-derived next time the menu opens.
    {
      id: "sys-render-filename",
      label: `Filename: ${curName}`,
      kind: "prompt",
      keepOpen: true,
      prompt: {
        title: "Render filename:",
        initial: curName,
        filter: isFilenameChar,
        onConfirm: (v: string) => {
          userConfig.setRenderFilename(sys.id, sanitizeName(v));
          return null;
        },
      },
    },
    cycler("sys-render-ifexists", "If Exists", ["Overwrite", "Rename"], onExistsIdx, (n) =>
      userConfig.setRenderOnExists(RENDER_ON_EXISTS[n]),
    ),
    separator("sys-render-sep-opts"),
    cycler("sys-render-split", "Split", splits.map((s) => SPLIT_LABELS[s]), splits.indexOf(split), (n) =>
      userConfig.setRenderSplit(splits[n]),
    ),
    cycler("sys-render-rate", "Sample Rate", RENDER_SAMPLE_RATES.map((hz) => `${hz} Hz`), rateIdx, (n) =>
      userConfig.setRenderSampleRate(RENDER_SAMPLE_RATES[n]),
    ),
    // Max Duration: Left/Right step ±1s, PageUp/PageDown jump ±30s (useMenuInput.ts routes onCoarseStep).
    {
      id: "sys-render-maxdur",
      label: `Max Duration: ${formatDuration(r.maxDurationSec)}`,
      kind: "cycler",
      keepOpen: true,
      onSelect: () => setMaxDur(1),
      onCycle: (dir) => setMaxDur(dir),
      onCoarseStep: (dir) => setMaxDur(dir * 30),
    },
    separator("sys-render-sep"),
    // Render: no dialog. Writes to <dir>/<name>.wav (the render lib trims .wav to a prefix for splits).
    action(
      "sys-render-go",
      "Render",
      () =>
        void startSystemRender(
          ctx.stores.backend,
          ctx.stores.renders,
          sys,
          { split, sampleRate: r.sampleRate, maxDurationMs: r.maxDurationSec * 1000, onExists: r.onExists },
          joinPath(effectiveDir, `${curName}.wav`),
        ),
    ),
  ];
  return submenu("sys-render", "Render", renderChildren);
}

// Per-keystroke filter for the render Filename prompt: block path separators / dodgy chars at entry (a
// space is allowed and folded to "_" by sanitizeName on confirm).
const isFilenameChar = (ch: string): boolean => /^[A-Za-z0-9 ._-]$/.test(ch);
