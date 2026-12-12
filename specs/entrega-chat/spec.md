# Spec — Entrega + Chat (PlayNexStore)

> **Estado aprobación: SELLADA 2026-12-10** (`sha256:05fdab62dbfc`, invalidado por las enmiendas 4, 5 y 6 — re-sello solo del DEV) · Fecha: 2026-12-03 · **Enmienda 2: 2026-12-08** · **Enmienda 3: 2026-12-08** (headers delegados a `src/proxy.ts` de Storefront; Entrega exporta `OrderDeliveryViewDTO`, su lector y el puerto) · **Enmienda 4: 2026-12-10** (`ENMIENDA-proveedores-v2.md` A-1/A-2/A-3 APROBADAS por el dev; el contrato del puerto quedó alineado al código ya fusionado — `provider-fulfillment-port.ts` + `provider-orders.ts`; AC-ENM-1..8) · **Enmienda 5: 2026-12-10** (`DeliveryContentPort` — reveal sellado por ítem para AC-P6/AC-P6b de `specs/cuenta`, resuelve la deuda §18.2 de Cuenta; AC-E19/AC-E19b) · **Enmienda 6: 2026-12-10, corregida 2026-12-12** (cierre de solicitudes: quién cerró — `conversations.closed_by` **uuid con FK a `users`** + `closed_by_type ∈ ('customer','admin','system')` con la regla `admin ⇒ closed_by NOT NULL`, migración aditiva `0016_entrega_chat_cierre_trazado.sql`; evento de auditoría, terminalidad sin reapertura, avisos de UI en Cuenta/invitado/Admin; AC-C17/AC-C18).
> Explore: `explore.md` · Design: `design.md` · Tasks: `tasks.md` · Migración reservada: **`0007_entrega_chat.sql`** (aditiva y mínima; **no aplicada**).
> Obedece `.cursor` completo. Lo que el repo diga gana sobre estas specs (`schema.sql`, `db/migrations/`, `src/`).

## Paths en scope

- `src/features/entrega/**`
- `src/features/chat/**`
- `src/app/api/chat/**`
- `src/app/api/account/deliveries/**`
- `src/lib/crypto/**`
- `db/migrations/0007_entrega_chat.sql`
- `db/migrations/0016_entrega_chat_cierre_trazado.sql`
- `src/app/api/internal/jobs/fulfillment-tick/**`

## Enmienda 2 (2026-12-08) — vinculante

1. **Contacto del reembolso de invitado (Q-REFUND-GUEST-CONTACT, RESUELTA por el DEV):** la solicitud de reembolso de un invitado toma el **correo del pedido** (`orders.guest_email` → `conversations.guest_email`) y un **WhatsApp opcional** capturado en el formulario de solicitud (E.164 validado, **nunca logueado**, visible **solo** en Admin ORD, purgado **30 días después del estado terminal** del refund). El reembolso se coordina **fuera del sistema**: la spec solo registra estados.
2. **Contacto del admin:** `store_settings.support_email` / `store_settings.support_whatsapp`, editables en **Admin CFG** y visibles en `/pedido/[id]` y `/soporte`. Son datos de contacto, no un canal de chat.
3. **Token del pedido:** la ruta real es `/pedido/[id]` con el **token en el segmento** (verificado en repo); **no** existe `?t=` y **no** existen rutas de UI `/chat`. `Referrer-Policy: no-referrer` + `Cache-Control: no-store` los emite el **único** `src/proxy.ts` de Storefront (dueño del archivo; matcher `/pedido/:path*`); Entrega **no** crea otro mecanismo ni toca `next.config.ts` (enmienda 3). Token redactado en logs.
4. **Dueño del DTO de vista:** Entrega es dueña de `OrderDeliveryViewDTO` y de su lector (`get-order-delivery-view`); Storefront lo **consume por puerto**, sin duplicar el query ni la allowlist (enmienda 3).

## ⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)

- Consumidor `order.release` + tick dedicado → **nuevo, nivel 3**.
- `own_stock`: descifrado `payload_enc` → cifrado `content_enc` → entrega única → **nivel 3 + mutation**.
- `manual_chat`: `awaiting_manual` + entrega admin + `audit_log` + alerta → **nivel 3** (authz/audit).
- `provider_*`: `ProviderFulfillmentPort` sin implementación activa → **fallo tipado**, jamás fingir entrega.
- Máquina `paid → fulfilling → completed` + `needs_attention` → **nivel 3 + mutation** (transiciones).
- Vista cliente de contenido entregado (sesión dueña o token) → **nivel 3** (IDOR/BOLA) + DTO allowlist.
- Soporte por **acciones tipadas** (solicitudes): token invitado/rate limit/cierre → **nivel 3 + mutation** (authz). Sin texto libre.
- Reembolso desde chat = **puerto a Pagos**; el chat no calcula dinero. La decisión es del **admin** (cola ORD).

## Enmienda 3 (2026-12-09) — «reembolso por ítem» (decisión DEV, vinculante)

1. **Acción con selección de ítem:** la acción `refund_request` del chat exige el **ítem** a reembolsar (el usuario **elige el ítem** entre los de su pedido — botones tipados con `orderItemId`; nunca texto libre ni monto). `PaymentRefundPort.requestRefund` pasa `orderItemId` **obligatorio**; Pagos valida pertenencia (`REFUND_ITEM_NOT_IN_ORDER`), una activa por ítem (`REFUND_ITEM_ALREADY_ACTIVE`) y tope por línea con prorrateo (`REFUND_EXCEEDS_ITEM_PAID`). La vista del chat muestra el **estado por ítem** (`solicitado / aprobado / completado / rechazado`, texto simple, sin motivo interno de rechazo — vive solo en `audit_log`).
2. **Contacto del invitado (cierra Q-REFUND-GUEST-CONTACT):** el email del pedido es **obligatorio** (front y `createOrder`; garantizado por `ck_order_buyer`, `0001:299-301`); el contacto de reembolso del invitado = **email del pedido** + WhatsApp opcional (ya decidido, enmienda 2). Los cambios de estado del reembolso **notifican por outbox** (`jobs` en la misma TX, `dedup_key='refund:<id>:<status>'`) consumido por el puerto `TransactionalEmail` existente (dueño Checkout), texto simple sin motivo interno (AC-R-10b/10c de `specs/pagos-reembolsos`).
3. **Antifraude (DEC-4):** `rejectHold` reembolsa **todos** los ítems no reembolsados vía `createRefund` (por ítem, AC-R-22 de Pagos), **exento** del tope por solicitud. Umbrales/reglas de antifraude se configuran desde **Admin (`fraud_settings`, pantalla CFG)** — nunca por env (ya vigente en `specs/antifraude`; esta enmienda lo deja sin cambios).
4. La idempotencia de AC-C10 es **por conversación + ítem** (nunca por conversación sola: el pedido tiene **una** conversación `order_issue` y varios refunds, uno por ítem): repetir la solicitud del **mismo ítem** devuelve el mismo `refundId`; una activa del ítem desde **otra** conversación ⇒ `REFUND_ITEM_ALREADY_ACTIVE` (409). La única invariante de unicidad es `uq_refunds_one_active_per_item` (`0011` de Pagos); `0007` crea `uq_refunds_one_active_per_conversation` y `0011` lo **dropea** (no se edita `0007`).

## Problema

El baseline tiene el modelo (`deliveries`, `conversations`, `messages`, `refunds`, `jobs`, `stock_units`) pero **no existe código de entrega ni de chat**: no hay consumidor de `order.release`, no hay tick, no hay puerto de proveedor, no hay backend de soporte y las pantallas viven sobre `data/*` mock.

Sin Entrega, un pedido pagado y liberado por Antifraude **nunca se entrega**. Sin Chat, el soporte de un `manual_chat` no tiene canal dentro de la tienda y no hay ruta para coordinar un reembolso.

## Outcome

1. Todo `order.release` se consume **una sola vez** y deja el pedido en `fulfilling` (o `completed` si todo terminó), sin doble entrega.
2. `own_stock`: se descifra el stock reservado, se entrega **exactamente** lo reservado y el cliente lo ve con sesión dueña o token del pedido.
3. `manual_chat`: el ítem queda `awaiting_manual`, el admin entrega con `delivered_by` + `audit_log`, y a los 15–30 min sin conversación se alerta.
4. `provider_*`: se invoca el puerto; sin implementación activa el ítem queda `failed` **tipado** y alertado, nunca se finge entrega.
5. Soporte por **acciones tipadas** (botones), sin conversación libre: la única entrada de texto es una **nota corta opcional** (≤ 280, sin HTML), autorizada por participante y con rate limit.
6. El cliente **solicita** reembolso con una acción tipada; se registra `refunds.status='requested'` y **decide el admin** en la cola de solicitudes (Admin ORD). El admin elige el destino al aprobar: billetera BOB (`wallet`, solo registrado) u `original_method` manual (registrado o invitado; coordinación fuera del sistema). Para el invitado, la solicitud captura el correo del pedido y un WhatsApp **opcional** que solo ve Admin ORD y se purga a los 30 días del estado terminal.

## Scope (MoSCoW)

### Must — Entrega

| Slice | Qué |
|---|---|
| **E0** | Migración `0007_entrega_chat.sql` aditiva: `conversations.note` (nota corta opcional), setting de alerta de entrega manual, índices de unicidad de solicitudes y de cola de atención, índice único de reembolso activo por conversación, **`refunds.guest_whatsapp`** (E.164, nullable), **`store_settings.support_email`/`support_whatsapp`** y la función acotada **`purge_refund_guest_contact()`** (30 días post-estado terminal). **Sin** purga de chat, sin settings de auto-cierre/retención y sin `SECURITY DEFINER` genérico (eliminados por la enmienda 1h; la única excepción es la purga del WhatsApp del invitado, decisión DEV de la enmienda 2). Sin `DROP` ni cambios a línea base |
| **E1** | Consumidor `fulfillment/order.release` + tick **dedicado** `POST /api/internal/jobs/fulfillment-tick` (Bearer `CRON_SECRET` timing-safe, advisory lock propio, lote acotado, idempotente, observable) |
| **E2** | `own_stock`: reclamar ítem, descifrar `payload_enc` con keyring, escribir **un** `deliveries.content_enc` cifrado con la cantidad exacta, marcar unidades `delivered`; si falta stock → `failed` tipado sin entrega parcial |
| **E3** | `manual_chat` → `awaiting_manual`; entrega manual admin con `delivered_by` obligatorio (sesión servidor), `audit_log` sin contenido; alerta de `awaiting_manual` sin conversación tras `manual_fulfillment_alert_minutes` |
| **E4** | `provider_code`/`provider_topup`: puerto `ProviderFulfillmentPort` (dueño: esta fase). Entrega **inserta el intent** `provider_orders(pending)`; **Vemper** ejecuta `fulfill` (llamada HTTP **fuera** de TX) y actualiza el estado. Sin implementación activa → `failed` tipado (`PROVIDER_PORT_UNAVAILABLE`) + alerta |
| **E5** | Transiciones `paid → fulfilling → completed` (todos los ítems `delivered|cancelled` y al menos uno `delivered`); `needs_attention=true` ante fallo (monótono) |
| **E6** | Vista cliente: contenido entregado visible solo con **sesión dueña** o **token de acceso del pedido** presentado en el **segmento** de `/pedido/[id]` (nunca en query string); DTO allowlist; sin logs; `no-store` |
| **E7** | Cola de fallos de entrega **separada** de la cola antifraude y de la señal de Pagos: deriva de `order_items.fulfillment_status='failed'` + `failure_reason` + `needs_attention` |
| **E8** | **Reintento admin de ítem `failed`**: acción guardada `failed → pending` (solo códigos reintentables) + `audit_log` + rate limit + re-encolar `order.release`; los fallos permanentes NO reintentan y su ruta queda documentada (§AC-E16) |
| **E9** | **Liberación admin de unidades huérfanas**: `stock_units reserved` de un ítem `failed` definitivo pasan a `void` con motivo (nunca a `available`: no se revende stock ilegible), guardado y con `audit_log` (§AC-E17). Es la ÚNICA vía de liberación: ninguna TTL las reclama |

### Must — Chat

| Slice | Qué |
|---|---|
| **C1** | Soporte por **acciones tipadas**: crear solicitud (tema + nota opcional), listar propias, consultar estado y cerrar. Autorización por participante (usuario dueño, invitado por token, admin). **Sin mensajes de texto libre ni hilo**: `messages` **no se usa** (design §2.6 y §4 bis) |
| **C2** | Validación de entrada servidor: `action` ∈ catálogo cerrado; `note` opcional (trim + NFC, 1..280, sin etiquetas HTML ni caracteres de control); nunca `body` libre ni monto |
| **C3** | Reglas de tema: `manual_request` solo con `order_item_id` en `awaiting_manual`; `order_issue`/`refund_request` requieren prueba de acceso al pedido; `general` requiere sesión y **una sola abierta por usuario** |
| **C4** | Cierre **determinístico**: la solicitud se cierra al resolverse (entrega manual del ítem, refund `done|rejected`) y por acción `close_request` del participante o del admin. **Sin barrido por inactividad** (se elimina `chat_auto_close_minutes`) |
| **C5** | Reembolso/cancelación: acción `refund_request` → `PaymentRefundPort.requestRefund` (solo crea `refunds.status='requested'`); **decide el admin** en Admin ORD; invitado ⇒ `original_method` manual. El chat **no** acredita, no calcula monto y no promete plazo. **Invitado:** la solicitud toma el correo del pedido y un **WhatsApp opcional** (E.164, nunca logueado, visible solo Admin ORD, purgado 30 días post-estado terminal) |
| **C6** | UI cliente y admin cableadas sobre los componentes existentes, **solo botones/acciones** (sin `Composer` ni polling), con conformidad visual (tokens, 5 estados, accesibilidad AA). Ubicaciones: registrado en `/cuenta/soporte-garantias` (superficie de Cuenta); invitado en `/pedido/[id]` (token del pedido); admin en `/admin/conversaciones`. **No** hay rutas `/chat` ni `/chat/[id]` |
| **C7** | **Contacto de soporte (enmienda 2):** `/pedido/[id]` y `/soporte` muestran `store_settings.support_email`/`support_whatsapp` (lectura; dueño de la edición: Admin CFG). Si el setting es `NULL`, el bloque no muestra un canal inventado |

### Must — calidad / seguridad (transversal)

- Errores **RFC 9457** en todo Route Handler y shape `{code, correlationId}` en Actions.
- Rate limit en chat, entrega manual admin y creación de conversaciones; tick autenticado.
- Logging de seguridad: authz denegada, entrega manual, solicitud de reembolso, decisión de reembolso, fallo de tick auth (sin contenido, sin tokens).
- Camino crítico (entrega, descifrado, transiciones, authz de chat) → **nivel 3 + mutation**.
- Retención: **el historial no se purga**. No se persiste texto libre ni credenciales (solo la nota ≤ 280 y `refunds.reason`), así que el historial de soporte se retiene con el del pedido (design §4 bis). **Única excepción (enmienda 2):** `refunds.guest_whatsapp` se purga (a `NULL`) **30 días después** de que el refund llegue a estado terminal (`done|rejected`), vía `purge_refund_guest_contact()`. No hay purga de notas, conversaciones ni `messages`.
- Prohibidos TODO, stubs y mocks de producción en caminos reales.

### Should

- Bandeja admin de solicitudes con paginación y filtro por estado.
- Badge derivado de "entrega manual vencida" en la cola admin.
- Registro `audit_log` de transiciones de estado del pedido con `via` del release.
- Métricas/logs de tick (inicio/fin/duración/ítems/correlationId).

### Won't (explícito, no diferido)

- Implementar el adapter real de Vemper (fase Vemper; aquí solo el puerto).
- Mailer/notificaciones externas (no hay proveedor verificado; no se inventa).
- Mensajes de texto libre, hilo de conversación, adjuntos, imágenes o audio.
- Polling, SSE o WebSocket (la vista se re-renderiza en servidor al ejecutar la acción).
- Mostrar credenciales entregadas en el panel admin (solo estado y metadata).
- Lógica de dinero en chat (montos, saldos, conciliación) y ejecución del reembolso desde el chat.
- Cancelación de ítems individuales / reembolsos parciales desde chat más allá de la solicitud.

## Contratos de entrada/salida

### 1. `order.release` (entrada, interfaz estable de Antifraude)

```json
{
  "queue": "fulfillment",
  "type": "order.release",
  "dedup_key": "order.release:<orderId>",
  "payload": { "orderId": "<uuid>", "paymentId": "<uuid>", "releasedAt": "<ISO-8601 UTC>", "via": "normal|delay|approve" }
}
```

Entrega **no** altera este contrato. `via` se registra en `audit_log` (metadata), no en columnas nuevas de `orders`.

**Verificado en repo (2026-12-08):** el productor emite exactamente ese payload — `src/features/antifraud/data/jobs.ts:39-50` (`{orderId, paymentId, releasedAt: ISO, via: "normal"|"delay"|"approve"}`), cola `fulfillment` (`:57`) y `dedup_key = order.release:<orderId>` (`:30`). No hay divergencia que corregir.

**Consumidor hoy: no existe.** En `src/` no hay ningún worker que reclame `queue='fulfillment'` (solo el productor lo menciona: `jobs.ts:5,57,74`). Este spec es el que lo crea (E1).

### 2. `ProviderFulfillmentPort` (salida de esta fase)

> **Enmienda 4 (2026-12-10) — Proveedores v2 (`ENMIENDA-proveedores-v2.md`, A-1/A-2/A-3 APROBADAS por el dev e implementadas en código):** el puerto es **por proveedor** (A-1), el intent lleva el `provider` real resuelto de `provider_variants` (A-2) y el request incluye la ventana de idempotencia para reconciliar antes de crear (A-3). La implementación de referencia es `src/features/entrega/ports/provider-fulfillment-port.ts` y `src/features/entrega/data/provider-orders.ts`; este bloque quedó alineado a ese código (fuente de verdad si difieren: el código). Ver AC-ENM-1..8 al final de esta sección.

```ts
type ProviderFulfillmentRequest = {
  orderItemId: string; orderId: string;
  /** A-1: `vemper` | `zonamovie` | …; sale de `provider_variants.provider`, nunca de un literal. */
  provider: string;
  providerVariantId: string; externalPriceId: string;
  quantity: number; inputData: Record<string, unknown>;
  idempotencyKey: string;      // "<order_item_id>-<attempt_no>"; el reintento usa la MISMA clave
  /** A-3: intento lógico (lo fija Entrega), ISO del último intento HTTP o null, y ref lógica `playnex:<order_item_id>`. */
  attemptNo: number;
  previousAttemptAt: string | null;
  externalRef: string;
  correlationId: string;
};
type ProviderFulfillmentResult =
  | { kind: "delivered"; content: unknown; externalOrderId: string | null; costTotalUsd: string | null }
  | { kind: "pending"; externalOrderId: string | null }
  | { kind: "failed"; code: string; retryable: boolean };
interface ProviderFulfillmentPort {
  /** A-1: por proveedor (cuenta habilitada, secreto y saldo conocidos), sin consultar al proveedor. */
  isAvailable(provider: string): boolean;
  fulfill(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
  /** A-3: sólo lectura; adopta un resultado ya existente. NUNCA crea. */
  reconcile?(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
}
```

- **A-2 — inserción del intent (TX-Release):** `provider_orders` se inserta con `provider` resuelto por join (`product_variants → provider_variants.provider`); si el vínculo no resuelve, el ítem **falla tipado** (`PROVIDER_VARIANT_MISSING`) y **no** se inserta intent. La migración `0008` (de Proveedores) elimina los `DEFAULT 'vemper'`; se inserta siempre explícito desde el primer commit.
- **A-3 — reconciliación:** `reconcile` es **opcional en el contrato** y **obligatorio de implementar** para proveedores con `idempotency_window_seconds` no NULL o `has_webhooks = false` (ZonaMovie). Obligación del **adapter**: si `now − previousAttemptAt` supera la ventana del proveedor, **primero** reconcilia (ZonaMovie: `GET /lines` paginado comparando `notes = "playnex:<order_item_id>"` del lado nuestro — la API no filtra por `notes`); una entidad existente se **adopta**, nunca se crea segunda. `unavailableProviderPort` queda con la firma nueva (`isAvailable: () => false`).
- La **implementación real** es de la fase Vemper. Esta fase es **dueña del contrato**; Vemper lo implementa tal cual.
- **Entrega no ejecuta `fulfill`**: en su TX-Release inserta el intent `provider_orders(status='pending', idempotency_key='<order_item_id>-<attempt_no>')`. La **ejecución** (llamada HTTP, siempre **fuera** de TX) es del tick del proveedor, que actualiza `processing/completed/failed/unknown` y reintenta con la misma `idempotency_key`.
- Al `completed`, el tick del proveedor invoca `completeProviderDelivery(...)` (de esta fase), que escribe `deliveries` + `orders` + ítem `delivered`.
- **Criterios de la enmienda (AC-ENM, `ENMIENDA-proveedores-v2.md` §2):** AC-ENM-1 `isAvailable(provider)` ⇒ `false` sin fila/habilitación, sin llamar al proveedor; AC-ENM-2 compra ZonaMovie inserta `provider='zonamovie'` (BD real); AC-ENM-3 vínculo no resoluble ⇒ fallo tipado sin intent; AC-ENM-4 ventana vencida ⇒ reconcilia antes de crear (4 bordes con reloj congelado); AC-ENM-5 `reconcile` nunca crea; AC-ENM-6 compatibilidad sin `reconcile`; AC-ENM-7 `unavailableProviderPort` + callers adaptados a la firma nueva; AC-ENM-8 cobertura en `tests/entrega/integration.test.ts`.

### 3. `PaymentRefundPort` (salida hacia Pagos)

```ts
type RefundRequestInput = {
  conversationId: string; orderId: string; orderItemId: string;   // OBLIGATORIO (enmienda 3)
  reason: string | null;              // nota tipada ≤ 280 (sin HTML); null si no hay
  requestedByUserId: string | null;   // null = invitado
  guestWhatsapp?: string | null;      // SOLO invitado: E.164 opcional; nunca se loguea
};
type RefundRequestResult =
  | { kind: "requested"; refundId: string }
  | { kind: "rejected"; code: string }; // REFUND_ORDER_NOT_RELEASED | REFUND_ITEM_NOT_IN_ORDER | REFUND_ITEM_ALREADY_ACTIVE | REFUND_EXCEEDS_ITEM_PAID | …
interface PaymentRefundPort { requestRefund(input: RefundRequestInput): Promise<RefundRequestResult>; }
```

- El chat **no** envía montos ni destino: Pagos los resuelve en servidor (`amount_bob` con `amountBobFromOrder`/fx congelado, `payment_id` = último pago confirmado, `destination='wallet'` si `orders.user_id` existe y `original_method` si es invitado).
- **Contacto del invitado (enmienda 2, vinculante):** `guestWhatsapp` es **opcional**, solo aplica a invitados (`requestedByUserId IS NULL`), se valida en servidor como E.164 (`^\+[1-9][0-9]{7,14}$`), se persiste en `refunds.guest_whatsapp` y **nunca** se loguea ni se devuelve al cliente. Cuenta como dato de coordinación, no como canal de soporte; la coordinación del reembolso ocurre **fuera del sistema** y la spec solo registra estados. Si viene en una solicitud de usuario registrado → se rechaza/ignora (`VALIDATION_FAILED`), no se persiste.
- **Contrato (enmienda 1h + enmienda 3 + cierre 2026-12-10, vinculante):** `requestRefund` **solo** crea `refunds.status='requested'` (+ `conversation_id`, `order_item_id` **obligatorio**, `reason`), **idempotente por conversación + ítem** y con **una solicitud activa por ítem** (`uq_refunds_one_active_per_item`, `0011` de Pagos): varias activas por pedido si son de ítems distintos; un `rejected` previo del ítem permite una nueva solicitud. Si el pedido **no está liberado por antifraude**, Pagos responde `REFUND_ORDER_NOT_RELEASED` (409) y el chat muestra un copy **genérico** (sin mencionar antifraude). **No** escribe `wallet_ledger`, **no** marca `done`, **no** acredita.
- **Decisión: Admin ORD.** El admin aprueba o rechaza desde la cola de solicitudes por ítem (`specs/admin`, sección ORD) y **elige el destino al aprobar**: `wallet` (solo registrado ⇒ `done` + `wallet_ledger` `refund_credit` idempotente en la misma TX) u `original_method` (registrado o invitado ⇒ `approved`, y el admin lo cierra con "Marcar devuelto"). El **destino de la solicitud es provisional** (wallet si registrado, original_method si invitado) y no decide la aprobación. Rechazada ⇒ `status='rejected'` + motivo **solo en `audit_log`** (el usuario lo ve como texto simple sin el motivo — enmienda 3).
- **Visibilidad y purga del contacto del invitado (enmienda 2):** `refunds.guest_whatsapp` se muestra **solo** en Admin ORD (`specs/admin` AC-ORD-7); no se devuelve en DTO de cliente, no se escribe en `audit_log`, ni en logs de aplicación. `purge_refund_guest_contact()` lo deja en `NULL` **30 días después** de `status IN ('done','rejected')` (ancla: `COALESCE(processed_at, updated_at)`). El correo de contacto sigue siendo `conversations.guest_email` (copiado de `orders.guest_email`).
- **Ejecución en Pagos (no en el chat ni en Admin):** hoy no existe un caso de uso que apruebe una solicitud. `createRefund` (`src/features/payments/lib/refunds.ts:24`) **no sirve tal cual para aprobar**: inserta una fila **nueva** `done` y acredita, dejando la `requested` colgada. Pagos debe exponer `approveRefundRequest(refundId, actorUserId, destination)` que **actualiza la fila `requested` existente** (`wallet` ⇒ `done` + ledger con `idempotency_key='refund:<refundId>'`; `original_method` ⇒ `approved` y luego `adminMarkRefundDone`) y `rejectRefundRequest(refundId, actorUserId, reason)`. El destino lo elige el admin, no el chat. Dependencia de apply (ver `NV-PAG-REFUND-APPROVE`), no de esta spec.
- **Ítem ya `delivered`:** la solicitud nace igual `requested`; la decisión es **solo** del admin (AC-C13). El chat no decide, no ejecuta y no promete plazo.

### 4. DTO de vista cliente (allowlist)

```ts
type OrderDeliveryItemDTO = {
  id: string; productTitle: string; variantName: string; quantity: number;
  fulfillmentStatus: "pending" | "reserved" | "processing" | "awaiting_manual" | "delivered" | "failed" | "cancelled";
  deliveredAt: string | null;
  content: Array<{ label: string; value: string }> | null; // solo delivered y autorizado
};
type OrderDeliveryViewDTO = { publicCode: string; status: string; items: OrderDeliveryItemDTO[] };
```

Nunca incluye: `failure_reason`, `payload_enc`, `content_enc`, `cost_*`, ids internos de `stock_units`, `access_token_hash`, `guest_whatsapp`. El DTO de cliente tampoco devuelve `conversations.guest_email`; el WhatsApp del invitado solo lo lee Admin ORD (`specs/admin` AC-ORD-7).

### 5. `DeliveryContentPort` — reveal sellado por ítem (enmienda 5, 2026-12-10)

> **Dueño: Entrega. Consumidor: Cuenta** (`/cuenta/giftcards`, AC-P6/AC-P6b de `specs/cuenta`) y cualquier superficie futura. Resuelve la deuda §18.2 de `specs/cuenta/STATUS.md` (hoy `/cuenta/giftcards` lista sin contenido y el reveal no existe). Motivo del puerto: el keyring y `flattenForView` son de Entrega; exponer un **lector sellado por ítem** evita que Cuenta importe `infra/keyring` y mantenga el descifrado en un solo lugar. Implementación de referencia (validada): `ports/delivery-content-port.ts` + `application/get-item-content.ts` (guardada en `/root/proyectos/_parking-cuenta-u9-b/`).

```ts
// features/entrega/ports/delivery-content-port.ts
type DeliveryContentRequest = { orderItemId: string; viewer: SessionViewer };
type DeliveryContentResult = { fields: Array<{ label: string; value: string }> };
type DeliveryContentPort = {
  getItemContent(req: DeliveryContentRequest): Promise<DeliveryContentResult>;
};
```

- `application/get-item-content.ts` (server-only, **dueño único** del reveal por ítem): (1) id fuera de forma ⇒ `RESOURCE_NOT_FOUND` (nunca `$1::uuid` con 500); (2) rate limit por usuario (`deliveryContentUserSpec`) con evento de seguridad al limitar; (3) carga `{userId, accessTokenHash}` del ítem y autoriza con **`canRevealOrderContent(resource, viewer)`** de `domain/access-policy.ts` — el admin **NO** revela contenido (no es dueño), mismo criterio del DTO de vista; (4) `content_enc` de una `deliveries.status='delivered'`, descifra con el keyring y aplana con `flattenForView` (≤ 50 filas, valor ≤ 2000, truncado marcado); (5) `ContentDecodeError` ⇒ `KEYRING_INVALID` tipado.
- **404 sin filtrar:** toda negativa (id malformado, no autorizado, sin delivery entregada) responde `RESOURCE_NOT_FOUND` — jamás se revela si el ítem existe, es de otro o tiene contenido.
- **`no-store`** en la respuesta HTTP; la lista (`/cuenta/giftcards`) **nunca** selecciona `content_enc`.
- Cuenta consume **solo** este puerto: sin query propio a `deliveries`, sin importar el keyring, sin reimplementar la política (AC-P6b se cumple por construcción). Si el viewer es de sesión, pasa `{ kind:'user', userId, role }` (firma real de `access-policy.ts`).

## AC — Entrega

| # | Criterio verificable |
|---|---|
| **AC-E1** | Un `order.release` sobre pedido `paid` deja `orders.status='fulfilling'`; si todos los ítems terminan `delivered/cancelled` (≥1 delivered), `completed` + `completed_at`. |
| **AC-E2** | Un segundo `order.release` del mismo pedido es **no-op**: no duplica `deliveries`, no re-notifica, no cambia estados terminales. |
| **AC-E3** | `own_stock`: se crea **una** `delivery` `delivered` por ítem con `content_enc` que contiene exactamente `quantity` unidades descifradas; las unidades quedan `delivered` con `delivered_at`. |
| **AC-E4** | `own_stock` con menos unidades `reserved` que `quantity` (o blob corrupto) → ítem `failed` con `failure_reason` tipado, **sin** entrega parcial y **sin** marcar unidades `delivered`. |
| **AC-E5** | `manual_chat` → `awaiting_manual` sin crear `delivery`; el admin entrega una sola vez; `delivered_by` sale de la sesión, nunca del body. |
| **AC-E6** | Entrega manual duplicada → `DELIVERY_ALREADY_DONE` (409) y **no** crea segunda `delivery`. |
| **AC-E7** | `provider_*` sin puerto disponible → ítem `failed` con `PROVIDER_PORT_UNAVAILABLE`, `needs_attention=true`, sin `delivery` `delivered`. |
| **AC-E8** | `provider_*`: Entrega inserta el intent `provider_orders(pending)`; la llamada externa (`fulfill`) la hace Vemper **fuera** de TX; un timeout deja `provider_orders.status='unknown'` + `next_retry_at`, reintentable con la **misma** `idempotency_key` (nunca `failed` definitivo por timeout). |
| **AC-E9** | Fallo de un ítem no bloquea los demás: los ítems sanos se entregan y el pedido queda `fulfilling` con `needs_attention=true`. |
| **AC-E10** | `orders.needs_attention` se eleva a `true` ante fallo; Entrega **nunca** lo baja (no pisa señales de Pagos). |
| **AC-E11** | `awaiting_manual` con antigüedad ≥ `manual_fulfillment_alert_minutes` y **sin** conversación `manual_request` abierta del ítem → aparece en la vista admin de atención (señal derivada) una sola vez por ventana. |
| **AC-E12** | `orders.completed_at` se setea solo al completar; un pedido `cancelled` no se “completa”. |
| **AC-E13** | `flattenForView` sobre unidad Admin **D2** `{ v:1, fields:[{label,value}] }` emite **una fila `{label,value}` por campo** (orden preservado); **no** incluye `v` ni JSON crudo. Límites de vista: ≤20 campos/unidad, label ≤40, value ≤2000, máx **50** filas totales (exceso se trunca en la vista; el blob almacenado no se muta). Passthrough: Entrega **no** valida ni reescribe el contenido al armar `units[]`. |
| **AC-E14** | `flattenForView` se exporta desde `src/features/entrega/domain/content-envelope.ts` con `import "server-only"` e es importable por `features/cuenta` (cierra `Q-ENTREGA-FLATTEN-EXPORT`). Tests usan `scripts/stub-server-only.mjs`. |
| **AC-E18** | **Dueño del DTO de vista y puerto hacia Storefront (enmienda 3).** `OrderDeliveryViewDTO`/`OrderDeliveryItemDTO` y su **lector** (`application/get-order-delivery-view.ts`: autoriza dueño/token, descifra `deliveries.content_enc`, aplana con `flattenForView`, aplica allowlist) viven en `features/entrega` y son los **únicos** que consultan `order_items`+`deliveries` para armar la vista. Se exportan (tipo + función server-only) y se define `ports/order-delivery-view-port.ts` con `getOrderDeliveryView({ orderId \| token }) → OrderDeliveryViewDTO` para que **Storefront** lo consuma por puerto (su `GET /api/orders/[token]`), sin duplicar query, allowlist ni descifrado. `content` es `null` salvo ítem `delivered` autorizado. Tests: contract test del shape exportado; Storefront usa un stub con `content: null`; **no** existe un `order-delivery-view.ts` en `features/checkout`/`order-confirmation`. |
| **AC-E19** | **Reveal sellado por ítem (enmienda 5) — `DeliveryContentPort`.** `ports/delivery-content-port.ts` exporta `getItemContent({ orderItemId, viewer })`; `application/get-item-content.ts` es el dueño único: autoriza con `canRevealOrderContent` (admin **no** revela), descifra con el keyring de Entrega, aplana con `flattenForView` (≤50 filas/valor ≤2000) y responde `RESOURCE_NOT_FOUND` (404) en **toda** negativa (id malformado, no autorizado, sin delivery `delivered`), sin filtrar existencia. Rate limit por usuario con evento de seguridad; `no-store`. Tests: dueño OK con filas aplanadas; admin ⇒ 404; ítem ajeno ⇒ 404; sin delivery ⇒ 404; id malformado ⇒ 404 (sin tocar BD); rate limit ⇒ 429 + evento; payload nunca incluye `content_enc` ni claves crudas. |
| **AC-E19b** | **Consumo por puerto (Cuenta).** `/cuenta/giftcards` y su ruta de contenido consumen **solo** `DeliveryContentPort` (enmienda 5): cero imports de `features/entrega/infra/keyring` y cero queries propias a `deliveries` desde `features/cuenta` (AC-P6b por construcción). Test: grep/contract que `features/cuenta/**` no importa `entrega/infra` ni consulta `deliveries` fuera del puerto. AC de Cuenta: AC-P6/AC-P6b de `specs/cuenta`. |
| **AC-E15** | **Fallo de configuración ≠ fallo de datos.** `CONFIG_MISSING` / `KEYRING_INVALID` (clave ausente o keyring corrupto) **no** marcan ningún ítem `failed` y **no** tocan `orders.status`/`needs_attention`/`deliveries`: la TX-Release hace ROLLBACK y el job queda `pending` con `attempts++` + `run_at = now() + backoff` + `last_error` (sin secreto); al llegar a `max_attempts` pasa a `dead` + alerta. Solo los fallos de **datos** (`OWN_STOCK_UNIT_COUNT_MISMATCH`, `OWN_STOCK_PAYLOAD_INVALID`) marcan el ítem `failed` con `failure_reason` y elevan `needs_attention`. |
| **AC-E16** | **Reintento admin guardado.** Acción admin `retryFailedItem(orderItemId)` sobre un ítem `fulfillment_status='failed'` cuyo `failure_reason ∈ {OWN_STOCK_UNIT_COUNT_MISMATCH, OWN_STOCK_PAYLOAD_INVALID, PROVIDER_PORT_UNAVAILABLE, PROVIDER_FULFILLMENT_FAILED}`: `UPDATE order_items SET fulfillment_status='pending', failure_reason=NULL WHERE id=$1 AND fulfillment_status='failed' AND failure_reason = ANY(...)` (0 filas ⇒ `DELIVERY_RETRY_NOT_ALLOWED` 409) + `audit_log` `delivery.retry` (sin contenido) + rate limit + inserción de un job `fulfillment/order.release` nuevo. Códigos **permanentes** (`UNKNOWN_FULFILLMENT_TYPE`, `PROVIDER_VARIANT_MISSING`) **no** reintentan: el ítem queda `failed`+`needs_attention` y su ruta es AC-E17 o la decisión de reembolso (no hay reintento automático). |
| **AC-E17** | **Unidades huérfanas.** Un ítem `own_stock` `failed` con unidades `reserved` no las reclama ninguna TTL (verificado: `releaseStockForOrder` filtra `o.status IN ('expired','cancelled')` — `src/features/checkout/lib/stock.ts:63-78` — y el único sweep expira `pending_payment` — `expire-order.ts:11-22,42-50`). La acción admin `releaseFailedItemStock(orderItemId, reason)` ejecuta `UPDATE stock_units SET status='void', order_item_id=NULL, reserved_until=NULL, void_reason=$2, updated_at=now() WHERE order_item_id=(SELECT id FROM order_items WHERE id=$1 AND fulfillment_status='failed' AND fulfillment_type='own_stock') AND status='reserved'` (guarded; 0 filas ⇒ `STOCK_UNITS_RELEASE_NOT_ALLOWED` 409) + `audit_log` `delivery.stock_released` + rate limit. **Nunca** pasa a `available`; **nunca** automática. |

## AC — Chat

| # | Criterio verificable |
|---|---|
| **AC-C1** | Un usuario autenticado crea una solicitud `general`; un segundo intento reutiliza la solicitud abierta (una sola `general` abierta por usuario). Crear una solicitud **no** escribe ninguna fila en `messages`. |
| **AC-C2** | Invitado crea `order_issue`/`manual_request` solo presentando el **token de acceso del pedido** desde `/pedido/[id]` (segmento; el Server Action lo recibe como argumento, nunca por query string); sin token o con token inválido → `CHAT_ORDER_ACCESS_DENIED` (403/404 sin filtrar existencia). El `guest_email` se copia de `orders.guest_email` (nunca del body). |
| **AC-C3** | Actuar o leer una solicitud ajena (usuario o invitado) → `CHAT_NOT_PARTICIPANT` (403); el admin sí puede. |
| **AC-C4** | `manual_request` sobre un ítem que no está `awaiting_manual` → `CHAT_TOPIC_INVALID` (422). |
| **AC-C5** | `general` sin sesión → `CHAT_GENERAL_REQUIRES_SESSION` (401); `order_issue` sobre pedido `completed` → permitido; `manual_request` sobre pedido `completed` → 422. |
| **AC-C6** | **Nota opcional:** `note` null o 1..280 tras trim + NFC; con etiqueta HTML (`<`/`>`), caracteres de control o > 280 → `CHAT_NOTE_INVALID` (422). Se guarda tal cual en `conversations.note` (texto plano, se renderiza como texto, nunca `dangerouslySetInnerHTML`). **No existe `body` libre ni el código `MESSAGE_BODY_INVALID`** en este módulo. |
| **AC-C7** | Rate limit por actor y por solicitud → `CHAT_RATE_LIMITED` (429 + `Retry-After`). |
| **AC-C8** | **Cierre determinístico (sin TTL):** la solicitud `open` pasa a `closed` con `closed_at` cuando (a) la entrega manual del ítem se completa, (b) el refund vinculado llega a `done|rejected`, o (c) el participante/admin ejecuta `close_request`. No hay barrido por inactividad ni `chat_auto_close_minutes`; el historial no se borra. |
| **AC-C9** | Actuar sobre una solicitud `closed` → `CHAT_CONVERSATION_CLOSED` (409). |
| **AC-C17** | **Cierre trazado (enmienda 6, corregida 2026-12-12).** Cada cierre escribe **dos** columnas de `conversations`: `closed_by` (**uuid, FK a `users`**, ya existente en `0001`, nullable) y `closed_by_type ∈ ('customer','admin','system')` (`0016`). `close_request` del **cliente** (comprador registrado o revendedor) ⇒ `closed_by_type='customer'` + `closed_by` = su `userId`; **invitado** por token ⇒ `closed_by_type='customer'` + `closed_by NULL` (no tiene `user_id`); **admin** ⇒ `closed_by_type='admin'` + `closed_by` = su `userId` **obligatorio** (`ck_conv_closed_by_admin`); `closeOnResolve` (entrega manual o refund resuelto) ⇒ `closed_by_type='system'` + `closed_by NULL`. Cada cierre **ejecuta** `audit_log` `chat.conversation_closed` con actor, id de conversación y vía (`participant\|admin\|system`), sin contenido de la nota ni datos internos; un cierre idempotente (ya cerrada) **no** duplica el evento. Test: cerrar como usuario/invitado/admin/sistema ⇒ fila audit con la vía correcta y `closed_by`/`closed_by_type` correctos; `admin` sin `closed_by` ⇒ rechazo del CHECK; repetir `close_request` ⇒ sin segunda fila. |
| **AC-C18** | **El cierre es terminal (enmienda 6).** No existe acción ni endpoint de reapertura: una solicitud `closed` jamás vuelve a `open` (ni manual ni automática). Una necesidad nueva crea una **nueva** conversación, sujeta a las reglas de unicidad de solicitudes abiertas (una `general` por usuario, una `order_issue` abierta por pedido, una `manual_request` abierta por ítem). UI: `/cuenta/soporte-garantias` y `/pedido/[id]` muestran el estado `cerrada` con aviso visible ("Solicitud cerrada") y **sin** acciones habilitadas; `/admin/conversaciones` muestra badge `cerrada` + quién cerró (`closed_by_type`; con `closed_by` cuando el actor es usuario/admin), sin motivo interno. Tests: cerrada ⇒ no reabre (no hay ruta de reopen; intento ⇒ `CHAT_CONVERSATION_CLOSED`); nueva `order_issue` sobre el mismo pedido tras cierre ⇒ permitida si no hay otra abierta; render de aviso en las tres superficies. |
| **AC-C10** | **Solicitud de reembolso por ítem (enmienda 3):** acción `refund_request` → `PaymentRefundPort.requestRefund` con `conversationId` + `orderItemId` (el usuario **elige el ítem** con botones tipados) + `reason` (nota ≤ 280), **sin** monto ni destino. Pagos **solo crea** `refunds.status='requested'` con `conversation_id` y `order_item_id` **obligatorio y perteneciente al pedido** (`REFUND_ITEM_NOT_IN_ORDER` si no): **no** acredita billetera, **no** escribe `wallet_ledger`, **no** marca `done`. Repetir la acción sobre el **mismo ítem y misma conversación** ⇒ devuelve el **mismo `refundId`** (idempotente, AC-R-02 de Pagos); una activa del **mismo ítem desde otra conversación** ⇒ `REFUND_ITEM_ALREADY_ACTIVE` (409); ítems distintos ⇒ solicitudes independientes (una activa **por ítem**, enmienda 3). Si Pagos responde `REFUND_ORDER_NOT_RELEASED` (pedido retenido o sin evaluación antifraude), el chat muestra un copy **genérico** —“No pudimos recibir la solicitud de reembolso de este pedido. Probá más tarde o escribinos por soporte.”— **sin** mencionar antifraude, retención ni revisión. El chat **nunca** acredita ni informa “reembolsado”. |
| **AC-C11** | Reembolso de invitado se registra como `destination='original_method'` (manual) y queda `requested`; **no** se crea crédito de billetera desde chat. La solicitud toma el correo de `orders.guest_email` (**obligatorio**, enmienda 3) y acepta un `guestWhatsapp` **opcional** E.164 (si falta, queda `NULL`). La aprobación manual del admin solo cambia el estado (AC-ORD-9 de Admin); la coordinación del dinero ocurre **fuera del sistema**. |
| **AC-C14** | **Contacto del invitado (enmienda 2).** `guestWhatsapp`: (a) solo se acepta si `orders.user_id IS NULL`; con usuario registrado → `VALIDATION_FAILED` y no se persiste; (b) se valida en servidor con `^\+[1-9][0-9]{7,14}$` (E.164) antes del INSERT; (c) se guarda en `refunds.guest_whatsapp`; (d) **no** aparece en DTO de cliente, logs, `audit_log` ni en la respuesta de la acción; (e) `purge_refund_guest_contact()` lo deja en `NULL` a los **30 días** de `status IN ('done','rejected')`. Test: mismo valor nunca en logs capturados; pasados 30 días el campo queda `NULL` y el resto de la fila intacta. |
| **AC-C12** | **Sin mensajes.** `messages` no recibe filas: no hay `body` libre, ni `kind='text'`, ni `kind='credential'`. La única entrada de texto es `conversations.note` (y su copia en `refunds.reason`), ≤ 280. |
| **AC-C15** | **Selección de ítem en la acción (enmienda 3).** El formulario de `refund_request` lista los ítems del pedido como **botones tipados** (`orderItemId` por botón; título snapshot + estado de entrega), sin entrada de texto para el ítem ni para el monto. La vista muestra el **estado por ítem** en texto simple (`solicitado / aprobado / completado / rechazado`), **sin** el motivo interno de rechazo (solo `audit_log`, Admin) y sin montos. Test: acción sin `orderItemId` ⇒ `VALIDATION_FAILED`; `orderItemId` de otro pedido ⇒ `REFUND_ITEM_NOT_IN_ORDER` sin filtrar; el DTO nunca contiene el motivo interno. |
| **AC-C16** | **Notificación de estado por outbox (enmienda 3 + cierre 2026-12-10).** Cada cambio de estado del reembolso (`requested` creado, `approved`, `done`, `rejected`) **encola** un job en `jobs` **en la misma TX** del cambio, `dedup_key='refund:<id>:<status>'`; el worker que consume `jobs` envía por el puerto **`TransactionalEmail`** de Checkout (plantilla `pagos.refund_state`). **Nunca** hay envío directo ni post-commit desde el caso de uso. Destinatario: email del usuario o `orders.guest_email`. El correo muestra el estado en texto simple, **sin** motivo interno de rechazo, **sin** montos del cliente y **sin** token de pedido (el hash no es reversible: redirige a `/pedido/recuperar`). Fallo del consumidor ⇒ `jobs` reintenta; la decisión no se revierte. Test: 1 job por transición (repetir no duplica), consumidor falso ⇒ 1 envío; el motivo interno no aparece en el payload. |
| **AC-C13** | **Ítem ya `delivered` ⇒ decisión de admin.** `requestRefund` sobre una conversación cuyo `order_item_id` tiene `order_items.fulfillment_status='delivered'` no resuelve dinero: crea la solicitud `requested` bajo `audit_log` `chat.refund.admin_required`; el chat responde “solicitud registrada, en revisión” sin prometer plazo ni destino. La decisión es **solo** del admin, igual que cualquier otra solicitud. |

## AC — Seguridad / datos / calidad

| # | Criterio verificable |
|---|---|
| **AC-S1** | Tick sin Bearer válido → 401 `INTERNAL_TICK_UNAUTHORIZED`; comparación timing-safe; nunca se loguea el secreto. |
| **AC-S2** | Dos ticks concurrentes: uno ejecuta (advisory lock), el otro retorna sin procesar. |
| **AC-S3** | Contenido entregado nunca aparece en logs, `audit_log`, ni en respuestas de listados admin. |
| **AC-S4** | Vista cliente: sesión dueña **o** token válido; cualquier otro acceso → `ORDER_ACCESS_DENIED`; respuesta `Cache-Control: no-store`. |
| **AC-S5** | Entradas validadas en el servidor en cada endpoint/action (Zod o equivalente ya usado); rol verificado por endpoint. |
| **AC-S6** | Rate limit en chat, creación de conversación y entrega manual admin. |
| **AC-S7** | `audit_log` de entrega manual incluye actor admin, `entity_type/id`, IP; **no** incluye credenciales ni `content_enc`. |
| **AC-S8** | **Retención: historial sin purga; contacto del invitado con purga acotada (enmienda 2).** El módulo de soporte no persiste texto libre ni credenciales: la única entrada es `conversations.note` y su copia en `refunds.reason` (≤ 280), que se retienen con el historial del pedido igual que `audit_log`/`deliveries`. Se **eliminan** `purge_expired_chat`, `chat_retention_days` y su función `SECURITY DEFINER` (enmienda 1h). La **única** purga es `purge_refund_guest_contact()`, que pone `refunds.guest_whatsapp = NULL` **30 días** después de `status IN ('done','rejected')`; no borra la fila ni toca `reason`, `guest_email`, notas ni `messages`. |
| **AC-S9** | **Token del pedido en el segmento de ruta (enmienda 2; headers corregidos en enmienda 3).** La ruta real es `/pedido/[id]` con el token opaco en el **segmento** (verificado: `src/app/(shop)/pedido/[id]/page.tsx:62-81`); **no** se usa `?t=` y **no** existen rutas de UI `/chat` ni `/chat/[id]` (el prefijo histórico `api/chat/**` es API, no ruta de UI). Los headers `Referrer-Policy: no-referrer` + `Cache-Control: no-store` los emite el **único** `src/proxy.ts` de **Storefront** (dueño del archivo, matcher `/pedido/:path*` en AC-SF-18 de `specs/storefront`); Entrega **no** implementa headers, **no** duplica el matcher y **no** agrega `headers()` en `next.config.ts`. Evidencia: el test HTTP de `specs/storefront` cubre HTML y RSC de `/pedido/:path*`; Entrega solo verifica que su página no pise los headers. No hay analytics/trackers ni `fetch` a terceros con la URL completa, y el token se **redacta del path** antes de cualquier log (nunca aparece completo). El invitado que actúa desde `/pedido/[id]` pasa el token al Server Action como argumento (no por query string) y se valida contra `access_token_hash`. |
| **AC-M1** | `0007_entrega_chat.sql` aplica y revierte limpio en `playnex_test` (gated); sin tocar `0001`/`0002` ni `schema.sql` canónico. |
| **AC-Q1** | Suite nivel 3 verde (integración con `playnex_test`) + mutation sobre descifrado, cifrado, entrega y transiciones. |
| **AC-Q2** | Errores RFC 9457 con `code` + `correlationId`; sin internals en `detail`. |
| **AC-Q3** | Cero `TODO`/stub/mocks en caminos reales; puertos sin implementación fallan tipado. |
| **AC-T1** | Pedido sin ítems entregables (`cancelled` desde antifraude) → release no-op, sin `completed` espurio. |
| **AC-T2** | Ítem `own_stock` con `quantity>1` entrega un solo `delivery` con N unidades (no N deliveries). |

## Requisitos de go-live

| # | Requisito |
|---|---|
| **GL-1** | **Ninguna variante `provider_*` (`provider_code`/`provider_topup`) habilitada hasta que Vemper cierre.** Hoy `v_variant_availability` **sí** puede devolver `is_available = true` para una variante `provider_*` habilitada: la rama `ELSE COALESCE(pv.is_active AND pv.missing_since IS NULL AND (pv.stock IS NULL OR pv.stock > 0), false)` (`db/migrations/0001_baseline.sql:724-741`, `LEFT JOIN provider_variants`) la marca disponible si el proveedor está activo — sin Vemper no hay quien entregue y el ítem terminaría `failed(PROVIDER_PORT_UNAVAILABLE)` con el cliente habiendo pagado. Verificación obligatoria en el preflight de apply y en el go-live: `SELECT id, name FROM product_variants WHERE fulfillment_type IN ('provider_code','provider_topup') AND is_enabled` debe devolver **0 filas**. El disable es operativo (Admin/Catálogo); esta fase no reescribe la vista (dueño Vemper) ni toca datos. |

## Diferidos (máximo 3)

| # | Ítem | Fase dueña | Disparador |
|---|---|---|---|
| 1 | Implementación real de `ProviderFulfillmentPort` (Vemper) | Vemper | Credenciales + API verificada (`Q-VEMPER-FULFILLMENT-API`) |
| 2 | Entrada de cron **única** de ops: un script que llama en secuencia a los ticks (pagos, antifraude, `fulfillment-tick`, `vemper-sync`, `vemper-tick`, checkout); cada endpoint conserva su advisory lock | ops/deploy | Go-live del cron (la ruta + secreto sí son Must) |

Sin más diferidos. El anterior #3 (cifrado de `messages.kind='credential'`) **desaparece**: no hay mensajes ni credenciales en el módulo de soporte. Ninguno bloquea un camino crítico.

## Preguntas abiertas / NO VERIFICADO (se documentan, no bloquean specs)

| ID | Pregunta | Estado | Dueño |
|---|---|---|---|
| `Q-KEYRING-KEY-SOURCE` | Origen de la clave AES-256. **RESUELTA por diseño**: cargador server-only único que lee `PLAYNEX_DATA_KEYRING` como **keyring con byte de versión de clave** (una clave distinta por tienda); jamás en BD ni en logs; **Unidad 0** de `tasks.md`. La clave real la aporta el usuario | **RESUELTA (diseño)** | Entrega/U0 (sin clave → `own_stock` falla tipado + alerta) |
| `Q-STOCK-PAYLOAD-SHAPE` | Shape JSON de `stock_units.payload_enc` | **CERRADA (vista)** — Admin D2 `{v:1,fields[]}`; Entrega aplana en vista y hace **passthrough** del blob (no valida/reescribe) | Admin produce; Entrega consume |
| `Q-ENTREGA-FLATTEN-EXPORT` | Path importable de `flattenForView` | **CERRADA** — `src/features/entrega/domain/content-envelope.ts` (`server-only`) | Entrega (Cuenta importa) |
| `Q-VEMPER-FULFILLMENT-API` | Endpoints/payloads/semántica de Vemper | **NO VERIFICADO** | Vemper |
| `Q-PROVIDER-SETTLEMENT` | Pago al proveedor y política de reintento definitivo | **NO VERIFICADO** | Pagos/Vemper |
| `Q-CHECKOUT-ORDER-ISSUE-INDEX` | Si `0004` crea “unique order_issue open” | **NO VERIFICADO** | Checkout (apply coordina) |
| `Q-REFUND-APPROVAL-OWNER` | **¿Quién aprueba un `refunds.status='requested'`?** **RESUELTA (DEV, enmienda 1h):** decide el **admin** en la cola de solicitudes de Admin (sección ORD); la ejecución del dinero queda en Pagos (`approveRefundRequest`/`rejectRefundRequest`). El chat solo crea `requested` | **RESUELTA (DEV)** | Admin (superficie) + Pagos (ejecución) |
| `Q-REFUND-GUEST-CONTACT` | **¿Cómo se contacta al invitado** para coordinar el reembolso `original_method`? **RESUELTA (DEV, enmienda 2):** correo del pedido (`orders.guest_email` → `conversations.guest_email`) + **WhatsApp opcional** capturado en el formulario de solicitud (E.164, no logueado, visible solo Admin ORD, purgado a los **30 días** del estado terminal). El reembolso se coordina fuera del sistema | **RESUELTA (DEV)** | Entrega/Chat (captura) + Admin ORD (visualización) |
| `NV-PAG-REFUND-APPROVE` | `approveRefundRequest`/`rejectRefundRequest` **no existen** en `src/features/payments` (hay `createRefund`, que inserta una fila nueva y acredita, y `adminMarkRefundDone`, que solo usan los tests). Sin ellos, la decisión del admin no se puede ejecutar | **NO VERIFICADO — depende de Pagos** | Pagos (apply) |

## Reconciliaciones (documentadas; no se editan specs vecinas)

1. **Pagos `Q-GUEST-REFUND` + decisión 1h**: esta fase fija la decisión del DEV — invitado ⇒ `original_method` **manual**, toda solicitud nace `status='requested'` y **decide el admin** (Admin ORD). Pagos debe exponer (a) una entrada que **no** acredite al solicitar (hoy `createRefund` acredita `done` + `wallet_ledger` para pedidos con usuario: `src/features/payments/lib/refunds.ts:57-100`) y (b) `approveRefundRequest`/`rejectRefundRequest` que operen sobre la fila `requested` existente (`NV-PAG-REFUND-APPROVE`).
2. **Checkout “unique order_issue open”**: si `0004` ya lo crea, `0007` no lo duplica (se usa `IF NOT EXISTS` y se verifica en apply).
3. **`sdd.paths.json`**: faltan `**/features/entrega/**` y `**/features/chat/**` como señales; se agregan en apply (no se edita config en SOLO SPECS). El gate igual se dispara por `db/migrations/**` y `**/app/api/v*/**`.
4. **`messages` queda sin uso**: la tabla existe en `0001` y **no se borra** (prohibido destructivo). No se lee, no se escribe y no se le otorgan grants nuevos; ver design §4 bis y §13 (P10).
5. **Token del pedido / rutas (enmienda 2):** la ruta real es `/pedido/[id]` y el **segmento** es el token (`src/app/(shop)/pedido/[id]/page.tsx:62-81`). Se elimina `?t=` de la spec y **no** se crean `/chat` ni `/chat/[id]`: la UI de solicitudes vive en `/cuenta/soporte-garantias` (registrado) y `/pedido/[id]` (invitado). Los headers de `/pedido/:path*` los emite `src/proxy.ts` de **Storefront** (enmienda 3); Entrega no toca `next.config.ts`.
6. **Contacto del invitado (enmienda 2):** se reintroduce **una sola** función `SECURITY DEFINER` (`purge_refund_guest_contact`) para purgar `refunds.guest_whatsapp`, decisión explícita del DEV. No reabre `purge_expired_chat`, `chat_retention_days` ni la purga de notas/historial (siguen eliminadas por 1h).
7. **Contacto del admin (enmienda 2):** `store_settings.support_email`/`support_whatsapp` son **propiedad de Admin CFG** (edición); esta fase solo los **lee** en `/pedido/[id]` y `/soporte`. `/soporte` no tenía spec dueña (mock de `data/support.ts`); la enmienda 2 asigna aquí el bloque de lectura, sin rediseño.

## Criterios de verificación de la fase

- `npm run sdd:verify` / `npm run sdd:arch` sin violaciones nuevas en apply.
- `npm run test:unit` + suite nueva de entrega/chat en `playnex_test` (gated).
- `npm run test:keyring` sigue verde (contrato de blob intacto).
- Mutation: score de mutantes en los módulos marcados en `tasks.md`.

---

📚 Referencias: `explore.md`, `specs/antifraude/{spec,design}.md`, `specs/pagos/{spec,design}.md`, `specs/checkout/design.md`, `specs/catalogo/{spec,design}.md`, `database/SKILL.md` (schema), `error-contract`, `jobs-scheduling`, `mutation-testing`, `test-infra`, `nextjs-reference`, `frontend-layers`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-12 sha256:a6e58e732dbb
