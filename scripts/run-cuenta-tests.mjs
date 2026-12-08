#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertLocalTestDbUrl,
  loadLocalPgEnvIfNeeded,
  resolveTestDatabaseUrl,
} from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "tests/cuenta");
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".test.ts"))
  .map((f) => relative(root, join(dir, f)).split("\\").join("/"))
  .sort();

if (files.length === 0) {
  console.error("run-cuenta-tests: no hay *.test.ts");
  process.exit(1);
}

loadLocalPgEnvIfNeeded();
const url = resolveTestDatabaseUrl();
if (url) {
  const info = assertLocalTestDbUrl(url);
  console.log(
    `[test:cuenta] BD host=${info.hostname} port=${info.port || "5432"} db=${info.database}`,
  );
} else {
  console.log(
    "[test:cuenta] sin DATABASE_URL_TEST — casos PG quedan gated",
  );
}

const result = spawnSync(
  process.execPath,
  [
    "--import",
    "./scripts/stub-server-only.mjs",
    "--experimental-strip-types",
    "--test",
    // Serial: `migration-0010.test.ts` hace dbmate down/up (baja y recrea el
    // esquema) y, en paralelo, los tests PG pueden ver `user_tokens` ausente.
    "--test-concurrency=1",
    ...files,
  ],
  { cwd: root, stdio: "inherit", env: process.env, shell: false },
);
process.exit(result.status ?? 1);
