import type { QrPaymentProps } from "../../../../data/checkout-pago.types";
import { formatCents } from "@/lib/currency/money";
import type { StoreCurrency } from "@/lib/currency/store-currency";

type PaymentDetailsProps = {
  payment: Pick<
    QrPaymentProps,
    "amountCentavos" | "description" | "movementId"
  >;
  currency: StoreCurrency;
};

/**
 * Columna derecha del paso QR: monto, descripción, ID y aviso.
 * Presentacional puro — props desde el contrato QrPaymentProps.
 */
export function PaymentDetails({ payment, currency }: PaymentDetailsProps) {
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
        <p className="text-2xl font-bold tabular-nums text-action sm:text-3xl">
          {formatCents(payment.amountCentavos, currency)}
        </p>
      </div>

      <dl className="flex flex-col gap-3 text-sm">
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted">Descripción</dt>
          <dd className="text-text">{payment.description}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted">ID de movimiento</dt>
          <dd className="break-all font-medium tabular-nums text-text">
            {payment.movementId}
          </dd>
        </div>
      </dl>

      <div
        role="status"
        className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs leading-relaxed text-warning"
      >
        Asegúrate de pagar el monto exacto mostrado arriba. El sistema
        detectará tu pago automáticamente.
      </div>
    </div>
  );
}
