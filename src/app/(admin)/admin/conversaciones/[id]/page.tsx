import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getPool } from "@/lib/db/pool";
import { BusinessError } from "@/lib/errors/problem";
import { getSession } from "@/lib/session/get-session";
import { ADMIN_PAGE_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "@/features/admin/lib/admin-ui";
import { getManualDeliveryContext } from "@/features/chat/application/manual-delivery";
import {
  getAdminConversation,
  listMessagesForConversation,
} from "@/features/chat/application/messages";
import { ChatThread } from "@/features/chat/components/chat-thread";
import { DeliveryPanel } from "@/features/chat/components/delivery-panel";
import {
  chatStatusLabel,
  chatTopicLabel,
} from "@/features/cuenta/lib/status-labels";
import type {
  ChatAdminRequestDTO,
  ChatDeliveryContextDTO,
  ChatMessagesPageDTO,
  ChatTopic,
} from "@/features/chat/domain/types";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

const TOPIC_BADGE_CLASS: Record<ChatTopic, string> = {
  general: "border-action/40 bg-action/10 text-action-text",
  order_issue: "border-warning/40 bg-warning/10 text-warning",
  manual_request: "border-success/40 bg-success/10 text-success",
};

function closedByLabel(conversation: ChatAdminRequestDTO): string | null {
  if (conversation.status !== "closed") return null;
  if (conversation.closedByType === "admin") {
    return conversation.closedByEmail
      ? `Cerrada por admin (${conversation.closedByEmail})`
      : "Cerrada por admin";
  }
  if (conversation.closedByType === "system") return "Cerrada por resolución automática";
  if (conversation.closedByType === "customer") return "Cerrada por el cliente";
  return "Cerrada";
}

export default function AdminConversationDetailPage({ params }: PageProps) {
  return (
    <Suspense fallback={<DetailFallback />}>
      <DetailBody params={params} />
    </Suspense>
  );
}

async function DetailBody({ params }: PageProps) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const viewer = {
    kind: "user" as const,
    userId: session.userId,
    role: session.role,
  };

  let conversation: ChatAdminRequestDTO | null = null;
  let messages: ChatMessagesPageDTO | null = null;
  try {
    conversation = await getAdminConversation(getPool(), {
      conversationId: id,
      viewer,
    });
    messages = await listMessagesForConversation(getPool(), {
      conversationId: id,
      viewer,
      limit: 30,
    });
  } catch (error) {
    if (error instanceof BusinessError) notFound();
    throw error;
  }
  if (!conversation || !messages) notFound();

  let deliveryContext: ChatDeliveryContextDTO | null = null;
  let deliveryContextFailed = false;
  if (conversation.topic === "manual_request") {
    try {
      deliveryContext = await getManualDeliveryContext(getPool(), {
        conversationId: id,
        viewer,
      });
    } catch (error) {
      if (!(error instanceof BusinessError)) throw error;
      deliveryContextFailed = true;
    }
  }

  const closedBy = closedByLabel(conversation);

  return (
    <main
      data-testid="admin-conversacion-detalle"
      className={`${ADMIN_PAGE_CLASS} max-w-5xl`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <header className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="admin-conversacion-tema"
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${TOPIC_BADGE_CLASS[conversation.topic]}`}
            >
              {chatTopicLabel(conversation.topic)}
            </span>
            <span
              data-testid="admin-conversacion-estado"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                conversation.status === "open"
                  ? "border-success/40 bg-success/10 text-success"
                  : "border-surface bg-surface text-muted"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  conversation.status === "open" ? "bg-success" : "bg-muted"
                }`}
              />
              {chatStatusLabel(conversation.status)}
            </span>
          </div>
          <h1 className="break-words text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            {chatTopicLabel(conversation.topic)}
            {conversation.orderCode ? ` · ${conversation.orderCode}` : ""}
          </h1>
          <p className="text-sm text-muted">
            {conversation.clientEmail ?? "Invitado"}
            {conversation.clientAnonymized ? " (anonimizado)" : ""} ·{" "}
            {chatStatusLabel(conversation.status)} · abierta el{" "}
            {new Date(conversation.createdAt).toLocaleDateString("es-BO")}
          </p>
          {conversation.orderCode ? (
            <p className="text-xs text-muted">
              Código de pedido:{" "}
              <span className="font-mono text-text tabular-nums">
                {conversation.orderCode}
              </span>
            </p>
          ) : null}
          {closedBy ? (
            <p className="text-xs text-muted" data-testid="admin-conversacion-cerrada">
              {closedBy}
              {conversation.closedAt
                ? ` el ${new Date(conversation.closedAt).toLocaleDateString("es-BO")}`
                : ""}
              {" · solo lectura"}
              {conversation.closedByAnonymized ? " · Anonimizado" : ""}
            </p>
          ) : null}
        </header>
        <div className="flex flex-wrap items-center gap-2">
          {conversation.topic === "manual_request" || conversation.orderCode ? (
            <Link
              href="/admin/pedidos?delivery=manual_pending"
              className={ADMIN_SECONDARY_CTA_CLASS}
              data-testid="admin-conversacion-entrega"
            >
              Ir a la entrega
            </Link>
          ) : null}
          <Link
            href="/admin/conversaciones"
            className={ADMIN_SECONDARY_CTA_CLASS}
            data-testid="admin-conversacion-volver"
          >
            Volver a la bandeja
          </Link>
        </div>
      </div>

      {conversation.topic === "manual_request" ? (
        deliveryContext ? (
          <DeliveryPanel
            conversationId={conversation.id}
            conversationStatus={conversation.status}
            initialContext={deliveryContext}
          />
        ) : deliveryContextFailed ? (
          <p
            role="alert"
            data-testid="delivery-context-error"
            className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-danger"
          >
            No pudimos cargar el panel de entrega manual. Recarga la página para
            intentar de nuevo.
          </p>
        ) : null
      ) : null}

      <ChatThread
        key={conversation.id}
        conversationId={conversation.id}
        initialMessages={messages}
        viewerRole="admin"
        status={conversation.status}
        note={conversation.note}
        topic={conversation.topic}
        canClose={conversation.canClose}
        closeBlockedReason={conversation.closeBlockedReason}
      />
    </main>
  );
}

function DetailFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true">
      <div className="h-8 w-56 animate-pulse rounded-lg bg-surface" aria-hidden="true" />
      <div className="h-64 animate-pulse rounded-xl bg-surface" aria-hidden="true" />
    </div>
  );
}
