import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";
import type { FraudSettingsSnapshot } from "../domain/types";

type SettingsRow = {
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
};

export function rowToSnapshot(row: SettingsRow): FraudSettingsSnapshot {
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
  };
}

/** Snapshot del singleton. Fila ausente = configuración inválida (fail-closed del caller). */
export async function loadFraudSettings(
  db: Queryable,
): Promise<FraudSettingsSnapshot | null> {
  const result = await db.query<SettingsRow>(
    `SELECT enabled,
            high_value_threshold_usd::text AS high_value_threshold_usd,
            manual_review_threshold_usd::text AS manual_review_threshold_usd,
            high_value_threshold_bob::text AS high_value_threshold_bob,
            manual_review_threshold_bob::text AS manual_review_threshold_bob,
            delay_minutes, score_delay_at, score_hold_at,
            points_high_value, points_manual_review, points_new_account,
            points_first_purchase, points_burst, points_crypto,
            points_ip_blocked, points_disposable_email, points_multi_account,
            new_account_max_hours, burst_window_minutes, burst_count,
            block_ip_enabled, block_disposable_email_enabled,
            multi_account_enabled, fingerprint_enabled,
            max_accounts_per_ip_24h, max_accounts_per_fingerprint,
            multi_account_window_hours
     FROM fraud_settings
     WHERE id = true`,
  );
  const row = result.rows[0];
  return row ? rowToSnapshot(row) : null;
}
