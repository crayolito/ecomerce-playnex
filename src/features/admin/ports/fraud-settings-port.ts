/**
 * Contrato del singleton `fraud_settings` (dueño: Antifraude; superficie: Admin CFG).
 * PURO: sin `pg`, `next/*` ni `server-only`. La implementación vive en `infra/` y
 * delega en Antifraude, que es dueño de la validación espejo de sus CHECK y del `updated_by`.
 *
 * `id`, `updated_by` y `updated_at` NO son editables: quedan fuera del DTO y del patch.
 */
export type FraudSettingsDTO = {
  enabled: boolean;
  highValueThresholdUsd: string | null;
  manualReviewThresholdUsd: string | null;
  highValueThresholdBob: string | null;
  manualReviewThresholdBob: string | null;
  delayMinutes: number;
  scoreDelayAt: number;
  scoreHoldAt: number;
  pointsHighValue: number;
  pointsManualReview: number;
  pointsNewAccount: number;
  pointsFirstPurchase: number;
  pointsBurst: number;
  pointsCrypto: number;
  pointsIpBlocked: number;
  pointsDisposableEmail: number;
  pointsMultiAccount: number;
  newAccountMaxHours: number;
  burstWindowMinutes: number;
  burstCount: number;
  blockIpEnabled: boolean;
  blockDisposableEmailEnabled: boolean;
  multiAccountEnabled: boolean;
  fingerprintEnabled: boolean;
  maxAccountsPerIp24h: number;
  maxAccountsPerFingerprint: number;
  multiAccountWindowHours: number;
};

/** Allowlist columna a columna (27 editables; 2 BOB quedan legado oculto en UI); ningún otro campo viaja al UPDATE. */
export type FraudSettingsPatch = Partial<FraudSettingsDTO>;

/**
 * Tipos de conexión parametrizados para que el contrato no dependa de `pg`:
 * el adapter los fija con `Pool`/`PoolClient` reales.
 */
export type FraudSettingsPort<Db, Client = Db> = {
  getFraudSettings(db: Db): Promise<FraudSettingsDTO>;
  updateFraudSettings(
    client: Client,
    patch: FraudSettingsPatch,
    actorUserId: string,
  ): Promise<FraudSettingsDTO>;
};
