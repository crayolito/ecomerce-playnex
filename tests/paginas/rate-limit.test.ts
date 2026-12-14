import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { ERROR_HTTP_STATUS, RATE_LIMITED, defaultTitleForCode } from "../../src/lib/errors/codes.ts";
import { BusinessError, toProblemResponse } from "../../src/lib/errors/problem.ts";
import { toActionError } from "../../src/lib/errors/action-error.ts";
import { resetRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import type { SecurityEvent } from "../../src/lib/log/security-event.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import {
  contentPageCommands,
  signContentImageUpload,
} from "../../src/features/admin/data/content-pages-commands.ts";

test("U-22/AC-PG-20 copy y contrato HTTP de RATE_LIMITED", () => {
  assert.equal(ERROR_HTTP_STATUS[RATE_LIMITED], 429);
  assert.equal(defaultTitleForCode(RATE_LIMITED), "Demasiadas solicitudes");
  const error = new BusinessError(RATE_LIMITED, undefined, undefined, undefined, 42);
  const response = toProblemResponse(error);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "42");
  const shape = toActionError(error);
  assert.equal(shape.ok, false);
  assert.equal(shape.error.code, RATE_LIMITED);
  assert.equal(shape.error.retryAfterSec, 42);
});

let sharedPool: Pool | null = null;
let schemaReady = false;

async function testPool(): Promise<Pool> {
  if (sharedPool) return sharedPool;
  const raw = resolveTestDatabaseUrl();
  assert.ok(raw);
  const url = new URL(raw);
  if (!url.searchParams.has("sslmode")) url.searchParams.set("sslmode", "disable");
  if (!schemaReady) {
    ensureSchemaOnce(url.toString());
    schemaReady = true;
  }
  sharedPool = (await openHarnessPool(url.toString())) as Pool;
  return sharedPool;
}

after(async () => {
  await sharedPool?.end();
});

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT rate_limit");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT rate_limit");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT rate_limit");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

test("U-22/AC-PG-20 PG real: 31ª mutación y 31ª firma en 60 s → RATE_LIMITED 429 con retryAfterSec", async (t) => {
  if (!isHappyPathAvailable()) {
    t.skip("PG no disponible");
    return;
  }
  const savedEnv = {
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
  };
  try {
    await withTestTransaction(await testPool(), async (c) => {
      const admin = await c.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, role) VALUES ($1, 'x', 'admin') RETURNING id`,
        [`admin-${randomUUID()}@test.local`],
      );
      const adminId = admin.rows[0]!.id;
      const key = `admin:mutation:${adminId}`;
      resetRateLimit(key);
      const security: SecurityEvent[] = [];
      const fixedNow = new Date("2026-12-14T12:00:00.000Z");
      const session: SessionDTO = { userId: adminId, role: "admin" };
      const deps: AdminDeps = {
        getSession: async () => session,
        getIp: async () => "203.0.113.7",
        pool: savepointPool(c),
        invalidate: () => {},
        clock: { now: () => fixedNow },
        securitySink: (event) => security.push(event),
      };
      const commands = contentPageCommands(deps);

      const slug = `limit-${randomUUID().slice(0, 8)}`;
      const created = await commands.createPage({ title: "Límite", slug });
      assert.ok(created.ok);
      const id = created.data.id;
      for (let i = 0; i < 29; i += 1) {
        const saved = await commands.saveDraft({
          id,
          title: "Límite",
          html: `<p>v${i + 2}</p>`,
          expectedVersion: i + 1,
        });
        assert.ok(saved.ok, `save ${i + 1}`);
      }
      const limitedSave = await commands.saveDraft({ id, title: "Límite", html: "<p>31</p>", expectedVersion: 30 });
      assert.equal(limitedSave.ok ? "" : limitedSave.error.code, RATE_LIMITED);
      if (!limitedSave.ok) {
        assert.equal(limitedSave.error.retryAfterSec, 60);
        assert.equal(typeof limitedSave.error.correlationId, "string");
      }
      const row = await c.query<{ version: number; html: string }>(
        `SELECT version, html FROM content_pages WHERE id = $1`,
        [id],
      );
      assert.deepEqual(row.rows[0], { version: 30, html: "<p>v30</p>" });
      const audits = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM audit_log WHERE entity_id = $1`,
        [id],
      );
      assert.equal(audits.rows[0]!.n, 30, "create + 29 saves, sin audit de la 31ª");
      const lastSecurity = security.at(-1);
      assert.ok(lastSecurity);
      assert.equal(lastSecurity.event, "rate_limited");
      assert.equal(lastSecurity.action, "content.page.save_draft");
      assert.equal(lastSecurity.userId, adminId);
      assert.equal(lastSecurity.ip, "203.0.113.7");
      assert.equal(lastSecurity.at, fixedNow.toISOString());

      resetRateLimit(key);
      process.env.CLOUDINARY_CLOUD_NAME = "demo-cloud";
      process.env.CLOUDINARY_API_KEY = "123456";
      process.env.CLOUDINARY_API_SECRET = "test-secret";
      for (let i = 0; i < 30; i += 1) {
        const signed = await signContentImageUpload(deps, {});
        assert.ok(signed.ok, `sign ${i + 1}`);
      }
      const limitedSign = await signContentImageUpload(deps, {});
      assert.equal(limitedSign.ok ? "" : limitedSign.error.code, RATE_LIMITED);
      if (!limitedSign.ok) {
        assert.equal(limitedSign.error.retryAfterSec, 60);
        assert.equal("signature" in limitedSign.error, false);
      }
      const signAudits = await c.query<{ after: Record<string, unknown> }>(
        `SELECT after FROM audit_log
         WHERE actor_user_id = $1 AND action = 'content.image.sign' ORDER BY id`,
        [adminId],
      );
      assert.equal(signAudits.rows.length, 30);
      assert.equal(JSON.stringify(signAudits.rows.map((item) => item.after)).includes("test-secret"), false);
      assert.ok(signAudits.rows.every((item) => !("signature" in item.after)));
      const signSecurity = security.at(-1);
      assert.equal(signSecurity?.event, "rate_limited");
      assert.equal(signSecurity?.action, "content.image.sign");
    });
  } finally {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
