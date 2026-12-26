// A project saved with an audio insert's role, opened where the pack that declares the insert is not loaded: it opens
// with the system running and no insert node in the document, names the pack it needs, and writes the role back
// unchanged (docs/downloadable-packs-part3-design.md). The role rides a Game Boy system here because the fixture
// console itself is the missing pack, so nothing of it could run.
import { test, expect } from "@retroplug/testing";
import { bootSession } from "../../src/bootSession";

declare const __CONFIG_DIR__: string;

test("a project whose insert pack is absent opens without the insert", () => {
  const s = bootSession();
  const be = s.backend;
  const docs: { nodes: { id: string }[] }[] = [];
  const send = be.setGraph.bind(be);
  be.setGraph = (request) => {
    docs.push(JSON.parse(request.document));
    return send(request);
  };
  const ring = { kind: "consolefix-ring", config: { enabled: true, frequency: 200 } };
  const gb = {
    platform: "gb",
    core: "sameboy",
    embeddedRom: "mgb",
    roles: [{ kind: "sameboy", config: {} }, { kind: "mgb", config: {} }, ring],
    provenance: { roles: { "consolefix-ring": { id: "consolefix", name: "Console fixture", version: "1.0.0" } } },
  };
  const path = `${__CONFIG_DIR__}/insert-missing.rplg`;
  const doc = { schemaVersion: "4", settings: {}, systems: [gb] };
  expect(be.writeFile(path, new TextEncoder().encode(JSON.stringify(doc)))).toBe(true);

  const outcome = s.project.load(path);
  expect(outcome.kind).toBe("loaded");
  if (outcome.kind !== "loaded") return;
  expect(outcome.systems).toBe(1);
  expect(outcome.missingPacks?.map((p) => p.id)).toEqual(["consolefix"]);
  expect(docs.length > 0, "a document was published").toBe(true);
  const last = docs[docs.length - 1];
  expect(last.nodes.some((n) => n.id.includes("consolefix-ring")), "the document places no insert").toBe(false);
  expect(last.nodes.some((n) => n.id.startsWith("sys-")), "the system runs").toBe(true);
  const saved = `${__CONFIG_DIR__}/insert-missing-saved.rplg`;
  expect(s.project.save(saved)).toBeTruthy();
  const back = JSON.parse(new TextDecoder().decode(be.readFile(saved)!)) as {
    systems: { roles: { kind: string; config: unknown }[] }[];
  };
  expect(back.systems[0].roles.find((r) => r.kind === "consolefix-ring"), "the role is written back unchanged").toEqual(
    ring,
  );
  s.project.newProject();
});
