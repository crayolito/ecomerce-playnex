"use client";

import Link from "next/link";
import type {
  AccountRole,
  AccountSummaryMocks,
  AccountUser,
} from "../../../../data/account.types";
import { roleLabel } from "../../../../data/account";
import { CategoryIcon } from "@/features/shop-home/components/category-icon";
import { formatBs } from "../lib/format-bs";
import { pickMichiAvatar } from "../lib/michi-avatars";
import { ACCOUNT_CTA_CLASS, ACCOUNT_LINK_CLASS } from "../lib/account-ui";
import { EmptyActivityIllustration } from "./account-empty-illustrations";
import { AccountEmptyState } from "./account-empty-state";
import { AccountRoundAvatar } from "./account-round-avatar";
import { NavOrdersIcon, NavWalletIcon } from "./account-nav-icons";
import { StatCard } from "./stat-card";
import { StatusBadge } from "./status-badge";
import {
  BadgeCheckIcon,
  BadgeClockIcon,
  BadgeShieldIcon,
  BadgeXIcon,
} from "./status-badge-icons";

type AccountSummaryProps = {
  user: AccountUser;
  role: AccountRole;
  summary: AccountSummaryMocks;
};

export function AccountSummary({ user, role, summary }: AccountSummaryProps) {
  const label = roleLabel(role);
  const avatarSrc = user.avatarUrl ?? pickMichiAvatar(user.nombre);

  return (
    <main
      data-testid="account-summary"
      className="relative mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:gap-8 sm:px-6 sm:py-10"
    >
      <header
        data-testid="account-welcome-banner"
        className="relative z-10 overflow-hidden rounded-xl border border-surface p-4 shadow-elevate-md sm:p-6"
        style={{
          backgroundImage:
            "linear-gradient(120deg, color-mix(in srgb, var(--color-brand) 42%, var(--color-surface)), color-mix(in srgb, var(--color-action) 28%, var(--color-surface)) 55%, var(--color-surface))",
        }}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-4">
            <AccountRoundAvatar src={avatarSrc} alt={user.nombre} size="md" />
            <div className="min-w-0 space-y-1.5">
              <h1 className="break-words text-2xl font-semibold tracking-tight text-text sm:text-3xl">
                Bienvenido, {user.nombre}{" "}
                <span className="text-base font-medium text-muted sm:text-lg">
                  ({label})
                </span>
              </h1>
              <p className="max-w-xl text-sm text-muted sm:text-base">
                {summary.subtitle}
              </p>
            </div>
          </div>
          <Link
            href={summary.catalogCtaHref}
            className={`${ACCOUNT_CTA_CLASS} w-fit shrink-0`}
          >
            {summary.catalogCtaLabel}
          </Link>
        </div>
      </header>

      <section
        aria-label="Resumen de cuenta"
        className="relative z-10 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4"
      >
        <StatCard
          label="Saldo en billetera"
          value={user.saldoCentavos}
          formatValue={formatBs}
          icon={<NavWalletIcon className="h-5 w-5" />}
          testId="summary-stat-saldo"
          footer={
            <Link href="/cuenta/billetera" className={`w-fit ${ACCOUNT_LINK_CLASS}`}>
              Recargar
            </Link>
          }
        />
        <StatCard
          label="Órdenes"
          value={summary.ordersCount}
          icon={<NavOrdersIcon className="h-5 w-5" />}
          testId="summary-stat-ordenes"
          footer={
            <Link href="/cuenta/ordenes" className={`w-fit ${ACCOUNT_LINK_CLASS}`}>
              Ver
            </Link>
          }
        />
      </section>

      <section
        aria-labelledby="account-quick-access-heading"
        className="relative z-10 space-y-3 sm:space-y-4"
      >
        <h2
          id="account-quick-access-heading"
          className="text-base font-semibold text-text"
        >
          Accesos rápidos
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {summary.quickAccess.map((item) => (
            <li key={item.id}>
              <Link
                href={item.href}
                data-testid={`account-quick-${item.id}`}
                className="elevate-interactive flex h-full min-h-11 flex-col items-start gap-3 rounded-xl bg-surface p-4 text-text shadow-elevate-sm hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-bg text-action-text">
                  <CategoryIcon id={item.icon} className="h-5 w-5" />
                </span>
                <span className="text-sm font-medium">{item.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="account-activity-heading"
        className="relative z-10 space-y-3 sm:space-y-4"
      >
        <h2
          id="account-activity-heading"
          className="text-base font-semibold text-text"
        >
          Actividad reciente
        </h2>
        <AccountEmptyState
          testId="account-activity-empty"
          title={summary.activityEmptyTitle}
          body={summary.activityEmptyBody}
          illustration={
            <EmptyActivityIllustration className="h-16 w-16 sm:h-20 sm:w-20" />
          }
          ctaLabel="Explorar catálogo"
          ctaHref={summary.catalogCtaHref}
          ctaTestId="activity-empty-cta"
        />
      </section>

      <section
        aria-labelledby="account-security-heading"
        className="relative z-10 space-y-3 sm:space-y-4"
      >
        <h2
          id="account-security-heading"
          className="text-base font-semibold text-text"
        >
          Seguridad
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <article className="flex items-start justify-between gap-4 rounded-xl bg-surface p-5 shadow-elevate-sm">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold text-text">
                Autenticación en dos pasos
              </p>
              <p className="text-sm text-muted">
                {user.twoFactorEnabled
                  ? "Activa en tu cuenta."
                  : "Todavía no está activada."}
              </p>
            </div>
            <StatusBadge
              label={user.twoFactorEnabled ? "Activo" : "Inactivo"}
              tone={user.twoFactorEnabled ? "success" : "muted"}
              icon={
                user.twoFactorEnabled ? <BadgeShieldIcon /> : <BadgeXIcon />
              }
            />
          </article>

          <article className="flex items-start justify-between gap-4 rounded-xl bg-surface p-5 shadow-elevate-sm">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold text-text">Cuenta verificada</p>
              <p className="text-sm text-muted">
                {user.accountVerified
                  ? "Tu identidad está verificada."
                  : "Pendiente de verificación."}
              </p>
            </div>
            <StatusBadge
              label={user.accountVerified ? "Verificada" : "Pendiente"}
              tone={user.accountVerified ? "success" : "warning"}
              icon={
                user.accountVerified ? <BadgeCheckIcon /> : <BadgeClockIcon />
              }
            />
          </article>
        </div>
      </section>
    </main>
  );
}
