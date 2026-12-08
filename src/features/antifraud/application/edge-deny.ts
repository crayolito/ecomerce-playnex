import "server-only";
import { ACCESS_NOT_ALLOWED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { insertAntifraudEvent } from "../data/events";
import type { Queryable } from "../../product-detail/lib/price-fx";

export type EdgeSurface = "registration" | "login" | "checkout";

export type EdgeReason =
  | "IP_BLOCKED"
  | "DISPOSABLE_EMAIL"
  | "MULTI_ACCOUNT_IP"
  | "MULTI_ACCOUNT_FINGERPRINT"
  | "FINGERPRINT_REQUIRED"
  | "SETTINGS_UNAVAILABLE"
  | "EDGE_IO_FAILED";

/**
 * Deny de borde: el cliente ve un único `ACCESS_NOT_ALLOWED` (sin enumerar la
 * regla) y el motivo queda en `antifraud_events` con código interno y sin PII.
 */
export async function denyEdge(
  db: Queryable,
  surface: EdgeSurface,
  reason: EdgeReason,
): Promise<never> {
  try {
    await insertAntifraudEvent(db, {
      kind: "edge_denied",
      signalCode: reason,
      meta: { surface },
    });
  } catch (error) {
    // El audit no puede convertir un deny en allow: se registra y se mantiene el rechazo.
    console.error(
      JSON.stringify({
        level: "error",
        event: "antifraud_edge_event_failed",
        surface,
        reason,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
  }
  throw new BusinessError(ACCESS_NOT_ALLOWED);
}

/**
 * FAIL-CLOSED: si la lectura de listas/settings falla o expira, se rechaza la
 * acción (distinto de un toggle apagado, que no consulta la lista).
 */
export async function failClosedEdge(
  db: Queryable,
  surface: EdgeSurface,
  error: unknown,
): Promise<never> {
  console.error(
    JSON.stringify({
      level: "security",
      event: "antifraud_edge_io_failed",
      surface,
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  return denyEdge(db, surface, "EDGE_IO_FAILED");
}

/** Envuelve un control de borde: solo los denies propios pasan; el resto es fail-closed. */
export async function runEdge<T>(
  db: Queryable,
  surface: EdgeSurface,
  control: () => Promise<T>,
): Promise<T> {
  try {
    return await control();
  } catch (error) {
    if (error instanceof BusinessError && error.code === ACCESS_NOT_ALLOWED) {
      throw error;
    }
    return failClosedEdge(db, surface, error);
  }
}
