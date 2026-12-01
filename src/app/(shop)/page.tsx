import { shopHomeMocks } from "../../../data/shop-home";
import { HeroCarousel } from "@/features/shop-home/components/hero-carousel";
import { PaymentMethods } from "@/features/shop-home/components/payment-methods";
import { ProductsSection } from "@/features/shop-home/components/products-section";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { WhyUsSection } from "@/features/shop-home/components/why-us-section";

const FEATURED_HOME_LIMIT = 8;

export default function ShopHomePage() {
  const {
    cartCount,
    currencyLabel,
    walletBalanceCentavos,
    categories,
    activePromo,
    slides,
    products,
    features,
    paymentMethods,
    footerGroups,
    footerDescription,
    copyright,
  } = shopHomeMocks;

  const featuredProducts = products
    .filter((product) => product.badge !== null)
    .slice(0, FEATURED_HOME_LIMIT);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <StoreHeader
        categories={categories}
        currencyLabel={currencyLabel}
        walletBalanceCentavos={walletBalanceCentavos}
        cartCount={cartCount}
        activePromo={activePromo}
      />

      <HeroCarousel slides={slides} autoplayMs={6000} />

      <main className="flex flex-1 flex-col">
        <h1 className="sr-only">PlayNexStore — tienda de productos digitales</h1>

        <ProductsSection
          title="Ofertas destacadas"
          subtitle="Gift cards, suscripciones, recargas y más — entrega digital."
          products={featuredProducts}
        />

        <WhyUsSection
          title="Por qué elegirnos"
          subtitle="Seguridad, métodos locales y soporte cuando lo necesitás."
          features={features}
        />

        <PaymentMethods
          label="Métodos de pago"
          methods={paymentMethods}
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
