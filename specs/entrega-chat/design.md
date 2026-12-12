# Design — Entrega + Chat (PlayNexStore)

> Feature: `entrega-chat` · Fecha: 2026-12-03 · **Aprobación DEV: SELLADA 2026-12-10** (`sha256:3782b22f6731`) · Gate **sellado**
> Fuentes: `explore.md` + `spec.md` + `db/migrations/{0001,0002}` + `specs/{antifraude,pagos,checkout,catalogo,acceso}` + `src/` + `data/`.
> Propose embebido en §1 (opciones + elección). Riesgo **ALTO** → plan escalonado con rollback por paso.
> **Enmienda 3 (2026-12-08):** headers de `/pedido/:path*` delegados al `src/proxy.ts` de Storefront (sin `next.config.ts` ni duplicado); Entrega exporta `OrderDeliveryViewDTO`/lector y `OrderDeliveryViewPort` para Storefront (§3).
> **Enmienda 4 (2026-12-10, fundida):** `ENMIENDA-proveedores-v2.md` — puerto por proveedor (A-1), intent con `provider` real (A-2) y reconciliación con ventana corta (A-3). **APROBADAS por el dev e implementadas en código** (`provider-fulfillment-port.ts`, `provider-orders.ts`); el contrato de `spec.md` §"ProviderFulfillmentPort" quedó alineado al código (fuente de verdad si difieren: el código). El sello `sha256:3782b22f6731` queda invalidado; el re-sello es solo del DEV.

---

## 1. Enfoque

| Opción | Descripción | Por qué |
|---|---|---|
| **A — Tick dedicado + puertos + estado en tablas existentes (elegida)** | Consumir `fulfillment/order.release` en `fulfillment-tick`; entregar por tipo; soporte sobre `conversations` con acciones tipadas; reembolso por puerto a Pagos | No toca contratos ajenos; usa el modelo ya aplicado; separa fallos; permite exactly-once con unique indexes |
| B — Extender el tick de Antifraude | Un solo worker para `fraud` + `fulfillment` | Mezcla dominios y presupuestos; un fallo de proveedor frena el gate antifraude |
| C — Extender el tick de Pagos | Reusar `/jobs/tick` | Rompe el contrato Pagos (“no consume `post_payment`” y no es su dominio) |
| D — Cola externa (pg-boss/BullMQ) | Worker dedicado con librería | Añade runtime/observabilidad sin necesidad medida; `jobs` ya existe y alcanza |
| E — SSE para chat | Stream servidor → cliente | Costo operativo en 2 vCPU y detrás de Traefik; ver §2.5 |

**Escalonado (rollback = revertir la unidad; dump antes de cualquier `down` con datos):**

1. Migración `0007` + nota de solicitud/setting/índices.
2. Dominio puro (plan de entrega, máquina de estados, envelope, política de acceso).
3. Consumidor + tick (sin proveedor) + `own_stock` + `manual_chat`.
4. Entrega manual admin + audit + alerta de vencido.
5. Vista cliente + DTO allowlist.
6. Solicitudes backend (acciones tipadas, nota, token, rate limit, cierre por resolución).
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

### 2.5 Tiempo real → **ninguno** (sin polling, sin SSE)

Reevaluado por la enmienda 1h (el soporte son acciones tipadas, no un hilo de mensajes):

| Modelo | Veredicto | Por qué |
|---|---|---|
| Polling 5 s (diseño previo) | **Eliminado** | Solo tenía sentido con mensajes. Ahora la pantalla es una solicitud con estado: se ejecuta una acción, el servidor responde y el RSC se revalida (`revalidatePath`). No hay nada que "llegue" mientras el cliente espera |
| SSE / WebSocket | **No** | Ya estaba fuera de alcance; con acciones tipadas no hay stream que lo justifique |
| RSC + `revalidatePath` | **Elegido** | Cero conexiones persistentes, cero queries periódicas, cero backoff; el estado mostrado es siempre el del servidor |

- Consecuencia: se eliminan el cursor `after`, el `LIMIT 50` por mensaje, el backoff con pestaña oculta, el indicador "actualizando" y el índice `ix_messages_conversation` como soporte de lectura.
- La bandeja admin es RSC paginada: se refresca al navegar o tras la acción, sin sondeo.
- Avisar al cliente (correo) sigue en **Won't**: no hay proveedor verificado.

### 2.6 Soporte por acciones tipadas → **sin mensajes**

Catálogo cerrado (`chat/domain/action-catalog.ts`, puro):

| Acción | Dónde | Efecto | Nota |
|---|---|---|---|
| `create_request` | `/cuenta/soporte-garantias` (registrado) o `/pedido/[id]` (invitado) | crea `conversations` (tema `manual_request`/`order_issue`/`general`) | `note` opcional ≤ 280 |
| `refund_request` | solicitud abierta del pedido | `PaymentRefundPort.requestRefund` ⇒ `refunds.status='requested'` | reusa `note` como `refunds.reason`; **el usuario elige el ítem** (`orderItemId` obligatorio, botones tipados — enmienda 3); invitado puede enviar `guestWhatsapp?` E.164 |
| `close_request` | solicitud propia / admin | `status='closed'` + `closed_at` + `closed_by` (uuid, FK `users`) + `closed_by_type` | idempotente; audit `chat.conversation_closed` (enmienda 6) |

- **No hay `post_message`, ni `body` libre, ni `sender_type` de cliente, ni hilo.** `messages` no se lee ni se escribe (§4 bis). `messages.read_at` y `ix_messages_unread` quedan sin uso.
- **Nota:** `conversations.note text NULL` (columna nueva en `0007`), 1..280 tras trim + NFC, rechaza `<`/`>` y caracteres de control; se renderiza como texto (nunca `dangerouslySetInnerHTML`), sin markdown. Se escribe **una vez** al crear la solicitud y es inmutable.
- Autorización por participante igual que antes (dueño, invitado por token del pedido, admin). El admin no ve contenido entregado.
- El nombre histórico "chat" se conserva **solo** en la API (`/api/chat/**`) y en las tablas (`conversations`); **no** en rutas de UI (no hay `/chat` ni `/chat/[id]`).
- Cierre: determinístico (§6.5) — al entregarse el ítem o resolverse el refund; o `close_request`. No hay TTL.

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
    get-item-content.ts     # enmienda 5: reveal por ítem (dueño único; AC-E19)
  data/
    orders.ts  order-items.ts  stock-units.ts  deliveries.ts
    provider-orders.ts  jobs.ts  settings.ts  audit.ts
  ports/
    provider-fulfillment-port.ts
    order-delivery-view-port.ts   # contrato que consume Storefront (sin query propio)
    delivery-content-port.ts      # enmienda 5: reveal por ítem que consume Cuenta (sin keyring propio)
  infra/
    keyring.ts              # wrapper server-only: consume el cargador único (ver abajo)
    advisory-lock.ts
    tick.ts
  actions/
    deliver-manual-item.ts  # Server Action admin
app/api/internal/jobs/fulfillment-tick/route.ts

src/features/chat/
  domain/  types.ts  access-policy.ts  topic-policy.ts  action-catalog.ts  note-policy.ts  errors.ts
  application/
    create-request.ts  list-requests.ts  get-request.ts
    close-request.ts  close-on-resolve.ts  request-refund.ts
  data/ conversations.ts  refunds.ts
  ports/ payment-refund-port.ts
app/api/chat/conversations/route.ts
app/api/chat/conversations/[id]/close/route.ts
app/api/chat/conversations/[id]/refund-requests/route.ts
app/(cuenta)/cuenta/soporte-garantias/page.tsx   # UI registrado (superficie Cuenta)
app/(shop)/pedido/[id]/page.tsx                  # UI invitado (token del segmento)
app/(admin)/admin/conversaciones/page.tsx
# headers de /pedido/:path*: los emite src/proxy.ts de STOREFRONT (dueño). Entrega NO toca next.config.ts
```

Dependencias hacia adentro: `app` → `application` → `domain | data | ports`. `domain` **no** importa `pg`, `next/*`, `server-only`. `infra/keyring` sí es `server-only`.

**Regla de no-import:** `features/chat` **no** importa `features/pagos` ni `features/checkout`; solo su puerto. `features/entrega` no importa adapters de proveedor.

**Dueño del DTO de vista (enmienda 3).** `OrderDeliveryViewDTO` + `OrderDeliveryItemDTO` viven en `features/entrega/application/get-order-delivery-view.ts` (server-only) junto con el **único** query a `orders`/`order_items`/`deliveries`, el descifrado y la allowlist. Exportan:

```ts
// features/entrega/ports/order-delivery-view-port.ts
type OrderDeliveryViewPort = {
  getOrderDeliveryView(input: { orderId: string }): Promise<OrderDeliveryViewDTO>;
};
```

Storefront implementa este puerto en su `GET /api/orders/[token]` (resuelve el token → `orderId` y delega) y en tests usa un stub con `content: null`. **No** existe un `order-delivery-view.ts` en `features/checkout` ni en `order-confirmation`: el duplicado queda prohibido (AC-E18).

**Reveal por ítem (enmienda 5) — `DeliveryContentPort`.** Mismo patrón del puerto de vista, pero por ítem y para **Cuenta** (`/cuenta/giftcards`, AC-P6/AC-P6b): `ports/delivery-content-port.ts` exporta `getItemContent({ orderItemId, viewer }) → { fields }`; `application/get-item-content.ts` (server-only, dueño único) autoriza con `canRevealOrderContent` (admin **no** revela), descifra con el keyring y aplana con `flattenForView`; toda negativa es `RESOURCE_NOT_FOUND` sin filtrar existencia; rate limit por usuario con evento de seguridad; `no-store`. Cuenta consume **solo** el puerto — sin imports de `entrega/infra/keyring` ni queries propias a `deliveries` (AC-E19/AC-E19b). Implementación de referencia validada: `/root/proyectos/_parking-cuenta-u9-b/` (`delivery-content.ts` + `route.ts`).

### 3.1 Keyring (Unidad 0 — `Q-KEYRING-KEY-SOURCE` resuelto por diseño)

- **Un único cargador server-only** (`src/lib/crypto/data-keyring.ts`, `import "server-only"`) es la **única** puerta a la clave; ningún otro módulo lee `PLAYNEX_DATA_KEYRING`.
- Lee `PLAYNEX_DATA_KEYRING` como **keyring**: un **byte de versión de clave** + las claves (una distinta por tienda). No se acepta la clave en BD, en `store_settings` ni en query string.
- Nunca se loguea el valor, ni va en errores, `audit_log`, `deliveries`, `conversations` ni `refunds`.
- API tipada: `getActiveKey(): Buffer`, `getKeyByVersion(v): Buffer`. `infra/keyring.ts` la usa con `encodeKeyringBlob`/`decodeKeyringBlob` (formato de `scripts/keyring-blob.mjs`, sin reimplementar AES).
- **Sin clave o clave inválida** ⇒ error tipado (`CONFIG_MISSING`/`KEYRING_INVALID`). **Semántica obligatoria (AC-E15):** es un fallo de **configuración**, no de datos ⇒ la TX-Release hace ROLLBACK y **ningún ítem** se marca `failed`; el job queda `pending` con backoff y, al agotar `max_attempts`, `dead` + alerta. **Jamás** se finge entrega ni se genera una clave en código.
- **La clave real la aporta/rota el usuario** (Dokploy/`.env.local`); el agente no la genera ni la escribe. El layout exacto y la rotación los define el usuario (operativo **NO VERIFICADO**, no se inventa).

---

## 4. Migración `0007_entrega_chat.sql` (aditiva, mínima)

> ¿Hace falta? **Sí, pero es mínima.** El modelo de tablas ya existe; faltan **1 columna** (`conversations.note`), **1 setting** (alerta de entrega manual) y los índices de unicidad/consulta. La enmienda 1h saca de `0007` la purga y los dos settings de chat.

```sql
-- migrate:up

BEGIN;

-- Nota corta opcional de la solicitud (única entrada de texto del módulo)
ALTER TABLE conversations
  ADD COLUMN note text;
ALTER TABLE conversations
  ADD CONSTRAINT ck_conv_note_length
  CHECK (note IS NULL OR length(note) BETWEEN 1 AND 280);

-- Enmienda 6 (cierre trazado): quién cerró la solicitud.
-- `closed_by` ya existe desde `0001` como `uuid REFERENCES users(id)` y CONSERVA la FK:
-- no se convierte a texto (un CHECK con 'guest'/'system' en la misma columna perdería el
-- vínculo referencial y mezclaría actor con tipo). El tipo de actor va en su columna.
-- Migración aditiva: `0016_entrega_chat_cierre_trazado.sql` (`0007` ya aplicó; no se edita).
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS closed_by_type text,
  ADD CONSTRAINT ck_conv_closed_by_type
  CHECK (closed_by_type IS NULL OR closed_by_type IN ('customer','admin','system')),
  ADD CONSTRAINT ck_conv_closed_by_admin
  CHECK (closed_by_type IS DISTINCT FROM 'admin' OR closed_by IS NOT NULL);

ALTER TABLE store_settings
  ADD COLUMN manual_fulfillment_alert_minutes integer NOT NULL DEFAULT 20
    CHECK (manual_fulfillment_alert_minutes BETWEEN 15 AND 30);

-- Contacto público del admin (enmienda 2): editable en Admin CFG; solo lectura en /pedido y /soporte.
-- NULL = sin canal configurado (la UI no inventa un dato).
ALTER TABLE store_settings
  ADD COLUMN support_email citext;
ALTER TABLE store_settings
  ADD COLUMN support_whatsapp text,
  ADD CONSTRAINT ck_settings_support_whatsapp_e164
  CHECK (support_whatsapp IS NULL OR support_whatsapp ~ '^\+[1-9][0-9]{7,14}$');

-- Contacto OPCIONAL del invitado para coordinar el reembolso manual (enmienda 2).
-- E.164; nunca se loguea; visible solo en Admin ORD; se purga a los 30 días del estado terminal.
ALTER TABLE refunds
  ADD COLUMN guest_whatsapp text,
  ADD CONSTRAINT ck_refund_guest_whatsapp_e164
  CHECK (guest_whatsapp IS NULL OR guest_whatsapp ~ '^\+[1-9][0-9]{7,14}$');

-- Una sola solicitud general abierta por usuario
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_general_user
  ON conversations (user_id)
  WHERE status = 'open' AND topic = 'general' AND user_id IS NOT NULL;

-- Una sola solicitud abierta por pedido / por ítem manual
-- (IF NOT EXISTS: Checkout 0004 menciona "unique order_issue open"; coordinar en apply)
CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_order_issue
  ON conversations (order_id)
  WHERE status = 'open' AND topic = 'order_issue' AND order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_conversations_one_open_manual_request
  ON conversations (order_item_id)
  WHERE status = 'open' AND topic = 'manual_request' AND order_item_id IS NOT NULL;

-- Un reembolso activo por conversación (un 'rejected' previo permite reintentar).
-- ⚠️ CIERRE 2026-12-10: `0011` (Pagos) DROPEA este índice. Un pedido tiene UNA conversación
-- `order_issue` y varios refunds (uno por ítem); la unicidad vigente es `uq_refunds_one_active_per_item`.
-- NO se edita `0007` (la migración ya escrita queda así); el `down` de `0011` lo recrea.
CREATE UNIQUE INDEX IF NOT EXISTS uq_refunds_one_active_per_conversation
  ON refunds (conversation_id)
  WHERE conversation_id IS NOT NULL AND status IN ('requested', 'done');

-- Soporte de consultas
CREATE INDEX IF NOT EXISTS ix_conversations_order_item
  ON conversations (order_item_id) WHERE order_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_order_items_awaiting_manual
  ON order_items (updated_at) WHERE fulfillment_status = 'awaiting_manual';
CREATE INDEX IF NOT EXISTS ix_order_items_failed
  ON order_items (updated_at) WHERE fulfillment_status = 'failed';

-- Única purga reintroducida (enmienda 2, decisión DEV): el WhatsApp del invitado.
-- No borra la fila ni toca reason/guest_email/notas; solo deja el contacto en NULL.
CREATE OR REPLACE FUNCTION purge_refund_guest_contact()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  purged integer;
BEGIN
  UPDATE refunds
     SET guest_whatsapp = NULL, updated_at = now()
   WHERE guest_whatsapp IS NOT NULL
     AND status IN ('done', 'rejected')
     AND COALESCE(processed_at, updated_at) <= now() - interval '30 days';
  GET DIAGNOSTICS purged = ROW_COUNT;
  RETURN purged;
END;
$$;

REVOKE ALL ON FUNCTION purge_refund_guest_contact() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT EXECUTE ON FUNCTION purge_refund_guest_contact() TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT EXECUTE ON FUNCTION purge_refund_guest_contact() TO playnex_app_qa;
  END IF;
END $$;

COMMIT;

-- migrate:down

BEGIN;
DROP FUNCTION IF EXISTS purge_refund_guest_contact();
DROP INDEX IF EXISTS ix_order_items_failed;
DROP INDEX IF EXISTS ix_order_items_awaiting_manual;
DROP INDEX IF EXISTS ix_conversations_order_item;
DROP INDEX IF EXISTS uq_refunds_one_active_per_conversation;
DROP INDEX IF EXISTS uq_conversations_one_open_manual_request;
DROP INDEX IF EXISTS uq_conversations_one_open_order_issue;
DROP INDEX IF EXISTS uq_conversations_one_open_general_user;
ALTER TABLE refunds
  DROP CONSTRAINT IF EXISTS ck_refund_guest_whatsapp_e164,
  DROP COLUMN IF EXISTS guest_whatsapp;
ALTER TABLE store_settings
  DROP CONSTRAINT IF EXISTS ck_settings_support_whatsapp_e164,
  DROP COLUMN IF EXISTS manual_fulfillment_alert_minutes,
  DROP COLUMN IF EXISTS support_email,
  DROP COLUMN IF EXISTS support_whatsapp;
ALTER TABLE conversations
  DROP CONSTRAINT IF EXISTS ck_conv_note_length,
  DROP COLUMN IF EXISTS note;
COMMIT;
```

- **No** crea tablas de entrega/chat (ya existen). **No** toca `0001/0002` ni `schema.sql` canónico. **No** toca `messages` (queda sin uso, §4 bis).
- `down` pierde el valor del setting (vuelve a default al re-aplicar), los contactos de soporte y el WhatsApp de invitado; no hay pérdida de historial financiero.
- Grants: se dejan los de `0001/0002`; `0007` **no** otorga permisos nuevos sobre `messages` (no se usa). **Única** función `SECURITY DEFINER`: `purge_refund_guest_contact()` (enmienda 2), con `REVOKE ALL ... FROM PUBLIC` y `GRANT EXECUTE` a `playnex_app_prod`/`playnex_app_qa` (patrón `0002`). Las columnas nuevas de `refunds`/`store_settings` heredan el grant de tabla existente; se verifica en apply (P5) y no se otorgan grants de tabla nuevos.
- ~~`uq_refunds_one_active_per_conversation` es la red de concurrencia de `requestRefund`~~ **Corregido 2026-12-10:** ese índice **se dropea** en `0011` (Pagos). Con una conversación por pedido y varios refunds (uno por ítem), la red de concurrencia y la unicidad de activas es **`uq_refunds_one_active_per_item`**; repetir la solicitud del mismo ítem es idempotente (mismo `refundId`). El índice de `0007` queda en el archivo de `0007` (no se edita) y su `down` de `0011` lo recrea.
- **Purga de contacto (enmienda 2):** `purge_refund_guest_contact()` corre por cron de ops (invocable; el cron es de ops, igual que la purga de tokens de Cuenta). Solo deja `guest_whatsapp = NULL` 30 días después de `done|rejected`; no borra filas y no toca `reason`/`guest_email`/notas. Su fallo no bloquea nada y no se loguea el valor purgado.

### 4 bis. Qué elimina la enmienda 1h y por qué

| Eliminado | Dónde vivía | Por qué |
|---|---|---|
| `messages` como hilo (INSERT de texto, `body` 1..4000, `kind='text'\|'credential'`, `sender_type`) | spec C1/C2/C6/C12, design §3/§6.5, tasks U9 | No hay conversación libre: la solicitud guarda su acción y su nota; un hilo de texto reabre la superficie que el DEV cerró (contenido libre, credenciales pegadas, moderación) |
| `purge_expired_chat` + `chat_retention_days` + función `SECURITY DEFINER` | spec E0/AC-S8, design §4, tasks U1.1b | Su justificación era **credenciales en texto plano** en `messages.body`. Sin mensajes, no hay secreto que purgar; el único texto es una nota ≤280 que se retiene con el historial del pedido (misma clase que `audit_log`) |
| `chat_auto_close_minutes` + sweep de inactividad (`auto-close.ts`) | spec C4/AC-C8, design §6.5/§7 paso 5 | El cierre es determinístico (entrega/refund resuelto o `close_request`); un TTL agregaba un job, un setting y una ventana de estados intermedios sin valor |
| Polling 5 s / 30 s / cursor `after` / `LIMIT 50` | design §2.5/§10, tasks U11.2 | Sin hilo no hay novedades que sondear; ver §2.5 |
| `read_at` / no leídos / badges de mensaje | design §9/§10 | Ídem: no hay mensajes que marcar leídos |
| Diferido #3 (cifrado de `messages.kind='credential'`) | spec/tasks/STATUS | Dependía de que existieran mensajes con credenciales |
| Endpoint `GET/POST /api/chat/conversations/[id]/messages` y `list-messages`/`post-message` | design §3/§8, tasks U9 | Reemplazados por `create-request` + `refund-request` + `close` |
| `MESSAGE_BODY_INVALID` | design §8 | No hay body; lo reemplaza `CHAT_NOTE_INVALID` (nota > 280 o con HTML/control) |
| Grants de `messages` en `0007` | design §4 | Sin uso: no se otorgan privilegios nuevos |
| Tabla `messages` (y `messages.read_at`, `ix_messages_unread`, `ix_messages_conversation`) | `0001_baseline.sql:541-560` | **No se dropea**: es schema existente con datos y `DELETE/DROP` es operación destructiva (constitución → datos destructivos: dump + aviso). Queda **sin uso**; su eliminación sería una limpieza aparte, no parte de `0007` |

**Excepción de la enmienda 2:** se reintroduce **una sola** función `SECURITY DEFINER`, `purge_refund_guest_contact()`, porque el DEV decidió purgar el WhatsApp opcional del invitado 30 días después del estado terminal. No reabre `purge_expired_chat`, `chat_retention_days` ni la purga de notas/historial: solo pone en `NULL` una columna de contacto de `refunds`.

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
   - `provider` → si `!port.isAvailable(provider)`: `failed(PROVIDER_PORT_UNAVAILABLE)` + attention; si disponible: `INSERT provider_orders (status='pending', provider=<resuelto por join A-2>, idempotency_key='<order_item_id>-<attempt_no>') ON CONFLICT (provider,idempotency_key) DO NOTHING` y `order_item.fulfillment_status='processing'`. **No se llama al proveedor en esta TX**: la ejecución es del tick del proveedor (§6.4).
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
  TickE->>DB: TX-Release: INSERT provider_orders(pending) + provider por join
  DB-->>TickE: commit
  TickV->>DB: claim intent pending
  TickV->>Port: fulfill(req) / reconcile(req) si ventana vencida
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

- `isAvailable(provider)===false` en la TX-Release → **no** se inserta intent; ítem `failed(PROVIDER_PORT_UNAVAILABLE)` + attention.
- Timeout ⇒ `provider_orders.status='unknown'` + `retry_count++`; reintento con **la misma** `idempotency_key`. `attempt_no` solo sube tras `failed` definitivo.
- Backoff y tope de intentos los fija el tick del proveedor (`PROVIDER_MAX_ATTEMPTS`); tras el tope → `failed` + attention + alerta.
- El barrido de `provider_orders` reintentables es del **tick del proveedor**, **no** del `fulfillment-tick`.
- **Enmienda A-1/A-2/A-3 (fundida, código ya en `main`):** puerto por proveedor (`isAvailable(provider)`), intent con `provider` por join, y request con `attemptNo`/`previousAttemptAt`/`externalRef` para que el adapter **reconcilie antes de crear** cuando la ventana venció (`reconcile?` opcional en contrato, obligatoria para ZonaMovie; solo lectura, nunca crea). `unavailableProviderPort` con firma nueva; callers (`consume-release.ts`, `entrega/infra/tick.ts`) pasan el `provider` del ítem.
- `completeProviderDelivery({ providerOrderId, content, externalOrderId, costTotalUsd })` (de esta fase) es el punto por el que Vemper entrega: ejecuta `TX-ProviderResult` y actualiza el pedido.

### 6.5 Solicitudes (antes chat)

| Caso de uso | Transacción | Guardas |
|---|---|---|
| `createRequest` | 1 TX | Validar tema/autorización + `note` (§2.6); `INSERT`; violación del unique ⇒ devolver la solicitud abierta existente (idempotente) |
| `refundRequest` | **sin TX propia** | Validar participante + vínculo con pedido/**ítem elegido** (`orderItemId` obligatorio, enmienda 3); `PaymentRefundPort.requestRefund` (Pagos abre su TX); idempotente **conversación + ítem**; **una activa por ítem** (`uq_refunds_one_active_per_item`); si Pagos responde `REFUND_ORDER_NOT_RELEASED`, copy genérico |
| `closeRequest` | 1 TX | `UPDATE ... WHERE id=$1 AND status='open' AND <participante>`; idempotente (0 filas ⇒ ya cerrada, sin error). **Enmienda 6 (corregida 2026-12-12):** fija `closed_by` (**uuid**, `userId` del cliente/admin; `NULL` si es el invitado por token) y `closed_by_type` (`'customer'` \| `'admin'` \| `'system'`; `admin` ⇒ `closed_by NOT NULL`) y escribe `audit_log` `chat.conversation_closed` con actor + vía; repetido ⇒ sin segunda fila de audit |
| `closeOnResolve` | misma TX del resolvedor | entrega manual del ítem ⇒ cierra su `manual_request`; refund `done\|rejected` ⇒ cierra la solicitud vinculada. **Enmienda 6:** `closed_by=NULL` + `closed_by_type='system'` + audit |
| **Terminalidad (enmienda 6)** | — | **No existe reapertura**: ninguna acción/endpoint vuelve una `closed` a `open`. Necesidad nueva ⇒ nueva conversación (sujeta a las reglas de unicidad de abiertas). UI: aviso "Solicitud cerrada" sin acciones en `/cuenta/soporte-garantias` y `/pedido/[id]`; badge `cerrada` + `closed_by_type` (y `closed_by` si hay usuario) en `/admin/conversaciones` |
| ~~`postMessage` / `autoClose`~~ | **eliminados** | No hay mensajes ni TTL (§4 bis) |

**Contrato `requestRefund` (enmienda 1h + enmienda 3 «por ítem», AC-C10/AC-C13/AC-C15):**

- Solo crea `refunds.status='requested'` (+ `conversation_id`, **`order_item_id` obligatorio y del pedido**, `reason`, `guest_whatsapp`), con `amount_bob` calculado en servidor (**prorrateo por línea**: `refundableBobByLine`, `refund-proration.ts` de Pagos + fx congelado), `payment_id` = único pago confirmado (`uq_payments_one_confirmed`, `0001:429`) y `destination` **provisional** = `wallet` si `orders.user_id` existe, `original_method` si es invitado (el admin elige el destino final al aprobar). **Nunca** `wallet_ledger` ni `done`.
- **Una activa por ítem** (`uq_refunds_one_active_per_item`, `0011` de Pagos): repetir sobre el mismo ítem con solicitud activa ⇒ `REFUND_ITEM_ALREADY_ACTIVE`; ítems distintos ⇒ solicitudes independientes. Errores nuevos que el adapter mapea 1:1: `REFUND_ITEM_NOT_IN_ORDER` (404), `REFUND_ITEM_ALREADY_ACTIVE` (409), `REFUND_EXCEEDS_ITEM_PAID` (409).
- **Contacto (enmienda 2):** si es invitado, `guestWhatsapp?` (E.164, opcional) se valida en servidor y se persiste en `refunds.guest_whatsapp`; solo lo lee Admin ORD. No se loguea, no va en DTO de cliente y se purga a los 30 días del estado terminal (`purge_refund_guest_contact`). Si llega con usuario registrado → `VALIDATION_FAILED`.
- Idempotente **conversación + ítem**: si ya hay `requested|approved|done` de ese ítem en esa conversación, devuelve ese `refundId`; otra conversación con el mismo ítem ⇒ `REFUND_ITEM_ALREADY_ACTIVE`. La red de concurrencia es `uq_refunds_one_active_per_item`; el índice por conversación de `0007` **se dropea** en `0011` (cierre 2026-12-10) y **no** hay rama de “colisión por conversación”.
- **Compuerta (cierre 2026-12-10):** si Pagos responde `REFUND_ORDER_NOT_RELEASED`, el chat no crea nada y muestra copy genérico sin mencionar antifraude (AC-C10).
- **Notificación (enmienda 3 + cierre 2026-12-10, AC-C16):** la transición encola un job en `jobs` en la misma TX (`dedup_key='refund:<id>:<status>'`); el worker consume `jobs` y usa el puerto `TransactionalEmail` de Checkout (plantilla `pagos.refund_state`); texto simple, sin motivo interno de rechazo, sin token de pedido (redirige a `/pedido/recuperar`). No hay envío directo/post-commit.
- **Vista por ítem (enmienda 3, AC-C15):** el DTO de vista expone el estado de reembolso **por ítem** en texto simple; el motivo interno de rechazo jamás sale por DTO ni correo.

**Corrección al "vía `createRefund`" del pedido:**

- ❌ Aprobar llamando `createRefund` tal cual.
- 💡 Hoy `createRefund` (`src/features/payments/lib/refunds.ts:24`) **inserta una fila nueva** `status='done'` y acredita el ledger para pedidos con usuario; usado para aprobar, deja la fila `requested` colgada y registra un segundo reembolso del mismo pedido.
- ✅ Pagos expone `approveRefundRequest(refundId, actorUserId, destination)` que **actualiza la fila `requested` existente**: `destination='wallet'` (solo registrado) ⇒ `status='done'` + `wallet_ledger` con `idempotency_key='refund:<refundId>'` en la misma TX; `destination='original_method'` (registrado o invitado) ⇒ `status='approved'` y luego `adminMarkRefundDone`; y `rejectRefundRequest(refundId, actorUserId, reason)` ⇒ `status='rejected'` (desde `requested|approved`). **El destino lo elige el admin al aprobar**; el de la solicitud es provisional y el monto no se recalcula (cierre 2026-12-10).
- Mientras esos casos de uso no existan (`NV-PAG-REFUND-APPROVE`), la pantalla de Admin ORD queda **bloqueada**; no se simula.

**Decisión (Admin ORD, `specs/admin` §5.2):**

- Cola `refunds.status='requested'` con pedido, cliente, monto, destino y antigüedad. Aprobar/Rechazar exige rol admin, rate limit y `audit_log` (`refund.approve`/`refund.reject` con motivo); la pantalla **no** calcula dinero.
- El admin elige al aprobar: **Acreditar a saldo** (`wallet`, solo registrado, ledger idempotente) o **Coordinar devolución** (`original_method`, registrado o invitado: `approved` → "Marcar devuelto" con `external_ref`; la transferencia se coordina **fuera del sistema**). Invitado: **solo** `original_method`.
- Ítem ya `delivered`: la solicitud existe igual; la decisión es solo del admin (AC-C13).
- Invitado: al crear la solicitud se genera token opaco (`generateOpaqueToken`), se guarda `access_token_hash` y se devuelve el plaintext **una vez** (mismo patrón que el token del pedido). `guest_email` se copia de `orders.guest_email`; `Q-REFUND-GUEST-CONTACT` queda **RESUELTA (DEV, enmienda 2)**: correo del pedido + WhatsApp opcional del formulario, coordinación fuera del sistema y purga a 30 días.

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
   - **Permanentes (nunca reintentan):** `UNKNOWN_FULFILLMENT_TYPE`, `PROVIDER_VARIANT_MISSING`. Su ruta: quedan `failed` + `needs_attention` visible en la cola admin; se resuelven por AC-E17 (stock) o por la decisión de reembolso del admin en `/admin/pedidos/reembolsos` (Admin ORD). **No** hay reintento automático ni “marcar entregado”.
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
- **Eliminados de este tick (enmienda 1h):** el auto-cierre por inactividad y `purge_expired_chat`. El cierre de solicitudes es determinístico (§6.5 `closeOnResolve`), no periódico.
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
| `/pedido/[id]` | GET (RSC) | sesión dueña o token en el **segmento** (nunca `?t=`) | `no-store` + `Referrer-Policy: no-referrer` **desde `src/proxy.ts` de Storefront** (dueño; matcher `/pedido/:path*`), Entrega no los implementa; DTO allowlist; sin analytics (AC-S9). Muestra el contacto de soporte de `store_settings` (solo lectura) |
| `deliverManualItem` (Action) | — | admin | `delivered_by` de sesión; audit; rate limit |
| `retryFailedItem` (Action) | — | admin | `failed → pending` por allowlist (§6.7); audit `delivery.retry`; re-encola `order.release`; rate limit |
| `releaseFailedItemStock` (Action) | — | admin | `reserved → void` con motivo (§6.8); audit `delivery.stock_released`; rate limit |
| `/admin/entregas-manuales` | GET (RSC) | admin | cola + umbral de settings |
| `/admin/conversaciones` | GET (RSC) | admin | bandeja de solicitudes paginada (sin hilo) |
| `/api/chat/conversations` | GET/POST | sesión (registrado) o token de pedido (invitado) | crear (acción + nota + `guestWhatsapp?`) / listar propias |
| `/api/chat/conversations/[id]/close` | POST | participante | `close_request` (idempotente) |
| `/api/chat/conversations/[id]/refund-requests` | POST | participante | `refund_request` → `PaymentRefundPort` (idempotente conversación + ítem) |
| `/cuenta/soporte-garantias` | GET (RSC) | sesión | UI de solicitudes del **registrado** (Cuenta); botones/acciones, sin polling (AC-S9 no aplica: no hay token) |
| `/soporte` | GET (RSC) | pública | contacto de soporte de `store_settings` (solo lectura; sin datos de pedido ni token) |

**No existen** `/chat` ni `/chat/[id]`: el invitado opera desde `/pedido/[id]` (token en el segmento) y el registrado desde `/cuenta/soporte-garantias`. `POST /api/chat/conversations/[id]/messages` **no existe** (eliminado con el hilo). La decisión del reembolso vive en Admin (`/admin/pedidos/reembolsos`, `specs/admin`).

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
| `CHAT_NOTE_INVALID` | 422 | Nota > 280, con `<`/`>` o caracteres de control |
| `REFUND_REQUEST_INVALID` | 422 | motivo vacío / sin vínculo |

Texto visible = catálogo del cliente; `detail` sin internals (patrón `sanitizePublicText`).

---

## 9. DTO allowlist y PII

| DTO | Incluye | Nunca incluye |
|---|---|---|
| Vista cliente de pedido | `publicCode`, `status`, ítems (`productTitle`, `variantName`, `quantity`, `fulfillmentStatus`, `deliveredAt`, `content[]` solo si autorizado) | `failure_reason`, `payload_enc`, `content_enc`, `cost_*`, `access_token_hash`, ids de `stock_units` |
| Lista admin entregas | `orderItemId`, `orderCode`, `clientEmail`, `productTitle`, `waitingMinutes`, `fulfillmentStatus` | contenido entregado, tokens, `payload_enc` |
| Chat cliente | `id`, `topic`, `status`, `note`, `createdAt`, `closedAt`, `refund{id,status,amountBob,destination,processedAt}` | `guest_email`, **`guest_whatsapp`**, `access_token_hash`, `sender_user_id` |
| Chat admin | + `clientEmail`, `orderCode`, `orderItemId`, `requestedAt` | tokens, hashes, otros usuarios |

- **`guest_whatsapp` (enmienda 2):** solo aparece en el DTO de **Admin ORD** (`specs/admin` AC-ORD-7), nunca en el DTO de cliente ni en listados de Cuenta/chat. Se purga a `NULL` 30 días después del estado terminal.

- `content` se descifra **solo** en el servidor, en el request autorizado; `Cache-Control: no-store`, sin `'use cache'`.
- Nunca se loguea contenido, token ni `note` de la solicitud.
- Retención: `deliveries`/`stock_units`/`refunds`/`conversations`/`audit_log` = historial (no se purga); `provider_requests` 90 días (comentario del schema). Sin `chat_retention_days` (§4 bis). **Excepción:** `refunds.guest_whatsapp` se pone en `NULL` a los 30 días del estado terminal (`purge_refund_guest_contact`); el resto de la fila se conserva.

---

## 10. UI (conformidad elevada)

- **No** se rediseña: se cablean los componentes existentes (`CredentialFields`, `ManualDeliveryPending`, `AccountAccessItem`, `StatusBanner`, `DataTable`, `AdminDrawer`).
- Antes de editar, citar el token/valor actual (regla `frontend-layers`), p. ej. `ADMIN_INPUT_CLASS`, `ACCOUNT_SECONDARY_CTA_CLASS`, `shadow-elevate-*`.
- Estados del pedido en cliente: `pending`/`reserved` → "Confirmando pago"; `awaiting_manual` → badge warning "En preparación"; `processing` → "Procesando"; `delivered` → success; `failed` → copy genérico "Estamos revisando tu pedido" (**nunca** `failure_reason`); `cancelled` → "Cancelado".
- **Solicitudes (antes chat):** lista de acciones como **botones** (`Solicitar entrega manual`, `Reportar problema`, `Solicitar reembolso`, `Cerrar`), un único campo opcional "Nota (opcional, máx. 280)" con contador, y una línea de estado. **Sin `Composer`, sin `ChatThread`, sin polling, sin indicador de "actualizando"**. Estados loading/vacío/error/cerrado/deshabilitado, focus visible, labels reales, touch targets ≥24 px. Se renderiza en `/cuenta/soporte-garantias` (registrado) y `/pedido/[id]` (invitado); **no** hay `/chat` ni `/chat/[id]`.
- **Formulario de reembolso del invitado:** campos correo (solo lectura, del pedido) + **WhatsApp opcional** con label real y ayuda (`+591…`, E.164); validación server-side; error inline AA. El WhatsApp nunca se refleja de vuelta en la UI ni en logs.
- La nota se muestra como texto plano (React escapa por defecto; prohibido `dangerouslySetInnerHTML`), con aviso "no compartas códigos ni contraseñas".
- Admin: `/admin/entregas-manuales` con umbral de `manual_fulfillment_alert_minutes` (reemplaza el 12 h mock); `/admin/conversaciones` bandeja de solicitudes (tabla, sin hilo); sin revelar contenido entregado.

---

## 11. Seguridad situacional

| Señal | Control |
|---|---|
| Tick | Bearer constant-time + advisory lock + rate limit implícito por lock |
| Acceso a contenido | Dueño o token; admin **no**; `no-store`; DTO allowlist |
| IDOR chat | Autorización por objeto en cada lectura/escritura; 404 sin filtrar existencia |
| Tokens | Opacos 256 bits; solo hash en BD; comparación timing-safe; rate limit de intentos. El token del pedido vive en el **segmento** de `/pedido/[id]`, se redacta del path en logs y nunca viaja por query string |
| Contacto del invitado | `refunds.guest_whatsapp` opcional E.164: solo Admin ORD, nunca en logs/DTO/audit; purga a 30 días del estado terminal |
| Admin mutaciones | Rol admin + rate limit + `audit_log` |
| Inputs | Validación Zod/servidor en frontera; `action` del catálogo; `note` ≤ 280 sin HTML; `fields` acotados |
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
| `chat/application/create-request.ts` | Guardas de tema/autorización + `note` |
| `chat/application/request-refund.ts` | Participante/vínculo/destino y "sin dinero" |
| `entrega/domain/content-envelope.ts` (`flattenForView`) | D2 → filas label/value; topes vista; passthrough (no muta input) |
| `entrega/domain/retry-policy.ts` | Allowlist de códigos reintentables (AC-E16) |

### Nivel 3 (integración `playnex_test`)

- `order.release` duplicado y concurrente (2 ticks).
- `own_stock` con `quantity>1`, faltante, blob corrupto, rollback parcial.
- `manual_chat` → `awaiting_manual` → entrega admin → `completed`; doble entrega.
- `provider` sin puerto → failed tipado; con puerto fake → timeout/reintento misma key; pending.
- Pedido `cancelled` + release espurio → no-op.
- Chat: crear general duplicada (idempotente), IDOR, token inválido, rate limit, nota inválida (> 280/HTML), `close_request`, cierre al resolverse, actuar sobre cerrada.
- Reembolso: puerto recibe `conversationId` + `orderItemId` + `reason` y **no** monto; idempotente conversación + ítem (2 POST del mismo ítem ⇒ 1 fila); `destination` provisional; **cero** filas en `wallet_ledger` y **cero** `status='done'` al solicitar; `REFUND_ORDER_NOT_RELEASED` ⇒ copy genérico.
- **Sin mensajes:** `SELECT count(*) FROM messages` = 0 tras crear/cerrar solicitudes y tras solicitar reembolso.
- Tick: auth, lock, presupuesto, stuck jobs; sin pasos de auto-cierre ni purga.
- **Config vs dato (AC-E15):** keyring ausente ⇒ la TX aborta, ningún ítem cambia, job con backoff hasta `dead` + alerta; blob corrupto o conteo distinto ⇒ ítem `failed` y job `done`.
- **Reintento/liberación (AC-E16/E17):** `failed → pending` solo con código reintentable; job `order.release` con `dedup_key` existente en `done` **no** bloquea el nuevo; `retryFailedItem` concurrente deja 1 solo re-encolado (409 el segundo); `releaseFailedItemStock` pasa `reserved → void` con `order_item_id NULL`, nunca `available`, y falla si el ítem está `delivered`.

### Segundo eje

- **Concurrencia:** dos workers compiten por el mismo ítem/orden.
- **Contrato:** shape `ProviderFulfillmentPort` / `PaymentRefundPort`; DTO allowlist.
- **Tiempo:** clock inyectable para staleness de entrega manual y TTL de checkout.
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
| P8 | `specs/pagos` `Q-GUEST-REFUND` + decisión 1h | `original_method` manual; `requestRefund` no acredita; Pagos expone `approveRefundRequest`/`rejectRefundRequest` (`NV-PAG-REFUND-APPROVE`) |
| P9 | **GL-1** variantes `provider_*` habilitadas | Verificado en repo: `v_variant_availability` devuelve disponible una variante `provider_*` con `provider_variants.is_active` (`0001_baseline.sql:724-741`) aunque Vemper no exista ⇒ hoy una compra puede terminar `failed(PROVIDER_PORT_UNAVAILABLE)` con el cliente ya pagado. Go-live exige `SELECT … FROM product_variants WHERE fulfillment_type IN ('provider_code','provider_topup') AND is_enabled` = 0 filas; el disable es operativo (Admin/Catálogo), esta fase no reescribe la vista |
| P10 | `messages` sin uso | No se borra (destructivo prohibido); no se lee/escribe ni se otorgan grants nuevos. Verificar en apply que ningún módulo lo importa y que `SELECT count(*) FROM messages` no crece tras las solicitudes |
| P11 | `Q-REFUND-GUEST-CONTACT` **RESUELTA (DEV, enmienda 2)** | Correo del pedido + WhatsApp opcional (E.164) capturado en la solicitud; visible solo Admin ORD; purgado a los 30 días del estado terminal (`purge_refund_guest_contact`). El reembolso se coordina fuera del sistema |
| P12 | Ruta del token del pedido | **Verificado:** `/pedido/[id]` con el token en el segmento (`src/app/(shop)/pedido/[id]/page.tsx:62-81`). Se elimina `?t=` y las rutas de UI `/chat`; los headers de `/pedido/:path*` los emite `src/proxy.ts` de **Storefront** (enmienda 3), no `next.config.ts` |
| P13 | Contacto del admin | `store_settings.support_email`/`support_whatsapp` (enmienda 2). Edición: Admin CFG; lectura: `/pedido/[id]` y `/soporte`. Se verifica en apply que `data/support.ts` deja de alimentar el bloque de contacto |

---

## 14. Checkpoint

**Diseño listo para apply. Aprobación APROBADA (sello 2026-12-09).** El apply corre en sesión propia.

---

📚 Referencias: `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `database/SKILL.md` (schema), `jobs-scheduling.md`, `error-contract`, `mutation-testing`, `test-infra`, `nextjs-reference` (rol por archivo), `frontend-layers.mdc`, `specs/{antifraude,pagos,checkout,catalogo,acceso}`.
