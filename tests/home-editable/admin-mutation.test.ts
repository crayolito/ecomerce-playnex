import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { z } from "zod";
import {
  auditBeforeAfter,
  AdminValidationError,
  runAdminMutation,
  type AdminDeps,
} from "../../src/features/admin/data/admin-mutation";
import {
  CATALOG_CONFLICT,
  CATALOG_UNAVAILABLE,
  HOME_CONFLICT,
  HOME_INVALID,
  HOME_UPLOAD_UNAVAILABLE,
  VALIDATION_FAILED,
} from "../../src/lib/errors/codes";
import { BusinessError } from "../../src/lib/errors/problem";
import type { SessionDTO } from "../../src/lib/session/types";

async function pgHarness() {
  if (!process.env.DATABASE_URL_TEST) return null;
  const harness = await import("../../scripts/pg-test-harness.mjs");
  if (!harness.isHappyPathAvailable()) return null;
  const { url: dbUrl } = await harness.createEphemeralTestDatabase("adminmut");
  const pg = await import("pg");
  const pool = new pg.Pool({ connectionString: dbUrl, max: 2 });
  const userId = randomUUID();
  await pool.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  const deps = (overrides: Partial<AdminDeps> = {}): AdminDeps => ({
    getSession: async () => ({ userId, role: "admin" }) as SessionDTO,
    getIp: async () => "203.0.113.7",
    pool,
    invalidate: () => {},
    securitySink: () => {},
    ...overrides,
  });
  return { pool, deps, userId };
}

test("T-18 defaults preservan catálogo y home configura HOME_INVALID/HOME_CONFLICT", async () => {
  const h = await pgHarness();
  if (!h) return;
  try {
    const baseSpec = {
      action: "catalog.test.validation",
      entityType: "product",
      invalidate: null,
      schema: z.object({ name: z.string().min(1) }),
      mutate: async () => ({ entityId: null, before: null, after: null, data: "ok" }),
    };
    const invalidDefault = await runAdminMutation(h.deps(), { name: "" }, baseSpec);
    assert.equal(invalidDefault.ok, false);
    if (!invalidDefault.ok) {
      assert.equal(invalidDefault.error.code, VALIDATION_FAILED);
      assert.ok(invalidDefault.error.fields?.name);
    }

    const invalidHome = await runAdminMutation(
      h.deps(),
      { name: "" },
      { ...baseSpec, action: "home.test.invalid", errorCodes: { validation: HOME_INVALID } },
    );
    assert.equal(invalidHome.ok, false);
    if (!invalidHome.ok) {
      assert.equal(invalidHome.error.code, HOME_INVALID);
      assert.ok(invalidHome.error.fields?.name);
    }

    const conflictDefault = await runAdminMutation(
      h.deps(),
      { name: "ok" },
      {
        ...baseSpec,
        action: "catalog.test.conflict",
        mutate: async () => {
          throw Object.assign(new Error("dup"), { code: "23505" });
        },
      },
    );
    assert.equal(conflictDefault.ok, false);
    if (!conflictDefault.ok) assert.equal(conflictDefault.error.code, CATALOG_CONFLICT);

    const conflictHome = await runAdminMutation(
      h.deps(),
      { name: "ok" },
      {
        ...baseSpec,
        action: "home.test.conflict",
        errorCodes: { conflict: HOME_CONFLICT, unavailable: HOME_UPLOAD_UNAVAILABLE },
        mutate: async () => {
          throw Object.assign(new Error("dup"), { code: "23505" });
        },
      },
    );
    assert.equal(conflictHome.ok, false);
    if (!conflictHome.ok) assert.equal(conflictHome.error.code, HOME_CONFLICT);

    const failDefault = await runAdminMutation(
      h.deps(),
      { name: "ok" },
      {
        ...baseSpec,
        action: "catalog.test.unavailable",
        mutate: async () => {
          throw new Error("boom");
        },
      },
    );
    assert.equal(failDefault.ok, false);
    if (!failDefault.ok) assert.equal(failDefault.error.code, CATALOG_UNAVAILABLE);

    const failHome = await runAdminMutation(
      h.deps(),
      { name: "ok" },
      {
        ...baseSpec,
        action: "home.test.unavailable",
        errorCodes: { unavailable: HOME_UPLOAD_UNAVAILABLE },
        mutate: async () => {
          throw new Error("boom");
        },
      },
    );
    assert.equal(failHome.ok, false);
    if (!failHome.ok) assert.equal(failHome.error.code, HOME_UPLOAD_UNAVAILABLE);

    // Precheck puede emitir su propio código de dominio.
    const precheckHome = await runAdminMutation(
      h.deps(),
      { name: "ok" },
      {
        ...baseSpec,
        action: "home.test.precheck",
        precheck: () => {
          throw new AdminValidationError({ price: ["forbidden"] }, HOME_INVALID);
        },
      },
    );
    assert.equal(precheckHome.ok, false);
    if (!precheckHome.ok) {
      assert.equal(precheckHome.error.code, HOME_INVALID);
      assert.deepEqual(precheckHome.error.fields, { price: ["forbidden"] });
    }

    // BusinessError propio (409 de dominio) se propaga tal cual.
    const domainError = await runAdminMutation(
      h.deps(),
      { name: "ok" },
      {
        ...baseSpec,
        action: "home.test.domain",
        mutate: async () => {
          throw new BusinessError(HOME_CONFLICT);
        },
      },
    );
    assert.equal(domainError.ok, false);
    if (!domainError.ok) assert.equal(domainError.error.code, HOME_CONFLICT);
  } finally {
    await h.pool.end();
  }
});

test("T-18 afterCommit corre tras COMMIT, no rompe la respuesta si lanza y audit queda en TX", async () => {
  const h = await pgHarness();
  if (!h) return;
  try {
    const action = `home.test.after_${randomUUID()}`;
    let afterCalled = 0;
    let committedBeforeAfter = false;
    const result = await runAdminMutation(
      h.deps(),
      { name: "ok" },
      {
        action,
        entityType: "storefront_page",
        invalidate: null,
        schema: z.object({ name: z.string() }),
        mutate: async () => ({
          entityId: "page-1",
          before: null,
          after: { version: 1 },
          data: "saved",
        }),
        afterCommit: () => {
          afterCalled += 1;
          committedBeforeAfter = true;
        },
      },
    );
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.data, "saved");
    assert.equal(afterCalled, 1);
    assert.equal(committedBeforeAfter, true);
    const audit = await h.pool.query(
      `SELECT action, entity_type, entity_id FROM audit_log WHERE action = $1`,
      [action],
    );
    assert.equal(audit.rowCount, 1);
    assert.equal(audit.rows[0].entity_type, "storefront_page");

    const failing = await runAdminMutation(
      h.deps(),
      { name: "ok" },
      {
        action: `${action}.fail`,
        entityType: "storefront_page",
        invalidate: null,
        schema: z.object({ name: z.string() }),
        mutate: async () => ({
          entityId: "page-1",
          before: null,
          after: null,
          data: "saved",
        }),
        afterCommit: () => {
          throw new Error("revalidate falló");
        },
      },
    );
    assert.equal(failing.ok, true, "un fallo de afterCommit no reporta fallo del write");
    const auditFail = await h.pool.query(
      `SELECT count(*)::int AS n FROM audit_log WHERE action = $1`,
      [`${action}.fail`],
    );
    assert.equal(auditFail.rows[0].n, 1);

    // 422/409 no dejan audit.
    const rejected = await runAdminMutation(
      h.deps(),
      { name: "" },
      {
        action: `${action}.invalid`,
        entityType: "storefront_page",
        invalidate: null,
        schema: z.object({ name: z.string().min(1) }),
        errorCodes: { validation: HOME_INVALID },
        mutate: async () => ({
          entityId: "page-1",
          before: null,
          after: null,
          data: "never",
        }),
      },
    );
    assert.equal(rejected.ok, false);
    const rejectedAudit = await h.pool.query(
      `SELECT count(*)::int AS n FROM audit_log WHERE action = $1`,
      [`${action}.invalid`],
    );
    assert.equal(rejectedAudit.rows[0].n, 0);
  } finally {
    await h.pool.end();
  }
});

test("T-18 auditBeforeAfter devuelve shape acotado sin contenido completo", () => {
  const summary = auditBeforeAfter({
    version: 3,
    revision: 2,
    contentHash: "a".repeat(64),
    sections: ["hero", "promotions", "why_us", "payments"],
  });
  assert.deepEqual(summary, {
    version: 3,
    revision: 2,
    contentHash: "a".repeat(64),
    sections: ["hero", "promotions", "why_us", "payments"],
  });
  assert.deepEqual(Object.keys(summary).sort(), [
    "contentHash",
    "revision",
    "sections",
    "version",
  ]);
});
