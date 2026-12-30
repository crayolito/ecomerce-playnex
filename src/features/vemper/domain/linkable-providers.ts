/**
 * Proveedores cuyo alta de plan no pide campos al comprador: `POST /lines` de
 * ZonaMovie sólo necesita `plan_id` (username/bouquets los genera el proveedor),
 * así que el mapeo variante ↔ plan es `product_variants ↔ provider_variants`.
 *
 * Central One / Hexz quedan FUERA: sus recargas pueden pedir datos por
 * producto y vincular sin ese mapeo produciría órdenes sin datos.
 *
 * Módulo puro (sin `pg`): lo comparten la acción del servidor y la UI.
 */
export const NO_INPUT_LINK_PROVIDERS = ["zonamovie"] as const;

export function supportsNoInputLinking(provider: string): boolean {
  return (NO_INPUT_LINK_PROVIDERS as readonly string[]).includes(provider);
}
