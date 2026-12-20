import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getPool } from "@/lib/db/pool";
import { BusinessError } from "@/lib/errors/problem";
import { getSession } from "@/lib/session/get-session";
import { ADMIN_PAGE_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "@/features/admin/lib/admin-ui";
import {
  getAdminConversation,
  listMessagesForConversation,
} from "@/features/chat/application/messages";
import { ChatThread } from "@/features/chat/components/chat-thread";
import {
  chatStatusLabel,
  chatTopicLabel,
} from "@/features/cuenta/lib/status-labels";
import type {
  ChatAdminRequestDTO,
  ChatMessagesPageDTO,
} from "@/features/chat/domain/types";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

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

  return (
    <main data-testid="admin-conversacion-detalle" className={ADMIN_PAGE_CLASS}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            {chatTopicLabel(conversation.topic)}
            {conversation.orderCode ? ` · ${conversation.orderCode}` : ""}
          </h1>
          <p className="text-sm text-muted">
            {conversation.clientEmail ?? "Invitado"} ·{" "}
            {chatStatusLabel(conversation.status)} · abierta el{" "}
            {new Date(conversation.createdAt).toLocaleDateString("es-BO")}
          </p>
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

      <ChatThread
        key={conversation.id}
        conversationId={conversation.id}
        initialMessages={messages}
        viewerRole="admin"
        status={conversation.status}
        note={conversation.note}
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
