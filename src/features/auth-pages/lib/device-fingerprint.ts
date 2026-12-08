/**
 * Fingerprint de dispositivo para el borde antifraude (`x-device-fingerprint`).
 * Deriva un hash estable de señales NO sensibles del navegador; nunca envía
 * identificadores personales. Si el navegador no expone `crypto.subtle`, se
 * devuelve `undefined` y el servidor decide (fail-closed en su propio borde).
 */
let cached: string | null = null;

export async function getDeviceFingerprint(): Promise<string | undefined> {
  if (cached) return cached;
  if (typeof window === "undefined") return undefined;
  try {
    const parts = [
      navigator.userAgent,
      navigator.language,
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      `${window.screen.width}x${window.screen.height}x${window.screen.colorDepth}`,
      String(new Date().getTimezoneOffset()),
    ].join("|");
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(parts),
    );
    cached = Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    return cached;
  } catch {
    return undefined;
  }
}
