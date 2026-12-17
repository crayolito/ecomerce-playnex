"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useId, useMemo, useState, useTransition } from "react";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { allowlistFor } from "@/lib/email/events";
import { sampleVariablesFor } from "@/lib/email/samples";
import type {
  EmailTemplateSummary,
  EmailTemplateVersionRecord,
} from "@/lib/email/template-store";
import { EMAIL_EVENT_IDS, type EmailEventId } from "@/lib/email/types";
import {
  publishTemplateAction,
  readVersionAction,
  resetTemplateAction,
  restoreTemplateVersionAction,
  sendTestEmailAction,
} from "../actions/email-templates";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
  ADMIN_LINK_CLASS,
} from "../lib/admin-ui";
import {
  buildTemplatePreview,
  templateErrorMessage,
} from "../lib/email-template-preview";
import { ConfigAlert, ConfigCard, ConfigField } from "./admin-config-cards";

/** Lo que la página entrega por evento: efectivo (custom o default) + historial. */
export type EmailTemplateDetail = {
  eventId: EmailEventId;
  subject: string;
  bodyText: string;
  source: "custom" | "default";
  version: number;
  history: readonly EmailTemplateVersionRecord[];
};

export type AdminEmailTemplatesViewProps = {
  templates: readonly EmailTemplateSummary[];
  details: readonly EmailTemplateDetail[];
  /** Único dato de SMTP que cruza al cliente (AC-EM-14): nunca host/usuario/password. */
  smtpConfigured: boolean;
  /** Base absoluta calculada en el servidor para el render de muestra. */
  appUrl: string;
};

const EVENT_LABELS: Record<EmailEventId, string> = {
  "cuenta.email_verify": "Verificación de email",
  "cuenta.password_reset": "Recuperación de contraseña",
  "cuenta.google_only": "Cuenta creada con Google",
  "cuenta.account_exists": "Cuenta existente",
  "pagos.refund_state": "Estado de reembolso",
  "pedido.manual_pendiente": "Pedido con entrega manual",
  "pedido.automatico_listo": "Pedido listo (entrega automática)",
  "seguridad.payment_config_changed": "Aviso de seguridad de pagos",
};

/**
 * Eventos que se muestran en la UI admin (pedido del dev, S4): solo los 4
 * comerciales/operativos. El registro completo sigue existiendo para los envíos
 * reales; esta lista solo recorta la pantalla.
 */
const VISIBLE_EVENT_IDS = [
  "cuenta.password_reset",
  "pagos.refund_state",
  "pedido.manual_pendiente",
  "pedido.automatico_listo",
] as const satisfies readonly EmailEventId[];

const VISIBLE_EVENT_SET: ReadonlySet<EmailEventId> = new Set(VISIBLE_EVENT_IDS);

const CHANGE_KIND_LABELS: Record<EmailTemplateVersionRecord["changeKind"], string> = {
  publish: "Publicación",
  reset: "Restablecimiento",
};

const SUBJECT_MAX = 200;
const BODY_MAX = 20_000;

const VARIABLE_COPY_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-surface bg-bg px-3 text-xs font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

function formatTimestamp(value: Date | null): string {
  if (!value) return "Sin cambios";
  return new Intl.DateTimeFormat("es-BO", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(value);
}

/** Código + texto de catálogo + correlación; `RATE_LIMITED` agrega la espera. */
function actionErrorLine(error: {
  code: string;
  correlationId: string;
  retryAfterSec?: number;
}): string {
  const line = `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
  return error.retryAfterSec === undefined
    ? line
    : `${line}. Reintentá en ${error.retryAfterSec} s.`;
}

function sourceLabel(source: "custom" | "default"): string {
  return source === "custom" ? "Personalizada" : "Predeterminada";
}

/**
 * Pantalla `/admin/plantillas-email` (AC-EM-04/12 y U-24). El cliente no decide
 * rol, evento ni versión: publica con la versión que recibió y el servidor
 * valida. La preview usa el MISMO renderer isomorfo en un iframe `sandbox=""`
 * (sin `allow-scripts`), así el HTML nunca se inyecta ni ejecuta.
 */
export function AdminEmailTemplatesView({
  templates,
  details,
  smtpConfigured,
  appUrl,
}: AdminEmailTemplatesViewProps) {
  const visibleDetails = useMemo(
    () => details.filter((detail) => VISIBLE_EVENT_SET.has(detail.eventId)),
    [details],
  );
  const [selectedId, setSelectedId] = useState<EmailEventId>(
    () => VISIBLE_EVENT_IDS[0] ?? EMAIL_EVENT_IDS[0],
  );
  const summaries = useMemo(
    () => new Map(templates.map((template) => [template.eventId, template])),
    [templates],
  );
  const selected =
    visibleDetails.find((detail) => detail.eventId === selectedId) ?? visibleDetails[0] ?? null;

  return (
    <main data-testid="admin-plantillas-email" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Plantillas de correo
        </h1>
        <p className="text-sm leading-relaxed text-muted">
          Asunto y cuerpo de los correos transaccionales. Cada publicación crea una versión; el
          envío real usa la plantilla activa del evento.
        </p>
      </header>

      <ConfigCard
        title="Estado del SMTP"
        description="El envío de prueba usa el mismo transporte que los correos reales."
      >
        <p className="text-sm font-medium text-text">
          {smtpConfigured ? "Configurado" : "No configurado"}
        </p>
        {smtpConfigured ? null : (
          <ConfigAlert tone="warning">
            Sin SMTP configurado no se pueden enviar pruebas ni correos reales. Revisá las variables
            de entorno del servidor.
          </ConfigAlert>
        )}
        <p className="text-sm leading-relaxed text-muted">
          Variables de entorno y entregabilidad:{" "}
          <Link href="/admin/configuracion" className={ADMIN_LINK_CLASS}>
            Configuración
          </Link>
        </p>
      </ConfigCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(240px,1fr)_2fr]">
        <ConfigCard title="Eventos" description="Correos transaccionales disponibles.">
          <ul className="flex flex-col gap-1" aria-label="Eventos de correo">
            {VISIBLE_EVENT_IDS.map((eventId) => {
              const summary = summaries.get(eventId);
              const active = selected?.eventId === eventId;
              return (
                <li key={eventId}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedId(eventId)}
                    className={[
                      "flex w-full flex-col gap-0.5 rounded-lg px-3 py-2 text-left text-sm transition-[filter,background-color,color] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                      active
                        ? "bg-action/15 text-text"
                        : "text-muted hover:bg-bg/60 hover:text-text active:brightness-90",
                    ].join(" ")}
                  >
                    <span className="font-medium">{EVENT_LABELS[eventId]}</span>
                    <span className="text-xs text-muted">
                      {summary
                        ? `${sourceLabel(summary.source)} · v${summary.version} · ${formatTimestamp(summary.updatedAt)}`
                        : "Sin datos"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </ConfigCard>

        {selected ? (
          <TemplateEditor
            key={`${selected.eventId}:${selected.version}:${selected.source}`}
            detail={selected}
            appUrl={appUrl}
            smtpConfigured={smtpConfigured}
          />
        ) : (
          <ConfigCard title="Sin plantillas" description="No se pudieron cargar los eventos.">
            <ConfigAlert tone="error">
              No hay eventos disponibles para editar. Recargá la página.
            </ConfigAlert>
          </ConfigCard>
        )}
      </div>
    </main>
  );
}

function TemplateEditor({
  detail,
  appUrl,
  smtpConfigured,
}: {
  detail: EmailTemplateDetail;
  appUrl: string;
  smtpConfigured: boolean;
}) {
  const router = useRouter();
  const baseId = useId();
  const [subject, setSubject] = useState(detail.subject);
  const [bodyText, setBodyText] = useState(detail.bodyText);
  const [actionError, setActionError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ tone: "success" | "error"; message: string } | null>(
    null,
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<number | null>(null);
  const [versionView, setVersionView] = useState<EmailTemplateVersionRecord | null>(null);
  const [pending, startTransition] = useTransition();
  const [testPending, startTest] = useTransition();
  const [versionPending, startVersion] = useTransition();

  const preview = useMemo(
    () =>
      buildTemplatePreview({
        eventId: detail.eventId,
        subject,
        bodyText,
        appUrl,
        year: new Date().getFullYear(),
      }),
    [detail.eventId, subject, bodyText, appUrl],
  );

  const subjectError =
    preview.ok || preview.code !== "SUBJECT_INVALID" ? null : templateErrorMessage(preview);
  const bodyError =
    preview.ok || preview.code === "SUBJECT_INVALID" ? null : templateErrorMessage(preview);
  const dirty = subject !== detail.subject || bodyText !== detail.bodyText;

  const subjectId = `${baseId}-subject`;
  const subjectHelpId = `${subjectId}-help`;
  const subjectErrorId = `${subjectId}-error`;
  const bodyId = `${baseId}-body`;
  const bodyHelpId = `${bodyId}-help`;
  const bodyErrorId = `${bodyId}-error`;

  const reload = useCallback(() => {
    router.refresh();
  }, [router]);

  const handlePublish = () => {
    if (!preview.ok) {
      setActionError("Corregí los errores del editor antes de publicar.");
      return;
    }
    setActionError(null);
    startTransition(async () => {
      const result = await publishTemplateAction({
        eventId: detail.eventId,
        subject,
        bodyText,
        expectedVersion: detail.version,
      });
      if (!result.ok) {
        setActionError(actionErrorLine(result.error));
        if (result.error.code === "TEMPLATE_CONFLICT") reload();
        return;
      }
      toast.success(`Plantilla publicada (v${result.data.version}).`);
      reload();
    });
  };

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    setActionError(null);
    startTransition(async () => {
      const result = await resetTemplateAction({
        eventId: detail.eventId,
        expectedVersion: detail.version,
      });
      if (!result.ok) {
        setActionError(actionErrorLine(result.error));
        if (result.error.code === "TEMPLATE_CONFLICT") reload();
        return;
      }
      toast.success("Plantilla restablecida al texto predeterminado.");
      reload();
    });
  };

  /**
   * Restaurar = publicar el snapshot como versión nueva: el primer click pide
   * confirmación inline (misma pauta que “Restablecer”, sin `window.confirm`) y
   * el segundo ejecuta. La versión del historial la lee el servidor, no el body.
   */
  const handleRestore = (version: number) => {
    if (restoreTarget !== version) {
      setRestoreTarget(version);
      return;
    }
    setRestoreTarget(null);
    setActionError(null);
    startTransition(async () => {
      const result = await restoreTemplateVersionAction({
        eventId: detail.eventId,
        version,
        expectedVersion: detail.version,
      });
      if (!result.ok) {
        setActionError(actionErrorLine(result.error));
        if (result.error.code === "TEMPLATE_CONFLICT") reload();
        return;
      }
      toast.success(`Versión ${version} restaurada como v${result.data.version}.`);
      // El padre re-monta el editor con `key` por versión: queda el contenido restaurado.
      reload();
    });
  };

  const handleTest = () => {
    setTestResult(null);
    startTest(async () => {
      const result = await sendTestEmailAction({
        eventId: detail.eventId,
        subject,
        bodyText,
      });
      if (!result.ok) {
        setTestResult({
          tone: "error",
          message: `No se pudo enviar la prueba. ${actionErrorLine(result.error)}`,
        });
        return;
      }
      setTestResult({
        tone: "success",
        message: `Correo de prueba enviado a tu dirección de administrador (${EVENT_LABELS[detail.eventId]}).`,
      });
    });
  };

  const handleReadVersion = (version: number) => {
    setVersionView(null);
    startVersion(async () => {
      const result = await readVersionAction({ eventId: detail.eventId, version });
      if (!result.ok) {
        setActionError(actionErrorLine(result.error));
        return;
      }
      setVersionView(result.data);
    });
  };

  const copyVariable = (name: string) => {
    try {
      void navigator.clipboard
        .writeText(`{{${name}}}`)
        .then(() => toast.success(`Variable {{${name}}} copiada`))
        .catch(() => toast.error("No se pudo copiar la variable"));
    } catch {
      toast.error("No se pudo copiar la variable");
    }
  };

  const variables = allowlistFor(detail.eventId);
  const samples = sampleVariablesFor(detail.eventId);

  return (
    <div className="flex flex-col gap-6">
      <ConfigCard
        title={EVENT_LABELS[detail.eventId]}
        description={`${sourceLabel(detail.source)} · versión ${detail.version}. El cuerpo admite variables {{nombre}} de la lista.`}
      >
        <form
          className="space-y-4"
          aria-busy={pending}
          onSubmit={(event) => {
            event.preventDefault();
            handlePublish();
          }}
        >
          <ConfigField
            id={subjectId}
            label="Asunto"
            help={`Hasta ${SUBJECT_MAX} caracteres, sin saltos de línea.`}
            helpId={subjectHelpId}
          >
            <input
              id={subjectId}
              type="text"
              value={subject}
              maxLength={SUBJECT_MAX}
              aria-invalid={subjectError !== null}
              aria-describedby={subjectError ? `${subjectHelpId} ${subjectErrorId}` : subjectHelpId}
              onChange={(event) => setSubject(event.target.value)}
              className={ADMIN_INPUT_CLASS}
            />
          </ConfigField>
          {subjectError ? (
            <p id={subjectErrorId} role="alert" className="text-sm text-danger">
              {subjectError}
            </p>
          ) : null}

          <ConfigField
            id={bodyId}
            label="Cuerpo (texto plano)"
            help="Una línea en blanco separa párrafos; el HTML se genera con escape."
            helpId={bodyHelpId}
          >
            <textarea
              id={bodyId}
              value={bodyText}
              rows={12}
              aria-invalid={bodyError !== null}
              aria-describedby={bodyError ? `${bodyHelpId} ${bodyErrorId}` : bodyHelpId}
              onChange={(event) => setBodyText(event.target.value)}
              className={`${ADMIN_INPUT_CLASS} min-h-40 resize-y`}
            />
          </ConfigField>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted tabular-nums">
              {bodyText.length} / {BODY_MAX} caracteres
            </p>
            {bodyError ? (
              <p id={bodyErrorId} role="alert" className="text-sm text-danger">
                {bodyError}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className={`${ADMIN_CTA_CLASS} disabled:cursor-not-allowed disabled:opacity-60`}
              disabled={pending || !preview.ok || !dirty}
            >
              {pending ? "Publicando…" : "Publicar"}
            </button>
            <button
              type="button"
              className={`${ADMIN_SECONDARY_CTA_CLASS} disabled:cursor-not-allowed disabled:opacity-60`}
              disabled={pending || detail.source === "default"}
              onClick={handleReset}
            >
              Restablecer
            </button>
            {!dirty ? <p className="text-xs text-muted">Sin cambios para publicar.</p> : null}
          </div>

          {confirmReset ? (
            <ConfigAlert tone="warning">
              <span className="block">
                ¿Restablecer «{EVENT_LABELS[detail.eventId]}» al texto predeterminado? Se crea una
                versión nueva y se pierde la plantilla personalizada vigente.
              </span>
              <span className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={ADMIN_CTA_CLASS}
                  disabled={pending}
                  onClick={handleReset}
                >
                  Sí, restablecer
                </button>
                <button
                  type="button"
                  className={ADMIN_SECONDARY_CTA_CLASS}
                  disabled={pending}
                  onClick={() => setConfirmReset(false)}
                >
                  Cancelar
                </button>
              </span>
            </ConfigAlert>
          ) : null}

          {actionError ? <ConfigAlert tone="error">{actionError}</ConfigAlert> : null}
        </form>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-text">Variables permitidas</h3>
          <ul className="flex flex-col gap-2">
            {variables.map((variable) => (
              <li
                key={variable.name}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-bg/60 px-3 py-2"
              >
                <span className="min-w-0 text-sm text-text">
                  <code className="font-mono">{`{{${variable.name}}}`}</code>
                  <span className="block truncate text-xs text-muted">{samples[variable.name]}</span>
                </span>
                <button
                  type="button"
                  className={VARIABLE_COPY_CLASS}
                  onClick={() => copyVariable(variable.name)}
                  aria-label={`Copiar la variable {{${variable.name}}}`}
                >
                  Copiar
                </button>
              </li>
            ))}
          </ul>
        </div>
      </ConfigCard>

      <ConfigCard
        title="Vista previa"
        description="Render con datos de muestra. No ejecuta scripts ni pide nada al servidor."
      >
        {preview.ok ? (
          <div className="space-y-3">
            <iframe
              title="Vista previa"
              sandbox=""
              srcDoc={preview.html}
              className="h-[28rem] w-full rounded-lg border border-surface bg-white"
            />
            <details className="space-y-2">
              <summary className="cursor-pointer text-sm font-medium text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action">
                Ver versión de texto plano
              </summary>
              <pre className="whitespace-pre-wrap rounded-lg bg-bg/60 p-3 text-xs text-text">
                {preview.text}
              </pre>
            </details>
          </div>
        ) : (
          <div
            aria-busy="false"
            className="rounded-lg border border-surface bg-bg/60 px-3 py-6 text-center text-sm text-muted"
          >
            Corregí el error del editor para ver la vista previa.
          </div>
        )}
      </ConfigCard>

      <ConfigCard
        title="Probar envío"
        description="Se envía a la dirección del administrador que lo pide, con el texto del editor."
      >
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={`${ADMIN_CTA_CLASS} disabled:cursor-not-allowed disabled:opacity-60`}
            disabled={testPending || !preview.ok || !smtpConfigured}
            onClick={handleTest}
          >
            {testPending ? "Enviando…" : "Probar envío"}
          </button>
          <p className="text-xs text-muted">
            {smtpConfigured
              ? "Máximo 5 pruebas por hora."
              : "Deshabilitado: no hay SMTP configurado."}
          </p>
        </div>
        {smtpConfigured ? null : (
          <ConfigAlert tone="warning">
            Sin SMTP configurado el servidor responde SMTP_NOT_CONFIGURED y no llama al transporte.
          </ConfigAlert>
        )}
        <div aria-live="polite" className="min-h-6 text-sm">
          {testPending ? (
            <p className="text-muted">Enviando correo de prueba…</p>
          ) : testResult ? (
            <p className={testResult.tone === "success" ? "text-text" : "text-danger"}>
              {testResult.message}
            </p>
          ) : null}
        </div>
      </ConfigCard>

      <ConfigCard
        title="Historial"
        description="Últimas 20 versiones. Cada una guarda el texto exacto que se publicó; podés restaurar una como publicación nueva."
      >
        {detail.history.length === 0 ? (
          <p className="text-sm text-muted">Sin versiones publicadas todavía.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {detail.history.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-bg/60 px-3 py-2 text-sm"
              >
                <span className="text-text">
                  v{entry.version} · {CHANGE_KIND_LABELS[entry.changeKind]} ·{" "}
                  <span className="text-muted">{formatTimestamp(entry.createdAt)}</span>
                  {entry.restoredFromVersion === null ? null : (
                    <span className="text-muted"> · desde v{entry.restoredFromVersion}</span>
                  )}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className={VARIABLE_COPY_CLASS}
                    disabled={versionPending}
                    onClick={() => handleReadVersion(entry.version)}
                  >
                    Ver versión
                  </button>
                  <button
                    type="button"
                    className={`${ADMIN_SECONDARY_CTA_CLASS} disabled:cursor-not-allowed disabled:opacity-60`}
                    disabled={pending || versionPending}
                    aria-label={`Restaurar la versión ${entry.version}`}
                    onClick={() => handleRestore(entry.version)}
                  >
                    Restaurar esta versión
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}

        {restoreTarget === null ? null : (
          <ConfigAlert tone="warning">
            <span className="block">
              ¿Restaurar la versión {restoreTarget} de «{EVENT_LABELS[detail.eventId]}»? Se
              publica como una versión nueva (v{detail.version + 1}); el historial se conserva.
            </span>
            <span className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className={ADMIN_CTA_CLASS}
                disabled={pending}
                onClick={() => handleRestore(restoreTarget)}
              >
                Sí, restaurar
              </button>
              <button
                type="button"
                className={ADMIN_SECONDARY_CTA_CLASS}
                disabled={pending}
                onClick={() => setRestoreTarget(null)}
              >
                Cancelar
              </button>
            </span>
          </ConfigAlert>
        )}

        {versionView ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-text">
                Versión {versionView.version} (solo lectura)
              </h3>
              <button
                type="button"
                className={ADMIN_SECONDARY_CTA_CLASS}
                onClick={() => setVersionView(null)}
              >
                Cerrar
              </button>
            </div>
            <p className="text-sm text-text">{versionView.subject}</p>
            <pre className="whitespace-pre-wrap rounded-lg bg-bg/60 p-3 text-xs text-text">
              {versionView.bodyText}
            </pre>
          </div>
        ) : null}
      </ConfigCard>
    </div>
  );
}
