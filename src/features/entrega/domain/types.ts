/** Tipos puros del dominio de entrega. Sin pg/next/server-only. */

export type OrderStatus =
  | "pending_payment"
  | "paid"
  | "fulfilling"
  | "completed"
  | "expired"
  | "cancelled";

export type ItemStatus =
  | "pending"
  | "reserved"
  | "processing"
  | "awaiting_manual"
  | "delivered"
  | "failed"
  | "cancelled";

export type FulfillmentType =
  | "own_stock"
  | "manual_chat"
  | "provider_code"
  | "provider_topup";

export type DeliverySource = "own_stock" | "provider" | "admin_manual";

export type ManualFulfillmentType = "account_pool" | "code_pool" | "manual_topup";

export const FAILURE_REASON = {
  unstockCount: "OWN_STOCK_UNIT_COUNT_MISMATCH",
  unstockPayload: "OWN_STOCK_PAYLOAD_INVALID",
  unknownType: "UNKNOWN_FULFILLMENT_TYPE",
  providerVariantMissing: "PROVIDER_VARIANT_MISSING",
  providerUnavailable: "PROVIDER_PORT_UNAVAILABLE",
  providerFailed: "PROVIDER_FULFILLMENT_FAILED",
} as const;

export type FailureReason = (typeof FAILURE_REASON)[keyof typeof FAILURE_REASON];

export type DeliveryField = { label: string; value: string };

export type OrderItemForPlan = {
  fulfillmentType: FulfillmentType;
  manualFulfillmentType?: ManualFulfillmentType | null;
  fulfillmentStatus: ItemStatus;
  providerVariantId: string | null;
  externalPriceId: string | null;
};

export type ItemPlan =
  | { kind: "own_stock" }
  | { kind: "manual" }
  | { kind: "manual_stock" }
  | {
      kind: "provider";
      providerVariantId: string;
      externalPriceId: string;
    }
  | { kind: "skip"; reason: "terminal" }
  | { kind: "fail"; code: "UNKNOWN_FULFILLMENT_TYPE" | "PROVIDER_VARIANT_MISSING" };

export type OrderStateTransition =
  | { kind: "noop" }
  | {
      kind: "transition";
      status: "fulfilling" | "completed";
      setCompletedAt: boolean;
      raiseAttention: boolean;
    };
