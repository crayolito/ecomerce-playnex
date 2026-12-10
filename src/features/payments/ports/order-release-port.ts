import type { PoolClient } from "pg";

/**
 * AC-R-24: compuerta de liberación antifraude vista por Pagos.
 *
 * Interfaz pura (dueña Pagos): la implementación vive en el adapter de
 * Antifraude y la cablea el consumidor. `payments` **nunca** importa
 * `features/antifraud` (evita el ciclo `antifraud → payments`).
 */
export type OrderReleasePort = {
  /**
   * true ⇔ la decisión efectiva del pedido libera el reembolso:
   * `approved`/`delay_released`, o `assessment`/`skipped` con outcome normal.
   */
  isReleasedForRefund(db: PoolClient, orderId: string): Promise<boolean>;
};
