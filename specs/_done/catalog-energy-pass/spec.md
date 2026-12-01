# Spec — catalog-energy-pass

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- `filterAndSortProducts` (+ filtros/sort/empty/paginación client): tocado, rewrite nivel 2 → **se cubre con tests de caracterización/unidad ejecutables** (precio, plataforma, sort, empty); harness Vitest formal = **deuda** si no se instala en este ciclo (smoke Node estructurado aceptado como cierre mínimo)
- Rutas `/catalogo` + `/categoria/[slug]` + redirect `/categorias/*`: tocado, sin suite → **happy path build + asserts estructurales**; test de paridad redirect automatizado = deuda OK
- Nav `HeaderCategory.href` / CategoriesPanel|MobileList: tocado vía fixtures, sin Vitest → **assert hrefs en fixture + build**
- `Product` + densificado 24–30 + `platform`: tocado, sin suite → **typecheck/build + conteo fixture**
- Parte A (PDP, carrito, auth, cuenta, soporte): tocado solo visual, sin suite UI → **gate lenguaje visual de verify** (deuda UI automatizada aceptada; prototipo, no camino crítico runtime)

## Paths en scope

- `src/app/(shop)/catalogo/**`
- `src/app/(shop)/categoria/**`
- `src/app/(shop)/categorias/**`
- `src/features/category-listing/**`
- `data/shop-home.ts`
- `data/shop-home.types.ts`
- `src/features/shop-home/components/products-section.tsx`
- `src/features/product-detail/**`
- `src/features/cart-view/**`
- `src/features/auth-pages/**`
- `src/features/account/**`
- `src/features/support/**`
- `next.config.ts` (solo si el redirect legacy vive ahí)

## Problema

1. **Catálogo incompleto (Parte B):** el listing vive solo en `/categorias/[slug]` (`CategoryListingClient` + filtros query/stock/sort precio|nombre). Faltan `/catalogo` (todas las ofertas), `/categoria/[slug]` (singular), redirect legacy, breadcrumb, contador en cabecera, filtros del brief (categoría / precio / platform / sort Relevancia|Precio asc|desc|Más vendidos), sticky ~25/75, bottom sheet mobile, “Cargar más” pageSize 12, empty con “Limpiar filtros”, y tipo `Product.platform`. Fixtures: 12 productos; target 24–30 en `data/shop-home.ts` (única fuente).
2. **Energía/mobile (Parte A):** Home ya tiene atmósfera Hero-like; las superficies Soporte, Auth, PDP, Carrito y Cuenta (Resumen+shell) siguen planas o con huecos mobile (diagnósticos del plan). No toca Home atmósfera ni subpáginas `/cuenta/*` nuevas.

Dirección fijada: evolucionar `src/features/category-listing/` (no duplicar); Fase 1 = Catálogo; Fase 2 = Energía página a página.

## Scope (MoSCoW)

### Must — Fase 1 (Catálogo) — implementar primero

1. **Rutas:** `/catalogo` y `/categoria/[slug]` comparten el mismo componente client; `initialCategoryId: null | slug`.
2. **Feature:** evolucionar `src/features/category-listing/` (no crear un segundo listing paralelo).
3. **Redirect:** `/categorias/[slug]` → `/categoria/[slug]` (legacy).
4. **Nav / CTA:** actualizar `HeaderCategory.href` en fixtures a `/categoria/{id}`; CTA Home “Ver todas las ofertas” → `/catalogo`.
5. **Breadcrumb:** `/catalogo` → `Inicio / Catálogo`; `/categoria/[slug]` → `Inicio / {Categoría}`.
6. **Cabecera listing:** título + `"{n} productos"` (n = resultados tras filtros, no solo pageSize visible).
7. **Desktop:** filtros sticky ~25% + grid `ProductCard` ~75% (2 cols mobile, 3–4 desktop).
8. **Filtros:**
   - Checklist **categoría** solo en `/catalogo` (en `/categoria/[slug]` la categoría del slug queda fijada; sin checklist de categoría o equivalente locked).
   - Precio min/max sobre `price.amountCents` (enteros; nunca float).
   - Checklist **platform:** `digital | mobile | pc | console | streaming`.
   - Sort: `relevancia | precio-asc | precio-desc | mas-vendidos`.
9. **Semántica sort (cerrada):**
   - **Relevancia:** orden estable del fixture de entrada (sin reordenar salvo empates documentados).
   - **Precio asc/desc:** por `amountCents`; tie-break `name`.
   - **Más vendidos:** productos con `badge` en `{ "mas-vendido", "top-ventas" }` primero; resto después; tie-break estable por `name`. **Sin** campo `soldCount` (métrica real = deuda).
10. **Mobile:** botón “Filtros” → bottom sheet (a11y: focus trap / Escape / cerrar); “Cargar más” con `pageSize = 12`.
11. **Empty por filtros:** copy exacto `"No encontramos productos con esos filtros"` + CTA **Limpiar filtros** (restaura defaults). Empty por categoría sin productos (p. ej. musica/entretenimiento si siguen vacías) permanece distinguible (no exige el copy de filtros).
12. **Tipo:** extender `Product` con `platform: "digital" | "mobile" | "pc" | "console" | "streaming"` (obligatorio en tipo; todos los fixtures actualizados).
13. **Fixtures:** densificar `data/shop-home.ts` a **24–30** productos; única fuente Home + listing + chrome consumers.
14. **Filtros legacy fuera del panel:** buscador por nombre y filtro stock (`todos|en-stock|agotado`) **salen** del UI de filtros (reemplazados por el brief). No se reintroducen en Must.
15. **Tests nivel 2** sobre `filterAndSortProducts` (o lib equivalente post-rewrite): precio, plataforma, sort (incl. más vendidos por badge), empty — ejecutables en verify.

### Must — Fase 2 (Energía / mobile) — después del Catálogo, página a página

Orden fijo:

1. **Soporte** (`/soporte`) — hero tipográfico vacío → atmósfera tokens brand/action (referencia `HeroCarousel`), elevate, ritmo mobile.
2. **Auth** login/register — marketing hidden en mobile deja form sin ancla → ancla visual/atmósfera mobile sin cambiar contrato de forms (`preventDefault`).
3. **Producto PDP** — post-hero purchase plano → atmósfera/elevate/ritmo mobile; **sin** cambiar contratos de variantes/precio.
4. **Carrito** — cabecera + empty + summary sueltos → cohesión visual elevate/atmósfera/mobile.
5. **Cuenta** Resumen + `AccountLayout` — welcome + activity empty hueco → atmósfera/elevate; **solo** Resumen+shell (no inventar subpáginas).

Tokens/patrones: `brand`/`action` como HeroCarousel, `elevate` / elevation tokens existentes, ritmo mobile; conformidad elevada (cero hex nuevos; tokens del sistema).

### Should

- Footer link “Catálogo” (`shopHomeMocks.footerGroups`) → `/catalogo`.
- `data-testid` en filtros, empty, cargar más, breadcrumb (smoke/assert).
- Bottom sheet reutilizable mínimo (si no existe) alineado a patrón dialog/drawer del repo.
- Touch targets ≥ 24px en controles de filtros y sheet.

### Could

- Instalar Vitest + script `npm test` formal (cierra deuda de harness).
- Sync de filtros a querystring (nice-to-have; hoy = deuda OK).
- Extender `data/product-detail` para que más ids densificados tengan PDP clickeable.

### Won't

- API / DAL / Route Handlers de catálogo / fetch real.
- Auth runtime (sesión, cookies, roles).
- Pagos / checkout / webhooks / precios servidor.
- Home atmósfera (ya hecha) — salvo colateral de fixtures densificados en `ProductsSection`.
- Subpáginas `/cuenta/*` nuevas; admin.
- Sync URL ↔ filtros (declarado deuda).
- Métrica real de ventas / campo `soldCount`.
- Rediseño de `ProductCard` para mostrar `platform` (campo puede ser solo filtro).
- Dependencias UI nuevas no pedidas (salvo lo mínimo para sheet si el patrón del repo lo exige y se declara en design).

## Disposición de flujos conectados

| Flujo (explore) | Disposición | Evidencia / plan |
|---|---|---|
| `CategoryListingClient` + filtros/sort/empty/grid | **EN SCOPE** | Rewrite filtros/UI Fase 1; AC Fase 1; test nivel 2 en lib + build |
| `filterAndSortProducts` (+ `ProductListFilters`/`SortKey`) | **EN SCOPE** | Firma/semántica nuevas; **tests nivel 2** (caracterización antes/durante rewrite) |
| `getCategoryBySlug` / `getProductsForCategory` | **EN SCOPE** | `/categoria/[slug]` reusa; `/catalogo` = todos los products de la fuente; puente label intacto |
| Rutas `/catalogo` + `/categoria/[slug]` + redirect `/categorias/*` | **EN SCOPE** | Pages nuevas + redirect; AC rutas; build + static params |
| Nav `HeaderCategory.href` / CategoriesPanel\|MobileList | **EN SCOPE** | Solo fixtures `href` → `/categoria/{id}`; paneles no hardcodean path |
| `Product` + `shopHomeMocks.products` + `platform` | **EN SCOPE** | Tipo + 24–30 filas; typecheck |
| `ProductCard` / `CategoryProductGrid` / Home `ProductsSection` | **EN SCOPE** (type/fixtures + CTA) | CTA ofertas → `/catalogo`; card reuso sin rediseño; densificado puede dejar cards sin PDP (`canNavigate` actual) — **aceptado** |
| PDP `product-detail` | **EN SCOPE** (Fase 2 visual) | Sin tocar contratos variantes/precio |
| Cart `cart-view` | **EN SCOPE** (Fase 2 visual) | Solo presentación |
| Auth login/register | **EN SCOPE** (Fase 2 visual) | Sin sesión; `preventDefault` intacto |
| Account Resumen + `AccountLayout` | **EN SCOPE** (Fase 2 visual) | Solo Resumen+shell |
| Support `/soporte` | **EN SCOPE** (Fase 2 visual) | Atmósfera hero |
| Home `HeroCarousel` / shop-home page | **FUERA DE SCOPE / no afectado** (visual) | No se edita atmósfera Home; colateral = más productos en grid vía misma fuente — shape `Product` extendida, no lógica Hero |
| Admin | **FUERA DE SCOPE / no afectado** | Cero edits `(admin)/` |
| Subpáginas `/cuenta/*` inexistentes | **FUERA DE SCOPE / no afectado** | No se inventan |
| API/pagos/webhooks | **FUERA DE SCOPE / no afectado** | Sin cableado |

## Testing — escala y segundo eje

### Clasificación

| Flujo | Nivel | Exigencia |
|---|---|---|
| Rutas + redirect + chrome + grid | **1** | Happy path: build + static params + redirect presente |
| Resolve categoría / todos en catálogo | **1** | Happy path estructural |
| `filterAndSortProducts` (precio, platform, sort, empty) + paginación client “cargar más” | **2** | Happy + bordes + empty; tests ejecutables |
| Nav hrefs / CTA / densificado fixtures | **1** | Asserts fixture + typecheck |
| Parte A atmósfera 5 superficies | **1** (visual) | Gate lenguaje visual verify; sin suite UI |

**Camino crítico (nivel 3):** ninguno (prototipo; sin dinero/auth/webhooks runtime).

### Segundo eje (nivel 3)

No aplica camino crítico. Señales ausentes (declaradas):

- sin concurrencia
- no cruza contrato HTTP externo (sí hay **contrato de URL interno** tienda: `/categorias`→`/categoria` — cubierto por AC redirect + hrefs; test de paridad automatizado = deuda OK)
- no depende del tiempo de negocio
- no muta invariante de dinero/estado en runtime (solo ordena `amountCents` en memoria para display)

### Propiedades del cambio → criterios derivados

- **Recurrente:** no — N/A.
- **Consumidor externo:** no — N/A OpenAPI. Contrato URL interno → AC redirect + hrefs.
- **Volumen que crece:** fixture target **24–30**. Tests de comportamiento de `filterAndSortProducts` corren sobre fixture densificado (o slice representativo ≥24 del mismo shape), no sobre 3 filas artificiales sueltas sin platform.

### Harness

Hoy **no** hay `vitest` / script `test` en `package.json`.

```
🛑 El pedido tal cual deja deuda:
- Falta / se saltea: suite Vitest formal en el package | Costo después: nivel 2 sin runner CI estándar; verify depende de smoke ad-hoc | Para cerrarlo bien: instalar Vitest + `npm test` (Could) o aceptar smoke Node estructurado ejecutable en este ciclo
- Falta / se saltea: sync filtros ↔ querystring | Costo después: URLs no shareables / back-button no restaura filtros | Para cerrarlo: Could en ciclo futuro (Won't ahora — deuda OK)
- Falta / se saltea: métrica real “más vendidos” | Costo después: sort por badge no refleja ventas | Para cerrarlo: campo `soldCount` + fuente API (Won't — usar badges; deuda OK)
- Densificado sin PDP: cards nuevas pueden no linkear | Costo: UX “muerta” en grid | Para cerrarlo: Could extender `product-detail` mocks (aceptado como comportamiento actual)
¿Lo cerramos bien, o lo dejo como deuda explícita?
```

**Decisión pedida en este brief (deuda explícita aceptable):** Vitest formal si falta infra; sync URL; métrica real → badges. **Cierre mínimo innegociable del Must nivel 2:** asserts ejecutables (smoke Node o Vitest) sobre `filterAndSortProducts` cubriendo precio / platform / sort / empty — sin eso Fase 1 no está hecha.

## Criterios de aceptación (verificables)

### Must Fase 1 — Catálogo

1. Existen `src/app/(shop)/catalogo/page.tsx` y `src/app/(shop)/categoria/[slug]/page.tsx`; ambas montan el **mismo** client de listing con `initialCategoryId === null` en catálogo y `=== slug` en categoría.
2. `generateStaticParams` (o equivalente) en `/categoria/[slug]` cubre los 8 `HeaderCategory.id` del fixture; slug desconocido → `notFound()`.
3. Request a `/categorias/{slug}` responde redirect a `/categoria/{slug}` (App Router `redirect` o `next.config` redirects — verificable en código/config).
4. En `data/shop-home.ts`, cada `HeaderCategory.href` es `/categoria/{id}` (cero `/categorias/`).
5. El CTA “Ver todas las ofertas” en `products-section.tsx` apunta a `/catalogo` (no `#`).
6. Breadcrumb visible: catálogo = Inicio / Catálogo; categoría = Inicio / {label}; Inicio navega a `/`.
7. Cabecera muestra título (“Catálogo” o label de categoría) y texto que incluye el número de productos **filtrados** (formato `"{n} productos"` o equivalente con el entero correcto).
8. Desktop `lg+`: sidebar filtros sticky con ancho relativo ~25% y grid ~75% (clases/estructura verificables); grid 2 cols en mobile y 3–4 en desktop.
9. En `/catalogo` el panel incluye checklist de categorías; en `/categoria/[slug]` **no** se ofrece cambiar de categoría vía ese checklist (categoría locked al slug).
10. Filtros precio min/max filtran por `amountCents` inclusivo; platform checklist filtra por `Product.platform`; combinación sin matches → empty con copy `"No encontramos productos con esos filtros"` + control Limpiar filtros que restaura defaults y vuelve a mostrar resultados.
11. Sort opciones: Relevancia | Precio asc | Precio desc | Más vendidos; semántica según Scope Must 9; verificable en tests de la lib.
12. Mobile: control que abre filtros en bottom sheet; sheet operable teclado/Escape; “Cargar más” incrementa visibles de a 12 hasta agotar filtrados.
13. `Product` en `shop-home.types.ts` incluye `platform` con el union pedido; `shopHomeMocks.products.length` ∈ [24, 30]; cada producto tiene `platform` válido.
14. Feature listing sigue bajo `src/features/category-listing/` (no carpeta hermana duplicada de listing).
15. **Tests nivel 2 ejecutables** sobre la lib de filter/sort: al menos un caso por (a) rango precio, (b) platform, (c) cada sort key del brief, (d) empty; corridos en apply/verify (Vitest si existe; si no, smoke Node documentado en verify). Rojo o sin correr = ❌.
16. `npm run build` exit 0 tras Fase 1.

### Must Fase 2 — Energía

17. **Soporte:** hero/superficie principal usa atmósfera con tokens brand/action (gradiente o equivalente alineado a HeroCarousel) + elevate; ritmo mobile sin hueco tipográfico vacío dominante.
18. **Auth login/register:** con `MarketingPanel` oculto en mobile, el form tiene ancla visual (atmósfera/brand) — no queda formulario huérfano sobre fondo plano; sin cambiar handlers de submit mock.
19. **PDP:** bloque post-hero / purchase no queda plano respecto al resto; elevate + ritmo mobile aplicados sin cambiar lógica de precio/variantes.
20. **Carrito:** cabecera, empty y summary visualmente cohesionados (elevate/atmósfera); empty no “suelto”.
21. **Cuenta:** welcome + activity empty del Resumen (+ shell `AccountLayout`) con tratamiento atmósfera/elevate; **sin** crear rutas `/cuenta/*` nuevas.
22. Orden de implementación Fase 2 respetado en tasks/apply (Soporte → Auth → PDP → Carrito → Cuenta).
23. Gate lenguaje visual verify (tokens existentes, sin literales de color nuevos injustificados) PASS en las 5 superficies.
24. `npm run build` exit 0 tras Fase 2.

### Regresión / colateral

25. Home sigue buildeando con el densificado; `HeroCarousel` no se rediseña en este ciclo.
26. ProductCard mantiene regla `canNavigate` existente (densificados sin PDP no inventan links).

## Seguridad / Frontend (piso)

- Sin frontera de confianza nueva (mocks client-side).
- Bottom sheet / dialogs: foco, Escape, label accessible.
- Auth UI: no introducir logging de secretos ni cablear sesión.
- Conformidad visual elevada: tokens del proyecto; referencia atmósfera = HeroCarousel.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314


---

📚 Referencias cargadas: [constitution-codigo.mdc, constitution-fases.mdc, explore.md catalog-energy-pass, sdd.readproof.json, category-listing archived spec (formato), filter-sort-products.ts, shop-home.types.ts, products-section.tsx]

Aprobado por dev: 2026-12-01 sha256:9c62f52f7a3e
