# INFORME-2 — Auditoría PlayNexStore (solo lectura)

> **Rol de esta unidad:** auditoría de solo lectura. No se tocó `src/**` ni `specs/**`.
> Los arreglos los ejecutan otras sesiones. Cada hallazgo trae evidencia `archivo:línea`,
> condición de falla y propuesta concreta. Lo que no se pudo verificar queda marcado
> **NO VERIFICADO** (sin inventar).

## Metadatos

| Dato | Valor |
| --- | --- |
| Worktree | `/root/proyectos/playnex-auditoria` |
| Rama | `chore/auditoria-2` (desde `main`) |
| HEAD al auditar | `6b840b2` |
| Fecha | 2026-12-12 |
| BD de pruebas | `playnex_aud_test` en `playnex-pg-test` (`127.0.0.1:5433`) |
| `npm run sdd:verify` al inicio | verde (con árbol limpio) |
| Entregable | `docs/auditoria/INFORME-2.md` + `docs/ops/env-produccion.md` + `scripts/audit-*.mjs` |
| Prohibiciones respetadas | sin leer `.env`/`.env.local`, sin proveedores reales, sin sellos, sin `--no-verify`/reset/stash/rebase |

**Método:** lectura estática de `src/**`, `db/migrations/**`, `specs/**`, `docs/**`, `.cursor/**`;
catálogo real de PostgreSQL 18 (`pg_catalog`, `pg_policies`); benchmarks `EXPLAIN (ANALYZE,
BUFFERS, FORMAT JSON)` sobre 100k pedidos; scripts reproducibles en `scripts/audit-*.mjs`.

**Límite principal:** el build de la app no corre en este worktree (ver G-2: `node_modules`
symlinkeado + Turbopack + la caché de componentes de Next 16). Por eso el E2E HTTP de 100 pedidos, la caída de
proveedor y los webhooks fuera de orden quedan **NO VERIFICADO** de punta a punta; se
documenta el análisis estático y de BD equivalente, y el procedimiento exacto para correrlo.

## Resumen ejecutivo

| Severidad | Cantidad | Hallazgos |
| --- | --- | --- |
| **BLOQUEA LANZAMIENTO** | 7 | E-1, A-1, A-2, A-4, B-3, B-4, B-6 |
| **ANTES DEL GO-LIVE** | 18 | A-3, A-5, A-6, A-8, A-9, B-1, C-3, C-4, D-1, D-3, D-5, D-6, D-7, E-2, F-1, F-3, G-1, G-6 |
| **v1.1** | 10 | A-7, A-10, A-11, B-2, D-2, D-4, E-4, F-2, F-4, G-5 |

**Top 5 (por riesgo real):**

1. **E-1** — El webhook de Vemper guarda `gift_cards` (código + PIN) en claro en
   `webhook_events.raw_body` y `.payload`, fuera del keyring de Entrega. Cualquier dump o
   backup de BD expone códigos canjeables.
2. **B-3/B-6/A-1** — El Admin de productos es una pantalla mock (`data/admin.ts`): no lista el
   catálogo real, no permite editar precios/márgenes y no hay pantalla por proveedor. El
   requerimiento (6) del dev no está cumplido.
3. **A-2** — 27 Server Actions reales (productos, categorías, FX, settings, antifraude,
   vincular variante↔plan) no tienen UI que las invoque. La capability existe en el backend
   y es inalcanzable para el admin.
4. **B-4** — Los productos nuevos del proveedor **no se crean ocultos**: el sync nunca crea
   productos (INV-8); requiere vinculación manual y la acción de vinculación no tiene UI.
5. **G-1/G-2** — 14 páginas y 17 route handlers usan una directiva que la guía oficial de
   Next 16 manda quitar con la caché de componentes activa; no se pudo verificar si rompe
   el build porque el worktree no resuelve `next` (G-2). Sin build no hay E2E de 100
   pedidos. (CSP: D-3, verificado que tampoco existe.)

### Qué está BIEN (confirmado, no requiere acción)

- Entrega cifra el contenido con AES-256-GCM (`content_enc`) y `deliveries` nunca guarda
  contenido en claro (`src/features/entrega/infra/keyring.ts:27`).
- `provider_requests` no guarda request/response body; `provider_orders` guarda payloads
  saneados (sin gift cards ni tokens) (`src/features/vemper/data/provider-requests.ts:62`,
  `safePayload` en `provider-orders.ts:47`).
- `audit_log` guarda `changed_keys` (nombres), no valores (`src/features/admin/data/audit-log.ts:35`).
- Login/registro/reset uniformes contra enumeración (`src/lib/auth/login.ts:65`,
  `register.ts:86`, `password-reset.ts:57`).
- `admin/layout.tsx` centraliza la autorización por rol (sin IDOR de rol por página).
- ZonaMovie exige `https` (regla no relajada); los dobles locales por HTTP quedan como
  limitación documentada, no como parche.

---

## A. CONECTIVIDAD (BD → data → application → ruta/acción → UI → test)

### A-1 — El Admin de catálogo/clientes/soporte muestra datos mock, no la BD

**Severidad: BLOQUEA LANZAMIENTO**

- **Evidencia:**
  - `src/features/admin/components/admin-products-view.tsx:10` importa `adminMocks` y la
    línea 57 hace `...adminMocks.products`; las filas de proveedor del editor (línea 248)
    salen de `adminMocks.suppliers`. No hay `SELECT` de productos ni de proveedores.
  - `src/features/admin/components/admin-customers-view.tsx:9,18` — ídem clientes.
  - `src/features/admin/components/admin-soporte-view.tsx:17,69` — tickets inventados;
    línea 106 usa `adminMocks.dashboard.asOfDateTime`.
  - `src/features/admin/data/admin-data.ts` no tiene función de lectura de productos para el
    admin: el único acceso real es `listAdminVariants` (variantes), usado por otras vistas.
- **Qué está mal:** la pantalla Admin → Productos no lee `products`/`product_variants`; el
  editor de filas opera sobre arreglos del mock, así que cualquier "guardado" no puede
  persistir. Clientes y Soporte igual.
- **Bajo qué condiciones falla:** siempre. Es el estado actual de esas tres rutas.
- **Qué sería mejor:** componente servidor que lea `listAdminVariants` + producto, y acciones
  ya existentes (`updateVariant`, `createProduct`, etc., ver A-2) conectadas a formularios
  reales. Un test de integración que compare el HTML renderizado con una fila sembrada en BD.
- **Sesión propuesta:** `admin` (pantallas reales de catálogo) + `catalogo` (edición).

### A-2 — 27 Server Actions sin UI (huérfanas de conectividad)

**Severidad: BLOQUEA LANZAMIENTO** (raíz de A-1/B-6)

- **Evidencia:** `scripts/audit-connectivity.mjs` cruza `"use server"` exports contra
  `import` de componentes cliente. Resultado: 27 acciones sin consumidor, entre ellas:
  - `src/features/catalogo/actions/product-admin-actions.ts` — `createProductAction`,
    `updateProductAction`, `deleteProductAction`.
  - `.../category-admin-actions.ts` — 7 acciones de categorías (crear/editar/borrar/imagen).
  - `src/features/admin/actions/fx-actions.ts` — tipo de cambio BOB/USD.
  - `src/features/admin/actions/settings-actions.ts` — `updateSettingsAction` (rechaza
    `reservation_ttl_minutes`, ver A-5).
  - `src/features/admin/actions/antifraud-actions.ts` — modo del motor antifraude.
  - `src/features/vemper/actions/register-provider.ts` — alta de proveedor con su intervalo
    (la única que escribe `sync_interval_minutes`).
  - `src/features/vemper/actions/link-provider-variant.ts` — vincular variante↔plan (E-2
    conocido): la capability existe, no hay UI.
- **Qué está mal:** el backend está implementado y probado, pero el admin no puede ejecutar
  ninguna de esas operaciones desde la aplicación. El feature "existe" solo por API interna.
- **Bajo qué condiciones falla:** cualquier operación de administración real (alta de
  producto, cambio de precio, alta de proveedor, vinculación de plan) no es alcanzable.
- **Qué sería mejor:** conectar cada acción a su formulario/pantalla (precio editable,
  alta/edición de categoría, FX, settings, antifraude, alta de proveedor, vincular plan) y
  cubrir con un test de UI que dispare la action y verifique la fila en BD.
- **Sesión propuesta:** `admin` (pantallas) + `catalogo`/`vemper` (formularios específicos).

### A-3 — El cliente no tiene vista de chat; el invitado tampoco en `/pedido/[token]`

**Severidad: ANTES DEL GO-LIVE**

- **Evidencia:**
  - `src/features/chat` solo contiene API/acciones y tipos (`actions/customer-chat-actions.ts`,
    `actions/guest-chat-actions.ts`, `data/*`). No hay componentes `*chat*` de cliente
    (`rg -l "chat" src/features --glob '*components*'` → vacío).
  - `src/app/(cuenta)/cuenta/pedidos/[id]/page.tsx:59` sirve `getOrderChat` y la ruta
    `/api/chat/[orderId]` (línea 129) expone historial; el pedido del invitado
    `src/app/pedido/[token]/page.tsx:75-85` solo muestra timeline y entrega, sin chat
    (`getGuestChatAccess` se usa únicamente en la API, línea 129).
  - `messages.kind = 'credential'` (`db/migrations/0009_messages.sql:13`) no tiene emisor ni
    lector: `rg "kind.*credential"` solo lo encuentra en la migración.
- **Qué está mal:** el backend de conversaciones está completo (idempotente, rate-limitado,
  con máscara de datos), pero el usuario final no puede conversar desde la UI; el invitado
  con `/pedido/[token]` no ve hilo de chat. El tipo `credential` no se usa para nada.
- **Bajo qué condiciones falla:** siempre que un cliente quiera escribir por soporte desde el
  pedido (flujo prometido por Chat).
- **Qué sería mejor:** panel de chat (componente cliente con `useOptimistic`/polling corto)
  en detalle de pedido de Cuenta y en `/pedido/[token]`, reusando las actions existentes;
  si `kind='credential'` no se va a usar, eliminarlo de la migración con una nueva migración
  (no editar la aplicada).
- **Sesión propuesta:** `entrega-chat`.

### A-4 — Contacto de soporte de la BD no llega a la UI y el link de WhatsApp es un placeholder

**Severidad: BLOQUEA LANZAMIENTO** (visible al cliente)

- **Evidencia:**
  - `src/features/order-confirmation/components/order-actions.tsx:16` construye el link con
    `buildWhatsAppHref(WHATSAPP_PHONE_NUMBER)`; `data/support.ts:7` define
    `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"` y la línea 17
    `SUPPORT_EMAIL = "soporte@playnexstore.example"`.
  - Existe `listPublicSupportSettings` (`src/features/admin/data/settings.ts:59-73`) para leer
    `support_whatsapp`/`support_email`, pero `rg` no encuentra un consumidor fuera de
    settings/admin: la confirmación de pedido no la usa.
- **Qué está mal:** el botón "soporte" abre `https://wa.me/TU_NUMERO` (número inválido) y el
  correo es de ejemplo. La configuración real en `store_settings` no se refleja.
- **Bajo qué condiciones falla:** todo cliente que pulse soporte desde la confirmación/pedido.
- **Qué sería mejor:** que la página de pedido (servidor) lea `listPublicSupportSettings` y
  pase el contacto al componente; fallback explícito si falta config (no un placeholder); test
  que verifique el href con settings sembradas.
- **Sesión propuesta:** `storefront`/`checkout-ui` (página) + `admin` (settings).

### A-5 — `reservation_ttl_minutes` existe en BD y el admin no puede cambiarlo; la reserva usa 20 min fijos

**Severidad: ANTES DEL GO-LIVE**

- **Evidencia:**
  - Columna: `db/migrations/0008_configuracion.sql:13` (`store_settings.reservation_ttl_minutes`
    default 20) y `0015_proveedores.sql:120`.
  - Lectura: `src/features/checkout/lib/create-order.ts:21,226` (usa la constante, migración
    comentada como origen) — el comentario de la línea 21 admite que el valor viene de la
    migración, no de la fila.
  - Escritura: `updateSettingsAction` rechaza explícitamente el campo (`settings-actions.ts`
    lo lista como no editable; `admin-config-view.tsx:122` dice "El resto se edita en su
    pantalla dueña"), y ninguna otra action lo actualiza (`rg reservation_ttl` → solo
    migración/lectura/tipo).
- **Qué está mal:** la configuración se puede leer de BD pero el flujo de checkout no la lee,
  y no hay pantalla que la escriba; el admin no puede ajustar la reserva.
- **Bajo qué condiciones falla:** cuando el negocio quiera reservar 10 o 40 minutos; hoy
  cambiar la fila a mano no tiene efecto en checkout.
- **Qué sería mejor:** leer `reservation_ttl_minutes` en `createOrder` (una query más o join a
  settings ya cargado) y exponerlo en la pantalla de configuración; test que siembre 10 y
  verifique `expires_at - created_at = 10 min`.
- **Sesión propuesta:** `checkout` (lectura) + `admin` (UI).

### A-6 — `reseller_discount_pct` se escribe en la orden con 0 fijo; no hay lectura de configuración

**Severidad: ANTES DEL GO-LIVE**

- **Evidencia:** `src/features/checkout/lib/create-order.ts:353` inserta
  `reseller_discount_pct` y `buildOrderTotals` (`create-order-money.ts:36`) lo usa, pero el
  valor es literal `0` (comentario "el revendedor paga lo mismo"); ningún punto lee
  `store_settings.default_reseller_discount_pct` (`rg reseller_discount` → migración, tipo,
  orden). El admin no puede configurar descuento de revendedor.
- **Qué está mal:** la política de precio de revendedor está hardcodeada y la columna de
  settings queda muerta; si el negocio define un descuento, el pedido lo ignora.
- **Bajo qué condiciones falla:** cualquier venta a revendedor.
- **Qué sería mejor:** leer el pct de settings en `createOrder` y aplicarlo solo si la
  identidad es revendedor (hoy no hay rol revendedor: verificar en `users.role`); o eliminar
  la columna y documentar que no hay descuento. Decisión del dev.
- **Sesión propuesta:** `checkout` + `admin` (settings).

### A-7 — Configuraciones de `store_settings` sin control ni consumo (huérfanas)

**Severidad: v1.1**

| Columna | Quién escribe | Quién lee | Veredicto |
| --- | --- | --- | --- |
| `min_margin_pct` | nadie | nadie (`rg` solo migración) | huérfana |
| `default_commission_pct` | nadie | nadie | huérfana |
| `provider_low_balance_usd` | `updateSettingsAction` | solo `provider-card.tsx:177` (la fila de proveedor, no la alerta global) | parcial: `metrics.ts:169` comenta que "no está cableada" a la alerta de Operaciones |
| `price_rounding_step` | nadie (rechazado en `updateSettingsAction`) | sí, `price-resolver.ts:96` | leída, sin UI (ver A-8) |
| `breakers_*`, `max_orders_per_minute`, `max_order_age_minutes` | migración | `resilience/*.ts` (breaker y frescura) | leídas por máquina, sin UI (aceptable) |
| `sync_interval_minutes`, `stale_after_intervals` | `register-provider.ts:41-51` (sin UI) | `sync-catalog.ts` | ver B-1 |

- **Qué está mal:** el esquema declara política comercial que nada aplica; el admin ve una
  pantalla que no las expone y el sistema no las usa. Es deuda silenciosa: parece configurable
  y no lo es.
- **Bajo qué condiciones falla:** cuando el negocio asuma que cambiar `min_margin_pct` o
  `default_commission_pct` afecta precios; no afecta.
- **Qué sería mejor:** por cada columna, o se cablea (lectura + UI + test) o se elimina en una
  migración nueva. No dejarlas "por si acaso".
- **Sesión propuesta:** `admin` + dueño de precios (`catalogo`/`checkout`).

### A-8 — `price_rounding_step` se lee pero no se puede editar

**Severidad: ANTES DEL GO-LIVE** (depende de la pantalla de catálogo)

- **Evidencia:** `src/features/admin/data/catalog-schemas.ts:195` excluye
  `price_rounding_step` del update ("solo price_rounding_step" en
  `catalog-admin-ops.ts:374` explica que no se toca), y `price-resolver.ts:96` lo lee para
  redondear. `admin-config-view.tsx:122` deriva la edición a "su pantalla dueña", que no
  existe (A-1).
- **Qué está mal:** el redondeo de precios es una palanca comercial real y solo cambia por SQL.
- **Bajo qué condiciones falla:** cuando se quiera redondear a Bs 5/10.
- **Qué sería mejor:** incluirlo en la pantalla real de catálogo (A-1) junto a la edición de
  precios; test de `resolvePrice` con step 5 y 10.
- **Sesión propuesta:** `admin`.

### A-9 — `schema.sql` de la skill `database` no refleja `provider_accounts` ni 0015

**Severidad: ANTES DEL GO-LIVE** (fuente de verdad documental)

- **Evidencia:** `.cursor/skills/database/schema/schema.sql` contiene tablas hasta 0011
  (`categories`, `products`, ... `email_outbox`) pero no `provider_accounts` ni
  `provider_variants` (creadas en `db/migrations/0015_proveedores.sql:13-75`). La skill dice
  que esa carpeta "es la fuente de verdad del esquema"; hoy está desactualizada y un agente
  que la lea trabajará sobre un esquema incompleto.
- **Qué está mal:** drift entre migraciones aplicadas y el espejo documental.
- **Bajo qué condiciones falla:** cualquier fase SDD que diseñe sobre proveedores leyendo la
  skill.
- **Qué sería mejor:** regenerar el espejo desde `pg_dump --schema-only` y agregar un check
  (script) que compare tablas de la skill contra `information_schema`.
- **Sesión propuesta:** `base`/`ops` (tooling) + `database`.

### A-10 — Componentes y tablas sin consumidor

**Severidad: v1.1**

- **Evidencia (`scripts/audit-connectivity.mjs`):**
  - Componentes sin uso: `src/features/cuenta/components/account-*` (5 mocks),
    `src/features/order-confirmation/components/order-confirmation-view.tsx` (el flujo real usa
    `order-actions.tsx`), `src/features/product-detail/components/discount-code.tsx`,
    `src/features/admin/components/admin-placeholder-view.tsx`.
  - Tablas sin lectura/escritura en `src`: `page_versions`, `storefront_pages` (0004). No hay
    CMS que las consuma.
- **Qué está mal:** código muerto que aparenta features y confunde el inventario de
  conectividad; las tablas CMS son promesas sin implementación.
- **Bajo qué condiciones falla:** no falla; es deuda de mantenimiento.
- **Qué sería mejor:** borrar los componentes muertos (o conectarlos) y decidir el CMS: se
  implementa o se elimina el esquema en una migración nueva.
- **Sesión propuesta:** `storefront` (CMS) / limpieza.

### A-11 — `OrderConfirmationView` vs `OrderActions`: dos implementaciones del mismo paso

**Severidad: v1.1**

- **Evidencia:** `src/app/(shop)/pedido-confirmado/page.tsx` importa `OrderActions`
  (`order-actions.tsx`), no `OrderConfirmationView`; este último tiene su propio resumen,
  CTA y WhatsApp. Son divergentes (uno lee `useRouter`, el otro no).
- **Qué está mal:** dos fuentes de verdad para la misma pantalla; el componente huérfano
  puede quedar desactualizado y confundir un arreglo futuro.
- **Qué sería mejor:** consolidar en uno y eliminar el otro con su test.
- **Sesión propuesta:** `checkout-ui`.

---

## B. ADMIN–PROVEEDORES (brechas contra el pedido del dev)

Tabla de veredicto. Evidencia en la columna "dónde".

| # | Requerimiento | Veredicto | Dónde / evidencia |
| --- | --- | --- | --- |
| 1 | Sync configurable por proveedor (cada N min, 30 min a 8 h) + botón de sync forzado | **PARCIAL** | Columnas y lectura existen: `db/migrations/0015_proveedores.sql:19-22` (`sync_interval_minutes`, `stale_after_intervals`), leídas en `src/features/vemper/application/sync-catalog.ts:32-40`; el alta que las escribe es una action sin UI (`actions/register-provider.ts:41-51`). No hay botón "sincronizar ahora": el tick solo corre por cron; el admin no dispara sync. |
| 2 | Ver saldo y umbral por proveedor, alertas visibles | **EXISTE** (con matiz) | `src/features/admin/components/provider-card.tsx:113-190` muestra saldo, umbral editable y `low_balance_alerted_at`; el umbral global `provider_low_balance_usd` se lee en la misma tarjeta (línea 177). Matiz: la alerta no aparece en Operaciones: `src/features/admin/data/metrics.ts:169` documenta que `provider_low_balance_usd` "no está cableada" al panel; el operador tiene que entrar a Proveedores. |
| 3 | Pantalla/sección de productos por proveedor con validación de formato contra el nuestro | **NO EXISTE** | La tarjeta lista el espejo con `LIMIT 50` y 3 subconsultas por fila (`admin-providers.ts:120-136`); no hay pantalla de catálogo del proveedor, ni validación de `additional_fields` contra `input_schema`, ni chequeo de moneda/imágenes/keys. La pantalla de productos es mock (A-1). |
| 4 | Productos nuevos del proveedor aparecen creados ocultos/inactivos | **NO EXISTE** | `sync-catalog.ts:54-58` (INV-8): el sync "nunca crea productos ni variantes" — solo actualiza el espejo. La creación era manual vía `link-provider-variant.ts`, que no tiene UI (A-2). |
| 5 | El sync NUNCA pisa título/descripción/precios manuales; solo costo, stock y disponibilidad | **EXISTE** | `src/features/vemper/data/provider-variants.ts:103-115` actualiza únicamente `cost`, `cost_source_*`, `stock`, `is_active`, `missing_since`/`last_seen_at`; no toca `products.title/description` ni slots de precio. Los slots `manual` no se recalculan (el resolver solo deriva en `derived`: `price-resolver.ts:116-134`). **Ojo:** el sync sí pisa `provider_variants.external_title` (correcto, es el espejo). Al vincular, `applyProviderPriceSlots` escribe los 4 slots en `derived` (`provider-link.ts:121-171`): si el admin ya tenía precio manual, la vinculación lo cambia — es esperable al vincular, no en cada sync. |
| 6 | Todo precio y margen editable en el frontend | **NO EXISTE** | `catalog-admin-ops.ts:338` bloquea editar variantes con `provider_variant_id` ("solo con la acción de proveedores"), y esa acción no tiene UI (A-2). La pantalla de productos es mock (A-1). En la práctica, el admin no puede editar ningún precio. |

### B-1 — `sync_interval_minutes` no se puede tocar desde la pantalla del proveedor

- **Severidad: ANTES DEL GO-LIVE.** `src/features/admin/data/admin-providers.ts:194-206`
  solo acepta `enabled` y `low_balance_threshold_usd` en el update; `sync_interval_minutes`
  y `stale_after_intervals` quedan fuera. El alta (`register-provider.ts`) los fija una vez
  y no tiene UI.
- **Qué sería mejor:** agregar ambos campos al formulario del proveedor (validando rango
  30–480 min) y un botón "Sincronizar ahora" que llame al caso de uso del tick para ESE
  proveedor (no un cron global). Test de integración que cambie el intervalo y verifique la
  próxima corrida.
- **Sesión propuesta:** `admin` + `ops`.

### B-2 — La alerta de saldo bajo no llega a Operaciones

- **Severidad: v1.1** (visible en Proveedores, no bloquea).
- **Evidencia:** `metrics.ts:169` ("provider_low_balance_usd … no está cableada"); el panel
  Operaciones solo muestra pedidos/envejecimiento. `provider-card.tsx:170` muestra el saldo,
  así que la información existe pero exige navegar.
- **Qué sería mejor:** una alerta en el panel de Operaciones cuando
  `balance < low_balance_threshold` (misma query que la tarjeta) y deduplicación con
  `low_balance_alerted_at`.
- **Sesión propuesta:** `admin`/`ops`.

### B-3 — No hay validación del producto del proveedor contra `input_schema`

- **Severidad: BLOQUEA LANZAMIENTO** (es el corazón del punto 3).
- **Evidencia:** el espejo guarda `additional_fields` y `raw`
  (`provider-variants.ts:44-56`) sin contrastarlos con el `input_schema` de la variante
  local; tampoco se valida moneda (se asume USD: `verper-shape.ts:169`), ni que las
  imágenes sean `https`, ni que las keys requeridas existan. `mapVemperItem` tolera
  faltantes con `null` (`verper-shape.ts:230-300`), lo que posterga el error al reveal.
- **Bajo qué condiciones falla:** un plan nuevo del proveedor con otra forma (p. ej. sin
  `stock`, con precio en otra moneda, con `additional_fields` que no matchea el schema)
  entra al espejo y recién explota cuando el cliente compra.
- **Qué sería mejor:** al sincronizar, validar cada ítem contra el `input_schema` de la
  variante vinculada y marcar `validation_error` (columna nueva) para que la pantalla de
  proveedor (B-3) muestre el problema antes de publicar. Tests con fixtures inválidos.
- **Sesión propuesta:** `vemper` (validación) + `admin` (pantalla).

### B-4 — Productos nuevos del proveedor no se crean ocultos

- **Severidad: BLOQUEA LANZAMIENTO** (requisito explícito del dev).
- **Evidencia:** `sync-catalog.ts:54-58` documenta INV-8: el sync solo actualiza el espejo.
  La creación de un producto desde un plan es `link-provider-variant.ts` (manual) y esa
  action no tiene consumidor (A-2).
- **Qué sería mejor:** decidir el flujo: (a) sync crea `products.status='hidden'` +
  variante deshabilitada a partir de un plan no vinculado, o (b) el admin vincula desde una
  pantalla. En ambos casos, el producto nace oculto y el admin lo publica. Requiere spec
  (cambia el contrato del sync).
- **Sesión propuesta:** `vemper` + `catalogo` (spec nueva; hoy INV-8 lo prohíbe).

### B-5 — El admin no puede editar precios de variantes de proveedor

- **Severidad: BLOQUEA LANZAMIENTO** (requisito 6).
- **Evidencia:** `catalog-admin-ops.ts:330-340` rechaza `updateVariant` si
  `provider_variant_id !== null` o `fulfillment_type` empieza con `provider_`; el camino
  alternativo (`link-provider-variant.ts:169`) fija los 4 slots y no tiene UI. Resultado:
  para una variante de proveedor, ningún precio es editable desde el frontend.
- **Qué sería mejor:** permitir editar los slots `manual` (y el margen si el slot es
  `derived`) sin pasar por la vinculación, con allowlist de campos y validación de moneda.
  El sync ya respeta `manual` (B-5 punto 5), así que es seguro.
- **Sesión propuesta:** `catalogo` + `admin`.

### B-6 — No hay pantalla de catálogo por proveedor

- **Severidad: BLOQUEA LANZAMIENTO** (requisito 3).
- **Evidencia:** la única vista es la tarjeta de proveedor con el espejo limitado a 50 filas
  (`admin-providers.ts:120-136`), sin paginación, sin búsqueda, sin columnas de stock por
  precio (ZonaMovie) vs saldo en créditos (Vemper), y sin estado de validación.
- **Qué sería mejor:** ruta `/admin/proveedores/[id]/productos` con tabla paginada
  (keyset), columnas por modelo de negocio, filtros (sin vincular, error de validación,
  inactivo) y acciones (vincular, desvincular, editar margen). Test de render con 60 filas.
- **Sesión propuesta:** `admin` + `vemper`.

---

## C. AUTENTICACIÓN

### C-1 — Google OAuth no existe en código, specs ni env

- **Estado: NO EXISTE.**
- **Evidencia:** `rg -i "google|oauth|openid"` en `src/`, `specs/`, `.env.example` solo
  devuelve el botón mock de la UI de login (`src/features/auth/components/*`) y comentarios;
  no hay ruta, callback, tabla de identidades ni dependencia. El esquema tiene
  `users.password_hash NOT NULL` (`db/migrations/0001_usuarios.sql:8`) y no hay
  `user_identities`/`oauth_accounts` (`information_schema`).
- **Consecuencia:** cualquier login social requiere migración (tabla de identidades +
  `password_hash` nullable), flujo OAuth (state/PKCE), y decisión de vinculación.

### C-2 — Requisitos para la spec de Google login (propuesta)

1. **Tabla de identidades** `user_identities (user_id, provider, provider_subject,
   email_at_provider, email_verified, created_at)` con unique `(provider, provider_subject)`.
   `users.password_hash` pasa a nullable (migración nueva, no editar 0001).
2. **Vinculación por correo SOLO si `email_verified_at IS NOT NULL`** en `users` **y**
   `email_verified === true` en el claim de Google. Si alguna de las dos falta: crear
   cuenta nueva o rechazar, **nunca** auto-vincular (evita takeover por correo no
   verificado).
3. **Prohibido** vincular por coincidencia de email sin verificación en ambos lados; el
   caso "cuenta local sin verificar + Google verificado" se resuelve con un paso de
   confirmación (correo al titular) o cuenta separada.
4. **Formularios con aviso permanente** "¿Te registraste con Google?" junto al campo de
   contraseña (login, registro, recuperación), con enlace al flujo social.
5. **Correo de recuperación dice el método real:** si la cuenta es solo-Google, el correo
   debe decir "esta cuenta usa Google; recuperá el acceso desde Google", no "restablecé tu
   contraseña" (hoy el template es genérico: `password-reset.ts:57`).
6. **Mensajes uniformes:** el callback no debe distinguir "no existe" de "existe sin
   Google"; misma respuesta y mismo tiempo (anti-enumeración, igual que
   `login.ts:65-80`).
7. **Rate limit y logs de seguridad** en callback y vinculación (login fallido, vínculo,
   cambio de rol) con IP/userId, igual que el resto.
8. **Sesión:** reusar `createSession` y la revocación existente; no introducir cookies
   paralelas.

### C-3 — Rate limit en memoria: se evade con más de una instancia

- **Severidad: ANTES DEL GO-LIVE.**
- **Evidencia:** `src/lib/rate-limit/memory-rate-limit.ts:9-30` (Map en proceso) usado por
  login (`login.ts:39`), registro, reset y chat; las claves viven en
  `src/lib/account/rate-limit-keys.ts:10-40`. No hay store compartido (Redis/DB).
- **Bajo qué condiciones falla:** deploy con ≥2 réplicas (Dokploy escala) o reinicio: cada
  proceso tiene su propio contador; N intentos × N réplicas. También se pierde al reiniciar.
- **Qué sería mejor:** rate limit respaldado por BD (`rate_limit_events` con ventana) o
  Redis; si se mantiene memoria, documentar que solo vale para 1 réplica y fijarlo en el
  deploy. Test con dos "instancias" (dos módulos) es difícil; al menos test de la query.
- **Sesión propuesta:** `acceso` + `ops`.

### C-4 — La UI de Cuenta muestra el `detail` crudo del servidor

- **Severidad: ANTES DEL GO-LIVE** (fuga de internos hacia el cliente).
- **Evidencia:** `src/features/cuenta/components/password-form.tsx:45` y
  `password-reset-form.tsx:52` hacen `setError(err.detail)`; el contrato (`problem.ts`)
  prevé mensajes de negocio, pero cualquier `detail` nuevo (p. ej. validación de política)
  se renderiza tal cual. En el login el mensaje es uniforme (bien).
- **Qué sería mejor:** mapear `code` → copy de UI en el cliente y mostrar `detail` solo
  como fallback genérico; nunca renderizar el mensaje de una excepción no controlada.
- **Sesión propuesta:** `cuenta`.

### C-5 — Cambio y recuperación de contraseña: implementados y razonables

- **Estado: EXISTE.** Evidencia: cambio autenticado con revocación de las demás sesiones
  (`src/lib/account/password-change.ts`), reset con token de un uso, hash y expiración
  (`password-reset.ts:40-90`), rate limit por IP/correo, Turnstile en reset, correo
  post-commit. Mensajes uniformes ("si el correo existe…").
- **Matiz:** el rate limit es el de C-3 (memoria) y el aviso "¿te registraste con Google?"
  no existe (C-2.4). El correo de reset no distingue método (C-2.5).

### C-6 — Enumeración de cuentas: mitigada en login/registro/reset

- **Estado: OK.** `login.ts:65-80` devuelve `INVALID_CREDENTIALS` para usuario inexistente
  y contraseña mala; registro ejecuta Argon2 señuelo (comentario en `register.ts:86-100`);
  reset responde igual exista o no (`password-reset.ts:57`). No se encontró un endpoint que
  filtre existencia. **NO VERIFICADO:** tiempos de respuesta comparables (no se midió
  latencia en esta auditoría).

---

## D. CONFORMIDAD CON EL STACK `.cursor`

Chequeo contra reglas y skills (error-contract, data-safety, backend-reference,
mutation-testing, test-infra, nextjs-reference, database). Veredicto por punto, con evidencia.

| Regla / esperado | Veredicto | Evidencia |
| --- | --- | --- |
| Errores de API RFC 9457 (`problem+json`, `code`, `correlationId`) | **PARCIAL** | El helper cumple (`src/lib/errors/problem.ts:40-70`); 5 rutas relanzan y un throw no controlado no pasa por el helper: `src/app/api/account/email-verification/resend/route.ts:46`, `.../confirm/route.ts:42`, `src/app/api/auth/password-reset/request/route.ts:48`, `.../complete/route.ts:60`, `src/app/api/account/password/route.ts:78`. |
| 500 sin `problem+json` | **CONFIRMADO** | Un throw en RSC/render no tiene handler: no existe `error.tsx` ni `global-error.tsx` en `src/app/**` (`find` vacío). El usuario ve la pantalla genérica de Next (HTML), no el contrato. |
| `correlationId` en header de respuesta | **NO** | `problem.ts:54-67` solo lo pone en el body; no hay `headers().set(...)` ni middleware que propague el header. |
| CSP / cabeceras de seguridad | **NO EN CÓDIGO** | `next.config.ts` no declara `headers()`; no hay `middleware.ts` (`find src -name middleware.ts` vacío). **NO VERIFICADO** si el proxy de Dokploy agrega CSP/HSTS; no se inspeccionó el deploy. |
| Logging estructurado (JSON, evento + campos) | **INCONSISTENTE** | `src/lib/log/app-log.ts` define el contrato (`logEvent` JSON); 27 llamadas `console.error("texto", objeto)` en 24 archivos (p. ej. `handle-webhook.ts:174`, `metrics.ts:150`) rompen el formato y duplican ruido. |
| Arch guard | **0 errores / 163 warnings** | `node .cursor/scripts/sdd/arch-guard.mjs src` → `601 módulos, 2291 dependencias, 0 errores, 163 warnings` (uno: `link-provider-variant.ts → admin/data/index.ts`). |
| Mutation testing en camino crítico | **NO CORRIDO** | `specs/vemper/STATUS.md:271`: "U8 (mutation testing Stryker) queda fuera de este ciclo". El recibo no lo exige, pero la spec lo dejó pendiente. |
| Lint / typecheck | **OK** | Gate del recibo verde (`lint`, `tsc --noEmit`) en las corridas registradas. |
| Aislamiento de la suite | **FALLA** | Ver D-7: tres tests dependen del layout/volumen de la BD compartida. |
| `schema.sql` como fuente de verdad | **DRIFT** | Ver A-9 (`provider_accounts`/0015 faltan en la skill `database`). |
| Rate limit compartido | **NO** | Ver C-3 (memoria por proceso). |
| Tests de seguridad exigidos | **PARCIAL** | Hay tests de authz/reveal por módulo; no hay test de "500 no filtra internos" ni de CSP. |

### D-1 — Un error no controlado en el render no devuelve `problem+json`

- **Severidad: ANTES DEL GO-LIVE.**
- **Evidencia:** no existe `src/app/error.tsx` ni `src/app/global-error.tsx`; las 5 rutas de
  D-1 relanzan (`throw error`) fuera de cualquier `try` de formateo. En Next 16 el throw de
  un Server Component se resuelve con la página de error por defecto (HTML en producción).
- **Bajo qué condiciones falla:** una excepción de BD/timeout en una página (no en una ruta
  API) devuelve HTML sin `code`/`correlationId`; el cliente no puede mapear el error.
- **Qué sería mejor:** `app/error.tsx` + `global-error.tsx` que rendericen el contrato (o al
  menos `retry` + `correlationId` visible), y envolver las 5 rutas en `internalFailure(...)`
  como ya hacen las demás. Test que fuerce un throw y verifique `content-type`.
- **Sesión propuesta:** `base`/`ops`.

### D-2 — El `correlationId` no viaja en header

- **Severidad: v1.1.**
- **Evidencia:** `problem.ts:62-67` construye el body con `correlationId`; ninguna ruta hace
  `response.headers.set("x-correlation-id", ...)`. El cliente puede leerlo del body, pero
  proxies/logs no lo correlacionan.
- **Qué sería mejor:** setear el header en `toProblemResponse` y en respuestas OK de rutas
  críticas; loguear el header en el borde.
- **Sesión propuesta:** `base`.

### D-3 — Sin CSP ni cabeceras de seguridad en el repo

- **Severidad: ANTES DEL GO-LIVE** (XSS/clickjacking en un ecommerce con pagos).
- **Evidencia:** `next.config.ts` solo tiene `images.remotePatterns` y `poweredByHeader:
  false` (verificado por lectura); no hay `async headers()`. No existe middleware.
- **Bajo qué condiciones falla:** cualquier XSS almacenado (chat, títulos de producto) corre
  sin CSP; el sitio es embebible (sin `frame-ancestors`). **NO VERIFICADO** si Traefik/Dokploy
  agrega HSTS/CSP: hay que mirar el deploy.
- **Qué sería mejor:** `headers()` en `next.config.ts` con CSP (allowlist de
  `res.cloudinary.com`, `fonts.gstatic.com`, Turnstile), `X-Frame-Options: DENY` o
  `frame-ancestors 'none'`, `Referrer-Policy`, `HSTS` en prod. Test con `curl -I`.
- **Sesión propuesta:** `ops` (deploy) + `base`.

### D-4 — Logging mixto: `console.error("texto", objeto)` en 24 archivos

- **Severidad: v1.1.**
- **Evidencia:** `rg -c 'console\.error\(' src` → 27 llamadas en 24 archivos; `app-log.ts`
  define el formato JSON con `event`/campos. Ejemplos: `handle-webhook.ts:174`,
  `src/features/admin/data/metrics.ts:150`.
- **Bajo qué condiciones falla:** los logs de esas rutas no son parseables por el mismo
  pipeline; un incidente con `correlationId` no se puede reconstruir.
- **Qué sería mejor:** migrar a `logEvent` (o `console.error(JSON.stringify({...}))`) y
  prohibir `console.*` con un lint rule; un test que capture stdout y parsee JSON.
- **Sesión propuesta:** `ops`/`base`.

### D-5 — 163 warnings de arquitectura

- **Severidad: ANTES DEL GO-LIVE** (deuda que el gate no bloquea pero degrada).
- **Evidencia:** salida de `arch-guard`: 163 warnings, 0 errores. El más citado:
  `link-provider-variant.ts → admin/data/index.ts` (feature importando el barril de otra
  feature).
- **Qué sería mejor:** triage por tipo (imports por barril, ciclos) y bajar el número con
  un objetivo por release; no silenciar el guard.
- **Sesión propuesta:** `base`.

### D-6 — Mutation testing (Vemper U8) no ejecutado

- **Severidad: ANTES DEL GO-LIVE** (camino crítico de fulfillment).
- **Evidencia:** `specs/vemper/STATUS.md:271` lo declara fuera del ciclo; no hay reporte de
  Stryker en `reports/mutation/` para Vemper (`ls` solo tiene `local-pg.env` y artefactos
  de la suite).
- **Qué sería mejor:** correr Stryker sobre `src/features/vemper/application/*` con umbral
  acordado (p. ej. 60% mutation score en `create-provider-order` y `reconcile`), y registrar
  el reporte en el STATUS.
- **Sesión propuesta:** `vemper` + `verify`.

### D-7 — La suite de verificación es no determinista (bloquea el propio gate)

- **Severidad: ANTES DEL GO-LIVE** (rompe el recibo y el "verify verde"; un CI rojo
  intermitente entrena a ignorar el gate).
- **Evidencia (tres fallos reproducidos en esta auditoría, sin tocar `src/**`):**
  1. `tests/admin/stock-inventory.test.ts:324` — `listInventoryOptions(limit: 500)` asume
     que la variante sembrada entra en las primeras 500 por título. Con ≥500 variantes en la
     BD compartida (p. ej. un benchmark), falla. Me pasó al sembrar 1.000 variantes en
     `playnex_aud_test`.
  2. `tests/admin/stock-import.test.ts:217` y `:183` — `SELECT ... WHERE variant_id = $1
     ORDER BY created_at LIMIT 1` sin tie-breaker: con dos unidades insertadas en el mismo
     milisegundo devuelve cualquiera (`CODIGO-2` en vez de `CODIGO-1`). El resultado cambió
     según el layout físico de `stock_units` (empeoró tras borrar 50k filas y se estabilizó
     con `VACUUM FULL`).
  3. `tests/checkout/refund-state-email.test.ts:404` — `const now = new Date()` **antes**
     de `insertJob`, y `claimRefundEmailJobs` filtra `run_at <= now`: si el INSERT cae en el
     milisegundo siguiente, el job no se reclama (`[]` vs `[job]`).
- **Bajo qué condiciones falla:** bajo carga, en máquinas lentas, o con datos residuales en
  la BD compartida. En esta sesión, `npm run sdd:verify` fue rojo 5 veces por estas causas y
  verde en 5 (mismo árbol).
- **Qué sería mejor:** (a) ordenar con tie-breaker `ORDER BY created_at, id` en los tests y
  en la query de import; (b) `limit` del selector por encima del volumen real o filtrar por
  el `variantId` sembrado; (c) capturar `now` **después** del INSERT o usar
  `run_at = now()` con margen; (d) BD dedicada por suite o limpieza de residuos antes de
  correr. Nada de esto se aplicó (solo lectura).
- **Sesión propuesta:** `base` (infra de tests) + dueños de admin/checkout.

---

## E. SECRETOS EN REPOSO

### E-1 — BLOQUEA LANZAMIENTO: el webhook de Vemper guarda gift cards en claro en `webhook_events`

- **Severidad: BLOQUEA LANZAMIENTO.**
- **Evidencia:**
  - `db/migrations/0001_baseline.sql:482-494`: `webhook_events.raw_body text NOT NULL`
    ("bytes originales para re-verificar firma") y `payload jsonb`, sin cifrado ni
    retención.
  - `src/features/vemper/application/handle-webhook.ts:165-169`: inserta `rawBody` (string
    completo del POST) y `payload` (JSON normalizado).
  - `src/features/vemper/domain/vemper-shape.ts:191,200-226`: `normalizeVemperOrder` extrae
    `gift_cards` (código + PIN) y los incluye en el objeto normalizado que se persiste como
    `payload`.
- **Qué está mal:** el mismo dato que Entrega protege con AES-256-GCM en
  `deliveries.content_enc` (`keyring.ts:27`) queda en claro, indefinidamente, en una tabla
  que además se consulta para idempotencia. Un dump, un backup o un `SELECT` de soporte
  expone códigos canjeables.
- **Bajo qué condiciones falla:** cualquier backup/restore, acceso de lectura a la BD,
  réplica de analítica, o log de query. No requiere un atacante sofisticado.
- **Qué sería mejor:** (1) no guardar `payload`/`raw_body` completos: guardar solo
  `event_id`, tipo, hash del body y el resultado del procesamiento; si la firma exige el
  body, cifrarlo con el keyring (columnas `raw_body_enc`/`payload_enc`) y descifrar solo en
  la verificación; (2) retención con purge (E-2); (3) restringir grants de la tabla.
  Migración nueva + tests que verifiquen que el body persistido no contiene `code`/`pin`.
- **Sesión propuesta:** `vemper` + `entrega` (keyring) + `database`. Es cambio de contrato
  de datos: SDD completo.

### E-2 — `webhook_events` no tiene purga

- **Severidad: ANTES DEL GO-LIVE.**
- **Evidencia:** `src/lib/db/purge.ts:19-23` solo purga `sessions`, `user_tokens` y
  `refund_guest_contact`; ninguna función toca `webhook_events` ni `provider_orders`. La
  tabla crece con cada webhook (incluidos los de pago) y retiene cuerpos para siempre.
- **Qué sería mejor:** `purge_webhook_events(days)` en la misma rutina (con presupuesto),
  p. ej. 90 días; test de que no borra pendientes (`processed_at IS NULL`). Coordinar con la
  ventana de re-verificación de firma.
- **Sesión propuesta:** `ops`/`vemper`.

### E-3 — Resto de los almacenes: sin secretos en claro (verificado)

| Almacén | Contenido | Veredicto |
| --- | --- | --- |
| `deliveries.content_enc` | códigos/PIN cifrados con keyring AES-256-GCM (`db/migrations/0001_baseline.sql:506`, `keyring.ts:27`) | OK |
| `provider_orders.request_payload/response_payload` | allowlist (`create-provider-order.ts:379-390`): ids, flags, `has_credentials`; nunca códigos | OK |
| `provider_requests` | sin bodies; solo método, endpoint, status, duración, correlación, error (`provider-requests.ts:24-30`, comentario AC-E1.1 línea 61) | OK |
| `messages.body` | texto plano; `kind='credential'` **no tiene emisor** hoy (solo migración `0001_baseline.sql:549`), así que no hay credenciales guardadas ahí | OK hoy, riesgo si se usa |
| `audit_log.after/before` | `changed_keys` con nombres de campo, no valores (`admin/data/audit-log.ts:35`) | OK |
| Logs de aplicación | `app-log.ts` no loguea contenido; los webhooks no loguean body (verificado en `handle-webhook.ts`) | OK |

### E-4 — Nota sobre `messages.kind='credential'`

- **Severidad: v1.1.** Si se implementa el chat con envío de credenciales (A-3), el `body`
  es `text` plano. Antes de usarlo: cifrar el body con el keyring y purgar al cerrar el hilo,
  o prohibir credenciales por chat. Hoy no hay exposición porque no hay emisor.

---

## F. VARIABLES DE ENTORNO

Generado con `scripts/audit-env.mjs` (solo nombres y estado) → `docs/ops/env-produccion.md`.
El script cruza `process.env.*`/`env.*` de `src/`, `scripts/`, `emails/` contra
`.env.example`, `.env`, `.env.local` y `.env.production`.

**Límite:** en este worktree **no existen** `.env`, `.env.local` ni `.env.production`
(los archivos viven en `/root/proyectos/ecommerce` y la regla prohíbe abrirlos). Por eso la
columna "estado en archivos de valores" es **NO VERIFICADO** en todos los casos; la
comparación posible es contra `.env.example` (que sí está versionado) y contra el código.

### F-1 — Turnstile: el código acepta 3 nombres y `.env.example` no declara ninguno

- **Severidad: ANTES DEL GO-LIVE** (un deploy que olvide el secreto desactiva el captcha o
  lo rompe en silencio).
- **Evidencia:** `src/features/checkout/lib/turnstile/verify.ts:15-18` lee
  `TURNSTILE_SECRET_KEY`, `CLOUDFLARE_TURNSTILE_SECRET_KEY` y `TURNSTILE_SECRET` en ese
  orden; `.env.example` no contiene ninguna de las tres (`node scripts/audit-env.mjs`:
  "no está en .env.example" para las tres).
- **Bajo qué condiciones falla:** Dokploy define `CLOUDFLARE_TURNSTILE_SECRET_KEY` y el
  código la encuentra (ok); pero el operador que siga `.env.example` no sabrá que existe,
  y un typo deja el captcha sin secreto (el verify debe fallar cerrado: verificar).
- **Qué sería mejor:** elegir UN nombre canónico (`TURNSTILE_SECRET_KEY`), declararlo en
  `.env.example` y dejar los alias como deprecados con log de warning; test de config.
- **Sesión propuesta:** `ops` + `checkout`.

### F-2 — `VEMPER_WEBHOOK_URL` no la lee nadie

- **Severidad: v1.1** (variable fantasma en la documentación conceptual).
- **Evidencia:** `rg VEMPER_WEBHOOK_URL src scripts emails` → sin resultados. El webhook de
  Vemper se configura en el panel del proveedor, no en el código; no hace falta la variable.
- **Qué sería mejor:** si no se usa, no pedirla en el runbook de Dokploy (evita que el
  operador cargue una var muerta); si se usa para construir la URL de callback, unificar.

### F-3 — `ZONAMOVIE_MIN_INTERVAL_MS` documentada en 250 ms (el negocio pide 1500)

- **Severidad: ANTES DEL GO-LIVE** (throttle 6× más agresivo contra el proveedor).
- **Evidencia:** `.env.example:86` → `# ZONAMOVIE_MIN_INTERVAL_MS=250`; el default del
  código también es 250 (`http-zonamovie-client.ts:33`); el pedido del dev es 1500. Si el
  operador no define la variable, el cliente dispara cada 250 ms.
- **Bajo qué condiciones falla:** barridos de reconciliación con varias páginas → ráfaga
  contra la API; riesgo de 429/ban.
- **Qué sería mejor:** default 1500 en código y en `.env.example`; validar en el arranque
  que el valor efectivo sea ≥1000 (log de warning si no).
- **Sesión propuesta:** `vemper` + `ops`.

### F-4 — `PLAYNEX_COOKIE_SECURE` se lee y no está documentada

- **Severidad: v1.1.**
- **Evidencia:** `src/lib/session/cookie.ts:27` y `cookie-options.ts:12` la leen; no está en
  `.env.example`. En producción `NODE_ENV=production` ya fuerza `secure`; la var sirve para
  previews. Documentarla o quitarla.

### F-5 — Grupos y estado (inventario resumido)

| Grupo | Variables (nombres) | Dónde está declarado | Observación |
| --- | --- | --- | --- |
| Base | `DATABASE_URL`, `DBMATE_DATABASE_URL`, `NEXT_PUBLIC_APP_URL` | `.env.example` (las dos DATABASE comentadas; APP_URL definida) | OK |
| Keyring | `PLAYNEX_DATA_KEYRING` | `.env.example` **vacía** | Obligatoria en prod; si falta, Entrega falla cerrado (no entrega) |
| SMTP | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` | `.env.example` (comentadas) | Sin ellas no sale ningún correo; el arranque no lo verifica |
| Turnstile | `TURNSTILE_SECRET_KEY` (± alias) | **no declarado** | F-1 |
| Pagos | `BINANCE_PAY_*` (6) | `.env.example` (comentadas) | Webhooks de pago dependen de la pública |
| Proveedores | `VEMPER_API_URL`/`VEMPER_API_BASE_URL`/`VEMPER_SECRET_KEY`/`VEMPER_WEBHOOK_SECRET`, `ZONAMOVIE_API_BASE_URL`/`ZONAMOVIE_API_KEY`, `*_HTTP_TIMEOUT_MS`, `ZONAMOVIE_MIN_INTERVAL_MS` | `.env.example` (comentadas; `VEMPER_API_URL` no está, pero el código la lee) | F-3; `VEMPER_API_URL` es alias no documentado |
| Ops | `CRON_SECRET`, `CRON_SECRET_PREVIOUS`, `TRUST_PROXY_HOPS`, `ANTIFRAUD_PURGE_DAYS` | `.env.example` (comentadas) | `TRUST_PROXY_HOPS` debe reflejar el proxy real (IP spoofing) |
| Tests | `DATABASE_URL_TEST`, `PLAYNEX_TEST_*`, `PLAYNEX_DB_HARNESS`, `PLAYNEX_REQUIRE_DB` | `.env.example` (solo DATABASE_URL_TEST) | No van a producción |
| Google | — | — | No hay ninguna variable (C-1) |

### F-6 — `docs/ops/env-produccion.md`

Generado y commiteado. Lista de **nombres** que Dokploy necesita, con la lectura en código y
el estado en `.env.example`; sin valores. Es la lista para cargar en el panel.

---

## G. CARGA REAL, EXPLAIN Y REPRODUCIBILIDAD

### G-1 — ANTES DEL GO-LIVE: `dynamic` en desuso con la caché de componentes activa

- **Severidad: ANTES DEL GO-LIVE** (era BLOQUEA; degradado al no poder reproducir el error de build, ver abajo).
- **Evidencia:**
  - `next.config.ts:6` → la caché de componentes habilitada (`true`).
  - **14 páginas** y **17 route handlers** exportan `export const dynamic = "force-dynamic"`
    (p. ej. `src/app/(admin)/admin/page.tsx:12`, `src/app/(admin)/admin/pedidos/page.tsx:14`,
    `src/app/(cuenta)/cuenta/ajustes/page.tsx:10`).
  - La guía oficial instalada en el repo dice, textual: "**Remove the config.** Without
    Cache Components, `dynamic = 'force-dynamic'` …" y lista el codemod de opt-out
    (`node_modules/next/dist/docs/01-app/02-guides/migrating-to-cache-components.md:136-155`).
  - La corrida de cierre de esta auditoría (`npm run build`, log en `/tmp/audit-build.log`)
    **no llegó a compilar**: abortó antes con `Could not find the Next.js package
    (next/package.json)` por el symlink de `node_modules` (ver G-2). Es decir, en esta
    corrida el error de la directiva **no se pudo reproducir**.
- **Qué es VERIFICADO y qué no:**
  - **VERIFICADO:** la no conformidad código ↔ guía oficial (la doc manda quitar la
    directiva; el código la usa en 14 páginas y 17 handlers).
  - **VERIFICADO (contra el código de Next instalado):** el build **tolera** la directiva
    cuando la caché de componentes está activa — `node_modules/next/dist/build/utils.js:758-766`
    solo deja de forzar `revalidate = 0`. No se encontró una ruta que la convierta en error
    de build; el efecto real es que el export queda sin efecto (config muerta).
  - **NO VERIFICADO:** que `next build` falle específicamente por esa directiva. Una
    tentativa anterior (antes de este cierre) mostró un error en
    `(admin)/admin/page.tsx` y `(admin)/admin/pedidos/page.tsx`, pero no quedó log archivado
    y no se pudo re-confirmar con un `node_modules` resoluble (G-2). La lectura del código
    de Next sugiere más un warning/insight que un error: **hay que confirmarlo en un build
    real antes de tratarlo como bloqueante**.
- **Bajo qué condiciones falla:** no está demostrado que falle; lo demostrado es que la
  directiva es inútil bajo esta config y que la guía oficial pide quitarla. Confirmar en la
  sesión que arregle G-2.
- **Qué sería mejor:** quitar los `dynamic` de las 14 páginas (dejar que los datos de
  request sean request-time), y para los route handlers evaluar si el export sigue siendo
  válido; correr el codemod `cache-components-instant-false` donde haga falta. Es cambio de
  borde (config): SDD.
- **Sesión propuesta:** `ops` + `storefront`/`admin` (por página).

### G-2 — Build/E2E bloqueado en el worktree (limitación de la auditoría)

- **Evidencia (reproducida en el cierre, log `/tmp/audit-build.log`):**
  ```
  ▲ Next.js 16.4.6 (Turbopack)
  > Build error occurred
  Error: Turbopack build failed with 1 error:
  ./src/app
  Error: Could not find the Next.js package (next/package.json)
  Resolved from: /root/proyectos/playnex-auditoria/src/app
  ```
  `node_modules` es un symlink a `/root/proyectos/ecommerce/node_modules` (fuera del root
  del worktree); Turbopack no resuelve paquetes fuera del workspace. El build aborta en
  `Creating an optimized production build ...`, antes de typecheck/compilación.
- **Nota de operación:** el task "build en background" reportó `exit 0`, pero eso es solo el
  `nohup ... &` que lanza el proceso; el build real **falló** (arriba). No confundir el exit
  del lanzador con el del build.
- **Consecuencia:** los escenarios de G-3 quedan **NO VERIFICADO** de punta a punta:
 100 pedidos por HTTP, proveedor caído/recuperado, saldo agotado, webhooks duplicados y
  fuera de orden. Se documenta el plan reproducible para cuando el build esté arreglado.
- **Qué sería mejor:** `npm ci` (o copiar `node_modules` sin symlink) dentro del worktree
  antes de buildear; o fijar `turbopack.root` al directorio padre común (cambio de config:
  requiere SDD). No se hizo: escritura limitada a `docs/**` y `scripts/audit-*.mjs`.

### G-3 — Plan reproducible del E2E (para la sesión que arregle G-2)

1. `cp -r node_modules` (o `npm ci`) en el worktree y `npm run build`.
2. `DATABASE_URL=…playnex_aud_test node --env-file=.env.local .next/standalone/server.js`.
3. Dobles HTTP locales de Vemper y ZonaMovie (el cliente ZonaMovie exige `https`: montar
   TLS autofirmado o un proxy local; **no** relajar la regla).
4. 100 pedidos: wallet + confirmación QR admin; medir creados/pagados/entregados, unicidad
   de `provider_orders` (idempotency key), tiempo de drenaje con `max_orders_per_minute`.
5. Proveedor caído: cortar el doble, verificar `pending`/retry con backoff y recuperación.
6. Webhooks: reenviar el mismo `event_id` (debe deduplicar por unique) y enviar eventos
   fuera de orden (debe reconciliar por `GET /orders/:id`).
- **Estado: NO VERIFICADO** (no se pudo levantar la app).

### G-4 — EXPLAIN sobre 100k pedidos / 1.000 variantes / 50k unidades

Medido en `playnex_aud_test` con `scripts/audit-seed-explain.mjs` (antes de limpiar los
datos de benchmark). Los números son de esa corrida; no son un SLA.

| Consulta | Tiempo | Plan | Lectura |
| --- | --- | --- | --- |
| Admin · lista sin filtros (`ORDER BY created_at DESC, id DESC LIMIT 51`) | 29.9 ms | **Seq Scan sobre `orders`** + Sort | falta índice compuesto `(created_at DESC, id DESC)`; con 100k ya es seq scan |
| Admin · filtrada (`status='paid', needs_attention=false`) | 0.1 ms | Index Scan (`ix_orders_status_time`) | OK |
| Admin · count del "ver más" | ~8 ms | Seq Scan `orders` + Hash Join con `users` | el count recorre toda la tabla; aceptable a 100k, vigilar a 1M |
| Cuenta · pedidos del usuario (keyset) | 0.2 ms | Index Scan (`ix_orders_user`) | OK |
| Proveedores · espejo 50 filas (3 subqueries/fila) | ~1-2 ms | Nested Loop con índices | OK a 50; la pantalla no pagina (B-6) |

**Propuesta (G-5):** migración con
`CREATE INDEX ix_orders_admin_keyset ON orders (created_at DESC, id DESC);`
y medir de nuevo. No se aplicó (solo lectura).

### G-6 — Reconciliación de ZonaMovie: N intents en duda NO comparten escaneo

- **Severidad: ANTES DEL GO-LIVE** (costo/rate-limit del proveedor).
- **Evidencia:** `scripts/audit-provider-scan-cost.mjs` modela el cliente real:
  `RECONCILE_MAX_PAGES = 10`, `RECONCILE_PER_PAGE = 200`, `RETRY_BATCH_LIMIT = 50`
  (`src/features/vemper/adapters/zonamovie/*`), y `GET /lines` **no filtra por `notes`**:
  hay que traer páginas y comparar en memoria.
- **Resultado:** con 50 intents en duda (lote máximo), el peor caso es **50 × (1 listado +
  10 páginas) = 550 requests**; no hay un escaneo único compartido entre intents.
- **Qué sería mejor:** un barrido único por tick (traer páginas una vez y resolver todos
  los intents contra el snapshot), con caché TTL corto; o filtrar por plan/`notes` si el
  proveedor lo permite (hoy no). Test de conteo de requests con doble HTTP.
- **Sesión propuesta:** `vemper`.

---

## H. DEUDA CONSOLIDADA

Fuentes: `specs/*/STATUS.md`, `docs/auditoria/INFORME.md`,
`docs/ops/ENMIENDA-U17-query-budget.md`, `docs/ops/heartbeat.md` y hallazgos de este
informe. Dueño = sesión propuesta; orden = secuencia sugerida (1 = primero).

| # | Deuda | Dueño | Orden | Referencia |
| --- | --- | --- | --- | --- |
| 1 | Gift cards en claro en `webhook_events` (E-1) | `vemper`+`entrega` | 1 | §E-1 |
| 2 | Build no ejecutable en el worktree (G-2) y `dynamic` en desuso (G-1) | `ops`/`storefront` | 2 | §G-1, G-2 |
| 3 | Admin de productos/clientes/soporte mock (A-1) + 27 actions sin UI (A-2) | `admin`/`catalogo` | 3 | §A-1, A-2 |
| 4 | Pantalla por proveedor + validación + sync forzado (B-3/B-4/B-6) | `admin`+`vemper` | 4 | §B |
| 5 | Precios/márgenes no editables en variantes de proveedor (B-5) | `catalogo` | 5 | §B-5 |
| 6 | Suite flaky / BD compartida (D-7) | `base` | 6 | §D-7 |
| 7 | Chat sin UI (A-3) | `entrega-chat` | 7 | §A-3 |
| 8 | Soporte placeholder + settings sin cablear (A-4) | `storefront` | 8 | §A-4 |
| 9 | Rate limit en memoria (C-3) | `acceso`+`ops` | 9 | §C-3 |
| 10 | Sin error boundary ni CSP (D-1/D-3) | `base`/`ops` | 10 | §D |
| 11 | `reservation_ttl_minutes` y `reseller_discount_pct` hardcodeados (A-5/A-6) | `checkout` | 11 | §A-5, A-6 |
| 12 | 163 warnings de arch (D-5) | `base` | 12 | §D-5 |
| 13 | Mutation testing Vemper U8 (D-6) | `vemper` | 13 | `specs/vemper/STATUS.md:271` |
| 14 | `schema.sql` de la skill desactualizado (A-9) | `database`/`ops` | 14 | §A-9 |
| 15 | `webhook_events` sin purge (E-2) | `ops` | 15 | §E-2 |
| 16 | `MODULE_TYPELESS_PACKAGE_JSON` (warning en toda la suite) | `base` | 16 | `docs/auditoria/INFORME.md:230` |
| 17 | `tick_runs` no existe (heartbeat sin historial en BD) | `ops` | 17 | `docs/ops/heartbeat.md:182` |
| 18 | U17 query budget (enmienda) | `ops` | 18 | `docs/ops/ENMIENDA-U17-query-budget.md` |
| 19 | `checkout-ui` sin sello / bloques "Aprobación DEV: PENDIENTE" viejos | dueño de cada spec | 19 | `specs/catalogo/STATUS.md:97`, `specs/cuenta/STATUS.md:173`, `specs/vemper/STATUS.md:16,289` |
| 20 | Código/tablas muertas (A-10/A-11) | `storefront` | 20 | §A-10 |
| 21 | Columnas de settings huérfanas (A-7) | `admin` | 21 | §A-7 |
| 22 | Logging mixto (`console.error`) (D-4) | `ops` | 22 | §D-4 |
| 23 | Nombres de env sin documentar (F-1..F-4) | `ops` | 23 | §F |

### Handoff explícito

- **No se selló nada.** Tocar `specs/**` queda como propuesta de enmienda: E-1 (contrato de
  datos de webhook), B-4 (INV-8 prohíbe crear productos), G-1/G-2 (borde de config y build).
- **Nada de `src/**` fue modificado** por esta sesión.
- Los `scripts/audit-*.mjs` son reproducibles y no llaman a proveedores reales.
- El seed de benchmark se limpió de `playnex_aud_test` (dump previo en
  `/tmp/audit-cleanup-20261212-111534.sql`); la suite volvió a verde.

---

## Anexo — Lectura de reglas y skills (hash8 del archivo en el repo)

`sha256` truncado a 8; el archivo es la fuente.

| Lectura | hash8 |
| --- | --- |
| `.cursor/rules/constitution.mdc` | `c13b3bdd` |
| `.cursor/rules/constitution-codigo.mdc` | `a2eddac0` |
| `.cursor/rules/constitution-fases.mdc` | `ba173eae` |
| `.cursor/rules/sdd-workflow.mdc` | `33aab795` |
| `.cursor/rules/sdd-pipeline.mdc` | `600fb791` |
| `.cursor/rules/explore-first.mdc` | `f009c592` |
| `.cursor/rules/project.mdc` | `a82bb631` |
| `.cursor/rules/codegraph.mdc` | `68900cb2` |
| `.cursor/rules/engram.mdc` | `fb68eed0` |
| `.cursor/rules/herramientas-detalle.mdc` | `d56b0137` |
| `.cursor/rules/patterns-by-layer.mdc` | `2365d4c6` |
| `.cursor/rules/frontend-layers.mdc` | `4101de03` |
| `AGENTS.md` | `063098f6` |
| `.cursor/skills/backend-reference/SKILL.md` | `1058e97e` |
| `.cursor/skills/frontend-reference/SKILL.md` | `8dfd24aa` |
| `.cursor/skills/error-contract/SKILL.md` | `84f3b424` |
| `.cursor/skills/database/SKILL.md` | `4fee72c3` |
| `.cursor/skills/mutation-testing/SKILL.md` | `7a034e1c` |
| `.cursor/skills/test-infra/SKILL.md` | `f877b481` |
| `.cursor/skills/nextjs-reference/SKILL.md` | `bffd2375` |
| `.cursor/skills/code-comments/SKILL.md` | `38920f0b` |
| `.cursor/skills/anti-slop/SKILL.md` | `21c4e115` |

**Nota de honestidad:** las reglas siempre-activas llegaron al contexto por el sistema; las
skills de referencia se consultaron en la fase de exploración de esta misma sesión. Los
hashes identifican la versión leída, no sustituyen la lectura.

## Anexo — Reproducibilidad

| Script | Qué hace |
| --- | --- |
| `scripts/audit-env.mjs` | nombres y estado de variables; genera `docs/ops/env-produccion.md`; nunca imprime valores |
| `scripts/audit-connectivity.mjs` | huérfanos: tablas sin uso, actions sin UI, componentes sin consumidor |
| `scripts/audit-seed-explain.mjs` | siembra 100k/1k/50k y corre EXPLAIN JSON de las queries del Admin/Cuenta |
| `scripts/audit-provider-scan-cost.mjs` | modelo de requests de `GET /lines` para N intents en duda |

Todos requieren `DATABASE_URL_TEST` (audit-*) y no llaman a proveedores. El seed deja
filas con marcador `audit-seed*` para poder limpiarlas.
