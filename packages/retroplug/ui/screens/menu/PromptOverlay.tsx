// The text or yes/no prompt drawn over the context menu. It only draws: the menu owns the typed value and the keys.

import { Text } from "lvgljs-ui";

import { Box } from "@retroplug/ui-react";
import type { PromptSpec } from "@retroplug/ui/menu";
import { ACCENT, type MenuMetrics } from "./menuMetrics";

/** The live prompt overlay: its spec, the typed value, and any error string (shown red). */
export interface PromptState {
  spec: PromptSpec;
  value: string;
  error: string;
}

export function PromptOverlay({ prompt, width, metrics }: { prompt: PromptState; width: number; metrics: MenuMetrics }) {
  const { r, titleRegionH } = metrics;
  const sp = prompt.spec;
  const promptW = Math.max(r(120), width - r(32));
  const promptX = Math.max(0, Math.floor((width - promptW) / 2));
  const promptY = titleRegionH + r(8);
  const fontSize = r(14);
  const rowH = r(22);
  const hint =
    sp.hint ??
    (sp.confirm ? "Enter to confirm  |  Esc to cancel" : "Enter to confirm  |  Esc to cancel  |  Backspace to erase");
  return (
    <Box
      style={{
        position: "absolute",
        left: promptX,
        top: promptY,
        width: promptW,
        "background-color": "#000000",
        "border-width": 1,
        "border-color": ACCENT,
        display: "flex",
        "flex-direction": "column",
        "row-spacing": r(4),
        "padding-left": r(8),
        "padding-right": r(8),
        "padding-top": r(6),
        "padding-bottom": r(6),
      }}
    >
      <Text style={{ "text-color": ACCENT, "font-size": fontSize, width: "100%", height: rowH }}>{sp.title}</Text>
      {!sp.confirm && (
        <Text
          style={{
            "text-color": "#ffffff",
            "background-color": "#333333",
            "background-opacity": 255,
            "font-size": fontSize,
            width: "100%",
            height: rowH,
            "padding-left": r(4),
            "padding-right": r(4),
            "padding-top": r(2),
            "padding-bottom": r(2),
          }}
        >
          {prompt.value + "_"}
        </Text>
      )}
      <Text style={{ "text-color": prompt.error ? "#ef5350" : "#888888", "font-size": fontSize, width: "100%", height: rowH }}>
        {prompt.error || hint}
      </Text>
    </Box>
  );
}
