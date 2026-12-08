import "server-only";
import { loadFraudSettings } from "../data/fraud-settings";
import { isDomainBlocked, isIpBlocked } from "../data/blocked-lists";
import {
  countRegistrationsByIpSince,
  recordRegistrationIp,
} from "../data/registration-ip-observations";
import { countUsersByFingerprint, upsertUserFingerprint } from "../data/user-device-fingerprints";
import {
  emailDomain,
  fingerprintSha256,
  isOverCap,
  normalizeFingerprintHeader,
} from "../domain/edge-checks";
import { denyEdge, runEdge } from "./edge-deny";
import type { Queryable } from "../../product-detail/lib/price-fx";

export type RegistrationEdgeInput = {
  email: string;
  /** IP ya resuelta por `resolveClientIp` (src/lib/net/client-ip.ts); null si no hay IP confiable. */
  ip: string | null;
  fingerprintHeader?: string | null;
  now?: Date;
};

/**
 * Puerto de borde del registro (estable para la reescritura Cuenta `0010`).
 * Orden: IP → dominio → tope IP → tope fingerprint. El toggle apagado no consulta
 * listas; la ausencia de fingerprint solo rechaza con el toggle encendido.
 * Devuelve el hash normalizado para persistirlo después de crear el usuario.
 */
export async function assertRegistrationAllowed(
  db: Queryable,
  input: RegistrationEdgeInput,
): Promise<{ fingerprintHash: string | null }> {
  return runEdge(db, "registration", async () => {
    const settings = await loadFraudSettings(db);
    if (settings === null) return denyEdge(db, "registration", "SETTINGS_UNAVAILABLE");

    if (settings.blockIpEnabled && (await isIpBlocked(db, input.ip))) {
      return denyEdge(db, "registration", "IP_BLOCKED");
    }

    if (settings.blockDisposableEmailEnabled) {
      const domain = emailDomain(input.email);
      if (domain && (await isDomainBlocked(db, domain))) {
        return denyEdge(db, "registration", "DISPOSABLE_EMAIL");
      }
    }

    const now = input.now ?? new Date();
    if (settings.multiAccountEnabled && input.ip) {
      const since = new Date(
        now.getTime() - settings.multiAccountWindowHours * 3_600_000,
      );
      const count = await countRegistrationsByIpSince(db, input.ip, since);
      if (isOverCap(count, settings.maxAccountsPerIp24h)) {
        return denyEdge(db, "registration", "MULTI_ACCOUNT_IP");
      }
    }

    const normalized = normalizeFingerprintHeader(input.fingerprintHeader);
    if (settings.fingerprintEnabled) {
      if (!normalized) {
        return denyEdge(db, "registration", "FINGERPRINT_REQUIRED");
      }
      const hash = fingerprintSha256(normalized);
      const users = await countUsersByFingerprint(db, hash);
      if (isOverCap(users, settings.maxAccountsPerFingerprint)) {
        return denyEdge(db, "registration", "MULTI_ACCOUNT_FINGERPRINT");
      }
      return { fingerprintHash: hash };
    }

    return {
      fingerprintHash: normalized ? fingerprintSha256(normalized) : null,
    };
  });
}

/** Observación operativa posterior al INSERT de la cuenta (user_id ya existe). */
export async function recordRegistrationFacts(
  db: Queryable,
  input: { userId: string; ip: string | null; fingerprintHash: string | null },
): Promise<void> {
  if (input.ip) {
    await recordRegistrationIp(db, { userId: input.userId, ip: input.ip });
  }
  if (input.fingerprintHash) {
    await upsertUserFingerprint(db, {
      userId: input.userId,
      fingerprintHash: input.fingerprintHash,
    });
  }
}
