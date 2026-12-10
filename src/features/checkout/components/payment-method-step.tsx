"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CheckoutPaymentMethod } from "../../../../data/checkout-pago.types";
import type { CartPromotion } from "../../../../data/cart-view.types";
import type { CartTotals } from "@/features/cart-view/lib/cart-totals";
import type { StoreCurrency } from "@/lib/currency/store-currency";
import { CartBottomBar } from "@/features/cart-view/components/cart-bottom-bar";
import { OrderSummary } from "@/features/cart-view/components/order-summary";
import { PaymentMethodCard } from "./payment-method-card";

type PaymentMethodStepProps = {
  methods: CheckoutPaymentMethod[];
  totals: CartTotals;
  currency: StoreCurrency;
  itemCount: number;
  promotion?: CartPromotion | null;
};

  /**
   * Paso 2 del checkout: selección de método + OrderSummary reutilizado.
   * QR Boliviano navega; Binance/wallet esperan binding de create-order.
   */
  export function PaymentMethodStep({
    methods,
    totals,
    currency,
    itemCount,
    promotion = null,
  }: PaymentMethodStepProps) {
    const router = useRouter();
    const [selectedId, setSelectedId] =
      useState<CheckoutPaymentMethod["id"] | null>(null);
  
    const selected = methods.find((m) => m.id === selectedId) ?? null;
    const checkoutDisabled = selectedId === null;
  
    function handleCheckout() {
      if (!selected) return;
      if (selected.navigatesToQr) {
        router.push("/checkout/pago/qr");
        return;
      }
      // Binance / wallet: el create-order + StartPayment viven en el backend.
    }

  return (
    <>
      <div
        data-testid="payment-method-step"
        className="relative mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 pb-28 sm:gap-6 sm:px-6 sm:py-8 lg:pb-8"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-36"
          style={{
            backgroundImage:
              "radial-gradient(ellipse 75% 90% at 10% 0%, color-mix(in srgb, var(--color-brand) 30%, transparent), transparent 70%), radial-gradient(ellipse 50% 70% at 95% 10%, color-mix(in srgb, var(--color-action) 18%, transparent), transparent 65%)",
          }}
        />

        <div className="relative z-10 grid grid-cols-1 gap-5 lg:grid-cols-[1fr_380px] lg:gap-6">
          <div className="flex flex-col gap-4 sm:gap-5">
            <Link
              href="/checkout"
              className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-action transition-[filter] duration-150 ease-out hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              ← Volver al checkout
            </Link>

            <header className="flex flex-col gap-1.5">
              <h1 className="text-xl font-bold tracking-tight text-text sm:text-2xl">
                Métodos de Pago
              </h1>
              <p className="text-sm text-muted">
                Selecciona tu método de pago preferido
              </p>
            </header>

            <div
              role="radiogroup"
              aria-label="Métodos de pago"
              className="flex flex-col gap-3"
            >
              {methods.map((method) => (
                <PaymentMethodCard
                  key={method.id}
                  method={method}
                  selected={selectedId === method.id}
                  onSelect={setSelectedId}
                />
              ))}
            </div>
          </div>

          <aside className="h-fit lg:sticky lg:top-20">
            <OrderSummary
              totals={totals}
              itemCount={itemCount}
              currency={currency}
              promotion={promotion}
              checkoutDisabled={checkoutDisabled}
              onCheckout={handleCheckout}
            />
          </aside>
        </div>
      </div>

      <CartBottomBar
        totalCentavos={totals.totalCentavos}
        currency={currency}
        checkoutDisabled={checkoutDisabled}
        onCheckout={handleCheckout}
      />
    </>
  );
}
