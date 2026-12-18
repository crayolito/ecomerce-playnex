"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ADMIN_ICON_BTN_CLASS } from "../lib/admin-ui";
import { AdminCloseIcon } from "./admin-nav-icons";

type AdminDrawerProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  /**
   * Si retorna `false`, no cierra (X / Esc / overlay). Útil para confirmar
   * cambios sin guardar; el caller puede cerrar después vía `onClose`.
   */
  beforeClose?: () => boolean | Promise<boolean>;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
};

/**
 * Panel lateral derecho (sheet). Full-width bajo md.
 * Escape + overlay + scroll lock — mismo patrón que el drawer de cuenta.
 * Padding inferior sigue visualViewport para que el teclado no tape campos.
 */
export function AdminDrawer({
  open,
  title,
  onClose,
  beforeClose,
  children,
  footer,
  testId = "admin-drawer",
}: AdminDrawerProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const closingRef = useRef(false);

  async function requestClose() {
    if (closingRef.current) return;
    closingRef.current = true;
    try {
      if (beforeClose) {
        const allowed = await beforeClose();
        if (!allowed) return;
      }
      onClose();
    } finally {
      closingRef.current = false;
    }
  }

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") void requestClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // requestClose cierra sobre beforeClose/onClose actuales; no memoizamos a propósito.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open gate only
  }, [open, beforeClose, onClose]);

  useEffect(() => {
    if (!open) return;

    const vv = window.visualViewport;
    if (!vv) return;

    function syncInset() {
      if (!vv) return;
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardInset(inset);
    }

    // Subscribe first; initial sync via rAF (no sync setState in effect body).
    const frame = requestAnimationFrame(syncInset);
    vv.addEventListener("resize", syncInset);
    vv.addEventListener("scroll", syncInset);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", syncInset);
      vv.removeEventListener("scroll", syncInset);
    };
  }, [open]);

  const effectiveInset = open ? keyboardInset : 0;

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;

    function onFocusIn(e: FocusEvent) {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (
        target.tagName !== "INPUT" &&
        target.tagName !== "TEXTAREA" &&
        target.tagName !== "SELECT"
      ) {
        return;
      }
      window.setTimeout(() => {
        target.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }, 50);
    }

    panel.addEventListener("focusin", onFocusIn);
    return () => panel.removeEventListener("focusin", onFocusIn);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid={testId}
    >
      <button
        type="button"
        aria-label="Cerrar panel"
        className="absolute inset-0 bg-bg/80"
        onClick={() => void requestClose()}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        style={effectiveInset > 0 ? { paddingBottom: effectiveInset } : undefined}
        className="absolute inset-y-0 right-0 flex h-dvh w-full max-w-lg flex-col border-l border-surface bg-surface shadow-elevate-lg outline-none motion-safe:animate-[pns-panel-in_200ms_cubic-bezier(0.23,1,0.32,1)] md:w-[min(28rem,100vw)]"
      >
        <header className="flex items-center gap-3 border-b border-surface px-4 py-3">
          <h2
            id={titleId}
            className="min-w-0 flex-1 truncate text-base font-semibold text-text"
          >
            {title}
          </h2>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => void requestClose()}
            className={ADMIN_ICON_BTN_CLASS}
          >
            <AdminCloseIcon className="h-5 w-5" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
        {footer ? (
          <footer className="border-t border-surface px-4 py-3">{footer}</footer>
        ) : null}
      </div>
    </div>
  );
}
