import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getPool } from "@/lib/db/pool";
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
} from "@/features/chat/domain/types";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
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
      className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <header className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
            {chatTopicLabel(conversation.topic)}
          </h1>
          <p className="text-sm text-muted">
            {chatStatusLabel(conversation.status)} · abierta el{" "}
            {new Date(conversation.createdAt).toLocaleDateString("es-BO")}
          </p>
        </header>
        <Link
          href="/cuenta/soporte-garantias"
          className="inline-flex min-h-11 items-center rounded-lg border border-surface px-4 text-sm font-medium text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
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
      />
    </main>
  );
}

function DetailFallback() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 sm:px-6 sm:py-10">
      <div className="h-8 w-56 rounded-md bg-surface" aria-hidden="true" />
      <div className="h-20 w-full rounded-xl bg-surface" aria-hidden="true" />
    </div>
  );
}
