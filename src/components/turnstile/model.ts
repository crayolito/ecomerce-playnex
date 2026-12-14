import type { TurnstileWidgetStatus } from "./types";

/** Margen de seguridad sobre la expiración de 300 s de Turnstile. */
export const FOREGROUND_RESET_MS = 240_000;

export function normalizeTurnstileToken(raw: string): string {
  return raw.trim();
}

export type TurnstileWidgetState = {
  status: TurnstileWidgetStatus;
  token: string;
  instanceKey: number;
  generation: number;
  widgetId: string | null;
};

export type TurnstileWidgetEvent =
  | { type: "configure"; siteKeyUsable: boolean; isProduction: boolean }
  | { type: "loading" }
  | { type: "unavailable" }
  | { type: "dev-input" }
  | { type: "ready"; widgetId: string; generation: number }
  | { type: "success"; token: string; widgetId: string; generation: number }
  | { type: "expired"; widgetId: string; generation: number }
  | { type: "widget-error"; widgetId: string; generation: number }
  | { type: "widget-timeout"; widgetId: string; generation: number }
  | { type: "load-error"; generation: number }
  | { type: "reset" }
  | { type: "retry" }
  | { type: "clear-token" };

export function initialTurnstileWidgetState(input: {
  siteKeyUsable: boolean;
  isProduction: boolean;
}): TurnstileWidgetState {
  const status: TurnstileWidgetStatus = input.siteKeyUsable
    ? "idle"
    : input.isProduction
      ? "unavailable"
      : "dev-input";
  return {
    status,
    token: "",
    instanceKey: 0,
    generation: 0,
    widgetId: null,
  };
}

function isStale(
  state: TurnstileWidgetState,
  generation: number,
  widgetId?: string,
): boolean {
  if (generation !== state.generation) return true;
  if (widgetId !== undefined && state.widgetId !== null && widgetId !== state.widgetId) {
    return true;
  }
  return false;
}

export function turnstileWidgetReducer(
  state: TurnstileWidgetState,
  event: TurnstileWidgetEvent,
): TurnstileWidgetState {
  switch (event.type) {
    case "configure":
      return {
        status: event.siteKeyUsable
          ? "loading"
          : event.isProduction
            ? "unavailable"
            : "dev-input",
        token: "",
        instanceKey: state.instanceKey + 1,
        generation: state.generation + 1,
        widgetId: null,
      };
    case "loading":
      return { ...state, status: "loading", widgetId: null };
    case "unavailable":
      return { ...state, status: "unavailable", token: "", widgetId: null };
    case "dev-input":
      return { ...state, status: "dev-input", token: "", widgetId: null };
    case "ready":
      if (isStale(state, event.generation, event.widgetId)) return state;
      return { ...state, status: "ready", widgetId: event.widgetId };
    case "success": {
      if (isStale(state, event.generation, event.widgetId)) return state;
      const token = normalizeTurnstileToken(event.token);
      if (!token) {
        return {
          ...state,
          status: "error",
          token: "",
          generation: state.generation + 1,
          widgetId: null,
        };
      }
      return { ...state, status: "success", token };
    }
    case "expired":
      if (isStale(state, event.generation, event.widgetId)) return state;
      return {
        ...state,
        status: "expired",
        token: "",
        instanceKey: state.instanceKey + 1,
        generation: state.generation + 1,
        widgetId: null,
      };
    case "widget-error":
    case "widget-timeout":
      if (isStale(state, event.generation, event.widgetId)) return state;
      return {
        ...state,
        status: "error",
        token: "",
        generation: state.generation + 1,
        widgetId: null,
      };
    case "load-error":
      if (event.generation !== state.generation) return state;
      return {
        ...state,
        status: "error",
        token: "",
        generation: state.generation + 1,
        widgetId: null,
      };
    case "reset": {
      const keepMode =
        state.status === "unavailable" || state.status === "dev-input";
      return {
        ...state,
        status: keepMode ? state.status : "loading",
        token: "",
        instanceKey: state.instanceKey + 1,
        generation: state.generation + 1,
        widgetId: null,
      };
    }
    case "retry":
      return {
        ...state,
        status: "loading",
        token: "",
        instanceKey: state.instanceKey + 1,
        generation: state.generation + 1,
        widgetId: null,
      };
    case "clear-token":
      return state.token === "" ? state : { ...state, token: "" };
  }
}

export type TurnstileChallengeState = {
  token: string;
  resetKey: number;
};

export const INITIAL_TURNSTILE_CHALLENGE: TurnstileChallengeState = {
  token: "",
  resetKey: 0,
};

export type TurnstileChallengeAction =
  | { type: "tokenReceived"; token: string }
  | { type: "clearToken" }
  | { type: "resetAfterResponse" }
  | { type: "resetAfterNetworkError" };

export function resetAfterResponse(
  state: TurnstileChallengeState,
): TurnstileChallengeState {
  return { token: "", resetKey: state.resetKey + 1 };
}

export function resetAfterNetworkError(
  state: TurnstileChallengeState,
): TurnstileChallengeState {
  return { ...state };
}

export function turnstileChallengeReducer(
  state: TurnstileChallengeState,
  action: TurnstileChallengeAction,
): TurnstileChallengeState {
  switch (action.type) {
    case "tokenReceived":
      return { ...state, token: normalizeTurnstileToken(action.token) };
    case "clearToken":
      return { ...state, token: "" };
    case "resetAfterResponse":
      return resetAfterResponse(state);
    case "resetAfterNetworkError":
      return resetAfterNetworkError(state);
  }
}

export function shouldResetOnForeground(input: {
  hasToken: boolean;
  hiddenMs: number | null;
  now: number;
  issuedAt: number | null;
}): boolean {
  if (input.hasToken) return true;
  if (input.hiddenMs !== null && input.hiddenMs >= FOREGROUND_RESET_MS) {
    return true;
  }
  if (
    input.issuedAt !== null &&
    input.now - input.issuedAt >= FOREGROUND_RESET_MS
  ) {
    return true;
  }
  return false;
}
