// A pack's ui half as the UI registry takes it: the one builder the UI's loader (./uiPacks.ts) and the CLI's menu host
// (../headless/menuHost.ts) share. It reaches no view and no React, so the menu host can carry it.
import { uiRegistry } from "../contributions/uiRegistries";
import { objectExport, type HalfBuilder } from "../../src/packs/loadPacks";
import type { UiContribution } from "@retroplug/ui/contribution";

export const UI_HALF: HalfBuilder = (pkg, exported) => [
  { registry: uiRegistry, pkg, items: [objectExport("ui", exported) as unknown as UiContribution] },
];
