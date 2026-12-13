#!/usr/bin/env node
/**
 * Suite Stryker de Google: solo verificación pura (state/nonce/PKCE, allowlist
 * de returnTo y claims del ID token). Los flujos con BD se cubren con
 * `test:acceso` contra `playnex_test` (AC-TEST-3/4).
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const files = [
  "tests/acceso/google-oauth.unit.test.ts",
  "tests/acceso/google-id-token.test.ts",
];

const result = spawnSync(
  process.execPath,
  [
    "--import",
    "./scripts/stub-server-only.mjs",
    "--experimental-strip-types",
    "--test",
    "--test-reporter=tap",
    "--test-concurrency=1",
    ...files,
  ],
  { cwd: root, stdio: "inherit", env: process.env, shell: false },
);
process.exit(result.status ?? 1);
