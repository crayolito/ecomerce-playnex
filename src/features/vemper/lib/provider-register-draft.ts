/**
 * Borrador puro del alta de proveedor en `/admin/proveedores`: estado editable
 * del drawer, validación previa (mismas reglas que `providerRegistrationSchema`)
 * y armado del payload hacia `registerProviderAction`. Sin React ni red: se
 * testea aislado y el drawer sólo muestra/ortografia los errores que devuelve.
 */

export type ProviderCostCurrency = "USD" | "CREDITS";

export type ProviderRegisterDraft = {
  provider: string;
  displayName: string;
  costCurrency: ProviderCostCurrency;
  creditsUsdRate: string;
  syncIntervalMinutes: string;
  hasWebhooks: boolean;
  idempotencyWindowSeconds: string;
};

export type ProviderRegisterPayload = {
  provider: string;
  displayName: string;
  costCurrency: ProviderCostCurrency;
  creditsUsdRate?: string;
  syncIntervalMinutes?: number;
  hasWebhooks?: boolean;
  idempotencyWindowSeconds?: number | null;
};

export type ProviderRegisterField =
  | "provider"
  | "displayName"
  | "creditsUsdRate"
  | "syncIntervalMinutes"
  | "idempotencyWindowSeconds";

export type ProviderRegisterValidation =
  | { ok: true; payload: ProviderRegisterPayload }
  | { ok: false; errors: Partial<Record<ProviderRegisterField, string>> };

/** Misma regex que `providerRegistrationSchema` (y el CHECK de `provider_accounts`). */
const PROVIDER_ID = /^[a-z][a-z0-9_]{1,31}$/;
/** `numeric(14,6)` positivo serializado; mismo patrón que `creditsUsdRate`. */
const CREDITS_RATE = /^\d{1,8}(\.\d{1,6})?$/;
const MIN_SYNC_INTERVAL = 30;
const MAX_SYNC_INTERVAL = 480;
const MAX_IDEMPOTENCY_SECONDS = 86_400;
/** Default documentado del schema/aplicación (2 horas). */
export const DEFAULT_SYNC_INTERVAL_MINUTES = 120;

export function emptyProviderDraft(): ProviderRegisterDraft {
  return {
    provider: "",
    displayName: "",
    costCurrency: "CREDITS",
    creditsUsdRate: "",
    syncIntervalMinutes: String(DEFAULT_SYNC_INTERVAL_MINUTES),
    hasWebhooks: false,
    idempotencyWindowSeconds: "",
  };
}

/**
 * Valida y normaliza el borrador con las MISMAS reglas que el servidor; el
 * drawer no puede mandar algo que el schema vaya a rechazar. `creditsUsdRate`
 * se omite para `USD` (no aplica); para `CREDITS` es obligatoria y positiva.
 */
export function buildProviderRegisterPayload(
  draft: ProviderRegisterDraft,
): ProviderRegisterValidation {
  const errors: Partial<Record<ProviderRegisterField, string>> = {};

  const provider = draft.provider.trim();
  if (!PROVIDER_ID.test(provider)) {
    errors.provider = "Clave inválida: minúsculas, dígitos o _ (2–32, empieza con letra).";
  }

  const displayName = draft.displayName.trim();
  if (displayName.length < 1 || displayName.length > 80) {
    errors.displayName = "El nombre visible debe tener entre 1 y 80 caracteres.";
  }

  const rate = draft.creditsUsdRate.trim();
  if (draft.costCurrency === "CREDITS") {
    if (!CREDITS_RATE.test(rate) || Number(rate) <= 0) {
      errors.creditsUsdRate = "La tasa USD/crédito es obligatoria y debe ser mayor que 0.";
    }
  }

  const intervalRaw = draft.syncIntervalMinutes.trim();
  const interval = Number(intervalRaw);
  if (
    intervalRaw === "" ||
    !Number.isInteger(interval) ||
    interval < MIN_SYNC_INTERVAL ||
    interval > MAX_SYNC_INTERVAL
  ) {
    errors.syncIntervalMinutes = `El intervalo de sync debe ser un entero entre ${MIN_SYNC_INTERVAL} y ${MAX_SYNC_INTERVAL} min.`;
  }

  const windowRaw = draft.idempotencyWindowSeconds.trim();
  let idempotencyWindowSeconds: number | null | undefined;
  if (windowRaw === "") {
    idempotencyWindowSeconds = null;
  } else {
    const parsed = Number(windowRaw);
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed > MAX_IDEMPOTENCY_SECONDS) {
      errors.idempotencyWindowSeconds = `La ventana de idempotencia debe ser un entero entre 1 y ${MAX_IDEMPOTENCY_SECONDS} s (o vacía).`;
    } else {
      idempotencyWindowSeconds = parsed;
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const payload: ProviderRegisterPayload = {
    provider,
    displayName,
    costCurrency: draft.costCurrency,
    syncIntervalMinutes: interval,
    hasWebhooks: draft.hasWebhooks,
    idempotencyWindowSeconds,
  };
  if (draft.costCurrency === "CREDITS") payload.creditsUsdRate = rate;
  return { ok: true, payload };
}
