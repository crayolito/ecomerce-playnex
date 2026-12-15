# STATUS — Entrega + Chat (2026-12-03, enmendado 2026-12-10)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Escrito — evidencia de repo (schema, migraciones, front, infra) |
| `spec.md` | Enmendado (enmiendas 3-6 + corrección de la enmienda 6 el 2026-12-12) — **sellado 2026-12-12 (`sha256:a6e58e732dbb`)** |
| `design.md` | Enmendado (mismas enmiendas) — aprobación vía sello de la spec |
| `tasks.md` | Escrito; apply cerrado 2026-12-12 (unidades 9, 11 y 0016) |
| Código / migración `0007` | **Aplicado en `main`**; enmienda 6 corregida por migración aditiva **`0016_entrega_chat_cierre_trazado.sql`** |
| `sdd-gate approve specs/entrega-chat` | **SELLADO 2026-12-12 (`sha256:a6e58e732dbb`)** — el DEV delegó el estampado mecánico sobre el contenido que él mismo fijó; revertir es acción suya |

Propose: embebido en `design.md` §1 (opción A + tick dedicado).

---

## Decisiones registradas (no reabrir sin enmienda)

- **Tick DEDICADO** `POST /api/internal/jobs/fulfillment-tick`. Motivo: Antifraude fija que su tick no consume `fulfillment`; Pagos fija que su tick no consume `post_payment`; presupuesto y modo de fallo distintos (descifrado/cifrado local, escritura de entregas; **sin** llamadas al proveedor). Bearer `CRON_SECRET` timing-safe + advisory lock propio.
- **`order.release` duplicado = no-op por ítem.** No se apoya solo en `uq_jobs_dedup` (solo cubre `pending|processing`): lock de pedido + *claim* guardado por estado + `UNIQUE (order_item_id) WHERE status='delivered'`.
- **Chat sobre pedido `completed`:** `order_issue` y `general` permitidos; `manual_request` rechazado (ya no hay ítem `awaiting_manual`).
- **Stock `reserved` en rechazo antifraude:** lo libera `releaseStockForOrder` (dueño Checkout) en la TX de `paid→cancelled`; Entrega **no** recibe release en un rechazo y un release espurio sobre `cancelled` es no-op + audit. El fallo propio de `own_stock` **no** libera unidades al marcar `failed` (evita revender stock ilegible). **Corrección D-STOCK-PAID (enmienda 2026-12-08):** tras el pago, **ninguna TTL** reclama esas unidades — `releaseStockForOrder` solo actúa con `orders.status IN ('expired','cancelled')` (`src/features/checkout/lib/stock.ts:63-78`) y el sweep de expiración solo mueve `pending_payment→expired` (`expire-order.ts:11-22`). Quien las libera/reutiliza es **Entrega, por acción admin explícita**: `releaseFailedItemStock` (`reserved→void`, AC-E17) o el reintento `retryFailedItem` que reutiliza las mismas unidades (AC-E16).
- **Soporte por acciones tipadas, sin conversación libre.** El chat deja de ser un hilo: se ejecuta una **acción** (botón) y, opcionalmente, una **nota** corta (≤ 280, sin HTML). La tabla `messages` **no se usa** (ni se borra); la solicitud vive en `conversations` (`note`) + `refunds`. Enmienda 1h.
- **Sin tiempo real.** Se elimina el polling 5 s/30 s, el cursor `after` y el backoff: la vista es RSC y se revalida con `revalidatePath` tras la acción. Sin SSE/WebSocket.
- **Cierre determinístico, sin TTL.** La solicitud cierra al entregarse el ítem, al resolverse el refund (`done|rejected`) o por `close_request`; se elimina el sweep por inactividad (`chat_auto_close_minutes`). **Enmienda 6 (2026-12-10, corregida 2026-12-12):** el cierre queda **trazado y terminal** — `conversations.closed_by` (**uuid con FK a `users`**, `0001`) + `closed_by_type` (`customer`/`admin`/`system`; `admin` ⇒ `closed_by NOT NULL`, migración aditiva `0016`) + audit `chat.conversation_closed` idempotente; **no existe reapertura** (ni endpoint ni acción); necesidad nueva ⇒ nueva conversación bajo las reglas de unicidad; UI con aviso "Solicitud cerrada" sin acciones (Cuenta/invitado) y badge `cerrada` + quién cerró en Admin (AC-C17/AC-C18).
- **`own_stock`:** una sola `delivery` por ítem con `quantity` unidades; descifrado/cifrado **local** (AES-GCM), no API externa en TX. Faltante o blob corrupto → `failed` tipado, sin entrega parcial.
- **`provider_*`:** `ProviderFulfillmentPort` definido aquí (contrato canónico, dueño `0007`). **Entrega inserta el intent** `provider_orders(status='pending', idempotency_key='<order_item_id>-<attempt_no>')` en su TX-Release con el **`provider` real resuelto de `provider_variants`** (enmienda 4 / A-2); la **ejecución** (llamada HTTP, fuera de TX) es del tick del proveedor, que actualiza `processing/completed/failed/unknown` y reintenta. El puerto es **por proveedor** (A-1) y el request lleva `attemptNo`/`previousAttemptAt`/`externalRef` para **reconciliar antes de crear** (A-3; ZonaMovie: ventana 10 min, sin webhooks). Al `completed`, el tick del proveedor invoca `completeProviderDelivery(...)` (de esta fase) que escribe `deliveries` + estado del pedido. Sin implementación activa → `failed(PROVIDER_PORT_UNAVAILABLE)` + alerta; **jamás** se finge entrega.
- **Estados:** Pagos dueño de `paid`; Entrega dueña de `fulfilling` y `completed`. `completed` solo si todos los ítems ∈ `delivered|cancelled` y hay ≥1 `delivered`. `needs_attention` monótono (Entrega solo eleva; nunca baja).
- **Entrega manual:** `delivered_by` desde sesión (admin), nunca del body; `audit_log` sin contenido; rate limit.
- **Alerta `awaiting_manual`:** 15–30 min configurable (`manual_fulfillment_alert_minutes`, default 20); señal derivada en admin + `audit_log` dedup 6 h; **no** toca `needs_attention`.
- **Chat (solicitudes):** solo **acciones tipadas** (`create_request`, `refund_request`, `close_request`), sin mensajes de texto libre; nota opcional ≤ 280 sin HTML. Temas `manual_request|order_issue|general`; invitado por token (hash en BD, reusa `hashOpaqueToken`); una `general` abierta por usuario. `kind='credential'` y `messages` **no se usan**.
- **Retención:** **sin purga del historial**. Se eliminan `purge_expired_chat`, `chat_retention_days` y su función `SECURITY DEFINER`: la justificación era "credenciales en texto plano en `messages.body`", y ya no hay mensajes. La nota (≤ 280) se retiene con el historial del pedido. **Enmienda 2:** única excepción, `purge_refund_guest_contact()` pone `refunds.guest_whatsapp = NULL` 30 días después del estado terminal.
- **Reembolsos:** el chat solo **solicita** vía `PaymentRefundPort.requestRefund`, que **solo crea `refunds.status='requested'`** (idempotente por conversación; nunca `wallet_ledger`, nunca `done`; **no** reutiliza `createRefund`). **Decide el admin** en la cola de solicitudes de Admin (sección ORD): **el destino lo elige el admin al aprobar** — `wallet` (solo registrado, ledger `refund_credit`, `requested→done` en la misma TX) u `original_method` (registrado o invitado: `requested→approved` y luego `adminMarkRefundDone`); el destino de la solicitud es provisional. Ítem ya `delivered` ⇒ decisión solo del admin. `Q-REFUND-APPROVAL-OWNER` **RESUELTA**. **Enmienda 2:** `Q-REFUND-GUEST-CONTACT` **RESUELTA** — correo del pedido + WhatsApp opcional (E.164) capturado en la solicitud; visible solo Admin ORD; purgado a los 30 días del estado terminal. **Cierre 2026-12-10:** idempotencia **conversación + ítem** (una activa por ítem; `0011` de Pagos dropea `uq_refunds_one_active_per_conversation`), solicitud bloqueada con `REFUND_ORDER_NOT_RELEASED` si el pedido no está liberado por Antifraude (copy genérico) y notificación por outbox (`jobs`, `dedup_key='refund:<id>:<status>'`).
- **Token y rutas (enmienda 2):** la ruta real es `/pedido/[id]` con el token en el **segmento** (`src/app/(shop)/pedido/[id]/page.tsx:62-81`), nunca `?t=`; **no** existen rutas `/chat` (registrado en `/cuenta/soporte-garantias`, invitado en `/pedido/[id]`). los headers `Referrer-Policy: no-referrer` + `Cache-Control: no-store` de `/pedido/:path*` los emite el `src/proxy.ts` de Storefront (enmienda 3); token redactado en logs.
- **Contacto del admin (enmienda 2):** `store_settings.support_email`/`support_whatsapp`; edición en Admin CFG, lectura en `/pedido/[id]` y `/soporte`.
- **Fallos de entrega:** estado en `order_items.fulfillment_status='failed'` + `failure_reason` + `needs_attention`; vista admin propia. Separado de `fraud_decisions` y de la señal de Pagos.
- **Config vs dato (AC-E15):** `CONFIG_MISSING`/`KEYRING_INVALID` (y error de BD/transporte) **abortan la TX** y el job va a backoff → `dead` + alerta al agotar `max_attempts`; **ningún ítem** pasa a `failed`. Solo fallos de datos (conteo distinto, blob corrupto) marcan el ítem `failed`.
- **Ruta de fallos:** `retryFailedItem` (AC-E16) reintenta **solo** códigos reintentables (`OWN_STOCK_UNIT_COUNT_MISMATCH`, `OWN_STOCK_PAYLOAD_INVALID`, `PROVIDER_PORT_UNAVAILABLE`, `PROVIDER_FULFILLMENT_FAILED`) re-encolando `order.release` con `INSERT` directo (no `enqueueFraudJob`: corta con un job `done`). Permanentes (`UNKNOWN_FULFILLMENT_TYPE`, `PROVIDER_VARIANT_MISSING`) no reintentan: quedan visibles y se resuelven con AC-E17 o reembolso.
- **Migración `0007`:** **sí hace falta, pero es mínima y aditiva** (`conversations.note` + check, 1 setting de alerta, **`store_settings.support_email`/`support_whatsapp`**, **`refunds.guest_whatsapp` + check E.164**, 3 índices únicos de solicitudes, índice único de refund activo por conversación, índices de cola y `purge_refund_guest_contact()`). **Sin** purga de chat, sin settings de chat y con **una sola** función `SECURITY DEFINER` (la del WhatsApp del invitado, enmienda 2). No crea tablas de entrega/chat: ya existen en `0001`; `messages` queda sin uso. **`0016_entrega_chat_cierre_trazado.sql`** (aditiva, enmienda 6 corregida) agrega `conversations.closed_by_type` + checks; **no** convierte `closed_by` a texto: conserva el `uuid` con FK a `users` de `0001`.
- **Payload stock (Admin D2):** vista = `{ v:1, fields:[{label,value}] }` → una fila por campo en `flattenForView`; blob = **passthrough** (no valida/reescribe). Límites de vista ≤20 campos, label ≤40, value ≤2000, máx 50 filas.
- **`flattenForView` export:** `src/features/entrega/domain/content-envelope.ts` (`server-only`); Cuenta importa (cierra `Q-ENTREGA-FLATTEN-EXPORT`).

---

## Contratos con otras fases

| Fase | Contrato | Estado |
|---|---|---|
| **Antifraude** | Emite `fulfillment/order.release` (`{orderId,paymentId,releasedAt,via}`, dedup `order.release:<orderId>`); Entrega = único consumidor. Rechazo: `releaseStockForOrder` (Checkout) en la TX | Adoptado; no se edita |
| **Pagos** | Dueño de `paid` y de `refunds`: `requestRefund` (solo `requested`) y `approveRefundRequest`/`rejectRefundRequest` (decisión del admin). Chat/Entrega no acreditan | Puerto `PaymentRefundPort`; decisión ejecutada en Pagos (`NV-PAG-REFUND-APPROVE`) |
| **Checkout** | Reserva `own_stock` (`reserved`+`reserved_until`), emite token de pedido, TTL de reserva; congela `fx_rate_to_bob` SIEMPRE (BOB y USD) | Dependencia de orden `0004` |
| **Admin** | Produce `stock_units.payload_enc` con envelope **D2** `{v:1,fields[]}` | Vista alineada (AC-E13) |
| **Catálogo** | Consume `v_variant_availability` (Vemper redefine); no define shape de payload stock | Alineado |
| **Cuenta** | Importa `flattenForView` server-only; no reimplementa | `Q-ENTREGA-FLATTEN-EXPORT` cerrada |
| **Vemper** | Implementa el `ProviderFulfillmentPort` (idéntico); ejecuta el intent `provider_orders` que Entrega inserta (HTTP fuera de TX); llama `completeProviderDelivery` al `completed`; redefine `v_variant_availability` fail-closed | **ALINEADO** |
| **Acceso** | `getSession`, `hashOpaqueToken`/`verifyOpaqueToken`, rate limit, error-contract | Reutilizado tal cual |

---

## Reconciliaciones (sin editar otros specs)

| Spec | Situación | Resolución de esta fase |
|---|---|---|
| `specs/pagos/` | `Q-GUEST-REFUND` **ABIERTA** (invitado bloqueado en su design) vs decisión cerrada del DEV | Esta fase fija **invitado ⇒ `original_method` manual**. Pagos debe alinear su servicio |
| `specs/checkout/` | `design.md` menciona “unique order_issue open” | `0007` usa `CREATE UNIQUE INDEX IF NOT EXISTS` y verifica en apply (P2) |
| `specs/antifraude/` | Cola admin no mezcla `fulfillment_status=failed` ni `needs_attention` | Entrega tiene su vista propia; no toca `fraud_decisions` |
| `sdd.paths.json` | Faltan señales de `features/entrega|chat` | Agregar en apply (P9); el gate igual se dispara por `db/migrations/**` y `**/app/api/v*/**` |

---

## Tabla de cruce FINAL (post-enmienda flatten + alineación Vemper/Catálogo)

| Eje | Entrega (`0007`) | Vemper (`0008`) | Vecino | Sin contradicción |
|---|---|---|---|---|
| **Puerto** | **Dueña** de `ProviderFulfillmentPort` (contrato canónico) | Implementa el mismo contrato; **no** crea un segundo puerto | — | Firma idéntica: `isAvailable()` + `fulfill(req)`; `delivered\|pending\|failed(retryable)` |
| **Cola `fulfillment/order.release`** | **Único consumidor** | **No consume** | Antifraude `0006` emite | ✔ |
| **`provider_orders`** | INSERT intent `pending` + `idempotency_key` en TX-Release | UPDATE `processing/completed/failed/unknown` + `retry_*` + payloads | — | ✔ |
| **Llamada HTTP al proveedor** | **No** | `fulfill()` **fuera** de TX | — | ✔ (nunca API externa en TX) |
| **`deliveries` (source='provider')** | Escribe vía `completeProviderDelivery(...)` | Invoca `completeProviderDelivery` al `completed` | — | ✔ (una sola delivery) |
| **`deliveries` (own_stock/manual)** | Escribe | No toca | Admin produce payload D2 en stock | ✔ |
| **Estados de `orders`** | Dueña de `fulfilling`/`completed` | No escribe `orders` | Pagos dueño de `paid` | ✔ |
| **FX congelado** | No toca | No aplica (costo USD espejo) | Checkout `0004` congela `fx_rate_to_bob` **SIEMPRE** (BOB y USD) | ✔ |
| **Migración** | `0007_entrega_chat.sql` (aditiva) | `0008_vemper.sql` (aditiva) | Acceso `0002` → Catálogo `0003` → Checkout `0004` → Pagos `0005` → Antifraude `0006` → `0007` → `0008` | ✔ |
| **`v_variant_availability`** | Consume (no redefine) | **Redefine** fail-closed por saldo | Catálogo `0003` consume (no redefine) | ✔ |
| **Aplanado vista / Cuenta** | `flattenForView` D2 + passthrough; export `content-envelope.ts` server-only | — | Cuenta importa; Admin D2 produce | ✔ (cierra `Q-ENTREGA-FLATTEN-EXPORT`) |
| **Retención** | **Sin purga**: no hay mensajes ni credenciales; la nota ≤ 280 se retiene con el historial del pedido | `purge_provider_requests` (90 d) | — | ✔ |

### NO VERIFICADO vigente (no bloquea specs)

| ID | Dato | Impacto / dueño |
|---|---|---|
| `Q-VEMPER-FULFILLMENT-API` | Endpoints/payloads/estados de Vemper | Bloquea ejecución real del puerto (Vemper U0) |
| `Q-PROVIDER-SETTLEMENT` | Pago al proveedor y reintento definitivo | Pagos/Vemper |
| `Q-CHECKOUT-ORDER-ISSUE-INDEX` | Si `0004` crea "unique order_issue open" | `IF NOT EXISTS` + verificación en apply |
| Formato del keyring de claves | `PLAYNEX_DATA_KEYRING` como keyring (byte de versión, clave por tienda) | El DEV define el formato y aporta la clave |

---

## Preguntas abiertas / NO VERIFICADO

| ID | Pregunta | Estado | Impacto |
|---|---|---|---|
| `Q-KEYRING-KEY-SOURCE` | Origen runtime de la clave AES-256 de 32 bytes. **RESUELTA por diseño**: un **cargador server-only único** lee `PLAYNEX_DATA_KEYRING` como **keyring con byte de versión de clave** (una clave distinta por tienda), jamás en BD ni en logs; es la **Unidad 0** de `tasks.md`. La clave real **solo la aporta el usuario**. Sin clave → `own_stock` falla tipado + alerta | **RESUELTA (diseño)**; clave real = acción del usuario | Define cómo se descifra `payload_enc` |
| `Q-STOCK-PAYLOAD-SHAPE` | Estructura JSON de `stock_units.payload_enc` | **CERRADA (vista)** — Admin D2; Entrega aplana + passthrough | AC-E13 |
| `Q-ENTREGA-FLATTEN-EXPORT` | Path importable de `flattenForView` | **CERRADA** — `src/features/entrega/domain/content-envelope.ts` (`server-only`) | Cuenta U0.5 / AC-E14 |
| `Q-VEMPER-FULFILLMENT-API` | Endpoints/payloads/estados de Vemper | **NO VERIFICADO** | Solo puerto; sin adapter |
| `Q-PROVIDER-SETTLEMENT` | Pago al proveedor y reintento definitivo | **NO VERIFICADO** | Política de reintento documentada; conciliación fuera |
| `Q-CHECKOUT-ORDER-ISSUE-INDEX` | Si `0004` crea el índice de `order_issue` | **NO VERIFICADO** | `IF NOT EXISTS` + verificación en apply |
| `Q-REFUND-APPROVAL-OWNER` | **¿Quién aprueba `refunds.status='requested'`?** **RESUELTA (DEV, enmienda 1h):** decide el **admin** en la cola de solicitudes de Admin (sección ORD); la ejecución del dinero queda en Pagos (`approveRefundRequest`/`rejectRefundRequest`). El chat solo crea `requested` | **RESUELTA (DEV)** | Admin (superficie) + Pagos (ejecución) |
| `Q-REFUND-GUEST-CONTACT` | **¿Cómo se contacta al invitado** para coordinar el reembolso `original_method`? | **RESUELTA (DEV, enmienda 3 de `spec.md`, 2026-12-09):** contacto = **email del pedido** (obligatorio en front y backend, `ck_order_buyer`) + **WhatsApp opcional** (enmienda 2); los cambios de estado del reembolso notifican por el puerto `TransactionalEmail` existente (AC-C16); el usuario ve el estado en texto simple **sin** motivo interno de rechazo; purga del WhatsApp a 30 días (ya vigente). La coordinación del dinero sigue fuera del sistema | **RESUELTA (DEV)** | No bloquea |
| `NV-PAG-REFUND-APPROVE` | `approveRefundRequest`/`rejectRefundRequest` **no existen** en Pagos (`createRefund` inserta fila nueva y acredita; `adminMarkRefundDone` solo lo usan tests) | **NO VERIFICADO** | Bloquea la pantalla de decisión de Admin ORD; no se simula |

Ninguna bloquea la aprobación de **specs**; P7/P8/P12 sí bloquean partes del **apply** (`Q-REFUND-GUEST-CONTACT` quedó RESUELTA por la enmienda 3 del 2026-12-09).

> **Enmienda 3 «reembolso por ítem» (2026-12-09):** `spec.md` enmendado (AC-C10/C11/C15/C16, `PaymentRefundPort` con `orderItemId` obligatorio, contacto del invitado resuelto) y `design.md`/`tasks.md` alineados. Sello previo `sha256:29c3115505cd` queda invalidado. `NV-PAG-REFUND-APPROVE` ahora incluye los códigos nuevos (`REFUND_ITEM_NOT_IN_ORDER`, `REFUND_ITEM_ALREADY_ACTIVE`, `REFUND_EXCEEDS_ITEM_PAID`) y el prorrateo por línea de Pagos.

---

## Diferidos (2 / máximo 3)

| # | Ítem | Fase dueña | Disparador |
|---|---|---|---|
| 1 | Implementación real de `ProviderFulfillmentPort` (Vemper) | Vemper | Credenciales + API verificada |
| 2 | Entrada de cron **única** de ops: un script que llama en secuencia a los ticks (pagos, antifraude, `fulfillment-tick`, `vemper-sync`, `vemper-tick`, checkout); cada endpoint conserva su advisory lock | ops/deploy | Go-live del cron (ruta + secreto son Must) |

El anterior #3 (cifrado de `messages.kind='credential'`) se eliminó: no hay mensajes ni credenciales en el módulo.

---

## Qué falta aprobar

1. DEV revisa y aprueba **`spec.md`**.
2. DEV revisa y aprueba **`design.md`**.
3. Tras OK: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/entrega-chat` (lo sella el DEV).
4. Apply en **sesión nueva** siguiendo `tasks.md` (no en este chat).
5. `Q-KEYRING-KEY-SOURCE` **resuelto por diseño** (Unidad 0: cargador server-only único). El DEV aporta la clave real antes de la unidad 3. `Q-VEMPER-FULFILLMENT-API` sigue **NO VERIFICADO**: bloquea la ejecución real del puerto, no el contrato.

---

## Enmienda corta (2026-12-03) — flatten D2 + export

- Spec/design/tasks/STATUS: AC-E13/E14; vista D2; passthrough; export server-only.
- Commit pathspec: `specs/entrega-chat/` **y** `specs/catalogo/` (misma enmienda).
- Aprobación DEV: **SELLADA 2026-12-10** (`sha256:3782b22f6731`). Gate: **sellado**.
- Autor: identidad git local del DEV. Sin `Co-authored-by`. Sin `--no-verify`.

---

## Enmienda (2026-12-08) — config vs dato, retry/liberación, refund, seguridad de rutas, GL-1

- **AC-E15** (nuevo): `CONFIG_MISSING`/`KEYRING_INVALID` no marcan ítems `failed`; el job reintenta con backoff y va a `dead` + alerta al agotar `max_attempts`. Solo fallos de datos marcan el ítem. design §6.2/§7 actualizados.
- **AC-E16** (nuevo): `retryFailedItem` guardado (`failed→pending` solo para allowlist), audit `delivery.retry`, rate limit, re-encola `order.release` con `INSERT` directo. design §6.7/§8, tasks U7.
- **AC-E17** (nuevo): `releaseFailedItemStock` (`reserved→void` con motivo; nunca `available`). design §6.8; **corrige design §2.4 D-STOCK-PAID**: ninguna TTL reclama `reserved` de pedidos `paid`; el dueño es Entrega por acción admin.
- **AC-S9** (enmienda 2, corregido en enmienda 3): el token va en el **segmento** de `/pedido/[id]` (nunca `?t=`); **no** hay rutas de UI `/chat`. Los headers `Referrer-Policy: no-referrer` + `Cache-Control: no-store` los emite el **`src/proxy.ts` de Storefront** (dueño; matcher `/pedido/:path*`), **no** `next.config.ts`; token redactado en logs. tasks U8.2b/U11.2b.
- **Reembolso:** `requestRefund` solo crea `refunds.status='requested'`; **no** reutiliza `createRefund` (acredita `done` + `wallet_ledger`); ítem `delivered` ⇒ decisión admin (AC-C13); `Q-REFUND-APPROVAL-OWNER` **RESUELTA** (decide el admin, ejecuta Pagos); **`Q-REFUND-GUEST-CONTACT` RESUELTA (enmienda 2)**: correo del pedido + WhatsApp opcional E.164, visible solo Admin ORD, purgado a 30 días (AC-C14).
- **GL-1:** ninguna variante `provider_*` habilitada hasta que Vemper cierre (hoy `v_variant_availability` la marca disponible). tasks P11 + design §13 P9.
- **`purge_expired_chat`**: ~~sin tabla temporal~~ **eliminado** por la enmienda 1h (no hay mensajes ni credenciales que purgar).
- **Payload `order.release`** verificado contra repo: `src/features/antifraud/data/jobs.ts:39-50` coincide con el spec; sin cambios de contrato.
- Comando de sello (lo ejecuta el DEV): `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/entrega-chat`.
- Aprobación DEV: **APROBADA** (sellado 2026-12-09). Sin `Co-authored-by`, sin `--no-verify`.

---

## Enmienda 1h (2026-12-08) — acciones tipadas, sin polling ni purga, decisión de reembolsos

**Spec/design/tasks/STATUS actualizados.** Ninguna fila queda con el modelo anterior.

- **El chat no es conversación libre:** catálogo cerrado de acciones (`create_request`, `refund_request`, `close_request`) sin mensajes; nota opcional ≤ 280, trim+NFC, sin HTML ni control chars, render como texto. `messages` **no se usa** (no se borra). AC-C1..C13 reescritos; design §2.6 nueva.
- **Se elimina (y por qué):** polling 5 s/30 s/cursor (design §2.5, ver tabla §4 bis), `purge_expired_chat` + `chat_retention_days` + `SECURITY DEFINER` (su motivo eran credenciales en `messages.body`), `chat_auto_close_minutes` + sweep (cierre determinístico), `read_at`/no leídos, el diferido #3, el endpoint `[id]/messages` y `MESSAGE_BODY_INVALID`. Lista completa en design §4 bis.
- **`0007` se achica:** `conversations.note` + check, `manual_fulfillment_alert_minutes`, 3 índices únicos de solicitudes, `uq_refunds_one_active_per_conversation`, índices de cola. Nada destructivo.
- **Reembolsos:** `requestRefund` solo crea `requested` (idempotente por conversación, `reason` = nota, `amount_bob`/`destination` resueltos en servidor). **Decide el admin** en Admin ORD (`/admin/pedidos/reembolsos`). Usuario registrado ⇒ billetera BOB; invitado ⇒ `original_method` manual (solo estado). **Corrección:** aprobar **no** puede llamar `createRefund` tal cual (inserta fila nueva y acredita); Pagos debe exponer `approveRefundRequest`/`rejectRefundRequest` sobre la fila `requested` (design §6.5, `NV-PAG-REFUND-APPROVE`).
- **Preguntas:** `Q-REFUND-APPROVAL-OWNER` **RESUELTA** (admin); nueva **`Q-REFUND-GUEST-CONTACT`** abierta (¿cómo se contacta al invitado: correo del pedido?).
- Aprobación DEV: **APROBADA** (sellado 2026-12-09). Sin `Co-authored-by`, sin `--no-verify`.

---

## Enmienda 3 (2026-12-08) — headers delegados y dueño del DTO

- **E1 — AC-S9 reescrito:** los headers de `/pedido/:path*` los emite el **único** `src/proxy.ts` de Storefront (AC-SF-18). Entrega **no** implementa headers, **no** toca `next.config.ts` y **no** duplica el matcher. Evidencia de cobertura: test HTTP de Storefront sobre HTML y RSC.
- **E2 — AC-E18 (nuevo):** Entrega es dueña de `OrderDeliveryViewDTO`/`OrderDeliveryItemDTO` y de su lector (`application/get-order-delivery-view.ts`: authz, descifrado, `flattenForView`, allowlist). Exporta además `ports/order-delivery-view-port.ts` (`getOrderDeliveryView({ orderId })`) para que **Storefront** lo consuma y no duplique query ni allowlist. Prohibido un `order-delivery-view.ts` fuera de `features/entrega`.
- **E3 — rutas confirmadas:** `grep` de `/chat` en spec/design/tasks no deja rutas de **UI** (solo `api/chat/**`, que es API) y **no** queda `?t=`; el token viaja en el segmento.
- Aprobación DEV: **APROBADA** (sellado 2026-12-09). Sin `Co-authored-by`, sin `--no-verify`.

---

## Enmienda 6b (2026-12-12) — el cierre conserva la FK a `users`

- **Qué se corrige:** la enmienda 6 decidía `closed_by` como **columna `text`** con CHECK (`'guest' | uuid | 'system'`). Eso **perdía la FK a `users`** y mezclaba actor con tipo en una sola columna.
- **Modelo final:** `conversations.closed_by` sigue siendo **`uuid REFERENCES users(id)`** (ya existente en `0001`, no se toca) y se agrega `conversations.closed_by_type text CHECK IN ('customer','admin','system')` con la regla **`admin ⇒ closed_by NOT NULL`** (`ck_conv_closed_by_admin`). Invitado ⇒ `closed_by NULL` + `customer`; `closeOnResolve` ⇒ `closed_by NULL` + `system`. Filas históricas quedan con `closed_by_type NULL`.
- **Migración:** `0016_entrega_chat_cierre_trazado.sql` (aditiva, `down` reversible: dropea los checks y la columna) + `db/schema.sql` regenerado. La numeración `0017` es de otra sesión.
- **Artefactos tocados:** `spec.md` (header + AC-C17/AC-C18 + path de la migración), `design.md` (§4 DDL, tabla de acciones §2 y §6.5), `tasks.md` (9.4, 9.7, 11.3) y este STATUS. **`specs/cuenta/spec.md` NO se toca**: está sellada y editar su `spec.md` invalidaría su sello; la redacción espejo de Cuenta se propuso en `specs/cuenta/ENMIENDA-cierre-solicitudes.md`.
- **Sello:** invalidado por el cambio de texto de `spec.md`. El DEV delegó expresamente el estampado mecánico en la sesión del 2026-12-12 (“go, hacé todo vos, no me pidas nada manual”) sobre el contenido que él mismo fijó en la Fase 1; el sello se corrió con `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/entrega-chat` y el resultado quedó en el `spec.md` de este commit. La **decisión** de aprobar es del DEV; el agente solo ejecutó el comando. Re-sellarlo o revertirlo sigue siendo una acción del DEV.

---

## Apply — evidencia (2026-12-12, worktree `playnex-reveal`, rama `feat/reveal-cierre`)

| Unidad | Commit | Qué quedó |
|---|---|---|
| Enmienda 6b — DDL | `e58e41f` | `db/migrations/0016_entrega_chat_cierre_trazado.sql` (aditiva): `conversations.closed_by_type` (`customer`, `admin`, `system`), `ck_conv_closed_by_type` y `ck_conv_closed_by_admin` (`admin ⇒ closed_by NOT NULL`). `closed_by` sigue siendo `uuid REFERENCES users(id)`; `0001` no se toca. `db/schema.sql` regenerado. |
| AC-E19 / AC-E19b — reveal por ítem | `1b9aded` | `ports/delivery-content-port.ts` + `application/get-item-content.ts`: id fuera de forma ⇒ 404 antes de tocar la BD, rate limit por usuario antes de consultar, `canRevealOrderContent` (el admin **no** revela), descifrado con el keyring propio y `flattenForView` (≤50 filas, valor ≤2000). Toda negativa es `RESOURCE_NOT_FOUND` sin filtrar si el ítem existe; authz denegada y rate limit quedan como evento de seguridad. |
| AC-C17 / AC-C18 — cierre trazado | `ba92d15` | `close-request` / `close-on-resolve` / `create-request`: cada cierre escribe `closed_by` (uuid) + `closed_by_type` y deja audit idempotente `chat.conversation_closed`. Invitado y `closeOnResolve` ⇒ `closed_by NULL` con tipo `customer`/`system`. |
| UI del cierre | `9806911` | `/admin/conversaciones` (bandeja real; las cerradas son solo lectura, sin acción de reapertura) y aviso «Solicitud cerrada» en `/cuenta/soporte-garantias`. |

**Pendiente declarado:** `/pedido/[token]` (invitado) no tiene vista de chat en el repo; el aviso de cierre se agrega cuando exista esa superficie.

**Verify:** cada commit con `npm run sdd:verify` exit 0 (15 gates con BD real en `:5433`) y worktree == index al momento del commit.

---

## Reglas y skills usadas en esta sesión

**Reglas:** `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc` (referencia ciclo), `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc` (sin `mem_*` por pedido).

**Skills / refs:** `database` (schema/migraciones), `jobs-scheduling.md`, `data-safety` (señal), `error-contract`, `mutation-testing`, `test-infra` (señal), `nextjs-reference` (rol por archivo), `frontend-layers.mdc`.

**Agentes:** escritura de artefactos en línea por el orquestador; gate sin sellar; sin apply.

---

## Siguiente paso

1. Unidades 9-11 y enmienda 6 **aplicadas y verificadas** en `feat/reveal-cierre`.
2. Falta lo que no depende de esta spec: la vista de chat del invitado en `/pedido/[token]` (pendiente declarado arriba) y el merge de la rama, que decide el DEV.
