import type { Product, Variant } from "../../../../data/product-detail.types";

export type PdpCartLine = {
  variantId: string;
  quantity: number;
  inputData: Record<string, string>;
  display: {
    productId: string;
    productSlug: string;
    productTitle: string;
    variantName: string;
    hideVariant?: boolean;
    imageUrl: string;
    unitPriceAmount: string;
  };
};

export type BuildPdpCartLineInput = {
  product: Pick<Product, "id" | "slug" | "name" | "imageSrc" | "hideVariant">;
  variant: Pick<Variant, "id" | "name" | "price"> | null;
  quantity: number;
  /** Valores del formulario; `inputData` sale SOLO de los campos de la variante. */
  fieldValues: Record<string, string>;
  fields: ReadonlyArray<{ id: string; required?: boolean }>;
};

/**
 * Payload de la línea del carrito del PDP (AC-SF-22), sin estado de React.
 * Precio viaja como snapshot de display: el servidor sigue siendo la verdad.
 * `null` cuando falta variante, precio, cantidad válida o algún campo requerido
 * del `input_schema` (el CTA queda deshabilitado).
 */
export function buildPdpCartLine(input: BuildPdpCartLineInput): PdpCartLine | null {
  const { product, variant } = input;
  if (!variant || !variant.price) return null;
  if (!Number.isInteger(input.quantity) || input.quantity < 1) return null;

  const inputData: Record<string, string> = {};
  for (const field of input.fields) {
    const value = (input.fieldValues[field.id] ?? "").trim();
    if (field.required && value === "") return null;
    if (value !== "") inputData[field.id] = value;
  }

  return {
    variantId: variant.id,
    quantity: input.quantity,
    inputData,
    display: {
      productId: product.id,
      productSlug: product.slug,
      productTitle: product.name,
      variantName: variant.name,
      ...(product.hideVariant ? { hideVariant: true } : {}),
      imageUrl: product.imageSrc,
      unitPriceAmount: variant.price.amount,
    },
  };
}
