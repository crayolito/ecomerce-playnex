"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { BadgeCheckIcon, BadgeXIcon, StatusBadge } from "@/features/account";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "@/features/admin";
import type { ProviderDetailView as View } from "../application/admin-provider-detail";
import type { ProviderCatalogItem } from "../data/provider-catalog";
import { importProviderProductsAction } from "../actions/import-provider-products";
import { publishProviderProductAction } from "../actions/publish-provider-product";
import { money } from "./admin-provider-card";
import { ProviderVariantDetailDrawer } from "./provider-variant-detail-drawer";
import {
  actionErrorMessage,
  importSummaryText,
  validationReasonCopy,
  type ResultState,
} from "./provider-detail-copy";

/**
 * AC-CAT-2, AC-CAT-3/4, AC-PAN-2 — catálogo del proveedor con filtros
 * **server-side** (el form es GET: cada filtro viaja en la URL y se pagina con
 * keyset), selección para importar a una categoría local y publicación de los
 * productos vinculados que ya cumplen la validación vigente.
 */
export function ProviderCatalogPanel({
  view,
  onResult,
}: {
  view: View;
  onResult: (state: ResultState) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<string[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [detailItem, setDetailItem] = useState<ProviderCatalogItem | null>(null);
  const { account, catalog, filters, credits } = view;

  const selectableIds = useMemo(() => catalog.items.map((item) => item.externalPriceId), [catalog.items]);
  const categoryNames = useMemo(
    () => new Map(view.categories.map((category) => [category.externalId, category.name])),
    [view.categories],
  );
  const allSelected = selectableIds.length > 0 && selected.length === selectableIds.length;
  const canImport = selected.length > 0 && categoryId !== "" && !pending;

  const toggle = (externalPriceId: string) => {
    setSelected((current) =>
      current.includes(externalPriceId)
        ? current.filter((id) => id !== externalPriceId)
        : [...current, externalPriceId],
    );
  };

  const importSelection = () => {
    startTransition(async () => {
      const response = await importProviderProductsAction({
        provider: account.provider,
        categoryId,
        externalPriceIds: selected,
      });
      if (!response.ok) {
        onResult({ tone: "error", text: actionErrorMessage(response.error.code, response.error.correlationId) });
        return;
      }
      const { imported, skipped } = response.data;
      onResult({
        tone: imported.length > 0 ? "ok" : "error",
        text: importSummaryText({ imported, skipped }),
      });
      setSelected([]);
      router.refresh();
    });
  };

  const publish = (productId: string) => {
    startTransition(async () => {
      const response = await publishProviderProductAction({ provider: account.provider, productId });
      if (!response.ok) {
        onResult({ tone: "error", text: actionErrorMessage(response.error.code, response.error.correlationId) });
        return;
      }
      onResult({ tone: "ok", text: "Producto publicado." });
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <form method="get" className="flex flex-wrap items-end gap-2 rounded-xl border border-surface bg-bg p-3">
        <input type="hidden" name="tab" value="catalogo" />
        <label className="flex flex-col gap-1 text-xs text-muted">
          Buscar
          <input
            name="q"
            defaultValue={filters.search ?? ""}
            className={`${ADMIN_INPUT_CLASS} w-52`}
            placeholder="título o id"
            aria-label="Buscar en el catálogo del proveedor"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Categoría del proveedor
          <select
            name="category"
            defaultValue={filters.categoryExternalId ?? ""}
            className={`${ADMIN_INPUT_CLASS} w-52`}
            aria-label="Categoría del proveedor"
          >
            <option value="">Todas</option>
            {view.categories.map((category) => (
              <option key={category.externalId} value={category.externalId}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Validación
          <select
            name="validation"
            defaultValue={filters.validation}
            className={`${ADMIN_INPUT_CLASS} w-40`}
            aria-label="Estado de validación"
          >
            <option value="all">Todas</option>
            <option value="valid">Válidas</option>
            <option value="invalid">Inválidas</option>
            <option value="pending">Pendientes</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Stock
          <select
            name="stock"
            defaultValue={filters.stock}
            className={`${ADMIN_INPUT_CLASS} w-36`}
            aria-label="Stock del ítem"
          >
            <option value="all">Todos</option>
            <option value="in">Con stock</option>
            <option value="out">Sin stock</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Costo desde
          <input
            name="minPrice"
            inputMode="decimal"
            defaultValue={filters.minPrice ?? ""}
            className={`${ADMIN_INPUT_CLASS} w-28`}
            aria-label="Costo mínimo"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Costo hasta
          <input
            name="maxPrice"
            inputMode="decimal"
            defaultValue={filters.maxPrice ?? ""}
            className={`${ADMIN_INPUT_CLASS} w-28`}
            aria-label="Costo máximo"
          />
        </label>
        <button type="submit" className={ADMIN_SECONDARY_CTA_CLASS}>
          Filtrar
        </button>
        <a
          className="text-sm text-muted underline-offset-2 hover:text-text hover:underline"
          href={`/admin/proveedores/${account.provider}?tab=catalogo`}
        >
          Limpiar
        </a>
      </form>

      <p className="text-xs text-muted">
        {catalog.total} ítems con estos filtros · esta página muestra {catalog.items.length}
        {credits ? " · el costo está en créditos y el saldo se descuenta por plan" : " · stock por precio"}
      </p>

      {catalog.items.length === 0 ? (
        <p className="rounded-xl border border-surface bg-bg p-6 text-sm text-muted">
          No hay ítems que cumplan los filtros. Traé el catálogo con “Sincronizar ahora” o ampliá la búsqueda.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm">
          <table className="w-full min-w-3xl border-collapse text-sm" data-testid="provider-catalog-table">
            <caption className="sr-only">Catálogo del proveedor {account.displayName}</caption>
            <thead className="border-b border-surface bg-bg/40 text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="w-10 p-2">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() =>
                      setSelected(allSelected ? [] : selectableIds)
                    }
                    aria-label="Seleccionar todos los ítems de la página"
                  />
                </th>
                <th scope="col" className="p-2">Ítem</th>
                <th scope="col" className="p-2">{credits ? "Plan" : "Stock"}</th>
                <th scope="col" className="p-2">Costo</th>
                <th scope="col" className="p-2">Validación</th>
                <th scope="col" className="p-2">Vinculado</th>
                <th scope="col" className="p-2">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {catalog.items.map((item) => (
                <CatalogRow
                  key={item.id}
                  item={item}
                  categoryNames={categoryNames}
                  credits={credits}
                  checked={selected.includes(item.externalPriceId)}
                  onToggle={() => toggle(item.externalPriceId)}
                  onPublish={publish}
                  onOpenDetail={setDetailItem}
                  pending={pending}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted">
          {selected.length} seleccionados
        </span>
        <div className="flex items-center gap-2">
          <a
            aria-disabled={!filters.cursor}
            className={`${ADMIN_SECONDARY_CTA_CLASS} ${filters.cursor ? "" : "pointer-events-none opacity-40"}`}
            href={pageHref(account.provider, filters, null)}
          >
            Primera página
          </a>
          <a
            aria-disabled={!catalog.nextCursor}
            className={`${ADMIN_SECONDARY_CTA_CLASS} ${catalog.nextCursor ? "" : "pointer-events-none opacity-40"}`}
            href={pageHref(account.provider, filters, catalog.nextCursor)}
          >
            Siguiente
          </a>
        </div>
      </div>

      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-surface bg-bg p-4">
        <label className="flex flex-col gap-1 text-xs text-muted">
          Categoría local para lo importado
          <select
            className={`${ADMIN_INPUT_CLASS} w-64`}
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
            aria-label="Categoría local para los productos importados"
          >
            <option value="">Elegí una categoría</option>
            {view.localCategories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={ADMIN_CTA_CLASS}
          disabled={!canImport}
          onClick={importSelection}
        >
          Importar seleccionados
        </button>
        <p className="text-xs text-muted">
          Nacen ocultos y marcados como nuevos; los ítems inválidos se omiten con su motivo.
        </p>
      </section>

      <ProviderVariantDetailDrawer
        provider={account.provider}
        item={detailItem}
        credits={credits}
        onClose={() => setDetailItem(null)}
      />
    </div>
  );
}

function CatalogRow({
  item,
  categoryNames,
  credits,
  checked,
  onToggle,
  onPublish,
  onOpenDetail,
  pending,
}: {
  item: ProviderCatalogItem;
  categoryNames: Map<string, string | null>;
  credits: boolean;
  checked: boolean;
  onToggle: () => void;
  onPublish: (productId: string) => void;
  onOpenDetail: (item: ProviderCatalogItem) => void;
  pending: boolean;
}) {
  const publishable =
    item.linkedProductIds.length > 0 && item.validationStatus === "valid" && item.isActive && !item.missingSince;
  const publishHint = !item.isActive
    ? "El ítem no está activo en el espejo"
    : item.missingSince
      ? "El ítem falta en la última sincronización"
      : item.validationStatus !== "valid"
        ? "El ítem no cumple el formato pedido"
        : item.linkedProductIds.length === 0
          ? "Vinculá el plan a una variante para publicar"
          : "Publicar el producto local";

  return (
    <tr className="border-b border-surface/80 last:border-0 align-top">
      <td className="p-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          aria-label={`Seleccionar ${item.externalTitle ?? item.externalPriceId}`}
        />
      </td>
      <td className="p-2">
        <span className="block text-text">{item.externalTitle ?? item.externalPriceId}</span>
        <span className="block font-mono text-xs text-muted">{item.externalPriceId}</span>
        {item.categoryExternalIds.length > 0 ? (
          <span className="mt-1 flex flex-wrap gap-1">
            {item.categoryExternalIds.map((id) => (
              <span
                key={id}
                className="rounded-full border border-surface px-2 text-[11px] text-muted"
                title={id}
              >
                {categoryNames.get(id) ?? id}
              </span>
            ))}
          </span>
        ) : null}
      </td>
      <td className="p-2 tabular-nums text-text">
        {credits ? (
          <span className="text-xs text-muted">{item.externalProductId ?? "plan"}</span>
        ) : item.stock === null ? (
          "—"
        ) : (
          item.stock
        )}
      </td>
      <td className="p-2 tabular-nums text-text">
        {money(item.costSourceAmount ?? item.cost, item.costSourceCurrency ?? (credits ? "CREDITS" : "USD"))}
      </td>
      <td className="p-2">
        {item.validationStatus === "valid" ? (
          <StatusBadge label="Válido" tone="success" icon={<BadgeCheckIcon />} />
        ) : item.validationStatus === "pending" ? (
          <StatusBadge label="Pendiente" tone="muted" icon={<BadgeXIcon />} />
        ) : (
          <>
            <StatusBadge label="Inválido" tone="danger" icon={<BadgeXIcon />} />
            {item.validationReasons.length > 0 ? (
              <ul className="mt-1 list-disc pl-4 text-xs text-muted">
                {item.validationReasons.map((reason) => (
                  <li key={`${reason.code}:${reason.field}`}>{validationReasonCopy(reason.code)}</li>
                ))}
              </ul>
            ) : null}
          </>
        )}
        {item.missingSince ? <span className="mt-1 block text-xs text-danger">faltante</span> : null}
      </td>
      <td className="p-2">
        {item.linkedProductIds.length > 0 ? (
          <div className="flex flex-col gap-1">
            <span className="text-xs text-success" data-testid="catalog-linked">
              {item.linkedProductIds.length} producto(s)
            </span>
            <button
              type="button"
              className={ADMIN_SECONDARY_CTA_CLASS}
              disabled={!publishable || pending}
              onClick={() => onPublish(item.linkedProductIds[0] as string)}
              title={publishHint}
            >
              Publicar
            </button>
          </div>
        ) : (
          <span className="text-xs text-muted">sin vincular</span>
        )}
      </td>
      <td className="p-2">
        <button
          type="button"
          className={ADMIN_SECONDARY_CTA_CLASS}
          onClick={() => onOpenDetail(item)}
          aria-label={`Ver detalle de ${item.externalTitle ?? item.externalPriceId}`}
        >
          Ver detalle
        </button>
      </td>
    </tr>
  );
}

/** URL de la misma vista con otro cursor (o sin cursor = primera página). */
function pageHref(
  provider: string,
  filters: View["filters"],
  cursor: string | null,
): string {
  const params = new URLSearchParams();
  params.set("tab", "catalogo");
  if (filters.categoryExternalId) params.set("category", filters.categoryExternalId);
  if (filters.search) params.set("q", filters.search);
  if (filters.minPrice) params.set("minPrice", filters.minPrice);
  if (filters.maxPrice) params.set("maxPrice", filters.maxPrice);
  if (filters.stock && filters.stock !== "all") params.set("stock", filters.stock);
  if (filters.validation && filters.validation !== "all") params.set("validation", filters.validation);
  if (cursor) params.set("cursor", cursor);
  return `/admin/proveedores/${provider}?${params.toString()}`;
}
