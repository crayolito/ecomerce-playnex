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
  costTiedBaseUsd,
}: {
  value: PricingDraft;
  onChange: (next: PricingDraft) => void;
  usdToBobRate?: string | null;
  disabled: boolean;
  testIdPrefix: string;
  /** Only given when this variant may follow its cost: the cost in USD (`null` = no rate). */
  costTiedBaseUsd?: string | null;
}) {
  const id = useId();
  const costTied = value.baseMode === "derived";
  const base = costTied ? (costTiedBaseUsd ?? "") : value.baseUsd;

  return (
    <fieldset className="space-y-2.5 border-t border-surface pt-4">
      <legend className="text-sm font-semibold text-text">Precios por audiencia</legend>
      <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-2">
        {costTiedBaseUsd !== undefined ? (
          <label className="flex flex-col gap-1 text-xs text-muted">
            Tipo de base
            <select
              value={value.baseMode}
              onChange={(event) => onChange({ ...value, baseMode: event.target.value === "derived" ? "derived" : "manual" })}
              disabled={disabled}
              className={ADMIN_INPUT_CLASS}
            >
              <option value="derived">Atada al costo</option>
              <option value="manual">Fija (monto en USD)</option>
            </select>
          </label>
        ) : null}
        <label className="flex flex-col gap-1 text-xs text-muted">
          Precio base (USD)
          <input
            value={base}
            onChange={(event) => onChange({ ...value, baseUsd: event.target.value })}
            inputMode="decimal"
            placeholder={costTied ? "Sin costo en USD" : "Obligatorio, mayor a 0"}
            disabled={disabled || costTied}
            className={`${ADMIN_INPUT_CLASS} tabular-nums`}
            data-testid={`${testIdPrefix}-base`}
          />
        </label>
      </div>
      {PRICING_FIELDS.map(({ key, label }) => {
        const preview = previewFinalPrice({ base, markupPct: value.markups[key], usdToBobRate });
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
                costTied ? "Falta el costo en USD para ver el precio" : "Cargá el precio base"
              ) : preview.ok ? (
                <>
                  Final: {formatPreviewMoney(preview.usd, "USD")}
                  {preview.bob ? ` · ≈ ${formatPreviewMoney(preview.bob, "BOB")}` : " · Falta tasa USD→BOB"}
                </>
              ) : preview.reason === "invalid_amount" ? (
                "Precio base inválido"
              ) : (
                "Margen inválido: entre 0 y 1000, hasta 4 decimales"
              )}
            </p>
          </div>
        );
      })}
      <p className="text-xs leading-relaxed text-muted">
        Cada % se suma al precio base; vacío o 0 cobra la base. La vista en Bs se calcula con la tasa vigente.
        {costTied ? " La base sigue al costo: el importe final se calcula al leer." : ""}
      </p>
    </fieldset>
  );
}
