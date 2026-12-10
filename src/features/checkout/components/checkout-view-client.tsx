"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { CartItem as CartItemModel } from "../../../../data/cart-view.types";
import type { Order } from "../../../../data/checkout.types";
import type { PaymentMethod } from "../../../../data/shop-home.types";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import { CartItem } from "@/features/cart-view/components/cart-item";
import { computeCartTotals } from "@/features/cart-view/lib/cart-totals";
import { PaymentMethods } from "@/features/shop-home/components/payment-methods";
import { AccountStep } from "./account-step";
import { CheckoutOrderSummary } from "./checkout-order-summary";
import { CheckoutWarningBanner } from "./checkout-warning-banner";
import { GuestTurnstileSlot } from "./guest-turnstile-slot";

/**
 * Interruptor manual de sesión mock.
 * Cambiá a `true` para ver el estado logueado al cargar /checkout.
 */
export const MOCK_IS_LOGGED_IN = false;

type CheckoutViewClientProps = {
  items: CartItemModel[];
  sessionEmail: string;
  currency: StoreCurrency;
  paymentMethodsLabel: string;
  paymentMethods: PaymentMethod[];
  termsHref: string;
  privacyHref: string;
};

const CTA_CLASS =
  "inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

export function CheckoutViewClient({
  items,
  sessionEmail,
  currency,
  paymentMethodsLabel,
  paymentMethods,
  termsHref,
  privacyHref,
}: CheckoutViewClientProps) {
  const router = useRouter();
  const [isLoggedIn, setIsLoggedIn] = useState(MOCK_IS_LOGGED_IN);
  const [guestEmail, setGuestEmail] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);

  const totals = useMemo(
    () =>
      computeCartTotals({
        items,
        promotion: null,
        serviceFeeCentavos: null,
      }),
    [items],
  );

  const hasOos = items.some((item) => !item.disponible);
  const resolvedEmail = isLoggedIn ? sessionEmail : guestEmail;
  const captchaOk = isLoggedIn || Boolean(captchaToken);
  const canPay = Boolean(resolvedEmail) && !hasOos && captchaOk;

  const countLabel =
    items.length === 1
      ? "1 producto en tu pedido"
      : `${items.length} productos en tu pedido`;

  function handleContinueToPayment() {
    if (!resolvedEmail || !canPay) return;
    const draft: Order = {
      email: resolvedEmail,
      userId: isLoggedIn ? "mock-user" : null,
    };
    // Borrador en memoria solo para el mock; no se persiste.
    void draft;
    router.push("/checkout/pago");
  }

  return (
    <div
      data-testid="checkout-view"
      className="relative mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:gap-6 sm:px-6 sm:py-8"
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
          Checkout
        </h1>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">{countLabel}</p>
          <Link
            href="/carrito"
            className="inline-flex min-h-11 items-center text-sm font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            ← Volver al carrito
          </Link>
        </div>
      </header>

      <div className="relative z-10 grid grid-cols-1 gap-5 lg:grid-cols-[1fr_380px] lg:gap-6">
        <div className="flex flex-col gap-3 sm:gap-4">
          <ul className="flex list-none flex-col gap-3 p-0 sm:gap-4">
            {items.map((item) => (
              <li key={item.id}>
                <CartItem item={item} currency={currency} readOnly />
              </li>
            ))}
          </ul>
        </div>

        <aside className="flex h-fit flex-col gap-3 lg:sticky lg:top-20 sm:gap-4">
          <AccountStep
            isLoggedIn={isLoggedIn}
            sessionEmail={sessionEmail}
            guestEmail={guestEmail}
            onGuestEmailConfirm={setGuestEmail}
            onMockSignOut={() => {
              setIsLoggedIn(false);
              setGuestEmail(null);
            }}
          />

          {!isLoggedIn ? (
            <GuestTurnstileSlot
              onToken={(token) => setCaptchaToken(token)}
            />
          ) : null}

          <CheckoutOrderSummary
            subtotalCentavos={totals.subtotalCentavos}
            discountCentavos={0}
            itemCount={totals.availableCount}
            currency={currency}
          />

          <CheckoutWarningBanner />

          <button
            type="button"
            data-testid="checkout-pay-cta"
            disabled={!canPay}
            onClick={handleContinueToPayment}
            className={CTA_CLASS}
          >
            Continuar con el pago
          </button>
        </aside>
      </div>

      <div className="relative z-10 -mx-4 sm:-mx-6">
        <PaymentMethods label={paymentMethodsLabel} methods={paymentMethods} />
        <p className="mx-auto max-w-6xl px-4 pb-8 text-xs text-muted sm:px-6">
          Al continuar aceptas los{" "}
          <a
            href={termsHref}
            className="font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Términos
          </a>{" "}
          y la{" "}
          <a
            href={privacyHref}
            className="font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Privacidad
          </a>
          .
        </p>
      </div>
    </div>
  );
}
