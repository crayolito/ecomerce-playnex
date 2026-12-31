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
  pause: (id: string) => void;
  resume: (id: string) => void;
};

type ToastTimer = {
  timeoutId: number | null;
  startedAt: number;
  remaining: number;
  paused: boolean;
};

type ToastContextValue = {
  toasts: ToastItem[];
  api: ToastApi;
};

const ToastContext = createContext<ToastContextValue | null>(null);

export const AUTO_DISMISS_MS = 3000;

let toastBridge: ToastApi | null = null;

/** API global mock — usable fuera de hooks (handlers simples). */
export const toast: ToastApi = {
  success: (message) => toastBridge?.success(message),
  error: (message) => toastBridge?.error(message),
  info: (message) => toastBridge?.info(message),
  dismiss: (id) => toastBridge?.dismiss(id),
  pause: (id) => toastBridge?.pause(id),
  resume: (id) => toastBridge?.resume(id),
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ToastTimer>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer?.timeoutId != null) {
      window.clearTimeout(timer.timeoutId);
    }
    timersRef.current.delete(id);
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const scheduleTimer = useCallback(
    (id: string) => {
      const entry = timersRef.current.get(id);
      if (!entry || entry.paused) return;
      entry.startedAt = Date.now();
      entry.timeoutId = window.setTimeout(() => dismiss(id), entry.remaining);
    },
    [dismiss],
  );

  const pause = useCallback((id: string) => {
    const entry = timersRef.current.get(id);
    if (!entry || entry.paused) return;
    if (entry.timeoutId != null) {
      window.clearTimeout(entry.timeoutId);
      entry.timeoutId = null;
    }
    entry.remaining = Math.max(0, entry.remaining - (Date.now() - entry.startedAt));
    entry.paused = true;
  }, []);

  const resume = useCallback(
    (id: string) => {
      const entry = timersRef.current.get(id);
      if (!entry || !entry.paused) return;
      entry.paused = false;
      scheduleTimer(id);
    },
    [scheduleTimer],
  );

  const push = useCallback(
    (variant: ToastVariant, message: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((current) => [...current, { id, message, variant }]);
      timersRef.current.set(id, {
        timeoutId: null,
        startedAt: Date.now(),
        remaining: AUTO_DISMISS_MS,
        paused: false,
      });
      scheduleTimer(id);
    },
    [scheduleTimer],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (message) => push("success", message),
      error: (message) => push("error", message),
      info: (message) => push("info", message),
      dismiss,
      pause,
      resume,
    }),
    [dismiss, pause, push, resume],
  );

  useEffect(() => {
    toastBridge = api;
    return () => {
      if (toastBridge === api) toastBridge = null;
    };
  }, [api]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const entry of timers.values()) {
        if (entry.timeoutId != null) window.clearTimeout(entry.timeoutId);
      }
      timers.clear();
    };
  }, []);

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
