import "server-only";

/** Propósitos de token de un solo uso (tabla `user_tokens`, migración 0010). */
export type UserTokenPurpose = "email_verify" | "password_reset";

export const USER_TOKEN_PURPOSES: readonly UserTokenPurpose[] = [
  "email_verify",
  "password_reset",
] as const;

const HOUR_MS = 60 * 60 * 1000;

/** TTL por propósito (AC-T4): verificación 24 h, reset 30 min. */
export const USER_TOKEN_TTL_MS: Record<UserTokenPurpose, number> = {
  email_verify: 24 * HOUR_MS,
  password_reset: 30 * 60 * 1000,
};

export function isUserTokenPurpose(value: string): value is UserTokenPurpose {
  return value === "email_verify" || value === "password_reset";
}

export function expiresAtFor(purpose: UserTokenPurpose, now: Date): Date {
  return new Date(now.getTime() + USER_TOKEN_TTL_MS[purpose]);
}

/**
 * Una fila sirve solo si no fue consumida, no fue invalidada y vence
 * ESTRICTAMENTE después de `now` (borde `expires_at == now` ⇒ inválido).
 */
export function isUserTokenLive(
  row: {
    purpose: UserTokenPurpose;
    consumed_at: Date | string | null;
    invalidated_at: Date | string | null;
    expires_at: Date | string;
  },
  purpose: UserTokenPurpose,
  now: Date,
): boolean {
  if (row.purpose !== purpose) return false;
  if (row.consumed_at != null || row.invalidated_at != null) return false;
  return new Date(row.expires_at).getTime() > now.getTime();
}
