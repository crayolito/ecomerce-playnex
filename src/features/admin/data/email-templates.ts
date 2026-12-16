import "server-only";
import type { PoolClient } from "pg";
import type { Queryable } from "../../../lib/db/queryable";
import { TEMPLATE_CONFLICT } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { EmailEventId } from "../../../lib/email/types";
import type { AdminActor } from "./admin-mutation";

/**
 * Persistencia de plantillas de correo para el Admin (AC-EM-08/09/10).
 *
 * Cada función asume que el caller ya abrió la transacción (`runAdminMutation`):
 * acá no hay `BEGIN`/`COMMIT`. La concurrencia se resuelve con `SELECT … FOR
 * UPDATE` sobre `email_templates` + el `UNIQUE (template_key, version)` del
 * historial: un `expectedVersion` viejo pierde y no escribe nada.
 *
 * `email_template_versions` es append-only (trigger en la migración 0023): este
 * módulo solo inserta snapshots, nunca los corrige.
 */

export type PublishTemplateRowInput = {
  eventId: EmailEventId;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  variablesSchema: unknown;
  expectedVersion: number;
  restoredFromVersion: number | null;
};

export type ResetTemplateRowInput = {
  eventId: EmailEventId;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  variablesSchema: unknown;
  expectedVersion: number;
};

export type TestSendAuditInput = {
  eventId: EmailEventId;
  userId: string;
  ip: string | null;
  correlationId: string | null;
  result: "sent" | "failed";
  code: string | null;
};

async function lockVersion(
  client: PoolClient,
  eventId: EmailEventId,
): Promise<number> {
  const result = await client.query<{ version: number }>(
    `SELECT version FROM email_templates WHERE key = $1 FOR UPDATE`,
    [eventId],
  );
  return result.rows[0]?.version ?? 0;
}

function assertExpectedVersion(current: number, expectedVersion: number): void {
  if (current !== expectedVersion) throw new BusinessError(TEMPLATE_CONFLICT);
}

async function insertVersion(
  client: PoolClient,
  input: PublishTemplateRowInput | ResetTemplateRowInput,
  version: number,
  changeKind: "publish" | "reset",
  restoredFromVersion: number | null,
  actor: AdminActor,
): Promise<void> {
  await client.query(
    `INSERT INTO email_template_versions
       (template_key, version, subject, body_text, body_html, variables_schema,
        change_kind, restored_from_version, changed_by)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
    [
      input.eventId,
      version,
      input.subject,
      input.bodyText,
      input.bodyHtml,
      JSON.stringify(input.variablesSchema),
      changeKind,
      restoredFromVersion,
      actor.userId,
    ],
  );
}

/**
 * Publica una personalización: fila activa + snapshot `publish` en la misma TX.
 * `expectedVersion = 0` significa "todavía no hay fila" (primera publicación).
 */
export async function publishTemplateRow(
  client: PoolClient,
  input: PublishTemplateRowInput,
  actor: AdminActor,
): Promise<{ version: number; created: boolean }> {
  const current = await lockVersion(client, input.eventId);
  assertExpectedVersion(current, input.expectedVersion);
  const version = current + 1;
  const created = current === 0;

  await client.query(
    `INSERT INTO email_templates
       (key, event_type, subject, body_text, body_html, variables_schema,
        is_active, version, updated_by)
     VALUES ($1, $1, $2, $3, $4, $5::jsonb, true, $6, $7)
     ON CONFLICT (key) DO UPDATE SET
       subject = EXCLUDED.subject,
       body_text = EXCLUDED.body_text,
       body_html = EXCLUDED.body_html,
       variables_schema = EXCLUDED.variables_schema,
       is_active = true,
       version = EXCLUDED.version,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()`,
    [
      input.eventId,
      input.subject,
      input.bodyText,
      input.bodyHtml,
      JSON.stringify(input.variablesSchema),
      version,
      actor.userId,
    ],
  );
  await insertVersion(
    client,
    input,
    version,
    "publish",
    input.restoredFromVersion,
    actor,
  );
  return { version, created };
}

/**
 * Restablece al default: desactiva la fila activa y versiona el snapshot del
 * default para que el historial muestre a qué se volvió.
 */
export async function resetTemplateRow(
  client: PoolClient,
  input: ResetTemplateRowInput,
  actor: AdminActor,
): Promise<{ version: number }> {
  const current = await lockVersion(client, input.eventId);
  assertExpectedVersion(current, input.expectedVersion);
  const version = current + 1;

  if (current === 0) {
    // No hay fila previa: se crea inactiva para que el historial tenga FK válida.
    await client.query(
      `INSERT INTO email_templates
         (key, event_type, subject, body_text, body_html, variables_schema,
          is_active, version, updated_by)
       VALUES ($1, $1, $2, $3, $4, $5::jsonb, false, $6, $7)`,
      [
        input.eventId,
        input.subject,
        input.bodyText,
        input.bodyHtml,
        JSON.stringify(input.variablesSchema),
        version,
        actor.userId,
      ],
    );
  } else {
    await client.query(
      `UPDATE email_templates
          SET is_active = false,
              version = $2,
              updated_by = $3,
              updated_at = now()
        WHERE key = $1`,
      [input.eventId, version, actor.userId],
    );
  }
  await insertVersion(client, input, version, "reset", null, actor);
  return { version };
}

/**
 * Destinatario del test-send: el email del admin autenticado. Falla cerrada con
 * `null` (nunca se inventa un destinatario ni se lee del input).
 */
export async function readActorEmail(
  client: Queryable,
  userId: string,
): Promise<string | null> {
  const result = await client.query<{ email: string }>(
    `SELECT email FROM users
      WHERE id = $1
        AND role = 'admin'
        AND status = 'active'
        AND deleted_at IS NULL`,
    [userId],
  );
  return result.rows[0]?.email ?? null;
}

/** Audit del test-send: solo evento, resultado y código (nunca asunto/cuerpo). */
export async function insertTestSendAudit(
  client: Queryable,
  input: TestSendAuditInput,
): Promise<void> {
  const correlationId =
    typeof input.correlationId === "string" ? input.correlationId.trim() || null : null;
  await client.query(
    `INSERT INTO audit_log
       (actor_type, actor_user_id, action, entity_type, entity_id, before, after, ip, correlation_id)
     VALUES ('user', $1, 'email_templates.test_send', 'email_template', $2, NULL, $3::jsonb, $4, $5)`,
    [
      input.userId,
      input.eventId,
      JSON.stringify({
        eventId: input.eventId,
        result: input.result,
        code: input.code,
        correlationId: input.correlationId?.trim() || null,
      }),
      input.ip,
      correlationId,
    ],
  );
}
