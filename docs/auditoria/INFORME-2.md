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

**Límite principal:** el build de la app no compila en este worktree (ver G-1: `node_modules`
symlinkeado + Turbopack + la caché de componentes de Next 16). Por eso el E2E HTTP de 100 pedidos, la caída de
proveedor y los webhooks fuera de orden quedan **NO VERIFICADO** de punta a punta; se
documenta el análisis estático y de BD equivalente, y el procedimiento exacto para correrlo.

## Resumen ejecutivo

| Severidad | Cantidad | Hallazgos |
| --- | --- | --- |
| **BLOQUEA LANZAMIENTO** | 7 | E-1, A-1, A-2, A-4, B-3, B-4, B-6 |
| **ANTES DEL GO-LIVE** | 11 | A-3, A-5, A-6, A-8, A-9, C-3, C-4, D-1, D-3, D-5, D-6 |
| **v1.1** | 9 | A-7, A-10, A-11, D-2, D-4, E-2, F-1, F-4, G-4 |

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
5. **D-3** — No hay CSP ni cabeceras de seguridad en `next.config.ts` y no existe
   `middleware.ts`; falta verificar el borde de deploy (NO VERIFICADO).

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
