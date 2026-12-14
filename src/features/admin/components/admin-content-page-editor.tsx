"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertModal } from "@/components/alert-modal";
import { PAGE_HTML_MAX_BYTES } from "../../../lib/html/constants";
import { defaultTitleForCode } from "../../../lib/errors/codes";
import type { ActionErrorShape } from "../../../lib/errors/action-error";
import {
  publishContentPageAction,
  readContentPageAction,
  readContentPageHistoryAction,
  restoreContentPageVersionAction,
  saveContentPageDraftAction,
  unpublishContentPageAction,
} from "../actions/content-pages";
import type {
  ContentPageEditorDTO,
  ContentPageHistoryDTO,
} from "../lib/content-page-types";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_LINK_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { AdminContentPageHistory } from "./admin-content-page-history";
import { AdminContentPagePreview } from "./admin-content-page-preview";
import { ConfigAlert } from "./admin-config-cards";
import { HtmlEditor } from "./html-editor";

type EditorError = ActionErrorShape["error"];

function formatErrorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

function FieldErrors({ fields }: { fields: Record<string, string[]> }) {
  return (
    <ul className="mt-1 list-inside list-disc text-xs">
      {Object.entries(fields).map(([field, codes]) => (
        <li key={field}>{field === "_" ? "formulario" : field}: {codes.join(", ")}</li>
      ))}
    </ul>
  );
}

type AdminContentPageEditorProps = {
  initialPage: ContentPageEditorDTO;
  initialHistory: ContentPageHistoryDTO;
};

/** Editor `/admin/paginas/[id]` (AC-PG-01/10/19/24): guardado con versión, preview, historial. */
export function AdminContentPageEditor({ initialPage, initialHistory }: AdminContentPageEditorProps) {
  const [page, setPage] = useState(initialPage);
  const [title, setTitle] = useState(initialPage.title);
  const [slug, setSlug] = useState(initialPage.slug);
  const [html, setHtml] = useState(initialPage.html);
  const [history, setHistory] = useState(initialHistory);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [showHistory, setShowHistory] = useState(true);
  const [restoredFromVersion, setRestoredFromVersion] = useState<number | null>(null);
  const [error, setError] = useState<EditorError | null>(null);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState(0);
  const [unpublishOpen, setUnpublishOpen] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<number | null>(null);

  const dirty = title !== page.title || slug !== page.slug || html !== page.html;
  const busy = pending !== null;

  const applyError = (err: EditorError) => {
    setError(err);
    setConflict(err.code === "PAGE_CONFLICT");
    setNotice(null);
  };

  const refreshPage = async (historyPage = 1): Promise<boolean> => {
    const [pageResult, historyResult] = await Promise.all([
      readContentPageAction({ id: page.id }),
      readContentPageHistoryAction({ id: page.id, page: historyPage }),
    ]);
    if (!pageResult.ok) {
      applyError(pageResult.error);
      return false;
    }
    setPage(pageResult.data);
    setTitle(pageResult.data.title);
    setSlug(pageResult.data.slug);
    setHtml(pageResult.data.html);
    if (historyResult.ok) setHistory(historyResult.data);
    else applyError(historyResult.error);
    return true;
  };

  const saveDraftInternal = async (): Promise<ContentPageEditorDTO | null> => {
    if (!dirty) return page;
    setError(null);
    setNotice(null);
    const result = await saveContentPageDraftAction({
      id: page.id,
      title,
      ...(page.slugLocked ? {} : { slug }),
      html,
      expectedVersion: page.version,
    });
    if (!result.ok) {
      applyError(result.error);
      return null;
    }
    setPage(result.data);
    setTitle(result.data.title);
    setSlug(result.data.slug);
    setHtml(result.data.html);
    setRestoredFromVersion(null);
    setConflict(false);
    return result.data;
  };

  const handleSave = async () => {
    setPending("save");
    try {
      const saved = await saveDraftInternal();
      if (saved) setNotice("Borrador guardado");
    } finally {
      setPending(null);
    }
  };

  const handlePreview = async () => {
    setPending("preview");
    try {
      const current = dirty ? await saveDraftInternal() : page;
      if (!current) return;
      setPreviewSrc(`/admin-preview/${current.id}`);
      setPreviewKey((key) => key + 1);
    } finally {
      setPending(null);
    }
  };

  const handlePublish = async () => {
    setPending("publish");
    try {
      let current = page;
      let meta = restoredFromVersion;
      if (dirty) {
        const saved = await saveDraftInternal();
        if (!saved) return;
        current = saved;
        meta = null;
      }
      const result = await publishContentPageAction({
        id: current.id,
        expectedVersion: current.version,
        ...(meta !== null ? { restoredFromVersion: meta } : {}),
      });
      if (!result.ok) {
        applyError(result.error);
        return;
      }
      const noop = result.data.noop;
      setRestoredFromVersion(null);
      const ok = await refreshPage(1);
      if (ok) setNotice(noop ? "Sin cambios para publicar" : "Página publicada");
    } finally {
      setPending(null);
    }
  };

  const executeUnpublish = async () => {
    setUnpublishOpen(false);
    setPending("unpublish");
    try {
      let current = page;
      if (dirty) {
        const saved = await saveDraftInternal();
        if (!saved) return;
        current = saved;
      }
      const result = await unpublishContentPageAction({
        id: current.id,
        expectedVersion: current.version,
      });
      if (!result.ok) {
        applyError(result.error);
        return;
      }
      setRestoredFromVersion(null);
      const ok = await refreshPage(1);
      if (ok) setNotice("Página despublicada");
    } finally {
      setPending(null);
    }
  };

  const executeRestore = async () => {
    if (restoreTarget === null) return;
    const target = restoreTarget;
    setRestoreTarget(null);
    setPending("restore");
    try {
      const result = await restoreContentPageVersionAction({
        id: page.id,
        version: target,
        expectedVersion: page.version,
      });
      if (!result.ok) {
        applyError(result.error);
        return;
      }
      const ok = await refreshPage(1);
      setRestoredFromVersion(result.data.restoredFromVersion);
      if (ok) setNotice(`Versión ${target} restaurada en el borrador`);
    } finally {
      setPending(null);
    }
  };

  const reloadFromServer = async () => {
    setPending("reload");
    setConflict(false);
    setError(null);
    try {
      const ok = await refreshPage(1);
      if (ok) {
        setRestoredFromVersion(null);
        setNotice("Datos recargados desde el servidor");
      }
    } finally {
      setPending(null);
    }
  };

  const loadHistoryPage = async (nextPage: number) => {
    setHistoryLoading(true);
    try {
      const result = await readContentPageHistoryAction({ id: page.id, page: nextPage });
      if (!result.ok) {
        applyError(result.error);
        return;
      }
      setHistory(result.data);
    } finally {
      setHistoryLoading(false);
    }
  };

  const viewSnapshot = (version: number) => {
    // Ver snapshot no guarda el borrador ni pisa cambios locales.
    setPreviewSrc(`/admin-preview/${page.id}?version=${version}`);
    setPreviewKey((key) => key + 1);
  };

  return (
    <main data-testid="admin-page-editor" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link href="/admin/paginas" className={ADMIN_LINK_CLASS}>
            ← Volver a páginas
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Editar página
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted tabular-nums">
            <span className="inline-flex rounded-full bg-surface px-2 py-1 text-xs font-medium text-text">
              {page.statusLabel}
            </span>
            <span>v{page.version}</span>
            {restoredFromVersion !== null ? (
              <span>restaurada de v{restoredFromVersion} (pendiente de publicar)</span>
            ) : null}
          </p>
        </div>
      </header>

      {conflict ? (
        <ConfigAlert tone="error">
          <p className="font-medium">La página cambió en otra sesión</p>
          {error ? <p>{formatErrorLine(error)}</p> : null}
          {error?.fields ? <FieldErrors fields={error.fields} /> : null}
          <button type="button" className={`${ADMIN_SECONDARY_CTA_CLASS} mt-2`} disabled={busy} onClick={() => void reloadFromServer()}>
            Recargar
          </button>
        </ConfigAlert>
      ) : error ? (
        <ConfigAlert tone="error">
          <p>{formatErrorLine(error)}</p>
          {error.fields ? <FieldErrors fields={error.fields} /> : null}
        </ConfigAlert>
      ) : null}

      {notice ? (
        <p role="status" aria-live="polite" className="text-sm font-medium text-text">
          {notice}
        </p>
      ) : null}

      <section className="flex flex-col gap-4 rounded-xl border border-surface bg-surface/40 p-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium text-text">
            Título
            <input
              className={ADMIN_INPUT_CLASS}
              value={title}
              maxLength={200}
              disabled={busy}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-text">
            Slug {page.slugLocked ? <span className="text-xs text-muted">(bloqueado tras publicar)</span> : null}
            <input
              className={ADMIN_INPUT_CLASS}
              value={slug}
              maxLength={80}
              disabled={busy || page.slugLocked}
              onChange={(event) => setSlug(event.target.value)}
            />
          </label>
        </div>

        <HtmlEditor value={html} onChange={setHtml} maxBytes={PAGE_HTML_MAX_BYTES} label="Contenido HTML" disabled={busy} pageId={page.id} />

        <div className="flex flex-wrap gap-2">
          <button type="button" className={ADMIN_CTA_CLASS} disabled={busy || !dirty} onClick={() => void handleSave()}>
            Guardar borrador
          </button>
          <button type="button" className={ADMIN_SECONDARY_CTA_CLASS} disabled={busy} onClick={() => void handlePreview()}>
            Vista previa
          </button>
          <button type="button" className={ADMIN_CTA_CLASS} disabled={busy} onClick={() => void handlePublish()}>
            Publicar
          </button>
          <button type="button" className={ADMIN_SECONDARY_CTA_CLASS} disabled={busy || page.status !== "published"} onClick={() => setUnpublishOpen(true)}>
            Despublicar
          </button>
          <button type="button" className={ADMIN_SECONDARY_CTA_CLASS} disabled={busy} aria-expanded={showHistory} onClick={() => setShowHistory((open) => !open)}>
            Historial
          </button>
        </div>
        {busy ? (
          <p role="status" aria-live="polite" className="sr-only">
            Procesando…
          </p>
        ) : null}
      </section>

      {previewSrc ? (
        <section aria-label="Vista previa" className="flex flex-col gap-2">
          <h2 className="text-base font-semibold text-text">Vista previa</h2>
          <AdminContentPagePreview key={previewKey} src={previewSrc} />
        </section>
      ) : null}

      {showHistory ? (
        <AdminContentPageHistory history={history} loading={historyLoading || busy} onPage={(nextPage) => void loadHistoryPage(nextPage)} onView={viewSnapshot} onRequestRestore={(version) => setRestoreTarget(version)} />
      ) : null}

      <AlertModal
        open={unpublishOpen}
        title="Despublicar página"
        description="La página dejará de estar visible públicamente. Los snapshots publicados se conservan en el historial."
        confirmLabel="Despublicar"
        onCancel={() => setUnpublishOpen(false)}
        onConfirm={() => void executeUnpublish()}
      />

      <AlertModal
        open={restoreTarget !== null}
        title="Restaurar versión"
        description={`Se copiará la versión ${restoreTarget ?? ""} al borrador actual (sin cambiar lo publicado hasta volver a publicar).`}
        confirmLabel="Restaurar"
        onCancel={() => setRestoreTarget(null)}
        onConfirm={() => void executeRestore()}
      />
    </main>
  );
}
