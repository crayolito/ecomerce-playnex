import "server-only";
import { z } from "zod";
import { getAppUrl } from "../../../lib/email/app-url";
import { defaultTemplateFor } from "../../../lib/email/defaults";
import { allowlistFor } from "../../../lib/email/events";
import { renderEmail } from "../../../lib/email/render";
import {
  sampleOrderSystemBlock,
  sampleVariablesFor,
} from "../../../lib/email/samples";
import { isSmtpConfigured } from "../../../lib/email/smtp-config";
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
import { RESOURCE_NOT_FOUND } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  publishTemplateRow,
  resetTemplateRow,
} from "../data/email-templates";
import {
  AdminValidationError,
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

type PublishTemplateInput = z.output<typeof publishTemplateInputSchema>;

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
function renderForStorage(input: {
  eventId: EmailEventId;
  subject: string;
  bodyText: string;
}): string {
  const rendered = renderEmail({
    eventId: input.eventId,
    subject: input.subject,
    bodyText: input.bodyText,
    variables: sampleVariablesFor(input.eventId),
    system: sampleOrderSystemBlock(),
    context: renderContext(),
  });
  if (rendered.ok) return rendered.html;

  const field = rendered.code === "SUBJECT_INVALID" ? "subject" : "bodyText";
  throw new AdminValidationError({ [field]: [rendered.code] });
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
