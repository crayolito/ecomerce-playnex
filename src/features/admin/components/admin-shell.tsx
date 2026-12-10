"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type ReactNode } from "react";
import { logoutAction } from "@/features/auth-pages/actions/auth-actions";
import { ADMIN_ICON_BTN_CLASS } from "../lib/admin-ui";
import {
  AdminCloseIcon,
  AdminLogoutIcon,
  AdminMenuIcon,
} from "./admin-nav-icons";
import { AdminSidebar } from "./admin-sidebar";

type AdminShellProps = {
  user: { nombre: string; email: string };
  children: ReactNode;
};

/**
 * Shell del panel admin: sidebar fijo (lg+) / drawer (<lg) + topbar.
 * Calco del patrón AccountLayout — sin Header/Footer públicos.
 */
export function AdminShell({ user, children }: AdminShellProps) {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  async function handleLogout() {
    await logoutAction();
    router.replace("/login");
  }

  return (
    <div
      data-testid="admin-shell"
      className="flex min-h-full flex-1 bg-bg text-text"
    >
      <div className="sticky top-0 hidden h-dvh w-72 shrink-0 border-r border-surface lg:block">
        <AdminSidebar user={user} />
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          data-testid="admin-topbar"
          className="sticky top-0 z-20 flex items-center gap-3 border-b border-surface bg-surface/95 px-4 py-3 shadow-elevate-sm"
        >
          <button
            type="button"
            aria-expanded={mobileOpen}
            aria-controls="admin-mobile-drawer"
            aria-label="Abrir menú admin"
            onClick={() => setMobileOpen(true)}
            className={`${ADMIN_ICON_BTN_CLASS} lg:hidden`}
          >
            <AdminMenuIcon className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1">
            <p id={titleId} className="truncate text-sm font-semibold text-text">
              {user.nombre}
            </p>
            <p className="truncate text-xs text-muted">Admin</p>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            data-testid="admin-logout"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted transition-[filter,color] duration-150 ease-out hover:text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <AdminLogoutIcon className="h-5 w-5" />
            <span className="hidden sm:inline">Cerrar sesión</span>
          </button>
        </header>

        <div className="relative min-w-0 flex-1">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-28 lg:h-36"
            style={{
              backgroundImage:
                "radial-gradient(ellipse 70% 100% at 0% 0%, color-mix(in srgb, var(--color-brand) 18%, transparent), transparent 70%), radial-gradient(ellipse 45% 80% at 100% 0%, color-mix(in srgb, var(--color-action) 12%, transparent), transparent 65%)",
            }}
          />
          <div className="relative z-10 min-h-full">{children}</div>
        </div>
      </div>

      {mobileOpen ? (
        <div
          id="admin-mobile-drawer"
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <button
            type="button"
            aria-label="Cerrar menú"
            className="absolute inset-0 bg-bg/80"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 flex w-[min(18rem,88vw)] flex-col border-r border-surface bg-surface shadow-elevate-lg motion-safe:animate-[pns-panel-in_200ms_cubic-bezier(0.23,1,0.32,1)]">
            <div className="flex items-center justify-end bg-surface px-3 pt-3">
              <button
                type="button"
                aria-label="Cerrar menú admin"
                onClick={() => setMobileOpen(false)}
                className={ADMIN_ICON_BTN_CLASS}
              >
                <AdminCloseIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <AdminSidebar
                user={user}
                onNavigate={() => setMobileOpen(false)}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
