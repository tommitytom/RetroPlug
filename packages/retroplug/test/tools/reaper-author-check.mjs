#!/usr/bin/env node
// Drives tools/run-reaper-author.sh with stub reapers, for test/tools/reaper-author.test.ts. The script is copied into
// a scratch tools/ beside a stub reaper-env.sh, so no display, JACK server or audio device is reached, and a stub
// `reaper` is first on the PATH, so the real one is never started. Each run starts with the .rpp a run before it left.
//
//   node test/tools/reaper-author-check.mjs
//
// Prints one JSON line: each stub's { status, out, rpp }, the script's exit status, its output and what the .rpp holds
// afterwards (null when it is gone). `fresh` is a hang with no .rpp there beforehand.
import { spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const PRIOR = "<REAPER_PROJECT prior\n>\n";
const WHOLE = "<REAPER_PROJECT whole\\r\\n  <TRACK\\r\\n  >\\r\\n>\\r\\n";
const PARTIAL = "<REAPER_PROJECT cut\\r\\n  <TRACK\\r\\n  >\\r\\n";

// What the script takes from reaper-env.sh, and a teardown that reaps the stub as the real one reaps Reaper.
const ENV_STUB = `reaper_env_up() {
    REAPER_CFG="$RP_STUB_ROOT/cfg"; RP_LOG_DIR="$REAPER_CFG/logs"; export DISPLAY=:none
    mkdir -p "$RP_LOG_DIR"
    trap reaper_env_down EXIT INT TERM
}
reaper_env_down() { [ -n "\${REAPER_PID:-}" ] && kill "$REAPER_PID" 2>/dev/null || true; return 0; }
`;

const HANG = "exec sleep 60";
const REAPERS = {
  whole: `printf '${WHOLE}' >"$REAPER_AUTHOR_DEST"; ${HANG}`, // saved, and its quit never returns
  quits: `printf '${WHOLE}' >"$REAPER_AUTHOR_DEST"`,
  partial: `printf '${PARTIAL}' >"$REAPER_AUTHOR_DEST"; ${HANG}`,
  empty: `: >"$REAPER_AUTHOR_DEST"; ${HANG}`,
  dies: `printf '${PARTIAL}' >"$REAPER_AUTHOR_DEST"; exit 1`,
  silent: HANG,
  fresh: `printf '${PARTIAL}' >"$REAPER_AUTHOR_DEST"; ${HANG}`,
};

function author(root, name) {
  const dir = join(root, name);
  const tools = join(dir, "tools");
  const bin = join(dir, "bin");
  mkdirSync(tools, { recursive: true });
  mkdirSync(bin);
  copyFileSync(join(REPO, "tools/run-reaper-author.sh"), join(tools, "run-reaper-author.sh"));
  writeFileSync(join(tools, "reaper-env.sh"), ENV_STUB);
  writeFileSync(join(dir, "author.lua"), "");
  writeFileSync(join(bin, "reaper"), `#!/usr/bin/env bash\n${REAPERS[name]}\n`);
  chmodSync(join(bin, "reaper"), 0o755);
  const rpp = join(dir, "out.rpp");
  if (name !== "fresh") writeFileSync(rpp, PRIOR);
  const env = {
    ...process.env, PATH: `${bin}:${process.env.PATH}`, RP_STUB_ROOT: dir, RP_AUTHOR_TIMEOUT: "3", RP_CART_PACKS: "",
  };
  delete env.RP_JOB_TAG;
  const args = [join(tools, "run-reaper-author.sh"), rpp, dir, join(dir, "author.lua")];
  return new Promise((done, fail) => {
    const child = spawn("bash", args, { env, cwd: dir });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("error", fail);
    child.on("close", (status) =>
      done([name, { status, out: out.trim(), rpp: existsSync(rpp) ? readFileSync(rpp, "utf8") : null }]));
  });
}

const root = mkdtempSync(join(tmpdir(), "retroplug-reaper-author-"));
try {
  console.log(JSON.stringify(Object.fromEntries(await Promise.all(Object.keys(REAPERS).map((n) => author(root, n))))));
} finally {
  rmSync(root, { recursive: true, force: true });
}
