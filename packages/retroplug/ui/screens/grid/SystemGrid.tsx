// The emulator grid: one tile per slot (a placeholder's slot renders its card), laid out from the store's slot view.
//
// Reads useSystems() for the tiles and useProjectSettings()/useUserConfig() for layout + zoom, and
// mutates through useStores() (setFocus) with no action wrapper. Tiles are wrapped in a StableSlot (the
// insertChildBefore-append workaround); the slot whose id matches `menuSystemId` swaps its child from the
// EmulatorTile to the instance <Menu>, so sibling tiles keep rendering. The tile zoom is capped (fitZoom)
// to fit the whole grid in the current window — App resizes the window to the grid, but a tiling WM may
// clamp it, so the cap keeps everything visible either way. Empty projects and the add/duplicate actions
// are handled by the menu (App), not here.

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
import { SideCell, useGridCells, type Cell } from "../../views/SideViews";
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

  const rows: Cell[][] = [];
  for (let r = 0; r < shape.rows; r++) rows.push(cells.slice(r * shape.cols, (r + 1) * shape.cols));

  return (
    <Box style={{ width: display.width, height: display.height, "background-color": "#000000", display: "flex", "flex-direction": "column", "align-items": "center", "justify-content": "center" }}>
      {/* Intermediate containers are transparent so only the dark root + the tiles show. */}
      <Box style={{ width: shape.cols * tw, height: shape.rows * th, "background-opacity": 0, display: "flex", "flex-direction": "column" }}>
        {rows.map((row, ri) => (
          <Box key={`row-${ri}`} style={{ width: shape.cols * tw, height: th, "background-opacity": 0, display: "flex", "flex-direction": "row" }}>
            {row.map((cell, ci) => {
              if (cell.kind === "side") {
                // One slot per cell position: lv_binding_js only appends, so a panel opening or closing re-keys the
                // slots after it rather than inserting among them.
                return (
                  <StableSlot key={`cell-${ri}-${ci}`} testId={`cell-${ri}-${ci}`} width={tw} height={th}>
                    <SideCell
                      key={`side-${cell.view.id}-${cell.system.id}`}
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
                <StableSlot key={`cell-${ri}-${ci}`} testId={`tile-${index}`} width={tw} height={th}>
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
        ))}
      </Box>
    </Box>
  );
}
