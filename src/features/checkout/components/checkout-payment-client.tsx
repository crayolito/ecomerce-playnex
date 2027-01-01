"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import type { CheckoutPaymentMethod } from "../../../../data/checkout-pago.types";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import { EmptyCart } from "@/features/cart-view/components/empty-cart";
import { toCreateOrderLines } from "@/features/cart-view/lib/cart-state";
import { useCart } from "@/features/cart-view/lib/use-cart";
import { Button } from "@/components/ui/button";
import { amountToCents, formatCents } from "@/lib/currency/money";
import { toMethodCode } from "@/features/cart-view/lib/method-id-map";
import { checkoutErrorCopy } from "../lib/checkout-error-copy";
import { isValidGuestEmail } from "../lib/checkout-discount";
import { rememberCreatedOrder } from "../lib/pending-order-storage";
import type { CreateOrderResult } from "../lib/create-order";
import { useCheckoutQuote } from "../lib/use-checkout-quote";
import { useTurnstileChallenge } from "@/components/turnstile";
import { CheckoutOrderSummary } from "./checkout-order-summary";
import {
  CheckoutLegalNotice,
  hasCompleteLegalContract,
} from "./checkout-legal-notice";
import { CheckoutStepper } from "./checkout-stepper";
import { CheckoutWarningBanner } from "./checkout-warning-banner";
import { GuestTurnstileSlot } from "./guest-turnstile-slot";
import { PaymentMethodCard } from "./payment-method-card";

type CheckoutPaymentClientProps = {
  /** Email de la sesión real; `null` = invitado (correo obligatorio, AC-SF-32). */
  sessionEmail: string | null;
  currency: StoreCurrency;
  methods: CheckoutPaymentMethod[];
  termsHref: string | null;
  privacyHref: string | null;
  turnstileSiteKey: string | null;
};

type ProblemBody = { code?: unknown };

/**
 * Paso método de pago SIN token (AC-SF-31): acá nace el pedido.
 * Post-201: `qr_bob` → QR del pedido; `wallet`/`binance_pay` → `/pedido/[token]`
 * (el `checkout_url` de Binance se muestra en la página del pedido, U6).
 */
export function CheckoutPaymentClient({
  sessionEmail,
  currency,
  methods,
  termsHref,
  privacyHref,
  turnstileSiteKey,
}: CheckoutPaymentClientProps) {
  const router = useRouter();
  const emailId = useId();
  const emailErrorId = `${emailId}-error`;
  const { state: cart, clear } = useCart();
  const [selectedId, setSelectedId] =
    useState<CheckoutPaymentMethod["id"] | null>(null);
  const [guestEmail, setGuestEmail] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const {
    token: captchaToken,
    setTokenFromWidget,
    resetKey: turnstileResetKey,
    resetAfterResponse: resetCaptchaAfterResponse,
    resetAfterNetworkError: resetCaptchaAfterNetworkError,
  } = useTurnstileChallenge();
  const [submitting, setSubmitting] = useState(false);
  const methodButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null);

  const isGuest = sessionEmail === null;
  // Wallet exige cuenta: no se ofrece al invitado (el servidor igual lo rechaza).
  const visibleMethods = useMemo(
    () => (isGuest ? methods.filter((m) => m.id !== "wallet") : methods),
    [methods, isGuest],
  );

  const quoteInput = useMemo(
    () =>
      cart && cart.lines.length > 0
        ? { lines: toCreateOrderLines(cart), currency }
        : null,
    [cart, currency],
  );
  const quote = useCheckoutQuote(quoteInput);
  const selectedIndex = visibleMethods.findIndex((m) => m.id === selectedId);
  const rovingIndex = selectedIndex >= 0 ? selectedIndex : 0;

  if (cart === null) {
    return (
      <div
        className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 sm:px-6"
        aria-busy="true"
        aria-live="polite"
      >
        <div className="h-8 w-56 rounded-md bg-surface" />
        <div className="h-64 rounded-lg bg-surface" />
      </div>
    );
  }

  if (cart.lines.length === 0 && !submitting) {
    return <EmptyCart />;
  }

  const emailTrimmed = guestEmail.trim();
  const emailValid = !isGuest || isValidGuestEmail(emailTrimmed);
  const showEmailError = isGuest && emailTouched && !emailValid;
  const unavailable = quote.data?.lines.some((line) => line.status === "unavailable") ?? false;
  const captchaOk = !isGuest || captchaToken.length > 0;
  const legalContractReady = hasCompleteLegalContract(termsHref, privacyHref);
  const canSubmit =
    !submitting &&
    !quote.isStale &&
    selectedId !== null &&
    quote.data !== null &&
    !unavailable &&
    emailValid &&
    captchaOk &&
    legalContractReady;

  const subtotalCentavos = quote.data
    ? amountToCents(quote.data.subtotal)
    : 0;
  const itemCount = cart.lines.reduce((total, line) => total + line.quantity, 0);
  const errorCopy = errorCode ? checkoutErrorCopy(errorCode) : null;
  const selectedMethod =
    visibleMethods.find((method) => method.id === selectedId) ?? null;
  const amountLabel = formatCents(subtotalCentavos, currency);
  const payLabel = submitting
    ? "Creando tu pedido…"
    : selectedMethod
      ? `Pagar ${amountLabel} con ${selectedMethod.name}`
      : `Pagar ${amountLabel}`;

  function selectMethodAt(index: number) {
    const next = visibleMethods[index];
    if (!next) return;
    setSelectedId(next.id);
    methodButtonRefs.current[index]?.focus();
  }

  function handleMethodKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    if (visibleMethods.length === 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextIndex = (index + 1) % visibleMethods.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      nextIndex = (index - 1 + visibleMethods.length) % visibleMethods.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = visibleMethods.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    selectMethodAt(nextIndex);
  }

  function newIdempotencyKey(): string {
    const maybe = globalThis.crypto as { randomUUID?: () => string } | undefined;
    return maybe?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  async function handleCheckout(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!canSubmit || !selectedId || !cart) return;
    setSubmitting(true);
    setErrorCode(null);

    const methodCode = toMethodCode(selectedId);
    const lines = toCreateOrderLines(cart);
    const body = {
      lines,
      currency,
      methodCode,
      ...(isGuest ? { guestEmail: emailTrimmed } : {}),
    };
    const signature = JSON.stringify(body);
    if (idempotencyRef.current?.signature !== signature) {
      idempotencyRef.current = { signature, key: newIdempotencyKey() };
    }
    const idempotencyKey = idempotencyRef.current.key;
    let receivedResponse = false;
    let navigating = false;

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        cache: "no-store",
        body: JSON.stringify({
          ...body,
          ...(captchaToken ? { captchaToken } : {}),
        }),
      });
      receivedResponse = true;
      const payload = (await response.json().catch(() => null)) as
        | { data?: CreateOrderResult }
        | ProblemBody
        | null;

      if (!response.ok) {
        const code = (payload as ProblemBody | null)?.code;
        setErrorCode(typeof code === "string" ? code : "NETWORK_ERROR");
        return;
      }

      const result = (payload as { data?: CreateOrderResult } | null)?.data;
      if (!result) {
        setErrorCode("NETWORK_ERROR");
        return;
      }

      rememberCreatedOrder({
        accessToken: result.accessToken,
        expiresAt: result.expiresAt,
        methodCode,
        guestEmail: isGuest ? emailTrimmed : null,
      });

      const token = result.accessToken;
      clear();
      const fixedQrBinance =
        methodCode === "binance_pay" &&
        result.startPayment.ok &&
        result.startPayment.providerRef === null;
      navigating = true;
      if ((methodCode === "qr_bob" && result.startPayment.ok) || fixedQrBinance) {
        router.replace(`/checkout/pago/${token}/qr`);
        return;
      }
      // Wallet, Binance API y reintento: la página del pedido muestra el estado real.
      router.replace(`/pedido/${token}`);
    } catch {
      setErrorCode("NETWORK_ERROR");
    } finally {
      if (receivedResponse) resetCaptchaAfterResponse();
      else resetCaptchaAfterNetworkError();
      if (!navigating) setSubmitting(false);
    }
  }

  return (
    <>
      <div
        data-testid="payment-method-step"
        className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 pb-28 sm:gap-6 sm:px-6 sm:py-8 lg:pb-8"
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
          <form
            className="flex flex-col gap-4 sm:gap-5"
            onSubmit={handleCheckout}
            noValidate
          >
            <Link
              href="/checkout"
              className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-action-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              ← Volver al checkout
            </Link>

            <header className="flex flex-col gap-1.5">
              <h1 className="text-h1 font-bold tracking-tight text-text">
                Métodos de pago
              </h1>
              <p className="text-base text-muted">
                Elige cómo quieres pagar tu pedido.
              </p>
            </header>

            <CheckoutStepper current={2} />

            {errorCopy ? (
              <div
                role="alert"
                data-testid="checkout-error"
                className="rounded-lg border border-danger/40 bg-surface p-4 shadow-elevate-sm"
              >
                <p className="text-base font-semibold text-danger">{errorCopy.title}</p>
                {errorCopy.action ? (
                  <p className="mt-1 text-sm text-text">{errorCopy.action}</p>
                ) : null}
              </div>
            ) : null}

            {unavailable ? (
              <div
                role="alert"
                data-testid="checkout-unavailable"
                className="rounded-lg border border-warning/40 bg-surface p-4 shadow-elevate-sm"
              >
                <p className="text-base font-semibold text-warning">
                  Un producto ya no está disponible
                </p>
                <p className="mt-1 text-sm text-muted">
                  Vuelve al carrito y quita el producto para continuar.
                </p>
              </div>
            ) : null}

            {isGuest ? (
              <section className="rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm sm:p-5">
                <label htmlFor={emailId} className="text-sm font-medium text-text">
                  Correo para recibir tu producto
                  <span className="text-danger" aria-hidden="true">
                    {" "}
                    *
                  </span>
                </label>
                <p className="mt-1 text-sm text-muted">
                  Ahí enviamos el producto y las credenciales de acceso.
                </p>
                <input
                  id={emailId}
                  name="guestEmail"
                  type="email"
                  autoComplete="email"
                  value={guestEmail}
                  placeholder="nombre@ejemplo.com"
                  aria-invalid={showEmailError || undefined}
                  aria-describedby={showEmailError ? emailErrorId : undefined}
                  onChange={(event) => setGuestEmail(event.target.value)}
                  onBlur={() => setEmailTouched(true)}
                  className={[
                    "mt-3 min-h-11 w-full rounded-md border bg-bg px-3 py-2 text-base text-text placeholder:text-muted caret-action sm:text-sm",
                    "transition-[border-color] duration-150 ease-out motion-reduce:transition-none",
                    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                    showEmailError ? "border-danger" : "border-white/15",
                  ].join(" ")}
                />
                {showEmailError ? (
                  <p id={emailErrorId} role="alert" className="mt-1.5 text-sm text-danger">
                    Ingresa un correo con formato válido
                  </p>
                ) : null}
              </section>
            ) : (
              <p className="rounded-lg border border-white/10 bg-surface p-4 text-sm text-text shadow-elevate-sm sm:p-5">
                Comprando como{" "}
                <span className="font-medium tabular-nums">{sessionEmail}</span>
              </p>
            )}

            {isGuest ? (
              <GuestTurnstileSlot
                siteKey={turnstileSiteKey}
                onToken={setTokenFromWidget}
                resetKey={turnstileResetKey}
              />
            ) : null}

            {visibleMethods.length === 0 ? (
              <div
                role="status"
                data-testid="checkout-no-payment-methods"
                className="rounded-lg border border-white/10 bg-surface p-4 shadow-elevate-sm"
              >
                <p className="text-base font-semibold text-text">
                  No hay métodos de pago disponibles para esta moneda.
                </p>
                <p className="mt-1 text-sm text-muted">
                  Vuelve al carrito o escríbenos a soporte para completar tu compra.
                </p>
                <Link
                  href="/soporte"
                  className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-action-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                >
                  Ir a soporte
                </Link>
              </div>
            ) : (
              <div
                role="radiogroup"
                aria-label="Métodos de pago"
                className="flex flex-col gap-3"
              >
                {visibleMethods.map((method, index) => (
                  <PaymentMethodCard
                    key={method.id}
                    method={method}
                    selected={selectedId === method.id}
                    onSelect={setSelectedId}
                    tabIndex={index === rovingIndex ? 0 : -1}
                    onKeyDown={(event) => handleMethodKeyDown(event, index)}
                    buttonRef={(node) => {
                      methodButtonRefs.current[index] = node;
                    }}
                  />
                ))}
              </div>
            )}
          </form>

          <aside className="flex h-fit flex-col gap-3 lg:sticky lg:top-20 sm:gap-4">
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
              disabled={!canSubmit}
              onClick={() => void handleCheckout()}
              className="w-full"
            >
              {payLabel}
            </Button>

            <CheckoutLegalNotice
              termsHref={termsHref}
              privacyHref={privacyHref}
              className="text-xs text-muted"
            />
          </aside>
        </div>
      </div>
    </>
  );
}
