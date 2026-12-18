"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { createContentPageAction } from "../actions/content-pages";
import type { ContentPageListDTO, ContentPageStatusLabel } from "../lib/content-page-types";
import {
  ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_LINK_CLASS, ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { slugifyTitle } from "../lib/content-page-slug";
import { ConfigAlert } from "./admin-config-cards";

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("es-BO", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

function statusTone(label: ContentPageStatusLabel): string {
  if (label === "Publicada") return "border border-action bg-bg text-action-text";
  if (label === "Cambios sin publicar") return "bg-surface text-text";
  return "bg-bg text-muted";
}

/** Listado `/admin/paginas` (AC-PG-23): alta simple, tabla responsive y paginación 20. */
export function AdminContentPagesView({ initial }: { initial: ContentPageListDTO }) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [pending, startTransition] = useTransition();
  const totalPages = Math.max(1, Math.ceil(initial.total / initial.pageSize));

  const goPage = (page: number) => {
    router.push(page <= 1 ? "/admin/paginas" : `/admin/paginas?page=${page}`);
  };

  const submit = () => {
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await createContentPageAction({ title, slug });
      if (!result.ok) {
        setError(errorLine(result.error));
        setFieldErrors(result.error.fields ?? {});
        return;
      }
      router.push(`/admin/paginas/${result.data.id}`);
    });
  };

  return (
    <main data-testid="admin-paginas" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Páginas</h1>
          <p className="text-sm text-muted tabular-nums">
            {initial.total} página(s) · página {initial.page} de {totalPages}
          </p>
        </div>
        <button type="button" className={ADMIN_CTA_CLASS} onClick={() => setShowForm((open) => !open)}
          aria-expanded={showForm}>
          Nueva página
        </button>
      </header>

      {error ? (
        <ConfigAlert tone="error">
          {error}
          {fieldErrors.slug ? <span className="block">Slug: {fieldErrors.slug.join(", ")}</span> : null}
          {fieldErrors.title ? <span className="block">Título: {fieldErrors.title.join(", ")}</span> : null}
        </ConfigAlert>
      ) : null}

      {showForm ? (
        <section className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5" aria-label="Nueva página">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm font-medium text-text">
              Título
              <input className={ADMIN_INPUT_CLASS} value={title} maxLength={200}
                onChange={(event) => setTitle(event.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium text-text">
              Slug
              <input className={ADMIN_INPUT_CLASS} value={slug} maxLength={80}
                onChange={(event) => setSlug(event.target.value)} />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={ADMIN_SECONDARY_CTA_CLASS}
              onClick={() => setSlug(slugifyTitle(title))}>
              Generar desde el título
            </button>
            <button type="button" className={ADMIN_CTA_CLASS} disabled={pending} onClick={submit}>
              Crear borrador
            </button>
          </div>
        </section>
      ) : null}

      {initial.items.length === 0 ? (
        <p className="rounded-xl bg-surface px-5 py-10 text-center text-sm text-muted shadow-elevate-sm">
          Todavía no hay páginas. Creá la primera con “Nueva página”.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-surface bg-bg/40 text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-3 font-medium">Título</th>
                <th className="px-3 py-3 font-medium">Slug</th>
                <th className="px-3 py-3 font-medium">Estado</th>
                <th className="px-3 py-3 font-medium">Versión</th>
                <th className="px-3 py-3 font-medium">Actualizada</th>
                <th className="px-3 py-3 font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {initial.items.map((item) => (
                <tr key={item.id} className="border-b border-surface/80 last:border-0 align-middle">
                  <td className="px-3 py-3 font-medium text-text">{item.title}</td>
                  <td className="px-3 py-3 text-muted">{item.slug}</td>
                  <td className="px-3 py-3">
                    <span className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${statusTone(item.statusLabel)}`}>
                      {item.statusLabel}
                    </span>
                  </td>
                  <td className="px-3 py-3 tabular-nums text-text">{item.version}</td>
                  <td className="px-3 py-3 tabular-nums text-muted">{formatDate(item.updatedAt)}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-3">
                      <Link href={`/admin/paginas/${item.id}`} className={ADMIN_LINK_CLASS}
                        aria-label={`Editar ${item.title}`}>
                        Editar
                      </Link>
                      <Link href={`/admin-preview/${item.id}`} className={ADMIN_LINK_CLASS}
                        aria-label={`Ver ${item.title}`}>
                        Ver
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" className={ADMIN_SECONDARY_CTA_CLASS} disabled={initial.page <= 1}
          onClick={() => goPage(initial.page - 1)}>
          Anterior
        </button>
        <button type="button" className={ADMIN_SECONDARY_CTA_CLASS} disabled={initial.page >= totalPages}
          onClick={() => goPage(initial.page + 1)}>
          Siguiente
        </button>
      </div>
    </main>
  );
}
