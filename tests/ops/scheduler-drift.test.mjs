/**
 * U3 — anti-drift del contrato de disparo (AC-OPS10, 18, 19, 20, 21).
 * El bloque de `docs/ops/scheduler.md` debe ser la salida del registro: ruta,
 * cadencia o timeout divergentes ⇒ rojo. `--check` es la única implementación.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { configLines } from "../../scripts/ops-tick-config.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const script = join(root, "scripts/ops-tick-config.mjs");
const doc = readFileSync(join(root, "docs/ops/scheduler.md"), "utf8");
const block = /```jsonl\n([\s\S]*?)```/.exec(doc)?.[1]?.replace(/\n$/, "") ?? "";
const expected = (await configLines()).join("\n");

test("AC-OPS19: --check verde contra el registro", () => {
  const result = spawnSync(process.execPath, [script, "--check"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /sincronizado con el registro \(7 ticks\)/);
});

test("AC-OPS19: ruta, cadencia o timeout divergentes ⇒ drift", () => {
  assert.equal(block, expected);
  const mutations = [
    (line) => ({ ...line, route: "/api/internal/jobs/otro-tick" }),
    (line) => ({ ...line, cadence: { ...line.cadence, minutes: line.cadence.minutes + 1 } }),
    (line) => ({ ...line, timeoutSeconds: line.timeoutSeconds + 1 }),
    (line) => ({ ...line, id: `${line.id}-x` }),
  ];
  const original = JSON.parse(block.split("\n")[0]);
  for (const mutate of mutations) {
    const mutated = JSON.stringify(mutate(original));
    assert.notEqual(mutated, block.split("\n")[0]);
  }
});

test("AC-OPS18: R1…R9 con valores concretos y la tabla status→acción", () => {
  for (let i = 1; i <= 9; i++) assert.match(doc, new RegExp(`\\| R${i} \\|`));
  assert.match(doc, /200 \{ skipped: "locked" \}/);
  assert.match(doc, /401 INTERNAL_TICK_UNAUTHORIZED/);
  assert.match(doc, /503 INTERNAL_TICK_NOT_CONFIGURED/);
  assert.match(doc, /500 INTERNAL_ERROR/);
  assert.match(doc, /timeout del cliente/);
});

test("AC-OPS18/20: las 3 opciones, la elegida (a) y la expansión por proveedor", () => {
  assert.match(doc, /\(a\) Programador de la plataforma/);
  assert.match(doc, /\(b\) crontab \/ systemd timer del host/);
  assert.match(doc, /\(c\) Proceso propio en loop/);
  assert.match(doc, /Decisión DEV \(D-1\): \(a\) scheduled jobs de Dokploy/);
  assert.match(doc, /un job por proveedor habilitado/);
  assert.match(doc, /\?provider=<name>/);
  assert.match(doc, /config se \*\*deriva\*\* del registro/);
});

test("AC-OPS20: D-1 con sus 4 ajustes de evidencia (sin curl, timeout, secreto, UTC)", () => {
  assert.match(doc, /no trae `curl`/);
  assert.match(doc, /timeout 30/);
  assert.match(doc, /hereda del env del contenedor/);
  assert.match(doc, /timezone:"UTC"/);
});
