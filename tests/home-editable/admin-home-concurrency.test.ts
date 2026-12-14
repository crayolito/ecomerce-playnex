import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { DEFAULT_HOME_CONTENT } from "../../data/home-editable";
import type { HomeContent } from "../../data/home-editable.types";
import { seedHomeEditable } from "../../scripts/seed-home-editable.mts";
import { publishHome, saveHomeDraft } from "../../src/features/admin/data/home";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation";
import { HOME_CONFLICT } from "../../src/lib/errors/codes";
import type { SessionDTO } from "../../src/lib/session/types";

async function setup() {
  if (!process.env.DATABASE_URL_TEST) return null;
  const harness = await import("../../scripts/pg-test-harness.mjs");
  if (!harness.isHappyPathAvailable()) return null;
  const { url } = await harness.createEphemeralTestDatabase("adminhomeconc");
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  const poolTwo = new pg.Pool({ connectionString: url, max: 1 });
  await seedHomeEditable(pool);
  const userId = randomUUID();
  await pool.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  const session: SessionDTO = { userId, role: "admin" };
  const depsFor = (p: pg.Pool): AdminDeps => ({
    getSession: async () => session,
    getIp: async () => "203.0.113.11",
    pool: p,
    invalidate: () => {},
    securitySink: () => {},
  });
  return {
    pool,
    poolTwo,
    depsOne: depsFor(pool),
    depsTwo: depsFor(poolTwo),
  };
}

test("T-19 concurrencia: dos saves y save vs publish dejan un ganador y un 409", async () => {
  const h = await setup();
  if (!h) return;
  try {
    const content = structuredClone(DEFAULT_HOME_CONTENT) as HomeContent;
    const saves = await Promise.all([
      saveHomeDraft(h.depsOne, { content, revision: 1 }),
      saveHomeDraft(h.depsTwo, { content, revision: 1 }),
    ]);
    const winners = saves.filter((r) => r.ok);
    const losers = saves.filter((r) => !r.ok);
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 1);
    if (!losers[0].ok) assert.equal(losers[0].error.code, HOME_CONFLICT);
    const rev = await h.pool.query<{ revision: number }>(
      `SELECT revision FROM page_versions WHERE status = 'draft'`,
    );
    assert.equal(rev.rows[0].revision, 2, "solo un incremento");

    const contentTwo = structuredClone(content);
    contentTwo.chrome.header.promo = null;
    const saveForPublish = await saveHomeDraft(h.depsOne, { content: contentTwo, revision: 2 });
    assert.equal(saveForPublish.ok, true);

    const publishes = await Promise.all([
      publishHome(h.depsOne, { revision: 3 }),
      publishHome(h.depsTwo, { revision: 3 }),
    ]);
    assert.equal(publishes.filter((r) => r.ok).length, 1);
    const lostPublish = publishes.find((r) => !r.ok);
    assert.ok(lostPublish && !lostPublish.ok);
    if (lostPublish && !lostPublish.ok) assert.equal(lostPublish.error.code, HOME_CONFLICT);
    const versions = await h.pool.query<{ version: number; status: string }>(
      `SELECT version, status FROM page_versions ORDER BY version`,
    );
    assert.equal(versions.rows.filter((r) => r.status === "published").length, 1);
    assert.equal(versions.rows.length, 3);

    const raceSave = saveHomeDraft(h.depsOne, { content: contentTwo, revision: 1 });
    const racePublish = publishHome(h.depsTwo, { revision: 1 });
    const race = await Promise.all([raceSave, racePublish]);
    assert.equal(race.filter((r) => r.ok).length, 1);
    const loser = race.find((r) => !r.ok);
    assert.ok(loser && !loser.ok);
    if (loser && !loser.ok) assert.equal(loser.error.code, HOME_CONFLICT);
  } finally {
    await h.poolTwo.end();
    await h.pool.end();
  }
});
