/**
 * Cliente browser para el header `X-Device-Fingerprint` (AC-B4/B5).
 * Solo corre en el navegador: el servidor vuelve a normalizar + SHA-256
 * (`domain/edge-checks`) y nunca confía en este valor como frontera única.
 *
 * Telemetría: el build npm de FingerprintJS manda AJAX con ~0.1% por carga
 * (versión, origin/referrer, IP) → `monitoring: false` es obligatorio.
 */

export const DEVICE_FINGERPRINT_HEADER = "X-Device-Fingerprint";

type FingerprintAgent = {
  get: () => Promise<{ visitorId: string }>;
};

type FingerprintModule = {
  load: (options?: { monitoring?: boolean }) => Promise<FingerprintAgent>;
};

let agentPromise: Promise<FingerprintAgent> | null = null;

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

/**
 * `visitorId` crudo para el header. `null` si no hay browser, falló la lib,
 * o el id no pasa la allowlist local (el servidor lo revalida igual).
 */
export async function getDeviceFingerprintVisitorId(): Promise<string | null> {
  if (!isBrowser()) return null;

  try {
    const FingerprintJS = (
      await import("@fingerprintjs/fingerprintjs")
    ).default as FingerprintModule;

    if (!agentPromise) {
      agentPromise = FingerprintJS.load({ monitoring: false });
    }
    const agent = await agentPromise;
    const { visitorId } = await agent.get();
    const trimmed = typeof visitorId === "string" ? visitorId.trim() : "";
    // Misma allowlist que el servidor (8–128, charset seguro). No hashear acá.
    if (
      trimmed.length < 8 ||
      trimmed.length > 128 ||
      !/^[A-Za-z0-9._:-]+$/.test(trimmed)
    ) {
      return null;
    }
    return trimmed;
  } catch {
    // Fallo de carga/get: el caller deja el header ausente; si el toggle
    // fingerprint está on, el puerto B responde ACCESS_NOT_ALLOWED.
    return null;
  }
}
