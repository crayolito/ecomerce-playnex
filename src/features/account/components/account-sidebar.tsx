"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { AccountRole, AccountUser } from "../../../../data/account.types";
import { roleLabel } from "../../../../data/account";
import { formatBs } from "../lib/format-bs";
import { pickMichiAvatar } from "../lib/michi-avatars";
import {
  NavCreatorIcon,
  NavGiftcardsIcon,
  NavLogoutIcon,
  NavOrdersIcon,
  NavRewardsIcon,
  NavSettingsIcon,
  NavSummaryIcon,
  NavSupportIcon,
  NavWalletIcon,
} from "./account-nav-icons";
import { AccountRoundAvatar } from "./account-round-avatar";

type AccountSidebarProps = {
  user: AccountUser;
  role: AccountRole;
  onNavigate?: () => void;
};

type NavItem =
  | {
      id: string;
      label: string;
      href: string;
      icon: ReactNode;
      kind: "link";
    }
  | {
      id: string;
      label: string;
      icon: ReactNode;
      kind: "placeholder";
    }
  | {
      id: string;
      label: string;
      href: string;
      icon: ReactNode;
      kind: "logout";
    };

const NAV_ITEMS: NavItem[] = [
  {
    id: "resumen",
    label: "Resumen",
    href: "/cuenta",
    icon: <NavSummaryIcon className="h-5 w-5" />,
    kind: "link",
  },
  {
    id: "ordenes",
    label: "Mis Órdenes",
    href: "/cuenta/ordenes",
    icon: <NavOrdersIcon className="h-5 w-5" />,
    kind: "link",
  },
  {
    id: "giftcards",
    label: "Mis Giftcards",
    href: "/cuenta/giftcards",
    icon: <NavGiftcardsIcon className="h-5 w-5" />,
    kind: "link",
  },
  {
    id: "billetera",
    label: "Mi Billetera",
    href: "/cuenta/billetera",
    icon: <NavWalletIcon className="h-5 w-5" />,
    kind: "link",
  },
  {
    id: "soporte",
    label: "Soporte y Garantías",
    href: "/cuenta/soporte-garantias",
    icon: <NavSupportIcon className="h-5 w-5" />,
    kind: "link",
  },
  {
    id: "recompensas",
    label: "Recompensas",
    icon: <NavRewardsIcon className="h-5 w-5" />,
    kind: "placeholder",
  },
  {
    id: "creador",
    label: "Ser Creador",
    icon: <NavCreatorIcon className="h-5 w-5" />,
    kind: "placeholder",
  },
  {
    id: "ajustes",
    label: "Ajustes",
    href: "/cuenta/ajustes",
    icon: <NavSettingsIcon className="h-5 w-5" />,
    kind: "link",
  },
  {
    id: "logout",
    label: "Cerrar sesión",
    href: "/login",
    icon: <NavLogoutIcon className="h-5 w-5" />,
    kind: "logout",
  },
];

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/cuenta") {
    return pathname === "/cuenta";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

const ITEM_BASE =
  "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-[filter,background-color,color] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action";

export function AccountSidebar({ user, role, onNavigate }: AccountSidebarProps) {
  const pathname = usePathname();
  const label = roleLabel(role);

  return (
    <aside
      data-testid="account-sidebar"
      className="flex h-full flex-col gap-6 bg-surface p-5"
      aria-label="Panel de cuenta"
    >
      <div className="flex items-center gap-3">
        <AccountRoundAvatar
          src={user.avatarUrl ?? pickMichiAvatar(user.nombre)}
          alt={user.nombre}
          size="sm"
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-text">{user.nombre}</p>
          <span className="mt-1 inline-flex rounded-md border border-surface bg-bg px-2 py-0.5 text-[11px] font-medium text-muted">
            {label}
          </span>
        </div>
      </div>

      <div className="rounded-xl bg-bg px-4 py-3">
        <p className="text-xs font-medium text-muted">Saldo disponible</p>
        <p className="mt-1 text-lg font-semibold tabular-nums text-text">
          {formatBs(user.saldoCentavos)}
        </p>
      </div>

      <nav aria-label="Secciones de la cuenta" className="flex flex-1 flex-col gap-1">
        {NAV_ITEMS.map((item) => {
          if (item.kind === "placeholder") {
            return (
              <span
                key={item.id}
                aria-disabled="true"
                title="Próximamente"
                className={`${ITEM_BASE} cursor-not-allowed text-muted opacity-50`}
              >
                <span className="shrink-0 text-muted">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </span>
            );
          }

          const active = isActivePath(pathname, item.href);
          const className = [
            ITEM_BASE,
            active
              ? "bg-action text-text"
              : "text-muted hover:bg-bg hover:text-text hover:brightness-125 active:brightness-90",
          ].join(" ");

          return (
            <Link
              key={item.id}
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={onNavigate}
              className={className}
              data-testid={`account-nav-${item.id}`}
            >
              <span className="shrink-0">{item.icon}</span>
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
