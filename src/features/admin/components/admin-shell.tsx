"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { logoutAction } from "@/features/auth-pages/actions/auth-actions";
import { ADMIN_ICON_BTN_CLASS } from "../lib/admin-ui";
import {
  AdminChevronDownIcon,
  AdminCloseIcon,
  AdminLogoutIcon,
  AdminMenuIcon,
} from "./admin-nav-icons";
import { AdminSidebar, sectionTitleForPath } from "./admin-sidebar";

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
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const userMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const sectionTitle = sectionTitleForPath(pathname);

  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!userMenuRef.current?.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setUserMenuOpen(false);
        userMenuTriggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [userMenuOpen]);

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
        <AdminSidebar />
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

          <p
            id={titleId}
            className="min-w-0 flex-1 truncate text-base font-semibold text-text"
          >
            {sectionTitle}
          </p>

          <div ref={userMenuRef} className="relative">
            <button
              ref={userMenuTriggerRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={userMenuOpen}
              aria-controls="admin-user-menu"
              onClick={() => setUserMenuOpen((open) => !open)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-text transition-[filter,background-color] duration-150 ease-out hover:bg-bg/60 hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              <span className="hidden min-w-0 flex-col items-start leading-tight sm:flex">
                <span className="max-w-40 truncate text-sm font-medium">
                  {user.nombre}
                </span>
                <span className="max-w-48 truncate text-xs text-muted">
                  {user.email}
                </span>
              </span>
              <AdminChevronDownIcon className="h-4 w-4" />
            </button>

            {userMenuOpen ? (
              <div
                id="admin-user-menu"
                role="menu"
                aria-label="Menú de usuario"
                className="absolute right-0 top-full z-30 mt-2 flex w-64 flex-col gap-1 rounded-xl border border-surface bg-surface p-2 shadow-elevate-lg"
              >
                <div className="border-b border-surface px-2 pb-2">
                  <p className="truncate text-sm font-semibold text-text">
                    {user.nombre}
                  </p>
                  <p className="truncate text-xs text-muted">{user.email}</p>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  data-testid="admin-logout"
                  className="inline-flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-sm font-medium text-muted transition-[filter,background-color,color] duration-150 ease-out hover:bg-bg/60 hover:text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                >
                  <AdminLogoutIcon className="h-5 w-5" />
                  Cerrar sesión
                </button>
              </div>
            ) : null}
          </div>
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
              <AdminSidebar onNavigate={() => setMobileOpen(false)} />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
