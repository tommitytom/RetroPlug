import { test, expect } from "@retroplug/testing";
import { serveFiles, type ServedFile } from "./indexFixture";

test("serveFiles streams chunks without a Content-Length, and states one when given", async () => {
  const a = new Uint8Array([1, 2, 3]);
  const b = new Uint8Array([4, 5]);
  const srv = serveFiles(new Map<string, ServedFile>([
    ["/stream", { chunks: [a, b] }],
    ["/stated", { chunks: [a, b], length: 5 }],
    ["/gone", 204],
  ]));
  try {
    const s = await fetch(`${srv.base}/stream`);
    expect(s.headers.get("content-length")).toBe(null);
    expect(Array.from(new Uint8Array(await s.arrayBuffer()))).toEqual([1, 2, 3, 4, 5]);
    const t = await fetch(`${srv.base}/stated`);
    expect(t.headers.get("content-length")).toBe("5");
    expect(Array.from(new Uint8Array(await t.arrayBuffer()))).toEqual([1, 2, 3, 4, 5]);
    expect((await fetch(`${srv.base}/gone`)).status).toBe(204);
    expect(srv.hits.get("/stream")).toBe(1);
  } finally {
    await srv.close();
  }
});
