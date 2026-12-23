import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { SETTINGS_INVALID } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  runAdminMutation,
  runAdminRead,
  type ActionResult,
  type AdminDeps,
} from "../data/admin-mutation";
import type {
  FraudSettingsDTO,
  FraudSettingsPort,
} from "../ports/fraud-settings-port";

/**
 * CFG-7: superficie de edición del singleton `fraud_settings`.
 * Zod valida SOLO la forma (allowlist columna por columna + tipos); los rangos y las
 * reglas cruzadas son de Antifraude y los aplica el puerto al fusionar el patch con el
 * estado actual. Duplicar los CHECK acá crearía una segunda fuente de verdad.
 */

/** Forma de un monto BOB serializado; el rango lo decide el CHECK de Antifraude. */
const moneyAmount = z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, "monto");
const moneyUsd = moneyAmount;

export const fraudSettingsPatchSchema = z
  .strictObject({
    enabled: z.boolean(),
    highValueThresholdUsd: moneyUsd.nullable(),
    manualReviewThresholdUsd: moneyUsd.nullable(),
    highValueThresholdBob: moneyAmount.nullable(),
    manualReviewThresholdBob: moneyAmount.nullable(),
    delayMinutes: z.number().int(),
    scoreDelayAt: z.number().int(),
    scoreHoldAt: z.number().int(),
    pointsHighValue: z.number().int(),
    pointsManualReview: z.number().int(),
    pointsNewAccount: z.number().int(),
    pointsFirstPurchase: z.number().int(),
    pointsBurst: z.number().int(),
    pointsCrypto: z.number().int(),
    pointsIpBlocked: z.number().int(),
    pointsDisposableEmail: z.number().int(),
    pointsMultiAccount: z.number().int(),
    newAccountMaxHours: z.number().int(),
    burstWindowMinutes: z.number().int(),
    burstCount: z.number().int(),
    blockIpEnabled: z.boolean(),
    blockDisposableEmailEnabled: z.boolean(),
    multiAccountEnabled: z.boolean(),
    fingerprintEnabled: z.boolean(),
    maxAccountsPerIp24h: z.number().int(),
    maxAccountsPerFingerprint: z.number().int(),
    multiAccountWindowHours: z.number().int(),
  })
  .partial();

type SettingsPort = FraudSettingsPort<Pick<Pool, "query">, PoolClient>;

/**
 * Un valor inválido de un campo permitido ⇒ `SETTINGS_INVALID` (422), igual que el
 * rechazo del puerto. Un campo desconocido lo rechaza el `strictObject` como
 * `VALIDATION_FAILED` (AC-SEC-5), no como error de negocio.
 */
function fraudSettingsPrecheck(raw: unknown): void {
  if (raw !== null && typeof raw === "object") {
    const known = fraudSettingsPatchSchema.shape;
    const hasExtra = Object.keys(raw).some((key) => !Object.hasOwn(known, key));
    if (hasExtra) return;
  }
  if (!fraudSettingsPatchSchema.safeParse(raw).success) {
    throw new BusinessError(SETTINGS_INVALID);
  }
}

/** Audit acotado: solo las columnas cuyo valor cambió, nunca el objeto completo. */
function changedValues(
  previous: FraudSettingsDTO,
  next: FraudSettingsDTO,
): {
  before: Partial<FraudSettingsDTO>;
  after: Partial<FraudSettingsDTO>;
} {
  const before: Partial<FraudSettingsDTO> = {};
  const after: Partial<FraudSettingsDTO> = {};
  for (const key of Object.keys(next) as (keyof FraudSettingsDTO)[]) {
    if (previous[key] === next[key]) continue;
    Object.assign(before, { [key]: previous[key] });
    Object.assign(after, { [key]: next[key] });
  }
  return { before, after };
}

export function getFraudSettings(
  deps: AdminDeps,
  port: SettingsPort,
): Promise<ActionResult<FraudSettingsDTO>> {
  return runAdminRead(deps, "settings.read", (db) => port.getFraudSettings(db));
}

export function updateFraudSettings(
  deps: AdminDeps,
  port: SettingsPort,
  raw: unknown,
): Promise<ActionResult<{ settings: FraudSettingsDTO }>> {
  return runAdminMutation(deps, raw, {
    action: "settings.update",
    entityType: "fraud_settings",
    invalidate: null,
    schema: fraudSettingsPatchSchema,
    precheck: fraudSettingsPrecheck,
    mutate: async (client, patch, actor) => {
      const previous = await port.getFraudSettings(client);
      const next = await port.updateFraudSettings(client, patch, actor.userId);
      const changed = changedValues(previous, next);
      return {
        entityId: "true",
        before: changed.before,
        after: changed.after,
        data: { settings: next },
      };
    },
  });
}
