import type { Product, ProductDetailMocks } from "./product-detail.types";

/**
 * Fuente única de mocks para la PDP.
 * - `prod-gift` alineado a shop-home.
 * - ≥6 variantes: ≥5 available + ≥1 out_of_stock.
 * - Moneda display: USD (vía formatPrice kind fijo).
 * - RequiredFields: Correo de entrega (required) + Nota (opcional).
 */
export const productDetailMocks: ProductDetailMocks = {
  products: [
    {
      id: "prod-gift",
      name: "Gift Card Digital",
      category: "Gift Cards",
      imageSrc: "/placeholders/product-gift.svg",
      imageAlt: "Ilustración de gift card digital",
      imageWidth: 800,
      imageHeight: 480,
      description:
        "Código digital genérico para tiendas online y entretenimiento. Elegí la denominación, indicá el correo de entrega y recibí el código por email.",
      howItWorks:
        "1) Seleccioná la denominación. 2) Indicá el correo donde entregamos el código. 3) Completá el pago en el siguiente paso (próximamente). El código llega al correo indicado una vez confirmado el pedido.",
      terms:
        "Producto digital no reembolsable una vez entregado el código. El comprador es responsable de la dirección de correo. PlayNexStore no se asocia a marcas de terceros; el mock usa denominaciones genéricas del mismo producto.",
      serviceFeeCentavos: 50,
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
  ],
};

export function getProductById(id: string): Product | undefined {
  return productDetailMocks.products.find((product) => product.id === id);
}
