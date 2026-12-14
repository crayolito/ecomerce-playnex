import "server-only";
import { NextResponse } from "next/server";
import { getSession } from "../../../lib/session/get-session";
import type { SessionDTO } from "../../../lib/session/types";
import { consoleSecuritySink, type SecurityEventSink } from "../../../lib/log/security-event";

export type PreviewRouteDeps = {
  getSession?: () => Promise<SessionDTO | null>;
  securitySink?: SecurityEventSink;
};

const PREVIEW_MAX_VERSION = 1_000_000;

function previewHeaders(): Record<string, string> {
  return {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
  };
}

function parseVersion(raw: string | null): number | null | "invalid" {
  if (raw === null) return null;
  if (!/^[1-9]\d{0,6}$/.test(raw)) return "invalid";
  const version = Number(raw);
  if (version > PREVIEW_MAX_VERSION) return "invalid";
  return version;
}

/**
 * Route Handler de `/admin/home/preview`: devuelve 401/403 exactos antes de
 * reescribir a la página interna de preview (`/admin-preview/home`). El
 * layout de `(admin)` redirige y por eso no puede proveer este contrato.
 */
export async function respondHomePreview(
  request: Request,
  deps: PreviewRouteDeps = {},
): Promise<Response> {
  const loadSession = deps.getSession ?? (() => getSession({ touch: false }));
  const sink = deps.securitySink ?? consoleSecuritySink;
  const session = await loadSession();
  const action = "admin.home.preview";
  if (!session) {
    sink({
      event: "authn_missing",
      action,
      userId: null,
      ip: null,
      at: new Date().toISOString(),
    });
    return new NextResponse("No autenticado", {
      status: 401,
      headers: { ...previewHeaders(), "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  if (session.role !== "admin") {
    sink({
      event: "authz_denied",
      action,
      userId: session.userId,
      ip: null,
      at: new Date().toISOString(),
    });
    return new NextResponse("Prohibido", {
      status: 403,
      headers: { ...previewHeaders(), "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const incoming = new URL(request.url);
  const parsed = parseVersion(incoming.searchParams.get("version"));
  if (parsed === "invalid") {
    return new NextResponse("Versión inválida", {
      status: 404,
      headers: { ...previewHeaders(), "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const target = new URL("/admin-preview/home", incoming.origin);
  if (incoming.searchParams.has("version")) {
    target.searchParams.set("version", String(parsed));
  }
  const response = NextResponse.rewrite(target);
  for (const [key, value] of Object.entries(previewHeaders())) {
    response.headers.set(key, value);
  }
  return response;
}
