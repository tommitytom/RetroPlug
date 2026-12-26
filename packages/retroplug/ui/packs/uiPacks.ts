// The UI's packs: their ui and views parts, and their app, consoles, protocol
// and placer parts when no control plane loaded them first (the UI test harness). A commit re-renders the UI (M2a), so
// the load runs beside the first render rather than before it.
import "../contributions/menus";
import "../contributions/views";
import { viewsRegistry } from "../contributions/uiRegistries";
import { APP_BUILDERS, loadPacks, objectExport, type PartBuilder } from "../../src/packs/loadPacks";
import { nativePackHost, type PartKind } from "../../src/packs/packHost";
import type { ViewsContribution } from "@retroplug/ui/contribution";
import { UI_PART } from "./uiPart";

export const UI_BUILDERS: Partial<Record<PartKind, PartBuilder>> = {
  ...APP_BUILDERS,
  ui: UI_PART,
  views: (pkg, exported) => [
    { registry: viewsRegistry, pkg, items: (objectExport("views", exported) as unknown as ViewsContribution).views ?? [] },
  ],
};

export function loadUiPacks(): Promise<void> {
  return loadPacks(nativePackHost(), UI_BUILDERS);
}
