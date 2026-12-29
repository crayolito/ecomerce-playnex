"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import { checkoutErrorCopy } from "@/features/checkout/lib/checkout-error-copy";
import type { CartTotals } from "../lib/cart-totals";
import { estimateTotals, lineKey } from "../lib/cart-state";
import { toCartItemView } from "../lib/cart-view-model";
import { useQuotedCart } from "../lib/use-quoted-cart";
import { useCart } from "../lib/use-cart";
import { CartBottomBar } from "./cart-bottom-bar";
import { CartItem } from "./cart-item";
import { EmptyCart } from "./empty-cart";
import { OrderSummary } from "./order-summary";

type CartViewClientProps = {
  currency: StoreCurrency;
  /** Nodo server con 4 productos populares para el estado vacío. */
  emptySuggestions?: ReactNode;
  /** Nombres de métodos de pago realmente habilitados. */
  acceptedMethods?: readonly string[];
};

/**
 * Carrito real: lee `localStorage` vía store (nunca `cartViewMocks`).
 * Primer render sin storage → esqueleto; hidratado y vacío → EmptyCart (AC-SF-04).
 */
export function CartViewClient({
  currency,
  emptySuggestions = null,
  acceptedMethods = [],
}: CartViewClientProps) {
  const { state: stored, removeLine, setQuantity, clear } = useCart();
  const quote = useQuotedCart(stored, currency);
  const { state } = quote;

  if (state === null || quote.isLoading) {
    return <CartSkeleton />;
  }

  if (state.lines.length === 0) {
    return <EmptyCart suggestions={emptySuggestions} />;
  }

  const estimate = estimateTotals(state);
  const lineCount = state.lines.length;
  const countLabel =
    lineCount === 1
      ? "1 producto en tu carrito"
      : `${lineCount} productos en tu carrito`;

  // Solo display: el total real lo calcula el servidor en el quote.
  const totals: CartTotals = {
    subtotalCentavos: estimate.subtotalCentavos,
    descuentoCentavos: 0,
    feeCentavos: 0,
    showFee: false,
    showDiscount: false,
    totalCentavos: estimate.subtotalCentavos,
    availableCount: lineCount,
  };

  return (
    <>
      <div
        data-testid="cart-view"
        className="relative mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 pb-28 sm:gap-6 sm:px-6 sm:py-8 lg:pb-8"
      >
        <header className="flex flex-col gap-2">
          <h1 className="text-h1 font-bold tracking-tight text-text">
            Carrito de compras
          </h1>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">{countLabel}</p>
            <button
              type="button"
              onClick={clear}
              className="inline-flex min-h-11 items-center text-sm font-medium text-muted transition-[color] duration-150 ease-out hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action motion-reduce:transition-none"
            >
              Vaciar carrito
            </button>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
          <div className="flex flex-col gap-3 sm:gap-4">
            {quote.errorCode ? (
              <p role="alert" className="text-sm text-muted">
                {checkoutErrorCopy(quote.errorCode).title}
              </p>
            ) : null}
            <ul className="flex list-none flex-col gap-3 p-0 sm:gap-4">
              {state.lines.map((line) => {
                const key = lineKey(line);
                return (
                  <li key={key}>
                    <CartItem
                      item={toCartItemView(line, key)}
                      currency={currency}
                      onQuantityChange={(_, quantity) => setQuantity(key, quantity)}
                      onRemove={() => removeLine(key)}
                    />
                  </li>
                );
              })}
            </ul>

            <Link
              href="/catalogo"
              className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-action-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              ← Seguir comprando
            </Link>
          </div>

          <aside className="h-fit lg:sticky lg:top-20">
            <OrderSummary
              totals={totals}
              currency={currency}
              itemCount={lineCount}
              checkoutDisabled={false}
              estimated
              acceptedMethods={acceptedMethods}
            />
          </aside>
        </div>
      </div>

      <CartBottomBar
        totalCentavos={estimate.subtotalCentavos}
        currency={currency}
        checkoutDisabled={false}
        estimated
      />
    </>
  );
}

function CartSkeleton() {
  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 sm:px-6"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="h-8 w-56 rounded-md bg-surface" />
      <div className="h-4 w-40 rounded-md bg-surface" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-4">
          <div className="h-36 rounded-lg bg-surface" />
          <div className="h-36 rounded-lg bg-surface" />
        </div>
        <div className="h-64 rounded-lg bg-surface" />
      </div>
    </div>
  );
}
