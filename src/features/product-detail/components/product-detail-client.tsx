"use client";

import { useState } from "react";
import type { Product } from "../../../../data/product-detail.types";
import { getRelatedProducts } from "../lib/related-products";
import { ProductHero } from "./product-hero";
import { ProductInfo } from "./product-info";
import { PurchaseBottomBar } from "./purchase-bottom-bar";
import {
  PurchaseBox,
  computePurchaseCanContinue,
  computePurchaseTotalCentavos,
} from "./purchase-box";
import { RelatedProducts } from "./related-products";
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

  const relatedProducts = getRelatedProducts(product, 8);
  const pedidoHref = `/pedido/${product.id}`;
  const canContinue = computePurchaseCanContinue(
    product,
    selectedVariant,
    fieldValues,
  );
  const totalCentavos = computePurchaseTotalCentavos(
    product,
    selectedVariant,
    quantity,
  );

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
                promotion={product.promotion}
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
                pedidoHref={pedidoHref}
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
        totalCentavos={totalCentavos}
        canContinue={canContinue}
        pedidoHref={pedidoHref}
      />
    </div>
  );
}
