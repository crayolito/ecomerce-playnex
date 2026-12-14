/**
 * Registro de modos y disponibilidad de métodos de pago (D1/E1, AC-PC-19/21).
 * Todo es código: no se crean métodos desde el admin.
 */
export type PaymentMethodCode = "binance_pay" | "qr_bob";
export type PaymentCheckoutMode = "fixed_qr" | "api" | "manual_qr";

export type PaymentMethodRegistryEntry = {
  methodCode: PaymentMethodCode;
  currency: string;
  defaultMode: PaymentCheckoutMode;
  allowedModes: readonly PaymentCheckoutMode[];
  /** En v1 la API de Binance Pay sigue apagada aunque el flag esté presente. */
  allowApiMode: boolean;
  qrStatic: boolean;
};

export const PAYMENT_METHOD_REGISTRY: Readonly<
  Record<PaymentMethodCode, PaymentMethodRegistryEntry>
> = {
  binance_pay: {
    methodCode: "binance_pay",
    currency: "USDT",
    defaultMode: "fixed_qr",
    allowedModes: ["fixed_qr", "api"],
    allowApiMode: false,
    qrStatic: true,
  },
  qr_bob: {
    methodCode: "qr_bob",
    currency: "BOB",
    defaultMode: "manual_qr",
    allowedModes: ["manual_qr"],
    allowApiMode: false,
    qrStatic: false,
  },
};

export const PAYMENT_QR_STATIC_METHODS: readonly PaymentMethodCode[] = ["binance_pay"];
export const BINANCE_PAY_API_MODE_ENV = "BINANCE_PAY_API_MODE";

export function getPaymentMethodEntry(
  methodCode: string,
): PaymentMethodRegistryEntry | null {
  if (methodCode === "binance_pay" || methodCode === "qr_bob") {
    return PAYMENT_METHOD_REGISTRY[methodCode];
  }
  return null;
}

export function isQrStaticMethod(methodCode: string): boolean {
  const entry = getPaymentMethodEntry(methodCode);
  return entry?.qrStatic === true;
}

type ModeEnv = Record<string, string | undefined> | NodeJS.ProcessEnv;

/**
 * Modo operativo actual. Para `binance_pay` rige `fixed_qr` por defecto; `api`
 * solo se activaría con flag explícito + allowApiMode futuro (hoy false).
 */
export function resolveCheckoutMode(
  methodCode: string,
  env: ModeEnv = process.env,
): PaymentCheckoutMode | null {
  const entry = getPaymentMethodEntry(methodCode);
  if (!entry) return null;
  if (entry.methodCode === "qr_bob") return "manual_qr";
  if (entry.allowApiMode && env[BINANCE_PAY_API_MODE_ENV] === "api") {
    return "api";
  }
  return entry.defaultMode;
}

export type PaymentMethodAvailabilityInput = {
  methodCode: string;
  mode?: PaymentCheckoutMode | null;
  /** En fixed_qr: existe versión QR publicada y verificada (AC-PC-30). */
  qrPublishedVerified: boolean;
  /** En fixed_qr: Cloudinary configurado (asset servible). */
  cloudinaryConfigured: boolean;
  /** En api: el juego completo de credenciales se resolvió/descifró OK. */
  completeCredentials: boolean;
};

/**
 * Disponibilidad E1/AC-PC-21:
 * - fixed_qr: QR published+verificado y Cloudinary; no exige credenciales.
 * - api: juego completo de credenciales; no exige QR (y en v1 allowApiMode=false
 *   mantiene la API apagada hasta una verificación futura).
 * - manual_qr (qr_bob): siempre disponible como hoy (sin regresión).
 */
export function isPaymentMethodAvailable(
  input: PaymentMethodAvailabilityInput,
): boolean {
  const entry = getPaymentMethodEntry(input.methodCode);
  if (!entry) return false;
  const mode = input.mode ?? entry.defaultMode;
  if (!entry.allowedModes.includes(mode)) return false;

  if (mode === "manual_qr") return true;
  if (mode === "fixed_qr") {
    return (
      entry.qrStatic &&
      input.qrPublishedVerified &&
      input.cloudinaryConfigured
    );
  }
  if (mode === "api") {
    return input.completeCredentials;
  }
  return false;
}
