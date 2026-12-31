"use client";

import { useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import type { CategoryIconId } from "../../../../data/home-editable.types";
import { CategoryIcon } from "../../shop-home/components/category-icon";
import { categoryIconFromDb, categoryIconForSlug } from "../../shop-home/lib/category-icons";
import { isHttpsImageUrl } from "../lib/html-editor-insert";
import {
  createCategoryAction,
  listCategoriesAction,
  updateCategoryAction,
} from "../actions/category-actions";
import { signContentImageUploadAction } from "../actions/content-image";
import type { AdminPage, CategoryRowDTO } from "../data/catalog-admin-ops";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { AdminCategoryIconPicker } from "./admin-category-icon-picker";
import { AdminDrawer } from "./admin-drawer";
import { CATEGORY_ICON_LABELS } from "./admin-home-labels";
import { AdminUploadIcon } from "./admin-nav-icons";

type Draft = {
  id: string | null;
  name: string;
  slug: string;
  position: string;
  status: "active" | "hidden";
  description: string;
  imageUrl: string;
  imagePublicId: string | null;
  icon: CategoryIconId | "";
};

const EMPTY_DRAFT: Draft = {
  id: null,
  name: "",
  slug: "",
  position: "0",
  status: "active",
  description: "",
  imageUrl: "",
  imagePublicId: null,
  icon: "",
};

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

function StatusPill({
  status,
  onClick,
  pending,
}: {
  status: "active" | "hidden";
  onClick: () => void;
  pending: boolean;
}) {
  const label = status === "active" ? "Activa" : "Oculta";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-pressed={status === "active"}
      aria-label={`${label}: clic para ${status === "active" ? "ocultar" : "mostrar"}`}
      title={status === "active" ? "Clic para ocultar" : "Clic para mostrar"}
      className={`inline-flex cursor-pointer items-center rounded-full px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-wait disabled:opacity-60 ${
        status === "active" ? "border border-action bg-bg text-action-text" : "bg-bg text-muted"
      }`}
    >
      {label}
    </button>
  );
}

function originLabel(category: CategoryRowDTO): string {
  if (category.originSource === "admin") return "Admin";
  if (category.originSource === "provider") return category.originProvider?.trim() || "Proveedor";
  return "Sin dato";
}

function draftFromRow(category: CategoryRowDTO): Draft {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    position: String(category.position),
    status: category.status,
    description: category.description ?? "",
    imageUrl: category.imageUrl ?? "",
    imagePublicId: category.imagePublicId,
    icon: categoryIconFromDb(category.icon) ?? categoryIconForSlug(category.slug, category.name),
  };
}

/**
 * Sección `/admin/categorias`: listado paginado + drawer de alta/edición con
 * descripción e imagen (URL https o subida Cloudinary → `image_url`).
 */
export function AdminCategoriesView({ initial }: { initial: AdminPage<CategoryRowDTO> }) {
  const [page, setPage] = useState(initial);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();

  const load = (nextPage: number) => {
    startTransition(async () => {
      const result = await listCategoriesAction({ page: nextPage });
      if (!result.ok) {
        setError(errorLine(result.error));
        return;
      }
      setError(null);
      setPage(result.data);
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    setError(null);
    setFieldErrors({});
    setUploadError(null);

    const trimmedUrl = draft.imageUrl.trim();
    if (trimmedUrl !== "" && !isHttpsImageUrl(trimmedUrl)) {
      setFieldErrors({ imageUrl: ["https url"] });
      setError("La imagen debe ser una URL https válida.");
      return;
    }

    if (!draft.icon) {
      setFieldErrors({ icon: ["required"] });
      setError("Elegí un ícono para la categoría.");
      return;
    }

    const payload = {
      name: draft.name.trim(),
      slug: draft.slug.trim(),
      position: Number(draft.position),
      status: draft.status,
      description: draft.description.trim() === "" ? null : draft.description.trim(),
      imageUrl: trimmedUrl === "" ? null : trimmedUrl,
      imagePublicId: draft.imagePublicId,
      icon: draft.icon,
    };

    startTransition(async () => {
      const result = draft.id
        ? await updateCategoryAction({ id: draft.id, ...payload })
        : await createCategoryAction(payload);
      if (!result.ok) {
        setFieldErrors(result.error.fields ?? {});
        setError(errorLine(result.error));
        return;
      }
      toast.success(draft.id ? "Categoría actualizada" : "Categoría creada");
      setDraft(null);
      load(draft.id ? page.page : 1);
    });
  };

  const toggleStatus = (category: CategoryRowDTO) => {
    if (pending) return;
    const nextStatus = category.status === "active" ? "hidden" : "active";
    startTransition(async () => {
      const result = await updateCategoryAction({ id: category.id, status: nextStatus });
      if (!result.ok) {
        setError(errorLine(result.error));
        return;
      }
      setError(null);
      setPage((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.id === category.id ? { ...item, status: nextStatus } : item,
        ),
      }));
      toast.success(nextStatus === "hidden" ? "Categoría oculta" : "Categoría visible");
    });
  };

  const toggleHomeFeatured = (category: CategoryRowDTO) => {
    if (pending) return;
    const nextFeatured = !category.isHomeFeatured;
    startTransition(async () => {
      const result = await updateCategoryAction({ id: category.id, isHomeFeatured: nextFeatured });
      if (!result.ok) {
        setError(errorLine(result.error));
        return;
      }
      setError(null);
      setPage((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.id === category.id ? { ...item, isHomeFeatured: nextFeatured } : item,
        ),
      }));
      toast.success(
        nextFeatured ? "Categoría destacada en el home" : "Categoría quitada del home",
      );
    });
  };

  const uploadFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !draft) return;
    setUploadError(null);
    if (!ALLOWED_TYPES.includes(file.type as (typeof ALLOWED_TYPES)[number])) {
      setUploadError("Formato no permitido: solo JPG, PNG, WebP o AVIF.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("La imagen supera 5 MB.");
      return;
    }
    setUploading(true);
    try {
      const signedResult = await signContentImageUploadAction({});
      if (!signedResult.ok) {
        if (signedResult.error.code === "IMAGE_UPLOAD_NOT_CONFIGURED") {
          setUploadError("Subida deshabilitada: falta configurar Cloudinary. Usá una URL https.");
        } else {
          setUploadError(
            `${signedResult.error.code}: ${defaultTitleForCode(signedResult.error.code)} · ref. ${signedResult.error.correlationId}`,
          );
        }
        return;
      }
      const sig = signedResult.data as {
        cloudName: string;
        apiKey: string;
        timestamp: number;
        signature: string;
        folder: string;
        allowedFormats: string;
        maxFileSize: number;
        transformation?: string;
      };
      const body = new FormData();
      body.set("file", file);
      body.set("api_key", sig.apiKey);
      body.set("timestamp", String(sig.timestamp));
      body.set("signature", sig.signature);
      body.set("folder", sig.folder);
      body.set("allowed_formats", sig.allowedFormats);
      body.set("max_file_size", String(sig.maxFileSize));
      if (sig.transformation) body.set("transformation", sig.transformation);

      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/image/upload`,
        { method: "POST", body },
      );
      const payload: unknown = await response.json();
      const secureUrl =
        typeof payload === "object" && payload !== null && "secure_url" in payload
          ? (payload as { secure_url?: unknown }).secure_url
          : undefined;
      const publicId =
        typeof payload === "object" && payload !== null && "public_id" in payload
          ? (payload as { public_id?: unknown }).public_id
          : undefined;
      if (!response.ok || typeof secureUrl !== "string" || !isHttpsImageUrl(secureUrl)) {
        setUploadError("No se pudo subir la imagen. Intentá de nuevo o pegá una URL https.");
        return;
      }
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              imageUrl: secureUrl,
              imagePublicId: typeof publicId === "string" ? publicId : prev.imagePublicId,
            }
          : prev,
      );
    } catch {
      setUploadError("Falló la subida de la imagen.");
    } finally {
      setUploading(false);
    }
  };

  const fieldError = (key: string) => (fieldErrors[key] ?? [])[0];

  return (
    <main data-testid="admin-categories" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Categorías</h1>
          <p className="text-sm text-muted tabular-nums">
            {page.total} categoría(s) · página {page.page} de {page.totalPages}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setDraft(EMPTY_DRAFT);
            setFieldErrors({});
            setUploadError(null);
            setError(null);
          }}
          className={ADMIN_CTA_CLASS}
          disabled={pending}
        >
          Nueva categoría
        </button>
      </header>

      {error ? <ConfigAlert tone="error">{error}</ConfigAlert> : null}

      {page.items.length > 0 ? (
        <>
          <div className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm">
            <table className="w-full min-w-[720px] text-left text-sm">
              <caption className="sr-only">Categorías del catálogo</caption>
              <thead className="border-b border-surface bg-bg/40 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Categoría y proveedor
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Descripción
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Home
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Estado
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Productos
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((category) => (
                  <tr key={category.id} className="border-b border-surface/80 last:border-0 align-middle">
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-2">
                        <CategoryIcon
                          id={categoryIconFromDb(category.icon) ?? categoryIconForSlug(category.slug, category.name)}
                          className="h-5 w-5 shrink-0 text-action-text"
                          title={CATEGORY_ICON_LABELS[
                            categoryIconFromDb(category.icon) ?? categoryIconForSlug(category.slug, category.name)
                          ]}
                        />
                        <span className="min-w-0">
                          <span className="block font-medium text-text">{category.name}</span>
                          <span className="block text-xs text-muted">{category.slug}</span>
                          <span className="block text-xs text-muted">{originLabel(category)}</span>
                        </span>
                      </span>
                    </td>
                    <td className="max-w-[14rem] px-3 py-2.5 text-muted">
                      <span className="line-clamp-2">
                        {category.description?.trim() ? category.description : "—"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleHomeFeatured(category)}
                        disabled={pending}
                        aria-pressed={category.isHomeFeatured}
                        aria-label={`Home: ${category.isHomeFeatured ? "Sí" : "No"}`}
                        className={`inline-flex min-h-7 min-w-10 cursor-pointer items-center justify-center rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-wait disabled:opacity-60 ${
                          category.isHomeFeatured
                            ? "border-action bg-bg text-action-text"
                            : "border-surface bg-bg text-muted"
                        }`}
                      >
                        {category.isHomeFeatured ? "Sí" : "No"}
                      </button>
                    </td>
                    <td className="px-3 py-3">
                      <StatusPill
                        status={category.status}
                        onClick={() => toggleStatus(category)}
                        pending={pending}
                      />
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-text">{category.productCount}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDraft(draftFromRow(category));
                            setFieldErrors({});
                            setUploadError(null);
                            setError(null);
                          }}
                          className={ADMIN_SECONDARY_CTA_CLASS}
                          disabled={pending}
                        >
                          Editar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={page.page <= 1 || pending}
              onClick={() => load(page.page - 1)}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Anterior
            </button>
            <button
              type="button"
              disabled={page.page >= page.totalPages || pending}
              onClick={() => load(page.page + 1)}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Siguiente
            </button>
          </div>
        </>
      ) : (
        <p className="rounded-xl bg-surface px-5 py-10 text-center text-sm text-muted shadow-elevate-sm">
          Sin categorías todavía.
        </p>
      )}

      {draft ? (
        <AdminDrawer
          open
          title={draft.id ? "Editar categoría" : "Nueva categoría"}
          onClose={() => setDraft(null)}
          testId="admin-category-drawer"
        >
          <form onSubmit={submit} className="space-y-4" aria-busy={pending || uploading}>
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Nombre
              <input
                value={draft.name}
                onChange={(event) => setDraft((prev) => (prev ? { ...prev, name: event.target.value } : prev))}
                maxLength={80}
                required
                className={ADMIN_INPUT_CLASS}
              />
              {fieldError("name") ? <span className="text-xs text-danger">Nombre inválido.</span> : null}
            </label>
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Slug
              <input
                value={draft.slug}
                onChange={(event) => setDraft((prev) => (prev ? { ...prev, slug: event.target.value } : prev))}
                maxLength={120}
                required
                placeholder="mi-categoria"
                className={ADMIN_INPUT_CLASS}
              />
              {fieldError("slug") ? (
                <span className="text-xs text-danger">Slug inválido (minúsculas, números y guiones).</span>
              ) : null}
            </label>
            <AdminCategoryIconPicker
              id="admin-category-icon"
              value={draft.icon}
              onChange={(icon) => {
                setDraft((prev) => (prev ? { ...prev, icon } : prev));
                setFieldErrors((prev) => {
                  if (!prev.icon) return prev;
                  const next = { ...prev };
                  delete next.icon;
                  return next;
                });
              }}
              error={fieldError("icon") ? "Elegí un ícono para la categoría." : undefined}
              disabled={pending || uploading}
            />
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                Posición
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={draft.position}
                  onChange={(event) =>
                    setDraft((prev) => (prev ? { ...prev, position: event.target.value } : prev))
                  }
                  className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                Estado
                <select
                  value={draft.status}
                  onChange={(event) =>
                    setDraft((prev) =>
                      prev ? { ...prev, status: event.target.value as Draft["status"] } : prev,
                    )
                  }
                  className={ADMIN_INPUT_CLASS}
                >
                  <option value="active">Activa</option>
                  <option value="hidden">Oculta</option>
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
              Descripción
              <textarea
                value={draft.description}
                onChange={(event) =>
                  setDraft((prev) => (prev ? { ...prev, description: event.target.value } : prev))
                }
                maxLength={2000}
                rows={4}
                className={`${ADMIN_INPUT_CLASS} min-h-[6rem] resize-y`}
              />
              {fieldError("description") ? (
                <span className="text-xs text-danger">Descripción inválida.</span>
              ) : null}
            </label>
            <fieldset className="space-y-3 rounded-lg border border-surface p-3">
              <legend className="px-1 text-xs font-medium uppercase tracking-wide text-muted">
                Imagen
              </legend>
              <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                URL https
                <input
                  type="url"
                  value={draft.imageUrl}
                  onChange={(event) =>
                    setDraft((prev) =>
                      prev ? { ...prev, imageUrl: event.target.value, imagePublicId: null } : prev,
                    )
                  }
                  placeholder="https://…"
                  maxLength={500}
                  className={ADMIN_INPUT_CLASS}
                />
                {fieldError("imageUrl") ? (
                  <span className="text-xs text-danger">URL https inválida (máx. 500).</span>
                ) : null}
              </label>
              <div>
                <label
                  htmlFor="admin-category-image-file"
                  className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border border-dashed border-surface bg-bg px-4 py-2.5 text-sm font-medium text-text motion-safe:transition-[border-color,background-color] motion-safe:duration-150 motion-safe:ease-out hover:border-action/50 hover:bg-surface/60 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-action ${
                    uploading || pending ? "pointer-events-none opacity-50" : "cursor-pointer"
                  }`}
                >
                  <AdminUploadIcon className="h-4 w-4" />
                  <span>{uploading ? "Subiendo…" : "Subir a Cloudinary"}</span>
                  <input
                    id="admin-category-image-file"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    disabled={uploading || pending}
                    onChange={uploadFile}
                    className="sr-only"
                  />
                </label>
                <p className="mt-1.5 text-xs text-muted">
                  JPG, PNG, WebP o AVIF hasta 5 MB. Al subir se guarda la URL segura en la categoría.
                </p>
              </div>
              {draft.imageUrl ? (
                <div className="flex flex-wrap items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={draft.imageUrl}
                    alt="Vista previa"
                    width={96}
                    height={96}
                    className="h-24 w-24 rounded-lg border border-surface bg-bg object-contain"
                  />
                  <button
                    type="button"
                    className={ADMIN_SECONDARY_CTA_CLASS}
                    onClick={() =>
                      setDraft((prev) =>
                        prev ? { ...prev, imageUrl: "", imagePublicId: null } : prev,
                      )
                    }
                    disabled={pending || uploading}
                  >
                    Quitar imagen
                  </button>
                </div>
              ) : null}
              {uploadError ? (
                <p role="alert" className="text-xs text-danger">
                  {uploadError}
                </p>
              ) : null}
            </fieldset>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className={ADMIN_SECONDARY_CTA_CLASS}
                disabled={pending || uploading}
              >
                Cancelar
              </button>
              <button type="submit" className={ADMIN_CTA_CLASS} disabled={pending || uploading}>
                {pending ? "Guardando…" : "Guardar categoría"}
              </button>
            </div>
          </form>
        </AdminDrawer>
      ) : null}
    </main>
  );
}
