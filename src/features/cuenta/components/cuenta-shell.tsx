"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { WordMark } from "@/components/word-mark";
import { buttonClassName } from "@/components/ui/button";
import { AccountRoundAvatar } from "../../account/components/account-round-avatar";
import { CloseIcon, MenuIcon } from "../../account/components/account-nav-icons";
import { logoutAction } from "../../auth-pages/actions/auth-actions";

type CuentaShellProps = {
  fullName: string | null;
  email: string;
  /** Preset guardado o michi default estable, ya resuelto en servidor. */
  avatarSrc: string;
  children: ReactNode;
};

const NAV = [
  { href: "/cuenta", label: "Resumen" },
  { href: "/cuenta/ordenes", label: "Órdenes" },
  { href: "/cuenta/giftcards", label: "Gift Cards" },
  { href: "/cuenta/soporte-garantias", label: "Soporte y Garantías" },
  { href: "/cuenta/billetera", label: "Billetera" },
  { href: "/cuenta/ajustes", label: "Ajustes" },
] as const;

const DRAWER_FOCUSABLE_SELECTOR =
  'a[href],button:not([disabled]),select:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Shell de `/cuenta` (U7): navegación propia sin Header/Footer públicos.
 * Incluye todas las secciones reales de cuenta, retorno a la tienda y drawer
 * móvil con foco atrapado y cierre por Escape. El ítem activo se marca en
 * bloque brand sólido (dirección de arte §1/§5).
 */
export function CuentaShell({ fullName, email, avatarSrc, children }: CuentaShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const drawer = drawerRef.current;
    const focusable = drawer
      ? Array.from(drawer.querySelectorAll<HTMLElement>(DRAWER_FOCUSABLE_SELECTOR))
      : [];
    focusable[0]?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileOpen(false);
        menuButtonRef.current?.focus();
        return;
      }
      if (event.key !== "Tab") return;
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !drawer?.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  function closeMenu() {
    setMobileOpen(false);
    menuButtonRef.current?.focus();
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logoutAction();
      router.replace("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  const nav = (
    <nav aria-label="Secciones de cuenta" className="flex flex-col gap-1 p-3">
      <Link
        href="/"
        onClick={closeMenu}
        className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-muted transition-colors duration-150 ease-out hover:bg-surface hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        ← Volver a la tienda
      </Link>
      <div className="my-2 h-px bg-white/10" aria-hidden="true" />
      {NAV.map((item) => {
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={closeMenu}
            aria-current={active ? "page" : undefined}
            className={[
              "inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold transition-colors duration-150 ease-out",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
              active
                ? "bg-brand text-text"
                : "text-muted hover:bg-surface hover:text-text",
            ].join(" ")}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  const accountBlock = (
    <div className="border-t border-white/10 p-3">
      <div className="rounded-md border border-white/10 bg-surface p-3">
        <div className="flex items-center gap-3">
          <AccountRoundAvatar
            src={avatarSrc}
            alt="Tu avatar"
            size="sm"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-text">
              {fullName ?? "Tu cuenta"}
            </p>
            <p className="truncate text-xs text-muted">{email}</p>
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={handleLogout}
        disabled={loggingOut}
        className={buttonClassName("outline", "md", "mt-2 w-full")}
      >
        {loggingOut ? "Saliendo…" : "Cerrar sesión"}
      </button>
    </div>
  );

  return (
    <div data-testid="cuenta-shell" className="flex min-h-dvh flex-1 bg-bg text-text">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-white/10 bg-bg lg:flex">
        <div className="border-b border-white/10 px-4 py-5">
          <WordMark sizeClassName="text-lg font-semibold tracking-tight" />
          <p className="mt-1 text-xs text-muted">Mi cuenta</p>
        </div>
        <div className="flex-1 overflow-y-auto">{nav}</div>
        {accountBlock}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-white/10 bg-bg px-4 py-3 lg:hidden">
          <button
            ref={menuButtonRef}
            type="button"
            aria-expanded={mobileOpen}
            aria-controls="cuenta-mobile-drawer"
            aria-label="Abrir menú de cuenta"
            onClick={() => setMobileOpen(true)}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-text hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <MenuIcon />
          </button>
          <WordMark sizeClassName="text-sm font-semibold tracking-tight" />
          <span className="ml-auto">
            <AccountRoundAvatar src={avatarSrc} alt="Tu avatar" size="xs" />
          </span>
        </header>

        <div className="relative min-w-0 flex-1">{children}</div>
      </div>

      {mobileOpen ? (
        <div
          id="cuenta-mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menú de cuenta"
          className="fixed inset-0 z-40 lg:hidden"
        >
          <button
            type="button"
            aria-label="Cerrar menú"
            className="absolute inset-0 bg-bg/80"
            onClick={closeMenu}
          />
          <div
            ref={drawerRef}
            className="absolute inset-y-0 left-0 flex w-[min(18rem,88vw)] flex-col border-r border-white/10 bg-bg shadow-elevate-lg"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <WordMark sizeClassName="text-base font-semibold tracking-tight" />
              <button
                type="button"
                aria-label="Cerrar menú de cuenta"
                onClick={closeMenu}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted hover:bg-surface hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <CloseIcon />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {nav}
              {accountBlock}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
