"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { DEFAULT_HOME_CONTENT, HOME_LIMITS } from "../../../../data/home-editable";
import type { HomeContent, HomeSection } from "../../../../data/home-editable.types";
import {
  getHomeEditorData,
  publishHome,
  restoreHomeVersion,
  saveHomeDraft,
} from "../actions/home";
import type { HomeEditorData } from "../data/home-read";
import {
  ADMIN_CTA_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { AdminHomeFooterEditor } from "./admin-home-footer-editor";
import {
  ReorderButtons,
  AdminHomeToggle,
  type FieldErrors,
  sectionErrors,
} from "./admin-home-fields";
import { AdminHomeHeaderEditor } from "./admin-home-header-editor";
import { AdminHomeHistory } from "./admin-home-history";
import {
  AdminHomeHeroEditor,
  AdminHomePromotionsEditor,
  moveInArray,
} from "./admin-home-sections-editorial";
import {
  AdminHomePaymentsEditor,
  AdminHomeWhyUsEditor,
} from "./admin-home-sections-extra";

type Banner = { tone: "ok" | "error"; text: string } | null;

const SECTION_LABELS: Record<HomeSection["type"], string> = {
  hero: "Carrusel (hero)",
  promotions: "Ofertas destacadas",
  why_us: "Por qué elegirnos",
  payments: "Métodos de pago",
};

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function AdminHomeView({ initial }: { initial: HomeEditorData }) {
  const initialContent = initial.draft?.content ?? clone(DEFAULT_HOME_CONTENT);
  const [data, setData] = useState(initial);
  const [content, setContent] = useState<HomeContent>(initialContent);
  const [revision, setRevision] = useState(initial.draft?.revision ?? 1);
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(initialContent));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [banner, setBanner] = useState<Banner>(null);
  const [conflict, setConflict] = useState(false);
  const [view, setView] = useState<"editor" | "history">("editor");
  const [pending, startTransition] = useTransition();

  const dirty = useMemo(() => JSON.stringify(content) !== savedSnapshot, [content, savedSnapshot]);
  const hasErrors = Object.keys(errors).length > 0;
  const noChangesVsPublished =
    !dirty &&
    Boolean(data.draft?.contentHash) &&
    Boolean(data.published?.contentHash) &&
    data.draft?.contentHash === data.published?.contentHash;

  const applyFresh = (fresh: HomeEditorData) => {
    const freshContent = fresh.draft?.content ?? clone(DEFAULT_HOME_CONTENT);
    setData(fresh);
    setContent(freshContent);
    setRevision(fresh.draft?.revision ?? 1);
    setSavedSnapshot(JSON.stringify(freshContent));
    setConflict(false);
    setErrors({});
  };

  const refresh = async (): Promise<boolean> => {
    const fresh = await getHomeEditorData();
    if (!fresh.ok) {
      setBanner({ tone: "error", text: `No se pudo recargar el editor (${fresh.error.code})` });
      return false;
    }
    applyFresh(fresh.data);
    return true;
  };

  const handleFailure = (
    error: { code: string; correlationId: string; fields?: FieldErrors },
    prefix: string,
  ) => {
    if (error.code === "HOME_CONFLICT") setConflict(true);
    if (error.fields) setErrors(error.fields);
    setBanner({
      tone: "error",
      text: `${prefix}: ${error.code} · ref. ${error.correlationId}`,
    });
  };

  const handleSave = () => {
    if (pending) return;
    setBanner(null);
    startTransition(async () => {
      const result = await saveHomeDraft({ content, revision });
      if (!result.ok) {
        if (result.error.code === "HOME_CONFLICT" && !result.error.fields) setErrors({});
        handleFailure(result.error, "No se pudo guardar el borrador");
        return;
      }
      setRevision(result.data.revision);
      setSavedSnapshot(JSON.stringify(content));
      setData((prev) => ({
        ...prev,
        draft: prev.draft
          ? { ...prev.draft, revision: result.data.revision, content, updatedAt: result.data.savedAt }
          : prev.draft,
      }));
      setErrors({});
      setBanner({ tone: "ok", text: `Borrador guardado · revisión ${result.data.revision}` });
      await refresh();
    });
  };

  const handlePublish = () => {
    if (pending || dirty || hasErrors) return;
    setBanner(null);
    startTransition(async () => {
      const result = await publishHome({ revision });
      if (!result.ok) {
        handleFailure(result.error, "No se pudo publicar");
        return;
      }
      setErrors({});
      setBanner({
        tone: "ok",
        text: `Publicado v${result.data.publishedVersion} · nuevo borrador v${result.data.newDraftVersion}`,
      });
      await refresh();
    });
  };

  const handleRestore = (version: number) => {
    if (pending) return;
    setBanner(null);
    startTransition(async () => {
      const result = await restoreHomeVersion({ version, revision });
      if (!result.ok) {
        handleFailure(result.error, "No se pudo restaurar la versión");
        return;
      }
      setErrors({});
      setBanner({
        tone: "ok",
        text: `Versión ${result.data.restoredFrom} restaurada como borrador v${result.data.draftVersion}`,
      });
      await refresh();
    });
  };

  const updateSection = (index: number, next: HomeSection) => {
    setContent((prev) => ({
      ...prev,
      sections: prev.sections.map((section, i) => (i === index ? next : section)),
    }));
  };

  const errorList = Object.entries(errors).flatMap(([path, codes]) =>
    codes.map((code) => `${path}: ${code}`),
  );

  return (
    <div className={ADMIN_PAGE_CLASS} data-testid="admin-home-editor">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-text">Home editable</h1>
            <p className="mt-1 text-sm text-muted" data-testid="admin-home-status">
              {data.published ? `Publicado v${data.published.version}` : "Sin versión publicada"} ·{" "}
              {data.draft ? `Borrador (revisión ${data.draft.revision})` : "Sin borrador"} ·{" "}
              {dirty ? "Cambios sin guardar" : "Sin cambios"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/admin/home/preview" target="_blank" rel="noopener noreferrer" className={ADMIN_SECONDARY_CTA_CLASS}>
              Vista previa
            </Link>
            <button type="button" className={ADMIN_SECONDARY_CTA_CLASS} onClick={() => setView(view === "editor" ? "history" : "editor")}>
              {view === "editor" ? "Historial" : "Volver al editor"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={ADMIN_CTA_CLASS} disabled={pending || !dirty} onClick={handleSave}>
            Guardar borrador
          </button>
          <button
            type="button"
            className={ADMIN_CTA_CLASS}
            disabled={pending || dirty || hasErrors || noChangesVsPublished}
            onClick={handlePublish}
          >
            Publicar
          </button>
          {pending ? <span className="text-sm text-muted">Procesando…</span> : null}
        </div>

        <div aria-live="polite" data-testid="admin-home-live">
          {banner ? (
            <p
              role={banner.tone === "error" ? "alert" : "status"}
              className={`rounded-lg border px-3 py-2 text-sm ${
                banner.tone === "error" ? "border-danger/40 text-danger" : "border-surface text-text"
              }`}
            >
              {banner.text}
            </p>
          ) : null}
        </div>

        {conflict ? (
          <div role="alert" className="rounded-lg border border-danger/40 bg-surface p-3 text-sm text-text">
            <p className="font-semibold">El borrador cambió en otra sesión.</p>
            <p className="mt-1 text-muted">
              Tu copia local se conserva para comparar hasta que recargues la versión del servidor.
            </p>
            <button
              type="button"
              className={ADMIN_CTA_CLASS + " mt-2"}
              disabled={pending}
              onClick={() => startTransition(async () => {
                await refresh();
                setBanner({ tone: "ok", text: "Versión recargada desde el servidor" });
              })}
            >
              Recargar versión
            </button>
          </div>
        ) : null}

        {data.legalWarning ? (
          <p role="note" className="rounded-lg border border-warning/40 bg-surface px-3 py-2 text-sm text-text">
            {data.legalWarning}
          </p>
        ) : null}

        {errorList.length > 0 ? (
          <div role="alert" data-testid="admin-home-error-summary" className="rounded-lg border border-danger/40 p-3 text-sm text-danger">
            <p className="font-semibold">Revisá los errores antes de guardar:</p>
            <ul className="mt-1 list-disc pl-5">
              {errorList.map((line) => (
                <li key={line} className="break-words">{line}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="text-sm text-muted">
          WhatsApp de soporte (solo lectura): {data.supportWhatsapp ?? "no configurado"} ·{" "}
          <Link href="/admin/configuracion" className="text-action-text underline">
            Configurar en /admin/configuracion
          </Link>
        </p>
      </header>

      {view === "history" ? (
        <AdminHomeHistory versions={data.versions} pending={pending} onRestore={handleRestore} />
      ) : (
        <div className="flex flex-col gap-6">
          <section aria-label="Secciones del home" className="flex flex-col gap-4">
            <h2 className="text-lg font-semibold text-text">Secciones</h2>
            {content.sections.map((section, index) => {
              const sectionErrorItems = sectionErrors(errors, `sections.${index}`);
              return (
                <article key={`${section.type}-${index}`} className="rounded-xl border border-surface bg-surface/40 p-4">
                  <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-text">
                      {SECTION_LABELS[section.type]}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <ReorderButtons
                        label={`sección ${SECTION_LABELS[section.type]}`}
                        index={index}
                        total={content.sections.length}
                        onMove={(from, to) =>
                          setContent((prev) => ({ ...prev, sections: moveInArray(prev.sections, from, to) }))
                        }
                      />
                      <AdminHomeToggle
                        id={`section-${index}-visible`}
                        label="Visible"
                        checked={section.visible}
                        onChange={(visible) => updateSection(index, { ...section, visible })}
                      />
                    </div>
                  </header>
                  {sectionErrorItems.length > 0 ? (
                    <ul role="alert" className="mb-3 list-disc pl-5 text-xs text-danger">
                      {sectionErrorItems.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  ) : null}
                  {section.type === "hero" ? (
                    <AdminHomeHeroEditor
                      section={section}
                      sectionIndex={index}
                      products={data.products}
                      categories={data.categories}
                      cloudName={data.cloudinaryCloudName}
                      errors={errors}
                      onChange={(next) => updateSection(index, next)}
                    />
                  ) : null}
                  {section.type === "promotions" ? (
                    <AdminHomePromotionsEditor
                      section={section}
                      sectionIndex={index}
                      products={data.products}
                      categories={data.categories}
                      cloudName={data.cloudinaryCloudName}
                      errors={errors}
                      onChange={(next) => updateSection(index, next)}
                    />
                  ) : null}
                  {section.type === "why_us" ? (
                    <AdminHomeWhyUsEditor
                      section={section}
                      sectionIndex={index}
                      products={data.products}
                      categories={data.categories}
                      cloudName={data.cloudinaryCloudName}
                      errors={errors}
                      onChange={(next) => updateSection(index, next)}
                    />
                  ) : null}
                  {section.type === "payments" ? (
                    <AdminHomePaymentsEditor
                      section={section}
                      sectionIndex={index}
                      errors={errors}
                      onChange={(next) => updateSection(index, next)}
                    />
                  ) : null}
                </article>
              );
            })}
          </section>

          <AdminHomeHeaderEditor
            header={content.chrome.header}
            products={data.products}
            categories={data.categories}
            cloudName={data.cloudinaryCloudName}
            errors={errors}
            onChange={(header) =>
              setContent((prev) => ({ ...prev, chrome: { ...prev.chrome, header } }))
            }
          />

          <AdminHomeFooterEditor
            footer={content.chrome.footer}
            products={data.products}
            categories={data.categories}
            errors={errors}
            onChange={(footer) =>
              setContent((prev) => ({ ...prev, chrome: { ...prev.chrome, footer } }))
            }
          />

          <p className="text-xs text-muted">
            Límite de contenido: {HOME_LIMITS.maxContentBytes} bytes · versión actual del editor:{" "}
            {data.nextVersion}
          </p>
        </div>
      )}
    </div>
  );
}
