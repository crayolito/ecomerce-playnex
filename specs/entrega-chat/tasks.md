# Tasks — Entrega + Chat (PlayNexStore)

> Feature: `entrega-chat` · Fecha: 2026-12-03 · **Aprobación DEV: APROBADA** (sello 2026-12-09) · Apply requiere su propia sesión.
> Orden: U0 → U1 `0007` → U2 dominio → U3 keyring → U4 data → U5 release/own_stock/manual_chat/tick → U6 provider → U7 admin manual + reintento + liberación + alerta → U8 vista cliente → U9 solicitudes (acciones tipadas) → U10 reembolso (solicitud) → U11 UI → U12 tests/mutation/verify.
> Cada unidad termina verde (suite ejecutada) antes de pasar a la siguiente.

---

## Preflight (bloqueantes de apply, no de specs)

| # | Gate | Estado | Nota |
|---|---|---|---|
| P1 | DEV aprueba `spec.md` + `design.md` | **CUMPLIDO** (sello 2026-12-09, autorización explícita) | — |
| P2 | `sdd-gate.mjs approve specs/entrega-chat` | **CUMPLIDO** (2026-12-09) | — |
| P3 | `0006_antifraude.sql` aplicada (productor `order.release`) | A verificar en apply | Si no existe, el tick queda sin insumo real |
| P4 | `0007` aplicada en `playnex_test` (gated) | A verificar | Orden `0003→0006→0007` |
| P5 | Grants de `jobs`, `stock_units`, `provider_orders`, `deliveries`, `conversations`, `refunds` | A verificar | `0007` no otorga grants nuevos sobre `messages` (sin uso) ni crea funciones |
| P6 | **`Q-KEYRING-KEY-SOURCE`** | **RESUELTO por diseño** (§3.1 del design, Unidad 0) | Cargador server-only único; la clave real la aporta el DEV. Sin ella, `own_stock` falla tipado |
| P7 | **`Q-STOCK-PAYLOAD-SHAPE`** | **NO VERIFICADO** | Passthrough, no interpretar |
| P8 | **`Q-VEMPER-FULFILLMENT-API`** | **NO VERIFICADO** | Solo puerto; sin adapter real |
| P9 | `sdd.paths.json`: agregar `**/features/entrega/**`, `**/features/chat/**` | Tarea de apply | No se edita config en SOLO SPECS |
| P10 | Stryker disponible / OK para tocar `package.json` en apply | **PENDIENTE** | Igual que fases vecinas |
| P11 | **GL-1** ninguna variante `provider_*` habilitada | **BLOQUEANTE de go-live** | Hoy `v_variant_availability` la marca disponible (`0001_baseline.sql:724-741`). Verificar en apply y en go-live: `SELECT id,name FROM product_variants WHERE fulfillment_type IN ('provider_code','provider_topup') AND is_enabled` = 0 filas. El disable es operativo (Admin/Catálogo), no de esta fase |
| P12 | `NV-PAG-REFUND-APPROVE`: `approveRefundRequest`/`rejectRefundRequest` en Pagos | **BLOQUEANTE de la decisión de reembolsos** (Admin ORD) | `createRefund` inserta una fila nueva; aprobar debe actualizar la `requested` existente. Si Pagos no lo expone, no se simula: la pantalla queda bloqueada |

**Asserts negativos:** no tocar `0001/0002` ni `schema.sql`; no `DROP`/`TRUNCATE` de historial; no scheduler en `instrumentation.ts`; no `setInterval`; no API externa dentro de TX; no stubs que finjan entrega/reembolso; no montos en chat; no revelar contenido a admin; no loguear credenciales/tokens; no editar specs vecinas.

---

## Unidad 0 — Keyring (cargador server-only único)

**AC:** AC-E3, AC-E4, AC-Q3, AC-S3. **Cierra `Q-KEYRING-KEY-SOURCE` por diseño.**

- [ ] 0.1 `src/lib/crypto/data-keyring.ts` (`import "server-only"`): **única** puerta a la clave. Lee `PLAYNEX_DATA_KEYRING` como keyring (byte de versión de clave + claves, una por tienda); API `getActiveKey()`/`getKeyByVersion(v)`.
- [ ] 0.2 Nunca loguea ni incluye el valor en errores/`audit_log`/DTO; fallo tipado `CONFIG_MISSING`/`KEYRING_INVALID` si falta o es inválida.
- [ ] 0.3 **No genera ni escribe claves**: la clave real la aporta/rota el DEV (Dokploy/`.env.local`). Prohibido hardcodear o derivar sin declarar; sin clave → `own_stock` falla tipado + alerta.
- [ ] 0.4 Tests: sin env → error tipado; el valor nunca aparece en mensajes/logs; rotación por byte de versión.

**MUTATION OBLIGATORIA:** manejo de error / no-fuga de `data-keyring.ts`.

---

## Unidad 0a — Cierre documental

- [ ] 0a.1 DEV revisa `explore/spec/design/tasks/STATUS`.
- [ ] 0a.2 DEV sella gate (humano) **después** de aprobar.

---

## Unidad 1 — Migración `0007_entrega_chat.sql`

**AC:** AC-M1, AC-E11, AC-S8.

- [ ] 1.1 Crear `db/migrations/0007_entrega_chat.sql` con el DDL de `design.md` §4: `conversations.note` + `ck_conv_note_length`, `store_settings.manual_fulfillment_alert_minutes`, **`store_settings.support_email`/`support_whatsapp`**, **`refunds.guest_whatsapp` + check E.164**, 3 índices únicos de solicitudes, `uq_refunds_one_active_per_conversation` (lo **dropea** `0011` de Pagos; `0007` no se edita), `ix_conversations_order_item`, índices de cola de atención y la función **`purge_refund_guest_contact()`** (30 días post-estado terminal).
- [ ] 1.1b **Sin `purge_expired_chat`, sin `chat_retention_days`, sin `chat_auto_close_minutes`** (eliminados por la enmienda 1h). **Única** función `SECURITY DEFINER`: `purge_refund_guest_contact()` (enmienda 2), con `REVOKE ALL FROM PUBLIC` y `GRANT EXECUTE` a prod/qa. No tocar `messages`.
- [ ] 1.2 `npm run dbmate -- up` en `playnex_test` (gated) y `down` limpio; sin tocar `schema.sql` canónico.
- [ ] 1.3 Regenerar `schema.sql` vía dbmate **en apply** (chore fuera de specs).
- [ ] 1.4 Verificar que `uq_conversations_one_open_order_issue` no colisiona con Checkout `0004` (`Q-CHECKOUT-ORDER-ISSUE-INDEX`).
- [ ] 1.5 Verificar grants efectivos (`INSERT/SELECT/UPDATE`, sin `DELETE`) sobre `conversations`/`refunds`; **ningún** grant nuevo a `messages`; `GRANT EXECUTE` de `purge_refund_guest_contact` presente en prod/qa.
- [ ] 1.6 Test de `purge_refund_guest_contact()`: `done|rejected` con `processed_at` de hace 31 días ⇒ `guest_whatsapp = NULL` y `reason`/`guest_email` intactos; hace 29 días ⇒ no purga; `requested` ⇒ no purga; sin `guest_whatsapp` ⇒ no-op.

**No mutation** (SQL). Test de migración up/down.

---

## Unidad 2 — Dominio puro de Entrega

**AC:** AC-E1, AC-E2, AC-E9, AC-E12, AC-E13, AC-E14, AC-T1.

- [ ] 2.1 `entrega/domain/types.ts` (estados, planes, códigos).
- [ ] 2.2 `entrega/domain/order-state.ts` (`nextOrderState`, atención monótona).
- [ ] 2.3 `entrega/domain/delivery-plan.ts` (`planItem` por `fulfillment_type`).
- [ ] 2.4 `src/features/entrega/domain/content-envelope.ts`: `import "server-only"`; envelope v1; `export function flattenForView` (importable por Cuenta). D2 `{v:1,fields[]}` → filas `{label,value}`; passthrough (no muta input); fallback no-D2; topes vista ≤20 campos / label≤40 / value≤2000 / máx 50 filas.
- [ ] 2.5 Tests unitarios: transiciones, todos cancelados, mezcla, quantity; **flatten D2** (filas label/value, sin `v`, topes 20/40/2000/50, input intacto); fallback no-D2; módulo carga con `scripts/stub-server-only.mjs`.

**MUTATION OBLIGATORIA:** `order-state.ts`, `delivery-plan.ts`.

---

## Unidad 3 — Keyring wrapper (descifrado/cifrado)

**AC:** AC-E3, AC-E4, AC-Q3. **Depende de U0.**

- [ ] 3.1 `entrega/infra/keyring.ts` (`server-only`): consume el **cargador único** de U0 (`src/lib/crypto/data-keyring.ts`) y usa **exactamente** `scripts/keyring-blob.mjs` (`decodeKeyringBlob`/`encodeKeyringBlob`); no reimplementa AES ni lee env directamente.
- [ ] 3.2 Toda obtención de clave pasa por el cargador de U0 (`getActiveKey`/`getKeyByVersion`). Sin clave → `CONFIG_MISSING` tipado (nunca clave hardcodeada).
- [ ] 3.3 Tests: ida y vuelta, blob corto/tag inválido → error tipado; no filtra plaintext en el error.

**MUTATION OBLIGATORIA:** wrapper de descifrado/cifrado (manejo de error y no-fuga).

---

## Unidad 4 — Acceso a datos de Entrega

- [ ] 4.1 `entrega/data/orders.ts`, `order-items.ts`, `stock-units.ts`, `deliveries.ts`, `provider-orders.ts`, `jobs.ts`, `settings.ts`, `audit.ts`.
- [ ] 4.2 Queries parametrizadas; allowlist de columnas; `FOR UPDATE` donde corresponde.
- [ ] 4.3 Tests de integración con `playnex_test`: locks, guarded updates, unique de delivery.

---

## Unidad 5 — Release + own_stock + manual_chat + tick

**AC:** AC-E1, AC-E2, AC-E3, AC-E4, AC-E5, AC-E9, AC-E10, AC-S1, AC-S2.

- [ ] 5.1 `entrega/application/consume-release.ts` (TX-Release §6.1).
- [ ] 5.2 `deliver-own-stock.ts` (§6.2): claim, count exacto, descifrar, cifrar, `delivery` única, unidades `delivered`.
- [ ] 5.3 `mark-awaiting-manual.ts` (guarded `pending|reserved → awaiting_manual`).
- [ ] 5.4 `app/api/internal/jobs/fulfillment-tick/route.ts`: Bearer timing-safe, `pg_try_advisory_lock`, claim `FOR UPDATE SKIP LOCKED`, stuck recovery, presupuesto ≤5 pedidos/≤20 queries/≤25 s, mark done/dead con backoff.
- [ ] 5.5 `audit_log` de `order.fulfilling` con `via`.
- [ ] 5.6 Tests nivel 3: release duplicado, concurrente, quantity>1, faltante, blob corrupto, rollback parcial, pedido cancelado.

**MUTATION OBLIGATORIA:** `deliver-own-stock.ts` (**entrega de códigos**) + `consume-release.ts` (idempotencia/transición).

---

## Unidad 6 — `ProviderFulfillmentPort` (contrato) + intent

**AC:** AC-E7, AC-E8. **Depende de P8 y de U5.**

- [ ] 6.1 `entrega/ports/provider-fulfillment-port.ts`: contrato **canónico** (idéntico al de Vemper `0008`) con la **enmienda A-1/A-3 fundida**: `ProviderFulfillmentRequest` lleva `provider`, `attemptNo`, `previousAttemptAt`, `externalRef`; `ProviderFulfillmentResult` (`delivered|pending|failed(retryable)`); `isAvailable(provider)`, `fulfill(req)`, `reconcile?(req)` (opcional en contrato, obligatoria para ventana corta/sin webhook; **solo lectura, nunca crea**).
- [ ] 6.2 Sin implementación activa → `isAvailable(provider)===false` para todo proveedor; **prohibido** un fake que devuelva `delivered`.
- [ ] 6.3 **Entrega inserta el intent** `provider_orders(status='pending', idempotency_key='<order_item_id>-<attempt_no>')` en la TX-Release (`ON CONFLICT DO NOTHING`) con **A-2**: `provider` resuelto por join `product_variants → provider_variants.provider`; vínculo no resoluble ⇒ `PROVIDER_VARIANT_MISSING` sin insertar intent. **No** llama HTTP: la ejecución es del tick del proveedor.
- [ ] 6.4 `completeProviderDelivery(...)` (esta fase): `TX-ProviderResult` idempotente que escribe `deliveries` + ítem `delivered` + estado del pedido; el tick del proveedor la invoca al `completed`.
- [ ] 6.5 Entrega **no** implementa sweep ni reintentos de `provider_orders` (son de Vemper); solo marca `failed(PROVIDER_PORT_UNAVAILABLE)` cuando no hay puerto.
- [ ] 6.6 Tests: sin puerto, intent único por `idempotency_key`, doble `completeProviderDelivery` no duplica delivery, contrato idéntico a Vemper, **y cobertura AC-ENM-1..8** (`ENMIENDA-proveedores-v2.md` §2: ruteo por proveedor, intent con `provider` explícito, reconciliación antes de crear con reloj congelado, `reconcile` sin crear, compatibilidad sin `reconcile`, firma adaptada en `unavailableProviderPort` y callers).
- [ ] 6.7 Verificar el contrato contra `specs/vemper/spec.md` §3.1 (firma y resultados idénticos) y contra el código ya fusionado en `main` (`src/features/entrega/ports/provider-fulfillment-port.ts`, `src/features/entrega/data/provider-orders.ts`).

**No mutation** del adapter real (no existe en esta fase). Mutation del ruteo/estado en U2/U5.

---

## Unidad 7 — Entrega manual admin + alerta

**AC:** AC-E5, AC-E6, AC-E11, AC-E15, AC-E16, AC-E17, AC-S6, AC-S7.

- [ ] 7.1 `entrega/application/deliver-manual.ts` (TX-ManualDelivery §6.3) + `actions/deliver-manual-item.ts`.
- [ ] 7.2 `delivered_by` desde `getSession()` (admin); rechazo si no admin; rate limit `delivery.manual:admin:<id>`.
- [ ] 7.3 `audit_log` sin contenido; validación de `fields` (1..20, ≤2000).
- [ ] 7.4 `alert-stale-manual.ts`: query de §6.6 + `audit_log` dedup 6 h.
- [ ] 7.5 Cablear `/admin/entregas-manuales` a datos reales (umbral de settings) sin cambiar el lenguaje visual.
- [ ] 7.6 **AC-E16:** `entrega/domain/retry-policy.ts` (allowlist cerrada) + `entrega/application/retry-failed-item.ts` + `actions/retry-failed-item.ts`: `failed → pending` guardado, `audit_log delivery.retry`, rate limit, re-encola `order.release` con `INSERT` directo (no `enqueueFraudJob`: corta si existe un job `done` con el mismo `dedup_key`).
- [ ] 7.7 **AC-E17:** `entrega/application/release-failed-item-stock.ts` + `actions/release-failed-item-stock.ts`: `reserved → void` con motivo obligatorio, `audit_log delivery.stock_released`, rate limit; rechaza ítems no `own_stock`/no `failed`/sin unidades.
- [ ] 7.8 Botones en la cola admin: “Reintentar” (solo códigos reintentables) y “Liberar stock” (solo `own_stock failed`), con confirmación y motivo; sin tokens nuevos.
- [ ] 7.9 Tests: doble entrega, no-admin, ítem no manual, audit sin contenido, staleness, retry con código permanente → 409, retry concurrente → 1 solo job, release sobre `delivered` → 409.

**Mutation OBLIGATORIA:** guardas de `deliver-manual.ts` (estado/actor) + `retry-policy.ts` (allowlist).

---

## Unidad 8 — Vista cliente del contenido entregado

**AC:** AC-S3, AC-S4, AC-S9, AC-E3, AC-E13, AC-E14, AC-E18, AC-C7.

- [ ] 8.1 `entrega/application/get-order-delivery-view.ts`: autoriza dueño/token; descifra; `flattenForView` (import del módulo U2); DTO allowlist. **Dueño único** del query y del `OrderDeliveryViewDTO` (AC-E18).
- [ ] 8.1b `entrega/ports/order-delivery-view-port.ts`: exporta `OrderDeliveryViewPort { getOrderDeliveryView({ orderId }) }` + los tipos DTO para que **Storefront** los consuma por puerto. Test de contrato del shape; prohibido crear el lector en `features/checkout`/`order-confirmation`.
- [ ] 8.1c **Enmienda 5 (AC-E19/E19b):** `entrega/ports/delivery-content-port.ts` exporta `DeliveryContentPort` (`getItemContent({ orderItemId, viewer })`) y `entrega/application/get-item-content.ts` es el dueño único del reveal por ítem (referencia validada en `/root/proyectos/_parking-cuenta-u9-b/`): id malformado ⇒ 404 sin tocar BD; rate limit por usuario + evento de seguridad; `canRevealOrderContent` (admin ⇒ 404); descifra con keyring y `flattenForView` (≤50/2000, truncado marcado); `ContentDecodeError` ⇒ `KEYRING_INVALID`; toda negativa ⇒ `RESOURCE_NOT_FOUND` sin filtrar; `no-store`. Tests: dueño OK, admin/ajeno/sin-delivery/malformado ⇒ 404, rate limit, payload sin `content_enc` ni claves crudas, y contract: `features/cuenta/**` no importa `entrega/infra` ni consulta `deliveries` por su cuenta (AC-E19b).
- [ ] 8.2 Cablear `/pedido/[id]` (RSC) a datos reales con el **token en el segmento** (ruta existente; nunca `?t=`); `no-store`; estados `awaiting_manual|delivered|failed|processing`.
- [ ] 8.2b **AC-S9:** verificar que `Referrer-Policy: no-referrer` + `Cache-Control: no-store` llegan por el **`src/proxy.ts` de Storefront** (matcher `/pedido/:path*`); **no** agregar `headers()` en `next.config.ts` ni otro middleware. Cero analytics/trackers/beacons; token **redactado del path** en logs (`redactToken`). **No** existen rutas de UI `/chat`: no se crean ni se referencian.
- [ ] 8.2c **Contacto de soporte (enmienda 2):** `/pedido/[id]` y `/soporte` leen `store_settings.support_email`/`support_whatsapp` (solo lectura, `no-store`); si son `NULL`, no se muestra un canal inventado. El bloque de `/soporte` deja de tomar el WhatsApp de `data/support.ts`.
- [ ] 8.3 Reusar `CredentialsSection`/`CredentialFields`/`ManualDeliveryPending`/`StatusBanner`; sin cambios de tokens.
- [ ] 8.4 Copy de `failed` genérico (sin `failure_reason`).
- [ ] 8.5 Tests: dueño OK, invitado con token OK, sin token 403/404, admin **no** ve contenido; unidad D2 importada ⇒ filas `{label,value}` en el DTO (sin `v` ni JSON crudo).

**Mutation OBLIGATORIA:** `canRevealOrderContent` (en `access-policy`, compartida con chat).

---

## Unidad 9 — Solicitudes (acciones tipadas, sin mensajes)

**AC:** AC-C1..AC-C9, AC-C12, AC-S5.

- [ ] 9.1 `chat/domain/{types,access-policy,topic-policy,action-catalog,note-policy}.ts` (puros; catálogo cerrado de acciones y validación de `note`).
- [ ] 9.2 `chat/data/{conversations,refunds}.ts` (parametrizadas; guarded insert/update). **No** existe `data/messages.ts`.
- [ ] 9.3 `create-request.ts`: tema/autorización, `note` (design §2.6), una `general` por usuario, token de invitado (token del pedido del segmento de `/pedido/[id]`, hash en BD), `guest_email` copiado de `orders.guest_email`.
- [ ] 9.4 `list-requests.ts`/`get-request.ts` (RSC, paginado server-side), `close-request.ts` y `close-on-resolve.ts` (lo invocan la entrega manual y la decisión de refund). **No** hay `post-message`/`list-messages`/`auto-close`. **Enmienda 6 (corregida 2026-12-12):** `close-request.ts` fija `closed_by` (**uuid**; `NULL` para invitado) + `closed_by_type` (`customer`/`admin`/`system`; `admin` ⇒ `closed_by NOT NULL`) + audit `chat.conversation_closed` (idempotente: repetido ⇒ sin segunda fila); `close-on-resolve.ts` cierra con `closed_by=NULL` + `closed_by_type='system'` + audit. **No existe** endpoint/acción de reapertura (AC-C17/AC-C18).
- [ ] 9.5 Route Handlers `/api/chat/conversations/**` (`GET/POST`, `[id]/close`, `[id]/refund-requests`) con RFC 9457; **no** existe `[id]/messages`.
- [ ] 9.6 Rate limit por actor y por solicitud; `Retry-After`.
- [ ] 9.7 Tests nivel 3: general duplicada, IDOR, token inválido, nota inválida (> 280 / HTML / control), cerrada, cierre por resolución, rate limit, `SELECT count(*) FROM messages` = 0. **Enmienda 6:** `closed_by`/`closed_by_type` correctos por vía (usuario/invitado/admin/sistema; admin sin `closed_by` ⇒ CHECK rechaza); audit `chat.conversation_closed` una sola vez; cerrada nunca reabre (no hay ruta de reopen; intento ⇒ `CHAT_CONVERSATION_CLOSED`); nueva solicitud del mismo tipo tras cierre ⇒ permitida si no hay otra abierta.

**MUTATION OBLIGATORIA:** `access-policy.ts` + `create-request.ts` (**authz de solicitudes**).

---

## Unidad 10 — Reembolso por puerto (solicitud; la decisión es de Admin ORD)

**AC:** AC-C10, AC-C11, AC-C13, AC-C14, AC-S5.

- [ ] 10.1 `chat/ports/payment-refund-port.ts` (contrato: **solo** crea `refunds.status='requested'`, idempotente **conversación + ítem**; **`orderItemId` obligatorio — enmienda 3**; el resultado puede ser `REFUND_ORDER_NOT_RELEASED`).
- [ ] 10.2 `request-refund.ts`: valida participante + vínculo con el **ítem elegido**; **no** envía monto; copia `conversations.note` a `refunds.reason`; llama el puerto; **no** escribe `wallet_ledger` ni `refunds.status='done'`.
- [ ] 10.2b **Contacto del invitado (AC-C14):** `guestWhatsapp?` opcional, E.164 (`^\+[1-9][0-9]{7,14}$`) validado en servidor, solo si `orders.user_id IS NULL`; persiste en `refunds.guest_whatsapp`; nunca en logs/`audit_log`/DTO de cliente; con usuario registrado ⇒ `VALIDATION_FAILED`.
- [ ] 10.2c **Selección de ítem (AC-C15, enmienda 3):** el action exige `orderItemId` (botones tipados; sin texto libre ni monto); `orderItemId` de otro pedido ⇒ `REFUND_ITEM_NOT_IN_ORDER`; el DTO expone estado por ítem en texto simple, **sin** motivo interno de rechazo.
- [ ] 10.2d **Notificación (AC-C16, enmienda 3 + cierre 2026-12-10):** la transición encola en `jobs` en la misma TX (`dedup_key='refund:<id>:<status>'`); el consumidor usa `TransactionalEmail` (plantilla `pagos.refund_state`); texto simple sin motivo interno; sin envío directo/post-commit.
- [ ] 10.3 Endpoint `POST /api/chat/conversations/[id]/refund-requests`.
- [ ] 10.4 Invitado: el puerto resuelve `original_method` (manual); el chat no crea ledger ni promete fecha.
- [ ] 10.4b **AC-C13:** ítem `delivered` ⇒ solicitud `requested` + `audit_log chat.refund.admin_required`; respuesta “en revisión” sin plazo. La decisión es solo del admin.
- [ ] 10.4c **No reusar `createRefund`** (inserta fila nueva y acredita `done` + `wallet_ledger` para usuarios: `src/features/payments/lib/refunds.ts:24`): el puerto expone su propio `INSERT` `requested`.
- [ ] 10.4d La aprobación/rechazo vive en Admin ORD y depende de `approveRefundRequest`/`rejectRefundRequest` de Pagos (**P12**). Si no existen, la pantalla queda bloqueada: **no** se simula ni se acredita desde el chat.
- [ ] 10.5 Tests: input correcto (sin monto, **con `orderItemId` del pedido**), invitado, no participante, nota > 280, ítem `delivered` ⇒ `requested` + audit, **cero** filas en `wallet_ledger`, **cero** `status='done'`, **cero** filas en `messages`; dos POST seguidos del **mismo ítem** desde la **misma conversación** ⇒ **una** fila de `refunds` y el **mismo `refundId`** (idempotente); una activa del mismo ítem desde **otra** conversación ⇒ `REFUND_ITEM_ALREADY_ACTIVE` (409); dos POST de **ítems distintos** ⇒ 2 filas (enmienda 3); pedido no liberado por antifraude ⇒ `REFUND_ORDER_NOT_RELEASED` y copy genérico; `orderItemId` ajeno ⇒ `REFUND_ITEM_NOT_IN_ORDER`; `guestWhatsapp` ausente ⇒ `NULL`; inválido (sin `+`, letras, >14 dígitos) ⇒ `VALIDATION_FAILED`; con usuario registrado ⇒ `VALIDATION_FAILED`; el valor nunca aparece en logs capturados; correo de estado sin motivo interno (adapter falso).

**Mutation OBLIGATORIA:** guardas de `request-refund.ts` (participante/vínculo/destino/idempotencia).

---

## Unidad 11 — UI de solicitudes (cliente + admin)

**AC:** AC-C6, AC-C7, AC-C8, AC-C14, AC-S9, conformidad visual.

- [ ] 11.1 **UI de solicitudes sin rutas `/chat`:** registrado en `/cuenta/soporte-garantias` (Cuenta) y invitado en `/pedido/[id]`, con **botones de acción** + nota opcional (contador, máx. 280) + estado; sin hilo, sin `Composer`, sin `ChatThread`; estados loading/vacío/error/**cerrado con aviso "Solicitud cerrada" y sin acciones habilitadas (enmienda 6)**/deshabilitado. **No** se crean `/chat` ni `/chat/[id]`.
- [ ] 11.1b **Formulario de reembolso del invitado:** correo del pedido (solo lectura, **obligatorio** por `ck_order_buyer`) + **selección de ítem** (botones tipados con estado por ítem en texto simple, sin motivo interno — AC-C15) + **WhatsApp opcional** (E.164, label/ayuda, error inline AA); el valor no se refleja de vuelta ni se loguea.
- [ ] 11.2 Tras ejecutar la acción: `revalidatePath` + render RSC. **Sin polling**, sin cursor `after`, sin backoff.
- [ ] 11.2b **AC-S9:** el invitado opera sobre `/pedido/[id]` con el token del segmento; `Referrer-Policy: no-referrer` + `Cache-Control: no-store` llegan por el **`src/proxy.ts` de Storefront** (no `next.config.ts`); sin analytics; token redactado en logs. **No aplica** a `/cuenta/soporte-garantias` (no hay token).
- [ ] 11.3 `/admin/conversaciones`: bandeja paginada de solicitudes (tabla, sin hilo); sin revelar contenido entregado. **Enmienda 6:** badge de estado `cerrada` + quién cerró (`closed_by_type`: cliente, invitado, admin o sistema; `closed_by` cuando hay usuario) visible en la fila; sin motivo interno.
- [ ] 11.4 Nota renderizada como texto plano (aviso "no compartas códigos ni contraseñas"); accesibilidad AA y tokens existentes.
- [ ] 11.5 Tests de render/navegación (nivel 1–2).

**No mutation** (UI); verificación de conformidad visual en verify.

---

## Unidad 12 — Cierre técnico

- [ ] 12.1 Suite nivel 3 completa en `playnex_test` (gated) + `npm run test:unit` + `npm run test:keyring`.
- [ ] 12.2 Stryker sobre el mutate set; sin mutantes vivos en caminos críticos.
- [ ] 12.3 `npm run sdd:arch` sin violaciones (domain sin `pg`/`next`; chat sin importar Pagos).
- [ ] 12.4 `npm run sdd:verify` (receipt) y `typecheck` sin `any` para silenciar.
- [ ] 12.5 Actualizar `schema.sql` canónico (chore) y `sdd.paths.json` (P9).
- [ ] 12.6 Revisar que no quedaron `TODO`/stubs/mocks en caminos reales.
- [ ] 12.7 Dejar documentado el diferido de ops: **entrada de cron única** que llama en secuencia a los ticks (pagos, antifraude, entrega, vemper-sync, vemper-tick, checkout); cada endpoint conserva su advisory lock propio.

---

## Mapa de mutation (resumen)

| Unidad | Módulo | Camino |
|---|---|---|
| U2 | `entrega/domain/order-state.ts` | **Transiciones de estado** |
| U2 | `entrega/domain/delivery-plan.ts` | Ruteo por tipo |
| U3 | `entrega/infra/keyring.ts` | **Descifrado/cifrado** |
| U5 | `entrega/application/deliver-own-stock.ts` | **Entrega de códigos** |
| U7 | `entrega/application/deliver-manual.ts` | Entrega manual/actor |
| U7 | `entrega/domain/retry-policy.ts` | **Allowlist de reintento (AC-E16)** |
| U8/U9 | `entrega|chat/domain/access-policy.ts` | Authz (IDOR/BOLA) |
| U9 | `chat/application/create-request.ts` | Guardas de tema/autorización/nota |
| U10 | `chat/application/request-refund.ts` | Reembolso por ítem (sin dinero, idempotente; una activa por ítem — enmienda 3) |

---

📚 Referencias: `spec.md`, `design.md`, `explore.md`, `constitution-codigo.mdc` (Testing), `constitution-fases.mdc`, `mutation-testing`, `test-infra`, `database/SKILL.md`, `jobs-scheduling`, `error-contract`, `nextjs-reference`, `frontend-layers`.
