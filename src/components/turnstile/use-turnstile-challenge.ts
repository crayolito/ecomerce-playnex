"use client";

import { useCallback, useReducer } from "react";
import {
  INITIAL_TURNSTILE_CHALLENGE,
  turnstileChallengeReducer,
} from "./model";

export function useTurnstileChallenge() {
  const [state, dispatch] = useReducer(
    turnstileChallengeReducer,
    INITIAL_TURNSTILE_CHALLENGE,
  );
  const setTokenFromWidget = useCallback(
    (token: string) => dispatch({ type: "tokenReceived", token }),
    [],
  );
  const clearToken = useCallback(
    () => dispatch({ type: "clearToken" }),
    [],
  );
  const resetAfterResponse = useCallback(
    () => dispatch({ type: "resetAfterResponse" }),
    [],
  );
  const resetAfterNetworkError = useCallback(
    () => dispatch({ type: "resetAfterNetworkError" }),
    [],
  );

  return {
    token: state.token,
    resetKey: state.resetKey,
    setTokenFromWidget,
    clearToken,
    resetAfterResponse,
    resetAfterNetworkError,
  };
}
