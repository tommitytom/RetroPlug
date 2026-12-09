// A session builds systems on the consoles a product links or loads as a pack (docs/downloadable-packs-cli-plan.md):
// Mesen's NES and SMS. Run by tools/run-cli-ts-tests.sh section 9 against the desktop CLI and, in its pack mode,
// against one that links neither, so a session child that loaded no pack fails here. RP_NES_ROM and RP_SMS_ROM name
// two images the leg writes: a loadable iNES ROM and a Sega ROM with the TMR SEGA header. No cart's ROM is booted, so
// no cart pack is needed; cart-roles.test.ts holds the cart half.
import { test, expect, bootSession } from "retroplug-cli";

declare const tjs: { env: Record<string, string | undefined> };

const s = bootSession();

type ConsoleView = { platform: string; core: string; kinds: string[] };

/** Boot `rom`, hand back its view, and remove the system once `check` has read it. */
function booted(rom: string | undefined, check: (v: ConsoleView) => void): void {
  const loaded = s.project.systems.loadRom(rom ?? "");
  if (loaded === null || !("system" in loaded)) throw new Error(`${rom} did not load: ${JSON.stringify(loaded)}`);
  try {
    const view = s.project.systems.view().find((v) => v.id === loaded.system);
    if (!view) throw new Error(`${rom}: no system ${loaded.system} in the view`);
    s.audio.renderAudio(200);
    check({ platform: view.platform, core: view.core, kinds: view.roles.map((r) => r.kind) });
  } finally {
    s.project.systems.removeSystem(loaded.system);
  }
}

test("a NES image boots on Mesen with the n8 MIDI role", () => {
  booted(tjs.env.RP_NES_ROM, (v) => {
    expect(v.platform).toBe("nes");
    expect(v.core).toBe("mesen");
    expect(v.kinds.includes("nes-n8-midi")).toBe(true);
  });
});

test("an SMS image boots on Mesen", () => {
  booted(tjs.env.RP_SMS_ROM, (v) => {
    expect(v.platform).toBe("sms");
    expect(v.core).toBe("mesen");
  });
});
