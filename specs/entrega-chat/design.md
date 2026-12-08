# Design — Entrega + Chat (PlayNexStore)

> Feature: `entrega-chat` · Fecha: 2026-12-03 · **Aprobación DEV: PENDIENTE** · Gate **sin sellar**
> Fuentes: `explore.md` + `spec.md` + `db/migrations/{0001,0002}` + `specs/{antifraude,pagos,checkout,catalogo,acceso}` + `src/` + `data/`.
> Propose embebido en §1 (opciones + elección). Riesgo **ALTO** → plan escalonado con rollback por paso.

---

## 1. Enfoque

| Opción | Descripción | Por qué |
|---|---|---|
| **A — Tick dedicado + puertos + estado en tablas existentes (elegida)** | Consumir `fulfillment/order.release` en `fulfillment-tick`; entregar por tipo; chat sobre `conversations/messages`; reembolso por puerto a Pagos | No toca contratos ajenos; usa el modelo ya aplicado; separa fallos; permite exactly-once con unique indexes |
| B — Extender el tick de Antifraude | Un solo worker para `fraud` + `fulfillment` | Mezcla dominios y presupuestos; un fallo de proveedor frena el gate antifraude |
| C — Extender el tick de Pagos | Reusar `/jobs/tick` | Rompe el contrato Pagos (“no consume `post_payment`” y no es su dominio) |
| D — Cola externa (pg-boss/BullMQ) | Worker dedicado con librería | Añade runtime/observabilidad sin necesidad medida; `jobs` ya existe y alcanza |
| E — SSE para chat | Stream servidor → cliente | Costo operativo en 2 vCPU y detrás de Traefik; ver §4.5 |

**Escalonado (rollback = revertir la unidad; dump antes de cualquier `down` con datos):**

1. Migración `0007` + settings/índices/purga.
2. Dominio puro (plan de entrega, máquina de estados, envelope, política de acceso).
3. Consumidor + tick (sin proveedor) + `own_stock` + `manual_chat`.
4. Entrega manual admin + audit + alerta de vencido.
5. Vista cliente + DTO allowlist.
6. Chat backend (conversaciones, mensajes, token, rate limit, auto-cierre).
7. Reembolso por puerto + UI cliente/admin.
8. Mutation + suite nivel 3 + verify.

---

## 2. Decisiones obligatorias (justificadas)

### 2.1 Tick compartido vs dedicado → **DEDICADO**

- `POST /api/internal/jobs/fulfillment-tick`, `Authorization: Bearer <CRON_SECRET>` (comparación `timingSafeEqual` con chequeo de longitud), advisory lock **propio**.
- Motivo: (a) Antifraude fija por contrato que su tick **no** consume `fulfillment`; (b) Pagos fija que su tick **no** consume `post_payment`; (c) el presupuesto del tick de entrega es distinto (descifrado/cifrado local y escritura de entregas, sin llamadas externas); (d) separar el dominio de entrega del gate de fraude y del cobro.
- Presupuesto: lote de **≤ 5 pedidos** y **≤ 20 queries base** por corrida, **≤ 25 s**; si el lote excede, corta y deja el resto para el próximo tick. `statement_timeout` global = 15 s.

### 2.2 `order.release` duplicado → **no-op idempotente por ítem**

- `uq_jobs_dedup` solo cubre `pending|processing`; un job `done` puede repetirse. Por eso la idempotencia **no** se apoya solo en el dedup del job:
  1. `SELECT ... FROM orders WHERE id=$1 FOR UPDATE`; si `status ∉ {paid, fulfilling}` → no-op (job `done`).
  2. Por ítem: *claim* con `UPDATE ... WHERE fulfillment_status IN ('pending','reserved') RETURNING` — 0 filas ⇒ ya es terminal ⇒ no-op.
  3. `deliveries` tiene `UNIQUE (order_item_id) WHERE status='delivered'` como red final.
- Resultado: reprocesar no duplica entregas, no re-alerta y no re-notifica.

### 2.3 Chat sobre un pedido `completed` → **permitido con restricción de tema**

| Tema | Pedido `completed` | Motivo |
|---|---|---|
| `order_issue` | **Permitido** | El cliente puede necesitar soporte post-entrega |
| `general` | **Permitido** (requiere sesión) | Soporte general no depende del pedido |
| `manual_request` | **Rechazado** (`CHAT_TOPIC_INVALID`) | Ya no hay ítem `awaiting_manual` que solicitar |

Además, `manual_request` exige `order_item_id` con `fulfillment_status='awaiting_manual'` y que el ítem pertenezca al pedido.

### 2.4 Stock `reserved` si el pedido se rechaza en Antifraude → **`releaseStockForOrder` (dueño: Checkout)**

- Contrato del puerto (lo consume Antifraude en la misma TX de `paid→cancelled`):
  ```ts
  interface StockReleasePort {
    releaseForOrder(orderId: string): Promise<{ released: number }>;
    // UPDATE stock_units SET status='available', order_item_id=NULL, reserved_until=NULL
    //  WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=$1) AND status='reserved'
  }
  ```
- **Entrega no recibe `order.release` en un rechazo** (Antifraude no lo emite). Si llegara un release espurio sobre `cancelled` → no-op + `audit_log`.
- **Fallo propio de Entrega en `own_stock`** (blob corrupto / faltan unidades): **no** libera las unidades (liberarlas podría revender stock ilegible o duplicar venta). Las deja `reserved` atadas al `order_item`, marca el ítem `failed` y alerta.
  - **Corrección D-STOCK-PAID (enmienda 2026-12-08):** ninguna TTL las reclama. Verificado en repo: `releaseStockForOrder` solo libera con `o.status IN ('expired','cancelled')` (`src/features/checkout/lib/stock.ts:63-78`) y el único sweep de expiración transiciona `pending_payment → expired` (`src/features/checkout/lib/expire-order.ts:11-22,42-50`); no hay ningún barrido sobre `stock_units.reserved_until` en `src/` (grep: solo `stock.ts` escribe esa columna). Un pedido `paid` con ítem `failed` **no** cae en ninguno de esos caminos ⇒ las unidades quedan `reserved` para siempre.
  - **Dueño de la liberación = Entrega, por acción admin explícita (AC-E17, §6.8):** `releaseFailedItemStock` pasa `reserved → void` con motivo (nunca a `available`, para no revender contenido ilegible). No es automática ni por tiempo. La alternativa (reutilizar) es el reintento admin (AC-E16): si el stock se re-importó o el blob se corrigió, el ítem vuelve a `pending` y esas mismas unidades se reservan/entregan en el release siguiente.
  - **Nunca** hay doble liberación: liberación guardada por `status='reserved'` + `order_item_id`; las unidades `delivered` nunca vuelven; `void` exige limpiar `order_item_id` (CHECK de baseline).

### 2.5 SSE vs polling → **polling 5 s con backoff**

Costo estimado en el host (2 vCPU, API + Postgres + jobs en la misma máquina):

| Modelo | Conexiones | Queries/s a 30 chats abiertos | Riesgo |
|---|---|---|---|
| Polling 5 s | 0 persistentes | ~6 req/s × 2–3 queries ≈ **12–18 q/s** (índice `(conversation_id, created_at)`, `LIMIT 50`, `after` cursor) | Bajo; picos controlables por rate limit |
| SSE | 1 conexión persistente por chat (fd + memoria) + heartbeat por timeout de Traefik (~15–30 s) | ~0 en reposo, pero **broadcast** requiere bus (memoria en 1 réplica; `LISTEN/NOTIFY`/Redis al escalar) | Conexiones colgadas tras deploy; latencia del event loop comparte 2 vCPU con checkout |

- **Decisión:** polling 5 s (alinea el precedente de estado de pedido), con (a) backoff a 30 s con pestaña oculta (`document.hidden`), (b) stop al cerrar la conversación, (c) `after=<lastMessageId>` + `LIMIT 50`, (d) rate limit por conversación.
- **Revisar (ADR)** si se superan ~200 conversaciones concurrentes o aparece una segunda réplica.

---

## 3. Capas y paths

```
src/features/entrega/
  domain/            # puro: sin pg/next
    types.ts
    delivery-plan.ts        # qué hacer por fulfillment_type
    order-state.ts          # paid→fulfilling→completed + attention
    content-envelope.ts     # envelope v1 + flattenForView (server-only export; D2 + passthrough)
    errors.ts
  application/
    consume-release.ts      # orquesta TX-Release + llamadas fuera de TX
    deliver-own-stock.ts
    mark-awaiting-manual.ts
    complete-provider-delivery.ts
    deliver-manual.ts       # acción admin
    alert-stale-manual.ts
    get-order-delivery-view.ts
  data/
    orders.ts  order-items.ts  stock-units.ts  deliveries.ts
    provider-orders.ts  jobs.ts  settings.ts  audit.ts
  ports/
    provider-fulfillment-port.ts
  infra/
    keyring.ts              # wrapper server-only: consume el cargador único (ver abajo)
    advisory-lock.ts
    tick.ts
  actions/
    deliver-manual-item.ts  # Server Action admin
app/api/internal/jobs/fulfillment-tick/route.ts

src/features/chat/
  domain/  types.ts  access-policy.ts  topic-policy.ts  message-policy.ts  errors.ts
  application/
    create-conversation.ts  list-conversations.ts  list-messages.ts
    post-message.ts  close-conversation.ts  auto-close.ts
    request-refund.ts  get-conversation.ts
  data/ conversations.ts  messages.ts  refunds.ts
  ports/ payment-refund-port.ts
app/api/chat/conversations/route.ts
app/api/chat/conversations/[id]/messages/route.ts
app/api/chat/conversations/[id]/close/route.ts
app/api/chat/conversations/[id]/refund-requests/route.ts
app/(shop)/chat/page.tsx
app/(shop)/chat/[id]/page.tsx
app/(admin)/admin/conversaciones/page.tsx
```

Dependencias hacia adentro: `app` → `application` → `domain | data | ports`. `domain` **no** importa `pg`, `next/*`, `server-only`. `infra/keyring` sí es `server-only`.

**Regla de no-import:** `features/chat` **no** importa `features/pagos` ni `features/checkout`; solo su puerto. `features/entrega` no importa adapters de proveedor.

### 3.1 Keyring (Unidad 0 — `Q-KEYRING-KEY-SOURCE` resuelto por diseño)

- **Un único cargador server-only** (`src/lib/crypto/data-keyring.ts`, `import "server-only"`) es la **única** puerta a la clave; ningún otro módulo lee `PLAYNEX_DATA_KEYRING`.
- Lee `PLAYNEX_DATA_KEYRING` como **keyring**: un **byte de versión de clave** + las claves (una distinta por tienda). No se acepta la clave en BD, en `store_settings` ni en query string.
- Nunca se loguea el valor, ni va en errores, `audit_log`, `deliveries` ni `messages`.
- API tipada: `getActiveKey(): Buffer`, `getKeyByVersion(v): Buffer`. `infra/keyring.ts` la usa con `encodeKeyringBlob`/`decodeKeyringBlob` (formato de `scripts/keyring-blob.mjs`, sin reimplementar AES).
- **Sin clave o clave inválida** ⇒ error tipado (`CONFIG_MISSING`/`KEYRING_INVALID`). **Semántica obligatoria (AC-E15):** es un fallo de **configuración**, no de datos ⇒ la TX-Release hace ROLLBACK y **ningún ítem** se marca `failed`; el job queda `pending` con backoff y, al agotar `max_attempts`, `dead` + alerta. **Jamás** se finge entrega ni se genera una clave en código.
- **La clave real la aporta/rota el usuario** (Dokploy/`.env.local`); el agente no la genera ni la escribe. El layout exacto y la rotación los define el usuario (operativo **NO VERIFICADO**, no se inventa).

---

## 4. Migración `0007_entrega_chat.sql` (aditiva, mínima)

> ¿Hace falta? **Sí, pero chica.** El modelo de tablas ya existe; faltan 3 settings, 5 índices y 1 función de purga. Sin `0007` no hay alerta configurable, ni unicidad de conversaciones, ni retención ejecutable.

```sql
-- migrate:up

BEGIN;

ALTER TABLE store_settings
  ADD COLUMN manual_fulfillment_alert_minutes integer NOT NULL DEFAULT 20
    CHECK (manual_fulfillment_alert_minutes BETWEEN 15 AND 30),
  ADD COLUMN chat_auto_close_minutes integer NOT NULL DEFAULT 1440
    CHECK (chat_auto_close_minutes > 0),
  ADD COLUMN chat_retention_days integer NOT NULL DEFAULT 365
    CHECK (chat_retention_days >= 90);

-- Una sola conversación general abierta por usuario
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_general_user
  ON conversations (user_id)
  WHERE status = 'open' AND topic = 'general' AND user_id IS NOT NULL;

-- Una sola conversación abierta por pedido / por ítem manual
-- (IF NOT EXISTS: Checkout 0004 menciona "unique order_issue open"; coordinar en apply)
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_order_issue
  ON conversations (order_id)
  WHERE status = 'open' AND topic = 'order_issue' AND order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_manual_request
  ON conversations (order_item_id)
  WHERE status = 'open' AND topic = 'manual_request' AND order_item_id IS NOT NULL;

-- Soporte de consultas
CREATE INDEX IF NOT EXISTS ix_conversations_order_item
  ON conversations (order_item_id) WHERE order_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_conversations_closed_at
  ON conversations (closed_at) WHERE status = 'closed';
CREATE INDEX IF NOT EXISTS ix_order_items_awaiting_manual
  ON order_items (updated_at) WHERE fulfillment_status = 'awaiting_manual';
CREATE INDEX IF NOT EXISTS ix_order_items_failed
  ON order_items (updated_at) WHERE fulfillment_status = 'failed';

-- Retención de chat: SECURITY DEFINER (el rol app no tiene DELETE sobre historial).
-- Excluye conversaciones con refunds (rastro financiero). Lote acotado.
CREATE OR REPLACE FUNCTION purge_expired_chat(batch_size integer DEFAULT 200)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  retention_days integer;
  deleted integer := 0;
BEGIN
  SELECT s.chat_retention_days INTO retention_days FROM store_settings s WHERE s.id;
  IF retention_days IS NULL THEN RETURN 0; END IF;

  -- Sin tabla temporal: un CTE materializa las víctimas una sola vez y lo usan
  -- ambos DELETE. Mismo snapshot ⇒ no se borra un mensaje de una conversación
  -- que sobrevive.
  WITH victims AS (
    SELECT c.id
    FROM conversations c
    WHERE c.status = 'closed'
      AND c.closed_at IS NOT NULL
      AND c.closed_at < now() - make_interval(days => retention_days)
      AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.conversation_id = c.id)
    ORDER BY c.closed_at
    LIMIT greatest(coalesce(batch_size, 200), 0)
  ), del_messages AS (
    DELETE FROM messages m USING victims v WHERE m.conversation_id = v.id
  )
  DELETE FROM conversations c USING victims v WHERE c.id = v.id;
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END $$;

REVOKE ALL ON FUNCTION purge_expired_chat(integer) FROM PUBLIC;

-- Grants idempotentes (patrón 0002). Verificar en apply: jobs, stock_units, provider_orders.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON deliveries, conversations, messages, refunds TO playnex_app_prod;
    REVOKE DELETE, TRUNCATE ON deliveries, conversations, messages, refunds FROM playnex_app_prod;
    GRANT EXECUTE ON FUNCTION purge_expired_chat(integer) TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON deliveries, conversations, messages, refunds TO playnex_app_qa;
    REVOKE DELETE, TRUNCATE ON deliveries, conversations, messages, refunds FROM playnex_app_qa;
    GRANT EXECUTE ON FUNCTION purge_expired_chat(integer) TO playnex_app_qa;
  END IF;
END $$;

COMMIT;

-- migrate:down

BEGIN;
DROP FUNCTION IF EXISTS purge_expired_chat(integer);
DROP INDEX IF EXISTS ix_order_items_failed;
DROP INDEX IF EXISTS ix_order_items_awaiting_manual;
DROP INDEX IF EXISTS ix_conversations_closed_at;
DROP INDEX IF EXISTS ix_conversations_order_item;
DROP INDEX IF EXISTS uq_conversations_one_open_manual_request;
DROP INDEX IF EXISTS uq_conversations_one_open_order_issue;
DROP INDEX IF EXISTS uq_conversations_one_open_general_user;
ALTER TABLE store_settings
  DROP COLUMN IF EXISTS chat_retention_days,
  DROP COLUMN IF EXISTS chat_auto_close_minutes,
  DROP COLUMN IF EXISTS manual_fulfillment_alert_minutes;
COMMIT;
```

- **No** crea tablas de entrega/chat (ya existen). **No** toca `0001/0002` ni `schema.sql` canónico.
- `down` pierde valores de settings (vuelven a default al re-aplicar); no hay pérdida de historial.
- `CTE` único (sin `CREATE TEMP TABLE`): `victims` se materializa una vez y lo consumen los dos `DELETE`. Alternativa aceptable solo si se mide mejor plan: dos `DELETE` con la misma subconsulta `SELECT` (duplica la lectura, mismo resultado). Prohibido volver a la tabla temporal.

---

## 5. Dominio puro

### 5.1 Plan de entrega

```ts
type ItemPlan =
  | { kind: "own_stock" }
  | { kind: "manual" }
  | { kind: "provider"; providerVariantId: string; externalPriceId: string }
  | { kind: "skip"; reason: "terminal" }
  | { kind: "fail"; code: "UNKNOWN_FULFILLMENT_TYPE" };

function planItem(item: { fulfillmentType; fulfillmentStatus; providerVariantId; externalPriceId }): ItemPlan;
```

- `delivered|cancelled` → `skip`.
- `manual_chat` → `manual`.
- `own_stock` → `own_stock` (aunque esté `reserved|pending|processing`).
- `provider_*` sin `provider_variant_id` → `fail('PROVIDER_VARIANT_MISSING')` (no se inventa).

### 5.2 Máquina de estados del pedido

```ts
type OrderStatus = "pending_payment"|"paid"|"fulfilling"|"completed"|"expired"|"cancelled";
type ItemStatus = "pending"|"reserved"|"processing"|"awaiting_manual"|"delivered"|"failed"|"cancelled";

function nextOrderState(current: OrderStatus, items: Array<{ status: ItemStatus }>):
  | { kind: "noop" }
  | { kind: "transition"; status: "fulfilling" | "completed"; setCompletedAt: boolean; raiseAttention: boolean };
```

Reglas:
1. `current ∉ {paid, fulfilling}` → `noop`.
2. Si algún ítem `failed` → `transition` a `fulfilling`, `raiseAttention = true`, `setCompletedAt = false`.
3. Si **todos** los ítems ∈ `{delivered, cancelled}` **y** hay ≥ 1 `delivered` → `completed`, `setCompletedAt = true`.
4. Si todos son `cancelled` → `noop` (el pedido lo cerró Antifraude/Pagos como `cancelled`).
5. Resto → `fulfilling`.

`needs_attention` es **monótono**: Entrega solo lo eleva a `true`; nunca lo baja (evita pisar la señal de Pagos). El despeje es acción admin (fuera de alcance).

### 5.3 Envelope de contenido (v1)

```ts
type StockUnitPayloadV1 = { v: 1; fields: Array<{ label: string; value: string }> }; // Admin D2

type DeliveredContentV1 =
  | { v: 1; kind: "stock"; units: unknown[] }                       // una entrada por unidad reservada (passthrough)
  | { v: 1; kind: "manual"; fields: Array<{ label: string; value: string }> }
  | { v: 1; kind: "provider"; result: unknown };
```

- **Almacenamiento (passthrough):** al armar `{ v:1, kind:"stock", units }`, cada `payload_enc` descifrado se copia **tal cual** en `units[]`. Entrega **no valida, no normaliza y no reescribe** el blob (`Q-STOCK-PAYLOAD-SHAPE`: vista = Admin D2; blob = passthrough).
- **Export:** `flattenForView` vive en `src/features/entrega/domain/content-envelope.ts` con `import "server-only"` y se exporta para que **Cuenta** lo importe (cierra `Q-ENTREGA-FLATTEN-EXPORT`). Una sola implementación; tests con `scripts/stub-server-only.mjs`.
- `flattenForView(content)` produce `{label,value}[]` (nunca blob ni bytes). Límites **solo de la vista** (excederlos no falla la entrega ni muta el input):
  - `manual.fields` → filas `{label,value}` (value ≤ 2000).
  - `stock.units` con forma Admin **D2** `{ v:1, fields:[{label,value}] }` → **una fila `{label,value}` por campo**, en orden; **no** emite `v` ni JSON crudo. Por unidad: ≤20 campos; label ≤40 (recorte); value ≤2000 (recorte). Campo que no sea `{label,value}` string → omitido de la vista.
  - Unidad **no-D2** → fallback: primitivas `Código N`; objetos: una fila por clave primitiva (máx. 20 claves, valor ≤ 2000); anidadas → `JSON.stringify` truncado.
  - `provider.result` → mismo criterio que unidad no-D2.
  - Tope global **50 filas** en todo el aplanado.

### 5.4 Política de acceso (pura)

```ts
type Viewer =
  | { kind: "user"; userId: string; role: "customer"|"reseller"|"admin" }
  | { kind: "guest"; token: string | null }
  | { kind: "none" };

function canRevealOrderContent(order: { userId: string|null; accessTokenHash: Buffer|null }, viewer: Viewer): boolean;
function canAccessConversation(conv: { userId: string|null; accessTokenHash: Buffer|null }, viewer: Viewer): boolean;
function canCreateConversation(input: { topic; order; item; viewer }): { ok: true } | { ok: false; code: string };
```

- `user`: `order.userId === viewer.userId`.
- `guest`: `verifyOpaqueToken(token, accessTokenHash)` (Acceso).
- **Admin NO revela contenido entregado** (no es el dueño). Sí administra conversaciones y entregas manuales (metadata).
- `public_code` **nunca** autoriza.

---

## 6. Casos de uso y transacciones

### 6.1 TX-Release (por pedido)

1. `SELECT * FROM orders WHERE id=$1 FOR UPDATE`.
2. `status ∉ {paid,fulfilling}` → job `done`, `noop`.
3. Si `paid`: `UPDATE orders SET status='fulfilling'`; `audit_log` acción `order.fulfilling` con `after={"via": ...}`.
4. Ítems `FOR UPDATE`:
   - `skip` → nada.
   - `manual` → *claim* `pending|reserved → awaiting_manual` (guarded update).
   - `own_stock` → *claim* `pending|reserved → processing`; ver §6.2.
   - `provider` → si `!port.isAvailable()`: `failed(PROVIDER_PORT_UNAVAILABLE)` + attention; si disponible: `INSERT provider_orders (status='pending', idempotency_key='<order_item_id>-<attempt_no>') ON CONFLICT (provider,idempotency_key) DO NOTHING` y `order_item.fulfillment_status='processing'`. **No se llama al proveedor en esta TX**: la ejecución es de Vemper (§6.4).
5. Recalcular estado del pedido (§5.2); `UPDATE orders SET status, completed_at, needs_attention`.
6. `jobs.status='done'`, `finished_at=now()`.
7. **COMMIT**. Entrega no hace ninguna llamada externa: solo deja el intent `pending`; Vemper lo ejecuta después.

### 6.2 Deliver own_stock (dentro de TX-Release; crypto local, no API)

1. `SELECT ... FROM stock_units WHERE order_item_id=$1 AND status='reserved' FOR UPDATE`.
2. **Cargar la clave** (`getActiveKey`). Si falla (`CONFIG_MISSING`/`KEYRING_INVALID`) ⇒ **abortar la TX completa** con error de configuración: el ítem **no** pasa a `failed`, el pedido **no** cambia, el job va a backoff (§7, AC-E15). Es el único punto donde un error de keyring se propaga en vez de marcar el ítem.
3. Si `count !== quantity` → ítem `failed(OWN_STOCK_UNIT_COUNT_MISMATCH)`; **no** entrega; **no** libera unidades; attention. **(Fallo de datos.)**
4. Descifrar cada `payload_enc` → si el blob/tag es inválido → `failed(OWN_STOCK_PAYLOAD_INVALID)`; no entrega; unidades intactas. **(Fallo de datos.)**
5. `envelope = {v:1,kind:'stock',units:[...]}` → `content_enc = encodeKeyringBlob(JSON.stringify(envelope), key)`.
6. `INSERT deliveries (order_item_id, source='own_stock', status='delivered', content_enc, delivered_at=now())`.
7. `UPDATE stock_units SET status='delivered', delivered_at=now(), reserved_until=NULL WHERE id = ANY(...) AND status='reserved'`.
8. `UPDATE order_items SET fulfillment_status='delivered' WHERE id=$1 AND fulfillment_status='processing'`.
9. Verificar que el paso 7 afectó exactamente `quantity` filas; si no, `RAISE` → rollback del ítem (la TX completa se reintenta).

> El descifrado/cifrado es **local** (AES-GCM en proceso); no viola “nunca API externa en TX”. El costo es acotado por `quantity`.

### 6.3 Entrega manual (Server Action admin)

**TX-ManualDelivery(itemId, actorUserId, fields, ip):**
1. `SELECT oi.*, o.* FROM order_items oi JOIN orders o ... WHERE oi.id=$1 FOR UPDATE`.
2. `fulfillment_type='manual_chat'` y `fulfillment_status='awaiting_manual'`; si no → `DELIVERY_ITEM_NOT_MANUAL` / `DELIVERY_ALREADY_DONE`.
3. Validar `fields` (1..20, label/value no vacíos, value ≤ 2000).
4. `INSERT deliveries (source='admin_manual', status='delivered', content_enc, delivered_by=$actor, delivered_at=now())`.
5. `UPDATE order_items SET fulfillment_status='delivered'`.
6. Recalcular estado del pedido (§5.2).
7. `audit_log`: `actor_type='user'`, `actor_user_id=$actor`, `action='delivery.manual'`, `entity_type='order_item'`, `entity_id`, `after={deliveryId}` — **sin** campos ni `content_enc`, `ip`.
8. **COMMIT**.

`delivered_by` sale de `getSession()` (rol `admin`), **jamás** del body. Rate limit `delivery.manual:admin:<userId>`.

### 6.4 Provisión al proveedor (ejecuta Vemper, fuera de TX)

Entrega **no** invoca el puerto: deja el intent `provider_orders(pending)` en la TX-Release. La ejecución la hace **Vemper** (`vemper-tick` / webhook), siempre fuera de TX.

```mermaid
sequenceDiagram
  participant TickE as fulfillment-tick (Entrega)
  participant DB
  participant TickV as vemper-tick (Vemper)
  participant Port as ProviderFulfillmentPort
  TickE->>DB: TX-Release: INSERT provider_orders(pending)
  DB-->>TickE: commit
  TickV->>DB: claim intent pending
  TickV->>Port: fulfill(req, idempotencyKey, timeout)
  alt delivered
    Port-->>TickV: {kind:delivered, content}
    TickV->>DB: provider_orders completed
    TickV->>TickE: completeProviderDelivery(...)
    TickE->>DB: TX-ProviderResult (delivery + item delivered + order state)
  else pending
    Port-->>TickV: {kind:pending}
    TickV->>DB: provider_orders processing + next_retry_at
  else failed
    Port-->>TickV: {kind:failed, retryable}
    TickV->>DB: retry con backoff o failed definitivo
  end
```

- `isAvailable()===false` en la TX-Release → **no** se inserta intent; ítem `failed(PROVIDER_PORT_UNAVAILABLE)` + attention.
- Timeout ⇒ `provider_orders.status='unknown'` + `retry_count++`; reintento con **la misma** `idempotency_key`. `attempt_no` solo sube tras `failed` definitivo.
- Backoff y tope de intentos los fija Vemper (`PROVIDER_MAX_ATTEMPTS`); tras el tope → `failed` + attention + alerta.
- El barrido de `provider_orders` reintentables es de **Vemper**, **no** del `fulfillment-tick`.
- `completeProviderDelivery({ providerOrderId, content, externalOrderId, costTotalUsd })` (de esta fase) es el punto por el que Vemper entrega: ejecuta `TX-ProviderResult` y actualiza el pedido.

### 6.5 Chat

| Caso de uso | Transacción | Guardas |
|---|---|---|
| `createConversation` | 1 TX | Validar tema/autorización; `INSERT`; violación de unique ⇒ devolver la conversación abierta existente (idempotente) |
| `postMessage` | 1 statement | `INSERT INTO messages ... SELECT ... FROM conversations c WHERE c.id=$1 AND c.status='open' AND <participante>`; 0 filas → `CHAT_CONVERSATION_CLOSED`/`CHAT_NOT_PARTICIPANT` |
| `closeConversation` | 1 TX | `UPDATE ... WHERE id=$1 AND status='open' AND <participante>`; `INSERT` mensaje `system` |
| `autoClose` (tick) | 1 TX por lote | `UPDATE ... WHERE status='open' AND coalesce(last_message_at,created_at) < now()-interval`; `INSERT` system por conversación |
| `requestRefund` | **sin TX propia** | Validar participante + vínculo con pedido; llamar `PaymentRefundPort.requestRefund` (Pagos abre su TX) |

**Corrección de contrato `requestRefund` (enmienda 2026-12-08, AC-C10/AC-C13):**

- El puerto de esta fase **solo** crea `refunds.status='requested'`. **Nunca** acredita `wallet_ledger` ni pasa a `done`. El chat no es un canal de pago: mueve dinero Pagos, no Entrega.
- **NO reutilizar `createRefund`** tal cual: hoy, para usuario autenticado, inserta `status='done'` y **acredita la billetera en la misma operación** (`src/features/payments/lib/refunds.ts:createRefund`); solo deja `requested` en invitados. Envolverlo desde el chat acreditaría sin aprobación ⇒ doble crédito / self-service. `requestRefund` necesita su propio `INSERT ... status='requested'` + `refund_requested` en `audit_log`, sin tocar `wallet_ledger`.
- **Ítem ya `delivered`:** no se puede "des-entregar"; la solicitud queda `requested` y exige **decisión de admin** (`Q-REFUND-APPROVAL-OWNER`). El chat no decide, no ejecuta y no promete plazo.
- Hoy **no existe** pantalla ni server action de aprobación de reembolsos (`adminMarkRefundDone` existe en `src/features/payments/lib/refunds.ts` pero sin UI ni action que la invoque — verificado Parte 0). Registrado como pregunta abierta para el DEV, no se inventa pantalla ni dueño.

- Invitado: al crear la conversación se genera token opaco (`generateOpaqueToken`), se guarda `access_token_hash` y se devuelve el plaintext **una vez** (mismo patrón que el token del pedido).
- `messages.kind='credential'`: reservado. Hoy se guarda texto plano (decisión aceptada); el admin puede marcarlo, pero no se cifra (diferido #3).

### 6.6 Alerta de `awaiting_manual` sin conversación (tick)

1. Query: ítems `awaiting_manual` con `updated_at <= now() - manual_fulfillment_alert_minutes` y **sin** conversación `manual_request` abierta del ítem.
2. Por ítem: `INSERT audit_log (actor_type='system', action='delivery.manual.stale', entity_type='order_item', entity_id, after={"minutes":N})` **solo si** no existe una alerta igual en las últimas 6 h (dedup por `created_at` + índice `ix_audit_entity`).
3. La vista admin muestra los ítems vencidos (señal derivada). **No** se toca `orders.needs_attention` por staleness (evita ruido y pisar Pagos).
4. Log estructurado `delivery.manual.stale` con `itemId` (sin email ni contenido).

### 6.7 Reintento admin de un ítem `failed` (AC-E16)

**TX-RetryItem(itemId, actorUserId, ip):**

1. `SELECT oi.id, oi.order_id, oi.fulfillment_status, oi.failure_reason, o.status AS order_status FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.id=$1 FOR UPDATE`.
2. Si `fulfillment_status <> 'failed'` → `DELIVERY_RETRY_NOT_ALLOWED` (409).
3. Si `failure_reason` ∉ allowlist reintentable → `DELIVERY_RETRY_NOT_ALLOWED` (409). Allowlist **cerrada** (`domain/retry-policy.ts`, puro):
   - `OWN_STOCK_UNIT_COUNT_MISMATCH`, `OWN_STOCK_PAYLOAD_INVALID` (el admin re-importó/corrigió stock),
   - `PROVIDER_PORT_UNAVAILABLE`, `PROVIDER_FULFILLMENT_FAILED` (Vemper disponible o fallo transitorio).
   - **Permanentes (nunca reintentan):** `UNKNOWN_FULFILLMENT_TYPE`, `PROVIDER_VARIANT_MISSING`. Su ruta: quedan `failed` + `needs_attention` visible en la cola admin; se resuelven por AC-E17 (stock) o por decisión de reembolso del dueño de `Q-REFUND-APPROVAL-OWNER`. **No** hay reintento automático ni “marcar entregado”.
4. `UPDATE order_items SET fulfillment_status='pending', failure_reason=NULL, updated_at=now() WHERE id=$1 AND fulfillment_status='failed' AND failure_reason = ANY($2)` (0 filas ⇒ 409).
5. `INSERT INTO jobs (queue,type,payload,run_at,dedup_key) VALUES ('fulfillment','order.release', … , now(), 'order.release:'||order_id)`.
   - **No reusar** `enqueueFraudJob` ni `hasReleaseJob`: ambos cortan si existe **cualquier** job con ese `dedup_key`, incluido uno `done` (`src/features/antifraud/data/jobs.ts:33-37,67-79`). La unicidad real la da `uq_jobs_dedup`, que solo cubre `pending|processing` (`0001_baseline.sql:717-718`), así que un `done` no bloquea el nuevo.
6. `audit_log`: `action='delivery.retry'`, `entity_type='order_item'`, `after={failureReason:'<previo>'}`, `ip`. Sin contenido.
7. **COMMIT.** Rate limit `delivery.retry:admin:<userId>`.

El release siguiente entra por §6.1: el pedido está en `fulfilling` (o `paid`) y el ítem en `pending`, que el *claim* acepta (`pending|reserved`). La entrega sigue siendo idempotente (`UNIQUE (order_item_id) WHERE status='delivered'`).

### 6.8 Liberación de unidades huérfanas de un ítem `failed` (AC-E17)

**TX-ReleaseItemStock(itemId, reason, actorUserId, ip):**

1. `SELECT oi.id, oi.order_id, oi.fulfillment_type, oi.fulfillment_status FROM order_items oi WHERE oi.id=$1 FOR UPDATE`.
2. Si `fulfillment_type <> 'own_stock'` o `fulfillment_status <> 'failed'` → `STOCK_UNITS_RELEASE_NOT_ALLOWED` (409).
3. `reason` obligatorio (trim, 1..300).
4. `UPDATE stock_units SET status='void', order_item_id=NULL, reserved_until=NULL, void_reason=$2, updated_at=now() WHERE order_item_id=$1 AND status='reserved'`.
   - 0 filas ⇒ `STOCK_UNITS_RELEASE_NOT_ALLOWED` (409, no hay nada que liberar).
   - **Nunca** `available`: el contenido pudo ser ilegible; volver a `available` lo revendería. `void` es terminal y coincide con `ck_stock_status_link` (`void` ⇒ `order_item_id IS NULL`).
5. `audit_log`: `action='delivery.stock_released'`, `entity_type='order_item'`, `after={units:<n>, reason}`, `ip`. Sin contenido.
6. **COMMIT.** Rate limit `delivery.stock-release:admin:<userId>`.

No altera `orders.status`, `needs_attention` ni `deliveries`. Es explícita y no automática: el operador la usa solo cuando decide no reintentar más (AC-E16).

---

## 7. Tick dedicado

`POST /api/internal/jobs/fulfillment-tick`

- **Auth:** `Authorization: Bearer <CRON_SECRET>`; `timingSafeEqual` con longitudes iguales; 401 `INTERNAL_TICK_UNAUTHORIZED` (sin loguear el secreto).
- **Lock:** `pg_try_advisory_lock(TICK_NAMESPACE, FULFILLMENT_TICK_ID)`; falso → `200 {skipped:"locked"}`. Constantes propias, distintas de Pagos/Antifraude (se verifica en apply y se documentan).
- **Pasos:**
  1. Recuperar jobs `processing` colgados (`locked_at < now() - 5min`) → `pending`.
  2. Reclamar hasta 5 jobs `fulfillment/order.release` con `FOR UPDATE SKIP LOCKED`.
  3. Procesar cada uno (TX-Release; solo deja intents `provider_orders(pending)`, **sin** llamadas externas).
  4. Alertar `awaiting_manual` vencidos (≤20).
  5. Auto-cerrar conversaciones inactivas (≤20).
  6. `SELECT purge_expired_chat(200)`.
- El barrido de `provider_orders` reintentables y las llamadas al proveedor viven en **`vemper-tick`**, no aquí.
- **Fallo por job:** hay dos clases y **no** se confunden (AC-E15):
  - **Error de job/configuración** (`CONFIG_MISSING`, `KEYRING_INVALID`, error de BD, advisory/timeout): ROLLBACK de la TX-Release, **ningún ítem** cambia de estado; si `attempts >= max_attempts` → `status='dead'` + `needs_attention` + alerta; si no → `pending` + `run_at=now()+backoff` + `last_error` (sin secretos).
  - **Fallo de datos de un ítem** (`OWN_STOCK_UNIT_COUNT_MISMATCH`, `OWN_STOCK_PAYLOAD_INVALID`): **sí** marca el ítem `failed` + `failure_reason` + `needs_attention`; el job termina `done` para ese pedido (los demás ítems ya se procesaron). No hay reintento automático: la salida es AC-E16 (reintento admin) o AC-E17 (liberar unidades).
- **Observabilidad:** log inicio/fin/duración/ítems/`correlationId` + heartbeat; si no hay monitor externo configurado, el heartbeat es el log estructurado (no se inventa proveedor).
- **Sin `setInterval` ni scheduler en `instrumentation.ts`** (jobs-scheduling).

---

## 8. API / Actions

| Superficie | Método | Auth | Notas |
|---|---|---|---|
| `/api/internal/jobs/fulfillment-tick` | POST | `CRON_SECRET` | Bearer timing-safe + advisory lock |
| `/pedido/[id]` | GET (RSC) | sesión dueña o `?t=` | `no-store`; DTO allowlist; **`Referrer-Policy: no-referrer`**; sin analytics (AC-S9) |
| `deliverManualItem` (Action) | — | admin | `delivered_by` de sesión; audit; rate limit |
| `retryFailedItem` (Action) | — | admin | `failed → pending` por allowlist (§6.7); audit `delivery.retry`; re-encola `order.release`; rate limit |
| `releaseFailedItemStock` (Action) | — | admin | `reserved → void` con motivo (§6.8); audit `delivery.stock_released`; rate limit |
| `/admin/entregas-manuales` | GET (RSC) | admin | cola + umbral de settings |
| `/admin/conversaciones` | GET (RSC) | admin | inbox paginado |
| `/api/chat/conversations` | GET/POST | sesión o token | crear/listar propias |
| `/api/chat/conversations/[id]/messages` | GET/POST | participante | `?after=<id>&limit=50` |
| `/api/chat/conversations/[id]/close` | POST | participante | cierre manual |
| `/api/chat/conversations/[id]/refund-requests` | POST | participante | llama `PaymentRefundPort` |
| `/chat`, `/chat/[id]` | GET | sesión o `?t=` | polling 5 s; **`Referrer-Policy: no-referrer`**; sin analytics; token redactado en logs (AC-S9) |

**Errores nuevos** (a `src/lib/errors/codes.ts` en apply; RFC 9457):

| Código | HTTP | Uso |
|---|---|---|
| `INTERNAL_TICK_UNAUTHORIZED` | 401 | tick sin Bearer |
| `ORDER_ACCESS_DENIED` | 403 | vista cliente sin dueño/token |
| `DELIVERY_ITEM_NOT_MANUAL` | 422 | entrega manual sobre ítem no manual |
| `DELIVERY_ALREADY_DONE` | 409 | segunda entrega |
| `DELIVERY_CONTENT_INVALID` | 422 | campos vacíos/oversize |
| `DELIVERY_RETRY_NOT_ALLOWED` | 409 | ítem no `failed`, código permanente o carrera de retries (AC-E16) |
| `STOCK_UNITS_RELEASE_NOT_ALLOWED` | 409 | no hay unidades `reserved` para liberar (AC-E17) |
| `PROVIDER_PORT_UNAVAILABLE` | 503 (interno) | sin implementación activa |
| `PROVIDER_FULFILLMENT_FAILED` | 502 (interno) | fallo definitivo del proveedor |
| `CHAT_CONVERSATION_NOT_FOUND` | 404 | id inexistente/ajeno (no filtra existencia) |
| `CHAT_NOT_PARTICIPANT` | 403 | IDOR/BOLA |
| `CHAT_CONVERSATION_CLOSED` | 409 | mensaje a cerrada |
| `CHAT_TOPIC_INVALID` | 422 | tema/ítem incompatible |
| `CHAT_ORDER_ACCESS_DENIED` | 403 | sin prueba de pedido |
| `CHAT_GENERAL_REQUIRES_SESSION` | 401 | `general` sin sesión |
| `CHAT_RATE_LIMITED` | 429 | + `Retry-After` |
| `MESSAGE_BODY_INVALID` | 422 | 0 o >4000 |
| `REFUND_REQUEST_INVALID` | 422 | motivo vacío / sin vínculo |

Texto visible = catálogo del cliente; `detail` sin internals (patrón `sanitizePublicText`).

---

## 9. DTO allowlist y PII

| DTO | Incluye | Nunca incluye |
|---|---|---|
| Vista cliente de pedido | `publicCode`, `status`, ítems (`productTitle`, `variantName`, `quantity`, `fulfillmentStatus`, `deliveredAt`, `content[]` solo si autorizado) | `failure_reason`, `payload_enc`, `content_enc`, `cost_*`, `access_token_hash`, ids de `stock_units` |
| Lista admin entregas | `orderItemId`, `orderCode`, `clientEmail`, `productTitle`, `waitingMinutes`, `fulfillmentStatus` | contenido entregado, tokens, `payload_enc` |
| Chat cliente | `id`, `topic`, `status`, `lastMessageAt`, `messages[{id,senderType,body,kind,createdAt}]` | `guest_email`, `access_token_hash`, `sender_user_id` |
| Chat admin | + `clientEmail`, `orderCode`, `orderItemId` | tokens, hashes, otros usuarios |

- `content` se descifra **solo** en el servidor, en el request autorizado; `Cache-Control: no-store`, sin `'use cache'`.
- Nunca se loguea contenido, token ni `body` de mensajes.
- Retención: `deliveries`/`stock_units`/`refunds`/`audit_log` = historial (no se purga); `provider_requests` 90 días (comentario del schema); chat según `chat_retention_days` (purga excluye refunds).

---

## 10. UI (conformidad elevada)

- **No** se rediseña: se cablean los componentes existentes (`CredentialFields`, `ManualDeliveryPending`, `AccountAccessItem`, `StatusBanner`, `DataTable`, `AdminDrawer`).
- Antes de editar, citar el token/valor actual (regla `frontend-layers`), p. ej. `ADMIN_INPUT_CLASS`, `ACCOUNT_SECONDARY_CTA_CLASS`, `shadow-elevate-*`.
- Estados del pedido en cliente: `pending`/`reserved` → "Confirmando pago"; `awaiting_manual` → badge warning "En preparación"; `processing` → "Procesando"; `delivered` → success; `failed` → copy genérico "Estamos revisando tu pedido" (**nunca** `failure_reason`); `cancelled` → "Cancelado".
- Chat: `ChatThread` (lista con `aria-live="polite"`), `Composer` (textarea, `Enter` envía / `Shift+Enter` salto), estados loading/vacío/error/cerrado/deshabilitado, focus visible, labels reales, touch targets ≥24 px.
- Polling: 5 s visible, 30 s oculto, stop al cerrar; indicador sutil de "actualizando".
- Admin: `/admin/entregas-manuales` con umbral de `manual_fulfillment_alert_minutes` (reemplaza el 12 h mock); `/admin/conversaciones` inbox + drawer de hilo; sin revelar contenido entregado.

---

## 11. Seguridad situacional

| Señal | Control |
|---|---|
| Tick | Bearer constant-time + advisory lock + rate limit implícito por lock |
| Acceso a contenido | Dueño o token; admin **no**; `no-store`; DTO allowlist |
| IDOR chat | Autorización por objeto en cada lectura/escritura; 404 sin filtrar existencia |
| Tokens | Opacos 256 bits; solo hash en BD; comparación timing-safe; rate limit de intentos |
| Admin mutaciones | Rol admin + rate limit + `audit_log` |
| Inputs | Validación Zod/servidor en frontera; `body` 1..4000; `fields` acotados |
| Reembolso | Puerto a Pagos; sin montos en chat; invitado `original_method` |
| Secretos | Keyring fuera de BD; nunca en logs; `CRON_SECRET` solo env |
| Jobs | `dedup_key`; `dead` con alerta; sin silencio |
| Errores | RFC 9457 sin internals |

---

## 12. Testing / mutation

### Mutate set (obligatorio)

| Módulo | Por qué |
|---|---|
| `entrega/domain/order-state.ts` | Transiciones `paid→fulfilling→completed` / attention |
| `entrega/domain/delivery-plan.ts` | Ruteo por `fulfillment_type` |
| `entrega/application/deliver-own-stock.ts` | Descifrado/entrega exacta/una sola delivery |
| `entrega/infra/keyring.ts` (wrapper) | Encode/decode y manejo de error tipado |
| `chat/domain/access-policy.ts` | Dueño/token/admin (IDOR) |
| `chat/application/post-message.ts` | Guardas de estado + participante |
| `entrega/domain/content-envelope.ts` (`flattenForView`) | D2 → filas label/value; topes vista; passthrough (no muta input) |
| `entrega/domain/retry-policy.ts` | Allowlist de códigos reintentables (AC-E16) |

### Nivel 3 (integración `playnex_test`)

- `order.release` duplicado y concurrente (2 ticks).
- `own_stock` con `quantity>1`, faltante, blob corrupto, rollback parcial.
- `manual_chat` → `awaiting_manual` → entrega admin → `completed`; doble entrega.
- `provider` sin puerto → failed tipado; con puerto fake → timeout/reintento misma key; pending.
- Pedido `cancelled` + release espurio → no-op.
- Chat: crear general duplicada, IDOR, token inválido, rate limit, body inválido, auto-cierre, cerrada.
- Reembolso: puerto recibe `conversationId` y **no** monto; invitado `original_method`.
- Purga: no borra conversaciones con refunds; respeta retención.
- Tick: auth, lock, presupuesto, stuck jobs.
- **Config vs dato (AC-E15):** keyring ausente ⇒ la TX aborta, ningún ítem cambia, job con backoff hasta `dead` + alerta; blob corrupto o conteo distinto ⇒ ítem `failed` y job `done`.
- **Reintento/liberación (AC-E16/E17):** `failed → pending` solo con código reintentable; job `order.release` con `dedup_key` existente en `done` **no** bloquea el nuevo; `retryFailedItem` concurrente deja 1 solo re-encolado (409 el segundo); `releaseFailedItemStock` pasa `reserved → void` con `order_item_id NULL`, nunca `available`, y falla si el ítem está `delivered`.

### Segundo eje

- **Concurrencia:** dos workers compiten por el mismo ítem/orden.
- **Contrato:** shape `ProviderFulfillmentPort` / `PaymentRefundPort`; DTO allowlist.
- **Tiempo:** clock inyectable para staleness/auto-cierre/TTL.
- **Invariantes:** `deliveries` ≤ 1 `delivered` por ítem; `stock_units` exactamente `quantity`; `needs_attention` monótono.

Harness: BD efímera local Docker / `playnex_test` (gated). Prohibido target QA/prod.

---

## 13. Reconciliaciones y preflight

| # | Ítem | Acción |
|---|---|---|
| P1 | `0006` (Antifraude) debe existir para que haya productor real | Apply verifica orden `0003→0006→0007` |
| P2 | Checkout `0004` “unique order_issue open” | `IF NOT EXISTS` + verificación en apply |
| P3 | Grants de `jobs`, `stock_units`, `provider_orders` | Verificar en apply (no se asumen) |
| P4 | `Q-KEYRING-KEY-SOURCE` | **RESUELTO por diseño** (§3.1): cargador server-only único, keyring con byte de versión, clave por tienda. Sin clave real (la aporta el DEV) no se descifra stock: falla tipada + alerta |
| P5 | `Q-STOCK-PAYLOAD-SHAPE` | Vista = Admin D2 `{v:1,fields[]}`; blob = passthrough (no valida/reescribe). `flattenForView` exportado server-only |
| P6 | `Q-VEMPER-FULFILLMENT-API` **NO VERIFICADO** | Puerto sin impl activa |
| P7 | `sdd.paths.json` sin `features/entrega|chat` | Agregar en apply |
| P8 | `specs/pagos` `Q-GUEST-REFUND` | Esta fase fija `original_method` manual; Pagos alinea |
| P9 | **GL-1** variantes `provider_*` habilitadas | Verificado en repo: `v_variant_availability` devuelve disponible una variante `provider_*` con `provider_variants.is_active` (`0001_baseline.sql:724-741`) aunque Vemper no exista ⇒ hoy una compra puede terminar `failed(PROVIDER_PORT_UNAVAILABLE)` con el cliente ya pagado. Go-live exige `SELECT … FROM product_variants WHERE fulfillment_type IN ('provider_code','provider_topup') AND is_enabled` = 0 filas; el disable es operativo (Admin/Catálogo), esta fase no reescribe la vista |

---

## 14. Checkpoint

**Diseño listo para revisión DEV. Aprobación PENDIENTE. Gate SIN sellar.** No se autoriza apply desde esta sesión.

---

📚 Referencias: `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `database/SKILL.md` (schema), `jobs-scheduling.md`, `error-contract`, `mutation-testing`, `test-infra`, `nextjs-reference` (rol por archivo), `frontend-layers.mdc`, `specs/{antifraude,pagos,checkout,catalogo,acceso}`.
