import { redirect } from "next/navigation";
import {
  listEmailTemplates,
  readEmailTemplate,
} from "@/features/admin/application/email-templates";
import {
  AdminEmailTemplatesView,
  type EmailTemplateDetail,
} from "@/features/admin/components/admin-email-templates-view";
import { ConfigAlert } from "@/features/admin/components/admin-config-cards";
import { adminDeps } from "@/features/admin/data/admin-runtime";
import { ADMIN_PAGE_CLASS } from "@/features/admin/lib/admin-ui";
import { getAppUrl } from "@/lib/email/app-url";
import { EMAIL_EVENT_IDS } from "@/lib/email/types";
import type { ActionErrorShape } from "@/lib/errors/action-error";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { getSession } from "@/lib/session/get-session";

export const dynamic = "force-dynamic";

function TemplatesLoadError({ error }: { error: ActionErrorShape["error"] }) {
  return (
    <main data-testid="admin-plantillas-email" className={ADMIN_PAGE_CLASS}>
      <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
        Plantillas de correo
      </h1>
      <ConfigAlert tone="error">
        No se pudieron cargar las plantillas ({error.code}: {defaultTitleForCode(error.code)} · ref.{" "}
        {error.correlationId}).
      </ConfigAlert>
    </main>
  );
}

/**
 * `/admin/plantillas-email` (U-24). Authz en servidor (defensa en profundidad
 * sobre el layout) y errores inline sin internals. El cliente recibe el efectivo
 * de cada evento + historial + el booleano de SMTP; nunca valores de config.
 */
export default async function AdminEmailTemplatesPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");

  const deps = adminDeps();
  const list = await listEmailTemplates(deps);
  if (!list.ok) return <TemplatesLoadError error={list.error} />;

  const results = await Promise.all(
    EMAIL_EVENT_IDS.map((eventId) => readEmailTemplate(deps, eventId)),
  );
  const details: EmailTemplateDetail[] = [];
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    if (!result.ok) return <TemplatesLoadError error={result.error} />;
    details.push({
      eventId: EMAIL_EVENT_IDS[index],
      subject: result.data.subject,
      bodyText: result.data.bodyText,
      source: result.data.source,
      version: result.data.version,
      history: result.data.history,
    });
  }

  return (
    <AdminEmailTemplatesView
      templates={list.data.templates}
      details={details}
      smtpConfigured={list.data.smtpConfigured}
      appUrl={getAppUrl()}
    />
  );
}
