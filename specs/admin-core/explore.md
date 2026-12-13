# Explore — `admin-core` (Parte A: Admin core + FX + clientes)

> Fase: **sdd-explore** · Proyecto: PlayNexStore `ecommerce` · Fecha: 2026-12-12
> Base: `origin/spec/admin-real` @ `92c432f` (ancestro `origin/main` @ `57e3abd`). Worktree aislado: `/root/proyectos/playnex-spec-admincore`.
> Origen: **split de `specs/admin-real`** (decisión del dev §15.4: partir en dos specs). Este explore cubre **solo la Parte A**; la Parte B vive en `specs/admin-soporte`.
> **Esta fase no modifica código de la app.** Única escritura: este archivo. No se corrieron seeds ni escrituras en la BD.
> Fuentes: `specs/admin-real/{explore,spec}.md`, `specs/admin`, `specs/catalogo`, `specs/checkout`, `specs/admin-proveedores`, y verificación directa en `src/**` + rama `feat/admin-proveedores`.

---

## Memoria previa consultada

- **Engram (proyecto `playnexstore`):** `mem_context` (sesión 2026-12-09, 166 observaciones) y `mem_search "admin-core clientes moderacion FX revendedor"` (sin coincidencias directas). Memorias relevantes: “Split admin-real en admin-core y admin-soporte”, “spec/admin-real: ajustes FX, moderacion de clientes y migracion con numero libre” y “Cierre de sellos SDD + merge … feat/admin-proveedores”.
- **Verificación en el repo (la memoria no reemplaza al código):** `git merge-base --is-ancestor feat/admin-proveedores origin/main` ⇒ **ya está mergeada** en `origin/main` @ `bff62c3`; `src/features/checkout/lib/create-order.ts` lee el setting y aplica `reseller_discount_pct` (`:124-133,248,307,377-394`). Por lo tanto **AC-RES-02 no está bloqueado** (corrige el bloqueo condicional de `spec.md` §3.1 y §12.3).
- Las memorias no contradicen `explore.md`/`spec.md`; la fuente de verdad sigue siendo el repo (regla `engram.mdc`).

---

## 0. Hallazgos que cambian el scope (leer primero)

1. **Productos: la maqueta no es portable 1:1.** `/admin/productos` lee `adminMocks.products` y muta estado local (`src/features/admin/components/admin-products-view.tsx:57,100-130`). El backend real ya existe: `catalogCommands` con 12 acciones probadas nivel 3 (`tests/catalogo/admin-catalog.test.ts`) y `listProducts`/`listCategories`/`listVariants` en `src/features/admin/data/catalog-admin-ops.ts`. Falta **superficie**, no backend.
2. **Clientes: no existe nada.** No hay query de `users` en `features/admin`, ni acciones de rol/estado. `specs/admin` AC-CLI-1..8 ya las especificó y está sellado; su apply no las implementó. `users.status='suspended'` **sí** se evalúa en `getSession` (`src/lib/session/session-policy.ts:27`), así que suspender tiene efecto real en cuanto exista la acción.
3. **FX: backend A-FX completo, sin UI.** `publishFxRateAction`/`listFxRatesAction` (`src/features/admin/actions/fx-actions.ts`) usan `fxPublishSchema`, audit `catalog.fx.publish`, INSERT append-only con trigger y tests nivel 3. `ConfigOverview` ya trae `fx {rate, createdAt}` y `fxMissing` (`src/features/admin/data/settings.ts:12-18,60-76`). El gate de checkout es incondicional: sin fila en `exchange_rates`, `quoteOrder`/`createOrder` fallan `FX_RATE_MISSING` (503). **Publicar la tasa desde el Admin es el desbloqueo real.**
4. **Moderación de clientes: especificada, no implementada.** `specs/admin` AC-CLI-3..7 fija `UPDATE users` con guardas, `revokeAllSessions`, auditoría sin PII y códigos `USER_NOT_FOUND`/`USER_ACTION_NOT_ALLOWED`/`RESELLER_STATE_INVALID`. `revokeAllSessions(userId, opts?)` ya existe (`src/lib/session/revoke-all-sessions.ts`).
5. **Pricing revendedor — contradicción reconciliada (evidencia en §D).** `admin-real` afirmaba que el rol habilita **solo** los slots `price_reseller_*` y que `reseller_discount_pct` estaba muerta. El repo sellado dice lo contrario: `specs/admin-proveedores` **AC-PRECIOS-5** (en `main`) y la enmienda A-5/A-6 de `specs/checkout` aplican `store_settings.reseller_discount_pct` **sobre** el slot resuelto; la rama `feat/admin-proveedores` lo implementa (`create-order.ts:248,307`) y lo testea (`create-order.test.ts:307`). **Modelo consistente elegido: audiencia por sesión + slots reseller + pct global en checkout, con snapshot.** `admin-core` adopta ese modelo y corrige el texto heredado.
6. **Parte A no necesita migración.** El índice `ix_users_created_at_id` ya existe (`db/migrations/0009_admin_indexes.sql`); productos mide ≤10 ms a 10k sin índice nuevo; FX es append-only con tabla existente. La única migración del split (`ix_conversations_admin_keyset`) pertenece a **Parte B**.
7. **`maskEmail` ya existe pero en `features/admin`.** `src/features/admin/lib/pii.ts` exporta `maskEmail(email)`. `specs/admin-real` D15 decide extraerlo a `src/lib/pii/mask-email.ts` para que `features/chat` (Parte B) lo consuma sin invertir dependencias. **Parte A lo extrae primero**; Parte B lo consume.

---

## Memoria previa consultada

> Sección agregada el 2026-12-13 durante el APPLY de `specs/moneda-region`: `sdd-gate` exige esta sección en todo `explore.md` que cubra un path tocado, y este archivo —sellado en `bff62c3`— no la tenía. No reescribe hallazgos ni decisiones.

- `mem_search` (Engram, proyecto `playnexstore`): sin observaciones registradas para `admin-core` ni para la edición de `store_settings`. Nada que reconciliar con este archivo.
- Origen documental: split de `specs/admin-real` (commit `bb46dc7`), sellado en `bff62c3`. El repo manda sobre cualquier memoria.

## Propiedades del cambio

| Propiedad | Pregunta | Respuesta (evidencia) |
|---|---|---|
| **Reversible** | ¿Se vuelve atrás con un revert? | **Sí.** Sin migración destructiva ni backfill en Parte A. |
| **Quién consume** | ¿Dependencia externa? | **No.** Panel admin interno (RSC + islas). |
| **Cuándo corre** | ¿Sin humano? | **No.** Lecturas en render y mutaciones por acción del admin. |
| **Volumen** | Filas hoy / 12 meses | Productos 10k, clientes 20k (benchmark de `admin-real` §9.2); 100k pedidos declarados. |
| **Dinero / auth / PII** | ¿Toca? | **Sí**: precios (slots + pct), autorización (rol/estado), PII de clientes (email/nombre). |
| **Infra** | ¿Migración/deploy? | **No** en Parte A. |

**Nivel de riesgo: ALTO.** Toca autorización de usuarios, PII y precios. Aunque cada pieza sea “solo UI”, una isla que llame actions sin el guard del servidor o que exponga un DTO de más rompe seguridad.

---

## Blast radius (codegraph)

- **`listProducts`/`listVariants`/`listCategories`** (`catalog-admin-ops.ts`) → consumidos por `catalogCommands` y los wrappers `src/features/admin/actions/{product,category,variant}-actions.ts`. Cambiar el shape del DTO es interno al Admin (hoy sin consumidor de UI).
- **`catalogCommands`** (`catalog-admin-commands.ts`) → 12 actions de catálogo + FX + settings; `listWith` solo parsea `pageSchema` (`catalog-admin-commands.ts:111-118`).
- **`resolveUnitPrice`/`audienceFor`** (`src/features/product-detail/lib/price-resolver.ts:44-67`) → `quoteOrder`, `createOrder`, storefront PDP. La audiencia sale de `session?.role === "reseller" ? "reseller" : "client"`: **sin sesión = client**.
- **`createOrder`** (`src/features/checkout/lib/create-order.ts`) → en `main` inserta `reseller_discount_pct = 0` fijo (`:353`); en `feat/admin-proveedores` lee `store_settings` (`:126`), aplica `applyDiscountPct` (`:307`) y snapshotea.
- **`evaluateSessionRow`** (`src/lib/session/session-policy.ts`) → rechaza `status !== 'active'`, `deleted_at`, y reseller sin autorización.
- **`revokeAllSessions`** (`src/lib/session/revoke-all-sessions.ts`) → usado por Cuenta; reutilizable por moderación.
- **`maskEmail`** (`src/features/admin/lib/pii.ts`) → 3 consumidores admin (`list-orders`, `get-order`, `list-refund-queue`). Extraerlo a `src/lib/pii/` no cambia comportamiento.
- **`readConfigOverview`** (`src/features/admin/data/settings.ts`) → `/admin/configuracion`; ya trae `fx`.

---

## A) Rutas admin (Parte A)

| Ruta | Hoy | Evidencia | Estado |
|---|---|---|---|
| `/admin/productos` | `AdminProductsView` con `adminMocks.products` | `src/app/(admin)/admin/productos/page.tsx`; `admin-products-view.tsx:57,100-130` | **MOCK** |
| `/admin/clientes` | `AdminCustomersView` con `adminMocks.customers`; “eliminar” local | `admin-customers-view.tsx:18,99-124` | **MOCK** |
| `/admin/configuracion` | `AdminConfigView` real; banner “Tipo de cambio no cargado” | `admin-config-view.tsx:126-130`; `settings.ts` | **REAL**, falta tarjeta FX |
| `/admin/pedidos`, `/admin`, `/admin/proveedores` | Reales | — | **FUERA** de esta spec |

---

## B) Datos reales disponibles

### B.1 Productos

- `listProducts(db, page)` → `AdminPage`, `pageSize=20`, orden `position, lower(title), id`, `count(*)` (`catalog-admin-ops.ts:112-124,235-243`). Columnas: `id, category_id, title, slug, description, requirements, instructions, is_featured, position, status`. **No** trae cover, `categoryName`, `variantCount` ni precio.
- `listCategories` paginado; `listVariants(db,{productId})` (`:364`); CRUD completo en `catalogCommands` (producto, categoría, variante, cover, settings, FX).
- Escritura con Zod estricto (`catalog-schemas.ts`): 4 slots, `manual`/`derived`, costo+moneda juntos, `fulfillment_type ∈ {own_stock, manual_chat}`; proveedor/comisión rechazados (`VARIANT_POLICY_VIOLATION`).
- **Gaps de superficie:** join a `product_images` (cover), `categories.name`, conteo de variantes; filtros `q`/`status`/`category` en SQL; DTO camelCase.
- **Precio:** `product_variants.list_price` es legado; el precio real sale del resolver. **No se muestra precio** en la lista (D4 heredada).

### B.2 Clientes

- **No existe** lectura admin de `users` (grep `FROM users` en `features/admin` → vacío). Tampoco acciones de rol/estado.
- Esquema (`db/schema.sql`): `id, email citext, password_hash, full_name, phone, role, status, reseller_authorized_by/at, email_verified_at, last_login_at, anonymized_at, created_at, updated_at, deleted_at`; checks `ck_reseller_authorized`, `ck_reseller_not_self`, `users_role_check`, `users_status_check`.
- Campos listables sin PII extra: `full_name`, `email` (enmascarar si anonimizado), `role`, `status`, `created_at`, `last_login_at`. **Nunca** `password_hash`.
- Índice `ix_users_created_at_id (created_at DESC, id)` existe (`0009_admin_indexes.sql`).
- Moderación: `specs/admin` AC-CLI-3..7 (sellado). `revokeAllSessions` existe.

### B.3 FX

- `exchange_rates` append-only (trigger `trg_exchange_rates_append_only`); `publishFxRateAction`/`listFxRatesAction`; `FX_HISTORY_LIMIT = 20`; audit `catalog.fx.publish`.
- `ConfigOverview.fx` ya carga la última tasa; `fxMissing` alimenta el banner.
- Gate de checkout: `quoteOrder`/`createOrder` leen la última tasa **antes** de resolver líneas; sin tasa → `FX_RATE_MISSING` (503) y cero escrituras (`quote-order.ts:66-68`; `create-order.ts:222`; tests `quote-order.test.ts:118-150`, `create-order.test.ts:142-185`).
- **No hay UI** ni política de antigüedad.

---

## C) Acciones (scoped a Parte A)

- **14 huérfanas entran** (12 catálogo + 2 FX): `create/update/delete/setCover/list` producto; `create/update/delete/list` categoría; `create/update/list` variante; `publishFxRate`/`listFxRates`. Backend probado nivel 3.
- **2 nuevas** nacen consumidas por la pantalla de clientes: `listCustomersAction`, `setCustomerStatusAction`, `setCustomerResellerAction` (3 en realidad: 1 lectura + 2 mutaciones). No alteran el conteo de huérfanas.
- **15 restantes NO se tocan**: 2 proveedores (dueño `specs/admin-proveedores`), 13 antifraude/settings (dueños `specs/antifraude` / `specs/admin-proveedores`).

---

## D) Pricing revendedor — reconciliación (evidencia)

**Lo que decía `admin-real`:** el rol `reseller` habilita los slots `price_reseller_*`; `reseller_discount_pct` **no** participa y `order_items` lo inserta en `0` (`spec.md` §1.8, D19, §6.2, §12.2).

**Lo que verifica el repo:**

| Fuente | Qué dice | Evidencia |
|---|---|---|
| `src/features/product-detail/lib/price-resolver.ts` | Audiencia `reseller` ⇔ `session.role === "reseller"`; slots separados `price_reseller_{BOB,USD}` | `:44-67` |
| `main` `src/features/checkout/lib/create-order.ts` | Inserta `reseller_discount_pct = 0` fijo | `:353` |
| `specs/checkout/spec.md` (enmienda A-5/A-6) | `reseller_discount_pct` se aplica **solo** a audiencia reseller; `unit_price = list_price × (1 − pct/100)`; snapshot en `order_items` | `:8,50-51,65-70`; AC-PRECIOS-5 |
| `specs/admin-proveedores/spec.md` (sellado en `main`) | AC-PRECIOS-5: la orden aplica `store_settings.reseller_discount_pct` sobre el precio resuelto del slot y guarda snapshot; customer = 0 | `:370` |
| Rama `feat/admin-proveedores` | `create-order.ts` lee settings (`:126`), aplica `applyDiscountPct` (`:307`) y snapshotea (`:377-394`); test `create-order.test.ts:307` | verificado en `/root/proyectos/playnex-apply-admin-proveedores` |
| `specs/catalogo/spec.md` | `reseller_discount_pct` **fuera del resolver**; se aplica en el pedido (`specs/checkout`) | `:82,93,132` |

**Modelo consistente elegido (Modelo B):**

```
audiencia = session?.role === "reseller" ? "reseller" : "client"   // sin sesión = client
precio_lista = resolver(slot de la audiencia)                     // client_* o reseller_*
unit_price = audiencia === "reseller"
  ? redondeo2(precio_lista × (1 − store_settings.reseller_discount_pct/100))
  : precio_lista
order_items.list_price = precio_lista
order_items.reseller_discount_pct = audiencia === "reseller" ? setting : 0
```

- **No es “pct en lugar de slots”**: es slot base **+** pct global, tal como quedó sellado en `specs/admin-proveedores` y en la enmienda de `specs/checkout`.
- **Qué spec cambia:** `specs/admin-core` (este split) **corrige** el texto heredado de `admin-real` (§1.8/D19/§6.2/§12.2). `specs/checkout` y `specs/admin-proveedores` **no cambian**: son los dueños del modelo. `specs/catalogo` tampoco cambia.
- **Dependencia de código:** `main` todavía tiene el `0` fijo; el modelo se activa al mergear/aplicar `feat/admin-proveedores` (AC-PRECIOS-5). El apply de `admin-core` **no** reimplementa el pct; solo habilita el rol y deja la audiencia correcta. Si la rama no está mergeada, el AC de snapshot queda bloqueado y se declara.

---

## E) Filtros, paginación y EXPLAIN

| Lista | Shape | Índice | Medición (benchmark `admin-real` §9.3) |
|---|---|---|---|
| Productos | offset, `q` (title/slug), `status`, `category` (`all/none/uuid`) | `ix_products_category` para filtro; sin índice nuevo | Página 1: 5,5 ms; offset 9k: 7,2 ms; filtro: 3,8 ms; búsqueda: 6,7 ms |
| Clientes | keyset `(created_at DESC, id)` + `q`/`role`/`status`, `limit 25` | `ix_users_created_at_id` (existe) | Página 1: 0,08 ms; filtro: 0,07 ms; `spent*` lateral: 1,1 ms; búsqueda sin match 20k: 15,7 ms |
| FX historial | `ORDER BY created_at DESC, id DESC LIMIT 20` | índice de `exchange_rates` existente | n/a (20 filas) |

**Conclusión:** Parte A **no agrega índices**. La evidencia se re-mide en apply y se registra.

---

## F) Riesgo y tests actuales

| Flujo | Nivel actual | Requerido |
|---|---|---|
| Backend catálogo A1–A4/A-FX | **3** (`tests/catalogo/admin-catalog.test.ts`) | 3 |
| UI productos/clientes | **0** (no existe) | 3 en mutaciones, 2 en listados |
| Lectura de clientes + masking | **0** | 3 (PII/IDOR) |
| Moderación (status/reseller) | **0** (no existe) | 3 + concurrencia + mutation admin |
| `fxFreshness` | **0** | 2 (unit puro, bordes 24h/72h) |
| Pricing audiencia/snapshot | **3 parcial** en `feat/admin-proveedores` (AC-PRECIOS-5) | 3 + AC de audiencia anónima |

**Deuda principal:** la UI no tiene tests. Se cubre con build + revisión + recorrido manual (D16 heredada), declarado.

---

## G) Patrón del proyecto a respetar

- RSC hace authz + lectura; isla cliente maneja filtros/acciones (`admin-pedidos`, `admin-conversaciones`).
- Toda mutación pasa por `runAdminMutation` (sesión → admin → rate limit → Zod → TX + `audit_log` → invalidar caché); toda lectura admin por `runAdminRead`.
- `numeric` viaja como string; fechas ISO; DTOs con allowlist.
- Errores: `toActionError`; UI mapea `code` + `correlationId`; **nunca** `detail`.
- `force-dynamic` en páginas con sesión; `src/lib/**` no importa `src/features/**`.

---

## Flujos conectados (contrato de salida)

| Flujo | ¿Se toca? | Test hoy | Nivel |
|---|---|---|---|
| `listProducts`/`listVariants`/`listCategories` | **Sí** (filtros/DTO) | Sí (backend) | 3 / 3 |
| 12 actions de catálogo | **Sí** (las invoca la isla) | Sí | 3 / 3 |
| `publishFxRate`/`listFxRates` | **Sí** (tarjeta FX) | Sí | 3 / 3 |
| `resolveUnitPrice`/`audienceFor` | **Sí** (audiencia reseller) | Sí (storefront/checkout) | 3 / 3 |
| `createOrder` (`reseller_discount_pct`) | **Sí** (modelo B) | Sí en `feat/admin-proveedores` | 3 / 3 (pendiente merge) |
| `evaluateSessionRow` / `revokeAllSessions` | **Sí** (moderación) | Sí | 3 / 3 |
| `maskEmail` | **Sí** (extracción) | No (nuevo unit) | 0 / 2 |
| `users` (tabla) | **Sí** (lectura nueva) | **No** | 0 / 3 |

> **Candidato #1 a romperse en silencio:** el listado de clientes (no tiene query ni test; expone PII y su mutación es autorización). Le sigue la audiencia de precio: si la isla o el checkout aceptan una audiencia del cliente, un anónimo vería precio de revendedor.

---

## Deuda visible (para que el dev decida, no se escribe acá)

1. UI sin tests de productos/clientes (nivel 0).
2. `reseller_discount_pct` en `main` sigue en `0` hasta mergear `feat/admin-proveedores`; sin eso, el rol `reseller` solo cambia de slots.
3. Búsqueda de clientes sin match ~15,7 ms a 20k; trigram = v1.1.
4. Rate limit en memoria (C-3); multi-instancia lo evade.
5. `spentBob`/`spentUsd` (Should) puede ser caro a 100k pedidos; se mide.
6. `ix_orders_admin_keyset` sigue fuera (dueño `specs/admin` G-5).

---

## NO VERIFICADO

- Volumen real de `users` (benchmark 20k sintético; el dev solo declaró 100k pedidos / 1k variantes).
- Si el dev quiere mostrar “desde” con FX en la lista de productos (hoy se omite por Anti-invención).
- Si `feat/admin-proveedores` se mergea antes del apply de `admin-core` (bloquea el AC de snapshot).
```

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
