/**
 * U-08 — `template-store` contra Postgres real (AC-EM-08/10, nivel 3).
 * Cada test corre en una TX con ROLLBACK; las filas se siembran acá mismo.
 */
import assert from "node:assert/strict";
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
import { defaultTemplateFor } from "../../src/lib/email/defaults.ts";
import {
  listTemplateSummaries,
  readEffectiveTemplate,
  readTemplateHistory,
  readTemplateVersion,
} from "../../src/lib/email/template-store.ts";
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

type TemplateSeed = {
  eventId?: EmailEventId;
  subject?: string;
  bodyText?: string;
  bodyHtml?: string;
  isActive?: boolean;
  version?: number;
};

async function seedTemplate(
  client: PoolClient,
  seed: TemplateSeed = {},
): Promise<EmailEventId> {
  const eventId = seed.eventId ?? "cuenta.email_verify";
  await client.query(
    `INSERT INTO email_templates
       (key, event_type, subject, body_text, body_html, variables_schema,
        is_active, version)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
    [
      eventId,
      eventId,
      seed.subject ?? "Asunto custom",
      seed.bodyText ?? "Hola {{fullName}}",
      seed.bodyHtml ?? "<p>custom</p>",
      JSON.stringify(allowlistFor(eventId)),
      seed.isActive ?? true,
      seed.version ?? 1,
    ],
  );
  return eventId;
}

async function seedVersion(
  client: PoolClient,
  eventId: EmailEventId,
  version: number,
  changeKind: "publish" | "reset" = "publish",
): Promise<void> {
  await client.query(
    `INSERT INTO email_template_versions
       (template_key, version, subject, body_text, body_html, variables_schema,
        change_kind, restored_from_version)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
    [
      eventId,
      version,
      `Asunto v${version}`,
      `Cuerpo v${version}`,
      `<p>v${version}</p>`,
      JSON.stringify(allowlistFor(eventId)),
      changeKind,
      null,
    ],
  );
}

test("sin fila activa ⇒ default con version 0", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const effective = await readEffectiveTemplate(client, "cuenta.email_verify");
    const fallback = defaultTemplateFor("cuenta.email_verify");
    assert.equal(effective.source, "default");
    assert.equal(effective.version, 0);
    assert.equal(effective.subject, fallback.subject);
    assert.equal(effective.bodyText, fallback.bodyText);
    assert.deepEqual(effective.variablesSchema, allowlistFor("cuenta.email_verify"));
  });
});

test("fila activa ⇒ custom y snapshot de allowlist", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    await seedTemplate(client, {
      subject: "Asunto propio",
      bodyText: "Cuerpo propio {{fullName}}",
      bodyHtml: "<p>propio</p>",
      version: 3,
    });

    const effective = await readEffectiveTemplate(client, "cuenta.email_verify");
    assert.equal(effective.source, "custom");
    assert.equal(effective.version, 3);
    assert.equal(effective.subject, "Asunto propio");
    assert.equal(effective.bodyText, "Cuerpo propio {{fullName}}");
    assert.equal(effective.bodyHtml, "<p>propio</p>");
    assert.deepEqual(effective.variablesSchema, allowlistFor("cuenta.email_verify"));
  });
});

test("is_active=false ⇒ default conservando version y updatedAt", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    await seedTemplate(client, {
      subject: "Asunto reseteado",
      bodyText: "Cuerpo reseteado {{fullName}}",
      bodyHtml: "<p>reset</p>",
      isActive: false,
      version: 4,
    });

    const effective = await readEffectiveTemplate(client, "cuenta.email_verify");
    const fallback = defaultTemplateFor("cuenta.email_verify");
    assert.equal(effective.source, "default");
    assert.equal(effective.version, 4);
    assert.equal(effective.subject, fallback.subject);
    assert.equal(effective.bodyText, fallback.bodyText);

    const summaries = await listTemplateSummaries(client);
    const summary = summaries.find((item) => item.eventId === "cuenta.email_verify");
    assert.ok(summary);
    assert.equal(summary.source, "default");
    assert.equal(summary.version, 4);
    assert.ok(summary.updatedAt instanceof Date);
  });
});

test("listTemplateSummaries devuelve los 8 en orden con source", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    await seedTemplate(client, { eventId: "pagos.refund_state", version: 2 });

    const summaries = await listTemplateSummaries(client);
    assert.deepEqual(
      summaries.map((item) => item.eventId),
      [
        "cuenta.email_verify",
        "cuenta.password_reset",
        "cuenta.google_only",
        "cuenta.account_exists",
        "pagos.refund_state",
        "pedido.manual_pendiente",
        "pedido.automatico_listo",
        "seguridad.payment_config_changed",
      ],
    );
    const refund = summaries.find((item) => item.eventId === "pagos.refund_state");
    assert.deepEqual(
      { source: refund?.source, version: refund?.version },
      { source: "custom", version: 2 },
    );
    for (const item of summaries) {
      if (item.eventId === "pagos.refund_state") continue;
      assert.equal(item.source, "default");
      assert.equal(item.version, 0);
      assert.equal(item.updatedAt, null);
    }
  });
});

test("readTemplateHistory ordena desc y readTemplateVersion devuelve el snapshot", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const eventId = await seedTemplate(client);
    await seedVersion(client, eventId, 1);
    await seedVersion(client, eventId, 2);
    await seedVersion(client, eventId, 3, "reset");

    const history = await readTemplateHistory(client, eventId);
    assert.deepEqual(
      history.map((item) => item.version),
      [3, 2, 1],
    );
    assert.equal(history[0]?.changeKind, "reset");

    const snapshot = await readTemplateVersion(client, eventId, 2);
    assert.ok(snapshot);
    assert.equal(snapshot.templateKey, eventId);
    assert.equal(snapshot.version, 2);
    assert.equal(snapshot.subject, "Asunto v2");
    assert.equal(snapshot.bodyText, "Cuerpo v2");
    assert.equal(snapshot.bodyHtml, "<p>v2</p>");
    assert.equal(snapshot.changeKind, "publish");
    assert.equal(snapshot.restoredFromVersion, null);

    assert.equal(await readTemplateVersion(client, eventId, 99), null);
    assert.equal(
      await readTemplateVersion(client, "pagos.refund_state", 1),
      null,
    );
  });
});
