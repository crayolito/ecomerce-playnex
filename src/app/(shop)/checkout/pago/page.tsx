import { cartViewMocks } from "../../../../../data/cart-view";
import { checkoutPagoMocks } from "../../../../../data/checkout-pago";
import { shopHomeMocks } from "../../../../../data/shop-home";
import { computeCartTotals } from "@/features/cart-view/lib/cart-totals";
import { PaymentMethodStep } from "@/features/checkout/components/payment-method-step";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";

/**
 * Checkout paso 2 — selección de método de pago (mock UI).
 */
export default function CheckoutPagoPage() {
  const cartState = cartViewMocks.filled;
  const totals = computeCartTotals({
    items: cartState.items,
    promotion: cartState.promotion,
    serviceFeeCentavos: cartState.serviceFeeCentavos,
  });

  const {
    currencyLabel,
    walletBalanceCentavos,
    categories,
    activePromo,
    footerGroups,
    footerDescription,
    copyright,
  } = shopHomeMocks;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={currencyLabel}
        walletBalanceCentavos={walletBalanceCentavos}
        cartCount={totals.availableCount}
        activePromo={activePromo}
      />

      <main className="flex w-full flex-1 flex-col">
        <PaymentMethodStep
          methods={checkoutPagoMocks.paymentMethods}
          totals={totals}
          itemCount={totals.availableCount}
          promotion={cartState.promotion}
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
