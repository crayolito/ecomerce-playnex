import "server-only";
import type { SessionDTO } from "../../../lib/session/types";
import type { StoreCurrency } from "../../product-detail/lib/price-fx";

export function isStoreCurrency(value: string): value is StoreCurrency {
  return value === "BOB" || value === "USD";
}

export function audienceFor(session: SessionDTO | null): "client" | "reseller" {
  return session?.role === "reseller" ? "reseller" : "client";
}

export function buyerTypeOf(
  session: SessionDTO | null,
): "guest" | "customer" | "reseller" {
  if (!session) return "guest";
  if (session.role === "reseller") return "reseller";
  return "customer";
}
