# Verify — product-detail

> Fecha: 2026-12-01  
> Spec: `specs/product-detail/spec.md` (aprobada 2026-12-01 sha256:a58e686cd3c7)  
> Tasks: `specs/product-detail/tasks.md` (unidades 1–6 marcadas [x])  
> Explore: `specs/product-detail/explore.md` (riesgo BAJO; ruta mediana)  
> Design: omitido (ruta mediana; composición en spec)  
> Nota de entorno: **hay `.git`**; **sin `npm run sdd:verify`** en `package.json` y sin `sdd.receipt.json` → gates por **`npm run build` + asserts estructurales** (opt-out Vitest declarado en spec; prototipo sin camino crítico).

## Prueba de lectura (constitución)

- `.cursor/rules/constitution-fases.mdc` — código **e3160314**
- `.cursor/rules/constitution-codigo.mdc` — código **2c261a0a**
- `frontend-reference/references/design-language.md` (modo **CONFORMIDAD**)
- `error-contract/SKILL.md` — N/A runtime (sin API de errores en scope)

---

## Recibo / gates deterministas

| Gate | Resultado | Evidencia |
|---|---|---|
| `npm run sdd:verify` | ⚠️ **NO EJECUTADO** | Comando: `npm run sdd:verify` → **Missing script: "sdd:verify"** (scripts: `dev`, `build`, `start`, `lint`). Sin `sdd.receipt.json`. Gate script existe en `.cursor/scripts/sdd/sdd-gate.mjs` pero no cableado al package. |
| `npm run build` | ✅ **PASS** | Comando: `npm run build` → **exit 0** (`BUILD_EXIT:0`). Salida relevante: `Compiled successfully in 562ms`; `Finished TypeScript in 9.0s`; rutas `○ /`, `○ /_not-found`, `○ /admin`, `◐ /productos/[id]` + prerender `○ /productos/prod-gift`. |
| typecheck (vía build) | ✅ **PASS** | Incluido en `next build` (exit 0). |
| `npm run lint` | ✅ **PASS** | Comando: `npm run lint` → **exit 0**. 1 warning preexistente en `.cursor/scripts/sync-kit.mjs` (`statSync` unused); **0 errors** en feature/page/data. |
| token-lint / dependency-cruiser | ⚠️ **NO EJECUTADO** | Sin `.stylelintrc*` / regla design-lint en eslint. **Recomendación única:** configurar token-lint (`design-lint.md`) en ciclo de tooling. Mientras: inspección manual hex (abajo) → limpia. |
| Suite unit/e2e / `test:pg` | ⚠️ **OPT-OUT** | Spec: Won't Vitest; prototipo UI sin camino crítico. Happy path = build + asserts. Deuda: tests nivel 2 PurchaseBox/CTA/variantes + Link Home. |
| Runtime endpoint/query BD | ⚠️ **N/A** | Diff no toca Route Handlers ni queries; UI estática + mocks. |

---

## Asserts pedidos (brief verify)

| Assert | Resultado | Evidencia |
|---|---|---|
| 8 componentes Must (+ client) | ✅ | Existen bajo `src/features/product-detail/components/`: `product-hero`, `variant-selector`, `variant-card`, `product-info`, `purchase-box`, `quantity-stepper`, `required-fields-form`, `price-breakdown` + `product-detail-client`. Assert script: `COMPONENTS_8: OK`, `CLIENT: OK`. |
| Mocks ≥6 variantes (≥5 available + ≥1 OOS) | ✅ | `prod-gift` variantes: `gift-10…gift-150` → **6** ids; **AVAILABLE: 5**, **OOS: 1** (`gift-150`). |
| Page `/productos/[id]` | ✅ | `src/app/(shop)/productos/[id]/page.tsx` existe; build lista `◐ /productos/[id]` + `○ /productos/prod-gift`; `notFound()` si id ausente. |
| Header/Footer no modificados | ✅ | `git diff --exit-code -- …/store-header.tsx …/store-footer.tsx` → **HF_EXIT:0** (0 bytes). `git status --short` no los lista. |
| ProductCard `Link` | ✅ | `product-card.tsx` importa `next/link`; `detailHref = `/productos/${product.id}``; Link en imagen/nombre/CTA cuando no agotado. Diff: `+52/−16` solo en ese archivo. |
| Tokens (cero hex/rgb) | ✅ | `rg "#[0-9a-fA-F]{3,8}\|rgb(\|hsl("` en `src/features/product-detail` + `product-card.tsx` → **HEX_CLEAN**. |
| CTA logic | ✅ | `canContinue = selectedVariant !== null && requiredFieldsFilled(...)`; `disabled={!canContinue}`; `type="button"`; sin `href`/checkout/`router.push`. |
| `data-testid` | ✅ | `VariantCard`: `data-testid` → `variant-card-default` \| `variant-card-selected` \| `variant-card-out-of-stock` + `data-state` paralelo. |

---

## Criterios de aceptación (spec 1–16)

### 1. Ruta — ✅ PASS

**Evidencia:** page existe; `getProductById(id)` + `if (!product) notFound()`; `generateStaticParams` desde mocks; build prerendera `/productos/prod-gift`.

### 2. Feature components — ✅ PASS

Ocho Must + contenedor `ProductDetailClient` (orquesta variante/qty/requireds). Archivos kebab-case / exports PascalCase.

### 3. Mocks tipados — ✅ PASS

`data/product-detail.types.ts`: `Product`, `Variant`, `RequiredField`, `VariantStock = "available" | "out_of_stock"`.  
Fixture `prod-gift`: 6 variantes, 5 available + 1 OOS; `precioCentavos` enteros; `serviceFeeCentavos: 50`; display USD vía `formatPrice` (`currency: "USD"` en helper).

### 4. Chrome reusado sin diff — ✅ PASS

Page importa/renderiza `StoreHeader` + `StoreFooter` con props de `shopHomeMocks`. Diff Header/Footer vacío (HF_EXIT:0).

### 5. formatPrice — ✅ PASS

`format-variant-price.ts` mapea Variant → `Price` y **llama** `formatPrice` de shop-home. `PriceBreakdown` usa `formatVariantPrice`. Sin segundo formateador.

### 6. ProductHero — ✅ PASS

Imagen en contenedor `rounded-2xl` full-width; `h1` + categoría **después** de la imagen (sin overlay).

### 7. Layout — ✅ PASS

`ProductDetailClient`: `lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]` (stack default). `PurchaseBox`: `lg:sticky lg:top-24`. Compone **dentro** de `<main>` de la page.

### 8. Variantes — ✅ PASS

Texto «1. Selecciona tu variante»; `grid-cols-3`; estados default/selected/out-of-stock + testids; OOS `disabled`; sin marcas/íconos de terceros (copy genérico).

### 9. ProductInfo — ✅ PASS

Tabs Descripción / Cómo funciona / Términos. `rg similares` en page/client/info → sin matches.

### 10. PurchaseBox / CTA — ✅ PASS

Sin variante → disabled; required vacío → disabled; ambos OK → enabled noop. `PriceBreakdown`: subtotal=`qty×unitario`, fee opcional, total=suma; `tabular-nums`. RequiredFieldsForm: empty / error (touched+vacío) / default.

### 11. Required fields fixture — ✅ PASS

`Correo de entrega` required + `Nota` opcional en `prod-gift`.

### 12. Navegación Home — ✅ PASS

`ProductCard` Link a `/productos/{product.id}`; `prod-gift` → `/productos/prod-gift`. Agotado sin nav (botón disabled). `products-section.tsx` sin diff (PS_BYTES:0).

### 13. Tokens / deps — ✅ PASS

HEX_CLEAN en feature + ProductCard. `git diff -- package.json` → 0 bytes (sin deps UI nuevas).

### 14. Sin cableado prohibido — ✅ PASS

`rg fetch/axios/"use server"/route.ts` en product-detail + page → NO_HITS. Layouts/globals/admin/`package.json` sin cambios (`git status --short` vacío en esos paths). Admin sigue en build (`○ /admin`).

### 15. Build — ✅ PASS

`npm run build` exit 0 (re-corrido en esta verificación).

### 16. Semántica base — ✅ PASS

Un solo `h1` (en `ProductHero`; page/client = 0). Form: `<label htmlFor={inputId}>`. Controles focusables (`focus-visible:outline-action`); stepper/CTA `min-h-10`/`min-h-11`.

---

## Flujos conectados (explore → disposición spec)

| Flujo | Disposición | Verificación |
|---|---|---|
| `ProductCard` → nav Home | EN SCOPE | ✅ Link + build; sin Vitest (deuda opt-out) |
| `ProductsSection` / Home | FUERA / no afectado | ✅ Diff `products-section.tsx` = 0 bytes; firma intacta |
| `StoreHeader` | FUERA / no afectado | ✅ git diff exit 0 |
| `StoreFooter` | FUERA / no afectado | ✅ git diff exit 0 |
| `formatPrice` + `Price` | EN SCOPE (consumo) | ✅ helper thin; firma shop-home intacta |
| Page `/(shop)/productos/[id]` | EN SCOPE | ✅ existe + `notFound` + build |
| Feature `product-detail/*` | EN SCOPE | ✅ 8 componentes + client |
| Mocks `data/product-detail*` | EN SCOPE | ✅ types + ≥6 variantes |
| ShopLayout / RootLayout / tokens | FUERA / no afectado | ✅ `git status` limpio en esos paths |
| Admin `/admin` | FUERA / no afectado | ✅ sin edits; ruta en build |
| Auth / carrito / checkout / deploy | FUERA | ✅ sin cableado |

---

## Seguridad (constitución)

| Chequeo | Resultado |
|---|---|
| IDOR / authz objeto | ⚠️ N/A — sin auth ni recursos por usuario |
| Injection | ✅ mocks estáticos; sin queries |
| Secretos / misconfig | ✅ sin secretos en feature; env no tocado |
| Valores críticos del cliente | ✅ precios display mock; CTA no cobra |
| Logging eventos seguridad | ⚠️ N/A — sin login/authz |
| Situacionales (rate limit, CSRF, JWT, SSRF, uploads, CORS, idempotency, antifraude) | ⚠️ N/A — señales ausentes en este ciclo |
| Frontend XSS | ✅ sin `dangerouslySetInnerHTML` / `innerHTML` |

---

## Testing (GATE)

| Punto | Resultado |
|---|---|
| Suite existe y pasa | ⚠️ OPT-OUT — declarado en spec (prototipo; no camino crítico) |
| Asserts no debilitados | ✅ no hay suite de app; cero diff en tests de feature |
| Nivel por flujo | Nivel 1 (page/hero/link/format) OK vía build+assert; **nivel 2 PurchaseBox** = **deuda explícita** (tabla Deuda en spec) |
| Segundo eje / mutation | ⚠️ N/A — sin nivel 3 |
| Runtime BD efímera | ⚠️ N/A |

---

## Frontend (UI tocada — bloque obligatorio)

| Punto | Resultado |
|---|---|
| Seguridad FE | ✅ sin HTML crudo de usuario |
| A11y AA base | ✅ landmarks header/main/footer; labels; focus ring; un h1 |
| Separación | ✅ sin fetch en presentación; estado local en client |
| Doble submit | ✅ CTA noop presentacional (sin red) |
| Componentes de datos | ⚠️ N/A volumen unbounded — mock N fijo ≥6 (deuda hasta API, spec) |
| Lenguaje visual | ✅ modo **CONFORMIDAD**; tokens shop-home; hover/active brightness; cero hex; SVG inline en stepper |

---

## Tasks vs implementación

Unidades 1–6 marcadas [x] en `tasks.md` — alineadas con artefactos en disco (mocks → presentacionales → PurchaseBox → page → Link → build).

---

## Deuda explícita (sin reabrir)

| Ítem | Estado |
|---|---|
| Vitest nivel 2 CTA/variantes/totales + Link Home | Aceptada (prototipo) |
| Checkout / pagos / precios servidor | Won't |
| Auth / sesión / carrito / stock reales | Won't |
| Paginación catálogo unbounded | Aceptada hasta API |
| Extraer `formatPrice` a `src/lib/` | Won't |
| Cablear `npm run sdd:verify` + `sdd.receipt.json` | Deuda tooling (igual shop-home/foundation) |
| token-lint determinista | Recomendado una vez — no bloquea |

---

## Veredicto

# **PASS** — listo para archivar

Criterios 1–16 ✅; Header/Footer sin diff; mocks ≥6; Link Home; CTA/testid/tokens OK; `npm run build` exit 0. Opt-out Vitest y ausencia de `sdd:verify` documentados (no bloquean bajo deuda/prototipo declarados).

📚 Referencias cargadas: [constitution-fases e3160314, constitution-codigo 2c261a0a, explore.md, spec.md, tasks.md, design-language.md (conformidad), error-contract (N/A API), specs/_done/shop-home/verify.md (patrón)]
