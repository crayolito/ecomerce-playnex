# Verify — catalog-energy-pass

**Veredicto: PASS** (listo para archive, con deudas/hallazgos documentados)

Fecha: 2026-12-01  
Spec: `specs/catalog-energy-pass/spec.md` (aprobada sha256:9c62f52f7a3e)  
Explore: `specs/catalog-energy-pass/explore.md`  
Tasks: `specs/catalog-energy-pass/tasks.md` (Fase 1); Fase 2 vía apply + Engram #1700

Lectura: `.cursor/rules/constitution-codigo.mdc` **2c261a0a**  
Lectura: `.cursor/rules/constitution-fases.mdc` **e3160314**

---

## 1. Recibo / tooling determinista

| Gate | Resultado | Evidencia |
|---|---|---|
| `npm run sdd:verify` | ⚠️ **NO EJECUTADO** (script ausente) | `npm run sdd:verify` → `Missing script: "sdd:verify"` · exit **1**. No hay `sdd.receipt.json`. Existe `.cursor/scripts/sdd/sdd-gate.mjs` pero no hay script npm que lo invoque. **Deuda:** cablear `sdd:verify` + recibo cuando el proyecto lo adopte. |
| Token-lint (lenguaje visual) | ⚠️ **NO CONFIGURADO** | Sin `stylelint`/token-lint en `package.json`. Recomendación única: configurar token-lint (`frontend-reference/references/design-lint.md`) para que “cero literales” no dependa solo de inspección. |
| `npm run build` | ✅ | Comando: `npm run build` · exit **0**. Next.js 16.4.6; TypeScript OK; 45 páginas. Rutas relevantes: `○ /catalogo`, `/categoria/[slug]` (8 paths estáticos incl. gift-cards/streaming +6), `/categorias/[slug]` (legacy), `/soporte`, `/carrito`, `/cuenta`, `/login`, `/register`, `/`. |
| Smoke nivel 2 | ✅ | Comando: `node src/features/category-listing/lib/filter-sort-products.smoke.mjs` · exit **0**. Salida: `OK filter-sort-products smoke (26 products)`. |

---

## 2. Criterios de aceptación (Must)

### Fase 1 — Catálogo

| # | Criterio | ✅/❌ | Evidencia |
|---|---|---|---|
| 1 | Pages `/catalogo` + `/categoria/[slug]` mismo client; `initialCategoryId` null \| slug | ✅ | `catalogo/page.tsx`: `CategoryListingClient` + `initialCategoryId={null}`. `categoria/[slug]/page.tsx`: mismo client + `initialCategoryId={slug}`. |
| 2 | `generateStaticParams` = 8 categorías; slug desconocido → `notFound()` | ✅ | `generateStaticParams` mapea `shopHomeMocks.categories`; `!category` → `notFound()`. Build lista 8 paths bajo `/categoria/*`. Fixture: 8 `HeaderCategory.id`. |
| 3 | Redirect `/categorias/{slug}` → `/categoria/{slug}` | ✅ | `categorias/[slug]/page.tsx`: `redirect(\`/categoria/${slug}\`)`. |
| 4 | `HeaderCategory.href` = `/categoria/{id}` (cero `/categorias/`) | ✅ | 8 hrefs `/categoria/...`; `categoriasLegacy: 0` en fixture (`node` assert sobre `data/shop-home.ts`). |
| 5 | CTA “Ver todas las ofertas” → `/catalogo` | ✅ | `products-section.tsx`: `href="/catalogo"`. |
| 6 | Breadcrumb Inicio / Catálogo \| Inicio / {label}; Inicio → `/` | ✅ | `category-listing-client.tsx`: nav `category-breadcrumb`; Inicio `Link href="/"`; current = `title` (Catálogo o label locked). |
| 7 | Cabecera título + `"{n} productos"` filtrados | ✅ | `resultCountLabel` usa `filteredProducts.length` (no solo visibles); `data-testid="category-results-count"`. |
| 8 | Desktop sticky ~25/75; grid 2 → 3–4 cols | ✅ | Sidebar `lg:w-1/4` + sticky en filtros; grid `lg:w-3/4`; `CategoryProductGrid`: `grid-cols-2 lg:grid-cols-3 xl:grid-cols-4`. |
| 9 | Checklist categoría solo en `/catalogo`; locked en slug | ✅ | `showCategoryChecklist = initialCategoryId === null`; panel recibe esa prop. |
| 10 | Precio/platform + empty copy + Limpiar filtros | ✅ | Lib filtra `amountCents` inclusivo + platforms. Empty copy exacto `"No encontramos productos con esos filtros"` + CTA Limpiar. Smoke (a)(b)(d) verde. |
| 11 | Sort relevancia \| precio-asc/desc \| mas-vendidos | ✅ | Smoke (c) cubre las 4 keys + semántica badges. |
| 12 | Bottom sheet mobile + Cargar más pageSize 12 | ✅ | `FiltersBottomSheet`: `role="dialog"`, Escape, focus trap Tab, overlay. `PAGE_SIZE = 12`; botón `category-load-more`. |
| 13 | `Product.platform` + 24–30 productos | ✅ | Tipo `ProductPlatform` en `shop-home.types.ts`. Conteo: **26** productos, 26 `platform`, union válido (`digital|pc|console|streaming|mobile`). |
| 14 | Feature bajo `category-listing/` (sin duplicar) | ✅ | Solo `src/features/category-listing/{components,lib}`; sin carpeta listing hermana. |
| 15 | Tests nivel 2 ejecutables corridos | ✅ | Smoke corrido en verify (exit 0). Casos: precio, platform, 4 sorts, empty (+ musica vacía). Vitest formal = deuda OK (spec). |
| 16 | `npm run build` exit 0 tras Fase 1 | ✅ | Build exit 0 (cubre también Fase 2). |

### Fase 2 — Energía

| # | Criterio | ✅/❌ | Evidencia |
|---|---|---|---|
| 17 | Soporte atmósfera brand/action + elevate | ✅ | `soporte/page.tsx`: `radial-gradient` + `color-mix(... var(--color-brand) ... var(--color-action) ...)`. Cards `shadow-elevate-md` / `elevate-interactive`. Cero `#hex` en support/soporte. |
| 18 | Auth mobile ancla visual; forms `preventDefault` intacto | ✅ | `auth-layout.tsx`: franja `lg:hidden` con atmósfera tokens. `login-form` / `register-form`: `event.preventDefault()` presente. |
| 19 | PDP elevate/atmósfera sin cambiar precio/variantes | ✅ | `product-detail-client.tsx`: atmósfera tokens; `purchase-box` `shadow-elevate-md`. Libs de precio/variantes siguen en `lib/*` (sin rewrite de contrato en este verify). |
| 20 | Carrito cohesión elevate/atmósfera | ✅ | `cart-view-client` + `empty-cart` + `order-summary`: atmósfera + `shadow-elevate-*`. |
| 21 | Cuenta Resumen + shell; sin rutas `/cuenta/*` nuevas | ✅ | Atmósfera en `account-summary` + `account-layout`. Rutas app: solo `cuenta/layout.tsx` + `cuenta/page.tsx`. |
| 22 | Orden Fase 2 Soporte → Auth → PDP → Carrito → Cuenta | ✅ | Documentado en Engram #1700 (`catalog-energy-pass-fase2`). `tasks.md` de este ciclo cubre solo Fase 1 (Parte A = ciclo posterior); orden apply alineado a spec. |
| 23 | Gate lenguaje visual (tokens, sin hex nuevos) | ✅ | Inspección: **cero** `#hex` en support, auth-pages, product-detail, cart-view, account, soporte page. Atmósfera = `var(--color-brand\|action\|bg)` + elevate. Token-lint ausente → inspección manual (deuda tooling arriba). |
| 24 | `npm run build` exit 0 tras Fase 2 | ✅ | Mismo build exit 0. |

### Regresión / colateral

| # | Criterio | ✅/❌ | Evidencia |
|---|---|---|---|
| 25 | Home buildea; HeroCarousel no rediseñado *por esta feature* | ✅* | Build incluye `○ /`. *Hallazgo worktree:* hay diff local en `hero-carousel.tsx` (atmósfera/elevate) — **FUERA DE SCOPE** de esta feature (Won't / explore). No atribuir al Must; **excluir del commit/archive** de `catalog-energy-pass` salvo decisión explícita del dev. |
| 26 | `ProductCard.canNavigate` intacto | ✅ | `canNavigate = !isSoldOut && getProductById(product.id)` sin inventar links para densificados. |

---

## 3. Flujos conectados (explore → disposición)

| Flujo | Disposición | Verificación |
|---|---|---|
| Listing + filtros/sort/empty/grid | EN SCOPE | Smoke + build + inspección UI ✅ |
| `filterAndSortProducts` | EN SCOPE | Smoke nivel 2 exit 0 ✅ |
| Resolve categoría / todos catálogo | EN SCOPE | Pages + helpers; build paths ✅ |
| Rutas + redirect | EN SCOPE | Código + build ✅ |
| Nav hrefs / CTA / footer Catálogo | EN SCOPE | Fixture asserts ✅ |
| `Product` + densificado + platform | EN SCOPE | 26 + tipo ✅ |
| ProductCard / ProductsSection | EN SCOPE (type/CTA) | CTA `/catalogo`; canNavigate ✅ |
| PDP / Cart / Auth / Account / Support | EN SCOPE Fase 2 visual | Gate visual ✅; sin suite UI (deuda aceptada) |
| Home HeroCarousel | FUERA DE SCOPE | Build OK; **diff local ajeno** — no incluir en archive de esta feature ⚠️ |
| Admin | FUERA DE SCOPE | **diff local** en `admin/page.tsx` (elevate) — no incluir ⚠️ |
| API/pagos/webhooks / subpáginas cuenta | FUERA DE SCOPE | Sin Route Handlers catálogo; sin pages `/cuenta/*` nuevas ✅ |

---

## 4. Testing (escala constitución)

| Punto | Resultado | Evidencia |
|---|---|---|
| Suite / smoke corrido | ✅ | Smoke exit 0 (arriba). |
| Asserts no debilitados | ✅ | Smoke es artefacto nuevo post-rewrite; sin suite previa que relajar. |
| Nivel por flujo | ✅ | Lib filtros = nivel 2 (precio/platform/sorts/empty). Rutas/chrome/visual = nivel 1 (build + asserts). |
| Camino crítico / segundo eje | N/A | Spec: ninguno; señales ausentes declaradas. |
| Mutation / Vitest formal | ⚠️ Deuda OK | Spec Could; cierre mínimo = smoke Node. |
| Runtime BD (`test:pg`) | N/A | Sin endpoints/queries reales (Won't API/DAL). |

---

## 5. Seguridad / Frontend (piso)

| Chequeo | Resultado |
|---|---|
| Nueva frontera de confianza / API | N/A — mocks client-side |
| IDOR / injection / secretos | N/A señales runtime |
| Auth UI sin sesión/secretos en logs | ✅ `preventDefault` mock; sin cableado sesión |
| Bottom sheet a11y | ✅ dialog, Escape, focus trap, label “Cerrar filtros”, targets `min-h-11` |
| XSS `dangerouslySetInnerHTML` en superficies tocadas | ✅ no observado en listing/energía |
| Separación presentación/fetch | ✅ sin cliente HTTP en componentes listing/energía |
| Lenguaje visual conformidad | ✅ tokens; sin hex en 5 superficies (inspección) |

---

## 6. Deuda explícita (no bloquea archive)

1. **`npm run sdd:verify` / recibo** ausente — documentado; verify usó build + smoke + inspección.
2. **Vitest + `npm test`** formal (Could).
3. **Sync filtros ↔ querystring** (Won't / deuda OK).
4. **`soldCount` real** — sort por badge (Won't).
5. **PDP para densificados** — cards sin `canNavigate` (aceptado).
6. **Token-lint** no configurado — recomendado una vez.
7. **Test paridad redirect automatizado** — deuda OK (spec).
8. **Worktree sucio fuera de scope:** `hero-carousel.tsx`, `admin/page.tsx` — separar del commit de esta feature.

---

## 7. Qué falta si fuera FAIL

Nada bloqueante para Must 1–24 + 26. Condición de higiene para archive/commit:

- No empaquetar diffs de Home HeroCarousel ni Admin como parte de `catalog-energy-pass` sin aprobación explícita (Won't / FUERA DE SCOPE).

---

📚 Referencias cargadas: [constitution-fases.mdc e3160314, constitution-codigo.mdc 2c261a0a, spec.md, explore.md, tasks.md, codegraph_explore (rutas/listing/sheet/auth/account), Engram #1700, frontend design-lint (ausencia token-lint)]
