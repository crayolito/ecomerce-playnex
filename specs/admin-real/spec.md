# Spec — Admin real (productos, clientes, soporte) + chat invitado + soporte A-4 + C-4

> Feature: `admin-real` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-12
> Base: `main` al 2026-12-12. Evidencia del repo en `specs/admin-real/explore.md`.
> **Estado: PENDIENTE DE APROBACIÓN DEL DEV. Esta fase NO pasa a apply.**
> Esta sesión solo escribe artefactos en `specs/admin-real/`. No toca `src/**`, `db/migrations/**`, `db/schema.sql` ni `sdd-gate`.
> Fuentes leídas: `docs/auditoria/INFORME-2.md` (§A-1, A-2, A-3, A-4, C-4, G-4), `specs/admin`, `specs/entrega-chat`, `specs/cuenta`, `specs/catalogo`, `specs/admin-proveedores`, y el repo (código citado abajo).
> BD de benchmark: `playnex_admin_real_test` en `playnex-pg-test` (`127.0.0.1:5433`), DSN en `reports/mutation/local-pg.env`. **Datos sintéticos; no es producción.**

---

## 0. Regla de lectura: “chat” en este repo NO es un hilo de mensajes

`specs/entrega-chat` define **solicitudes tipadas** (`conversations.topic ∈ {manual_request, order_issue, general}` + `note ≤ 280`). El flujo de cliente **no escribe `messages`**; la creación no envía mensajes y no existe lector de mensajes para el cliente. Por lo tanto, en esta spec “vista de chat del invitado” significa:

- **crear** una solicitud `order_issue` desde `/pedido/[token]`;
- **listar** las solicitudes de ese pedido con su estado y reembolso asociado;
- **no** hay composer libre, ni respuestas, ni polling de mensajes, ni “chat en vivo”.

El contacto real (WhatsApp/email de `store_settings`) es el canal de comunicación; la solicitud registra el caso. Esta distinción es vinculante para la UI y el copy.

---

## 1. Problema y evidencia

### 1.1 A-1 — el Admin de productos, clientes y soporte es una maqueta

| Superficie | Hoy | Evidencia | Consecuencia |
|---|---|---|---|
| `/admin/productos` | Isla cliente con `adminMocks.products`; crear/editar mutan estado local | `src/features/admin/components/admin-products-view.tsx:57,100-130`; `src/app/(admin)/admin/productos/page.tsx` | Nada persiste; recargar pierde todo; muestra proveedor/precio base que el contrato real no acepta |
| `/admin/clientes` | Isla cliente con `adminMocks.customers`; “eliminar” local | `admin-customers-view.tsx:18,99-124` | No lee `users`; el borrado de clientes está prohibido (`specs/admin` AC-ORD-13..15) |
| `/admin/soporte` | Mock de “tickets” inventados | `admin-soporte-view.tsx:69,106` | **No existe tabla `tickets`**; el soporte real son `conversations` |
| `/admin/tickets` | Redirect a `/admin/soporte` | `src/app/(admin)/admin/tickets/page.tsx` | Alias legacy que apunta al mock |
| `/admin/conversaciones` | Bandeja **real** de `listAdminRequests`, fuera del sidebar | `src/app/(admin)/admin/conversaciones/page.tsx:31-55`; `admin-sidebar.tsx:74-77` | La única pantalla real de soporte no es alcanzable desde la navegación |

### 1.2 A-2 — 12 acciones de servidor sin pantalla (de 27 huérfanas)

`scripts/audit-connectivity.mjs` detectó 31 exportadas sin consumidor; 4 son falsos positivos (helpers con wrapper). Quedan **27 reales**. Las 12 de catálogo ya tienen backend probado nivel 3 (`tests/catalogo/admin-catalog.test.ts`) y **solo les falta la superficie**. El inventario completo está en §5.

### 1.3 A-3 — el invitado no tiene vista de solicitudes

- `/pedido/[token]` resuelve el pedido y la entrega, pero **no** muestra contacto de soporte ni solicitudes (`src/app/(shop)/pedido/[token]/page.tsx:59-84`).
- El backend ya soporta al invitado: `listRequests` con `viewer.kind === "guest"` (`src/features/chat/application/list-requests.ts:50-58`) y `POST /api/chat/conversations` con `orderToken` (`src/app/api/chat/conversations/route.ts:96-113`).
- No hay ningún componente de UI que los consuma; `specs/entrega-chat/STATUS.md` lo declara pendiente.
- El token de la **conversación** solo se entrega al crear (`create-request.ts:170-189`); al recargar no se recupera. Eso limita el cierre/reembolso del invitado (ver §3, D7).

### 1.4 A-4 — contacto de soporte: real en `/soporte`, ausente en `/pedido`, placeholder en código muerto

- `getSupportContact` lee `store_settings.support_email/support_whatsapp` (`src/features/entrega/data/settings.ts:17-28`).
- `/soporte` ya construye WhatsApp/email desde settings y oculta los `NULL` (`src/app/(shop)/soporte/page.tsx:24-48`). **No hay que reimplementarlo.**
- `/pedido/[token]` **ya recibe** `view.support` (`get-order-delivery-view.ts:29,133`) pero **no lo pinta**.
- `data/support.ts:7` sigue con `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"` y `SUPPORT_EMAIL` de ejemplo. Sus consumidores (`account-support.tsx`, `create-ticket-modal.tsx`, `order-actions.tsx`, `order-confirmation-view.tsx`) **no tienen ruta/consumidor** (verificado con `rg`). `/soporte` conserva un canal mock “Chat en vivo — próximamente”.
- El admin ya edita el contacto en `/admin/configuracion` (AC-CFG-6 de `specs/admin`, implementado): **esta spec no lo re-especifica**.

### 1.5 C-4 — `detail` crudo en Cuenta

Tres sitios renderizan `problem.detail`:

| Archivo | Línea | Hoy |
|---|---|---|
| `src/features/cuenta/components/password-form.tsx` | 45 | `setErrorMessage(problem.detail ?? "No pudimos cambiar la contraseña.")` |
| `src/features/cuenta/components/password-reset-form.tsx` | 41 | `setErrorMessage(problem.detail ?? "No pudimos procesar la solicitud.")` |
| `src/features/cuenta/components/password-reset-form.tsx` | 137 | `TOKEN_INVALID` custom; resto `problem.detail` |

Además, `TurnstileSlot` recibe `showError={errorMessage === "CAPTCHA_FAILED"}`: compara el **mensaje** con un código. Al dejar de mostrar `detail`, esa comparación se rompe si no se migra a `errorCode`.

### 1.6 G-4 — listas sin filtros server-side ni paginación demostrada

- Productos: `listProducts(db, page)` solo pagina por offset; sin `q`, `status` ni categoría (`catalog-admin-ops.ts:235-243`).
- Clientes: **no existe query** de `users` en admin.
- Conversaciones: `listForAdmin` pagina por offset, sin filtros y con `ORDER BY created_at DESC` sin desempate (`conversations.ts:223-232`).
- Índice de conversaciones para esa consulta: **no existe**; sí existe `ix_conversations_inbox (last_message_at DESC) WHERE status='open'`, que no sirve (las solicitudes tipadas no escriben `last_message_at`).
- `ix_users_created_at_id` ya existe (`0009_admin_indexes.sql`) y está justificado por `specs/admin`.
- Falta `ix_orders_admin_keyset` (G-4/G-5, 100k pedidos): **fuera de esta spec**, dueño `specs/admin`; se reporta en §9.

---

## 2. Objetivos / No objetivos

### Objetivos

1. Reemplazar por datos reales las pantallas `/admin/productos`, `/admin/clientes` y `/admin/soporte`, sin inventar columnas ni acciones.
2. Dar UI a las **12 acciones de catálogo huérfanas** de A-2; las otras 15 quedan listadas con dueño y motivo.
3. Hacer que “Soporte” en el sidebar lleve a la bandeja real `/admin/conversaciones`, con filtros server-side y cierre.
4. Poblar `/pedido/[token]` con contacto real y una vista de solicitudes para invitados (crear + listar).
5. Cerrar A-4: canales reales en `/soporte` y `/pedido`, sin `TU_NUMERO` ni “chat en vivo” falso, y retirar el código muerto asociado.
6. Cerrar C-4: los formularios de Cuenta mapean `code` a copy; nunca `detail`.
7. Medir con `EXPLAIN (ANALYZE, BUFFERS)` las listas y agregar **solo** el índice demostrado.

### No objetivos

- Proveedores/Vemper (`specs/admin-proveedores`): fuera.
- FX, redondeo, márgenes y precios derivados (Catálogo A-FX/A-8): fuera; se reporta impacto.
- Antifraude (cola, listas, settings): fuera; se reporta impacto.
- Pedidos, reembolsos, dashboard, inventario: fuera.
- Auth/sesión: fuera; `requireAdmin`/`getSession` ya existen y se consumen.
- Mensajes libres, adjuntos, notificaciones, emails: fuera.
- Eliminar clientes, “marcar pagado”, editar pedidos: prohibido por `specs/admin`; no se reintroduce.

---

## 3. Decisiones (D)

| ID | Decisión | Por qué |
|---|---|---|
| **D1** | Soporte real = `conversations` + `refunds`. **No** se crea tabla `tickets` ni se resucita el mock. | No existe `tickets`; el contrato de Entrega-Chat ya cubre el caso. |
| **D2** | `/admin/soporte` y `/admin/tickets` redirigen a `/admin/conversaciones`; el sidebar dice “Soporte” y apunta a la bandeja real. Se elimina `AdminSoporteView` y su data mock. | Una sola fuente de verdad; evitar dos pantallas de soporte. |
| **D3** | `/admin/clientes` es **solo lectura** en este ciclo. Suspender/reactivar/autorizar revendedor quedan en `specs/admin` (AC-CLI-3..7), que ya los especificó y cuyo apply no los implementó. | No duplicar auth/roles; “sacar el mock” no exige mutaciones nuevas. Si el dev las quiere en este ciclo, se abre una unidad aparte. |
| **D4** | La lista de productos **no muestra precio**. Las variantes muestran su configuración de slots (`manual`/`derived`), no un importe calculado. | `list_price` es legado; el precio real sale del resolver/FX (Catálogo). Mostrar un número inventado viola Anti-invención. |
| **D5** | El CRUD de producto no expone proveedor, comisión, SKU ni stock; no hay borrado masivo. La variante de proveedor es solo lectura y enlaza a Proveedores. | `assertVariantPolicy` lo prohíbe; el stock es de Inventario; el borrado masivo no existe. |
| **D6** | `deleteCategory` mantiene el contrato actual: permite soft-delete **aunque haya productos**; no se agrega guarda `CATALOG_CONFLICT`. La UI muestra `productCount` y advierte que esos productos quedarán sin categoría. | El test vigente `A2: producto con categoría válida...` (`tests/catalogo/admin-catalog.test.ts:350`) fija ese comportamiento; cambiarlo no fue pedido y obligaría a tocar un assert existente. Los productos conservan `category_id` y `listProducts` los muestra como “Sin categoría” al hacer el join con `deleted_at IS NULL`. |
| **D7** | La vista del invitado es **crear + listar** solicitudes `order_issue`. **No** incluye cierre ni reembolso. | Cerrar/reembolsar requieren el token de conversación, que solo se entrega al crear y no se recupera; mensajes no existen. Queda v1.1 con contrato nuevo. |
| **D8** | Si hay sesión en `/pedido/[token]`, no se muestra el formulario de invitado: se enlaza a `/cuenta/soporte-garantias`. | Evita crear una solicitud con viewer `user` sin `orderId` (fallaría) y respeta la superficie de Cuenta. |
| **D9** | El token del pedido se lee en el cliente con `useParams()` al enviar; **no** se pasa como prop, no se renderiza, no se guarda en `sessionStorage`/`localStorage`. | El token ya está en la URL; no ampliar su exposición ni persistirlo. |
| **D10** | Productos y soporte paginan por **offset**; clientes por **keyset** `(created_at DESC, id)` — el mismo orden que fija `specs/admin` AC-CLI-1 y el índice `ix_users_created_at_id`. | Medido: productos 5–8 ms a 10k; conversaciones 0,06 ms y offset 10k 1,75 ms; clientes keyset 0,06 ms. No se agrega complejidad no demostrada. |
| **D11** | A-4 usa `store_settings` como única fuente; `NULL` = canal oculto. Se elimina el canal mock “Chat en vivo”. | Ya implementado en `/soporte`; el placeholder es el único dato falso. |
| **D12** | C-4 usa un mapeo local `code → copy` en `features/cuenta/lib/account-error-copy.ts`; código conocido del mapa → copy específico, resto (incluido `INTERNAL_ERROR`) → genérico. Nunca `detail` ni `defaultTitleForCode` (ese es copy de admin). | `detail` es de negocio, no para el usuario (`error-contract`); el copy de Cuenta es de producto, no técnico. |
| **D13** | No se agregan códigos de error. Se reutilizan `PRODUCT_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `VARIANT_NOT_FOUND`, `CATALOG_CONFLICT`, `VARIANT_POLICY_VIOLATION`, `CHAT_*`, `CURRENT_PASSWORD_INVALID`, `PASSWORD_POLICY_VIOLATION`, `TOKEN_INVALID`, `CAPTCHA_FAILED`, `RATE_LIMITED`, `UNAUTHENTICATED`, `INTERNAL_ERROR`. | Evita ampliar el catálogo sin necesidad. |
| **D14** | Migración **0017** aditiva: solo `ix_conversations_admin_keyset (created_at DESC, id DESC)`, con `down` que la elimina. Sin columnas ni backfill. | EXPLAIN demuestra el Sort; no se toca el esquema canónico. |
| **D15** | Se extrae `maskEmail` a `src/lib/pii/mask-email.ts` y lo consumen admin y chat. | La bandeja de soporte expone email; si el usuario está anonimizado debe enmascararse sin invertir dependencias feature→feature. |
| **D16** | La verificación de UI es por build + datos/acciones nivel 3 + chequeos estáticos + recorrido manual en navegador; no se introduce RTL/Playwright en este ciclo. | El repo no tiene infraestructura de tests de componentes; inventarla sería más riesgo que valor. La deuda se declara. |

---

## 4. Alcance MoSCoW

### Must (go-live del Admin real)

- **Productos**: listado real paginado, búsqueda y filtros server-side; alta/edición/soft-delete; portada por `public_id`; variantes (listar/crear/editar/deshabilitar); categorías (listar/crear/editar/eliminar, con aviso de productos).
- **Clientes**: listado real solo lectura, keyset, filtros `q`/`role`/`status`, enmascarado de anonimizados.
- **Soporte**: sidebar y redirects a `/admin/conversaciones`; bandeja real con filtros `status`/`topic`/`q` exacto, paginación offset, total, y cierre de solicitud abierta; sin tickets inventados.
- **Invitado**: contacto real y panel de solicitudes (listar + crear `order_issue`) en `/pedido/[token]`.
- **A-4**: `/soporte` y `/pedido` con canales reales; eliminar `TU_NUMERO`, `SUPPORT_EMAIL` de ejemplo y el canal “Chat en vivo”.
- **C-4**: los 3 sitios de los formularios de Cuenta sin `detail`; `CAPTCHA_FAILED` comparado por código.
- **Performance**: índice de conversaciones; evidencia EXPLAIN de las 4 listas.

### Should (valor, no bloquea)

- Columnas “Gastado BOB” y “Gastado USD” en clientes (agregado por `orders.currency`).
- `productCount` en el gestor de categorías para advertir cuántos productos quedan sin categoría.
- Preview de portada cuando `CLOUDINARY_CLOUD_NAME` está configurado (si no, placeholder de marca).

### Could (v1.1, con contrato nuevo)

- Cierre de solicitud por invitado (requiere token recuperable o cierre por token de pedido).
- Reembolso por ítem desde la vista del invitado.
- Búsqueda parcial por email/código en soporte (`pg_trgm`).
- Mensajes/respuestas en la solicitud.
- Mutaciones de clientes (suspender/revendedor).
- Eliminar variante (no hay acción; solo deshabilitar).

### Out (explícito, con dueño)

Ver §12.

---

## 5. Inventario de las 27 acciones huérfanas

> Fuente: `scripts/audit-connectivity.mjs` + verificación de `src`. Las 12 de (i) se consumen en esta spec. Las 15 restantes **no se tocan**.

| # | Acción | Archivo:línea | Clase | Destino / motivo |
|---|---|---|---|---|
| 1 | `createProductAction` | `admin/actions/product-actions.ts:6` | (i) en scope | Drawer “Nuevo producto” |
| 2 | `updateProductAction` | `product-actions.ts:10` | (i) | Drawer “Editar” |
| 3 | `deleteProductAction` | `product-actions.ts:14` | (i) | Confirmación de soft-delete |
| 4 | `setProductCoverAction` | `product-actions.ts:18` | (i) | Campo “Portada (public_id)” |
| 5 | `listProductsAction` | `product-actions.ts:22` | (i) | Tabla paginada/filtrada |
| 6 | `createCategoryAction` | `category-actions.ts:6` | (i) | Gestor de categorías |
| 7 | `updateCategoryAction` | `category-actions.ts:10` | (i) | Gestor de categorías |
| 8 | `deleteCategoryAction` | `category-actions.ts:14` | (i) | Gestor de categorías (soft-delete; aviso si tiene productos) |
| 9 | `listCategoriesAction` | `category-actions.ts:18` | (i) | Selector y gestor |
| 10 | `createVariantAction` | `variant-actions.ts:6` | (i) | Drawer de variantes |
| 11 | `updateVariantAction` | `variant-actions.ts:10` | (i) | Edición/deshabilitar variante |
| 12 | `listVariantsAction` | `variant-actions.ts:14` | (i) | Drawer de variantes |
| 13 | `linkProviderVariantAction` | `vemper/actions/link-provider-variant.ts:11` | (ii) proveedores | `specs/admin-proveedores`; `assertVariantPolicy` bloquea desde catálogo |
| 14 | `registerProviderAction` | `vemper/actions/register-provider.ts:11` | (ii) | `specs/admin-proveedores` |
| 15 | `publishFxRateAction` | `admin/actions/fx-actions.ts:6` | (iii) catálogo | A-FX de `specs/catalogo`; el dev excluyó A-6/A-8 |
| 16 | `listFxRatesAction` | `fx-actions.ts:10` | (iii) | Ídem |
| 17 | `updateSettingsAction` | `settings-actions.ts:6` | (iii) | `price_rounding_step` (A-8), excluido |
| 18 | `readSettingsAction` | `settings-actions.ts:10` | (iii) | Ídem |
| 19 | `readFraudSettingsAction` | `antifraud-actions.ts:6` | (iii) antifraude | `specs/antifraude`; settings ya se editan en `/admin/configuracion` |
| 20 | `listFraudQueueAction` | `antifraud-actions.ts` | (iii) | Cola de revisión; dueño antifraude |
| 21 | `approveFraudHoldAction` | `antifraud-actions.ts` | (iii) | Ibídem |
| 22 | `rejectFraudHoldAction` | `antifraud-actions.ts` | (iii) | Ibídem |
| 23 | `listFraudBlockedListsAction` | `antifraud-actions.ts` | (iii) | Ibídem |
| 24 | `addFraudBlockedIpAction` | `antifraud-actions.ts` | (iii) | Ibídem |
| 25 | `removeFraudBlockedIpAction` | `antifraud-actions.ts` | (iii) | Ibídem |
| 26 | `addFraudBlockedDomainAction` | `antifraud-actions.ts` | (iii) | Ibídem |
| 27 | `removeFraudBlockedDomainAction` | `antifraud-actions.ts` | (iii) | Ibídem |

**Conteo:** 12 en scope · 2 proveedores · 13 catálogo/FX/antifraude.

> La lectura nueva de clientes (`listCustomersAction`, §6.2) **no** estaba en el inventario de 27: es una acción nueva, no huérfana, y nace consumida por la pantalla. No altera el conteo.

---

## 6. Superficies y comportamiento

### 6.1 `/admin/productos` (RSC + islas)

**Página (RSC, `force-dynamic`)**
- Lee `searchParams`: `q`, `status`, `category` (`all|none|<uuid>`), `page`.
- Llama `listProductsAction({page,q,status,category})` y `listCategoriesAction({page:1})`.
- Si la action devuelve error, renderiza `ConfigAlert` con `code` + `defaultTitleForCode` + `correlationId` (admin), sin `detail`.
- Pasa `initial` a `AdminProductsView`.

**Isla `AdminProductsView`**
- Barra: buscador (submit), select Estado (`Todos/Activo/Oculto`), select Categoría (`Todas/Sin categoría/<nombre>`), botón “Nuevo producto”.
- Tabla: Portada (40×40 o placeholder), Producto (título + slug), Categoría, Variantes (conteo), Estado, Destacado, Acciones.
- Paginación offset: “Anterior/Siguiente” preservando filtros; muestra `total` y página.
- Click en fila o “Editar” abre drawer.
- Sin columnas Proveedor, Precio base, SKU ni acciones masivas.

**Drawer producto**
- Modo crear/editar. Campos exactos al schema: `title` (1..160), `slug` (regex `^[a-z0-9]+(?:-[a-z0-9]+)*$`, 1..120), `categoryId` (uuid o null), `status` (`active|hidden`), `description`/`requirements`/`instructions` (≤5000, opcionales), `isFeatured`, `position` (0..100000).
- Portada: input `public_id` (regex) + “Guardar portada”; preview si hay `CLOUDINARY_CLOUD_NAME`; si no, placeholder. No hay upload ni “quitar portada” (no existe acción).
- Botones “Guardar” y “Cancelar”; errores por campo desde `fields`.
- Al guardar: `router.refresh()` + toast; el drawer se cierra solo con `ok:true`.

**Variantes (tab dentro del drawer, solo producto existente)**
- Al abrir, llama `listVariantsAction({productId})`.
- Tabla: Nombre, Entrega (`Código propio`/`Entrega manual`), Slots (4 columnas compactas), Estado, Acción.
- Fila de proveedor (`fulfillment_type` `provider_*` o `provider_variant_id`) => badge “Proveedor” y link a `/admin/proveedores`; sin editar.
- “Nueva variante”: `name`, `fulfillmentType` (`own_stock|manual_chat`), `isEnabled`, `position`, costo (monto+moneda juntos o ambos vacíos) y 4 slots. Cada slot: `Sin definir` (se omite), `Manual` (monto) o `Derivado` (margen). **Derivado no envía monto.** No hay SKU, proveedor, comisión ni `input_schema` en la UI: al crear se omite (default `[]`); al editar se omite (no se pisa).
- “Editar” no permite cambiar `fulfillmentType` (el schema no lo acepta); sí nombre, estado, posición, costo y slots. No hay borrar variante: se deshabilita.
- Aviso si una variante habilitada no tiene ningún slot de cliente: “No se podrá cotizar hasta definir un precio” (no se bloquea el guardado; el resolver decide).

**Categorías (botón “Categorías” → drawer)**
- Lista paginada con nombre, slug, estado, posición, `productCount` (Should) y acciones.
- Crear/editar con `name`, `slug`, `position`, `status`.
- Eliminar: confirmación; si `productCount > 0`, la confirmación advierte “N productos quedarán sin categoría” y el server hace el soft-delete igual (D6). No se promete una guarda que no existe.
- El selector de categoría del producto usa esta misma data.

### 6.2 `/admin/clientes` (RSC + isla de solo lectura)

- Página `force-dynamic`; `searchParams`: `q`, `role`, `status`, `cursor`.
- Llama una nueva capa `listCustomers(adminDeps, input)` (patrón `listOrders`): Zod estricto, `runAdminRead`, keyset `(created_at DESC, id)`, `limit 25`, cursor `${createdAt}|${id}`.
- Columnas: Nombre, Email, Rol, Estado, Registro, Último ingreso, Gastado BOB, Gastado USD (Should).
- Email: completo para usuarios normales; si `anonymized_at IS NOT NULL`, `maskEmail` y badge “Anonimizado”. Nombre: `full_name` o “Sin nombre”.
- Filtros server-side; “Siguiente” con `nextCursor`; “Primera página” limpia cursor; no hay “Anterior” (keyset).
- Sin acciones de fila, sin borrar, sin checkbox masivo.
- `grep` de `users` en `features/admin` deja de ser vacío (nueva query), pero **no** se expone `phone`, `password_hash` ni tokens.

### 6.3 `/admin/conversaciones` (RSC + botón cliente)

- Sidebar: item `soporte` con label “Soporte” y `href="/admin/conversaciones"` (mismo icono).
- `/admin/soporte/page.tsx` => `redirect("/admin/conversaciones")`; `/admin/tickets/page.tsx` => `redirect("/admin/conversaciones")`.
- Se elimina `AdminSoporteView` y `adminMocks.supportTickets`; no se elimina `data/admin.ts` a ciegas: tras borrar las 3 vistas se corre `rg "data/admin"` y, si no queda consumidor, se elimina el archivo y `data/admin.types.ts`; si queda, se retira solo lo que quede sin consumidor (`supportTickets` y helpers muertos).
- Página `force-dynamic`; `searchParams`: `status`, `topic`, `q`, `offset`.
- `listAdminRequestsPage` (nueva) devuelve `{items,total}`; `listAdminRequests` sigue devolviendo `items` para compatibilidad de tests.
- Filtros: `status` (`open|closed`), `topic` (`manual_request|order_issue|general`), `q` **exacto** (código de pedido o email). Hint: “Código o email exacto”.
- Orden `created_at DESC, id DESC`; 20 por página; “Anterior/Siguiente” preservando filtros; total visible.
- Tarjeta de solicitud: tema, estado, email del cliente (enmascarado si anonimizado), código de pedido, nota (texto plano), reembolso asociado (estado, monto BOB, destino), abierta el, quién/cuándo cerró. Sin IDs internos ni hashes.
- “Cerrar solicitud” en filas `open`: confirmación; `POST /api/chat/conversations/[id]/close` (cookie admin); al éxito toast + refresh. Filas cerradas: solo lectura, sin reabrir.
- No hay “responder”, adjuntos ni composer: el contrato no tiene mensajes de cliente.

### 6.4 `/pedido/[token]` (invitado)

- `export const dynamic = "force-dynamic"` (token por request).
- Después de `OrderDeliverySection`, bloque **“Soporte”**: email y/o WhatsApp desde `delivery.support`; `NULL` oculta el canal. Si ambos son `NULL`: “El canal de soporte no está configurado todavía.”
- Si `getSession()` existe: no se muestra el formulario; link “Ver mis solicitudes” a `/cuenta/soporte-garantias`.
- Si no hay sesión: `GuestSupportPanel` (isla cliente) con:
  - Título “Solicitudes de este pedido”.
  - Lista inicial server-side (`listRequests` con token) con estado, fecha, nota y reembolso si existe. Muestra hasta 20 (el máximo del contrato); sin “cargar más” en v1.
  - Estado vacío: “Todavía no abriste una solicitud.”
  - Formulario: textarea (1..280), botón “Abrir solicitud”; `topic` fijo `order_issue`; al enviar lee el token con `useParams()` y hace `POST /api/chat/conversations`.
  - Al `201`: reset, toast, `router.refresh()`; si la respuesta trae una solicitud abierta existente (`accessToken:null`), se muestra igual sin duplicar.
  - No hay cierre, reembolso, mensajes ni adjuntos.
- La lista se obtiene en el RSC; si falla, se muestra un bloque de error suave (“No pudimos cargar tus solicitudes”) sin tumbar la página de entrega.
- El panel no recibe el token por props ni lo escribe en el DOM.

### 6.5 A-4 — contacto de soporte

- `/soporte`: construir canales **solo** desde `getSupportContact`; WhatsApp `https://wa.me/<dígitos>` si existe, email `mailto:` si existe. Sin tarjeta “Chat en vivo”. Si no hay ninguno: estado vacío “Todavía no hay canales configurados.”
- Extraer `buildSupportChannels(contact)` a `src/features/support/lib/support-channels.ts` (puro): devuelve `{whatsappHref|null, emailHref|null}` y normaliza el teléfono a dígitos. Lo consumen `/soporte` y `/pedido/[token]` para no duplicar la construcción.
- `/pedido/[token]`: ver §6.4.
- Eliminar de `data/support.ts`: `WHATSAPP_PHONE_NUMBER`, `WHATSAPP_PREFILL_MESSAGE`, `buildWhatsAppHref`, `SUPPORT_EMAIL`, `SUPPORT_HOURS`, y el canal mock que los usa (`supportMocks.channels`).
- Eliminar los componentes muertos que los importan: `account-support.tsx`, `create-ticket-modal.tsx`, `order-actions.tsx`, `order-confirmation-view.tsx` (verificar con `rg` que no tengan consumidores antes de borrar).
- Retirar la rama “live-chat”/`action` de `support-channels-section.tsx` y `support-channel-card.tsx`, y borrar `chat-coming-soon-modal.tsx`: sin canal mock no hay modal “próximamente”.
- `/admin/configuracion` (AC-CFG-6) **no se toca**: ya edita `support_email`/`support_whatsapp`.

### 6.6 C-4 — errores de Cuenta

- Nuevo helper puro `accountErrorCopy(code: string | undefined): string` en `src/features/cuenta/lib/account-error-copy.ts`; devuelve siempre un mensaje humano.
- Reemplazar los 3 `problem.detail` por `accountErrorCopy(problem.code)`; guardar `problem.code` en estado (`errorCode`) para que `TurnstileSlot` reciba `showError={errorCode === "CAPTCHA_FAILED"}` (nunca comparando el mensaje).
- Mapa mínimo:

| Código | Copy |
|---|---|
| `CURRENT_PASSWORD_INVALID` | “La contraseña actual no es correcta.” |
| `PASSWORD_POLICY_VIOLATION` | “La contraseña debe tener entre 8 y 128 caracteres.” |
| `TOKEN_INVALID` | “El enlace es inválido o ya venció. Pedí uno nuevo.” |
| `CAPTCHA_FAILED` | “No pudimos verificar que no sos un robot. Intentá de nuevo.” |
| `RATE_LIMITED` | “Hiciste demasiados intentos. Esperá un momento y volvé a probar.” |
| `UNAUTHENTICATED` | “Tu sesión venció. Iniciá sesión de nuevo.” |
| `INTERNAL_ERROR` / desconocido | “No pudimos completar la operación. Probá de nuevo en unos minutos.” |

- Prohibido renderizar `problem.detail`, `problem.title` o el `code` al usuario final.

---

## 7. Contratos

### 7.1 Productos

`listProductsAction` (existente; se amplía el input, sin cambiar el nombre):

```ts
type ProductListInput = {
  page?: number;                 // 1..500, default 1
  q?: string;                    // trim, 1..120; busca en title o slug (case-insensitive, sin wildcards)
  status?: "active" | "hidden";
  category?: "all" | "none" | string; // uuid o "none"
};
```

Salida `AdminPage<ProductRowDTO>`:

```ts
type ProductRowDTO = {
  id: string; title: string; slug: string;
  status: "active" | "hidden";
  categoryId: string | null; categoryName: string | null;
  isFeatured: boolean; position: number;
  description: string | null; requirements: string | null; instructions: string | null;
  variantCount: number;
  coverSrc: string | null;       // buildCoverUrl si hay cloud name; si no, null
  updatedAt: string;
};
```

- SQL: `LEFT JOIN categories c ON c.id = p.category_id AND c.deleted_at IS NULL` + `LATERAL` de `product_images` cover + subquery `count(product_variants)`; `WHERE p.deleted_at IS NULL` + filtros; `ORDER BY position, lower(title), id`; `LIMIT 20 OFFSET`.
- `category=none` => `c.id IS NULL` (incluye sin categoría y categoría borrada); `category=<uuid>` => `p.category_id = $n`.
- `listWith` hoy solo parsea `pageSchema` y entrega `page`; para productos se agrega un `listWithInput(deps, action, schema, read)` (o se generaliza `listWith`) que pase el input parseado completo. Los demás `list*` siguen con `pageSchema`. El cambio no altera la firma pública de las actions.
- El DTO que devuelve `listProducts`/`listCategories` pasa de filas crudas snake_case a `ProductRowDTO`/`CategoryRowDTO` camelCase. **No hay consumidor de UI hoy** (de ahí A-2); el test de authz solo verifica `ok`. Es un cambio de forma interno al Admin, no de la API pública.
- Count con los mismos filtros.
- Sin `list_price`, costos, proveedor ni stock.

`createProductAction` / `updateProductAction`: esquemas existentes (`productCreateSchema`, `productUpdateSchema`); la UI envía solo campos del schema. `deleteProductAction`: soft-delete con confirmación.

`setProductCoverAction`: `{productId, publicId}` (+ metadatos opcionales). Sin upload.

`listVariantsAction`: `{productId}` => `VariantRowDTO[]`:

```ts
type VariantRowDTO = {
  id: string; productId: string; name: string;
  fulfillmentType: "own_stock" | "manual_chat" | "provider_code" | "provider_topup";
  isEnabled: boolean; position: number;
  isProvider: boolean;
  costAmount: string | null; costCurrency: "BOB" | "USD" | null;
  slots: {
    clientBob: SlotDTO | null; clientUsd: SlotDTO | null;
    resellerBob: SlotDTO | null; resellerUsd: SlotDTO | null;
  };
  updatedAt: string;
};
type SlotDTO = { mode: "manual"; amount: string } | { mode: "derived"; marginPct: string };
```

`createVariantAction` / `updateVariantAction`: esquemas existentes. La UI no envía `sku`, `provider*`, `commission*`, `priceMode` ni `listPrice`; no envía `fulfillmentType` en update. Derivado envía `marginPct` y **no** `amount`.

`listCategoriesAction`: `AdminPage<CategoryRowDTO>`; `CategoryRowDTO = {id, name, slug, status, position, productCount, updatedAt}` (`productCount` es Should). `coverSrc` no se usa. `create/update/deleteCategoryAction`: esquemas y comportamiento existentes; `delete` es soft-delete sin guarda nueva (D6).

El selector de categoría del producto no puede depender de la página 1: al abrir el drawer se recorren las páginas de `listCategoriesAction` (tope 20 páginas = 400 categorías). Si hay más, el filtro sigue funcionando por `categoryId` y el selector muestra “Categoría actual” aunque no esté en la lista cargada.

### 7.2 Clientes

Nuevo `listCustomers(adminDeps, input)` + `listCustomersAction`:

```ts
type CustomerListInput = {
  q?: string;                    // 1..120; nombre o email, case-insensitive
  role?: "customer" | "reseller" | "admin";
  status?: "active" | "suspended";
  cursor?: string;               // `${createdAt}|${id}`; inválido => VALIDATION_FAILED
  limit?: number;                // 1..50, default 25
};
type CustomerRowDTO = {
  id: string; name: string | null;
  email: string;                 // ya enmascarado si anonymized
  anonymized: boolean;
  role: "customer" | "reseller" | "admin";
  status: "active" | "suspended";
  createdAt: string; lastLoginAt: string | null;
  spentBob: string; spentUsd: string; // "0.00" si no hay; Should
};
```

Salida `{items, nextCursor, total}`. SQL: `WHERE deleted_at IS NULL` + filtros; keyset `(created_at < $c) OR (created_at = $c AND id > $id)` (orden `created_at DESC, id ASC`); `LIMIT limit+1`; `spent*` con subquery `sum(total)` por `currency` y estados `paid|fulfilling|completed`. No `phone`, no `password_hash`, no tokens.

### 7.3 Soporte

Extender `listForAdmin` / `listAdminRequests` con filtros opcionales (compatibilidad):

```ts
type AdminConversationFilters = {
  status?: "open" | "closed";
  topic?: "manual_request" | "order_issue" | "general";
  q?: string;                    // exacto: public_code, users.email o conversations.guest_email
};
```

- `listAdminRequestsPage` => `{items: ChatAdminRequestDTO[], total: number}`.
- `countForAdmin` con los mismos filtros.
- `ORDER BY c.created_at DESC, c.id DESC`; `LIMIT 20 OFFSET`.
- `q` exacto: `(o.public_code = $q OR u.email = $q::citext OR c.guest_email = $q::citext)`.
- `ChatAdminRequestDTO` agrega `clientAnonymized: boolean` y `closedByAnonymized: boolean`; `clientEmail` y `closedByEmail` se enmascaran en `toChatAdminRequestDTO` con el helper compartido cuando el respectivo usuario está anonimizado. SQL: `COALESCE(u.anonymized_at IS NOT NULL,false) AS client_anonymized`, `COALESCE(ccl.anonymized_at IS NOT NULL,false) AS closed_by_anonymized`.
- Cierre: sin contrato nuevo; `POST /api/chat/conversations/[id]/close` (admin viewer) ya existe.

### 7.4 Invitado

- `GET /api/chat/conversations` no se modifica; la lista inicial es RSC con `listRequests`.
- `POST /api/chat/conversations` sin cambios: `{topic:"order_issue", note, orderToken}`; `201` con `{data:{request, accessToken}}`.
- La UI ignora `accessToken` (no lo persiste).
- `view.support` es el `SupportContact` existente.

### 7.5 Errores por superficie

| Código | Superficie | Copy / comportamiento |
|---|---|---|
| `PRODUCT_NOT_FOUND` / `CATEGORY_NOT_FOUND` / `VARIANT_NOT_FOUND` | Admin | “El registro ya no existe o fue eliminado.” |
| `CATALOG_CONFLICT` | Admin | “Ya existe un registro con esos datos.” (slug duplicado) |
| `VARIANT_POLICY_VIOLATION` | Admin | “La variante es de proveedor: se administra en Proveedores.” |
| `VARIANT_PRICE_INCOMPLETE`, `PRICE_BELOW_COST` | Admin | `defaultTitleForCode` + campo resaltado; sin detalle crudo |
| `VALIDATION_FAILED` | Admin | errores por `fields` |
| `CHAT_ORDER_ACCESS_DENIED` | Invitado | “No pudimos validar el acceso a este pedido.” |
| `CHAT_TOPIC_INVALID` | Invitado | “Este pedido no admite esa solicitud.” |
| `CHAT_RATE_LIMITED` | Invitado | “Esperá un minuto y volvé a intentar.” |
| `CHAT_CONVERSATION_CLOSED` | Admin | “La solicitud ya está cerrada.” |
| `CHAT_NOT_PARTICIPANT` | Invitado/Admin | “No tenés acceso a esta solicitud.” (sin distinguir existencia) |
| `CURRENT_PASSWORD_INVALID` etc. | Cuenta | §6.6 |
| `INTERNAL_ERROR` | Todas | genérico + `correlationId` solo en admin; en cliente, genérico |

---

## 8. Seguridad

- **Autorización**: las páginas admin heredan el guard del layout; además, cada acción pasa por `runAdminMutation`/`runAdminRead` (401/403). La nueva lectura de clientes usa `runAdminRead`; el cierre de soporte valida admin en el route (viewer `admin`). No hay chequeo solo-cliente.
- **IDOR/BOLA**: el invitado lista/crea solo con el token del pedido; la UI no manda IDs internos. En `POST /api/chat/conversations` el `orderId` del body se **ignora** cuando el viewer es invitado (el pedido sale del token); `orderItemId` solo se acepta en `manual_request` y `createRequest` valida que pertenezca al pedido del token. Para `order_issue` no se usa ningún ID del body.
- **PII**: allowlist estricta. Clientes sin `phone`; emails enmascarados si `anonymized_at`; soporte sin hashes/tokens; productos sin costos. No se loguean tokens ni emails completos.
- **Valores del servidor**: precio, estado y rol nunca vienen del cliente; el catálogo ya lo garantiza. La UI no calcula precios.
- **XSS**: `note` se renderiza como texto; no `dangerouslySetInnerHTML`. Los nombres/slugs se escapan por React.
- **CSRF**: se reutilizan endpoints same-origin con cookies `SameSite`; los POST nuevos no existen (solo se consumen los actuales). El cierre usa `fetch` JSON/sin body same-origin.
- **Rate limit**: creación 10/min, cierre 30/min (existentes). Es en memoria (C-3): multi-instancia lo evade; **deuda declarada**, no se arregla acá.
- **Auditoría**: catálogo ya audita (`catalog.*`); cierre audita `chat.conversation_closed`; no se agregan eventos sin necesidad. No se audita lectura.
- **Categoría**: sin guarda nueva; el soft-delete con productos es el contrato actual (D6). La UI advierte y el listado muestra “Sin categoría” para los productos cuyo `category_id` apunta a una categoría borrada.
- **Caché**: `force-dynamic` en las páginas con sesión/token; APIs con `no-store` ya existentes.
- **Secretos**: ninguno nuevo. `CLOUDINARY_CLOUD_NAME` es público; no se usa `API_SECRET` en la UI.

---

## 9. Datos, migración y EXPLAIN

### 9.1 Migración

`db/migrations/0017_entrega_chat_inbox_index.sql` (aditiva):

```sql
-- migrate:up
CREATE INDEX IF NOT EXISTS ix_conversations_admin_keyset
  ON conversations (created_at DESC, id DESC);

-- migrate:down
DROP INDEX IF EXISTS ix_conversations_admin_keyset;
```

- No hay cambios de columnas, constraints ni backfill.
- `ix_users_created_at_id` ya existe (`0009_admin_indexes.sql`); no se recrea.
- **No** se agrega `ix_orders_admin_keyset` en esta migración: pertenece a `specs/admin` (G-5). Se reporta abajo.

### 9.2 Volumen del benchmark

| Tabla | Filas |
|---|---:|
| `orders` | 100.042 |
| `users` | 20.018 |
| `conversations` | 20.000 |
| `products` | 10.143 |
| `product_variants` | 1.043 |
| `categories` | 20 |

> La base no es 100 % del ciclo: incluye marcadores de `scripts/audit-seed-explain.mjs` (`100` productos `audit-seed-*` y `99.900` pedidos `audit-seed+*@example.test`) más `20.018` usuarios y `20.000` conversaciones sembrados para esta medición. Composición exacta no reproducible sin el script; los tiempos de §9.3 sí (re-medidos 2026-12-12 sobre este estado).

### 9.3 EXPLAIN (ANALYZE, BUFFERS) — medido 2026-12-12

| Consulta | Plan principal | Tiempo | Veredicto |
|---|---|---:|---|
| Productos página 1, `ORDER BY position, lower(title), id LIMIT 20` | Seq Scan 10.143 + top-N heapsort | **5,5 ms** | Aceptable a 10k; sin índice nuevo |
| Productos offset 9.000 | Seq Scan + quicksort 1.736 kB | **7,2 ms** | Aceptable; offset acotado por `page ≤ 500` |
| Productos filtro `status=active AND category_id` | Seq Scan 8.572 + top-N | **3,8 ms** | `ix_products_category` no se usa por selectividad; aceptable |
| Productos búsqueda `strpos` título/slug | Seq Scan 10.143 | **6,7 ms** | Aceptable; sin trigram en v1 |
| `count(*)` productos | Index Only Scan `ix_products_category` | **0,8 ms** | OK |
| Variantes por producto (1.043) | Bitmap `uq_variants_name_active` | **0,4 ms** | OK |
| Clientes keyset página 1 (20.018) | Index Scan `ix_users_created_at_id` + fila a fila | **0,08 ms** | Re-medido: OK |
| Clientes filtrado `role+status` | Index Scan `ix_users_created_at_id` + filtro | **0,07 ms** | OK |
| Clientes `spent` lateral (21 filas) | 21 Index Scan `ix_orders_user` | **1,1 ms** | OK |
| Clientes búsqueda sin match (20k) | Index Scan + filtro sobre 20.018 | **15,7 ms** | Peor caso acotado; v1.1 trigram si crece |
| Conversaciones página 1 | Index Only Scan `spec_ix_conversations_created` | **0,04 ms** | Re-medido: índice nuevo lo habilita |
| Conversaciones offset 10.000 | Index Scan + 50 buffers leídos | **1,75 ms** | Aceptable |
| Conversaciones filtro `open+order_issue` | Index Scan + filtro | **0,02 ms** | OK |
| Búsqueda soporte exacta con match | Index Scan claves + keyset | **0,19 ms** | OK |
| Búsqueda soporte exacta sin match (20k) | Scan claves + filtro 20.000 | **16 ms** | Peor caso; v1.1 trigram |
| Solicitudes de un pedido | Index Scan `ix_conversations_order` | **0,03 ms** | OK |
| `count(*)` conversaciones | Seq Scan 20.000 | **1,8 ms** | Aceptable |
| **Referencia** orders keyset 100k **con** índice | Index Scan `spec_ix_orders_admin_keyset` | **0,2 ms** | Fuera de scope; dueño admin |
| **Referencia** orders keyset 100k **sin** índice | Seq Scan + sort | **69 ms** (INFORME-2: 29,9 ms) | **G-4/G-5 abierto**; no se toca acá |
| **Referencia** `/admin/pedidos` primera página, sin filtros (script de auditoría) | Sort 29,4 ms + Hash Join 18,0 ms | **36,8 ms** | Confirma G-4 sobre 100k; dueño `specs/admin` |
| **Referencia** count del “ver más” sin filtros sobre 100k | Seq Scan 100.000 (4,8 ms) | **7,9 ms** | Aceptable; no es un scan por request de UI |

> Nota: en la BD de sesión el índice de conversaciones se creó manualmente como `spec_ix_conversations_created` para el benchmark. La migración lo crea con el nombre definitivo `ix_conversations_admin_keyset`; antes de verificar AC-SOP-07 se elimina el índice manual para no tener dos índices idénticos. La evidencia completa y el seed no se commitean.

### 9.4 Reglas de query

- Todo parámetro viaja como bind (`$n`); nada de concatenar input.
- `strpos(lower(col), lower($n)) > 0` para búsquedas parciales (sin wildcards del usuario).
- `q` de soporte es **exacto** (código/email); no se promete parcial.
- Count separado con los mismos filtros; tope de página explícito.
- Sin `SELECT *`; allowlist de columnas.

---

## 10. Testing

### 10.1 Niveles

| Superficie | Nivel | Qué se prueba |
|---|---|---|
| `listProducts` filtros/count/cover | 3 (PG real) | Filtros combinados, `q` sin wildcards, categoría `none`, conteo, DTO sin precio |
| `create/update/delete product` | 3 (existente + UI wiring) | Ya cubierto; se agrega que el input de la UI no incluya campos prohibidos |
| `setProductCover` | 3 (existente) | Ya cubierto |
| Variantes create/update/list | 3 (existente) | Slots manual/derivado, costo par, política de proveedor, `provider_*` read-only |
| `deleteCategory` | 3 (existente) | Soft-delete con productos sigue permitido (contrato vigente); no se agrega guarda |
| `listCustomers` | 3 (nuevo) | Keyset sin huecos/duplicados, filtros, masking de anonimizado, `spent*`, allowlist |
| `listAdminRequestsPage` + filtros + close | 3 (nuevo/extendido) | `status/topic/q` exacto, total, orden con `id`, cierre idempotente, audit, no PII |
| Invitado crear/listar | 3 (existente + UI data path) | Token válido, token ajeno, token inválido, duplicado open, rate limit |
| `accountErrorCopy` | 2 (unit puro) | Cada código del mapa; desconocido => genérico; nunca `detail` |
| `buildSupportChannels` | 2 (unit puro) | WhatsApp/email presentes, `NULL` oculta, dígitos normalizados |
| Páginas RSC / islas | build + manual | `npm run build`, typecheck, lint, recorrido con sesión admin |
| Migración 0017 | 3 | `pg_indexes` contiene el índice; `down` lo elimina |

### 10.2 Chequeos estáticos (grep) en verify

- `rg "problem\.detail" src/features/cuenta/components/password*` => 0.
- `rg "TU_NUMERO|buildWhatsAppHref|WHATSAPP_PHONE_NUMBER|SUPPORT_EMAIL|SUPPORT_HOURS" src data` => 0 (tras borrar muertos).
- `rg "adminMocks" src/features/admin/components/admin-{products,customers,soporte}-view.tsx` => 0 / archivos eliminados.
- `rg "Chat en vivo|próximamente" src/app/(shop)/soporte src/features/support` => 0.
- `rg "dangerouslySetInnerHTML" src/features/chat/components src/features/entrega/components` => 0.
- `rg "providerVariantId|commission" src/features/admin/components/admin-products-view.tsx` => 0.

### 10.3 Manual (navegador, datos de la BD de sesión)

1. Admin: crear producto, recargar, verlo; editar; crear variante manual y derivada; deshabilitar; crear categoría; intentar borrar categoría con producto; borrar producto.
2. Clientes: buscar por email/nombre; filtrar rol/estado; ver email enmascarado de un anonimizado; “Siguiente”.
3. Soporte: sidebar; filtros; abrir/cerrar solicitud; ver cerrada sin acción.
4. Invitado: `/pedido/<token>` en incógnito; ver contacto real; abrir solicitud; recargar y verla; token inválido => 404 genérica; sesión iniciada => link a Cuenta.
5. `/soporte`: WhatsApp/email reales; sin “Chat en vivo”; con settings null, estado vacío.
6. Cuenta: contraseña incorrecta, política, token vencido, captcha; nunca ver `detail`.
7. Móvil 360px y teclado: foco, labels, `aria-live` de errores/éxito.

### 10.4 Deuda de testing declarada

- No hay tests de interacción de componentes (click real). El cableado isla→action se cubre por build, revisión y manual; se declara.
- El peor caso de búsqueda (sin match) no es un gate de ms; la evidencia es informativa.

---

## 11. Criterios de aceptación

### Productos

1. **AC-PROD-01** `/admin/productos` renderiza la página 1 desde `products` (no `data/admin.ts`), 20 filas, con título, slug, categoría, variantes, estado, destacado y portada. `total` coincide con el count filtrado. Test de integración con ≥2 productos sembrados.
2. **AC-PROD-02** Los filtros `q`, `status` y `category` se aplican en SQL y se combinan; `q` busca en título/slug sin interpretar `%`/`_`; `category=none` devuelve los que no tienen categoría viva (incluye categoría borrada); el total refleja el filtro. Test con datos que distingan cada caso.
3. **AC-PROD-03** Crear producto con los campos del schema persiste y aparece tras `router.refresh()`; slug inválido => `VALIDATION_FAILED` con `fields.slug`; slug duplicado => `CATALOG_CONFLICT`; auditoría `catalog.product.create` con `after` allowlisted.
4. **AC-PROD-04** Editar producto carga los valores actuales, envía solo campos editados y persiste; auditoría `catalog.product.update` con `before/after`. No se puede cambiar a una categoría inexistente.
5. **AC-PROD-05** Eliminar producto pide confirmación, hace soft-delete (`deleted_at`), desaparece de la lista y no borra filas de otros productos. No hay checkbox ni borrado masivo.
6. **AC-PROD-06** “Guardar portada” con `public_id` válido persiste en `product_images` (`is_cover=true`), reemplaza la anterior y no sube archivos; sin `CLOUDINARY_CLOUD_NAME` la UI muestra placeholder y no inventa una URL.
7. **AC-PROD-07** El drawer de variantes llama `listVariantsAction({productId})` y muestra nombre, tipo de entrega, 4 slots, estado; una variante `provider_*`/`provider_variant_id` se muestra “Proveedor”, sin editar, con link a `/admin/proveedores`.
8. **AC-PROD-08** Crear variante envía el payload exacto del schema: nombre, `fulfillmentType`, `isEnabled`, `position`, costo par o ambos vacíos, y slots. Un slot `derived` envía `marginPct` y **no** `amount`; un slot ausente se omite. Se persiste y aparece; auditoría `catalog.variant.create`.
9. **AC-PROD-09** Editar variante no permite cambiar `fulfillmentType`; permite deshabilitar; una variante de proveedor => `VARIANT_POLICY_VIOLATION`; auditoría `catalog.variant.update`. No existe acción de borrar variante en la UI.
10. **AC-PROD-10** El gestor de categorías lista, crea, edita y elimina. Eliminar hace soft-delete y audita `catalog.category.delete`; si `productCount > 0` la confirmación lo advierte y los productos quedan mostrados como “Sin categoría” (no hay guarda nueva, D6).
11. **AC-PROD-11** La pantalla no muestra Proveedor, Precio base, SKU, stock ni acciones masivas; no envía `sku`, `provider*`, `commission*`, `priceMode` ni `listPrice`; `list_price` no se lee en la lista.
12. **AC-PROD-12** Errores de action se muestran por `code` (+ `correlationId` admin) sin `detail`; un 401/403 no rompe la página (layout/action redirige/deniega).
13. **AC-PROD-13** [Should] El gestor muestra `productCount` y la confirmación de borrado advierte cuántos productos quedarán sin categoría; no se deshabilita el botón.

### Clientes

14. **AC-CLI-01** `/admin/clientes` lee `users` reales (no mocks), 25 por página, orden `created_at DESC, id` con keyset; columnas Nombre, Email, Rol, Estado, Registro, Último ingreso. Sin acciones de fila ni borrado.
15. **AC-CLI-02** Filtros `q` (nombre/email), `role`, `status` server-side; el cursor sobrevive solo dentro del mismo filtro; “Primera página” lo limpia. Test de keyset: una fila nueva al tope no duplica ni saltea.
16. **AC-CLI-03** Si `anonymized_at IS NOT NULL`, el email se muestra enmascarado y con badge “Anonimizado”; el DTO no contiene `phone`, `password_hash`, tokens ni hashes.
17. **AC-CLI-04** [Should] Se muestran `spentBob` y `spentUsd` como strings, sumando solo `paid|fulfilling|completed` por moneda; sin convertir monedas.
18. **AC-CLI-05** Un 401/403/DB error muestra el estado de error con `code`/correlación; una lista vacía muestra “Sin clientes con estos filtros”, sin filas inventadas.
19. **AC-CLI-06** `EXPLAIN` de la página 1 usa `ix_users_created_at_id`; no hay `Seq Scan` de `users` para el orden.

### Soporte

20. **AC-SOP-01** El sidebar muestra “Soporte” → `/admin/conversaciones`; `/admin/soporte` y `/admin/tickets` redirigen ahí; no queda ninguna vista que lea `adminMocks.supportTickets` ni una tabla `tickets`.
21. **AC-SOP-02** `/admin/conversaciones` lista solo `conversations` reales, 20 por página, orden `created_at DESC, id DESC`, con tema, estado, cliente, código de pedido, nota, reembolso y cierre. No muestra hashes, tokens ni IDs internos de ítem.
22. **AC-SOP-03** Filtros `status`, `topic` y `q` exacto server-side; se combinan; el total corresponde; “Siguiente/Anterior” preserva filtros; un `offset` inválido se normaliza a 0.
23. **AC-SOP-04** `q` acepta un `public_code` exacto o un email exacto (registrado o invitado); no promete búsqueda parcial (hint visible). Test con email y código reales.
24. **AC-SOP-05** Cerrar una solicitud abierta pide confirmación y llama al endpoint real; el estado pasa a `closed`, `closed_by_type=admin`, se audita una sola vez y la fila queda sin acciones. Repetir el cierre es idempotente (`200`, sin doble audit).
25. **AC-SOP-06** Una solicitud con usuario anonimizado muestra el email del cliente enmascarado, y el del actor que cerró (`closedByEmail`) también si ese actor está anonimizado; el DTO no contiene `access_token_hash` ni emails crudos cuando corresponde enmascarar.
26. **AC-SOP-07** La migración 0017 crea `ix_conversations_admin_keyset (created_at DESC, id DESC)`; `EXPLAIN` de la página 1 y del filtro `open+order_issue` usa el índice (no Seq Scan+Sort); `down` lo elimina. Test de `pg_indexes`.
27. **AC-SOP-08** Estado vacío/error: “Sin solicitudes con estos filtros” o alerta con `code`; sin tickets de ejemplo.
28. **AC-SOP-09** No hay “responder”, composer ni adjuntos; la UI no promete un canal de mensajes.

### Invitado

29. **AC-CHAT-01** `/pedido/[token]` muestra email y/o WhatsApp desde `delivery.support`; `NULL` oculta el canal; si ambos son `NULL`, muestra el aviso de canal no configurado. No aparece `TU_NUMERO` ni un email de ejemplo.
30. **AC-CHAT-02** Sin sesión, se muestra el panel de solicitudes; con sesión, no se muestra el formulario y aparece el link a `/cuenta/soporte-garantias`.
31. **AC-CHAT-03** La lista inicial se renderiza en el RSC con `listRequests({viewer:{kind:"guest",token}})` y solo incluye solicitudes de ese pedido; el token no se pasa como prop ni se renderiza en HTML.
32. **AC-CHAT-04** “Abrir solicitud” envía `{topic:"order_issue", note, orderToken}`; la UI exige 1..280 y el servidor rechaza `""`/`>280`/`<`/`>`/controles con `CHAT_NOTE_INVALID` (un body inválido da `VALIDATION_FAILED`); un `201` refresca y la solicitud aparece una sola vez.
33. **AC-CHAT-05** Si ya hay una solicitud `open` para el pedido, el servidor devuelve la existente (idempotente) y la UI no duplica; el mensaje es “Ya tenés una solicitud abierta”.
34. **AC-CHAT-06** Un token de otro pedido no lista ni crea para el pedido ajeno: `CHAT_ORDER_ACCESS_DENIED`/`CHAT_NOT_PARTICIPANT`, sin filtrar existencia. Test de IDOR.
35. **AC-CHAT-07** El rate limit de creación devuelve `CHAT_RATE_LIMITED` y la UI muestra el copy de reintento; no se muestra `detail`.
36. **AC-CHAT-08** No hay botones de cierre, reembolso, mensajes ni adjuntos en la vista del invitado.
37. **AC-CHAT-09** Estados de carga/vacío/error accesibles: `aria-live` para éxito/error, labels asociados, foco visible, targets ≥44px, sin iconos emoji.
38. **AC-CHAT-10** La página declara `dynamic = "force-dynamic"`; la respuesta de la API conserva `no-store`.

### A-4 / C-4

39. **AC-A4-01** `/soporte` muestra solo canales de `store_settings`; sin tarjeta “Chat en vivo” ni modal “próximamente”; `NULL` oculta; sin canales, estado vacío.
40. **AC-A4-02** No queda ninguna referencia viva a `WHATSAPP_PHONE_NUMBER`, `buildWhatsAppHref`, `SUPPORT_EMAIL`, `SUPPORT_HOURS` ni a los componentes muertos que las usaban; `rg` en verify = 0.
41. **AC-A4-03** La edición del contacto sigue siendo la de `/admin/configuracion` (AC-CFG-6); esta spec no la duplica ni la altera.
42. **AC-ERR-01** Los 3 sitios de los formularios de Cuenta usan `accountErrorCopy(code)` y nunca renderizan `problem.detail`; `CAPTCHA_FAILED` se detecta por `errorCode`, no comparando el mensaje.
43. **AC-ERR-02** Códigos desconocidos y `INTERNAL_ERROR` muestran el copy genérico; no se muestran códigos internos, stack ni SQL al usuario final.
44. **AC-ERR-03** Un test unitario recorre el mapa de §6.6 y falla si un código mapeado devuelve el mensaje genérico; el chequeo estático de §10.2 exige 0 `problem.detail` en los 3 sitios de Cuenta.

### Performance

45. **AC-PERF-01** `EXPLAIN` de clientes página 1 usa `ix_users_created_at_id`; el keyset no hace Seq Scan de `users`.
46. **AC-PERF-02** `EXPLAIN` de conversaciones página 1 y filtro `open+order_issue` usa `ix_conversations_admin_keyset`; no hay Sort de 20k.
47. **AC-PERF-03** `EXPLAIN` de productos página 1, offset 9k, filtro y búsqueda queda ≤10 ms en la BD de sesión (medido 3,8–7,2 ms); sin índice nuevo.
48. **AC-PERF-04** `EXPLAIN` de variantes por producto (1.043) usa `uq_variants_name_active`/`ix_variants_product` y queda ≤1 ms.
49. **AC-PERF-05** La evidencia de §9.3 se midió con los volúmenes de §9.2; el seed y los planes completos no se commitean. El DSN de sesión vive solo en `reports/mutation/local-pg.env`.
50. **AC-PERF-06** `ix_orders_admin_keyset` sigue fuera de esta migración y se reporta a `specs/admin` (G-4/G-5); la spec no lo da por resuelto y cita la medición de referencia (36,8 ms en `/admin/pedidos` primera página sobre 100k).

---

## 12. Fuera de alcance, deuda y riesgos

### 12.1 Fuera de alcance (con dueño)

| Ítem | Dueño | Motivo |
|---|---|---|
| Vincular/registrar proveedor (2 acciones) | `specs/admin-proveedores` | Superficie Vemper; `assertVariantPolicy` bloquea desde catálogo |
| FX, redondeo, precios derivados (4 acciones) | `specs/catalogo` (A-FX/A-8) | El dev excluyó A-6/A-8; el resolver y el dinero son del owner |
| Cola/listas/settings de antifraude (9 acciones) | `specs/antifraude` | Contrato y decisión de holds son del owner |
| Mutaciones de clientes (suspender/reactivar/revendedor) | `specs/admin` AC-CLI-3..7 | Ya especificadas; este ciclo las deja en solo lectura |
| `/admin/pedidos`, reembolsos, dashboard | `specs/admin` | Fuera del objetivo A-1/A-2 de esta spec |
| Cuenta: quitar mock de soporte/WhatsApp | `specs/cuenta` AC-P10 | Esa spec posee la superficie **viva** de Cuenta; esta solo borra componentes **muertos** sin ruta (`account-support`, `create-ticket-modal`) y no toca `/cuenta/soporte-garantias`. |
| Mensajes/respuestas, adjuntos | `specs/entrega-chat` v1.1 | No hay lector/escritor de mensajes para cliente |
| Cierre/reembolso del invitado | `specs/entrega-chat` v1.1 | Requiere token recuperable o contrato nuevo |
| `ix_orders_admin_keyset` | `specs/admin` G-5 | 100k pedidos; G-4 lo reporta |
| Rate limit distribuido (C-3) | operaciones/infra | En memoria; multi-instancia lo evade |
| Upload de portada / borrar imagen | Catálogo | No hay acción; solo `public_id` |

### 12.2 Deuda aceptada explícitamente

- Sin tests de interacción de componentes (D16); el cableado se cubre con build + manual. Costo: una regresión de click no la detecta CI.
- Búsqueda de soporte exacta; parcial/trigram queda para v1.1. Costo: el admin debe pegar el código/email completo.
- El peor caso de búsqueda sin match es ~16 ms a 20k; a 100k conversaciones escalaría. Costo: latencia de un filtro, no bloqueo.
- Rate limit en memoria (C-3). Costo: abuso multi-instancia.
- La lista de productos usa offset; a 100k productos habría que revisar. Base declarada: 10k.
- No hay respuesta dentro del sistema; la comunicación es por WhatsApp/email. Costo: el cliente no ve una “respuesta” en la app.

### 12.3 Bloqueos condicionales del go-live (no silenciosos)

```
🛑 El pedido tal cual deja deuda condicional:
- FX (tasa USD→BOB): falta la UI para publicar la tasa.
  Impacto: `quoteOrder` y `createOrder` cargan SIEMPRE la última tasa y fallan con `FX_RATE_MISSING` (503) si no existe,
  incluso con precios 100% manuales (`src/features/checkout/lib/quote-order.ts:66-68`). Sin tasa sembrada, no hay checkout.
  Para cerrarlo: sembrar una tasa vigente en el deploy (operaciones) o implementar A-FX en `specs/catalogo` antes del go-live.
- Redondeo (A-8): `price_rounding_step` tiene default; su UI no es bloqueante mientras el default sirva.
  Impacto: si se necesita un paso distinto al default, no hay forma de cambiarlo desde el Admin.
- Antifraude (cola de holds): falta la UI de aprobar/rechazar retenciones.
  Impacto: si `fraud_settings.enabled=true`, un hold `assessment_failed` no se puede liberar desde el Admin.
  Si el antifraude arranca deshabilitado, no bloquea.
- Clientes sin moderación: este ciclo deja `/admin/clientes` en solo lectura (D3).
  Impacto: no hay UI para suspender/reactivar ni autorizar revendedor; `specs/admin` AC-CLI-3..7 lo especificó pero su apply no lo implementó.
  Si el go-live necesita moderar usuarios, se abre una unidad sobre esas AC.
- `ix_orders_admin_keyset` (100k pedidos): /admin/pedidos sigue sin el índice que G-4 midió.
  Impacto: latencia (36,8 ms la primera página, sin filtros), no corrección.
¿Se cierran en sus specs antes del go-live, o quedan como deuda explícita?
```

---

## 13. Coordinación con specs vecinas

| Spec | Relación | Acción |
|---|---|---|
| `specs/admin` | AC-CFG-6 (contacto) ya implementado; AC-CLI-1..8 (clientes) especificado; AC-ORD-1 (keyset) | Se **consume** CFG-6; no se re-especifica. Clientes quedan solo lectura. Se reporta el índice de orders. |
| `specs/entrega-chat` | `conversations`, `createRequest`, `listRequests`, `closeRequest`; pendiente de vista invitado | Esta spec **cierra** la vista invitado con el contrato existente (crear+listar). No toca mensajes ni reembolsos. |
| `specs/cuenta` | AC-P8 (lista real), AC-P10 (quitar mock de soporte), AC-A9 (auth) | No se toca `/cuenta`; se enlaza a `/cuenta/soporte-garantias`. La limpieza de `data/support.ts` es compatible con AC-P10. |
| `specs/catalogo` | Contrato de escritura de productos/variantes/categorías; A-FX/A-8 | Se consume el contrato; no se cambia el resolver ni precios. El borrado de categoría conserva el soft-delete vigente (D6). |
| `specs/admin-proveedores` | Proveedores/Vemper | Excluido; se enlaza desde la variante de proveedor. |

---

## 14. NO VERIFICADO / decisiones por falta de dato

- **Volumen real de `users` y `conversations`**: el dev declaró 100k pedidos y 1k variantes; para estas tablas se usó 20k sintéticos. Si el volumen real es mucho mayor, revisar las búsquedas exactas y el offset de conversaciones.
- **Mutaciones de clientes**: se decide solo lectura porque `specs/admin` ya las posee y su apply no las implementó. Si el dev las quiere en este ciclo, se debe abrir una unidad con auth/roles y tests nivel 3.
- **Precio en la lista de productos**: se omite porque `list_price` es legado y el resolver es de Catálogo. Si el dev quiere “desde”, se debe consumir el resolver con FX y definir moneda; no se inventa.
- **Búsqueda parcial de soporte**: se decide exacta para no agregar `pg_trgm` en v1. Si el dev la necesita, migración aditiva + GIN en otra spec.
- **`CLOUDINARY_CLOUD_NAME` en producción**: si no está, la portada se guarda pero no se previsualiza; no se inventa URL.
- **Respuesta al cliente**: el contrato no tiene mensajes; la UI no promete respuesta en la app. Si el dev quiere “chat” con respuestas, es backend nuevo (v1.1).
- **Datos de la BD de sesión**: el benchmark es sintético; los tiempos no son un SLA de producción.

---

## 15. Aprobación

- [ ] El DEV revisó el alcance, las decisiones D1–D16, los 12/27 y la deuda condicional de §12.3.
- [ ] El DEV confirma que clientes es solo lectura en este ciclo (D3) o pide abrir mutaciones.
- [ ] El DEV confirma que el invitado no tendrá cierre/reembolso en v1 (D7).

> Esta spec **no** está sellada. No se ejecuta `sdd-gate approve`, no se escribe “Aprobado por dev”, no se aceptan ADRs y no se archiva. Eso lo hace el DEV.
