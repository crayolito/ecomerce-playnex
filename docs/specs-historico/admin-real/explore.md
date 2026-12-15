# Explore — `admin-real` (Admin real: productos, clientes, soporte + chat invitado + soporte A-4 + C-4)

> Fase: **sdd-explore** · Proyecto: PlayNexStore (`/root/proyectos/ecommerce`) · Fecha: 2026-12-12
> Alcance leído: `docs/auditoria/INFORME-2.md` (A-1, A-2, A-3, A-4, C-4, G-4, resumen ejecutivo), `specs/{admin,entrega-chat,cuenta,admin-proveedores,catalogo}`, `scripts/audit-connectivity.mjs` (ejecutado, solo lectura), `.codegraph/` (`codegraph impact`).
> **Esta fase no modifica código de la app.** Única escritura: este archivo. No se corrieron seeds ni escrituras en la BD.

---

## 0. Hallazgos que cambian el scope (leer primero)

1. **Soporte NO necesita tablas nuevas.** No existe tabla `tickets` (`db/schema.sql`, grep `CREATE TABLE public.tickets` → sin resultados). El backend real de soporte son **solicitudes tipadas** en `conversations` y `messages` (estas últimas solo las escribe el flujo admin de fallos de Vemper). `/admin/conversaciones` ya es real (`src/app/(admin)/admin/conversaciones/page.tsx:31-55`); `/admin/soporte` es mock puro. Dar UI a Soporte = **retirar el mock y apuntar la navegación a la bandeja real**, no crear backend.
2. **El “chat invitado” no puede ser un hilo de mensajes sin cambio de backend.** La spec `entrega-chat` fija “acciones tipadas, sin conversación libre; `messages` no se usa” (`specs/entrega-chat/STATUS.md:24`). Además, el invitado solo recibe el token de su solicitud **una vez** al crearla (`create-request.ts:159-189`), y `refund`/`close` exigen `x-chat-token` de la **conversación** (`refund-requests/route.ts:64-69`, `close-request.ts:71-76`). Tras recargar, la lista por token de pedido no lo devuelve (`list-requests.ts:50-58`). → El alcance realista de UI es **crear + listar** con el token del pedido; refrendar/cerrar una solicitud vieja requiere decisión de contrato (nuevo backend), no solo pantalla.
3. **El pedido `/pedido/[token]` hoy no muestra ningún contacto de soporte.** No hay `/pedido-confirmado`; `OrderActions` y `OrderConfirmationView` **no tienen consumidor** (audit de conectividad). El placeholder `wa.me/TU_NUMERO` vive en componentes muertos (`order-actions.tsx:16-18`, `account-support.tsx`, `create-ticket-modal.tsx`). `/soporte` **ya** lee `store_settings` (`src/app/(shop)/soporte/page.tsx:24-48`). A-4 vivo = **agregar contacto real a `/pedido/[token]`** + retirar/reemplazar los muertos.
4. **Clientes: no existe lectura ni mutación.** No hay query de usuarios en admin (solo `login`/`cuenta`). `users` sí tiene el índice `ix_users_created_at_id` (`db/migrations/0009_admin_indexes.sql`) y `specs/admin` ya especificó AC-CLI-1..8 (listado, masking, suspender/reactivar, autorizar/revocar revendedor) — **sellado 2026-12-10**. `admin-real` no debe re-especificar esas mutaciones: o las referencia, o el alcance baja a **listado de solo lectura**.
5. **Productos: la UI mock no es portable 1:1.** El mock muestra proveedor, “precio base” y borrado masivo; el contrato real prohíbe proveedor/comisión en el CRUD (`catalog-schemas.ts:173-190` `assertVariantPolicy`), el listado no trae categoría/cover/conteo de variantes (`catalog-admin-ops.ts:235-243`) y no existe acción de eliminar clientes/pedidos (`AC-ORD-13`). La pantalla real es una **reescritura de superficie**, no un cableado.
6. **El problema C-4 es acotado y tiene catálogo listo.** `src/lib/errors/codes.ts:189-279` ya tiene `DEFAULT_TITLES` + `defaultTitleForCode(code)`. Hoy 3 sitios renderizan `detail` crudo: `password-form.tsx:45`, `password-reset-form.tsx:41` y `:137`.

---

## Memoria previa consultada

- La **MCP de Engram no está disponible en este contexto** (no hay namespace `engram` expuesto a esta subagente). Se consultó la fuente que sí existe y gana: el repo.
- `specs/admin/STATUS.md` → la surface `/admin/clientes` (AC-CLI-1..8) y `/admin/productos` (referida a Catálogo) están **especificadas**, pero el apply solo ejecutó U3/inventario. Implica: `admin-real` **no re-escribe** esas reglas; las consume.
- `specs/entrega-chat/STATUS.md` (2026-12-12) → modelo definitivo de chat: acciones tipadas, sin polling, sin `messages`; **pendiente declarado**: “`/pedido/[token]` (invitado) no tiene vista de chat en el repo” (`STATUS.md:206`). Implica: esta spec es la dueña de cerrar ese pendiente.
- `specs/cuenta/STATUS.md` (ciclo 2) → `/cuenta/soporte-garantias` ya lista solicitudes reales; **crear ticket está fuera de alcance de Cuenta** (`STATUS.md:180`). La creación de solicitudes “es de Entrega-Chat desde el detalle del pedido”, pero **ese detalle nunca se implementó**.
- `specs/admin-proveedores/spec.md:8-9` → “Mocks de A-1 y A-4 **no** entran: son de otra spec”. Confirma que este pedido no invade proveedores; a la vez, `linkProviderVariantAction`/`registerProviderAction` quedan excluidas.
- `specs/catalogo/spec.md:20-27,186-200` → `/admin/productos` y A1–A4/A-FX son superficie de Catálogo; su `STATUS.md` dice “código 0003 no empezado” (desactualizado: `0003` y `catalog-admin-ops.ts` existen). Implica: el **contrato** de escritura ya está especificado/probado; falta la UI.
- Sin resultados de memoria para “admin-real” (feature nueva). No hay contradicción repo‑vs‑memoria que reportar.

---

## Propiedades del cambio

| Propiedad | Pregunta | Respuesta (evidencia) |
|---|---|---|
| **Reversible** | ¿Se vuelve atrás con un revert? | **Sí.** No hay migración destructiva ni backfill. Como máximo, índices aditivos (con `down`). No hay datos migrados ni estados reescritos. |
| **Quién consume** | ¿Alguien externo al repo depende? | **No.** Consumidores internos: panel admin (RSC + islas), comprador invitado (`/pedido/[token]`) y `/soporte`. La API `/api/chat/**` solo la consumen nuestras islas cliente. |
| **Cuándo corre** | ¿Corre sin un humano? | **No.** Son lecturas en render y mutaciones por acción del admin/invitado. Sin cron, cola ni polling. |
| **Qué volumen** | Filas hoy / en 12 meses | Declarado por el dev: **100k pedidos, 1.000 variantes**. `users` y `conversations` **NO declarados** (NO VERIFICADO). Productos=1k: offset es aceptable; clientes y conversaciones dependen del volumen real. |
| **Dinero / auth / datos sensibles** | ¿Toca saldo, precio, permisos, sesión, PII? | **Sí, varias.** Listado de clientes = PII (email/nombre/estado/rol); mutaciones de rol/estado = autorización; catálogo = precios (dinero); solicitud de reembolso crea `refunds` (dinero); chat invitado = token de acceso. |
| **Infra** | ¿Migraciones/esquema/deploy? | **Solo si EXPLAIN lo pide**: índice aditivo (p. ej. `conversations(created_at DESC, id)`). Sin cambios de esquema, arranque ni deploy. |

**Nivel de riesgo: ALTO.** Justificación: toca autorización (admin, roles), PII de clientes, precios del catálogo y acceso por token de invitado; el blast radius incluye rutas vivas (`/pedido/[token]`, `/admin/*`, `/soporte`, `/api/chat/**`). El tamaño (varios módulos y ~20-40 archivos) y la sensibilidad suben el riesgo aunque cada pieza sea “solo UI”.

---

## Blast radius (codegraph)

`codegraph impact` (CLI, `.codegraph/` presente) sobre los símbolos que el cambio toca:

- **`createRequest`** (`src/features/chat/application/create-request.ts:128`) → 5 símbolos: `route.ts` POST `/api/chat/conversations` (`route.ts:83`), `tests/chat/integration.test.ts`. Consumidor de UI: **ninguno** hoy.
- **`listRequests`** (`src/features/chat/application/list-requests.ts:35`) → 9 símbolos: `SupportBody`/`CuentaSoporteGarantiasPage` (`src/app/(cuenta)/cuenta/soporte-garantias/page.tsx`), GET `/api/chat/conversations` (`route.ts:59`), `tests/chat/integration.test.ts`, `tests/cuenta/soporte.integration.test.ts`.
- **`closeRequest`** (`close-request.ts:36`) → 5 símbolos: POST `/api/chat/conversations/:id/close` (`route.ts:30`), `tests/chat/integration.test.ts`.
- **`requestRefund`** (`request-refund.ts:39`) → 7 símbolos: POST `/api/chat/conversations/:id/refund-requests` (`route.ts:47`), `tests/chat/refund-request.test.ts`; más las definiciones de Pagos (`src/features/payments/lib/request-refund.ts:131`, no se toca).
- **`listProducts`** (`catalog-admin-ops.ts:235`) → 26 símbolos: `catalogCommands` (todas las actions de catálogo), `tests/catalogo/admin-catalog.test.ts`, y **todos** los wrappers de `src/features/admin/actions/{product,category,variant,fx,settings}-actions.ts`.
- **`listVariants`** (`catalog-admin-ops.ts:364`) → 26 símbolos: idem (mismo cluster de comandos/actions). `listVariants` se llama **por `productId`** (no pagina global).
- **`updateSupportContact`** (2 defs: `admin/application/config.ts:90` y `admin/data/settings.ts:102`) → 6-7 símbolos: `updateSupportContactAction` (`actions/update-settings.ts:13`), `admin-config-view.tsx` (`handleContact:88`), `tests/admin/settings.test.ts`.
- **`getSupportContact`** (`src/features/entrega/data/settings.ts:17`) → 17 símbolos: `getOrderDeliveryView:94`, `src/app/(shop)/pedido/[token]/page.tsx` (`PedidoBody:59`), GET `/api/orders/[token]`, tests de admin/entrega/storefront. **El lector ya está en la cadena de `/pedido/[token]`; solo falta pintarlo.**
- **`listAdminRequests`** (`list-requests.ts:63`) → 5 símbolos: `ConversationsBody`/`AdminConversacionesPage` (`src/app/(admin)/admin/conversaciones/page.tsx`), `tests/chat/integration.test.ts`.
- **`defaultTitleForCode`** (`src/lib/errors/codes.ts:277`) → **167 símbolos** (todo el panel admin y páginas de error). Cambiarlo es alto impacto; **usarlo desde Cuenta es aditivo y no lo modifica**.

---

## A) Rutas admin actuales

| Ruta | Qué renderiza hoy | Evidencia | Estado |
|---|---|---|---|
| `/admin/productos` | `AdminProductsView` (isla cliente) | `src/app/(admin)/admin/productos/page.tsx:1-18` | **MOCK**: `...adminMocks.products` (`admin-products-view.tsx:57`), proveedores mock (`:204,248`) |
| `/admin/clientes` | `AdminCustomersView` (isla cliente) | `src/app/(admin)/admin/clientes/page.tsx:1-18` | **MOCK**: `...adminMocks.customers` (`admin-customers-view.tsx:18`) |
| `/admin/soporte` | `AdminSoporteView` (isla cliente, tickets inventados) | `src/app/(admin)/admin/soporte/page.tsx:1-18`; `admin-soporte-view.tsx:69,106` | **MOCK** |
| `/admin/tickets` | Redirect a `/admin/soporte` | `src/app/(admin)/admin/tickets/page.tsx:1-6` | Alias legacy (apunta al mock) |
| `/admin/conversaciones` | `AdminConversationsList` con `listAdminRequests` | `src/app/(admin)/admin/conversaciones/page.tsx:31-55` | **REAL**, paginada por `offset`; **no está en el sidebar** |
| `/admin/configuracion` | `AdminConfigView` real (`low_stock_threshold`, `support_email`, `support_whatsapp`, fraude) | `src/app/(admin)/admin/configuracion/page.tsx:34-45`; `admin-config-view.tsx:80,91,108,149-155` | **REAL** |
| `/admin/pedidos` | `AdminOrdersTable` + `AdminPendingQrPanel` reales | `src/app/(admin)/admin/pedidos/page.tsx:1-30` | **REAL** (fuera de scope) |
| `/admin` | Dashboard real (`getDashboardMetrics`) | `src/app/(admin)/admin/page.tsx:43-60` | **REAL**; “Tickets recientes” = “No disponible” porque no hay tabla (`admin-dashboard-view.tsx:124`) |
| `/admin/proveedores` | `AdminProveedoresView` real (`getAdminProviders`) | `src/app/(admin)/admin/proveedores/page.tsx:24-48` | **REAL** (fuera de scope) |

**Diferencia real soporte/tickets/conversaciones:** `/admin/tickets` → redirect; `/admin/soporte` → mock de tickets que no existen; `/admin/conversaciones` → única bandeja real de `conversations`. El sidebar rotula “Tickets de soporte” → `/admin/soporte` (`admin-sidebar.tsx:75-76`), así que **la única pantalla real de soporte no es alcanzable desde la navegación**.

---

## B) Datos reales disponibles por pantalla

### B.1 Productos

- **Existe** `listProducts(db, page)` → `AdminPage` con `pageSize=20`, orden `position, lower(title), id` y `count(*)` (`catalog-admin-ops.ts:112-124,235-243`). Columnas: `id, category_id, title, slug, description, requirements, instructions, is_featured, position, status` (`PRODUCT_COLUMNS`, `:138-139`). **No** trae cover, nombre de categoría, conteo de variantes ni precio.
- **Existe** `listCategories` (paginado, mismo patrón, `:125-133`), `listVariants(db,{productId})` (`:364`), y CRUD completo en `catalogCommands` (`catalog-admin-commands.ts:30-113`): producto (create/update/softDelete/cover), categoría (create/update/delete), variante (create/update), settings A4 y FX.
- **Contrato de escritura ya validado por Zod estricto** (`catalog-schemas.ts:33-170`): 4 slots por variante, `manual` (monto) o `derived` (margen), costo+moneda juntos, `fulfillment_type ∈ {own_stock, manual_chat}`. Proveedor/comisión se rechazan con `VARIANT_POLICY_VIOLATION` (`:173-190`).
- **Gaps para la pantalla real:** (a) join a `product_images` (cover) y `categories.name`; (b) conteo de variantes; (c) la columna “precio base” del mock no tiene fuente honesta: `product_variants.list_price` es **legado** (`specs/catalogo/STATUS.md`, decisión (c)) y el precio real sale del resolver BOB/USD (dinero). Mostrar un precio inventado viola Anti-invención → decidir en spec si se muestra “desde” con resolver o se omite en v1.
- **Filtros/paginación:** hoy solo `page` (`pageSchema`, `catalog-schemas.ts:52`, máx 500). No hay búsqueda ni filtro por estado/categoría en SQL; el mock filtra en cliente (`DataTable` + `facet-filter`).

### B.2 Clientes

- **No existe** ninguna lectura admin de `users` (grep `FROM users` en `features/admin` → vacío). Tampoco existen actions de rol/estado; las únicas menciones a `reseller_authorized_*` son de sesión (`src/lib/session/session-policy.ts:6,26`).
- **Esquema real** (`db/schema.sql:1182-1203`): `id, email citext, password_hash, full_name, phone, role(customer|reseller|admin), status(active|suspended), reseller_authorized_by/at, email_verified_at, last_login_at, anonymized_at, created_at, updated_at, deleted_at` + checks `ck_reseller_authorized`, `ck_reseller_not_self`, `users_role_check`, `users_status_check`.
- **Campos listables sin PII extra:** `full_name`, `email` (enmascarar si `anonymized_at`), `role`, `status`, `created_at`, `last_login_at`. **Nunca** `password_hash`; no hay tokens en `users`.
- **Índice ya existe:** `ix_users_created_at_id (created_at DESC, id)` (`0009_admin_indexes.sql`), justificado por EXPLAIN en apply de `specs/admin`.
- **Acciones de rol/estado:** **NO existen** en el repo. `specs/admin/spec.md:188-195` (AC-CLI-1..8) las especifica y está **sellado**; su apply no las implementó. → `admin-real` puede (a) referenciar `specs/admin` y no duplicar, o (b) declarar clientes **solo lectura** en esta spec. Mutaciones nuevas (suspender/revendedor) son **backend + auth**, no “sacar el mock”.

### B.3 Soporte

- **No hay tabla `tickets`** (confirmado). `admin-soporte-view.tsx` inventa tickets desde `adminMocks.supportTickets` (`:69`) y usa `adminMocks.dashboard.asOfDateTime` (`:106`).
- **Modelo real:** `conversations` (topic `general|order_issue|manual_request`, `note ≤ 280`, `closed_by_type`, `access_token_hash`) + `refunds` (`db/schema.sql:351-375`). `messages` existe (`:563-575`, `kind text|credential`) pero el flujo de cliente **no la escribe** (`create-request.ts:125-126` “NO escribe messages”); solo la escribe el admin de fallos Vemper (`imperma`/`admin-chat-request.ts:63`).
- **`/admin/conversaciones` lee** `listAdminRequests` → `listForAdmin` (`conversations.ts:223-232`), orden `created_at DESC`, paginado `limit/offset` (20), con `clientEmail`, `orderCode`, `closedByType/Email`, refund asociado.
- **Implicación de dar UI a Soporte:** conectar la navegación a `/admin/conversaciones`, retirar `/admin/soporte` mock (y su alias `/admin/tickets`), y decidir si se agrega al sidebar. **No requiere tablas ni endpoints nuevos.** Si se quisiera un “inbox con tickets”, eso sí sería backend nuevo → **fuera de v1**.

---

## C) Acciones sin UI

`node scripts/audit-connectivity.mjs` (solo lectura, ejecutado): **56 exportadas; 31 “sin consumidor”**. De esas 31, **4 son falsos positivos** (helpers internos con wrapper real):

| Helper (falso positivo) | Wrapper real |
|---|---|
| `runLoginAction` (`src/features/auth-pages/actions/auth-core.ts:52`) | `auth-actions.ts:35` |
| `runLogoutAction` (`auth-core.ts:119`) | `auth-actions.ts:50` |
| `runRegisterAction` (`auth-core.ts:170`) | `auth-actions.ts:58` |
| `runEntregaAdminAction` (`src/features/entrega/actions/run-admin-action.ts:123`) | `deliver-manual-item.ts:21`, `retry-failed-item.ts:15`, `release-failed-item-stock.ts:19` |

→ **27 acciones huérfanas reales** (coincide con INFORME-2 A-2).

### C.1 Clasificación (una línea de motivo por exclusión)

| # | Acción (archivo:línea) | Clase | Motivo |
|---|---|---|---|
| 1 | `createProductAction` (`admin/actions/product-actions.ts:6`) | **(i) En scope** | Alta de producto desde `/admin/productos`. |
| 2 | `updateProductAction` (`product-actions.ts:10`) | (i) | Edición desde la pantalla real. |
| 3 | `deleteProductAction` (`product-actions.ts:14`) | (i) | Soft-delete ya especificado (A2). |
| 4 | `setProductCoverAction` (`product-actions.ts:18`) | (i) | Cover por `public_id` (sin upload). |
| 5 | `listProductsAction` (`product-actions.ts:22`) | (i) | Lectura paginada de la tabla. |
| 6 | `createCategoryAction` (`category-actions.ts:6`) | (i) | Necesaria para asignar producto. |
| 7 | `updateCategoryAction` (`category-actions.ts:10`) | (i) | Ídem. |
| 8 | `deleteCategoryAction` (`category-actions.ts:14`) | (i) | Soft-delete con guarda (`CATEGORY_NOT_FOUND`). |
| 9 | `listCategoriesAction` (`category-actions.ts:18`) | (i) | Facet/selector de categoría. |
| 10 | `createVariantAction` (`variant-actions.ts:6`) | (i) | Variantes por producto (4 slots). |
| 11 | `updateVariantAction` (`variant-actions.ts:10`) | (i) | Edición de 4 slots. |
| 12 | `listVariantsAction` (`variant-actions.ts:14`) | (i) | `productId` obligatorio (`variantListSchema`). |
| 13 | `linkProviderVariantAction` (`vemper/actions/link-provider-variant.ts:11`) | **(ii) admin-proveedores** | Vincular variante↔plan es de `specs/admin-proveedores` (B-4/linking); `assertVariantPolicy` lo bloquea desde catálogo. |
| 14 | `registerProviderAction` (`vemper/actions/register-provider.ts:11`) | (ii) | Alta de proveedor + `sync_interval_minutes` (B-1) dueño `admin-proveedores`. |
| 15 | `publishFxRateAction` (`fx-actions.ts:6`) | **(iii) otra fase** | A-FX es superficie de Catálogo (`specs/catalogo` AC-20..26) y el dev excluyó A-6/A-8 (config de precios). |
| 16 | `listFxRatesAction` (`fx-actions.ts:10`) | (iii) | Ídem A-FX. |
| 17 | `updateSettingsAction` (`settings-actions.ts:6`) | (iii) | Solo `price_rounding_step` (A-8), excluido explícitamente. |
| 18 | `readSettingsAction` (`settings-actions.ts:10`) | (iii) | Ídem A-4/A-8 de Catálogo. |
| 19-27 | 9 de `antifraud-actions.ts:6-38` (`readFraudSettingsAction`, `listFraudQueueAction`, `approveFraudHoldAction`, `rejectFraudHoldAction`, `listFraudBlockedListsAction`, `addFraudBlockedIpAction`, `removeFraudBlockedIpAction`, `addFraudBlockedDomainAction`, `removeFraudBlockedDomainAction`) | (iii) | Dueño `specs/antifraude`; parte ya se pinta en `/admin/configuracion` (fraude) pero la cola/listas bloqueadas no es de esta spec. |

**Conteo:** (i) 12 · (ii) 2 · (iii) 13 · (iv) 0. Las 12 de (i) ya tienen **backend probado nivel 3** (`tests/catalogo/admin-catalog.test.ts`: authz, rate limit, allowlist, slots, audit, FX). Lo que falta es **la superficie que las invoca**.

---

## D) Chat invitado (`/pedido/[token]`)

**Lo que existe (reusable tal cual):**

- RSC de pedido por token: `src/app/(shop)/pedido/[token]/page.tsx:59-84`; resuelve `getOrderDeliveryView` + `readOrderStateWithDelivery`; 404 genérica.
- Lectura de solicitudes por invitado: `listRequests(db,{viewer:{kind:"guest",token}})` (`list-requests.ts:35-58`) → `findOrderForChatByTokenHash(hashOpaqueToken(token))` + `listByOrderId` (scope por pedido).
- Creación: `POST /api/chat/conversations` acepta `orderToken` en el body (`route.ts:109-113`); `createRequest` valida tema/pedido/ítem, nota ≤280, rate limit 10/min, idempotencia por índice único (`create-request.ts:128-198`).
- Cierre: `POST /api/chat/conversations/[id]/close` (`close/route.ts`), idempotente, audit `chat.conversation_closed`.
- Reembolso: `POST /api/chat/conversations/[id]/refund-requests` (`refund-requests/route.ts:47`), ítem del pedido, WhatsApp E.164 opcional solo invitado, rate limit.
- Tipos/DTO de cliente con allowlist (sin `guest_email`, hash ni ids internos): `domain/types.ts:11-33`, `application/dto.ts`.
- Tests nivel 3 con PG real: `tests/chat/integration.test.ts` (invitado crea `manual_request` con token, token inválido, pedido ajeno, cierre cliente/admin, rate limit), `tests/chat/refund-request.test.ts`, `tests/chat/domain.test.ts`.

**Lo que falta exactamente:**

1. **Componente de UI** (no existe ningún `*chat*` de cliente; solo `admin-conversations-list.tsx`). `entrega-chat` **no** especificó un componente reutilizable; declaró pendiente la superficie del invitado (`STATUS.md:206`).
2. **Lectura de mensajes:** no hay data function `listMessages` ni endpoint GET de mensajes. `messages` solo se escribe desde el admin de fallos. Si “chat” se interpreta como hilo, **requiere backend nuevo** (data + ruta + authz) → decisión de spec.
3. **Token de conversación del invitado:** `refund`/`close` por invitado necesitan `x-chat-token` (`refund-requests/route.ts:64-69`; `close-request.ts:71-76`), que solo se entrega al crear (`create-request.ts:170-189`) y **no se recupera** al listar. Sin cambio de contrato, la UI invitada queda limitada a **crear y listar**; cerrar/reembolsar una solicitud previa no es posible tras recargar.
4. **Rate limit** es en memoria (`src/lib/rate-limit/memory-rate-limit.ts`, usado en `create-request.ts:151-157`): se evade con >1 instancia (INFORME-2 C-3). No se arregla acá; se declara.
5. **Idempotencia:** `insertConversation ... ON CONFLICT DO NOTHING` (`conversations.ts:114-133`) + índices únicos parciales (`schema.sql:2146-2160`). Guard atómico correcto, pero **sin test de carrera** (ver H.2).
6. **XSS/sanitización:** la nota se normaliza (trim/NFC, sin HTML, ≤280) y se pinta como texto (`note-policy.ts`); no hay `dangerouslySetInnerHTML`. Correcto; la UI nueva debe mantener render como texto.
7. **`messages.kind`:** el dev lo menciona, pero `kind='credential'` **no tiene emisor ni lector** (solo CHECK en `schema.sql:574`) y E-4 lo manda a **v1.1**. No entra.

---

## E) Soporte A-4

- **Lector real:** `getSupportContact(db)` → `{email, whatsapp}` desde `store_settings` (`src/features/entrega/data/settings.ts:17-28`). **`listPublicSupportSettings` del informe NO existe** (dato del audit desactualizado).
- **Ya consumido por:** `/soporte` (`src/app/(shop)/soporte/page.tsx:24-48`): arma `wa.me` solo si `support_whatsapp` existe y agrega canal email solo si existe (`NULL` = no se inventa).
- **Placeholder vivo:** `data/support.ts:7` (`WHATSAPP_PHONE_NUMBER = "TU_NUMERO"`), `:17` (`SUPPORT_EMAIL` de ejemplo). Usado por: `order-actions.tsx:16-18`, `account-support.tsx:89,287,298`, `create-ticket-modal.tsx:99`.
- **Consumidores reales de esos componentes: ninguno.** `OrderActions`/`OrderConfirmationView`/`AccountSupport` figuran en el audit de componentes sin consumidor; no hay ruta `/pedido-confirmado`.
- **Falta real:** `/pedido/[token]` no ofrece contacto de soporte; `getSupportContact` **ya viaja** en su cadena (`getOrderDeliveryView:94` según codegraph) pero no se pinta. Fallback correcto si falta config: **no mostrar el canal** (como `/soporte`), nunca un número de ejemplo.
- **Admin ya edita** `support_email`/`support_whatsapp` en `/admin/configuracion` (`admin-config-view.tsx:149-155`, tests `tests/admin/settings.test.ts:103-151`). A-4 lado admin está **hecho**.

---

## F) C-4 — `detail` crudo en Cuenta

| Sitio | Línea | Qué hace hoy |
|---|---|---|
| `src/features/cuenta/components/password-form.tsx` | `:45` | `setErrorMessage(problem.detail ?? "No pudimos cambiar la contraseña.")` |
| `src/features/cuenta/components/password-reset-form.tsx` | `:41` | `setErrorMessage(problem.detail ?? "No pudimos procesar la solicitud.")` |
| `src/features/cuenta/components/password-reset-form.tsx` | `:137` | `problem.code === "TOKEN_INVALID" ? copy : problem.detail ?? genérico` |

- **Catálogo code→copy ya existe:** `DEFAULT_TITLES` + `defaultTitleForCode(code)` (`src/lib/errors/codes.ts:189-279`). Códigos relevantes: `CURRENT_PASSWORD_INVALID`, `PASSWORD_POLICY_VIOLATION`, `TOKEN_INVALID`, `RATE_LIMITED`, `CAPTCHA_FAILED`, `UNAUTHENTICATED`.
- **Copy existente en esos forms:** ya hay frases locales para política (“Entre 8 y 128 caracteres”), mismatch y `TOKEN_INVALID`; falta el mapeo de los demás códigos y **eliminar el `detail`**.
- **Contrato:** `AccesoError` incluye `code`, `title?`, `detail?`, `correlationId`, `fields?` (`codes.ts:181-188`). El front debe decidir por `code` y usar un genérico; el `detail` es de negocio, no para el usuario final (constitución → error-contract).
- **Alcance real:** 3 líneas + copy; no requiere tocar backend. Otros puntos de Cuenta (`profile-form`, `giftcards-list`) ya no renderizan `detail` (grep).

---

## G) Filtros / paginación server-side y EXPLAIN

Base declarada: **100k pedidos, 1.000 variantes**. `users` y `conversations`: NO VERIFICADO (no hay cifra).

| Lista nueva | Shape propuesto | Índice | Notas |
|---|---|---|---|
| **Productos** | `where` opcional (`category_id`, `status`, `q` por `title ilike`) + orden `position ASC, lower(title) ASC, id ASC`; keyset (`position, lower(title), id`) **o** offset (1k filas, offset es aceptable) | Ninguno nuevo hoy: `ix_products_category (category_id) WHERE deleted_at IS NULL` (`schema.sql:1978`) cubre el filtro; el orden no tiene índice | Medir: listado sin filtro + `count(*)`; si el `Sort` molesta a 1k, no vale índice. Si se agrega búsqueda, `pg_trgm`/`ILIKE` decide EXPLAIN. |
| **Clientes** | keyset `(created_at DESC, id DESC)` con `limit 25`; filtros `role`, `status` | **Ya existe** `ix_users_created_at_id (created_at DESC, id)` (`0009_admin_indexes.sql`) | Medir con 100k usuarios sintéticos **solo si el dev confirma el volumen**; hoy el índice está justificado por `specs/admin`. |
| **Soporte (conversaciones)** | keyset `(created_at DESC, id DESC)`; filtro opcional `status`; `limit 20-50` | **No hay** índice que cubra `ORDER BY created_at DESC, id`. Existe `ix_conversations_inbox (last_message_at DESC) WHERE status='open'` (`schema.sql:1796`) que **no sirve** porque las solicitudes tipadas no escriben `last_message_at` | Candidato a migración aditiva si EXPLAIN muestra Sort: `CREATE INDEX ix_conversations_admin_keyset ON conversations (created_at DESC, id);` (con `down`). |
| **Solicitudes del invitado** | `WHERE order_id = $1 ORDER BY created_at DESC LIMIT/OFFSET` | `ix_conversations_order (order_id) WHERE order_id IS NOT NULL` (`:1803`) | Volumen por pedido bajo; offset OK. |
| **Pedidos (referencia, fuera de scope)** | `ORDER BY created_at DESC, id DESC LIMIT 51` (keyset ya implementado) | **Falta** `ix_orders_admin_keyset (created_at DESC, id)` — G-4 midió **29.9 ms Seq Scan** a 100k (`INFORME-2:792-799`) | No es de esta spec; se reporta porque el dev pidió “soporte/pedidos”. Dueño: `specs/admin` ORD / G-5. |

**Consultas que el orquestador debe medir con EXPLAIN (ANALYZE, BUFFERS):**
1. `listProducts` página 1 (sin filtro) y `count(*)`.
2. `listProducts` filtrado por `category_id` + `status`.
3. `listUsers` keyset página 1 (con el índice de 0009) y `count(*)` si la UI muestra total.
4. `listForAdmin` página 1 (`created_at DESC`) — decidir índice de conversaciones.
5. `listByOrderId` para un pedido con varias solicitudes (invitado).
6. (Referencia) `orders` admin keyset sin filtro — confirmar G-4 y no tocarlo en esta spec.

---

## H) Riesgo, tamaño y tests

- **Tamaño:** grande. Superficies: `src/app/(admin)/admin/{productos,clientes,soporte,conversaciones,tickets}`, `src/features/admin/components/*`, `src/features/admin/{actions,application,data}`, `src/features/chat/components/*`, `src/app/(shop)/pedido/[token]`, `src/features/cuenta/components/password*`, `data/support.ts`. Estimación: ~20-40 archivos.
- **Tipo:** intervención sobre legacy (pantallas mock) + wiring de contratos existentes. Acoplamiento alto: las 12 actions de catálogo cuelgan de un único orquestador (`admin-mutation.ts`) y el listado de una única ops function.
- **Reversibilidad:** alta (sin migración destructiva).
- **Áreas sensibles disparadas (`project.mdc`):** Catálogo/productos (precios), Admin (mutaciones privilegiadas), Auth/sesión (listado de usuarios y roles), Pedidos/soporte (reembolsos), datos personales (PII de clientes), token de invitado (acceso).
- **Riesgo: ALTO** (ver Propiedades). Un cambio de UI puede exponer PII, saltarse authz (si la isla llama actions sin el guard del RSC) o filtrar precios/costos.

### H.1 Nivel de tests actual (escala de la constitución)

| Flujo | Nivel actual | Requerido | Hueco |
|---|---|---|---|
| Backend catálogo A1–A4/A-FX (`catalogCommands`) | **3** (PG real, authz, rate limit, allowlist, audit, slots, FX, `tests/catalogo/admin-catalog.test.ts`) | 3 | Ninguno de comportamiento |
| **UI de productos/clientes/soporte** | **0** (inexistente) | 3 en mutaciones + 2 en listados | **Deuda principal de esta spec** |
| Listado de clientes + masking (no existe) | 0 | 3 (PII/IDOR) | Deuda |
| `createRequest`/`listRequests`/`closeRequest`/`requestRefund` | **3** (`tests/chat/*` con PG; caminos invitado/ajeno/cerrado/rate limit) | 3 | Sin test de la UI nueva |
| Settings de soporte (admin) | **3** (`tests/admin/settings.test.ts`, incluye `getSupportContact`) | 3 | Sin test de la página `/pedido` que lo pinta |
| `/soporte` (storefront) | **1** (la página no tiene test propio; sí el lector) | 2 | Deuda menor |
| Cambio/reset de password (API) | **2-3** (`tests/cuenta/account-flows.integration.test.ts`) | 3 | El **mapeo code→copy** de la UI no tiene test |
| `defaultTitleForCode` | 2 (usado en admin/páginas de error) | 2 | OK |

### H.2 Segundo eje — señales de dimensión en flujos críticos

| Flujo | Concurrencia | Cruza contrato | Depende del tiempo | Muta invariante dinero/estado |
|---|---|---|---|---|
| Crear solicitud (invitado) | Guard atómico (`ON CONFLICT DO NOTHING` + únicos parciales `schema.sql:2146-2160`); **sin test de carrera** → **deuda de dimensión** | No externo | No | No dinero; estado `open` |
| Reembolso (`refund_request`) | `uq_refunds_one_active_per_item` (`schema.sql:2286`); **sin test de carrera** → deuda | Contrato con Pagos (`PaymentRefundPort`) ya cubierto por tests de Pagos | No | **Sí**: crea `refunds` (dinero) |
| Cierre de solicitud | `UPDATE ... WHERE status='open'` (guard por fila) + idempotente probado | No | No | Estado terminal |
| Mutaciones de catálogo (precios) | TX + audit; sin carrera de precio concurrente explícita (no hay invariante de stock acá) | No | No | **Sí**: precios |
| Listado de clientes | N/A (lectura) | No | No | PII |

**Deuda de dimensión:** los únicos guards sin test de carrera son la creación idempotente de solicitud y el reembolso por ítem. Se marcan; no se escriben tests en esta fase.

---

## I) Patrón del proyecto a respetar

- **Server Component + isla cliente:** página RSC hace authz (`getSession` + `role==='admin'`) y lee datos; la isla (`"use client"`) maneja filtros/acciones. Evidencia: `admin-pedidos/page.tsx:1-30` + `admin-orders-table.tsx`; `admin-conversaciones/page.tsx:31-55` + `admin-conversations-list.tsx`.
- **Capas por feature:** `data/` (SQL), `application/` (casos de uso), `actions/` (Server Actions), `components/`. El admin ya tiene `data/admin-mutation.ts` (orden fijo: sesión → admin → rate limit → Zod → TX+audit → invalidar caché) y `application/config.ts`.
- **Authz server-side obligatoria:** el RSC no es suficiente para acciones; cada action pasa por `runAdminMutation`/`runAdminRead` (`admin-mutation.ts:73-88,206-220`) — 401/403 con evento de seguridad. Una isla que llame una action debe esperar el `ActionResult` (`{ok:true,data}` o `{ok:false,error:{code,correlationId}}`).
- **Paginación existente:** offset (`page`, `ADMIN_PAGE_SIZE=20`) en catálogo; keyset `(created_at,id)` en Cuenta (`specs/cuenta` U8) y en conversaciones por `offset`. No hay un helper único de keyset en admin: si se agrega, debe ser reusable y testeado.
- **Serialización:** `numeric` viaja como **string** (`cost_amount::text`, `amount`), fechas ISO, nunca `Buffer`/`bytea` al cliente. DTOs con allowlist (`ChatRequestDTO`).
- **Errores:** `BusinessError(code)` + `toProblemResponse` en rutas; `toActionError` en actions; UI mapea `code` → copy y muestra `correlationId` (`admin/pedidos/page.tsx:55-60`). **Nunca** `detail` al usuario (C-4).
- **UI/gates:** sin emoji como ícono (usar set existente), tokens de `admin-ui.ts`, `data-testid` por pantalla, estados vacío/cargando/error/403, `force-dynamic` en pantallas con sesión, `no-store` en rutas con token.
- **Guardas de arquitectura:** `src/lib/**` no puede importar `src/features/**` (arch-guard). `features/admin` puede consumir `features/chat`, `features/catalogo` (vía `data/`), pero **no** al revés.
- **Next.js 16:** `dynamic = "force-dynamic"` es el patrón actual de estas páginas; no introducir `use cache` en datos por usuario (G-1).

---

## Flujos conectados (contrato de salida)

| Flujo conectado | ¿El cambio lo TOCA? | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `POST /api/chat/conversations` (`createRequest`) | **Sí**: lo consume la UI nueva del invitado (body `orderToken`, `orderItemId`) | Sí | 3 / 3 |
| `GET /api/chat/conversations` (`listRequests`) | **Sí**: la UI lista solicitudes del pedido | Sí | 3 / 3 |
| `POST /api/chat/conversations/[id]/close` (`closeRequest`) | **Sí** (si la UI ofrece cierre); requiere token de conversación | Sí | 3 / 3 |
| `POST /api/chat/conversations/[id]/refund-requests` (`requestRefund`) | **Sí**: “pedir reembolso” desde el pedido | Sí | 3 / 3 |
| `listAdminRequests` → `/admin/conversaciones` | **Sí**: destino real de “Soporte” en el sidebar | Sí | 3 / 3 |
| `listProducts` / `listVariants` / `listCategories` | **Sí**: datos de la pantalla de productos | Sí (backend) | 3 / 3 (UI: 0/2) |
| `catalogCommands` (12 actions) | **Sí**: la isla las invoca | Sí | 3 / 3 |
| `getSupportContact` (`store_settings`) | **Sí**: `/pedido/[token]` y `/soporte` pintan el contacto | Sí | 3 / 2 (página sin test) |
| `updateSupportContact` / `/admin/configuracion` | **No se modifica**; ya real | Sí | 3 / 3 |
| `defaultTitleForCode` (`codes.ts`) | **Sí**: se **consume** desde los forms de Cuenta (no se modifica) | Sí | 2 / 2 |
| `users` (tabla) / `ix_users_created_at_id` | **Sí**: lectura nueva de clientes (PII) | **No** (no existe query) | 0 / 3 |
| `messages` (tabla) | **No** en v1 (sin lector; E-4 v1.1) | N/A | — |
| `/pedido/[token]` (RSC Storefront) | **Sí**: se agrega la vista de solicitudes/contacto | Sí (delivery/access) | 3 / 3 |
| `/cuenta/soporte-garantias` | **No** se toca (solo lectura espejo) | Sí | 3 / 3 |
| `/admin/pedidos`, `/admin`, `/admin/proveedores` | **No** (fuera de scope) | Sí | 3 / 3 |

> **Candidato #1 a romperse en silencio:** el **listado de clientes** (no tiene test ni query; expone PII y su mutación es autorización). Le sigue la **UI invitada**: si se asume que `x-chat-token` “está”, el cierre/reembolso falla en producción sin test que lo note.
> **Flujo que el cambio toca y NO tiene test:** lectura de `users` para clientes.

---

## Deuda visible (para que el dev decida, no se escribe acá)

1. **UI sin tests** de productos, clientes y soporte (nivel 0). Mutaciones de catálogo tienen backend nivel 3, pero ninguna prueba de que la pantalla dispare la action correcta.
2. **Clientes:** sin query, sin masking implementado, sin actions de rol/estado (especificadas en `specs/admin` AC-CLI, apply pendiente). `totalGastado` por moneda (AC-CLI-8) no existe y es caro.
3. **Chat invitado:** sin token recuperable para `refund`/`close`; sin lector de mensajes. Ambos son backend, no UI.
4. **Rate limit en memoria** (C-3) afecta create/close/refund en multi-instancia.
5. **`/admin/conversaciones` fuera del sidebar**; `/admin/tickets` apunta al mock.
6. **Placeholder de soporte** sigue en `data/support.ts` y en 3 componentes muertos; retirarlos o cablearlos.
7. **C-4:** 3 sitios con `detail`; copy por `code` a medias.
8. **Índice de conversaciones** para el inbox admin (solo si EXPLAIN lo pide).
9. **`ix_orders_admin_keyset`** sigue faltando (G-4) — fuera de esta spec, dueño `specs/admin`/G-5.
10. **Segundo eje:** sin test de carrera en creación idempotente y reembolso por ítem.

---

## NO VERIFICADO

- Volumen real de `users` y `conversations` (el dev solo declaró 100k pedidos / 1k variantes).
- Si el dev quiere **mutaciones de clientes** (suspender/revendedor) en esta spec o solo listado: `specs/admin` ya las especificó y está sellado.
- Si “chat invitado” significa **acciones tipadas** (contrato actual) o **hilo de mensajes** (requiere backend nuevo). El dev mencionó `messages.kind`, pero el contrato vigente no lo usa.
- Si la pantalla de productos debe mostrar precio (y con qué moneda); `list_price` es legado y el resolver es de Catálogo.
- Si el sidebar debe pasar a `/admin/conversaciones` o `/admin/soporte` debe renderizar la bandeja real.
- El audit INFORME-2 cita paths viejos (`/api/chat/[orderId]`, `getGuestChatAccess`, `src/features/chat/actions/*`, `metrics.ts:93`, `listPublicSupportSettings`): **no existen** en `main` hoy. Se usó el repo, no el informe.

---

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: `docs/auditoria/INFORME-2.md`, `specs/{admin,entrega-chat,cuenta,catalogo,admin-proveedores}/`, `scripts/audit-connectivity.mjs` (ejecutado), `.codegraph/` (`codegraph impact`), `db/schema.sql` + `db/migrations/0009_admin_indexes.sql`, `src/features/{admin,chat,cuenta,entrega,order-confirmation}/**`, `src/app/(admin)/admin/**`, `src/app/(shop)/pedido/[token]/page.tsx`, `src/app/api/chat/**`, `src/lib/errors/{codes,problem}.ts`, `data/support.ts`, `tests/{admin,catalogo,chat,cuenta}/*`. Skills: `database` (schema/índices), `error-contract` (C-4), `nextjs-reference` (rol por archivo/runtime self-hosted), `frontend-reference` (UI). Sin MCP de Engram en este contexto.
