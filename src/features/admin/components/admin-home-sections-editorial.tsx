"use client";

import { useEffect, useState } from "react";
import type {
  HeroSlide,
  HomeSection,
  PromoItem,
} from "../../../../data/home-editable.types";
import { HOME_LIMITS } from "../../../../data/home-editable";
import { searchHomeProducts } from "../actions/home";
import type {
  HomeEditorCategory,
  HomeEditorProduct,
} from "../data/home-read";
import type { HomeSearchProduct } from "../data/home-search";
import {
  ADMIN_DANGER_CTA_CLASS,
  ADMIN_GHOST_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { AdminHomeDestinationEditor } from "./admin-home-destinations";
import {
  AdminHomeField,
  AdminHomeInput,
  AdminHomeToggle,
  ReorderButtons,
  type FieldErrors,
  fieldError,
} from "./admin-home-fields";
import { AdminHomeImageField } from "./admin-home-image-field";

type HeroSection = Extract<HomeSection, { type: "hero" }>;
type PromotionsSection = Extract<HomeSection, { type: "promotions" }>;

type SectionEditorProps<S> = {
  section: S;
  sectionIndex: number;
  products: readonly HomeEditorProduct[];
  categories: readonly HomeEditorCategory[];
  cloudName: string | null;
  errors: FieldErrors;
  onChange: (next: S) => void;
};

export function moveInArray<T>(items: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length) return [...items];
  const copy = [...items];
  const [removed] = copy.splice(from, 1);
  copy.splice(to, 0, removed);
  return copy;
}

export function AdminHomeHeroEditor({
  section,
  sectionIndex,
  products,
  categories,
  cloudName,
  errors,
  onChange,
}: SectionEditorProps<HeroSection>) {
  const updateSlide = (index: number, patch: Partial<HeroSlide>) => {
    onChange({
      ...section,
      slides: section.slides.map((slide, i) => (i === index ? { ...slide, ...patch } : slide)),
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <AdminHomeToggle
        id={`hero-${sectionIndex}-autoplay`}
        label="Reproducción automática del carrusel"
        checked={section.autoplay}
        onChange={(autoplay) => onChange({ ...section, autoplay })}
      />
      {section.slides.length === 0 ? (
        <p className="text-sm text-muted">Sin slides. El home mostrará la sección vacía.</p>
      ) : null}
      {section.slides.map((slide, index) => {
        const path = `sections.${sectionIndex}.slides.${index}`;
        return (
          <article key={slide.id} className="rounded-lg bg-bg/40 p-3">
            <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-text">Slide {index + 1}</h4>
              <div className="flex flex-wrap items-center gap-2">
                <ReorderButtons
                  label={`slide ${index + 1}`}
                  index={index}
                  total={section.slides.length}
                  onMove={(from, to) =>
                    onChange({ ...section, slides: moveInArray(section.slides, from, to) })
                  }
                />
                <button
                  type="button"
                  className={ADMIN_DANGER_CTA_CLASS}
                  aria-label={`Quitar slide ${index + 1}`}
                  onClick={() =>
                    onChange({ ...section, slides: section.slides.filter((_, i) => i !== index) })
                  }
                >
                  Quitar
                </button>
              </div>
            </header>
            <div className="grid gap-3 sm:grid-cols-2">
              <AdminHomeField
                id={`${path}-alt`}
                label={`Texto alternativo slide ${index + 1}`}
                error={fieldError(errors, `${path}.alt`)}
              >
                <AdminHomeInput
                  id={`${path}-alt`}
                  value={slide.alt}
                  onChange={(alt) => updateSlide(index, { alt })}
                />
              </AdminHomeField>
              <AdminHomeField
                id={`${path}-duration`}
                label={`Duración (ms) slide ${index + 1}`}
                help={`Entre ${HOME_LIMITS.minDurationMs} y ${HOME_LIMITS.maxDurationMs} ms`}
                error={fieldError(errors, `${path}.durationMs`)}
              >
                <AdminHomeInput
                  id={`${path}-duration`}
                  type="number"
                  min={HOME_LIMITS.minDurationMs}
                  max={HOME_LIMITS.maxDurationMs}
                  value={String(slide.durationMs)}
                  onChange={(value) => updateSlide(index, { durationMs: Number(value) })}
                />
              </AdminHomeField>
            </div>
            <div className="mt-3">
              <AdminHomeImageField
                id={`${path}-image`}
                label={`Imagen slide ${index + 1}`}
                value={slide.image}
                onChange={(image) => {
                  if (image) updateSlide(index, { image });
                }}
                cloudName={cloudName}
                errors={errors}
                path={`${path}.image`}
              />
            </div>
            <div className="mt-3">
              <AdminHomeToggle
                id={`${path}-active`}
                label={`Slide ${index + 1} activo`}
                checked={slide.active}
                onChange={(active) => updateSlide(index, { active })}
              />
            </div>
            <div className="mt-3">
              <AdminHomeDestinationEditor
                id={`${path}-destination`}
                label={`Destino slide ${index + 1}`}
                value={slide.destination}
                onChange={(destination) => updateSlide(index, { destination })}
                products={products}
                categories={categories}
                errors={errors}
                path={`${path}.destination`}
              />
            </div>
          </article>
        );
      })}
      <button
        type="button"
        className={ADMIN_GHOST_CTA_CLASS}
        disabled={section.slides.length >= HOME_LIMITS.maxSlides}
        onClick={() =>
          onChange({
            ...section,
            slides: [
              ...section.slides,
              {
                id: crypto.randomUUID(),
                image: { kind: "asset", path: "/placeholders/slide-gift.svg" },
                alt: "Slide promocional",
                destination: { type: "none" },
                durationMs: 6000,
                active: true,
              },
            ],
          })
        }
      >
        Agregar slide
      </button>
    </div>
  );
}

export function AdminHomePromotionsEditor({
  section,
  sectionIndex,
  products,
  errors,
  onChange,
}: SectionEditorProps<PromotionsSection>) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<HomeSearchProduct[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [found, setFound] = useState<Record<string, HomeSearchProduct>>({});

  useEffect(() => {
    const term = query.trim();
    let active = true;
    const timer = setTimeout(async () => {
      if (!active) return;
      if (term.length < 2) {
        setResults([]);
        setSearchError(null);
        return;
      }
      setSearching(true);
      const response = await searchHomeProducts({ q: term, limit: 10 });
      if (!active) return;
      setSearching(false);
      if (!response.ok) {
        setSearchError(`No se pudo buscar (${response.error.code})`);
        setResults([]);
        return;
      }
      setSearchError(null);
      setResults(response.data);
      setFound((prev) => {
        const next = { ...prev };
        for (const product of response.data) next[product.id] = product;
        return next;
      });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const updateItem = (index: number, patch: Partial<PromoItem>) => {
    onChange({
      ...section,
      items: section.items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <AdminHomeField
          id={`promo-${sectionIndex}-title`}
          label="Título de ofertas"
          error={fieldError(errors, `sections.${sectionIndex}.title`)}
        >
          <AdminHomeInput
            id={`promo-${sectionIndex}-title`}
            value={section.title}
            onChange={(title) => onChange({ ...section, title })}
          />
        </AdminHomeField>
        <AdminHomeField
          id={`promo-${sectionIndex}-subtitle`}
          label="Subtítulo de ofertas"
          error={fieldError(errors, `sections.${sectionIndex}.subtitle`)}
        >
          <AdminHomeInput
            id={`promo-${sectionIndex}-subtitle`}
            value={section.subtitle}
            onChange={(subtitle) => onChange({ ...section, subtitle })}
          />
        </AdminHomeField>
      </div>

      <p className="text-xs text-muted">
        Precio de catálogo en solo lectura, no editable desde este editor.
      </p>

      {section.items.map((item, index) => {
        const path = `sections.${sectionIndex}.items.${index}`;
        const editorProduct = products.find((product) => product.id === item.productId);
        const meta = editorProduct ?? found[item.productId];
        const status = meta?.status;
        const categoryName = meta ? ("categoryName" in meta ? meta.categoryName : meta.category) : null;
        const priceText = editorProduct?.price.ok
          ? `${editorProduct.price.amount} ${editorProduct.price.currency}`
          : "se resuelve desde catálogo";
        return (
          <article key={item.id} className="rounded-lg bg-bg/40 p-3">
            <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-text">{meta?.title ?? item.productId}</h4>
                <p className="text-xs text-muted">
                  {categoryName ?? "Sin categoría"}
                  {status === "hidden" ? " · se ocultará en el home" : status && status !== "active" ? ` · estado ${status}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ReorderButtons
                  label={`promoción ${index + 1}`}
                  index={index}
                  total={section.items.length}
                  onMove={(from, to) =>
                    onChange({ ...section, items: moveInArray(section.items, from, to) })
                  }
                />
                <button
                  type="button"
                  className={ADMIN_DANGER_CTA_CLASS}
                  aria-label={`Quitar promoción ${index + 1}`}
                  onClick={() =>
                    onChange({ ...section, items: section.items.filter((_, i) => i !== index) })
                  }
                >
                  Quitar
                </button>
              </div>
            </header>
            <p className="mb-3 inline-flex flex-wrap items-center gap-1 rounded-md bg-bg/60 px-2.5 py-1.5 text-xs text-muted">
              <span className="font-medium text-text">Precio actual (solo lectura):</span>{" "}
              <span className="tabular-nums">{priceText}</span>
            </p>
            <AdminHomeField
              id={`${path}-ribbon`}
              label={`Texto de cinta de la promoción ${index + 1}`}
              help={`Opcional, máximo ${HOME_LIMITS.maxRibbon} caracteres`}
              error={fieldError(errors, `${path}.ribbon`)}
            >
              <AdminHomeInput
                id={`${path}-ribbon`}
                value={item.ribbon ?? ""}
                onChange={(value) => updateItem(index, { ribbon: value === "" ? null : value })}
              />
            </AdminHomeField>
          </article>
        );
      })}

      {section.items.length < HOME_LIMITS.maxPromoItems ? (
        <div className="rounded-lg border border-dashed border-surface bg-bg/40 p-3">
          <AdminHomeField id={`promo-${sectionIndex}-search`} label="Buscar producto para promoción">
            <input
              id={`promo-${sectionIndex}-search`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Nombre o slug (mínimo 2 caracteres)"
              className={ADMIN_INPUT_CLASS}
            />
          </AdminHomeField>
          {searching ? <p className="mt-2 text-xs text-muted">Buscando…</p> : null}
          {searchError ? <p role="alert" className="mt-2 text-xs text-danger">{searchError}</p> : null}
          {results.length > 0 ? (
            <ul className="mt-2 flex flex-col gap-2">
              {results.map((product) => (
                <li key={product.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="min-w-0">
                    {product.title}{" "}
                    <span className="text-xs text-muted">
                      ({product.status === "active" ? "activo" : product.status === "hidden" ? "oculto" : product.status})
                    </span>
                  </span>
                  <button
                    type="button"
                    className={ADMIN_SECONDARY_CTA_CLASS}
                    aria-label={`Agregar ${product.title}`}
                    disabled={section.items.some((item) => item.productId === product.id)}
                    onClick={() =>
                      onChange({
                        ...section,
                        items: [...section.items, { id: crypto.randomUUID(), productId: product.id, ribbon: null }],
                      })
                    }
                  >
                    Agregar
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
