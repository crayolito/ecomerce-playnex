# Spec — Vemper (fulfillment automático)

> Feature: `vemper` · Fecha: 2026-12-03 · Migración reservada **`0008_vemper.sql`** (aditiva)
> Fuentes: `specs/vemper/explore.md` + hechos cerrados del pedido + repo (`schema.sql`, `db/migrations/`)
> **Aprobación DEV: PENDIENTE** · **Gate: sin sellar**
> Propose: omitido (dirección cerrada por stakeholders).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

---

## 1. Problema

PlayNexStore vende variantes `provider_code` y `provider_topup` cuyo fulfillment depende de **Vemper** (API v2, precios USD, saldo prepago). Hoy **no existe** cliente HTTP, sincronización de catálogo del proveedor, vinculación admin de variantes, creación de órdenes idempotente, manejo de webhook/sondeo, ni alertas de saldo. El baseline **ya modela** `provider_variants`, `provider_sync_runs`, `provider_orders`, `provider_requests`, `webhook_events` y `deliveries`, pero su CHECK de variantes quedó **incompatible** con el modelo de precios de Catálogo `0003`.

El riesgo real es doble compra: crear una segunda orden en el proveedor mientras la primera sigue `processing` o en estado desconocido. Todo el diseño gira alrededor de no permitirlo.

---

## 2. Scope (MoSCoW)

### Must

1. **Cliente HTTP Vemper** (`api/v2`, USD) con timeouts, reintentos clasificados y registro en `provider_requests` (sin secretos).
2. **Sync de catálogo + saldo** cada 10–15 min al espejo (`provider_variants`, `provider_sync_runs`) con **advisory lock de un solo vuelo**. El sync **nunca** publica ni enciende `is_enabled`.
3. **Imágenes**: descargar la imagen del proveedor y **re-subirla a Cloudinary propio**; persistir **solo `public_id`**.
4. **Vinculación admin** de `provider_code`/`provider_topup` a `provider_variants`, con **precio derivado** por el modelo de Catálogo (costo USD × tipo de cambio × margen), calculado en servidor y **nunca almacenado**.
5. **`ProviderFulfillmentPort`**: contrato **canónico e idéntico** al de `specs/entrega-chat` (`0007`): `isAvailable()` + `fulfill(req)` → `delivered | pending | failed(retryable)`; el estado se confirma por sondeo/webhook sobre `provider_orders`. **No** se crea un segundo puerto y **no** se consume `order.release` (consumidor único = Entrega). Al `completed`, Vemper invoca `completeProviderDelivery(...)` de Entrega.
6. **Idempotencia** `idempotency_key = <order_item_id>-<attempt_no>`. Entrega inserta el intent `provider_orders(pending)` en su TX-Release; Vemper lo ejecuta (HTTP **fuera** de TX) y actualiza `processing/completed/failed/unknown`. **Prohibido** crear una segunda orden con la primera `processing`/`unknown`; `attempt_no` solo sube tras `failed` definitivo.
7. **Webhook** (`order.completed`/`order.failed`): body crudo + `timingSafeEqual`, `event_id = <order_id>:<status>`, solo dispara y luego `GET /orders/:id`.
8. **Sondeo lento de respaldo** con backoff + jitter para `processing`/`unknown`.
9. **Clasificación de errores**: `timeout`/`5xx`/`429` → reintento (misma clave); `400` → `fulfillment_failed` + alerta + resolución por chat. Un job reintenta al recuperarse el saldo; **sin botón manual**.
10. **Alertas**: saldo bajo (`store_settings.provider_low_balance_usd`) y fallo de fulfillment; **ocultar productos fail-closed** cuando el saldo está bajo o desconocido (balance/umbral NULL o sync `ok` > 3 intervalos).
11. **Observabilidad**: `provider_requests` con `correlationId` y **retención de 90 días**.
12. **Migración `0008_vemper.sql`** aditiva que reconcilia los CHECKs con Catálogo `0003`, agrega `image_public_id` y el estado de alerta, y redefine la vista de disponibilidad.
13. **El proveedor es invisible para el cliente**: nombre, ids, texto de error y estructura del proveedor no salen en DTOs ni mensajes.

### Should

- Panel admin con historial de `provider_sync_runs` (último saldo, `items_seen/changed`, error) y cola de fallos de fulfillment.
- Métrica de latencia/errores del cliente Vemper derivada de `provider_requests`.

### Won't

- Cobro, reembolso y `order.paid` (Pagos `0005`).
- Consumir `order.release` / score antifraude (Antifraude `0006` emite; **Entrega `0007` consume**; Vemper solo ejecuta el intent).
- Freeze de `fx_rate_to_bob` y creación de pedidos (Checkout `0004`).
- Webhooks de stock: **no existen** en Vemper.
- Editar `schema.sql` canónico, `package.json`, `.cursor/` o Dokploy.
- Botón de reintento manual de fulfillment.

---

## 3. Invariantes y contrato del puerto (no negociables)

| ID | Invariante |
|---|---|
| **INV-1** | Nunca se llama una API externa dentro de una transacción de BD. La llamada HTTP ocurre fuera; el resultado se persiste en una TX corta. |
| **INV-2** | Dinero en `numeric`, nunca `float`; costo en USD `numeric(14,4)`; precio en Bs derivado por Catálogo. Todo timestamp en `timestamptz` UTC. |
| **INV-3** | Precio, saldo y estado salen del **servidor**. El cliente nunca envía ni decide costo, margen ni saldo. |
| **INV-4** | Idempotencia en creación de orden y webhook. `provider_orders` tiene `UNIQUE(provider, idempotency_key)` y `uq_provider_orders_one_live` por `order_item_id`. |
| **INV-5** | Con la primera orden en `processing` o `unknown` **no se crea** una segunda. Solo `failed` definitivo habilita `attempt_no+1`. |
| **INV-6** | El webhook no se procesa sin firma válida; el cuerpo firmado es el **crudo**. |
| **INV-7** | `event_id = <order_id>:<status>` y `UNIQUE(source, event_id)` impiden doble proceso. |
| **INV-8** | Sync nunca publica: no toca `product_variants.is_enabled` ni `products.status`. |
| **INV-9** | Un solo vuelo de sync (advisory lock). Dos corridas → una ejecuta, la otra sale sin error. |
| **INV-10** | `400` de negocio de Vemper **no se parsea por texto**: se trata como fallo de negocio uniforme; su texto nunca llega al cliente. |
| **INV-11** | Secretos solo en env; nunca en `provider_requests`, `provider_orders`, logs ni errores. |
| **INV-12** | `provider_requests` se purga a 90 días; `webhook_events` es historial de negocio y no se borra por esta fase. |
| **INV-13** | **Visibilidad fail-closed**: se ocultan las variantes `provider_*` si `provider_balance_last_usd IS NULL`, `provider_low_balance_usd IS NULL`, `balance < umbral`, o el último `provider_sync_runs` con `status='ok'` es más viejo que 3 intervalos del sync (45 min). |
| **INV-14** | **Entrega es el único consumidor de `order.release`**. Vemper **no** lee esa cola: ejecuta el intent `provider_orders(pending)` que Entrega deja en su TX-Release. |

---

## 3.1 Contrato canónico del puerto (IDÉNTICO a `specs/entrega-chat/spec.md` §2)

`specs/entrega-chat` (`0007`) es la fase **dueña** del contrato. Vemper lo implementa tal cual; **no** se duplica ni se renombra.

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

| Responsabilidad | Entrega (`0007`) | Vemper (`0008`) |
|---|---|---|
| INSERT intent `provider_orders(pending)` + `idempotency_key` | **Sí** (TX-Release) | No |
| Llamada HTTP al proveedor | No | **Sí** (`fulfill`, fuera de TX) |
| UPDATE `provider_orders` `processing/completed/failed/unknown`, `retry_*`, payloads | No | **Sí** |
| `deliveries(source='provider')` + ítem `delivered` + estado del pedido | **Sí** (vía `completeProviderDelivery`) | Invoca |
| `provider_requests`, `webhook_events`, `provider_variants`, `provider_sync_runs` | No | **Sí** |

- **Timeout:** `fulfill()` con timeout propio; al vencer ⇒ `provider_orders.status='unknown'` + `next_retry_at`, reintento con la **misma** `idempotency_key`. Un timeout **nunca** es `failed` definitivo.
- **`failed` con `retryable=true`** ⇒ reintento con la misma key; **`retryable=false`** (400 de negocio) ⇒ `failed` definitivo + alerta + resolución por chat.

---

## 4. Criterios de aceptación (verificables)

### Cliente HTTP

- **AC-V1** Toda llamada tiene timeout de conexión y total configurables; al vencer se clasifica como `timeout` y **no** se reintenta dentro de la misma TX.
- **AC-V2** `429` respeta el backoff indicado (o exponencial con jitter si no hay header) y se reintenta con la **misma** `idempotency_key`.
- **AC-V3** `5xx`/`timeout`/`429` se registran en `provider_requests` y se reintentan; `400` **no** se reintenta y marca el ítem como `failed`.
- **AC-V4** Ningún registro de `provider_requests`/`provider_orders` contiene la API key ni el secreto del webhook.

### Sync / espejo

- **AC-V5** Con la corrida en curso, una segunda invocación **no** duplica upserts ni falla: sale con `status='ok'` sin trabajo o código de "ya en curso".
- **AC-V6** `provider_variants` refleja `external_price_id`, `cost`, `stock`, `is_active`, `missing_since` y `image_public_id` del proveedor.
- **AC-V7** Un variante que desaparece del catálogo queda `missing_since` no nulo y **no** se borra; su variante vinculada deja de estar disponible.
- **AC-V8** El sync **no** cambia `product_variants.is_enabled` en ningún caso (test explícito).
- **AC-V9** El costo del espejo se propaga a `product_variants.cost_amount`/`cost_currency='USD'` de las variantes vinculadas, para que el resolver de Catálogo derive el precio; el **precio derivado no se almacena**.
- **AC-V10** Cada corrida inserta una fila en `provider_sync_runs` con `balance` y `status`; ante fallo registra `error` sin secretos.

### Linking admin

- **AC-V11** Solo `admin` puede vincular; sin sesión → `UNAUTHENTICATED`; rol insuficiente → `FORBIDDEN`; exceso → `429`.
- **AC-V12** El linking acepta exclusivamente `provider_code`/`provider_topup` y campos de allowlist; rechaza `own_stock`/`manual_chat` y cualquier campo fuera de la lista.
- **AC-V13** Tras vincular, la variante queda `is_enabled=false` hasta que el admin la habilite explícitamente.
- **AC-V14** La variante vinculada expone precio **derivado** por Catálogo (4 slots), sin persistir el monto y sin depender de `list_price`/`commission_pct`.

### Fulfillment / idempotencia

- **AC-V15** El intent `provider_orders(pending)` lo inserta **Entrega** en su TX-Release con `idempotency_key = <order_item_id>-<attempt_no>`; Vemper lo ejecuta y persiste `request_payload`/`response_payload` con `correlation_id`.
- **AC-V16** Con una orden `processing`/`unknown` viva para el mismo `order_item_id`, Vemper **no** crea un nuevo intent ni llama al proveedor: reutiliza/consulta la existente (test de concurrencia y de reintento).
- **AC-V17** `attempt_no` solo incrementa cuando la orden previa está `failed` de forma definitiva; nunca por timeout.
- **AC-V18** `timeout`/`5xx`/`429` dejan la orden en `processing`/`unknown` y programan `next_retry_at`; `400` la deja `failed` y emite alerta.
- **AC-V19** El detalle de entrega se persiste en `deliveries` (`source='provider'`, contenido cifrado) en la misma TX que marca `completed` (vía `completeProviderDelivery` de Entrega); nunca hay doble entrega (`uq_deliveries_one_delivered`).
- **AC-V20** Si el saldo es insuficiente, no se llama al proveedor; el intent queda `pending` con `next_retry_at` y se reintenta cuando el saldo se recupera.

### Webhook / sondeo

- **AC-V21** Firma inválida → respuesta 401, **ningún** insert en `webhook_events`, evento de seguridad registrado.
- **AC-V22** Firma válida → insert idempotente por `event_id = <order_id>:<status>`; un segundo webhook igual no reprocesa.
- **AC-V23** Procesar el webhook ejecuta `GET /orders/:id` **antes** de decidir el estado; nunca confía en el body para el resultado final.
- **AC-V24** Sondeo con backoff exponencial + jitter desde la última consulta; sin bucles calientes. Estado desconocido que excede el máximo → alerta y consulta admin, sin crear orden nueva.
- **AC-V25** Ningún error del proveedor (nombre, ids, texto) se expone en la respuesta al cliente ni en `order_items.failure_reason` visible.

### Alertas / observabilidad

- **AC-V26** **Fail-closed.** Se ocultan las variantes `provider_*` en la disponibilidad si (a) `provider_balance_last_usd IS NULL`, (b) `provider_low_balance_usd IS NULL`, (c) `balance < provider_low_balance_usd`, o (d) el último `provider_sync_runs` con `status='ok'` es más viejo que **3 intervalos** del sync (3 × 15 min = **45 min**). La alerta es **una sola** por transición (dedup), no una por corrida.
- **AC-V27** El fallo de fulfillment (`400` o máximo de reintentos) genera alerta admin una vez por `provider_order`.
- **AC-V28** `provider_requests` conserva 90 días; la purga es por lotes y no bloquea el tick.

### Migración

- **AC-V29** `0008` es aditiva: no borra tablas ni columnas de negocio; `up` y `down` corren en `playnex_test`.
- **AC-V30** Tras `0008`, una variante `provider_code` con `provider_variant_id` satisface los CHECKs **sin** exigir `price_mode='commission'` ni `cost_amount`.
- **AC-V31** `0003` (Catálogo) puede aplicarse antes o después de `0008` sin conflicto; `list_price` sigue NOT NULL y las variantes nuevas usan valor legado inerte.

---

## 5. Contrato de errores (RFC 9457)

- Superficies HTTP nuestras (webhook, acciones admin, tick): `application/problem+json` con `code` y `correlationId`; el `detail` **nunca** incluye nombre/ids/texto del proveedor ni stack.
- El cliente hace `switch` por `code`, nunca por texto.

| `code` | HTTP | Uso |
|---|---|---|
| `FULFILLMENT_PENDING` | 202/409 | Orden en curso; el cliente ve "Procesando" |
| `FULFILLMENT_FAILED` | 409 | Fallo de negocio; el cliente ve mensaje genérico de resolución |
| `FULFILLMENT_NOT_CONFIGURED` | 503 | Falta credencial/config del proveedor |
| `PROVIDER_SIGNATURE_INVALID` | 401 | Firma de webhook inválida (interno) |
| `PROVIDER_RATE_LIMITED` | 429 | Cuota del proveedor agotada (interno; backoff) |
| `PROVIDER_TIMEOUT` | 504 | Timeout de proveedor agotado (interno) |
| `PROVIDER_UNKNOWN_STATE` | 502 | Estado no resoluble aún (interno) |
| `PROVIDER_BALANCE_LOW` | 409 | Saldo prepago insuficiente (admin/interno) |
| `VARIANT_PROVIDER_LINK_INVALID` | 422 | Linking inválido |
| `RATE_LIMITED` | 429 | Rate limit propio |
| `UNAUTHENTICATED` / `FORBIDDEN` | 401/403 | Authz de linking/admin |

---

## 6. Diferidos (máximo 3)

| # | Ítem | Motivo | Fase dueña | Disparador |
|---|---|---|---|---|
| 1 | Entrada de cron **única** de ops: un script que llama en secuencia a los ticks (pagos, antifraude, entrega, `vemper-sync`, `vemper-tick`, checkout). Cada endpoint conserva su advisory lock propio | No se ejecuta nada en el servidor en esta fase | ops/deploy | Go-live del proveedor |
| 2 | Reembolso automático al cliente en `fulfillment_failed` | La resolución es por chat (entrega manual o reembolso) según hecho cerrado | Pagos `0005` | Primer caso real de `400` |
| 3 | Purga de imágenes huérfanas en Cloudinary de variantes `missing_since` | Requiere job de assets fuera de la TX | Vemper ops / Catálogo | Primera imagen huérfana detectada |

> No hay más diferidos. Lo no verificado **no es diferido**: es tarea de verificación bloqueante (§7).

---

## 7. Unidades bloqueadas por NO VERIFICADO

| Unidad | Depende de | Estado |
|---|---|---|
| U4 Linking/field mapping | **NV-4** (campo por producto vs `input_schema`) | No arranca sin verificar |
| U5 Create order/payload | **NV-1**, **NV-2** | No arranca sin verificar |
| U6 Webhook/sondeo | **NV-3**, **NV-6**, **NV-7** | No arranca sin verificar |
| U2 Cliente HTTP | **NV-5** (auth) | Puede construirse con la auth parametrizada; integración real bloqueada |

Ver `tasks.md` §Bloqueos y `STATUS.md` §Preguntas abiertas.

---

## 8. Testing (camino crítico — nivel 3)

| Módulo | Exigencia |
|---|---|
| Idempotencia / no doble compra | happy + concurrencia + reintento + **mutation** |
| Estados desconocidos | timeout, 5xx, 429, webhook duplicado, GET de confirmación + **mutation** |
| Firma de webhook | válida/inválida/longitud distinta/timing-safe + **mutation** |
| Sync single-flight | dos corridas concurrentes → una ejecuta + invariante "nunca publica" |
| Clasificación de errores | 400 vs 5xx/429/timeout + **mutation** |
| Precio derivado | paridad con resolver de Catálogo (no persistencia) |

BD de tests: `playnex_test` (guards de DSN/rol), migraciones reales `0001`+`0002`+`0003`+`0008`, transacción + rollback. Prohibidos mocks en producción.

---

## 9. Deuda explícita

Ninguna deuda nueva en esta fase. Los tres diferidos tienen motivo, dueño y disparador. Lo no verificado queda como bloqueo, no como deuda silenciosa.

---

## 10. Aprobación

```
Aprobación DEV: PENDIENTE
Gate: SIN SELLAR
```
