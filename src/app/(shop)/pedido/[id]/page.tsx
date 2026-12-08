import { Suspense } from "react";
import {
  getOrderConfirmationById,
  orderConfirmationMocks,
} from "../../../../../data/order-confirmation";
import { shopHomeMocks } from "../../../../../data/shop-home";
import { OrderAccessPanel } from "@/features/checkout/components/order-access-panel";
import { getOrderByAccessToken } from "@/features/checkout/lib/order-access";
import { getOrderDeliveryView } from "@/features/entrega/application/get-order-delivery-view";
import { OrderDeliverySection } from "@/features/entrega/components/order-delivery-section";
import { OrderConfirmationView } from "@/features/order-confirmation/components/order-confirmation-view";
import { OrderNotFound } from "@/features/order-confirmation/components/order-not-found";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { getPool } from "@/lib/db/pool";
import { BusinessError } from "@/lib/errors/problem";

type PedidoPageProps = {
  params: Promise<{ id: string }>;
};

/**
 * Confirmación de pedido (UI + mock).
 * Suspense alrededor de `params` es requisito de cacheComponents.
 */
export default function PedidoPage({ params }: PedidoPageProps) {
  const {
    cartCount,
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
        cartCount={cartCount}
        activePromo={activePromo}
      />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-8 sm:px-6 sm:py-10">
        <Suspense fallback={<PedidoFallback />}>
          <PedidoBody params={params} />
        </Suspense>
      </main>

      <StoreFooter
        description={footerDescription}
        groups={footerGroups}
        copyright={copyright}
      />
    </div>
  );
}

async function PedidoBody({ params }: PedidoPageProps) {
  const { id } = await params;

  // Token opaco de acceso (base64url largo) → panel real; ids mock cortos → confirmación UI.
  if (id.length >= 20) {
    let live;
    let delivery: Awaited<ReturnType<typeof getOrderDeliveryView>>;
    try {
      live = await getOrderByAccessToken(getPool(), decodeURIComponent(id));
      delivery = await getOrderDeliveryView({ token: decodeURIComponent(id) });
    } catch (err) {
      if (err instanceof BusinessError) return <OrderNotFound />;
      throw err;
    }
    return (
      <div className="flex flex-col gap-4">
        <OrderAccessPanel
          token={id}
          initial={{
            publicCode: live.publicCode,
            status: live.status,
            total: live.total,
            currency: live.currency,
            expiresAt: live.expiresAt,
            updatedAt: live.updatedAt,
          }}
        />
        <OrderDeliverySection view={delivery} />
      </div>
    );
  }

  const order = getOrderConfirmationById(id);
  if (!order) return <OrderNotFound />;
  return (
    <OrderConfirmationView
      order={order}
      usageTips={orderConfirmationMocks.usageTips}
    />
  );
}

function PedidoFallback() {
  return (
    <div
      className="mx-auto flex w-full max-w-3xl flex-col gap-4"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="h-4 w-56 rounded bg-surface" />
      <div className="h-24 w-full rounded-2xl bg-surface" />
      <div className="h-28 w-full rounded-2xl bg-surface" />
      <div className="h-40 w-full rounded-2xl bg-surface" />
    </div>
  );
}
