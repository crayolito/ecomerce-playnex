/**
 * U-21 / AC-EM-02/03/04/05/08/09 — casos de uso del Admin (nivel 3, PG real).
 *
 * La validación es la del renderer con samples: los códigos llegan como
 * `VALIDATION_FAILED` con el campo, y `strictObject` corta campos de más antes
 * de tocar la DB. Publish/reset van por `runAdminMutation` (TX + audit).
 */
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
import {
  listEmailTemplates,
  publishTemplate,
  readEmailTemplate,
  readTemplateDraft,
  readTemplateVersion,
  resetTemplate,
  restoreTemplateVersion,
} from "../../src/features/admin/application/email-templates.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { defaultTemplateFor } from "../../src/lib/email/defaults.ts";
import { readEffectiveTemplate } from "../../src/lib/email/template-store.ts";
import type { EmailEventId } from "../../src/lib/email/types.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const available = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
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

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT email_usecases");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT email_usecases");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT email_usecases");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(client: PoolClient, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => null,
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role)
     VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  return { userId, role: "admin" };
}

function defaultDraft(eventId: EmailEventId): {
  subject: string;
  bodyText: string;
} {
  const fallback = defaultTemplateFor(eventId);
  return { subject: fallback.subject, bodyText: fallback.bodyText };
}

test("publish actualiza source a custom y reset vuelve al default (no-op la 2.ª vez)", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const deps = depsFor(c, await seedAdmin(c));
    const eventId = "cuenta.email_verify" as const;
    const draft = defaultDraft(eventId);

    const published = await publishTemplate(deps, {
      eventId,
      subject: "Verifica tu correo {{fullName}}",
      bodyText: draft.bodyText,
      expectedVersion: 0,
    });
    assert.ok(published.ok);
    assert.deepEqual(published.data, { eventId, version: 1, source: "custom" });
    assert.equal((await readEffectiveTemplate(c, eventId)).source, "custom");

    const reset = await resetTemplate(deps, { eventId, expectedVersion: 1 });
    assert.ok(reset.ok);
    assert.deepEqual(reset.data, { eventId, version: 2, source: "default" });
    const effective = await readEffectiveTemplate(c, eventId);
    assert.equal(effective.source, "default");
    assert.equal(effective.version, 2);

    const again = await resetTemplate(deps, { eventId, expectedVersion: 2 });
    assert.ok(again.ok);
    assert.deepEqual(again.data, { eventId, version: 2, source: "default" });
    const history = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM email_template_versions WHERE template_key = $1`,
      [eventId],
    );
    assert.equal(history.rows[0]!.n, 2);
  });
});

test("VALIDATION_FAILED con field: subject vacío/201 y body vacío/20001", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const deps = depsFor(c, await seedAdmin(c));
    const eventId = "cuenta.password_reset" as const;
    const draft = defaultDraft(eventId);

    const cases: { raw: Record<string, unknown>; field: string }[] = [
      { raw: { eventId, subject: "   ", bodyText: draft.bodyText, expectedVersion: 0 }, field: "subject" },
      { raw: { eventId, subject: "x".repeat(201), bodyText: draft.bodyText, expectedVersion: 0 }, field: "subject" },
      { raw: { eventId, subject: draft.subject, bodyText: "   ", expectedVersion: 0 }, field: "bodyText" },
      { raw: { eventId, subject: draft.subject, bodyText: "x".repeat(20_001), expectedVersion: 0 }, field: "bodyText" },
    ];
    for (const item of cases) {
      const result = await publishTemplate(deps, item.raw);
      assert.ok(!result.ok, `${item.field} debía fallar`);
      assert.equal(result.error.code, "VALIDATION_FAILED");
      assert.ok(result.error.fields?.[item.field], `falta field ${item.field}`);
    }
  });
});

test("errores del renderer llegan como VALIDATION_FAILED con field", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const deps = depsFor(c, await seedAdmin(c));
    const eventId = "cuenta.email_verify" as const;

    const unknown = await publishTemplate(deps, {
      eventId,
      subject: "Hola",
      bodyText: "Cuerpo con {{variableInventada}}",
      expectedVersion: 0,
    });
    assert.ok(!unknown.ok);
    assert.deepEqual(unknown.error.fields, { bodyText: ["UNKNOWN_VARIABLE"] });

    const missing = await publishTemplate(deps, {
      eventId,
      subject: "Hola {{fullName}}",
      bodyText: "Cuerpo sin el enlace obligatorio",
      expectedVersion: 0,
    });
    assert.ok(!missing.ok);
    assert.deepEqual(missing.error.fields, { bodyText: ["MISSING_REQUIRED_IN_BODY"] });
  });
});

test("strictObject rechaza campos de más (to/version/html)", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const deps = depsFor(c, await seedAdmin(c));
    const eventId = "cuenta.google_only" as const;
    const draft = defaultDraft("cuenta.email_verify");

    for (const extra of [{ to: "otro@test.local" }, { version: 2 }, { html: "<p>x</p>" }]) {
      const result = await publishTemplate(deps, {
        eventId,
        subject: draft.subject,
        bodyText: draft.bodyText,
        expectedVersion: 0,
        ...extra,
      });
      assert.ok(!result.ok);
      assert.equal(result.error.code, "VALIDATION_FAILED");
      assert.deepEqual(result.error.fields, { _: ["unrecognized_keys"] });
    }
  });
});

test("listEmailTemplates: 8 eventos y solo el booleano de SMTP", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const result = await listEmailTemplates(depsFor(c, await seedAdmin(c)));
    assert.ok(result.ok);
    assert.equal(result.data.templates.length, 8);
    assert.equal(typeof result.data.smtpConfigured, "boolean");
    assert.deepEqual(
      Object.keys(result.data).sort(),
      ["smtpConfigured", "templates"],
    );
  });
});

test("readEmailTemplate incluye historial y readTemplateVersion valida la versión", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const deps = depsFor(c, await seedAdmin(c));
    const eventId = "pedido.manual_pendiente" as const;
    const draft = defaultDraft(eventId);
    const published = await publishTemplate(deps, {
      eventId,
      subject: "Pedido {{orderCode}}",
      bodyText: draft.bodyText,
      expectedVersion: 0,
    });
    assert.ok(published.ok);

    const detail = await readEmailTemplate(deps, eventId);
    assert.ok(detail.ok);
    assert.equal(detail.data.version, 1);
    assert.equal(detail.data.history.length, 1);
    assert.equal(detail.data.history[0]?.changeKind, "publish");

    const version = await readTemplateVersion(deps, { eventId, version: 1 });
    assert.ok(version.ok);
    assert.equal(version.data.templateKey, eventId);

    const missing = await readTemplateVersion(deps, { eventId, version: 99 });
    assert.ok(!missing.ok);
    assert.equal(missing.error.code, "RESOURCE_NOT_FOUND");

    const invalid = await readTemplateVersion(deps, { eventId, version: 0 });
    assert.ok(!invalid.ok);
    assert.equal(invalid.error.code, "VALIDATION_FAILED");
  });
});

test("readTemplateDraft no toca la DB y devuelve el default", () => {
  const draft = readTemplateDraft("cuenta.account_exists");
  const fallback = defaultTemplateFor("cuenta.account_exists");
  assert.deepEqual(draft, {
    subject: fallback.subject,
    bodyText: fallback.bodyText,
    source: "default",
    version: 0,
  });
});

type RestoredHistoryRow = {
  version: number;
  change_kind: string;
  restored_from_version: number | null;
  subject: string;
};

async function historyRows(
  c: PoolClient,
  eventId: EmailEventId,
): Promise<RestoredHistoryRow[]> {
  const result = await c.query<RestoredHistoryRow>(
    `SELECT version, change_kind, restored_from_version, subject
       FROM email_template_versions
      WHERE template_key = $1
      ORDER BY version ASC`,
    [eventId],
  );
  return result.rows;
}

test("restore publica el snapshot como versión nueva con restored_from_version", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const deps = depsFor(c, await seedAdmin(c));
    const eventId = "pagos.refund_state" as const;

    const first = await publishTemplate(deps, {
      eventId,
      subject: "Actualización de tu reembolso",
      bodyText: "Estado: {{status}} (pedido {{orderCode}}).",
      expectedVersion: 0,
    });
    assert.ok(first.ok);
    const second = await publishTemplate(deps, {
      eventId,
      subject: "Actualización de tu reembolso v2",
      bodyText: "Estado v2: {{status}} (pedido {{orderCode}}).",
      expectedVersion: first.data.version,
    });
    assert.ok(second.ok);

    const restored = await restoreTemplateVersion(deps, {
      eventId,
      version: first.data.version,
      expectedVersion: second.data.version,
    });
    assert.ok(restored.ok);
    assert.deepEqual(restored.data, {
      eventId,
      version: second.data.version + 1,
      source: "custom",
      restoredFromVersion: first.data.version,
    });

    // La fila activa queda con el snapshot restaurado, no con el último publish.
    const effective = await readEffectiveTemplate(c, eventId);
    assert.equal(effective.source, "custom");
    assert.equal(effective.version, second.data.version + 1);
    assert.equal(effective.subject, "Actualización de tu reembolso");
    assert.equal(effective.bodyText, "Estado: {{status}} (pedido {{orderCode}}).");

    // Append-only: las versiones viejas quedan intactas y la nueva apunta a la restaurada.
    assert.deepEqual(await historyRows(c, eventId), [
      {
        version: 1,
        change_kind: "publish",
        restored_from_version: null,
        subject: "Actualización de tu reembolso",
      },
      {
        version: 2,
        change_kind: "publish",
        restored_from_version: null,
        subject: "Actualización de tu reembolso v2",
      },
      {
        version: 3,
        change_kind: "publish",
        restored_from_version: 1,
        subject: "Actualización de tu reembolso",
      },
    ]);
  });
});

test("restore con expectedVersion viejo ⇒ TEMPLATE_CONFLICT y no escribe", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const deps = depsFor(c, await seedAdmin(c));
    const eventId = "cuenta.google_only" as const;
    const draft = defaultDraft(eventId);

    const published = await publishTemplate(deps, {
      eventId,
      subject: draft.subject,
      bodyText: draft.bodyText,
      expectedVersion: 0,
    });
    assert.ok(published.ok);

    const historyBefore = await historyRows(c, eventId);
    const conflict = await restoreTemplateVersion(deps, {
      eventId,
      version: published.data.version,
      expectedVersion: published.data.version + 1,
    });
    assert.ok(!conflict.ok);
    assert.equal(conflict.error.code, "TEMPLATE_CONFLICT");

    assert.deepEqual(await historyRows(c, eventId), historyBefore);
    const effective = await readEffectiveTemplate(c, eventId);
    assert.equal(effective.version, published.data.version);
  });
});

test("restore de una versión inexistente ⇒ RESOURCE_NOT_FOUND sin escribir", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const deps = depsFor(c, await seedAdmin(c));
    const eventId = "cuenta.email_verify" as const;
    const draft = defaultDraft(eventId);

    const published = await publishTemplate(deps, {
      eventId,
      subject: draft.subject,
      bodyText: draft.bodyText,
      expectedVersion: 0,
    });
    assert.ok(published.ok);

    const missing = await restoreTemplateVersion(deps, {
      eventId,
      version: 999,
      expectedVersion: published.data.version,
    });
    assert.ok(!missing.ok);
    assert.equal(missing.error.code, "RESOURCE_NOT_FOUND");

    assert.equal((await historyRows(c, eventId)).length, 1);
    assert.equal((await readEffectiveTemplate(c, eventId)).version, published.data.version);
  });
});
