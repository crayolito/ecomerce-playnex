"use client";

import Image from "next/image";
import { useCallback, useId, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { buildCoverUrl } from "@/features/category-listing/lib/cover-url";
import { PRODUCT_DESCRIPTION_HTML_MAX_BYTES } from "@/lib/html/constants";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { createProductAction, setProductCoverAction, updateProductAction } from "../actions/product-actions";
import type { CategoryRowDTO, ProductRowDTO } from "../data/catalog-admin-ops";
import { useUnsavedChangesGuard } from "../hooks/use-unsaved-changes-guard";
import { productRowFromCreatedData } from "../lib/admin-product-draft";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { AdminDrawer } from "./admin-drawer";
import { AdminProductVariants } from "./admin-product-variants";
import { AdminUnsavedChangesGuard } from "./admin-unsaved-changes-guard";
import { HtmlEditor } from "./html-editor";

type ProductDraft = {
  title: string;
  slug: string;
  categoryId: string;
  status: "active" | "hidden";
  descriptionHtml: string;
  requirements: string;
  instructions: string;
  isFeatured: boolean;
  position: string;
};

type FieldErrors = Record<string, string[]>;

const EMPTY_DRAFT: ProductDraft = {
  title: "",
  slug: "",
  categoryId: "",
  status: "hidden",
  descriptionHtml: "",
  requirements: "",
  instructions: "",
  isFeatured: false,
  position: "0",
};

function escapeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function legacyTextToHtml(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => `<p>${escapeHtmlText(line)}</p>`)
    .join("");
}

function draftOf(row: ProductRowDTO): ProductDraft {
  return {
    title: row.title,
    slug: row.slug,
    categoryId: row.categoryId ?? "",
    status: row.status,
    descriptionHtml: row.descriptionHtml ?? (row.description ? legacyTextToHtml(row.description) : ""),
    requirements: row.requirements ?? "",
    instructions: row.instructions ?? "",
    isFeatured: row.isFeatured,
    position: String(row.position),
  };
}

function normalized(draft: ProductDraft) {
  const text = (value: string) => (value.trim() === "" ? null : value.trim());
  return {
    title: draft.title.trim(),
    slug: draft.slug.trim(),
    categoryId: draft.categoryId === "" ? null : draft.categoryId,
    status: draft.status,
    descriptionHtml: text(draft.descriptionHtml),
    requirements: text(draft.requirements),
    instructions: text(draft.instructions),
    isFeatured: draft.isFeatured,
    position: Number(draft.position),
  };
}

function draftsEqual(a: ProductDraft, b: ProductDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

const DRAWER_TAB_CLASS =
  "inline-flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 py-2 text-sm font-medium transition-[background-color,color,filter] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action motion-reduce:transition-none disabled:opacity-40";

/**
 * AC-PROD-03/04/06 — alta y edición con los campos exactos del schema, envío
 * solo de campos cambiados y portada por `public_id` (sin upload ni borrado).
 * Tras crear el producto el drawer queda en modo edición sobre la pestaña Variantes.
 * Cierre con cambios sin guardar: AdminUnsavedChangesGuard (Descartar / Guardar / Seguir).
 */
export function AdminProductDrawer({
  row,
  categories,
  cloudName,
  onClose,
  onSaved,
  onCreated,
}: {
  row: ProductRowDTO | null;
  categories: CategoryRowDTO[];
  cloudName: string | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onCreated?: (message: string) => void;
}) {
  const baseId = useId();
  const [createdRow, setCreatedRow] = useState<ProductRowDTO | null>(null);
  const currentRow = row ?? createdRow;
  const [draft, setDraft] = useState<ProductDraft>(() => (row ? draftOf(row) : EMPTY_DRAFT));
  const [coverPublicId, setCoverPublicId] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"product" | "variants">("product");
  const [pending, startTransition] = useTransition();
  const [variantsDirty, setVariantsDirty] = useState(false);
  const saveVariantsRef = useRef<(() => Promise<boolean>) | null>(null);

  const baseline = useMemo(
    () => (currentRow ? draftOf(currentRow) : EMPTY_DRAFT),
    [currentRow],
  );
  const productDirty = !draftsEqual(draft, baseline) || coverPublicId.trim() !== "";
  const dirty = productDirty || variantsDirty;

  const preview = coverPublicId.trim() !== "" && cloudName
    ? buildCoverUrl(cloudName, coverPublicId.trim(), null)
    : currentRow?.coverSrc ?? null;

  const persistProductForm = useCallback(async (): Promise<boolean> => {
    setError(null);
    setFieldErrors({});
    const next = normalized(draft);

    if (currentRow) {
      const base = normalized(baseline);
      const payload: Record<string, unknown> = { id: currentRow.id };
      for (const [key, value] of Object.entries(next)) {
        if (value !== base[key as keyof typeof base]) payload[key] = value;
      }

      const publicId = coverPublicId.trim();
      if (Object.keys(payload).length === 1 && publicId === "") {
        return true;
      }

      if (Object.keys(payload).length > 1) {
        const result = await updateProductAction(payload);
        if (!result.ok) {
          setFieldErrors(result.error.fields ?? {});
          setError(errorLine(result.error));
          return false;
        }
      }

      if (publicId !== "") {
        const coverResult = await setProductCoverAction({ productId: currentRow.id, publicId });
        if (!coverResult.ok) {
          setError(errorLine(coverResult.error));
          return false;
        }
        setCoverPublicId("");
      }

      return true;
    }

    const result = await createProductAction(next);
    if (!result.ok) {
      setFieldErrors(result.error.fields ?? {});
      setError(errorLine(result.error));
      return false;
    }
    const created = productRowFromCreatedData(result.data, { categoryName: null });
    if (!created) {
      onSaved("Producto creado");
      return true;
    }
    const category = created.categoryId
      ? categories.find((item) => item.id === created.categoryId)
      : undefined;
    const editableRow = category ? { ...created, categoryName: category.name } : created;
    setCreatedRow(editableRow);
    setDraft(draftOf(editableRow));
    setTab("variants");
    onCreated?.("Producto creado");
    return true;
  }, [baseline, categories, coverPublicId, currentRow, draft, onCreated, onSaved]);

  const persistPending = useCallback(async (): Promise<boolean> => {
    if (variantsDirty && saveVariantsRef.current) {
      const ok = await saveVariantsRef.current();
      if (!ok) return false;
    }
    if (productDirty) {
      const ok = await persistProductForm();
      if (!ok) return false;
    }
    return true;
  }, [persistProductForm, productDirty, variantsDirty]);

  const {
    open: guardOpen,
    busy: guardBusy,
    requestLeave,
    stay,
    discard,
    saveAndLeave,
  } = useUnsavedChangesGuard({
    dirty,
    onSave: persistPending,
  });

  const beforeClose = useCallback(() => {
    if (!dirty) return true;
    if (guardOpen) return false;
    requestLeave(() => onClose());
    return false;
  }, [dirty, guardOpen, requestLeave, onClose]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    startTransition(async () => {
      const ok = await persistProductForm();
      if (!ok) return;
      if (currentRow) onSaved("Producto actualizado");
    });
  };

  const saveCover = () => {
    if (!currentRow) return;
    const publicId = coverPublicId.trim();
    if (publicId === "") {
      setError("Ingresá el public_id de Cloudinary.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await setProductCoverAction({ productId: currentRow.id, publicId });
      if (!result.ok) {
        setError(errorLine(result.error));
        return;
      }
      setCoverPublicId("");
      onSaved("Portada guardada");
    });
  };

  const fieldError = (key: string) => (fieldErrors[key] ?? [])[0];

  return (
    <>
      <AdminDrawer
        open
        title={currentRow ? "Editar producto" : "Nuevo producto"}
        onClose={onClose}
        beforeClose={beforeClose}
        testId="admin-product-drawer"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => requestLeave(() => onClose())}
              className={ADMIN_SECONDARY_CTA_CLASS}
              disabled={pending || guardBusy}
            >
              Cancelar
            </button>
            {currentRow && tab === "variants" ? null : (
              <button type="submit" form={`${baseId}-product-form`} className={ADMIN_CTA_CLASS} disabled={pending}>
                {pending ? "Guardando…" : "Guardar"}
              </button>
            )}
          </div>
        }
      >
        {currentRow ? (
          <div role="tablist" aria-label="Secciones del producto" className="mb-4 flex gap-1 rounded-xl bg-bg/40 p-1">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "product"}
              onClick={() => setTab("product")}
              className={`${DRAWER_TAB_CLASS} ${
                tab === "product"
                  ? "bg-action text-text shadow-elevate-sm hover:brightness-125 active:brightness-90"
                  : "text-muted hover:bg-bg hover:text-text"
              }`}
            >
              Producto
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "variants"}
              onClick={() => setTab("variants")}
              className={`${DRAWER_TAB_CLASS} ${
                tab === "variants"
                  ? "bg-action text-text shadow-elevate-sm hover:brightness-125 active:brightness-90"
                  : "text-muted hover:bg-bg hover:text-text"
              }`}
            >
              Variantes
            </button>
          </div>
        ) : null}

        {currentRow && tab === "variants" ? (
          <AdminProductVariants
            productId={currentRow.id}
            onDirtyChange={setVariantsDirty}
            registerSaveHandler={(handler) => {
              saveVariantsRef.current = handler;
            }}
          />
        ) : (
          <form id={`${baseId}-product-form`} onSubmit={submit} className="space-y-4" aria-busy={pending}>
            {error ? <ConfigAlert tone="error">{error}</ConfigAlert> : null}
            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">
                Título <span className="text-danger" aria-hidden="true">*</span>
              </span>
              <input
                value={draft.title}
                onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
                maxLength={160}
                required
                aria-required="true"
                className={ADMIN_INPUT_CLASS}
              />
              {fieldError("title") ? <span className="block text-xs text-danger">Título inválido.</span> : null}
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">
                Slug <span className="text-danger" aria-hidden="true">*</span>
              </span>
              <input
                value={draft.slug}
                onChange={(event) => setDraft((prev) => ({ ...prev, slug: event.target.value }))}
                maxLength={120}
                required
                aria-required="true"
                placeholder="mi-producto"
                className={ADMIN_INPUT_CLASS}
              />
              {fieldError("slug") ? (
                <span className="block text-xs text-danger">Slug inválido (minúsculas, números y guiones).</span>
              ) : null}
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">Categoría</span>
              <select
                value={draft.categoryId}
                onChange={(event) => setDraft((prev) => ({ ...prev, categoryId: event.target.value }))}
                className={ADMIN_INPUT_CLASS}
              >
                <option value="">Sin categoría</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
              {fieldError("categoryId") ? <span className="block text-xs text-danger">Categoría inexistente.</span> : null}
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">Estado</span>
              <select
                value={draft.status}
                onChange={(event) => setDraft((prev) => ({ ...prev, status: event.target.value as "active" | "hidden" }))}
                className={ADMIN_INPUT_CLASS}
              >
                <option value="active">Activo</option>
                <option value="hidden">Oculto</option>
              </select>
            </label>
            <div className="space-y-1.5">
              {currentRow && currentRow.descriptionHtml === null && currentRow.description && currentRow.description.trim() !== "" ? (
                <p className="text-xs text-muted" role="status">
                  La descripción actual es texto plano; al guardar se convertirá a HTML sanitizado.
                </p>
              ) : null}
              <HtmlEditor
                value={draft.descriptionHtml}
                onChange={(value) => setDraft((prev) => ({ ...prev, descriptionHtml: value }))}
                maxBytes={PRODUCT_DESCRIPTION_HTML_MAX_BYTES}
                label="Descripción"
                disabled={pending}
              />
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">Requisitos</span>
              <textarea
                value={draft.requirements}
                onChange={(event) => setDraft((prev) => ({ ...prev, requirements: event.target.value }))}
                maxLength={5000}
                rows={2}
                className={ADMIN_INPUT_CLASS}
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">Instrucciones</span>
              <textarea
                value={draft.instructions}
                onChange={(event) => setDraft((prev) => ({ ...prev, instructions: event.target.value }))}
                maxLength={5000}
                rows={2}
                className={ADMIN_INPUT_CLASS}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium uppercase tracking-wide text-muted">Posición</span>
                <input
                  type="number"
                  min={0}
                  max={100_000}
                  step={1}
                  value={draft.position}
                  onChange={(event) => setDraft((prev) => ({ ...prev, position: event.target.value }))}
                  className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                />
                {fieldError("position") ? <span className="block text-xs text-danger">Posición inválida.</span> : null}
              </label>
              <label className="flex min-h-11 items-center gap-2 self-end text-sm text-text">
                <input
                  type="checkbox"
                  checked={draft.isFeatured}
                  onChange={(event) => setDraft((prev) => ({ ...prev, isFeatured: event.target.checked }))}
                  className="size-5 accent-action"
                />
                Destacado
              </label>
            </div>

            {currentRow ? (
              <section aria-labelledby={`${baseId}-cover-title`} className="space-y-2 border-t border-surface pt-4">
                <h3 id={`${baseId}-cover-title`} className="text-sm font-semibold text-text">
                  Portada
                </h3>
                <p className="text-xs text-muted">
                  Se guarda el public_id de Cloudinary; no se suben archivos ni se borra la imagen anterior.
                </p>
                <div className="flex items-center gap-3">
                  {preview ? (
                    <Image src={preview} alt="Portada actual" width={40} height={40} unoptimized className="h-10 w-10 rounded-lg bg-bg object-cover" />
                  ) : (
                    <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-lg bg-bg text-xs text-muted">—</span>
                  )}
                  <input
                    value={coverPublicId}
                    onChange={(event) => setCoverPublicId(event.target.value)}
                    placeholder="carpeta/public_id"
                    maxLength={200}
                    className={ADMIN_INPUT_CLASS}
                  />
                </div>
                <button type="button" onClick={saveCover} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
                  Guardar portada
                </button>
                {cloudName === null ? (
                  <p className="text-xs text-muted">Sin CLOUDINARY_CLOUD_NAME: se guarda el id pero no hay vista previa.</p>
                ) : null}
              </section>
            ) : null}
          </form>
        )}
      </AdminDrawer>

      <AdminUnsavedChangesGuard
        open={guardOpen}
        busy={guardBusy}
        onSave={() => void saveAndLeave()}
        onDiscard={discard}
        onStay={stay}
      />
    </>
  );
}
