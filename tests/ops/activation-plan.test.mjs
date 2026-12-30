/**
 * U19 — el plan de activación de Dokploy se deriva del registro y no toca la
 * red. Verifica `--check` y que cada comando emitido apunte a la ruta del tick
 * con su `?provider=` cuando corresponde.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadRegistry } from "../../scripts/ops-tick-config.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const script = join(root, "scripts/ops-activation-plan.mjs");

function run(args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test("AC-OPS18/19: --check verde con los 7 ticks del registro", () => {
  const result = run(["--check"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /7 ticks active/);
});

test("AC-OPS18: sin --providers ni --purge-time no inventa jobs", () => {
  const result = run(["--application-id=app"]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--providers/);
  assert.match(result.stderr, /--purge-time/);
  assert.equal(result.stdout, "");
});

test("AC-OPS18/19: cada job emitido apunta a la ruta y al fan-out del registro", async () => {
  const result = run(["--application-id=app", "--providers=zonamovie,centralone", "--purge-time=04:00"]);
  assert.equal(result.status, 0, result.stderr);

  const jobs = result.stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const registry = await loadRegistry();
  const active = registry.filter((tick) => tick.status === "active");

  // 5 ticks de una corrida + 2 de proveedores × 2 proveedores.
  assert.equal(jobs.length, active.length - 2 + 4);
  for (const job of jobs) {
    const tick = active.find((entry) => job.route.startsWith(entry.route));
    assert.ok(tick, job.route);
    if (tick.providerParam) assert.equal(job.route, `${tick.route}?provider=${job.provider}`);
    else assert.equal(job.provider, null);
    assert.match(job.command, new RegExp(`http://127\\.0\\.0\\.1:3000${tick.route.replace(/\//g, "\\/")}`));
    assert.match(job.cron, /^[\d*/,\- ]+$/);
  }
});
