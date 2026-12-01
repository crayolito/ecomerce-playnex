import type {
  Product,
  ProductDetailMocks,
  RequiredField,
  Variant,
} from "./product-detail.types";

const emailField: RequiredField = {
  id: "delivery-email",
  label: "Correo de entrega",
  required: true,
  placeholder: "nombre@ejemplo.com",
  inputType: "email",
};

function denominationVariants(
  prefix: string,
  amounts: number[],
): Variant[] {
  return amounts.map((cents, index) => ({
    id: `${prefix}-${cents}`,
    name: `$${cents / 100}`,
    precioCentavos: cents,
    stock: index === amounts.length - 1 ? "out_of_stock" : "available",
    maxQuantity: 5,
  }));
}

function thinProduct(input: {
  id: string;
  name: string;
  category: string;
  imageSrc: string;
  imageAlt: string;
  tileSrc: string;
  tileAlt: string;
  variantPrefix: string;
  amounts: number[];
  promotion?: Product["promotion"];
}): Product {
  return {
    id: input.id,
    name: input.name,
    category: input.category,
    imageSrc: input.imageSrc,
    imageAlt: input.imageAlt,
    imageWidth: 1200,
    imageHeight: 400,
    tileSrc: input.tileSrc,
    tileAlt: input.tileAlt,
    description: `${input.name}: producto digital genérico de la categoría ${input.category}.`,
    howItWorks:
      "Seleccioná la variante, completá el correo de entrega y continuá al pago (próximamente).",
    terms:
      "Producto digital de mock. Copy genérico PlayNexStore; sin marcas de terceros.",
    serviceFeeCentavos: 50,
    promotion: input.promotion ?? null,
    requiredFields: [emailField],
    variants: denominationVariants(input.variantPrefix, input.amounts),
  };
}

/**
 * Fuente única de mocks para la PDP.
 * - Gift Cards: prod-gift (+6 relacionados misma categoría).
 * - Streaming: prod-stream (+6 relacionados misma categoría).
 * - Imágenes solo de /public/placeholders existentes.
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
        emailField,
        {
          id: "note",
          label: "Nota",
          required: false,
          placeholder: "Opcional — mensaje para el destinatario",
          inputType: "textarea",
        },
      ],
      variants: denominationVariants("gift", [1000, 2500, 5000, 7500, 10000, 15000]),
    },
    thinProduct({
      id: "prod-gift-store",
      name: "Gift Card Tienda Online",
      category: "Gift Cards",
      imageSrc: "/placeholders/slide-gift.svg",
      imageAlt: "Fondo gift card tienda online",
      tileSrc: "/placeholders/product-gift.svg",
      tileAlt: "Ícono gift card tienda",
      variantPrefix: "gift-store",
      amounts: [1500, 3000, 6000],
    }),
    thinProduct({
      id: "prod-gift-games",
      name: "Gift Card Juegos",
      category: "Gift Cards",
      imageSrc: "/placeholders/slide-gift.svg",
      imageAlt: "Fondo gift card juegos",
      tileSrc: "/placeholders/product-game.svg",
      tileAlt: "Ícono gift card juegos",
      variantPrefix: "gift-games",
      amounts: [2000, 4000, 8000],
      promotion: { activa: true, porcentajeDescuento: 10, etiqueta: "Oferta" },
    }),
    thinProduct({
      id: "prod-gift-music",
      name: "Gift Card Música",
      category: "Gift Cards",
      imageSrc: "/placeholders/slide-gift.svg",
      imageAlt: "Fondo gift card música",
      tileSrc: "/placeholders/product-stream.svg",
      tileAlt: "Ícono gift card música",
      variantPrefix: "gift-music",
      amounts: [999, 1999, 3999],
    }),
    thinProduct({
      id: "prod-gift-wallet",
      name: "Gift Card Billetera",
      category: "Gift Cards",
      imageSrc: "/placeholders/slide-gift.svg",
      imageAlt: "Fondo gift card billetera",
      tileSrc: "/placeholders/product-wallet.svg",
      tileAlt: "Ícono gift card billetera",
      variantPrefix: "gift-wallet",
      amounts: [2500, 5000, 10000],
    }),
    thinProduct({
      id: "prod-gift-mobile",
      name: "Gift Card Recarga",
      category: "Gift Cards",
      imageSrc: "/placeholders/slide-mobile.svg",
      imageAlt: "Fondo gift card recarga",
      tileSrc: "/placeholders/product-mobile.svg",
      tileAlt: "Ícono gift card recarga",
      variantPrefix: "gift-mobile",
      amounts: [500, 1000, 2000],
    }),
    thinProduct({
      id: "prod-gift-soft",
      name: "Gift Card Software",
      category: "Gift Cards",
      imageSrc: "/placeholders/slide-gift.svg",
      imageAlt: "Fondo gift card software",
      tileSrc: "/placeholders/product-shield.svg",
      tileAlt: "Ícono gift card software",
      variantPrefix: "gift-soft",
      amounts: [1299, 2599, 5199],
    }),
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
      requiredFields: [emailField],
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
    thinProduct({
      id: "prod-stream-basic",
      name: "Streaming Básico",
      category: "Streaming",
      imageSrc: "/placeholders/slide-stream.svg",
      imageAlt: "Fondo streaming básico",
      tileSrc: "/placeholders/product-stream.svg",
      tileAlt: "Ícono streaming básico",
      variantPrefix: "stream-basic",
      amounts: [799, 1999, 3499],
    }),
    thinProduct({
      id: "prod-stream-plus",
      name: "Streaming Plus",
      category: "Streaming",
      imageSrc: "/placeholders/slide-stream.svg",
      imageAlt: "Fondo streaming plus",
      tileSrc: "/placeholders/product-stream.svg",
      tileAlt: "Ícono streaming plus",
      variantPrefix: "stream-plus",
      amounts: [1299, 2999, 5499],
    }),
    thinProduct({
      id: "prod-stream-kids",
      name: "Streaming Kids",
      category: "Streaming",
      imageSrc: "/placeholders/slide-stream.svg",
      imageAlt: "Fondo streaming kids",
      tileSrc: "/placeholders/product-gift.svg",
      tileAlt: "Ícono streaming kids",
      variantPrefix: "stream-kids",
      amounts: [599, 1499, 2799],
    }),
    thinProduct({
      id: "prod-stream-sports",
      name: "Streaming Deportes",
      category: "Streaming",
      imageSrc: "/placeholders/slide-stream.svg",
      imageAlt: "Fondo streaming deportes",
      tileSrc: "/placeholders/product-game.svg",
      tileAlt: "Ícono streaming deportes",
      variantPrefix: "stream-sports",
      amounts: [1599, 3999, 6999],
    }),
    thinProduct({
      id: "prod-stream-music",
      name: "Streaming Música",
      category: "Streaming",
      imageSrc: "/placeholders/slide-stream.svg",
      imageAlt: "Fondo streaming música",
      tileSrc: "/placeholders/product-mobile.svg",
      tileAlt: "Ícono streaming música",
      variantPrefix: "stream-music",
      amounts: [499, 1299, 2499],
    }),
    thinProduct({
      id: "prod-stream-cinema",
      name: "Streaming Cine",
      category: "Streaming",
      imageSrc: "/placeholders/slide-stream.svg",
      imageAlt: "Fondo streaming cine",
      tileSrc: "/placeholders/product-shield.svg",
      tileAlt: "Ícono streaming cine",
      variantPrefix: "stream-cinema",
      amounts: [899, 2199, 4199],
      promotion: { activa: true, porcentajeDescuento: 15, etiqueta: "Oferta" },
    }),
  ],
};

export function getProductById(id: string): Product | undefined {
  return productDetailMocks.products.find((product) => product.id === id);
}
