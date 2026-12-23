import { Suspense } from "react";
import { CheckoutPaymentClient } from "@/features/checkout/components/checkout-payment-client";
import { PendingOrderBanner } from "@/features/checkout/components/pending-order-banner";
import {
  loadEnabledPaymentRowsSafe,
  toCheckoutPaymentMethods,
} from "@/features/checkout/lib/enabled-payment-methods";
import { loadSessionEmail } from "@/features/checkout/lib/load-session-email";
import { getPool } from "@/lib/db/pool";
import { resolveTurnstileSiteKey } from "@/features/checkout/lib/turnstile/site-key";
import { getShopLegalLinks } from "@/features/shop-home/data/legal";
import { readStoreCurrencyState } from "@/lib/currency/read-currency";
import { getSession } from "@/lib/session/get-session";

/**
 * Paso método de pago SIN token (AC-SF-31): el pedido nace acá con
 * `POST /api/orders`. Los métodos se filtran por los rieles USD del pedido
 * nuevo; la moneda efectiva del cliente solo se usa para mostrar montos.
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
  const [session, currencyState, legal, paymentMethodRows] = await Promise.all([
    getSession(),
    readStoreCurrencyState(),
    getShopLegalLinks(),
    loadEnabledPaymentRowsSafe(getPool(), "checkout.payment_methods.error"),
  ]);
  const currency = currencyState.effective ?? currencyState.adminDefault;
  const sessionEmail = await loadSessionEmail(session);
  const methods = toCheckoutPaymentMethods(paymentMethodRows);
  const turnstileSiteKey = resolveTurnstileSiteKey();
  const termsHref = legal.links.find((link) => link.slug === "terminos")?.href ?? null;
  const privacyHref = legal.links.find((link) => link.slug === "privacidad")?.href ?? null;

  return (
    <>
      <PendingOrderBanner />
      <CheckoutPaymentClient
        sessionEmail={sessionEmail}
        currency={currency}
        methods={methods}
        termsHref={termsHref}
        privacyHref={privacyHref}
        turnstileSiteKey={turnstileSiteKey}
      />
    </>
  );
}

function CheckoutPagoFallback() {
  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="h-8 w-56 rounded-md bg-surface" />
      <div className="h-64 rounded-lg bg-surface" />
    </div>
  );
}
