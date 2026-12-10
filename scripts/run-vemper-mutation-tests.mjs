#!/usr/bin/env node
/**
 * Suite Stryker de Proveedores v2: SOLO el dominio puro de clasificación de
 * errores (Z1). Los flujos con BD se cubren con `test:vemper`; Stryker no muta
 * la semántica de SQL.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const files = ["tests/vemper/error-classification.test.ts"];

const result = spawnSync(
  process.execPath,
  ["--experimental-strip-types", "--test", "--test-concurrency=1", ...files],
  { cwd: root, stdio: "inherit", env: process.env, shell: false },
);
process.exit(result.status ?? 1);
