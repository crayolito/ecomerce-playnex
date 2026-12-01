"use client";

import { useState } from "react";
import type { Product } from "../../../../data/product-detail.types";
import { ProductHero } from "./product-hero";
import { ProductInfo } from "./product-info";
import { PurchaseBox } from "./purchase-box";
import { VariantSelector } from "./variant-selector";

type ProductDetailClientProps = {
  product: Product;
};

function emptyFieldMap(product: Product): Record<string, string> {
  return Object.fromEntries(
    product.requiredFields.map((field) => [field.id, ""]),
  );
}

export function ProductDetailClient({ product }: ProductDetailClientProps) {
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    null,
  );
  const [quantity, setQuantity] = useState(1);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>(() =>
    emptyFieldMap(product),
  );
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

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)] lg:items-start">
      <div className="flex flex-col gap-8">
        <ProductHero product={product} />
        <VariantSelector
          variants={product.variants}
          selectedVariantId={selectedVariantId}
          onSelect={handleSelectVariant}
        />
        <ProductInfo product={product} />
      </div>

      <PurchaseBox
        product={product}
        selectedVariant={selectedVariant}
        quantity={quantity}
        fieldValues={fieldValues}
        fieldTouched={fieldTouched}
        onQuantityChange={setQuantity}
        onFieldChange={(fieldId, value) => {
          setFieldValues((prev) => ({ ...prev, [fieldId]: value }));
        }}
        onFieldBlur={(fieldId) => {
          setFieldTouched((prev) => ({ ...prev, [fieldId]: true }));
        }}
      />
    </div>
  );
}
