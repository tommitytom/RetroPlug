// A pack's ui half loads under the CLI: the plain UI contract modules it imports (@retroplug/ui/contribution) are
// served beside the shell's. The TS fixture pack's ui half (packages/native/test/packs/ts-fixture/ts/ui.ts) declares one
// start-menu row. Run by tools/run-cli-ts-tests.sh section 8 with `--pack build/packs/tsfix/1.0.0`.
import { test, expect } from "retroplug-cli";

test("a pack's ui half imports under the CLI and its menu builds", async () => {
  const ui = (await import("pack:tsfix/ui")).default as {
    menus: { placement: string; build: () => { id: string; label: string }[] }[];
  };
  expect(ui.menus[0].placement).toBe("start");
  expect(ui.menus[0].build()[0].label).toBe("TS Fixture Row");
});
