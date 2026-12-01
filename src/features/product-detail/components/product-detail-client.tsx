"use client";

import { useState } from "react";
import type { Product } from "../../../../data/product-detail.types";
import {
  paymentFailedModal,
  variantUnavailableModal,
} from "../../../../data/status-modal";
import { StatusModal } from "../../../components/status-modal";
import { getRelatedProducts } from "../lib/related-products";
import { ProductHero } from "./product-hero";
import { ProductInfo } from "./product-info";
import { PurchaseBox } from "./purchase-box";
import { RelatedProducts } from "./related-products";
import { VariantSelector } from "./variant-selector";

type ProductDetailClientProps = {
  product: Product;
};

type ModalKind = null | "variant" | "payment";

function emptyFieldMap(product: Product): Record<string, string> {
  return Object.fromEntries(
    product.requiredFields.map((field) => [field.id, ""]),
  );
}

/**
 * Simulación UI-only de variante “stale”:
 * mayor denominación available (gift-100 / $100) — la última available antes de gift-150 OOS.
 * Continuar con esa id → warning; con cualquier otra available → error de pago mock.
 */
function isStaleVariantSimulation(variantId: string): boolean {
  return variantId === "gift-100";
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
  const [modalKind, setModalKind] = useState<ModalKind>(null);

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

  function handleContinue() {
    if (!selectedVariantId) return;
    if (isStaleVariantSimulation(selectedVariantId)) {
      setModalKind("variant");
      return;
    }
    setModalKind("payment");
  }

  function closeModal() {
    setModalKind(null);
  }

  function handleVariantPrimary() {
    setSelectedVariantId(null);
    setQuantity(1);
    closeModal();
  }

  const modalOpen = modalKind !== null;
  const modalPreset =
    modalKind === "variant" ? variantUnavailableModal : paymentFailedModal;
  const relatedProducts = getRelatedProducts(product, 8);

  return (
    <div className="flex flex-col">
      {/* Full-bleed bajo el Header: imagen horizontal a todo el ancho */}
      <ProductHero product={product} />

      {/* Aire claro entre el banner y el bloque de compra / precios */}
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 pb-10 pt-10 sm:gap-12 sm:px-6 sm:pt-12">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)] lg:items-start lg:gap-10">
          <div className="flex flex-col gap-10">
            <VariantSelector
              variants={product.variants}
              selectedVariantId={selectedVariantId}
              onSelect={handleSelectVariant}
              promotion={product.promotion}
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
            onContinue={handleContinue}
          />
        </div>

        <RelatedProducts
          products={relatedProducts}
          category={product.category}
        />
      </div>

      <StatusModal
        open={modalOpen}
        status={modalPreset.status}
        title={modalPreset.title}
        description={modalPreset.description}
        primaryLabel={modalPreset.primaryLabel}
        onPrimary={
          modalKind === "variant" ? handleVariantPrimary : closeModal
        }
        onSecondary={closeModal}
      />
    </div>
  );
}
