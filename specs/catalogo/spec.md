# Spec — Catálogo y precios (PlayNexStore)

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- Precio unitario SQL `unit_price` + rol (guest/customer/reseller): tocado, sin tests hoy → **se cubre con suite integración Postgres efímero + mutation (L1)**
- Promo ventana (`discount_*`): tocado, sin tests → **se cubre con reloj congelable (L1 segundo eje tiempo)**
- PDP slug / disponibilidad / input_schema paint: tocado, sin tests precio SQL ni slug → **se cubre con caracterización + AC L4 nivel 2**
- `store_settings` write → siguiente lectura precio: tocado, sin tests → **se cubre con AC A4 + regresión L1**
- Admin CRUD categorías/productos/variantes: tocado, sin persistencia testeada → **se cubre con nivel 2 + BFLA/mass assignment (A1–A3)**
- `v_variant_availability`: tocado, sin tests → **se cubre en L2/L4 (is_available)**
- Caché fuga guest↔reseller: tocado, sin tests → **se cubre con AC rechazo HTML (L1/caché)**
- `canAccessAdmin` / sesión admin real: tocado al dejar de ser mock → **se cubre con BFLA en A1–A4; BLOQUEA apply hasta que fase Acceso (`specs/acceso/`) entregue sesión/roles en main**
- `input_schema` Zod server-only: tocado, Zod **no** en deps → **🛑 chore Zod aparte** — tests del validador cuando Zod esté en `main`

## Problema

La tienda y el admin de catálogo viven sobre mocks (`data/shop-home`, `data/product-detail`, `data/admin`). El precio se calcula en cliente (`effectiveUnitPriceCentavos`, `PriceBreakdown`) en USD, mientras el schema ya define `unit_price(...)` en SQL (Bs), roles, promo por ventana, piso de margen y `v_variant_availability`. Outcome de esta feature: **conectar lectura de tienda y CRUD admin a BD real**, con precios correctos por rol **solo** desde SQL, sin cablear carrito/checkout ni Vemper.

## Outcome

1. Guest/customer/reseller ven el mismo número que produce `unit_price()` con los argumentos correctos (promo vigente, `reseller_pct`, `cost_bob`, `min_margin_pct`, `step`).
2. Listados y PDP leen SQL (paginados, filtrados, sin hidden/deleted/disabled).
3. Admin puede CRUD categorías/productos/variantes y editar los 3 settings de precio, con authz server-side + audit + rate limit de mutación.
4. Front **nunca** recalcula descuentos ni márgenes; DTO público no filtra costo/proveedor/margen.

## Scope (MoSCoW)

### Must — slices

| Slice | Qué |
|---|---|
| **L1** | Lectura precio (sin página): DAL/repo llama `unit_price()` SQL; DTO público limpio; filtros de visibilidad; tests integración + mutation + segundo eje |
| **L2** | `/catalogo` lista paginada servidor, precio L1, `is_available` de `v_variant_availability`, cover `public_id` Cloudinary, vacío/error RFC 9457, UI conformidad |
| **L3** | `/categoria/[slug]` misma lista filtrada; categoría hidden/deleted → 404; conservar redirect `/categorias`→`/categoria` |
| **L4** | `/productos/[slug]` (migrar desde `[id]`): variantes, precio por rol, disponibilidad, imágenes, `input_schema`→mapper→`RequiredFieldsForm`, CTA **sin** checkout; cards linkean por slug |
| **L5** | Home: solo sección productos (`is_featured`, tope 8, activos no borrados). Hero/why/payments/header/footer siguen fixture. Sin `page_versions` |
| **A1** | Admin categorías: CRUD soft-delete, `public_id` imagen, authz admin server-side cada action, `audit_log`, rate limit mutación, lista paginada server, reusar `DataTable` |
| **A2** | Admin productos: igual + insertar `public_id` y cover. **SIN** upload widget. **SIN** borrar `product_images` |
| **A3** | Admin variantes: `own_stock\|manual_chat`, `fixed`, `list_price` manual Bs, costo opcional solo BOB, descuento+fechas, `is_enabled`, `input_schema` v1; rechaza `provider_*`, commission, costo USD, `number`/`select`. `own_stock` sin stock → no disponible en tienda. Audit |
| **A4** | `store_settings`: solo `reseller_discount_pct`, `min_margin_pct`, `price_rounding_step`. TX + audit before/after. Siguiente lectura refleja. SIN commission UI, SIN `exchange_rates` |

### Must — precios / roles

- Única fuente de importe: `unit_price(list_price, promo_pct, reseller_pct, cost_bob, min_margin_pct, step)` en SQL.
- Front no calcula precio (eliminar/evitar uso de `effectiveUnitPriceCentavos` para descuentos; display recibe monto ya resuelto en Bs).
- Todo en **Bs**. No llamar `list_price_from_cost`.
- `guest` ≡ `customer` → `reseller_pct = 0`. `reseller` → `store_settings.reseller_discount_pct`.
- Promo: `promo_pct = discount_pct` solo si ahora ∈ `[discount_starts_at, discount_ends_at]`; si no, `0`.
- Piso siempre: `greatest(precio_descuento_redondeado, piso_margen)`.
- `reseller_price_override` **ignorado** (columna presente, sin uso).

### Must — caché (de explore)

- Ninguna función que llame `unit_price` o devuelva importe lleva `'use cache'`.
- Shell/media (texto, imágenes por `public_id`) pueden cachearse **sin** montos.
- **PriceSlot** = Server Component dinámico (rol del request → SQL); si el padre cachea, PriceSlot va en `<Suspense>` propio.
- Criterio de rechazo: HTML/caché de invitado **no** contiene precio reseller.

### Should

- Invalidación por tags de catálogo/producto en mutaciones admin; settings → siguiente lectura dinámica (no reescribe `list_price`).
- `data-testid` estables en listados, PDP precio, admin forms.
- Fixtures en `/data` alineados a shape de DTO (null donde el origen no da certeza).

### Could

- Prefetch de siguiente página de catálogo.
- Empty states ilustrados más allá del mínimo RFC/UI.

### Won't

- Carrito / checkout cableado (CTA PDP noop o sin submit de compra).
- Sync Vemper / filas `provider_*` / `price_mode=commission`.
- UI `default_commission_pct` / `exchange_rates`.
- Recálculo `list_price` / llamada a `list_price_from_cost`.
- Carga de stock masiva.
- `page_versions` / CMS home.
- Borrar imágenes / job Cloudinary delete.
- `ALTER` schema / migraciones nuevas de esquema.
- Hard delete (solo `deleted_at`).
- Upload widget Cloudinary en admin.
- Redirect automático `/productos/[id]` → slug (ids fixture quedan; links internos usan slug).
- Header nav de categorías desde BD (sigue fixture).

## Defaults abiertos (si el DEV no los corrige en checkpoint)

| Tema | Default |
|---|---|
| Soft-delete | `deleted_at` set; hard delete no |
| Imagen | Registrar `public_id` (+ cover); sin upload SDK ni borrado |
| Ruta PDP | Nueva `[slug]`; sin redirect desde `[id]` |
| Header categorías | Fixture |

## Disposición de flujos conectados (desde explore.md)

| Flujo | Disposición | Evidencia / plan de test |
|---|---|---|
| Home destacados (`ShopHomePage` / `ProductsSection` / `ProductCard`) | **EN SCOPE** (L5) | AC L5 + test nivel 2 (happy: ≤8 featured activos; borde: sin deleted/hidden; error sección) |
| `/catalogo` + filtros (`CategoryListingClient`) | **EN SCOPE** (L2) | AC L2 + caracterización de filtros existentes **antes** de cablear SQL si el smoke actual no fija shape de precio |
| `/categoria/[slug]` | **EN SCOPE** (L3) | AC L3 + 404 categoría hidden/deleted |
| PDP `[id]`→`[slug]` | **EN SCOPE** (L4) | AC L4; precio = L1; links cards → slug |
| Precio `unit_price` + rol | **EN SCOPE** (L1) | Nivel 3 + segundo eje + mutation |
| Promo ventana | **EN SCOPE** (L1) | Reloj congelable |
| `store_settings` (3 campos) | **EN SCOPE** (A4 + L1) | TX+audit; lectura refleja |
| Admin CRUD cat/prod/var | **EN SCOPE** (A1–A3) | Nivel 2 + BFLA + mass assignment |
| `input_schema` Zod + mapper | **EN SCOPE** (A3/L4) | Tests validador **cuando Zod esté en deps**; mapper unit; paint PDP |
| `v_variant_availability` | **EN SCOPE** (L2/L4/A3) | `is_available` en list/PDP; own_stock sin stock → no disponible |
| `canAccessAdmin` / sesión admin | **EN SCOPE** (A1–A4) | BFLA 401/403; **depende Acceso** (`specs/acceso/`) |
| Carrito / checkout / OrderSummary | **FUERA DE SCOPE / no afectado** | No se cablea CTA compra; no se edita `OrderSummary` ni totals de checkout; precio SQL no se inyecta en carrito este ciclo |
| `list_price_from_cost` / commission / FX / Vemper | **FUERA DE SCOPE / no afectado** | Cero llamadas; UI no expone; validador rechaza commission/provider/USD |
| `page_versions` / CMS | **FUERA DE SCOPE / no afectado** | L5 solo toca sección productos; hero/footer siguen fixture |
| Cloudinary delete / carga stock | **FUERA DE SCOPE / no afectado** | A2 veda borrar `product_images`; sin job delete |

## Contrato `input_schema` v1

> Manda sobre el mock `RequiredField`. El mapper adapta a props actuales del form (`id` ← `key`, `inputType` ← `type`, etc.) **sin renombrar** `RequiredFieldsForm`.

Array JSON ≤ **6** objetos. Cada objeto:

| Campo | Regla |
|---|---|
| `key` | `^[a-z][a-z0-9_]{0,31}$`; único por variante |
| `label` | string ≤ 80 |
| `type` | `text` \| `email` \| `textarea` |
| `required` | boolean |
| `placeholder` | opcional, string |
| `help` | opcional, string |
| `pattern` | opcional, ≤ 100 chars |
| `maxLength` | **obligatorio**; tope 200; si `textarea` tope 1000 |

- `number` / `select`: el validador admin **rechaza** hasta que exista componente UI aprobado.
- Un schema Zod **server-only** valida: (1) save admin de variante, (2) futuro `input_data` de Checkout (este ciclo no cablea checkout).
- Zod **no** está en `package.json` dependencies hoy → ver 🛑 abajo.

## Criterios de aceptación (verificables)

### L1 — Lectura precio (nivel 3 — dinero)

**Funcionales**

1. El módulo de lectura (DAL/repo `server-only`) invoca la función SQL `unit_price` con: `list_price`, `promo_pct` (ventana), `reseller_pct` (0 o settings), `cost_bob`, `min_margin_pct`, `price_rounding_step`.
2. El DTO público de producto/variante/listado **no** incluye: columnas proveedor, costo, margen, errores de proveedor, `reseller_price_override`.
3. No se listan ni se resuelven: `hidden`, `is_enabled=false`, filas con `deleted_at` no null (producto/categoría/variante según corresponda).
4. Ningún archivo bajo el mutate set de precio contiene la directiva `'use cache'`.
5. Guest y customer producen el **mismo** `unit_price` numérico; reseller produce valor distinto cuando `reseller_discount_pct > 0` y el piso no lo aplasta.
6. `reseller_price_override` no altera el resultado (ignorado en la query/args).

**Tests integración — Postgres efímero + función SQL real** (test-infra: Docker local del proyecto, migraciones reales, no QA):

| # | Caso | Assert |
|---|---|---|
| T1 | Redondeo | Resultado = redondeo **hacia arriba** al `step` |
| T2 | Promo fuera de ventana | `promo_pct` efectivo 0 (reloj congelado fuera de `[starts, ends]`) |
| T3 | Promo + reseller | Multiplicación acumulada como el SQL: `(1 - promo/100) * (1 - reseller/100)` luego step/piso |
| T4 | Piso gana | Si el descuento bajaría de `cost_bob * (1 + min_margin/100)` (con step), gana el piso |
| T5 | Audiencias | guest ≡ customer; reseller ≠ guest cuando el descuento aplica |
| T6 | Override | Cambiar `reseller_price_override` no cambia el precio leído |
| T7 | Visibilidad | Producto oculto / variante `is_enabled=false` / `deleted_at` → no aparece en lectura de catálogo |

**Segundo eje (nivel 3) — declarar y cubrir**

| Señal | Estado | Criterio de test |
|---|---|---|
| Concurrencia | **Ausente** en lectura de precio (request-driven, sin dedup/saldo) | Declarado: sin test de N-en-paralelo para L1 lectura |
| Cruza un contrato | **Presente** (DTO precio front↔DAL) | Contract/parity: consumer del DTO compara campos públicos contra shape acordado; cero campos sensibles |
| Depende del tiempo | **Presente** (ventana promo) | Reloj inyectable/congelable; T2 y un caso “dentro de ventana” con `promo_pct > 0` |
| Muta invariante de dinero | **Presente** | Property o asserts parametrizados: `precio >= piso_margen` (cuando hay `cost_bob`); guest HTML/DTO ≠ precio reseller |

**Mutation (Stryker)**

8. Stryker muta el **TypeScript que elige/arma los argumentos** de `unit_price` (selector de rol, ventana promo, lectura de settings). **Prohibido** reimplementar una segunda fórmula de precio en TS “para testear”.
9. Mutantes vivos en ese selector de args = ❌ de verify (umbrales/skill mutation-testing; módulo acotado, no `src/**`).

**Caché**

10. Test/assert de rechazo: respuesta HTML (o payload RSC inspeccionable) de sesión **guest** no contiene el importe reseller de un fixture donde reseller < guest.

### L2 — `/catalogo` (nivel 2)

11. Lista paginada en servidor (nunca “traer todo y filtrar en cliente” sobre la colección de catálogo).
12. Cada ítem expone precio resuelto por L1 (Bs) + `is_available` desde `v_variant_availability` + cover vía `public_id` Cloudinary (URL desde config env; sin SDK obligatorio si se construye URL estable).
13. Estado vacío y error de carga: contrato RFC 9457 / `{ ok:false, error:{ code, correlationId } }` en Actions/handlers; UI muestra empty o error de sección con reintento — sin stack ni internos.
14. UI en modo **conformidad**: solo tokens existentes (`globals.css`). Token nuevo necesario → **PARAR** y pedir (no inventar hex/token).
15. Tests: happy path listado + error + bordes (página vacía, página fuera de rango / sin resultados de filtro). Fixture de volumen **≥ 20** ítems para paginación (topology sin filas reales → tamaño de fixture declarado, no cifra de prod).

### L3 — `/categoria/[slug]` (nivel 2)

16. Misma semántica de lista que L2, filtrada por categoría del slug.
17. Categoría `hidden` o con `deleted_at` → **404** (página not-found), no lista vacía fingida.
18. Redirect legacy `/categorias/[slug]` → `/categoria/[slug]` se conserva.
19. Tests: happy + 404 hidden/deleted + redirect.

### L4 — `/productos/[slug]` (nivel 2 + precio L1)

20. Ruta canónica por `slug` (migración desde `[id]`); `generateStaticParams` no prerenderiza precios por audiencia.
21. Muestra variantes habilitadas, precio L1 por rol, disponibilidad, imágenes (`public_id`), y pinta `input_schema` v1 vía mapper → `RequiredFieldsForm`.
22. CTA de compra **no** inicia checkout/carrito (noop o deshabilitado según UI existente — sin wire).
23. `ProductCard` y links internos de catálogo/home usan `/productos/{slug}`, no id.
24. Sin redirect obligatorio desde `/productos/[id]`.
25. Tests: happy PDP slug + borde variante disabled ausente + error/404 slug inexistente; precio coherente con L1 para el rol del request.

### L5 — Home productos (nivel 2)

26. Sección productos: solo `is_featured`, máximo **8**, activos, no borrados, no hidden; precio L1.
27. Hero, why, payments, header, footer: **siguen fixture** (`shopHomeMocks` u origen actual).
28. Cero lectura/escritura de `page_versions` / `storefront_pages` en este slice.
29. Tests: tope 8 + exclusión deleted/hidden + no-featured fuera.

### A1 — Admin categorías (nivel 2 + seguridad)

30. CRUD con soft-delete (`deleted_at`); lista paginada server; reutiliza `DataTable`.
31. Imagen = campo `public_id` (sin upload widget).
32. Cada Server Action/mutation: authz **admin** server-side (no solo `AdminGuard` cliente).
33. Escritura en `audit_log` (quién, qué, before/after o equivalente schema).
34. Rate limit en mutación (429 + `Retry-After` cuando aplique el control).
35. Tests seguridad: sin token → **401**; rol no-admin → **403** (BFLA); mass assignment de campos no allowlistados ignorados.
36. Tests funcionales: create/update/soft-delete + listado paginado.

### A2 — Admin productos (nivel 2 + seguridad)

37. Mismo piso authz/audit/rate-limit/allowlist que A1.
38. Alta/edición registra `public_id` de imágenes y cover.
39. **No** hay upload widget Cloudinary en UI.
40. **No** se borran filas `product_images` ni se dispara delete remoto (deuda job Base).
41. Tests: BFLA + mass assignment + soft-delete; intento de borrar imagen = no-op o endpoint ausente (assert).

### A3 — Admin variantes (nivel 2 + seguridad; mutation si toca selector de args)

42. Solo `fulfillment`/`stock` modes permitidos en fase: `own_stock` \| `manual_chat`; `price_mode = fixed`; `list_price` manual en Bs.
43. Costo opcional **solo** `cost_currency = BOB` (sin ALTER; validador rechaza USD).
44. Descuento: `discount_pct` + `discount_starts_at` / `discount_ends_at`.
45. `is_enabled`; `input_schema` validado con contrato v1.
46. Rechaza en frontera: `provider_*`, commission, costo USD, `type` `number`\|`select` en schema.
47. Variante `own_stock` sin stock → `is_available` false en tienda (vía view/lectura).
48. Audit en mutaciones.
49. Tests: validaciones de rechazo + BFLA + mass assignment; si el save escribe campos que alimentan args de `unit_price`, el selector de args queda bajo mutate set de L1/A3.

### A4 — `store_settings` (nivel 2; impacto dinero → regresión L1)

50. UI/action edita **solo** `reseller_discount_pct`, `min_margin_pct`, `price_rounding_step`.
51. Persistencia en **una TX** + `audit_log` con before/after.
52. Tras commit, la **siguiente** lectura de precio (L1) refleja los nuevos valores (sin reescribir `list_price` de variantes).
53. SIN UI de commission; SIN `exchange_rates`.
54. Tests: happy update + allowlist (campo extra ignorado) + BFLA + regresión T5/T1 tras cambiar step/margen/reseller%.

### Escala de testing (resumen)

| Slice | Nivel | Extras |
|---|---|---|
| L1 | **3** | Integración PG efímero, segundo eje (tiempo, contrato DTO, invariante piso/audiencia), Stryker sobre selector de args |
| L2–L5 | **2** | Happy + error + bordes UI/listas |
| A1–A4 | **2** + seguridad | BFLA/mass assignment; A3/A4 → mutation donde toquen selector de args |

### Propiedades del cambio (criterios derivados)

| Propiedad explore | Criterio |
|---|---|
| Recurrente | **No aplica** (request-driven; jobs vacíos en topology) |
| Consumidor externo | **No aplica** (solo tienda+admin propios; sin API partner) |
| Volumen que crece | Tests de listado (L2/L3/A1 lista) con fixture **≥ 20** filas; topology sin conteo real → no se inventa p95 prod; presupuesto endpoint default topology (p95 ≤ 500 ms) queda como meta observacional post-seed, no gate inventado |

## Seguridad situacional (esta feature)

| Señal | Control exigido en AC |
|---|---|
| Mutaciones admin | Authz rol admin server-side; allowlist; audit_log |
| Precio | Valor crítico solo servidor (L1) |
| Actions/API catálogo | Rate limit en mutaciones admin; lecturas públicas según implementación (si nacen Route Handlers públicos, rate limit) |
| Sesión cookies (cuando Acceso entregue) | CSRF / SameSite — **depende Acceso**; si apply arranca sin cookies reales, documentar stub y no fingir CSRF cerrado |
| Mass assignment / BFLA | Tests A1–A4 |

## 🛑 Pedido incompleto — deudas explícitas (no tapar)

```
🛑 El pedido tal cual deja deuda:
1. Vemper: commission + FX UI + recálculo TX list_price / list_price_from_cost (incluye costo USD).
   - Costo si seguimos así: admin no puede operar variantes commission; list_price manual only.
   - Para cerrarlo: ciclo Vemper dedicado con ALTER/UI/TX.
2. Zod — **chore aparte** (no es Base ni Catálogo).
   - Costo: input_schema v1 no se valida con Zod hasta que el chore esté en `main`.
   - Para cerrarlo: merge del chore Zod → schema server-only compartido admin + checkout futuro.
3. Gate sdd.paths.json sin globs de catálogo/productos/shop-home.
   - Costo: commits de catálogo pueden pasar sin spec aprobada salvo otras señales.
   - Para cerrarlo: otra sesión edita .cursor/sdd.paths.json (esta sesión NO toca .cursor/).
4. Dependencia **Acceso** (`specs/acceso/`): DAL/pool + sesión + roles server.
   - **No es Base** — Base declara auth/DAL fuera de alcance.
   - Costo: sin Acceso en `main` no hay precio por rol ni authz admin real.
   - Para cerrarlo: merge Acceso; si al apply no están, **PARAR** — no inventar pool ni auth mock “prod”.
5. Job Cloudinary delete (deuda de Base → Catálogo).
   - Costo: imágenes huérfanas posibles; esta fase veda borrar product_images.
   - Para cerrarlo: job dedicado; no absorber en el apply de catálogo hasta que exista.

¿Lo cerramos bien (Acceso + Zod en main + globs), o lo dejamos como deuda explícita?
```

**Default de esta spec si el DEV no responde ítem por ítem:** las cinco quedan como **deuda explícita aceptada** para archivar el ciclo de catálogo, con el **Apply gate** de abajo.

### Decisión DEV 2026-12-02 — esperar Acceso + Zod (no absorber)

Corrección explícita del DEV:

- **DAL, sesión y roles** los entrega la fase **Acceso** (`specs/acceso/`), en planificación en otra sesión. **No** vienen de Base.
- **Zod** llega por un **chore aparte**.
- Catálogo **sigue parado** hasta que **Acceso y Zod estén en `main`**.
- Esta sesión: **sin tocar `src/` ni `package.json`**.

| Deuda | Resolución |
|---|---|
| **#2 Zod** | **Espera** chore Zod en `main`. Apply **no** añade Zod ni toca `package.json`. |
| **#4 DAL/sesión/roles** | **Espera** fase Acceso en `main`. Apply **no** inventa pool ni auth. Sin P2 verde → **STOP**. |
| **#1 Vemper, #3 globs, #5 Cloudinary delete** | Siguen **deuda explícita**. |

## Apply gate (obligatorio)

`sdd-apply` **NO arranca** hasta:

1. OK explícito del DEV a esta `spec.md` (`sdd-gate.mjs approve specs/catalogo`), y
2. **Acceso** (DAL + sesión + roles) **y** chore **Zod** en `main`.

**Estado 2026-12-02:** (1) cumplido. (2) **PENDIENTE** — apply **parado**. Sin tocar `src/` ni `package.json`.

## Paths en scope

- `src/features/shop-home/**`
- `src/features/category-listing/**`
- `src/features/product-detail/**`
- `src/features/admin/**`
- `src/app/(shop)/page.tsx`
- `src/app/(shop)/catalogo/**`
- `src/app/(shop)/categoria/**`
- `src/app/(shop)/categorias/**`
- `src/app/(shop)/productos/**`
- `src/app/(admin)/admin/productos/**`
- `src/app/(admin)/admin/categorias/**`
- `src/app/(admin)/admin/configuracion/**`
- `data/shop-home.ts`
- `data/shop-home.types.ts`
- `data/product-detail.ts`
- `data/product-detail.types.ts`
- `data/admin.ts`
- `data/admin.types.ts`
- `specs/catalogo/**`

> Nota: módulos `server-only` de lectura precio / actions nacen bajo los feature folders anteriores (Rule of Three). Si apply introduce un path DAL compartido nuevo fuera de estos globs, **actualizar esta sección antes del commit** (si no, el gate rechaza).

## Errores (error-contract)

- Route Handlers: `application/problem+json` RFC 9457 con `code` + `correlationId`.
- Server Actions: `{ ok: false, error: { code, correlationId, fields? } }`.
- Éxito listas: `{ data, meta }` con paginación en `meta`.
- UI: catálogo de `code` → mensaje; empty/error de sección; 404 recurso con salida al listado; sin filtrar nombres de tabla/proveedor en `detail`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314


📚 Referencias cargadas: [constitution-codigo.mdc, constitution-fases.mdc, specs/catalogo/explore.md, database/schema/schema.sql (unit_price), database/runtime/topology.md, error-contract/SKILL.md, mutation-testing/SKILL.md, test-infra/SKILL.md, nextjs-reference/references/cache-render.md (vía explore), frontend-reference (conformidad/tokens, vía explore)]

Aprobado por dev: 2026-12-02 sha256:948e2a43cafc
