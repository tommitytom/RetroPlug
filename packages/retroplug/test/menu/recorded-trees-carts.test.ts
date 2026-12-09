// The carts' cases of the recorded menu matrix (menu/recorded-trees.test.ts holds the shell's, and its header says how
// a record is taken and re-taken): risa's, smsggdj's and BlipToaster's instance menus, risa's Songs over a battery of
// songs, a BlipToaster with a pinned setting, and a BlipToaster beside a plain NES. Each is replayed through
// recorded-cases.ts's recorder and held to ./recorded-matrix-carts.json, whose six records are the ones
// recorded-matrix.json held before 6ce5ff231 (taken from 8a74339b9's tree as the rest were), byte for byte. A cart
// file: it leaves with its carts, one case at a time.
//
// A re-record is taken one named case at a time, as the shell file's:
// `RP_MENU_MATRIX_UPDATE=<case>[,<case>...] pnpm test menu/recorded-trees-carts`.
import { commitCartUi } from "../_cartPacks";
import { test, expect } from "@retroplug/testing";
import recorded from "./recorded-matrix-carts.json";
import { add, collect, type RecordedCase, type RecordedMatrix } from "./recorded-cases";
import { nesRom } from "../systems/fixtures";
import { blipToasterRom, risaRom, smsggdjRom } from "../systems/cartFixtures";
import { normalizeSaveContainer } from "@retroplug/risa/risaSav";
import { savBytes as risaSav } from "@retroplug/risa/testFixtures";

commitCartUi();

declare const tjs: { env: Record<string, string | undefined>; writeFile(path: string, data: string): Promise<void> };

const CART_CASES: readonly RecordedCase[] = [
  { name: "risa", menu: "instance", build: (be, s) => void add(be, s, "/roms/r.nes", risaRom()) },
  { name: "smsggdj", menu: "instance", build: (be, s) => void add(be, s, "/roms/s.sms", smsggdjRom()) },
  {
    name: "bliptoaster",
    menu: "instance",
    build: (be, s) => void add(be, s, "/roms/b.nes", blipToasterRom()),
  },
  {
    name: "risa-songs",
    menu: "instance",
    build: (be, s) => {
      be.seed("/roms/rsongs.nes", risaRom());
      const id = s.project.systems.addSystem("/roms/rsongs.nes")!;
      be.setSram(id, normalizeSaveContainer(risaSav("multi_legacy")).save);
    },
  },
  {
    name: "bliptoaster-pinned",
    menu: "instance",
    build: (be, s) => {
      be.seed("/roms/bpin.nes", blipToasterRom());
      const id = s.project.systems.addSystem("/roms/bpin.nes")!;
      s.project.systems.setRoleConfig(id, "bliptoaster-assets", { settings: { theme: 2 } });
    },
  },
  {
    name: "nes-two-bliptoaster",
    menu: "instance",
    build: (be, s) => {
      add(be, s, "/roms/bt.nes", blipToasterRom());
      add(be, s, "/roms/other.nes", nesRom());
    },
  },
];

let recordedNow: RecordedMatrix | undefined;
function matrix(): RecordedMatrix {
  return (recordedNow ??= collect(CART_CASES));
}

const updateCases = (tjs.env.RP_MENU_MATRIX_UPDATE ?? "").split(",").map((s) => s.trim()).filter((s) => s !== "");

if (updateCases.length > 0) {
  test("re-record the cases the run names", async () => {
    const known = new Set(CART_CASES.map((c) => c.name));
    for (const name of updateCases)
      if (!known.has(name)) throw new Error(`no recorded cart case is called ${name}`);
    const fresh = matrix();
    const merged = { ...(recorded as unknown as Record<string, unknown>) };
    for (const name of updateCases) merged[name] = fresh[name];
    await tjs.writeFile("test/menu/recorded-matrix-carts.json", JSON.stringify(merged, null, 1) + "\n");
  });
}

test("the cart records are exactly the cart cases", () => {
  expect(Object.keys(recorded).sort()).toEqual(CART_CASES.map((c) => c.name).sort());
});

for (const c of CART_CASES) {
  test(`${c.name}: the menu tree is the recorded one`, () => {
    const want = (recorded as unknown as RecordedMatrix)[c.name];
    expect(matrix()[c.name].tree, `${c.name} tree`).toEqual(want.tree);
  });

  test(`${c.name}: every cycler reads and writes what was recorded`, () => {
    const want = (recorded as unknown as RecordedMatrix)[c.name];
    expect(matrix()[c.name].rows, `${c.name} rows`).toEqual(want.rows);
  });

  test(`${c.name}: every card dialog offers what was recorded`, () => {
    const want = (recorded as unknown as RecordedMatrix)[c.name];
    expect(matrix()[c.name].dialogs, `${c.name} dialogs`).toEqual(want.dialogs);
  });
}
