import type {
  ChatCloseBlockedReason,
  ChatMessagesPageDTO,
  ChatStatus,
  ChatTopic,
} from "../domain/types";
import { ChatThread } from "./chat-thread";

export type GuestChatThreadData = {
  id: string;
  status: ChatStatus;
  initialMessages: ChatMessagesPageDTO;
  topic?: ChatTopic;
  canClose?: boolean;
  closeBlockedReason?: ChatCloseBlockedReason | null;
};

/**
 * Hilos de chat del invitado en `/pedido/[token]` (S6). Cada hilo usa el
 * `ChatThread` cliente con el token de la ruta (nunca recibido por props).
 * El invitado no puede cerrar `order_issue` (solo admin) ni `manual_request`
 * (se cierra automáticamente al completar la entrega); la UI lo explica sin
 * ofrecer el botón. Los cerrados quedan en solo lectura.
 */
export function GuestChatThreads({
  threads,
}: {
  threads: GuestChatThreadData[];
}) {
  if (threads.length === 0) return null;
  return (
    <section
      data-testid="guest-chat-threads"
      aria-labelledby="guest-chat-heading"
      className="flex flex-col gap-4 rounded-2xl border border-surface bg-surface p-4 sm:p-5"
    >
      <h3
        id="guest-chat-heading"
        className="text-base font-semibold text-text sm:text-lg"
      >
        Conversaciones de este pedido
      </h3>
      {threads.map((thread) => (
        <article key={thread.id} className="flex flex-col gap-2">
          <ChatThread
            key={thread.id}
            conversationId={thread.id}
            initialMessages={thread.initialMessages}
            viewerRole="guest"
            status={thread.status}
            topic={thread.topic}
            canClose={thread.canClose === true}
            closeBlockedReason={thread.closeBlockedReason ?? null}
          />
        </article>
      ))}
    </section>
  );
}
