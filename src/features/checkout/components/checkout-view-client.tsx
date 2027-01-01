"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import type { PaymentMethod } from "../../../../data/shop-home.types";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import { Button, buttonClassName } from "@/components/ui/button";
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
import { amountToCents, formatCents } from "@/lib/currency/money";
import { PaymentMethods } from "@/features/shop-home/components/payment-methods";
import { checkoutErrorCopy } from "../lib/checkout-error-copy";
import { useCheckoutQuote } from "../lib/use-checkout-quote";
import { AccountStep } from "./account-step";
import { CheckoutStepper } from "./checkout-stepper";
import { CheckoutOrderSummary } from "./checkout-order-summary";
import {
  CheckoutLegalNotice,
  hasCompleteLegalContract,
} from "./checkout-legal-notice";
import { CheckoutWarningBanner } from "./checkout-warning-banner";

type CheckoutViewClientProps = {
  /** Email de la sesión real (`getSession()`); `null` = invitado. */
  sessionEmail: string | null;
  currency: StoreCurrency;
  paymentMethodsLabel: string;
  paymentMethods: readonly PaymentMethod[];
  termsHref: string | null;
  privacyHref: string | null;
  googleAvailable: boolean;
};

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
  googleAvailable,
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
  const legalContractReady = hasCompleteLegalContract(termsHref, privacyHref);
  const canPay =
    !quote.isLoading &&
    !quote.isStale &&
    errorCopy === null &&
    quote.data !== null &&
    hasPriced &&
    !hasUnavailable &&
    legalContractReady;

  const countLabel =
    itemCount === 1
      ? "1 producto en tu pedido"
      : `${itemCount} productos en tu pedido`;

  return (
    <div
      data-testid="checkout-view"
      className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:gap-6 sm:px-6 sm:py-8"
    >
      <header className="flex flex-col gap-3">
        <h1 className="text-h1 font-bold tracking-tight text-text">
          Checkout
        </h1>
        <CheckoutStepper current={1} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">{countLabel}</p>
          <Link
            href="/carrito"
            className="inline-flex min-h-11 items-center text-sm font-medium text-action-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            ← Volver al carrito
          </Link>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
        <div className="flex flex-col gap-3 sm:gap-4">
          {errorCopy ? (
            <div
              role="alert"
              data-testid="checkout-quote-error"
              className="rounded-lg border border-danger/40 bg-surface p-4 shadow-elevate-sm"
            >
              <p className="text-base font-semibold text-danger">{errorCopy.title}</p>
              {errorCopy.action ? (
                <p className="mt-1 text-sm text-text">{errorCopy.action}</p>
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
                      className="h-36 animate-pulse rounded-lg bg-surface motion-reduce:animate-none"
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
            onMockSignOut={() => router.push("/login?next=/checkout")}
            showGuestEmailForm={false}
            googleAvailable={googleAvailable}
          />

          <CheckoutOrderSummary
            subtotalCentavos={subtotalCentavos}
            discountCentavos={0}
            itemCount={itemCount}
            currency={currency}
          />

          <CheckoutWarningBanner />

          <Button
            type="button"
            data-testid="checkout-pay-cta"
            disabled={!canPay}
            onClick={() => router.push("/checkout/pago")}
            className="w-full"
          >
            Ir al pago · {formatCents(subtotalCentavos, currency)}
          </Button>
        </aside>
      </div>

      <div className="-mx-4 sm:-mx-6">
        <PaymentMethods label={paymentMethodsLabel} methods={paymentMethods} />
        <CheckoutLegalNotice
          termsHref={termsHref}
          privacyHref={privacyHref}
          className="mx-auto max-w-6xl px-4 pb-8 text-sm text-muted sm:px-6"
        />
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
      className="flex flex-col gap-4 rounded-lg border border-white/10 bg-surface p-4 opacity-60 sm:flex-row sm:gap-5"
    >
      <ProductTile
        src={line.display.imageUrl}
        alt={line.display.productTitle}
        name={line.display.productTitle}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-text">
              {line.display.productTitle}
            </h2>
            <span className="rounded-sm border border-white/15 bg-bg px-2 py-0.5 text-xs font-medium text-muted">
              Ya no disponible
            </span>
          </div>
          {line.display.hideVariant ? null : (
            <p className="text-sm text-muted">{line.display.variantName}</p>
          )}
          <p className="text-sm text-muted">{copy.title}</p>
          {copy.action ? <p className="text-sm text-muted">{copy.action}</p> : null}
        </div>
        <button
          type="button"
          onClick={onRemove}
          className={buttonClassName("outline", "sm")}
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
