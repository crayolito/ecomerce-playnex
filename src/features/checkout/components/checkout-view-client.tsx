"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import type { PaymentMethod } from "../../../../data/shop-home.types";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import { CartItem } from "@/features/cart-view/components/cart-item";
import { EmptyCart } from "@/features/cart-view/components/empty-cart";
import { ProductTile } from "@/features/cart-view/components/product-tile";
import type { CartLine } from "@/features/cart-view/lib/cart-state";
import { lineKey, toCreateOrderLines } from "@/features/cart-view/lib/cart-state";
import {
  lineUnitPriceCentavos,
  toCartItemView,
} from "@/features/cart-view/lib/cart-view-model";
import { useCart } from "@/features/cart-view/lib/use-cart";
import { amountToCents } from "@/lib/currency/money";
import { PaymentMethods } from "@/features/shop-home/components/payment-methods";
import { checkoutErrorCopy } from "../lib/checkout-error-copy";
import { useCheckoutQuote } from "../lib/use-checkout-quote";
import { AccountStep } from "./account-step";
import { CheckoutOrderSummary } from "./checkout-order-summary";
import { CheckoutWarningBanner } from "./checkout-warning-banner";

type CheckoutViewClientProps = {
  /** Email de la sesión real (`getSession()`); `null` = invitado. */
  sessionEmail: string | null;
  currency: StoreCurrency;
  paymentMethodsLabel: string;
  paymentMethods: PaymentMethod[];
  termsHref: string;
  privacyHref: string;
};

const CTA_CLASS =
  "inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100";

/**
 * `/checkout` real: ítems del store del carrito + total del servidor (`quote`).
 * "Continuar" navega a `/checkout/pago` SIN token: el pedido nace al elegir método (design §5.1).
 */
export function CheckoutViewClient({
  sessionEmail,
  currency,
  paymentMethodsLabel,
  paymentMethods,
  termsHref,
  privacyHref,
}: CheckoutViewClientProps) {
  const router = useRouter();
  const { state: cart, removeLine } = useCart();

  const quoteInput = useMemo(
    () =>
      cart && cart.lines.length > 0
        ? { lines: toCreateOrderLines(cart), currency }
        : null,
    [cart, currency],
  );
  const quote = useCheckoutQuote(quoteInput);

  if (cart === null) {
    return <CheckoutSkeleton />;
  }

  if (cart.lines.length === 0) {
    return <EmptyCart />;
  }

  const pricedByIndex = new Map<number, { unitPrice: string; lineTotal: string }>();
  const unavailableByIndex = new Map<number, string>();
  quote.data?.lines.forEach((line, index) => {
    if (line.status === "priced") {
      pricedByIndex.set(index, {
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
      });
    } else {
      unavailableByIndex.set(index, line.code);
    }
  });

  const itemCount = cart.lines.reduce((total, line) => total + line.quantity, 0);
  const hasUnavailable = unavailableByIndex.size > 0;
  const hasPriced = pricedByIndex.size > 0;
  const subtotalCentavos = quote.data
    ? amountToCents(quote.data.subtotal)
    : cart.lines.reduce(
        (total, line) => total + lineUnitPriceCentavos(line) * line.quantity,
        0,
      );

  const errorCopy = quote.errorCode ? checkoutErrorCopy(quote.errorCode) : null;
  const canPay =
    !quote.isLoading &&
    !quote.isStale &&
    errorCopy === null &&
    quote.data !== null &&
    hasPriced &&
    !hasUnavailable;

  const countLabel =
    itemCount === 1
      ? "1 producto en tu pedido"
      : `${itemCount} productos en tu pedido`;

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
          {errorCopy ? (
            <div
              role="alert"
              data-testid="checkout-quote-error"
              className="rounded-2xl border border-surface bg-surface p-4 shadow-elevate-md"
            >
              <p className="text-sm font-semibold text-text">{errorCopy.title}</p>
              {errorCopy.action ? (
                <p className="mt-1 text-sm text-muted">{errorCopy.action}</p>
              ) : null}
            </div>
          ) : null}

          <ul className="flex list-none flex-col gap-3 p-0 sm:gap-4">
            {cart.lines.map((line, index) => {
              const key = lineKey(line);
              const unavailableCode = unavailableByIndex.get(index);
              if (unavailableCode) {
                return (
                  <li key={key}>
                    <UnavailableLine
                      line={line}
                      code={unavailableCode}
                      onRemove={() => removeLine(key)}
                    />
                  </li>
                );
              }
              const priced = pricedByIndex.get(index);
              if (!priced) {
                return (
                  <li key={key}>
                    <div
                      className="h-36 animate-pulse rounded-2xl bg-surface"
                      aria-hidden="true"
                    />
                  </li>
                );
              }
              const view = toCartItemView(line, key);
              return (
                <li key={key}>
                  <CartItem
                    item={{
                      ...view,
                      precioUnitarioCentavos: amountToCents(priced.unitPrice),
                    }}
                    currency={currency}
                    readOnly
                  />
                </li>
              );
            })}
          </ul>
        </div>

        <aside className="flex h-fit flex-col gap-3 lg:sticky lg:top-20 sm:gap-4">
          <AccountStep
            isLoggedIn={sessionEmail !== null}
            sessionEmail={sessionEmail ?? ""}
            guestEmail={null}
            onGuestEmailConfirm={() => {}}
            onMockSignOut={() => router.push("/login?redirect=/checkout")}
            showGuestEmailForm={false}
          />

          <CheckoutOrderSummary
            subtotalCentavos={subtotalCentavos}
            discountCentavos={0}
            itemCount={itemCount}
            currency={currency}
          />

          <CheckoutWarningBanner />

          <button
            type="button"
            data-testid="checkout-pay-cta"
            disabled={!canPay}
            onClick={() => router.push("/checkout/pago")}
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

function UnavailableLine({
  line,
  code,
  onRemove,
}: {
  line: CartLine;
  code: string;
  onRemove: () => void;
}) {
  const copy = checkoutErrorCopy(code);
  return (
    <article
      data-testid="checkout-item-unavailable"
      className="relative flex flex-col gap-4 rounded-2xl border border-surface bg-surface p-4 opacity-60 sm:flex-row sm:gap-5"
    >
      <ProductTile src={line.display.imageUrl} alt={line.display.productTitle} />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-text">
              {line.display.productTitle}
            </h2>
            <span className="rounded-md border border-surface bg-bg px-2 py-0.5 text-xs font-medium text-muted">
              Ya no disponible
            </span>
          </div>
          <p className="text-sm text-muted">{line.display.variantName}</p>
          <p className="text-sm text-muted">{copy.title}</p>
          {copy.action ? <p className="text-xs text-muted">{copy.action}</p> : null}
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Quitar del carrito
        </button>
      </div>
    </article>
  );
}

function CheckoutSkeleton() {
  return (
    <div
      className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 sm:px-6"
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
    </div>
  );
}
