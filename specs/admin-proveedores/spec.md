# Spec — Admin de proveedores por pantalla (Vemper / ZonaMovie)

> Estado: **PENDIENTE de aprobación del dev**. Este ciclo NO toca `src/**`, no crea migraciones y no
> llama a proveedores. La implementación (apply) va en un ciclo separado, detrás del gate.
> Base: `main` 2026-12-12. Explore: `specs/admin-proveedores/explore.md`.

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- Sync/catálogo/validación/import/auto-import/intervalo/cooldown/margen: tocados y sin test hoy →
  **se cubren con tests nuevos de nivel 3** (no quedan como deuda).
- `v_variant_availability` no tiene test directo → se cubre con test de contrato de la vista.
- Mocks de A-1 (pantalla de catálogo/proveedor) y A-4 (config) **no** entran: son de otra spec.

## Paths en scope

- `src/app/(admin)/admin/proveedores/**`
- `src/features/vemper/**`
- `src/features/admin/**`
- `src/features/product-detail/lib/price-resolver.ts`
- `src/features/product-detail/lib/price-floor.ts`
- `src/features/product-detail/lib/request-prices.ts`
- `src/features/checkout/lib/create-order.ts`
- `src/features/checkout/lib/create-order-money.ts`
- `src/lib/errors/codes.ts`
- `db/migrations/*.sql`

## Problema

Hoy `/admin/proveedores` es una sola pantalla con tarjetas iguales para todos los proveedores
(`admin-proveedores-view.tsx`, `admin-provider-card.tsx`). No permite: configurar el intervalo de
sync, forzar un sync, ver el catálogo del proveedor por categorías, elegir qué importar, validar
productos contra nuestro formato, ni vincular variante ↔ plan desde la UI. El sync escribe solo el
espejo y **nunca** crea productos (INV-8), de modo que el admin no tiene camino para publicar el
catálogo del proveedor. Además, precios y márgenes clave son ineditables o inertes (INFORME-2 §A-5,
A-6, A-7, A-8) y un precio manual por debajo del margen mínimo se vende sin aviso.

## Diseño de pantallas

> UI existente primero: se reusan los tokens/patrones de `admin-provider-card.tsx`,
> `admin-proveedores-view.tsx` y `admin-config-view.tsx`. Sin emoji como icono; iconos del set
> existente. Toda pantalla es Server Component + islas cliente para filtros/acciones.

### `/admin/proveedores` — lista (ya existe, se enlaza)
- Cada fila/tarjeta conserva saldo, umbral, última sync y estado; suma un CTA **“Abrir panel”**
  hacia `/admin/proveedores/[provider]`.
- Estados: vacío (sin cuentas → “Todavía no hay proveedores configurados” + alta), cargando
  (skeleton `aria-busy`), error (panel con reintento y `correlationId`), sin permiso (403/redirect).

### `/admin/proveedores/[provider]` — panel del proveedor
- **Header**: nombre visible, `provider` (id), switch `enabled` (confirmación al deshabilitar),
  chip de estado (`Operativo` / `Saldo bajo` / `Sin saldo conocido` / `Stale` / `Deshabilitado`).
- **Tarjeta de saldo**: saldo en la moneda del proveedor (Vemper USD; ZonaMovie créditos + su
  equivalente USD a la tasa), umbral, `balance_checked_at`, `low_balance_alerted_at` y CTA
  “Editar umbral”. `null` se muestra “sin dato”, nunca 0.
- **Tarjeta de sync**: intervalo (30 min–8 h), `stale_after_intervals`, última corrida ok,
  próxima estimada, botón **“Sincronizar ahora”** (primario; deshabilitado con spinner si corre o
  está en cooldown, con texto “Disponible en X min”), y el resultado de la última corrida
  (ítems vistos/cambiados, saldo, error traducido).
- **Tabs**:
  - **Resumen**: configuración + últimas 10 corridas (`trigger` cron/manual, `requested_by`).
  - **Catálogo**: la pantalla de catálogo de abajo.
  - **Vinculación** (solo ZonaMovie): planes ↔ variantes (AC-LINK).
  - **Historial**: `provider_requests` saneadas (método/endpoint/status/duración), sin cuerpos.
- **Vemper**: el catálogo muestra **stock por precio**, precio en USD, categorías del proveedor y
  cantidad de precios; el header muestra saldo USD. **ZonaMovie**: el catálogo muestra **planes**
  con créditos, equivalente USD, duración, conexiones, bouquets y `is_trial`; el header muestra
  saldo en **créditos** + USD. Un componente genérico que solo cambia el título no cumple.
- Estados obligatorios: **vacío de cuenta** (CTA alta), **vacío de catálogo** (CTA sync),
  **cargando** (skeleton por tarjeta/tabla, `aria-busy`), **error** (panel local, reintento,
  mensaje en español y `correlationId`; nunca `error.message` del proveedor), **sin permiso**
  (403/redirect; la action también rechaza) y **proveedor deshabilitado** (banner que explica que
  no se sincroniza ni vende, con CTA habilitar).

### `/admin/proveedores/[provider]` → tab Catálogo
- **Barra de filtros** (server-side, debounce 300 ms): categoría/tipo (multi-select desde
  `provider_categories`; ZonaMovie por `plan_type`), búsqueda por título o id externo, rango de
  costo (moneda del proveedor; para créditos se muestra el equivalente USD), stock
  (todos/con stock/sin stock/ilimitado), validación (todos/válidos/inválidos) y estado local
  (no importado/oculto/activo). “Limpiar filtros” y contador de resultados.
- **Tabla**: checkbox, producto/precio, categoría/tipo, costo (USD; ZonaMovie créditos + USD),
  stock (Vemper; ZonaMovie “—/∞”), chip de validación, estado local, chip **“Nuevo”** y acciones
  (“Importar”, “Ver motivos”). Keyset de 50; “Ver más” sin contar toda la tabla.
- **Barra de selección**: “Importar N seleccionados” (máximo 50), categoría local **opcional**
  (no se crean categorías locales automáticamente), margen inicial propuesto
  (`default_commission_pct`) y confirmación con el resumen. Resultado por ítem:
  importados/omitidos + motivo, sin abortar el resto.
- Estados: sin categorías (CTA sync), sin resultados (copy de filtros), sin catálogo (primer sync),
  error de filtro (panel local) y carga (skeleton de tabla).

### `/admin/proveedores/[provider]` → tab Vinculación (ZonaMovie)
- Lista de planes activos no `is_trial` (título, créditos, duración, conexiones), búsqueda de
  variante local sin vínculo vigente, tipo de fulfillment, 4 márgenes, `is_enabled`. Botón
  “Vincular” y “Desvincular” (confirmación; advierte que queda deshabilitada y sin costo).
- Vemper: pestaña visible pero deshabilitada con explicación (sus recargas piden datos por
  producto; falta verificación). No se finge soporte.

### `/admin/configuracion` — tarjeta “Precios y reservas”
- Campos: `price_rounding_step` (>0, 2 decimales), `min_margin_pct` (0..1000),
  `default_commission_pct` (0..1000), `reservation_ttl_minutes` (1..1440),
  `reseller_discount_pct` (0..<100). Ayuda por campo, guardar con confirmación, audit y errores
  inline. Muestra el efecto de `price_rounding_step` con un ejemplo y advierte que los precios
  `derived` se recalculan en la próxima lectura.

### Mensajes de error al usuario (catálogo `code → copy`)
| `code` | Copy (español, sin detalle crudo) |
|---|---|
| `PROVIDER_ACCOUNT_NOT_FOUND` | “El proveedor no existe o no está configurado.” |
| `PROVIDER_DISABLED` | “El proveedor está deshabilitado. Habilitalo para sincronizar o vender.” |
| `PROVIDER_CATALOG_EMPTY` | “El proveedor no devolvió productos en el último sync.” |
| `SYNC_IN_PROGRESS` | “Ya hay una sincronización en curso. Esperá a que termine.” |
| `SYNC_TOO_SOON` | “Esperá {retryAfterSec} para forzar otra sincronización.” |
| `RATE_LIMITED` | “Hiciste demasiados intentos. Esperá unos minutos.” |
| `PROVIDER_SYNC_FAILED` | “No pudimos sincronizar. Revisá la conexión y reintentá.” |
| `PROVIDER_PRODUCT_INVALID` | “El producto no cumple nuestro formato. Revisá los motivos.” |
| `PRICE_MARGIN_AT_RISK` | “El precio manual quedó por debajo del margen mínimo; la variante no está disponible.” |
| `PRICE_BELOW_COST` | “El precio quedó por debajo del costo; la variante no está disponible.” |
| `VARIANT_POLICY_VIOLATION` | “Esa variante no se puede vincular con este plan.” |
| `FORBIDDEN` | “No tenés permiso para esta operación.” |
| `UNAUTHENTICATED` | Redirigir a `/login?returnUrl=…` validado. |
| `INTERNAL_ERROR` / 5xx | “Algo salió mal. Código de referencia: `{correlationId}`.” |

El `correlationId` se muestra solo en 5xx/inesperados; nunca stack, SQL, endpoint, body ni
`message` del proveedor. `detail` de negocio se muestra solo si el catálogo lo mapea.

## Scope (MoSCoW)

**Must**
- Pantalla por proveedor con diferencias reales Vemper/ZonaMovie y todos sus estados.
- Intervalo 30 min–8 h por proveedor + sync forzado con límite de frecuencia.
- Saldo, umbral, alerta y tasa de créditos visibles/editables por proveedor.
- Catálogo del proveedor con categorías, filtros server-side, import oculto y marca “nuevo”.
- Validación por producto con resultado/motivo; inválido no se publica.
- Cruce por ID único; sync solo costo/stock/disponibilidad; copia única de contenido.
- Margen en riesgo (decisión D-1) y fail-closed.
- Precios/márgenes editables en frontend: slots, `price_rounding_step`, `min_margin_pct`,
  `default_commission_pct`, `reseller_discount_pct`, `reservation_ttl_minutes`.
- UI para vincular/desvincular variante ↔ plan (ZonaMovie).

**Should**
- Mapeo recordable categoría-proveedor → categoría local.
- `stale_after_intervals` editable con vista previa de la frescura resultante.
- Filtro por estado de validación y export de motivos.

**Could**
- Opt-in de auto-import por categoría seguida (alternativa a D-2, solo si el dev la elige).
- Acción masiva “marcar nuevo como revisado”.

**Won't**
- Mocks de A-1/A-4; scheduler externo (dueño: `specs/ops`); linking de Vemper (falta verificación de
  sus datos por producto, NV-4); rate limit compartido multi-réplica (deuda de `specs/acceso`).

## Requisito no funcional y su costo

El intervalo 30 min–8 h es **configuración**, no una promesa de tiempo real. Costo por proveedor:
Vemper a 30 min ≈ 48 corridas/día × (1 `/balance` + ~3 páginas de 100) ≈ **190 requests/día** y
~6 corridas/día a 8 h ≈ 25 requests/día. ZonaMovie es 1 `/plans` + 1 `/credits` por corrida.
Pregunta de negocio (checkpoint): *¿qué decisión se rompe si el stock/costo llega 30 min tarde?* Si
es oversell, el piso de 30 min es correcto; si es solo exhibición, 8 h alcanza. El límite del
proveedor manda: Vemper 100 `/products` y 30 `/balance`; ZonaMovie 429 + `Retry-After`.

## Dependencias y enmiendas (van aparte, no se editan acá)

- **`specs/vemper`**: INV-8 pasa a “el sync nunca **activa** productos; puede crear productos
  **ocultos** para categorías seguidas”; §3.5 cede la superficie a esta spec; E-2 suma UI; U4.10 se
  reemplaza por la pantalla por proveedor; el default de intervalo deja de ser 15.
- **`specs/admin`**: AC-CFG-1 cambia el dueño de `price_rounding_step`/`min_margin_pct`/
  `default_commission_pct`/`reservation_ttl_minutes`/`reseller_discount_pct`; se agrega la ruta hija.
- **`specs/ops`**: cadencia del registry de `provider-sync` 15 → 30 min y el due-check por proveedor
  dentro de la ruta (el scheduler sigue siendo externo).
- **`specs/checkout`**: A-5 (TTL desde settings) y A-6 (descuento de revendedor desde settings).
- **`specs/acceso`/`specs/cuenta`**: no aplica a esta feature (ver `specs/google-login`).

## Sellos que este cambio invalida (no se editan en este ciclo)

Si se aprueba esta spec y se aplica, hay que **enmendar en commits aparte** estos specs ya
sellados. Los hashes son los vigentes al escribir esta spec; al editarlos, el dev debe re-sellar.

| Spec | Sello vigente | Qué cambia |
|---|---|---|
| `specs/catalogo` | `Aprobado por dev: 2026-12-04 sha256:91634e756a8f` | Editar slots/márgenes de variantes de proveedor; `min_margin_pct` en el resolver; `input_schema` de import. |
| `specs/checkout` | `Aprobado por dev: 2026-12-06 sha256:3b49d58fb32f` | TTL desde `store_settings`; descuento de revendedor desde settings con piso; AC-G cambia. |
| `specs/ops` | `Aprobado por dev: 2026-12-12 sha256:07d52dddfcef` | Cadencia 15→30, cliente HTTP por proveedor y due-check en la ruta `provider-sync`. |
| `specs/vemper` | `Aprobado por dev: 2026-12-12 sha256:438d4c86aff6` | INV-8: sync crea ocultos los ítems nuevos posteriores al baseline; U4.10/E-2. |
| `specs/admin` | `Aprobado por dev: 2026-12-12 sha256:7135a73914e6` | Dueño de settings de precio/margen, navegación y ruta hija. |

> No se sella nada en esta sesión. `specs/admin-proveedores/spec.md` queda **PENDIENTE**.

## Modelo de datos (migración aditiva)

> Verificar cada tabla/columna contra `db/schema.sql` y `.cursor/skills/database/schema/schema.sql`
> antes de escribir el DDL (`database/SKILL.md`). Migración nueva, no editar aplicadas.

| Objeto | Cambio | Por qué |
|---|---|---|
| `provider_accounts.sync_interval_minutes` | `CHECK (30..480)`, default 30; backfill `<30 → 30`; `stale_after_intervals CHECK (1..24)` | AC-SYNC-1 / B-1. |
| `provider_sync_runs` | `trigger text NOT NULL DEFAULT 'cron' CHECK (cron\|manual)`, `requested_by uuid NULL REFERENCES users(id)`; índice `(provider, trigger, started_at DESC)` | historial y cooldown del sync forzado. |
| `provider_categories` | nueva: `provider`, `external_id`, `name`, `slug`, `state`, `product_count`, `last_seen_at`, PK `(provider, external_id)` | AC-CAT-1 Vemper. |
| `provider_variants` | `category_external_ids text[] NOT NULL DEFAULT '{}'`; `validation_status text NOT NULL DEFAULT 'pending' CHECK (valid\|invalid\|pending)`; `validation_reasons jsonb NOT NULL DEFAULT '[]'`; `validated_at timestamptz`; índice GIN de categorías | filtros y validación. |
| `products` | `is_new boolean NOT NULL DEFAULT false` | marca “nuevo” (solo admin). |
| `v_variant_availability` | sumar `pv.validation_status = 'valid'` en las ramas de proveedor | inválido no disponible, sin tocar `is_enabled`. |
| `store_settings` | sin columnas nuevas; backfill `reservation_ttl_minutes` 15→20 solo si sigue en el default no usado | AC-PRECIOS-4 conserva el comportamiento actual. |
| `db/schema.sql` + `.cursor/skills/database/schema/schema.sql` | regenerar/espejar | A-9 y fuente de verdad documental. |

**Reversa**: columnas/tablas aditivas con `DROP` en `down`; el backfill de intervalo/TTL es
documentado y reversible con el valor anterior. No se borran filas.

## Decisiones abiertas

- **D-1 — Precio manual bajo el margen mínimo.** Hoy `resolveUnitPrice` devuelve el monto manual tal
  cual y `assertNotBelowCost` solo exige `precio ≥ costo`; `min_margin_pct` no se usa y `unit_price()`
  (que subiría el precio en silencio) **no** participa del precio de venta. Propuesta: **no** reescribir
  el manual; marcarlo “margen en riesgo” y **fail-closed por slot** (ese slot no resuelve, los demás
  siguen vendiendo). Alternativa: ocultar la variante completa vía `v_variant_availability`. El dev
  aprueba una; los AC-MARGEN quedan sujetos a esa elección.
- **D-2 — Auto-import de nuevos.** Propuesta (la del pedido): el **primer sync ok** de cada proveedor
  es el baseline y no crea productos; todo `provider_variant` insertado por un sync **posterior** se
  crea oculto (`status='hidden'`) y con `is_new`. No depende de categoría seguida: el admin decide
  **publicar**, no importar. Alternativa (si el dev la prefiere): opt-in por categoría seguida; se
  reemplaza AC-CAT-5 antes de aprobar, no se implementan ambas.
- **D-3 — Categorías de ZonaMovie.** La API no expone categorías (verificado en
  `zonamovie-samples.md`). Se agrupa por `plan_type` y `bouquets` como “tipo de plan”, sin inventar
  una taxonomía. Vemper sí usa `GET /categories`.

## Criterios de aceptación

### AC-PAN — Pantalla por proveedor

1. **AC-PAN-1** Existe `/admin/proveedores/[provider]` (Server Component) con authz de servidor:
   sin sesión → `/login`; rol ≠ admin → `/`; proveedor inexistente → `notFound()` (404), nunca un
   error con detalle interno. La tabla de `/admin/proveedores` linkea cada cuenta a su pantalla.
2. **AC-PAN-2** La vista **no es la misma** para ambos: Vemper muestra stock **por precio**, saldo en
   **USD**, total de precios vinculados y categorías; ZonaMovie muestra saldo en **créditos** + su
   equivalente USD a la tasa, umbral en créditos, y planes con duración/conexiones/bouquets/créditos.
   Un único componente genérico que solo cambia el título no cumple.
3. **AC-PAN-3** Estados obligatorios en cada pantalla: **vacío** (sin cuenta / sin catálogo / sin
   resultados de filtro, cada uno con copy distinto), **cargando** (skeleton `aria-busy`), **error**
   (panel con reintento, mensaje en español y `correlationId`; nunca `error.message` del proveedor) y
   **sin permiso** (redirect/403; la action también rechaza). Tests de UI para los cuatro.
4. **AC-PAN-4** Ninguna pantalla usa `adminMocks.suppliers` ni datos inventados. Un proveedor sin
   sync muestra “sin datos todavía”, nunca 0 ni un saldo plausible.

### AC-SYNC — Intervalo y sync forzado

5. **AC-SYNC-1** `sync_interval_minutes` es editable por proveedor con rango **30–480** (30 min–8 h).
   La migración: (a) sube los valores existentes menores a 30 a 30, (b) cambia el default a 30, (c)
   reemplaza `CHECK (> 0)` por `CHECK (BETWEEN 30 AND 480)`. Registro (`registerProvider`) y UI usan
   el mismo rango. Tests de borde 29/30/480/481 y de fila legada 15 → 30.
6. **AC-SYNC-2** El sync real solo llama al proveedor si `now >= last_ok + intervalo` (o si es
   forzado). El scheduler externo dispara cada 30 min por proveedor; la decisión de “toca” vive en la
   ruta/caso de uso, no en el cron. Test con reloj congelado: a los 29 min no hay request; a los 30 sí;
   con intervalo 8 h no hay request a los 7 h 59.
7. **AC-SYNC-3** Botón “Sincronizar ahora” (Server Action admin-only): lock por proveedor
   (`in_progress` ⇒ responde “sync en curso”, no error), **cooldown de 5 min** por proveedor desde el
   último intento, rate limit por admin (10/h), y respeta `429`/`Retry-After` del proveedor sin
   reintentar antes. Proveedor deshabilitado ⇒ error de negocio claro. Dos clics concurrentes ⇒ **un**
   solo request. Audit `provider.sync.forced` con `before/after` sin credenciales.
8. **AC-SYNC-4** Un sync fallido no actualiza `last_ok`; se reintenta en la corrida siguiente pero no
   antes de 5 min. Un fallo de `/balance` no invalida el catálogo (saldo `null` = desconocido). La UI
   muestra resultado (ítems vistos/cambiados, saldo, error traducido), nunca el cuerpo del proveedor.
9. **AC-SYNC-5** El cambio de intervalo se refleja en `v_variant_availability` sin tocar la vista
   (la frescura sigue siendo `intervalo × stale_after_intervals`); test de contrato de la vista.

### AC-SALDO — Saldo, umbral y alerta

10. **AC-SALDO-1** Cada pantalla muestra saldo, umbral y estado de alerta. Alerta visible cuando
    `balance < threshold` o cuando `balance` es `null` (“saldo desconocido”), con
    `balance_checked_at`/`low_balance_alerted_at`. `null` nunca se muestra como 0.
11. **AC-SALDO-2** Umbral editable por proveedor en su moneda (USD o créditos), validado contra el
    `numeric(14,4)`, con audit. Cambiarlo recalcula la alerta y la disponibilidad (la vista usa el
    umbral), sin deploy.
12. **AC-SALDO-3** `credits_usd_rate` editable solo para proveedores `CREDITS`, con confirmación
    (“los costos se recalculan en el próximo sync”), audit y test de que el próximo sync convierte con
    la tasa nueva y **no** reescribe precios manuales. Tasa inválida o 0 ⇒ rechazo.

### AC-CAT — Catálogo, categorías, filtros e import

13. **AC-CAT-1** El sync persiste la taxonomía y los metadatos de producto del proveedor necesarios
    para listar sin llamarlo en vivo: Vemper `GET /categories` (id, name, slug, productCount) y
    `categories[]`/`category` de cada producto; ZonaMovie agrupa por `plan_type`/`bouquets` (D-3).
    La pantalla muestra esas categorías, no las locales.
14. **AC-CAT-2** Listado con filtros **server-side**: categoría/tipo, búsqueda por título o
    `external_*_id`, rango de precio (en la moneda del proveedor; créditos con equivalente USD),
    stock (todos/con stock/sin stock) y estado de validación. Paginación keyset, debounce de búsqueda,
    sin “traer todo y filtrar en el cliente”. Test de presupuesto: una página ≤ 10 queries con
    fixture de **300+ ítems**.
15. **AC-CAT-3** Import de una selección (o de toda la página filtrada), **transaccional por ítem**:
    crea `products.status='hidden'`, un producto por producto del proveedor (Vemper) o por plan
    (ZonaMovie), variantes habilitadas con costo del espejo, 4 slots `derived` con los márgenes
    elegidos, `input_schema` generado, categoría local obligatoria y slug único (sufijo ante colisión).
    Errores por ítem no abortan el resto; el resultado lista importados/omitidos con motivo.
16. **AC-CAT-4** Lo importado nace **oculto**; publicar es una acción explícita y separada, permitida
    solo si la validación vigente es `valid`. Reimportar el mismo `external_*_id` es idempotente: no
    duplica producto, variante ni vínculo.
17. **AC-CAT-5** Auto-import de nuevos (D-2): el **primer sync ok** de cada proveedor es el
    baseline y no crea productos. Todo ID único que aparezca en un sync **posterior** se crea
    **oculto** (`status='hidden'`) y marcado `is_new` (“nuevo”), con título/descripción/imágenes
    copiados una vez y validación aplicada; es idempotente por ID único (no duplica en syncs
    siguientes). La marca se limpia con “revisado”; nunca se muestra en la tienda. Si el dev elige
    el opt-in por categoría seguida, este AC se reemplaza antes de aprobar.
18. **AC-CAT-6** ZonaMovie: los planes `is_trial` no se importan/publican y sus bouquets se muestran
    como datos del plan (`additional_fields`), sin convertirlos en categorías locales.

### AC-VAL — Validación contra nuestro formato

19. **AC-VAL-1** Existe un validador puro y determinista por ítem que emite `valid|invalid` + lista de
    motivos con código estable. Cubre como mínimo: título ausente; costo ausente/≤0; moneda ≠ USD;
    imagen ausente o no `https` (o `http` convertible, según `normalizeImage`); IDs ausentes;
    `additional_fields` con key inválida (`^[a-z][a-z0-9_-]{0,39}$`) o >10 campos; `input_schema` que
    no parsea v1; key requerida por el proveedor ausente del `input_schema`; `is_trial`; plan sin
    duración; duplicados. Un dato ausente es **inválido**, nunca se completa a mano.
20. **AC-VAL-2** El resultado se persiste (`status`, motivos, `validated_at`) y se recalcula en cada
    sync. La UI muestra chip + motivos en español; el texto crudo del proveedor no viaja.
21. **AC-VAL-3** Un ítem inválido **no se puede importar ni publicar** (la action rechaza con
    `PROVIDER_PRODUCT_INVALID` y el motivo visible). Si un producto ya publicado pasa a inválido, deja
    de estar disponible (fail-closed) **sin** sobrescribir `is_enabled` administrado; al volver a
    `valid`, se restaura. Test de ida y vuelta.
22. **AC-VAL-4** Vemper: el `input_schema` generado usa **exactamente** las keys reales del proveedor
    y todos los `required` presentes; el admin puede editar label/tipo, pero no borrar una requerida
    ni agregar keys que el proveedor no acepta. ZonaMovie: `input_schema` vacío (el proveedor genera
    usuario/contraseña) y metadata del plan válida.

### AC-CRUCE — Identidad y copia única

23. **AC-CRUCE-1** El cruce es por ID único del proveedor: `(provider, external_price_id)` con
    `UNIQUE` (Vemper `price_id`, ZonaMovie plan `id`); el producto se agrupa por `external_product_id`
    cuando existe. Un ID nuevo crea fila; el mismo ID actualiza la existente. Test: dos syncs del mismo
    lote ⇒ una fila, costo/stock/estado actualizados.
24. **AC-CRUCE-2** El sync actualiza **solo** costo, stock, disponibilidad, validación y metadata del
    espejo. **Nunca** toca `products.title/description/status/category_id/slug` ni `product_images` ni
    los slots de precio. Test: el proveedor cambia título/descripción/imagen ⇒ nuestro producto
    publicado queda idéntico.
25. **AC-CRUCE-3** Título, descripción e imágenes se copian **una vez** al importar (imagen solo https;
    si no cumple, el ítem es inválido y no se importa). No hay actualización posterior ni “re-sync de
    contenido”.
26. **AC-CRUCE-4** Los precios `derived` se recalculan en cada lectura (no se persisten); los `manual`
    no los toca ningún sync. Test: sube el costo ⇒ cambia el `derived`, el `manual` conserva su monto.
27. **AC-CRUCE-5** `propagateCostsToProductVariants` sigue copiando **solo** `cost_amount/currency`;
    un ítem que desaparece queda `missing_since` y no disponible; si reaparece, se restaura.

### AC-MARGEN — Decisión D-1

28. **AC-MARGEN-1** La spec deja registrado el comportamiento actual con test de caracterización:
    precio manual se vende si `≥ costo` aunque quede bajo `min_margin_pct`; `unit_price()` no se usa
    para precios de venta. Ese test se escribe **antes** de cambiar el resolver.
29. **AC-MARGEN-2 (propuesta D-1)** Con costo conocido y slot `manual`, si
    `amount < costo_en_la_misma_moneda × (1 + min_margin_pct/100)` ⇒ la resolución de **ese slot**
    falla con `PRICE_MARGIN_AT_RISK`; los demás slots no se afectan. No se reescribe el monto manual.
    Los `derived` no se marcan (su margen es explícito). Test de borde exacto, con FX y con
    manipulación desde el cliente (el servidor decide).
30. **AC-MARGEN-3** El admin ve “margen en riesgo” por slot en el editor de la variante y en la
    pantalla del proveedor, con el mínimo vigente y la diferencia; puede corregir el precio o el
    margen. Nada se publica/edita en masa sin confirmación.
31. **AC-MARGEN-4** Si el dev elige la alternativa (ocultar la variante completa), este AC se
    reemplaza por la condición en `v_variant_availability` antes de aprobar; no se implementan ambas.

### AC-PRECIOS — Todo precio y margen editable

32. **AC-PRECIOS-1** El editor de variantes permite, incluso con `provider_variant_id`, editar los 4
    slots (modo `manual|derived`, monto o margen) e `is_enabled`; **no** permite inyectar costo,
    moneda ni vínculo (server-owned). Validación: manual exige monto > 0; derived exige margen
    0..1000; audit `variant.price.update`; test de mass assignment.
33. **AC-PRECIOS-2** En configuración son editables con allowlist estricta y audit:
    `price_rounding_step` (> 0, 2 decimales), `min_margin_pct` (0..1000), `default_commission_pct`
    (0..1000), `reseller_discount_pct` (0..<100), `reservation_ttl_minutes` (1..1440). Cualquier otro
    campo del body se rechaza.
34. **AC-PRECIOS-3** `price_rounding_step` afecta los derivados en la siguiente lectura; test con
    step 5 y 10. `default_commission_pct` es el margen inicial propuesto en el import.
35. **AC-PRECIOS-4** `createOrder` lee `reservation_ttl_minutes` de settings (no la constante 20):
    con 10 sembrado, `expires_at − created_at = 10 min`; el valor por defecto conserva el
    comportamiento actual. Auditoría de la fila usada.
36. **AC-PRECIOS-5** Para sesión revendedor, la orden aplica `store_settings.reseller_discount_pct`
    (0 por defecto) sobre el precio resuelto de su slot y guarda el snapshot en la orden; customer = 0.
    Test reseller vs customer y no-regresión de totales. La columna por variante queda inerte (no se
    borra en esta spec).
37. **AC-PRECIOS-6** No quedan valores hardcodeados para TTL/descuento/redondeo: cambiar el setting
    cambia el efecto sin deploy (test de integración que demuestra la fuente única).

### AC-LINK — UI variante ↔ plan

38. **AC-LINK-1** En la pantalla del proveedor, cada plan ZonaMovie tiene “Vincular a variante”:
    búsqueda de variantes locales (sin vínculo vigente), tipo de fulfillment (`provider_code`/
    `provider_topup`), 4 márgenes, enabled; llama la action existente `linkProviderVariant`, refresca y
    audita. Errores traducidos (plan inactivo, ya vinculado, proveedor sin linking).
39. **AC-LINK-2** Desvincular pide confirmación, advierte que la variante queda deshabilitada y sin
    costo; usa la misma action (`providerVariantId=null`). Test de ida y vuelta.
40. **AC-LINK-3** Para Vemper el botón está deshabilitado con explicación (“sus recargas piden datos
    por producto; falta verificación”), sin fingir soporte. Solo ZonaMovie.
41. **AC-LINK-4** El editor de la variante ofrece el mismo flujo “Elegir plan” (misma action, sin
    lógica duplicada); después de vincular, el costo proviene del espejo y los slots quedan `derived`.

### AC-SEG — Seguridad, errores y accesibilidad

42. **AC-SEG-1** Toda lectura/mutación es admin-only en servidor (layout + action), con rate limit,
    schema estricto y `audit_log`; tests BFLA (sin rol → 403, sin sesión → 401/redirect) e IDOR (un
    admin no puede operar sobre un `provider` que no existe/sin cuenta). Cero credenciales, cuerpos
    crudos o `raw` del proveedor en respuestas, logs o audit.
43. **AC-SEG-2** Mensajes al usuario en español y sin detalle técnico: `PROVIDER_PRODUCT_INVALID`
    (“el producto no cumple el formato; revisá los motivos”), `RATE_LIMITED` (“esperá unos minutos”),
    `PROVIDER_DISABLED`, `SYNC_IN_PROGRESS`, `PROVIDER_UNAVAILABLE`; el `correlationId` es lo único
    técnico visible. Nunca stack, SQL, endpoint ni `message` del proveedor.
44. **AC-SEG-3** UI con el sistema visual existente (tokens, iconos del set, sin emoji), accesible:
    labels, foco, teclado, `aria-live` para resultados y contraste AA. Gate de Lenguaje visual de
    `sdd-verify` aunque el resto se implemente inline.

### AC-TEST — Testing y segundo eje

45. **AC-TEST-1** Niveles: sync/catálogo/validación/import/margen/precios = **nivel 3** (happy +
    errores + recovery: TX por ítem, lock, fallo parcial de import); pantalla/acciones = nivel 2.
46. **AC-TEST-2** Segundo eje declarado y testeado: **concurrencia** (sync forzado vs tick vs import
    sobre la misma fila, en BD real: 2 en paralelo ⇒ 1 efecto); **contrato** (vista ↔ action ↔ UI,
    test de paridad de disponibilidad/validación); **tiempo** (reloj congelado para intervalo, cooldown
    y TTL); **invariante de dinero** (property: `precio_derived ≥ costo`, manual en riesgo nunca
    resuelve, sync no altera manuales).
47. **AC-TEST-3** Fixture de volumen (300+ ítems) para catálogo/import; contador de queries por página
    ≤ 10; sin llamadas de red reales (clientes mockeados).
48. **AC-TEST-4** Mutation testing sobre validador, cálculo de margen e import si Stryker está
    configurado; si no, `verify` ofrece el setup una vez sin bloquear (constitución).
49. **AC-TEST-5** Ningún test modifica o relaja asserts existentes; los flujos de checkout/PDP cubiertos
    por tests de caracterización antes de tocar el resolver.

## Fuera de alcance (explícito)

- Mocks de A-1 (catálogo/precios) y A-4 (config) y sus pantallas: otra spec.
- Scheduler/registry de `specs/ops` (solo se enmienda la cadencia y el due-check).
- Linking de Vemper (NV-4 sin verificar) y edición de `input_schema` más allá de labels/tipos v1.
- Rate limit compartido multi-réplica y cualquier cambio de autenticación.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314


📚 Referencias cargadas: `nextjs-reference/SKILL.md`, `backend-reference/SKILL.md`,
`database/SKILL.md`, `frontend-reference/SKILL.md`, `error-contract/SKILL.md`.

Aprobado por dev: 2026-12-12 sha256:7ff41a0f1fa8
