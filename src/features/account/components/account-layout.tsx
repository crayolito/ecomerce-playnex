"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import type { AccountRole, AccountUser } from "../../../../data/account.types";
import { AccountSidebar } from "./account-sidebar";
import { CloseIcon, MenuIcon } from "./account-nav-icons";

type AccountLayoutProps = {
  /** Determina el texto de bienvenida en Resumen y el badge del sidebar. */
  role: AccountRole;
  user: AccountUser;
  children: ReactNode;
};

/**
 * Shell del panel de cuenta: sidebar propio (sin Header/Footer públicos).
 * Desktop: sidebar fijo. Mobile: drawer overlay.
 */
export function AccountLayout({ role, user, children }: AccountLayoutProps) {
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

  return (
    <div
      data-testid="account-layout"
      className="flex min-h-full flex-1 bg-bg text-text"
    >
      {/* Desktop sidebar */}
      <div className="sticky top-0 hidden h-dvh w-72 shrink-0 border-r border-surface lg:block">
        <AccountSidebar user={user} role={role} />
      </div>

      {/* Mobile top bar */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-surface bg-surface/95 px-4 py-3 shadow-elevate-sm lg:hidden">
          <button
            type="button"
            aria-expanded={mobileOpen}
            aria-controls="account-mobile-drawer"
            aria-label="Abrir menú de cuenta"
            onClick={() => setMobileOpen(true)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <MenuIcon className="h-5 w-5" />
          </button>
          <p id={titleId} className="text-sm font-semibold text-text">
            Mi cuenta
          </p>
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

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div
          id="account-mobile-drawer"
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
                aria-label="Cerrar menú de cuenta"
                onClick={() => setMobileOpen(false)}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted transition-[filter,color] duration-150 ease-out hover:text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <CloseIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <AccountSidebar
                user={user}
                role={role}
                onNavigate={() => setMobileOpen(false)}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
