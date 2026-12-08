#!/usr/bin/env node
/**
 * Suite Stryker antifraude: SOLO dominio puro (score/decide/money), sin PG.
 * Los tests con BD quedan fuera del mutate set — se cubren con test:antifraud.
 */
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const files = ["tests/antifraud/domain.test.ts"];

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
