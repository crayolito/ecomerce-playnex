/** Tipos de la PDP (product-detail): fixtures y DTO leído de BD comparten forma. */

import type { StoreCurrency } from "./shop-home.types";

/** Stock de variante — independiente de StockStatus Home (`en-stock` | `agotado`). */
export type VariantStock = "available" | "out_of_stock";

/** Importe ya resuelto por el servidor (`ResolvedUnitPrice` sin internos): el front solo lo muestra. */
export type VariantPrice = {
  amount: string;
  currency: StoreCurrency;
};

export type Variant = {
  id: string;
  name: string;
  /**
   * Precio resuelto para el rol y la moneda del request; `null` si el servidor no pudo
   * resolverlo (ver `priceErrorCode`). Nunca se calcula ni se convierte en el cliente.
   */
  price: VariantPrice | null;
  /** Código de error de negocio del resolver cuando `price` es null (catálogo de copy en la UI). */
  priceErrorCode?: string;
  stock: VariantStock;
  /** Tope de qty en el stepper UI; opcional. */
  maxQuantity?: number;
  /** Campos a pedir (input_schema v1 de la variante); ausente = usar los del producto. */
  requiredFields?: RequiredField[];
};

export type RequiredField = {
  id: string;
  label: string;
  required: boolean;
  placeholder?: string;
  /** Presentación del input; la validación real ocurre en el servidor. */
  inputType?: "text" | "number" | "email" | "textarea" | "select";
  /** Opciones de un campo `select` (`value` es lo que viaja como `input_data`). */
  options?: { value: string; label: string }[];
};

export type Product = {
  id: string;
  /** Segmento de URL `/productos/[slug]`. */
  slug: string;
  name: string;
  category: string;
  /** Imagen de la categoría para el fondo decorativo del hero; null/ausente = sin fondo. */
  categoryImageSrc?: string | null;
  imageSrc: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  /** Imagen del tile superpuesto; por defecto se usa imageSrc. */
  tileSrc?: string;
  tileAlt?: string;
  description: string;
  /** HTML de descripción ya saneado en servidor; `null`/ausente usa `description` plano. */
  descriptionHtml?: string | null;
  howItWorks: string;
  /** HTML saneado en servidor de instrucciones; `null`/ausente cae a `howItWorks` plano. */
  howItWorksHtml?: string | null;
  /** Título editable de instrucciones; vacío/ausente usa «Cómo funciona / Cómo canjear». */
  howItWorksTitle?: string | null;
  terms: string;
  /** HTML saneado en servidor de requisitos; `null`/ausente cae a `terms` plano. */
  termsHtml?: string | null;
  /** Título editable de requisitos; vacío/ausente usa «Términos y condiciones». */
  termsTitle?: string | null;
  variants: Variant[];
  /** Admin Accounts/Codes: the UI omits the variant. */
  hideVariant?: boolean;
  requiredFields: RequiredField[];
  /** Cargo de servicio en centavos; ausente/`null` = sin fee. */
  serviceFeeCentavos?: number | null;
};

/** Vista rápida para RelatedProducts — no es el ProductCard del Home. */
export type RelatedProduct = {
  id: string;
  slug: string;
  name: string;
  category: string;
  /** Imagen de la categoría para el fondo decorativo del hero; null/ausente = sin fondo. */
  categoryImageSrc?: string | null;
  imageSrc: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
};

export type ProductDetailMocks = {
  products: Product[];
};
