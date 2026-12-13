"use client";

import { useState } from "react";
import type { CustomerRole, CustomerStatus } from "../application/list-customers";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";

export type CustomerFilters = { q: string; role: CustomerRole | ""; status: CustomerStatus | ""; cursor: string };

export function toRole(value: string): CustomerRole | "" {
  return value === "customer" || value === "reseller" || value === "admin" ? value : "";
}

export function toStatus(value: string): CustomerStatus | "" {
  return value === "active" || value === "suspended" ? value : "";
}

/**
 * Barra de filtros (AC-CLI-01). El servidor decide: acá solo se arma el input y
 * se delega en la URL; aplicar siempre vuelve al inicio del keyset.
 */
export function AdminCustomerFilters({
  initial,
  onApply,
}: {
  initial: CustomerFilters;
  onApply: (next: Omit<CustomerFilters, "cursor">) => void;
}) {
  const [draft, setDraft] = useState({ q: initial.q, role: initial.role, status: initial.status });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onApply(draft);
      }}
      className="grid gap-3 rounded-xl bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4"
      aria-label="Filtros de clientes"
    >
      <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        Buscar
        <input
          value={draft.q}
          onChange={(event) => setDraft((prev) => ({ ...prev, q: event.target.value }))}
          maxLength={120}
          placeholder="nombre o email"
          className={ADMIN_INPUT_CLASS}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        Rol
        <select
          value={draft.role}
          onChange={(event) => setDraft((prev) => ({ ...prev, role: toRole(event.target.value) }))}
          className={ADMIN_INPUT_CLASS}
        >
          <option value="">Todos</option>
          <option value="customer">Cliente</option>
          <option value="reseller">Revendedor</option>
          <option value="admin">Admin</option>
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
        Estado
        <select
          value={draft.status}
          onChange={(event) => setDraft((prev) => ({ ...prev, status: toStatus(event.target.value) }))}
          className={ADMIN_INPUT_CLASS}
        >
          <option value="">Todos</option>
          <option value="active">Activo</option>
          <option value="suspended">Suspendido</option>
        </select>
      </label>
      <div className="flex items-end gap-2">
        <button type="submit" className={ADMIN_CTA_CLASS}>Aplicar</button>
        <button
          type="button"
          onClick={() => {
            const cleared = { q: "", role: "" as const, status: "" as const };
            setDraft(cleared);
            onApply(cleared);
          }}
          className={ADMIN_SECONDARY_CTA_CLASS}
        >
          Limpiar
        </button>
      </div>
    </form>
  );
}
