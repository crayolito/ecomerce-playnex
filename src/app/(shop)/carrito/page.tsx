import { Suspense } from "react";
import { EmptyCartSuggestions } from "@/features/cart-view/components/empty-cart-suggestions";
import { getShopChrome } from "@/features/shop-home/data/chrome";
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
  const [currencyState, chrome] = await Promise.all([readStoreCurrencyState(), getShopChrome()]);
  const currency = currencyState.effective ?? currencyState.adminDefault;
  const acceptedMethods = chrome.footer.paymentMethods.map((method) => method.name);
  // El badge real del carrito lo hidrata el store en el cliente (cartCount=0 en SSR).
  return (
    <>
      <PendingOrderBanner />
      <CartViewClient
        currency={currency}
        acceptedMethods={acceptedMethods}
        emptySuggestions={
          <Suspense fallback={null}>
            <EmptyCartSuggestions />
          </Suspense>
        }
      />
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
