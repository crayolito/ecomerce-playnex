"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ChatMessageDTO,
  ChatMessagesPageDTO,
} from "../domain/types";

const POLL_BASE_MS = 5000;
const POLL_MAX_BACKOFF_MS = 60_000;
const MESSAGE_MAX_LENGTH = 4000;

function compareIds(a: string, b: string): number {
  if (a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortMessages(items: ChatMessageDTO[]): ChatMessageDTO[] {
  return [...items].sort((a, b) => {
    const byTime = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    if (byTime !== 0) return byTime;
    return compareIds(a.id, b.id);
  });
}

function mergeMessages(
  current: ChatMessageDTO[],
  incoming: ChatMessageDTO[],
): ChatMessageDTO[] {
  const byId = new Map<string, ChatMessageDTO>();
  for (const item of current) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, item);
  return sortMessages([...byId.values()]);
}

function cursorOf(message: ChatMessageDTO): string {
  return `${message.createdAt}|${message.id}`;
}

function senderLabel(
  senderType: ChatMessageDTO["senderType"],
  viewerRole: "admin" | "customer" | "guest",
): string {
  if (senderType === "system") return "Sistema";
  if (senderType === "admin") return "Soporte";
  return viewerRole === "admin" ? "Cliente" : "Vos";
}

function sendErrorMessage(code: string | undefined): string {
  switch (code) {
    case "CHAT_CONVERSATION_CLOSED":
      return "La solicitud está cerrada: el hilo es solo lectura.";
    case "CHAT_RATE_LIMITED":
      return "Demasiados mensajes seguidos. Espera unos instantes.";
    case "CHAT_NOT_PARTICIPANT":
      return "No tienes permiso para escribir en este hilo.";
    case "VALIDATION_FAILED":
      return "El mensaje debe tener entre 1 y 4000 caracteres, sin HTML.";
    default:
      return "No pudimos enviar el mensaje. Revisa tu conexión.";
  }
}

/**
 * Hilo real de chat (F7). Carga inicial server-side vía props, paginación
 * keyset con cursor `(created_at, id)` y polling liviano con `setTimeout`
 * recursivo: se pausa con pestaña oculta y aplica backoff ante error/429.
 * El texto se pinta como texto plano (React escapa); nunca HTML.
 */
export function ChatThread({
  conversationId,
  initialMessages,
  viewerRole,
  status,
  note = null,
}: {
  conversationId: string;
  initialMessages: ChatMessagesPageDTO;
  viewerRole: "admin" | "customer" | "guest";
  status: "open" | "closed";
  note?: string | null;
}) {
  const params = useParams<{ token?: string | string[] }>();
  const rawToken = params?.token;
  const guestToken = Array.isArray(rawToken)
    ? (rawToken[0] ?? "")
    : (rawToken ?? "");

  const [messages, setMessages] = useState<ChatMessageDTO[]>(
    sortMessages(initialMessages.items),
  );
  const [olderCursor, setOlderCursor] = useState<string | null>(
    initialMessages.nextCursor,
  );
  const [hasOlder, setHasOlder] = useState<boolean>(
    initialMessages.hasMore && initialMessages.nextCursor !== null,
  );
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const messagesRef = useRef<ChatMessageDTO[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const authHeaders = useCallback(
    (json: boolean): HeadersInit => {
      const headers: Record<string, string> = {};
      if (json) headers["content-type"] = "application/json";
      if (viewerRole === "guest" && guestToken) {
        headers["x-order-token"] = guestToken;
      }
      return headers;
    },
    [guestToken, viewerRole],
  );

  useEffect(() => {
    if (status !== "open") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let delay = POLL_BASE_MS;

    const schedule = (ms: number) => {
      if (cancelled) return;
      timer = setTimeout(() => void poll(), ms);
    };

    const poll = async () => {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.hidden) {
        schedule(POLL_BASE_MS);
        return;
      }
      const last = messagesRef.current[messagesRef.current.length - 1];
      const query = last
        ? `?after=${encodeURIComponent(cursorOf(last))}&limit=50`
        : "?limit=50";
      try {
        const res = await fetch(
          `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages${query}`,
          {
            method: "GET",
            headers: authHeaders(false),
            cache: "no-store",
          },
        );
        if (res.status === 429) {
          delay = Math.min(delay * 2, POLL_MAX_BACKOFF_MS);
          schedule(delay);
          return;
        }
        if (!res.ok) throw new Error("poll failed");
        const body = (await res.json().catch(() => ({}))) as {
          data?: ChatMessagesPageDTO;
        };
        const incoming = body.data?.items ?? [];
        if (incoming.length > 0) {
          setMessages((prev) => mergeMessages(prev, incoming));
        }
        delay = POLL_BASE_MS;
        schedule(delay);
      } catch {
        delay = Math.min(delay * 2, POLL_MAX_BACKOFF_MS);
        schedule(delay);
      }
    };

    const onVisibilityChange = () => {
      if (!document.hidden && !cancelled) {
        if (timer) clearTimeout(timer);
        delay = POLL_BASE_MS;
        schedule(POLL_BASE_MS);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    schedule(POLL_BASE_MS);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [authHeaders, conversationId, status]);

  const loadOlder = useCallback(async () => {
    if (!olderCursor || loadingOlder) return;
    setLoadingOlder(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages?before=${encodeURIComponent(olderCursor)}&limit=30`,
        { method: "GET", headers: authHeaders(false), cache: "no-store" },
      );
      if (!res.ok) throw new Error("older failed");
      const body = (await res.json().catch(() => ({}))) as {
        data?: ChatMessagesPageDTO;
      };
      const page = body.data;
      if (page) {
        setMessages((prev) => mergeMessages(prev, page.items));
        setOlderCursor(page.nextCursor);
        setHasOlder(page.hasMore && page.nextCursor !== null);
      }
    } catch {
      setError("No pudimos cargar los mensajes anteriores.");
    } finally {
      setLoadingOlder(false);
    }
  }, [authHeaders, conversationId, loadingOlder, olderCursor]);

  async function handleSend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || status !== "open") return;
    const bodyText = draft.trim();
    if (bodyText.length < 1 || bodyText.length > MESSAGE_MAX_LENGTH) {
      setError(sendErrorMessage("VALIDATION_FAILED"));
      return;
    }
    setSending(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
        {
          method: "POST",
          headers: authHeaders(true),
          cache: "no-store",
          body: JSON.stringify({ body: bodyText }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        data?: ChatMessageDTO;
        code?: string;
      };
      if (!res.ok || !body.data) {
        setError(sendErrorMessage(body.code));
        return;
      }
      setMessages((prev) => mergeMessages(prev, [body.data as ChatMessageDTO]));
      setDraft("");
    } catch {
      setError(sendErrorMessage(undefined));
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      data-testid="chat-thread"
      data-conversation-id={conversationId}
      className="flex flex-col gap-3 rounded-xl border border-surface bg-surface p-4"
    >
      {note ? (
        <p
          data-testid="chat-note"
          className="whitespace-pre-line break-words rounded-lg bg-bg px-3 py-2 text-sm text-text"
        >
          {note}
        </p>
      ) : null}

      <div className="flex max-h-96 min-h-32 flex-col gap-2 overflow-y-auto">
        {hasOlder ? (
          <button
            type="button"
            onClick={() => void loadOlder()}
            disabled={loadingOlder}
            data-testid="chat-load-older"
            className="self-center rounded-lg border border-surface bg-bg px-3 py-1.5 text-xs font-medium text-text disabled:opacity-50"
          >
            {loadingOlder ? "Cargando…" : "Cargar mensajes anteriores"}
          </button>
        ) : null}
        {messages.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            Todavía no hay mensajes en este hilo.
          </p>
        ) : (
          <ol className="flex flex-col gap-2" data-testid="chat-messages">
            {messages.map((message) => (
              <li
                key={message.id}
                data-testid="chat-message"
                data-sender={message.senderType}
                className={`max-w-[85%] rounded-xl px-3 py-2 ${
                  message.senderType === "system"
                    ? "self-center bg-bg text-center text-xs text-muted"
                    : (viewerRole === "admin" && message.senderType === "admin") ||
                        (viewerRole !== "admin" &&
                          message.senderType === "customer")
                      ? "self-end bg-action/20"
                      : "self-start bg-bg"
                }`}
              >
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
                  {senderLabel(message.senderType, viewerRole)}
                </p>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-text">
                  {message.body}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>

      {error ? (
        <p role="alert" data-testid="chat-error" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      {status === "closed" ? (
        <p
          data-testid="chat-closed"
          className="rounded-lg bg-bg px-3 py-2 text-xs text-muted"
        >
          Solicitud cerrada: el hilo queda en solo lectura y no se reabre.
        </p>
      ) : (
        <form className="flex flex-col gap-2" onSubmit={(event) => void handleSend(event)}>
          <label htmlFor={`chat-draft-${conversationId}`} className="sr-only">
            Escribir mensaje
          </label>
          <textarea
            id={`chat-draft-${conversationId}`}
            name="body"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={MESSAGE_MAX_LENGTH}
            rows={2}
            placeholder="Escribe tu mensaje…"
            className="min-h-16 w-full resize-y rounded-lg border border-surface bg-bg px-3 py-2 text-base text-text placeholder:text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action sm:text-sm"
          />
          <button
            type="submit"
            disabled={sending || draft.trim().length === 0}
            data-testid="chat-send"
            className="inline-flex min-h-10 items-center justify-center rounded-lg bg-action px-4 text-sm font-medium text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? "Enviando…" : "Enviar"}
          </button>
        </form>
      )}
    </section>
  );
}
