import { Suspense } from "react";
import { methodsForCurrency } from "../../../../../data/checkout-pago";
import { shopHomeMocks } from "../../../../../data/shop-home";
import { CheckoutPaymentClient } from "@/features/checkout/components/checkout-payment-client";
import { loadSessionEmail } from "@/features/checkout/lib/load-session-email";
import { resolveTurnstileSiteKey } from "@/features/checkout/lib/turnstile/site-key";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { readStoreCurrencyState } from "@/lib/currency/read-currency";
import { getSession } from "@/lib/session/get-session";

/**
 * Paso método de pago SIN token (AC-SF-31): el pedido nace acá con
 * `POST /api/orders`. Métodos filtrados por la moneda del selector.
 * Suspense alrededor de cookies/DB — mismo requisito cacheComponents que PDP/pedido.
 */
export default function CheckoutPagoPage() {
  return (
    <Suspense fallback={<CheckoutPagoFallback />}>
      <CheckoutPagoBody />
    </Suspense>
  );
}

async function CheckoutPagoBody() {
  const [session, currencyState] = await Promise.all([
    getSession(),
    readStoreCurrencyState(),
  ]);
  const currency = currencyState.effective ?? currencyState.adminDefault;
  const sessionEmail = await loadSessionEmail(session);
  const methods = methodsForCurrency(currency);
  const turnstileSiteKey = resolveTurnstileSiteKey();

  const {
    walletBalanceCentavos,
    categories,
    activePromo,
    footerGroups,
    footerDescription,
    copyright,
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
        <CheckoutPaymentClient
          sessionEmail={sessionEmail}
          currency={currency}
          methods={methods}
          termsHref={termsHref}
          privacyHref={privacyHref}
          turnstileSiteKey={turnstileSiteKey}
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

function CheckoutPagoFallback() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-14 w-full bg-surface" aria-hidden="true" />
      <main
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-8 sm:px-6"
        aria-busy="true"
        aria-live="polite"
      >
        <div className="h-8 w-56 rounded-md bg-surface" />
        <div className="h-64 rounded-2xl bg-surface" />
      </main>
    </div>
  );
}
