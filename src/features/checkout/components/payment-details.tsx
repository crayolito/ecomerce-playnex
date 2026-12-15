import { formatMoney } from "@/lib/currency/money";
import type { StoreCurrency } from "@/lib/currency/store-currency";

type PaymentDetailsProps = {
  /** Monto decimal del servidor (`payments.amount_expected`), 2 decimales. */
  amount: string;
  currency: StoreCurrency;
  publicCode: string;
  /** `payments.id`: única referencia que el borde expone (sin `provider_ref`). */
  paymentId: string;
  expired: boolean;
};

/**
 * Columna derecha del paso QR: monto, pedido y referencia. Presentacional puro.
 * Copy de QR manual: el pago lo confirma un administrador, no una detección automática.
 */
export function PaymentDetails({
  amount,
  currency,
  publicCode,
  paymentId,
  expired,
}: PaymentDetailsProps) {
  return (
    <div
      data-testid="payment-details"
      className="flex flex-col gap-4 rounded-2xl bg-surface p-3.5 shadow-elevate-md sm:gap-5 sm:p-4"
    >
      <h2 className="text-base font-semibold text-text">Detalles de pago</h2>

      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">
          Monto a pagar
        </p>
        <p className="text-2xl font-bold tabular-nums text-action-text sm:text-3xl">
          {formatMoney(amount, currency)}
        </p>
      </div>

      <dl className="flex flex-col gap-3 text-sm">
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted">Pedido</dt>
          <dd className="text-text">{publicCode}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted">Referencia de pago</dt>
          <dd className="break-all font-medium tabular-nums text-text">
            {paymentId}
          </dd>
        </div>
      </dl>

      <div
        role="status"
        className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs leading-relaxed text-warning"
      >
        {expired
          ? "El pago expiró y no se cobró. Reintentá el pago desde el detalle del pedido."
          : "Pagá el monto exacto mostrado arriba. Un administrador confirmará tu pago."}
      </div>
    </div>
  );
}
