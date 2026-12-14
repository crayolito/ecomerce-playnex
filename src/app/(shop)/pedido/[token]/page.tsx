import { Suspense } from "react";
import { notFound } from "next/navigation";
import { shopHomeMocks } from "../../../../../data/shop-home";
import { OrderAccessPanel } from "@/features/checkout/components/order-access-panel";
import { readOrderStateWithDelivery } from "@/features/checkout/lib/order-read";
import { getOrderDeliveryView } from "@/features/entrega/application/get-order-delivery-view";
import { OrderDeliverySection } from "@/features/entrega/components/order-delivery-section";
import { OrderSupportSection } from "@/features/entrega/components/order-support-section";
import { listRequests } from "@/features/chat/application/list-requests";
import { GuestSupportPanel } from "@/features/chat/components/guest-support-panel";
import type { ChatRequestDTO } from "@/features/chat/domain/types";
import { StoreFooter } from "@/features/shop-home/components/store-footer";
import { StoreHeader } from "@/features/shop-home/components/store-header";
import { getPool } from "@/lib/db/pool";
import { BusinessError } from "@/lib/errors/problem";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

type PedidoPageProps = {
  params: Promise<{ token: string }>;
};

/**
 * Seguimiento del pedido por token (AC-SF-14/15). El RSC resuelve el estado real; el
 * panel del cliente lo refresca cada 5 s. Suspense alrededor de `params` es requisito
 * de cacheComponents.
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
  const { token } = await params;
  const session = await getSession();

  let delivery;
  let state;
  try {
    // `params` ya viene decodificado por Next: no se decodifica dos veces.
    // Único lector de ítems (Entrega): el mismo DTO alimenta la sección y el panel.
    delivery = await getOrderDeliveryView({ token });
    state = await readOrderStateWithDelivery({
      db: getPool(),
      token,
      deliveryItems: delivery.items,
    });
  } catch (error) {
    // Token desconocido o malformado: 404 genérica, sin distinguir "no existe" (AC-SF-15).
    if (error instanceof BusinessError) notFound();
    throw error;
  }

  let initialRequests: ChatRequestDTO[] = [];
  let loadError = false;
  if (!session) {
    try {
      initialRequests = await listRequests(getPool(), {
        viewer: { kind: "guest", token },
        limit: 20,
        offset: 0,
      });
    } catch {
      loadError = true;
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <OrderAccessPanel token={token} initial={state} />
      <OrderDeliverySection view={delivery} />
      <OrderSupportSection
        support={delivery.support}
        hasSession={Boolean(session)}
        guestPanel={
          <GuestSupportPanel
            initialRequests={initialRequests}
            loadError={loadError}
          />
        }
      />
    </div>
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
