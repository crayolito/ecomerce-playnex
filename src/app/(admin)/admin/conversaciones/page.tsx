import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db/pool";
import { getSession } from "@/lib/session/get-session";
import { listAdminRequests } from "@/features/chat/application/list-requests";
import {
  ADMIN_CONVERSATIONS_PAGE_SIZE,
  AdminConversationsList,
} from "@/features/chat/components/admin-conversations-list";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{ offset?: string }>;
};

/**
 * `/admin/conversaciones` (AC-C17/AC-C18): bandeja real de Solicitudes de
 * Entrega-Chat. Authz en servidor (defensa en profundidad): sin sesión `/login`,
 * rol no-admin `/`. El cierre es terminal: las cerradas se muestran en solo
 * lectura y no hay acción de reapertura.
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

  const requests = await listAdminRequests(getPool(), {
    viewer: { kind: "user", userId: session.userId, role: session.role },
    limit: ADMIN_CONVERSATIONS_PAGE_SIZE,
    offset,
  });

  return (
    <main
      data-testid="admin-conversaciones-page"
      className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10"
    >
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Conversaciones
        </h1>
        <p className="text-sm text-muted">
          Solicitudes de soporte y entrega manual. Una solicitud cerrada queda en
          solo lectura y no se reabre.
        </p>
      </header>

      <AdminConversationsList requests={requests} offset={offset} />
    </main>
  );
}

function ConversationsFallback() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-6 sm:px-6 sm:py-10">
      <div className="h-8 w-56 rounded-md bg-surface" aria-hidden="true" />
      <div className="h-20 w-full rounded-xl bg-surface" aria-hidden="true" />
      <div className="h-20 w-full rounded-xl bg-surface" aria-hidden="true" />
    </div>
  );
}
