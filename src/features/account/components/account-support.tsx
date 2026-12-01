"use client";

import { useMemo, useState } from "react";
import type {
  AccountGiftcard,
  AccountOrder,
  AccountSupportMocks,
  AccountSupportTicket,
} from "../../../../data/account.types";
import {
  buildWhatsAppHref,
  SUPPORT_EMAIL,
  SUPPORT_HOURS,
} from "../../../../data/support";
import { toast } from "@/components/toast";
import { CategoryIcon } from "@/features/shop-home/components/category-icon";
import {
  supportTicketEstadoLabel,
  supportTicketTipoLabel,
} from "../lib/account-labels";
import { formatAccountDate } from "../lib/format-account-date";
import {
  ACCOUNT_CTA_CLASS,
  ACCOUNT_LINK_CLASS,
  ACCOUNT_PAGE_CLASS,
  ACCOUNT_SECONDARY_CTA_CLASS,
} from "../lib/account-ui";
import { EmptySupportIllustration } from "./account-empty-illustrations";
import { AccountEmptyState } from "./account-empty-state";
import {
  CreateTicketModal,
  type CreateTicketPayload,
} from "./create-ticket-modal";
import {
  NavOrdersIcon,
  NavSupportIcon,
} from "./account-nav-icons";
import { StatCard } from "./stat-card";
import { StatusBadge } from "./status-badge";
import {
  BadgeCheckIcon,
  BadgeClockIcon,
  BadgeDotIcon,
} from "./status-badge-icons";

type AccountSupportProps = {
  support: AccountSupportMocks;
  orders: AccountOrder[];
  giftcards: AccountGiftcard[];
};

export function AccountSupport({
  support,
  orders,
  giftcards,
}: AccountSupportProps) {
  const [tickets, setTickets] = useState(support.tickets);
  const [modalOpen, setModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const productOptions = useMemo(() => {
    const names = [
      ...orders.map((order) => order.producto),
      ...giftcards.map((card) => card.producto),
    ];
    return Array.from(new Set(names));
  }, [orders, giftcards]);

  const abiertos = tickets.filter((ticket) => ticket.estado === "abierto").length;
  const enRevision = tickets.filter(
    (ticket) => ticket.estado === "en_revision",
  ).length;
  const resueltos = tickets.filter((ticket) => ticket.estado === "resuelto").length;

  function handleCreateTicket(payload: CreateTicketPayload) {
    const next: AccountSupportTicket = {
      id: `TK-${1000 + tickets.length + 1}`,
      producto: payload.producto,
      tipo: payload.tipo,
      estado: "abierto",
      fecha: new Date().toISOString().slice(0, 10),
    };
    setTickets((current) => [next, ...current]);
    setModalOpen(false);
  }

  async function handleCopyEmail() {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <main data-testid="account-support" className={ACCOUNT_PAGE_CLASS}>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Centro de soporte y garantías
          </h1>
          <p className="max-w-xl text-sm text-muted sm:text-base">
            Tickets, cobertura y canales oficiales de ayuda.
          </p>
        </div>
        <button
          type="button"
          className={ACCOUNT_CTA_CLASS}
          data-testid="support-create-ticket"
          onClick={() => setModalOpen(true)}
        >
          Crear ticket
        </button>
      </header>

      <section
        aria-label="Resumen de soporte"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <StatCard
          label="Tickets abiertos"
          value={abiertos}
          icon={<NavSupportIcon className="h-5 w-5" />}
          testId="support-stat-abiertos"
        />
        <StatCard
          label="En revisión"
          value={enRevision}
          icon={<NavSupportIcon className="h-5 w-5" />}
          testId="support-stat-revision"
        />
        <StatCard
          label="Resueltos"
          value={resueltos}
          icon={<NavOrdersIcon className="h-5 w-5" />}
          testId="support-stat-resueltos"
        />
        <StatCard
          label="Garantías activas"
          value={support.garantiasActivas}
          icon={<NavSupportIcon className="h-5 w-5" />}
          testId="support-stat-garantias"
        />
      </section>

      <section aria-labelledby="support-tickets-heading" className="space-y-3">
        <h2
          id="support-tickets-heading"
          className="text-base font-semibold text-text"
        >
          Mis solicitudes recientes
        </h2>
        {tickets.length === 0 ? (
          <AccountEmptyState
            testId="support-tickets-empty"
            title="No tienes solicitudes todavía"
            body="Cuando crees un ticket, aparecerá en esta lista."
            illustration={
              <EmptySupportIllustration className="h-16 w-16 sm:h-20 sm:w-20" />
            }
            ctaLabel="Crear ticket"
            onCtaClick={() => setModalOpen(true)}
            ctaTestId="support-empty-cta"
          />
        ) : (
          <>
            {/* Mobile: lista apilada — sin scroll horizontal de página */}
            <ul
              className="flex flex-col gap-3 sm:hidden"
              data-testid="support-tickets-list"
            >
              {tickets.map((ticket) => (
                <li key={ticket.id}>
                  <TicketCard
                    ticket={ticket}
                    onView={() =>
                      toast.info(
                        `Detalle del ticket #${ticket.id} — próximamente`,
                      )
                    }
                  />
                </li>
              ))}
            </ul>

            {/* sm+: tabla */}
            <div className="hidden overflow-x-auto rounded-xl bg-surface shadow-elevate-sm sm:block">
              <table
                className="min-w-full text-left text-sm"
                data-testid="support-tickets-table"
              >
                <thead className="border-b border-bg text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">ID</th>
                    <th className="px-4 py-3 font-medium">Producto</th>
                    <th className="px-4 py-3 font-medium">Tipo</th>
                    <th className="px-4 py-3 font-medium">Estado</th>
                    <th className="px-4 py-3 font-medium">Fecha</th>
                    <th className="px-4 py-3 font-medium">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((ticket) => (
                    <tr
                      key={ticket.id}
                      className="border-b border-bg last:border-0"
                    >
                      <td className="px-4 py-3 font-medium tabular-nums text-text">
                        {ticket.id}
                      </td>
                      <td className="max-w-[12rem] break-words px-4 py-3 text-text">
                        {ticket.producto}
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {supportTicketTipoLabel(ticket.tipo)}
                      </td>
                      <td className="px-4 py-3">
                        <TicketEstadoBadge estado={ticket.estado} />
                      </td>
                      <td className="px-4 py-3 tabular-nums text-muted">
                        {formatAccountDate(ticket.fecha)}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className={ACCOUNT_LINK_CLASS}
                          data-testid={`support-ticket-view-${ticket.id}`}
                          onClick={() =>
                            toast.info(
                              `Detalle del ticket #${ticket.id} — próximamente`,
                            )
                          }
                        >
                          Ver
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="support-coverage-heading" className="space-y-3">
        <h2
          id="support-coverage-heading"
          className="text-base font-semibold text-text"
        >
          Garantías y cobertura
        </h2>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {support.coverage.map((item) => (
            <li
              key={item.id}
              className="flex gap-3 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5"
            >
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-bg text-action">
                <CategoryIcon id={item.icon} className="h-5 w-5" />
              </span>
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold text-text">{item.title}</p>
                <p className="text-sm text-muted">{item.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="support-channels-heading" className="space-y-3">
        <h2
          id="support-channels-heading"
          className="text-base font-semibold text-text"
        >
          Canales de ayuda
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <article className="flex flex-col gap-3 rounded-xl bg-surface p-5 shadow-elevate-sm">
            <p className="text-sm font-semibold text-text">WhatsApp</p>
            <p className="text-sm text-muted">
              Mismo canal y mensaje base de la página de Soporte pública.
            </p>
            <a
              href={buildWhatsAppHref()}
              target="_blank"
              rel="noopener noreferrer"
              className={`${ACCOUNT_CTA_CLASS} w-fit`}
            >
              Contactar
            </a>
          </article>

          <article className="flex flex-col gap-3 rounded-xl bg-surface p-5 shadow-elevate-sm">
            <p className="text-sm font-semibold text-text">Correo de soporte</p>
            <p className="text-sm text-muted break-all">{SUPPORT_EMAIL}</p>
            <button
              type="button"
              onClick={handleCopyEmail}
              className={`${ACCOUNT_SECONDARY_CTA_CLASS} w-fit`}
              data-testid="support-copy-email"
            >
              {copied ? "Copiado" : "Copiar"}
            </button>
          </article>

          <article className="flex flex-col gap-3 rounded-xl bg-surface p-5 shadow-elevate-sm">
            <p className="text-sm font-semibold text-text">Horario de atención</p>
            <p className="text-sm text-muted">{SUPPORT_HOURS}</p>
          </article>
        </div>
      </section>

      <CreateTicketModal
        open={modalOpen}
        productOptions={productOptions}
        onClose={() => setModalOpen(false)}
        onCreate={handleCreateTicket}
      />
    </main>
  );
}

function TicketEstadoBadge({
  estado,
}: {
  estado: AccountSupportTicket["estado"];
}) {
  if (estado === "abierto") {
    return (
      <StatusBadge
        label={supportTicketEstadoLabel(estado)}
        tone="action"
        icon={<BadgeDotIcon />}
      />
    );
  }
  if (estado === "en_revision") {
    return (
      <StatusBadge
        label={supportTicketEstadoLabel(estado)}
        tone="warning"
        icon={<BadgeClockIcon />}
      />
    );
  }
  return (
    <StatusBadge
      label={supportTicketEstadoLabel(estado)}
      tone="success"
      icon={<BadgeCheckIcon />}
    />
  );
}

function TicketCard({
  ticket,
  onView,
}: {
  ticket: AccountSupportTicket;
  onView: () => void;
}) {
  return (
    <article className="flex flex-col gap-3 rounded-xl bg-surface p-4 shadow-elevate-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="font-medium tabular-nums text-text">{ticket.id}</p>
        <TicketEstadoBadge estado={ticket.estado} />
      </div>
      <p className="min-w-0 break-words text-sm font-semibold text-text">
        {ticket.producto}
      </p>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div>
          <dt className="text-xs text-muted">Tipo</dt>
          <dd className="text-text">{supportTicketTipoLabel(ticket.tipo)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Fecha</dt>
          <dd className="tabular-nums text-text">
            {formatAccountDate(ticket.fecha)}
          </dd>
        </div>
      </dl>
      <button
        type="button"
        className={`${ACCOUNT_LINK_CLASS} w-fit`}
        data-testid={`support-ticket-view-${ticket.id}`}
        onClick={onView}
      >
        Ver
      </button>
    </article>
  );
}
