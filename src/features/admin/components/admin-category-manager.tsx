"use client";

import { useState, useTransition, type FormEvent } from "react";
import { AlertModal } from "@/components/alert-modal";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import {
  createCategoryAction,
  deleteCategoryAction,
  listCategoriesAction,
  updateCategoryAction,
} from "../actions/category-actions";
import type { AdminPage, CategoryRowDTO } from "../data/catalog-admin-ops";
import type { CategoryIconId } from "../../../../data/home-editable.types";
import { categoryIconFromDb, categoryIconForSlug } from "../../shop-home/lib/category-icons";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { AdminCategoryIconPicker } from "./admin-category-icon-picker";
import { ConfigAlert } from "./admin-config-cards";
import { AdminDrawer } from "./admin-drawer";

type Draft = {
  id: string | null;
  name: string;
  slug: string;
  position: string;
  status: "active" | "hidden";
  icon: CategoryIconId | "";
};

const EMPTY_DRAFT: Draft = { id: null, name: "", slug: "", position: "0", status: "active", icon: "" };

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

/**
 * Drawer embebido histórico (AC-PROD-10/13). La sección canónica es
 * `/admin/categorias` (`AdminCategoriesView`); este manager queda por si un
 * flujo embebido lo reutiliza.
 */
export function AdminCategoryManager({
  initial,
  onClose,
}: {
  initial: AdminPage<CategoryRowDTO>;
  onClose: () => void;
}) {
  const [page, setPage] = useState(initial);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CategoryRowDTO | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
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

  const confirmDelete = () => {
    if (!deleteTarget) return;
    startTransition(async () => {
      const result = await deleteCategoryAction({ id: deleteTarget.id });
      if (!result.ok) {
        setError(errorLine(result.error));
        setDeleteTarget(null);
        return;
      }
      toast.success("Categoría archivada");
      setDeleteTarget(null);
      load(page.page);
    });
  };

  const fieldError = (key: string) => (fieldErrors[key] ?? [])[0];

  return (
    <AdminDrawer open title="Categorías" onClose={onClose} testId="admin-categories-drawer">
      <section className="space-y-4" aria-busy={pending}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted tabular-nums">
            {page.total} categoría(s) · página {page.page} de {page.totalPages}
          </p>
          <button type="button" onClick={() => setDraft(EMPTY_DRAFT)} className={ADMIN_CTA_CLASS} disabled={pending}>
            Nueva categoría
          </button>
        </div>

        {error ? <ConfigAlert tone="error">{error}</ConfigAlert> : null}

        {page.items.length === 0 ? (
          <p className="text-sm text-muted">Sin categorías todavía.</p>
        ) : (
          <ul className="space-y-2">
            {page.items.map((category) => (
              <li key={category.id} className="rounded-lg border border-surface bg-bg px-3 py-2.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-medium text-text">{category.name}</span>{" "}
                    <span className="text-xs text-muted">{category.slug}</span>
                    <span className="ml-2 text-xs text-muted">
                      {category.status === "active" ? "Activa" : "Oculta"} · pos. {category.position} ·{" "}
                      {category.productCount} producto(s)
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          id: category.id,
                          name: category.name,
                          slug: category.slug,
                          position: String(category.position),
                          status: category.status,
                          icon: categoryIconFromDb(category.icon) ?? categoryIconForSlug(category.slug, category.name),
                        })
                      }
                      className={ADMIN_SECONDARY_CTA_CLASS}
                      disabled={pending}
                    >
                      Editar
                    </button>
                    <button type="button" onClick={() => setDeleteTarget(category)} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
                      Archivar
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={page.page <= 1 || pending} onClick={() => load(page.page - 1)} className={ADMIN_SECONDARY_CTA_CLASS}>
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

        {draft ? (
          <form onSubmit={submit} className="space-y-3 rounded-lg border border-surface bg-bg p-3">
            <h3 className="text-sm font-semibold text-text">{draft.id ? "Editar categoría" : "Nueva categoría"}</h3>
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
              {fieldError("slug") ? <span className="text-xs text-danger">Slug inválido (minúsculas, números y guiones).</span> : null}
            </label>
            <AdminCategoryIconPicker
              id="admin-category-manager-icon"
              value={draft.icon}
              onChange={(icon) => setDraft((prev) => (prev ? { ...prev, icon } : prev))}
              error={fieldError("icon") ? "Elegí un ícono para la categoría." : undefined}
              disabled={pending}
            />
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                Posición
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={draft.position}
                  onChange={(event) => setDraft((prev) => (prev ? { ...prev, position: event.target.value } : prev))}
                  className={`${ADMIN_INPUT_CLASS} tabular-nums`}
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
                Estado
                <select
                  value={draft.status}
                  onChange={(event) =>
                    setDraft((prev) => (prev ? { ...prev, status: event.target.value as Draft["status"] } : prev))
                  }
                  className={ADMIN_INPUT_CLASS}
                >
                  <option value="active">Activa</option>
                  <option value="hidden">Oculta</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} className={ADMIN_SECONDARY_CTA_CLASS} disabled={pending}>
                Cancelar
              </button>
              <button type="submit" className={ADMIN_CTA_CLASS} disabled={pending}>
                {pending ? "Guardando…" : "Guardar categoría"}
              </button>
            </div>
          </form>
        ) : null}
      </section>

      <AlertModal
        open={deleteTarget !== null}
        title="Archivar categoría"
        description={
          (deleteTarget?.productCount ?? 0) > 0
            ? `Se archiva “${deleteTarget?.name ?? ""}”. ${deleteTarget?.productCount} producto(s) quedarán sin categoría (soft-delete).`
            : `Se archiva “${deleteTarget?.name ?? ""}” (soft-delete).`
        }
        confirmLabel="Archivar"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </AdminDrawer>
  );
}
