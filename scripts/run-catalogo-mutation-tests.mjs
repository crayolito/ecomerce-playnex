#!/usr/bin/env node
/** Suite acotada para Stryker: sin migration-0003 (down/up rompe el paralelismo de mutantes). */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  "tests/catalogo/promotion-price.characterization.test.ts",
  "tests/catalogo/price-resolver.test.ts",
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
