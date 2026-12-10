// menuModel refuses a pack whose ui half did not load, naming it, since its rows would be missing from the menu. Run by
// tools/run-cli-ts-tests.sh section 9c against a copy of trackfix whose js/ui.js throws.
import { test, expect, bootSession, menuModel } from "retroplug-cli";

test("menuModel rejects naming a pack whose ui half did not load", async () => {
  const s = bootSession();
  let message = "(the model was built)";
  try {
    await menuModel(s);
  } catch (e) {
    message = e instanceof Error ? e.message : String(e);
  }
  expect(message.includes("menu rows are missing"), message).toBe(true);
  expect(message.includes("trackfix"), message).toBe(true);
});
