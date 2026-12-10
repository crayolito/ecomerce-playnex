import {
  CART_STORAGE_KEY,
  emptyCart,
  readCartState,
  type CartState,
} from "./cart-state";

/**
 * Adaptador de `localStorage` para el carrito. Guardas explícitas:
 * SSR (sin storage), cuota excedida o storage bloqueado (no se cae el render),
 * JSON inválido (lo absorbe `readCartState`, AC-SF-02).
 */

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
};

/** Evento interno: mismo tab, para que todos los suscriptores vean la escritura. */
export const CART_CHANGED_EVENT = "pnx:cart-changed";

function getStorage(): StorageLike | null {
  try {
    const candidate = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (!candidate) return null;
    return candidate;
  } catch {
    return null;
  }
}

export function readStoredCart(): CartState {
  const storage = getStorage();
  if (storage === null) return emptyCart();
  try {
    return readCartState(storage.getItem(CART_STORAGE_KEY));
  } catch {
    return emptyCart();
  }
}

/** `false` si no hay storage o la escritura falló (cuota); el estado en memoria sigue válido. */
export function writeStoredCart(state: CartState): boolean {
  const storage = getStorage();
  if (storage === null) return false;
  try {
    storage.setItem(CART_STORAGE_KEY, JSON.stringify(state));
  } catch {
    return false;
  }
  dispatchCartChanged();
  return true;
}

function dispatchCartChanged(): void {
  const target = globalThis as { dispatchEvent?: (event: Event) => boolean };
  if (typeof target.dispatchEvent !== "function" || typeof Event !== "function") {
    return;
  }
  try {
    target.dispatchEvent(new Event(CART_CHANGED_EVENT));
  } catch {
    // Sin eventos (entorno no navegador): la escritura ya ocurrió.
  }
}

/**
 * Notifica cambios del carrito: `storage` de otro tab y el evento interno del mismo tab.
 * Sin `addEventListener` (SSR/tests sin DOM) devuelve un no-op.
 */
export function subscribeStoredCart(listener: () => void): () => void {
  const target = globalThis as {
    addEventListener?: (type: string, cb: (event: Event) => void) => void;
    removeEventListener?: (type: string, cb: (event: Event) => void) => void;
  };
  if (
    typeof target.addEventListener !== "function" ||
    typeof target.removeEventListener !== "function"
  ) {
    return () => {};
  }

  const onStorage = (event: Event) => {
    const key = (event as Event & { key?: string | null }).key;
    // `key === null` = `localStorage.clear()` en otro tab.
    if (key === undefined || key === null || key === CART_STORAGE_KEY) {
      listener();
    }
  };
  const onLocalChange = () => {
    listener();
  };

  target.addEventListener("storage", onStorage);
  target.addEventListener(CART_CHANGED_EVENT, onLocalChange);

  return () => {
    target.removeEventListener?.("storage", onStorage);
    target.removeEventListener?.(CART_CHANGED_EVENT, onLocalChange);
  };
}
