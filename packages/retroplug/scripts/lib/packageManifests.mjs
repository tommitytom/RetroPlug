// The product's packages as the generator's renderers read them (lib/packages.mjs): the product list and the packages'
// manifests, read and held to every rule the generated modules rest on. A refusal names the package and the member.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve, sep } from "node:path";

// The profiler's span labels start at 16 (spec/08-profiling.md): 1 to 15 are the engine's own stages.
export const FIRST_LABEL = 16;
// The shell, the app itself (lib/packages.mjs' header).
export const SHELL = "retroplug";
// The list the shell's own tree is generated from (src/generated, ui/generated, cli/generated), and the reference every
// other list is a subsequence of: the union, so the typecheck and the pure tier see every package. It is the shipped
// desktop product's list; a product that carries less (`plugin`, `packs-host`) has a tree of its own under the build
// directory.
export const UNION = "desktop";

/** The generated typecheck paths a package's tsconfig extends, in the shell's directory. */
export const HOST_CONFIG = "tsconfig.host-modules.json";

/** A package's example session name: a plain file stem, because it becomes `build/cli/<name>.js` and an entry of the
 *  CMake list that builds the session bundles. */
const EXAMPLE_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** The shell's own example sessions, each bundled to `build/cli/<name>.js`: no package may take one of their names
 *  (the two names would overwrite each other's bundle, and CMake's own refusal does not name the clash). */
const SHELL_EXAMPLES = new Map([
  ["render-rom", "cli/sessions/render-rom.ts"],
  ["render-song", "cli/sessions/render-song.ts"],
  ["rom-test", "cli/sessions/rom-test.ts"],
]);

export function readJson(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    throw new Error(`${path} cannot be read (${e.code ?? e.message})`);
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${path} is not JSON (${e.message})`);
  }
}

export function isObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** The names a manifest declares as dependencies: its `dependencies` keys and its `retroplug.requires` entries (the
 *  names a pack repo gives its RetroPlug packages, which the root .pnpmfile.cjs makes `workspace:*` dependencies in
 *  this workspace). A `requires` that is not an array is read as empty: the boundary check refuses it by name. */
function declaredDependencies(manifestJson) {
  const names = isObject(manifestJson.dependencies) ? Object.keys(manifestJson.dependencies) : [];
  const requires = manifestJson.retroplug?.requires;
  return Array.isArray(requires) ? [...names, ...requires.filter((n) => typeof n === "string")] : names;
}

// The protocol node fields the generated tables carry (renderProtocol's key list): anything else in a manifest's node
// entry is a knob nothing reads, which JSON cannot type-check and esbuild only warns about.
const NODE_KEYS = ["type", "label", "midiIn", "writes", "launches", "serialOut", "midiOut", "capture", "out"];

/** `@retroplug/<name>` for a dependency spec, or null for a third-party one. */
function packageOf(spec) {
  const m = /^@retroplug\/(.+)$/.exec(spec);
  return m ? m[1] : null;
}

// A file a manifest names, from the package's directory, refused by name when it is missing so a typo fails the
// generation rather than the bundler.
function entryFile(pkg, member, path) {
  const file = resolve(pkg.dir, path);
  if (!existsSync(file)) {
    throw new Error(`${pkg.name}: retroplug.${member} names ${path}, which does not exist (${file})`);
  }
  return file;
}

/** A package's `ui` and `views` modules, which must sit under its own ts/ui/ tree: that directory is what rule 3's
 *  surface rule reads (a React host module is importable only from its files) and what the bundle check classifies a
 *  module as UI by, so a module outside it could import React with no declaration being checked for it. */
function uiMemberFile(pkg, member, path, why) {
  const file = entryFile(pkg, member, path);
  const rel = relative(join(pkg.dir, "ts", "ui"), file).split(/[\\/]/).join("/");
  if (rel === "" || rel.startsWith("..")) {
    throw new Error(`${pkg.name}: retroplug.${member} names ${path}, which is outside the package's ts/ui/ tree: ` +
      `${why}, and rule 3 admits a React host module only from there`);
  }
  return file;
}

function readPackage(root, name) {
  const dir = join(root, "packages", name);
  const manifest = join(dir, "package.json");
  if (!existsSync(manifest)) throw new Error(`the package ${name} has no ${manifest}`);
  const json = readJson(manifest);
  if (!isObject(json.retroplug)) throw new Error(`${manifest} has no retroplug field`);
  // The name a consumer imports is the directory's, here and in the boundary check (which reads packages/<name>): a
  // manifest that names another package would have one of the two say something neither the tree nor pnpm links.
  const expected = `@retroplug/${name}`;
  if (json.name !== expected) {
    throw new Error(`${manifest} names the package ${JSON.stringify(json.name)}, not ${expected}: a package's name is ` +
      "its directory's");
  }
  return { name, dir, manifest, manifestJson: json, retroplug: json.retroplug };
}

/** Whether a package contributes to the app: its manifest has an `app`, a `consoles`, a `protocol` or an `embed`
 *  member (the last is bytes rather than code, and a product that dropped the package would bake nothing in). */
function contributes(pkg) {
  return pkg.retroplug.app !== undefined || pkg.retroplug.consoles !== undefined ||
    pkg.retroplug.protocol !== undefined || pkg.retroplug.embed !== undefined ||
    pkg.retroplug.ui !== undefined || pkg.retroplug.views !== undefined ||
    pkg.retroplug.cli !== undefined;
}

/** Whether an unlisted dependency contributes to the app, judged tolerantly: a package with no manifest, or a manifest
 *  with no retroplug member (a pure TS library a package's tests use), contributes nothing, so it is no product's
 *  business and the generator has no reason to refuse it. */
function unlistedContributes(root, name) {
  const manifest = join(root, "packages", name, "package.json");
  if (!existsSync(manifest)) return false;
  const json = readJson(manifest);
  return isObject(json.retroplug) && contributes({ retroplug: json.retroplug });
}

/** The product's packages, in the list's order with the shell last. A listed package's declared @retroplug
 *  dependencies are read to hold two rules: a dependency the list does not carry is refused when it would contribute
 *  to the app (the product would lose it), and a dependency listed after the package that needs it is refused (the TS
 *  and CMake orders would disagree). Both messages name the pair. The shell's own declarations are the same rule for
 *  the UNION list, which is the union: a contributing package its list leaves out would be imported by name and
 *  generated by nobody. A product list that is not the desktop list may drop one deliberately (the plugin drops the
 *  Launchpad), so the shell's declarations are not checked against it. */
function order(root, names, product = UNION) {
  const packages = names.map((name) => readPackage(root, name));
  // The shell closes the list: it is not a package a product carries, and no package may depend on it.
  packages.push(readPackage(root, SHELL));
  const listed = new Set(names);

  for (const pkg of packages) {
    // The shell declares every package a product MAY carry, not the ones this list does: what it imports is what the
    // generated modules of THIS product name, and a package the list drops gets no module importing it. For the
    // desktop list, which is the union, its declarations are held to the list below.
    if (pkg.name === SHELL && product !== UNION) continue;
    const declared = declaredDependencies(pkg.manifestJson);
    const at = names.indexOf(pkg.name);
    for (const spec of declared) {
      const dep = packageOf(spec);
      if (dep === null || !listed.has(dep)) {
        if (dep === null) continue;
        // The shell is not a product's, and nothing may depend on it whatever it contributes: its own rule, so the
        // message names the rule rather than the list.
        if (dep === SHELL) {
          throw new Error(`${pkg.name} depends on the shell (@retroplug/${SHELL}); no package may`);
        }
        // Not the product's: only a package whose contribution the product would drop is refused.
        if (unlistedContributes(root, dep)) {
          throw new Error(
            `${pkg.name} depends on @retroplug/${dep}, which contributes to the app and the product does not list`,
          );
        }
        continue;
      }
      // The shell is not in the list (it closes it), so its own dependencies have no position to hold; every other
      // package must follow the dependency it names.
      if (at !== -1 && names.indexOf(dep) > at) {
        throw new Error(
          `the product lists ${pkg.name} before @retroplug/${dep}, which it depends on: a package must follow its ` +
            "dependencies",
        );
      }
    }
  }

  // A package that contributes an app module or protocol nodes is imported by the generated modules BY ITS PACKAGE NAME,
  // and pnpm links it into the shell's node_modules only when the shell's own manifest declares it: without the
  // declaration the bundle cannot resolve it, and the bundler's message names no manifest. The shell is last in
  // `packages`, so its own manifest is the list's own.
  const shell = packages[packages.length - 1];
  // The shell is not a pack: it declares by `dependencies` alone (as CMakeLists.txt reads it).
  const shellDeps = isObject(shell.manifestJson.dependencies) ? Object.keys(shell.manifestJson.dependencies) : [];
  for (const pkg of packages.slice(0, -1)) {
    if (contributes(pkg) && !shellDeps.includes(`@retroplug/${pkg.name}`)) {
      throw new Error(`${SHELL} does not declare @retroplug/${pkg.name} in its dependencies, which its generated ` +
        "modules import by name: a package that contributes to the app is the shell's dependency");
    }
  }

  return packages;
}

/** What one package contributes, from its manifest: its app module, its consoles module and its protocol nodes, each
 *  checked for what the generated modules need. */
function contributions(pkg) {
  const out = {
    app: null, consoles: null, protocol: null, placer: null, ui: null, views: null, cli: null, examples: [], host: [],
    nodes: [], roles: {}, embeds: [], kinds: {}, kindEntries: [],
  };
  const retroplug = pkg.retroplug;
  // The files this package bakes into a product's binary (`retroplug.embed`), which the app module declares as
  // `embeds` entries (id, label, platform) for the shell to load them by. The generator emits both sides and the
  // generated module pairs them: neither side alone can be loaded.
  if (retroplug.embed !== undefined) {
    if (!Array.isArray(retroplug.embed)) throw new Error(`${pkg.name}: retroplug.embed is not a list`);
    for (const entry of retroplug.embed) {
      if (!isObject(entry) || typeof entry.id !== "string" || entry.id === "") {
        throw new Error(`${pkg.name}: every retroplug.embed entry needs an "id", the resource's name on the wire`);
      }
      if (typeof entry.file !== "string" || entry.file === "") {
        throw new Error(`${pkg.name}: the embedded ROM ${entry.id} needs a "file", the bytes to bake in`);
      }
      if (out.embeds.some((baked) => baked.id === entry.id)) {
        throw new Error(`${pkg.name}: its retroplug.embed lists the id ${entry.id} twice`);
      }
      out.embeds.push({ id: entry.id });
    }
  }
  if (retroplug.app !== undefined) {
    if (typeof retroplug.app !== "string" || retroplug.app === "") {
      throw new Error(`${pkg.name}: retroplug.app must be a module path, not ${JSON.stringify(retroplug.app)}`);
    }
    out.app = entryFile(pkg, "app", retroplug.app);
  }
  if (retroplug.consoles !== undefined) {
    if (typeof retroplug.consoles !== "string" || retroplug.consoles === "") {
      throw new Error(
        `${pkg.name}: retroplug.consoles must be a module path, not ${JSON.stringify(retroplug.consoles)}`,
      );
    }
    out.consoles = entryFile(pkg, "consoles", retroplug.consoles);
  }
  if (retroplug.ui !== undefined) {
    if (typeof retroplug.ui !== "string" || retroplug.ui === "") {
      throw new Error(`${pkg.name}: retroplug.ui must be a module path, not ${JSON.stringify(retroplug.ui)}`);
    }
    out.ui = uiMemberFile(pkg, "ui", retroplug.ui, "the ui module is the package's UI code");
  }
  if (retroplug.views !== undefined) {
    if (typeof retroplug.views !== "string" || retroplug.views === "") {
      throw new Error(`${pkg.name}: retroplug.views must be a module path, not ${JSON.stringify(retroplug.views)}`);
    }
    out.views = uiMemberFile(pkg, "views", retroplug.views, "a views module is UI code");
  }
  if (retroplug.cli !== undefined) {
    if (typeof retroplug.cli !== "string" || retroplug.cli === "") {
      throw new Error(`${pkg.name}: retroplug.cli must be a module path, not ${JSON.stringify(retroplug.cli)}`);
    }
    out.cli = entryFile(pkg, "cli", retroplug.cli);
  }
  // A package's example sessions (`{ "name", "entry" }`): the CMake target bundles each to build/cli/<name>.js, and
  // the entry must live under the package's examples/ tree, beside the TS the shell's program includes.
  if (retroplug.examples !== undefined) {
    if (!Array.isArray(retroplug.examples)) throw new Error(`${pkg.name}: retroplug.examples is not a list`);
    const examplesDir = join(pkg.dir, "examples");
    for (const example of retroplug.examples) {
      if (!isObject(example) || typeof example.name !== "string" || example.name === "") {
        throw new Error(`${pkg.name}: every retroplug.examples entry needs a "name", the session it is run as`);
      }
      // The name IS the bundle's file stem (`build/cli/<name>.js`) and an entry of the CMake list that builds them, so
      // it may not leave that directory or split that list.
      if (!EXAMPLE_NAME.test(example.name)) {
        throw new Error(`${pkg.name}: the example session name ${example.name} is not a file stem: a name must match ` +
          `${EXAMPLE_NAME.source}, because it becomes build/cli/<name>.js and an entry of the CMake list`);
      }
      if (typeof example.entry !== "string" || example.entry === "") {
        throw new Error(`${pkg.name}: the example ${example.name} needs an "entry", its module`);
      }
      const file = resolve(pkg.dir, example.entry);
      if (!file.startsWith(examplesDir + sep)) {
        throw new Error(`${pkg.name}: the example ${example.name}'s entry ${example.entry} is outside its examples/ ` +
          "tree, where the shell's program includes it");
      }
      if (!existsSync(file)) {
        throw new Error(`${pkg.name}: the example ${example.name} names ${example.entry}, which does not exist (${file})`);
      }
      if (out.examples.some((other) => other.name === example.name)) {
        throw new Error(`${pkg.name}: its retroplug.examples lists the name ${example.name} twice`);
      }
      out.examples.push({ name: example.name, entry: file });
    }
  }
  // A host module the package's code imports by bare specifier (the CLI SDK for a `cli` file, React's modules for a
  // `ui` one): the shell's host-modules.json is the list, and the generated typecheck paths come from it.
  if (retroplug.host !== undefined) {
    if (!Array.isArray(retroplug.host)) throw new Error(`${pkg.name}: retroplug.host is not a list`);
    for (const module of retroplug.host) {
      if (typeof module !== "string" || module === "") {
        throw new Error(`${pkg.name}: every retroplug.host entry must be a module specifier`);
      }
      if (out.host.includes(module)) throw new Error(`${pkg.name}: its retroplug.host lists ${module} twice`);
      out.host.push(module);
    }
  }
  // The contribution kinds this package DECLARES for others to fill (docs/modular-graph-phase-f5a-design.md section
  // 6.5): a control-plane module default-exporting defineKind, the runtime registry the script bundle calls, and the
  // keys a contributing manifest may carry as data.
  if (retroplug.kinds !== undefined) {
    if (!isObject(retroplug.kinds)) throw new Error(`${pkg.name}: retroplug.kinds is not an object`);
    for (const [kind, spec] of Object.entries(retroplug.kinds)) {
      if (typeof kind !== "string" || !/^[A-Za-z][A-Za-z0-9]*$/.test(kind)) {
        throw new Error(`${pkg.name}: the contribution kind ${JSON.stringify(kind)} is not a name`);
      }
      if (!isObject(spec)) throw new Error(`${pkg.name}: the contribution kind ${kind} is not an object`);
      if (typeof spec.control !== "string" || spec.control === "") {
        throw new Error(`${pkg.name}: the contribution kind ${kind} needs a "control": the module that ` +
          "default-exports defineKind");
      }
      const runtime = spec.runtime;
      if (!isObject(runtime)) {
        throw new Error(`${pkg.name}: the contribution kind ${kind} needs a "runtime" ({ module, register, type })`);
      }
      for (const key of ["module", "register", "type"]) {
        if (typeof runtime[key] !== "string" || runtime[key] === "") {
          throw new Error(`${pkg.name}: the contribution kind ${kind}'s runtime needs a ${JSON.stringify(key)}`);
        }
      }
      const data = spec.data ?? [];
      if (!Array.isArray(data)) throw new Error(`${pkg.name}: the contribution kind ${kind}'s data is not a list`);
      for (const key of data) {
        if (typeof key !== "string" || key === "" || key === "id" || key === "module") {
          throw new Error(`${pkg.name}: the contribution kind ${kind}'s data has ${JSON.stringify(key)}, which is no ` +
            "key a contributing entry may carry (id and module are the entry's own)");
        }
        if (data.indexOf(key) !== data.lastIndexOf(key)) {
          throw new Error(`${pkg.name}: the contribution kind ${kind} lists the data key ${key} twice`);
        }
      }
      out.kinds[kind] = {
        kind,
        control: entryFile(pkg, `the ${kind} kind's control`, spec.control),
        runtime: {
          module: entryFile(pkg, `the ${kind} kind's runtime`, runtime.module),
          register: runtime.register,
          type: runtime.type,
        },
        data,
      };
    }
  }
  if (retroplug.protocol === undefined) return out;
  const protocol = retroplug.protocol;
  if (!isObject(protocol)) throw new Error(`${pkg.name}: retroplug.protocol is not an object`);
  // `module` is the file that default-exports the nodes, so a package that contributes none (an app bridge does) has
  // nothing to name: requiring one made it ship an empty list nobody reads, which is what a new pack would copy. A
  // module with no nodes to export is the other half of the same mistake, and is refused.
  const nodeList = protocol.nodes ?? [];
  if (!Array.isArray(nodeList)) throw new Error(`${pkg.name}: retroplug.protocol.nodes is not a list`);
  if (protocol.module === undefined) {
    if (nodeList.length) {
      throw new Error(`${pkg.name}: retroplug.protocol needs a "module", the file that default-exports its nodes`);
    }
  } else {
    if (typeof protocol.module !== "string" || protocol.module === "") {
      throw new Error(`${pkg.name}: retroplug.protocol's module must be a module path, not ` +
        JSON.stringify(protocol.module));
    }
    if (!nodeList.length) {
      throw new Error(`${pkg.name}: retroplug.protocol names the module ${JSON.stringify(protocol.module)} and ` +
        "declares no nodes, so the module would export nothing: drop the module");
    }
    out.protocol = entryFile(pkg, "protocol's module", protocol.module);
  }
  // The module that fills buildGraph's slots for this package's nodes (docs/modular-graph-phase-f5a-design.md section
  // 6.3): a module of its own and not `protocol.module`, because the planner's bundle imports the generated placers and
  // must carry no node code.
  if (protocol.placer !== undefined) {
    if (typeof protocol.placer !== "string" || protocol.placer === "") {
      throw new Error(`${pkg.name}: retroplug.protocol's placer must be a module path, not ` +
        JSON.stringify(protocol.placer));
    }
    out.placer = entryFile(pkg, "protocol's placer", protocol.placer);
  }
  // The entries this package CONTRIBUTES to the kinds other packages declare (`protocol.kinds.<kind>`): each item's id,
  // the module holding its runtime half, and the data its declaring package reads. The entries' data keys are checked
  // against the declaring manifests' declarations after every package is parsed, since the declaring package may sit
  // before or after this one in the product order.
  const kinds = protocol.kinds ?? {};
  if (!isObject(kinds)) throw new Error(`${pkg.name}: retroplug.protocol.kinds is not an object`);
  for (const [kind, entries] of Object.entries(kinds)) {
    if (!Array.isArray(entries)) throw new Error(`${pkg.name}: retroplug.protocol.kinds.${kind} is not a list`);
    for (const entry of entries) {
      if (!isObject(entry) || typeof entry.id !== "string" || entry.id === "") {
        throw new Error(`${pkg.name}: every retroplug.protocol.kinds.${kind} entry needs an "id", the item's ` +
          "stable id");
      }
      if (typeof entry.module !== "string" || entry.module === "") {
        throw new Error(`${pkg.name}: the ${kind} item ${entry.id} needs a "module", the file that ` +
          "default-exports its runtime half");
      }
      out.kindEntries.push({
        kind,
        id: entry.id,
        pkg: pkg.name,
        file: entryFile(pkg, `protocol's ${kind} item`, entry.module),
        raw: entry,
        data: {},
      });
    }
  }
  for (const node of nodeList) {
    if (!isObject(node) || typeof node.type !== "string" || node.type === "") {
      throw new Error(`${pkg.name}: every retroplug.protocol.nodes entry needs a "type", the node's id`);
    }
    // A package's node types carry its id, as a pack's do (docs/downloadable-packs-part6-design.md section 1). The one
    // exception is core's MIDI routing node, whose family the midi package names (spec/07, "One owner for the rp.midi
    // family"). Native types are named in C++, where this generator does not read them.
    const own = `rp.${pkg.name}.`;
    const excepted = pkg.name === "core" && node.type === "rp.midi.route";
    if (!excepted && (!node.type.startsWith(own) || node.type.length === own.length)) {
      throw new Error(
        `${pkg.name}: the node ${node.type} does not begin ${own} (a package's node types carry its id; ` +
          "core's rp.midi.route is the one exception)",
      );
    }
    if (!Number.isInteger(node.label)) {
      throw new Error(`${pkg.name}: the node ${node.type} needs a "label", a whole number (its span label)`);
    }
    if (node.capture !== undefined) {
      // The serial-out capture each of the node's modes asks its system's core for: data, so the planner reads it
      // with no cart in its bundle. An unknown capture would be a mode nothing acts on.
      if (!isObject(node.capture)) {
        throw new Error(`${pkg.name}: the node ${node.type}'s capture is not an object of mode: capture`);
      }
      for (const [mode, capture] of Object.entries(node.capture)) {
        if (!["off", "listen", "drive"].includes(capture)) {
          throw new Error(
            `${pkg.name}: the node ${node.type}'s capture for ${JSON.stringify(mode)} is ` +
              `${JSON.stringify(capture)}, not "off", "listen" or "drive"`,
          );
        }
      }
    }
    for (const key of Object.keys(node)) {
      if (!NODE_KEYS.includes(key)) {
        throw new Error(
          `${pkg.name}: the node ${node.type} has ${JSON.stringify(key)}, which no protocol node reads ` +
            `(a node's keys are ${NODE_KEYS.join(", ")})`,
        );
      }
    }
    if (node.writes !== undefined && !Array.isArray(node.writes)) {
      throw new Error(`${pkg.name}: the node ${node.type}'s writes is not a list`);
    }
    // Wired or not is one decision: renderProtocol seeds a node as wired on either field, so a node with
    // one and not the other would be placed with a hole (a MIDI route into no input, or an input nothing routes to)
    // that only tsc's `satisfies` would see, and esbuild builds through that.
    const midiIn = Object.hasOwn(node, "midiIn");
    const writes = Object.hasOwn(node, "writes");
    if (midiIn !== writes) {
      throw new Error(
        `${pkg.name}: the node ${node.type} declares ${midiIn ? "midiIn" : "writes"} without ` +
          `${midiIn ? "writes" : "midiIn"}: a wired node declares both (an unwired one neither)`,
      );
    }
    out.nodes.push(node);
  }
  out.roles = protocol.roles ?? {};
  if (!isObject(out.roles)) throw new Error(`${pkg.name}: retroplug.protocol.roles is not an object`);
  for (const [kind, type] of Object.entries(out.roles)) {
    if (typeof type !== "string") throw new Error(`${pkg.name}: the role ${kind} does not name a node type`);
  }
  return out;
}

/** Every package's nodes as one table, with the labels the manifests fix: a type declared twice, a label used twice, a
 *  label below 16 or a gap in the labels is refused here, so the bundle cannot register the wrong type under a label
 *  (spec/08-profiling.md) or leave a hole one would inherit. */
function nodeTable(packages, product = UNION) {
  const byType = new Map();
  const byLabel = new Map();
  for (const { pkg, nodes } of packages) {
    for (const node of nodes) {
      const at = byType.get(node.type);
      if (at) throw new Error(`two packages declare the script node ${node.type}: ${at.pkg} and ${pkg.name}`);
      byType.set(node.type, { node, pkg: pkg.name });
      const holder = byLabel.get(node.label);
      if (holder) {
        throw new Error(
          `two script nodes have the span label ${node.label}: ${holder.node.type} (${holder.pkg}) and ` +
            `${node.type} (${pkg.name})`,
        );
      }
      byLabel.set(node.label, { node, pkg: pkg.name });
    }
  }
  const labels = [...byLabel.keys()].sort((a, b) => a - b);
  if (product === UNION) {
    // The desktop list is the union: its labels run from 16 with no gap, which is what spec/08 and the manifests speak.
    const gap = (why) => {
      throw new Error(
        `the script nodes' span labels must run from ${FIRST_LABEL} with no gap: ${labels.join(", ")} (${why})`,
      );
    };
    if (labels.length && labels[0] !== FIRST_LABEL) {
      gap(labels[0] < FIRST_LABEL ? `${labels[0]} is below ${FIRST_LABEL}` : `${FIRST_LABEL} is missing`);
    }
    for (let i = 0; i < labels.length; i++) {
      // Duplicates are refused above, so a label out of place here is one the list skipped over.
      if (labels[i] !== FIRST_LABEL + i) gap(`${FIRST_LABEL + i} is missing`);
    }
  } else {
    // Any other product's list is the desktop list's with packages dropped, so its nodes keep their relative order and
    // gain the positions they hold in THIS product: the host numbers the nodes it is handed by the order it registers
    // them in (ScriptHost::spanLabelFor), so the labels are positional at run time and a hole at a dropped package
    // would be nothing (design 7.1, E6). In the plugin rp.lsdj.serial-out is 20, not 21.
    labels.forEach((label, i) => {
      byType.get(byLabel.get(label).node.type).node.label = FIRST_LABEL + i;
    });
  }
  return { byType };
}

/** The members an app module contributes as lists (definePackage's PackageContributions and the augmentations that
 *  extend it: roles, romProviders and embeds from core, and the tracker's, dsp's and each declaring package's own). A
 *  contribution kind is read from the app module by ITS name, so a kind named one of these would read that member's
 *  list as its items. */
const APP_MEMBERS = [
  "roles",
  "romProviders",
  "embeds",
  "projectSections",
  "trackerIntegrations",
  "projectServices",
  "kitFormats",
];

/** The contribution kinds the product's packages declare, by kind, in product order, and each contributing entry's
 *  data checked against its declaring package's declaration (docs/modular-graph-phase-f5a-design.md section 6.5): a
 *  kind two packages declare would fill one registry twice, an entry naming a kind nothing declares would never be
 *  handed to anyone, and an entry key its declaring manifest does not list is data nothing reads. */
function validateKinds(packages) {
  const declared = new Map();
  for (const { pkg, kinds } of packages) {
    for (const [kind, decl] of Object.entries(kinds)) {
      if (APP_MEMBERS.includes(kind)) {
        throw new Error(`${pkg.name}: the contribution kind ${kind} is named after the app member ${kind}, which the ` +
          `generated registry would read as that member's list of items (an app's members are ` +
          `${APP_MEMBERS.join(", ")})`);
      }
      const at = declared.get(kind);
      if (at) {
        throw new Error(`two packages declare the contribution kind ${kind}: ${at.pkg.name} and ${pkg.name}`);
      }
      declared.set(kind, { pkg, decl });
    }
  }
  const entryOwners = new Map();
  for (const { pkg, kindEntries } of packages) {
    for (const entry of kindEntries) {
      const owner = declared.get(entry.kind);
      if (!owner) {
        throw new Error(`${pkg.name}: retroplug.protocol.kinds names the contribution kind ${entry.kind}, which no ` +
          "listed package declares");
      }
      let owners = entryOwners.get(entry.kind);
      if (!owners) {
        owners = new Map();
        entryOwners.set(entry.kind, owners);
      }
      const at = owners.get(entry.id);
      if (at) {
        throw new Error(at === pkg.name
          ? `the package ${pkg.name} declares the ${entry.kind} item ${entry.id} twice`
          : `two packages declare the ${entry.kind} item ${entry.id}: ${at} and ${pkg.name}`);
      }
      owners.set(entry.id, pkg.name);
      for (const key of Object.keys(entry.raw)) {
        if (key === "id" || key === "module") continue;
        if (!owner.decl.data.includes(key)) {
          throw new Error(`${pkg.name}: the ${entry.kind} item ${entry.id} has ${JSON.stringify(key)}, which nothing ` +
            `reads (its keys are id, module and the kind's data: ${owner.decl.data.join(", ")})`);
        }
        entry.data[key] = entry.raw[key];
      }
    }
  }
  return declared;
}

/** The role kinds the protocol members declare, each with its node type and the package that declares it: a kind has
 *  one owner, as a node type and a span label do, since the role table would otherwise hold two owners for one
 *  kind. */
function roleTable(packages) {
  const kinds = new Map();
  for (const { pkg, roles } of packages) {
    for (const [kind, type] of Object.entries(roles)) {
      const at = kinds.get(kind);
      if (at) throw new Error(`two packages declare the role kind ${kind}: ${at.pkg} and ${pkg.name}`);
      kinds.set(kind, { kind, type, pkg: pkg.name });
    }
  }
  return kinds;
}

/** A manifest's `exports` as its entries: the key and the target string it maps to. Only a plain string target is read:
 *  a package that publishes a contribution under a condition (`{ "import": ... }`) must spell it plainly, because this
 *  is the one place a generated import's specifier is decided. */
export function exportEntries(manifest) {
  const exports = manifest.exports;
  if (typeof exports === "string") return [{ key: ".", target: exports }];
  if (!isObject(exports)) return [];
  const entries = [];
  for (const [key, value] of Object.entries(exports)) {
    if (typeof value === "string") entries.push({ key, target: value });
  }
  return entries;
}

/** The files a tsconfig extends, as it writes them: `extends` takes one specifier or a list. TypeScript's own parser
 *  reads the file, since a tsconfig may carry comments and a glob in it may spell one. */
function tsconfigExtends(path) {
  // The `typescript-5` alias: the workspace's TypeScript 7 has no JS API to parse a config with. Loaded where it is
  // used, as it is the slowest thing here to load.
  const ts = createRequire(import.meta.url)("typescript-5");
  const { config, error } = ts.parseConfigFileTextToJson(path, readFileSync(path, "utf8"));
  if (error) {
    throw new Error(`${path}: it does not parse as a tsconfig ` +
      `(${ts.flattenDiagnosticMessageText(error.messageText, " ")}), so its extends cannot be read`);
  }
  const value = config?.extends;
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];
}

/** The shell's host-module list (`host-modules.json`): the bare specifiers a package may import through its surface's
 *  host, and the declaration file a typecheck resolves each to. */
function hostModules(shellDir) {
  const path = join(shellDir, "host-modules.json");
  if (!existsSync(path)) throw new Error(`the shell has no ${path}: its host-module list names every host module`);
  const list = readJson(path);
  if (!Array.isArray(list)) throw new Error(`${path} is not a list`);
  for (const entry of list) {
    if (!isObject(entry) || typeof entry.module !== "string" || entry.module === "") {
      throw new Error(`${path} has an entry with no "module"`);
    }
  }
  return list;
}

// Whether `type` is a node type the protocol table wires: a role is placed as one, so its manifest entry carries its
// midiIn and writes.
function wiresNode(type, byType) {
  const entry = byType.get(type);
  return entry !== undefined && (entry.node.midiIn !== undefined || entry.node.writes !== undefined);
}

/** The product's package names, from the root manifest's list. */
function productNames(root, product) {
  const manifestPath = join(root, "package.json");
  const manifest = readJson(manifestPath);
  const retroplug = isObject(manifest.retroplug) ? manifest.retroplug : {};
  const products = isObject(retroplug.products) ? retroplug.products : {};
  const base = products[UNION];
  if (!Array.isArray(base) || !base.length) {
    throw new Error(`${manifestPath} has no retroplug.products.${UNION} list of package names`);
  }
  // Every list is validated as the desktop list is, and one that is not the desktop list must be a SUBSEQUENCE of it in
  // the same relative order: the registration order and the set CMake adds cannot then disagree, and this product's
  // script-node span labels keep the desktop list's order (they are the product's own positions, see nodeTable).
  const names = products[product];
  if (!Array.isArray(names)) {
    throw new Error(`${manifestPath} has no retroplug.products.${product} list of package names (the products are ` +
      Object.keys(products).join(", ") + ")");
  }
  const validateList = (list, name) => {
    if (!list.length) throw new Error(`${manifestPath} has an empty retroplug.products.${name} list`);
    if (list.some((entry) => typeof entry !== "string" || entry === "")) {
      throw new Error(`${manifestPath} lists a package name that is not a name in retroplug.products.${name}`);
    }
    if (new Set(list).size !== list.length) {
      throw new Error(`${manifestPath} lists a package twice in retroplug.products.${name}`);
    }
    if (list.includes(SHELL)) {
      throw new Error(`${manifestPath} lists the shell (${SHELL}) in retroplug.products.${name}`);
    }
  };
  validateList(base, UNION);
  if (product !== UNION) {
    validateList(names, product);
    let at = 0;
    for (const name of names) {
      const found = base.indexOf(name, at);
      if (found === -1) {
        throw new Error(`retroplug.products.${product} is not a subsequence of retroplug.products.${UNION}: ` +
          `${name} is in no order there, or out of it`);
      }
      at = found + 1;
    }
  }
  return names;
}

// A capture is for the node whose package DECODES the bytes: the core is clocked and its serial out captured, and
// the decoder is the second node the capture-carrier names as its `out` (rp.lsdj.serial-out for rp.lsdj.sync). Each
// misuse here would arm a core whose bytes nothing reads: an unwired node is dropped from the wired nodes whole, and
// an `out` that is no serial-out node decodes nothing, so the core would be clocked under the bytes the placed role
// writes.
function checkCaptures(packages, byType) {
  for (const { pkg, nodes } of packages) {
    for (const node of nodes) {
      if (node.capture === undefined) continue;
      if (node.midiIn === undefined && node.writes === undefined) {
        throw new Error(`${pkg.name}: the node ${node.type} declares a capture and is not wired (no midiIn and ` +
          "writes), so nothing would decode the bytes it clocked");
      }
      if (node.out === undefined) {
        throw new Error(`${pkg.name}: the node ${node.type} declares a capture and no out: a capture is for the ` +
          "serial-out node that decodes the bytes");
      }
      const decoder = byType.get(node.out);
      if (decoder === undefined) {
        throw new Error(`${pkg.name}: the node ${node.type} declares a capture decoded at ${node.out}, which no ` +
          "package declares");
      }
      if (decoder.node.serialOut !== true) {
        throw new Error(`${pkg.name}: the node ${node.type} declares a capture decoded at ${node.out}, which declares ` +
          "no serialOut");
      }
    }
  }
}

// A role's node must be one the protocol table wires, or buildGraph would place a node it cannot lay out.
function checkRoles(kinds, byType) {
  for (const { kind, type, pkg } of kinds.values()) {
    if (!byType.has(type)) throw new Error(`${pkg}: the role ${kind} names ${type}, which no package declares`);
    if (!wiresNode(type, byType)) {
      throw new Error(`${pkg}: the role ${kind} names ${type}, which declares no midiIn and writes to wire it`);
    }
  }
}

// A package's declared host modules are the shell's list, and a name it does not have is refused here rather than at
// a bundle: the generated typecheck paths come from the same list.
function checkHosts(packages, hostList) {
  for (const { pkg, host } of packages) {
    for (const module of host) {
      if (!hostList.some((entry) => entry.module === module)) {
        throw new Error(`${pkg.name}: retroplug.host names ${module}, which the shell's host-modules.json does not list`);
      }
    }
  }
}

// A package's TypeScript that resolves a host module through the generated paths must have a tsconfig extending them:
// an example session (the shell's program includes `../*/examples`), and a package declaring a host module the UI
// owns (`surface: "ui"`), because a `.tsx` reaches `react` and `react/jsx-runtime` only through those paths. A
// tsconfig that includes the files without the extend fails its own `tsc` (an unresolved host specifier), which is
// the visible half; one that leaves them out of `include` typechecks clean and hands the files to the shell's program
// alone, which is the half nothing else catches. The parsed `extends` decides, never the text: naming the file in a
// comment resolves nothing.
function checkTsconfigs(packages, shell, hostList) {
  const hostConfig = join(shell.dir, HOST_CONFIG);
  // Reading a host-modules entry's surfaces exactly as check-boundaries.mjs's surfacesOf does, non-string entries
  // dropped: the generator and the checker judge one manifest shape and must agree on it.
  const surfacesOf = (entry) =>
    typeof entry.surface === "string"
      ? [entry.surface]
      : Array.isArray(entry.surface)
        ? entry.surface.filter((surface) => typeof surface === "string")
        : [];
  for (const { pkg, examples, host } of packages) {
    const uiHost = host.some((module) =>
      surfacesOf(hostList.find((entry) => entry.module === module) ?? {}).includes("ui"));
    const why = examples.length ? "it lists examples" : uiHost ? "it declares a UI host module" : null;
    if (why === null) continue;
    // What the extend is for, in each of the two messages' own phrasing.
    const must = examples.length ? "an example resolves its host module" : "a .tsx resolves React";
    const where = examples.length ? "an example resolves a host module" : "a .tsx resolves React";
    const tsconfigPath = join(pkg.dir, "tsconfig.json");
    if (!existsSync(tsconfigPath)) {
      throw new Error(`${pkg.name}: ${why} but has no tsconfig.json, which must extend ` +
        `../${SHELL}/${HOST_CONFIG} so ${must}`);
    }
    const extensions = tsconfigExtends(tsconfigPath).map((entry) => resolve(pkg.dir, entry));
    if (!extensions.includes(hostConfig)) {
      throw new Error(`${pkg.name}: ${why} but its tsconfig.json does not extend ` +
        `../${SHELL}/${HOST_CONFIG}, where ${where}`);
    }
  }
}

// One build/cli/<name>.js per session: the shell's own three sessions are bundled to their own names, and two
// packages' examples (or one package's twice) writing the same stem would silently overwrite each other's bundle.
function checkExamples(packages) {
  const exampleOwners = new Map([...SHELL_EXAMPLES].map(([name, entry]) => [name, `${SHELL} (${entry})`]));
  for (const { pkg, examples } of packages) {
    for (const example of examples) {
      const owner = exampleOwners.get(example.name);
      if (owner !== undefined) {
        const shellOwnsIt = SHELL_EXAMPLES.has(example.name);
        throw new Error(shellOwnsIt
          ? `${pkg.name}: the example session ${example.name} is the shell's own (${SHELL_EXAMPLES.get(example.name)}), ` +
            `which is bundled to the same build/cli/${example.name}.js`
          : `the example session ${example.name} is declared twice: ${owner} and ${pkg.name}`);
      }
      exampleOwners.set(example.name, pkg.name);
    }
  }
}

/** The product's model, every manifest rule held: its name and its list (`names`), its packages in order with the shell
 *  last, each with what it contributes (`packages`), the shell (`shell`), the node types (`byType`), the role kinds in
 *  span-label order (`roles`), the declared contribution kinds (`kindDecls`) and the shell's host modules
 *  (`hostList`). */
export function readProduct({ root, product }) {
  const names = productNames(root, product);
  const ordered = order(root, names, product);
  const shell = ordered[ordered.length - 1];
  const packages = ordered.map((pkg) => ({ pkg, ...contributions(pkg) }));
  const { byType } = nodeTable(packages, product);
  const kinds = roleTable(packages);
  const kindDecls = validateKinds(packages);
  checkCaptures(packages, byType);
  checkRoles(kinds, byType);
  const roles = [...kinds.values()]
    .map((role) => ({ ...role, label: byType.get(role.type).node.label }))
    .sort((a, b) => a.label - b.label || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
  const hostList = hostModules(shell.dir);
  checkHosts(packages, hostList);
  checkTsconfigs(packages, shell, hostList);
  checkExamples(packages);
  return { product, names, packages, shell, byType, roles, kindDecls, hostList };
}
