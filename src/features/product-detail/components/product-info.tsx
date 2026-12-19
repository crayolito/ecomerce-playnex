"use client";

import { useState } from "react";
import type { Product } from "../../../../data/product-detail.types";
import { SanitizedHtml } from "../../content-pages/components/sanitized-html";

type ProductInfoTab = "description" | "how" | "terms";

type ProductInfoProps = {
  product: Product;
};

const TABS: { id: ProductInfoTab; label: string }[] = [
  { id: "description", label: "Descripción" },
  { id: "how", label: "Cómo funciona / Cómo canjear" },
  { id: "terms", label: "Términos y condiciones" },
];

export function ProductInfo({ product }: ProductInfoProps) {
  const [activeTab, setActiveTab] = useState<ProductInfoTab>("description");

  const panelText =
    activeTab === "description"
      ? product.description
      : activeTab === "how"
        ? product.howItWorks
        : product.terms;

  const tabLabel = (tab: { id: ProductInfoTab; label: string }): string => {
    if (tab.id === "how") return product.howItWorksTitle?.trim() || tab.label;
    if (tab.id === "terms") return product.termsTitle?.trim() || tab.label;
    return tab.label;
  };

  return (
    <section aria-labelledby="product-info-heading" className="flex flex-col gap-4">
      <h2 id="product-info-heading" className="sr-only">
        Información del producto
      </h2>

      <div
        role="tablist"
        aria-label="Información del producto"
        className="flex flex-wrap gap-2 border-b border-surface"
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`panel-${tab.id}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              className={[
                "min-h-11 px-3 py-2 text-sm font-medium transition-[filter,color] duration-150 ease-out",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                isActive
                  ? "border-b-2 border-action text-text"
                  : "text-muted hover:brightness-125 active:brightness-90",
              ].join(" ")}
            >
              {tabLabel(tab)}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`panel-${activeTab}`}
        aria-labelledby={`tab-${activeTab}`}
        className="text-sm leading-relaxed text-muted"
      >
        {activeTab === "description" && product.descriptionHtml ? (
          <div className="cms-content cms-content-compact">
            <SanitizedHtml html={product.descriptionHtml} />
          </div>
        ) : activeTab === "how" && product.howItWorksHtml ? (
          <div className="cms-content cms-content-compact">
            <SanitizedHtml html={product.howItWorksHtml} />
          </div>
        ) : activeTab === "terms" && product.termsHtml ? (
          <div className="cms-content cms-content-compact">
            <SanitizedHtml html={product.termsHtml} />
          </div>
        ) : (
          <p>{panelText}</p>
        )}
      </div>
    </section>
  );
}
