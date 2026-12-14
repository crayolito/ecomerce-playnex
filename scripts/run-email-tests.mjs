#!/usr/bin/env node
/**
 * Suite de plantillas de correo. Descubre:
 *   - tests/lib/**            (dominio puro: registro, validación, render, defaults, App URL)
 *   - tests/checkout/order-email*  (lector/worker/token del correo de pedido)
 *   - tests/cuenta/smtp-mime.test.ts (MIME del transporte)
 *
 * Sin BD: `test:email` entra en `test:unit`. Un archivo futuro que todavía no
 * existe no rompe la suite; solo falla si no encuentra NINGÚN test.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const isTestFile = (file) =>
  file.endsWith(".test.ts") || file.endsWith(".test.mjs");

function collectDir(dir) {
  const abs = join(root, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs)
    .filter(isTestFile)
    .map((file) => relative(root, join(abs, file)).split("\\").join("/"));
}

function collectPrefixed(dir, prefix) {
  const abs = join(root, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs)
    .filter((file) => file.startsWith(prefix) && isTestFile(file))
    .map((file) => relative(root, join(abs, file)).split("\\").join("/"));
}

const smtpMimeTest = "tests/cuenta/smtp-mime.test.ts";

const files = [
  ...collectDir("tests/lib"),
  ...collectPrefixed("tests/checkout", "order-email"),
  ...(existsSync(join(root, smtpMimeTest)) ? [smtpMimeTest] : []),
].sort();

if (files.length === 0) {
  console.error(
    "run-email-tests: no hay tests de correo (tests/lib, tests/checkout/order-email*, tests/cuenta/smtp-mime.test.ts)",
  );
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  [
    "--import",
    "./scripts/stub-server-only.mjs",
    "--experimental-strip-types",
    "--test",
    "--test-concurrency=1",
    ...files,
  ],
  { cwd: root, stdio: "inherit", env: process.env, shell: false },
);
process.exit(result.status ?? 1);
