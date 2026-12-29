import "server-only";
import type { PriceRegion } from "../../../lib/currency/region-pricing";
import type { SessionDTO } from "../../../lib/session/types";
import type { ResolvedUnitPrice } from "../../product-detail/lib/price-resolver";
import type { StoreCurrency } from "../../product-detail/lib/price-fx";
import type { CheckoutMethodCode } from "./method-matrix";

export type CatalogPricePort = {
  resolve(input: {
    variantId: string;
    session: SessionDTO | null;
    currency: StoreCurrency;
    region?: PriceRegion;
    db: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };
  }): Promise<ResolvedUnitPrice>;
};

export type StartPaymentCommand = {
  orderId: string;
  publicCode: string;
  amount: string;
  currency: StoreCurrency;
  buyerType: "guest" | "customer" | "reseller";
  userId: string | null;
  priceAudience: "client" | "reseller";
  fxRateToBob: string;
  expiresAt: string;
  methodCode: CheckoutMethodCode;
  correlationId: string;
};

export type StartPaymentResult =
  | { ok: true; providerRef: string | null }
  | { ok: false; code: string; retryable: boolean };

export type StartPaymentPort = {
  start(command: StartPaymentCommand): Promise<StartPaymentResult>;
};

export type ReleaseStockPort = {
  releaseForOrder(input: {
    orderId: string;
    db: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }> };
  }): Promise<number>;
};

/** Turnstile pre-TX; U4 provee el adaptador real. */
export type CaptchaPort = {
  verify(input: {
    token: string | null | undefined;
    remoteIp: string | null;
  }): Promise<void>;
};
