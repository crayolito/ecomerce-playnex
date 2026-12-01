"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { Slide } from "../../../../data/shop-home.types";

type HeroCarouselProps = {
  slides: Slide[];
  /** Autoplay opcional; se desactiva si prefers-reduced-motion. Default off. */
  autoplayMs?: number;
};

export function HeroCarousel({ slides, autoplayMs = 0 }: HeroCarouselProps) {
  const [index, setIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const regionId = useId();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const showControls = slides.length > 1;

  const scrollToIndex = useCallback(
    (next: number) => {
      if (slides.length === 0) return;
      const wrapped = ((next % slides.length) + slides.length) % slides.length;
      setIndex(wrapped);
      const scroller = scrollerRef.current;
      const target = scroller?.children[wrapped] as HTMLElement | undefined;
      if (!scroller || !target) return;

      const prefersReduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      target.scrollIntoView({
        behavior: prefersReduced ? "auto" : "smooth",
        inline: "center",
        block: "nearest",
      });
    },
    [slides.length],
  );

  const goPrev = useCallback(
    () => scrollToIndex(index - 1),
    [index, scrollToIndex],
  );
  const goNext = useCallback(
    () => scrollToIndex(index + 1),
    [index, scrollToIndex],
  );

  useEffect(() => {
    if (!showControls || autoplayMs <= 0 || isPaused) return;

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches) return;

    const timer = window.setInterval(() => {
      setIndex((current) => {
        const next = (current + 1) % slides.length;
        const scroller = scrollerRef.current;
        const target = scroller?.children[next] as HTMLElement | undefined;
        target?.scrollIntoView({
          behavior: "smooth",
          inline: "center",
          block: "nearest",
        });
        return next;
      });
    }, autoplayMs);

    return () => window.clearInterval(timer);
  }, [autoplayMs, isPaused, showControls, slides.length]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!showControls) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goPrev();
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      goNext();
    }
  }

  function handleScroll() {
    const scroller = scrollerRef.current;
    if (!scroller || !showControls) return;
    const center = scroller.scrollLeft + scroller.clientWidth / 2;
    let closest = 0;
    let closestDistance = Number.POSITIVE_INFINITY;
    Array.from(scroller.children).forEach((child, childIndex) => {
      const el = child as HTMLElement;
      const childCenter = el.offsetLeft + el.clientWidth / 2;
      const distance = Math.abs(childCenter - center);
      if (distance < closestDistance) {
        closestDistance = distance;
        closest = childIndex;
      }
    });
    setIndex(closest);
  }

  if (slides.length === 0) {
    return null;
  }

  return (
    <section
      aria-roledescription="carrusel"
      aria-label="Promociones destacadas"
      className="relative w-full bg-bg"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocusCapture={() => setIsPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsPaused(false);
        }
      }}
    >
      <div
        className="relative mx-auto max-w-6xl py-6 focus-within:outline-none"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        aria-describedby={regionId}
      >
        <div
          ref={scrollerRef}
          id={regionId}
          role="group"
          aria-live="polite"
          onScroll={handleScroll}
          className={`flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden ${
            showControls ? "px-[8%]" : "px-4 sm:px-6"
          }`}
        >
          {slides.map((slide, slideIndex) => {
            const isActive = slideIndex === index;
            return (
              <a
                key={slide.id}
                href={slide.href}
                aria-label={slide.imageAlt}
                aria-current={isActive ? "true" : undefined}
                className={`relative block shrink-0 snap-center overflow-hidden rounded-xl bg-surface ${
                  showControls ? "w-[84%]" : "w-full"
                }`}
              >
                <Image
                  src={slide.imageSrc}
                  alt={slide.imageAlt}
                  width={slide.imageWidth}
                  height={slide.imageHeight}
                  unoptimized
                  priority={slideIndex === 0}
                  className="h-auto w-full object-cover"
                />
              </a>
            );
          })}
        </div>

        {showControls ? (
          <>
            <button
              type="button"
              aria-label="Slide anterior"
              onClick={goPrev}
              className="absolute left-4 top-1/2 z-10 inline-flex min-h-10 min-w-10 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action sm:left-6"
            >
              <ChevronLeftIcon />
            </button>
            <button
              type="button"
              aria-label="Slide siguiente"
              onClick={goNext}
              className="absolute right-4 top-1/2 z-10 inline-flex min-h-10 min-w-10 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-text transition-[filter] duration-150 ease-out hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action sm:right-6"
            >
              <ChevronRightIcon />
            </button>
          </>
        ) : null}
      </div>

      {showControls ? (
        <div
          className="flex items-center justify-center gap-2 pb-4"
          role="tablist"
          aria-label="Seleccionar slide"
        >
          {slides.map((slide, slideIndex) => {
            const selected = slideIndex === index;
            return (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-label={`Ir al slide ${slideIndex + 1}`}
                aria-controls={regionId}
                onClick={() => scrollToIndex(slideIndex)}
                className={`rounded-full transition-[filter] duration-150 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action ${
                  selected
                    ? "h-2.5 min-h-6 w-2.5 min-w-6 bg-action"
                    : "h-2 min-h-6 w-2 min-w-6 bg-muted/50"
                }`}
              />
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function ChevronLeftIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}
