# Verify — category-listing

> Fecha: 2026-12-01  
> Spec: `specs/category-listing/spec.md` (aprobada 2026-12-01 sha256:8534a63b5e76)  
> Explore: `specs/category-listing/explore.md` (riesgo BAJO; ruta mediana)  
> Design/tasks: omitidos (ruta mediana)  
> Nota de entorno: **hay `.git`**; **sin `npm run sdd:verify`** en `package.json` y sin `sdd.receipt.json` → gates por **`npm run build` + asserts estructurales** (opt-out Vitest declarado en spec; prototipo sin camino crítico).

## Prueba de lectura (constitución)

- `.cursor/rules/constitution-fases.mdc` — código **e3160314**
- `.cursor/rules/constitution-codigo.mdc` — código **2c261a0a**
- Modo visual: **CONFORMIDAD** (tokens brand|bg|surface|text|muted|action)
- `error-contract` — N/A runtime (sin API de errores en scope)

---

## Recibo / gates deterministas

| Gate | Resultado | Evidencia |
|---|---|---|
| `npm run sdd:verify` | ⚠️ **NO EJECUTADO** | Comando: `npm run sdd:verify` → **Missing script: "sdd:verify"** (`SDD_VERIFY_EXIT:1`). Scripts: `dev`, `build`, `start`, `lint`. Sin `sdd.receipt.json`. Gate script existe en `.cursor/scripts/sdd/` pero no cableado al package. |
| `npm run build` | ✅ **PASS** | Comando: `npm run build` → **BUILD_EXIT:0**. Salida: `Compiled successfully in 774ms`; `Finished TypeScript in 7.2s`; rutas incluyen `/categorias/[slug]` con prerender `○ /categorias/gift-cards`, `○ /categorias/streaming` + `[+6 more paths]` (8 cats). |
| typecheck (vía build) | ✅ **PASS** | Incluido en `next build` (exit 0). |
| `npm run lint` (repo) | ⚠️ **ROJO fuera de scope** | Comando: `npm run lint` → **LINT_EXIT:1**. 1 error en `categories-panel.tsx` (`react-hooks/set-state-in-effect` L58) + warning a11y option + warning preexistente `sync-kit.mjs`. **No** es archivo de category-listing. |
| lint feature scope | ✅ **PASS** | `npx eslint src/features/category-listing/** + categorias/[slug]/** + data/shop-home.ts` → **FEATURE_LINT_EXIT:0**. |
| token-lint / dependency-cruiser | ⚠️ **NO EJECUTADO** | Sin stylelint/design-lint ni dependency-cruiser cableados. **Recomendación única:** token-lint (`design-lint.md`) en ciclo tooling. Inspección manual hex en feature → limpia. |
| Suite unit/e2e / `test:pg` / Vitest | ⚠️ **OPT-OUT ACEPTADO** | Spec Won't Vitest; prototipo UI sin camino crítico. Happy path = build + asserts + smoke Node de `filterAndSortProducts` (abajo). **Deuda explícita** nivel 2 filtros/orden/search/empty. |
| Runtime endpoint/query BD | ⚠️ **N/A** | Diff no toca Route Handlers ni queries; UI estática + mocks `/data`. |

---

## Asserts estructurales (spec / brief)

| Assert | Resultado | Evidencia |
|---|---|---|
| Ruta `[slug]` + `generateStaticParams` 8 ids + `notFound` | ✅ | `PAGE_EXISTS: OK`; page mapea `shopHomeMocks.categories` → `{ slug: category.id }`; `if (!category) notFound()`; build prerendera 8 paths. |
| Feature folder kebab / PascalCase | ✅ | `components/`: empty-state, filters, listing-client, product-grid; `lib/`: filter-sort-products, resolve-category-products. Exports PascalCase. |
| Puente slug→label→productos | ✅ | `getProductsForCategory`: `product.category === category.label` (`BRIDGE_LABEL: OK`). Sin filtro ejecutable por slug (solo comentario menciona la prohibición). |
| Cats con productos + densificación Should | ✅ | `gift-cards`: 3 productos (`GIFT_CARDS_GE1: OK`); streaming/recargas/gaming/software ≥2; billeteras 1. |
| Cats vacías empty state | ✅ | `musica`/`entretenimiento`: 0 productos; client renderiza `CategoryEmptyState` `reason="category"` + `data-testid="category-empty-state"`. |
| Filtro stock / search / orden (smoke lib) | ✅ | Node smoke: `STOCK_AGOTADO/EN/TODOS: OK`; `SORT_PRECIO: OK` (1000,2500,5000); `SORT_NOMBRE: OK`; `SEARCH_CI/EMPTY: OK`. Controles UI: `todos`\|`en-stock`\|`agotado` + sort `precio`\|`nombre`. |
| Layout `lg` sidebar | ✅ | `lg:flex-row` + sidebar `lg:w-60`; default `flex-col` (filtros arriba). |
| Chrome sin diff en unidad staged | ✅ | `git diff --cached` **no** incluye `store-header`/`store-footer`/`product-card`/`globals.css` → `STAGED_CHROME_CLEAN: OK`. Footer working tree limpio (`FOOTER_EXIT:0`). ProductCard `PC_EXIT:0`. |
| Tokens / deps | ✅ | `HEX_CLEAN: OK` en feature; `package.json` sin cambio (`PKG_EXIT:0`); deps UI = next/react/react-dom. |
| Sin cableado prohibido | ✅ | `NO_HTTP_ACTIONS: OK`; `NO_ROUTE_HANDLER: OK`; `NO_INNERHTML: OK`; staged layouts/admin limpios. |
| Semántica / testids | ✅ | Un solo `<h1>` (label categoría) en client; page 0 h1; labels `htmlFor` search/sort; stock `aria-pressed`; `min-h-10`; testids filters/search/stock/sort/reset/empty/grid. |

---

## Criterios de aceptación (spec 1–16)

### 1. Ruta — ✅ PASS

`src/app/(shop)/categorias/[slug]/page.tsx` existe; `generateStaticParams` desde 8 `HeaderCategory.id`; slug desconocido → `notFound()`; build lista `/categorias/[slug]` + 8 paths.

### 2. Feature folder — ✅ PASS

`src/features/category-listing/{components,lib}` con layout + isla cliente de filtros.

### 3. Puente slug→label→productos — ✅ PASS

`resolve-category-products.ts` L21: `product.category === category.label`. Smoke: `gift-cards` → 3 productos; slug inválido → `undefined`.

### 4. Cats con productos — ✅ PASS

`gift-cards` renderiza grid vía `CategoryProductGrid` → `ProductCard` (n≥1; fixture densificado n=3).

### 5. Cats vacías — ✅ PASS

`musica` / `entretenimiento` sin productos → empty state `reason="category"` (no grid silencioso).

### 6. Filtro stock — ✅ PASS

Controles `todos`\|`en-stock`\|`agotado`; gift-cards tiene ambos stocks; smoke lib confirma filtrado. (Sin Vitest UI — deuda opt-out.)

### 7. Buscador — ✅ PASS

Match `name` case-insensitive en `filterAndSortProducts`; sin matches → empty `reason="filters"`. Smoke: `SEARCH_CI` / `SEARCH_EMPTY`.

### 8. Orden — ✅ PASS

`precio` por `amountCents` (tie-break nombre); `nombre` lexicográfico. Smoke `SORT_*: OK`.

### 9. Layout responsive — ✅ PASS

`flex-col` + `lg:flex-row`; filtros en sidebar `lg:w-60`.

### 10. Chrome reusado sin diff (unidad) — ✅ PASS

Page importa `StoreHeader`/`StoreFooter` desde `shopHomeMocks`. **Unidad staged** no toca header/footer.  
**Gap worktree:** `store-header.tsx` y `globals.css` tienen cambios **unstaged** de otros ciclos (panel Categorías / CSS) — fuera de paths staged de esta feature; no se atribuyen al apply de listing.

### 11. ProductCard reusado — ✅ PASS

Grid importa `ProductCard`; firma intacta (`PC_EXIT:0`); `canNavigate = !soldOut && hasDetail` sin cambio.

### 12. Una moneda — ✅ PASS

`SINGLE_CURRENCY: OK USD` en todos los productos mock del listing.

### 13. Tokens / cero deps nuevas — ✅ PASS

HEX limpio; `package.json` sin deps UI nuevas.

### 14. Sin cableado prohibido — ✅ PASS

Sin Route Handlers / Server Actions / fetch en feature+page; admin/layouts no en staged de la unidad.

### 15. Semántica base — ✅ PASS

Un `h1`; labels asociados; focus `outline-action`; touch `min-h-10`.

### 16. Build — ✅ PASS

`npm run build` → **exit 0** (re-corrido en esta verificación).

---

## Flujos conectados (explore → disposición spec)

| Flujo | Disposición | Verificación |
|---|---|---|
| Nav Categorías → `/categorias/{slug}` | EN SCOPE | Ruta + 8 static params; paneles no editados en unidad staged; build prerender OK. Sin Vitest → deuda opt-out. |
| `StoreHeader` / `StoreFooter` | FUERA (firma) | Solo import; staged limpio. Worktree header dirty por otro ciclo (gap). |
| `ProductCard` + PDP | EN SCOPE | Reuso; firma intacta; Link condicional intacto. |
| ShopHome / ProductsSection | FUERA | Sin diff page/section; mocks densificados Home-shaped (shape preservada). |
| ProductDetail `/productos/[id]` | FUERA | Sin cambio de firma del listing; worktree tiene edits PDP de otros ciclos (gap). |
| Feature + ruta `[slug]` | EN SCOPE | Must 1–7 + AC arriba. |
| Mocks `/data` | EN SCOPE | `data/shop-home.ts` densificado; tipado en build. |
| PedidoStub / Admin / Auth / Deploy | FUERA | Sin cableado; `○ /admin` sigue en build. Nota: `pedido/[id]` aparece staged (unblock Suspense/cacheComponents reportado por apply) — no es AC del listing. |

---

## Testing (GATE)

| Punto | Resultado |
|---|---|
| Suite existe y pasa | ⚠️ **OPT-OUT** — sin runner; spec declara Won't Vitest (prototipo, no camino crítico). |
| Asserts no debilitados | ✅ N/A — no hay archivos de test previos tocados. |
| Escala por flujo | Nivel 1 (page/nav/card): build + asserts. Nivel 2 (filtros): **deuda explícita** + smoke Node de lib como evidencia auxiliar (no sustituye Vitest UI). Nivel 3: ninguno. |
| Segundo eje | N/A — señales ausentes declaradas en spec. |
| Mutation / Stryker | N/A — no nivel 3; no configurado. |

### Deuda Vitest (aceptada — no bloquea archive)

| Ítem | Estado | Nota |
|---|---|---|
| Vitest nivel 2 (stock / sort / search / empty `musica`\|`entretenimiento`) | **Aceptada (prototipo)** | Opt-out DEV en spec; verify = build + asserts estructurales. |
| Ampliar fixtures densificación | **Should cumplido parcial** | ≥2 productos en varias cats; `musica`/`entretenimiento` siguen vacías → empty state Must OK. |
| Paginación / API catálogo | Aceptada hasta API | Mock cerrado. |

---

## Seguridad / Frontend (piso)

| Chequeo | Resultado |
|---|---|
| IDOR / injection / secretos API | N/A — sin API/auth/mutaciones. |
| XSS (`dangerouslySetInnerHTML`) | ✅ `NO_INNERHTML: OK`. |
| Separación presentación / HTTP | ✅ Sin cliente HTTP en componentes. |
| A11y baseline | ✅ labels, `h1`, focus, `aria-pressed`, `aria-live` en contador. |
| Lenguaje visual conformidad | ✅ tokens existentes; hover/active brightness; focus outline-action; sin hex nuevos. |
| Colección unbounded | Deuda documentada en spec (mock cerrado OK). |

---

## Gaps / contaminación worktree (no FAIL de AC)

1. **`npm run lint` repo rojo** por `categories-panel.tsx` (fuera de scope listing). Feature-scoped eslint exit 0.
2. **Worktree dirty** concurrente: `store-header.tsx`, `globals.css`, product-detail/*, untracked cart/support/auth-pages — no forman la unidad staged de category-listing.
3. **Sin recibo SDD** (`sdd:verify` / `sdd.receipt.json`) — mismo precedente que product-detail/shop-home.
4. **Sin token-lint** configurado — recomendación tooling única.
5. **Vitest ausente** — deuda explícita aceptada (no bloquea).

---

## Veredicto

**PASS** — listo para archivar.

Criterios Must 1–16 de la spec cumplidos con evidencia de `npm run build` (exit 0) + asserts estructurales + smoke de lib de filtros. Opt-out Vitest documentado como deuda aceptada. Gaps de worktree/lint externo anotados; no invalidan la unidad category-listing.

📚 Referencias cargadas: [constitution-fases e3160314, constitution-codigo 2c261a0a, explore.md category-listing, spec.md category-listing, verify precedente product-detail, frontend-layers (UI)]
