import "server-only";
import type { Pool, PoolClient } from "pg";
import { SETTINGS_INVALID } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import {
  fraudSettingsInputSchema,
  readFraudSettings,
  writeFraudSettings,
  type FraudSettingsInput,
  type FraudSettingsRow,
} from "../../antifraud/admin/settings";
import type {
  FraudSettingsDTO,
  FraudSettingsPort,
} from "../ports/fraud-settings-port";

/**
 * POR QUÉ esta dependencia: Antifraude es dueño del singleton `fraud_settings`
 * (esquema, CHECKs y validación espejo). Admin solo aporta la superficie de
 * edición, así que delega lectura/escritura y adapta camelCase plano ↔ input
 * anidado; NO reimplementa validación ni SQL de fraude ni edita `features/antifraud`.
 */
function fromRow(row: FraudSettingsRow): FraudSettingsDTO {
  return {
    enabled: row.enabled,
    highValueThresholdUsd: row.highValueThresholdUsd,
    manualReviewThresholdUsd: row.manualReviewThresholdUsd,
    highValueThresholdBob: row.highValueThresholdBob,
    manualReviewThresholdBob: row.manualReviewThresholdBob,
    delayMinutes: row.delayMinutes,
    scoreDelayAt: row.scoreDelayAt,
    scoreHoldAt: row.scoreHoldAt,
    pointsHighValue: row.points.highValue,
    pointsManualReview: row.points.manualReview,
    pointsNewAccount: row.points.newAccount,
    pointsFirstPurchase: row.points.firstPurchase,
    pointsBurst: row.points.burst,
    pointsCrypto: row.points.crypto,
    pointsIpBlocked: row.points.ipBlocked,
    pointsDisposableEmail: row.points.disposableEmail,
    pointsMultiAccount: row.points.multiAccount,
    newAccountMaxHours: row.newAccountMaxHours,
    burstWindowMinutes: row.burstWindowMinutes,
    burstCount: row.burstCount,
    blockIpEnabled: row.blockIpEnabled,
    blockDisposableEmailEnabled: row.blockDisposableEmailEnabled,
    multiAccountEnabled: row.multiAccountEnabled,
    fingerprintEnabled: row.fingerprintEnabled,
    maxAccountsPerIp24h: row.maxAccountsPerIp24h,
    maxAccountsPerFingerprint: row.maxAccountsPerFingerprint,
    multiAccountWindowHours: row.multiAccountWindowHours,
  };
}

function toInput(dto: FraudSettingsDTO): FraudSettingsInput {
  return {
    enabled: dto.enabled,
    highValueThresholdUsd: dto.highValueThresholdUsd,
    manualReviewThresholdUsd: dto.manualReviewThresholdUsd,
    highValueThresholdBob: dto.highValueThresholdBob,
    manualReviewThresholdBob: dto.manualReviewThresholdBob,
    delayMinutes: dto.delayMinutes,
    scoreDelayAt: dto.scoreDelayAt,
    scoreHoldAt: dto.scoreHoldAt,
    points: {
      highValue: dto.pointsHighValue,
      manualReview: dto.pointsManualReview,
      newAccount: dto.pointsNewAccount,
      firstPurchase: dto.pointsFirstPurchase,
      burst: dto.pointsBurst,
      crypto: dto.pointsCrypto,
      ipBlocked: dto.pointsIpBlocked,
      disposableEmail: dto.pointsDisposableEmail,
      multiAccount: dto.pointsMultiAccount,
    },
    newAccountMaxHours: dto.newAccountMaxHours,
    burstWindowMinutes: dto.burstWindowMinutes,
    burstCount: dto.burstCount,
    blockIpEnabled: dto.blockIpEnabled,
    blockDisposableEmailEnabled: dto.blockDisposableEmailEnabled,
    multiAccountEnabled: dto.multiAccountEnabled,
    fingerprintEnabled: dto.fingerprintEnabled,
    maxAccountsPerIp24h: dto.maxAccountsPerIp24h,
    maxAccountsPerFingerprint: dto.maxAccountsPerFingerprint,
    multiAccountWindowHours: dto.multiAccountWindowHours,
  };
}

export const fraudSettingsAdapter: FraudSettingsPort<Pick<Pool, "query">, PoolClient> = {
  async getFraudSettings(db) {
    return fromRow(await readFraudSettings(db));
  },

  async updateFraudSettings(client, patch, actorUserId) {
    const current = fromRow(await readFraudSettings(client));
    const parsed = fraudSettingsInputSchema.safeParse(
      toInput({ ...current, ...patch }),
    );
    if (!parsed.success) throw new BusinessError(SETTINGS_INVALID);
    const out = await writeFraudSettings(client, {
      settings: parsed.data,
      adminUserId: actorUserId,
    });
    return fromRow(out.after);
  },
};
