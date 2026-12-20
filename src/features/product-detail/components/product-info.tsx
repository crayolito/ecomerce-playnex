"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import type { Product } from "../../../../data/product-detail.types";
import { SanitizedHtml } from "../../content-pages/components/sanitized-html";
import { cleanDescriptionForRender, normalizeLegacyDescriptionText } from "../lib/legacy-description";

type ProductInfoTab = "description" | "how" | "terms";

type ProductInfoProps = {
  product: Product;
};

const TABS: { id: ProductInfoTab; label: string }[] = [
  { id: "description", label: "Descripción" },
  { id: "how", label: "Cómo funciona / Cómo canjear" },
  { id: "terms", label: "Términos y condiciones" },
];

function hasRenderableContent(plain: string, html: string | null | undefined): boolean {
  if (html && html.trim() !== "") {
    const stripped = html.replace(/<[^>]*>/g, "").trim();
    if (stripped !== "" || /<img\b/i.test(html)) return true;
  }
  return normalizeLegacyDescriptionText(plain) !== "";
}

export function ProductInfo({ product }: ProductInfoProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const tabLabel = (tab: { id: ProductInfoTab; label: string }): string => {
    if (tab.id === "how") return product.howItWorksTitle?.trim() || tab.label;
    if (tab.id === "terms") return product.termsTitle?.trim() || tab.label;
    return tab.label;
  };

  const tabs = TABS.filter((tab) => {
    if (tab.id === "description") {
      return hasRenderableContent(product.description, product.descriptionHtml);
    }
    if (tab.id === "how") {
      return hasRenderableContent(product.howItWorks, product.howItWorksHtml);
    }
    return hasRenderableContent(product.terms, product.termsHtml);
  });

  const [activeTab, setActiveTab] = useState<ProductInfoTab>(
    () => tabs[0]?.id ?? "description",
  );

  if (tabs.length === 0) return null;

  const visibleTab = tabs.some((tab) => tab.id === activeTab)
    ? activeTab
    : tabs[0]!.id;

  const rawPanelText =
    visibleTab === "description"
      ? product.description
      : visibleTab === "how"
        ? product.howItWorks
        : product.terms;
  const panelText = cleanDescriptionForRender(rawPanelText);

  function selectTab(index: number) {
    const next = tabs[index];
    if (!next) return;
    setActiveTab(next.id);
    tabRefs.current[index]?.focus();
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let targetIndex: number | null = null;
    if (event.key === "ArrowRight") targetIndex = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") targetIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") targetIndex = 0;
    else if (event.key === "End") targetIndex = tabs.length - 1;
    if (targetIndex === null) return;
    event.preventDefault();
    selectTab(targetIndex);
  }

  return (
    <section aria-labelledby="product-info-heading" className="flex flex-col gap-4">
      <h2 id="product-info-heading" className="sr-only">
        Información del producto
      </h2>

      <div
        role="tablist"
        aria-label="Información del producto"
        className="flex flex-wrap gap-2 border-b border-white/10"
      >
        {tabs.map((tab, index) => {
          const isActive = visibleTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`panel-${tab.id}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={[
                "min-h-11 px-3 py-2 text-sm font-medium transition-[filter,color] duration-150 ease-out",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                isActive
                  ? "border-b-2 border-action text-text"
                  : "text-muted hover:text-text",
              ].join(" ")}
            >
              {tabLabel(tab)}
            </button>
          );
        })}
      </div>

      {tabs.map((tab) => {
        const isActive = visibleTab === tab.id;
        return (
          <div
            key={tab.id}
            role="tabpanel"
            id={`panel-${tab.id}`}
            aria-labelledby={`tab-${tab.id}`}
            hidden={!isActive}
            tabIndex={0}
            className="max-w-[65ch] text-base leading-relaxed text-muted"
          >
            {isActive ? (
              activeTab === "description" && product.descriptionHtml ? (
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
              )
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
