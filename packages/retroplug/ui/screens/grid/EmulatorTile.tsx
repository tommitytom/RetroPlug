// One emulator tile: the running Game Boy screen for a system, blitted into an LVGL Canvas.
//
// On every "frame" render tick it asks for the system's framebuffer if it changed (backend.getFrameIfChanged:
// synchronous, so no async drop-frame guard) and pushes a new one into the Canvas via setBuffer. Clicking the
// tile focuses its system (LVGL bubbles the child click up to the root View's onClick). An unfocused
// tile is dimmed by a translucent black overlay — the lvgl-js way, since opacity on a Canvas is dropped
// (only Image widgets route it) and opacity units are 0..1 floats (0.5 = LV_OPA_50).

import { useCallback, useRef } from "react";
import { EAlignType, Text } from "lvgljs-ui";

import { useStores } from "../../stores/useStores";
import {
  Box,
  PixelCanvas,
  tagTestId,
  useFrameSampled,
  useNativeEvent,
  type CanvasHandle,
} from "@retroplug/ui-react";
import type { UiHost } from "@retroplug/ui/contribution";
import { TileViews } from "../../views/TileViews";
import { pickActiveRenderJob, renderBadgeLabel, type RenderJobStatus } from "../../host/render";

export function EmulatorTile({
  systemId,
  host,
  focused,
  single,
  width,
  height,
  onFocus,
  dimTestId,
}: {
  systemId: number;
  /** The UI host: what a package's view is handed when it opens its session. */
  host: UiHost;
  focused: boolean;
  /** The only system in the project. A lone tile fills the window with no focus border and no dim — the
   *  focus cue only means something when there's another tile to distinguish it from. */
  single?: boolean;
  width: number;
  height: number;
  onFocus?: () => void;
  /** Test tag for the dim overlay — present only while the tile is unfocused (a live focus signal). */
  dimTestId?: string;
}) {
  const { backend, renders } = useStores();
  const canvasRef = useRef<CanvasHandle | null>(null);

  // The active background render badge for this system (or null): poll this system's jobs, auto-dismiss the
  // finished ones, and surface the active render (or a lingering error). Re-renders only when the LABEL
  // changes (so once a second while rendering). The list is the store graph's (src/renderJobs.ts), kept from the
  // job pump's progress.
  const sampleRenderJob = useCallback((): RenderJobStatus | null => {
    const jobs = renders.list();
    for (const j of jobs)
      if (j.systemId === systemId && (j.state === "done" || j.state === "cancelled"))
        renders.dismiss(j.id); // the render finished (file written): drop the job, vanish the badge
    return pickActiveRenderJob(jobs, systemId);
  }, [renders, systemId]);
  const renderJob = useFrameSampled(sampleRenderJob, renderJobKey);

  // The version of the frame the canvas holds. Most UI ticks the core has published nothing new (a tracker's screen
  // sits still between edits), and then getFrameIfChanged sends no pixels and the canvas is not touched: no copy, no
  // invalidate, no rescale of the whole tile. Only a remount gives the tile a blank canvas, and a remount also starts
  // with fresh refs (so it asks from version 0); the canvas check covers a canvas swapped within one mount. Either way
  // a canvas this tile has not drawn into gets the frame whatever the last canvas showed.
  const shownVersion = useRef(0);
  const shownCanvas = useRef<CanvasHandle | null>(null);
  useNativeEvent("frame", () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas !== shownCanvas.current) shownVersion.current = 0;
    const frame = backend.getFrameIfChanged(systemId, shownVersion.current);
    if (!frame || !frame.published || frame.unchanged) return;
    // .slice().buffer: the pixels may be a subarray view of the RPC wire buffer; copy to a fresh
    // ArrayBuffer of exactly the frame bytes (setBuffer wants a whole-buffer object).
    canvas.setBuffer(frame.pixels.slice().buffer, frame.width, frame.height);
    shownVersion.current = frame.version ?? 0;
    shownCanvas.current = canvas;
  });

  // The focus cue only distinguishes one tile from another, so a lone tile shows neither: no accent
  // border and no dim.
  const showBorder = focused && !single;
  const dim = !focused && !single;

  return (
    <Box onClick={onFocus} style={{ width, height, "background-color": "#000000" }}>
      <PixelCanvas canvasRef={canvasRef} width={width} height={height} />
      {dim && (
        <Box
          innerRef={dimTestId ? tagTestId(dimTestId) : undefined}
          align={{ type: EAlignType.ALIGN_CENTER, pos: [0, 0] }}
          style={{ width, height, "background-color": "#000000", "background-opacity": 0.5 }}
        />
      )}
      {/* The product's tile views, one StableSlot each (docs/modular-graph-phase-f4c-design.md section 5.2): a
          fixed place in the child list, so a view that appears late does not land over the border or badge. The two
          debug overlays are LSDj's and risa's, registered through their packages. */}
      <TileViews host={host} systemId={systemId} width={width} height={height} />
      {showBorder && (
        // Accent border on the focused tile — the visible focus cue (the dim is imperceptible on a
        // near-black GB screen). Drawn as a transparent full-tile overlay layered OVER the Canvas, not
        // a border-width on the container: an LVGL border insets the content box, which would shift the
        // framebuffer child in by 2px. As an overlay the 2px stroke lands on the tile's outer ring,
        // painted over the Canvas edge (a couple of rim pixels), so the picture never moves.
        <Box
          align={{ type: EAlignType.ALIGN_CENTER, pos: [0, 0] }}
          style={{ width, height, "background-opacity": 0, "border-width": 2, "border-color": "#4a86e8" }}
        />
      )}
      {renderJob && (
        // Background-render badge along the tile's bottom: how much audio has been rendered so far. Tap while
        // rendering to cancel; tap an error to dismiss. (The click also bubbles to focus the tile — harmless.)
        <Box
          onClick={() =>
            renderJob.state === "rendering" ? renders.cancel(renderJob.id) : renders.dismiss(renderJob.id)
          }
          align={{ type: EAlignType.ALIGN_BOTTOM_MID, pos: [0, 0] }}
          style={{
            width,
            height: renderBarH(height),
            "background-color": renderJob.state === "rendering" ? "#101010" : "#7f1d1d",
            "background-opacity": 0.75,
          }}
        >
          <Text style={{ "text-color": "#ffffff", "font-size": renderFont(height), width, height: renderBarH(height) }}>
            {renderBadgeLabel(renderJob)}
          </Text>
        </Box>
      )}
    </Box>
  );
}

/** The badge's dedupe signature: "" for no badge, so an idle tile never re-renders for it. */
function renderJobKey(job: RenderJobStatus | null): string {
  return job ? `${job.id}:${renderBadgeLabel(job)}` : "";
}

/** The render badge bar height / font, scaled to the tile (kept readable on a small tile). */
function renderBarH(height: number): number {
  return Math.max(10, Math.round(height * 0.16));
}
function renderFont(height: number): number {
  return Math.max(8, Math.round(renderBarH(height) * 0.62));
}
