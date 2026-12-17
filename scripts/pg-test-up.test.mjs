/**
 * AC-PG-12 — arranque idempotente y rechazo de un segundo `playnex-pg-test*`.
 * node --test scripts/pg-test-up.test.mjs
 *
 * Tests puros: clasificación de contenedores y argv del `docker run` canónico.
 * No ejecuta Docker (eso lo hace `npm run pg:up`).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CANONICAL_CONTAINER,
  buildDockerRunArgs,
  classifyContainers,
} from "./pg-test-up.mjs";
import {
  PLAYNEX_TEST_CLUSTER_NAME,
  PLAYNEX_TEST_DB,
  PLAYNEX_TEST_HOST,
  PLAYNEX_TEST_PORT,
  PLAYNEX_TEST_ROLE,
} from "./pg-test-harness.mjs";

test("AC-PG-12 sin contenedores → ninguno canónico, ninguno ajeno", () => {
  const { canonical, foreign } = classifyContainers([]);
  assert.equal(canonical.length, 0);
  assert.equal(foreign.length, 0);
});

test("AC-PG-12 un solo canónico → se reutiliza, sin ajenos", () => {
  const { canonical, foreign } = classifyContainers([
    { name: "playnex-pg-test", status: "Up 2 hours" },
  ]);
  assert.equal(canonical.length, 1);
  assert.equal(foreign.length, 0);
});

test("AC-PG-12 segundo playnex-pg-test* → ajeno detectado (no se crea otro)", () => {
  const { canonical, foreign } = classifyContainers([
    { name: "playnex-pg-test", status: "Up 2 hours" },
    { name: "playnex-pg-test-5434", status: "Up 4 hours" },
  ]);
  assert.equal(canonical.length, 1);
  assert.deepEqual(
    foreign.map((c) => c.name),
    ["playnex-pg-test-5434"],
  );
});

test("AC-PG-12 contenedores ajenos de otros proyectos no cuentan", () => {
  const { canonical, foreign } = classifyContainers([
    { name: "otro-postgres", status: "Up 1 hour" },
    { name: "playnex-pg-test", status: "Exited (0) 1 hour ago" },
  ]);
  assert.equal(canonical.length, 1);
  assert.equal(foreign.length, 0);
});

test("AC-PG-12 docker run canónico: postgres:18, 127.0.0.1:5433 y cluster_name", () => {
  const args = buildDockerRunArgs("s3cr3t");
  const joined = args.join(" ");
  assert.equal(args[0], "run");
  assert.ok(args.includes("--name") && args.includes(CANONICAL_CONTAINER));
  assert.ok(joined.includes(`POSTGRES_USER=${PLAYNEX_TEST_ROLE}`));
  assert.ok(joined.includes(`POSTGRES_DB=${PLAYNEX_TEST_DB}`));
  assert.ok(joined.includes(`${PLAYNEX_TEST_HOST}:${PLAYNEX_TEST_PORT}:5432`));
  assert.ok(joined.includes("postgres:18"));
  assert.ok(joined.includes(`cluster_name=${PLAYNEX_TEST_CLUSTER_NAME}`));
  assert.ok(joined.includes("--shm-size=1g"));
});
