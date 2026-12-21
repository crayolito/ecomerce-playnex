import Link from "next/link";
import type { ProductRowDTO } from "../data/catalog-admin-ops";
import { ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";

function StatusPill({ status }: { status: "active" | "hidden" }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${
        status === "active" ? "border border-action bg-bg text-action-text" : "bg-bg text-muted"
      }`}
    >
      {status === "active" ? "Activo" : "Oculto"}
    </span>
  );
}

/**
 * Tabla de productos del listado real (AC-PROD-01/11): imagen del producto (o
 * portada de categoría como fallback), título+slug, categoría, variantes, estado,
 * destacado y acciones. Sin precio ni proveedor.
 */
export function AdminProductsTable({
  items,
  editHref,
  onArchive,
}: {
  items: ProductRowDTO[];
  editHref: (row: ProductRowDTO) => string;
  onArchive: (row: ProductRowDTO) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm">
      <table className="w-full min-w-[760px] text-left text-sm">
        <caption className="sr-only">Productos con los filtros aplicados</caption>
        <thead className="border-b border-surface bg-bg/40 text-xs uppercase tracking-wide text-muted">
          <tr>
            <th scope="col" className="px-3 py-3 font-medium">Imagen</th>
            <th scope="col" className="px-3 py-3 font-medium">Producto</th>
            <th scope="col" className="px-3 py-3 font-medium">Categoría</th>
            <th scope="col" className="px-3 py-3 font-medium">Variantes</th>
            <th scope="col" className="px-3 py-3 font-medium">Stock</th>
            <th scope="col" className="px-3 py-3 font-medium">Estado</th>
            <th scope="col" className="px-3 py-3 font-medium">Destacado</th>
            <th scope="col" className="px-3 py-3 font-medium">Acciones</th>
          </tr>
        </thead>
        <tbody>
          {items.map((row) => {
            const thumbnailSrc = row.productImageSrc ?? row.coverSrc;
            return (
            <tr key={row.id} className="border-b border-surface/80 last:border-0 align-middle">
              <td className="px-3 py-3">
                {thumbnailSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumbnailSrc}
                    alt={row.title}
                    width={40}
                    height={40}
                    className="h-10 w-10 rounded-lg bg-bg object-cover"
                  />
                ) : (
                  <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-lg bg-bg text-xs text-muted">
                    —
                  </span>
                )}
              </td>
              <td className="px-3 py-3">
                <span className="block font-medium text-text">{row.title}</span>
                <span className="block text-xs text-muted">{row.slug}</span>
              </td>
              <td className="px-3 py-2.5 text-text">{row.categoryName ?? "Sin categoría"}</td>
              <td className="px-3 py-2.5 tabular-nums text-text">{row.variantCount}</td>
              <td className="px-3 py-2.5 tabular-nums text-text">
                {row.stockAvailable === null ? "—" : row.stockAvailable}
              </td>
              <td className="px-3 py-3"><StatusPill status={row.status} /></td>
              <td className="px-3 py-2.5 text-text">{row.isFeatured ? "Sí" : "—"}</td>
              <td className="px-3 py-3">
                <div className="flex flex-wrap gap-2">
                  <Link href={editHref(row)} className={ADMIN_SECONDARY_CTA_CLASS}>
                    Editar
                  </Link>
                  <button type="button" onClick={() => onArchive(row)} className={ADMIN_SECONDARY_CTA_CLASS}>
                    Archivar
                  </button>
                </div>
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
