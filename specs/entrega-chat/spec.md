# Spec — Entrega + Chat (PlayNexStore)

> **Estado aprobación: PENDIENTE DEV** · Fecha: 2026-12-03 · Gate **sin sellar**.
> Explore: `explore.md` · Design: `design.md` · Tasks: `tasks.md` · Migración reservada: **`0007_entrega_chat.sql`** (aditiva y mínima).
> Obedece `.cursor` completo. Lo que el repo diga gana sobre estas specs (`schema.sql`, `db/migrations/`, `src/`).

## ⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)

- Consumidor `order.release` + tick dedicado → **nuevo, nivel 3**.
- `own_stock`: descifrado `payload_enc` → cifrado `content_enc` → entrega única → **nivel 3 + mutation**.
- `manual_chat`: `awaiting_manual` + entrega admin + `audit_log` + alerta → **nivel 3** (authz/audit).
- `provider_*`: `ProviderFulfillmentPort` sin implementación activa → **fallo tipado**, jamás fingir entrega.
- Máquina `paid → fulfilling → completed` + `needs_attention` → **nivel 3 + mutation** (transiciones).
- Vista cliente de contenido entregado (sesión dueña o token) → **nivel 3** (IDOR/BOLA) + DTO allowlist.
- Chat: conversaciones/mensajes/token invitado/rate limit/auto-cierre → **nivel 3 + mutation** (authz).
- Reembolso desde chat = **puerto a Pagos**; el chat no calcula dinero.

## Problema

El baseline tiene el modelo (`deliveries`, `conversations`, `messages`, `refunds`, `jobs`, `stock_units`) pero **no existe código de entrega ni de chat**: no hay consumidor de `order.release`, no hay tick, no hay puerto de proveedor, no hay backend de soporte y las pantallas viven sobre `data/*` mock.

Sin Entrega, un pedido pagado y liberado por Antifraude **nunca se entrega**. Sin Chat, el soporte de un `manual_chat` no tiene canal dentro de la tienda y no hay ruta para coordinar un reembolso.

## Outcome

1. Todo `order.release` se consume **una sola vez** y deja el pedido en `fulfilling` (o `completed` si todo terminó), sin doble entrega.
2. `own_stock`: se descifra el stock reservado, se entrega **exactamente** lo reservado y el cliente lo ve con sesión dueña o token del pedido.
3. `manual_chat`: el ítem queda `awaiting_manual`, el admin entrega con `delivered_by` + `audit_log`, y a los 15–30 min sin conversación se alerta.
4. `provider_*`: se invoca el puerto; sin implementación activa el ítem queda `failed` **tipado** y alertado, nunca se finge entrega.
5. Chat de soporte funcional (texto), con autorización por participante, rate limit y auto-cierre.
6. Reembolsos/cancelaciones se coordinan en el chat y **se ejecutan** invocando el servicio de reembolso de Pagos (`refunds.conversation_id`).

## Scope (MoSCoW)

### Must — Entrega

| Slice | Qué |
|---|---|
| **E0** | Migración `0007_entrega_chat.sql` aditiva: settings de alerta/auto-cierre/retención, índices de conversación y de cola de atención, función de purga de chat (retención operativa documentada). Sin `DROP` ni cambios a línea base |
| **E1** | Consumidor `fulfillment/order.release` + tick **dedicado** `POST /api/internal/jobs/fulfillment-tick` (Bearer `CRON_SECRET` timing-safe, advisory lock propio, lote acotado, idempotente, observable) |
| **E2** | `own_stock`: reclamar ítem, descifrar `payload_enc` con keyring, escribir **un** `deliveries.content_enc` cifrado con la cantidad exacta, marcar unidades `delivered`; si falta stock → `failed` tipado sin entrega parcial |
| **E3** | `manual_chat` → `awaiting_manual`; entrega manual admin con `delivered_by` obligatorio (sesión servidor), `audit_log` sin contenido; alerta de `awaiting_manual` sin conversación tras `manual_fulfillment_alert_minutes` |
| **E4** | `provider_code`/`provider_topup`: puerto `ProviderFulfillmentPort` (dueño: esta fase). Entrega **inserta el intent** `provider_orders(pending)`; **Vemper** ejecuta `fulfill` (llamada HTTP **fuera** de TX) y actualiza el estado. Sin implementación activa → `failed` tipado (`PROVIDER_PORT_UNAVAILABLE`) + alerta |
| **E5** | Transiciones `paid → fulfilling → completed` (todos los ítems `delivered|cancelled` y al menos uno `delivered`); `needs_attention=true` ante fallo (monótono) |
| **E6** | Vista cliente: contenido entregado visible solo con **sesión dueña** o **token de acceso del pedido**; DTO allowlist; sin logs; `no-store` |
| **E7** | Cola de fallos de entrega **separada** de la cola antifraude y de la señal de Pagos: deriva de `order_items.fulfillment_status='failed'` + `failure_reason` + `needs_attention` |

### Must — Chat

| Slice | Qué |
|---|---|
| **C1** | Backend de conversaciones/mensajes: crear, listar propias, leer mensajes desde cursor, enviar, cerrar. Autorización por participante (usuario dueño, invitado por token, admin) |
| **C2** | Validación de entrada servidor (body 1..4000, trim, tema válido) y rate limit por conversación y por actor |
| **C3** | Reglas de tema: `manual_request` solo con `order_item_id` en `awaiting_manual`; `order_issue` requiere prueba de acceso al pedido; `general` requiere sesión y **una sola abierta por usuario** |
| **C4** | Auto-cierre por inactividad (`chat_auto_close_minutes`) en el tick; mensaje `system` de cierre |
| **C5** | Reembolso/cancelación: el chat **solicita** vía `PaymentRefundPort` (sin lógica de dinero); Pagos decide monto/destino y escribe `refunds.conversation_id`. Invitado ⇒ `original_method` manual |
| **C6** | UI cliente y admin cableadas sobre los componentes existentes, con conformidad visual (tokens, 5 estados, accesibilidad AA) |

### Must — calidad / seguridad (transversal)

- Errores **RFC 9457** en todo Route Handler y shape `{code, correlationId}` en Actions.
- Rate limit en chat, entrega manual admin y creación de conversaciones; tick autenticado.
- Logging de seguridad: authz denegada, entrega manual, solicitud de reembolso, fallo de tick auth (sin contenido, sin tokens).
- Camino crítico (entrega, descifrado, transiciones, authz de chat) → **nivel 3 + mutation**.
- Retención definida y ejecutable (purga de chat).
- Prohibidos TODO, stubs y mocks de producción en caminos reales.

### Should

- Inbox admin de conversaciones con paginación y filtro por estado.
- Badge derivado de "entrega manual vencida" en la cola admin.
- Registro `audit_log` de transiciones de estado del pedido con `via` del release.
- Métricas/logs de tick (inicio/fin/duración/ítems/correlationId).

### Won't (explícito, no diferido)

- Implementar el adapter real de Vemper (fase Vemper; aquí solo el puerto).
- Mailer/notificaciones externas (no hay proveedor verificado; no se inventa).
- Chat con adjuntos, imágenes o audio (solo texto).
- SSE / WebSocket.
- Mostrar credenciales entregadas en el panel admin (solo estado y metadata).
- Lógica de dinero en chat (montos, saldos, conciliación).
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

### 2. `ProviderFulfillmentPort` (salida de esta fase)

```ts
type ProviderFulfillmentRequest = {
  orderItemId: string; orderId: string;
  providerVariantId: string; externalPriceId: string;
  quantity: number; inputData: Record<string, unknown>;
  idempotencyKey: string;      // "<order_item_id>-<attempt_no>"
  correlationId: string;
};
type ProviderFulfillmentResult =
  | { kind: "delivered"; content: unknown; externalOrderId: string | null; costTotalUsd: string | null }
  | { kind: "pending"; externalOrderId: string | null }
  | { kind: "failed"; code: string; retryable: boolean };
interface ProviderFulfillmentPort {
  isAvailable(): boolean;
  fulfill(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
}
```

- La **implementación real** es de la fase Vemper. Esta fase es **dueña del contrato**; Vemper lo implementa tal cual.
- **Entrega no ejecuta `fulfill`**: en su TX-Release inserta el intent `provider_orders(status='pending', idempotency_key='<order_item_id>-<attempt_no>')`. La **ejecución** (llamada HTTP, siempre **fuera** de TX) es de Vemper (`vemper-tick`), que actualiza `processing/completed/failed/unknown` y reintenta con la misma `idempotency_key`.
- Al `completed`, Vemper invoca `completeProviderDelivery(...)` (de esta fase), que escribe `deliveries` + `orders` + ítem `delivered`.
- El shape real de la API Vemper es **NO VERIFICADO** (`Q-VEMPER-FULFILLMENT-API`).

### 3. `PaymentRefundPort` (salida hacia Pagos)

```ts
type RefundRequestInput = {
  conversationId: string; orderId: string; orderItemId?: string;
  reason: string; requestedByUserId: string | null;
};
type RefundRequestResult =
  | { kind: "requested"; refundId: string }
  | { kind: "rejected"; code: string };
interface PaymentRefundPort { requestRefund(input: RefundRequestInput): Promise<RefundRequestResult>; }
```

- El chat **no** envía montos ni destino: los resuelve Pagos contra `orders`/`payments` (servidor).
- La implementación vive en la fase Pagos. Chat solo depende del puerto.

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

Nunca incluye: `failure_reason`, `payload_enc`, `content_enc`, `cost_*`, ids internos de `stock_units`, `access_token_hash`.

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

## AC — Chat

| # | Criterio verificable |
|---|---|
| **AC-C1** | Un usuario autenticado crea `general`; un segundo intento reutiliza la conversación abierta (una sola `general` abierta por usuario). |
| **AC-C2** | Invitado crea `order_issue`/`manual_request` solo presentando el **token de acceso del pedido**; sin token o con token inválido → `CHAT_ORDER_ACCESS_DENIED` (403/404 sin filtrar existencia). |
| **AC-C3** | Leer/enviar en una conversación ajena (usuario o invitado) → `CHAT_NOT_PARTICIPANT` (403); el admin sí puede. |
| **AC-C4** | `manual_request` sobre un ítem que no está `awaiting_manual` → `CHAT_TOPIC_INVALID` (422). |
| **AC-C5** | `general` sin sesión → `CHAT_GENERAL_REQUIRES_SESSION` (401); `order_issue` sobre pedido `completed` → permitido; `manual_request` sobre pedido `completed` → 422. |
| **AC-C6** | Mensaje vacío/solo espacios o > 4000 → `MESSAGE_BODY_INVALID` (422); se guarda trim y `sender_type` correcto. |
| **AC-C7** | Rate limit por conversación y por actor → `CHAT_RATE_LIMITED` (429 + `Retry-After`). |
| **AC-C8** | Conversación `open` sin actividad > `chat_auto_close_minutes` → `closed` con `closed_at`, mensaje `system` y sin borrar historial. |
| **AC-C9** | Enviar a conversación `closed` → `CHAT_CONVERSATION_CLOSED` (409). |
| **AC-C10** | Solicitud de reembolso: el chat llama `PaymentRefundPort` con `conversationId` + `reason`; **no** envía monto; Pagos escribe `refunds.conversation_id`. |
| **AC-C11** | Reembolso de invitado se registra como `destination='original_method'` (manual); **no** se crea crédito de billetera desde chat. |
| **AC-C12** | Mensajes se guardan en texto plano (`kind='text'`), `kind='credential'` queda reservado y no se cifra todavía (diferido #3). |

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
| **AC-S8** | `purge_expired_chat` es **retención operativa documentada** (excepción explícita a "nada se borra"; justificación: credenciales en texto plano en `messages.body`); respeta `chat_retention_days` y **excluye** conversaciones con `refunds` (rastro financiero). |
| **AC-M1** | `0007_entrega_chat.sql` aplica y revierte limpio en `playnex_test` (gated); sin tocar `0001`/`0002` ni `schema.sql` canónico. |
| **AC-Q1** | Suite nivel 3 verde (integración con `playnex_test`) + mutation sobre descifrado, cifrado, entrega y transiciones. |
| **AC-Q2** | Errores RFC 9457 con `code` + `correlationId`; sin internals en `detail`. |
| **AC-Q3** | Cero `TODO`/stub/mocks en caminos reales; puertos sin implementación fallan tipado. |
| **AC-T1** | Pedido sin ítems entregables (`cancelled` desde antifraude) → release no-op, sin `completed` espurio. |
| **AC-T2** | Ítem `own_stock` con `quantity>1` entrega un solo `delivery` con N unidades (no N deliveries). |

## Diferidos (máximo 3)

| # | Ítem | Fase dueña | Disparador |
|---|---|---|---|
| 1 | Implementación real de `ProviderFulfillmentPort` (Vemper) | Vemper | Credenciales + API verificada (`Q-VEMPER-FULFILLMENT-API`) |
| 2 | Entrada de cron **única** de ops: un script que llama en secuencia a los ticks (pagos, antifraude, `fulfillment-tick`, `vemper-sync`, `vemper-tick`, checkout); cada endpoint conserva su advisory lock | ops/deploy | Go-live del cron (la ruta + secreto sí son Must) |
| 3 | Cifrado en reposo de `messages.kind='credential'` | Chat (post-launch) | Revisión de seguridad post-lanzamiento; hoy texto plano es decisión aceptada |

Sin más diferidos. Ninguno bloquea un camino crítico.

## Preguntas abiertas / NO VERIFICADO (se documentan, no bloquean specs)

| ID | Pregunta | Estado | Dueño |
|---|---|---|---|
| `Q-KEYRING-KEY-SOURCE` | Origen de la clave AES-256. **RESUELTA por diseño**: cargador server-only único que lee `PLAYNEX_DATA_KEYRING` como **keyring con byte de versión de clave** (una clave distinta por tienda); jamás en BD ni en logs; **Unidad 0** de `tasks.md`. La clave real la aporta el usuario | **RESUELTA (diseño)** | Entrega/U0 (sin clave → `own_stock` falla tipado + alerta) |
| `Q-STOCK-PAYLOAD-SHAPE` | Shape JSON de `stock_units.payload_enc` | **CERRADA (vista)** — Admin D2 `{v:1,fields[]}`; Entrega aplana en vista y hace **passthrough** del blob (no valida/reescribe) | Admin produce; Entrega consume |
| `Q-ENTREGA-FLATTEN-EXPORT` | Path importable de `flattenForView` | **CERRADA** — `src/features/entrega/domain/content-envelope.ts` (`server-only`) | Entrega (Cuenta importa) |
| `Q-VEMPER-FULFILLMENT-API` | Endpoints/payloads/semántica de Vemper | **NO VERIFICADO** | Vemper |
| `Q-PROVIDER-SETTLEMENT` | Pago al proveedor y política de reintento definitivo | **NO VERIFICADO** | Pagos/Vemper |
| `Q-CHECKOUT-ORDER-ISSUE-INDEX` | Si `0004` crea “unique order_issue open” | **NO VERIFICADO** | Checkout (apply coordina) |

## Reconciliaciones (documentadas; no se editan specs vecinas)

1. **Pagos `Q-GUEST-REFUND`**: esta fase fija la decisión del DEV — invitado ⇒ `original_method` **manual**. Pagos debe implementar esa rama en su servicio de reembolso.
2. **Checkout “unique order_issue open”**: si `0004` ya lo crea, `0007` no lo duplica (se usa `IF NOT EXISTS` y se verifica en apply).
3. **`sdd.paths.json`**: faltan `**/features/entrega/**` y `**/features/chat/**` como señales; se agregan en apply (no se edita config en SOLO SPECS). El gate igual se dispara por `db/migrations/**` y `**/app/api/v*/**`.

## Criterios de verificación de la fase

- `npm run sdd:verify` / `npm run sdd:arch` sin violaciones nuevas en apply.
- `npm run test:unit` + suite nueva de entrega/chat en `playnex_test` (gated).
- `npm run test:keyring` sigue verde (contrato de blob intacto).
- Mutation: score de mutantes en los módulos marcados en `tasks.md`.

---

📚 Referencias: `explore.md`, `specs/antifraude/{spec,design}.md`, `specs/pagos/{spec,design}.md`, `specs/checkout/design.md`, `specs/catalogo/{spec,design}.md`, `database/SKILL.md` (schema), `error-contract`, `jobs-scheduling`, `mutation-testing`, `test-infra`, `nextjs-reference`, `frontend-layers`.
