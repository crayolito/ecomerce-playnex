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
      className="flex flex-col gap-4 rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm sm:gap-5 sm:p-5"
    >
      <h2 className="text-h3 font-semibold text-text">Detalles de pago</h2>

      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted">Monto a pagar</p>
        <p
          data-testid="payment-amount"
          className="text-price font-bold tabular-nums text-text"
        >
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
        className="rounded-md border border-warning/40 bg-surface px-3 py-2.5 text-sm leading-relaxed text-warning"
      >
        {expired
          ? "El pago expiró y no se cobró. Reintenta el pago desde el detalle del pedido."
          : "Paga el monto exacto mostrado arriba. Un administrador confirmará tu pago."}
      </div>
    </div>
  );
}
