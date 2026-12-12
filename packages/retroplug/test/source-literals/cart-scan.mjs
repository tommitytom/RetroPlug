#!/usr/bin/env node
// Finds the test files that ride a cart (BlipToaster, smsggdj or risa), for test/source-literals/cart-tests.test.ts.
// BlipToaster's tests left the shell in 6b-1 and its package in 6b-2, for its own repo (retroplug/test/cli), and
// smsggdj's tests left the shell in 6c-1 and its package in 6c-2, for its own repo (`test/cli`, `test/parity`). The
// scan still knows both names, so a shell test that starts riding either cart fails as unlisted. risa's tests left the
// shell in 6d-1 for its pack's (packages/risa/test); its entry keeps the Reaper author's files until 6d-2, and the scan
// still knows its names, so a shell test that starts riding the cart fails as unlisted.
// A file RIDES a cart when, with its comments stripped, it
//   - imports a specifier beginning `@retroplug/bliptoaster`, `@retroplug/smsggdj` or `@retroplug/risa`;
//   - imports a cart helper: a relative import that resolves to a path in some `carts.<id>.helpers` of
//     packages/retroplug/scripts/cart-tests.json (the helper itself rides when its own text says so);
//   - holds a string literal that names a cart's ROM, symbols or source: containing `bliptoaster` and ending `.nes` or
//     `.dbg`, containing `smsggdj_v0_45`, containing `/roms/risa`, equal to `risa.nes` or ending `/risa.nes` (the UI
//     tier joins the ROM directory to the name), or the identifier `__RISA_SRC__`;
//   - holds a string literal equal to a cart's pack id, role kind or node type (`bliptoaster`, `bliptoaster-assets`,
//     `smsggdj`, `sms-sync`, `risa`, `risa-assets`, `risa-sync`, `rp.risa.sync`, `rp.smsggdj.sync`).
// It walks packages/retroplug/{test,test-native,test-ui} and tools/fixtures/ts-harness-*/tests for .ts and .tsx files
// and prints one JSON line: { riding, data, missing, orphans }: `data` is cart-tests.json as read, `missing` the listed
// paths that do not exist and `orphans` the ids of `data.carts` with no packages/<id>/pack.json under the root;
// `riding` is { "<repo-relative path>": ["<reason>", ...] }. A reason is `import:<specifier>`, `helper:<path>`,
// `literal:<value>` or `name:<identifier>`, and the cart it names (when it names one) follows as `cart:<id>` in the
// same list, so the caller reads which carts a file needs without parsing a reason.
//
// It is a scan and not a compiler pass because these trees are not judged by the boundary check (check-boundaries.mjs
// holds the shell and the packages to their import rules, and leaves test trees to their own guards): a small state
// machine over comments, quotes and template text is enough to tell a spelled string from a commented one, and it
// has no dependency but node:fs and node:path. What it cannot see is a string a program computes.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../../../..");

/** The value of `--name`, or undefined. */
function option(name) {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
}

const root = resolve(option("--root") ?? REPO);
const dataPath = resolve(option("--data") ?? join(REPO, "packages/retroplug/scripts/cart-tests.json"));

const CART_IMPORTS = [
  ["@retroplug/bliptoaster", "bliptoaster"],
  ["@retroplug/smsggdj", "smsggdj"],
  ["@retroplug/risa", "risa"],
];
/** A string literal that is exactly a cart's pack id, role kind or node type, and the cart it belongs to. */
const KIND_CART = new Map([
  ["bliptoaster", "bliptoaster"],
  ["bliptoaster-assets", "bliptoaster"],
  ["smsggdj", "smsggdj"],
  ["sms-sync", "smsggdj"],
  ["rp.smsggdj.sync", "smsggdj"],
  ["risa", "risa"],
  ["risa-assets", "risa"],
  ["risa-sync", "risa"],
  ["rp.risa.sync", "risa"],
]);

/** The cart a string literal names by its shape, or null. */
function cartOfLiteral(value) {
  if (value.includes("bliptoaster") && (value.endsWith(".nes") || value.endsWith(".dbg"))) return "bliptoaster";
  if (value.includes("smsggdj_v0_45")) return "smsggdj";
  if (value.includes("/roms/risa") || value === "risa.nes" || value.endsWith("/risa.nes")) return "risa";
  return KIND_CART.get(value) ?? null;
}

/** True when a `/` at `at` starts a regular expression and not a division: the previous significant character is an
 *  operator, an opening bracket, a separator, or the start of the text, or the previous word is a keyword that takes
 *  an expression. */
function startsRegex(text, at) {
  let back = at - 1;
  while (back >= 0 && /\s/.test(text[back])) back--;
  if (back < 0) return true;
  if (/[(,=:[!&|?{};+\-*%<>~^]/.test(text[back])) return true;
  const word = /[A-Za-z_$][\w$]*$/.exec(text.slice(Math.max(0, back - 12), back + 1));
  return word !== null && ["return", "typeof", "case", "in", "of", "else", "do", "void", "delete"].includes(word[0]);
}

/**
 * Strips the comments from a TypeScript source (block and line, outside strings, templates and regular expressions)
 * and collects every string literal's text. A template's `${...}` is code again, so a string inside it is collected
 * too; the template's own text between substitutions is one literal per chunk.
 * @returns {{ code: string, strings: string[] }}
 */
function strip(text) {
  let code = "";
  const strings = [];
  // A stack of open templates: each entry is the brace depth its `${` opened at.
  const templates = [];
  let depth = 0;
  let at = 0;
  const readQuoted = (quote) => {
    let value = "";
    code += quote;
    at++;
    while (at < text.length && text[at] !== quote && text[at] !== "\n") {
      if (text[at] === "\\" && at + 1 < text.length) {
        code += text[at];
        value += text[at + 1];
        at++;
      } else {
        value += text[at];
      }
      code += text[at];
      at++;
    }
    if (at < text.length && text[at] === quote) {
      code += quote;
      at++;
    }
    strings.push(value);
  };
  const readTemplate = () => {
    let value = "";
    while (at < text.length) {
      const ch = text[at];
      if (ch === "\\" && at + 1 < text.length) {
        code += ch + text[at + 1];
        value += text[at + 1];
        at += 2;
      } else if (ch === "`") {
        code += ch;
        at++;
        strings.push(value);
        return;
      } else if (ch === "$" && text[at + 1] === "{") {
        code += "${";
        at += 2;
        strings.push(value);
        templates.push(depth);
        depth++;
        return;
      } else {
        code += ch;
        value += ch;
        at++;
      }
    }
    strings.push(value);
  };
  while (at < text.length) {
    const ch = text[at];
    const next = text[at + 1];
    if (ch === "/" && next === "/") {
      while (at < text.length && text[at] !== "\n") at++;
    } else if (ch === "/" && next === "*") {
      const end = text.indexOf("*/", at + 2);
      const stop = end === -1 ? text.length : end + 2;
      code += text.slice(at, stop).replace(/[^\n]/g, " ");
      at = stop;
    } else if (ch === "'" || ch === '"') {
      readQuoted(ch);
    } else if (ch === "`") {
      code += ch;
      at++;
      readTemplate();
    } else if (ch === "/" && startsRegex(code, code.length)) {
      // A regular expression literal: copy it whole, so a quote or a slash inside it moves nothing.
      let inClass = false;
      code += ch;
      at++;
      while (at < text.length && text[at] !== "\n" && (inClass || text[at] !== "/")) {
        if (text[at] === "\\" && at + 1 < text.length) {
          code += text[at];
          at++;
        } else if (text[at] === "[") inClass = true;
        else if (text[at] === "]") inClass = false;
        code += text[at];
        at++;
      }
      if (at < text.length && text[at] === "/") {
        code += "/";
        at++;
      }
    } else if (ch === "{") {
      depth++;
      code += ch;
      at++;
    } else if (ch === "}") {
      depth--;
      code += ch;
      at++;
      if (templates.length > 0 && templates[templates.length - 1] === depth) {
        templates.pop();
        readTemplate();
      }
    } else {
      code += ch;
      at++;
    }
  }
  return { code, strings };
}

/** Every import specifier in comment-stripped code: static `from`, side-effect, dynamic and `require`. */
function importsOf(code) {
  const found = [];
  const shapes = [
    /\bfrom\s*(['"])([^'"\n]+)\1/g,
    /\bimport\s*(['"])([^'"\n]+)\1/g,
    /\bimport\s*\(\s*(['"])([^'"\n]+)\1/g,
    /\brequire\s*\(\s*(['"])([^'"\n]+)\1/g,
  ];
  for (const shape of shapes) for (const hit of code.matchAll(shape)) found.push(hit[2]);
  return found;
}

const data = JSON.parse(readFileSync(dataPath, "utf8"));
const HELPERS = new Set();
for (const cart of Object.values(data.carts ?? {})) for (const path of cart.helpers ?? []) HELPERS.add(path);

/** The repo-relative path a relative specifier from `file` resolves to among the helper list, or null. */
function helperOf(file, specifier) {
  if (!specifier.startsWith(".")) return null;
  const base = resolve(dirname(file), specifier);
  for (const suffix of ["", ".ts", ".tsx", ".mjs", "/index.ts"]) {
    const path = relative(root, base + suffix).split("\\").join("/");
    if (HELPERS.has(path)) return path;
  }
  return null;
}

/** Every .ts and .tsx file under a directory, skipping node_modules and generated trees. */
function walk(dir, out) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "generated") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(path);
  }
}

const files = [];
for (const tier of ["test", "test-native", "test-ui"]) walk(join(root, "packages/retroplug", tier), files);
const fixtures = join(root, "tools/fixtures");
if (existsSync(fixtures)) {
  for (const entry of readdirSync(fixtures, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith("ts-harness-")) walk(join(fixtures, entry.name, "tests"), files);
  }
}

const riding = {};
for (const file of files.sort()) {
  const { code, strings } = strip(readFileSync(file, "utf8"));
  const reasons = [];
  const add = (reason, cart) => {
    reasons.push(reason);
    if (cart) reasons.push(`cart:${cart}`);
  };
  for (const specifier of importsOf(code)) {
    const cart = CART_IMPORTS.find(([prefix]) => specifier === prefix || specifier.startsWith(`${prefix}/`));
    if (cart) add(`import:${specifier}`, cart[1]);
    const helper = helperOf(file, specifier);
    if (helper) add(`helper:${helper}`);
  }
  for (const value of new Set(strings)) {
    const cart = cartOfLiteral(value);
    if (cart) add(`literal:${value}`, cart);
  }
  if (/\b__RISA_SRC__\b/.test(code)) add("name:__RISA_SRC__", "risa");
  if (reasons.length > 0) riding[relative(root, file).split("\\").join("/")] = [...new Set(reasons)];
}
const listed = [];
for (const cart of Object.values(data.carts ?? {})) for (const list of Object.values(cart)) listed.push(...list);
listed.push(...(data.mentions ?? []));
const missing = [...new Set(listed)].filter((path) => !existsSync(join(root, path))).sort();
const orphans = Object.keys(data.carts ?? {})
  .filter((id) => !existsSync(join(root, "packages", id, "pack.json")))
  .sort();
console.log(JSON.stringify({ riding, data, missing, orphans }));
