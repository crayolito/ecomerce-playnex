import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { SanitizedHtml } from "@/features/content-pages/components/sanitized-html";
import { loadPreviewContent } from "@/features/content-pages/data/public-preview";
import { sanitizeIp } from "@/features/admin/data/admin-mutation";
import { getPool } from "@/lib/db/pool";
import { newCorrelationId } from "@/lib/errors/correlation";
import { logEvent } from "@/lib/log/app-log";
import { consoleSecuritySink } from "@/lib/log/security-event";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function single(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function denyPreview(action: string, userId: string | null): Promise<never> {
  let ip: string | null = null;
  try {
    ip = sanitizeIp((await headers()).get("x-forwarded-for"));
  } catch {
    ip = null;
  }
  consoleSecuritySink({
    event: userId === null ? "authn_missing" : "authz_denied",
    action,
    userId,
    ip,
    at: new Date().toISOString(),
  });
  notFound();
}

/**
 * `/admin-preview/[id]` (AC-PG-19): banda de preview, artículo sanitizado y
 * fail-closed ante no-admin, id/versión inválidos, inexistente o error de DB.
 */
export default async function AdminPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const session = await getSession().catch(() => null);
  if (!session) return denyPreview("admin.preview", null);
  if (session.role !== "admin") return denyPreview("admin.preview", session.userId);

  const { id } = await params;
  const query = await searchParams;
  const rawVersion = single(query.version);
  let version: number | undefined;
  if (rawVersion !== undefined) {
    if (!/^[1-9]\d*$/.test(rawVersion)) notFound();
    version = Number(rawVersion);
    if (!Number.isSafeInteger(version)) notFound();
  }

  let content;
  try {
    content = await loadPreviewContent(
      getPool(),
      version === undefined ? { id } : { id, version },
    );
  } catch {
    logEvent("error", "content.preview.render_error", {
      correlationId: newCorrelationId(),
      id,
      version: version ?? null,
    });
    notFound();
  }
  if (!content) notFound();

  return (
    <main className="min-h-screen bg-bg text-text">
      <div
        role="status"
        className="border-b border-warning/40 bg-warning/10 px-4 py-2 text-center text-sm font-medium text-warning"
      >
        Vista previa — no publicada
      </div>
      <article className="cms-content mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <h1>{content.title}</h1>
        <SanitizedHtml html={content.html} />
      </article>
    </main>
  );
}
