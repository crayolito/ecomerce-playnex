"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  AdminCategoriesIcon,
  AdminChevronDownIcon,
  AdminCustomersIcon,
  AdminDashboardIcon,
  AdminEmailIcon,
  AdminHomeIcon,
  AdminInventoryIcon,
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
  /** Título del topbar cuando difiere del label visible dentro del menú. */
  sectionTitle?: string;
  /** Hijos opcionales: el ítem pasa a ser un grupo desplegable. */
  children?: readonly NavItem[];
};

/**
 * Hijos del grupo Proveedores. Debe reflejar los proveedores configurados en
 * `provider_accounts` (centralone, hexz, zonamovie): al registrar uno nuevo,
 * se agrega su entrada acá para que tenga apartado en el submenú.
 */
const PROVIDER_CHILDREN: readonly NavItem[] = [
  {
    id: "proveedor-centralone",
    label: "Central One",
    sectionTitle: "Proveedor: Central One",
    href: "/admin/proveedores/centralone",
    icon: <AdminInventoryIcon className="h-5 w-5" />,
  },
  {
    id: "proveedor-hexz",
    label: "Hexz Recargas",
    sectionTitle: "Proveedor: Hexz Recargas",
    href: "/admin/proveedores/hexz",
    icon: <AdminInventoryIcon className="h-5 w-5" />,
  },
  {
    id: "proveedor-zonamovie",
    label: "ZonaMovie",
    sectionTitle: "Proveedor: ZonaMovie",
    href: "/admin/proveedores/zonamovie",
    icon: <AdminInventoryIcon className="h-5 w-5" />,
  },
];

/**
 * Hijos del grupo Pagos: un ítem por método de pago, igual que Proveedores.
 * Debe reflejar los métodos configurados (binance_pay, qr_bob, wallet): cada
 * uno tiene su propia página con sus productos pagados y su total.
 */
const PAYMENT_CHILDREN: readonly NavItem[] = [
  {
    id: "pagos-binance-pay",
    label: "Binance Pay",
    sectionTitle: "Pagos: Binance Pay",
    href: "/admin/pagos/binance-pay",
    icon: <AdminPaymentsIcon className="h-5 w-5" />,
  },
  {
    id: "pagos-qr-bob",
    label: "QR Boliviano",
    sectionTitle: "Pagos: QR Boliviano",
    href: "/admin/pagos/qr-bob",
    icon: <AdminPaymentsIcon className="h-5 w-5" />,
  },
  {
    id: "pagos-wallet",
    label: "Saldo de la tienda",
    sectionTitle: "Pagos: Saldo de la tienda",
    href: "/admin/pagos/wallet",
    icon: <AdminPaymentsIcon className="h-5 w-5" />,
  },
];

const CONFIG_CHILDREN: readonly NavItem[] = [
  {
    id: "antifraude",
    label: "Antifraude",
    sectionTitle: "Configuración de antifraude",
    href: "/admin/configuracion/antifraude",
    icon: <AdminShieldIcon className="h-5 w-5" />,
  },
];

/** Títulos del topbar que ya no salen de un ítem visible del menú. */
const SECTION_TITLE_OVERRIDES: readonly { prefix: string; title: string }[] = [
  { prefix: "/admin/configuracion/pagos", title: "Configuración de pagos" },
  { prefix: "/admin/proveedores/fallos", title: "Fallos de proveedores" },
];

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
    id: "pagos",
    label: "Pagos",
    href: "/admin/pagos",
    icon: <AdminPaymentsIcon className="h-5 w-5" />,
    children: PAYMENT_CHILDREN,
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
    children: PROVIDER_CHILDREN,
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
    children: CONFIG_CHILDREN,
  },
];

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/admin") {
    return pathname === "/admin";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Un grupo padre solo se marca activo en su ruta exacta; en subrutas se marca
 * el hijo. Si un hijo comparte el href del padre (p. ej. "Todos"), el activo
 * es el hijo para no duplicar `aria-current`.
 */
function isItemActive(pathname: string, item: NavItem): boolean {
  if (item.children && item.children.length > 0) {
    const childOwnsExactPath = item.children.some((child) => child.href === item.href);
    return pathname === item.href && !childOwnsExactPath;
  }
  return isActivePath(pathname, item.href);
}

function navItemClass(active: boolean): string {
  return [
    "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-[filter,background-color,color] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
    active
      ? "bg-bg text-action-text"
      : "text-muted hover:bg-bg/60 hover:text-text hover:brightness-125 active:brightness-90",
  ].join(" ");
}

export function sectionTitleForPath(pathname: string): string {
  const override = SECTION_TITLE_OVERRIDES.find(
    (item) => pathname === item.prefix || pathname.startsWith(`${item.prefix}/`),
  );
  if (override) return override.title;

  const matches: NavItem[] = [];
  const visit = (items: readonly NavItem[]) => {
    for (const item of items) {
      if (isActivePath(pathname, item.href)) matches.push(item);
      if (item.children) visit(item.children);
    }
  };
  visit(NAV_ITEMS);

  let match: NavItem | null = null;
  for (const item of matches) {
    if (!match || item.href.length > match.href.length) match = item;
  }
  const title = match?.sectionTitle ?? match?.label;
  return title ?? "Admin";
}

export function AdminSidebar({ onNavigate }: AdminSidebarProps) {
  const pathname = usePathname();
  // Overrides manuales del toggle, atados a la ruta: al navegar se descartan y
  // el grupo vuelve a abrirse solo si la ruta actual es la suya o una subruta.
  const [groupOverrides, setGroupOverrides] = useState<{
    pathname: string;
    groups: Record<string, boolean>;
  }>(() => ({ pathname, groups: {} }));
  const overridesForPath =
    groupOverrides.pathname === pathname ? groupOverrides.groups : {};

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
          Playnex Admin
        </p>
      </div>

      <nav aria-label="Navegación admin" className="flex-1 overflow-y-auto p-3">
        <ul className="flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const active = isItemActive(pathname, item);
            const children = item.children ?? [];
            const hasChildren = children.length > 0;

            if (!hasChildren) {
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={navItemClass(active)}
                  >
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center">
                      {item.icon}
                    </span>
                    <span className="min-w-0 truncate">{item.label}</span>
                  </Link>
                </li>
              );
            }

            const open =
              overridesForPath[item.id] ?? isActivePath(pathname, item.href);
            return (
              <li key={item.id}>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-1">
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={`${navItemClass(active)} min-w-0 flex-1`}
                    >
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center">
                        {item.icon}
                      </span>
                      <span className="min-w-0 truncate">{item.label}</span>
                    </Link>
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={`admin-nav-group-${item.id}`}
                      aria-label={
                        open
                          ? `Ocultar opciones de ${item.label}`
                          : `Mostrar opciones de ${item.label}`
                      }
                      onClick={() =>
                        setGroupOverrides({
                          pathname,
                          groups: { ...overridesForPath, [item.id]: !open },
                        })
                      }
                      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-muted transition-[background-color,color,filter] duration-150 ease-out hover:bg-bg/60 hover:text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                    >
                      <AdminChevronDownIcon
                        className={`h-4 w-4 transition-transform duration-150 ease-out motion-reduce:transition-none ${
                          open ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  </div>

                  {open ? (
                    <ul
                      id={`admin-nav-group-${item.id}`}
                      className="ml-4 flex flex-col gap-1 border-l border-surface pl-2"
                    >
                      {children.map((child) => {
                        const childActive = isItemActive(pathname, child);
                        return (
                          <li key={child.id}>
                            <Link
                              href={child.href}
                              onClick={onNavigate}
                              aria-current={childActive ? "page" : undefined}
                              className={navItemClass(childActive)}
                            >
                              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center">
                                {child.icon}
                              </span>
                              <span className="min-w-0 truncate">{child.label}</span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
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
