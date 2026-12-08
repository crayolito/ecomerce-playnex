import { SESSION_IDLE_TTL_MS, isSessionRole, systemClock, type Clock, type SessionDTO, type SessionRole } from "./types";

export type SessionRow = {
  id: string; expires_at: Date | string; last_seen_at: Date | string; revoked_at: Date | string | null;
  user_id: string; role: string; status: string; deleted_at: Date | string | null;
  reseller_authorized_by: string | null; reseller_authorized_at: Date | string | null;
};

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export function evaluateSessionRow(
  row: SessionRow | null | undefined,
  clock: Clock = systemClock,
): { session: SessionDTO; sessionId: string } | null {
  if (!row) return null;
  if (row.revoked_at != null) return null;
  const now = clock.now().getTime();
  if (asDate(row.expires_at).getTime() <= now) return null;
  if (now - asDate(row.last_seen_at).getTime() > SESSION_IDLE_TTL_MS) return null;
  if (row.deleted_at != null) return null;
  if (row.status !== "active") return null;
  if (!isSessionRole(row.role)) return null;
  if (row.role === "reseller") {
    if (row.reseller_authorized_by == null || row.reseller_authorized_at == null) return null;
  }
  return { sessionId: row.id, session: { userId: row.user_id, role: row.role as SessionRole } };
}
