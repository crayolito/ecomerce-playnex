# Tasks — Catálogo y precios (`catalogo`)

> Spec: `specs/catalogo/spec.md` · Design: `specs/catalogo/design.md` · Explore: `specs/catalogo/explore.md`  
> Gate formal / approve DEV: **2026-12-02** · Apply: **PARADO** hasta Acceso + Zod en `main`.  
> Orden: L1 → L2 → L3 → L4 → L5 → A1 → A2 → A3 → A4.  
> **Sin tocar `src/` ni `package.json`** en esta sesión.

---

## Preflight apply (gates — NO negociables)

Antes de que `sdd-apply` toque `src/`, **todos** deben estar en verde o STOP explícito:

| # | Gate | Estado |
|---|---|---|
| P1 | **OK explícito DEV** (`approve`) | **VERDE** 2026-12-02 |
| P2 | pool/DAL + sesión + roles — fase **Acceso** (`specs/acceso/`), **no** Base | **ROJO — esperar Acceso en `main`** (no inventar) |
| P3 | Zod en `dependencies` — **chore aparte** | **ROJO — esperar chore Zod en `main`** (no inventar) |
| P4 | **No tocar `.cursor/`** en esta feature | Vigente |
| P5 | Deudas 1/3/5 siguen explícitas | Documentado |

**Asserts negativos globales (cada unidad que toque UI/admin los rechequea al cerrar):**

- **No** borrar filas `product_images` ni disparar delete Cloudinary.
- **No** UI de `default_commission_pct` / commission / `exchange_rates` / FX.
- **No** llamar `list_price_from_cost`.
- **No** cablear carrito/checkout / `OrderSummary` de dinero.
- **No** `'use cache'` en ninguna fn que llame `unit_price` o devuelva importe.

---

## Unidad 1 — L1: selector de args + DAL precio + suite integración (nivel 3)

**Slice:** L1  
**Flujos EN SCOPE:** Precio `unit_price` + rol; promo ventana — explore (hoy **sin tests**).  
**Criterios AC:** 1–7, T1–T7, segundo eje (tiempo, contrato DTO, invariante piso/audiencia); concurrencia **ausente** (declarada).  
**Pronóstico líneas:** ~280–360 (código + tests; excluye lockfiles/`specs`/snapshots).

1. [ ] **Caracterización pre-L1 (precio)** — Fijar comportamiento actual: cero tests SQL de precio; `effectiveUnitPriceCentavos` / `PriceBreakdown` siguen en cliente. Assert estructural: no existe aún `unit-price-args.ts` ni query `unit_price` en `src/`. **Cierra:** test/assert de caracterización rojo→documentado (baseline) antes de cablear SQL.  
   _Deps: Preflight P1–P2._

2. [ ] **Módulo selector de args `server-only`** — Crear `src/features/product-detail/lib/unit-price-args.ts`: rol → `reseller_pct` (0 \| settings); ventana promo → `promo_pct` (reloj **inyectable**); **ignora** `reseller_price_override`; **cero fórmula** de precio en TS.  
   _Hecho:_ unit/integration del selector con reloj congelado (fuera/dentro de ventana). AC 1, 5, 6 + señal tiempo.

3. [ ] **DAL lectura precio + visibilidad** — En `src/features/product-detail/data.ts` (y/o helpers compartidos Rule of Three): query parametrizada que invoca SQL `unit_price(...)` con args del selector; filtros `hidden` / `is_enabled=false` / `deleted_at`; join settings para `min_margin_pct` + `price_rounding_step`.  
   _Hecho:_ T1–T7 verdes en Postgres efímero (Docker proyecto + migraciones reales). AC 1, 3, 5, 6, 7.

4. [ ] **DTO público allowlist + contract/parity** — Shape `CatalogProductCardDto` / `VariantPublicDto` (design §2.1): solo campos públicos; **prohibidos** costo/margen/provider/override/settings. Test contract: consumer compara shape; cero campos sensibles.  
   _Archivos:_ types junto a data o `data/*.types.ts` alineados. AC 2 + segundo eje contrato.

5. [ ] **Invariante dinero + audiencias** — Property/asserts parametrizados: `precio >= piso_margen` cuando hay `cost_bob`; guest ≡ customer numérico; reseller ≠ guest cuando descuento aplica y piso no aplasta. AC 5 + invariante.

**Verificación unidad:** `npm run sdd:verify` verde para L1 integración (T1–T7 + contract + tiempo + invariante); sin `'use cache'` en mutate set precio.  
**Commit sugerido:** `feat(catalogo): L1 lectura unit_price SQL con tests integración`

---

## Unidad 2 — L1: mutation testing + rechazo caché audiencia

**Slice:** L1 (cierre camino crítico)  
**Flujos:** Precio + caché fuga guest↔reseller — explore.  
**Criterios AC:** 4, 8–10.  
**Pronóstico líneas:** ~80–140 (config Stryker acotada + test HTML/RSC + asserts).

6. [ ] **Stryker acotado al selector** — Mutate set **solo** `src/features/product-detail/lib/unit-price-args.ts` (rol, ventana, lectura settings). Prohibido reimplementar fórmula en TS “para testear”. Mutantes vivos en selector = ❌.  
   _Hecho:_ umbrales skill mutation-testing; reporte limpio. AC 8–9.

7. [ ] **Assert rechazo fuga guest←reseller** — Fixture donde `unit_price` reseller < guest: HTML/payload RSC de sesión **guest** **no** contiene el importe reseller. Documentar: ninguna fn de precio con `'use cache'`. AC 4, 10.

**Verificación unidad:** Stryker + test audiencia verdes; grep `'use cache'` limpio en paths de precio.  
**Commit sugerido:** `test(catalogo): mutation L1 y rechazo fuga precio por audiencia`

---

## Unidad 3 — L2: data listado + Cloudinary URL + PriceSlot

**Slice:** L2  
**Flujos EN SCOPE:** `/catalogo` + filtros; `v_variant_availability` — explore.  
**Criterios AC:** 11–12 (data), 14 (conformidad al cablear UI en U4).  
**Pronóstico líneas:** ~200–300.

8. [ ] **Caracterización pre-L2 (filtros/listado)** — Antes de cablear SQL: fijar smoke/comportamiento de `filterAndSortProducts` / `CategoryListingClient` (shape precio mock actual). Si smoke no fija shape de precio → assert de caracterización explícito.  
   _Flujo:_ `/catalogo` EN SCOPE sin cobertura de precio SQL.

9. [ ] **Conformidad visual — leer tokens** — Leer `src/app/globals.css` (`--color-*`, elevaciones, `@theme inline`) **antes** de editar UI. Token nuevo necesario → **PARAR** y pedir al DEV (no inventar hex).  
   _Hecho:_ nota en recibo / checklist apply: tokens leídos; cero hex nuevos.

10. [ ] **Builder Cloudinary display** — `src/features/shop-home/lib/cloudinary-url.ts` (o `product-detail/lib/`): `public_id` → URL con cloud name env pública; **sin** SDK; **sin** API secret en cliente. Documentar env en `.env.example` si falta. AC 12 (media).

11. [ ] **DAL listado paginado servidor** — `src/features/category-listing/data.ts`: página/meta; precio vía L1; `is_available` desde `v_variant_availability`; cover `public_id`→URL; nunca “traer todo y filtrar en cliente” la colección. Fixture volumen **≥ 20**. AC 11–12.

12. [ ] **Componente `PriceSlot`** — Server Component dinámico **sin** `'use cache'`; lee rol → L1 → render Bs; props = ids/slug (no `unitPriceBs` precacheado del padre). Si padre cachea shell → `<Suspense>` propio hermano. Tags: shell list elegible `catalog:list` **sin** montos. AC caché design §4 + AC 4.

**Verificación unidad:** data + PriceSlot + URL builder; tests data paginación con ≥20; sin `'use cache'` en precio.  
**Commit sugerido:** `feat(catalogo): L2 DAL listado paginado y PriceSlot dinámico`

---

## Unidad 4 — L2: wire UI `/catalogo` + errores + tests nivel 2

**Slice:** L2  
**Flujos:** `/catalogo` + `CategoryListingClient` / `ProductCard`.  
**Criterios AC:** 13–15.  
**Pronóstico líneas:** ~180–280.

13. [ ] **Wire page `/catalogo`** — `src/app/(shop)/catalogo/page.tsx` + presentación existente: DTO L2; empty/error sección; Actions/handlers con RFC 9457 / `{ ok:false, error:{ code, correlationId } }` (`CATALOG_UNAVAILABLE`); `data-testid` estables. Moneda display **Bs** (formatters, sin cálculo de descuento). AC 13–14.

14. [ ] **Retiro parcial cálculo client en listado** — Cards de catálogo consumen `unitPriceBs` resuelto; no usan `effectiveUnitPriceCentavos` para descuentos en este surface. AC outcome front.

15. [ ] **Tests L2 nivel 2** — Happy listado + error + bordes (página vacía, fuera de rango / sin resultados filtro). AC 15.

**Verificación unidad:** suite L2 verde; UI conformidad; assert negativo commission/FX no introducidos.  
**Commit sugerido:** `feat(catalogo): L2 wire /catalogo con empty-error y tests`

---

## Unidad 5 — L3: `/categoria/[slug]` + redirect legacy

**Slice:** L3  
**Flujos EN SCOPE:** `/categoria/[slug]` — explore.  
**Criterios AC:** 16–19.  
**Pronóstico líneas:** ~100–160.

16. [ ] **Caracterización pre-L3** — Documentar helpers actuales `getCategoryBySlug` / redirect `/categorias`→`/categoria`; smoke parcial.

17. [ ] **Lista filtrada por categoría** — Reusar DAL/semántica L2 en `src/app/(shop)/categoria/[slug]/page.tsx` + data; PriceSlot; tag `catalog:category:{slug}`. Categoría `hidden` / `deleted_at` / inexistente → `notFound()` (**no** lista vacía fingida). AC 16–17.

18. [ ] **Conservar redirect legacy** — `src/app/(shop)/categorias/[slug]/page.tsx` sigue redirigiendo a `/categoria/[slug]`. AC 18.

19. [ ] **Tests L3** — Happy + 404 hidden/deleted + redirect. AC 19.

**Verificación unidad:** L3 verde; redirect intacto.  
**Commit sugerido:** `feat(catalogo): L3 categoria por slug con 404 y redirect`

---

## Unidad 6 — L4: migración PDP slug + mapper + retiro cálculo client

**Slice:** L4  
**Flujos EN SCOPE:** PDP `[id]`→`[slug]`; `input_schema` paint; precio L1 en PDP — explore.  
**Criterios AC:** 20–25.  
**Pronóstico líneas:** ~280–380.

20. [ ] **Caracterización pre-L4 (PDP)** — Fijar: ruta `[id]`, `generateStaticParams` por id mock, links `ProductCard` por id, `RequiredFieldsForm` sin mapper SQL. Baseline before migrar.

21. [ ] **Migración ruta a `[slug]`** — Reemplazar `src/app/(shop)/productos/[id]/page.tsx` por `.../productos/[slug]/page.tsx`. `generateStaticParams` por slug activo **sin** prerender precios por audiencia. **Sin** redirect `/productos/[id]`→slug. AC 20, 24.

22. [ ] **DAL PDP + variantes** — `src/features/product-detail/data.ts`: producto visible por slug; variantes habilitadas; precio L1 por rol; `is_available`; imágenes `public_id`; 404 slug inexistente/no visible. AC 21.

23. [ ] **Mapper `input_schema` → `RequiredField[]`** — `src/features/product-detail/lib/map-input-schema-to-required-fields.ts` (puro): `id`←`key`, `inputType`←`type`; **no** renombrar `RequiredFieldsForm`. Mapper en servidor → client recibe paint-ready. AC 21 + contrato v1 paint.

24. [ ] **Retiro cálculo client en PDP** — `PurchaseBox` / `VariantCard` / `related-products` / `PriceBreakdown`: dejan de usar `effectiveUnitPriceCentavos` para descuentos; breakdown solo `unitPriceBs * quantity` display; formatters en **Bs**. CTA compra **noop/disabled** (sin checkout). AC 21–22 + outcome.

25. [ ] **Links internos por slug** — `ProductCard` y links catálogo/home → `/productos/{slug}`. AC 23.

26. [ ] **PriceSlot en PDP + Suspense** — Shell texto/galería elegible `'use cache'` + tag `catalog:product:{slug}`; precios **dinámicos** en Suspense hermano. AC design §4 + 4.

27. [ ] **Tests L4 nivel 2** — Happy PDP slug; variante disabled ausente; 404 slug; precio coherente con L1 para rol del request. AC 25.

**Verificación unidad:** build + tests L4; assert no checkout wire; no redirect id→slug.  
**Commit sugerido:** `feat(catalogo): L4 PDP por slug con precio SQL y mapper input_schema`

---

## Unidad 7 — L5: home destacados reales

**Slice:** L5  
**Flujos EN SCOPE:** Home destacados — explore.  
**Criterios AC:** 26–29.  
**Pronóstico líneas:** ~80–140.

28. [ ] **Caracterización pre-L5** — Hero/why/payments/header/footer = fixture; productos hoy mock `filter(badge).slice(0,8)`.

29. [ ] **Sección productos desde SQL** — `src/app/(shop)/page.tsx` + `src/features/shop-home/data.ts` / `ProductsSection` / `ProductCard`: solo `is_featured`, tope **8**, activos no borrados no hidden; precio L1 + PriceSlot; links slug. Tag `catalog:home-featured` solo si shell sin montos. AC 26.

30. [ ] **Assert fixture chrome intacto** — Hero, why, payments, header, footer siguen fixture; **cero** lectura/escritura `page_versions` / `storefront_pages`. AC 27–28.

31. [ ] **Tests L5** — Tope 8 + exclusión deleted/hidden + no-featured fuera. AC 29.

**Verificación unidad:** L5 verde; chrome mock intacto.  
**Commit sugerido:** `feat(catalogo): L5 home featured desde SQL sin CMS`

---

## Unidad 8 — A1: admin categorías (authz + audit + rate limit)

**Slice:** A1  
**Flujos EN SCOPE:** Admin CRUD categorías; `canAccessAdmin`/sesión — explore.  
**Criterios AC:** 30–36.  
**Pronóstico líneas:** ~250–350.

32. [ ] **Caracterización pre-A1** — Admin categorías mock/local; `canAccessAdmin` UI-only; cero `audit_log` desde `src/`.

33. [ ] **Helpers mutación admin (piso seguridad)** — Patrón reutilizable A1–A4: authz `role === 'admin'` al inicio Action (`401`/`403`); allowlist campos; rate limit mutación (`429` + `Retry-After`); audit dentro de TX. Paths: `src/features/admin/actions/*.ts` + `src/features/admin/lib/*-mutations.ts`. Depende Acceso (P2) + rate-limit helper. AC 32–34.

34. [ ] **CRUD categorías soft-delete** — Allowlist design §2.2 (`name`, `slug`, `image_public_id`, `position`, `status`); soft-delete `deleted_at`; lista paginada server; reusar `DataTable`; imagen = `public_id` **sin** upload widget. Page `src/app/(admin)/admin/categorias/**`. Invalidar tags `catalog:list` / category. AC 30–31.

35. [ ] **Conformidad visual admin** — Leer tokens/`DataTable`/`AdminDrawer` existentes antes de editar; no redescribir. AC 14 (modo conformidad).

36. [ ] **Tests A1** — Funcionales create/update/soft-delete + listado paginado; seguridad BFLA 401/403 + mass assignment ignorado. AC 35–36.

**Verificación unidad:** A1 verde; audit escrito en mutaciones.  
**Commit sugerido:** `feat(catalogo): A1 admin categorías con authz audit y rate limit`

---

## Unidad 9 — A2: admin productos (+ assert no borrar imágenes)

**Slice:** A2  
**Flujos:** Admin productos — explore.  
**Criterios AC:** 37–41.  
**Pronóstico líneas:** ~200–300.

37. [ ] **CRUD productos** — Actions/mutations allowlist §2.2; soft-delete; lista paginada; `public_id` + cover **INSERT only**; mismo piso authz/audit/rate-limit. UI `src/features/admin/**` + `src/app/(admin)/admin/productos/**`. **SIN** upload widget. AC 37–39.

38. [ ] **Assert negativo: no borrar `product_images`** — No endpoint/action de delete de imágenes; intento = no-op o ausente (test). **No** job Cloudinary delete. AC 40–41.

39. [ ] **Tests A2** — BFLA + mass assignment + soft-delete + assert no-delete imágenes. AC 41.

**Verificación unidad:** A2 verde; grep sin DELETE `product_images`.  
**Commit sugerido:** `feat(catalogo): A2 admin productos sin borrado de imágenes`

---

## Unidad 10 — A3: admin variantes + Zod `input_schema` + mutation args

**Slice:** A3  
**Flujos:** Admin variantes; `input_schema` Zod; args que alimentan `unit_price` — explore.  
**Criterios AC:** 42–49.  
**Deps:** Preflight **P3** (Zod en deps).  
**Pronóstico líneas:** ~280–370.

40. [ ] **Zod server-only `input_schema` v1** — Tras liberar `package.json`: `src/features/product-detail/lib/input-schema.v1.ts` (`import 'server-only'`). Reglas spec (≤6, key/label/type/required/maxLength, rechaza `number`/`select`). Tests del validador. AC 45–46 + deuda #2 cerrada para este slice.

41. [ ] **CRUD variantes política fase** — Allowlist: `own_stock`\|`manual_chat`, `price_mode=fixed` (fijo servidor), `list_price` Bs, costo opcional **solo BOB**, descuento+fechas, `is_enabled`, `input_schema` Zod, `position`. Rechaza frontera: `provider_*`, commission, costo USD, `number`\|`select` → `VARIANT_POLICY_VIOLATION` / `INPUT_SCHEMA_INVALID`. TX + audit. AC 42–46, 48.

42. [ ] **Disponibilidad own_stock sin stock** — Tras save, lectura tienda/`v_variant_availability`: `is_available` false. AC 47.

43. [ ] **Mutation testing si toca args** — Si el save escribe campos que alimentan selector L1 (`list_price`, descuentos, costo BOB), re-correr Stryker sobre `unit-price-args.ts` / mutate set L1; mutantes vivos = ❌. AC 49 + escala A3.

44. [ ] **Tests A3** — Rechazos de política + BFLA + mass assignment + validador Zod. AC 49.

45. [ ] **Assert negativo: no UI commission/FX** — Diff sin pantallas/`default_commission_pct`/`exchange_rates`. Won't.

**Verificación unidad:** A3 + Zod + Stryker (si aplica) verdes.  
**Commit sugerido:** `feat(catalogo): A3 variantes fixed BOB con Zod input_schema`

---

## Unidad 11 — A4: `store_settings` (3 campos) + regresión L1

**Slice:** A4  
**Flujos:** `store_settings` write → lectura precio — explore.  
**Criterios AC:** 50–54.  
**Pronóstico líneas:** ~150–240.

46. [ ] **Action settings allowlist** — Solo `reseller_discount_pct`, `min_margin_pct`, `price_rounding_step`. UI en `src/app/(admin)/admin/configuracion/**` (dejar placeholder → form). Authz + rate limit. AC 50, 53.

47. [ ] **TX + audit before/after** — Misma TX: leer before → UPDATE 3 campos → `INSERT audit_log`. **Sin** reescribir `list_price` variantes. AC 51.

48. [ ] **Siguiente lectura refleja** — PriceSlot/L1 tras commit usa settings nuevos (sin depender de invalidar list_price). AC 52.

49. [ ] **Tests A4 + regresión L1** — Happy update; allowlist (campo extra ignorado); BFLA; regresión T5/T1 tras cambiar step/margen/reseller%. Si settings alimentan args → Stryker selector sigue verde. AC 54.

50. [ ] **Assert negativo final commission/FX + product_images** — Reconfirm: sin UI commission/FX; sin delete `product_images`; sin `list_price_from_cost`; sin checkout wire; sin tocar `.cursor/` (P4).

**Verificación unidad:** A4 + regresión L1 verdes; `npm run sdd:verify` feature.  
**Commit sugerido:** `feat(catalogo): A4 store_settings de precio con TX audit y regresión L1`

---

## Mapa tarea → slice / criterio

| Unidad | Tareas | Slice | Criterios AC (spec) |
|---|---|---|---|
| 1 | 1–5 | L1 | 1–7, T1–T7, 2º eje |
| 2 | 6–7 | L1 | 4, 8–10 |
| 3 | 8–12 | L2 | 11–12, 4/caché |
| 4 | 13–15 | L2 | 13–15 |
| 5 | 16–19 | L3 | 16–19 |
| 6 | 20–27 | L4 | 20–25 |
| 7 | 28–31 | L5 | 26–29 |
| 8 | 32–36 | A1 | 30–36 |
| 9 | 37–39 | A2 | 37–41 |
| 10 | 40–45 | A3 | 42–49 |
| 11 | 46–50 | A4 | 50–54 |

## Fuera de scope (no crear tareas de implementación)

Carrito/checkout/`OrderSummary`; Vemper/`provider_*`/commission; UI FX/`default_commission_pct`; `list_price_from_cost`; carga masiva stock; delete Cloudinary/`product_images`; `ALTER` schema; `page_versions`/CMS; header nav categorías desde BD; redirect `/productos/[id]`→slug; segundo pool BD; editar `.cursor/` en este ciclo.

---

## Pronóstico de presupuesto de revisión (400 líneas / unidad)

| Unidad | Comportamiento | Pronóstico (add+del excl. lock/`specs`/snapshots) |
|---|---|---|
| 1 | L1 DAL + tests integración | ~280–360 |
| 2 | L1 Stryker + fuga audiencia | ~80–140 |
| 3 | L2 DAL + PriceSlot + Cloudinary | ~200–300 |
| 4 | L2 wire UI + tests | ~180–280 |
| 5 | L3 categoría | ~100–160 |
| 6 | L4 PDP slug + mapper | ~280–380 |
| 7 | L5 home featured | ~80–140 |
| 8 | A1 categorías admin | ~250–350 |
| 9 | A2 productos admin | ~200–300 |
| 10 | A3 variantes + Zod | ~280–370 |
| 11 | A4 settings + regresión | ~150–240 |

```
Riesgo de presupuesto 400 líneas: Medio
Unidades que lo superan: ninguna
¿Partir en PRs encadenados?: Sí
```

> **PRs encadenados (recomendado):** PR1 = L1 (U1–U2); PR2 = L2–L3 (U3–U5); PR3 = L4–L5 (U6–U7); PR4 = A1–A2 (U8–U9); PR5 = A3–A4 (U10–U11). Cada PR ≤ presupuesto y revertible. Si una unidad se acerca a 400 en apply, partir el commit antes de forzar `SDD_SIZE_EXCEPTION=1`.

---

## Nota de cierre — Apply

**`sdd-apply` NO arranca** hasta:

1. OK explícito del DEV a spec/design/tasks + `sdd-gate.mjs approve specs/catalogo`, y  
2. Preflight P2 (Acceso en `main`) + P3 (chore Zod en `main`) en verde.

Gate approve formal puede quedar **PENDIENTE** en esta corrida de artefactos; este `tasks.md` igual queda listo para el checkpoint.

---

## Conteo de tareas por slice

| Slice | Tareas (ids) | Cantidad |
|---|---|---|
| L1 | 1–7 | **7** |
| L2 | 8–15 | **8** |
| L3 | 16–19 | **4** |
| L4 | 20–27 | **8** |
| L5 | 28–31 | **4** |
| A1 | 32–36 | **5** |
| A2 | 37–39 | **3** |
| A3 | 40–45 | **6** |
| A4 | 46–50 | **5** |
| **Total** | 1–50 | **50** |

**Path:** `specs/catalogo/tasks.md`

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a

📚 Referencias cargadas: [specs/catalogo/explore.md, specs/catalogo/spec.md, specs/catalogo/design.md, constitution-codigo.mdc (Testing), constitution.mdc (pedido incompleto / apply gate vía spec)]
