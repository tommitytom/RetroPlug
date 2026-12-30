#!/usr/bin/env node
// The TS package generator (docs/modular-graph-phase-f1-design.md section 3): from the product list and the packages'
// manifests, writes the nine gitignored modules the shell builds against.
//
//   packages/retroplug/src/generated/packages.ts     the app's registrations, in product order (the list's, then the
//                                                    shell): the roles buildAppRegistry applies, the ROM
//                                                    providers, the tracker integrations, the kit formats,
//                                                    the project sections and services, the contribution
//                                                    kinds' items, and a duplicate in list a key or a
//                                                    marker role identifies refused at load
//   packages/retroplug/src/generated/consoles.ts      seeds the live registries in
//                                                    src/contributions/consoleRegistries.ts (where the
//                                                    checks live) with the consoles the shell classifies
//                                                    a ROM with and places systems by, and the physical
//                                                    carts a project can drive, from each package's
//                                                    retroplug.consoles module. It imports only those
//                                                    modules and the registries, so a bundle of the
//                                                    planner carries the descriptors without an app
//                                                    module or zod
//   packages/retroplug/src/generated/protocol.ts     seeds the live protocol tables in
//                                                    src/contributions/protocolRegistries.ts (every protocol node, its
//                                                    wiring, and the role kinds placed as one) that buildGraph reads,
//                                                    and the data the contributing manifests declare for
//                                                    each contribution kind's items (kindRegistries.ts). It
//                                                    imports only the registries, so a bundle of
//                                                    buildGraph carries the tables without a single
//                                                    node's code, no role's schema and no item's code
//   packages/retroplug/src/generated/scriptNodes.ts  the script-node bundle's entry, registering each contribution
//                                                    kind's runtime halves (the manifests' entries) and then the node
//                                                    definitions, in span-label order
//   packages/retroplug/src/generated/placers.ts      seeds the live registry in
//                                                    src/contributions/placerRegistries.ts (where the
//                                                    checks live) with the graph placers buildGraph
//                                                    reads, one import per declaring package, in product
//                                                    order. Types and constants alone, so the planner's
//                                                    bundle carries no node module and no schema
//   packages/retroplug/src/generated/apiLevel.ts     RetroPlug's pack API level, RP_API_LEVEL as rp_pack.h defines it,
//                                                    for the TS parts' loader
//   packages/retroplug/ui/generated/menus.ts          the packages' UI contributions, in product order, and the checks
//                                                    their rows and builders are held to at load. Imported only by
//                                                    ui/, so no other bundle carries a menu contribution
//   packages/retroplug/ui/generated/views.ts          the packages' views, in product order, and the checks their ids,
//                                                    placements and bodies are held to at load. Apart from menus.ts so
//                                                    that a React view is reached only from the shell's view slots: the
//                                                    pure tier bundles the menu modules with no alias, and a component
//                                                    view could not resolve React there
//   packages/retroplug/cli/generated/tools.ts         the CLI's subcommands, in product order, seeded into
//                                                    cliToolsRegistry, whose check (cli/contributions/toolRegistries.ts)
//                                                    refuses a duplicate or a shell name at every commit
//
// It is four files: lib/packageManifests.mjs reads the list and the manifests and holds them to the rules below,
// lib/packageModules.mjs renders the modules, lib/packageTsconfigs.mjs the typecheck configs, and this one says where
// they land and writes them.
//
// The product list is one of the root package.json's retroplug.products lists, the same ones the root CMakeLists.txt
// reads into RP_PRODUCT_PACKAGES_<name>, so the two languages cannot register different products. `--product` names
// which list (the desktop list's by default); a list that is not the desktop list must be its subsequence in the same
// relative order, which the configure refuses too. THE LIST IS ALSO THE ORDER: CMake registers a package's native entries in it, and the app
// lists concatenate in it, so a package must be listed after every listed package it depends on. The generator refuses
// a list that breaks that (naming both packages) rather than sorting, because a sort here would put TS in one order and
// CMake in another.
//
// The shell is the one package name this script fixes rather than reads: packages/retroplug is the app itself, not a
// package a product lists (nothing calls retroplug_package(retroplug)), its own TS tree is where the generated modules
// live, and its manifest contributes the roles and protocol nodes no package owns yet. It closes the list, and no
// package may depend on it.
//
// A package's contributions are its manifest's retroplug.app (a module default-exporting definePackage's lists),
// retroplug.consoles (a module default-exporting the console descriptors its cores run and the physical carts one of
// them can drive), retroplug.protocol (its node definitions' module, the nodes' wiring and labels, and which role
// kind each is placed as), retroplug.ui (a module default-exporting defineUi's contribution: the system-settings rows,
// the menu builders, the tracker specs, the UI services and the app actions its package adds) and retroplug.views (a
// module default-exporting defineViews: the window and tile views it draws, apart from the menus because a component
// view reaches React, which the pure tier has no path to). A `ui` or `views` module must sit under the package's
// ts/ui/ tree, where rule 3 admits a React host module from. The consoles are apart from the app
// module because they are data the PLANNER reads, and the app module is where a role's schema and zod are
// (test/script/bundle-protocol.test.ts holds the planner to carrying neither). The app's lists are the product order's,
// and only a ROM provider's place in it is behaviour: the providers run in order, and the first to match a ROM fixes
// the feature roles' order. A role's kind, a kit format's id and a
// tracker integration's marker role are looked up, not sequenced (one package's roles interleave another's without
// consequence), so the generated module refuses a duplicate rather than let one silently replace another.
//
// A @retroplug dependency the list does not carry is refused only when it contributes (its manifest has an app, a
// consoles or a protocol member), which would silently lose it; one that contributes nothing (a native library a
// package links, a pure TS library with no retroplug member) is left out of the ordering.
//
// It writes only a file whose content changed, so a build that changes nothing touches nothing (CMake and the test
// runners can call it before every bundle without churning mtimes). Run it by hand with:
//
//   node packages/retroplug/scripts/lib/packages.mjs [--root <dir>] [--product <name>]
//        [--build-dir <dir>] [--products-dir <dir>]
//
// --root names a tree laid out as this one is (a package.json with the same retroplug members, packages/<name>/
// package.json), which is how the generator's tests drive it over fixtures. --build-dir is where a non-desktop
// product's tree lands (<build-dir>/products/<name>/, the layout CMake's bundle targets read); --products-dir names
// that products directory directly, which is how the typecheck keeps its tree out of build/ (a build directory is
// build.sh's sentinel for a configured tree). The desktop list writes into the shell's own tree and takes neither.
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readProduct, UNION } from "./packageManifests.mjs";
import { renderModules } from "./packageModules.mjs";
import { renderProductConfigs, renderShellConfigs } from "./packageTsconfigs.mjs";

export { UNION };

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../../../..");

/** RetroPlug's pack API level, read from the `#define` in the node SDK's rp_pack.h as cmake/packs.cmake reads it. The
 *  header is the repository's, beside this script, not the generator's root: a fixture tree carries no SDK, and the
 *  level is the binary's, whichever tree is generated. */
function apiLevel() {
  const header = fileURLToPath(new URL("../../../node-sdk/native/src/graph/rp_pack.h", import.meta.url));
  const found = /^#define RP_API_LEVEL (\d+)u?\s*$/m.exec(readFileSync(header, "utf8"));
  if (!found) throw new Error(`${header} has no "#define RP_API_LEVEL <n>u" line`);
  return Number(found[1]);
}

/** The generated modules' directory inside the shell: src/generated, so a package's module is imported by a path
 *  relative to it and the shell's own contributions read as `../app`. */
const GENERATED = "src/generated";

/** A directory's real path, or, while it does not exist yet, its nearest existing ancestor's real path with the rest
 *  rejoined: the generator writes trees that a later step creates, under parents that may be symlinks. */
function realDir(dir) {
  const abs = resolve(dir);
  let at = abs;
  while (!existsSync(at)) {
    const up = dirname(at);
    if (up === at) return abs;
    at = up;
  }
  return join(realpathSync(at), relative(at, abs));
}

// One file's content, written only when it differs from what is there: through a per-run temporary name (two
// generators can run at once: two build trees, or `pnpm test` beside `pnpm test:native`) and a rename.
function writeIfChanged(path, content, stamp) {
  let current = null;
  try {
    current = readFileSync(path, "utf8");
  } catch {
    // no file yet
  }
  if (current === content) return false;
  const temporary = `${path}.${process.pid}.${stamp}.tmp`;
  writeFileSync(temporary, content);
  try {
    renameSync(temporary, path);
  } catch (e) {
    // Windows refuses a rename onto a file another process holds open, which is the other generator of a parallel
    // run: when it has already written these bytes, this one's copy is spent; otherwise try the rename once more.
    let same = false;
    try {
      same = readFileSync(path, "utf8") === content;
    } catch {
      // the file is gone, so the rename is worth another try
    }
    if (same) rmSync(temporary, { force: true });
    else renameSync(temporary, path);
  }
  return true;
}

/** Generate the product's modules, into the shell's own tree for the desktop list and into
 *  `<buildDir>/products/<product>/` (or `<productsDir>/<product>/`) for any other product. Returns the ordered package
 *  names and, for each file, whether it was written (it is not, when its content is unchanged). */
export function generate({
  root = REPO,
  product = UNION,
  buildDir = join(root, "build"),
  productsDir = join(buildDir, "products"),
} = {}) {
  // Every relative import a product's generated module carries is computed from this directory, and a bundler resolves
  // it from the file's REAL path: through a symlink (macOS's /var is /private/var, so every os.tmpdir() tree is one)
  // the two differ in depth and the import lands one directory off.
  productsDir = realDir(productsDir);
  const model = readProduct({ root, product });
  const { shell } = model;
  // Where this product's generated modules land: the shell's tree for the desktop list (so the typecheck, the pure
  // tier, the shell's tests), and a parallel tree under the build directory for
  // any other product, laid out as a shell's is so the same relative specifiers hold. Every product's tree carries its
  // CLI tools: a CLI is built per product (packages/native/cmake/cli.cmake).
  const productTree = product === UNION ? shell.dir : join(productsDir, product, "packages", shell.name);
  const outDir = join(productTree, GENERATED);
  const uiOutDir = join(productTree, "ui/generated");
  const cliOutDir = join(productTree, "cli/generated");
  const files = [
    ...renderModules(model, { outDir, uiOutDir, cliOutDir }, apiLevel()),
    // The desktop list's typecheck paths are the shell program's: a product's tree typechecks through its own tsconfig.
    ...(product === UNION
      ? renderShellConfigs(model)
      : renderProductConfigs(model, { root, productDir: join(productsDir, product) })),
  ];
  mkdirSync(outDir, { recursive: true });
  mkdirSync(uiOutDir, { recursive: true });
  mkdirSync(cliOutDir, { recursive: true });
  const stamp = Math.random().toString(36).slice(2, 10);
  const written = files.map((file) => ({ path: file.path, changed: writeIfChanged(file.path, file.content, stamp) }));
  return { packages: model.packages.map(({ pkg }) => pkg.name), files: written };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // A flag it does not know, or one with no value, is refused: read past, it would generate the desktop list and say
  // nothing.
  const flags = { "--root": null, "--product": null, "--build-dir": null, "--products-dir": null };
  const usage = (why) => {
    console.error(`packages.mjs: ${why}\nusage: node packages.mjs [--root <dir>] [--product <name>] ` +
      "[--build-dir <dir>] [--products-dir <dir>]");
    process.exit(2);
  };
  for (let i = 2; i < process.argv.length; i += 2) {
    const name = process.argv[i];
    const value = process.argv[i + 1];
    if (!Object.hasOwn(flags, name)) usage(`unknown argument ${name}`);
    if (!value || value.startsWith("--")) usage(`${name} needs a value`);
    flags[name] = value;
  }
  const directory = (name, fallback) => (flags[name] === null ? fallback : resolve(flags[name]));
  try {
    // The root's build directory by default, as generate() itself defaults: a fixture run with --root and no
    // --build-dir must not write into the real repository's build/.
    const root = directory("--root", REPO);
    const buildDir = directory("--build-dir", join(root, "build"));
    generate({
      root,
      product: flags["--product"] ?? UNION,
      buildDir,
      productsDir: directory("--products-dir", join(buildDir, "products")),
    });
  } catch (e) {
    console.error(`packages.mjs: ${e.message}`);
    process.exit(1);
  }
}
