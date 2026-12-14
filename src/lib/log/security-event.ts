/**
 * Eventos de seguridad (constitución → Logging): authz denegada, rate limit, etc.
 * Solo identificadores y contexto técnico — nunca bodies, secretos ni datos personales.
 */
export type SecurityEvent = {
  event:
    | "authn_missing"
    | "authz_denied"
    | "rate_limited"
    | "webhook_signature_invalid"
    | "admin.reauth_granted"
    | "admin.reauth_failed";
  action: string;
  userId: string | null;
  ip: string | null;
  at: string;
};

export type SecurityEventSink = (event: SecurityEvent) => void;

export const consoleSecuritySink: SecurityEventSink = (event) => {
  console.warn(JSON.stringify({ type: "security", ...event }));
};
