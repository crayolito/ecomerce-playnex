import type { TurnstileApi } from "./types";

export const TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
export const TURNSTILE_SCRIPT_TIMEOUT_MS = 10_000;

type TurnstileWindow = Window & { turnstile?: TurnstileApi };

export type TurnstileLoaderDeps = {
  document?: Document;
  window?: TurnstileWindow;
  timeoutMs?: number;
};

export type TurnstileScriptLoader = () => Promise<TurnstileApi>;

export function createTurnstileScriptLoader(
  deps: TurnstileLoaderDeps = {},
): TurnstileScriptLoader {
  let pending: Promise<TurnstileApi> | null = null;

  return function loadTurnstileScript(): Promise<TurnstileApi> {
    const win =
      deps.window ??
      (typeof window !== "undefined" ? (window as TurnstileWindow) : undefined);
    const doc =
      deps.document ?? (typeof document !== "undefined" ? document : undefined);
    if (!win || !doc) {
      return Promise.reject(new Error("Turnstile no disponible"));
    }
    if (win.turnstile) return Promise.resolve(win.turnstile);
    if (pending) return pending;

    const timeoutMs = deps.timeoutMs ?? TURNSTILE_SCRIPT_TIMEOUT_MS;
    const existing = doc.querySelector(
      "script[data-turnstile-script]",
    ) as HTMLScriptElement | null;

    pending = new Promise<TurnstileApi>((resolve, reject) => {
      let settled = false;
      const timerHandle: { id?: ReturnType<typeof setTimeout> } = {};
      const script = existing ?? doc.createElement("script");

      const cleanup = () => {
        script.removeEventListener?.("load", onLoad);
        script.removeEventListener?.("error", onError);
        if (timerHandle.id !== undefined) clearTimeout(timerHandle.id);
      };

      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        pending = null;
        try {
          if (script.parentNode?.removeChild) {
            script.parentNode.removeChild(script);
          } else {
            script.remove?.();
          }
        } catch {
          /* el nodo ya no está en el DOM */
        }
        reject(error);
      };

      const succeed = () => {
        if (settled) return;
        const api = win.turnstile;
        if (!api) {
          fail(new Error("Turnstile no disponible"));
          return;
        }
        settled = true;
        cleanup();
        pending = null;
        resolve(api);
      };

      const onLoad = () => succeed();
      const onError = () => fail(new Error("No se pudo cargar Turnstile"));

      script.addEventListener?.("load", onLoad);
      script.addEventListener?.("error", onError);
      timerHandle.id = setTimeout(
        () => fail(new Error("Tiempo agotado cargando Turnstile")),
        timeoutMs,
      );

      if (!existing) {
        script.src = TURNSTILE_SCRIPT_URL;
        script.async = true;
        script.defer = true;
        script.setAttribute?.("data-turnstile-script", "");
        const parent = doc.head ?? doc.body ?? doc.documentElement;
        parent?.appendChild?.(script);
      }

      if (win.turnstile) succeed();
    });

    return pending;
  };
}
