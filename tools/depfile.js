// Make-style depfile writing, with no dependencies of its own: tools/build-pack-halves.mjs runs from a pack SDK, which
// carries esbuild and nothing else (tools/esbuild-shared.js resolves dpf.js at load, so it cannot be required there).
// tools/esbuild-shared.js re-exports both functions for the other build scripts.
const fs = require("fs");
const path = require("path");

// `<target>: <input1> <input2> ...`, with backslash-newline continuations and escaped spaces, as CMake's DEPFILE
// expects.
function writeDepfile(depPath, target, metafile) {
    const inputs = Object.keys(metafile.inputs)
        .map((p) => path.resolve(p))
        .map(escapeMake);
    const body = `${escapeMake(target)}: ${inputs.join(" \\\n  ")}\n`;
    fs.writeFileSync(depPath, body);
}

function escapeMake(p) {
    return p.replace(/\\/g, "\\\\").replace(/ /g, "\\ ");
}

module.exports = { writeDepfile, escapeMake };
