"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type {
  Product,
  RelatedProduct,
} from "../../../../data/product-detail.types";
import { useCart } from "../../cart-view/lib/use-cart";
import {
  buildPdpCartLine,
  type PdpCartLine,
} from "../lib/build-pdp-cart-line";
import { ProductHero } from "./product-hero";
import { ProductInfo } from "./product-info";
import { PurchaseBottomBar } from "./purchase-bottom-bar";
import {
  PurchaseBox,
  computePurchaseCanContinue,
  computePurchaseTotal,
  fieldsForVariant,
} from "./purchase-box";
import { RelatedProducts } from "./related-products";
import { VariantSelector } from "./variant-selector";

type ProductDetailClientProps = {
  product: Product;
  relatedProducts: RelatedProduct[];
  initialVariantId?: string | null;
  initialFieldValues?: Record<string, string>;
};

/** Un valor por campo de cualquier variante: cambiar de variante no pierde lo ya escrito. */
function emptyFieldMap(product: Product): Record<string, string> {
  const fields = [
    ...product.requiredFields,
    ...product.variants.flatMap((variant) => variant.requiredFields ?? []),
  ];
  return Object.fromEntries(fields.map((field) => [field.id, ""]));
}

export function ProductDetailClient({
  product,
  relatedProducts,
  initialVariantId = null,
  initialFieldValues = {},
}: ProductDetailClientProps) {
  const router = useRouter();
  const { addLine } = useCart();
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    () => product.variants.find((variant) => variant.id === initialVariantId)?.id ?? null,
  );
  const [quantity, setQuantity] = useState(1);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>(() => {
    const base = emptyFieldMap(product);
    const next = { ...base };
    for (const [key, value] of Object.entries(initialFieldValues)) {
      if (key in base && typeof value === "string") next[key] = value;
    }
    return next;
  });
  const [fieldTouched, setFieldTouched] = useState<Record<string, boolean>>(
    {},
  );

  const selectedVariant =
    product.variants.find((variant) => variant.id === selectedVariantId) ??
    null;

  function handleSelectVariant(variantId: string) {
    setSelectedVariantId(variantId);
    const next = product.variants.find((variant) => variant.id === variantId);
    if (next?.maxQuantity !== undefined && quantity > next.maxQuantity) {
      setQuantity(next.maxQuantity);
    }
  }

  const canContinue = computePurchaseCanContinue(
    product,
    selectedVariant,
    fieldValues,
  );
  const total = computePurchaseTotal(product, selectedVariant, quantity);

  /**
   * CTA del PDP (AC-SF-22): agrega la línea al carrito del cliente y navega a `/carrito`.
   * `inputData` sale SOLO de los campos de la variante elegida (formato = claves del
   * `input_schema`); el precio viaja como snapshot de display, nunca como verdad.
   */
  function handleContinue() {
    if (!selectedVariant || !selectedVariant.price) return;
    const line: PdpCartLine | null = buildPdpCartLine({
      product,
      variant: selectedVariant,
      quantity,
      fieldValues,
      fields: fieldsForVariant(product, selectedVariant),
    });
    if (!line) return;
    addLine(line);
    router.push("/carrito");
  }

  return (
    <div className="flex flex-col">
      <ProductHero product={product} />

      <div className="relative">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-48"
          style={{
            backgroundImage:
              "radial-gradient(ellipse 70% 80% at 20% 0%, color-mix(in srgb, var(--color-brand) 32%, transparent), transparent 70%), radial-gradient(ellipse 55% 60% at 90% 20%, color-mix(in srgb, var(--color-action) 20%, transparent), transparent 65%)",
          }}
        />
        <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pb-28 pt-5 sm:gap-8 sm:px-6 sm:pt-6 lg:pb-10">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_380px] lg:gap-6">
            <div className="flex flex-col gap-6 sm:gap-8">
              <VariantSelector
                variants={product.variants}
                selectedVariantId={selectedVariantId}
                onSelect={handleSelectVariant}
              />
              <ProductInfo product={product} />
            </div>

            <aside className="h-fit lg:sticky lg:top-20">
              <PurchaseBox
                product={product}
                selectedVariant={selectedVariant}
                quantity={quantity}
                fieldValues={fieldValues}
                fieldTouched={fieldTouched}
                onContinue={handleContinue}
                onQuantityChange={setQuantity}
                onFieldChange={(fieldId, value) => {
                  setFieldValues((prev) => ({ ...prev, [fieldId]: value }));
                }}
                onFieldBlur={(fieldId) => {
                  setFieldTouched((prev) => ({ ...prev, [fieldId]: true }));
                }}
              />
            </aside>
          </div>

          <RelatedProducts
            products={relatedProducts}
            category={product.category}
          />
        </div>
      </div>

      <PurchaseBottomBar
        total={total}
        canContinue={canContinue}
        onContinue={handleContinue}
      />
    </div>
  );
}
