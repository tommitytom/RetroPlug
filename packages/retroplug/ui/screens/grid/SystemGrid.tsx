// The emulator grid: one slot per cell (a system's tile, a placeholder's card, or a side view's panel), laid out from
// the store's slot view and the side views open beside it (useGridCells).
//
// Reads useSystems() for the tiles and useProjectSettings()/useUserConfig() for layout + zoom, and
// mutates through useStores() (setFocus) with no action wrapper. Every cell is a StableSlot (the
// insertChildBefore-append workaround) keyed by what it SHOWS (`tile-${id}` for a system, `side-${view}-${id}` for a
// panel), all children of one non-flex container and each placed absolutely at its cell's grid position. So a panel
// opening or closing, or a cell changing row, only adds, removes or moves slots: every other tile and panel keeps its
// React identity, and so its native widget, its views' sessions and a panel's own state.
// lv_binding_js appends a slot a render adds in the middle of the list, which would put it last in a flex row;
// absolute placement makes the child order irrelevant, as nothing overlaps. The slot whose id matches `menuSystemId`
// swaps its child from the EmulatorTile to the instance <Menu>, so sibling tiles keep rendering. The tile zoom is
// capped (fitZoom) to fit the whole grid in the current window: App resizes the window to the grid, but a tiling WM
// may clamp it, so the cap keeps everything visible either way.
// Empty projects and the add/duplicate actions are handled by the menu (App), not here.

import { EAlignType } from "lvgljs-ui";
import { useContributionsVersion } from "../../stores/useContributions";
import { useStores, useSystems, useProjectSettings, useUserConfig } from "../../stores/useStores";
import { Box } from "@retroplug/ui-react";
import { useWindowSize } from "../../lvgl/useWindowSize";
import { StableSlot } from "../../lvgl/StableSlot";
import { EmulatorTile } from "./EmulatorTile";
import { PlaceholderTile } from "./PlaceholderTile";
import { tileViews } from "../../host/viewContributions";
import { Menu } from "../menu/Menu";
import type { MenuTree } from "@retroplug/ui/menu";
import type { UiHost } from "@retroplug/ui/contribution";
import { SideCell, useGridCells } from "../../views/SideViews";
import { SystemLayout, shapeFor, tileWidth, tileHeight, displayZoom } from "./layout";

export function SystemGrid({
  host,
  menuSystemId,
  menuTree,
  onMenuClose,
}: {
  /** The UI host a tile's views are handed (docs/modular-graph-phase-f4c-design.md section 5.2). */
  host: UiHost;
  menuSystemId?: number | null;
  menuTree?: MenuTree;
  onMenuClose?: () => void;
}) {
  const stores = useStores();
  useContributionsVersion(); // a commit re-renders the grid; the tile key below decides what remounts
  const systems = useSystems();
  const cells = useGridCells(systems);
  const settings = useProjectSettings();
  const userConfig = useUserConfig();
  const display = useWindowSize();

  if (systems.length === 0) return null; // App renders the start menu when empty

  const layout = settings.layout as SystemLayout;
  const zoom = displayZoom(cells.length, layout, settings.zoom, userConfig.defaultZoom, display);
  const shape = shapeFor(layout, cells.length);
  const tw = tileWidth(zoom);
  const th = tileHeight(zoom);
  const single = systems.length === 1;

  return (
    <Box style={{ width: display.width, height: display.height, "background-color": "#000000", display: "flex", "flex-direction": "column", "align-items": "center", "justify-content": "center" }}>
      {/* The container is transparent and not a flex: each slot is placed by its own align, so only the dark root
          and the cells show, and the order LVGL holds the slots in does not matter. */}
      <Box style={{ width: shape.cols * tw, height: shape.rows * th, "background-opacity": 0 }}>
        {cells.map((cell, i) => {
          const align = {
            type: EAlignType.ALIGN_TOP_LEFT,
            pos: [(i % shape.cols) * tw, Math.floor(i / shape.cols) * th] as [number, number],
          };
          if (cell.kind === "side") {
            return (
              <StableSlot
                key={`side-${cell.view.id}-${cell.system.id}`}
                testId={`cell-side-${cell.view.id}-${cell.index}`}
                width={tw}
                height={th}
                align={align}
              >
                <SideCell
                  testId={`side-${cell.view.id}-${cell.index}`}
                  view={cell.view}
                  host={host}
                  system={cell.system}
                  width={tw}
                  height={th}
                  onFocus={() => stores.project.systems.setFocus(cell.system.id)}
                />
              </StableSlot>
            );
          }
          const sys = cell.system;
          const index = cell.index;
          const showMenu = sys.id === menuSystemId && menuTree != null;
          return (
            <StableSlot key={`tile-${sys.id}`} testId={`tile-${index}`} width={tw} height={th} align={align}>
              {/* The tile is keyed on the tile views' count: a commit can add a tile view, whose slot must sit before
                  the border and the badge, and lv_binding_js only appends (spec/03's framework gotchas), so the tile
                  remounts with its slots in place. The registry only grows, and a commit to anything else (a role, a
                  console, a menu row) leaves the count, so the tiles stay mounted. */}
              {showMenu ? (
                <Menu key={`menu-${sys.id}`} width={tw} height={th} zoom={zoom} tree={menuTree!} onClose={onMenuClose ?? (() => {})} />
              ) : sys.placeholder ? (
                <PlaceholderTile
                  key={`placeholder-${sys.id}`}
                  view={sys}
                  focused={sys.focused}
                  single={single}
                  width={tw}
                  height={th}
                  testId={`placeholder-${index}`}
                  dimTestId={`dim-${index}`}
                  onFocus={() => stores.project.systems.setFocus(sys.id)}
                />
              ) : (
                <EmulatorTile
                  key={`tile-${sys.id}-${tileViews().length}`}
                  systemId={sys.id}
                  host={host}
                  focused={sys.focused}
                  single={single}
                  width={tw}
                  height={th}
                  dimTestId={`dim-${index}`}
                  onFocus={() => stores.project.systems.setFocus(sys.id)}
                />
              )}
            </StableSlot>
          );
        })}
      </Box>
    </Box>
  );
}
