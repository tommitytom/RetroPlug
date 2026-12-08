// fetch and tjs.serve on the UI test host, the host Settings fetches the pack index from (the same smoke as
// test-native/host-fetch.test.ts, which covers the CLI host). Every wait on real work goes through settle().
import { test, expect, ui, settle } from "ui-harness";

interface HostResponse {
  readonly status: number;
  text(): Promise<string>;
}
declare const fetch: (url: string) => Promise<HostResponse>;
declare const Response: new (body: string, init?: { status: number }) => unknown;
declare const tjs: {
  serve(o: { port: number; listenIp: string; fetch: (r: { url: string }) => unknown }): {
    readonly port: number;
    close(): Promise<void>;
  };
};

test("fetch reaches a local tjs.serve and reads its body", async () => {
  expect(ui.boot()).toBeTruthy();
  const server = tjs.serve({
    port: 0,
    listenIp: "127.0.0.1",
    fetch: (r) => new Response(`got ${r.url.slice(r.url.indexOf("/", 8))}`),
  });
  try {
    const res = await settle(fetch(`http://127.0.0.1:${server.port}/index.json`));
    expect(res.status).toBe(200);
    expect(await settle(res.text())).toBe("got /index.json");
  } finally {
    await settle(server.close());
  }
});

test("a 404 is an answer, not a throw", async () => {
  const server = tjs.serve({ port: 0, listenIp: "127.0.0.1", fetch: () => new Response("no", { status: 404 }) });
  try {
    expect((await settle(fetch(`http://127.0.0.1:${server.port}/x`))).status).toBe(404);
  } finally {
    await settle(server.close());
  }
});
