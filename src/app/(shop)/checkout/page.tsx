import { cartViewMocks } from "../../../../data/cart-view";
import { accountMocks } from "../../../../data/account";
import { shopHomeMocks } from "../../../../data/shop-home";
import { CheckoutViewClient } from "@/features/checkout/components/checkout-view-client";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";

/**
 * Checkout (UI mock).
 * Solo ítems disponibles: el CTA del carrito ya bloquea si hay OOS.
 */
export default function CheckoutPage() {
  const {
    currencyLabel,
    walletBalanceCentavos,
    categories,
    activePromo,
    footerGroups,
    footerDescription,
    copyright,
    paymentMethods,
  } = shopHomeMocks;

  const items = cartViewMocks.filled.items.filter((item) => item.disponible);
  const cartCount = items.length;

  const legalGroup = footerGroups.find((group) => group.title === "Legal");
  const termsHref =
    legalGroup?.links.find((link) => link.label === "Términos")?.href ?? "#";
  const privacyHref =
    legalGroup?.links.find((link) => link.label === "Privacidad")?.href ?? "#";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={currencyLabel}
        walletBalanceCentavos={walletBalanceCentavos}
        cartCount={cartCount}
        activePromo={activePromo}
      />

      <main className="flex w-full flex-1 flex-col">
        <CheckoutViewClient
          items={items}
          sessionEmail={accountMocks.user.email}
          currency={currencyLabel}
          paymentMethodsLabel="Métodos de pago"
          paymentMethods={paymentMethods}
          termsHref={termsHref}
          privacyHref={privacyHref}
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
