import "server-only";
import { z } from "zod";
import type { SmtpTransport } from "../../checkout/lib/email/transactional-email";
import { createSmtpTransportFromEnv } from "../../cuenta/lib/smtp-transport";
import { getAppUrl } from "../../../lib/email/app-url";
import { defaultTemplateFor } from "../../../lib/email/defaults";
import { allowlistFor } from "../../../lib/email/events";
import { renderEmail } from "../../../lib/email/render";
import {
  sampleOrderSystemBlock,
  sampleVariablesFor,
} from "../../../lib/email/samples";
import { isSmtpConfigured, readSmtpConfig } from "../../../lib/email/smtp-config";
import {
  listTemplateSummaries,
  readEffectiveTemplate,
  readTemplateHistory,
  readTemplateVersion as readStoredVersion,
  type EffectiveEmailTemplate,
  type EmailTemplateSummary,
  type EmailTemplateVersionRecord,
} from "../../../lib/email/template-store";
import { EMAIL_EVENT_IDS, type EmailEventId } from "../../../lib/email/types";
import {
  CONFIG_MISSING,
  RESOURCE_NOT_FOUND,
  SMTP_NOT_CONFIGURED,
  SMTP_SEND_FAILED,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  insertTestSendAudit,
  publishTemplateRow,
  readActorEmail,
  resetTemplateRow,
} from "../data/email-templates";
import {
  AdminValidationError,
  runAdminAction,
  runAdminMutation,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";

/**
 * Casos de uso del Admin para plantillas de correo (AC-EM-02/03/04/05/08/09).
 *
 * La validación es la del motor (`renderEmail` con samples), no una copia: si el
 * publish renderiza con datos de muestra, el envío real tampoco va a fallar por
 * gramática. Los errores del renderer salen como `VALIDATION_FAILED` con el
 * campo (`subject`/`bodyText`) para que la UI los marque inline.
 */

const SUBJECT_MAX = 200;
const BODY_MAX = 20_000;

export const publishTemplateInputSchema = z.strictObject({
  eventId: z.enum(EMAIL_EVENT_IDS),
  subject: z
    .string()
    .trim()
    .min(1)
    .max(SUBJECT_MAX)
    .refine((value) => !/[\r\n]/.test(value)),
  bodyText: z
    .string()
    .trim()
    .min(1)
    .max(BODY_MAX)
    .refine((value) => !value.includes("\u0000")),
  expectedVersion: z.number().int().min(0).max(1_000_000),
  restoredFromVersion: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .nullable()
    .optional(),
});

export const resetTemplateInputSchema = z.strictObject({
  eventId: z.enum(EMAIL_EVENT_IDS),
  expectedVersion: z.number().int().min(0).max(1_000_000),
});

export const readVersionInputSchema = z.strictObject({
  eventId: z.enum(EMAIL_EVENT_IDS),
  version: z.number().int().min(1).max(1_000_000),
});

export const restoreTemplateVersionInputSchema = z.strictObject({
  eventId: z.enum(EMAIL_EVENT_IDS),
  version: z.number().int().min(1).max(1_000_000),
  expectedVersion: z.number().int().min(0).max(1_000_000),
});

export const sendTestEmailInputSchema = z.strictObject({
  eventId: z.enum(EMAIL_EVENT_IDS),
  subject: z.string().trim().max(SUBJECT_MAX).optional(),
  bodyText: z.string().trim().max(BODY_MAX).optional(),
});

type PublishTemplateInput = z.output<typeof publishTemplateInputSchema>;
type RestoreTemplateVersionInput = z.output<typeof restoreTemplateVersionInputSchema>;

function renderContext(): Parameters<typeof renderEmail>[0]["context"] {
  const appUrl = getAppUrl();
  return {
    appUrl,
    storeName: "PlayNexStore",
    supportEmail: null,
    supportUrl: `${appUrl}/soporte`,
    year: new Date().getFullYear(),
  };
}

/**
 * Render con samples: devuelve el HTML determinista que se guarda por versión o
 * un `VALIDATION_FAILED` con el campo que falló.
 */
function renderWithSamples(input: {
  eventId: EmailEventId;
  subject: string;
  bodyText: string;
}) {
  const rendered = renderEmail({
    eventId: input.eventId,
    subject: input.subject,
    bodyText: input.bodyText,
    variables: sampleVariablesFor(input.eventId),
    system: sampleOrderSystemBlock(),
    context: renderContext(),
  });
  if (rendered.ok) return rendered;

  const field = rendered.code === "SUBJECT_INVALID" ? "subject" : "bodyText";
  throw new AdminValidationError({ [field]: [rendered.code] });
}

function renderForStorage(input: {
  eventId: EmailEventId;
  subject: string;
  bodyText: string;
}): string {
  return renderWithSamples(input).html;
}

/** Borrador base del editor: el default de código, sin tocar la DB. */
export function readTemplateDraft(eventId: EmailEventId): {
  subject: string;
  bodyText: string;
  source: "custom" | "default";
  version: number;
} {
  const fallback = defaultTemplateFor(eventId);
  return {
    subject: fallback.subject,
    bodyText: fallback.bodyText,
    source: "default",
    version: 0,
  };
}

export function listEmailTemplates(
  deps: AdminDeps,
): Promise<ActionResult<{ templates: EmailTemplateSummary[]; smtpConfigured: boolean }>> {
  return runAdminRead(deps, "email_templates.read", async (db) => ({
    templates: await listTemplateSummaries(db),
    // Único dato de SMTP que cruza al cliente: configurado sí/no, nunca valores.
    smtpConfigured: isSmtpConfigured(),
  }));
}

export function readEmailTemplate(
  deps: AdminDeps,
  eventId: EmailEventId,
): Promise<ActionResult<EffectiveEmailTemplate & { history: EmailTemplateVersionRecord[] }>> {
  return runAdminRead(deps, "email_templates.read", async (db) => {
    const effective = await readEffectiveTemplate(db, eventId);
    return { ...effective, history: await readTemplateHistory(db, eventId) };
  });
}

export function readTemplateVersion(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<EmailTemplateVersionRecord>> {
  return runAdminRead(deps, "email_templates.read_version", async (db) => {
    const parsed = readVersionInputSchema.safeParse(raw);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? issue.path.join(".") : "_";
        (fields[key] ??= []).push(issue.code);
      }
      throw new AdminValidationError(fields);
    }
    const version = await readStoredVersion(db, parsed.data.eventId, parsed.data.version);
    if (!version) throw new BusinessError(RESOURCE_NOT_FOUND);
    return version;
  });
}

export function publishTemplate(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<{ eventId: EmailEventId; version: number; source: "custom" }>> {
  return runAdminMutation(deps, raw, {
    action: "email_templates.publish",
    entityType: "email_template",
    invalidate: null,
    schema: publishTemplateInputSchema,
    mutate: async (client, input: PublishTemplateInput, actor) => {
      const bodyHtml = renderForStorage(input);
      const published = await publishTemplateRow(
        client,
        {
          eventId: input.eventId,
          subject: input.subject,
          bodyText: input.bodyText,
          bodyHtml,
          variablesSchema: allowlistFor(input.eventId),
          expectedVersion: input.expectedVersion,
          restoredFromVersion: input.restoredFromVersion ?? null,
        },
        actor,
      );
      const after = {
        eventId: input.eventId,
        version: published.version,
        source: "custom" as const,
      };
      return {
        entityId: input.eventId,
        before: null,
        after,
        data: after,
      };
    },
  });
}

export function resetTemplate(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<{ eventId: EmailEventId; version: number; source: "default" }>> {
  return runAdminMutation(deps, raw, {
    action: "email_templates.reset",
    entityType: "email_template",
    invalidate: null,
    schema: resetTemplateInputSchema,
    mutate: async (client, input, actor) => {
      const effective = await readEffectiveTemplate(client, input.eventId);
      // Ya está en default con la misma versión: no-op idempotente (doble click).
      if (effective.source === "default" && effective.version === input.expectedVersion) {
        const after = {
          eventId: input.eventId,
          version: effective.version,
          source: "default" as const,
        };
        return { entityId: input.eventId, before: null, after, data: after };
      }

      const fallback = defaultTemplateFor(input.eventId);
      const bodyHtml = renderForStorage({
        eventId: input.eventId,
        subject: fallback.subject,
        bodyText: fallback.bodyText,
      });
      const reset = await resetTemplateRow(
        client,
        {
          eventId: input.eventId,
          subject: fallback.subject,
          bodyText: fallback.bodyText,
          bodyHtml,
          variablesSchema: allowlistFor(input.eventId),
          expectedVersion: input.expectedVersion,
        },
        actor,
      );
      const after = {
        eventId: input.eventId,
        version: reset.version,
        source: "default" as const,
      };
      return { entityId: input.eventId, before: null, after, data: after };
    },
  });
}

/**
 * Restaura una versión del historial como publicación NUEVA (AC-EM-08).
 *
 * El snapshot se lee de la DB dentro de la TX de `runAdminMutation`: se republica
 * exactamente lo que se guardó con esa versión, no un cuerpo que la UI afirme.
 * La escritura reusa `publishTemplateRow` (fila activa + versión `publish` con
 * `restored_from_version`, en la misma TX); el audit lo inserta el orquestador
 * como `email_templates.publish` porque el cambio es una publicación más.
 */
export function restoreTemplateVersion(
  deps: AdminDeps,
  raw: unknown,
): Promise<
  ActionResult<{
    eventId: EmailEventId;
    version: number;
    source: "custom";
    restoredFromVersion: number;
  }>
> {
  return runAdminMutation(deps, raw, {
    action: "email_templates.publish",
    entityType: "email_template",
    invalidate: null,
    schema: restoreTemplateVersionInputSchema,
    mutate: async (client, input: RestoreTemplateVersionInput, actor) => {
      const snapshot = await readStoredVersion(client, input.eventId, input.version);
      // Versión inexistente para ese evento: 404 uniforme, sin escribir nada.
      if (!snapshot) throw new BusinessError(RESOURCE_NOT_FOUND);
      const bodyHtml = renderForStorage({
        eventId: input.eventId,
        subject: snapshot.subject,
        bodyText: snapshot.bodyText,
      });
      const published = await publishTemplateRow(
        client,
        {
          eventId: input.eventId,
          subject: snapshot.subject,
          bodyText: snapshot.bodyText,
          bodyHtml,
          variablesSchema: allowlistFor(input.eventId),
          expectedVersion: input.expectedVersion,
          restoredFromVersion: input.version,
        },
        actor,
      );
      const after = {
        eventId: input.eventId,
        version: published.version,
        source: "custom" as const,
        restoredFromVersion: input.version,
      };
      return { entityId: input.eventId, before: null, after, data: after };
    },
  });
}

const TEST_SEND_LIMIT = 5;
const TEST_SEND_WINDOW_MS = 3_600_000;
const TEST_SUBJECT_PREFIX = "[PRUEBA] ";

function zodFields(error: z.ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_";
    (fields[key] ??= []).push(issue.code);
  }
  return fields;
}

/**
 * Audit del intento fallido. `runAdminAction` solo audita el éxito (no puede
 * saber el resultado de una red caída); el fallo se registra acá, en una TX
 * implícita corta (`INSERT` atómico), sin cuerpo, token ni datos de config.
 * Si el audit falla, manda el error original: el envío ya no ocurrió.
 */
async function auditTestSendFailure(
  deps: AdminDeps,
  input: {
    eventId: EmailEventId;
    userId: string;
    ip: string | null;
    correlationId: string | null;
  },
  error: BusinessError,
): Promise<void> {
  try {
    await insertTestSendAudit(deps.pool, {
      eventId: input.eventId,
      userId: input.userId,
      ip: input.ip,
      correlationId: input.correlationId ?? error.correlationId,
      result: "failed",
      code: error.code,
    });
  } catch (auditError) {
    console.error("email test-send audit failed", {
      action: "email_templates.test_send",
      code: error.code,
      correlationId: error.correlationId,
      error: auditError,
    });
  }
}

/**
 * Envío de prueba al propio admin (AC-EM-13): destinatario SIEMPRE el email de
 * `users` del actor, nunca el `to` del cliente (el `strictObject` lo rechaza).
 * Sin SMTP se corta antes de tocar el transporte; el 6.º envío de la hora se
 * limita por admin. El efecto corre FUERA de TX (`runAdminAction`): el render +
 * la red no retienen una conexión de BD.
 *
 * El tercer parámetro es el TRANSPORTE (no el puerto de alto nivel): el puerto
 * resuelve la plantilla persistida y no puede llevar el draft sin guardar, y el
 * AC exige enviar exactamente lo que el editor muestra.
 */
export function sendTestEmail(
  deps: AdminDeps,
  raw: unknown,
  transport: SmtpTransport = createSmtpTransportFromEnv(),
): Promise<ActionResult<{ eventId: EmailEventId; result: "sent" }>> {
  return runAdminAction(deps, {
    action: "email_templates.test_send",
    entityType: "email_template",
    rateLimit: {
      key: (session) => `admin:email_test:${session.userId}`,
      limit: TEST_SEND_LIMIT,
      windowMs: TEST_SEND_WINDOW_MS,
    },
    run: async ({ actor, ip }) => {
      const parsed = sendTestEmailInputSchema.safeParse(raw);
      if (!parsed.success) throw new AdminValidationError(zodFields(parsed.error));
      const input = parsed.data;

      const actorEmail = await readActorEmail(deps.pool, actor.userId);
      if (!actorEmail) {
        // Falla cerrada: sin email no hay destinatario y no se inventa uno.
        const error = new BusinessError(CONFIG_MISSING);
        await auditTestSendFailure(
          deps,
          {
            eventId: input.eventId,
            userId: actor.userId,
            ip,
            correlationId: actor.correlationId ?? null,
          },
          error,
        );
        throw error;
      }

      if (!isSmtpConfigured()) {
        const error = new BusinessError(SMTP_NOT_CONFIGURED);
        await auditTestSendFailure(
          deps,
          {
            eventId: input.eventId,
            userId: actor.userId,
            ip,
            correlationId: actor.correlationId ?? null,
          },
          error,
        );
        throw error;
      }
      // Tras `isSmtpConfigured()` la config existe; se relee para no exponerla ni
      // serializarla (el objeto vive solo en este frame).
      const config = readSmtpConfig();
      if (!config) {
        const error = new BusinessError(SMTP_NOT_CONFIGURED);
        await auditTestSendFailure(
          deps,
          {
            eventId: input.eventId,
            userId: actor.userId,
            ip,
            correlationId: actor.correlationId ?? null,
          },
          error,
        );
        throw error;
      }

      let subject = input.subject;
      let bodyText = input.bodyText;
      if (subject === undefined || bodyText === undefined) {
        const effective = await readEffectiveTemplate(deps.pool, input.eventId);
        subject ??= effective.subject;
        bodyText ??= effective.bodyText;
      }

      const rendered = renderWithSamples({
        eventId: input.eventId,
        subject: `${TEST_SUBJECT_PREFIX}${subject}`,
        bodyText,
      });

      const from =
        config.fromName.length > 0 ? `${config.fromName} <${config.from}>` : config.from;
      try {
        await transport.sendMail({
          from,
          to: actorEmail,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          ...(config.replyTo ? { replyTo: config.replyTo } : {}),
        });
      } catch {
        const error = new BusinessError(SMTP_SEND_FAILED);
        await auditTestSendFailure(
          deps,
          {
            eventId: input.eventId,
            userId: actor.userId,
            ip,
            correlationId: actor.correlationId ?? null,
          },
          error,
        );
        throw error;
      }

      return {
        data: { eventId: input.eventId, result: "sent" as const },
        after: { eventId: input.eventId, result: "sent", code: null },
      };
    },
  });
}
