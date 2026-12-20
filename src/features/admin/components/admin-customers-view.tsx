"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { AlertModal } from "@/components/alert-modal";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { setCustomerResellerAction, setCustomerStatusAction, adjustCustomerWalletAction } from "../actions/customer-actions";
import type { CustomerListDTO, CustomerRowDTO, CustomerStatus } from "../application/list-customers";
import { ADMIN_PAGE_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { AdminCustomerFilters, type CustomerFilters } from "./admin-customer-filters";
import { AdminCustomersTable } from "./admin-customers-table";
import {
  AdminCustomersWalletModal,
  type WalletAdjustmentFormValues,
} from "./admin-customers-wallet-modal";

type Confirm =
  | { kind: "status"; row: CustomerRowDTO; status: CustomerStatus }
  | { kind: "reseller"; row: CustomerRowDTO; reseller: boolean }
  | null;

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

function confirmCopy(confirm: NonNullable<Confirm>): { title: string; description: string; label: string } {
  const label = confirm.row.email;
  if (confirm.kind === "status") {
    return confirm.status === "suspended"
      ? {
          title: "Suspender cliente",
          description: `Se suspende a ${label} y se cierran todas sus sesiones. No podrá iniciar sesión hasta reactivarlo.`,
          label: "Suspender",
        }
      : {
          title: "Reactivar cliente",
          description: `Se reactiva a ${label}. Las sesiones cerradas no se restauran: deberá iniciar sesión de nuevo.`,
          label: "Reactivar",
        };
  }
  return confirm.reseller
    ? {
        title: "Hacer revendedor",
        description: `Se habilita el rol revendedor a ${label}, se cierran sus sesiones y se invalidan los precios por rol. El porcentaje de descuento se configura en Precios y reservas.`,
        label: "Hacer revendedor",
      }
    : {
        title: "Quitar revendedor",
        description: `Se quita el rol revendedor a ${label}, se cierran sus sesiones y los precios vuelven a la audiencia cliente.`,
        label: "Quitar revendedor",
      };
}

/**
 * AC-CLI-01..05 — listado real con filtros server-side (URL), keyset sin "Anterior",
 * masking de anonimizados y moderación por fila. La UI oculta acciones; el servidor
 * revalida guardas, estado y revocación de sesiones.
 */
export function AdminCustomersView({
  initial,
  filters,
  actorUserId,
}: {
  initial: CustomerListDTO;
  filters: CustomerFilters;
  actorUserId: string;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [adjustRow, setAdjustRow] = useState<CustomerRowDTO | null>(null);
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjustPending, startAdjust] = useTransition();

  const pushList = useCallback(
    (next: Omit<CustomerFilters, "cursor">, cursor: string) => {
      const params = new URLSearchParams();
      if (next.q.trim() !== "") params.set("q", next.q.trim());
      if (next.role !== "") params.set("role", next.role);
      if (next.status !== "") params.set("status", next.status);
      if (cursor !== "") params.set("cursor", cursor);
      const query = params.toString();
      router.push(query === "" ? "/admin/clientes" : `/admin/clientes?${query}`);
    },
    [router],
  );

  const runConfirm = () => {
    if (!confirm) return;
    startTransition(async () => {
      const result =
        confirm.kind === "status"
          ? await setCustomerStatusAction({ userId: confirm.row.id, status: confirm.status })
          : await setCustomerResellerAction({ userId: confirm.row.id, reseller: confirm.reseller });
      setConfirm(null);
      if (!result.ok) {
        setActionError(errorLine(result.error));
        return;
      }
      setActionError(null);
      toast.success(confirm.kind === "status" ? "Estado del cliente actualizado" : "Rol del cliente actualizado");
      router.refresh();
    });
  };

  const submitAdjustment = (values: WalletAdjustmentFormValues) => {
    if (!adjustRow) return;
    const userId = adjustRow.id;
    startAdjust(async () => {
      const result = await adjustCustomerWalletAction({ userId, ...values });
      if (!result.ok) {
        setAdjustError(errorLine(result.error));
        return;
      }
      setAdjustRow(null);
      setAdjustError(null);
      toast.success("Saldo del cliente actualizado");
      router.refresh();
    });
  };

  const closeAdjustment = () => {
    if (adjustPending) return;
    setAdjustRow(null);
    setAdjustError(null);
  };

  const canModerate = (row: CustomerRowDTO): boolean =>
    !row.anonymized && row.role !== "admin" && row.id !== actorUserId;

  return (
    <main data-testid="admin-customers" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Clientes</h1>
        <p className="text-sm text-muted tabular-nums">{initial.total} cliente(s) · 25 por página</p>
      </header>

      {actionError ? <ConfigAlert tone="error">{actionError}</ConfigAlert> : null}

      <AdminCustomerFilters initial={filters} onApply={(next) => pushList(next, "")} />

      {initial.items.length > 0 ? (
        <>
          <AdminCustomersTable
            items={initial.items}
            canModerate={canModerate}
            onStatusChange={(row) =>
              setConfirm({ kind: "status", row, status: row.status === "active" ? "suspended" : "active" })
            }
            onResellerChange={(row, reseller) => setConfirm({ kind: "reseller", row, reseller })}
            onWalletAdjust={(row) => {
              setAdjustError(null);
              setAdjustRow(row);
            }}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={filters.cursor === ""}
              onClick={() => pushList(filters, "")}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Primera página
            </button>
            <button
              type="button"
              disabled={initial.nextCursor === null}
              onClick={() => pushList(filters, initial.nextCursor ?? "")}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Siguiente
            </button>
          </div>
        </>
      ) : (
        <p className="rounded-xl bg-surface px-5 py-10 text-center text-sm text-muted shadow-elevate-sm">
          Sin clientes con estos filtros.
        </p>
      )}

      <AlertModal
        open={confirm !== null}
        title={confirm ? confirmCopy(confirm).title : ""}
        description={confirm ? confirmCopy(confirm).description : ""}
        confirmLabel={confirm ? confirmCopy(confirm).label : "Confirmar"}
        onCancel={() => setConfirm(null)}
        onConfirm={runConfirm}
      />
      <AdminCustomersWalletModal
        open={adjustRow !== null}
        row={adjustRow}
        pending={adjustPending}
        error={adjustError}
        onClose={closeAdjustment}
        onSubmit={submitAdjustment}
      />
      {pending ? <p role="status" aria-live="polite" className="sr-only">Guardando…</p> : null}
    </main>
  );
}
