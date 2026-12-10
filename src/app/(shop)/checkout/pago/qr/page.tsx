import { cartViewMocks } from "../../../../../../data/cart-view";
import { checkoutPagoMocks } from "../../../../../../data/checkout-pago";
import { shopHomeMocks } from "../../../../../../data/shop-home";
import { computeCartTotals } from "@/features/cart-view/lib/cart-totals";
import { QrPaymentView } from "@/features/checkout/components/qr-payment-view";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";

/**
 * Checkout paso 3 — pago con QR Boliviano (mock UI; props listas para API).
 */
export default function CheckoutPagoQrPage() {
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

  const paymentBase = {
    amountCentavos: totals.totalCentavos,
    qrImageUrl: checkoutPagoMocks.qrPayment.qrImageUrl,
    movementId: checkoutPagoMocks.qrPayment.movementId,
    description: checkoutPagoMocks.qrPayment.description,
  };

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
        <QrPaymentView
          paymentBase={paymentBase}
          countdownInitialSeconds={checkoutPagoMocks.countdownInitialSeconds}
          currency={currencyLabel}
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
