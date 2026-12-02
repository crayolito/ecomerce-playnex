# Design — Catálogo y precios (PlayNexStore)

> Feature: `catalogo` · Artefacto: `design.md`  
> Fuentes: `explore.md` + `spec.md` (aprobación formal de gate **PENDIENTE**)  
> Propose: omitido (dirección cerrada).  
> Aprobado por DEV: **PENDIENTE** (checkpoint)

---

## ADR: no aplica (puerta de doble sentido)

- **Código/UI:** reversible con revert de PR.
- **Sin consumidor externo** de contrato HTTP versionado (solo tienda + admin propios).
- **Sin componente de runtime nuevo** (cola, cache externo, realtime, scheduler): se usa `cacheComponents` ya habilitado + `'use cache'` / Suspense de Next 16.
- Persistencia admin (filas + soft-delete) es efecto de negocio esperado, no decisión arquitectónica de un solo sentido.

No se crea ADR en `decisions/`.

---

## 1. Capas afectadas (sin Clean Architecture forzada)

Seguir patrones del repo: **feature folders** + pages thin + `server-only` en datos. Dependencias **hacia adentro**: presentación → actions/use-cases → data/repos → pool/sesión de **Acceso**. Nunca al revés.

| Capa | Rol | Paths propuestos (apply) |
|---|---|---|
| **Pages RSC** | Orquestan Suspense, params, shell vs PriceSlot | `src/app/(shop)/page.tsx`, `catalogo/page.tsx`, `categoria/[slug]/page.tsx`, `productos/[slug]/page.tsx` (nueva; reemplaza `[id]`), `categorias/[slug]` redirect legacy; admin: `admin/productos`, `admin/categorias`, `admin/configuracion` |
| **Presentación shop** | Componentes existentes; props = DTO público | `src/features/shop-home/**`, `category-listing/**`, `product-detail/**` |
| **Presentación admin** | Reusar `DataTable`, drawers, placeholders → forms | `src/features/admin/**` |
| **Controller (Actions)** | `'use server'`: validar frontera, authz, rate limit, llamar use-case, mapear error RFC / `{ ok, error }` | `src/features/admin/actions/*.ts` (categorías, productos, variantes, settings); lecturas shop preferir DAL directo desde RSC (sin hop `/api`) |
| **Use-case / orquestación** | Límite TX, allowlist escritura, auditoría; **no** recibe `Request`/`Response` | `src/features/admin/lib/*-mutations.ts` (o `use-cases.ts` por entidad si crece) |
| **DAL / repos `server-only`** | Queries SQL, `unit_price(...)`, joins a `v_variant_availability`, mapeo fila→DTO | `src/features/shop-home/data.ts`, `category-listing/data.ts`, `product-detail/data.ts` (Rule of Three); si 3+ features comparten misma entidad → promover a módulo compartido **solo entonces** (actualizar paths en `spec.md` antes del commit) |
| **Precio (selector args)** | Único TS que elige args de `unit_price`; **cero fórmula** | `src/features/product-detail/lib/unit-price-args.ts` (`server-only`) — mutación Stryker acotada acá |
| **input_schema Zod** | Validación frontera admin (+ futuro checkout) | `src/features/product-detail/lib/input-schema.v1.ts` (`import 'server-only'`) — requiere Zod en deps (deuda #2) |
| **Mapper presentación** | `input_schema` → `RequiredField[]` (sin renombrar form) | `src/features/product-detail/lib/map-input-schema-to-required-fields.ts` (puro; usable en server o client) |
| **Media URL** | `public_id` → URL display | `src/features/shop-home/lib/cloudinary-url.ts` (o `product-detail/lib/`); lee `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` (o cloud name env público); **sin** API secret en cliente |
| **Fixtures** | Una sola fuente | `data/shop-home.ts`, `data/product-detail.ts`, `data/admin.ts` (+ types) — alinear shape a DTOs; `null` si el origen no da certeza |

**Dirección de dependencias**

```
app/(shop|admin) pages
  → features/*/components (RSC o 'use client' hoja)
  → features/*/actions ('use server') [solo mutaciones]
  → features/*/lib mutations / unit-price-args
  → features/*/data.ts (server-only) + pool/sesión Acceso
  → PostgreSQL (unit_price, views, audit_log)
```

Client Components (`CategoryListingClient`, `ProductDetailClient`, `AdminProductsView`, …) **nunca** importan `server-only` ni pool. Reciben DTO ya filtrado por props o resultado de Action.

**Precondición Acceso + Zod (DEV 2026-12-02):** pool PG, sesión y roles los entrega la fase **Acceso** (`specs/acceso/`) — **fuera del alcance de Base**. Zod llega por **chore aparte**. Si faltan en `main` → **STOP**. Catálogo no inventa pool, sesión ni deps.

---

## 2. Contratos DTO

### 2.1 Público tienda (allowlist lectura)

Tipos propuestos (nombres ilustrativos; viven junto a data o en `data/*.types.ts` alineados):

**`CatalogProductCardDto`** (listado / home destacados)

| Campo | Origen |
|---|---|
| `slug` | `products.slug` |
| `title` | `products.title` |
| `imageUrl` | cover `product_images.public_id` → URL builder |
| `imageAlt` | title o null |
| `unitPriceBs` | `unit_price(...)` ya resuelto (numeric → number/string decimal estable) |
| `priceKind` | `"fijo"` \| `"desde"` (mínimo entre variantes visibles) |
| `isAvailable` | agregación: alguna variante con `v_variant_availability.is_available` |
| `badge` | opcional / null si no hay certeza en schema → **null** (no inventar) |

**`ProductDetailDto`**

| Campo | Origen |
|---|---|
| `slug`, `title`, `description`, `requirements`, `instructions` | products (allowlist) |
| `images[]` | `{ url, width?, height?, isCover }` desde `public_id` |
| `variants[]` | ver abajo |
| **NUNCA** | `provider_*`, `cost_*`, `margin*`, `commission*`, `failure_reason`, `reseller_price_override`, `list_price` crudo al cliente si implica costo interno — el cliente solo ve `unitPriceBs` resuelto |

**`VariantPublicDto`**

| Campo | Origen |
|---|---|
| `id` | uuid (selección UI; no es secreto) |
| `name` | variantes |
| `unitPriceBs` | SQL `unit_price` |
| `isAvailable` | `v_variant_availability` |
| `inputSchemaPaintReady` | resultado del mapper → `RequiredField[]` **o** raw `input_schema` + mapper en RSC antes de pasar al client |

Preferencia de diseño: **mapper en servidor (RSC/DAL)** → el Client Component recibe `RequiredField[]` paint-ready (menos lógica y cero schema sensible en cliente).

**Campos explícitamente prohibidos en cualquier DTO público:**  
`provider_variant_id`, `provider_*`, `cost_amount`, `cost_currency`, `commission_pct`, `min_margin_pct`, `price_rounding_step`, `reseller_discount_pct` (settings), `reseller_price_override`, `failure_reason`, filas `provider_variants`, `default_commission_pct`.

### 2.2 Admin — allowlist escritura por entidad

| Entidad | Allowlist write | Rechazar / ignorar |
|---|---|---|
| **categories** | `name`, `slug`, `image_public_id`, `position`, `status` (`active`\|`hidden`); soft-delete = set `deleted_at` | hard delete; campos no listados |
| **products** | `category_id`, `title`, `slug`, `description`, `requirements`, `instructions`, `is_featured`, `position`, `status`; imágenes: insert `public_id` (+ `is_cover`, dims opcionales) | borrar `product_images`; upload widget; campos no listados |
| **product_variants** | `name`, `sku`, `fulfillment_type` ∈ `own_stock`\|`manual_chat`, `price_mode=fixed` (fijo en servidor), `list_price`, `cost_amount`+`cost_currency=BOB` opcionales, `discount_pct`, `discount_starts_at`, `discount_ends_at`, `is_enabled`, `input_schema` (Zod v1), `position` | `provider_*`, `commission_pct`, `price_mode=commission`, `fulfillment` provider_*, `cost_currency=USD`, `reseller_price_override`, `number`/`select` en schema |
| **store_settings** | solo `reseller_discount_pct`, `min_margin_pct`, `price_rounding_step` | `default_commission_pct`, `exchange_rates`, umbrales stock/TTL, etc. |

Lectura admin puede incluir costo/list_price (panel privilegiado) tras authz; **nunca** se reutiliza ese shape en shop.

### 2.3 `input_schema` v1

- **Módulo Zod `server-only` (path apply):** `src/features/product-detail/lib/input-schema.v1.ts`  
  - Valida array ≤ 6; reglas de `spec.md` (`key`, `label`, `type` text|email|textarea, `required`, `placeholder?`, `help?`, `pattern?`, `maxLength` obligatorio con topes).  
  - Rechaza `number` / `select`.  
  - Usado en: save variante (A3); futuro `input_data` checkout (**fuera de scope** cableado).
- **Mapper:** `map-input-schema-to-required-fields.ts`  
  - `id` ← `key`; `inputType` ← `type`; `label`, `required`, `placeholder`; `help`/`pattern`/`maxLength` solo si el tipo `RequiredField` actual los soporta — si no, se omiten en paint (no renombrar `RequiredFieldsForm`).
- **Deuda Zod:** si deps no liberadas al apply → STOP o deuda explícita ya en spec (#2); no inventar validador ad-hoc divergente “para salir del paso”.

### 2.4 Versión de contrato

- **Sin bump** de API externa (no hay partner).  
- Cambio de ruta interna `/productos/[id]` → `/productos/[slug]`: breaking para bookmarks por id; **sin redirect** (spec Won't). Links internos migran a slug.  
- DTO mock → DTO SQL: consumidores = este front; se actualizan fixtures/`data` en el mismo ciclo (expand en types, contract test L1).

---

## 3. Precio — flujo único

```
session.role (Acceso)
  → guest | customer  ⇒ reseller_pct = 0
  → reseller          ⇒ reseller_pct = store_settings.reseller_discount_pct
  → (admin en tienda: tratar como customer/guest para display público; no mezclar panel)
promo_pct = discount_pct si now ∈ [starts, ends]; si no, 0
  → SQL: unit_price(list_price, promo_pct, reseller_pct, cost_bob, min_margin_pct, step)
  → map fila → unitPriceBs en DTO
```

Reglas:

1. **Cero fórmula duplicada en TS.** Prohibido reimplementar `greatest` / step / margen en JS.
2. TS solo: **selector de args** + mapeo DTO (`unit-price-args.ts` + query en `data.ts`).
3. `reseller_price_override` **ignorado** (no entra a args).
4. **No** llamar `list_price_from_cost`.
5. Display: adaptar `formatVariantPrice` / `formatPrice` a **Bs** (hoy hardcode USD en mocks) — solo formato, no cálculo de descuento.
6. Retirar uso de `effectiveUnitPriceCentavos` / aritmética promo en `PurchaseBox`, `VariantCard`, `related-products`, `PriceBreakdown` para descuentos: el breakdown multiplica `unitPriceBs * quantity` **solo** como display de línea (importe ya resuelto); no recalcular % promo/reseller.
7. Reloj: inyectable en selector de ventana promo (tests T2 / dentro de ventana).

---

## 4. Caché por ruta (obligatorio)

`cacheComponents: true` ya está. Nada se cachea salvo `'use cache'`. **Ninguna** fn que llame `unit_price` o devuelva importe lleva `'use cache'`.

| Ruta | Shell (texto/media) | Precio | Suspense | Tags / life | Dinámico |
|---|---|---|---|---|---|
| `/` | Hero/why/payments/header/footer = **fixture** (sin `'use cache'` obligatorio). Sección productos: elegible `'use cache'` **solo** para metadatos sin montos (título, slug, imageUrl) **o** dejar toda la sección dinámica si el split complica — preferencia: **cachear card shell sin precio** + PriceSlot | **PriceSlot** dinámico por card/featured | `<Suspense>` por PriceSlot (y por sección productos) | Tag `catalog:home-featured` al cachear shell; invalidar en mutaciones producto featured. `cacheLife` perfil corto (`minutes` / default proyecto) | Precio + sesión |
| `/catalogo` | Listing shell (filtros UI client; grid structure) cacheable **sin** importes | PriceSlot por ítem o franja de precios dinámica | Suspense alrededor del bloque de precios / lista de precios | `catalog:list`; `revalidateTag('catalog:list', profile)` / `updateTag` post-mutación admin | Precio + paginación server |
| `/categoria/[slug]` | Igual que catálogo filtrado; 404 si categoría hidden/deleted (**dinámico o cache miss → notFound**, no cachear 404 de hidden como lista vacía) | PriceSlot | Suspense propio | `catalog:category:{slug}` + `catalog:list` | Precio |
| `/productos/[slug]` | Texto, galería (`public_id`→URL), nombres de variantes **sin** montos: `'use cache'` + tag `catalog:product:{slug}` | **PriceSlot** / variantes con `unitPriceBs`: **dinámico, sin `'use cache'`** | Si el padre cachea, PriceSlot **obligatorio** en `<Suspense>` hermano, no hijo tragado por el cache del padre | `catalog:product:{slug}`; settings **no** reescriben list_price — precio sale en la **siguiente lectura dinámica** | Rol + SQL |

**PriceSlot (contrato de diseño)**

- Server Component **sin** `'use cache'`.
- Lee sesión/rol (Acceso) → arma args → DAL `unit_price` → renderiza monto Bs (o skeleton vía Suspense).
- Props mínimas: ids/slug necesarios para query; **no** recibir `unitPriceBs` precacheado del padre cacheado.

**Invalidación**

- Mutaciones A1–A3: `updateTag` (read-your-writes) y/o `revalidateTag(tag, profile)` con **2º arg obligatorio** (Next 16) sobre tags de list/product/category afectados.
- A4 settings: **no** invalidar list_price; la siguiente hit dinámica de PriceSlot lee settings nuevos.

**Criterio de rechazo — fuga reseller → guest**

- Assert/test: HTML o payload RSC de sesión **guest** **no** contiene el importe reseller de un fixture donde `unit_price` reseller < guest.
- Prohibido cache key compartida entre audiencias para nodos con importe.
- Guest ≡ customer en **número** (`reseller_pct=0`); **nunca** servir entrada cacheada generada bajo sesión reseller a public.

**`generateStaticParams`**

- Por `slug` de productos activos (opcional, SEO). **No** prerenderizar precios por audiencia en estático.

---

## 5. Transacciones

El use-case define el límite; infra (pool Acceso / `withTransaction`) lo implementa.

### A4 — `store_settings`

```
BEGIN
  SELECT … FOR UPDATE / leer fila settings → before jsonb (solo 3 campos allowlist + meta útil)
  UPDATE store_settings SET reseller_discount_pct, min_margin_pct, price_rounding_step, updated_by, updated_at
  INSERT audit_log (actor_type='user', actor_user_id, action, entity_type='store_settings', entity_id, before, after, ip)
COMMIT
```

- **Misma TX.** Fallo a mitad → rollback completo (recovery testeable nivel camino crítico colateral vía A4→L1).
- **Sin** tocar `list_price` de variantes.
- `before` / `after`: jsonb con allowlist de los 3 campos (no volcar fila entera con secretos inexistentes; igual avoid over-share).

### A1–A3 — mutaciones catálogo

```
BEGIN
  write entidad (INSERT/UPDATE o soft-delete: deleted_at = now())
  INSERT audit_log (before/after jsonb allowlist)
COMMIT
```

- Soft-delete únicamente (`deleted_at`); **hard delete fuera de scope**.
- Product images: **INSERT** public_id / cover; **no DELETE** de `product_images`.
- Authz + rate limit **antes** de abrir TX (fail fast); audit **dentro** de la TX del write.
- Sin recálculo `list_price` / `list_price_from_cost`.

### Lecturas L1–L5

- Sin TX de escritura; read committed alcanza. Queries parametrizadas.

---

## 6. Authz / seguridad

| Control | Diseño |
|---|---|
| **Admin cada Action/route** | Al inicio: sesión Acceso → `role === 'admin'`; si no auth → `401` / `{ code: UNAUTHENTICATED }`; si auth no-admin → `403` / `FORBIDDEN`. `canAccessAdmin` / `AdminGuard` = **UI-only**; no sustituyen el check server |
| **Allowlist** | Solo campos de §2.2; mass assignment ignorado (test) |
| **Precio** | Solo servidor; manipulación cliente de `unitPriceBs` no afecta lecturas siguientes ni checkout (checkout fuera de scope) |
| **Rate limit** | Mutaciones admin (A1–A4): backoff por IP + señales de cuenta; `429` + `Retry-After`. Implementación: helper de Acceso o módulo `server-only` compartido si Acceso lo entrega; si no existe al apply → deuda explícita / STOP según gate |
| **Audit** | Toda mutación A1–A4 → `audit_log` (constitución: eventos seguridad/admin) |
| **CSRF** | Depende cookies de sesión Acceso; documentar stub si apply arranca sin cookies reales |
| **Errores** | error-contract §8 |

Tests seguridad mínimos: BFLA 401/403; mass assignment; guest HTML ≠ reseller price.

---

## 7. Rutas y media

### PDP slug

| Antes | Después |
|---|---|
| `src/app/(shop)/productos/[id]/page.tsx` | `src/app/(shop)/productos/[slug]/page.tsx` |
| `ProductCard` → `/productos/${id}` | `/productos/${slug}` |
| `generateStaticParams` por id mock | por slug activo (sin precios) |

- Conservar redirect `/categorias/[slug]` → `/categoria/[slug]`.
- **Sin** redirect `/productos/[id]` → slug (spec).

### Cloudinary display

- Guardar/leer `public_id` (y cover).
- Builder URL: `https://res.cloudinary.com/{cloudName}/image/upload/{transforms?}{public_id}`  
  - `cloudName` desde env **pública** (`NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` o equivalente documentado en `.env.example` en apply).
- **Sin** SDK obligatorio; **sin** API secret / firma en cliente.
- **Sin** delete remoto ni borrado de filas imagen (Won't).

---

## 8. Dependencias Acceso + Zod (no Base)

El diseño **asume** en `main` antes del apply de catálogo:

1. **Fase Acceso** (`specs/acceso/`): pool/client PG `server-only`, sesión server con `role` ∈ `customer` \| `reseller` \| `admin` (guest = sin sesión → pct 0), y (ideal) helper TX + rate-limit + IP para audit.
2. **Chore Zod:** `zod` en `dependencies`.

**Base no entrega** DAL ni auth (fuera de su alcance). Si Acceso o Zod faltan en `main` → **STOP**. Catálogo no inventa pool, sesión ni `package.json`.

Otras deudas (spec): globs `sdd.paths`, Vemper, Cloudinary delete job — no se resuelven en este design.

---

## 9. Flujo feliz + errores de negocio

### Lectura tienda (L1–L5)

| Caso | Resultado | `code` |
|---|---|---|
| Listado OK | `{ data: CatalogProductCardDto[], meta: { page, pageSize, total } }` | — |
| Página vacía / sin resultados filtro | `data: []` + meta; UI empty state | — (no es error) |
| Fallo DAL/infra | Action/handler error; UI sección + reintentar | `CATALOG_UNAVAILABLE` (5xx opaco al usuario) |
| Categoría slug hidden/deleted/inexistente | `notFound()` | HTTP 404 página |
| Producto slug inexistente / no visible | `notFound()` | HTTP 404 |
| Precio OK por rol | PriceSlot renderiza `unitPriceBs` | — |

### Admin mutaciones (A1–A4)

| Caso | HTTP / Action | `code` |
|---|---|---|
| Create/update/soft-delete OK | `{ ok: true, data }` | — |
| Validación Zod / allowlist semántica | 422 / `{ ok:false, error:{ code, fields? } }` | `VALIDATION_FAILED` (+ fields) |
| Variante rechaza provider/commission/USD/number\|select | 422 | `VARIANT_POLICY_VIOLATION` |
| input_schema inválido | 422 | `INPUT_SCHEMA_INVALID` |
| Sin sesión | 401 | `UNAUTHENTICATED` |
| Sesión no admin | 403 | `FORBIDDEN` |
| Rate limit | 429 + `Retry-After` | `RATE_LIMITED` |
| Conflicto slug único | 409 | `SLUG_CONFLICT` |
| Recurso ya deleted / no encontrado | 404 | `NOT_FOUND` |
| Bug / infra | 500 opaco | `INTERNAL_ERROR` |

UI: catálogo `code` → mensaje; empty/error de sección; 404 con salida al listado; sin nombres de tabla/proveedor en `detail`.

---

## 10. UI — lenguaje visual (modo CONFORMIDAD)

- **Modo:** conformidad elevada. UI shop + admin ya existen; **cero** tokens nuevos sin preguntar al DEV.
- **Superficie:** producto (tienda + panel), no landing de marca nueva.
- **Tokens:** solo `src/app/globals.css` (`--color-brand`, `--color-bg`, `--color-surface`, `--color-text`, `--color-muted`, `--color-action`, success/warning/danger, elevaciones / `@theme inline`).
- **Componentes a extender (no reemplazar):**
  - Listados: `CategoryListingClient`, `CategoryProductGrid`, `ProductCard`, `ProductsSection`
  - PDP: `ProductDetailClient`, `PurchaseBox`, `VariantCard`, `RequiredFieldsForm`, `PriceBreakdown` (solo display de importe ya resuelto × qty)
  - Admin: `DataTable`, `AdminDrawer`, views productos; `AdminPlaceholderView` → form settings en configuracion
- **Token faltante:** PARAR y pedir en checkpoint — no hex literales.
- **Estados de interacción** (controles nuevos o cableados: filters, CTA PDP deshabilitado, botones admin save, PriceSlot skeleton):

| Estado | Comportamiento (tokens existentes) |
|---|---|
| default | superficie/texto según componente actual |
| hover | el hover **ya definido** en el componente (leer antes de editar; no regenerar) |
| focus | `focus-visible` outline `action` (patrón `RequiredFieldsForm`) |
| active | press corto &lt; 160ms; sin `transition: all` |
| disabled | CTA compra noop/disabled; opacidad/muted existentes; `aria-disabled` |
| loading | Suspense skeleton / spinner existente admin; PriceSlot fallback en boundary |

- Iconos: set ya usado en shop-home (`CategoryIcon`, etc.); cero emoji-como-icono.
- Moneda display: **Bs** (actualizar formatters; no rediseñar tipografía).

---

## 11. Testing — notas de diseño

| Área | Qué |
|---|---|
| **Stryker** | Mutar **solo** el módulo selector de args `unit-price-args.ts` (rol → pct, ventana promo, lectura settings). Umbrales skill mutation-testing. Mutantes vivos en selector = ❌ verify |
| **Integración PG** | Docker efímero del proyecto + migraciones reales; T1–T7 de `spec.md`; reloj congelable |
| **Contract DTO** | Shape público sin campos sensibles |
| **Caché/audiencia** | Assert HTML guest sin precio reseller |
| **Fixtures** | `/data` o `test/fixtures` — **una** fuente; volumen listado ≥ 20; null sin certeza |
| **A1–A4** | Nivel 2 + BFLA + mass assignment; A4 regresión L1 tras settings |

Segundo eje L1: concurrencia **ausente** (declarado); tiempo + contrato + invariante piso/audiencia **presentes**.

---

## 12. Qué NO se diseña

- Sync Vemper / `provider_*` / `price_mode=commission`
- UI `default_commission_pct` / `exchange_rates` / FX
- Recálculo `list_price` / `list_price_from_cost`
- Checkout submit / carrito cableado / OrderSummary de dinero
- Carga masiva de stock
- Delete imágenes / job Cloudinary delete
- `ALTER` / migraciones de esquema nuevas
- `page_versions` / CMS home
- Header nav categorías desde BD
- Segundo pool/cliente BD
- Clean/DDD completo / capa `domain/` nueva

---

## 13. Orden de implementación sugerido (para `tasks.md`)

1. Gate Acceso (pool + sesión + roles) + Zod en `main` — stop si falta  
2. L1 DAL precio + tests + Stryker args  
3. L2–L3 listados + Cloudinary URL + cache shell/PriceSlot  
4. L4 PDP slug + mapper input_schema paint + retiro cálculo client  
5. L5 home featured  
6. A1→A2→A3→A4 (authz, audit TX, rate limit, settings)

---

## Checkpoint

Diseño listo. **Apply parado** hasta Acceso + Zod en `main` (spec Apply gate).

### Path + decisiones clave

- **Path:** `specs/catalogo/design.md`
- **Caché:** shell/media con tag opcional; **PriceSlot siempre dinámico** sin `'use cache'`; Suspense propio; rechazo fuga guest←reseller testeable.
- **TX:** A4 settings UPDATE + `audit_log` same TX (before/after); A1–A3 write + audit same TX; soft-delete; sin recálculo `list_price`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: [constitution-fases.mdc, constitution-codigo.mdc, specs/catalogo/explore.md, specs/catalogo/spec.md, nextjs-reference/references/rol-por-archivo.md, nextjs-reference/references/cache-render.md, database/SKILL.md + schema/schema.sql (unit_price, store_settings, audit_log, v_variant_availability, product_variants), frontend-reference/SKILL.md, frontend-reference/references/design-language.md (conformidad), error-contract/SKILL.md]
