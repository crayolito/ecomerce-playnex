import {
  addLine,
  clearCart,
  removeLine,
  setQuantity,
  type CartLineInput,
  type CartState,
} from "./cart-state";
import {
  readStoredCart,
  subscribeStoredCart,
  writeStoredCart,
} from "./cart-storage";

/**
 * Store del carrito para `useSyncExternalStore`.
 *
 * `getServerSnapshot` devuelve `null`: el primer render (SSR e hidratación) no
 * lee `localStorage`, así que no hay mismatch (AC-SF-04). Las mutaciones son
 * puras en `cart-state.ts`; acá solo se persisten y se notifica.
 */

let snapshot: CartState | null = null;
const listeners = new Set<() => void>();
let unsubscribeStorage: (() => void) | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

function hydrate(): CartState {
  if (snapshot === null) {
    snapshot = readStoredCart();
  }
  return snapshot;
}

function commit(next: CartState): void {
  snapshot = next;
  writeStoredCart(next);
  emit();
}

export function subscribeCartStore(listener: () => void): () => void {
  listeners.add(listener);
  if (unsubscribeStorage === null) {
    unsubscribeStorage = subscribeStoredCart(() => {
      snapshot = readStoredCart();
      emit();
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && unsubscribeStorage !== null) {
      unsubscribeStorage();
      unsubscribeStorage = null;
    }
  };
}

export function readCartSnapshot(): CartState | null {
  return hydrate();
}

export function getServerCartSnapshot(): null {
  return null;
}

export function addCartLine(input: CartLineInput): void {
  commit(addLine(hydrate(), input));
}

/** `key` es `lineKey(line)` (variante + inputData). */
export function removeCartLine(key: string): void {
  commit(removeLine(hydrate(), key));
}

export function setCartLineQuantity(key: string, quantity: number): void {
  commit(setQuantity(hydrate(), key, quantity));
}

export function clearCartStore(): void {
  commit(clearCart(hydrate()));
}
