import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getPool } from "@/lib/db/pool";
import { buttonClassName } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { BusinessError } from "@/lib/errors/problem";
import {
  getConversationForThread,
  listMessagesForConversation,
} from "@/features/chat/application/messages";
import { ChatThread } from "@/features/chat/components/chat-thread";
import { getCuentaSession } from "@/features/cuenta/lib/current-session";
import {
  chatStatusLabel,
  chatTopicLabel,
} from "@/features/cuenta/lib/status-labels";
import type {
  ChatMessagesPageDTO,
  ChatRequestDTO,
  ChatTopic,
} from "@/features/chat/domain/types";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

const TOPIC_TONE: Record<ChatTopic, "action" | "warning" | "success"> = {
  general: "action",
  order_issue: "warning",
  manual_request: "success",
};

export default function CuentaSoporteDetallePage({ params }: PageProps) {
  return (
    <Suspense fallback={<DetailFallback />}>
      <DetailBody params={params} />
    </Suspense>
  );
}

async function DetailBody({ params }: PageProps) {
  const session = await getCuentaSession();
  if (!session) redirect("/login?next=/cuenta/soporte-garantias");

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const viewer = {
    kind: "user" as const,
    userId: session.userId,
    role: session.role,
  };

  let conversation: ChatRequestDTO | null = null;
  let messages: ChatMessagesPageDTO | null = null;
  try {
    conversation = await getConversationForThread(getPool(), {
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
    <main
      data-testid="cuenta-soporte-detalle"
      className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:gap-6 sm:px-6 sm:py-10"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <header className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={TOPIC_TONE[conversation.topic]}>
              {chatTopicLabel(conversation.topic)}
            </Badge>
            <Badge tone={conversation.status === "open" ? "success" : "neutral"}>
              {chatStatusLabel(conversation.status)}
            </Badge>
          </div>
          <h1 className="text-h2 font-bold tracking-tight text-text">
            {chatTopicLabel(conversation.topic)}
          </h1>
          <p className="text-sm text-muted">
            {chatStatusLabel(conversation.status)} · abierta el{" "}
            {new Date(conversation.createdAt).toLocaleDateString("es-BO")}
          </p>
        </header>
        <Link
          href="/cuenta/soporte-garantias"
          className={buttonClassName("outline", "md")}
          data-testid="cuenta-soporte-volver"
        >
          Volver a soporte
        </Link>
      </div>

      <ChatThread
        key={conversation.id}
        conversationId={conversation.id}
        initialMessages={messages}
        viewerRole="customer"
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
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 sm:px-6 sm:py-10">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-24 w-full rounded-lg" />
    </div>
  );
}
