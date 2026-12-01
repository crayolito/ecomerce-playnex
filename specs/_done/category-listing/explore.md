# Explore — category-listing

> Vista de venta por categoría (productos + filtros + buscador), mock UI estática. Ruta `/categorias/[slug]`. Reutilizar `StoreHeader` / `StoreFooter` / `ProductCard` y tokens existentes. Nav Categorías ya apunta a `/categorias/{id}` (ruta aún no existe). Sin API/auth/pagos reales. Cero deps nuevas.

## Memoria previa consultada

- #1674 [decision] Categorías nav escalable + listing pendiente → panel header ya es lista scrolleable + search + 8 cats con `href` `/categorias/[slug]`; **listing aún no existe**. Implica: este ciclo cierra la ruta destino; no reabrir el panel salvo bug.
- #1666 [discovery] ProductCard link solo con mock PDP → `canNavigate = !soldOut && getProductById(id)`; solo ids presentes en `data/product-detail` navegan. Implica: el grid de categoría reusa `ProductCard` con la misma regla (varios cards Home sin PDP seguirán sin Link).
- #1660 [architecture] Explore product-detail BAJO → patrón feature + `/data` tipado + Header/Footer sin editar; ruta mediana; stock Home ≠ stock variantes PDP. Implica: **mismo patrón** para category-listing; no unificar vocabulario de stock “de paso”.
- #1667 / #1668 [session_summary] product-detail archivado → chrome por page, `cacheComponents` + Suspense en rutas dinámicas, opt-out Vitest. Implica: page `[slug]` seguirá el template de `productos/[id]`.
- sin resultados específicos para query literal `"category-listing categorías category products shop-home"` (search vacío); el contexto reciente (#1674) cubre el tema vía `topic_key: category-listing`.
- Repo gana: memoria y disco coinciden — 8 categorías en `shopHomeMocks.categories` con hrefs listos; **no** existe `app/(shop)/categorias/`.

---

## Qué existe hoy (evidencia)

| Pieza | Estado |
|---|---|
| Stack | Next `16.4.6` (Active LTS), React 19.3, Tailwind 4.3.3, TypeScript ^5 |
| Runtime | Self-hosted asumido (`project.mdc`). `next.config.ts`: `cacheComponents` + `partialPrefetching`; **sin** `output: 'standalone'` |
| Shop `/` | `ShopHomePage` — Header + Hero + ProductsSection + WhyUs + Payments + Footer |
| Shop layout | Solo `bg-bg text-text` flex; **no** monta Header/Footer (viven en cada page) |
| Ruta `/categorias/[slug]` | **No existe** (bajo `(shop)` solo `/`, `productos/[id]`, `pedido/[id]`) |
| `StoreHeader` | `'use client'`; props `{ categories, currencyLabel, cartCount }`; monta `CategoriesPanel` + `CategoriesMobileList` |
| `CategoriesPanel` / `CategoriesMobileList` | Search local + lista scrolleable; links `<a href={category.href}>` (8 cats) |
| `StoreFooter` | Server-safe; props `{ description, groups, copyright }` |
| `ProductCard` | Reusa `formatPrice` + `CategoryIcon`; Link a `/productos/{id}` solo si hay mock PDP y no agotado |
| `ProductsSection` | Grid 1/2/4 cols de `ProductCard`; título/subtitle fijos; link “Ver todas” → `#` |
| Mocks Home | `data/shop-home.ts` + `shop-home.types.ts` |
| Mocks PDP | `data/product-detail.ts` + `product-detail.types.ts` (shape distinto; `getProductById`) |
| Feature `category-listing` | **No existe** bajo `src/features/` |
| Tests | Cero (`*.test|spec` = 0; sin script `test`; sin Vitest/Playwright) |
| Deps UI | Sin lucide / headless-ui — alinea con “cero deps nuevas” |

### Categorías nav (8) ↔ productos Home (6)

| `HeaderCategory.id` (slug / href) | `label` | Productos Home (`Product.category === label`) |
|---|---|---|
| `gift-cards` → `/categorias/gift-cards` | Gift Cards | `prod-gift` (en-stock) |
| `streaming` | Streaming | `prod-stream` |
| `recargas` | Recargas | `prod-mobile` |
| `gaming` | Gaming | `prod-game` |
| `billeteras` | Billeteras | `prod-wallet` |
| `software` | Software | `prod-vpn` (**agotado**) |
| `musica` | Música | **ninguno** |
| `entretenimiento` | Entretenimiento | **ninguno** |

### Cómo mapear slug → productos (hallazgo, no propuesta)

- **Slug de URL** = `HeaderCategory.id` (ya cableado en `href`).
- **`Product.category`** (shop-home) = string **label** legible (`"Gift Cards"`), **no** el id/slug.
- **No hay** `categoryId` / FK en `Product` de shop-home.
- Puente observable en fixtures: `slug → categories.find(c => c.id === slug) → filter products where product.category === category.label` (o match por `categoryIcon` ↔ `icon`, menos estable para labels distintos).
- `product-detail` usa el mismo string de categoría (`"Gift Cards"`, `"Streaming"`) pero **otro tipo `Product`** (variantes, `precioCentavos`, etc.): **no** es drop-in para `ProductCard` (que tipa `data/shop-home.types.Product`).
- PDP hoy concentra varios mocks en Gift Cards + Streaming; Home listing solo 1 card por las 6 primeras cats.

### Patrones detectados (a seguir)

1. **Feature-based Next**: routing en `src/app/(shop)/…`; UI en `src/features/<feature>/components/` (kebab-case → PascalCase) + `lib/` local.
2. **Mocks tipados en `/data`**: una fuente por superficie; shop-home ya es fuente de categorías + productos de listado; product-detail es fuente de PDP.
3. **Page Server Component** monta chrome + body; `'use client'` solo en hojas interactivas (filtros/buscador/orden = isla cliente; Header ya es client).
4. **Ruta dinámica con `cacheComponents`**: patrón `productos/[id]` — `params: Promise<…>`, `generateStaticParams`, `notFound()`, `Suspense` + body async.
5. **Tokens conformidad**: `bg-bg`, `bg-surface`, `text-text`, `text-muted`, `bg-action`, focus `outline-action`, hover `brightness-125` / active `brightness-90`.
6. **Chrome por page**, no en layout: importar `StoreHeader`/`StoreFooter` con props de `shopHomeMocks` **sin editar** esos componentes.
7. **Filtro local ya existe** en `CategoriesPanel` (`useMemo` + `includes` case-insensitive) — precedente de UX search en el mismo dominio visual.

### Tensiones a declarar (no resolver acá)

- **Ruta destino rota hoy**: 8 links del nav → 404 hasta que exista `/categorias/[slug]`.
- **Desalineación id vs label**: filtrar por `Product.category === slug` **falla**; hay que cruzar por `HeaderCategory`.
- **Cats vacías**: `musica` / `entretenimiento` sin productos Home → empty state obligatorio en UI.
- **Densidad del grid**: 1 producto/cat en Home hace pobre la “vista venta”; ampliar fixtures en `/data` (misma fuente) vs listar solo lo existente — decisión de **spec**, no de explore.
- **Shape PDP ≠ shape card**: no mapear `productDetailMocks.products` directo a `ProductCard` sin adaptador/fixtures Home-shaped.
- **Filtros + orden = lógica de UI**: buscador nombre + stock (`todos`\|`en-stock`\|`agotado`) + orden (`precio`\|`nombre`) → **flujo con lógica** (nivel 2 Testing) salvo opt-out prototipo declarado en spec (mismo precedente shop-home/product-detail).
- **`StockStatus` Home** ya es `"en-stock" | "agotado"` — alinea con el filtro pedido; **no** confundir con variantes PDP `available | out_of_stock`.
- **ProductCard sin tocar**: pedido dice reusar; no exige editarlo. Listing nuevo es caller adicional.
- **Colección de productos**: en prototipo el set es mock cerrado; si spec trata el catálogo como unbounded real, `frontend-reference` → state-data pediría paginación — hoy no hay backend.
- **Header/Footer intocables** (patrón de features previas + pedido): solo import.

---

## Blast radius (codegraph)

Consultas: `codegraph_explore` (StoreHeader, ProductCard, HeaderCategory, shopHomeMocks, categories-panel, productos/[id]); CLI `codegraph impact` / `callers`.

| Símbolo | Callers / impacto (codegraph) | Tests |
|---|---|---|
| `StoreHeader` | Callers: `page.tsx` (Home), `productos/[id]`, `pedido/[id]`. Impact: 7 símbolos. Pedido: **reusar sin editar** → blast = import en page nueva. | sin tests |
| `StoreFooter` | Mismos 3 pages shop. Reuso sin editar. | sin tests |
| `CategoriesPanel` / `CategoriesMobileList` | Caller: `StoreHeader`. Links ya apuntan a `/categorias/{id}`. **No requieren cambio** si la ruta nace con esos slugs. | sin tests |
| `HeaderCategory` | Impact: types + StoreHeader + categories-panel + `shopHomeMocks` (12 símbolos). Tocar firma = ripple en header/mocks. | sin tests |
| `shopHomeMocks` | Callers: Home, pedido stub, product-detail page (chrome). Ampliar `products`/`categories` afecta las 3 pages vía mismos datos. | sin tests |
| `ProductCard` | Callers: `ProductsSection` → Home. Impact: 5 símbolos. Reuso desde category-listing **agrega caller**; firma intacta si solo se importa. | sin tests |
| `ProductsSection` | Solo Home. Listing **no** está obligado a reutilizarlo (layout sidebar ≠ section Home); patrón de grid+card sí. | sin tests |
| `getProductById` | Callers: ProductCard, related-products, productos/[id]. Listing no lo toca salvo vía ProductCard. | sin tests |
| `ShopHomePage` | Intacta salvo que se editen mocks compartidos o ProductCard. | sin tests |
| Ruta `/categorias/[slug]` + feature `category-listing/*` | **No existen** en el grafo. Blast futuro: page + feature + (opcional) fixtures en `/data`. | n/a |
| Admin `/admin` | Aislado — **no tocado**. | — |

**Resumen blast radius:** acotado a (1) **nueva** feature/ruta, (2) posible **extensión de fixtures** en `data/shop-home*` (o archivo `/data` hermano que reexporte categorías/productos), (3) imports de Header/Footer/`ProductCard` sin cambiar firmas. Fallo de UI listing no rompe admin ni APIs (no hay). Riesgo silencioso: empty states de cats sin productos; romper Home si se muta la shape de `Product`/`HeaderCategory` al enriquecer mocks.

---

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Sí — UI + mocks estáticos + ruta nueva; revert de archivos. Sin migraciones ni mutación de BD. |
| **Quién consume** | Nadie externo (sin API pública, partner ni app móvil). HTML para browser. → no dispara “Cruza un contrato”. |
| **Cuándo corre** | Bajo demanda (request de page + filtros cliente). No cron/cola/listener. |
| **Qué volumen** | Prod hoy: **0** filas de catálogo real. Fixture Home: **6** productos + **8** categorías. A 12 meses: volumen desconocido; este cambio no procesa filas de prod. |
| **Dinero / auth / datos sensibles** | **No en runtime**: sin auth, sin pasarela, sin precios servidor. UI muestra precio mock vía `ProductCard`/`formatPrice`. Área *catálogo* de `project.mdc` dispara planificación SDD, no eleva sola a ALTO sin wiring. |
| **Infra** | No: sin migraciones, esquema, Dockerfile, nixpacks, exporters ni timers. |

---

## Clasificación

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | **Mediano** | Feature nueva (layout sidebar/filtros + grid) + ruta dinámica `[slug]` + posibles fixtures + isla cliente de filtros. No trivial; no multi-capa backend. |
| **Riesgo** | **BAJO** | Reversible; blast acotado; sin API/auth/pagos; Header/Footer/ProductCard firmas intactas si se reusan; tokens ya fijados. Residual: lógica filtros/orden sin tests + cats vacías + densidad mock. |
| **Complejidad de dominio** | Baja–media en UI | Filtro/orden/search son lógica local de presentación; dominio catálogo real no se cablea. |
| **Tipo** | Feature UI nueva sobre shop existente | No refactor legacy. `refactor-legacy.md` no aplica. |
| **Framework** | Next.js 16 App Router (no Angular, no Nest) | `nextjs-reference` + `rol-por-archivo` / `deploy-runtime` / `versiones-seguridad`. Runtime: **self-hosted (Dokploy / `next start`)**. Next 16.4.6 = Active LTS → no eleva riesgo. |
| **Frontend** | Modo **CONFORMIDAD** (`design-language`) | Tokens + Sora ya en repo. Cargar `frontend-reference` (design-language, a11y, css-responsive, state-data para filtros locales) en apply/verify. |

---

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave compartida) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| Nav Categorías → `/categorias/{slug}` (`CategoriesPanel` / `CategoriesMobileList`) | **sí** — consume los mismos `href`/`id`; hoy 404; el cambio **habilita** el destino. Firma `HeaderCategory` intacta si no se edita. | no | sin tests / smoke navegación; prototipo: build + asserts |
| `StoreHeader` / `StoreFooter` (chrome shop) | **sí** (import/reuso en page nueva) — **no** cambia firma si solo se importa | no | sin tests / n/a si no se editan |
| `ProductCard` + nav a PDP (`getProductById`) | **sí** — nuevo caller del card; misma regla de Link condicional | no | sin tests / requerido naturalmente: happy path render; **opt-out prototipo** histórico |
| `ShopHomePage` `/` + `ProductsSection` | **no** por contrato, **salvo** que se muten mocks compartidos (`shopHomeMocks.products` / types) | no | sin tests / n/a si fixtures no rompen shape |
| `ProductDetailPage` `/productos/[id]` | **no** por firma; chrome sigue leyendo `shopHomeMocks`; Link desde cards del listing usa misma PDP | no | sin tests / n/a |
| Feature `category-listing/*` + ruta `[slug]` (nuevo) | **sí** — nace acá; filtros/search/orden = lógica | no | sin tests / **flujo con lógica → nivel 2** (happy + bordes: vacío, agotado, sin match search) **o** opt-out prototipo en spec |
| Mocks `/data` (shop-home y/o category-listing) | **sí** — fuente de categorías + productos del listing | no | n/a (fixtures); tipado en build |
| `PedidoStubPage` | **no** (salvo chrome mocks compartidos) | no | — |
| Admin `/admin` | **no** | no | — |
| Auth / sesión / checkout / pagos / webhooks | **no** | no | críticos futuros → nivel 3 + 2º eje cuando existan |
| Deploy / schema / jobs | **no** | n/a | — |

**Candidato #1 a romperse en silencio:** links del panel Categorías (ya publicados) sin page → UX rota hasta apply; después, **filtro slug↔label mal cableado** (grid vacío en cats que sí tienen productos) y **empty state** ausente en `musica`/`entretenimiento`.

### Deuda de tests (visible)

- Infra de tests: **inexistente** (igual que shop-home / product-detail archivados).
- Flujos tocados: todos **sin tests**.
- Filtros/orden/search = **flujo con lógica** → hueco vs nivel 2 = **deuda** salvo que spec declare **opt-out prototipo** (precedente válido: no camino crítico).
- Verify esperado (handoff típico): `npm run build` exit 0 + asserts estructurales (ruta, feature folder, reuso chrome/card, tokens-only, slugs de las 8 cats).
- Huecos explícitos: empty category, stock filter, sort precio/nombre, search sin matches, slug inválido → `notFound()`.

### Segundo eje (caminos críticos existentes)

No hay flujos de dinero/auth/webhooks **implementados** que este cambio toque.

| Señal | ¿Presente en código runtime tocado? | Cobertura |
|---|---|---|
| Concurrencia | no | — |
| Cruza un contrato | no (HTML only) | — |
| Depende del tiempo | no | — |
| Muta invariante dinero/estado | no | — |

---

## Señales para fases siguientes

- **design-language CONFORMIDAD:** no reabrir paleta/tipografía; layout sidebar+grid / filtros móviles con tokens; sin cards en hero (no hay hero de landing aquí); SVG/`CategoryIcon` existente.
- **Estructura:** `src/features/category-listing/…` + `src/app/(shop)/categorias/[slug]/page.tsx`; mirrors de `productos/[id]` (Suspense, `generateStaticParams` desde categorías mock, `notFound`).
- **Fuente fixtures:** preferir `/data` existente (`shop-home` categories + products) como origen del listing; ampliar productos Home-shaped si spec pide densidad; **no** inventar segunda lista divergente.
- **Slug bridge:** documentar en spec el cruce `id` → `label` → `Product.category`.
- **propose / design / tasks:** decisiones DEV ya cerradas (ruta, filtros, layout, reuso) → **ruta mediana** puede saltarlos si spec incorpora composición + fixtures + criterios verify + empty states.
- **No** cablear Route Handlers, Server Actions, DAL, auth ni pagos.

---

## Recomendación de ruta SDD (para el orquestador)

| Pregunta | Respuesta |
|---|---|
| ¿Trivial? | **No** — multi-archivo, feature nueva, ruta dinámica, lógica de filtros. |
| ¿Mediana (`explore→spec→apply→verify`)? | **Sí, alcanza.** Decisiones de UI ya aprobadas por DEV; riesgo BAJO; sin propose/design/tasks obligatorios. |
| ¿Grande / propose? | No aporta salvo que se reabran deps, tokens, API/auth, o unificación de modelos Home↔PDP. |
| ¿Plan escalonado legacy? | No. |

**Riesgo declarado: BAJO.**  
**Ruta: mediana** — `explore` (este artefacto) → `spec` (checkpoint + approve) → `apply` → `verify` (build + asserts; tests opt-out o nivel 2 si el DEV cierra deuda).

---

## Runtime declarado

- **Self-hosted** (Dokploy / `next start`), no Vercel por defecto.
- Sin jobs/cron en este cambio.
- Next 16.4.6 dentro de Active LTS (`versiones-seguridad.md`, verificación kit 2026-09-22; patch del proyecto vigente).

---

## 📚 Referencias cargadas

- `.cursor/rules/constitution-codigo.mdc` (prueba de lectura)
- `.cursor/rules/herramientas-detalle.mdc` (prueba de lectura)
- `.cursor/skills/nextjs-reference/SKILL.md`
- `.cursor/skills/nextjs-reference/references/rol-por-archivo.md`
- `.cursor/skills/nextjs-reference/references/deploy-runtime.md`
- `.cursor/skills/nextjs-reference/references/versiones-seguridad.md`
- `.cursor/skills/frontend-reference/SKILL.md` (índice; design-language / a11y / css-responsive / state-data señalados para apply)

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
