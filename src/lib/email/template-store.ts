import "server-only";

import type { Queryable } from "../db/queryable";
import { allowlistFor } from "./events";
import { defaultTemplateFor } from "./defaults";
import {
  EMAIL_EVENT_IDS,
  type EmailEventId,
  type EmailVariableSpec,
} from "./types";

/**
 * Lectura de plantillas de correo persistidas (`db/migrations/0023_email_templates.sql`).
 * Sin fila activa el correo usa el default de `defaults.ts`; el historial vive en
 * `email_template_versions` (append-only) y se consulta acá solo para leerlo.
 * Las escrituras (publish/reset) son de Admin y no viven en este módulo.
 */

export type EmailTemplateRecord = {
  key: string;
  eventType: EmailEventId;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  variablesSchema: unknown;
  isActive: boolean;
  version: number;
  updatedBy: string | null;
  updatedAt: Date;
};

export type EffectiveEmailTemplate = {
  subject: string;
  bodyText: string;
  bodyHtml: string;
  variablesSchema: readonly EmailVariableSpec[];
  source: "custom" | "default";
  version: number;
};

export type EmailTemplateSummary = {
  eventId: EmailEventId;
  source: "custom" | "default";
  version: number;
  updatedAt: Date | null;
};

export type EmailTemplateVersionRecord = {
  id: string;
  templateKey: EmailEventId;
  version: number;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  variablesSchema: unknown;
  changeKind: "publish" | "reset";
  restoredFromVersion: number | null;
  changedBy: string | null;
  createdAt: Date;
};

/** Tope de historial devuelto de una sola vez: el Admin lo pide al abrir el detalle. */
const DEFAULT_HISTORY_LIMIT = 20;

type EmailTemplateRow = {
  key: string;
  event_type: string;
  subject: string;
  body_text: string;
  body_html: string;
  variables_schema: unknown;
  is_active: boolean;
  version: number;
  updated_by: string | null;
  updated_at: Date;
};

type EmailTemplateSummaryRow = {
  key: string;
  is_active: boolean;
  version: number;
  updated_at: Date;
};

type EmailTemplateVersionRow = {
  id: string;
  template_key: string;
  version: number;
  subject: string;
  body_text: string;
  body_html: string;
  variables_schema: unknown;
  change_kind: string;
  restored_from_version: number | null;
  changed_by: string | null;
  created_at: Date;
};

function isEmailEventId(value: string): value is EmailEventId {
  return (EMAIL_EVENT_IDS as readonly string[]).includes(value);
}

function toEmailEventId(value: string): EmailEventId {
  if (!isEmailEventId(value)) {
    throw new Error(`event_type desconocido en email_templates: ${value}`);
  }
  return value;
}

function toChangeKind(value: string): "publish" | "reset" {
  if (value !== "publish" && value !== "reset") {
    throw new Error(
      `change_kind desconocido en email_template_versions: ${value}`,
    );
  }
  return value;
}

function toVariableSpec(value: unknown): EmailVariableSpec | null {
  if (typeof value !== "object" || value === null) return null;
  if (!("name" in value) || typeof value.name !== "string") return null;
  if (!("kind" in value)) return null;
  const kind = value.kind;
  if (kind !== "text" && kind !== "url") return null;
  if (!("maxLength" in value) || typeof value.maxLength !== "number") {
    return null;
  }
  if (!("requiredInBody" in value) || typeof value.requiredInBody !== "boolean") {
    return null;
  }
  return {
    name: value.name,
    kind,
    maxLength: value.maxLength,
    requiredInBody: value.requiredInBody,
  };
}

/**
 * Snapshot de allowlist guardado en la versión. Si el jsonb no tiene la forma
 * esperada se usa la allowlist del código: el renderer valida siempre contra el
 * registro de eventos, así que un snapshot histórico corrupto no debe romper el envío.
 */
function parseVariablesSchema(
  value: unknown,
  id: EmailEventId,
): readonly EmailVariableSpec[] {
  if (!Array.isArray(value)) return allowlistFor(id);
  const specs: EmailVariableSpec[] = [];
  for (const entry of value) {
    const spec = toVariableSpec(entry);
    if (spec === null) return allowlistFor(id);
    specs.push(spec);
  }
  return specs.length > 0 ? specs : allowlistFor(id);
}

function toRecord(row: EmailTemplateRow): EmailTemplateRecord {
  return {
    key: row.key,
    eventType: toEmailEventId(row.event_type),
    subject: row.subject,
    bodyText: row.body_text,
    bodyHtml: row.body_html,
    variablesSchema: row.variables_schema,
    isActive: row.is_active,
    version: row.version,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

function toVersionRecord(
  row: EmailTemplateVersionRow,
): EmailTemplateVersionRecord {
  return {
    id: row.id,
    templateKey: toEmailEventId(row.template_key),
    version: row.version,
    subject: row.subject,
    bodyText: row.body_text,
    bodyHtml: row.body_html,
    variablesSchema: row.variables_schema,
    changeKind: toChangeKind(row.change_kind),
    restoredFromVersion: row.restored_from_version,
    changedBy: row.changed_by,
    createdAt: row.created_at,
  };
}

function effectiveFromDefault(
  id: EmailEventId,
  version: number,
): EffectiveEmailTemplate {
  const fallback = defaultTemplateFor(id);
  return {
    subject: fallback.subject,
    bodyText: fallback.bodyText,
    // El default no se persiste: el renderer genera el HTML a partir del cuerpo.
    bodyHtml: "",
    variablesSchema: allowlistFor(id),
    source: "default",
    version,
  };
}

/**
 * Plantilla efectiva de un evento: fila activa ⇒ `custom`; sin fila o con
 * `is_active = false` ⇒ default de código. El `version` del reset se conserva
 * para que el Admin vea la última versión aunque el correo ya use el default.
 */
export async function readEffectiveTemplate(
  db: Queryable,
  id: EmailEventId,
): Promise<EffectiveEmailTemplate> {
  const result = await db.query<EmailTemplateRow>(
    `SELECT key, event_type, subject, body_text, body_html, variables_schema,
            is_active, version, updated_by, updated_at
       FROM email_templates
      WHERE key = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) return effectiveFromDefault(id, 0);
  const record = toRecord(row);
  if (!record.isActive) return effectiveFromDefault(id, record.version);
  return {
    subject: record.subject,
    bodyText: record.bodyText,
    bodyHtml: record.bodyHtml,
    variablesSchema: parseVariablesSchema(record.variablesSchema, id),
    source: "custom",
    version: record.version,
  };
}

function summaryFor(
  id: EmailEventId,
  row: EmailTemplateSummaryRow | undefined,
): EmailTemplateSummary {
  if (!row) {
    return { eventId: id, source: "default", version: 0, updatedAt: null };
  }
  return {
    eventId: id,
    source: row.is_active ? "custom" : "default",
    version: row.version,
    updatedAt: row.updated_at,
  };
}

/** Una entrada por evento del registro (7), con la fila activa o el default. */
export async function listTemplateSummaries(
  db: Queryable,
): Promise<EmailTemplateSummary[]> {
  const result = await db.query<EmailTemplateSummaryRow>(
    `SELECT key, is_active, version, updated_at FROM email_templates`,
  );
  const rowsByKey = new Map(result.rows.map((row) => [row.key, row]));
  return EMAIL_EVENT_IDS.map((id) => summaryFor(id, rowsByKey.get(id)));
}

/** Snapshot de las versiones publicadas/reseteadas, más reciente primero. */
export async function readTemplateHistory(
  db: Queryable,
  id: EmailEventId,
  limit: number = DEFAULT_HISTORY_LIMIT,
): Promise<EmailTemplateVersionRecord[]> {
  const result = await db.query<EmailTemplateVersionRow>(
    `SELECT id, template_key, version, subject, body_text, body_html,
            variables_schema, change_kind, restored_from_version, changed_by,
            created_at
       FROM email_template_versions
      WHERE template_key = $1
      ORDER BY version DESC
      LIMIT $2`,
    [id, limit],
  );
  return result.rows.map(toVersionRecord);
}

/** Snapshot exacto de una versión, o `null` si ese evento no tiene esa versión. */
export async function readTemplateVersion(
  db: Queryable,
  id: EmailEventId,
  version: number,
): Promise<EmailTemplateVersionRecord | null> {
  const result = await db.query<EmailTemplateVersionRow>(
    `SELECT id, template_key, version, subject, body_text, body_html,
            variables_schema, change_kind, restored_from_version, changed_by,
            created_at
       FROM email_template_versions
      WHERE template_key = $1 AND version = $2`,
    [id, version],
  );
  const row = result.rows[0];
  return row ? toVersionRecord(row) : null;
}
