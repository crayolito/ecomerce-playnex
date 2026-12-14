#!/usr/bin/env node
/**
 * Suite Stryker del módulo de correo: SOLO unidades puras (ms).
 *
 * - `validate.ts` y `render.ts` son isomorfos: se cubren con los tests de
 *   `tests/lib/**`.
 * - `order-access.ts` (token del invitado) se cubre con un Queryable falso:
 *   mutation no abre conexiones a `playnex_test` (los flujos PG ya tienen su
 *   suite nivel 3 en `test:checkout`).
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const files = [
  "tests/lib/email-validate.test.ts",
  "tests/lib/email-render.test.ts",
  "tests/lib/email-defaults.test.ts",
  "tests/checkout/order-email-token.unit.test.ts",
  "tests/checkout/order-access-token.unit.test.ts",
];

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
