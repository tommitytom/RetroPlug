// retroplug-modc: what tjsc writes for a module tjsc accepts, and what tjsc
// refuses (a module importing another module by a name the host registers at run time), and its two C forms. Run as
// child processes, as bundle-protocol.test.ts runs its Node toolchains; the binaries are `pnpm test`'s prebuilt targets.
import { test, expect } from "@retroplug/testing";
import { tjs, spawnCollect } from "@retroplug/testing/tjs";

const BIN = "../../build/bin";
const exe = (name: string) => `${name.includes("/") ? "" : `${BIN}/`}${name}${tjs.exePath.endsWith(".exe") ? ".exe" : ""}`;
const TJSC = exe("../../build/dpfjs/deps/lv_binding_js/deps/txiki/tjsc");
/** A scratch directory under the system's temp directory: never under the shell package, which the boundary check walks. */
const scratch = () => tjs.makeTempDir(`${tjs.tmpDir}/rp-modc-XXXXXX`);

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

test("a module tjsc accepts compiles to tjsc's bytes", async () => {
  const dir = await scratch();
  try {
    await tjs.writeFile(`${dir}/plain.js`, "export const answer = 6 * 7;\nexport function twice(x) { return x * 2; }\n");
    for (const strip of [[], ["-s"]]) {
      const compiled = [exe("retroplug-modc"), "compile", ...strip, "rp:plain", `${dir}/plain.js`, `${dir}/modc.bin`];
      expect((await spawnCollect(compiled)).status).toBe(0);
      // tjsc writes C; its `-o` with a .bin name is not a raw form, so the raw bytes are compared through the C array.
      const tjscArgs = [TJSC, "-m", ...strip, "-n", "rp:plain", "-p", "rp_", "-o", `${dir}/tjsc.c`, `${dir}/plain.js`];
      expect((await spawnCollect(tjscArgs)).status).toBe(0);
      const array = [exe("retroplug-modc"), "array", ...strip, "rp:plain", "rp_plain", `${dir}/plain.js`,
        `${dir}/modc.c`];
      expect((await spawnCollect(array)).status).toBe(0);
      // Only the array body: the leading comment carries a scratch path that can hold "0x..".
      const bytesOf = (c: string) => Uint8Array.from([...c.slice(c.indexOf("= {")).matchAll(/0x([0-9a-f]{2})/gi)].map((m) => parseInt(m[1], 16)));
      const tjscBytes = bytesOf(new TextDecoder().decode(await tjs.readFile(`${dir}/tjsc.c`)));
      const modcBytes = bytesOf(new TextDecoder().decode(await tjs.readFile(`${dir}/modc.c`)));
      expect(same(modcBytes, tjscBytes)).toBe(true);
      expect(same(await tjs.readFile(`${dir}/modc.bin`), tjscBytes)).toBe(true);
    }
  } finally {
    await tjs.remove(dir, { recursive: true });
  }
});

test("a module importing a registered name compiles, where tjsc refuses it", async () => {
  const dir = await scratch();
  try {
    await tjs.writeFile(`${dir}/host.js`, 'import { box } from "@retroplug/core/registry";\nbox.count++;\n');
    const refused = await spawnCollect([TJSC, "-m", "-n", "rp:host", "-o", `${dir}/tjsc.c`, `${dir}/host.js`]);
    expect(refused.status === 0).toBe(false);
    const compile = [exe("retroplug-modc"), "compile", "-s", "rp:host", `${dir}/host.js`, `${dir}/host.bin`];
    expect((await spawnCollect(compile)).status).toBe(0);
  } finally {
    await tjs.remove(dir, { recursive: true });
  }
});

test("a table lists its modules in the manifest's order, and a bad name is refused", async () => {
  const dir = await scratch();
  try {
    await tjs.writeFile(`${dir}/a.js`, "export const a = 1;\n");
    await tjs.writeFile(`${dir}/b.js`, 'import { a } from "fx:a";\nexport const b = a + 1;\n');
    await tjs.writeFile(`${dir}/ok.tsv`, `fx:a\t${dir}/a.js\nfx:b\t${dir}/b.js\n`);
    const table = [exe("retroplug-modc"), "table", "-s", "rp_fx", `${dir}/ok.tsv`, `${dir}/table.c`];
    expect((await spawnCollect(table)).status).toBe(0);
    const c = new TextDecoder().decode(await tjs.readFile(`${dir}/table.c`));
    expect(c.indexOf('{ "fx:a", rp_fx_0,') < c.indexOf('{ "fx:b", rp_fx_1,')).toBe(true);
    expect(c.includes("const uint32_t rp_fx_count = 2;")).toBe(true);
    for (const bad of ["./relative", "tjs:path", "has space"]) {
      await tjs.writeFile(`${dir}/bad.tsv`, `${bad}\t${dir}/a.js\n`);
      const r = await spawnCollect([exe("retroplug-modc"), "table", "rp_bad", `${dir}/bad.tsv`, `${dir}/bad.c`]);
      expect(r.status === 0).toBe(false);
      expect(r.err.includes("is not a module name a host can register")).toBe(true);
    }
  } finally {
    await tjs.remove(dir, { recursive: true });
  }
});
