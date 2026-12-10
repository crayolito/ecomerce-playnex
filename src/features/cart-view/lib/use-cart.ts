"use client";

import { useSyncExternalStore } from "react";
import type { CartState } from "./cart-state";
import {
  addCartLine,
  clearCartStore,
  getServerCartSnapshot,
  readCartSnapshot,
  removeCartLine,
  setCartLineQuantity,
  subscribeCartStore,
} from "./cart-store";

export type UseCartResult = {
  /** `null` hasta hidratar (primer render no lee `localStorage`, AC-SF-04). */
  state: CartState | null;
  addLine: typeof addCartLine;
  removeLine: typeof removeCartLine;
  setQuantity: typeof setCartLineQuantity;
  clear: typeof clearCartStore;
};

export function useCart(): UseCartResult {
  const state = useSyncExternalStore(
    subscribeCartStore,
    readCartSnapshot,
    getServerCartSnapshot,
  );
  return {
    state,
    addLine: addCartLine,
    removeLine: removeCartLine,
    setQuantity: setCartLineQuantity,
    clear: clearCartStore,
  };
}
