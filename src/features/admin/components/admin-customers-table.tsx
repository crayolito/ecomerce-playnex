"use client";

import { useEffect, useRef, useState } from "react";
import type { CustomerRole, CustomerRowDTO, CustomerStatus } from "../application/list-customers";
import { ADMIN_ICON_BTN_CLASS } from "../lib/admin-ui";
import { AdminMoreIcon } from "./admin-nav-icons";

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

type MenuPosition = { top: number; right: number };

function CustomerRowActions({
  row,
  onStatusChange,
  onResellerChange,
  onWalletAdjust,
}: {
  row: CustomerRowDTO;
  onStatusChange: (row: CustomerRowDTO) => void;
  onResellerChange: (row: CustomerRowDTO, reseller: boolean) => void;
  onWalletAdjust: (row: CustomerRowDTO) => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = `customer-actions-${row.id}`;

  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  const toggle = () => {
    if (open) {
      close();
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const estimatedHeight = 112;
      const fitsBelow = rect.bottom + 4 + estimatedHeight <= window.innerHeight;
      setPosition({
        top: fitsBelow ? rect.bottom + 4 : Math.max(8, rect.top - estimatedHeight - 4),
        right: Math.max(8, window.innerWidth - rect.right),
      });
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close(true);
      }
    };
    const onDismiss = () => setOpen(false);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("scroll", onDismiss, true);
    menuRef.current
      ?.querySelector<HTMLElement>('[role="menuitem"]')
      ?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("scroll", onDismiss, true);
    };
  }, [open]);

  const run = (action: () => void) => {
    close();
    action();
  };

  return (
    <div className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Acciones para ${row.email}`}
        onClick={toggle}
        className={ADMIN_ICON_BTN_CLASS}
      >
        <AdminMoreIcon className="h-5 w-5" />
      </button>
      {open && position ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={`Acciones para ${row.email}`}
          style={{ top: position.top, right: position.right, position: "fixed" }}
          className="z-50 flex min-w-48 flex-col gap-1 rounded-xl border border-surface bg-surface p-1 shadow-elevate-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => run(() => onStatusChange(row))}
            className="inline-flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-text transition-[background-color,filter] duration-150 ease-out hover:bg-bg/60 hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            {row.status === "active" ? "Suspender" : "Reactivar"}
          </button>
          {row.role === "customer" && row.status === "active" ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => run(() => onResellerChange(row, true))}
              className="inline-flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-text transition-[background-color,filter] duration-150 ease-out hover:bg-bg/60 hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Hacer revendedor
            </button>
          ) : null}
          {row.role === "reseller" ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => run(() => onResellerChange(row, false))}
              className="inline-flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-text transition-[background-color,filter] duration-150 ease-out hover:bg-bg/60 hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Quitar revendedor
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            onClick={() => run(() => onWalletAdjust(row))}
            className="inline-flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-text transition-[background-color,filter] duration-150 ease-out hover:bg-bg/60 hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Ajustar saldo
          </button>
        </div>
      ) : null}
    </div>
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
  onWalletAdjust,
}: {
  items: CustomerRowDTO[];
  canModerate: (row: CustomerRowDTO) => boolean;
  onStatusChange: (row: CustomerRowDTO) => void;
  onResellerChange: (row: CustomerRowDTO, reseller: boolean) => void;
  onWalletAdjust: (row: CustomerRowDTO) => void;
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
            <th scope="col" className="px-3 py-3 font-medium">Saldo</th>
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
              <td className="px-3 py-3 tabular-nums text-text">{row.walletBalanceBob} BOB</td>
              <td className="px-3 py-3">
                {canModerate(row) ? (
                  <CustomerRowActions
                    row={row}
                    onStatusChange={onStatusChange}
                    onResellerChange={onResellerChange}
                    onWalletAdjust={onWalletAdjust}
                  />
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
