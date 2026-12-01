import type { Product, ProductDetailMocks } from "./product-detail.types";

/**
 * Fuente única de mocks para la PDP.
 * - `prod-gift`: con promoción activa (-20%).
 * - `prod-stream`: sin promoción (contraste visual).
 * - Moneda display: USD (vía formatPrice kind fijo).
 */
export const productDetailMocks: ProductDetailMocks = {
  products: [
    {
      id: "prod-gift",
      name: "Gift Card Digital",
      category: "Gift Cards",
      imageSrc: "/placeholders/slide-gift.svg",
      imageAlt: "Fondo promocional de gift card digital",
      imageWidth: 1200,
      imageHeight: 400,
      tileSrc: "/placeholders/product-gift.svg",
      tileAlt: "Ícono de gift card digital",
      description:
        "Código digital genérico para tiendas online y entretenimiento. Elegí la denominación, indicá el correo de entrega y recibí el código por email.",
      howItWorks:
        "1) Seleccioná la denominación. 2) Indicá el correo donde entregamos el código. 3) Completá el pago en el siguiente paso (próximamente). El código llega al correo indicado una vez confirmado el pedido.",
      terms:
        "Producto digital no reembolsable una vez entregado el código. El comprador es responsable de la dirección de correo. PlayNexStore no se asocia a marcas de terceros; el mock usa denominaciones genéricas del mismo producto.",
      serviceFeeCentavos: 50,
      promotion: {
        activa: true,
        porcentajeDescuento: 20,
        etiqueta: "Oferta",
      },
      requiredFields: [
        {
          id: "delivery-email",
          label: "Correo de entrega",
          required: true,
          placeholder: "nombre@ejemplo.com",
          inputType: "email",
        },
        {
          id: "note",
          label: "Nota",
          required: false,
          placeholder: "Opcional — mensaje para el destinatario",
          inputType: "textarea",
        },
      ],
      variants: [
        {
          id: "gift-10",
          name: "$10",
          precioCentavos: 1000,
          stock: "available",
          maxQuantity: 10,
        },
        {
          id: "gift-25",
          name: "$25",
          precioCentavos: 2500,
          stock: "available",
          maxQuantity: 10,
        },
        {
          id: "gift-50",
          name: "$50",
          precioCentavos: 5000,
          stock: "available",
          maxQuantity: 8,
        },
        {
          id: "gift-75",
          name: "$75",
          precioCentavos: 7500,
          stock: "available",
          maxQuantity: 5,
        },
        {
          id: "gift-100",
          name: "$100",
          precioCentavos: 10000,
          stock: "available",
          maxQuantity: 5,
        },
        {
          id: "gift-150",
          name: "$150",
          precioCentavos: 15000,
          stock: "out_of_stock",
          maxQuantity: 3,
        },
      ],
    },
    {
      id: "prod-stream",
      name: "Suscripción Streaming",
      category: "Streaming",
      imageSrc: "/placeholders/slide-stream.svg",
      imageAlt: "Fondo de suscripción streaming",
      imageWidth: 1200,
      imageHeight: 400,
      tileSrc: "/placeholders/product-stream.svg",
      tileAlt: "Ícono de suscripción streaming",
      description:
        "Acceso digital a un plan de contenido bajo demanda. Elegí la duración, indicá el correo de la cuenta y recibí las instrucciones de activación por email.",
      howItWorks:
        "1) Seleccioná el plan. 2) Indicá el correo de la cuenta. 3) Completá el pago (próximamente). Las instrucciones llegan al correo indicado.",
      terms:
        "Producto digital sujeto a los términos del proveedor de contenido. PlayNexStore usa copy genérico; no representa marcas de terceros.",
      serviceFeeCentavos: 50,
      promotion: null,
      requiredFields: [
        {
          id: "delivery-email",
          label: "Correo de entrega",
          required: true,
          placeholder: "nombre@ejemplo.com",
          inputType: "email",
        },
      ],
      variants: [
        {
          id: "stream-1m",
          name: "1 mes",
          precioCentavos: 999,
          stock: "available",
          maxQuantity: 5,
        },
        {
          id: "stream-3m",
          name: "3 meses",
          precioCentavos: 2499,
          stock: "available",
          maxQuantity: 5,
        },
        {
          id: "stream-6m",
          name: "6 meses",
          precioCentavos: 4499,
          stock: "available",
          maxQuantity: 3,
        },
        {
          id: "stream-12m",
          name: "12 meses",
          precioCentavos: 7999,
          stock: "available",
          maxQuantity: 3,
        },
        {
          id: "stream-family",
          name: "Familiar",
          precioCentavos: 12999,
          stock: "available",
          maxQuantity: 2,
        },
        {
          id: "stream-annual-plus",
          name: "Anual Plus",
          precioCentavos: 14999,
          stock: "out_of_stock",
          maxQuantity: 1,
        },
      ],
    },
  ],
};

export function getProductById(id: string): Product | undefined {
  return productDetailMocks.products.find((product) => product.id === id);
}
