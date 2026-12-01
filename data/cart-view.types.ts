/**
 * Tipos del mock de la vista Carrito (UI estática).
 * Montos en centavos enteros — nunca float.
 */

export type CartItem = {
  id: string;
  productId: string;
  nombre: string;
  categoria: string;
  varianteNombre: string;
  imagenUrl: string;
  entregaInstantanea: boolean;
  requiredFieldValue?: string | null;
  cantidad: number;
  precioUnitarioCentavos: number;
  disponible: boolean;
};

export type CartPromotion = {
  activa: boolean;
  descuentoCentavos: number;
  etiqueta?: string;
};

export type CartViewState = {
  items: CartItem[];
  promotion?: CartPromotion | null;
  /** Ausente/`null` = no mostrar línea de fee (mismo criterio que PriceBreakdown). */
  serviceFeeCentavos?: number | null;
};

export type CartViewMocks = {
  filled: CartViewState;
  empty: CartViewState;
};
