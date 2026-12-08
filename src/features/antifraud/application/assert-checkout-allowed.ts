import "server-only";
import { loadFraudSettings } from "../data/fraud-settings";
import { isDomainBlocked, isIpBlocked } from "../data/blocked-lists";
import { countUsersByFingerprint } from "../data/user-device-fingerprints";
import {
  emailDomain,
  fingerprintSha256,
  isOverCap,
  normalizeFingerprintHeader,
} from "../domain/edge-checks";
import { denyEdge, runEdge } from "./edge-deny";
import type { Queryable } from "../../product-detail/lib/price-fx";

export type CheckoutBuyerType = "guest" | "customer" | "reseller";

export type CheckoutEdgeInput = {
  buyerType: CheckoutBuyerType;
  email?: string | null;
  userId?: string | null;
  ip: string | null;
  fingerprintHeader?: string | null;
};

/**
 * Puerto de borde del checkout (contrato documentado para el dueño Checkout;
 * no edita `specs/checkout`). Guest: IP + dominio + tope fingerprint (header
 * exigido si el toggle está encendido). Cuenta: IP; fingerprint opcional, sin
 * tope-bloqueo. Devuelve el hash para persistir `checkout_device_context`.
 */
export async function assertCheckoutAllowed(
  db: Queryable,
  input: CheckoutEdgeInput,
): Promise<{ fingerprintHash: string | null }> {
  return runEdge(db, "checkout", async () => {
    const settings = await loadFraudSettings(db);
    if (settings === null) return denyEdge(db, "checkout", "SETTINGS_UNAVAILABLE");

    if (settings.blockIpEnabled && (await isIpBlocked(db, input.ip))) {
      return denyEdge(db, "checkout", "IP_BLOCKED");
    }

    const isGuest = input.buyerType === "guest";
    if (isGuest && settings.blockDisposableEmailEnabled) {
      const domain = emailDomain(input.email ?? "");
      if (domain && (await isDomainBlocked(db, domain))) {
        return denyEdge(db, "checkout", "DISPOSABLE_EMAIL");
      }
    }

    const normalized = normalizeFingerprintHeader(input.fingerprintHeader);
    if (!isGuest) {
      return {
        fingerprintHash: normalized ? fingerprintSha256(normalized) : null,
      };
    }

    if (!settings.fingerprintEnabled) {
      return {
        fingerprintHash: normalized ? fingerprintSha256(normalized) : null,
      };
    }
    if (!normalized) {
      return denyEdge(db, "checkout", "FINGERPRINT_REQUIRED");
    }

    const hash = fingerprintSha256(normalized);
    const users = await countUsersByFingerprint(db, hash);
    if (isOverCap(users, settings.maxAccountsPerFingerprint)) {
      return denyEdge(db, "checkout", "MULTI_ACCOUNT_FINGERPRINT");
    }
    return { fingerprintHash: hash };
  });
}
