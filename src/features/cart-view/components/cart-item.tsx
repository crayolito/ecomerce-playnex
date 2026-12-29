"use client";

import Link from "next/link";
import { formatCents } from "@/lib/currency/money";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import { lineTotalCentavos } from "../lib/cart-totals";
import {
  buildCartEditHref,
  type CartItemView as CartItemModel,
} from "../lib/cart-view-model";
import { ProductTile } from "./product-tile";

type CartItemEditableProps = {
  item: CartItemModel;
  /** Moneda del pedido/selector; el importe nunca se convierte en el cliente. */
  currency: StoreCurrency;
  readOnly?: false;
  onQuantityChange: (id: string, quantity: number) => void;
  onRemove: (id: string) => void;
};

type CartItemReadOnlyProps = {
  item: CartItemModel;
  currency: StoreCurrency;
  readOnly: true;
};

type CartItemProps = CartItemEditableProps | CartItemReadOnlyProps;

const STEPPER_BTN =
  "flex min-h-11 min-w-11 items-center justify-center rounded-md text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

export function CartItem(props: CartItemProps) {
  const { item, currency } = props;
  const isReadOnly = props.readOnly === true;
  const isOos = !item.disponible;
  const qtyLabelId = `cart-qty-${item.id}`;
  const lineTotal = lineTotalCentavos(item);
  const hasEditableField =
    typeof item.requiredFieldValue === "string" &&
    item.requiredFieldValue.trim() !== "";
  const editHref = buildCartEditHref(item);

  return (
    <article
      data-testid={isOos ? "cart-item-oos" : "cart-item"}
      className={[
        "relative flex flex-col gap-4 rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm sm:flex-row sm:gap-5",
        isOos ? "opacity-60" : "",
      ].join(" ")}
    >
      {!isReadOnly ? (
        <button
          type="button"
          aria-label={`Eliminar ${item.nombre}`}
          onClick={() => {
            if (props.readOnly) return;
            props.onRemove(item.id);
          }}
          className="absolute top-3 right-3 flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted transition-[filter,color] duration-150 ease-out hover:text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          <TrashIcon />
        </button>
      ) : null}

      <ProductTile src={item.imagenUrl} alt={item.nombre} name={item.nombre} />

      <div
        className={[
          "flex min-w-0 flex-1 flex-col gap-3",
          isReadOnly ? "" : "pr-10",
        ].join(" ")}
      >
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-text">{item.nombre}</h2>
            {isOos ? (
              <span className="rounded-sm border border-white/15 bg-bg px-2 py-0.5 text-xs font-medium text-muted">
                Ya no disponible
              </span>
            ) : null}
            {item.entregaInstantanea ? (
              <span className="rounded-sm border border-white/15 bg-bg px-2 py-0.5 text-xs font-medium text-text">
                Entrega instantánea
              </span>
            ) : null}
          </div>
          {item.hideVariant ? (
            item.categoria ? <p className="text-sm text-muted">{item.categoria}</p> : null
          ) : (
            <p className="text-sm text-muted">
              {item.categoria ? `${item.categoria} · ` : ""}
              {item.varianteNombre}
            </p>
          )}
        </div>

        {hasEditableField ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Entrega:</span>
            <span className="text-text">{item.requiredFieldValue}</span>
            {!isReadOnly && editHref ? (
            <Link
              href={editHref}
              className="inline-flex min-h-11 items-center font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Editar
            </Link>
            ) : null}
          </div>
        ) : !isReadOnly && editHref ? (
          <Link
            href={editHref}
            className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-action-text transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Editar
          </Link>
        ) : null}

        <div className="flex flex-wrap items-end justify-between gap-4">
          {isReadOnly ? (
            <p className="text-sm text-muted">
              Cantidad:{" "}
              <span className="font-medium tabular-nums text-text">
                {item.cantidad}
              </span>
            </p>
          ) : (
            <CompactQuantityStepper
              value={item.cantidad}
              labelId={qtyLabelId}
              disabled={isOos}
              onChange={(next) => {
                if (props.readOnly) return;
                props.onQuantityChange(item.id, next);
              }}
            />
          )}

          <div className="flex flex-col items-end gap-0.5">
            <p className="text-caption text-muted tabular-nums">
              {formatCents(item.precioUnitarioCentavos, currency)} × {item.cantidad}
            </p>
            <p className="text-h3 font-bold tabular-nums text-text">
              {formatCents(lineTotal, currency)}
            </p>
          </div>
        </div>
      </div>
    </article>
  );
}

function CompactQuantityStepper({
  value,
  labelId,
  disabled,
  onChange,
  min = 1,
}: {
  value: number;
  labelId: string;
  disabled: boolean;
  onChange: (next: number) => void;
  min?: number;
}) {
  const atMin = disabled || value <= min;

  return (
    <div className="flex flex-col gap-1">
      <span id={labelId} className="sr-only">
        Cantidad
      </span>
      <div
        className={[
          "inline-flex items-center gap-1 rounded-md border border-white/15 bg-bg p-1",
          disabled ? "opacity-40" : "",
        ].join(" ")}
        role="group"
        aria-labelledby={labelId}
        aria-disabled={disabled || undefined}
      >
        <button
          type="button"
          aria-label="Disminuir cantidad"
          disabled={atMin}
          onClick={() => onChange(Math.max(min, value - 1))}
          className={STEPPER_BTN}
        >
          <MinusIcon />
        </button>
        <span
          aria-live="polite"
          className="min-w-10 text-center text-sm font-medium tabular-nums text-text"
        >
          {value}
        </span>
        <button
          type="button"
          aria-label="Aumentar cantidad"
          disabled={disabled}
          onClick={() => onChange(value + 1)}
          className={STEPPER_BTN}
        >
          <PlusIcon />
        </button>
      </div>
    </div>
  );
}

function MinusIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3.5 8h9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M8 3.5v9M3.5 8h9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}
