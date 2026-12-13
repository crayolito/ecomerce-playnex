import "server-only";

/**
 * Log de seguridad de Cuenta (AC-S5). Nunca recibe token, password, hash ni
 * email completo: el contrato del tipo lo impide y el caller no los pasa.
 */
export type SecurityEventType =
  | "email_verify_issued"
  | "email_verify_consumed"
  | "email_verify_resend"
  | "password_reset_requested"
  | "password_reset_completed"
  | "password_changed"
  | "register_new"
  | "register_existing"
  | "captcha_failed"
  | "authz_denied"
  | "rate_limited"
  | "oauth_start"
  | "oauth_callback_failed"
  | "oauth_login"
  | "google_linked"
  | "google_unlinked"
  | "google_replaced"
  | "google_registered";

export type SecurityEventInput = {
  type: SecurityEventType;
  correlationId: string;
  userId?: string | null;
  ip?: string | null;
  outcome?: "ok" | "denied" | "error";
};

export function logSecurityEvent(event: SecurityEventInput): void {
  console.info(
    JSON.stringify({
      level: "security",
      type: event.type,
      correlationId: event.correlationId,
      userId: event.userId ?? null,
      ip: event.ip ?? null,
      outcome: event.outcome ?? "ok",
      at: new Date().toISOString(),
    }),
  );
}
