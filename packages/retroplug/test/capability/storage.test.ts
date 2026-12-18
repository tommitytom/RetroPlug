// rp.system.storage/1 in the shell: the job pump decodes each op, and systems.storages lists a system's own storage
// and its driven cart's (docs/n8-sd-card-dma-design.md section 4.2), over the mock backend's card folders.
import "../_trackfix";
import { test, expect } from "@retroplug/testing";
import { MockBackend } from "../../testing/mockBackend";
import { ProjectStore } from "../../src/projectStore";
import { RecentStore } from "../../src/recentStore";
import { buildAppRegistry } from "../../src/appHost";
import { cartNodeId, systemNodeId } from "../../src/graph/buildGraph";
import { listStorages } from "../../src/storages";
import { toneRom } from "../systems/fixtures";
import { commitContributions } from "../../src/contributions/registry";
import { realCartsRegistry } from "../../src/contributions/consoleRegistries";
// The fixture console's real cart, which no shipped half registers: committed here, so a fixture system drives one and
// the document places cart-<id> beside it, which listStorages reads as the driven cart's card.
commitContributions([
  { registry: realCartsRegistry, pkg: "consolefix", items: [{ platform: "fixture", cartNode: "rp.consolefix.cart" }] },
] as never);

// A mock with one fixture system placed through the project store, so the graph places its node and its cart's.
function tone() {
  const be = new MockBackend("/cfg");
  const project = new ProjectStore(be, new RecentStore(be), buildAppRegistry());
  be.seed("/roms/g.rpfix", toneRom());
  const id = project.systems.addSystem("/roms/g.rpfix")!;
  return { be, project, id, node: systemNodeId(id), cart: cartNodeId(id) };
}

test("each storage op is decoded: info and list as JSON, read as bytes, the rest as void", async () => {
  const { be, id, node } = tone();
  be.storageRoots.set(id, "/card");
  be.seed("/card/clips/a.raw", new Uint8Array([1, 2, 3]));
  expect(await be.capability(node, "storage.info", {})).toEqual({ label: "SD Card", free: null, hostPath: "/card" });
  expect(await be.capability(node, "storage.list", { name: "clips" })).toEqual([
    { name: "a.raw", size: 3, isDir: false },
  ]);
  await be.capability(node, "storage.write", { name: "clips/b.raw", bytes: new Uint8Array([9]) });
  expect(Array.from(await be.capability(node, "storage.read", { name: "clips/b.raw" }))).toEqual([9]);
  await be.capability(node, "storage.delete", { name: "clips/b.raw" });
  expect((await be.capability(node, "storage.list", { name: "clips" })).map((e) => e.name)).toEqual(["a.raw"]);
});

async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e) {
    return (e as Error).message;
  }
  return "";
}

// Both halves of the mock keep folders and refuse as the engine's HostFolderStorage does.
for (const half of ["emulated", "cart"] as const) {
  test(`the ${half} card keeps folders and refuses with the engine's texts`, async () => {
    const { be, id, node, cart } = tone();
    be.storageRoots.set(id, "/card");
    const n = half === "emulated" ? node : cart;
    await be.capability(n, "storage.mkdir", { name: "a/b" });
    expect(await be.capability(n, "storage.list", { name: "" })).toEqual([{ name: "a", size: 0, isDir: true }]);
    expect(await be.capability(n, "storage.list", { name: "a" })).toEqual([{ name: "b", size: 0, isDir: true }]);
    expect(await be.capability(n, "storage.list", { name: "a/b" })).toEqual([]);
    expect(await refusal(be.capability(n, "storage.delete", { name: "a" }))).toBe("the folder a is not empty");
    await be.capability(n, "storage.delete", { name: "a/b" });
    expect(await be.capability(n, "storage.list", { name: "a" })).toEqual([]);
    expect(await refusal(be.capability(n, "storage.delete", { name: "a/b" }))).toBe("no file or folder a/b");
    expect(await refusal(be.capability(n, "storage.list", { name: "nope" }))).toBe("no folder nope");
    expect(await refusal(be.capability(n, "storage.read", { name: "../x" }))).toBe(
      "a storage path is relative to its root: no '.' or '..' part, no '\\', ':' or control character, " +
        "no segment ending in '.' or a space, no Windows device name: ../x",
    );
    expect(await refusal(be.capability(n, "storage.write", { name: "", bytes: new Uint8Array([1]) }))).toBe(
      "a write names a file",
    );
    // A write makes its parent folders, which stay when the file goes.
    await be.capability(n, "storage.write", { name: "w/x/f.raw", bytes: new Uint8Array([1]) });
    await be.capability(n, "storage.delete", { name: "w/x/f.raw" });
    expect(await be.capability(n, "storage.list", { name: "w" })).toEqual([{ name: "x", size: 0, isDir: true }]);
    expect(await refusal(be.capability(n, "storage.delete", { name: "" }))).toBe(
      "the storage's root cannot be deleted",
    );
    // The length limit counts UTF-8 bytes (600 two-byte characters are 1200), and a NUL is refused.
    const rule =
      "a storage path is relative to its root: no '.' or '..' part, no '\\', ':' or control character, " +
      "no segment ending in '.' or a space, no Windows device name: ";
    const wide = "é".repeat(600);
    expect(await refusal(be.capability(n, "storage.read", { name: wide }))).toBe(rule + wide);
    expect(await refusal(be.capability(n, "storage.read", { name: "a\0b" }))).toBe(`${rule}a\0b`);
    // What Windows treats specially is refused: a colon, a control character, a segment ending in a dot or a space,
    // and a device name alone or before a dot, in any case.
    for (const bad of ["a:b", "C:x", "a/b:s", "a\u0001b", "a\tb", "a.", "a/b.", "a /b", "a/b ", "...", "CON", "nul",
      "a/Prn.txt", "aux.x.y", "COM1", "com9.raw", "LPT5", "lpt1 .txt"]) {
      expect(await refusal(be.capability(n, "storage.mkdir", { name: bad })), JSON.stringify(bad)).toBe(rule + bad);
    }
    // And its look-alikes are taken.
    for (const ok of ["console.raw", "com10", "com0", "lpt", "a.b", ".hidden", "nu", "a b", "x/auxiliary", "con-1"]) {
      await be.capability(n, "storage.mkdir", { name: `ok/${ok}` });
    }
    expect((await be.capability(n, "storage.list", { name: "ok" })).map((e) => e.name).sort()).toEqual(
      ["a b", "a.b", ".hidden", "com0", "com10", "con-1", "console.raw", "lpt", "nu", "x"].sort(),
    );
    expect(be.log.includes("listDir")).toBe(false);
  });
}

test("a node with no storage root refuses, and a cart's card is refused while it is not connected", async () => {
  const { be, node, cart } = tone();
  let message = "";
  try {
    await be.capability(node, "storage.info", {});
  } catch (e) {
    message = (e as Error).message;
  }
  expect(message).toBe(`node ${node} presents no rp.system.storage/1`);
  be.cartConnected = false;
  message = "";
  try {
    await be.capability(cart, "storage.info", {});
  } catch (e) {
    message = (e as Error).message;
  }
  expect(message).toBe("not connected");
  be.cartConnected = true;
  await be.capability(cart, "storage.mkdir", { name: "d" });
  await be.capability(cart, "storage.write", { name: "d/x.raw", bytes: new Uint8Array([7, 8]) });
  expect(await be.capability(cart, "storage.list", { name: "d" })).toEqual([{ name: "x.raw", size: 2, isDir: false }]);
  expect(await be.capability(cart, "storage.list", { name: "" })).toEqual([{ name: "d", size: 0, isDir: true }]);
});

test("a held cart storage write reports progress, and the info still answers while it is held", async () => {
  const { be, cart } = tone();
  be.holdCartJobs = true;
  be.cartProgress = [{ progress: 1, total: 4 }, { progress: 3, total: 4 }];
  const seen: number[] = [];
  const write = be.capability(cart, "storage.write", { name: "d/x.raw", bytes: new Uint8Array([7, 8]) }, (p) => {
    seen.push(p.progress);
  });
  be.pumpJobs();
  expect(seen).toEqual([1, 3]);
  // Another job is busy, but the info is answered before the busy check, as the n8 pack does.
  expect(await refusal(be.capability(cart, "storage.list", { name: "" }))).toBe(
    "busy: the cart is running another job",
  );
  const info = be.capability(cart, "storage.info", {});
  be.pumpJobs();
  expect(await info).toEqual({ label: "N8 SD Card", free: null, hostPath: null });
  be.runCartJob();
  be.pumpJobs();
  await write;
  be.holdCartJobs = false;
  expect(await be.capability(cart, "storage.list", { name: "d" })).toEqual([{ name: "x.raw", size: 2, isDir: false }]);
});

test("storages lists the system's own card, and the driven cart's when it drives one", async () => {
  const { be, id, cart } = tone();
  be.storageRoots.set(id, "/card");
  const deps = {
    capability: be.capability.bind(be),
    drivenCart: () => ({ id, nodeId: cart }),
  };
  // No cart linked: the real card is not listed (its info refuses "not connected").
  be.cartConnected = false;
  expect((await listStorages(id, deps)).map((s) => s.nodeId)).toEqual([systemNodeId(id)]);
  be.cartConnected = true;
  const both = await listStorages(id, deps);
  expect(both.map((s) => [s.nodeId, s.label])).toEqual([[systemNodeId(id), "SD Card"], [cart, "N8 SD Card"]]);
  const alone = await listStorages(id, { ...deps, drivenCart: () => null });
  expect(alone.map((s) => s.nodeId)).toEqual([systemNodeId(id)]);
  // A cart that drives another system's is not this system's storage.
  const other = await listStorages(id, { ...deps, drivenCart: () => ({ id: id + 1, nodeId: cart }) });
  expect(other.map((s) => s.nodeId)).toEqual([systemNodeId(id)]);
  be.storageRoots.delete(id);
  expect((await listStorages(id, { ...deps, drivenCart: () => null })).length).toBe(0);
});
