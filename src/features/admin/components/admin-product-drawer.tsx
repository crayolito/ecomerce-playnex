"use client";

import Image from "next/image";
import { useId, useState, useTransition, type FormEvent } from "react";
import { buildCoverUrl } from "@/features/category-listing/lib/cover-url";
import { PRODUCT_DESCRIPTION_HTML_MAX_BYTES } from "@/lib/html/constants";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { createProductAction, setProductCoverAction, updateProductAction } from "../actions/product-actions";
import type { CategoryRowDTO, ProductRowDTO } from "../data/catalog-admin-ops";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { AdminDrawer } from "./admin-drawer";
import { AdminProductVariants } from "./admin-product-variants";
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

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

/**
 * AC-PROD-03/04/06 — alta y edición con los campos exactos del schema, envío
 * solo de campos cambiados y portada por `public_id` (sin upload ni borrado).
 */
export function AdminProductDrawer({
  row,
  categories,
  cloudName,
  onClose,
  onSaved,
}: {
  row: ProductRowDTO | null;
  categories: CategoryRowDTO[];
  cloudName: string | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const baseId = useId();
  const [draft, setDraft] = useState<ProductDraft>(() => (row ? draftOf(row) : EMPTY_DRAFT));
  const [coverPublicId, setCoverPublicId] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"product" | "variants">("product");
  const [pending, startTransition] = useTransition();

  const preview = coverPublicId.trim() !== "" && cloudName
    ? buildCoverUrl(cloudName, coverPublicId.trim(), null)
    : row?.coverSrc ?? null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    const next = normalized(draft);

    if (row) {
      const baseline = normalized(draftOf(row));
      const payload: Record<string, unknown> = { id: row.id };
      for (const [key, value] of Object.entries(next)) {
        if (value !== baseline[key as keyof typeof baseline]) payload[key] = value;
      }
      if (Object.keys(payload).length === 1) {
        onSaved("Sin cambios para guardar");
        return;
      }
      startTransition(async () => {
        const result = await updateProductAction(payload);
        if (!result.ok) {
          setFieldErrors(result.error.fields ?? {});
          setError(errorLine(result.error));
          return;
        }
        onSaved("Producto actualizado");
      });
      return;
    }

    startTransition(async () => {
      const result = await createProductAction(next);
      if (!result.ok) {
        setFieldErrors(result.error.fields ?? {});
        setError(errorLine(result.error));
        return;
      }
      onSaved("Producto creado");
    });
  };

  const saveCover = () => {
    if (!row) return;
    const publicId = coverPublicId.trim();
    if (publicId === "") {
      setError("Ingresá el public_id de Cloudinary.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await setProductCoverAction({ productId: row.id, publicId });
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
    <AdminDrawer
      open
      title={row ? "Editar producto" : "Nuevo producto"}
      onClose={onClose}
      testId="admin-product-drawer"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
            Cancelar
          </button>
          {row && tab === "variants" ? null : (
            <button type="submit" form={`${baseId}-product-form`} className={ADMIN_CTA_CLASS} disabled={pending}>
              {pending ? "Guardando…" : "Guardar"}
            </button>
          )}
        </div>
      }
    >
      {row ? (
        <div role="tablist" aria-label="Secciones del producto" className="mb-4 flex gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "product"}
            onClick={() => setTab("product")}
            className={tab === "product" ? ADMIN_CTA_CLASS : ADMIN_SECONDARY_CTA_CLASS}
          >
            Producto
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "variants"}
            onClick={() => setTab("variants")}
            className={tab === "variants" ? ADMIN_CTA_CLASS : ADMIN_SECONDARY_CTA_CLASS}
          >
            Variantes
          </button>
        </div>
      ) : null}

      {row && tab === "variants" ? (
        <AdminProductVariants productId={row.id} />
      ) : (
      <form id={`${baseId}-product-form`} onSubmit={submit} className="space-y-4" aria-busy={pending}>
        {error ? <ConfigAlert tone="error">{error}</ConfigAlert> : null}
        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">Título</span>
          <input
            value={draft.title}
            onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
            maxLength={160}
            required
            className={ADMIN_INPUT_CLASS}
          />
          {fieldError("title") ? <span className="block text-xs text-danger">Título inválido.</span> : null}
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">Slug</span>
          <input
            value={draft.slug}
            onChange={(event) => setDraft((prev) => ({ ...prev, slug: event.target.value }))}
            maxLength={120}
            required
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
          {row && row.descriptionHtml === null && row.description && row.description.trim() !== "" ? (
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

        {row ? (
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
  );
}
