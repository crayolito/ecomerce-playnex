import { Suspense } from "react";
import { shopHomeMocks } from "../../../../data/shop-home";
import { CartViewClient } from "@/features/cart-view/components/cart-view-client";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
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

  const {
    walletBalanceCentavos,
    categories,
    activePromo,
    footerGroups,
    footerDescription,
    copyright,
  } = shopHomeMocks;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={currency}
        sellableCurrencies={currencyState.sellable}
        walletBalanceCentavos={walletBalanceCentavos}
        // El badge real lo hidrata el store del carrito en el cliente.
        cartCount={0}
        activePromo={activePromo}
      />

      <main className="flex w-full flex-1 flex-col">
        <CartViewClient currency={currency} />
      </main>

      <StoreFooter
        description={footerDescription}
        groups={footerGroups}
        copyright={copyright}
      />
    </div>
  );
}

function CartPageFallback() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-14 w-full bg-surface" aria-hidden="true" />
      <main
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
      </main>
    </div>
  );
}
