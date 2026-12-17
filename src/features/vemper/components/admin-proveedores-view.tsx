"use client";

import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheckIcon, BadgeXIcon, StatusBadge } from "@/features/account";
import { ADMIN_CTA_CLASS, ADMIN_PAGE_CLASS, DataTable } from "@/features/admin";
import type { AdminProviderAccount } from "../data/admin-providers";
import type { AdminProvidersView } from "../application/admin-providers";
import { AccountCard, ResultMessage, formatDateTime, money } from "./admin-provider-card";
import { AdminProviderRegisterDrawer } from "./admin-provider-register-drawer";

/**
 * `/admin/proveedores` (U4.10): resumen tabular de las cuentas reales y una
 * tarjeta por proveedor con estado de sync, saldo y espejo del catálogo.
 */
export function AdminProveedoresView({ data }: { data: AdminProvidersView }) {
  const router = useRouter();
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [registerOpen, setRegisterOpen] = useState(false);

  const columns = useMemo<ColumnDef<AdminProviderAccount, unknown>[]>(
    () => [
      {
        id: "provider",
        accessorKey: "displayName",
        header: "Proveedor",
        meta: { card: "primary", label: "Proveedor" },
        cell: ({ row }) => (
          <Link
            href={`/admin/proveedores/${row.original.provider}`}
            className="font-medium underline-offset-2 hover:underline"
          >
            {row.original.displayName}
          </Link>
        ),
      },
      {
        id: "status",
        header: "Estado",
        meta: { card: "secondary", label: "Estado" },
        cell: ({ row }) =>
          row.original.enabled ? (
            <StatusBadge label="Habilitado" tone="success" icon={<BadgeCheckIcon />} />
          ) : (
            <StatusBadge label="Deshabilitado" tone="muted" icon={<BadgeXIcon />} />
          ),
      },
      {
        id: "balance",
        header: "Saldo",
        meta: { card: "secondary", label: "Saldo" },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {money(row.original.balanceAmount, row.original.costCurrency)}
          </span>
        ),
      },
      {
        id: "variants",
        header: "Planes / vinculadas",
        meta: { card: "secondary", label: "Planes" },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {row.original.variantsTotal} / {row.original.variantsLinked}
          </span>
        ),
      },
      {
        id: "lastSync",
        header: "Último sync",
        meta: { card: "secondary", label: "Último sync" },
        cell: ({ row }) => formatDateTime(row.original.lastOkSyncAt),
      },
    ],
    [],
  );

  return (
    <main data-testid="admin-proveedores" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
              Proveedores
            </h1>
            <p className="text-sm text-muted">
              Cuentas, sync y catálogo espejo reales. Al {formatDateTime(data.asOf)}.
            </p>
          </div>
          <button
            type="button"
            className={ADMIN_CTA_CLASS}
            onClick={() => setRegisterOpen(true)}
            data-testid="admin-provider-add-cta"
          >
            Agregar proveedor
          </button>
        </div>
      </header>

      {message ? <ResultMessage tone={message.tone} text={message.text} /> : null}

      {data.accounts.length === 0 ? (
        <p className="rounded-xl border border-surface bg-bg p-6 text-sm text-muted">
          No hay proveedores configurados en <code>provider_accounts</code>.
        </p>
      ) : (
        <>
          <DataTable
            data={data.accounts}
            columns={columns}
            getRowId={(row) => row.provider}
            empty={{
              title: "Sin proveedores",
              body: "No hay cuentas de proveedor configuradas.",
            }}
            globalFilterFn={(row, _id, query) => {
              const needle = query.toLowerCase();
              return (
                row.original.displayName.toLowerCase().includes(needle) ||
                row.original.provider.toLowerCase().includes(needle)
              );
            }}
            testId="admin-proveedores-table"
          />

          <div className="flex flex-col gap-6">
            {data.accounts.map((account) => (
              <AccountCard
                key={account.provider}
                account={account}
                runs={data.runs[account.provider] ?? []}
                variants={data.variants[account.provider] ?? []}
                requests={data.requests[account.provider] ?? []}
                onError={(text) => setMessage({ tone: "error", text })}
                onDone={(text) => setMessage({ tone: "ok", text })}
              />
            ))}
          </div>
        </>
      )}

      <AdminProviderRegisterDrawer
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        onRegistered={() => {
          setRegisterOpen(false);
          setMessage({
            tone: "ok",
            text: "Proveedor registrado. Completá su habilitación, umbral y saldo desde la tarjeta.",
          });
          router.refresh();
        }}
      />
    </main>
  );
}
