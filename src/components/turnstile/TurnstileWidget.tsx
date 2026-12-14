"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { createTurnstileScriptLoader } from "./load-turnstile-script";
import {
  initialTurnstileWidgetState,
  normalizeTurnstileToken,
  shouldResetOnForeground,
  turnstileWidgetReducer,
} from "./model";
import { TurnstileSlotView } from "./TurnstileSlotView";
import type { TurnstileApi, TurnstileRenderOptions, TurnstileWidgetProps } from "./types";

export type TurnstileRenderCallbacks = {
  sitekey: string;
  onSuccess: (token: string) => void;
  onExpired: () => void;
  onError: () => void;
  onTimeout: () => void;
};

export function createTurnstileRenderOptions(
  input: TurnstileRenderCallbacks,
): TurnstileRenderOptions {
  return {
    sitekey: input.sitekey,
    callback: input.onSuccess,
    "expired-callback": input.onExpired,
    "error-callback": input.onError,
    "timeout-callback": input.onTimeout,
    theme: "dark",
    size: "flexible",
  };
}

export function TurnstileWidget({
  siteKey,
  onToken,
  resetKey = 0,
  devInputId = "turnstile-dev-token",
  describedBy,
  invalid = false,
}: TurnstileWidgetProps) {
  const isProduction = process.env.NODE_ENV === "production";
  const usableSiteKey = siteKey?.trim() ? siteKey.trim() : null;

  const [state, dispatch] = useReducer(
    turnstileWidgetReducer,
    { siteKeyUsable: usableSiteKey !== null, isProduction },
    initialTurnstileWidgetState,
  );
  const [devToken, setDevToken] = useState("");

  const onTokenRef = useRef(onToken);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<TurnstileApi | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const loaderRef = useRef<ReturnType<typeof createTurnstileScriptLoader> | null>(null);
  const tokenIssuedAtRef = useRef<number | null>(null);
  const hiddenAtRef = useRef<number | null>(null);
  const hasTokenRef = useRef(false);
  const previousResetKeyRef = useRef(resetKey);
  const previousSiteKeyRef = useRef(usableSiteKey);
  const statusRef = useRef(state.status);
  const generationRef = useRef(state.generation);

  useEffect(() => {
    statusRef.current = state.status;
    generationRef.current = state.generation;
  }, [state.generation, state.status]);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    hasTokenRef.current = state.token !== "" || devToken !== "";
  }, [state.token, devToken]);

  const clearLocalToken = useCallback(() => {
    tokenIssuedAtRef.current = null;
    onTokenRef.current("");
    setDevToken("");
  }, []);
  const clearToken = useCallback(() => {
    clearLocalToken();
    dispatch({ type: "clear-token" });
  }, [clearLocalToken]);
  const resetChallenge = useCallback(() => {
    clearLocalToken();
    dispatch({ type: "reset" });
  }, [clearLocalToken]);

  useEffect(() => {
    if (previousSiteKeyRef.current === usableSiteKey) return;
    previousSiteKeyRef.current = usableSiteKey;
    clearLocalToken();
    dispatch({ type: "configure", siteKeyUsable: usableSiteKey !== null, isProduction });
  }, [clearLocalToken, isProduction, usableSiteKey]);

  useEffect(() => {
    if (previousResetKeyRef.current === resetKey) return;
    previousResetKeyRef.current = resetKey;
    resetChallenge();
  }, [resetChallenge, resetKey]);

  useEffect(() => {
    const currentStatus = statusRef.current;
    const skipLoad = !usableSiteKey || currentStatus === "unavailable" || currentStatus === "dev-input";
    if (skipLoad) return;

    const generation = generationRef.current;
    let cancelled = false;

    if (!containerRef.current) {
      dispatch({ type: "load-error", generation });
      return;
    }
    if (currentStatus !== "expired") {
      dispatch({ type: "loading" });
    }
    if (!loaderRef.current) {
      loaderRef.current = createTurnstileScriptLoader();
    }

    loaderRef.current()
      .then((api) => {
        if (cancelled) return;
        const container = containerRef.current;
        if (!container) {
          dispatch({ type: "load-error", generation });
          return;
        }
        apiRef.current = api;
        try {
          const widgetId = api.render(
            container,
            createTurnstileRenderOptions({
              sitekey: usableSiteKey,
              onSuccess: (token: string) => {
                if (cancelled) return;
                const normalized = normalizeTurnstileToken(token);
                if (!normalized) return;
                tokenIssuedAtRef.current = Date.now();
                onTokenRef.current(normalized);
                dispatch({
                  type: "success",
                  token: normalized,
                  widgetId,
                  generation,
                });
              },
              onExpired: () => {
                if (cancelled) return;
                tokenIssuedAtRef.current = null;
                onTokenRef.current("");
                try {
                  api.reset?.(widgetId);
                } catch {
                  /* el reducer remonta por instanceKey */
                }
                dispatch({ type: "expired", widgetId, generation });
              },
              onError: () => {
                if (cancelled) return;
                tokenIssuedAtRef.current = null;
                onTokenRef.current("");
                dispatch({ type: "widget-error", widgetId, generation });
              },
              onTimeout: () => {
                if (cancelled) return;
                tokenIssuedAtRef.current = null;
                onTokenRef.current("");
                dispatch({ type: "widget-timeout", widgetId, generation });
              },
            }),
          );
          widgetIdRef.current = widgetId;
          if (cancelled) {
            try {
              api.remove?.(widgetId);
            } catch {
              /* widget ya desmontado */
            }
            return;
          }
          dispatch({ type: "ready", widgetId, generation });
        } catch {
          if (cancelled) return;
          tokenIssuedAtRef.current = null;
          onTokenRef.current("");
          dispatch({ type: "load-error", generation });
        }
      })
      .catch(() => {
        if (cancelled) return;
        tokenIssuedAtRef.current = null;
        onTokenRef.current("");
        dispatch({ type: "load-error", generation });
      });

    return () => {
      cancelled = true;
      const widgetId = widgetIdRef.current;
      const api = apiRef.current;
      if (widgetId && api) {
        try {
          api.remove?.(widgetId);
        } catch {
          /* widget ya desmontado */
        }
      }
      widgetIdRef.current = null;
    };
  }, [state.instanceKey, usableSiteKey]);

  useEffect(() => {
    const onPageHide = () => {
      clearToken();
    };
    const onPageShow = (event: Event) => {
      if ((event as PageTransitionEvent).persisted) resetChallenge();
    };
    const onVisibilityChange = () => {
      if (typeof document === "undefined") return;
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = Date.now();
        return;
      }
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      const hiddenMs =
        hiddenAtRef.current === null ? null : now - hiddenAtRef.current;
      hiddenAtRef.current = null;
      if (
        shouldResetOnForeground({
          hasToken: hasTokenRef.current,
          hiddenMs,
          now,
          issuedAt: tokenIssuedAtRef.current,
        })
      ) {
        resetChallenge();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", onPageHide);
      window.addEventListener("pageshow", onPageShow);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", onPageHide);
        window.removeEventListener("pageshow", onPageShow);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [clearToken, resetChallenge]);

  const handleDevTokenChange = useCallback((raw: string) => {
    const value = normalizeTurnstileToken(raw);
    setDevToken(value);
    tokenIssuedAtRef.current = value ? Date.now() : null;
    onTokenRef.current(value);
  }, []);

  const handleRetry = useCallback(() => {
    tokenIssuedAtRef.current = null;
    onTokenRef.current("");
    dispatch({ type: "retry" });
  }, []);

  return (
    <TurnstileSlotView
      siteKey={usableSiteKey}
      status={state.status}
      devInputId={devInputId}
      describedBy={describedBy}
      invalid={invalid}
      devToken={devToken}
      onDevTokenChange={handleDevTokenChange}
      onRetry={handleRetry}
      containerRef={containerRef}
      isProduction={isProduction}
    />
  );
}
