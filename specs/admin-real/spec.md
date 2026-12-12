# Spec — Admin real (productos, clientes con moderación, soporte, FX) + chat invitado + A-4 + C-4

> **SUPERADA POR EL SPLIT 2026-12-12 (decisión del dev §15.4).** Esta spec se partió en
> `specs/admin-core` (Parte A: Admin core + FX + clientes) y `specs/admin-soporte`
> (Parte B: soporte + chat de invitado + errores de Cuenta). El **apply** se rige por esas dos;
> este archivo queda como fuente histórica (no se usa para implementar). La contradicción de
> pricing revendedor se resolvió en `admin-core` §3.1 (Modelo B: slot reseller +
> `reseller_discount_pct` aplicado en checkout, con snapshot).

> Feature: `admin-real` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-12
> Base: `main` al 2026-12-12. Evidencia del repo en `specs/admin-real/explore.md`.
> **Estado: PENDIENTE DE APROBACIÓN DEL DEV. Esta fase NO pasa a apply.**
> Esta sesión solo escribe artefactos en `specs/admin-real/`. No toca `src/**`, `db/migrations/**`, `db/schema.sql` ni `sdd-gate`.
> **Ajuste 2026-12-12 (sesión de spec en `spec/admin-real`):** (a) FX entra al alcance con UI de publicación y antigüedad + política de tasa vencida; (b) Clientes incluye moderación (suspender/reactivar y autorizar/revocar revendedor, `specs/admin` AC-CLI-3..7); (c) la migración no fija número; (d) se conserva D7 (invitado sin cierre ni reembolso en v1); (e) el alcance supera el umbral de ~60 AC → §15 propone partirlo en dos specs. **Sigue sin sellar.**
> Fuentes leídas: `docs/auditoria/INFORME-2.md` (§A-1, A-2, A-3, A-4, C-4, G-4), `specs/admin`, `specs/entrega-chat`, `specs/cuenta`, `specs/catalogo`, `specs/admin-proveedores`, `specs/e1-secretos-reposo` (reserva de migraciones), y el repo (código citado abajo).
> BD de benchmark histórico: `playnex_admin_real_test`; BD de esta sesión de ajuste: `playnex_adminreal_test` en `playnex-pg-test` (`127.0.0.1:5433`), DSN en `reports/mutation/local-pg.env`. **Datos sintéticos; no es producción.**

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

### 1.7 FX — sin tasa publicada no hay checkout, aunque los precios sean manuales

- **El gate es incondicional.** `quoteOrder` carga la última tasa **antes** de resolver cualquier línea y falla con `FX_RATE_MISSING` (503) si `exchange_rates` está vacía (`quote-order.ts:66-68`). `createOrder` hace lo mismo pre-TX con `freezeFxRateToBob` (`create-order.ts:222`; `fx-freeze.ts:8-10`). El resolver solo necesita FX cuando la moneda del costo difiere del slot (`price-resolver.ts:118-129`), pero el checkout no distingue “precio manual” de “derivado”.
- **La falla está probada con precios manuales.** Los tests siembran variantes `price_client_bob_mode='manual'` y, sin fila en `exchange_rates`, esperan `FX_RATE_MISSING` y cero escrituras (`tests/storefront/quote-order.test.ts:118-150`; `tests/checkout/create-order.test.ts:142-185`). No es una hipótesis: es el comportamiento actual.
- **El backend A-FX ya existe y está probado; solo falta la superficie.** `publishFxRateAction`/`listFxRatesAction` (`fx-actions.ts:6-12`) usan `fxPublishSchema` (`rate` string `^\d{1,8}(\.\d{1,6})?$`, `note` 1..200; `catalog-schemas.ts:25,199-202`), `catalog.fx.publish` con `before/after` de tasa e invalidación `fx` (`catalog-admin-commands.ts:100-105`), INSERT append-only con trigger (`0001_baseline.sql:124-136`) y tests nivel 3 (`tests/catalogo/admin-catalog.test.ts:690-756`). El historial devuelve 20 filas (`FX_HISTORY_LIMIT`, `catalog-admin-ops.ts:32,445-455`).
- **No hay UI.** El único rastro en pantalla es el banner “Tipo de cambio no cargado” de `/admin/configuracion` (`admin-config-view.tsx:126-130`), que manda a “Catálogo y precios” —una pantalla que no existe— y `ConfigOverview` ya trae `fx {rate, createdAt}` y `fxMissing` (`settings.ts:12-18,60-76`). `admin-config-ownership.tsx:11` ya declara a Catálogo como dueño del FX.
- **El deploy ya exige una tasa.** `0004_checkout.sql:1-38` falla la migración si no hay tasa USD→BOB. El bloqueo real no es “no hay dónde guardarla”, sino que después del deploy no hay forma de **actualizarla** desde el Admin.

### 1.8 Clientes — la moderación está especificada, pero no existe en código

- `specs/admin` AC-CLI-3..7 (sellada 2026-12-10) fija `UPDATE users` con guardas, `revokeAllSessions`, auditoría sin PII y códigos `USER_NOT_FOUND` / `USER_ACTION_NOT_ALLOWED` / `RESELLER_STATE_INVALID`. El apply de esa spec **no** implementó esas acciones: no hay comando, action ni query de `users` en `features/admin`.
- El esquema ya lo soporta: `users.role`/`status`/`reseller_authorized_by`/`reseller_authorized_at`, `ck_reseller_authorized`, `ck_reseller_not_self` (`db/schema.sql:1182-1203`). `evaluateSessionRow` ya rechaza `status !== 'active'` y un reseller sin autorización (`session-policy.ts:17-30`). `revokeAllSessions` existe y se usa en Cuenta (`revoke-all-sessions.ts:7-18`).
- **Por qué no alcanza con solo lectura:** el precio de revendedor sale de los slots `price_reseller_*` del resolver (`price-resolver.ts:44-67`), y `reseller_discount_pct` **no participa** del cálculo (los `order_items` lo insertan en `0`: `create-order.ts:353`; `admin-config-ownership.tsx:11` lo lista como perilla de Catálogo). Sin una forma de convertir un cliente en `reseller`, esos slots son inalcanzables y la perilla queda muerta. La operación es de tres columnas, no una feature nueva.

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
8. Cerrar el bloqueo de FX: UI para publicar la tasa USD→BOB, ver su antigüedad e historial, sin editar/borrar; política de tasa vencida declarada.
9. Dar moderación real a `/admin/clientes`: suspender/reactivar (revoca sesiones) y autorizar/revocar revendedor (revoca sesiones e invalida precios), con las guardas y códigos de `specs/admin` AC-CLI-3..7.

### No objetivos

- Proveedores/Vemper (`specs/admin-proveedores`): fuera.
- Redondeo, márgenes y precios derivados (Catálogo A-8): fuera; se reporta impacto. **FX entra solo como UI de publicación/antigüedad**; no se cambia el resolver, la conversión ni la congelación de `orders.fx_rate_to_bob`.
- Antifraude (cola, listas, settings): fuera; se reporta impacto.
- Pedidos, reembolsos, dashboard, inventario: fuera.
- Auth/sesión: no se reimplementa. `getSession`/`requireAdmin` se consumen; las mutaciones de rol/estado de clientes **sí** son de esta spec porque usan `revokeAllSessions` y no existe otra pantalla dueña.
- Mensajes libres, adjuntos, notificaciones, emails: fuera.
- Eliminar clientes, “marcar pagado”, editar pedidos: prohibido por `specs/admin`; no se reintroduce.

---

## 3. Decisiones (D)

| ID | Decisión | Por qué |
|---|---|---|
| **D1** | Soporte real = `conversations` + `refunds`. **No** se crea tabla `tickets` ni se resucita el mock. | No existe `tickets`; el contrato de Entrega-Chat ya cubre el caso. |
| **D2** | `/admin/soporte` y `/admin/tickets` redirigen a `/admin/conversaciones`; el sidebar dice “Soporte” y apunta a la bandeja real. Se elimina `AdminSoporteView` y su data mock. | Una sola fuente de verdad; evitar dos pantallas de soporte. |
| **D3** | `/admin/clientes` es listado real **con moderación** en este ciclo: suspender/reactivar y autorizar/revocar revendedor. Se implementan las reglas de `specs/admin` AC-CLI-3..7 (ya especificadas; su apply no las hizo) **sin re-especificarlas**: mismas guardas, mismos códigos, misma auditoría. | Sin una forma de convertir un cliente en `reseller`, los slots `price_reseller_*` son inalcanzables y `reseller_discount_pct` queda muerta. `users.status` ya se evalúa en `getSession` (`session-policy.ts:27`), así que suspender tiene efecto real en cuanto existe la acción. |
| **D4** | La lista de productos **no muestra precio**. Las variantes muestran su configuración de slots (`manual`/`derived`), no un importe calculado. | `list_price` es legado; el precio real sale del resolver/FX (Catálogo). Mostrar un número inventado viola Anti-invención. |
| **D5** | El CRUD de producto no expone proveedor, comisión, SKU ni stock; no hay borrado masivo. La variante de proveedor es solo lectura y enlaza a Proveedores. | `assertVariantPolicy` lo prohíbe; el stock es de Inventario; el borrado masivo no existe. |
| **D6** | `deleteCategory` mantiene el contrato actual: permite soft-delete **aunque haya productos**; no se agrega guarda `CATALOG_CONFLICT`. La UI muestra `productCount` y advierte que esos productos quedarán sin categoría. | El test vigente `A2: producto con categoría válida...` (`tests/catalogo/admin-catalog.test.ts:350`) fija ese comportamiento; cambiarlo no fue pedido y obligaría a tocar un assert existente. Los productos conservan `category_id` y `listProducts` los muestra como “Sin categoría” al hacer el join con `deleted_at IS NULL`. |
| **D7** | La vista del invitado es **crear + listar** solicitudes `order_issue`. **No** incluye cierre ni reembolso. | Cerrar/reembolsar requieren el token de conversación, que solo se entrega al crear y no se recupera; mensajes no existen. Queda v1.1 con contrato nuevo. |
| **D8** | Si hay sesión en `/pedido/[token]`, no se muestra el formulario de invitado: se enlaza a `/cuenta/soporte-garantias`. | Evita crear una solicitud con viewer `user` sin `orderId` (fallaría) y respeta la superficie de Cuenta. |
| **D9** | El token del pedido se lee en el cliente con `useParams()` al enviar; **no** se pasa como prop, no se renderiza, no se guarda en `sessionStorage`/`localStorage`. | El token ya está en la URL; no ampliar su exposición ni persistirlo. |
| **D10** | Productos y soporte paginan por **offset**; clientes por **keyset** `(created_at DESC, id)` — el mismo orden que fija `specs/admin` AC-CLI-1 y el índice `ix_users_created_at_id`. | Medido: productos 5–8 ms a 10k; conversaciones 0,06 ms y offset 10k 1,75 ms; clientes keyset 0,06 ms. No se agrega complejidad no demostrada. |
| **D11** | A-4 usa `store_settings` como única fuente; `NULL` = canal oculto. Se elimina el canal mock “Chat en vivo”. | Ya implementado en `/soporte`; el placeholder es el único dato falso. |
| **D12** | C-4 usa un mapeo local `code → copy` en `features/cuenta/lib/account-error-copy.ts`; código conocido del mapa → copy específico, resto (incluido `INTERNAL_ERROR`) → genérico. Nunca `detail` ni `defaultTitleForCode` (ese es copy de admin). | `detail` es de negocio, no para el usuario (`error-contract`); el copy de Cuenta es de producto, no técnico. |
| **D13** | Se agregan **solo** `USER_NOT_FOUND` (404), `USER_ACTION_NOT_ALLOWED` (403) y `RESELLER_STATE_INVALID` (409), ya nombrados por `specs/admin` AC-CLI-3..7. El resto se reutiliza: `PRODUCT_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `VARIANT_NOT_FOUND`, `CATALOG_CONFLICT`, `VARIANT_POLICY_VIOLATION`, `CHAT_*`, `CURRENT_PASSWORD_INVALID`, `PASSWORD_POLICY_VIOLATION`, `TOKEN_INVALID`, `CAPTCHA_FAILED`, `RATE_LIMITED`, `UNAUTHENTICATED`, `INTERNAL_ERROR`, `VALIDATION_FAILED`. | La moderación necesita distinguir 404 / 403 / 409; reutilizar `RESOURCE_NOT_FOUND`/`ACCESS_NOT_ALLOWED` perdería el contrato ya fijado por `specs/admin`. No se agrega `FX_RATE_STALE` en v1 (D18). |
| **D14** | Migración aditiva: solo `ix_conversations_admin_keyset (created_at DESC, id DESC)`, con `down` que la elimina. **No se fija número:** se usa el **siguiente libre** en `db/migrations/` al momento del apply. Reserva conocida: E-1 (`specs/e1-secretos-reposo`) ocupa `0017` y `0018` en su rama. | La numeración es un recurso compartido; fijar `0017` colisiona con E-1. El contenido es lo que importa, no el número. |
| **D15** | Se extrae `maskEmail` a `src/lib/pii/mask-email.ts` y lo consumen admin y chat. | La bandeja de soporte expone email; si el usuario está anonimizado debe enmascararse sin invertir dependencias feature→feature. |
| **D16** | La verificación de UI es por build + datos/acciones nivel 3 + chequeos estáticos + recorrido manual en navegador; no se introduce RTL/Playwright en este ciclo. | El repo no tiene infraestructura de tests de componentes; inventarla sería más riesgo que valor. La deuda se declara. |
| **D17** | La UI de FX vive en `/admin/configuracion` como tarjeta “Tipo de cambio USD→BOB”: tasa vigente, antigüedad, formulario de publicación e historial. Consume `publishFxRateAction`/`listFxRatesAction` y `ConfigOverview.fx`; **no** re-especifica el contrato A-FX de Catálogo. | `ConfigOverview` ya trae `fx {rate, createdAt}` (`settings.ts:12-18,60-76`), la página ya muestra el banner de tasa faltante (`admin-config-view.tsx:126-130`) y `admin-config-ownership.tsx:11` ya declara a Catálogo como dueño. Evita una ruta nueva y un mock más. |
| **D18** | Política de tasa vencida **v1 (recomendada): blanda**. La UI marca `Vigente ≤24h`, `Revisar 24–72h`, `Vencida >72h`; el checkout sigue usando la última tasa publicada y **no** se agrega un fail nuevo. La política dura (bloquear `quoteOrder`/`createOrder` con `FX_RATE_STALE` y un `fx_max_age_hours` configurable) queda como decisión del dev en §15, no en v1. | `exchange_rates` es append-only y no tiene `expires_at`; `orders.fx_rate_to_bob` se congela por pedido (`create-order.ts:222-290`). Un fail nuevo sin perilla ni copy propio convertiría una decisión de negocio en un apagón de checkout; la UI ya permite publicar y el banner hace visible el riesgo. |
| **D19** | Las mutaciones de clientes corren por `runAdminMutation` (sesión→admin→rate limit→Zod→TX+audit), con `SELECT ... FOR UPDATE` y guardas server-side; reutilizan `revokeAllSessions` (`revoke-all-sessions.ts:7-18`). El rol revendedor se marca en `users` (`role`, `reseller_authorized_by/at`); **no** se toca el pricing: los slots `price_reseller_*` del resolver son la fuente. | Mismo patrón que catálogo; auditoría y rate limit ya existen. `reseller_discount_pct` no se usa en el resolver y los `order_items` lo insertan en `0` (`create-order.ts:353`). No se inventa un mecanismo de descuento nuevo. |

---

## 4. Alcance MoSCoW

### Must (go-live del Admin real)

- **Productos**: listado real paginado, búsqueda y filtros server-side; alta/edición/soft-delete; portada por `public_id`; variantes (listar/crear/editar/deshabilitar); categorías (listar/crear/editar/eliminar, con aviso de productos).
- **Clientes**: listado real, keyset, filtros `q`/`role`/`status`, enmascarado de anonimizados; **moderación**: suspender/reactivar (revoca sesiones) y autorizar/revocar revendedor (revoca sesiones e invalida precios).
- **FX**: tarjeta en `/admin/configuracion` con tasa vigente, antigüedad (`≤24h` / `24–72h` / `>72h`), publicación append-only e historial (20 filas); sin editar/borrar.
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
- Política de FX dura (bloquear checkout con tasa vencida): ver §15, no v1.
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
| 15 | `publishFxRateAction` | `admin/actions/fx-actions.ts:6` | (i) en scope | Tarjeta FX en `/admin/configuracion`; contrato A-FX consumido |
| 16 | `listFxRatesAction` | `fx-actions.ts:10` | (i) | Historial de la misma tarjeta |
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

**Conteo:** 14 en scope · 2 proveedores · 11 catálogo/FX/antifraude.

> Acciones **nuevas** (no estaban en las 27 huérfanas y nacen consumidas por la pantalla): `listCustomersAction`, `setCustomerStatusAction`, `setCustomerResellerAction` (§6.2/§7.2). No alteran el conteo de huérfanas.
>
> A-FX entra **solo como UI** (D17): se consumen las dos acciones y el contrato de Catálogo; no se re-especifica el resolver, la conversión ni la congelación.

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

### 6.2 `/admin/clientes` (RSC + isla de lectura y moderación)

- Página `force-dynamic`; `searchParams`: `q`, `role`, `status`, `cursor`.
- Llama una nueva capa `listCustomers(adminDeps, input)` (patrón `listOrders`): Zod estricto, `runAdminRead`, keyset `(created_at DESC, id)`, `limit 25`, cursor `${createdAt}|${id}`.
- Columnas: Nombre, Email, Rol, Estado, Registro, Último ingreso, Gastado BOB, Gastado USD (Should), Acciones.
- Email: completo para usuarios normales; si `anonymized_at IS NOT NULL`, `maskEmail` y badge “Anonimizado”. Nombre: `full_name` o “Sin nombre”.
- Filtros server-side; “Siguiente” con `nextCursor`; “Primera página” limpia cursor; no hay “Anterior” (keyset).
- **Acciones por fila** (visibles solo si la fila no es admin, no es el propio actor, no está anonimizada ni eliminada; el servidor vuelve a validar):
  - `Suspender` (si `status=active`) / `Reactivar` (si `status=suspended`): confirmación que explica que suspender **cierra todas las sesiones** del usuario. Llama `setCustomerStatusAction({userId,status})`.
  - `Hacer revendedor` (si `role=customer` y `status=active`) / `Quitar revendedor` (si `role=reseller`): confirmación que explica que se cierran sesiones y se recalculan precios con el otro audiencia. Llama `setCustomerResellerAction({userId,reseller})`.
  - Al `ok:true`: toast + `router.refresh()`; la fila se re-renderiza desde la DB (sin estado local optimista). Error: `code` + `correlationId` (admin), nunca `detail`.
- El RSC pasa `actorUserId` (el admin de la sesión) a la isla solo para ocultar acciones no permitidas; **la autorización real es del servidor**.
- Sin borrar usuarios, sin checkbox masivo, sin editar email/rol a mano. El rol `admin` no se asigna desde esta pantalla.
- `grep` de `users` en `features/admin` deja de ser vacío (nueva query + 2 comandos), pero **no** se expone `phone`, `password_hash` ni tokens.
- **Nota de pricing:** el rol `reseller` no aplica un porcentaje; habilita los slots `price_reseller_*` del resolver. `reseller_discount_pct` no se usa en el cálculo (ver §1.8); la UI no promete “descuento del X%”.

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

### 6.7 FX — `/admin/configuracion`, tarjeta “Tipo de cambio USD→BOB”

**Lectura**
- El RSC de `/admin/configuracion` ya recibe `ConfigOverview.fx {rate, createdAt}|null` y `fxMissing`; agrega `listFxRatesAction()` (historial, 20 filas) y pasa ambos a la isla.
- Componente nuevo `AdminFxCard` (`"use client"`) dentro de la página existente. **No hay ruta nueva.**
- Muestra la tasa vigente (string `numeric(14,6)`), su `createdAt` exacto, la antigüedad calculada en **servidor** (`now - createdAt`; nunca el reloj del cliente), el badge de estado y la `note`.
- Sin tasa: “Sin tasa publicada”; se mantiene el banner existente y el formulario queda habilitado.
- Historial: tabla `rate`, `note`, `created_at`, orden DESC, máximo 20 (`FX_HISTORY_LIMIT`); solo lectura. No se muestra `created_by` (UUID) ni se ofrece editar/borrar.

**Publicación**
- Formulario: `rate` (texto decimal con el mismo regex de `fxPublishSchema`; el input **no** convierte a float), `note` opcional (1..200). Submit `publishFxRateAction({rate,note})`.
- Éxito: se antepone la fila nueva, toast, se actualizan “vigente” y antigüedad, y `router.refresh()` para que dashboard/config la reflejen.
- Error: `code` + `correlationId` (admin), `fields.rate` si aplica; nunca `detail`.
- Append-only: no hay “editar” ni “borrar”; cambiar la tasa es publicar una fila nueva.

**Antigüedad y política (D18)**
- Helper puro `fxFreshness(createdAt, now)` en `src/features/admin/lib/fx-freshness.ts`: `{state:"fresh"|"review"|"stale", ageHours}` con cortes en **24 h** y **72 h**; testeado en los bordes exactos.
- `fresh`: “Vigente (hace X h)”; `review`: “Revisar (hace X h)”; `stale`: “Vencida (hace X h)”. El color no es el único indicador: texto + `aria-label`.
- **v1 no bloquea checkout:** `quoteOrder`/`createOrder` siguen usando la última tasa. La política dura (fail `FX_RATE_STALE` + `fx_max_age_hours` configurable) queda en §15; si el dev la elige, este helper y la guarda son el único lugar a cambiar.
- La antigüedad se calcula con el reloj del servidor; no se recalcula en el browser.

**Por qué acá y no en `/admin/productos` (D17):** `ConfigOverview` ya carga la tasa, la página ya muestra el banner de “no cargado” y la ownership card ya declara a Catálogo como dueño. Crear `/admin/catalogo` solo para una tarjeta sería superficie nueva sin dueño.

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

Salida `{items, nextCursor, total}`. SQL: `WHERE deleted_at IS NULL` + filtros; keyset `(created_at < $c) OR (created_at = $c AND id > $id)` (orden `created_at DESC, id ASC`); `LIMIT limit+1`; `spent*` con subquery `sum(total)` por `currency` y estados `paid|fulfilling|completed`. No `phone`, no `password_hash`, no tokens. El page pasa `actorUserId` a la isla para ocultar acciones; el DTO no cambia.

**Moderación** — 2 comandos nuevos, mismo patrón que catálogo:

```ts
type CustomerStatusInput = { userId: string; status: "active" | "suspended" };
type CustomerResellerInput = { userId: string; reseller: boolean };
// setCustomerStatusAction / setCustomerResellerAction
// => { ok:true, data:{ userId, role, status, resellerAuthorizedAt } }
```

- **Servidor:** `runAdminMutation` (sesión → admin → rate limit → Zod `userId` UUID → TX mutación + `audit_log`). Dentro de la TX: `SELECT id, role, status, deleted_at, anonymized_at FROM users WHERE id=$1 FOR UPDATE`; sin fila → `USER_NOT_FOUND` (404); `id=actor` o `role='admin'` o `deleted_at/anonymized_at` no nulos → `USER_ACTION_NOT_ALLOWED` (403).
- **Estado:** suspender solo desde `active`; reactivar solo desde `suspended`; estado no esperado → `USER_ACTION_NOT_ALLOWED`. Suspender ejecuta `revokeAllSessions(userId,{client})` en la misma TX; reactivar no restaura sesiones.
- **Revendedor:** autorizar solo desde `role='customer' AND status='active'`; `UPDATE role='reseller', reseller_authorized_by=actor, reseller_authorized_at=now()`. Revocar solo desde `role='reseller'`; `UPDATE role='customer', reseller_authorized_by=NULL, reseller_authorized_at=NULL` + `revokeAllSessions`. Estado no esperado → `RESELLER_STATE_INVALID` (409). Las constraints `ck_reseller_authorized`/`ck_reseller_not_self` son la última red.
- **Auditoría:** `admin.user.suspend|reactivate|reseller_authorize|reseller_revoke`, `entityType="user"`, `before/after` **solo** `{role,status,reseller_authorized_at}`; nunca email, nombre ni teléfono. Autorizar/revocar invalidan `catalog:price` (cambia la audiencia de precio).
- **No** se borra el usuario, no se cambia el email y no se asigna `admin`.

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
| `USER_NOT_FOUND` | Admin clientes | “El usuario ya no existe.” |
| `USER_ACTION_NOT_ALLOWED` | Admin clientes | “No podés moderar a este usuario (admin, vos mismo, anonimizado o eliminado).” |
| `RESELLER_STATE_INVALID` | Admin clientes | “El usuario no está en el estado requerido para esa acción.” |
| `CURRENT_PASSWORD_INVALID` etc. | Cuenta | §6.6 |
| `INTERNAL_ERROR` | Todas | genérico + `correlationId` solo en admin; en cliente, genérico |

### 7.6 FX

Contrato **existente** que la UI consume sin re-especificar (A-FX de Catálogo):

```ts
type FxPublishInput = { rate: string; note?: string }; // fxPublishSchema estricto
type FxRateRow = { id: string; rate: string; note: string | null; created_at: string };
```

- `publishFxRateAction(input)` → `{ok:true,data:FxRateRow}`; INSERT append-only, audit `catalog.fx.publish`, invalida `fx`+`price`, rate limit 30/min (`runAdminMutation`).
- `listFxRatesAction()` → `FxRateRow[]` (20, `created_at DESC, id DESC`).
- `ConfigOverview.fx` sigue siendo `{rate,createdAt}|null`; no se agrega `created_by` al DTO.
- La UI no envía `base_currency`/`quote_currency` (fijos USD→BOB) ni `created_by`; el rate viaja como string, nunca como float.
- Si el dev elige la política dura (§15), el contrato agrega `FX_RATE_STALE` y `store_settings.fx_max_age_hours`; **no** se implementa en v1.

---

## 8. Seguridad

- **Autorización**: las páginas admin heredan el guard del layout; además, cada acción pasa por `runAdminMutation`/`runAdminRead` (401/403). La nueva lectura de clientes usa `runAdminRead`; las 2 mutaciones de moderación y la publicación de FX pasan por `runAdminMutation`; el cierre de soporte valida admin en el route (viewer `admin`). No hay chequeo solo-cliente.
- **Moderación de clientes (IDOR/BOLA + TOCTOU)**: el `userId` llega del cliente, pero el servidor hace `SELECT ... FOR UPDATE` y aplica las guardas por fila (`id<>actor`, `role<>'admin'`, `deleted_at/anonymized_at IS NULL`, estado esperado). Dos acciones concurrentes sobre el mismo usuario serializan por el lock; la segunda ve el estado nuevo y devuelve 409/403, no duplica audit. Suspender/revocar revoca sesiones en la misma TX (`revokeAllSessions`), así que no queda una sesión válida por una carrera.
- **FX**: publicar es admin-only, rate limit 30/min, Zod estricto y solo INSERT; no hay endpoint de UPDATE/DELETE y el trigger de la tabla los rechaza. El `rate` no se acepta como float ni se recalcula en el cliente.
- **IDOR/BOLA (invitado)**: el invitado lista/crea solo con el token del pedido; la UI no manda IDs internos. En `POST /api/chat/conversations` el `orderId` del body se **ignora** cuando el viewer es invitado (el pedido sale del token); `orderItemId` solo se acepta en `manual_request` y `createRequest` valida que pertenezca al pedido del token. Para `order_issue` no se usa ningún ID del body.
- **PII**: allowlist estricta. Clientes sin `phone`; emails enmascarados si `anonymized_at`; soporte sin hashes/tokens; productos sin costos; FX sin `created_by` en el DTO. El `audit_log` de moderación guarda **solo** `{role,status,reseller_authorized_at}` (sin email/nombre). No se loguean tokens ni emails completos.
- **Valores del servidor**: precio, estado y rol nunca vienen del cliente; el catálogo ya lo garantiza. La UI no calcula precios. La tasa FX se publica como string validado por Zod, no se deriva de un cálculo del browser.
- **XSS**: `note` se renderiza como texto; no `dangerouslySetInnerHTML`. Los nombres/slugs se escapan por React.
- **CSRF**: las mutaciones nuevas son **Server Actions same-origin** (mismo mecanismo que catálogo/config); no se agregan Route Handlers POST. El cierre de soporte reutiliza el endpoint actual con el route de Next y cookie `SameSite`.
- **Rate limit**: creación de solicitud 10/min y cierre 30/min (existentes); **toda** mutación admin (catálogo, FX, moderación) comparte 30/min por actor (`runAdminMutation`). Es en memoria (C-3): multi-instancia lo evade; **deuda declarada**, no se arregla acá.
- **Auditoría**: catálogo audita `catalog.*`; FX `catalog.fx.publish`; moderación `admin.user.*`; cierre `chat.conversation_closed`. Mutación y audit van en la misma TX. No se audita lectura.
- **Categoría**: sin guarda nueva; el soft-delete con productos es el contrato actual (D6). La UI advierte y el listado muestra “Sin categoría” para los productos cuyo `category_id` apunta a una categoría borrada.
- **Caché**: `force-dynamic` en las páginas con sesión/token; APIs con `no-store` ya existentes.
- **Secretos**: ninguno nuevo. `CLOUDINARY_CLOUD_NAME` es público; no se usa `API_SECRET` en la UI.

---

## 9. Datos, migración y EXPLAIN

### 9.1 Migración

`db/migrations/<siguiente_libre>_entrega_chat_inbox_index.sql` (aditiva). **No se fija número:** al momento del apply se usa el siguiente libre. Reserva conocida: E-1 (`specs/e1-secretos-reposo`) ocupa `0017` y `0018` en su rama (`0017_webhook_events_redaccion.sql`, `0018_webhook_events_contract.sql`); si ya están en `main`, esta será `0019`.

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
| `setCustomerStatus` / `setCustomerReseller` | 3 (nuevo) + mutation (Stryker admin si cubre los comandos) | Guardas (self/admin/anonimizado/eliminado/estado), `revokeAllSessions` en la misma TX, constraints `ck_reseller_*`, audit allowlist, authz/rate limit, concurrencia (segunda acción 403/409, sin doble audit) |
| `listAdminRequestsPage` + filtros + close | 3 (nuevo/extendido) | `status/topic/q` exacto, total, orden con `id`, cierre idempotente, audit, no PII |
| `fxFreshness` | 2 (unit puro) | Cortes exactos 24 h/72 h, `now` inyectado, fecha inválida => `stale`, sin reloj del browser |
| `publishFxRateAction` + tarjeta FX | 3 (existente A-FX + wiring) | Publicar inserta/audita/invalida; la tarjeta muestra antigüedad e historial y no ofrece editar/borrar |
| Regresión FX con precios manuales | 3 (existente, se conserva) | Sin tasa + variante `manual` => `FX_RATE_MISSING` (503); publicada la tasa => quote/create OK |
| Invitado crear/listar | 3 (existente + UI data path) | Token válido, token ajeno, token inválido, duplicado open, rate limit |
| `accountErrorCopy` | 2 (unit puro) | Cada código del mapa; desconocido => genérico; nunca `detail` |
| `buildSupportChannels` | 2 (unit puro) | WhatsApp/email presentes, `NULL` oculta, dígitos normalizados |
| Páginas RSC / islas | build + manual | `npm run build`, typecheck, lint, recorrido con sesión admin |
| Migración (siguiente libre) | 3 | `pg_indexes` contiene el índice; `down` lo elimina |

### 10.2 Chequeos estáticos (grep) en verify

- `rg "problem\.detail" src/features/cuenta/components/password*` => 0.
- `rg "TU_NUMERO|buildWhatsAppHref|WHATSAPP_PHONE_NUMBER|SUPPORT_EMAIL|SUPPORT_HOURS" src data` => 0 (tras borrar muertos).
- `rg "adminMocks" src/features/admin/components/admin-{products,customers,soporte}-view.tsx` => 0 / archivos eliminados.
- `rg "Chat en vivo|próximamente" src/app/(shop)/soporte src/features/support` => 0.
- `rg "dangerouslySetInnerHTML" src/features/chat/components src/features/entrega/components` => 0.
- `rg "providerVariantId|commission" src/features/admin/components/admin-products-view.tsx` => 0.
- `rg "reseller_discount_pct|descuento del" src/features/admin/components/admin-customers-view.tsx` => 0 (la UI no promete un porcentaje).
- `rg "created_by|password_hash|phone" src/features/admin/components/admin-customers-view.tsx src/features/admin/components/admin-fx-card.tsx` => 0.
- `rg "FX_RATE_STALE|fx_max_age_hours" src` => 0 en v1 (solo si el dev elige la política dura).

### 10.3 Manual (navegador, datos de la BD de sesión)

1. Admin: crear producto, recargar, verlo; editar; crear variante manual y derivada; deshabilitar; crear categoría; intentar borrar categoría con producto; borrar producto.
2. Clientes: buscar por email/nombre; filtrar rol/estado; ver email enmascarado de un anonimizado; “Siguiente”. Suspender a un cliente de prueba y comprobar que su sesión previa deja de servir; reactivar. Hacer revendedor y verificar que el catálogo le cotiza con los slots `reseller`; quitar revendedor y verificar que vuelve a cliente y su sesión se revoca.
3. Soporte: sidebar; filtros; abrir/cerrar solicitud; ver cerrada sin acción.
4. Invitado: `/pedido/<token>` en incógnito; ver contacto real; abrir solicitud; recargar y verla; token inválido => 404 genérica; sesión iniciada => link a Cuenta.
5. `/soporte`: WhatsApp/email reales; sin “Chat en vivo”; con settings null, estado vacío.
6. FX: publicar una tasa; ver “Vigente”, el `created_at` y el historial; publicar otra y ver el cambio; intentar `0`/texto y ver el error por campo; no debe existir “editar” ni “borrar”.
7. Cuenta: contraseña incorrecta, política, token vencido, captcha; nunca ver `detail`.
8. Móvil 360px y teclado: foco, labels, `aria-live` de errores/éxito.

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

14. **AC-CLI-01** `/admin/clientes` lee `users` reales (no mocks), 25 por página, orden `created_at DESC, id` con keyset; columnas Nombre, Email, Rol, Estado, Registro, Último ingreso. Sin borrado de usuarios ni checkbox masivo; las acciones de moderación son las de AC-CLI-07..11.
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
26. **AC-SOP-07** La migración (siguiente número libre al apply) crea `ix_conversations_admin_keyset (created_at DESC, id DESC)`; `EXPLAIN` de la página 1 y del filtro `open+order_issue` usa el índice (no Seq Scan+Sort); `down` lo elimina. Test de `pg_indexes`.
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

### Clientes — moderación (AC nuevos; se listan al final para no renumerar los existentes)

51. **AC-CLI-07 (suspender/reactivar)** En `/admin/clientes`, una fila elegible (no admin, no el propio actor, no anonimizada ni eliminada) muestra `Suspender` si está `active` o `Reactivar` si está `suspended`, con confirmación. Llama `setCustomerStatusAction({userId,status})`; el `ok:true` refresca la fila con el estado nuevo. Servidor: `SELECT ... FOR UPDATE`; inexistente → `USER_NOT_FOUND` (404); self/admin/anonimizado/eliminado → `USER_ACTION_NOT_ALLOWED` (403); estado ya no esperado → `USER_ACTION_NOT_ALLOWED`; audit `admin.user.suspend|reactivate` con `{role,status,reseller_authorized_at}`. No hay borrado de usuarios.
52. **AC-CLI-08 (suspender revoca sesiones)** Suspender ejecuta `revokeAllSessions(userId,{client})` en la **misma TX** que el `UPDATE` y el audit. Test con PG real: el token de sesión previo deja de resolver (`getSession` → `null`) y la fila de `sessions` queda con `revoked_at` no nulo; reactivar **no** restaura sesiones. Dos suspensiones concurrentes serializan por el `FOR UPDATE`: una cambia el estado, la otra recibe 403/409 y no duplica audit.
53. **AC-CLI-09 (autorizar revendedor)** Solo desde `role='customer' AND status='active'` (y no self/admin/anonimizado/eliminado): `UPDATE role='reseller', reseller_authorized_by=actor, reseller_authorized_at=now()`; se cumplen `ck_reseller_authorized` y `ck_reseller_not_self`. La UI dice “Hacer revendedor” y **no** promete un porcentaje. Estado no esperado → `RESELLER_STATE_INVALID` (409); self → `USER_ACTION_NOT_ALLOWED` (403); inexistente → `USER_NOT_FOUND` (404); audit `admin.user.reseller_authorize`; invalida `catalog:price`.
54. **AC-CLI-10 (revocar revendedor)** Solo desde `role='reseller'`: `UPDATE role='customer', reseller_authorized_by=NULL, reseller_authorized_at=NULL`, `revokeAllSessions` en la misma TX e invalidación `catalog:price`. Test: la sesión previa queda revocada y el siguiente cálculo de precio usa los slots de cliente (no los `reseller`); estado no esperado → `RESELLER_STATE_INVALID`; audit `admin.user.reseller_revoke`.
55. **AC-CLI-11 (authz, rate limit y no-secretos)** Sin sesión 401; rol no-admin 403; las 2 acciones comparten el rate limit 30/min de `runAdminMutation`; son Server Actions (sin Route Handler nuevo). El DTO de clientes y el `audit_log` nunca incluyen `password_hash`, `phone`, email/nombre en el audit ni tokens. Tests nivel 3 con PG real; si Stryker admin cubre los comandos nuevos, mutation obligatoria (si no, se declara en verify).

### FX (AC nuevos)

56. **AC-FX-01 (lectura)** `/admin/configuracion` muestra una tarjeta “Tipo de cambio USD→BOB” con la tasa vigente (última por `created_at DESC, id DESC`), su `created_at` exacto, la antigüedad calculada en servidor y el badge de estado. Sin filas: “Sin tasa publicada” + banner existente; nunca una tasa inventada. Test con 0 y 1 fila.
57. **AC-FX-02 (publicar)** Formulario con `rate` string según `fxPublishSchema` (`^\d{1,8}(\.\d{1,6})?$`, >0) y `note` opcional 1..200; submit `publishFxRateAction`. Éxito: fila nueva al tope, toast y `router.refresh()`; audit `catalog.fx.publish` con `before/after` de tasa e invalidación `fx`+`price`. Inválidos (`0`, negativo, texto, >8 enteros/6 decimales, note >200) → `VALIDATION_FAILED` con `fields` y **cero escrituras**; rate limit 30/min; admin-only.
58. **AC-FX-03 (antigüedad)** Helper `fxFreshness(createdAt, now)` con cortes exactos: `fresh ≤24h`, `review >24h ≤72h`, `stale >72h`; la tarjeta muestra “Vigente”/“Revisar”/“Vencida” con texto + `aria-label` (el color no es el único indicador). La edad usa el reloj del servidor, no el del browser. Test unitario en 23:59/24:00/71:59/72:00 y fecha inválida.
59. **AC-FX-04 (historial append-only)** El historial lista hasta 20 filas (`rate`, `note`, `created_at`, DESC) y es solo lectura: no hay editar/borrar. El DTO no expone `created_by`; el trigger `trg_exchange_rates_append_only` sigue rechazando UPDATE/DELETE (test existente `admin-catalog.test.ts:718-746`).
60. **AC-FX-05 (el bloqueo queda probado)** Sin tasa y con una variante `manual` en BOB, `quoteOrder` y `createOrder` fallan con `FX_RATE_MISSING` (503) y **cero escrituras** (tests existentes `quote-order.test.ts:118-150`, `create-order.test.ts:142-185`). Publicada una tasa desde la UI, el mismo quote resuelve y un pedido nuevo congela `fx_rate_to_bob` con la tasa publicada; un pedido anterior conserva su tasa congelada. Este AC es la evidencia de por qué la UI entra al alcance.
61. **AC-FX-06 (política v1)** Tasa con antigüedad `>72h` = “Vencida” **solo advertencia**; el checkout sigue usando la última tasa y **no** se agrega `FX_RATE_STALE` ni `fx_max_age_hours` en v1 (`rg` en verify = 0). Si el dev elige la política dura en §15, este AC se reemplaza y requiere migración + código + copy + tests.

---

## 12. Fuera de alcance, deuda y riesgos

### 12.1 Fuera de alcance (con dueño)

| Ítem | Dueño | Motivo |
|---|---|---|
| Vincular/registrar proveedor (2 acciones) | `specs/admin-proveedores` | Superficie Vemper; `assertVariantPolicy` bloquea desde catálogo |
| Redondeo y precios derivados (A-8) | `specs/catalogo` | El dev excluyó A-8; el resolver y el dinero son del owner. **FX sí entra como UI** (D17), consumiendo el contrato A-FX |
| Cola/listas/settings de antifraude (9 acciones) | `specs/antifraude` | Contrato y decisión de holds son del owner |
| Política de FX dura (`FX_RATE_STALE`, `fx_max_age_hours`) | decisión del dev (§15) | v1 es blanda (D18); implementarla cambia disponibilidad de checkout y requiere migración |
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
- **FX v1 es blanda (D18):** una tasa vieja se muestra como “Vencida” pero no se bloquea el checkout; un pedido nuevo podría usar una tasa de >72 h. Costo: riesgo de margen, visible en la tarjeta. Se mitiga publicando y con el `0004` que exige tasa en el deploy; si el dev elige la política dura (§15), desaparece.
- **`reseller_discount_pct` sigue sin efecto en el precio:** el rol `reseller` habilita los slots `price_reseller_*`, no un porcentaje global. No se borra la columna ni se cambia el pricing en esta spec; dueño Catálogo. Costo: la perilla puede confundir si se muestra como descuento.

### 12.3 Bloqueos condicionales del go-live (no silenciosos)

```
🛑 Deuda condicional que queda (ya no incluye FX ni moderación: esta spec los cierra):
- Redondeo (A-8): `price_rounding_step` tiene default; su UI no es bloqueante mientras el default sirva.
  Impacto: si se necesita un paso distinto al default, no hay forma de cambiarlo desde el Admin.
- Antifraude (cola de holds): falta la UI de aprobar/rechazar retenciones.
  Impacto: si `fraud_settings.enabled=true`, un hold `assessment_failed` no se puede liberar desde el Admin.
  Si el antifraude arranca deshabilitado, no bloquea.
- Política de FX dura: v1 advierte pero no bloquea una tasa vencida.
  Impacto: un pedido nuevo con tasa de >72 h puede mispricear; se ve en la tarjeta, no se impide.
  Para cerrarlo: decisión §15 + `FX_RATE_STALE` + `fx_max_age_hours` (migración y copy).
- `ix_orders_admin_keyset` (100k pedidos): /admin/pedidos sigue sin el índice que G-4 midió.
  Impacto: latencia (36,8 ms la primera página, sin filtros), no corrección.
¿Se cierran en sus specs antes del go-live, o quedan como deuda explícita?
```

---

## 13. Coordinación con specs vecinas

| Spec | Relación | Acción |
|---|---|---|
| `specs/admin` | AC-CFG-6 (contacto) ya implementado; AC-CLI-1..8 (clientes) especificado; AC-ORD-1 (keyset) | Se **consume** CFG-6; no se re-especifica. **Esta spec implementa AC-CLI-3..7** (moderación) porque su apply no las hizo; no se duplican reglas: se citan. Se reporta el índice de orders. |
| `specs/entrega-chat` | `conversations`, `createRequest`, `listRequests`, `closeRequest`; pendiente de vista invitado | Esta spec **cierra** la vista invitado con el contrato existente (crear+listar). No toca mensajes ni reembolsos. |
| `specs/cuenta` | AC-P8 (lista real), AC-P10 (quitar mock de soporte), AC-A9 (auth) | No se toca `/cuenta`; se enlaza a `/cuenta/soporte-garantias`. La limpieza de `data/support.ts` es compatible con AC-P10. C-4 (copy de errores) es de esta spec. |
| `specs/catalogo` | Contrato de escritura de productos/variantes/categorías; A-FX/A-8 | Se consume el contrato; no se cambia el resolver ni precios. **FX: se consume A-FX (acciones + schema) y se agrega solo la UI** (D17); el resolver y la congelación siguen siendo del owner. El borrado de categoría conserva el soft-delete vigente (D6). |
| `specs/checkout` | `quoteOrder`/`createOrder` y el gate `FX_RATE_MISSING` | No se cambia el contrato; se agrega la UI que permite publicar la tasa. Los tests de checkout con precios manuales se conservan como regresión (AC-FX-05). |
| `specs/e1-secretos-reposo` | Reserva de migraciones `0017`/`0018` en su rama | Esta spec **no fija número** (D14); al apply toma el siguiente libre. |
| `specs/admin-proveedores` | Proveedores/Vemper | Excluido; se enlaza desde la variante de proveedor. |

---

## 14. NO VERIFICADO / decisiones por falta de dato

- **Volumen real de `users` y `conversations`**: el dev declaró 100k pedidos y 1k variantes; para estas tablas se usó 20k sintéticos. Si el volumen real es mucho mayor, revisar las búsquedas exactas y el offset de conversaciones.
- **Mutaciones de clientes**: el dev pidió incluirlas (D19); se especifican AC-CLI-07..11 con auth/roles, revocación de sesiones y tests nivel 3. La duda de volumen de `sessions` revocadas no aplica (por usuario).
- **Precio en la lista de productos**: se omite porque `list_price` es legado y el resolver es de Catálogo. Si el dev quiere “desde”, se debe consumir el resolver con FX y definir moneda; no se inventa.
- **Búsqueda parcial de soporte**: se decide exacta para no agregar `pg_trgm` en v1. Si el dev la necesita, migración aditiva + GIN en otra spec.
- **`CLOUDINARY_CLOUD_NAME` en producción**: si no está, la portada se guarda pero no se previsualiza; no se inventa URL.
- **Respuesta al cliente**: el contrato no tiene mensajes; la UI no promete respuesta en la app. Si el dev quiere “chat” con respuestas, es backend nuevo (v1.1).
- **Datos de la BD de sesión**: el benchmark es sintético; los tiempos no son un SLA de producción.

---

## 15. Decisiones del DEV (las únicas que quedan)

Las decisiones ya tomadas quedan firmes en §6 (D1–D19) y no se re-preguntan: Next-only (`/admin/usuarios` y `/admin/soporte` ocultas), ids internos en URLs, solo lectura del catálogo, sesión de 7 días sin “recordarme”, sin i18n, soft delete, **D7 (invitado sin cierre ni reembolso)**, sin evento de contrato v1, búsqueda exacta, input de imagen por URL, sin tests de componentes, tabla propia para motivos, **sin hard delete**, **sin segundo requisito de 2FA**, **FX v1 blando**, **migración con número libre**, **moderación de clientes incluida**. Cada fila de abajo es una decisión que la spec **no** puede tomar sola; la recomendación del agente va primero.

| # | Decisión | Recomendación | Alternativa y costo |
|---|---|---|---|
| 15.1 | **Política de tasa FX vencida** (>72 h): blanda o dura | **Blanda (v1):** la tarjeta marca “Vencida” y el checkout sigue usando la última tasa. Es lo que el código ya hace (no agrega modo de falla nuevo) y el operador ve la advertencia. | **Dura:** `quoteOrder`/`createOrder` fallan `FX_RATE_STALE` si la tasa supera `fx_max_age_hours`. Cierra el riesgo de margen, pero si el operador olvida publicar **se cae el checkout**; requiere migración `store_settings`, guard, código de error, copy y tests. |
| 15.2 | **Borrado de productos/categorías/etiquetas:** soft (actual) o hard | **Soft delete (v1):** es el patrón vigente y no destruye historial de pedidos; la UI dice “archivar”. | **Hard delete:** requiere `ON DELETE SET NULL` en `order_items`, dump previo y confirmación (constitución); no se hace en este ciclo sin decisión explícita. |
| 15.3 | **Búsqueda de soporte:** exacta o parcial | **Exacta (v1):** cero infra nueva, el admin pega código/email completo; el peor caso medido es ~16 ms a 20k. | **Parcial:** `pg_trgm` + GIN + debounce; mejora la UX pero es migración, índice y más tests. |
| 15.4 | **Alcance en un ciclo o partido en dos specs** (~61 AC) | **Un ciclo si hay margen;** si el dev quiere bajar el riesgo, **Parte A** (Admin core + FX: AC-ADM/SEC/FX, ~37 AC) y **después Parte B** (soporte + chat invitado: AC-SOP/CHAT/CLI, ~24 AC). A deja el Admin usable y el checkout desbloqueado; B cierra atención al cliente. | **Big-bang:** un solo apply de 61 AC; más superficie por revisión y verify largo. No se parte sin pedido explícito (§0). |
| 15.5 | **Botones de “Siguiente paso”:** ejecutan o solo enlazan | **Ejecutan** (`markPreparing`/`markShipped`) con confirmación: es la acción mínima que el operador necesita y ya está especificada. | **Solo enlazan:** menos cableado, pero obliga a repetir el flujo desde el detalle; deja el dashboard menos útil. |
| 15.6 | **Entradas visible a `/admin/usuarios` y `/admin/soporte`** | **Sin entradas:** quedan accesibles por URL directa; son pantallas de contrato/validación, no de operación diaria. | **Con entrada:** el menú muestra dos ítems más; el operador puede entrar y confundirse con pantallas sin contenido real. |
| 15.7 | **Evento de contrato para la vista invitado** | **Ninguno en v1:** el contrato existente (`order_issue` create+list) alcanza; la vista invitado no necesita evento propio. | **Crearlo:** permite analytics del invitado, pero es contrato nuevo y `specs/entrega-chat` ya lo reserva. |

- [ ] El DEV resolvió 15.1 (FX blando/duro) y 15.4 (un ciclo o A→B).
- [ ] El DEV confirmó 15.2 (soft), 15.3 (exacta), 15.5 (botones ejecutan), 15.6 (sin entradas) y 15.7 (sin evento).

> Esta spec **no** está sellada. No se ejecuta `sdd-gate approve`, no se escribe “Aprobado por dev”, no se aceptan ADRs y no se archiva. Eso lo hace el DEV.
