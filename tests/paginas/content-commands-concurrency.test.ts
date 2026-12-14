import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  createEphemeralTestDatabase, dropEphemeralTestDatabase, isHappyPathAvailable, openHarnessPool,
} from "../../scripts/pg-test-harness.mjs";
import { PAGE_CONFLICT } from "../../src/lib/errors/codes.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { contentPageCommands } from "../../src/features/admin/data/content-pages-commands.ts";

const available = isHappyPathAvailable();
let pool: Pool | null = null;
let dbUrl: string | null = null;
let admin: SessionDTO;

async function barrier(n: number): Promise<() => Promise<void>> {
  let arrived = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  return async () => {
    arrived += 1;
    if (arrived >= n) release();
    await gate;
  };
}

function depsFor(session: SessionDTO, wait?: () => Promise<void>, skipCalls = 0): AdminDeps {
  let calls = 0;
  return {
    getSession: async () => {
      calls += 1;
      if (wait && calls > skipCalls) await wait();
      return session;
    },
    getIp: async () => null,
    pool: pool!,
    invalidate: () => {},
    securitySink: () => {},
  };
}

before(async () => {
  if (!available) return;
  const created = await createEphemeralTestDatabase("pagesconc");
  dbUrl = created.url;
  pool = await openHarnessPool(dbUrl);
  const userId = randomUUID();
  await pool.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`]);
  resetRateLimit(`admin:mutation:${userId}`);
  admin = { userId, role: "admin" };
});

after(async () => {
  if (pool) await pool.end();
  if (dbUrl) await dropEphemeralTestDatabase(dbUrl);
});

test("U-14 concurrencia real save N=2: 1 ok, 1 PAGE_CONFLICT, 1 audit y estado ganador", { skip: !available }, async () => {
  const cmds = contentPageCommands(depsFor(admin));
  const page = await cmds.createPage({ title: "C", slug: "conc-save" });
  assert.ok(page.ok);
  const base = await cmds.saveDraft({ id: page.data.id, title: "C", html: "<p>base</p>", expectedVersion: 1 });
  assert.ok(base.ok);

  const wait = await barrier(2);
  const concurrent = contentPageCommands(depsFor(admin, wait));
  const results = await Promise.all([
    concurrent.saveDraft({ id: page.data.id, title: "C", html: "<p>A</p>", expectedVersion: 2 }),
    concurrent.saveDraft({ id: page.data.id, title: "C", html: "<p>B</p>", expectedVersion: 2 }),
  ]);
  const winners = results.filter((r) => r.ok);
  const losers = results.filter((r) => !r.ok);
  assert.equal(winners.length, 1);
  assert.equal(losers.length, 1);
  assert.equal(losers[0]!.ok ? "" : losers[0]!.error.code, PAGE_CONFLICT);
  const winner = winners[0]!;
  assert.ok(winner.ok);
  const row = await pool!.query<{ html: string; version: number }>(
    `SELECT html, version FROM content_pages WHERE id = $1`, [page.data.id]);
  assert.equal(row.rows[0]!.version, 3);
  assert.equal(row.rows[0]!.html, winner.data.html);
  const audits = await pool!.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM audit_log
      WHERE entity_type = 'content_page' AND entity_id = $1 AND action = 'content.page.save_draft'`,
    [page.data.id]);
  assert.equal(audits.rows[0]!.n, 2); // base + ganadora; la perdedora no audita
});

test("U-14 concurrencia real publish N=4: 1 ok, N-1 PAGE_CONFLICT, 1 snapshot y 1 audit", { skip: !available }, async () => {
  const cmds = contentPageCommands(depsFor(admin));
  const page = await cmds.createPage({ title: "P", slug: "conc-publish" });
  assert.ok(page.ok);
  const saved = await cmds.saveDraft({ id: page.data.id, title: "P", html: "<p>pub</p>", expectedVersion: 1 });
  assert.ok(saved.ok);

  const wait = await barrier(4);
  // El publish hace 2 lecturas de sesión: pre-chequeo no-op (runAdminRead) y mutación.
  // La barrera solo sincroniza la entrada a la TX para que los 4 compitan por el lock.
  const concurrent = contentPageCommands(depsFor(admin, wait, 1));
  const results = await Promise.all([
    concurrent.publish({ id: page.data.id, expectedVersion: 2 }),
    concurrent.publish({ id: page.data.id, expectedVersion: 2 }),
    concurrent.publish({ id: page.data.id, expectedVersion: 2 }),
    concurrent.publish({ id: page.data.id, expectedVersion: 2 }),
  ]);
  const winners = results.filter((r) => r.ok);
  assert.equal(winners.length, 1);
  const winner = winners[0]!;
  assert.ok(winner.ok);
  assert.equal(winner.data.noop, false);
  for (const loser of results.filter((r) => !r.ok)) {
    assert.equal(loser.ok ? "" : loser.error.code, PAGE_CONFLICT);
  }
  const snaps = await pool!.query(
    `SELECT 1 FROM content_page_versions WHERE page_id = $1`, [page.data.id]);
  assert.equal(snaps.rowCount, 1);
  const audits = await pool!.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM audit_log
      WHERE entity_type = 'content_page' AND entity_id = $1 AND action = 'content.page.publish'`,
    [page.data.id]);
  assert.equal(audits.rows[0]!.n, 1);
  const state = await pool!.query<{ status: string; version: number }>(
    `SELECT status, version FROM content_pages WHERE id = $1`, [page.data.id]);
  assert.deepEqual(state.rows[0], { status: "published", version: 2 });
});
