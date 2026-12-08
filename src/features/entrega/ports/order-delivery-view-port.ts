import type {
  OrderDeliveryItemDTO,
  OrderDeliveryViewDTO,
  OrderDeliveryViewInput,
} from "../application/get-order-delivery-view";

/**
 * Contrato que consume Storefront (AC-E18): resuelve el token → `orderId`
 * (o la sesión dueña) y delega. No duplica query, allowlist ni descifrado.
 */
export type OrderDeliveryViewPort = {
  getOrderDeliveryView(input: OrderDeliveryViewInput): Promise<OrderDeliveryViewDTO>;
};

export type { OrderDeliveryItemDTO, OrderDeliveryViewDTO, OrderDeliveryViewInput };
