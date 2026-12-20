import { Suspense } from "react";
import { CheckoutViewClient } from "@/features/checkout/components/checkout-view-client";
import { PendingOrderBanner } from "@/features/checkout/components/pending-order-banner";
import {
  loadEnabledPaymentRowsSafe,
  toHomePaymentMethodItems,
} from "@/features/checkout/lib/enabled-payment-methods";
import { loadSessionEmail } from "@/features/checkout/lib/load-session-email";
import { googleOAuthConfig } from "@/lib/auth/google/config";
import { getPool } from "@/lib/db/pool";
import { getShopLegalLinks } from "@/features/shop-home/data/legal";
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
  const [session, currencyState, legal, paymentMethodRows] = await Promise.all([
    getSession(),
    readStoreCurrencyState(),
    getShopLegalLinks(),
    loadEnabledPaymentRowsSafe(getPool(), "checkout.payment_methods.error"),
  ]);
  const paymentMethods = toHomePaymentMethodItems(paymentMethodRows);
  const googleAvailable = googleOAuthConfig() !== null;
  const currency = currencyState.effective ?? currencyState.adminDefault;
  const sessionEmail = await loadSessionEmail(session);
  const termsHref = legal.links.find((link) => link.slug === "terminos")?.href ?? null;
  const privacyHref = legal.links.find((link) => link.slug === "privacidad")?.href ?? null;

  return (
    <>
      <PendingOrderBanner />
      <CheckoutViewClient
        sessionEmail={sessionEmail}
        currency={currency}
        paymentMethodsLabel="Métodos de pago"
        paymentMethods={paymentMethods}
        termsHref={termsHref}
        privacyHref={privacyHref}
        googleAvailable={googleAvailable}
      />
    </>
  );
}

function CheckoutPageFallback() {
  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="h-8 w-48 rounded-md bg-surface" />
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
