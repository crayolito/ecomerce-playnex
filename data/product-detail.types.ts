/** Tipos de mocks tipados para la PDP estática (product-detail). */

/** Stock de variante — independiente de StockStatus Home (`en-stock` | `agotado`). */
export type VariantStock = "available" | "out_of_stock";

export type Promotion = {
  activa: boolean;
  /** Entero 1–99. El precio efectivo se calcula en centavos, nunca float. */
  porcentajeDescuento: number;
  /** Texto del badge; default visual "Oferta" / "-N%" si ausente. */
  etiqueta?: string;
};

export type Variant = {
  id: string;
  name: string;
  /** Precio de lista en centavos enteros — nunca float. */
  precioCentavos: number;
  stock: VariantStock;
  /** Tope de qty en el stepper UI; opcional. */
  maxQuantity?: number;
};

export type RequiredField = {
  id: string;
  label: string;
  required: boolean;
  placeholder?: string;
  /** Presentación del input; sin validación de formato. */
  inputType?: "text" | "email" | "textarea";
};

export type Product = {
  id: string;
  name: string;
  category: string;
  imageSrc: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  /** Imagen del tile superpuesto; por defecto se usa imageSrc. */
  tileSrc?: string;
  tileAlt?: string;
  description: string;
  howItWorks: string;
  terms: string;
  variants: Variant[];
  requiredFields: RequiredField[];
  /** Cargo de servicio en centavos; ausente/`null` = sin fee. */
  serviceFeeCentavos?: number | null;
  promotion?: Promotion | null;
};

/** Vista rápida para RelatedProducts — no es el ProductCard del Home. */
export type RelatedProduct = {
  id: string;
  name: string;
  category: string;
  imageSrc: string;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  /** Precio más bajo disponible (centavos), ya con promo si aplica. */
  fromPriceCentavos: number;
};

export type ProductDetailMocks = {
  products: Product[];
};
