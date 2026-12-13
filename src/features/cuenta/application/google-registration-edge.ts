import "server-only";
import { loadFraudSettings } from "../../antifraud/data/fraud-settings";
import { isDomainBlocked, isIpBlocked } from "../../antifraud/data/blocked-lists";
import { countRegistrationsByIpSince } from "../../antifraud/data/registration-ip-observations";
import { emailDomain, isOverCap } from "../../antifraud/domain/edge-checks";
import { denyEdge, runEdge } from "../../antifraud/application/edge-deny";
import type { Queryable } from "../../product-detail/lib/price-fx";

/**
 * Borde antifraude del alta por Google (AC-LINK-5). Un redirect OAuth no trae
 * formulario: se aplican solo las reglas que no dependen de él (IP bloqueada,
 * dominio desechable, tope de cuentas por IP). Fingerprint y Turnstile se
 * declaran fuera del flujo. Un deny no crea cuenta ni identidad.
 */
export async function assertGoogleRegistrationAllowed(
  db: Queryable,
  input: { email: string; ip: string | null; now?: Date },
): Promise<void> {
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

    if (settings.multiAccountEnabled && input.ip) {
      const now = input.now ?? new Date();
      const since = new Date(
        now.getTime() - settings.multiAccountWindowHours * 3_600_000,
      );
      const count = await countRegistrationsByIpSince(db, input.ip, since);
      if (isOverCap(count, settings.maxAccountsPerIp24h)) {
        return denyEdge(db, "registration", "MULTI_ACCOUNT_IP");
      }
    }
  });
}
