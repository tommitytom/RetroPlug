// fetch and tjs.serve on a TjsHostRuntime host: txiki aborted at the first fetch until it ran without a cookie jar
// (docs/downloadable-packs-part4a-plan.md Task 1). The pack index client depends on both.
import { test, expect } from "@retroplug/testing";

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
declare const __rp_keepAlive: () => void;

test("fetch reaches a local tjs.serve and reads its body", async () => {
  __rp_keepAlive(); // retroplug-host spins UV_RUN_NOWAIT turns with no sleep; a socket round trip can outlast them
  const server = tjs.serve({
    port: 0,
    listenIp: "127.0.0.1",
    fetch: (r) => new Response(`got ${r.url.slice(r.url.indexOf("/", 8))}`),
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.port}/index.json`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("got /index.json");
  } finally {
    await server.close();
  }
});

test("a 404 is an answer, not a throw", async () => {
  __rp_keepAlive();
  const server = tjs.serve({ port: 0, listenIp: "127.0.0.1", fetch: () => new Response("no", { status: 404 }) });
  try {
    expect((await fetch(`http://127.0.0.1:${server.port}/x`)).status).toBe(404);
  } finally {
    await server.close();
  }
});
