import { formatVariantPrice } from "../lib/format-variant-price";

type PriceBreakdownProps = {
  unitPriceCentavos: number | null;
  quantity: number;
  serviceFeeCentavos?: number | null;
};

export function PriceBreakdown({
  unitPriceCentavos,
  quantity,
  serviceFeeCentavos,
}: PriceBreakdownProps) {
  const hasUnit = unitPriceCentavos !== null;
  const subtotalCentavos = hasUnit ? unitPriceCentavos * quantity : 0;
  const feeCentavos =
    typeof serviceFeeCentavos === "number" ? serviceFeeCentavos : 0;
  const totalCentavos = subtotalCentavos + feeCentavos;
  const showFee = typeof serviceFeeCentavos === "number";

  return (
    <dl className="flex flex-col gap-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <dt className="text-muted">Subtotal</dt>
        <dd className="tabular-nums text-text">
          {hasUnit ? formatVariantPrice(subtotalCentavos) : "—"}
        </dd>
      </div>

      {showFee ? (
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted">Cargo de servicio</dt>
          <dd className="tabular-nums text-text">
            {formatVariantPrice(feeCentavos)}
          </dd>
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3 border-t border-surface pt-2">
        <dt className="font-semibold text-text">Total</dt>
        <dd className="font-semibold tabular-nums text-text">
          {hasUnit ? formatVariantPrice(totalCentavos) : "—"}
        </dd>
      </div>
    </dl>
  );
}
