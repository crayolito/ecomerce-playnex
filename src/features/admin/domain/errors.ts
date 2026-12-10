/**
 * Errores de dominio de stock propio (puros): sin `pg`, sin Next, sin `server-only`.
 * La capa de aplicación los traduce a `BusinessError` con su código HTTP.
 */
export type StockDomainErrorCode =
  | "STOCK_IMPORT_TOO_LARGE"
  | "STOCK_IMPORT_INVALID"
  | "STOCK_UNIT_NOT_VOIDABLE"
  | "STOCK_VOID_REASON_REQUIRED";

export class StockDomainError extends Error {
  readonly code: StockDomainErrorCode;

  constructor(code: StockDomainErrorCode, detail?: string) {
    super(detail ?? code);
    this.name = "StockDomainError";
    this.code = code;
  }
}
