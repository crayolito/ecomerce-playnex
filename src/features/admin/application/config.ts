import { z } from "zod";
import { SETTINGS_INVALID } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { isSmtpConfigured } from "../../../lib/email/smtp-config";
import {
  runAdminMutation,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import {
  readConfigOverview,
  updateSupportContact as writeSupportContact,
  updateLowStockThreshold as writeLowStockThreshold,
  updateDefaultCurrency as writeDefaultCurrency,
  type ConfigOverview,
} from "../data/settings";
import type { StoreCurrency } from "../../../lib/currency/store-currency";

/**
 * Configuración CFG (AC-CFG-1..7). Un único action id `settings.update` para
 * ambas mutaciones; el audit se acota al campo tocado y nunca guarda email/teléfono.
 */

const EMAIL = z.string().trim().max(254).pipe(z.email());
const WHATSAPP = z.string().trim().regex(/^\+[1-9][0-9]{7,14}$/);

/** `NULL` y `''` limpian el canal; campo ausente queda sin tocar. */
function clearable<S extends z.ZodType<string>>(schema: S) {
  return z
    .union([schema, z.literal(""), z.null()])
    .optional()
    .transform((value) => (value === "" ? null : value));
}

export const lowStockThresholdInputSchema = z.strictObject({
  value: z.number().int().min(0).max(100_000),
});

export const supportContactInputSchema = z
  .strictObject({
    supportEmail: clearable(EMAIL),
    supportWhatsapp: clearable(WHATSAPP),
  })
  .refine(
    (value) =>
      value.supportEmail !== undefined || value.supportWhatsapp !== undefined,
    { message: "al menos un canal" },
  );

/** AC-MR-43: solo las monedas realmente soportadas por el negocio. */
export const defaultCurrencyInputSchema = z.strictObject({
  defaultCurrency: z.enum(["BOB", "USD"]),
});

/**
 * Un valor inválido de un campo permitido ⇒ `SETTINGS_INVALID` (422).
 * Un campo extra no se valida acá: el `strictObject` lo rechaza como `VALIDATION_FAILED`.
 */
function settingsPrecheck<S extends z.ZodType>(schema: S, allowed: readonly string[]) {
  return (raw: unknown): void => {
    if (raw !== null && typeof raw === "object") {
      const hasExtra = Object.keys(raw).some((key) => !allowed.includes(key));
      if (hasExtra) return;
    }
    if (!schema.safeParse(raw).success) throw new BusinessError(SETTINGS_INVALID);
  };
}

/**
 * DTO de Configuración + el único dato de correo que cruza al cliente.
 * `emailSmtpConfigured` sale de env (`isSmtpConfigured`), nunca de la DB, y es
 * un booleano: host, usuario y password no se leen, serializan ni renderizan.
 */
export type AdminConfigOverview = ConfigOverview & { emailSmtpConfigured: boolean };

export function withSmtpStatus(
  overview: ConfigOverview,
  env: NodeJS.ProcessEnv = process.env,
): AdminConfigOverview {
  return { ...overview, emailSmtpConfigured: isSmtpConfigured(env) };
}

export function getConfigOverview(
  deps: AdminDeps,
): Promise<ActionResult<AdminConfigOverview>> {
  return runAdminRead(deps, "settings.read", async (db) =>
    withSmtpStatus(await readConfigOverview(db)),
  );
}

export function updateLowStockThreshold(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<{ lowStockThreshold: number }>> {
  return runAdminMutation(deps, raw, {
    action: "settings.update",
    entityType: "store_settings",
    invalidate: null,
    schema: lowStockThresholdInputSchema,
    precheck: settingsPrecheck(lowStockThresholdInputSchema, ["value"]),
    mutate: async (client, input, actor) => {
      const out = await writeLowStockThreshold(client, input.value, actor.userId);
      return {
        entityId: "true",
        before: { lowStockThreshold: out.before },
        after: { lowStockThreshold: out.after },
        data: { lowStockThreshold: out.after },
      };
    },
  });
}

export function updateSupportContact(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<{ supportEmail: string | null; supportWhatsapp: string | null }>> {
  return runAdminMutation(deps, raw, {
    action: "settings.update",
    entityType: "store_settings",
    invalidate: null,
    schema: supportContactInputSchema,
    precheck: settingsPrecheck(supportContactInputSchema, [
      "supportEmail",
      "supportWhatsapp",
    ]),
    mutate: async (client, input, actor) => {
      const out = await writeSupportContact(
        client,
        { email: input.supportEmail, whatsapp: input.supportWhatsapp },
        actor.userId,
      );

      // Allowlist sin PII: solo se registra si el canal quedó configurado.
      const before: Record<string, boolean> = {};
      const after: Record<string, boolean> = {};
      if (input.supportEmail !== undefined) {
        before.supportEmailSet = out.before.email !== null;
        after.supportEmailSet = out.after.email !== null;
      }
      if (input.supportWhatsapp !== undefined) {
        before.supportWhatsappSet = out.before.whatsapp !== null;
        after.supportWhatsappSet = out.after.whatsapp !== null;
      }

      return {
        entityId: "true",
        before,
        after,
        data: {
          supportEmail: out.after.email,
          supportWhatsapp: out.after.whatsapp,
        },
      };
    },
  });
}

/**
 * AC-MR-43/AC-CFG-4: cambia el default guardado. Guardar una moneda no vendible
 * es válido: el default efectivo cae a la otra moneda hasta que el riel exista.
 */
export function updateDefaultCurrency(
  deps: AdminDeps,
  raw: unknown,
): Promise<ActionResult<{ defaultCurrency: StoreCurrency }>> {
  return runAdminMutation(deps, raw, {
    action: "settings.update",
    entityType: "store_settings",
    invalidate: null,
    schema: defaultCurrencyInputSchema,
    precheck: settingsPrecheck(defaultCurrencyInputSchema, ["defaultCurrency"]),
    mutate: async (client, input, actor) => {
      const out = await writeDefaultCurrency(
        client,
        input.defaultCurrency,
        actor.userId,
      );
      return {
        entityId: "true",
        before: { defaultCurrency: out.before },
        after: { defaultCurrency: out.after },
        data: { defaultCurrency: out.after },
      };
    },
  });
}
