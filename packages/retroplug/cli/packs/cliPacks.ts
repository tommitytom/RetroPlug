// The CLI dispatcher's packs: their cli parts, and the app, consoles, protocol and
// placer parts a tool's session reads.
import "../tools";
import { cliToolsRegistry } from "../contributions/toolRegistries";
import { APP_BUILDERS, loadPacks, type PartBuilder } from "../../src/packs/loadPacks";
import { nativePackHost, type PartKind } from "../../src/packs/packHost";
import type { CliTool } from "@retroplug/core/cliTool";

export const CLI_BUILDERS: Partial<Record<PartKind, PartBuilder>> = {
  ...APP_BUILDERS,
  cli: (pkg, exported) => {
    if (!Array.isArray(exported)) throw new Error("its cli part's default export is not a defineCliTools([...]) list");
    (exported as unknown[]).forEach((t, i) => {
      const tool = t as Partial<Record<keyof CliTool, unknown>> | null;
      const ok = typeof tool === "object" && tool !== null && typeof tool.name === "string" && tool.name !== "" &&
        typeof tool.summary === "string" && typeof tool.help === "string" && typeof tool.run === "function";
      if (!ok) throw new Error(`its cli part's tool ${i} is not a CliTool (name, summary, help, run)`);
    });
    return [{ registry: cliToolsRegistry, pkg, items: exported as CliTool[] }];
  },
};

export function loadCliPacks(): Promise<void> {
  return loadPacks(nativePackHost(), CLI_BUILDERS);
}
