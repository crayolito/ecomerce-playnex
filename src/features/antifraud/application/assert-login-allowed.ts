import "server-only";
import { loadFraudSettings } from "../data/fraud-settings";
import { isIpBlocked } from "../data/blocked-lists";
import {
  countUsersByFingerprint,
  upsertUserFingerprint,
  userHasFingerprint,
} from "../data/user-device-fingerprints";
import {
  fingerprintSha256,
  isOverCap,
  normalizeFingerprintHeader,
} from "../domain/edge-checks";
import { denyEdge, runEdge } from "./edge-deny";
import type { Queryable } from "../../product-detail/lib/price-fx";

export type LoginEdgeInput = {
  userId: string | null;
  /** IP ya resuelta por `resolveClientIp` (src/lib/net/client-ip.ts); null si no hay IP confiable. */
  ip: string | null;
  fingerprintHeader?: string | null;
};

/**
 * Puerto de borde del login (estable para la reescritura Cuenta `0010`).
 * IP en lista + fingerprint (upsert `last_seen`). NO revalida dominio ni tope IP.
 * `userId` null = chequeo previo al lookup (el fingerprint se registra al conocerlo).
 */
export async function assertLoginAllowed(
  db: Queryable,
  input: LoginEdgeInput,
): Promise<void> {
  return runEdge(db, "login", async () => {
    const settings = await loadFraudSettings(db);
    if (settings === null) return denyEdge(db, "login", "SETTINGS_UNAVAILABLE");

    if (settings.blockIpEnabled && (await isIpBlocked(db, input.ip))) {
      return denyEdge(db, "login", "IP_BLOCKED");
    }

    if (!settings.fingerprintEnabled) return;

    const normalized = normalizeFingerprintHeader(input.fingerprintHeader);
    if (!normalized) return denyEdge(db, "login", "FINGERPRINT_REQUIRED");
    if (!input.userId) return;

    const hash = fingerprintSha256(normalized);
    const alreadyLinked = await userHasFingerprint(db, {
      userId: input.userId,
      fingerprintHash: hash,
    });
    if (!alreadyLinked) {
      const users = await countUsersByFingerprint(db, hash);
      if (isOverCap(users, settings.maxAccountsPerFingerprint)) {
        return denyEdge(db, "login", "MULTI_ACCOUNT_FINGERPRINT");
      }
    }
    await upsertUserFingerprint(db, {
      userId: input.userId,
      fingerprintHash: hash,
    });
  });
}
