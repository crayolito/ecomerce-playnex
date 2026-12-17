"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type UnsavedLeaveAction = "discard" | "save";

type PendingLeave = {
  proceed: () => void;
};

/**
 * Guard estilo Shopify: si `dirty`, bloquea beforeunload y deja pedir
 * confirmación (Descartar / Guardar) antes de salir. Escape cierra el modal
 * sin salir (seguir editando).
 */
export function useUnsavedChangesGuard(input: {
  dirty: boolean;
  onSave: () => Promise<boolean>;
}) {
  const { dirty, onSave } = input;
  const [pending, setPending] = useState<PendingLeave | null>(null);
  const [busy, setBusy] = useState(false);
  const dirtyRef = useRef(dirty);

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const requestLeave = useCallback(
    (proceed: () => void) => {
      if (!dirtyRef.current) {
        proceed();
        return;
      }
      setPending({ proceed });
    },
    [],
  );

  const stay = useCallback(() => {
    if (busy) return;
    setPending(null);
  }, [busy]);

  const discard = useCallback(() => {
    if (busy || !pending) return;
    const next = pending.proceed;
    setPending(null);
    next();
  }, [busy, pending]);

  const saveAndLeave = useCallback(async () => {
    if (busy || !pending) return;
    setBusy(true);
    try {
      const ok = await onSave();
      if (!ok) return;
      const next = pending.proceed;
      setPending(null);
      next();
    } finally {
      setBusy(false);
    }
  }, [busy, onSave, pending]);

  return {
    open: pending !== null,
    busy,
    requestLeave,
    stay,
    discard,
    saveAndLeave,
  };
}
