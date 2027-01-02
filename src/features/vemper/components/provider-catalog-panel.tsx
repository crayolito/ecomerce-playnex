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

const TABLE_ACTION_CLASS =
  "inline-flex min-h-9 items-center justify-center rounded-lg border border-surface bg-bg px-3 py-1.5 text-xs font-medium text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40";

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
    <div className="flex flex-col gap-5">
      <section className="rounded-xl border border-surface bg-bg p-4 sm:p-5" aria-labelledby="catalog-filters-heading">
        <div className="space-y-1">
          <h2 id="catalog-filters-heading" className="text-base font-semibold text-text">
            Filtrar el catálogo
          </h2>
          <p className="text-xs text-muted">
            Los filtros se aplican en el servidor y quedan en la URL para poder compartir o recargar la búsqueda.
          </p>
        </div>
        <form method="get" className="mt-4 flex flex-col gap-4">
          <input type="hidden" name="tab" value="catalogo" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            <label className="flex flex-col gap-1 text-xs text-muted sm:col-span-2 lg:col-span-2 xl:col-span-2">
              Buscar
              <input
                name="q"
                defaultValue={filters.search ?? ""}
                className={ADMIN_INPUT_CLASS}
                placeholder="Título o ID externo"
                aria-label="Buscar en el catálogo del proveedor"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted sm:col-span-2 lg:col-span-2 xl:col-span-2">
              Categoría del proveedor
              <select
                name="category"
                defaultValue={filters.categoryExternalId ?? ""}
                className={ADMIN_INPUT_CLASS}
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
                className={ADMIN_INPUT_CLASS}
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
                className={ADMIN_INPUT_CLASS}
                aria-label="Stock del ítem"
              >
                <option value="all">Todos</option>
                <option value="in">Con stock</option>
                <option value="out">Sin stock</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-xs text-muted">
                Costo desde
                <input
                  name="minPrice"
                  inputMode="decimal"
                  defaultValue={filters.minPrice ?? ""}
                  className={ADMIN_INPUT_CLASS}
                  aria-label="Costo mínimo"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                Costo hasta
                <input
                  name="maxPrice"
                  inputMode="decimal"
                  defaultValue={filters.maxPrice ?? ""}
                  className={ADMIN_INPUT_CLASS}
                  aria-label="Costo máximo"
                />
              </label>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={ADMIN_CTA_CLASS}>
              Aplicar filtros
            </button>
            <a
              className={`${ADMIN_SECONDARY_CTA_CLASS} w-auto`}
              href={`/admin/proveedores/${account.provider}?tab=catalogo`}
            >
              Limpiar
            </a>
          </div>
        </form>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <p>
          <span className="font-medium text-text">{catalog.total}</span> ítems con estos filtros · esta página muestra{" "}
          <span className="font-medium text-text">{catalog.items.length}</span>
          {credits ? " · el costo está en créditos y el saldo se descuenta por plan" : " · stock por precio"}
        </p>
        <span className="rounded-full border border-surface bg-bg px-3 py-1 tabular-nums">
          {selected.length} seleccionados
        </span>
      </div>

      {catalog.items.length === 0 ? (
        <p className="rounded-xl border border-surface bg-bg p-6 text-sm text-muted">
          No hay ítems que cumplan los filtros. Traé el catálogo con “Sincronizar ahora” o ampliá la búsqueda.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-surface bg-surface shadow-elevate-sm">
          <table className="w-full min-w-[56rem] border-collapse text-sm" data-testid="provider-catalog-table">
            <caption className="sr-only">Catálogo del proveedor {account.displayName}</caption>
            <thead className="border-b border-surface bg-bg/50 text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="w-10 px-3 py-3 text-center">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() =>
                      setSelected(allSelected ? [] : selectableIds)
                    }
                    aria-label="Seleccionar todos los ítems de la página"
                    className="h-4 w-4 accent-action"
                  />
                </th>
                <th scope="col" className="px-3 py-3 font-medium">Ítem</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">{credits ? "Plan" : "Stock"}</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">Costo</th>
                <th scope="col" className="px-3 py-3 font-medium">Validación</th>
                <th scope="col" className="px-3 py-3 font-medium">Vinculado</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">Acciones</th>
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

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-surface bg-surface px-4 py-3 text-sm">
        <span className="text-xs text-muted">
          {selected.length} seleccionados en esta página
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

      <section
        className="rounded-xl border border-action/40 bg-action/5 p-4 sm:p-5"
        aria-labelledby="catalog-import-heading"
        data-testid="provider-catalog-import"
      >
        <div className="space-y-1">
          <h2 id="catalog-import-heading" className="text-base font-semibold text-text">
            Importar ítems seleccionados a productos de tu tienda
          </h2>
          <p className="text-xs text-muted">
            Marcá arriba los ítems que querés vender, elegí a qué categoría de <strong>tu tienda</strong> van a
            pertenecer y presioná «Importar seleccionados». Se crean como productos locales nuevos y ocultos; los
            ítems inválidos se omiten con su motivo.
          </p>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="flex min-w-[16rem] flex-col gap-1 text-xs text-muted">
            Categoría local para lo importado
            <select
              className={ADMIN_INPUT_CLASS}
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
          {selected.length > 0 ? (
            <button
              type="button"
              className={ADMIN_SECONDARY_CTA_CLASS}
              disabled={pending}
              onClick={() => setSelected([])}
            >
              Quitar selección ({selected.length})
            </button>
          ) : null}
        </div>
        <p className="mt-3 text-xs text-muted">
          {selected.length === 0
            ? "Todavía no marcaste ningún ítem en la tabla."
            : categoryId === ""
              ? `Tenés ${selected.length} ítem(s) marcados; falta elegir la categoría local para importarlos.`
              : `Listo para importar ${selected.length} ítem(s) a la categoría elegida.`}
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
    <tr className="border-b border-surface/80 align-top transition-colors last:border-0 hover:bg-bg/30">
      <td className="px-3 py-3 text-center align-middle">
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          aria-label={`Seleccionar ${item.externalTitle ?? item.externalPriceId}`}
          className="h-4 w-4 accent-action"
        />
      </td>
      <td className="px-3 py-3">
        <span className="block font-medium text-text">{item.externalTitle ?? item.externalPriceId}</span>
        <span className="block font-mono text-[11px] text-muted">{item.externalPriceId}</span>
        {item.categoryExternalIds.length > 0 ? (
          <span className="mt-1 flex flex-wrap gap-1">
            {item.categoryExternalIds.map((id) => (
              <span
                key={id}
                className="rounded-full border border-surface bg-bg px-2 py-0.5 text-[11px] text-muted"
                title={id}
              >
                {categoryNames.get(id) ?? id}
              </span>
            ))}
          </span>
        ) : null}
      </td>
      <td className="px-3 py-3 text-right tabular-nums text-text">
        {credits ? (
          <span className="text-xs text-muted">{item.externalProductId ?? "plan"}</span>
        ) : item.stock === null ? (
          "—"
        ) : (
          item.stock
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-text">
        {money(item.costSourceAmount ?? item.cost, item.costSourceCurrency ?? (credits ? "CREDITS" : "USD"))}
      </td>
      <td className="px-3 py-3">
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
      <td className="px-3 py-3">
        {item.linkedProductIds.length > 0 ? (
          <div className="flex flex-col items-start gap-1.5">
            <span className="text-xs text-success" data-testid="catalog-linked">
              {item.linkedProductIds.length} producto(s)
            </span>
            <button
              type="button"
              className={TABLE_ACTION_CLASS}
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
      <td className="px-3 py-3 text-right">
        <button
          type="button"
          className={TABLE_ACTION_CLASS}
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
