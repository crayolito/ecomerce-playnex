/**
 * Contrato canónico de provisión (dueño: Entrega; implementación: Vemper).
 * Entrega NO ejecuta `fulfill` en su tick: inserta el intent `provider_orders`.
 */

export type ProviderFulfillmentRequest = {
  orderItemId: string;
  orderId: string;
  providerVariantId: string;
  externalPriceId: string;
  quantity: number;
  inputData: Record<string, unknown>;
  /** `<order_item_id>-<attempt_no>`; el reintento usa la MISMA clave. */
  idempotencyKey: string;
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
  isAvailable(): boolean;
  fulfill(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
}

/** Sin implementación activa: nunca simula entrega (AC-E7). */
export const unavailableProviderPort: ProviderFulfillmentPort = {
  isAvailable: () => false,
  fulfill: async () => ({ kind: "failed", code: "PROVIDER_PORT_UNAVAILABLE", retryable: false }),
};
