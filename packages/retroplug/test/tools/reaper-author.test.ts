// Guards tools/run-reaper-author.sh's verdict: a run answers success only for a whole project, and one that times out or
// dies over a partial .rpp fails and leaves the .rpp that was there before it (or none), so no leg renders a broken
// fixture. The driver (test/tools/reaper-author-check.mjs) runs the script over stub reapers, with no Reaper, display
// or audio device. The script is the Linux harness's (GNU stat and realpath); Windows has its own twin.
import { test, expect, skip } from "@retroplug/testing";
import { tjs, readText } from "@retroplug/testing/tjs";

interface Run {
  status: number;
  out: string;
  rpp: string | null;
}

test("a Reaper author succeeds with a whole project only, and a failed one puts back the .rpp it found", async () => {
  const probe = tjs.spawn([tjs.env.RP_NODE || "node", "-p", "process.platform"], { stdout: "pipe" });
  const platform = (await readText(probe.stdout)).trim();
  await probe.wait();
  if (platform !== "linux") skip("run-reaper-author.sh is the Linux harness");

  const child = tjs.spawn([tjs.env.RP_NODE || "node", "test/tools/reaper-author-check.mjs"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, status] = await Promise.all([readText(child.stdout), readText(child.stderr), child.wait()]);
  if (status.term_signal || status.exit_status !== 0) throw new Error(`the driver failed: ${err || out}`);
  const runs = JSON.parse(out) as Record<string, Run>;
  const wrong: string[] = [];
  const hold = (name: string, ok: boolean): void => {
    if (!ok) wrong.push(`${name}: ${JSON.stringify(runs[name])}`);
  };
  const prior = "<REAPER_PROJECT prior\n>\n";

  // A whole project, whether Reaper then quits or hangs.
  for (const name of ["whole", "quits"]) {
    const run = runs[name];
    hold(name, run.status === 0 && run.out.includes("authored:") && !!run.rpp?.startsWith("<REAPER_PROJECT whole"));
  }
  // A project cut short, or none: a failure that says so, never `authored:`, and the .rpp from before is back.
  for (const name of ["partial", "empty", "dies", "silent"]) {
    const run = runs[name];
    hold(name, run.status === 1 && run.out.includes("error:") && !run.out.includes("authored:") && run.rpp === prior);
  }
  // With no .rpp there before the run, none is left behind.
  hold("fresh", runs.fresh.status === 1 && !runs.fresh.out.includes("authored:") && runs.fresh.rpp === null);
  expect(wrong).toEqual([]);
});
