"use client";

import { useId } from "react";
import {
  PRICING_FIELDS,
  formatPreviewMoney,
  previewFinalPrice,
  type PricingDraft,
} from "../lib/admin-product-draft";
import { ADMIN_INPUT_CLASS } from "../lib/admin-ui";

export function AdminPricingFields({
  value,
  onChange,
  usdToBobRate,
  disabled,
  testIdPrefix,
}: {
  value: PricingDraft;
  onChange: (next: PricingDraft) => void;
  usdToBobRate?: string | null;
  disabled: boolean;
  testIdPrefix: string;
}) {
  const id = useId();

  return (
    <fieldset className="space-y-2.5 border-t border-surface pt-4">
      <legend className="text-sm font-semibold text-text">Precios por audiencia</legend>
      <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs text-muted">
          <span>
            Costo base (USD) {value.syncedCost ? null : <span className="text-danger" aria-hidden="true">*</span>}
          </span>
          <input
            value={value.baseUsd}
            onChange={(event) => onChange({ ...value, baseUsd: event.target.value })}
            inputMode="decimal"
            placeholder={value.syncedCost ? "Sin costo del proveedor" : "Obligatorio, mayor a 0"}
            aria-required={!value.syncedCost}
            readOnly={value.syncedCost}
            disabled={disabled}
            className={`${ADMIN_INPUT_CLASS} tabular-nums`}
            data-testid={`${testIdPrefix}-base`}
          />
        </label>
      </div>
      {PRICING_FIELDS.map(({ key, label }) => {
        const preview = previewFinalPrice({ base: value.baseUsd, markupPct: value.markups[key], usdToBobRate });
        return (
          <div key={key} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs text-muted">
              {label} (%)
              <input
                value={value.markups[key]}
                onChange={(event) => onChange({ ...value, markups: { ...value.markups, [key]: event.target.value } })}
                inputMode="decimal"
                placeholder="0"
                disabled={disabled}
                aria-invalid={preview !== null && !preview.ok && preview.reason === "invalid_markup"}
                aria-describedby={`${id}-${key}`}
                className={`${ADMIN_INPUT_CLASS} tabular-nums`}
              />
            </label>
            <p
              id={`${id}-${key}`}
              role="status"
              aria-live="polite"
              data-testid={`${testIdPrefix}-preview-${key}`}
              className={`text-xs leading-relaxed sm:pb-3 ${
                preview?.ok ? "font-medium tabular-nums text-text" : "text-muted"
              }`}
            >
              {preview === null ? (
                value.syncedCost ? "Falta el costo del proveedor para ver el precio" : "Cargá el costo base"
              ) : preview.ok ? (
                <>
                  Final: {formatPreviewMoney(preview.usd, "USD")}
                  {preview.bob ? ` · ≈ ${formatPreviewMoney(preview.bob, "BOB")}` : " · Falta tasa USD→BOB"}
                </>
              ) : preview.reason === "invalid_amount" ? (
                "Costo base inválido"
              ) : (
                "Margen inválido: entre 0 y 1000, hasta 4 decimales"
              )}
            </p>
          </div>
        );
      })}
      <p className="text-xs leading-relaxed text-muted">
        Cada % se suma al costo base; vacío o 0 cobra el costo base. La vista en Bs se calcula con la tasa vigente.
        {value.syncedCost ? " El costo base lo actualiza el proveedor." : ""}
      </p>
    </fieldset>
  );
}
