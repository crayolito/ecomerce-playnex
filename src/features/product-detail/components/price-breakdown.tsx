import type { VariantPrice } from "../../../../data/product-detail.types";
import { formatCents, multiplyAmountByQuantity } from "../../../lib/currency/money";

type PriceBreakdownProps = {
  /** Importe unitario ya resuelto por el servidor; null = sin variante o sin precio. */
  unitPrice: VariantPrice | null;
  quantity: number;
  serviceFeeCentavos?: number | null;
};

export function PriceBreakdown({
  unitPrice,
  quantity,
  serviceFeeCentavos,
}: PriceBreakdownProps) {
  const subtotalCentavos = unitPrice
    ? multiplyAmountByQuantity(unitPrice.amount, quantity)
    : 0;
  const feeCentavos =
    typeof serviceFeeCentavos === "number" ? serviceFeeCentavos : 0;
  const totalCentavos = subtotalCentavos + feeCentavos;
  const showFee = typeof serviceFeeCentavos === "number";

  return (
    <dl className="flex flex-col gap-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <dt className="text-muted">Subtotal</dt>
        <dd className="tabular-nums text-text">
          {unitPrice ? formatCents(subtotalCentavos, unitPrice.currency) : "—"}
        </dd>
      </div>

      {showFee && unitPrice ? (
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted">Cargo de servicio</dt>
          <dd className="tabular-nums text-text">
            {formatCents(feeCentavos, unitPrice.currency)}
          </dd>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3 border-t border-surface pt-2">
        <dt className="font-semibold text-text">Total</dt>
        <dd className="font-semibold tabular-nums text-text">
          {unitPrice ? formatCents(totalCentavos, unitPrice.currency) : "—"}
        </dd>
      </div>
    </dl>
  );
}
