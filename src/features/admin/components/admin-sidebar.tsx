"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import {
  AdminCategoriesIcon,
  AdminCustomersIcon,
  AdminDashboardIcon,
  AdminEmailIcon,
  AdminHomeIcon,
  AdminOrdersIcon,
  AdminPagesIcon,
  AdminPaymentsIcon,
  AdminProductsIcon,
  AdminSettingsIcon,
  AdminShieldIcon,
  AdminStoreIcon,
  AdminSuppliersIcon,
  AdminTicketsIcon,
  AdminThemeIcon,
} from "./admin-nav-icons";

type AdminSidebarProps = {
  onNavigate?: () => void;
};

type NavItem = {
  id: string;
  label: string;
  href: string;
  icon: ReactNode;
};

const NAV_ITEMS: NavItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    href: "/admin",
    icon: <AdminDashboardIcon className="h-5 w-5" />,
  },
  {
    id: "home",
    label: "Home",
    href: "/admin/home",
    icon: <AdminHomeIcon className="h-5 w-5" />,
  },
  {
    id: "productos",
    label: "Productos",
    href: "/admin/productos",
    icon: <AdminProductsIcon className="h-5 w-5" />,
  },
  {
    id: "categorias",
    label: "Categorías",
    href: "/admin/categorias",
    icon: <AdminCategoriesIcon className="h-5 w-5" />,
  },
  {
    id: "pedidos",
    label: "Pedidos",
    href: "/admin/pedidos",
    icon: <AdminOrdersIcon className="h-5 w-5" />,
  },
  {
    id: "clientes",
    label: "Clientes",
    href: "/admin/clientes",
    icon: <AdminCustomersIcon className="h-5 w-5" />,
  },
  {
    id: "proveedores",
    label: "Proveedores",
    href: "/admin/proveedores",
    icon: <AdminSuppliersIcon className="h-5 w-5" />,
  },
  {
    id: "soporte",
    label: "Soporte",
    href: "/admin/conversaciones",
    icon: <AdminTicketsIcon className="h-5 w-5" />,
  },
  {
    id: "paginas",
    label: "Páginas",
    href: "/admin/paginas",
    icon: <AdminPagesIcon className="h-5 w-5" />,
  },
  {
    id: "plantillas-email",
    label: "Plantillas de email",
    href: "/admin/plantillas-email",
    icon: <AdminEmailIcon className="h-5 w-5" />,
  },
  {
    id: "tema",
    label: "Tema del sitio",
    href: "/admin/tema",
    icon: <AdminThemeIcon className="h-5 w-5" />,
  },
  {
    id: "configuracion",
    label: "Configuración",
    href: "/admin/configuracion",
    icon: <AdminSettingsIcon className="h-5 w-5" />,
  },
  {
    id: "antifraude",
    label: "Configuración de antifraude",
    href: "/admin/configuracion/antifraude",
    icon: <AdminShieldIcon className="h-5 w-5" />,
  },
  {
    id: "pagos",
    label: "Configuración de pagos",
    href: "/admin/configuracion/pagos",
    icon: <AdminPaymentsIcon className="h-5 w-5" />,
  },
];

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/admin") {
    return pathname === "/admin";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function sectionTitleForPath(pathname: string): string {
  let match: NavItem | null = null;
  for (const item of NAV_ITEMS) {
    if (!isActivePath(pathname, item.href)) continue;
    if (!match || item.href.length > match.href.length) match = item;
  }
  return match?.label ?? "Admin";
}

export function AdminSidebar({ onNavigate }: AdminSidebarProps) {
  const pathname = usePathname();

  return (
    <aside
      data-testid="admin-sidebar"
      className="flex h-full flex-col bg-surface"
    >
      <div className="border-b border-surface px-4 py-5">
        <p
          data-testid="admin-brand"
          className="text-xs font-medium uppercase tracking-wide text-muted"
        >
          PlayNex Admin
        </p>
      </div>

      <nav aria-label="Navegación admin" className="flex-1 overflow-y-auto p-3">
        <ul className="flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <li key={item.id}>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={[
                    "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-[filter,background-color,color] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                    active
                      ? "bg-bg text-action-text"
                      : "text-muted hover:bg-bg/60 hover:text-text hover:brightness-125 active:brightness-90",
                  ].join(" ")}
                >
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center">
                    {item.icon}
                  </span>
                  <span className="min-w-0 truncate">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="mt-4 border-t border-surface pt-4">
          <Link
            href="/"
            target="_blank"
            rel="noreferrer"
            onClick={onNavigate}
            data-testid="admin-ver-tienda"
            className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-muted transition-[filter,background-color,color] duration-150 ease-out hover:bg-bg/60 hover:text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center">
              <AdminStoreIcon className="h-5 w-5" />
            </span>
            <span className="min-w-0 truncate">Ver tienda</span>
          </Link>
        </div>
      </nav>
    </aside>
  );
}
