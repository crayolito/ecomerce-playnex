/**
 * Contrato canónico de provisión (dueño: Entrega; implementación: Central One/Hexz/ZonaMovie).
 * Entrega NO ejecuta `fulfill` en su tick: inserta el intent `provider_orders`.
 *
 * Enmienda A-1/A-3 de `specs/entrega-chat` (Proveedores v2): el puerto es POR
 * proveedor (no hay "puerto global") y el request lleva la ventana de idempotencia
 * para que el adapter pueda reconciliar antes de volver a crear.
 */

export type ProviderFulfillmentRequest = {
  orderItemId: string;
  orderId: string;
  /** A-1: `centralone` | `hexz` | `zonamovie` | …; sale de `provider_variants.provider`, nunca de un literal. */
  provider: string;
  providerVariantId: string;
  externalPriceId: string;
  quantity: number;
  inputData: Record<string, unknown>;
  /** `<order_item_id>-<attempt_no>`; el reintento usa la MISMA clave. */
  idempotencyKey: string;
  /** A-3: número de intento lógico (lo fija Entrega, no se recalcula). */
  attemptNo: number;
  /** A-3: ISO del último intento HTTP, o null si es el primero. */
  previousAttemptAt: string | null;
  /** A-3: clave de correlación en el proveedor — `playnex:<order_item_id>`. */
  externalRef: string;
  correlationId: string;
};

export type ProviderFulfillmentResult =
  | {
      kind: "delivered";
      content: unknown;
      externalOrderId: string | null;
      costTotalUsd: string | null;
    }
  | { kind: "pending"; externalOrderId: string | null }
  | { kind: "failed"; code: string; retryable: boolean };

export interface ProviderFulfillmentPort {
  /** A-1: consulta por proveedor (cuenta habilitada, secreto y saldo conocidos). */
  isAvailable(provider: string): boolean;
  fulfill(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
  /** A-3: sólo lectura, adopta un resultado existente. NUNCA crea. */
  reconcile?(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
}

/** Sin implementación activa: nunca simula entrega (AC-E7). */
export const unavailableProviderPort: ProviderFulfillmentPort = {
  isAvailable: () => false,
  fulfill: async () => ({ kind: "failed", code: "PROVIDER_PORT_UNAVAILABLE", retryable: false }),
};
