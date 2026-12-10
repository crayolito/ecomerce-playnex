"use client";

import Link from "next/link";
import { useState } from "react";
import type {
  CartItem as CartItemModel,
  CartPromotion,
} from "../../../../data/cart-view.types";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import { computeCartTotals } from "../lib/cart-totals";
import { CartBottomBar } from "./cart-bottom-bar";
import { CartItem } from "./cart-item";
import { EmptyCart } from "./empty-cart";
import { OrderSummary } from "./order-summary";

type CartViewClientProps = {
  initialItems: CartItemModel[];
  currency: StoreCurrency;
  promotion?: CartPromotion | null;
  serviceFeeCentavos?: number | null;
};

export function CartViewClient({
  initialItems,
  currency,
  promotion = null,
  serviceFeeCentavos = null,
}: CartViewClientProps) {
  const [items, setItems] = useState<CartItemModel[]>(initialItems);

  function handleQuantityChange(id: string, quantity: number) {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, cantidad: Math.max(1, quantity) } : item,
      ),
    );
  }

  function handleRemove(id: string) {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  function handleClearCart() {
    setItems([]);
  }

  if (items.length === 0) {
    return <EmptyCart />;
  }

  const totals = computeCartTotals({
    items,
    promotion,
    serviceFeeCentavos,
  });
  const hasOos = items.some((item) => !item.disponible);
  const countLabel =
    items.length === 1
      ? "1 producto en tu carrito"
      : `${items.length} productos en tu carrito`;

  return (
    <>
      <div
        data-testid="cart-view"
        className="relative mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 pb-28 sm:gap-6 sm:px-6 sm:py-8 lg:pb-8"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-36"
          style={{
            backgroundImage:
              "radial-gradient(ellipse 75% 90% at 10% 0%, color-mix(in srgb, var(--color-brand) 30%, transparent), transparent 70%), radial-gradient(ellipse 50% 70% at 95% 10%, color-mix(in srgb, var(--color-action) 18%, transparent), transparent 65%)",
          }}
        />

        <header className="relative z-10 flex flex-col gap-2">
          <h1 className="text-xl font-bold tracking-tight text-text sm:text-2xl">
            Carrito de compras
          </h1>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">{countLabel}</p>
            <button
              type="button"
              onClick={handleClearCart}
              className="inline-flex min-h-11 items-center text-sm font-medium text-muted transition-[filter,color] duration-150 ease-out hover:text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Vaciar carrito
            </button>
          </div>
        </header>

        <div className="relative z-10 grid grid-cols-1 gap-5 lg:grid-cols-[1fr_380px] lg:gap-6">
          <div className="flex flex-col gap-3 sm:gap-4">
            <ul className="flex list-none flex-col gap-3 p-0 sm:gap-4">
              {items.map((item) => (
                <li key={item.id}>
                  <CartItem
                    item={item}
                    currency={currency}
                    onQuantityChange={handleQuantityChange}
                    onRemove={handleRemove}
                  />
                </li>
              ))}
            </ul>

            <Link
              href="/"
              className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              ← Seguir comprando
            </Link>
          </div>

          <aside className="h-fit lg:sticky lg:top-20">
            <OrderSummary
              totals={totals}
              currency={currency}
              itemCount={totals.availableCount}
              promotion={promotion}
              checkoutDisabled={hasOos}
            />
          </aside>
        </div>
      </div>

      <CartBottomBar
        totalCentavos={totals.totalCentavos}
        currency={currency}
        checkoutDisabled={hasOos}
      />
    </>
  );
}
