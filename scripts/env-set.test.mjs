import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const script = resolve(here, "env-set.mjs");

function run(args) {
  return spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
}

function tempEnv() {
  const dir = mkdtempSync(join(tmpdir(), "env-set-"));
  return { dir, path: join(dir, ".env.test") };
}

function cleanup(dir) {
  rmSync(dir, { recursive: true, force: true });
}

test("crea el archivo y fija la clave con --generate", () => {
  const { dir, path } = tempEnv();
  try {
    const r = run(["MI_CLAVE", "--generate", "--file", path]);
    assert.equal(r.status, 0, r.stderr);
    const content = readFileSync(path, "utf8");
    assert.match(content, /^MI_CLAVE=[0-9a-f]{64}$/m);
    // La salida confirma la operación sin revelar el valor.
    assert.match(r.stdout, /MI_CLAVE/);
    assert.ok(!r.stdout.includes(content.match(/^MI_CLAVE=(.*)$/m)[1]));
  } finally {
    cleanup(dir);
  }
});

test("preserva las líneas existentes y agrega al final", () => {
  const { dir, path } = tempEnv();
  try {
    writeFileSync(path, "OTRA=1\n# comentario\n");
    const r = run(["NUEVA", "--value", "abc", "--file", path]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(path, "utf8"), "OTRA=1\n# comentario\nNUEVA=abc\n");
  } finally {
    cleanup(dir);
  }
});

test("reemplaza una clave vacía sin --force", () => {
  const { dir, path } = tempEnv();
  try {
    writeFileSync(path, "VACIA=\nOTRA=2\n");
    const r = run(["VACIA", "--value", "llena", "--file", path]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(path, "utf8"), "VACIA=llena\nOTRA=2\n");
  } finally {
    cleanup(dir);
  }
});

test("no pisa un valor existente sin --force (exit 3)", () => {
  const { dir, path } = tempEnv();
  try {
    writeFileSync(path, "SECRETA=original\n");
    const r = run(["SECRETA", "--value", "nuevo", "--file", path]);
    assert.equal(r.status, 3);
    assert.equal(readFileSync(path, "utf8"), "SECRETA=original\n");
  } finally {
    cleanup(dir);
  }
});

test("pisa un valor existente con --force", () => {
  const { dir, path } = tempEnv();
  try {
    writeFileSync(path, "SECRETA=original\n");
    const r = run(["SECRETA", "--value", "nuevo", "--file", path, "--force"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(path, "utf8"), "SECRETA=nuevo\n");
  } finally {
    cleanup(dir);
  }
});

test("rechaza claves inválidas y llamadas sin modo (exit 2)", () => {
  assert.equal(run(["mala-clave", "--generate", "--file", join(tmpdir(), "x")]).status, 2);
  assert.equal(run(["BUENA"]).status, 2);
});
