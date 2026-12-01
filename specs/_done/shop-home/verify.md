# Verify — shop-home

> Fecha: 2026-12-01  
> Spec: `specs/shop-home/spec.md` (aprobada 2026-12-01 sha256:859eaa6adbfd)  
> Tasks: `specs/shop-home/tasks.md` (unidades 1–7 marcadas [x])  
> Explore: `specs/shop-home/explore.md` (riesgo BAJO; ruta mediana)  
> Design: omitido (ruta mediana; composición en spec)  
> Nota de entorno: **sin `.git`** y **sin `npm run sdd:verify`** en `package.json` → gates por **`npm run build` + asserts estructurales** (opt-out Vitest declarado en spec; prototipo sin camino crítico).

## Prueba de lectura (constitución)

- `.cursor/rules/constitution-fases.mdc` — código **e3160314**
- `.cursor/rules/constitution-codigo.mdc` — código **2c261a0a**
- `frontend-reference/references/design-language.md` (modo **CONFORMIDAD**)
- `frontend-reference/references/design-lint.md` (recomendación token-lint)

---

## Recibo / gates deterministas

| Gate | Resultado | Evidencia |
|---|---|---|
| `npm run sdd:verify` | ⚠️ **NO EJECUTADO** | Comando: `npm run sdd:verify` → **Missing script: "sdd:verify"** (scripts presentes: `dev`, `build`, `start`, `lint`). Sin `sdd.receipt.json`. Mismo patrón que foundation-scaffold. |
| `npm run build` | ✅ **PASS** | Comando: `npm run build` → **exit 0** (`BUILD_EXIT:0`). Salida: `Compiled successfully in 2.5s`; `Finished TypeScript in 3.7s`; rutas `○ /`, `○ /_not-found`, `○ /admin`. |
| typecheck (vía build) | ✅ **PASS** | Incluido en `next build` (exit 0). |
| `npm run lint` | ✅ **PASS** | Comando: `npm run lint` → **exit 0**. 1 warning preexistente en `.cursor/scripts/sync-kit.mjs` (`statSync` unused); **0 errors** en feature/page. |
| token-lint / dependency-cruiser | ⚠️ **NO EJECUTADO** | No hay `.stylelintrc*` ni regla `no-arbitrary-value` en eslint. **Recomendación única (igual foundation):** configurar token-lint (`design-lint.md`) en ciclo de tooling. Mientras tanto, inspección manual de literales (abajo). |
| Suite unit/e2e / `test:pg` | ⚠️ **OPT-OUT** | Spec: Won't Vitest; prototipo UI sin camino crítico. Happy path = build + asserts. Deuda: tests nivel 2 carrusel + format-price. |
| Runtime endpoint/query BD | ⚠️ **N/A** | Diff no toca Route Handlers ni queries; UI estática + mocks. |

---

## Criterios de aceptación (spec 1–15)

### 1. Estructura feature — ✅ PASS

**Assert:** `ls src/features/shop-home/components/` + `rg "^export function …"`  
**Evidencia:** existen y exportan: `StoreHeader`, `HeroCarousel`, `ProductsSection`, `ProductCard`, `WhyUsSection`, `FeatureCard`, `PaymentMethods`, `StoreFooter` (más auxiliar `category-icon.tsx`).

### 2. Page ensambla — ✅ PASS

**Evidencia:** `src/app/(shop)/page.tsx` importa/compone Header → HeroCarousel → `main` (Products/WhyUs/PaymentMethods) → Footer; datos desde `data/shop-home`. Ya no es el shell logo+H1+link admin solo.

### 3. Mocks tipados — ✅ PASS

**Assert:** existen `data/shop-home.types.ts` + `data/shop-home.ts`.  
**Tipos exportados:** `Product`, `Badge`, `StockStatus`, `Price`, `Slide`, `Feature`, `FooterLinkGroup` (+ auxiliares).

### 4. Precio en centavos + format-price — ✅ PASS

**Evidencia:** `Price.amountCents: number` documentado como entero; fixtures usan enteros (`2500`, `999`, …); `rg` float en `data/` → sin matches.  
`format-price.ts`: `Math.trunc(amountCents / 100)` + `% 100`; valida `Number.isInteger`; sin float como fuente de verdad.

### 5. Placeholders — ✅ PASS

**Assert:** `public/placeholders/` con 13 SVG (slides/productos/pays). Imágenes en ProductCard/Hero usan `width`/`height` + `alt` significativos (p. ej. «Ilustración de gift card digital», no `"image"`).

### 6. Marca — ✅ PASS

**Evidencia:** logo `/brand/logo.jpeg` en StoreHeader y StoreFooter; copy genérico PlayNex / descriptivos neutros.  
`rg` marcas terceros (netflix/spotify/steam/…) en `data/` + feature → **sin matches**.

### 7. Estados UI — ✅ PASS

| Estado | Evidencia |
|---|---|
| Producto `agotado` | Fixture `prod-vpn` `stock: "agotado"`; `ProductCard` `disabled={isSoldOut}` |
| `cartCount: 0` | Fixture `cartCount: 0`; header `{cartCount > 0 ? <badge> : null}` → badge ausente del DOM |
| 1 slide → sin flechas/dots | Fixture `slidesSingle` (length 1); `showControls = slides.length > 1`; controles envueltos en `{showControls ? … : null}` |

### 8. Semántica / a11y base — ✅ PASS

**Landmarks:** `header`, `nav`, `main`, `section`(es), `footer` presentes.  
**h1:** exactamente uno en page (`sr-only` «PlayNexStore — tienda…»).  
**Carrusel:** `aria-label` en región/flechas/dots; teclado `ArrowLeft`/`ArrowRight` en contenedor focuseable; `prefers-reduced-motion` corta autoplay/scroll suave.

### 9. Carrusel sin deps — ✅ PASS

**Evidencia:** `package.json` deps = `next`, `react`, `react-dom` (+ Tailwind/eslint/types).  
`rg embla|swiper|slick|keen-slider|lucide|heroicons|radix` en package → sin matches. SVG inline en feature.

### 10. Tokens only (colores) — ✅ PASS

**Assert:** `rg "#[0-9a-fA-F]{3,8}|rgb\(|hsl\(|bg-\[#|text-\[#"` en `src/features/shop-home` + page → **NO_HEX_MATCHES**.  
Colores vía `brand|bg|surface|text|muted|action`.

**Hallazgo no bloqueante:** `text-[10px]` en badge del carrito (tipografía arbitrary Tailwind). No es hex; criterio 10 de spec apunta a color. Queda como deuda menor hasta token-lint / escala tipográfica.

### 11. Grid productos 1/2/4 — ✅ PASS

**Evidencia:** `ProductsSection` → `grid grid-cols-1 … sm:grid-cols-2 lg:grid-cols-4`.

### 12. PaymentMethods por prop — ✅ PASS

**Evidencia:** `methods: PaymentMethod[]` + page pasa `methods={paymentMethods}`; sin fetch.

### 13. Sin cableado prohibido / fuera de scope intacto — ✅ PASS

**Assert feature/page/data:** sin `fetch`, axios, cookies, `"use server"`, auth/pagos.  
**`'use client'`** solo en `hero-carousel.tsx` y `store-header.tsx`; page es Server Component.  
**Fuera de scope (mtimes 10:16 vs page 10:35):** `ShopLayout`, `RootLayout`, `globals.css`, `(admin)/admin/{layout,page}.tsx` no tocados en el ensamble final. Build sigue sirviendo `○ /admin`.

### 14. Build — ✅ PASS

Ver gate `npm run build` exit 0 arriba (re-corrido en esta verificación).

### 15. Hero limpio — ✅ PASS

**Evidencia:** HeroCarousel = slides imagen+href + controles; sin cards/stats/overlays flotantes sobre media. Cards viven en Products/WhyUs.

---

## Flujos conectados (explore → disposición spec)

| Flujo | Disposición | Verificación |
|---|---|---|
| `ShopHomePage` `/` | EN SCOPE | ✅ Build + page compuesta (sin suite: opt-out) |
| Feature `shop-home/*` | EN SCOPE | ✅ Componentes Must + asserts |
| Mocks `data/*` | EN SCOPE | ✅ Types + fixtures; tipado vía build |
| `ShopLayout` | FUERA / no afectado | ✅ Contenido shell intacto; mtime anterior a page |
| `RootLayout` + tokens | FUERA / no afectado | ✅ Solo consumo; `globals.css` sin cambio de feature |
| `AdminHomePage` | FUERA / no afectado | ✅ Archivos admin mtime foundation; ruta en build |
| Auth / catálogo API / checkout / pedidos / deploy | FUERA | ✅ Sin símbolos/cableado en diff de feature |

---

## Frontend (UI tocada — obligatorio)

1. **Seguridad frontend** — ✅ sin `dangerouslySetInnerHTML`/`innerHTML`; sin tokens en storage; sin fetch.  
2. **A11y AA base** — ✅ landmarks, labels en search, focus rings action, teclado carrusel; un `h1`. Contraste AA: tokens foundation (inspección; no herramienta de contraste en repo).  
3. **Separación** — ✅ presentación + mocks; sin cliente HTTP.  
4. **Doble submit** — N/A (sin mutaciones de red).  
5. **Componentes de datos** — deuda aceptada en spec (mocks N fijo; paginación al cablear API).  
6. **Lenguaje visual CONFORMIDAD** — ✅ reusa tokens foundation; oficio CTA `text-action` + brightness; SVG inline; `tabular-nums` en precios; `caret-action`; sin hex en feature. Modo declarado: conformidad (explore). Token-lint ausente → recomendación única arriba. Hallazgo menor: `text-[10px]`.

---

## Seguridad (constitución)

- Señales situacionales (API pública, cookies sesión, JWT, SSRF, uploads, CORS browser API, pagos, idempotency): **ausentes** en este cambio → N/A.  
- Base: sin inputs de confianza nuevas (forms presentacionales con `preventDefault`); sin injection/ORM; secretos no tocados.  
- Logging de eventos de seguridad: N/A (sin auth/authz).

---

## Testing (GATE)

1. Suite harness: **opt-out** documentado (spec + tasks) → verify = build + asserts (**cumplido**).  
1b. Debilitamiento de asserts: **N/A** (sin archivos de test en el ciclo; sin `.git` para diff de tests).  
2. Escala: nivel 1 Home vía build; nivel 2 carrusel = **deuda explícita aceptada**.  
3. Segundo eje nivel 3: **N/A** (sin camino crítico).  
4. Mutation/Stryker: N/A.  
5. Opt-out válido: prototipo + no camino crítico ✅.

---

## Calidad / arquitectura

- Sin `console.log` de debug en feature/data/page.  
- Lógica UI en hojas client; page Server Component.  
- Sin deps nuevas en `package.json`.  
- Error-contract API: N/A.  
- Atomicidad / migraciones / test-infra BD: N/A.

---

## Tasks ↔ cierre

Unidades 1–7 de `tasks.md` cubiertas por asserts + build de esta verify. Sin unidades abiertas.

---

## Deuda explícita (sin cambio de estado)

| Ítem | Estado |
|---|---|
| Vitest / tests nivel 2 carrusel + format-price | Aceptada (prototipo) |
| Paginación / estados catálogo ProductsSection | Aceptada hasta API |
| token-lint / design-lint en repo | Recomendado (una vez); aún ausente |
| `text-[10px]` en badge carrito | Menor; alinear a escala tipográfica cuando exista |

---

## Veredicto

**PASS** — listo para archivar.

Criterios 1–15 ✅; build exit 0 re-corrido; fuera de scope intacto; opt-out de suite honrado; sin auth/API/pagos reales; conformidad de tokens (cero hex en components).

📚 Referencias cargadas: [constitution-fases e3160314, constitution-codigo 2c261a0a, design-language (conformidad), design-lint, explore.md shop-home, spec.md shop-home, tasks.md shop-home, foundation-scaffold/verify.md (patrón gates)]
