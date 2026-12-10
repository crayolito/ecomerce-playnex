#!/usr/bin/env node
/**
 * Suite Stryker admin: solo el caso de uso de métricas del dashboard.
 * Necesita la BD de test (playnex_test, local :5433) porque los asserts
 * son de contrato con SQL real; sin DSN el runner falla en vez de fingir verde.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalPgEnvIfNeeded } from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

loadLocalPgEnvIfNeeded();

const result = spawnSync(
  process.execPath,
  [
    "--import",
    "./scripts/stub-server-only.mjs",
    "--experimental-strip-types",
    "--test",
    "--test-concurrency=1",
    "tests/admin/dashboard-metrics.test.ts",
  ],
  { cwd: root, stdio: "inherit", env: process.env, shell: false },
);
process.exit(result.status ?? 1);
