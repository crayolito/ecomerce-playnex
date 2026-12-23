/**
 * Metadata de los 25 controles visibles de CFG-7 (singleton `fraud_settings`).
 * Los umbrales de pedidos se editan en USD; las columnas BOB quedan legado oculto.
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

const ACTIVATION = "Activación del motor";
const THRESHOLDS = "Umbrales de monto y decisión";
const POINTS = "Puntajes por señal";
const WINDOWS = "Ventanas y tiempos";
const CONTROLS = "Controles de cuenta y dispositivo";

const points = (column: string, key: FraudSettingsFieldKey, label: string, help: string): FraudSettingsField => ({
  column,
  key,
  group: POINTS,
  label,
  help,
  kind: "int",
  min: 0,
});

export const FRAUD_SETTINGS_FIELDS: readonly FraudSettingsField[] = [
  {
    column: "enabled", key: "enabled", group: ACTIVATION, label: "Motor antifraude activado",
    help: "Si está activado, cada pedido pagado se evalúa y puede liberarse normal, demorarse o quedar retenido para revisión manual; si está desactivado, los pedidos pagados se liberan sin evaluar (los controles con su propio interruptor siguen funcionando). Estado: activado o desactivado. Ejemplo: desactivado, un pedido pagado se libera al instante sin calcular puntaje.",
    kind: "switch",
  },
  {
    column: "high_value_threshold_usd", key: "highValueThresholdUsd", group: THRESHOLDS,
    label: "Umbral de alto valor (USD)",
    help: "Si el total del pedido en dólares es igual o mayor a este valor, se suma el puntaje de alto valor; por sí solo no manda el pedido a revisión manual. Rango: monto en USD de 0 hacia arriba, hasta 2 decimales; vacío = sin umbral (solo con el motor desactivado). Obligatorio al activar el motor y debe ser menor o igual al umbral de revisión manual. Los pedidos históricos en bolivianos se comparan con su umbral legado en Bs. Ejemplo: con 72, un pedido de USD 85 suma los puntos de alto valor.",
    kind: "money", min: 0, nullable: true,
  },
  {
    column: "manual_review_threshold_usd", key: "manualReviewThresholdUsd", group: THRESHOLDS,
    label: "Umbral de revisión manual (USD)",
    help: "Si el total del pedido en dólares es igual o mayor a este valor, el pedido queda retenido para revisión manual aunque el puntaje sea bajo, y además suma el puntaje de revisión manual. Rango: monto en USD de 0 hacia arriba, hasta 2 decimales; vacío = sin umbral (solo con el motor desactivado). Obligatorio al activar el motor y debe ser mayor o igual al umbral de alto valor. Los pedidos históricos en bolivianos se comparan con su umbral legado en Bs. Ejemplo: con 300, un pedido de USD 350 va a revisión manual.",
    kind: "money", min: 0, nullable: true,
  },
  {
    column: "score_delay_at", key: "scoreDelayAt", group: THRESHOLDS, label: "Puntaje mínimo para demora",
    help: "Desde este puntaje (inclusive, mayor o igual) y por debajo del puntaje de retención, el pedido espera la demora configurada antes de liberarse. Rango: entero de 0 hacia arriba; no puede superar el puntaje de retención. Ejemplo: con 31, un pedido de 35 puntos entra en demora (si la demora es mayor a 0).",
    kind: "int", min: 0,
  },
  {
    column: "score_hold_at", key: "scoreHoldAt", group: THRESHOLDS, label: "Puntaje mínimo para retención",
    help: "Desde este puntaje (inclusive, mayor o igual) el pedido queda retenido para revisión manual. Rango: entero de 0 hacia arriba; debe ser mayor o igual al puntaje mínimo para demora. Ejemplo: con 51, un pedido que suma 60 puntos queda retenido.",
    kind: "int", min: 0,
  },
  {
    column: "delay_minutes", key: "delayMinutes", group: THRESHOLDS, label: "Demora antes de liberar (minutos)",
    help: "Minutos que espera un pedido en la banda de demora antes de liberarse solo. Rango: entero de 0 a 1440. Ejemplo: 30 demora media hora; 0 anula la demora y los pedidos de esa banda se liberan como normales.",
    kind: "int", min: 0, max: 1440,
  },
  points("points_high_value", "pointsHighValue", "Puntos por alto valor",
    "Puntos que suma un pedido cuando su monto llega o supera el umbral de alto valor. Rango: entero de 0 hacia arriba. Ejemplo: 30 suma 30 puntos; 0 no puntúa."),
  points("points_manual_review", "pointsManualReview", "Puntos por revisión manual",
    "Puntos que suma un pedido cuando su monto llega o supera el umbral de revisión manual (además del retenido por monto). Rango: entero de 0 hacia arriba. Ejemplo: 20 suma 20 puntos; 0 no puntúa."),
  points("points_new_account", "pointsNewAccount", "Puntos por cuenta nueva",
    "Puntos que suma un comprador cuya cuenta o primer pedido tiene menos horas que la ventana de cuenta nueva. Rango: entero de 0 hacia arriba. Ejemplo: con ventana de 24 h, una cuenta creada hace 2 h suma 20 puntos; 0 no puntúa."),
  points("points_first_purchase", "pointsFirstPurchase", "Puntos por primera compra",
    "Puntos que suma el pedido cuando el comprador no tiene compras previas pagadas, en preparación o completadas. Rango: entero de 0 hacia arriba. Ejemplo: 10 suma 10 puntos en su primera compra; 0 no puntúa."),
  points("points_burst", "pointsBurst", "Puntos por ráfaga de pedidos",
    "Puntos que suma un pedido cuando en la ventana de ráfaga el comprador ya tiene la cantidad de pedidos configurada, sin contar el actual. Rango: entero de 0 hacia arriba. Ejemplo: con ventana de 60 minutos y 3 pedidos, el cuarto pedido de esa hora suma 15 puntos; 0 no puntúa."),
  points("points_crypto", "pointsCrypto", "Puntos por pago en cripto",
    "Puntos que suma un pedido pagado con Binance Pay; los demás medios de pago no suman por esta señal. Rango: entero de 0 hacia arriba. Ejemplo: 5 suma 5 puntos en pagos con Binance Pay; 0 no puntúa."),
  points("points_ip_blocked", "pointsIpBlocked", "Puntos por IP bloqueada (reservado)",
    "Hoy solo se suma cuando el pedido ya quedó retenido por estar la IP o el email en las listas de bloqueo; como la retención ocurre igual por la lista, no cambia la decisión. Rango: entero de 0 hacia arriba. Ejemplo: cualquier valor distinto de 0 no altera el resultado actual."),
  points("points_disposable_email", "pointsDisposableEmail", "Puntos por email desechable (sin efecto)",
    "Reservado: hoy el motor no suma este puntaje. Un dominio desechable de la lista bloquea el registro o el checkout de invitado, o retiene el pedido pagado directamente, sin sumar puntos. Rango: entero de 0 hacia arriba. Ejemplo: cualquier valor no cambia la decisión actual."),
  points("points_multi_account", "pointsMultiAccount", "Puntos por multi-cuenta (sin efecto)",
    "Reservado: hoy el motor no suma este puntaje. La multi-cuenta se controla con los límites de cuentas por dispositivo o por IP, que rechazan registro, inicio de sesión o checkout directamente. Rango: entero de 0 hacia arriba. Ejemplo: cualquier valor no cambia la decisión actual."),
  {
    column: "new_account_max_hours", key: "newAccountMaxHours", group: WINDOWS, label: "Antigüedad de cuenta nueva (horas)",
    help: "Una cuenta o un email de invitado con menos horas que este valor suma los puntos de cuenta nueva. Rango: entero de 1 hacia arriba. Ejemplo: 24 considera nueva una cuenta durante su primer día.",
    kind: "int", min: 1,
  },
  {
    column: "burst_window_minutes", key: "burstWindowMinutes", group: WINDOWS, label: "Ventana de ráfaga (minutos)",
    help: "Ventana hacia atrás en la que se cuentan los pedidos no vencidos del mismo comprador para detectar ráfagas. Rango: entero de 1 hacia arriba. Ejemplo: 60 cuenta los pedidos de la última hora.",
    kind: "int", min: 1,
  },
  {
    column: "burst_count", key: "burstCount", group: WINDOWS, label: "Pedidos para activar la ráfaga",
    help: "Cantidad de pedidos en la ventana, sin contar el pedido actual, a partir de la cual el pedido suma los puntos de ráfaga. Rango: entero de 1 hacia arriba. Ejemplo: con 3, cuando el comprador ya tiene 3 pedidos en la ventana, el siguiente suma los puntos.",
    kind: "int", min: 1,
  },
  {
    column: "multi_account_window_hours", key: "multiAccountWindowHours", group: WINDOWS, label: "Ventana multi-cuenta (horas)",
    help: "Ventana hacia atrás en horas que se usa para contar los registros desde la misma IP. Rango: entero de 1 hacia arriba. Ejemplo: 24 cuenta los registros de las últimas 24 horas.",
    kind: "int", min: 1,
  },
  {
    column: "fingerprint_enabled", key: "fingerprintEnabled", group: CONTROLS, label: "Control por huella del dispositivo",
    help: "Si está activado, exige la huella del dispositivo al registrarse, iniciar sesión y comprar como invitado, y aplica el máximo de cuentas por dispositivo; en compras con cuenta se guarda sin bloquear. Estado: activado o desactivado. Ejemplo: desactivado, nadie es rechazado por falta de huella.",
    kind: "switch",
  },
  {
    column: "max_accounts_per_fingerprint", key: "maxAccountsPerFingerprint", group: CONTROLS,
    label: "Máximo de cuentas por dispositivo",
    help: "Con el control por huella activado, rechaza registro, inicio de sesión con una cuenta no vinculada y checkout de invitado cuando ya hay tantas cuentas con la misma huella como este valor. Rango: entero de 1 hacia arriba. Ejemplo: 1 permite una sola cuenta por dispositivo; cualquier cuenta adicional se rechaza.",
    kind: "int", min: 1,
  },
  {
    column: "multi_account_enabled", key: "multiAccountEnabled", group: CONTROLS, label: "Límite de cuentas por IP en registro",
    help: "Activa el máximo de cuentas nuevas registradas desde la misma IP dentro de la ventana multi-cuenta; solo aplica al registro, no bloquea inicio de sesión ni checkout. Estado: activado o desactivado. Ejemplo: activado, el registro revisa cuántas cuentas se crearon desde la misma IP en la ventana.",
    kind: "switch",
  },
  {
    column: "max_accounts_per_ip_24h", key: "maxAccountsPerIp24h", group: CONTROLS, label: "Máximo de registros por IP",
    help: "Cuántas cuentas pueden registrarse desde la misma IP dentro de la ventana multi-cuenta; al llegar al límite se rechaza el siguiente registro. Rango: entero de 1 hacia arriba. Ejemplo: 3 permite 3 registros desde la misma IP en la ventana y rechaza el cuarto.",
    kind: "int", min: 1,
  },
  {
    column: "block_ip_enabled", key: "blockIpEnabled", group: CONTROLS, label: "Bloquear IPs de la lista",
    help: "Si está activado, rechaza registro, inicio de sesión y checkout cuando la IP está en la lista de IPs bloqueadas; un pedido pagado desde esa IP igual queda retenido aunque esté desactivado. Estado: activado o desactivado. Ejemplo: activado, un visitante con IP bloqueada no puede registrarse, entrar ni comprar.",
    kind: "switch",
  },
  {
    column: "block_disposable_email_enabled", key: "blockDisposableEmailEnabled", group: CONTROLS,
    label: "Bloquear emails desechables de la lista",
    help: "Si está activado, rechaza el registro y el checkout de invitado cuando el dominio del email está en la lista de dominios desechables (en compras con cuenta no se revisa en el checkout); un pedido pagado con ese dominio igual queda retenido aunque esté desactivado. Estado: activado o desactivado. Ejemplo: activado, un invitado con email de un dominio de la lista no puede comprar.",
    kind: "switch",
  },
];
