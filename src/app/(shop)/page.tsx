import { Suspense } from "react";
import { shopHomeMocks } from "../../../data/shop-home";
import { CatalogErrorState } from "@/features/category-listing/components/catalog-error-state";
import { HeroCarousel } from "@/features/shop-home/components/hero-carousel";
import { PaymentMethods } from "@/features/shop-home/components/payment-methods";
import { ProductsSection } from "@/features/shop-home/components/products-section";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { loadFeaturedProducts } from "@/features/shop-home/data";
import { WhyUsSection } from "@/features/shop-home/components/why-us-section";
import { BusinessError } from "@/lib/errors/problem";

export default function ShopHomePage() {
  const {
    cartCount,
    currencyLabel,
    walletBalanceCentavos,
    categories,
    activePromo,
    slides,
    features,
    paymentMethods,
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
        cartCount={cartCount}
        activePromo={activePromo}
      />

      <HeroCarousel slides={slides} autoplayMs={6000} />

      <main className="flex flex-1 flex-col">
        <h1 className="sr-only">PlayNexStore — tienda de productos digitales</h1>

        <Suspense fallback={<FeaturedFallback />}>
          <FeaturedProducts />
        </Suspense>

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

async function FeaturedProducts() {
  let products: Awaited<ReturnType<typeof loadFeaturedProducts>> = [];
  let errorCode: string | null = null;
  try {
    products = await loadFeaturedProducts();
  } catch (error) {
    if (!(error instanceof BusinessError)) throw error;
    errorCode = error.code;
  }

  if (errorCode !== null) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <CatalogErrorState code={errorCode} />
      </div>
    );
  }
  // Sin destacados cargados no hay sección: nada de relleno inventado.
  if (products.length === 0) return null;

  return (
    <ProductsSection
      title="Ofertas destacadas"
      subtitle="Gift cards, suscripciones, recargas y más — entrega digital."
      products={products}
    />
  );
}

function FeaturedFallback() {
  return (
    <div
      className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-4 px-4 py-8 sm:px-6 sm:py-12 lg:grid-cols-4"
      aria-busy="true"
    >
      <div className="aspect-[4/3] rounded-xl bg-surface" />
      <div className="aspect-[4/3] rounded-xl bg-surface" />
      <div className="aspect-[4/3] rounded-xl bg-surface" />
      <div className="aspect-[4/3] rounded-xl bg-surface" />
    </div>
  );
}
