export type PaymentsRange = { from: string; to: string } | null;

/** Etiqueta legible de la ventana de tiempo del apartado Pagos. */
export function paymentsWindowLabel(days: number, range: PaymentsRange): string {
  return range
    ? `Del ${range.from} al ${range.to} (${days} días)`
    : `Últimos ${days} días`;
}

/** Query de la ventana seleccionada para conservarla al navegar entre métodos. */
export function paymentsWindowParams(
  days: number,
  range: PaymentsRange,
): URLSearchParams {
  const params = new URLSearchParams();
  if (range) {
    params.set("from", range.from);
    params.set("to", range.to);
  } else {
    params.set("days", String(days));
  }
  return params;
}
