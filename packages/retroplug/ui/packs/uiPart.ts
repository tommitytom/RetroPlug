// A pack's ui part as the UI registry takes it: the one builder the UI's loader (./uiPacks.ts) and the CLI's menu host
// (../headless/menuHost.ts) share. It reaches no view and no React, so the menu host can carry it.
import { uiRegistry } from "../contributions/uiRegistries";
import { objectExport, type PartBuilder } from "../../src/packs/loadPacks";
import type { UiContribution } from "@retroplug/ui/contribution";

export const UI_PART: PartBuilder = (pkg, exported) => [
  { registry: uiRegistry, pkg, items: [objectExport("ui", exported) as unknown as UiContribution] },
];
