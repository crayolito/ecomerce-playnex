import { Suspense } from "react";
import { cartViewMocks } from "../../../../data/cart-view";
import { shopHomeMocks } from "../../../../data/shop-home";
import { CartViewClient } from "@/features/cart-view/components/cart-view-client";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";

type CartPageProps = {
  searchParams: Promise<{ empty?: string }>;
};

/**
 * Vista Carrito (mock estático).
 * Default filled; `?empty=1` → EmptyCart.
 * Suspense alrededor de `searchParams` — mismo requisito cacheComponents que PDP/pedido.
 */
export default function CartPage({ searchParams }: CartPageProps) {
  return (
    <Suspense fallback={<CartPageFallback />}>
      <CartPageBody searchParams={searchParams} />
    </Suspense>
  );
}

async function CartPageBody({ searchParams }: CartPageProps) {
  const params = await searchParams;
  const isEmpty = params.empty === "1";
  const cartState = isEmpty ? cartViewMocks.empty : cartViewMocks.filled;

  const {
    currencyLabel,
    walletBalanceCentavos,
    categories,
    activePromo,
    footerGroups,
    footerDescription,
    copyright,
  } = shopHomeMocks;

  const cartCount = cartState.items.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={currencyLabel}
        walletBalanceCentavos={walletBalanceCentavos}
        cartCount={cartCount}
        activePromo={activePromo}
      />

      <main className="flex w-full flex-1 flex-col">
        <CartViewClient
          initialItems={cartState.items}
          currency={currencyLabel}
          promotion={cartState.promotion}
          serviceFeeCentavos={cartState.serviceFeeCentavos}
        />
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
