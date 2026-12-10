# Spec — Proveedores v2 (fulfillment automático multi-proveedor)

> Feature: `vemper` (carpeta histórica; el alcance es **N proveedores**) · v2: 2026-12-10 · v1: 2026-12-03
> Migración reservada **`0008`** (aditiva) — **sigue reservada, no se escribe en esta fase**
> Fuentes: `specs/vemper/explore.md` + código real de `main` (`619561d`) + hechos cerrados del pedido
> **Aprobación DEV: PENDIENTE** · **Gate: sin sellar** · **Fase: SOLO SPEC (cero código, cero migraciones)**

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

---

## 0. Qué cambió respecto de la v1 (2026-12-03)

La v1 se escribió **antes** de que Entrega (`0007`), Pagos (`0005`) y Admin estuvieran en `main`, y asume **un solo proveedor** (Vemper). Desde entonces:

1. `ProviderFulfillmentPort` **existe** en código (`src/features/entrega/ports/provider-fulfillment-port.ts`), con `isAvailable()` sin argumentos y `fulfill(req)`.
2. `completeProviderDelivery` **existe** (`src/features/entrega/application/complete-provider-delivery.ts`) y ya es idempotente.
3. Entrega **ya inserta el intent** `provider_orders(pending)` en su TX-Release, con **`provider = 'vemper'` escrito a mano** (`src/features/entrega/data/provider-orders.ts:15-17`).
4. `v_variant_availability` existe y **no** consulta saldo ni frescura de sync; su `ELSE` trata cualquier tipo desconocido como proveedor.
5. `/admin/proveedores` existe como **pantalla mock** con un modelo `AdminSupplier` (varios "suppliers" inventados, `connectionType: api|manual`), mientras Catálogo y Admin asignan esa superficie a esta fase.
6. Hay un **segundo proveedor** (ZonaMovie) con contrato distinto: `X-API-Key`, créditos prepago, `Idempotency-Key` válido **solo 10 minutos**, **sin webhooks**, planes con bouquets y planes de prueba.

Esta v2 corrige los puntos 1–6 y generaliza el modelo. **No reemplaza** el contrato del puerto: lo enmienda en `specs/entrega-chat` (dueño), marcado aparte en §3.2.

---

## 1. Problema

PlayNexStore vende variantes `provider_code` y `provider_topup` cuyo fulfillment depende de proveedores externos. Hoy el baseline **sí** modela `provider_variants`, `provider_sync_runs`, `provider_orders`, `provider_requests`, `webhook_events` y `deliveries`, pero:

- **No hay ningún adapter** de proveedor: `unavailableProviderPort` sólo falla tipado.
- **Todo el dinero del proveedor es global**: `store_settings.provider_low_balance_usd` es **una** columna; no hay saldo, umbral, tasa ni alerta por proveedor.
- **El proveedor está hardcodeado** en el INSERT del intent (`'vemper'`) y en el `DEFAULT 'vemper'` de cuatro tablas.
- **La vista de disponibilidad** ignora saldo y frescura del sync, así que una variante de proveedor puede venderse sin que nadie pueda entregarla (`GL-1` de `specs/entrega-chat`).
- **No hay reconciliación**: con un proveedor cuyo `Idempotency-Key` vence a los 10 minutos y no manda webhooks, reintentar a ciegas **duplica la compra**.

El riesgo real es doble compra. Todo el diseño gira alrededor de no permitirlo, ahora con **dos contratos distintos**.

---

## 2. Scope (MoSCoW)

### Must

1. **Modelo multi-proveedor**: tabla `provider_accounts` (§3.1) con saldo, umbral, alerta, moneda de costo, tasa crédito→USD, intervalo de sync y capacidades (webhooks sí/no, ventana de idempotencia). Una fila por proveedor; sin literales `'vemper'` en SQL de negocio.
2. **Cliente HTTP por proveedor**: Vemper (`api/v2`, USD, webhook + polling) y ZonaMovie (`X-API-Key`, créditos, polling, sin webhook), con timeouts, reintentos clasificados y registro en `provider_requests` (sin secretos).
3. **Sync de catálogo + saldo por proveedor** cada `sync_interval_minutes` al espejo (`provider_variants`, `provider_sync_runs`) con **advisory lock por proveedor** (`hashtext('<provider>:sync')`). El sync **nunca** publica ni enciende `is_enabled`.
4. **Costo canónico en USD**: el sync guarda `provider_variants.cost` en USD. Si el proveedor cotiza en créditos, se deriva con `provider_accounts.credits_usd_rate` y se conserva el origen (`cost_source_amount`/`cost_source_currency`) para auditar.
5. **Imágenes**: descargar y **re-subir a Cloudinary propio**; persistir **solo `public_id`** (aplica a los proveedores cuyos productos traen imagen).
6. **Vinculación admin** de `provider_code` a `provider_variants`, con precio derivado por Catálogo (costo USD × FX × margen), calculado en servidor y **nunca almacenado**. La superficie real es `/admin/proveedores` (hoy mock) — ver §3.5.
7. **`ProviderFulfillmentPort`**: contrato **canónico, dueño `specs/entrega-chat`**. Esta fase lo **implementa**, no lo redefine; las tres enmiendas necesarias se listan en §3.2 y se aplican en el spec dueño.
8. **Idempotencia con ventana corta**: antes de reintentar, **reconciliar** (buscar la línea por `notes = "playnex:<order_item_id>"` en `GET /lines`). Nunca crear segunda línea si la primera pudo existir.
9. **Webhook (solo proveedores que lo tengan)**: body crudo + `timingSafeEqual`, `event_id = <provider>:<order_id>:<status>`, sólo dispara y luego `GET /orders/:id`.
10. **Sondeo de respaldo** con backoff + jitter para `processing`/`unknown`, obligatorio para proveedores **sin** webhooks.
11. **Clasificación de errores**: `timeout`/`5xx`/`429` → reintento (misma clave lógica + reconciliación); `400` → `fulfillment_failed` + alerta + resolución por chat. Reintento automático al recuperar saldo; **sin botón manual**.
12. **Alertas por proveedor**: saldo bajo y fallo de fulfillment, con dedup por transición. **Ocultar productos fail-closed** por proveedor (§3.4).
13. **Migración `0008`** aditiva que crea `provider_accounts`, quita los `DEFAULT 'vemper'`, reconcilia los CHECKs con Catálogo `0003`, agrega `image_public_id`, reescribe la vista **sin literales de proveedor** y agrega la purga.
14. **El proveedor es invisible para el cliente**: nombre, ids, texto de error y estructura no salen en DTOs ni mensajes.

### Should

- Panel admin con historial de `provider_sync_runs` **por proveedor** (saldo, `items_seen/changed`, error) y cola de fallos de fulfillment.
- Métrica de latencia/errores **por proveedor** derivada de `provider_requests`.

### Won't (v1 de proveedores)

- **Renovar** una suscripción existente (ZonaMovie) y **convertir** un plan en otro. Fuera de esta fase: van a `specs/proveedores-renovaciones` (spec futura, §6).
- Cobro, reembolso y `order.paid` (Pagos `0005`).
- Consumir `order.release` / score antifraude (Antifraude `0006` emite; **Entrega `0007` consume**).
- Freeze de `fx_rate_to_bob` y creación de pedidos (Checkout `0004`).
- Webhooks de stock (no existen en ninguno de los dos).
- Editar `schema.sql` canónico, `package.json`, `.cursor/` o Dokploy.
- Botón de reintento manual de fulfillment.

---

## 3. Modelo multi-proveedor

### 3.1 `provider_accounts` — una fila por proveedor (**DECISIÓN DEV D-2**)

Hoy el saldo y el umbral viven en `store_settings` (`provider_low_balance_usd`, una sola columna) y el proveedor está en `DEFAULT 'vemper'` de cuatro tablas. Propuesta:

| Columna | Tipo | Por qué |
|---|---|---|
| `provider` | `text PRIMARY KEY` | identificador estable (`vemper`, `zonamovie`); reemplaza el literal hardcodeado |
| `display_name` | `text NOT NULL` | UI admin |
| `enabled` | `boolean NOT NULL DEFAULT false` | interruptor operativo por proveedor |
| `cost_currency` | `text NOT NULL` (`USD`\|`CREDITS`) | Vemper cotiza USD; ZonaMovie cotiza créditos |
| `credits_usd_rate` | `numeric(14,6)` | **tasa crédito→USD**; obligatoria si `cost_currency='CREDITS'` |
| `balance_amount` | `numeric(14,4)` | saldo en `cost_currency` |
| `low_balance_threshold` | `numeric(14,4)` | umbral en `cost_currency` (no se convierte a ojo) |
| `balance_checked_at` | `timestamptz` | frescura del saldo |
| `low_balance_alerted_at` | `timestamptz` | dedup de la alerta |
| `sync_interval_minutes` | `integer NOT NULL DEFAULT 15` | ventana del sync |
| `stale_after_intervals` | `integer NOT NULL DEFAULT 3` | fail-closed por sync viejo (3 × intervalo) |
| `has_webhooks` | `boolean NOT NULL DEFAULT false` | Vemper sí; ZonaMovie **no** |
| `idempotency_window_seconds` | `integer` NULL | `600` para ZonaMovie; NULL = sin ventana corta conocida |

> **Anti-invención**: los valores concretos de ZonaMovie (umbral, tasa de crédito, intervalo real) **no** se fijan acá. Se cargan por admin/config cuando el dev los aporte; en los fixtures van `NULL` y la vista oculta la variante hasta que existan.

`store_settings.provider_low_balance_usd` queda **legado** (se deja de leer). **DECISIÓN DEV D-2**: ¿se dropea en `0008` o se conserva inerte? Propuesta: conservar inerte (el `down` queda trivial y no rompe Admin `AC-CFG-1` que la sigue listando).

### 3.2 Enmiendas al contrato del puerto — **dueño `specs/entrega-chat`**

El contrato actual (`src/features/entrega/ports/provider-fulfillment-port.ts`) **no alcanza** para dos proveedores. Estas tres enmiendas se aplican en `specs/entrega-chat` (commit aparte), no acá:

| # | Enmienda | Motivo | Sin ella |
|---|---|---|---|
| **A-1** | `isAvailable(provider: string)` y `ProviderFulfillmentRequest.provider: string` | el puerto hoy es uno solo y global | entre 2 proveedores no se puede saber cuál puede entregar |
| **A-2** | El intent se inserta con `provider` **resuelto desde `provider_variants.provider`**, no con `'vemper'` | `insertProviderIntent` escribe `'vemper'` a mano (`provider-orders.ts:15-17`) | toda compra de ZonaMovie queda marcada como Vemper |
| **A-3** | `reconcile(req)` opcional en el puerto + `attemptNo`, `previousAttemptAt`, `externalRef` en el request | ventana de `Idempotency-Key` de 10 min y **sin webhooks** | reintento a ciegas = **doble compra** |

**A-3 en detalle** (es la enmienda que pide el encargo):

```ts
type ProviderFulfillmentRequest = {
  orderItemId: string; orderId: string;
  provider: string;                      // A-1
  providerVariantId: string; externalPriceId: string;
  quantity: number; inputData: Record<string, unknown>;
  idempotencyKey: string;                // "<order_item_id>-<attempt_no>" (lógica, no HTTP)
  attemptNo: number;                     // A-3
  previousAttemptAt: string | null;      // A-3: ISO del último intento HTTP
  externalRef: string;                   // A-3: "playnex:<order_item_id>"
  correlationId: string;
};

interface ProviderFulfillmentPort {
  isAvailable(provider: string): boolean;              // A-1
  fulfill(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
  /** Sólo lectura: adopta un resultado ya existente. NUNCA crea. A-3. */
  reconcile?(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
}
```

**Obligación del adapter** (no del puerto): si `provider_accounts.idempotency_window_seconds` no es NULL y `now - previousAttemptAt` lo excede, **primero** `reconcile` (GET /lines por `notes`); si la línea existe se **adopta** (`external_order_id` + estado) y **no** se crea; si no existe, recién ahí se crea con una `Idempotency-Key` nueva.

### 3.3 Invariantes

| ID | Invariante |
|---|---|
| **INV-1** | Nunca se llama una API externa dentro de una transacción de BD. La llamada HTTP ocurre fuera; el resultado se persiste en una TX corta. |
| **INV-2** | Dinero en `numeric`, nunca `float`; costo USD `numeric(14,4)`; tasa crédito→USD `numeric(14,6)`. Timestamps `timestamptz` UTC. |
| **INV-3** | Precio, saldo, umbral y tasas salen del **servidor**. El cliente nunca los envía ni decide. |
| **INV-4** | Idempotencia en creación de orden y webhook. `UNIQUE(provider, idempotency_key)` + `uq_provider_orders_one_live(order_item_id)`. |
| **INV-5** | Con la primera orden en `processing` o `unknown` **no se crea** una segunda. Solo `failed` definitivo habilita `attempt_no+1`. |
| **INV-6** | El webhook no se procesa sin firma válida; el cuerpo firmado es el **crudo**. |
| **INV-7** | `event_id = <provider>:<order_id>:<status>` y `UNIQUE(source, event_id)` impiden doble proceso. |
| **INV-8** | Sync nunca publica: no toca `product_variants.is_enabled` ni `products.status`. |
| **INV-9** | Un solo vuelo de sync **por proveedor** (advisory lock con el nombre del proveedor). Dos corridas → una ejecuta, la otra sale sin error. |
| **INV-10** | `400` de negocio **no se parsea por texto**: fallo de negocio uniforme; su texto nunca llega al cliente. |
| **INV-11** | Secretos solo en env; nunca en `provider_requests`, `provider_orders`, logs ni errores. |
| **INV-12** | `provider_requests` se purga a 90 días; `webhook_events` es historial de negocio y no se borra por esta fase. |
| **INV-13** | **Visibilidad fail-closed por proveedor**: se oculta la variante `provider_*` si `provider_accounts` no existe, `enabled=false`, `balance_amount IS NULL`, `low_balance_threshold IS NULL`, `balance < umbral`, o el último `provider_sync_runs(status='ok')` de **ese** proveedor es más viejo que `sync_interval_minutes × stale_after_intervals`. |
| **INV-14** | **Entrega es el único consumidor de `order.release`**. Vemper/ZonaMovie ejecutan el intent que Entrega deja en `provider_orders(pending)`. |
| **INV-15** | **Reconciliar antes de crear** cuando la ventana de idempotencia del proveedor pudo vencer: una línea existente con `notes = "playnex:<order_item_id>"` se adopta; nunca se crea una segunda. |
| **INV-16** | **Ningún SQL de negocio escribe un proveedor literal**: `provider` entra por dato (variante → intent → adapter). `DEFAULT 'vemper'` se elimina de `provider_orders`, `provider_requests`, `provider_sync_runs`. |
| **INV-17** | Un proveedor sin `provider_accounts` (o con `enabled=false`) **no puede** recibir una compra: el ítem falla tipado **antes** de cobrar, y su variante no aparece disponible. |

### 3.4 Vista de disponibilidad (sin literales de proveedor)

`v_variant_availability` conserva **las mismas columnas** (Catálogo la consume, `specs/catalogo` §89) y cambia sólo la rama de proveedor:

```
WHEN 'provider_code'  THEN <provider_available>
WHEN 'provider_topup' THEN <provider_available>
ELSE false            -- antes: ELSE trataba cualquier tipo desconocido como proveedor
```

con

```
COALESCE(
  pv.is_active AND pv.missing_since IS NULL AND (pv.stock IS NULL OR pv.stock > 0)
  AND pa.enabled
  AND pa.balance_amount >= pa.low_balance_threshold
  AND pa.balance_amount IS NOT NULL AND pa.low_balance_threshold IS NOT NULL
  AND EXISTS (SELECT 1 FROM provider_sync_runs r
               WHERE r.provider = pv.provider AND r.status = 'ok'
                 AND r.finished_at > now() - make_interval(mins => pa.sync_interval_minutes * pa.stale_after_intervals)),
  false)
```

`LEFT JOIN provider_accounts pa ON pa.provider = pv.provider`. Sin `'vemper'` en ningún lado.

### 3.5 Encaje con el `CHECK` de `fulfillment_type`

Estado real del repo (`db/schema.sql:604`, `:791`, `:786`):

```
fulfillment_type ∈ {own_stock, manual_chat, provider_code, provider_topup}
ck_variant_provider_link: provider_code|provider_topup → provider_variant_id NOT NULL AND price_mode='commission'
```

ZonaMovie entrega **credenciales** (usuario, clave, servidor, enlaces) de un plan con bouquets. **DECISIÓN DEV D-1**:

- **Opción A — reutilizar `provider_code` (propuesta).** El ruteo es idéntico (mismo puerto, mismo intent); el contenido va en el sobre `{ v:1, kind:"provider", result }`, que ya es agnóstico (`content-envelope.ts:34-36`). Cero cambios de contrato: no se toca el enum, ni `FulfillmentType`, ni las allowlists de Admin/Catálogo, ni los snapshots de `order_items`. Costo: el rótulo dice "código" y entrega credenciales.
- **Opción B — tipo nuevo `provider_account`.** Semánticamente correcto, pero es **cambio de contrato**: CHECK en `order_items` **y** `product_variants` + `ck_variant_provider_link`, unión `FulfillmentType` (`src/features/entrega/domain/types.ts:23`), ruteo (`delivery-plan.ts:17`), allowlist (`consume-release.ts:155`), filtros de Admin y tests.

**Veredicto: basta `provider_code` en la v1.** La diferencia es de rótulo, no de flujo, y la v1 sólo crea líneas y demos. Si más adelante hace falta distinguir credenciales de códigos para reporting, `provider_account` es aditivo y se hace en una migración propia.

### 3.7 Contrato verificado de ZonaMovie (`docs/proveedores/zonamovie-api.md`)

Verificado contra el documento (v2 de esta spec):

| Dato | Valor |
|---|---|
| Base | `https://zone593.com:2096/api/v1/public` |
| Auth | cabecera `X-API-Key: ak_…` |
| Saldo | `GET /credits` (saldo + movimientos, en **créditos**); `GET /me` también devuelve saldo y permisos |
| Catálogo | `GET /plans` → precio en **créditos**, `bouquets: [{id,name}]`, `is_trial: true` = plan de prueba |
| Líneas | `GET /lines?status=&expiring_days=&username=&owner_id=&page=&per_page=` (máx. 200). **Devuelve `notes`; NO hay filtro por `notes`** |
| Ficha | `GET /lines/{id}` → usuario, contraseña, servidor, enlaces M3U/EPG, bouquets (exige permiso *Ver credenciales* y consume el tope horario de contraseñas) |
| Ficha barata | `GET /lines/{id}?credentials=false` → sin contraseña ni enlaces, **sin permiso** y **sin** tope horario |
| Crear | `POST /lines` → `{"plan_id": N}` + opcionales `username`, `password`, `bouquet_ids`, `notes`, `contact_email`, `contact_phone`. Acepta `Idempotency-Key` |
| Renovar / convertir | `POST /lines/{id}/renew`, `POST /lines/{id}/convert` — **fuera de la v1** |
| Idempotencia | mismo `Idempotency-Key` durante **10 minutos** = misma respuesta sin volver a cobrar |
| Errores | JSON con campo `detail`; `429` con `Retry-After`; `ignored_fields` lista campos no usados |

**Consecuencias de diseño (no supuestos):**

1. **Reconciliación por scan paginado.** `GET /lines` **no** filtra por `notes`: se pagina (`per_page=200`) y se compara `notes == "playnex:<order_item_id>"` del lado nuestro, con tope de páginas y backoff (cada página es una request que cuenta al rate limit). `GET /lines?username=` sólo serviría si conociéramos el username, que en la creación es generado por el proveedor.
2. **Permiso de credenciales = precondición operativa.** Sin el permiso *Ver credenciales de líneas*, `POST /lines` responde **403 antes de cobrar** si la contraseña la genera el sistema. Se verifica con `GET /me` al configurar el proveedor; sin permiso, el proveedor queda `enabled=false` y sus variantes ocultas.
3. **Lecturas baratas para estado.** El sondeo/reconciliación usa `credentials=false`: no exige permiso y **no consume el tope horario de contraseñas**. La lectura con credenciales se hace **una vez**, al entregar.
4. **Demos con `is_trial`.** El plan de prueba se identifica por `is_trial: true` en `GET /plans` (no por convención de nombre ni por `raw`).
5. **`notes` es la clave de correlación** hacia el proveedor: se escribe al crear y se busca al reconciliar.

### 3.8 Contenido de la entrega

`completeProviderDelivery` sella `buildProviderEnvelope(content)` → `{ v:1, kind:"provider", result }` y `flattenForView` lo aplana a filas `{label, value}` para el cliente. **No hace falta cambiar nada** para ZonaMovie: el adapter entrega `result = { usuario, clave, servidor, enlaces }` (o la lista de campos que el proveedor devuelva) y el lector existente lo muestra. Las credenciales se **cifran** con el keyring de Entrega; nunca se guardan en claro ni viajan al cliente antes de `delivered`.

---

## 4. Criterios de aceptación

### Multi-proveedor (nuevos)

- **AC-V32** Existe `provider_accounts` y cada proveedor tiene **su** saldo, umbral y alerta; ninguna decisión de disponibilidad lee `store_settings.provider_low_balance_usd`.
- **AC-V33** No queda ningún `'vemper'` literal en SQL de negocio: `provider` del intent sale de `provider_variants.provider` (test: compra de ZonaMovie queda con `provider='zonamovie'`).
- **AC-V34** El sync de un proveedor **no** interfiere con el otro: dos advisory locks distintos, dos filas en `provider_sync_runs`, saldos independientes.
- **AC-V35** Un proveedor sin `provider_accounts` o con `enabled=false` deja su variante oculta y el ítem falla **tipado**, sin llamada externa (INV-17).
- **AC-V36** El costo del espejo es **USD**: para proveedor en créditos, `cost = créditos × credits_usd_rate` redondeado half-up a 4 decimales; el origen queda en `cost_source_amount`/`cost_source_currency`.
- **AC-V37** Cambiar `credits_usd_rate` **no** reescribe precios ya calculados: impacta sólo el próximo sync (el precio se deriva, no se persiste).
- **AC-V38** `v_variant_availability` no contiene ningún nombre de proveedor y devuelve idénticas columnas que antes (Catálogo sigue consumiéndola).

### Idempotencia con ventana corta (nuevos)

- **AC-V39** Con `idempotency_window_seconds` vencida respecto de `previousAttemptAt`, el adapter **reconcilia primero** (`GET /lines` por `notes="playnex:<order_item_id>"`); si la línea existe la **adopta** sin crear (test con reloj congelado).
- **AC-V40** Si la reconciliación **no encuentra** la línea, se crea con `Idempotency-Key` nueva; nunca se reusa una vencida.
- **AC-V41** Dos workers en paralelo sobre el mismo intent → **un solo** efecto externo (`uq_provider_orders_one_live` + reconciliación). Test de concurrencia sobre BD real.
- **AC-V42** Proveedor **sin webhooks**: el estado se resuelve **solo** por sondeo/reconciliación; el sistema no espera un evento que nunca va a llegar (`unknown` no queda huérfano).
- **AC-V43** Una ventana de idempotencia `NULL` (proveedor sin ventana corta) **no** dispara reconciliación preventiva: el comportamiento actual se conserva.
- **AC-V44** La reconciliación de ZonaMovie pagina `GET /lines` (`per_page=200`) y compara `notes` del lado nuestro, con tope de páginas y backoff; **no** asume un filtro por `notes` que la API no tiene.
- **AC-V45** El sondeo/reconciliación usa `GET /lines/{id}?credentials=false` (sin permiso y sin tope horario); la lectura con credenciales ocurre **una sola vez**, al entregar.
- **AC-V46** Sin el permiso *Ver credenciales de líneas* (`GET /me`), el proveedor queda `enabled=false`, sus variantes ocultas y `POST /lines` no se intenta (nunca se cobra para un ítem que no se podría entregar).
- **AC-V47** Los planes de prueba se identifican por `is_trial: true` de `GET /plans`; no se publican al público y sólo se usan para demos controladas.

### Heredados de la v1 (vigentes, ajustados a multi-proveedor)

- **AC-V1…AC-V4** (cliente HTTP: timeouts, 429 con misma clave, clasificación, sin secretos) — aplican **por proveedor**.
- **AC-V5…AC-V10** (sync: single-flight por proveedor, espejo, `missing_since`, nunca publica, costo USD al resolver, `provider_sync_runs`) — vigentes.
- **AC-V11…AC-V14** (linking admin: authz, allowlist, `is_enabled=false` por defecto, precio derivado no persistido) — vigentes.
- **AC-V15…AC-V20** (fulfillment: intent de Entrega, no doble orden, `attempt_no`, retry, `completeProviderDelivery`, saldo insuficiente) — vigentes, con `provider` explícito.
- **AC-V21…AC-V25** (webhook/sondeo, sólo proveedores con webhook; el sondeo aplica a todos) — vigentes.
- **AC-V26/AC-V27** (alertas) — **reinterpretados por proveedor**: una alerta por transición **de ese** proveedor.
- **AC-V28** (purga 90 días), **AC-V29…AC-V31** (migración aditiva, CHECKs, orden con `0003`) — vigentes.

---

## 5. Contrato de errores (RFC 9457)

- Superficies HTTP nuestras (webhook, acciones admin, tick): `application/problem+json` con `code` y `correlationId`; el `detail` **nunca** incluye nombre/ids/texto del proveedor ni stack.
- El cliente hace `switch` por `code`, nunca por texto.

| `code` | HTTP | Uso |
|---|---|---|
| `FULFILLMENT_PENDING` | 202/409 | Orden en curso |
| `FULFILLMENT_FAILED` | 409 | Fallo de negocio; mensaje genérico |
| `FULFILLMENT_NOT_CONFIGURED` | 503 | Falta fila `provider_accounts` o credencial |
| `PROVIDER_SIGNATURE_INVALID` | 401 | Firma de webhook inválida (interno) |
| `PROVIDER_RATE_LIMITED` | 429 | Cuota agotada (interno; backoff) |
| `PROVIDER_TIMEOUT` | 504 | Timeout (interno) |
| `PROVIDER_UNKNOWN_STATE` | 502 | Estado no resoluble aún (interno) |
| `PROVIDER_BALANCE_LOW` | 409 | Saldo prepago insuficiente (admin/interno) |
| `PROVIDER_IDEMPOTENCY_WINDOW_EXPIRED` | 409 | Ventana vencida **y** reconciliación sin resultado (interno) |
| `VARIANT_PROVIDER_LINK_INVALID` | 422 | Linking inválido |
| `RATE_LIMITED` | 429 | Rate limit propio |
| `UNAUTHENTICATED` / `FORBIDDEN` | 401/403 | Authz de linking/admin |

---

## 6. Diferidos y spec futura

| # | Ítem | Motivo | Fase dueña | Disparador |
|---|---|---|---|---|
| 1 | Entrada de cron **única** de ops (pagos, antifraude, entrega, `<provider>-sync`, `<provider>-tick`, checkout) | No se ejecuta nada en el servidor en esta fase | ops/deploy | Go-live |
| 2 | Reembolso automático en `fulfillment_failed` | La resolución es por chat | Pagos `0005` | Primer `400` real |
| 3 | Purga de imágenes huérfanas en Cloudinary | Requiere job de assets fuera de TX | ops/Catálogo | Primera imagen huérfana |

**Spec futura (no deuda, no diferido de esta fase):** `specs/proveedores-renovaciones` — **renovar** suscripción y **convertir** plan. La v1 sólo **crea** líneas y demos. Requiere decidir antes: qué pasa con credenciales vencidas, quién paga la renovación y si `order_items` puede referenciar una línea previa.

---

## 7. Bloqueos por NO VERIFICADO y orden de unidades

### ZonaMovie — VERIFICADO (2026-12-10, `docs/proveedores/zonamovie-api.md`)
Auth `X-API-Key`; `GET /credits` para saldo en créditos; `GET /plans` con `is_trial`; `GET /lines` paginado con `notes` (sin filtro por notes); `POST /lines` con `plan_id`, `notes` y `Idempotency-Key` de 10 min; `GET /lines/{id}?credentials=false` para lectura barata. **No hay webhooks.**

Residual (no bloquea el diseño, se confirma al configurar): tope horario de contraseñas, límite por minuto exacto y largo máximo de `notes`.

### Sigue NO VERIFICADO
De **Vemper**: `NV-1…NV-7` siguen abiertos tal como en la v1.

| Unidad | Depende de | ¿Arranca? |
|---|---|---|
| **U1** `0008` (provider_accounts + vista + checks) | — | **SÍ** |
| **Z2** cliente ZonaMovie (`X-API-Key`) | — | **SÍ** |
| **Z3** sync de planes/bouquets + créditos | — | **SÍ** |
| **Z4** crear línea con `Idempotency-Key` + reconciliación | — | **SÍ** |
| **Z5** sondeo/reconciliación de líneas | — | **SÍ** |
| **U2** cliente HTTP Vemper | **NV-5** | Contrato sí; integración no |
| **U3** sync Vemper | **NV-5** | Parcial |
| **U4** linking admin | **NV-4** | **NO** |
| **U5** ejecutar intent Vemper | **NV-1**, **NV-2** | **NO** |
| **U6** webhook/sondeo Vemper | **NV-1/3/6/7** | **NO** |
| **U7** alertas/cola admin | U3+U5+U6 | Parcial (la parte de saldo/conectividad sí) |

### Orden propuesto: **ZonaMovie primero**

1. **U1** no depende de nadie y es el cimiento de ambos.
2. **ZonaMovie** entra primero porque su contrato está **documentado** (menos NV abiertos), **no** tiene webhooks (elimina la maquinaria más frágil) y ejercita el caso **más difícil** de la generalización: créditos, tasa, ventana corta y reconciliación. Si el modelo aguanta ZonaMovie, Vemper entra como un adapter más.
3. **Vemper** después, con sus NV cerrados por U0 — no antes.

---

## 8. Testing (camino crítico — nivel 3)

| Módulo | Exigencia |
|---|---|
| Idempotencia / no doble compra | happy + concurrencia + reintento + **mutation** |
| **Reconciliación de ventana corta** | reloj congelado: dentro/fuera de ventana, línea encontrada/no encontrada + **mutation** |
| Estados desconocidos | timeout, 5xx, 429, webhook duplicado, `GET` de confirmación + **mutation** |
| Firma de webhook | válida/inválida/longitud distinta/timing-safe + **mutation** |
| Sync single-flight **por proveedor** | dos corridas concurrentes → una ejecuta + invariante "nunca publica" |
| Disponibilidad fail-closed | matriz por proveedor: sin fila, `enabled=false`, saldo NULL, umbral NULL, saldo < umbral, sync viejo |
| Costo en créditos | paridad `créditos × tasa` (half-up 4) + tasa cambiada no reescribe precios |

BD de tests: `playnex_proveedores_test` en el Postgres local `playnex-pg-test` (`127.0.0.1:5433`), migraciones reales `0001`+`0002`+`0003`+`0007`+`0008`, transacción + rollback. Prohibidos mocks en producción.

---

## 9. Deuda explícita

- **`AC-R1/R2 runtime` (suite de Cuenta) es flaky**: falló 2 de 5 corridas durante el verify base de esta fase, sin cambios de código que lo justifiquen. No se toca acá (fuera de alcance); se registra para que su fase dueña lo mire.

Ninguna otra deuda nueva: los tres diferidos tienen motivo, dueño y disparador; lo no verificado es **bloqueo**, no deuda silenciosa.

---

## 10. DECISIONES DEV pendientes

| ID | Pregunta | Propuesta del agente |
|---|---|---|
| **D-1** | ¿Basta `provider_code` para ZonaMovie o hace falta `provider_account`? | **Basta** en v1 (§3.5); tipo nuevo sólo si se necesita distinguir en reporting |
| **D-2** | `store_settings.provider_low_balance_usd`: ¿drop o legado inerte? | **Legado inerte** (menos riesgo en `down`, no rompe `AC-CFG-1`) |
| **D-3** | Unidad del saldo/umbral de ZonaMovie: ¿créditos o USD? | **Créditos** en `balance_amount`/`low_balance_threshold`; USD sólo para el costo |
| **D-4** | ¿Se confirma ZonaMovie primero? | **Sí** (§7), por menor cantidad de NV y menor superficie (sin webhook) |
| **D-5** | ¿El doc de ZonaMovie es la fuente definitiva? | **Sí** — verificado en `docs/proveedores/zonamovie-api.md`; sus datos de negocio (umbral, tasa de crédito) se cargan por config, no se inventan en fixtures |
| **D-6** | ¿`reconcile` va como método **opcional** del puerto? | **Sí**: obligatorio sólo para proveedores con ventana corta o sin webhook |
| **D-7** | Renovar/convertir: ¿spec futura propia? | **Sí**: `specs/proveedores-renovaciones` |

---

## 11. Aprobación

```
Aprobación DEV: PENDIENTE
Gate: SIN SELLAR
Apply: NO iniciado
```

Aprobado por dev: 2026-12-10 sha256:39739ccaeb62
