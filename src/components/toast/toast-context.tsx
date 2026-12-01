"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type ToastVariant = "success" | "error" | "info";

export type ToastItem = {
  id: string;
  message: string;
  variant: ToastVariant;
};

type ToastApi = {
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
  dismiss: (id: string) => void;
};

type ToastContextValue = {
  toasts: ToastItem[];
  api: ToastApi;
};

const ToastContext = createContext<ToastContextValue | null>(null);

const AUTO_DISMISS_MS = 3000;

let toastBridge: ToastApi | null = null;

/** API global mock — usable fuera de hooks (handlers simples). */
export const toast: ToastApi = {
  success: (message) => toastBridge?.success(message),
  error: (message) => toastBridge?.error(message),
  info: (message) => toastBridge?.info(message),
  dismiss: (id) => toastBridge?.dismiss(id),
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (variant: ToastVariant, message: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((current) => [...current, { id, message, variant }]);
      const timer = window.setTimeout(() => dismiss(id), AUTO_DISMISS_MS);
      timersRef.current.set(id, timer);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (message) => push("success", message),
      error: (message) => push("error", message),
      info: (message) => push("info", message),
      dismiss,
    }),
    [dismiss, push],
  );

  useEffect(() => {
    toastBridge = api;
    return () => {
      if (toastBridge === api) toastBridge = null;
    };
  }, [api]);

  const value = useMemo(() => ({ toasts, api }), [toasts, api]);

  return (
    <ToastContext.Provider value={value}>{children}</ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast debe usarse dentro de ToastProvider");
  }
  return ctx.api;
}

export function useToastItems(): ToastItem[] {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToastItems debe usarse dentro de ToastProvider");
  }
  return ctx.toasts;
}
