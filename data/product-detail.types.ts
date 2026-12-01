/** Tipos de mocks tipados para la PDP estática (product-detail). */

/** Stock de variante — independiente de StockStatus Home (`en-stock` | `agotado`). */
export type VariantStock = "available" | "out_of_stock";

export type Variant = {
  id: string;
  name: string;
  /** Precio unitario en centavos enteros — nunca float. */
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
  description: string;
  howItWorks: string;
  terms: string;
  variants: Variant[];
  requiredFields: RequiredField[];
  /** Cargo de servicio en centavos; ausente/`null` = sin fee. */
  serviceFeeCentavos?: number | null;
};

export type ProductDetailMocks = {
  products: Product[];
};
