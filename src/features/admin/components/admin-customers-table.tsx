import type { CustomerRole, CustomerRowDTO, CustomerStatus } from "../application/list-customers";
import { ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";

const ROLE_LABEL: Record<CustomerRole, string> = {
  customer: "Cliente",
  reseller: "Revendedor",
  admin: "Admin",
};

/** Timestamp determinista (UTC): el mismo texto en servidor y cliente, sin saltos de hidratación. */
export function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat("es-BO", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
}

function StatusPill({ status }: { status: CustomerStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${
        status === "active" ? "border border-action bg-bg text-action-text" : "bg-bg text-muted"
      }`}
    >
      {status === "active" ? "Activo" : "Suspendido"}
    </span>
  );
}

/**
 * Tabla del listado real (AC-CLI-01/02/04): sin teléfono, sin hashes, sin checkbox.
 * Las acciones son las únicas visibles para el actor; el servidor revalida cada una.
 */
export function AdminCustomersTable({
  items,
  canModerate,
  onStatusChange,
  onResellerChange,
}: {
  items: CustomerRowDTO[];
  canModerate: (row: CustomerRowDTO) => boolean;
  onStatusChange: (row: CustomerRowDTO) => void;
  onResellerChange: (row: CustomerRowDTO, reseller: boolean) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm">
      <table className="w-full min-w-[900px] text-left text-sm">
        <caption className="sr-only">Clientes con los filtros aplicados</caption>
        <thead className="border-b border-surface bg-bg/40 text-xs uppercase tracking-wide text-muted">
          <tr>
            <th scope="col" className="px-3 py-3 font-medium">Nombre</th>
            <th scope="col" className="px-3 py-3 font-medium">Email</th>
            <th scope="col" className="px-3 py-3 font-medium">Rol</th>
            <th scope="col" className="px-3 py-3 font-medium">Estado</th>
            <th scope="col" className="px-3 py-3 font-medium">Registro</th>
            <th scope="col" className="px-3 py-3 font-medium">Último ingreso</th>
            <th scope="col" className="px-3 py-3 font-medium">Gastado</th>
            <th scope="col" className="px-3 py-3 font-medium">Acciones</th>
          </tr>
        </thead>
        <tbody>
          {items.map((row) => (
            <tr key={row.id} className="border-b border-surface/80 last:border-0 align-middle">
              <td className="px-3 py-3">
                <span className="font-medium text-text">{row.name ?? "Sin nombre"}</span>
                {row.anonymized ? (
                  <span className="ml-2 inline-flex rounded-full bg-bg px-2 py-0.5 text-xs text-muted">Anonimizado</span>
                ) : null}
              </td>
              <td className="px-3 py-3 text-text">{row.email}</td>
              <td className="px-3 py-3 text-text">{ROLE_LABEL[row.role]}</td>
              <td className="px-3 py-3"><StatusPill status={row.status} /></td>
              <td className="px-3 py-3 text-text">{formatTimestamp(row.createdAt)}</td>
              <td className="px-3 py-3 text-text">{row.lastLoginAt ? formatTimestamp(row.lastLoginAt) : "—"}</td>
              <td className="px-3 py-3 tabular-nums text-text">
                <span className="block">{row.spentBob} BOB</span>
                <span className="block text-xs text-muted">{row.spentUsd} USD</span>
              </td>
              <td className="px-3 py-3">
                {canModerate(row) ? (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => onStatusChange(row)} className={ADMIN_SECONDARY_CTA_CLASS}>
                      {row.status === "active" ? "Suspender" : "Reactivar"}
                    </button>
                    {row.role === "customer" && row.status === "active" ? (
                      <button
                        type="button"
                        onClick={() => onResellerChange(row, true)}
                        className={ADMIN_SECONDARY_CTA_CLASS}
                      >
                        Hacer revendedor
                      </button>
                    ) : null}
                    {row.role === "reseller" ? (
                      <button
                        type="button"
                        onClick={() => onResellerChange(row, false)}
                        className={ADMIN_SECONDARY_CTA_CLASS}
                      >
                        Quitar revendedor
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <span className="text-xs text-muted">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
