import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { loadComponent, renderToHtml, React } from "./render-helper.mjs";
import type { ResolvedHeroSlide } from "../../src/features/shop-home/data/home-view-types";

const { HeroCarousel } = loadComponent(
  "src/features/shop-home/components/hero-carousel.tsx",
);

function slide(overrides: Partial<ResolvedHeroSlide> = {}): ResolvedHeroSlide {
  return {
    id: "s1",
    src: "/placeholders/slide-gift.svg",
    alt: "Promo gift card",
    width: 1200,
    height: 400,
    href: null,
    external: false,
    durationMs: 4000,
    active: true,
    ...overrides,
  };
}

test("S1 carrusel protagonista: sin banda brand aunque reciba games", () => {
  const html = renderToHtml(
    React.createElement(HeroCarousel, {
      slides: [slide({ id: "a", alt: "Slide real" })],
      autoplay: true,
      games: [
        {
          id: "g1",
          name: "Free Fire",
          href: "/productos/free-fire",
          imageSrc: "/placeholders/product-game.svg",
          imageAlt: "Free Fire",
        },
      ],
    } as Record<string, unknown>),
  );
  assert.match(html, /data-testid="hero-carousel"/);
  assert.match(html, /alt="Slide real"/);
  assert.equal(html.includes('data-testid="hero-band"'), false);
  assert.equal(html.includes("hero-games"), false);
  assert.equal(html.includes("Gift cards y recargas para tus juegos favoritos"), false);
});

test("T-12 carrusel: 0 activos no renderiza; 1 activo sin controles; inactivos excluidos", () => {
  const none = renderToHtml(
    React.createElement(HeroCarousel, {
      slides: [slide({ active: false })],
      autoplay: true,
    }),
  );
  assert.equal(none, "");

  const one = renderToHtml(
    React.createElement(HeroCarousel, {
      slides: [
        slide({ id: "inactive", alt: "Oculto", active: false }),
        slide({ id: "active", alt: "Visible" }),
      ],
      autoplay: true,
    }),
  );
  assert.match(one, /data-testid="hero-carousel"/);
  assert.equal(one.includes("Oculto"), false);
  assert.match(one, /alt="Visible"/);
  assert.equal(one.includes("<a "), false);
  assert.equal(one.includes("Slide anterior"), false);
  assert.equal(one.includes("Slide siguiente"), false);
  assert.equal(one.includes('role="tablist"'), false);
});

test("T-12 carrusel: >1 activo monta flechas y dots; priority solo en el primero; dimensiones persistidas", () => {
  const html = renderToHtml(
    React.createElement(HeroCarousel, {
      slides: [
        slide({ id: "a", alt: "A", href: "/productos/a" }),
        slide({ id: "b", alt: "B", href: "https://example.com/b", external: true, rel: "noopener noreferrer" }),
        slide({ id: "c", alt: "C" }),
      ],
      autoplay: true,
    }),
  );
  assert.match(html, /aria-label="Slide anterior"/);
  assert.match(html, /aria-label="Slide siguiente"/);
  assert.equal((html.match(/role="tab"/g) ?? []).length, 3);
  assert.equal((html.match(/data-priority="true"/g) ?? []).length, 1);
  assert.match(html, /width="1200" height="400"/);
  assert.match(html, /href="\/productos\/a"/);
  assert.match(
    html,
    /href="https:\/\/example\.com\/b"[^>]*rel="noopener noreferrer"/,
  );
  // Slide sin destino: imagen sin <a>.
  const slideCStart = html.indexOf('alt="C"');
  const afterC = html.slice(slideCStart);
  assert.equal(afterC.includes("</a>"), false);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /aria-roledescription="carrusel"/);
});

test("T-12 carrusel: href javascript: nunca se renderiza como anchor", () => {
  const html = renderToHtml(
    React.createElement(HeroCarousel, {
      slides: [
        slide({ alt: "Malicioso", href: "javascript:alert(1)" }),
        slide({ id: "s2", alt: "Relativo", href: "/catalogo" }),
      ],
      autoplay: false,
    }),
  );
  assert.equal(html.includes("javascript:"), false);
  assert.match(html, /href="\/catalogo"/);
  assert.equal((html.match(/<a /g) ?? []).length, 1);
});

test("T-12 carrusel: durationMs activo, reduced-motion, pausa hover/focus y teclado en el componente", () => {
  const source = readFileSync(
    resolve(
      process.cwd(),
      "src/features/shop-home/components/hero-carousel.tsx",
    ),
    "utf8",
  );
  assert.match(source, /slides\.filter\(\(slide\) => slide\.active\)/);
  assert.match(source, /activeSlides\[index\]/);
  assert.match(source, /current\.durationMs/);
  assert.match(source, /window\.setTimeout/);
  assert.match(source, /prefers-reduced-motion: reduce/);
  assert.match(source, /if \(!showControls \|\| !autoplay \|\| isPaused \|\| reducedMotion\) return;/);
  assert.match(source, /onMouseEnter=\{\(\) => setIsPaused\(true\)\}/);
  assert.match(source, /onMouseLeave=\{\(\) => setIsPaused\(false\)\}/);
  assert.match(source, /onFocusCapture=\{\(\) => setIsPaused\(true\)\}/);
  assert.match(source, /event\.key === "ArrowLeft"/);
  assert.match(source, /event\.key === "ArrowRight"/);
  assert.match(source, /priority=\{slideIndex === 0\}/);
  assert.match(source, /safeHref\(slide\.href\)/);
  assert.match(source, /parsed\.protocol === "https:"/);
});
