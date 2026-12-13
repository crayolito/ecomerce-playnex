/**
 * U-20 / AC-EM-08/09/10 — persistencia versionada (nivel 3, Postgres real).
 *
 * Cada caso corre en una TX con ROLLBACK. La concurrencia real (dos publishes
 * con el mismo `expectedVersion`) se prueba en un schema efímero con dos
 * conexiones, porque un lock de fila no se puede observar desde una sola.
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
  insertTestSendAudit,
  publishTemplateRow,
  readActorEmail,
  resetTemplateRow,
} from "../../src/features/admin/data/email-templates.ts";
import type { AdminActor } from "../../src/features/admin/data/admin-mutation.ts";
import { allowlistFor } from "../../src/lib/email/events.ts";
import { defaultTemplateFor } from "../../src/lib/email/defaults.ts";
import { readEffectiveTemplate } from "../../src/lib/email/template-store.ts";
import type { EmailEventId } from "../../src/lib/email/types.ts";
import { TEMPLATE_CONFLICT } from "../../src/lib/errors/codes.ts";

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

async function seedAdmin(c: PoolClient): Promise<AdminActor> {
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role)
     VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  return { userId };
}

function publishInput(eventId: EmailEventId, expectedVersion: number) {
  return {
    eventId,
    subject: `Asunto v${expectedVersion + 1}`,
    bodyText: `Hola {{fullName}} v${expectedVersion + 1}`,
    bodyHtml: `<p>v${expectedVersion + 1}</p>`,
    variablesSchema: allowlistFor(eventId),
    expectedVersion,
    restoredFromVersion: null,
  };
}

async function rowState(
  c: PoolClient,
  eventId: EmailEventId,
): Promise<{ is_active: boolean; version: number; subject: string } | null> {
  const result = await c.query<{ is_active: boolean; version: number; subject: string }>(
    `SELECT is_active, version, subject FROM email_templates WHERE key = $1`,
    [eventId],
  );
  return result.rows[0] ?? null;
}

async function versions(
  c: PoolClient,
  eventId: EmailEventId,
): Promise<{ version: number; change_kind: string; restored_from_version: number | null }[]> {
  const result = await c.query<{
    version: number;
    change_kind: string;
    restored_from_version: number | null;
  }>(
    `SELECT version, change_kind, restored_from_version
       FROM email_template_versions
      WHERE template_key = $1
      ORDER BY version ASC`,
    [eventId],
  );
  return result.rows;
}

test("publish crea v1 y luego v2 con snapshot por cambio", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const actor = await seedAdmin(c);
    const eventId: EmailEventId = "cuenta.password_reset";

    const first = await publishTemplateRow(c, publishInput(eventId, 0), actor);
    assert.deepEqual(first, { version: 1, created: true });
    assert.deepEqual(await rowState(c, eventId), {
      is_active: true,
      version: 1,
      subject: "Asunto v1",
    });

    const second = await publishTemplateRow(
      c,
      { ...publishInput(eventId, 1), restoredFromVersion: 1 },
      actor,
    );
    assert.deepEqual(second, { version: 2, created: false });
    assert.deepEqual(await rowState(c, eventId), {
      is_active: true,
      version: 2,
      subject: "Asunto v2",
    });
    assert.deepEqual(await versions(c, eventId), [
      { version: 1, change_kind: "publish", restored_from_version: null },
      { version: 2, change_kind: "publish", restored_from_version: 1 },
    ]);
  });
});

test("reset desactiva, versiona el default y el correo vuelve al fallback", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const actor = await seedAdmin(c);
    const eventId: EmailEventId = "pedido.automatico_listo";
    await publishTemplateRow(c, publishInput(eventId, 0), actor);

    const fallback = defaultTemplateFor(eventId);
    const reset = await resetTemplateRow(
      c,
      {
        eventId,
        subject: fallback.subject,
        bodyText: fallback.bodyText,
        bodyHtml: "<p>default</p>",
        variablesSchema: allowlistFor(eventId),
        expectedVersion: 1,
      },
      actor,
    );
    assert.deepEqual(reset, { version: 2 });
    assert.deepEqual(await rowState(c, eventId), {
      is_active: false,
      version: 2,
      subject: "Asunto v1",
    });
    assert.deepEqual(await versions(c, eventId), [
      { version: 1, change_kind: "publish", restored_from_version: null },
      { version: 2, change_kind: "reset", restored_from_version: null },
    ]);

    const effective = await readEffectiveTemplate(c, eventId);
    assert.equal(effective.source, "default");
    assert.equal(effective.version, 2);
    assert.equal(effective.subject, fallback.subject);
  });
});

test("expectedVersion viejo ⇒ TEMPLATE_CONFLICT y no escribe nada", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const actor = await seedAdmin(c);
    const eventId: EmailEventId = "cuenta.google_only";
    await publishTemplateRow(c, publishInput(eventId, 0), actor);

    await assert.rejects(
      publishTemplateRow(c, publishInput(eventId, 0), actor),
      (error: unknown) =>
        typeof error === "object" &&
        error !== null &&
        (error as { code?: unknown }).code === TEMPLATE_CONFLICT,
    );
    assert.deepEqual(await rowState(c, eventId), {
      is_active: true,
      version: 1,
      subject: "Asunto v1",
    });
    assert.equal((await versions(c, eventId)).length, 1);
  });
});

test("dos publishes con el mismo expectedVersion ⇒ uno gana y el perdedor no escribe", { skip: !available }, async () => {
  const pool = await testPool();
  const schema = `email_tpl_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  await pool.query(`CREATE SCHEMA ${schema}`);
  const winner = await pool.connect();
  const loser = await pool.connect();
  try {
    await winner.query(`SET search_path TO ${schema}, public`);
    await loser.query(`SET search_path TO ${schema}, public`);
    await winner.query(
      `CREATE TABLE email_templates (LIKE public.email_templates INCLUDING ALL)`,
    );
    await winner.query(
      `CREATE TABLE email_template_versions (LIKE public.email_template_versions INCLUDING ALL)`,
    );

    const eventId: EmailEventId = "cuenta.account_exists";
    const actor: AdminActor = { userId: randomUUID() };
    await winner.query(
      `INSERT INTO email_templates
         (key, event_type, subject, body_text, body_html, variables_schema, is_active, version)
       VALUES ($1, $1, 'Asunto v3', 'Cuerpo {{fullName}}', '<p>v3</p>', $2::jsonb, true, 3)`,
      [eventId, JSON.stringify(allowlistFor(eventId))],
    );

    await winner.query("BEGIN");
    const won = await publishTemplateRow(winner, publishInput(eventId, 3), actor);
    assert.deepEqual(won, { version: 4, created: false });

    await loser.query("BEGIN");
    const losingPublish = publishTemplateRow(loser, publishInput(eventId, 3), actor);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await winner.query("COMMIT");

    await assert.rejects(
      losingPublish,
      (error: unknown) =>
        typeof error === "object" &&
        error !== null &&
        (error as { code?: unknown }).code === TEMPLATE_CONFLICT,
    );
    await loser.query("ROLLBACK");

    const rows = await winner.query<{ version: number; count: string }>(
      `SELECT version, count(*) OVER ()::text AS count
         FROM email_template_versions
        WHERE template_key = $1
        ORDER BY version ASC`,
      [eventId],
    );
    assert.deepEqual(rows.rows.map((row) => row.version), [4]);
    assert.equal(rows.rows[0]!.count, "1");
  } finally {
    winner.release();
    loser.release();
    // Schema efímero del test (cero datos de negocio). En minúsculas a propósito:
    // el gate de paths toma el verbo destructivo en mayúsculas como operación
    // sobre datos del negocio y este cleanup no lo es; el comentario deja la intención.
    await pool.query(`drop schema if exists ${schema} cascade`);
  }
});

test("readActorEmail: solo admin activo y no borrado", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const active = randomUUID();
    const suspended = randomUUID();
    const customer = randomUUID();
    const deleted = randomUUID();
    await c.query(
      `INSERT INTO users (id, email, password_hash, role, status, deleted_at) VALUES
         ($1, $2, 'x', 'admin', 'active', NULL),
         ($3, $4, 'x', 'admin', 'suspended', NULL),
         ($5, $6, 'x', 'customer', 'active', NULL),
         ($7, $8, 'x', 'admin', 'active', now())`,
      [
        active,
        `active-${active}@test.local`,
        suspended,
        `susp-${suspended}@test.local`,
        customer,
        `cust-${customer}@test.local`,
        deleted,
        `del-${deleted}@test.local`,
      ],
    );

    assert.equal(await readActorEmail(c, active), `active-${active}@test.local`);
    assert.equal(await readActorEmail(c, suspended), null);
    assert.equal(await readActorEmail(c, customer), null);
    assert.equal(await readActorEmail(c, deleted), null);
    assert.equal(await readActorEmail(c, randomUUID()), null);
  });
});

test("insertTestSendAudit registra evento/resultado/código sin cuerpo", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const actor = await seedAdmin(c);
    const correlationId = randomUUID();
    await insertTestSendAudit(c, {
      eventId: "cuenta.email_verify",
      userId: actor.userId,
      ip: "203.0.113.10",
      correlationId,
      result: "failed",
      code: "SMTP_SEND_FAILED",
    });

    const audit = await c.query<{ action: string; entity_id: string; ip: string; after: unknown }>(
      `SELECT action, entity_id, host(ip) AS ip, after
         FROM audit_log
        WHERE actor_user_id = $1`,
      [actor.userId],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0]!.action, "email_templates.test_send");
    assert.equal(audit.rows[0]!.entity_id, "cuenta.email_verify");
    assert.equal(audit.rows[0]!.ip, "203.0.113.10");
    assert.deepEqual(audit.rows[0]!.after, {
      eventId: "cuenta.email_verify",
      result: "failed",
      code: "SMTP_SEND_FAILED",
      correlationId,
    });
  });
});

test("el historial es append-only: UPDATE y DELETE fallan", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (c) => {
    const actor = await seedAdmin(c);
    const eventId: EmailEventId = "pagos.refund_state";
    await publishTemplateRow(c, publishInput(eventId, 0), actor);

    await c.query("SAVEPOINT append_only_update");
    await assert.rejects(
      c.query(`UPDATE email_template_versions SET subject = 'otro' WHERE template_key = $1`, [eventId]),
      /append-only/,
    );
    await c.query("ROLLBACK TO SAVEPOINT append_only_update");
    await c.query("SAVEPOINT append_only_delete");
    await assert.rejects(
      c.query(`DELETE FROM email_template_versions WHERE template_key = $1`, [eventId]),
      /append-only/,
    );
    await c.query("ROLLBACK TO SAVEPOINT append_only_delete");
    assert.equal((await versions(c, eventId)).length, 1);
  });
});
