import { Suspense } from "react";
import { CartViewClient } from "@/features/cart-view/components/cart-view-client";
import { PendingOrderBanner } from "@/features/checkout/components/pending-order-banner";
import { readStoreCurrencyState } from "@/lib/currency/read-currency";

/**
 * Vista Carrito real: las líneas viven en `localStorage` (store cliente), la moneda
 * del display se lee de la cookie del selector. Sin `cartViewMocks`.
 * Suspense alrededor de cookies/headers — mismo requisito que PDP/pedido.
 */
export default function CartPage() {
  return (
    <Suspense fallback={<CartPageFallback />}>
      <CartPageBody />
    </Suspense>
  );
}

async function CartPageBody() {
  const currencyState = await readStoreCurrencyState();
  const currency = currencyState.effective ?? currencyState.adminDefault;
  // El badge real del carrito lo hidrata el store en el cliente (cartCount=0 en SSR).
  return (
    <>
      <PendingOrderBanner />
      <CartViewClient currency={currency} />
    </>
  );
}

function CartPageFallback() {
  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-8 sm:px-6"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="h-8 w-56 rounded-md bg-surface" />
      <div className="h-4 w-40 rounded-md bg-surface" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-4">
          <div className="h-36 rounded-2xl bg-surface" />
          <div className="h-36 rounded-2xl bg-surface" />
        </div>
        <div className="h-64 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}
