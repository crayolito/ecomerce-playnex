/**
 * Metadata de los 25 controles de CFG-7 (singleton `fraud_settings`).
 * PURO: lo consumen el formulario y los tests de contrato. Cada `min`/`max`/regla
 * se deriva del CHECK real de `0006_antifraude.sql`, no de una descripción genérica.
 */
import type { FraudSettingsDTO } from "../ports/fraud-settings-port";

export type FraudSettingsFieldKey = keyof FraudSettingsDTO;
export type FraudSettingsKind = "switch" | "int" | "money";

export type FraudSettingsField = {
  /** Columna real en `fraud_settings` (el test de contrato la compara). */
  column: string;
  /** Path camelCase del DTO. */
  key: FraudSettingsFieldKey;
  group: string;
  label: string;
  help: string;
  kind: FraudSettingsKind;
  min?: number;
  max?: number;
  nullable?: boolean;
};

const GENERAL = "General y bandas";
const POINTS = "Puntos por señal";
const LEVEL_B = "Reglas nivel B";

const points = (column: string, key: FraudSettingsFieldKey, label: string, signal: string): FraudSettingsField => ({
  column,
  key,
  group: POINTS,
  label,
  help: `Entero ≥ 0 (fraud_settings_${column}_check); ${signal}; 0 = no puntúa.`,
  kind: "int",
  min: 0,
});

export const FRAUD_SETTINGS_FIELDS: readonly FraudSettingsField[] = [
  {
    column: "enabled", key: "enabled", group: GENERAL, label: "Motor activo",
    help: "Si está activo, ambos umbrales son obligatorios y revisión ≥ alto valor (ck_fraud_enable_thresholds).",
    kind: "switch",
  },
  {
    column: "high_value_threshold_bob", key: "highValueThresholdBob", group: GENERAL,
    label: "Umbral de alto valor (BOB)",
    help: "Monto BOB ≥ 0 y nullable; obligatorio al habilitar el motor (ck_fraud_enable_thresholds).",
    kind: "money", min: 0, nullable: true,
  },
  {
    column: "manual_review_threshold_bob", key: "manualReviewThresholdBob", group: GENERAL,
    label: "Umbral de revisión manual (BOB)",
    help: "Monto BOB ≥ 0 y ≥ alto valor cuando el motor está activo (ck_fraud_enable_thresholds).",
    kind: "money", min: 0, nullable: true,
  },
  {
    column: "delay_minutes", key: "delayMinutes", group: GENERAL, label: "Demora (minutos)",
    help: "0–1440 minutos (fraud_settings_delay_minutes_check).",
    kind: "int", min: 0, max: 1440,
  },
  {
    column: "score_delay_at", key: "scoreDelayAt", group: GENERAL, label: "Score para demora",
    help: "Entero ≥ 0 (fraud_settings_score_delay_at_check); hold ≥ delay (ck_fraud_bands).",
    kind: "int", min: 0,
  },
  {
    column: "score_hold_at", key: "scoreHoldAt", group: GENERAL, label: "Score para retención",
    help: "Entero ≥ 0 (fraud_settings_score_hold_at_check); hold ≥ delay (ck_fraud_bands).",
    kind: "int", min: 0,
  },
  points("points_high_value", "pointsHighValue", "Puntos: alto valor", "señal monto alto"),
  points("points_manual_review", "pointsManualReview", "Puntos: revisión manual", "señal revisión manual"),
  points("points_new_account", "pointsNewAccount", "Puntos: cuenta nueva", "señal cuenta nueva"),
  points("points_first_purchase", "pointsFirstPurchase", "Puntos: primera compra", "señal primera compra"),
  points("points_burst", "pointsBurst", "Puntos: ráfaga", "señal ráfaga de compras"),
  points("points_crypto", "pointsCrypto", "Puntos: cripto", "señal pago cripto"),
  points("points_ip_blocked", "pointsIpBlocked", "Puntos: IP bloqueada", "señal IP bloqueada"),
  points("points_disposable_email", "pointsDisposableEmail", "Puntos: email desechable", "señal email desechable"),
  points("points_multi_account", "pointsMultiAccount", "Puntos: multi-cuenta", "señal multi-cuenta"),
  {
    column: "new_account_max_hours", key: "newAccountMaxHours", group: LEVEL_B, label: "Cuenta nueva (horas)",
    help: "Entero > 0 (fraud_settings_new_account_max_hours_check).",
    kind: "int", min: 1,
  },
  {
    column: "burst_window_minutes", key: "burstWindowMinutes", group: LEVEL_B, label: "Ventana de ráfaga (minutos)",
    help: "Entero > 0 (fraud_settings_burst_window_minutes_check).",
    kind: "int", min: 1,
  },
  {
    column: "burst_count", key: "burstCount", group: LEVEL_B, label: "Compras por ráfaga",
    help: "Entero > 0 (fraud_settings_burst_count_check).",
    kind: "int", min: 1,
  },
  {
    column: "fingerprint_enabled", key: "fingerprintEnabled", group: LEVEL_B, label: "Huella activa",
    help: "Solo aplica con huella activa; habilita max_accounts_per_fingerprint.",
    kind: "switch",
  },
  {
    column: "max_accounts_per_fingerprint", key: "maxAccountsPerFingerprint", group: LEVEL_B,
    label: "Cuentas por huella",
    help: "Entero > 0 (fraud_settings_max_accounts_per_fingerprint_check); solo aplica con huella activa.",
    kind: "int", min: 1,
  },
  {
    column: "multi_account_enabled", key: "multiAccountEnabled", group: LEVEL_B, label: "Control multi-cuenta",
    help: "Switch sin CHECK propio; habilita el límite de cuentas por IP.",
    kind: "switch",
  },
  {
    column: "max_accounts_per_ip_24h", key: "maxAccountsPerIp24h", group: LEVEL_B, label: "Cuentas por IP (24 h)",
    help: "Entero > 0 (fraud_settings_max_accounts_per_ip_24h_check).",
    kind: "int", min: 1,
  },
  {
    column: "multi_account_window_hours", key: "multiAccountWindowHours", group: LEVEL_B, label: "Ventana multi-cuenta (horas)",
    help: "Entero > 0 (fraud_settings_multi_account_window_hours_check).",
    kind: "int", min: 1,
  },
  {
    column: "block_ip_enabled", key: "blockIpEnabled", group: LEVEL_B, label: "Bloquear IP",
    help: "Switch sin CHECK propio; bloquea IPs de la lista operativa.",
    kind: "switch",
  },
  {
    column: "block_disposable_email_enabled", key: "blockDisposableEmailEnabled", group: LEVEL_B,
    label: "Bloquear email desechable",
    help: "Switch sin CHECK propio; bloquea dominios descartables.",
    kind: "switch",
  },
];
