"use client";

import Image from "next/image";
import { useParams, useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { CloseIcon } from "@/components/ui/icons";
import type {
  ChatCloseBlockedReason,
  ChatMessageDTO,
  ChatMessagesPageDTO,
  ChatTopic,
} from "../domain/types";
import {
  chatStatusLabel,
  chatTopicLabel,
} from "../../cuenta/lib/status-labels";
import { copyTextToClipboard } from "../../checkout/lib/binance-payment-format";
import { deliveryFieldsToRows } from "../domain/delivery";
import {
  CHAT_IMAGE_ACCEPT,
  CHAT_MESSAGE_MAX_LENGTH,
  CHAT_TEXT_VALIDATION_MESSAGE,
  chatApiErrorMessage,
  closeBlockedMessage,
  formatTime,
  groupMessagesByDay,
  isOwnMessage,
  senderInitials,
  senderLabel,
  type ChatViewerRole,
} from "../lib/chat-ui";
import {
  uploadChatImage,
  validateChatImageFile,
} from "../lib/upload-chat-image";
import { LockIcon, PaperclipIcon, SendIcon } from "./chat-icons";

const POLL_BASE_MS = 5000;
const POLL_MAX_BACKOFF_MS = 60_000;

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

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type PendingImage = {
  file: File;
  previewUrl: string;
  name: string;
  size: number;
};

function DeliveryFieldRow({
  field,
}: {
  field: { label: string; value: string };
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");

  async function handleCopy() {
    const ok = await copyTextToClipboard(navigator.clipboard, field.value);
    setStatus(ok ? "copied" : "error");
  }

  return (
    <li
      data-testid="chat-delivery-field"
      className="flex items-start justify-between gap-2 rounded-xl border border-surface bg-bg/60 px-2.5 py-1.5"
    >
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium text-muted">{field.label}</p>
        <p className="break-all text-sm leading-snug text-text">{field.value}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <button
          type="button"
          data-testid="chat-delivery-copy"
          onClick={() => void handleCopy()}
          className="inline-flex min-h-8 items-center rounded-lg border border-surface bg-surface px-2 py-1 text-xs font-medium text-text transition-colors hover:border-action/40 hover:text-action-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Copiar
        </button>
        <span
          role="status"
          aria-live="polite"
          data-testid="chat-delivery-copy-status"
          className="min-h-4 text-[10px] leading-none text-muted"
        >
          {status === "copied"
            ? "Copiado"
            : status === "error"
              ? "No se pudo copiar"
              : ""}
        </span>
      </div>
    </li>
  );
}

function MessageBubble({
  message,
  viewerRole,
}: {
  message: ChatMessageDTO;
  viewerRole: ChatViewerRole;
}) {
  const isSystem = message.senderType === "system";
  if (isSystem) {
    return (
      <li
        data-testid="chat-message"
        data-sender="system"
        data-kind={message.kind}
        className="flex max-w-[92%] self-center"
      >
        <div className="rounded-full border border-surface bg-bg/60 px-3 py-1 text-center text-xs text-muted">
          <p className="whitespace-pre-wrap break-words">{message.body}</p>
          <time
            dateTime={message.createdAt}
            data-testid="chat-time"
            className="mt-0.5 block text-[11px] tabular-nums"
          >
            {formatTime(message.createdAt)}
          </time>
        </div>
      </li>
    );
  }

  const own = isOwnMessage(message, viewerRole);
  const label = senderLabel(message.senderType, viewerRole);
  const initials = senderInitials(message.senderType);
  const isDelivery = message.kind === "delivery";
  const isImage = message.kind === "image" && message.imageSrc !== null;
  const deliveryRows =
    isDelivery && message.deliveryFields
      ? deliveryFieldsToRows(message.deliveryFields)
      : [];
  const tone = own
    ? "rounded-br-md border-action/30 bg-action/20"
    : "rounded-bl-md border-surface bg-bg/70";

  return (
    <li
      data-testid="chat-message"
      data-sender={message.senderType}
      data-kind={message.kind}
      className={`flex max-w-[92%] items-end gap-2 sm:max-w-[78%] ${
        own ? "flex-row-reverse self-end" : "self-start"
      }`}
    >
      <span
        data-testid="chat-avatar"
        aria-hidden="true"
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-surface text-[11px] font-semibold ${
          message.senderType === "admin"
            ? "bg-action/25 text-action-text"
            : "bg-surface text-text"
        }`}
      >
        {initials}
      </span>
      <div
        data-testid={isDelivery ? "chat-delivery-message" : undefined}
        className={`min-w-0 rounded-2xl border px-3 py-2 shadow-elevate-sm ${tone}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
            {label}
          </p>
        </div>

        {isImage && message.imageSrc ? (
          <a
            href={message.imageSrc}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Abrir imagen en tamaño completo"
            data-testid="chat-message-image"
            className="mt-1 block overflow-hidden rounded-xl border border-surface bg-bg"
          >
            <Image
              src={message.imageSrc}
              alt={
                message.body.trim().length > 0
                  ? message.body.slice(0, 160)
                  : "Imagen adjunta"
              }
              width={message.imageWidth ?? 640}
              height={message.imageHeight ?? 480}
              unoptimized
              sizes="(max-width: 640px) 70vw, 320px"
              className="h-auto max-h-80 w-auto max-w-full object-contain"
            />
          </a>
        ) : null}

        {deliveryRows.length > 0 ? (
          <ul data-testid="chat-delivery-fields" className="mt-1 space-y-1.5">
            {deliveryRows.map((field, index) => (
              <DeliveryFieldRow
                key={`${index}-${field.label}`}
                field={field}
              />
            ))}
          </ul>
        ) : message.body.length > 0 ? (
          <p
            className={`whitespace-pre-wrap break-words text-sm leading-relaxed text-text ${
              isImage ? "mt-2" : "mt-0.5"
            }`}
          >
            {message.body}
          </p>
        ) : null}

        {isDelivery && message.editable ? (
          <p className="mt-2 text-[11px] leading-snug text-muted">
            Para cambiar el contenido, usa «Editar entrega» en el panel de entrega.
          </p>
        ) : null}

        <div className="mt-1 flex items-center justify-end gap-1.5 text-[11px] text-muted">
          {message.editedAt ? (
            <span data-testid="chat-edited">editado</span>
          ) : null}
          <time
            dateTime={message.createdAt}
            data-testid="chat-time"
            className="tabular-nums"
          >
            {formatTime(message.createdAt)}
          </time>
        </div>
      </div>
    </li>
  );
}

/**
 * Hilo de chat estilo WhatsApp (S6): burbujas propias a la derecha y ajenas a
 * la izquierda con avatar e iniciales, mensajes de sistema centrados, horas y
 * separadores por día. Carga inicial server-side, paginación keyset con cursor
 * `(created_at, id)`, polling con `setTimeout` recursivo (pausa con pestaña
 * oculta y backoff ante error/429), adjuntos de imagen con vista previa y
 * subida directa firmada a Cloudinary. Texto plano escapado por React; nunca
 * HTML. Solo lectura cuando la conversación está cerrada.
 */
export function ChatThread({
  conversationId,
  initialMessages,
  viewerRole,
  status,
  note = null,
  topic,
  canClose = false,
  closeBlockedReason = null,
}: {
  conversationId: string;
  initialMessages: ChatMessagesPageDTO;
  viewerRole: ChatViewerRole;
  status: "open" | "closed";
  note?: string | null;
  topic?: ChatTopic;
  canClose?: boolean;
  closeBlockedReason?: ChatCloseBlockedReason | null;
}) {
  const router = useRouter();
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
  const [pendingImage, setPendingImage] = useState<PendingImage | null>(null);
  const [closedLocally, setClosedLocally] = useState(false);
  const [closing, setClosing] = useState(false);

  const isClosed = status === "closed" || closedLocally;
  const blockedCopy =
    !isClosed && !canClose && closeBlockedReason !== "closed"
      ? closeBlockedMessage(closeBlockedReason)
      : null;

  const messagesRef = useRef<ChatMessageDTO[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const pendingImageRef = useRef<PendingImage | null>(null);
  useEffect(() => {
    pendingImageRef.current = pendingImage;
  }, [pendingImage]);
  useEffect(
    () => () => {
      if (pendingImageRef.current) {
        URL.revokeObjectURL(pendingImageRef.current.previewUrl);
      }
    },
    [],
  );

  // Cuando el server refresca (router.refresh) llegan mensajes nuevos por props;
  // se fusionan durante el render sin un efecto de sincronización.
  const [syncedInitial, setSyncedInitial] = useState(initialMessages);
  if (initialMessages !== syncedInitial) {
    setSyncedInitial(initialMessages);
    setMessages((prev) => mergeMessages(prev, initialMessages.items));
  }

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
    if (status !== "open" || closedLocally) return;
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
  }, [authHeaders, closedLocally, conversationId, status]);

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

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0] ?? null;
    input.value = "";
    if (!file || isClosed || sending) return;
    const checked = validateChatImageFile(file);
    if (!checked.ok) {
      setError(checked.message);
      return;
    }
    setError(null);
    if (pendingImage) URL.revokeObjectURL(pendingImage.previewUrl);
    setPendingImage({
      file,
      previewUrl: URL.createObjectURL(file),
      name: file.name,
      size: file.size,
    });
  }

  function removePendingImage() {
    if (pendingImage) URL.revokeObjectURL(pendingImage.previewUrl);
    setPendingImage(null);
  }

  async function handleSend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || isClosed) return;
    const caption = draft.trim();

    if (pendingImage) {
      if (caption.length > CHAT_MESSAGE_MAX_LENGTH) {
        setError(CHAT_TEXT_VALIDATION_MESSAGE);
        return;
      }
      setSending(true);
      setError(null);
      try {
        const uploaded = await uploadChatImage({
          conversationId,
          file: pendingImage.file,
          headers: authHeaders(false),
        });
        if (!uploaded.ok) {
          setError(uploaded.message);
          return;
        }
        const payload =
          caption.length > 0
            ? { body: caption, image: uploaded.attachment }
            : { image: uploaded.attachment };
        const res = await fetch(
          `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
          {
            method: "POST",
            headers: authHeaders(true),
            cache: "no-store",
            body: JSON.stringify(payload),
          },
        );
        const body = (await res.json().catch(() => ({}))) as {
          data?: ChatMessageDTO;
          code?: string;
          detail?: string;
        };
        if (!res.ok || !body.data) {
          setError(chatApiErrorMessage(body.code, body.detail));
          return;
        }
        setMessages((prev) => mergeMessages(prev, [body.data as ChatMessageDTO]));
        removePendingImage();
        setDraft("");
      } catch {
        setError(chatApiErrorMessage(undefined));
      } finally {
        setSending(false);
      }
      return;
    }

    if (caption.length < 1 || caption.length > CHAT_MESSAGE_MAX_LENGTH) {
      setError(CHAT_TEXT_VALIDATION_MESSAGE);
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
          body: JSON.stringify({ body: caption }),
        },
      );
      const body = (await res.json().catch(() => ({}))) as {
        data?: ChatMessageDTO;
        code?: string;
        detail?: string;
      };
      if (!res.ok || !body.data) {
        setError(chatApiErrorMessage(body.code, body.detail));
        return;
      }
      setMessages((prev) => mergeMessages(prev, [body.data as ChatMessageDTO]));
      setDraft("");
    } catch {
      setError(chatApiErrorMessage(undefined));
    } finally {
      setSending(false);
    }
  }

  async function handleClose() {
    if (closing || !canClose || isClosed) return;
    if (
      !window.confirm(
        "¿Cerrar esta conversación? El cierre es terminal y no se puede reabrir.",
      )
    ) {
      return;
    }
    setClosing(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/chat/conversations/${encodeURIComponent(conversationId)}/close`,
        { method: "POST", headers: authHeaders(false), cache: "no-store" },
      );
      const body = (await res.json().catch(() => ({}))) as {
        code?: string;
        detail?: string;
      };
      if (!res.ok) {
        setError(chatApiErrorMessage(body.code, body.detail));
        return;
      }
      setClosedLocally(true);
      router.refresh();
    } catch {
      setError(chatApiErrorMessage(undefined));
    } finally {
      setClosing(false);
    }
  }

  const dayGroups = groupMessagesByDay(messages);
  const sendDisabled =
    sending ||
    draft.trim().length > CHAT_MESSAGE_MAX_LENGTH ||
    (pendingImage === null && draft.trim().length === 0);

  return (
    <section
      data-testid="chat-thread"
      data-conversation-id={conversationId}
      data-status={isClosed ? "closed" : "open"}
      className="flex flex-col overflow-hidden rounded-2xl border border-surface bg-bg shadow-elevate-md"
    >
      <header
        data-testid="chat-header"
        className="flex flex-wrap items-center justify-between gap-3 border-b border-surface bg-surface px-3 py-3 sm:px-4"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-surface bg-action/20 text-sm font-semibold text-action-text"
          >
            SO
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-text sm:text-base">
              {topic ? chatTopicLabel(topic) : "Conversación de soporte"}
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
              <span
                data-testid="chat-status-badge"
                className={`inline-flex items-center gap-1.5 ${
                  isClosed ? "text-muted" : "text-success"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    isClosed ? "bg-muted" : "bg-success"
                  }`}
                />
                {chatStatusLabel(isClosed ? "closed" : "open")}
              </span>
              {isClosed ? (
                <span>· solo lectura</span>
              ) : (
                <span>· las respuestas se actualizan automáticamente</span>
              )}
            </p>
          </div>
        </div>

        {!isClosed && canClose ? (
          <button
            type="button"
            data-testid="chat-close"
            onClick={() => void handleClose()}
            disabled={closing}
            className="inline-flex min-h-10 items-center justify-center rounded-lg border border-danger/40 bg-bg px-3 text-xs font-medium text-danger hover:bg-danger/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
          >
            {closing ? "Cerrando…" : "Cerrar conversación"}
          </button>
        ) : null}
        {blockedCopy ? (
          <p
            data-testid="chat-close-blocked"
            className="max-w-xs rounded-lg border border-surface bg-bg/60 px-3 py-2 text-right text-[11px] leading-snug text-muted"
          >
            {blockedCopy}
          </p>
        ) : null}
      </header>

      {note ? (
        <p
          data-testid="chat-note"
          className="mx-3 mt-3 whitespace-pre-line break-words rounded-lg border border-surface bg-surface/70 px-3 py-2 text-sm text-text sm:mx-4"
        >
          {note}
        </p>
      ) : null}

      <div className="flex h-[60vh] max-h-[34rem] min-h-64 flex-col gap-3 overflow-y-auto px-3 py-4 sm:px-4">
        {hasOlder ? (
          <button
            type="button"
            onClick={() => void loadOlder()}
            disabled={loadingOlder}
            data-testid="chat-load-older"
            className="self-center rounded-lg border border-surface bg-surface px-3 py-1.5 text-xs font-medium text-text hover:border-action/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingOlder ? "Cargando…" : "Cargar mensajes anteriores"}
          </button>
        ) : null}
        {messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-1 py-8 text-center">
            <p className="text-sm font-medium text-text">
              Todavía no hay mensajes en este hilo.
            </p>
            <p className="text-xs text-muted">
              {isClosed
                ? "La conversación está cerrada."
                : "Escribe el primer mensaje para iniciar la conversación."}
            </p>
          </div>
        ) : (
          <ol className="flex flex-col gap-3" data-testid="chat-messages">
            {dayGroups.map((group) => (
              <Fragment key={group.key}>
                <li
                  role="separator"
                  aria-label={`Mensajes del ${group.label}`}
                  data-testid="chat-date-separator"
                  className="my-1 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-muted"
                >
                  <span aria-hidden="true" className="h-px flex-1 bg-surface" />
                  <span>{group.label}</span>
                  <span aria-hidden="true" className="h-px flex-1 bg-surface" />
                </li>
                {group.items.map((message) => (
                  <MessageBubble
                    key={message.id}
                    message={message}
                    viewerRole={viewerRole}
                  />
                ))}
              </Fragment>
            ))}
          </ol>
        )}
      </div>

      {error ? (
        <p
          role="alert"
          aria-live="assertive"
          data-testid="chat-error"
          className="border-t border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger sm:px-4"
        >
          {error}
        </p>
      ) : null}

      {isClosed ? (
        <p
          data-testid="chat-closed"
          className="flex items-center gap-2 border-t border-surface bg-surface px-3 py-3 text-xs text-muted sm:px-4"
        >
          <LockIcon size={16} />
          Solicitud cerrada: el hilo queda en solo lectura y no se reabre.
        </p>
      ) : (
        <form
          className="flex flex-col gap-2 border-t border-surface bg-surface px-3 py-3 sm:px-4"
          onSubmit={(event) => void handleSend(event)}
        >
          {pendingImage ? (
            <div
              data-testid="chat-image-preview"
              className="flex items-start gap-3 rounded-xl border border-surface bg-bg/60 p-2.5"
            >
              <Image
                src={pendingImage.previewUrl}
                alt={`Vista previa de ${pendingImage.name}`}
                width={80}
                height={80}
                unoptimized
                className="h-20 w-20 shrink-0 rounded-lg border border-surface bg-bg object-contain"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate text-xs font-medium text-text">
                  {pendingImage.name}
                </p>
                <p className="text-[11px] text-muted">
                  {formatBytes(pendingImage.size)} · se sube al enviar
                </p>
                <p className="text-[11px] text-muted">
                  Puedes agregar un texto opcional abajo antes de enviar.
                </p>
                <button
                  type="button"
                  data-testid="chat-image-remove"
                  onClick={removePendingImage}
                  disabled={sending}
                  aria-label="Quitar imagen adjunta"
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-surface bg-surface px-2 text-xs font-medium text-text hover:border-danger/40 hover:text-danger focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <CloseIcon size={16} />
                  Quitar
                </button>
              </div>
            </div>
          ) : null}

          <div className="flex items-end gap-2">
            <input
              id={`chat-image-input-${conversationId}`}
              data-testid="chat-image-input"
              type="file"
              accept={CHAT_IMAGE_ACCEPT}
              onChange={handleFileChange}
              disabled={sending}
              className="sr-only"
            />
            <label
              htmlFor={`chat-image-input-${conversationId}`}
              data-testid="chat-attach"
              aria-label="Adjuntar imagen"
              title="Adjuntar imagen (JPG, PNG o WebP, máximo 5 MB)"
              className={`inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-surface bg-bg text-text hover:border-action/50 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-action ${
                sending ? "pointer-events-none opacity-50" : ""
              }`}
            >
              <PaperclipIcon size={20} />
            </label>
            <label htmlFor={`chat-draft-${conversationId}`} className="sr-only">
              {pendingImage ? "Texto opcional de la imagen" : "Escribir mensaje"}
            </label>
            <textarea
              id={`chat-draft-${conversationId}`}
              name="body"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={CHAT_MESSAGE_MAX_LENGTH}
              rows={2}
              disabled={sending}
              placeholder={
                pendingImage
                  ? "Agrega un texto opcional a la imagen…"
                  : "Escribe tu mensaje…"
              }
              className="min-h-11 flex-1 resize-y rounded-lg border border-surface bg-bg px-3 py-2 text-base text-text placeholder:text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:opacity-60 sm:text-sm"
            />
            <button
              type="submit"
              disabled={sendDisabled}
              data-testid="chat-send"
              aria-label={sending ? "Enviando mensaje" : "Enviar mensaje"}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-action px-3 text-sm font-medium text-text hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50 sm:px-4"
            >
              <SendIcon size={16} />
              <span>{sending ? "Enviando…" : "Enviar"}</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>
              {pendingImage
                ? "La imagen se sube al enviar. Texto opcional hasta 4000 caracteres."
                : "Máximo 4000 caracteres. Solo texto plano."}
            </span>
            <span
              data-testid="chat-char-count"
              className={`tabular-nums ${
                draft.length >= CHAT_MESSAGE_MAX_LENGTH ? "text-warning" : ""
              }`}
            >
              {draft.length}/{CHAT_MESSAGE_MAX_LENGTH}
            </span>
          </div>
        </form>
      )}
    </section>
  );
}
