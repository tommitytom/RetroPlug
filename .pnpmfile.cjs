// A workspace package (or a pack that lives in this tree, like the fixture packs) names the RetroPlug packages it uses
// in `retroplug.requires` (what its code and build use) and `retroplug.devRequires` (what its tests use), as arrays of
// "@retroplug/<name>". Outside this workspace nothing resolves a `workspace:*` dependency, so a pack repo declares them
// only there; inside it, pnpm must still LINK them (tsc and the test bundlers resolve through node_modules). This hook
// is that link: each name becomes a `workspace:*` dependency (devDependency for devRequires) as pnpm reads the
// manifest. It acts on RetroPlug's own packages (`@retroplug/*`) only, never on a third-party package, and a name the
// manifest already declares keeps its own spec.
//
// The lockfile records this file's checksum (`pnpmfileChecksum`), so a change here is a change to pnpm-lock.yaml.
function readPackage(pkg) {
  if (typeof pkg.name !== "string" || !pkg.name.startsWith("@retroplug/")) return pkg;
  const retroplug = pkg.retroplug;
  if (retroplug === null || typeof retroplug !== "object") return pkg;
  for (const [member, field] of [
    ["requires", "dependencies"],
    ["devRequires", "devDependencies"],
  ]) {
    const names = retroplug[member];
    if (!Array.isArray(names)) continue;
    for (const name of names) {
      if (typeof name !== "string" || !name.startsWith("@retroplug/")) continue;
      pkg[field] = pkg[field] ?? {};
      if (pkg.dependencies?.[name] === undefined && pkg.devDependencies?.[name] === undefined) {
        pkg[field][name] = "workspace:*";
      }
    }
  }
  return pkg;
}

module.exports = { hooks: { readPackage } };
