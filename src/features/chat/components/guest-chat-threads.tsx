import type {
  ChatMessagesPageDTO,
  ChatStatus,
} from "../domain/types";
import { chatStatusLabel } from "../../cuenta/lib/status-labels";
import { ChatThread } from "./chat-thread";

export type GuestChatThreadData = {
  id: string;
  status: ChatStatus;
  initialMessages: ChatMessagesPageDTO;
};

/**
 * Hilos de chat del invitado en `/pedido/[token]`. Cada hilo usa el
 * `ChatThread` cliente con el token de la ruta (nunca recibido por props).
 * Los cerrados quedan en solo lectura.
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
      className="flex flex-col gap-3 rounded-2xl border border-surface bg-surface p-4 sm:p-5"
    >
      <h3 id="guest-chat-heading" className="text-base font-semibold text-text sm:text-lg">
        Conversaciones de este pedido
      </h3>
      {threads.map((thread) => (
        <article key={thread.id} className="flex flex-col gap-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            {chatStatusLabel(thread.status)}
          </p>
          <ChatThread
            key={thread.id}
            conversationId={thread.id}
            initialMessages={thread.initialMessages}
            viewerRole="guest"
            status={thread.status}
          />
        </article>
      ))}
    </section>
  );
}
