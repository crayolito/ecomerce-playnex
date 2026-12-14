import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MIGRATION = join(
  root,
  "db/migrations/0024_entrega_chat_inbox_index.sql",
);
const INDEX_NAME = "ix_conversations_admin_keyset";

const gated = isHappyPathAvailable() ? false : "DB de test no disponible";
let sharedPool: Pool | null = null;

async function pool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

function migrationSection(name: "up" | "down"): string {
  const raw = readFileSync(MIGRATION, "utf8");
  const startMarker = `-- migrate:${name}`;
  const start = raw.indexOf(startMarker);
  assert.ok(start >= 0, `falta ${startMarker}`);
  const next = raw.indexOf("-- migrate:", start + startMarker.length);
  return raw.slice(start + startMarker.length, next >= 0 ? next : undefined).trim();
}

test("0024: índice keyset existe con orden descendente", { skip: gated }, async () => {
  const p = await pool();
  const { rows } = await p.query<{ indexdef: string }>(
    `SELECT indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'conversations' AND indexname = $1`,
    [INDEX_NAME],
  );
  assert.equal(rows.length, 1);
  assert.match(rows[0].indexdef, /\(created_at DESC, id DESC\)/);
});

test("0024: down elimina el índice y up lo recrea", { skip: gated }, async () => {
  const p = await pool();
  await withTestTransaction(p, async (c) => {
    await c.query(migrationSection("down"));
    const afterDown = await c.query(
      `SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = $1`,
      [INDEX_NAME],
    );
    assert.equal(afterDown.rowCount, 0);

    await c.query(migrationSection("up"));
    const afterUp = await c.query(
      `SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = $1`,
      [INDEX_NAME],
    );
    assert.equal(afterUp.rowCount, 1);
  });
});
