import { Suspense } from "react";
import { HomeView } from "@/features/shop-home/components/home-view";
import { getHomeView } from "@/features/shop-home/data/home-view";

/**
 * Home: la vista se resuelve request-time (`getHomeView` cacheada por request),
 * sin chrome propio; el layout de `(shop)` es el dueño de header/footer/main.
 */
export default function ShopHomePage() {
  return (
    <Suspense fallback={<ShopHomeFallback />}>
      <ShopHomeBody />
    </Suspense>
  );
}

async function ShopHomeBody() {
  const view = await getHomeView();
  return <HomeView data={view} />;
}

function ShopHomeFallback() {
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
