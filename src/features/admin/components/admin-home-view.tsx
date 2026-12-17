"use client";

import Link from "next/link";
import { useMemo, useState, useTransition, type ReactNode } from "react";
import { DEFAULT_HOME_CONTENT, HOME_LIMITS } from "../../../../data/home-editable";
import type { HomeContent, HomeSection } from "../../../../data/home-editable.types";
import {
  StatusBadge,
  type StatusBadgeTone,
} from "@/features/account/components/status-badge";
import {
  BadgeCheckIcon,
  BadgeClockIcon,
  BadgeDotIcon,
} from "@/features/account/components/status-badge-icons";
import {
  getHomeEditorData,
  publishHome,
  restoreHomeVersion,
  saveHomeDraft,
} from "../actions/home";
import type { HomeEditorData } from "../data/home-read";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { AdminHomeFooterEditor } from "./admin-home-footer-editor";
import {
  AdminHomeToggle,
  ReorderButtons,
  type FieldErrors,
  sectionErrors,
} from "./admin-home-fields";
import { AdminHomeHeaderEditor } from "./admin-home-header-editor";
import { AdminHomeHistory } from "./admin-home-history";
import {
  LAST_EDITOR_ACTION_LABELS,
  SECTION_DESCRIPTIONS,
  SECTION_LABELS,
  formatAdminDate,
} from "./admin-home-labels";
import {
  AdminHomeHeroEditor,
  AdminHomePromotionsEditor,
  moveInArray,
} from "./admin-home-sections-editorial";
import {
  AdminHomePaymentsEditor,
  AdminHomeWhyUsEditor,
} from "./admin-home-sections-extra";
import { AdminDesktopIcon, AdminMobileIcon } from "./admin-nav-icons";

type Banner = { tone: "ok" | "error"; text: string } | null;
type PanelKey = "header" | "footer" | `section-${number}`;
type EditorView = "editor" | "history";
type PreviewDevice = "desktop" | "mobile";
type CompactPane = "form" | "preview";

const PAGE_CLASS =
  "relative mx-auto flex w-full max-w-[100rem] flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6";
const STICKY_HEADER_CLASS =
  "sticky top-0 z-30 -mx-4 flex flex-col gap-3 border-b border-surface bg-bg/95 px-4 py-3 shadow-elevate-sm backdrop-blur-sm sm:-mx-6 sm:px-6";
const PANEL_CLASS = "flex min-w-0 flex-col gap-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5";
const NAV_CLASS =
  "flex flex-col gap-4 rounded-xl bg-surface p-3 shadow-elevate-sm";

function clone<T>(value: T): T {
  return structuredClone(value);
}

function resolvePanel(panel: PanelKey, sectionCount: number): PanelKey {
  if (panel === "header" || panel === "footer") return panel;
  const index = Number(panel.slice("section-".length));
  if (Number.isInteger(index) && index >= 0 && index < sectionCount) return panel;
  return sectionCount > 0 ? "section-0" : "header";
}

function shiftPanel(panel: PanelKey, from: number, to: number): PanelKey {
  if (!panel.startsWith("section-")) return panel;
  const index = Number(panel.slice("section-".length));
  if (index === from) return `section-${to}`;
  if (from < to && index > from && index <= to) return `section-${index - 1}`;
  if (from > to && index < from && index >= to) return `section-${index + 1}`;
  return panel;
}

function sectionSummary(section: HomeSection): string {
  if (section.type === "hero") {
    return `${section.slides.length} ${section.slides.length === 1 ? "slide" : "slides"}`;
  }
  if (section.type === "promotions") {
    return `${section.items.length} ${section.items.length === 1 ? "producto" : "productos"}`;
  }
  if (section.type === "why_us") {
    return `${section.features.length} ventajas`;
  }
  return section.label;
}

function navItemClass(active: boolean): string {
  return [
    "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium motion-safe:transition-colors motion-safe:duration-150 motion-safe:ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
    active ? "bg-bg text-action-text" : "text-muted hover:bg-bg/60 hover:text-text",
  ].join(" ");
}

function segmentClass(active: boolean): string {
  return [
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium motion-safe:transition-colors motion-safe:duration-150 motion-safe:ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
    active ? "bg-bg text-text shadow-elevate-sm" : "text-muted hover:text-text",
  ].join(" ");
}

function statusIcon(kind: "published" | "draft" | "dirty", active: boolean) {
  if (!active) return <BadgeDotIcon />;
  if (kind === "published") return <BadgeCheckIcon />;
  return kind === "dirty" ? <BadgeClockIcon /> : <BadgeDotIcon />;
}

function publishedTone(active: boolean): StatusBadgeTone {
  return active ? "success" : "muted";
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
  const [view, setView] = useState<EditorView>("editor");
  const [activePanel, setActivePanel] = useState<PanelKey>(() =>
    initialContent.sections.length > 0 ? "section-0" : "header",
  );
  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>("desktop");
  const [compactPane, setCompactPane] = useState<CompactPane>("form");
  const [previewKey, setPreviewKey] = useState(0);
  const [actionLabel, setActionLabel] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const dirty = useMemo(() => JSON.stringify(content) !== savedSnapshot, [content, savedSnapshot]);
  const hasErrors = Object.keys(errors).length > 0;
  const noChangesVsPublished =
    !dirty &&
    Boolean(data.draft?.contentHash) &&
    Boolean(data.published?.contentHash) &&
    data.draft?.contentHash === data.published?.contentHash;

  const resolvedPanel = resolvePanel(activePanel, content.sections.length);
  const activeSectionIndex = resolvedPanel.startsWith("section-")
    ? Number(resolvedPanel.slice("section-".length))
    : null;
  const activeSection =
    activeSectionIndex !== null ? content.sections[activeSectionIndex] ?? null : null;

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
      setActionLabel("Guardar");
      try {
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
        if (await refresh()) setPreviewKey((key) => key + 1);
      } finally {
        setActionLabel(null);
      }
    });
  };

  const handlePublish = () => {
    if (pending || dirty || hasErrors) return;
    setBanner(null);
    startTransition(async () => {
      setActionLabel("Publicar");
      try {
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
        if (await refresh()) setPreviewKey((key) => key + 1);
      } finally {
        setActionLabel(null);
      }
    });
  };

  const handleRestore = (version: number) => {
    if (pending) return;
    setBanner(null);
    startTransition(async () => {
      setActionLabel("Restaurar");
      try {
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
        if (await refresh()) setPreviewKey((key) => key + 1);
      } finally {
        setActionLabel(null);
      }
    });
  };

  const updateSection = (index: number, next: HomeSection) => {
    setContent((prev) => ({
      ...prev,
      sections: prev.sections.map((section, i) => (i === index ? next : section)),
    }));
  };

  const moveSection = (from: number, to: number) => {
    if (to < 0 || to >= content.sections.length) return;
    setContent((prev) => ({
      ...prev,
      sections: moveInArray(prev.sections, from, to),
    }));
    setActivePanel((prev) => shiftPanel(prev, from, to));
  };

  const selectPanel = (next: PanelKey) => {
    setActivePanel(next);
    setCompactPane("form");
  };

  const changeView = (next: EditorView) => {
    setView(next);
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  };

  const errorList = Object.entries(errors).flatMap(([path, codes]) =>
    codes.map((code) => `${path}: ${code}`),
  );

  const publishReason = pending
    ? "Procesando…"
    : dirty
      ? "Guardá el borrador antes de publicar."
      : hasErrors
        ? "Corregí los errores antes de publicar."
        : noChangesVsPublished
          ? "El borrador no tiene cambios respecto de lo publicado."
          : null;

  const publishedActive = Boolean(data.published);
  const draftActive = Boolean(data.draft);

  const activeTitle = activeSection
    ? SECTION_LABELS[activeSection.type]
    : resolvedPanel === "header"
      ? "Header"
      : "Footer";
  const activeDescription = activeSection
    ? SECTION_DESCRIPTIONS[activeSection.type]
    : resolvedPanel === "header"
      ? "Logo, menú, promo y categorías del header."
      : "Descripción, grupos de enlaces y redes sociales.";
  const activeErrorItems =
    activeSectionIndex !== null ? sectionErrors(errors, `sections.${activeSectionIndex}`) : [];

  let activeEditor: ReactNode = null;
  if (activeSection && activeSectionIndex !== null) {
    const index = activeSectionIndex;
    if (activeSection.type === "hero") {
      activeEditor = (
        <AdminHomeHeroEditor
          section={activeSection}
          sectionIndex={index}
          products={data.products}
          categories={data.categories}
          cloudName={data.cloudinaryCloudName}
          errors={errors}
          onChange={(next) => updateSection(index, next)}
        />
      );
    } else if (activeSection.type === "promotions") {
      activeEditor = (
        <AdminHomePromotionsEditor
          section={activeSection}
          sectionIndex={index}
          products={data.products}
          categories={data.categories}
          cloudName={data.cloudinaryCloudName}
          errors={errors}
          onChange={(next) => updateSection(index, next)}
        />
      );
    } else if (activeSection.type === "why_us") {
      activeEditor = (
        <AdminHomeWhyUsEditor
          section={activeSection}
          sectionIndex={index}
          products={data.products}
          categories={data.categories}
          cloudName={data.cloudinaryCloudName}
          errors={errors}
          onChange={(next) => updateSection(index, next)}
        />
      );
    } else {
      activeEditor = (
        <AdminHomePaymentsEditor
          section={activeSection}
          sectionIndex={index}
          errors={errors}
          onChange={(next) => updateSection(index, next)}
        />
      );
    }
  } else if (resolvedPanel === "header") {
    activeEditor = (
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
    );
  } else {
    activeEditor = (
      <AdminHomeFooterEditor
        footer={content.chrome.footer}
        products={data.products}
        categories={data.categories}
        errors={errors}
        onChange={(footer) =>
          setContent((prev) => ({ ...prev, chrome: { ...prev.chrome, footer } }))
        }
      />
    );
  }

  const navItems = content.sections.map((section, index) => {
    const key: PanelKey = `section-${index}`;
    return { key, label: SECTION_LABELS[section.type], summary: sectionSummary(section), visible: section.visible, active: resolvedPanel === key };
  });

  return (
    <div data-testid="admin-home-editor" className={PAGE_CLASS}>
      <header className={STICKY_HEADER_CLASS}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <h1 className="text-xl font-semibold tracking-tight text-text sm:text-2xl">Home</h1>
            <div className="flex flex-wrap items-center gap-2" data-testid="admin-home-status">
              <StatusBadge
                label={data.published ? `Publicado v${data.published.version}` : "Sin versión publicada"}
                tone={publishedTone(publishedActive)}
                icon={statusIcon("published", publishedActive)}
              />
              <StatusBadge
                label={data.draft ? `Borrador (revisión ${data.draft.revision})` : "Sin borrador"}
                tone={draftActive ? "action" : "muted"}
                icon={statusIcon("draft", draftActive)}
              />
              <StatusBadge
                label={dirty ? "Cambios sin guardar" : "Sin cambios"}
                tone={dirty ? "warning" : "muted"}
                icon={statusIcon("dirty", dirty)}
              />
            </div>
            {data.lastEditor ? (
              <p className="text-xs text-muted">
                Última edición:{" "}
                <span className="text-text">
                  {data.lastEditor.name ?? data.lastEditor.email ?? "Sin autor"}
                </span>{" "}
                · {LAST_EDITOR_ACTION_LABELS[data.lastEditor.action] ?? data.lastEditor.action} ·{" "}
                <span className="tabular-nums">{formatAdminDate(data.lastEditor.at)}</span>
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/home/preview"
              target="_blank"
              rel="noopener noreferrer"
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Vista previa
            </Link>
            <button
              type="button"
              className={ADMIN_SECONDARY_CTA_CLASS}
              onClick={() => changeView(view === "editor" ? "history" : "editor")}
            >
              {view === "editor" ? "Historial" : "Volver al editor"}
            </button>
          </div>
        </div>

        {view === "editor" ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={ADMIN_CTA_CLASS}
              disabled={pending || !dirty}
              onClick={handleSave}
            >
              {actionLabel === "Guardar" ? "Guardando…" : "Guardar borrador"}
            </button>
            <button
              type="button"
              className={ADMIN_SECONDARY_CTA_CLASS}
              disabled={pending || dirty || hasErrors || noChangesVsPublished}
              onClick={handlePublish}
              title={publishReason ?? undefined}
            >
              {actionLabel === "Publicar" ? "Publicando…" : "Publicar"}
            </button>
            {publishReason ? <span className="text-xs text-muted">{publishReason}</span> : null}
          </div>
        ) : null}

        <div aria-live="polite" data-testid="admin-home-live">
          {banner ? (
            <p
              role={banner.tone === "error" ? "alert" : "status"}
              className={`rounded-xl border px-3 py-2.5 text-sm ${
                banner.tone === "error"
                  ? "border-danger/40 bg-danger/10 text-danger"
                  : "border-success/40 bg-success/10 text-success"
              }`}
            >
              {banner.text}
            </p>
          ) : null}
        </div>
      </header>

      {conflict ? (
        <div role="alert" className="rounded-xl border border-danger/40 bg-surface p-4 text-sm text-text">
          <p className="font-semibold">El borrador cambió en otra sesión.</p>
          <p className="mt-1 text-muted">
            Tu copia local se conserva para comparar hasta que recargues la versión del servidor.
          </p>
          <button
            type="button"
            className={ADMIN_CTA_CLASS + " mt-2"}
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                await refresh();
                setBanner({ tone: "ok", text: "Versión recargada desde el servidor" });
              })
            }
          >
            Recargar versión
          </button>
        </div>
      ) : null}

      {data.legalWarning ? (
        <p
          role="note"
          className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-warning"
        >
          {data.legalWarning}
        </p>
      ) : null}

      {errorList.length > 0 ? (
        <div
          role="alert"
          data-testid="admin-home-error-summary"
          className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm text-danger"
        >
          <p className="font-semibold">Revisá los errores antes de guardar:</p>
          <ul className="mt-1 list-disc pl-5">
            {errorList.map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {view === "history" ? (
        <AdminHomeHistory versions={data.versions} pending={pending} onRestore={handleRestore} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5 lg:hidden">
            <label
              htmlFor="admin-home-section-select"
              className="text-xs font-medium uppercase tracking-wide text-muted"
            >
              Sección a editar
            </label>
            <select
              id="admin-home-section-select"
              value={resolvedPanel}
              onChange={(event) => selectPanel(event.target.value as PanelKey)}
              className={ADMIN_INPUT_CLASS}
            >
              <optgroup label="Secciones">
                {content.sections.map((section, index) => (
                  <option key={`${section.type}-${index}`} value={`section-${index}`}>
                    {index + 1}. {SECTION_LABELS[section.type]} — {sectionSummary(section)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Estructura">
                <option value="header">Header</option>
                <option value="footer">Footer</option>
              </optgroup>
            </select>
          </div>

          <div
            role="group"
            aria-label="Vista del editor"
            className="inline-flex w-fit rounded-lg border border-surface bg-surface p-1 xl:hidden"
          >
            <button
              type="button"
              aria-pressed={compactPane === "form"}
              onClick={() => setCompactPane("form")}
              className={segmentClass(compactPane === "form")}
            >
              Editar
            </button>
            <button
              type="button"
              aria-pressed={compactPane === "preview"}
              onClick={() => setCompactPane("preview")}
              className={segmentClass(compactPane === "preview")}
            >
              Vista previa
            </button>
          </div>

          <div className="grid min-w-0 gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[13rem_minmax(0,1fr)_minmax(20rem,24rem)]">
            <aside className="hidden min-w-0 lg:block">
              <nav aria-label="Secciones del home" className={NAV_CLASS}>
                <div className="flex flex-col gap-1">
                  <p className="px-3 pt-1 text-xs font-medium uppercase tracking-wide text-muted">
                    Secciones
                  </p>
                  <ul className="flex flex-col gap-1">
                    {navItems.map((item) => (
                      <li key={item.key}>
                        <button
                          type="button"
                          aria-current={item.active ? "true" : undefined}
                          onClick={() => selectPanel(item.key)}
                          className={navItemClass(item.active)}
                        >
                          <span className="min-w-0">
                            <span className="block truncate">{item.label}</span>
                            <span className="mt-0.5 block truncate text-xs font-normal text-muted">
                              {item.summary}
                            </span>
                          </span>
                          {!item.visible ? (
                            <span className="shrink-0 rounded-md border border-surface bg-bg px-1.5 py-0.5 text-xs font-normal text-warning">
                              Oculta
                            </span>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex flex-col gap-1">
                  <p className="px-3 text-xs font-medium uppercase tracking-wide text-muted">
                    Estructura
                  </p>
                  <ul className="flex flex-col gap-1">
                    <li>
                      <button
                        type="button"
                        aria-current={resolvedPanel === "header" ? "true" : undefined}
                        onClick={() => selectPanel("header")}
                        className={navItemClass(resolvedPanel === "header")}
                      >
                        <span className="min-w-0">
                          <span className="block">Header</span>
                          <span className="mt-0.5 block text-xs font-normal text-muted">
                            Logo, menú y promo
                          </span>
                        </span>
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        aria-current={resolvedPanel === "footer" ? "true" : undefined}
                        onClick={() => selectPanel("footer")}
                        className={navItemClass(resolvedPanel === "footer")}
                      >
                        <span className="min-w-0">
                          <span className="block">Footer</span>
                          <span className="mt-0.5 block text-xs font-normal text-muted">
                            Enlaces, redes y copyright
                          </span>
                        </span>
                      </button>
                    </li>
                  </ul>
                </div>
              </nav>
            </aside>

            <section
              aria-label="Editor de la sección activa"
              className={
                compactPane === "preview"
                  ? "hidden min-w-0 flex-col gap-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5 xl:flex"
                  : PANEL_CLASS
              }
            >
              <header className="flex flex-wrap items-start justify-between gap-3 border-b border-surface pb-3">
                <div className="min-w-0 space-y-0.5">
                  <h2 className="text-base font-semibold text-text">{activeTitle}</h2>
                  <p className="text-sm text-muted">{activeDescription}</p>
                </div>
                {activeSection && activeSectionIndex !== null ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <ReorderButtons
                      label={`sección ${SECTION_LABELS[activeSection.type]}`}
                      index={activeSectionIndex}
                      total={content.sections.length}
                      onMove={moveSection}
                    />
                    <AdminHomeToggle
                      id={`section-${activeSectionIndex}-visible`}
                      label="Visible"
                      checked={activeSection.visible}
                      onChange={(visible) => updateSection(activeSectionIndex, { ...activeSection, visible })}
                    />
                  </div>
                ) : null}
              </header>
              {activeErrorItems.length > 0 ? (
                <ul role="alert" className="list-disc rounded-lg bg-danger/10 py-2 pl-7 pr-3 text-xs text-danger">
                  {activeErrorItems.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : null}
              {activeEditor}
            </section>

            <aside
              aria-label="Vista previa"
              className={compactPane === "form" ? "hidden min-w-0 xl:block" : "min-w-0"}
            >
              <div className="flex min-w-0 flex-col gap-3 rounded-xl bg-surface p-3 shadow-elevate-sm sm:p-4">
                <header className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <h2 className="text-sm font-semibold text-text">Vista previa</h2>
                    <p className="text-xs text-muted">
                      {dirty
                        ? "Hay cambios sin guardar: guardá el borrador para verlos acá."
                        : "Muestra el último borrador guardado."}
                    </p>
                  </div>
                  <Link
                    href="/admin/home/preview"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-medium text-action-text underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                  >
                    Abrir en pestaña nueva
                  </Link>
                </header>
                <div
                  role="group"
                  aria-label="Tamaño de la vista previa"
                  className="inline-flex w-fit rounded-lg border border-surface bg-bg p-1"
                >
                  <button
                    type="button"
                    aria-pressed={previewDevice === "desktop"}
                    onClick={() => setPreviewDevice("desktop")}
                    className={segmentClass(previewDevice === "desktop")}
                  >
                    <AdminDesktopIcon className="h-4 w-4" />
                    Escritorio
                  </button>
                  <button
                    type="button"
                    aria-pressed={previewDevice === "mobile"}
                    onClick={() => setPreviewDevice("mobile")}
                    className={segmentClass(previewDevice === "mobile")}
                  >
                    <AdminMobileIcon className="h-4 w-4" />
                    Móvil
                  </button>
                </div>
                <div
                  className={
                    previewDevice === "mobile"
                      ? "mx-auto w-full max-w-[22rem] overflow-hidden rounded-lg border border-surface bg-bg"
                      : "w-full overflow-hidden rounded-lg border border-surface bg-bg"
                  }
                >
                  <iframe
                    key={previewKey}
                    title="Vista previa del home"
                    src="/admin-preview/home"
                    loading="lazy"
                    className={`block w-full border-0 bg-bg ${
                      previewDevice === "mobile" ? "h-[40rem]" : "h-[32rem] 2xl:h-[44rem]"
                    }`}
                  />
                </div>
              </div>
            </aside>
          </div>

          <p className="text-sm text-muted">
            WhatsApp de soporte (solo lectura): {data.supportWhatsapp ?? "no configurado"} ·{" "}
            <Link href="/admin/configuracion" className="text-action-text underline underline-offset-2">
              Configurar en /admin/configuracion
            </Link>
          </p>
          <p className="text-xs text-muted">
            Límite de contenido: {HOME_LIMITS.maxContentBytes} bytes · versión actual del editor:{" "}
            {data.nextVersion}
          </p>
        </div>
      )}
    </div>
  );
}
