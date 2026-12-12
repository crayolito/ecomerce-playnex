# Explore — Admin de proveedores por pantalla (Vemper / ZonaMovie)

> Fase de solo lectura. Este ciclo es **SPEC**: no se toca `src/**`, no se crean migraciones y no se
> llama a ningún proveedor. La evidencia sale del repo y de `docs/proveedores/*`.
> Fecha: 2026-12-12 · Base: `main` (worktree de specs) · Dueño del apply: sesión futura.

## Memoria previa consultada

- **#1686** Proveedores v2: spec multi-proveedor → `provider_accounts` es la fuente por proveedor
  (saldo, umbral, tasa, intervalo, frescura). Este cambio **extiende** esa superficie, no la reemplaza.
- **#1695** Apply Z2–Z5 + pantalla admin real + throttle → `/admin/proveedores` ya es real
  (`getAdminProviders`, `AdminProveedoresView`), con ZonaMovie y Vemper en la misma tabla/tarjetas.
  Lo que falta es la pantalla **por proveedor** y el ciclo catálogo → validación → import.
- **#1687** Cierre Proveedores v2 → `specs/admin` cedió la superficie a `specs/vemper`; cualquier
  redefinición de esa superficie debe listarse como enmienda (ver §Enmiendas).
- **#1706** Worktrees de specs → este ciclo corre en un árbol de specs; commits solo de documentos.
- **#1701** Precedente de cierre: `sdd:verify` verde por commit y el dev sella; el agente no sella.
- Búsquedas sin resultados para “admin proveedores intervalo catálogo validación”: no hay memoria que
  contradiga al repo. Gana el repo.

## Qué existe hoy (evidencia)

- **Pantalla**: `src/app/(admin)/admin/proveedores/page.tsx` es una sola ruta con tabla de cuentas +
  una `AccountCard` por proveedor (`src/features/vemper/components/admin-proveedores-view.tsx:1-120`).
  Muestra saldo, umbral editable, últimas corridas, espejo (50 filas) y requests. No hay catálogo del
  proveedor, ni filtros, ni import, ni validación, ni botón de sync forzado.
- **Sync**: `runProviderSync` (`src/features/vemper/application/sync-catalog.ts:58`) escribe **solo**
  `provider_variants` + propaga costo (`propagateCostsToProductVariants`,
  `src/features/vemper/data/provider-variants.ts:101`). INV-8 de `specs/vemper` lo prohíbe publicar:
  no toca `products.status` ni `product_variants.is_enabled`. **No descarga categorías** (Vemper tiene
  `GET /categories`, `docs/proveedores/vemper-samples.md:185`).
- **Espejo**: `provider_variants` (`db/migrations/0001_baseline.sql:194-212`) guarda
  `external_price_id`, `external_product_id`, `external_title`, `external_name`, costo, stock,
  `additional_fields`, `raw`, imagen propia. No hay columnas de categoría, descripción ni “nuevo”.
- **Cuenta**: `provider_accounts` (`db/migrations/0008_vemper.sql:27-50`) tiene
  `sync_interval_minutes` con `CHECK (> 0)` y default **15**, `stale_after_intervals`,
  `balance_amount`, `low_balance_threshold`, `credits_usd_rate`, breaker/ritmo. La pantalla ya lee
  saldo/umbral, pero **no** expone intervalo ni tasa.
- **Disponibilidad**: `v_variant_availability` (`db/schema.sql:1207-1235`) es fail-closed por
  proveedor (cuenta, saldo, umbral, frescura `intervalo × stale_after_intervals`, `is_trial`). No
  conoce validación de producto ni margen.
- **Precios**: `resolveUnitPrice` (`src/features/product-detail/lib/price-resolver.ts:107`) resuelve
  4 slots (`manual` devuelve el monto tal cual; `derived` = costo × margen redondeado). Llama
  `assertNotBelowCost` (`price-floor.ts:7`) que **solo** prohíbe precio < costo; **no** aplica
  `min_margin_pct`. El sync nunca escribe slots: los `derived` se recalculan en cada lectura.
- **Edición de precios**: `updateVariant` (`src/features/admin/data/catalog-admin-ops.ts:329-345`)
  **rechaza** variantes con `provider_variant_id` o `fulfillment_type` de proveedor. `updateSettings`
  solo acepta `priceRoundingStep` (`catalog-schemas.ts:195-197`); `min_margin_pct`,
  `default_commission_pct`, `reseller_discount_pct` y `reservation_ttl_minutes` son huérfanas/inertes
  (INFORME-2 §A-5, A-6, A-7, A-8).
- **Linking**: `linkProviderVariant` (`src/features/vemper/application/link-provider-variant.ts:71`)
  existe y está probado, pero `supportsNoInputLinking` solo habilita `zonamovie` y **no hay botón** en
  ninguna pantalla. Fija los 4 slots a `derived` y limpia `input_schema`.
- **Categorías locales**: `categories` + `products.category_id` existen (`db/schema.sql`); el admin ya
  las administra. No hay mapeo categoría-proveedor → categoría local.
- **Contrato de proveedores**: Vemper usa USD, `additional_fields_required` con keys reales
  (`player_id`, `server_id`) y `GET /categories`; ZonaMovie usa créditos, `GET /plans` sin categorías
  (campos observados: `plan_type`, `duration_*`, `bouquets`), `POST /lines` solo con `plan_id`.
  Límites observados: Vemper 100 `/products` y 30 `/balance`; ZonaMovie 429 + `Retry-After`.

## Propiedades del cambio

| Propiedad | Respuesta | Consecuencia |
|---|---|---|
| **Reversible** | No del todo: hay migraciones (columnas de espejo/validación/import, rango de intervalo) y productos creados ocultos. El rollback de esquema es aditivo; los productos importados quedan en la BD si se revierte el código. | Riesgo mínimo MEDIO. |
| **Quién consume** | No hay consumidor externo del repo. Sí consume `v_variant_availability`, la PDP, checkout y el admin; los productos importados se publican con el flujo existente. | Sin contrato externo. Contract tests internos por la vista y las actions. |
| **Cuándo corre** | Sí: sync recurrente por proveedor y auto-import de productos nuevos. El intervalo se configura 30 min–8 h; el scheduler externo es de `specs/ops`. | Riesgo mínimo MEDIO; presupuesto de queries/duración/solapamiento obligatorio. |
| **Qué volumen** | Vemper reporta 264 productos (doc, 2026-12-10) y precios por producto; ZonaMovie planes en decenas. El espejo admite miles de filas; la pantalla pagina. | Tests de catálogo/import con fixture de volumen, no 3 filas. |
| **Dinero / auth / datos sensibles** | Sí: costos, márgenes, precios, saldo/umbral, publicación de productos y linking. Admin-only. | Riesgo ALTO. |
| **Infra** | Sí: migraciones (`db/migrations/**`), arranque de sync y jobs. | Riesgo mínimo MEDIO; `database/SKILL.md` + `topology.md`. |

## Riesgo

**ALTO.** Aunque gran parte del trabajo sea UI, toca dinero (costos → precios), visibilidad del
catálogo (lo que el cliente puede comprar), migraciones y una inversión deliberada de INV-8
(“sync nunca crea productos” → ahora crea **ocultos**). Un error publica un producto con precio
equivocado o deja una variante vendible sin stock real. Mitigación obligatoria: import y
publicación siempre ocultos/fail-closed, validación bloqueante y tests de invariantes de precio.

## Blast radius (codegraph)

| Símbolo | Consumidores / archivos | Impacto |
|---|---|---|
| `runProviderSync` | `provider-sync` route, `tests/vemper/sync-catalog.test.ts`, `vemper-sync.test.ts`, `provider-contract.test.ts` | Cambia el contrato de sync (categorías, validación, auto-import, due-check). |
| `propagateCostsToProductVariants` | `commitMirror`, ramas USD/CREDITS, route, tests | Debe seguir tocando **solo** costo; nunca slots ni campos de producto. |
| `resolveUnitPrice` | checkout (`quote-order`, `create-order`), PDP, catálogo, `tests/catalogo/price-resolver.test.ts` y checkout | Nuevo código de margen en riesgo; no puede romper los slots válidos. |
| `assertNotBelowCost` | `price-resolver`, tests de catálogo/admin | Se mantiene; el margen mínimo es una verificación adicional, no un reemplazo. |
| `updateVariant` | `catalogCommands`, `settings-actions`, `tests/catalogo/admin-catalog.test.ts` | Debe permitir editar slots/márgenes de variantes de proveedor sin tocar el costo. |
| `updateSettings` | `catalogCommands`, `settings-actions`, tests | Pasa de 1 campo a la allowlist de precios/márgenes. |
| `linkProviderVariant` | `actions/link-provider-variant`, `tests/vemper/admin-link.test.ts` | Sin cambios de contrato; se le agrega la UI que falta. |
| `v_variant_availability` | catálogo, PDP, checkout, admin | Suma validación/margen al fail-closed; no puede ocultar productos `own_stock`. |

## Flujos conectados (entrada obligatoria para spec)

| Flujo conectado | ¿El cambio lo TOCA? | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `runProviderSync` + `provider-sync` route | sí: categorías, validación, due-check, auto-import | sí (`sync-catalog`, `vemper-sync`, `provider-routes`) | 2 / 3 |
| `propagateCostsToProductVariants` | sí: invariante “solo costo” | sí (sync) | 2 / 3 |
| `v_variant_availability` | sí: validación/margen en la vista | no directo (se usa en tests de catálogo/checkout) | 2 / 3 |
| `resolveUnitPrice` / `assertNotBelowCost` | sí: margen mínimo por slot | sí (`price-resolver`) | 3 / 3 |
| `quote-order` / `create-order` | sí: consumen el resolver y la disponibilidad | sí (checkout) | 3 / 3 |
| `updateVariant` / `updateSettings` | sí: precios/márgenes editables | sí (`admin-catalog`) | 2 / 3 |
| `linkProviderVariant` | sí: nueva UI, mismo action | sí (`admin-link`) | 2 / 3 |
| `v_variant_availability` freshness (`sync_interval × stale_after`) | sí: intervalo 30–480 | indirecto | 2 / 3 |
| `reservation_ttl_minutes` en `createOrder` | sí (AC de configuración) | sí (checkout) | 3 / 3 |
| `reseller_discount_pct` en orden | sí (AC de configuración) | sí (checkout money) | 3 / 3 |
| Admin layout / navegación | sí: nueva ruta hija | no específico | 1 / 2 |
| `provider_requests` / audit admin | sí: nuevas mutaciones | sí (ops) | 2 / 2 |

## Estado de tests y deuda visible

- Cubiertos: sync del espejo, linking, resolución de precios, disponibilidad por saldo/frescura,
  checkout (TTL/dinero), mutaciones admin.
- **Huecos**: no hay test de categorías del proveedor, validación por producto, import oculto,
  auto-import de nuevos, due-check por intervalo, cooldown de sync forzado, selección del cliente
  correcto por proveedor en la ruta (hoy la ruta crea siempre el cliente ZonaMovie) ni margen en
  riesgo. Este ciclo los exige en sus ACs (nivel 3 donde toca dinero/catálogo).
- **Segundo eje**: concurrencia (sync forzado vs tick vs import de la misma fila), contrato
  (vista/action ↔ UI), tiempo (intervalo, cooldown, TTL de reserva), invariante de dinero
  (precio ≥ costo, margen manual bajo el mínimo, precios derivados no persistidos).
- **Deuda previa que este ciclo no arregla**: rate limit multi-réplica, `provider_low_balance_usd`
  legado inerte, `breaker_*`/`max_orders_per_minute` sin UI (aceptable), mocks A-1/A-4 (otra spec).

## Enmiendas que este cambio obliga a listar (detalle en `spec.md`)

- `specs/vemper`: INV-8 (el sync crea productos **ocultos** para ítems nuevos posteriores al
  baseline), §3.5 (la superficie pasa a `specs/admin-proveedores`), U4.10 (pantalla por proveedor)
  y E-2 (UI de linking).
- `specs/admin`: AC-CFG-1 (dueño de settings de precio/margen), navegación y NV-ADM-10.
- `specs/ops`: cadencia del registry 15 → 30 min, cliente por proveedor y due-check en la ruta.
- `specs/catalogo`: permitir editar slots/márgenes de variantes de proveedor y el mínimo de margen.
- `specs/checkout`: A-5 (TTL real) y A-6 (descuento de revendedor real con piso de costo/margen).

## Riesgos abiertos para el checkpoint

1. **Margen en riesgo (D-1)**: hoy un precio manual se vende aunque quede bajo el margen mínimo;
   `unit_price()` subiría el precio en silencio, pero **no se usa** para precios de venta. Propuesta
   en spec: marcar y fail-closed **por slot**, sin reescribir el monto manual.
2. **Auto-import (D-2)**: el pedido es explícito: “los productos nuevos que aparezcan en syncs
   posteriores se crean ocultos con marca nuevo”. Propuesta: el **primer sync ok** de cada
   proveedor es el baseline y no crea productos; todo `provider_variant` insertado por un sync
   posterior se crea oculto y marcado `is_new`, sin esperar a que el admin lo seleccione. El admin
   decide **publicar**, no importar. Las categorías/filtros son para el catálogo manual y la
   visibilidad, no un gate de auto-import. Si el dev prefiere un opt-in por categoría, se cambia
   este AC antes de aprobar; no se implementan ambos.
3. **Categorías de ZonaMovie**: la API no las expone (verificado en samples). Se agrupa por
   `plan_type`/`bouquets` como “tipo de plan”, sin inventar categorías.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: `nextjs-reference/SKILL.md`, `backend-reference/SKILL.md`,
`database/SKILL.md`, `frontend-reference/SKILL.md`, `error-contract/SKILL.md`.
