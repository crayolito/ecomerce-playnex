import { Suspense } from "react";
import { shopHomeMocks } from "../../../../data/shop-home";
import { CheckoutViewClient } from "@/features/checkout/components/checkout-view-client";
import { loadSessionEmail } from "@/features/checkout/lib/load-session-email";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { readStoreCurrencyState } from "@/lib/currency/read-currency";
import { getSession } from "@/lib/session/get-session";

/**
 * Checkout real: ítems del store del carrito (cliente) y cotización del servidor.
 * La sesión se resuelve en el servidor; el invitado completa su correo en `/checkout/pago`.
 * Suspense alrededor de cookies/DB — mismo requisito cacheComponents que PDP/pedido.
 */
export default function CheckoutPage() {
  return (
    <Suspense fallback={<CheckoutPageFallback />}>
      <CheckoutPageBody />
    </Suspense>
  );
}

async function CheckoutPageBody() {
  const [session, currencyState] = await Promise.all([
    getSession(),
    readStoreCurrencyState(),
  ]);
  const currency = currencyState.effective ?? currencyState.adminDefault;
  const sessionEmail = await loadSessionEmail(session);

  const {
    walletBalanceCentavos,
    categories,
    activePromo,
    footerGroups,
    footerDescription,
    copyright,
    paymentMethods,
  } = shopHomeMocks;

  const legalGroup = footerGroups.find((group) => group.title === "Legal");
  const termsHref =
    legalGroup?.links.find((link) => link.label === "Términos")?.href ?? "#";
  const privacyHref =
    legalGroup?.links.find((link) => link.label === "Privacidad")?.href ?? "#";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={currency}
        sellableCurrencies={currencyState.sellable}
        walletBalanceCentavos={walletBalanceCentavos}
        cartCount={0}
        activePromo={activePromo}
      />

      <main className="flex w-full flex-1 flex-col">
        <CheckoutViewClient
          sessionEmail={sessionEmail}
          currency={currency}
          paymentMethodsLabel="Métodos de pago"
          paymentMethods={paymentMethods}
          termsHref={termsHref}
          privacyHref={privacyHref}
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

function CheckoutPageFallback() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-14 w-full bg-surface" aria-hidden="true" />
      <main
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-8 sm:px-6"
        aria-busy="true"
        aria-live="polite"
      >
        <div className="h-8 w-48 rounded-md bg-surface" />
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
