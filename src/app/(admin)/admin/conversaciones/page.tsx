import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { getSession } from "@/lib/session/get-session";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { listAdminRequestsPage } from "@/features/chat/application/list-requests";
import {
  AdminConversationsList,
  type AdminConversationsFilters,
} from "@/features/chat/components/admin-conversations-list";
import { ADMIN_CONVERSATIONS_PAGE_SIZE } from "@/features/chat/domain/page-size";
import type { ChatStatus, ChatTopic } from "@/features/chat/domain/types";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{
    status?: string;
    topic?: string;
    q?: string;
    offset?: string;
  }>;
};

const STATUS_VALUES: readonly ChatStatus[] = ["open", "closed"];
const TOPIC_VALUES: readonly ChatTopic[] = [
  "manual_request",
  "order_issue",
  "general",
];

function parseStatus(raw: string | undefined): ChatStatus | null {
  return STATUS_VALUES.includes(raw as ChatStatus) ? (raw as ChatStatus) : null;
}

function parseTopic(raw: string | undefined): ChatTopic | null {
  return TOPIC_VALUES.includes(raw as ChatTopic) ? (raw as ChatTopic) : null;
}

/**
 * `/admin/conversaciones` (AC-SOP-02/03/04): bandeja real de soporte con
 * filtros exactos, total y paginación offset. Authz en servidor (defensa en
 * profundidad): sin sesión `/login`, rol no-admin `/`.
 */
export default function AdminConversacionesPage({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<ConversationsFallback />}>
      <ConversationsBody searchParams={searchParams} />
    </Suspense>
  );
}

async function ConversationsBody({ searchParams }: PageProps) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const params = await searchParams;
  const parsed = Number.parseInt(params.offset ?? "0", 10);
  const offset = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  const filters: AdminConversationsFilters = {
    status: parseStatus(params.status),
    topic: parseTopic(params.topic),
    q: (params.q ?? "").trim().slice(0, 320),
  };

  let page: Awaited<ReturnType<typeof listAdminRequestsPage>> | null = null;
  let loadErrorCode: string | null = null;
  try {
    page = await listAdminRequestsPage(getPool(), {
      viewer: { kind: "user", userId: session.userId, role: session.role },
      limit: ADMIN_CONVERSATIONS_PAGE_SIZE,
      offset,
      filters,
    });
  } catch (error) {
    loadErrorCode =
      typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : "INTERNAL_ERROR";
  }

  return (
    <main data-testid="admin-conversaciones-page" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Soporte
        </h1>
        <p className="text-sm leading-relaxed text-muted">
          Solicitudes de soporte y entrega manual. Una solicitud cerrada queda en
          solo lectura y no se reabre. La consulta general la puede cerrar el
          cliente o un admin; el problema con un pedido solo lo cierra un admin;
          la entrega manual se cierra automáticamente al completar la entrega.
        </p>
      </header>

      <AdminConversationsList
        requests={page?.items ?? []}
        total={page?.total ?? 0}
        offset={offset}
        filters={filters}
        loadErrorCode={loadErrorCode}
      />
    </main>
  );
}

function ConversationsFallback() {
  return (
    <div className={ADMIN_PAGE_CLASS} aria-busy="true">
      <div className="h-8 w-56 animate-pulse rounded-lg bg-surface" aria-hidden="true" />
      <div className="h-64 animate-pulse rounded-xl bg-surface" aria-hidden="true" />
    </div>
  );
}
