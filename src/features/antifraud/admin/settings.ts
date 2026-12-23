import "server-only";
import type { PoolClient } from "pg";
import { z } from "zod";
import { BusinessError } from "../../../lib/errors/problem";
import { FRAUD_SETTINGS_INVALID } from "../../../lib/errors/codes";

/**
 * Validación de frontera del singleton `fraud_settings` (celda A).
 * Espeja los CHECK de la migración: habilitar exige umbrales de monto y
 * `manual_review >= high_value`; las bandas exigen `hold >= delay`.
 */
export const fraudSettingsInputSchema = z
  .object({
    enabled: z.boolean(),
    highValueThresholdUsd: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).nullable(),
    manualReviewThresholdUsd: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).nullable(),
    highValueThresholdBob: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).nullable(),
    manualReviewThresholdBob: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).nullable(),
    delayMinutes: z.number().int().min(0).max(1440),
    scoreDelayAt: z.number().int().min(0).max(10_000),
    scoreHoldAt: z.number().int().min(0).max(10_000),
    points: z.object({
      highValue: z.number().int().min(0).max(1_000),
      manualReview: z.number().int().min(0).max(1_000),
      newAccount: z.number().int().min(0).max(1_000),
      firstPurchase: z.number().int().min(0).max(1_000),
      burst: z.number().int().min(0).max(1_000),
      crypto: z.number().int().min(0).max(1_000),
      ipBlocked: z.number().int().min(0).max(1_000),
      disposableEmail: z.number().int().min(0).max(1_000),
      multiAccount: z.number().int().min(0).max(1_000),
    }),
    newAccountMaxHours: z.number().int().min(1).max(8_760),
    burstWindowMinutes: z.number().int().min(1).max(10_080),
    burstCount: z.number().int().min(1).max(1_000),
    blockIpEnabled: z.boolean(),
    blockDisposableEmailEnabled: z.boolean(),
    multiAccountEnabled: z.boolean(),
    fingerprintEnabled: z.boolean(),
    maxAccountsPerIp24h: z.number().int().min(1).max(1_000),
    maxAccountsPerFingerprint: z.number().int().min(1).max(1_000),
    multiAccountWindowHours: z.number().int().min(1).max(8_760),
  })
  .superRefine((value, ctx) => {
    if (value.scoreHoldAt < value.scoreDelayAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scoreHoldAt"],
        message: "scoreHoldAt debe ser >= scoreDelayAt",
      });
    }
    if (!value.enabled) return;
    if (value.highValueThresholdUsd === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["highValueThresholdUsd"],
        message: "requerido al habilitar el motor",
      });
    }
    if (value.manualReviewThresholdUsd === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["manualReviewThresholdUsd"],
        message: "requerido al habilitar el motor",
      });
    }
    if (
      value.highValueThresholdUsd !== null &&
      value.manualReviewThresholdUsd !== null &&
      Number(value.manualReviewThresholdUsd) < Number(value.highValueThresholdUsd)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["manualReviewThresholdUsd"],
        message: "debe ser >= highValueThresholdUsd",
      });
    }
  });

export type FraudSettingsInput = z.output<typeof fraudSettingsInputSchema>;

export type FraudSettingsRow = FraudSettingsInput & {
  updatedAt: string | null;
  updatedBy: string | null;
};

type DbRow = {
  enabled: boolean;
  high_value_threshold_usd: string | null;
  manual_review_threshold_usd: string | null;
  high_value_threshold_bob: string | null;
  manual_review_threshold_bob: string | null;
  delay_minutes: number;
  score_delay_at: number;
  score_hold_at: number;
  points_high_value: number;
  points_manual_review: number;
  points_new_account: number;
  points_first_purchase: number;
  points_burst: number;
  points_crypto: number;
  points_ip_blocked: number;
  points_disposable_email: number;
  points_multi_account: number;
  new_account_max_hours: number;
  burst_window_minutes: number;
  burst_count: number;
  block_ip_enabled: boolean;
  block_disposable_email_enabled: boolean;
  multi_account_enabled: boolean;
  fingerprint_enabled: boolean;
  max_accounts_per_ip_24h: number;
  max_accounts_per_fingerprint: number;
  multi_account_window_hours: number;
  updated_at: string | null;
  updated_by: string | null;
};

function toDto(row: DbRow): FraudSettingsRow {
  return {
    enabled: row.enabled,
    highValueThresholdUsd: row.high_value_threshold_usd,
    manualReviewThresholdUsd: row.manual_review_threshold_usd,
    highValueThresholdBob: row.high_value_threshold_bob,
    manualReviewThresholdBob: row.manual_review_threshold_bob,
    delayMinutes: row.delay_minutes,
    scoreDelayAt: row.score_delay_at,
    scoreHoldAt: row.score_hold_at,
    points: {
      highValue: row.points_high_value,
      manualReview: row.points_manual_review,
      newAccount: row.points_new_account,
      firstPurchase: row.points_first_purchase,
      burst: row.points_burst,
      crypto: row.points_crypto,
      ipBlocked: row.points_ip_blocked,
      disposableEmail: row.points_disposable_email,
      multiAccount: row.points_multi_account,
    },
    newAccountMaxHours: row.new_account_max_hours,
    burstWindowMinutes: row.burst_window_minutes,
    burstCount: row.burst_count,
    blockIpEnabled: row.block_ip_enabled,
    blockDisposableEmailEnabled: row.block_disposable_email_enabled,
    multiAccountEnabled: row.multi_account_enabled,
    fingerprintEnabled: row.fingerprint_enabled,
    maxAccountsPerIp24h: row.max_accounts_per_ip_24h,
    maxAccountsPerFingerprint: row.max_accounts_per_fingerprint,
    multiAccountWindowHours: row.multi_account_window_hours,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

const SETTINGS_COLUMNS = `enabled,
  high_value_threshold_usd::text AS high_value_threshold_usd,
  manual_review_threshold_usd::text AS manual_review_threshold_usd,
  high_value_threshold_bob::text AS high_value_threshold_bob,
  manual_review_threshold_bob::text AS manual_review_threshold_bob,
  delay_minutes, score_delay_at, score_hold_at,
  points_high_value, points_manual_review, points_new_account,
  points_first_purchase, points_burst, points_crypto,
  points_ip_blocked, points_disposable_email, points_multi_account,
  new_account_max_hours, burst_window_minutes, burst_count,
  block_ip_enabled, block_disposable_email_enabled, multi_account_enabled,
  fingerprint_enabled, max_accounts_per_ip_24h, max_accounts_per_fingerprint,
  multi_account_window_hours,
  updated_at::text AS updated_at, updated_by`;

export async function readFraudSettings(
  db: { query: PoolClient["query"] },
): Promise<FraudSettingsRow> {
  const result = await db.query<DbRow>(
    `SELECT ${SETTINGS_COLUMNS} FROM fraud_settings WHERE id = true`,
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(FRAUD_SETTINGS_INVALID);
  return toDto(row);
}

/** Update del singleton + `updated_by`. El audit_log lo agrega el orquestador admin. */
export async function writeFraudSettings(
  db: PoolClient,
  input: { settings: FraudSettingsInput; adminUserId: string },
): Promise<{ before: FraudSettingsRow; after: FraudSettingsRow }> {
  const before = await readFraudSettings(db);
  const s = input.settings;
  const result = await db.query<DbRow>(
    `UPDATE fraud_settings
     SET enabled = $1,
         high_value_threshold_usd = $2::numeric,
         manual_review_threshold_usd = $3::numeric,
         high_value_threshold_bob = $4::numeric,
         manual_review_threshold_bob = $5::numeric,
         delay_minutes = $6,
         score_delay_at = $7,
         score_hold_at = $8,
         points_high_value = $9,
         points_manual_review = $10,
         points_new_account = $11,
         points_first_purchase = $12,
         points_burst = $13,
         points_crypto = $14,
         points_ip_blocked = $15,
         points_disposable_email = $16,
         points_multi_account = $17,
         new_account_max_hours = $18,
         burst_window_minutes = $19,
         burst_count = $20,
         block_ip_enabled = $21,
         block_disposable_email_enabled = $22,
         multi_account_enabled = $23,
         fingerprint_enabled = $24,
         max_accounts_per_ip_24h = $25,
         max_accounts_per_fingerprint = $26,
         multi_account_window_hours = $27,
         updated_by = $28,
         updated_at = now()
     WHERE id = true
     RETURNING ${SETTINGS_COLUMNS}`,
    [
      s.enabled,
      s.highValueThresholdUsd,
      s.manualReviewThresholdUsd,
      s.highValueThresholdBob,
      s.manualReviewThresholdBob,
      s.delayMinutes,
      s.scoreDelayAt,
      s.scoreHoldAt,
      s.points.highValue,
      s.points.manualReview,
      s.points.newAccount,
      s.points.firstPurchase,
      s.points.burst,
      s.points.crypto,
      s.points.ipBlocked,
      s.points.disposableEmail,
      s.points.multiAccount,
      s.newAccountMaxHours,
      s.burstWindowMinutes,
      s.burstCount,
      s.blockIpEnabled,
      s.blockDisposableEmailEnabled,
      s.multiAccountEnabled,
      s.fingerprintEnabled,
      s.maxAccountsPerIp24h,
      s.maxAccountsPerFingerprint,
      s.multiAccountWindowHours,
      input.adminUserId,
    ],
  );
  const row = result.rows[0];
  if (!row) throw new BusinessError(FRAUD_SETTINGS_INVALID);
  return { before, after: toDto(row) };
}
