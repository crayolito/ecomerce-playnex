"use client";

import { useEffect, useId, useState } from "react";
import type {
  MarketingSlide,
  MarketingSlideIconId,
} from "../../../../data/auth-pages.types";

type MarketingPanelProps = {
  slides: MarketingSlide[];
  /** Intervalo de autoplay en ms (Must: 3000–4000). */
  autoplayMs: number;
};

function SlideIcon({
  iconId,
  className,
}: {
  iconId: MarketingSlideIconId;
  className?: string;
}) {
  const shared = {
    className,
    viewBox: "0 0 24 24",
    width: 28,
    height: 28,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  if (iconId === "savings") {
    return (
      <svg {...shared}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v10" />
        <path d="M9.5 9.5c.6-1 1.6-1.5 2.5-1.5 1.4 0 2.5.9 2.5 2s-1.1 2-2.5 2h-1c-1.4 0-2.5.9-2.5 2s1.1 2 2.5 2c.9 0 1.9-.5 2.5-1.5" />
      </svg>
    );
  }

  if (iconId === "instant_topup") {
    return (
      <svg {...shared}>
        <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
      </svg>
    );
  }

  return (
    <svg {...shared}>
      <path d="M4 5h16v14H4z" />
      <path d="M8 9h8" />
      <path d="M8 13h5" />
      <path d="M4 5l2-2h12l2 2" />
    </svg>
  );
}

/**
 * Panel marketing desktop-only.
 * Fondo: gradiente atmosférico con tokens (bg/brand/action) a sangre —
 * no hay foto full-bleed adecuada en /public para este panel.
 */
export function MarketingPanel({ slides, autoplayMs }: MarketingPanelProps) {
  const [index, setIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const regionId = useId();
  const showControls = slides.length > 1;

  useEffect(() => {
    if (!showControls || autoplayMs <= 0 || isPaused) return;

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches) return;

    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % slides.length);
    }, autoplayMs);

    return () => window.clearInterval(timer);
  }, [autoplayMs, isPaused, showControls, slides.length]);

  if (slides.length === 0) {
    return null;
  }

  const active = slides[index] ?? slides[0];

  return (
    <aside
      data-testid="marketing-panel"
      className="relative hidden min-h-dvh overflow-hidden lg:flex lg:flex-col"
      aria-label="Beneficios PlayNexStore"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocusCapture={() => setIsPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsPaused(false);
        }
      }}
    >
      {/* Gradiente a sangre — tokens only; sin asset fotográfico full-bleed en el repo. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-bg"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 80% 60% at 20% 30%, color-mix(in srgb, var(--color-brand) 55%, transparent), transparent 70%), radial-gradient(ellipse 70% 50% at 85% 75%, color-mix(in srgb, var(--color-action) 35%, transparent), transparent 65%), linear-gradient(160deg, var(--color-bg) 0%, color-mix(in srgb, var(--color-brand) 40%, var(--color-bg)) 45%, var(--color-bg) 100%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(to top, var(--color-bg) 0%, color-mix(in srgb, var(--color-bg) 55%, transparent) 40%, transparent 100%)",
        }}
      />

      <div className="relative z-10 flex flex-1 flex-col justify-end gap-8 px-10 pb-12 pt-16 xl:px-14">
        <div
          id={regionId}
          role="group"
          aria-roledescription="carrusel"
          aria-live="polite"
          className="max-w-md"
        >
          <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-xl border border-surface bg-surface/80 text-action-text">
            <SlideIcon iconId={active.iconId} />
          </div>
          <h2 className="text-3xl font-bold tracking-tight text-text xl:text-4xl">
            {active.title}
          </h2>
          <p className="mt-3 text-base leading-relaxed text-muted">
            {active.subtitle}
          </p>
        </div>

        {showControls ? (
          <div
            className="flex items-center gap-2"
            role="tablist"
            aria-label="Slides del carrusel"
          >
            {slides.map((slide, slideIndex) => {
              const isActive = slideIndex === index;
              return (
                <button
                  key={slide.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`Ir al slide ${slideIndex + 1}: ${slide.title}`}
                  aria-controls={regionId}
                  onClick={() => setIndex(slideIndex)}
                  className={[
                    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action",
                    isActive ? "text-action-text" : "text-muted",
                  ].join(" ")}
                >
                  <span
                    aria-hidden="true"
                    className={[
                      "block h-2.5 rounded-full transition-[width,filter] duration-200 ease-out",
                      isActive
                        ? "w-8 bg-action"
                        : "w-2.5 bg-muted hover:brightness-125",
                    ].join(" ")}
                  />
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
