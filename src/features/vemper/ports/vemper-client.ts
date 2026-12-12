import type { ProviderCall } from "../domain/error-classification";

/**
 * Contrato del cliente de Vemper (`docs/proveedores/vemper-api.md`): saldo,
 * catálogo paginado, creación y consulta de pedidos. `POST /orders` queda fuera
 * del probe de solo lectura —crea pedido y descuenta saldo—, así que sólo lo
 * ejercita la suite con HTTP simulado.
 */

export type VemperProductQuery = {
  /** El proveedor pagina sólo con `page` **y** `limit`: con uno solo ignora ambos
   * y devuelve el catálogo completo (264 productos al 2026-12-10). */
  page: number;
  limit: number;
};

export type VemperOrderProductInput = {
  /** `id` del precio (uuid), **no** el `product_id` del producto (§4.3). */
  priceId: string;
  quantity: number;
  /** Keys reales de `additional_fields_required` (`player_id`, `server_id`), no los labels. */
  additionalFields?: Record<string, string>;
};

export type VemperCreateOrderInput = {
  /** Identificador nuestro; el proveedor garantiza idempotencia por este valor. */
  orderId: string;
  products: VemperOrderProductInput[];
  /** Trazabilidad en `provider_requests`; no viaja al proveedor. */
  correlationId: string;
};

/**
 * Resultado con el sobre `{ data }` ya desenvuelto: el `body` es el payload de
 * `data`, nunca la raíz de la respuesta (§9.1). El mapeo a columnas vive en la
 * capa que conoce el espejo.
 */
export type VemperCall = ProviderCall<unknown>;

export interface VemperClient {
  /** `GET /balance` — saldo en USD. */
  getBalance(): Promise<VemperCall>;
  /** `GET /products`; sin paginar devuelve el catálogo completo. */
  listProducts(query?: VemperProductQuery): Promise<VemperCall>;
  /** `GET /categories` — taxonomía del proveedor (AC-CAT-1); el payload es un array en `data`. */
  listCategories(): Promise<VemperCall>;
  /** `POST /orders` — crea pedido y descuenta saldo; idempotente por `orderId`. */
  createOrder(input: VemperCreateOrderInput): Promise<VemperCall>;
  /** `GET /orders/:id` — NV-1 abierto: se consulta con el id que devolvió el create. */
  getOrder(orderId: string): Promise<VemperCall>;
}
