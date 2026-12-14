# Spec — Catálogo y precios (PlayNexStore)

> **Estado aprobación:** PENDIENTE DEV (enmienda 2026-12-03, 2ª + corta FX/Vemper). Invalidan: aprobación 2026-12-02 (“todo en Bs” + `unit_price()`). Migración **`0003_catalogo_precios.sql`** (post Acceso `0002_sessions`). Gate **sin** sellar.
>
> **Enmienda 2026-12-12 (solo documentación — fuentes: `specs/admin-proveedores/spec.md` §Dependencias y §Decisiones cerradas D-1/D-2/D-3, y `specs/google-login/spec.md`).** Cambia lo siguiente y **ninguna otra cláusula**:
> 1. **D-1 — margen en riesgo por slot.** `min_margin_pct` entra al resolver como **guarda fail-closed por slot**, no como mecanismo de monto: con costo conocido y slot `manual` cuyo monto quede bajo `costo_en_la_misma_moneda × (1 + min_margin_pct/100)`, **esa** resolución falla con `PRICE_MARGIN_AT_RISK` y los demás slots siguen resolviendo. **No** se reescribe el monto manual, no se sube el precio en silencio y `unit_price()` sigue sin usarse para venta. Reemplaza el Won't “piso `min_margin_pct` como mecanismo aparte” y el assert negativo del AC 27. El código se propaga sin degradar: Checkout re-resuelve y la línea en riesgo **no se puede comprar** (`specs/checkout`, enmienda del mismo día).
> 2. **D-2 — auto-import con baseline.** El import/auto-import de proveedores crea productos `status='hidden'`; los IDs únicos que aparecen en un sync **posterior al primer sync `ok`** (baseline) nacen con `products.is_new=true`. `is_new` es **solo admin**: nunca viaja en el DTO público ni se muestra en la tienda. La columna la crea la migración de `specs/admin-proveedores`, **no** `0003`.
> 3. **D-3 — categorías de ZonaMovie.** El catálogo del proveedor se agrupa por `plan_type`/`bouquets` como “tipo de plan”; Catálogo **no** inventa una taxonomía local para suplirla ni persiste categorías propias.
> 4. **`input_schema` de import:** el que genera la pantalla de proveedores debe pasar el contrato v1 de esta spec (`INPUT_SCHEMA_INVALID`); Catálogo no relaja la validación, no agrega keys y no acepta `required` ausentes.
>
> Sello DEV vigente **invalidado** por esta enmienda: `2026-12-04 sha256:91634e756a8f`. Queda **PENDIENTE de re-sellado por el DEV** (el agente no sella ni escribe la línea de aprobación).

## Paths en scope

- `db/migrations/0003*`
- `.cursor/skills/database/schema/schema.sql`
- `src/features/product-detail/**`
- `src/features/category-listing/**`
- `src/features/shop-home/**`
- `src/features/admin/**`
- `src/app/(shop)/catalogo/**`
- `src/app/(shop)/categoria/**`
- `src/app/(shop)/productos/**`
- `src/app/(admin)/admin/productos/**`
- `src/app/(admin)/admin/configuracion/**`
- `src/lib/errors/**`
- `src/lib/cache/**`
- `src/lib/currency/**`
- `src/lib/log/**`
- `tests/catalogo/**`
- `data/shop-home.ts`
- `data/shop-home.types.ts`
- `data/product-detail.ts`
- `data/product-detail.types.ts`
- `data/admin.ts`
- `scripts/run-catalogo-tests.mjs`
- `scripts/run-catalogo-mutation-tests.mjs`
- `scripts/run-catalogo-mutation-tests-2phase.mjs`
- `src/app/(shop)/page.tsx`
- `src/app/(shop)/categorias/**`
- `specs/catalogo/**`

## FLUJOS SIN COBERTURA (revisar antes de aprobar)

- Resolver manual/derivado + FX + piso costo → **nivel 3 + mutation + invariante**
- Caché fuga guest↔reseller y BOB↔USD → **AC rechazo HTML/payload**
- Admin 4 slots (modo/monto/margen) + FX append-only + rate limit → **nivel 2 + BFLA**
- Selector BOB/USD (retirar VES) → **UI + tipos**
- Migración aditiva `0003` → **apply post-gate**
- `canAccessAdmin` / sesión → **BLOQUEA apply hasta Acceso en main**
- Create order multi-moneda / Pagos → **fuera de implementación; contrato en esta spec**

## Problema

La tienda y el admin viven sobre mocks. El front calcula promo en cliente y muestra USD/VES. El schema baseline tiene un solo `list_price`, función SQL `unit_price(...)` (promo/reseller/margen) y `orders.currency = BOB`. Stakeholders exigen **cuatro precios por variante** (cliente/reseller × BOB/USD), cada uno **manual o derivado del costo×margen**, FX global, y que el pedido congele moneda+monto+tasa. Outcome: **contrato e implementación Catálogo** alineados; Checkout/Pagos consumen el contrato en sus fases.

## Outcome

1. Guest/customer/reseller ven el importe del **resolver servidor** para su audiencia × moneda (`BOB`|`USD`), idéntico al que Checkout re-resolverá al comprar.
2. Slot **derivado**: amount = f(costo, margen, FX, `price_rounding_step`) calculado al leer/comprar; **nunca** almacenado ni batch-recalculado.
3. Si el costo es conocido, ningún precio resuelto queda bajo ese costo (`PRICE_BELOW_COST`).
4. Admin edita modo/monto/margen por slot y publica tipo de cambio (append-only); rate limit + audit.
5. Front selector **BOB/USD** (sin VES); **nunca** convierte ni elige columna.
6. DTO público limpio. Contrato `ResolvedUnitPrice` documentado para Checkout/Pagos.
7. **Margen en riesgo (D-1, enm. 2026-12-12):** con costo conocido, un slot `manual` bajo `min_margin_pct` no resuelve (`PRICE_MARGIN_AT_RISK`); el monto manual **no** se reescribe ni se publica.

## Scope (MoSCoW)

### Must — slices

| Slice | Qué |
|---|---|
| **M0** | Migración dbmate **`0003_catalogo_precios.sql`**: 4 slots (modo + monto opcional + margen opcional); backfill BOB client/reseller manual desde `list_price`; sin DROP `list_price` ni `unit_price()`. Orden: después Acceso `0002_sessions`, antes Checkout `0004`. Doc en design; apply post-gate |
| **L1** | Resolver precio: manual/derivado; DTO `ResolvedUnitPrice`; visibilidad; tests + **mutation** + invariantes conversión/piso costo; cero fórmula de display en front |
| **L2** | `/catalogo` lista paginada servidor, precio L1, `is_available`, cover, vacío/error RFC 9457 |
| **L3** | `/categoria/[slug]` filtrada; hidden/deleted → 404; redirect `/categorias`→`/categoria` |
| **L4** | `/productos/[slug]`: variantes, precio por rol+moneda, disponibilidad, `input_schema`→form, CTA **sin** checkout |
| **L5** | Home: solo destacados (`is_featured`, tope 8). Hero/footer siguen fixture |
| **A1** | Admin categorías: CRUD soft-delete, authz, audit, rate limit, lista paginada |
| **A2** | Admin productos: igual + `public_id`/cover. **SIN** upload widget. **SIN** borrar `product_images` |
| **A3** | Admin variantes: `own_stock`\|`manual_chat`, `price_mode=fixed` (marcador CHECK, **no** precio), **4 slots** (modo manual/derivado + monto o margen), `is_enabled`, `input_schema` v1; rechaza `provider_*`/commission write. Audit + rate limit. Linking `provider_*` ↔ `provider_variants` y slots derivados de variantes proveedor = superficie **Vemper** (`admin/proveedores`), fuera de A3 |
| **A4** | `store_settings`: **`price_rounding_step`** alimenta redondeo. `reseller_discount_pct` **fuera del resolver** (se aplica en el pedido, `specs/checkout`); `min_margin_pct` entra como **guarda fail-closed por slot** (`PRICE_MARGIN_AT_RISK`), nunca como driver del monto (D-1, enm. 2026-12-12). TX + audit |
| **A-FX** | Admin tipo de cambio: INSERT `exchange_rates` (USD→BOB); sin UPDATE/DELETE; invalida caché; rate limit; audit |

### Must — precios / moneda / roles

- Resolver único en servidor (`server-only`). **No** usar `unit_price(...)` SQL ni `list_price_from_cost` en camino de venta.
- Audiencia: `guest` ≡ `customer` ≡ admin-en-tienda → **client**; `reseller` → **reseller** (solo con sesión reseller).
- Moneda request: solo `BOB` \| `USD`. VES **prohibido**.
- Slot **manual**: devolver monto almacenado; NULL → `VARIANT_PRICE_INCOMPLETE`.
- Slot **derivado**: exige `cost_amount`+`cost_currency` y margen ≥ 0; convierte costo a moneda del slot vía último `exchange_rates` USD→BOB; `amount = round_up_to_step(cost_in_currency × (1 + margin_pct/100), step)`; sin rate cuando hace falta → `FX_RATE_MISSING`.
- Margen aplica a **cualquier** variante con costo conocido (no solo proveedor). Admin esta fase no da de alta `provider_*` (Won't Vemper).
- **ELIMINADOS** del resolver (Won't explícito, no diferido): descuentos por variante/fechas, `reseller_discount_pct`, y `min_margin_pct` como **mecanismo de monto**. **Enm. 2026-12-12 (D-1):** `min_margin_pct` **sí** participa como guarda fail-closed por slot (`PRICE_MARGIN_AT_RISK`), sin reescribir el monto. Columnas baseline permanecen; `0003` no las DROPea.
- Validación única: si costo conocido, `amount >= cost_in_same_currency` (tras redondeo documentado); si no → `PRICE_BELOW_COST` al leer y al comprar. No recalcular solo.
- **Guarda de margen (enm. 2026-12-12, D-1):** solo si el slot es `manual` y el costo es conocido, `amount >= cost_in_same_currency × (1 + min_margin_pct/100)`; si no → `PRICE_MARGIN_AT_RISK` para **ese** slot (los `derived` no se marcan: su margen es explícito). El servidor decide; el cliente no puede saltarla.
- Pedido (contrato Checkout): re-resuelve; congela `amount` + `currency` + `orders.fx_rate_to_bob` **SIEMPRE** (BOB y USD): `numeric(14,6) NOT NULL > 0`, tasa vigente al comprar, **nunca** el centinela `1`. Sin fila en `exchange_rates` → `FX_RATE_MISSING` y no se crea el pedido. Cambios posteriores de precio/FX **no** mutan el snapshot. Distinto de `ResolvedUnitPrice.fxRateUsed` (puede ser `null` si el slot no convirtió).
- Pagos (contrato): `currency=BOB` → `qr_bob` / wallet; `currency=USD` → Binance Pay. Catálogo no implementa cobro.
- **Cruce Vemper (anotaciones; Catálogo no redefine):**
  - **(a)** Vemper `0008` redefine `v_variant_availability` (fail-closed por saldo). Catálogo **consume** la vista; `0003` **no** hace `CREATE OR REPLACE`.
  - **(b)** Vínculo variante↔`provider_variants` y slots derivados de `provider_*` = admin Vemper, fuera del allowlist A3.
  - **(c)** `price_mode` / `commission_pct` / `list_price` quedan **LEGADO** (Vemper `0008`): `0003` no los DROPea; el resolver **no** los lee para cobrar; backfill BOB desde `list_price` se mantiene.

### Must — caché

- Ninguna fn que resuelva o devuelva importe lleva `'use cache'`.
- Shell/media cacheable sin montos; **PriceSlot** dinámico (rol + moneda).
- Criterios rechazo: HTML/payload guest **no** contiene precio reseller; respuesta de una moneda **no** filtra el importe de la otra.

### Must — calidad / sin deuda oculta

- Camino crítico precio+FX: nivel 3 + mutation (Stryker) sobre resolver/conversión/piso costo; harness PG `playnex_test`.
- Errores RFC 9457 (`error-contract`).
- Rate limit en mutaciones admin.
- Retención: `exchange_rates` append-only. Cloudinary delete = diferido #2.
- Prohibidos TODO, stubs y mocks de producción en el camino real.

### Should

- Invalidación tags `catalog:price*` / `catalog:fx`.
- `data-testid` estables.
- Fixtures `/data` con shape DTO; campo incierto → `null`.

### Could

- Prefetch página catálogo; empty states ilustrados.

### Won't

- Cablear carrito/checkout/create order (solo contrato).
- Implementar clientes Binance/QR (fase Pagos).
- Sync Vemper / UI commission / alta `provider_*` desde A3 (linking = Vemper).
- Aplicar descuento variante o `reseller_discount_pct` en el resolver (el descuento global de revendedor se aplica en el pedido, `specs/checkout`). **Enm. 2026-12-12:** el piso `min_margin_pct` **sí** participa, como guarda fail-closed por slot (D-1), nunca como mecanismo de monto.
- DROP `list_price` / `price_mode` / `commission_pct` o función `unit_price` en `0003` (quedan **LEGADO**).
- Redefinir `v_variant_availability` en `0003` (dueño: Vemper `0008`).
- Hard delete filas de negocio; borrar imágenes / job Cloudinary (diferido #2).
- Upload widget Cloudinary; CMS `page_versions`.
- Reescribir `specs/checkout-*` / `specs/antifraude/*` / `specs/acceso/*`.
- Sellar `sdd-gate approve` sin OK DEV.

## Contrato `ResolvedUnitPrice` (Checkout / Pagos)

```ts
type StoreCurrency = "BOB" | "USD";
type RoleAudience = "client" | "reseller";
type PriceSlotMode = "manual" | "derived";

type ResolvedUnitPrice = {
  variantId: string;
  amount: string;
  currency: StoreCurrency;
  roleAudience: RoleAudience;
  priceMode: PriceSlotMode;
  fxRateUsed: string | null;
};
```

DTO público **sin** costo, margen, ni datos de proveedor; tampoco `is_new` (marca solo admin, enm. 2026-12-12 D-2).

| Consumidor | Obligación |
|---|---|
| Catálogo (tienda) | Resuelve para display; moneda del request |
| Checkout | En TX create: **re-resuelve** ignorando monto cliente; persiste snapshot; expande `orders.currency` a BOB\|USD; congela `orders.fx_rate_to_bob` **SIEMPRE** (BOB y USD; migración Checkout `0004`) |
| Pagos | Cobra `orders.total` en `orders.currency`; reembolso: `user_id` → wallet BOB (USD con `fx_rate_to_bob` congelado); invitado → `original_method` manual |

## Códigos de error (contrato)

| code | Cuándo | HTTP típico |
|---|---|---|
| `PRICE_CURRENCY_INVALID` | Moneda ≠ BOB\|USD | 422 |
| `PRICE_MODE_INVALID` | Modo slot inválido / inconsistencia monto↔margen | 422 |
| `FX_RATE_MISSING` | Derivado/conversión sin rate | 503 |
| `VARIANT_PRICE_INCOMPLETE` | Falta monto manual o costo/margen derivado | 422 |
| `PRICE_BELOW_COST` | Precio resuelto &lt; costo conocido | 422 |
| `PRICE_MARGIN_AT_RISK` | Slot `manual` con costo conocido por debajo de `min_margin_pct` (fail-closed de **ese** slot; enm. 2026-12-12, D-1) | 422 |
| `VARIANT_POLICY_VIOLATION` | provider/commission/etc. | 422 |
| `INPUT_SCHEMA_INVALID` | Zod input_schema | 422 |
| `CATALOG_UNAVAILABLE` | fallo lectura catálogo | 503 |
| `UNAUTHENTICATED` / `FORBIDDEN` | Acceso admin | 401 / 403 |
| `RATE_LIMITED` | admin mutación | 429 + Retry-After |

Éxito: `{ data, meta? }`. UI mapea `code` → copy; sin filtrar internos.

## Flujos EN / FUERA

| Flujo | Scope | Tests |
|---|---|---|
| Resolver manual/derivado + FX + piso | EN | L1 nivel 3 + mutation |
| Selector BOB/USD | EN | UI + tipos |
| Admin 4 slots / FX | EN | A3/A-FX |
| Create order / freeze | CONTRATO | Checkout |
| Cobro QR/Binance | CONTRATO | Pagos |
| Descuentos / reseller% | FUERA | Won't |
| Margen mínimo por slot (guarda, enm. 2026-12-12 D-1) | EN (el resolver no resuelve ese slot) | L1 nivel 3 + borde exacto |

## Criterios de aceptación (verificables)

### M0 / schema

1. Migración `0003` añade columnas de 4 slots (modo + monto + margen según design) con CHECKs coherentes.
2. Backfill: slots BOB client y reseller en **manual** ← `list_price` (mismo valor; sin inventar descuento). USD sin monto → incompleto hasta admin.
3. No DROP de `list_price` ni de `unit_price()` function.
4. Numeración: **después** de `0002_sessions`, **antes** de Checkout `0004`.

### L1 resolver

5. Misma variante+rol+moneda+fixtures → mismo `amount` en dos lecturas.
6. Derivado BOB con costo USD usa último rate y step; mutar rate cambia **siguiente** lectura; rates viejos intactos.
7. Guest y customer → audiencia `client`; reseller → `reseller` con sesión reseller.
8. Moneda inválida → `PRICE_CURRENCY_INVALID`.
9. Derivado sin rate necesario → `FX_RATE_MISSING`.
10. Precio &lt; costo conocido → `PRICE_BELOW_COST`.
11. Stryker sobre resolver/conversión/piso: mutantes de aritmética/selección de modo **muertos**.
12. Property/invariante: derivado = round_up(cost×(1+m/100)); amount string decimal parseable.

### Caché / audiencia

13. Ningún export de precio con `'use cache'`.
14. Fixture reseller &lt; client: payload/HTML guest **no** contiene amount reseller.
15. Fixture BOB ≠ USD: respuesta BOB **no** se sirve cacheada como USD.

### Tienda L2–L5

16. Listados/PDP usan L1; paginación servidor; hidden/deleted/disabled filtrados.
17. PDP por slug; CTA sin create order.
18. Errores lectura → Problem Details con `code` + `correlationId`.
19. Selector UI solo BOB|USD; tipos mock sin VES.

### Admin A1–A4 / A-FX

20. Solo `role===admin`; resto 401/403.
21. Allowlist campos; mass assignment rechazado.
22. A3: edita 4 slots (modo + monto o margen); derivado no persiste amount como verdad.
23. A-FX: solo INSERT rate>0; UPDATE/DELETE no expuesto / falla trigger.
24. Append rate o save precios invalida tags.
25. Rate limit → 429 `RATE_LIMITED`.
26. `audit_log` before/after.
27. A4: cambiar `price_rounding_step` afecta el siguiente derivado; cambiar `reseller_discount_pct` **no** cambia el resolver (assert negativo; el descuento se aplica en el pedido, `specs/checkout`). **Enm. 2026-12-12 (D-1):** cambiar `min_margin_pct` **no** cambia el monto resuelto pero **sí** el resultado de la resolución — un slot `manual` con costo conocido puede pasar a fallar con `PRICE_MARGIN_AT_RISK`; test de borde exacto (justo en el mínimo resuelve; un centavo/punto abajo falla) y de que los demás slots de la variante siguen resolviendo.

### Negativos globales

28. Diff apply Catálogo **no** implementa create order ni adapters Binance/QR.
29. Sin TODO/stubs de producción en resolver/FX/admin.
30. Máximo 3 diferidos (tabla abajo; esta fase usa 2).

## Pedido incompleto / deuda aceptada

Ninguna deuda de pricing abierta: descuentos/reseller%/min_margin quedan **Won't** explícitos (no diferidos). Reembolso invitado = `original_method` manual (**Q-GUEST-REFUND cerrada** en Pagos).

## Diferidos (2 / máx 3)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Create order re-resuelve; `orders.currency` BOB\|USD; freeze amount+`fx_rate_to_bob` **SIEMPRE** | Checkout | Gate Catálogo + apply `0004` |
| 2 | Job hard-delete `product_images` + Cloudinary | Catálogo ops | Post-CRUD imágenes + OK retención |

## Apply gate

1. DEV aprueba esta spec (+ design) y sella gate.
2. Fase **Acceso** en `main`.
3. Zod en deps (revalidar en apply).
4. Sesión fresca de apply; **no** en chat largo de specs.

## Preguntas abiertas

Ninguna de Catálogo.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: [specs/catalogo/explore.md, constitution-fases.mdc, constitution-codigo.mdc, database/schema/schema.sql, error-contract/SKILL.md, mutation-testing/SKILL.md, test-infra/SKILL.md, nextjs-reference/cache-render.md]

## Enmiendas (reconciliación 2026-12-14)

> Se registran las enmiendas ya descritas por `specs/paginas-html` y `specs/home-editable` (R8), sin agregar contrato nuevo. Re-sello autorizado por escrito por el dev.

| Origen | Sección / línea afectada | Enmienda |
|---|---|---|
| `specs/paginas-html` | `:78` (L5), `:126` | El footer/chrome y el home pasan a `home-editable` (R2/R3); el CMS planificado se implementa con `paginas-html` (`content_pages`). |
| `specs/home-editable` | L5 (`spec.md:78`) | Reemplazar L5 (“Home: solo destacados (`is_featured`, tope 8). Hero/footer siguen fixture”): el home pasa a `home-editable`; `is_featured` queda solo para Catálogo/seed; `loadFeaturedProducts` deja de ser fuente del home. Ceder la propiedad de `src/features/shop-home/**`, `data/shop-home.ts`, `data/shop-home.types.ts`, `src/app/(shop)/page.tsx` a `home-editable`. |

Aprobado por dev: 2026-12-14 sha256:9d53479e9124
