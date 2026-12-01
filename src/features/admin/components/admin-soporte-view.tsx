"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useCallback, useMemo, useState } from "react";
import { toast } from "@/components/toast";
import { StatusBadge } from "@/features/account/components/status-badge";
import {
  BadgeCheckIcon,
  BadgeClockIcon,
  BadgeShieldIcon,
} from "@/features/account/components/status-badge-icons";
import {
  supportTicketEstadoLabel,
  supportTicketTipoLabel,
} from "@/features/account/lib/account-labels";
import { formatAccountDate } from "@/features/account/lib/format-account-date";
import { adminMocks } from "../../../../data/admin";
import type {
  AdminSupportMessage,
  AdminSupportTicketRow,
} from "../../../../data/admin.types";
import type { AccountSupportTicketEstado } from "../../../../data/account.types";
import { arrIncludesSome } from "../lib/facet-filter";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_PAGE_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { AdminDrawer } from "./admin-drawer";
import { DataTable } from "./data-table";

const ESTADOS: AccountSupportTicketEstado[] = [
  "abierto",
  "en_revision",
  "resuelto",
];

function TicketEstadoBadge({
  estado,
}: {
  estado: AccountSupportTicketEstado;
}) {
  const tone =
    estado === "resuelto"
      ? "success"
      : estado === "en_revision"
        ? "warning"
        : "action";
  const icon =
    estado === "resuelto" ? (
      <BadgeCheckIcon />
    ) : estado === "en_revision" ? (
      <BadgeClockIcon />
    ) : (
      <BadgeShieldIcon />
    );
  return (
    <StatusBadge
      label={supportTicketEstadoLabel(estado)}
      tone={tone}
      icon={icon}
    />
  );
}

export function AdminSoporteView() {
  const [rows, setRows] = useState<AdminSupportTicketRow[]>(() =>
    adminMocks.supportTickets.map((t) => ({
      ...t,
      messages: [...t.messages],
    })),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [draftEstado, setDraftEstado] =
    useState<AccountSupportTicketEstado>("abierto");

  const selected = useMemo(
    () => rows.find((r) => r.id === selectedId) ?? null,
    [rows, selectedId],
  );

  const openTicket = useCallback((row: AdminSupportTicketRow) => {
    setSelectedId(row.id);
    setDraftEstado(row.estado);
    setReply("");
  }, []);

  const closeDrawer = useCallback(() => {
    setSelectedId(null);
    setReply("");
  }, []);

  const handleReply = useCallback(() => {
    if (!selected) return;
    const body = reply.trim();
    if (!body) {
      toast.error("Escribí una respuesta");
      return;
    }
    const message: AdminSupportMessage = {
      id: `msg-admin-${Date.now()}`,
      author: "admin",
      body,
      sentAt: adminMocks.dashboard.asOfDateTime,
    };
    setRows((prev) =>
      prev.map((row) =>
        row.id === selected.id
          ? {
              ...row,
              estado: draftEstado,
              messages: [...row.messages, message],
            }
          : row,
      ),
    );
    setReply("");
    toast.success("Respuesta enviada (mock)");
  }, [selected, reply, draftEstado]);

  const columns = useMemo<ColumnDef<AdminSupportTicketRow, unknown>[]>(
    () => [
      {
        id: "id",
        accessorKey: "id",
        header: "ID",
        meta: { card: "primary", label: "ID" },
        cell: ({ row }) => (
          <span className="font-medium tabular-nums">{row.original.id}</span>
        ),
      },
      {
        id: "clienteEmail",
        accessorKey: "clienteEmail",
        header: "Cliente",
        meta: { card: "secondary", label: "Cliente" },
      },
      {
        id: "producto",
        accessorKey: "producto",
        header: "Producto",
        meta: { card: "secondary", label: "Producto" },
      },
      {
        id: "tipo",
        accessorKey: "tipo",
        header: "Tipo",
        meta: { card: "secondary", label: "Tipo" },
        cell: ({ row }) => supportTicketTipoLabel(row.original.tipo),
      },
      {
        id: "estado",
        accessorKey: "estado",
        header: "Estado",
        meta: { card: "secondary", label: "Estado" },
        filterFn: arrIncludesSome,
        cell: ({ row }) => <TicketEstadoBadge estado={row.original.estado} />,
      },
      {
        id: "fecha",
        accessorKey: "fecha",
        header: "Fecha",
        meta: { card: "secondary", label: "Fecha" },
        cell: ({ row }) => formatAccountDate(row.original.fecha),
      },
    ],
    [],
  );

  return (
    <main data-testid="admin-soporte" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
          Tickets de soporte
        </h1>
        <p className="text-sm text-muted">
          Contraparte admin de /cuenta/soporte-garantias. Respuestas mock.
        </p>
      </header>

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.id}
        onRowClick={openTicket}
        facets={[
          {
            columnId: "estado",
            label: "Estado",
            options: ESTADOS.map((e) => ({
              value: e,
              label: supportTicketEstadoLabel(e),
            })),
          },
        ]}
        empty={{
          title: "Sin tickets",
          body: "No hay tickets que coincidan con los filtros.",
        }}
        globalFilterFn={(row, _id, q) => {
          const needle = q.toLowerCase();
          const t = row.original;
          return (
            t.id.toLowerCase().includes(needle) ||
            t.clienteEmail.toLowerCase().includes(needle) ||
            t.producto.toLowerCase().includes(needle) ||
            supportTicketTipoLabel(t.tipo).toLowerCase().includes(needle) ||
            supportTicketEstadoLabel(t.estado).toLowerCase().includes(needle)
          );
        }}
        testId="admin-soporte-table"
      />

      <AdminDrawer
        open={selected != null}
        title={selected ? `Ticket ${selected.id}` : "Ticket"}
        onClose={closeDrawer}
        testId="admin-soporte-drawer"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <button
              type="button"
              onClick={closeDrawer}
              className={`${ADMIN_SECONDARY_CTA_CLASS} w-full sm:w-auto`}
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={handleReply}
              className={`${ADMIN_CTA_CLASS} w-full sm:w-auto`}
              disabled={reply.trim().length === 0}
            >
              Responder
            </button>
          </div>
        }
      >
        {selected ? (
          <div className="space-y-5">
            <section className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">
                Problema
              </p>
              <p className="text-sm text-text">{selected.descripcion}</p>
              <p className="text-sm text-muted">
                {selected.producto} · {supportTicketTipoLabel(selected.tipo)}
              </p>
              <p className="text-sm text-muted">{selected.clienteEmail}</p>
            </section>

            <section className="space-y-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">
                Historial
              </p>
              <ul className="flex flex-col gap-2">
                {selected.messages.map((msg) => (
                  <li
                    key={msg.id}
                    className={[
                      "rounded-xl border border-surface px-3 py-2.5 text-sm",
                      msg.author === "admin" ? "bg-bg" : "bg-surface",
                    ].join(" ")}
                  >
                    <p className="text-xs font-medium uppercase tracking-wide text-muted">
                      {msg.author === "admin" ? "Admin" : "Cliente"} ·{" "}
                      {formatAccountDate(msg.sentAt.slice(0, 10))}
                    </p>
                    <p className="mt-1 text-text">{msg.body}</p>
                  </li>
                ))}
              </ul>
            </section>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">
                Estado
              </span>
              <select
                className={ADMIN_INPUT_CLASS}
                value={draftEstado}
                onChange={(e) =>
                  setDraftEstado(e.target.value as AccountSupportTicketEstado)
                }
              >
                {ESTADOS.map((e) => (
                  <option key={e} value={e}>
                    {supportTicketEstadoLabel(e)}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">
                Respuesta
              </span>
              <textarea
                className={`${ADMIN_INPUT_CLASS} min-h-28 resize-y`}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Escribí la respuesta al cliente…"
              />
            </label>
          </div>
        ) : null}
      </AdminDrawer>
    </main>
  );
}
