import type { ProviderCall } from "../domain/error-classification";

export type ProviderCatalogQuery = {
  limit?: number;
  cursor?: string | null;
};

export type ProviderCreateOrderItem = {
  catalogItemId: string;
  quantity: number;
  targetPayload?: Record<string, unknown>;
  /** Precio unitario esperado/máximo (decimal serializado) leído del espejo. */
  expectedUnitPrice?: string;
};

export type ProviderCreateOrderInput = {
  idempotencyKey: string;
  items: ProviderCreateOrderItem[];
  note?: string;
  correlationId: string;
};

/**
 * Contrato común de trabajo con proveedores que exponen órdenes por API
 * (Central One v1 y Hexz Recargas v1). `getOrderCodes` es opcional para
 * permitir dobles de prueba que sólo ejercitan creación/reconciliación.
 */
export type ProviderWorkMethods = {
  createOrder(input: ProviderCreateOrderInput): Promise<ProviderCall<unknown>>;
  getOrder(externalOrderId: string): Promise<ProviderCall<unknown>>;
  getOrderCodes?(externalOrderId: string): Promise<ProviderCall<unknown>>;
};

export type ProviderCatalogClient = {
  getBalance(): Promise<ProviderCall<unknown>>;
  listCatalog(query?: ProviderCatalogQuery): Promise<ProviderCall<unknown>>;
};
