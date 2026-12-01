import type { CartViewMocks } from "./cart-view.types";

/**
 * Fuente única de mocks para la vista Carrito.
 * - filled: 3 disponibles + 1 OOS; promo activa a nivel carrito; fee number.
 * - empty: items [].
 * productId alineados a PDP existentes para el link Editar.
 */
export const cartViewMocks: CartViewMocks = {
  filled: {
    items: [
      {
        id: "cart-gift-25",
        productId: "prod-gift",
        nombre: "Gift Card Digital",
        categoria: "Gift Cards",
        varianteNombre: "$25",
        imagenUrl: "/placeholders/product-gift.svg",
        entregaInstantanea: true,
        requiredFieldValue: "nombre@ejemplo.com",
        cantidad: 2,
        precioUnitarioCentavos: 2500,
        disponible: true,
      },
      {
        id: "cart-stream-50",
        productId: "prod-stream",
        nombre: "Suscripción Streaming",
        categoria: "Streaming",
        varianteNombre: "$50",
        imagenUrl: "/placeholders/product-stream.svg",
        entregaInstantanea: false,
        requiredFieldValue: null,
        cantidad: 1,
        precioUnitarioCentavos: 5000,
        disponible: true,
      },
      {
        id: "cart-games-10",
        productId: "prod-gift-games",
        nombre: "Gift Card Juegos",
        categoria: "Gift Cards",
        varianteNombre: "$10",
        imagenUrl: "/placeholders/product-game.svg",
        entregaInstantanea: true,
        requiredFieldValue: null,
        cantidad: 1,
        precioUnitarioCentavos: 1000,
        disponible: true,
      },
      {
        id: "cart-mobile-oos",
        productId: "prod-gift-mobile",
        nombre: "Gift Card Recarga",
        categoria: "Gift Cards",
        varianteNombre: "$20",
        imagenUrl: "/placeholders/product-mobile.svg",
        entregaInstantanea: false,
        requiredFieldValue: null,
        cantidad: 1,
        precioUnitarioCentavos: 2000,
        disponible: false,
      },
    ],
    promotion: {
      activa: true,
      descuentoCentavos: 500,
      etiqueta: "Promo carrito",
    },
    serviceFeeCentavos: 50,
  },
  empty: {
    items: [],
    promotion: null,
    serviceFeeCentavos: 50,
  },
};
