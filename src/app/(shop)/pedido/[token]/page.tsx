import { notFound } from "next/navigation";
import { OrderAccessPanel } from "@/features/checkout/components/order-access-panel";
import { readOrderStateWithDelivery } from "@/features/checkout/lib/order-read";
import { getOrderDeliveryView } from "@/features/entrega/application/get-order-delivery-view";
import { OrderDeliverySection } from "@/features/entrega/components/order-delivery-section";
import { OrderSupportSection } from "@/features/entrega/components/order-support-section";
import { listRequests } from "@/features/chat/application/list-requests";
import { GuestSupportPanel } from "@/features/chat/components/guest-support-panel";
import {
  GuestChatThreads,
  type GuestChatThreadData,
} from "@/features/chat/components/guest-chat-threads";
import { listMessagesForConversation } from "@/features/chat/application/messages";
import type { ChatRequestDTO } from "@/features/chat/domain/types";
import { getPool } from "@/lib/db/pool";
import { BusinessError } from "@/lib/errors/problem";
import { getSession } from "@/lib/session/get-session";
import { readCurrencyPreference } from "@/lib/currency/read-currency";

export const dynamic = "force-dynamic";

type PedidoPageProps = {
  params: Promise<{ token: string }>;
};

/**
 * Seguimiento del pedido por token (AC-SF-14/15, AC-R6-1). La validación del
 * token ocurre antes de cualquier boundary de streaming para que un token
 * inválido responda HTTP 404 real (no 200 con UI 404).
 */
export default async function PedidoPage({ params }: PedidoPageProps) {
  const { token } = await params;

  let delivery;
  let state;
  let viewCurrency: Awaited<ReturnType<typeof readCurrencyPreference>>;
  try {
    // `params` ya viene decodificado por Next: no se decodifica dos veces.
    // Único lector de ítems (Entrega): el mismo DTO alimenta la sección y el panel.
    delivery = await getOrderDeliveryView({ token });
    viewCurrency = await readCurrencyPreference();
    state = await readOrderStateWithDelivery({
      db: getPool(),
      token,
      deliveryItems: delivery.items,
      viewCurrency,
    });
  } catch (error) {
    // Token desconocido o malformado: 404 genérica, sin distinguir "no existe" (AC-SF-15).
    if (error instanceof BusinessError) notFound();
    throw error;
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-8 sm:px-6 sm:py-10">
      <PedidoBody token={token} state={state} delivery={delivery} viewCurrency={viewCurrency} />
    </div>
  );
}

async function PedidoBody({
  token,
  state,
  delivery,
  viewCurrency,
}: {
  token: string;
  state: Awaited<ReturnType<typeof readOrderStateWithDelivery>>;
  delivery: Awaited<ReturnType<typeof getOrderDeliveryView>>;
  viewCurrency: Awaited<ReturnType<typeof readCurrencyPreference>>;
}) {
  const session = await getSession();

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

  let initialThreads: GuestChatThreadData[] = [];
  if (!session && !loadError && initialRequests.length > 0) {
    initialThreads = await Promise.all(
      initialRequests.map(async (request): Promise<GuestChatThreadData> => {
        try {
          const initialMessages = await listMessagesForConversation(getPool(), {
            conversationId: request.id,
            viewer: { kind: "guest", token },
            limit: 30,
          });
          return {
            id: request.id,
            status: request.status,
            initialMessages,
            topic: request.topic,
            canClose: request.canClose,
            closeBlockedReason: request.closeBlockedReason,
          };
        } catch {
          return {
            id: request.id,
            status: request.status,
            initialMessages: { items: [], nextCursor: null, hasMore: false },
            topic: request.topic,
            canClose: request.canClose,
            closeBlockedReason: request.closeBlockedReason,
          };
        }
      }),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <OrderAccessPanel token={token} initial={state} />
      <OrderDeliverySection view={delivery} />
      <OrderSupportSection
        support={delivery.support}
        hasSession={Boolean(session)}
        guestPanel={
          <>
            <GuestSupportPanel
              initialRequests={initialRequests}
              loadError={loadError}
              viewCurrency={viewCurrency}
            />
            <GuestChatThreads threads={initialThreads} />
          </>
        }
      />
    </div>
  );
}
