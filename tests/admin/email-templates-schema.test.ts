/**
 * U-07 — esquema de `0023_email_templates.sql` (AC-EM-10/24).
 * Postgres real (Docker local). Cada caso negativo corre en su propia TX porque
 * un error de constraint aborta la transacción.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { allowlistFor } from "../../src/lib/email/events.ts";
import type { EmailEventId } from "../../src/lib/email/types.ts";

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

function pgErrorCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null || !("code" in err)) {
    return undefined;
  }
  return typeof err.code === "string" ? err.code : undefined;
}

function isPgError(err: unknown, code: string): boolean {
  return pgErrorCode(err) === code;
}

type TemplateOverrides = {
  key?: string;
  eventType?: string;
  subject?: string;
  bodyText?: string;
  bodyHtml?: string;
  variablesSchema?: string;
  isActive?: boolean;
  version?: number;
};

async function insertTemplate(
  client: PoolClient,
  overrides: TemplateOverrides = {},
): Promise<string> {
  const eventType = overrides.eventType ?? "cuenta.email_verify";
  const key = overrides.key ?? eventType;
  await client.query(
    `INSERT INTO email_templates
       (key, event_type, subject, body_text, body_html, variables_schema,
        is_active, version)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
    [
      key,
      eventType,
      overrides.subject ?? "Asunto válido",
      overrides.bodyText ?? "Hola {{fullName}}",
      overrides.bodyHtml ?? "<p>ok</p>",
      overrides.variablesSchema ??
        JSON.stringify(allowlistFor("cuenta.email_verify")),
      overrides.isActive ?? true,
      overrides.version ?? 1,
    ],
  );
  return key;
}

async function insertVersion(
  client: PoolClient,
  key: string,
  version: number,
): Promise<void> {
  await client.query(
    `INSERT INTO email_template_versions
       (template_key, version, subject, body_text, body_html, variables_schema,
        change_kind)
     VALUES ($1, $2, 'Asunto', 'Cuerpo', '<p>ok</p>', '[]'::jsonb, 'publish')`,
    [key, version],
  );
}

async function insertGuestOrder(client: PoolClient): Promise<string> {
  const orderId = randomUUID();
  await client.query(
    `INSERT INTO orders
       (id, guest_email, buyer_type, status, price_audience, fx_rate_to_bob,
        subtotal, total, paid_at)
     VALUES ($1, $2, 'guest', 'paid', 'client', 1, 10, 10, now())`,
    [orderId, `schema-${orderId}@test.local`],
  );
  return orderId;
}

test("0023: tablas, columnas, defaults, índices y trigger", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const columns = await client.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `SELECT table_name, column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name IN ('email_templates', 'email_template_versions', 'order_access_tokens')`,
    );
    const byTable = new Map<string, Map<string, (typeof columns.rows)[number]>>();
    for (const row of columns.rows) {
      const table = byTable.get(row.table_name) ?? new Map();
      table.set(row.column_name, row);
      byTable.set(row.table_name, table);
    }

    const templates = byTable.get("email_templates");
    assert.ok(templates);
    assert.equal(templates.get("key")?.data_type, "text");
    assert.equal(templates.get("key")?.is_nullable, "NO");
    assert.equal(templates.get("event_type")?.is_nullable, "NO");
    assert.equal(templates.get("subject")?.is_nullable, "NO");
    assert.equal(templates.get("body_text")?.is_nullable, "NO");
    assert.equal(templates.get("body_html")?.is_nullable, "NO");
    assert.equal(templates.get("variables_schema")?.data_type, "jsonb");
    assert.equal(templates.get("is_active")?.column_default, "true");
    assert.equal(templates.get("version")?.column_default, "1");
    assert.equal(templates.get("updated_at")?.data_type, "timestamp with time zone");

    const versions = byTable.get("email_template_versions");
    assert.ok(versions);
    assert.equal(versions.get("template_key")?.is_nullable, "NO");
    assert.equal(versions.get("change_kind")?.is_nullable, "NO");
    assert.equal(versions.get("created_at")?.data_type, "timestamp with time zone");

    const tokens = byTable.get("order_access_tokens");
    assert.ok(tokens);
    assert.equal(tokens.get("order_id")?.is_nullable, "NO");
    assert.equal(tokens.get("token_hash")?.data_type, "bytea");
    assert.equal(tokens.get("purpose")?.column_default, "'email_delivery'::text");
    assert.equal(tokens.get("expires_at")?.is_nullable, "NO");

    const triggers = await client.query<{ tgname: string }>(
      `SELECT tgname FROM pg_trigger
        WHERE tgrelid = 'public.email_template_versions'::regclass
          AND tgname = 'trg_email_template_versions_append_only'
          AND NOT tgisinternal`,
    );
    assert.equal(triggers.rowCount, 1);

    const indexes = await client.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'order_access_tokens'
          AND indexname IN ('ix_order_access_tokens_order', 'ix_order_access_tokens_expiry')`,
    );
    assert.deepEqual(
      indexes.rows.map((row) => row.indexname).sort(),
      ["ix_order_access_tokens_expiry", "ix_order_access_tokens_order"],
    );
  });
});

test("0023: CHECK de asunto y cuerpo rechaza vacío/201/CR-LF/NUL", { skip: !available }, async () => {
  const pool = await testPool();
  const cases: Array<{ name: string; overrides: TemplateOverrides; code: string }> = [
    { name: "asunto vacío", overrides: { subject: "   " }, code: "23514" },
    { name: "asunto 201", overrides: { subject: "a".repeat(201) }, code: "23514" },
    { name: "asunto CR/LF", overrides: { subject: "Hola\nmundo" }, code: "23514" },
    { name: "cuerpo vacío", overrides: { bodyText: "  " }, code: "23514" },
    { name: "body_html vacío", overrides: { bodyHtml: " " }, code: "23514" },
    { name: "cuerpo NUL", overrides: { bodyText: "Hola\u0000mundo" }, code: "22021" },
  ];

  for (const item of cases) {
    await withTestTransaction(pool, async (client) => {
      await assert.rejects(
        () => insertTemplate(client, item.overrides),
        (err) => isPgError(err, item.code),
        item.name,
      );
    });
  }

  // Bordes válidos: 200 de asunto y 20.000 de cuerpo entran.
  await withTestTransaction(pool, async (client) => {
    await insertTemplate(client, {
      subject: "a".repeat(200),
      bodyText: "b".repeat(20_000),
    });
  });
});

test("0023: event_type fuera del registro y key ≠ event_type rechazan", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    await assert.rejects(
      () => insertTemplate(client, { eventType: "evento.desconocido" }),
      (err) => isPgError(err, "23514"),
    );
  });
  await withTestTransaction(pool, async (client) => {
    await assert.rejects(
      () => insertTemplate(client, { key: "otra.key" }),
      (err) => isPgError(err, "23514"),
    );
  });
});

test("0023: UNIQUE (template_key, version) y ON DELETE RESTRICT de la raíz", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    const key = await insertTemplate(client);
    await insertVersion(client, key, 1);
    await assert.rejects(
      () => insertVersion(client, key, 1),
      (err) => isPgError(err, "23505"),
    );
  });

  await withTestTransaction(pool, async (client) => {
    const key = await insertTemplate(client);
    await insertVersion(client, key, 1);
    await assert.rejects(
      () => client.query(`DELETE FROM email_templates WHERE key = $1`, [key]),
      (err) => isPgError(err, "23001"),
    );
  });
});

test("0023: trigger append-only bloquea UPDATE/DELETE de versiones", { skip: !available }, async () => {
  const pool = await testPool();

  await withTestTransaction(pool, async (client) => {
    const key = await insertTemplate(client);
    await insertVersion(client, key, 1);
    await assert.rejects(
      () =>
        client.query(
          `UPDATE email_template_versions SET subject = 'otro' WHERE template_key = $1`,
          [key],
        ),
      /append-only/,
    );
  });

  await withTestTransaction(pool, async (client) => {
    const key = await insertTemplate(client);
    await insertVersion(client, key, 1);
    await assert.rejects(
      () =>
        client.query(`DELETE FROM email_template_versions WHERE template_key = $1`, [
          key,
        ]),
      /append-only/,
    );
  });
});

test("0023: order_access_tokens exige hash de 32 bytes, purpose y expiry", { skip: !available }, async () => {
  const pool = await testPool();

  await withTestTransaction(pool, async (client) => {
    const orderId = await insertGuestOrder(client);
    await client.query(
      `INSERT INTO order_access_tokens (order_id, token_hash, expires_at)
       VALUES ($1, $2, now() + interval '30 days')`,
      [orderId, randomBytes(32)],
    );
  });

  // Un error de constraint aborta la TX: cada caso negativo va en su propia TX.
  await withTestTransaction(pool, async (client) => {
    const orderId = await insertGuestOrder(client);
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO order_access_tokens (order_id, token_hash, expires_at)
           VALUES ($1, $2, now() + interval '30 days')`,
          [orderId, randomBytes(31)],
        ),
      (err) => isPgError(err, "23514"),
    );
  });

  await withTestTransaction(pool, async (client) => {
    const orderId = await insertGuestOrder(client);
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO order_access_tokens (order_id, token_hash, purpose, expires_at)
           VALUES ($1, $2, 'otro', now() + interval '30 days')`,
          [orderId, randomBytes(32)],
        ),
      (err) => isPgError(err, "23514"),
    );
  });

  await withTestTransaction(pool, async (client) => {
    const orderId = await insertGuestOrder(client);
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO order_access_tokens (order_id, token_hash, created_at, expires_at)
           VALUES ($1, $2, now() + interval '2 days', now() + interval '1 day')`,
          [orderId, randomBytes(32)],
        ),
      (err) => isPgError(err, "23514"),
    );
  });
});

test("0023: grants del rol de app (si existe) dejan versiones append-only", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const role = await client.query<{ ok: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') AS ok`,
    );
    if (role.rows[0]?.ok !== true) {
      // Cluster local sin el rol de QA: el recibo lo cubre con test:pg-grants.
      return;
    }

    const privileges = await client.query<{
      templates_update: boolean;
      versions_insert: boolean;
      versions_update: boolean;
      versions_delete: boolean;
      tokens_delete: boolean;
    }>(
      `SELECT has_table_privilege('playnex_app_qa', 'public.email_templates', 'UPDATE') AS templates_update,
              has_table_privilege('playnex_app_qa', 'public.email_template_versions', 'INSERT') AS versions_insert,
              has_table_privilege('playnex_app_qa', 'public.email_template_versions', 'UPDATE') AS versions_update,
              has_table_privilege('playnex_app_qa', 'public.email_template_versions', 'DELETE') AS versions_delete,
              has_table_privilege('playnex_app_qa', 'public.order_access_tokens', 'DELETE') AS tokens_delete`,
    );
    const row = privileges.rows[0];
    assert.ok(row);
    assert.equal(row.templates_update, true);
    assert.equal(row.versions_insert, true);
    assert.equal(row.versions_update, false);
    assert.equal(row.versions_delete, false);
    assert.equal(row.tokens_delete, true);
  });
});

test("0023: los 8 event_type del registro caben en el CHECK", { skip: !available }, async () => {
  const eventIds: EmailEventId[] = [
    "cuenta.email_verify",
    "cuenta.password_reset",
    "cuenta.google_only",
    "cuenta.account_exists",
    "pagos.refund_state",
    "pedido.manual_pendiente",
    "pedido.automatico_listo",
    "seguridad.payment_config_changed",
  ];
  await withTestTransaction(await testPool(), async (client) => {
    for (const eventId of eventIds) {
      await insertTemplate(client, { eventType: eventId, key: eventId });
    }
  });
});
