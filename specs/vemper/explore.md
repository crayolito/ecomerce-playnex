# Explore — Proveedores v2 (fulfillment automático multi-proveedor)

> Feature: `vemper` (carpeta histórica; alcance **N proveedores**) · Repo: PlayNexStore `ecommerce` · v2: 2026-12-10 · v1: 2026-12-03
> Fase **specs-only**. Migración reservada **`0008`** (aditiva) — **no se escribe en esta fase**.
> Ninguna llamada a la API real en esta sesión (sin credenciales). Todo dato no confirmado se lista como **NO VERIFICADO**.
> Aprobación DEV: **PENDIENTE** · Gate: **sin sellar**.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

---

## Propiedades del cambio

> Agregadas 2026-12-12 para el gate pre-push (señal `src/features/vemper/**` de la enmienda paths-gate). Responden las seis preguntas del agente `sdd-explore` sobre el cambio ya aplicado (merge `feat/vemper-apply`, `831626b..main`); las invariantes citadas son las del spec (§3.3 INV, §3.9 RES, §4 AC-RES), que el código debe seguir cumpliendo.

| Propiedad | Respuesta para este cambio |
|---|---|
| **Reversible** | **No trivialmente**: el merge deja migración aditiva `0015` (breaker/backoff/edad/ritmo en `provider_accounts`, `provider_orders`) y rutas de cron nuevas. Revertir el código no revierte el estado de BD: el camino inverso exige `down` de `0015` o conservar las columnas inertes. Riesgo mínimo MEDIO. |
| **Quién consume** | **Sí — cruza contrato**: webhook entrante de Vemper (`POST /api/webhooks/vemper`, firma HMAC-SHA256, INV-6/7), API externa del proveedor consumida por nosotros (AC-V1…V4) y los ticks internos que el scheduler de ops invoca (D-11). Riesgo ALTO; paridad asegurada con vectores de firma (`tests/vemper/vemper-webhook.test.ts`) y mocks del contrato verificado de `docs/proveedores/vemper-api.md`. |
| **Cuándo corre** | **Sí — recurrente**: `provider-sync` (15 min) y `provider-tick` (1 min) en el scheduler de ops (D-11, `src/app/api/internal/jobs/`), kick post-release (AC-OPS44) y cola `FOR UPDATE SKIP LOCKED` con lote ≤50. Proceso disparado por cron externo (no in-process); presupuesto por heartbeat de `provider_orders`/`provider_sync_runs`. Riesgo mínimo MEDIO (`jobs-scheduling.md` revisado). |
| **Qué volumen** | La prueba de aceptación mide el volumen objetivo: ráfaga de **100 pedidos pagados** (AC-RES-1/2) y `EXPLAIN` con datos grandes (U1 de escalabilidad, `scripts/verify-provider-scalability.mjs`). Prod esperado: decenas de pedidos/día; la cola acota por lote (50) y `max_orders_per_minute` por proveedor. |
| **Dinero / auth / datos sensibles** | **Sí**: saldo prepago y costo del proveedor (dinero — INV-2/3, saldo fail-closed), acciones admin privilegiadas (authz admin en `register-provider`, `update-provider-settings`, `resolve-provider-failure`) y firma de webhook (autenticidad). Riesgo ALTO aunque el diff sea chico. |
| **Infra** | **Sí**: migración `0015` y dos rutas de cron con auth de doble secreto + `503 NOT_CONFIGURED` (U22 de `specs/ops`). BD de tests `playnex_vgate_test` local `127.0.0.1:5433` (`cluster_name=playnex-local-test`). Riesgo mínimo MEDIO (`database/SKILL.md` cargado). |

Invariantes de resiliencia e idempotencia/webhook que el cambio debe preservar (fuente única: spec §3.9 y §4): **AC-RES-1..AC-RES-10** (cola Postgres, concurrencia/ritmo, backoff persistido, breaker, edad máxima con reembolso, reconciliar antes de reintentar, saldo fail-closed, comprador "procesando", webhook según doc verificada) e **INV-1** (sin HTTP dentro de TX), **INV-4/INV-5** (`UNIQUE(provider, idempotency_key)` + `uq_provider_orders_one_live`; transitorios no consumen intentos), **INV-6/INV-7** (firma sobre body crudo, `event_id = <provider>:<order_id>:<status>` dedup), **INV-15** (reconciliar antes de crear). Red de regresión: 183 tests en `tests/vemper/` con `--test-concurrency=1` (TX + índices únicos colisionan en paralelo, aprendido del ciclo C1–C10).

## Memoria previa consultada

Consultado con `mem_search` (proyecto Engram `playnexstore`, 2026-12-12) antes de editar; cada resultado se trajo completo con `mem_get_observation` antes de usarlo:

- **#1686 (decision) — Proveedores v2: spec multi-proveedor (ZonaMovie primero)** → la decisión de arquitectura (`provider_accounts` por proveedor, vista fail-closed, reconciliación por `notes`, ZonaMovie antes que Vemper) que el apply implementó. Sigue vigente; este cambio no la reabre.
- **#1693 (manual) — Vemper v2: contrato real verificado** → par `X-API-Key`+`X-Secret-Key`, envelope `{data:{...}}`, webhook `sha256=` sin id de evento, idempotencia por `order_id` sin ventana documentada. Explica los NV cerrados y las ramas `client.kind === "vemper"` del código aplicado.
- **#1695 (manual) — Proveedores v2: apply Z2-Z5 + pantalla admin + throttle** → ZonaMovie ya está en `main` (cliente X-API-Key, sync de créditos, ventana 10 min). Explica el default `"zonamovie"` en tick/create y `adapters/zonamovie/`.
- **#1696 (pattern) — U2 Vemper: cliente HTTP con par de llaves y sobre data** → patrón del adapter HTTP (`adapters/vemper/`, reintentos clasificados, registro en `provider_requests`).
- **#1700 (decision) — Ciclo Vemper C1–C10 cerrado (resiliencia + U5/U6/U7)** → describe exactamente el contenido que este ciclo debe validar en el gate: cola SKIP LOCKED, breaker persistido, edad máxima, backoff+jitter, webhook firma cruda, cola admin por chat; 183 tests y `--test-concurrency=1`.
- **#1701 (manual) — Ops: sello y commit e2788d2** → `main` ya trae los ticks `provider-sync`/`provider-tick` registrados (D-11) y la auth de doble secreto; explica las rutas `src/app/api/internal/jobs/` presentes en el rango del push.
- **#1699 (session summary) — Fusionar 8 enmiendas aprobadas** → origen de la señal `src/features/vemper/**` en `sdd.paths.json` (commit `b93ae77`, enmienda paths-gate) y de los re-sellos del 2026-12-12.

Búsquedas sin resultado relevante (FTS AND estricto): `"vemper proveedores fulfillment webhook resiliencia"` y `"gate paths sello spec pre-push enmienda"` devolvieron 0; el recall útil vino de las búsquedas ampliadas listadas arriba. Engram disponible y sin contradicciones con el repo (el repo gana).

## Blast radius (codegraph)

Índice propio del worktree (`codegraph init` + `codegraph index`: 11.862 nodos, 30.306 edges, 2026-12-12; el recibo también corre `codegraph index` como gate `index`). Salida real de `codegraph_explore` sobre los símbolos públicos de `src/features/vemper`:

| Símbolo público | Dependientes reales (callers) | Tests que lo cubren |
|---|---|---|
| `runProviderTick` (`infra/tick.ts`) | `src/app/api/internal/jobs/fulfillment-tick/route.ts`, `src/app/api/internal/jobs/provider-tick/route.ts` | `tests/vemper/load-resilience.test.ts` |
| `createProviderOrder` (`application/create-provider-order.ts`) | `retry-pending-orders.ts` (5 callers) | `tests/vemper/create-provider-order.test.ts`, `tests/vemper/vemper-fulfillment.test.ts` |
| `handleVemperWebhook` (`application/handle-webhook.ts`) | `src/app/api/webhooks/vemper/route.ts` (3 callers) | `tests/vemper/vemper-webhook.test.ts` |
| `ProviderIntent` (`data/provider-orders.ts`) | 18 callers internos (create/reconcile/data) | `tests/vemper/create-provider-order.test.ts`, `tests/vemper/reconcile-provider-order.test.ts` +1 |
| `ProviderSyncRun` (`data/provider-sync-runs.ts`) | `application/admin-providers.ts`, `components/admin-provider-card.tsx` (8 callers) | `tests/vemper/admin-providers.test.ts` |
| `ProviderAccount` (`data/provider-accounts.ts`) | `application/sync-catalog.ts` y data (9 callers) | `tests/vemper/sync-catalog.test.ts`, `tests/vemper/vemper-sync.test.ts` +1 |
| `ProviderRequestRecord` (`data/provider-requests.ts`) | `adapters/vemper/http-vemper-client.ts`, `adapters/zonamovie/http-zonamovie-client.ts` | `tests/vemper/vemper-client.test.ts`, `tests/vemper/zonamovie-client.test.ts` |

Barrels de entrega (el merge tocó `src/features/{entrega,admin,account}/index.ts`); la dirección de dependencia es **siempre vemper → vecino**, nunca al revés:

- `src/features/entrega/index.ts` (`Queryable`, `rowsAffected`, `completeProviderDelivery`): consumido por ≥10 archivos de vemper (`application/*` y `data/*`). `completeProviderDelivery` es la terminal de entrega del proveedor (INV-4/14).
- `src/features/admin` (`runAdminMutation`/`runAdminRead`/`ActionResult`/`AdminDeps` desde `admin/data`; `adminDeps` desde `admin-runtime`): consumido por `application/admin-failures.ts`, `application/admin-providers.ts` y las tres actions privilegiadas.
- `src/features/account/index.ts` (`StatusBadge` + iconos): consumido por `src/app/(admin)/admin/proveedores/fallos/page.tsx` y los componentes `admin-failures-view`, `admin-provider-card`, `admin-proveedores-view`.

Consumidores externos de símbolos de vemper fuera de la feature: solo las dos rutas de jobs, la ruta de webhook y la página admin `/admin/proveedores/fallos` — ninguna feature vecina importa desde vemper más allá de esas superficies (verificado con el grafo: sin callers de `src/features/{entrega,admin,account,catalogo,...}` hacia vemper). Los flujos conectados con detalle (contrato del puerto, cola, ticks) ya están tabulados en §5; esta sección es la evidencia del grafo que los respalda.

## 0. Memoria previa

Sesión nueva. Evidencia leída del repo: `schema.sql` (v1.1 = `0001`+`0002`), `db/migrations/0001_baseline.sql`, `0002_sessions.sql`, `specs/catalogo/{explore,spec,design,STATUS}.md`, `specs/pagos/{design,STATUS}.md`, `specs/antifraude/{design,STATUS}.md`, `specs/acceso/design.md`, `specs/checkout/explore.md`, `specs/checkout-pago/spec.md`, `specs/checkout-ui/spec.md`, `data/admin.types.ts`, `data/admin.ts`, `src/features/admin/components/admin-proveedores-view.tsx`, `.cursor/skills/database/schema/notes.md`, `.cursor/skills/backend-reference/references/jobs-scheduling.md`, `.cursor/skills/error-contract/SKILL.md`, `.cursor/skills/mutation-testing/SKILL.md`, `.cursor/sdd.paths.json`.
CodeGraph: indexado y consultado para `provider_*`, `fulfillment`, `admin supplier`.

---

## 1. Qué existe hoy (evidencia)

### 1.1 Schema baseline — tablas y columnas del proveedor YA existen

`schema.sql` (equivale a `0001_baseline` + `0002_sessions`) ya define:

| Pieza | Evidencia | Estado |
|---|---|---|
| `provider_variants` | `schema.sql` L230–249: `provider`, `external_price_id UNIQUE(provider, external_price_id)`, `external_product_id`, `external_title`, `external_name`, `currency`, `cost numeric(14,4)`, `stock`, `is_active`, `additional_fields jsonb`, `raw jsonb`, `last_seen_at`, `missing_since` | Lista; **sin** `image_public_id` (Cloudinary) |
| `provider_sync_runs` | `schema.sql` L250–261: `status running\|ok\|failed`, `items_seen`, `items_changed`, `balance numeric(14,2)`, `error`, `started_at`, `finished_at` | Lista; sirve de fuente del saldo de la última corrida |
| `provider_orders` | `schema.sql` L470–499: `order_item_id`, `attempt_no`, `idempotency_key`, `external_order_id`, `status pending\|processing\|completed\|failed\|unknown`, `cost_total_usd`, `request_payload`, `response_payload`, `correlation_id`, `last_error`, `retry_count`, `next_retry_at` | Lista; **ya trae** `UNIQUE(provider, idempotency_key)` y `uq_provider_orders_one_live` (pending/processing/completed/unknown por `order_item_id`) |
| `provider_requests` | `schema.sql` L501–513: método, endpoint, status, duración, `correlation_id`, `error`, `created_at`; comentario "retención (ej. 90 días)" | Lista; retención ya declarada |
| `webhook_events` | `schema.sql` L515–531: `source`, `event_id`, `event_type`, `raw_body`, `payload`, `provider_order_id`, `processed_at`, `UNIQUE(source, event_id)` | Lista; soporta `source='vemper'` |
| `deliveries` | `schema.sql` L535–553: `source own_stock\|provider\|admin_manual`, `content_enc`, `uq_deliveries_one_delivered` | Lista |
| `store_settings.provider_low_balance_usd` | `schema.sql` L151: `numeric(14,2)` NULL | Existe; **sin** estado de alerta (dedup) |
| `v_variant_availability` | `schema.sql` L762–779: disponibilidad derivada; para `provider_*` usa `pv.is_active`, `missing_since`, `stock` | Existe; **no** considera saldo bajo del proveedor |
| `jobs` | `schema.sql` L737–755: cola con `dedup_key` único parcial | Lista; reutilizable |

Conclusión: **la mayor parte del modelo de Vemper ya está en la línea base**. `0008` es de reconciliación y de columnas faltantes, no de creación desde cero.

### 1.2 Conflicto real con Catálogo `0003`

- `ck_variant_provider_link` (`schema.sql` L289–298) exige: `provider_code|provider_topup` → `provider_variant_id IS NOT NULL` **Y** `price_mode = 'commission'`; `own_stock|manual_chat` → `provider_variant_id IS NULL` **Y** `price_mode = 'fixed'`.
- `ck_variant_commission_needs_cost` (L297–298) exige `cost_amount IS NOT NULL` cuando `price_mode='commission'`.
- Catálogo (`specs/catalogo/design.md` §2 y §6.1, migración `0003`) reemplaza el precio por **4 slots** `price_{client,reseller}_{bob,usd}_{mode,amount,margin_pct}` con `mode ∈ manual|derived`; su allowlist admin **rechaza** `provider_*` y `price_mode='commission'`.
- Por lo tanto el CHECK del baseline queda **incompatible** con el modelo de precios vigente: `price_mode`/`commission_pct`/`list_price` dejan de ser la fuente del precio.

### 1.3 Frontend / admin

- `AdminSupplier` (`data/admin.types.ts` L102–109) es **mock**: `connectionType api|manual`, `status activo|inactivo|sin_configurar`, `lastSyncAt`. `AdminProveedoresView` solo lista; no vincula variantes ni muestra saldo.
- No existe UI de linking ni de alertas de proveedor. El front real de admin de catálogo (`0003`) tampoco existe aún.
- Todo el admin de proveedores actual es mock; el linking real nace en esta fase.

### 1.4 Vecinos (contratos ya fijados)

| Fase | Contrato que usamos |
|---|---|
| Acceso `0002` | `getPool()`, `getSession()`, `withTransaction`, `errors/codes`, rate-limit `checkRateLimit`, cookie/CSRF |
| Catálogo `0003` | `ResolvedUnitPrice`; slots manual/derivado; `cost_amount`/`cost_currency` alimentan derivados; `exchange_rates` último; `price_rounding_step` |
| Checkout `0004` (en planeación) | `orders.fx_rate_to_bob` congelado por pedido; `order_items` snapshot |
| Pagos `0005` | Emite `order.paid` en `post_payment`; `payments.method_code`; reembolso |
| Antifraude `0006` | Consume `order.paid`; emite `order.release` en `fulfillment`; retención `retencion`/`demora` |
| Entrega/Chat `0007` | **Define/posee** `ProviderFulfillmentPort`; Vemper implementa el mismo contrato (idéntico). Entrega es el único consumidor de `order.release` e inserta el intent en `provider_orders` |

---

## 2. Dirección cerrada (no reabrir)

1. **API v2 únicamente**; precios en **USD**; saldo **prepago** vía `GET /balance`.
2. Saldo bajo: **alertar** y **ocultar productos**; umbral **por proveedor** en `provider_accounts.low_balance_threshold` (`store_settings.provider_low_balance_usd` queda legado). **Fail-closed** ante saldo desconocido (NULL/stale).
3. **No hay webhooks de stock**: solo `order.completed` y `order.failed`. La disponibilidad se mantiene por **sync periódico** (10–15 min) al espejo `provider_variants`/`provider_sync_runs`.
4. **Sync nunca publica**: escribe solo el espejo; el admin habilita cada variante (`is_enabled`).
5. **Single-flight**: advisory lock de un solo vuelo; dos corridas simultáneas → una ejecuta.
6. Idempotencia de creación: `order_id = <order_item_id>-<attempt_no>`. **Nunca** crear una segunda orden mientras la primera esté `processing` o en estado **desconocido** (único daño real: comprar doble).
7. Webhook: **body crudo** + `timingSafeEqual`; el webhook solo **dispara** y luego `GET /orders/:id`; no trae id de evento → `event_id = <order_id>:<status>`.
8. Sondeo lento de respaldo con **backoff + jitter**.
9. `timeout`/`5xx`/`429` → **reintento automático** (misma clave). `400` → `fulfillment_failed` + **alerta** + resolución por chat (entrega manual o reembolso). Un job reintenta cuando se recupera el saldo; **sin botón manual**.
10. Errores de negocio del proveedor: **todos comparten un 400**; no parsear texto para decidir lógica; **no** reenviar texto del proveedor al cliente.
11. Una llave activa por usuario de Vemper; llaves distintas por tienda (env).
12. Imágenes del proveedor se **re-suben a Cloudinary propio**; solo se guarda `public_id`.
13. **El proveedor es invisible para el cliente**: nombre, ids y errores.

---

## 3. Blast radius

| Superficie | Qué toca esta fase |
|---|---|
| `product_variants` | CHECKs relajados en `0008`; linking admin; `cost_amount`/`cost_currency` actualizados desde el espejo; **precio nunca almacenado** por Vemper |
| `provider_variants` | upsert del sync; `image_public_id` nuevo |
| `provider_sync_runs` | corrida + saldo; alerta de saldo bajo |
| `provider_orders` | ciclo de creación/reintento/estado desconocido |
| `provider_requests` | observabilidad + retención |
| `webhook_events` | firma + inserción idempotente |
| `deliveries` | entrega del proveedor (contenido cifrado) |
| `store_settings` | umbral ya existe; estado de alerta nuevo |
| `v_variant_availability` | **redefinición** para ocultar por saldo bajo (RECONCILIAR con Catálogo) |
| Front admin | linking de variantes; alertas de saldo/fallo |
| Jobs/cron | `vemper-sync`, `vemper-tick` (Dokploy, nivel 1) |

**No** se toca: `orders`, `payments`, `wallet_ledger`, `fraud_*`, `sessions`, `schema.sql` canónico.

---

## 4. Riesgo / dominio

| Eje | Valor |
|---|---|
| Tamaño | **Grande** (varios archivos, capas, flujos conectados) |
| Riesgo | **ALTO** — dinero (saldo prepago y costo), fulfillment, webhooks, idempotencia, proveedor externo |
| Dominio | Alto — ciclo de orden con estados desconocidos, reconciliación con Catálogo, single-flight |
| Tests hoy | Cero sobre proveedor. Camino crítico → nivel 3 + recuperación de fallo parcial + segundo eje (concurrencia/contrato/tiempo) + mutation |

---

## 5. Flujos conectados

| Flujo | En scope |
|---|---|
| Cliente HTTP con timeouts y clasificación de errores | **SÍ** |
| Sync + espejo + saldo + imágenes Cloudinary | **SÍ** |
| Linking admin de variantes + precio derivado (modelo Catálogo) | **SÍ** |
| `ProviderFulfillmentPort` (ejecuta intent, estado, entrega) | **SÍ** (contrato idéntico al de `0007`; sin RECONCILIAR) |
| Webhook + sondeo con backoff/jitter | **SÍ** |
| Alertas saldo bajo / fallo + observabilidad + retención | **SÍ** |
| Cobro/reembolso | **NO** (Pagos `0005`) |
| Release antifraude | **NO**: no consume `order.release`. Antifraude `0006` emite; **Entrega `0007` es el único consumidor**. Vemper ejecuta el intent que Entrega deja en `provider_orders`. |
| Checkout freeze `fx_rate_to_bob` | **NO** (`0004`); consumimos el tipo de cambio del resolver de Catálogo |

---

## 6. Seguridad situacional detectada

- **Authz por función**: linking de variantes solo `admin`; rate limit en la acción.
- **Allowlist de escritura**: linking solo campos permitidos (`fulfillment_type`, `provider_variant_id`, `input_schema`, slots de margen/modo, `is_enabled`); nunca body entero.
- **Webhook**: verificar firma sobre body crudo en tiempo constante; insertar solo con firma válida; inválidos al log de seguridad (no ocupan `event_id`).
- **Secretos**: API key y secreto de webhook solo en env; nunca en logs (`provider_requests.error` se redacta).
- **SSRF**: URLs de imagen del proveedor se descargan con allowlist de host/HTTPS y límite de tamaño.
- **Idempotencia** en órdenes, webhooks y movimientos (aquí: órdenes y webhooks).
- **El proveedor nunca visible**: DTOs de cliente y mensajes de error no exponen nombre, ids ni texto del proveedor.
- **Retención**: `provider_requests` 90 días; purga en lote; `webhook_events` append-only de negocio.

---

## 7. NO VERIFICADO (tareas de verificación, no supuestos)

Ninguna llamada real en esta sesión. Se ejecutarán como llamadas de **solo lectura** por el usuario con credenciales:

| ID | Dato no confirmado | Bloquea |
|---|---|---|
| **NV-1** | `external_order_id` vs el `order_id` que enviamos: la documentación los mezcla. ¿Qué devuelve create y qué pide `GET /orders/:id`? | U5 (creación), U6 (webhook/sondeo) |
| **NV-2** | Forma real del payload de ejemplo de create-order (campos obligatorios, tipos, cómo viaja `order_id`). | U5 |
| **NV-3** | Límite de tasa de `GET /orders/:id` (headers/cuota). | U6 (sondeo), U2 (backoff) |
| **NV-4** | Campo exacto que pide cada producto de recarga; debe coincidir con la key del `input_schema` de la variante. | U4 (linking/field mapping) |
| **NV-5** | Formato exacto de autenticación (header/nombre de la llave). | U2 |
| **NV-6** | Esquema y header de firma del webhook (algoritmo, campo del body). El hecho cerrado solo fija "body crudo + `timingSafeEqual`". | U6 |
| **NV-7** | Forma del payload de `order.completed`/`order.failed` (campos y estado). | U6 |

> Regla: si una unidad depende de un NV no resuelto, **no arranca**; se documenta en `STATUS.md` como pregunta abierta. Nunca se inventa el campo.

---

## 8. Tensiones / reconciliaciones

1. **Catálogo `0003` vs baseline**: `price_mode`/`commission_pct`/`list_price` quedan **legado**; `0008` relaja los CHECKs sin tocar el modelo de 4 slots. Ver `design.md` §3.
2. **`v_variant_availability`**: su redefinición para saldo bajo debe ser consumida por Catálogo; se marca **RECONCILIAR** (Catálogo aún no aplicado).
3. **`ProviderFulfillmentPort`**: `entrega-chat` (`0007`) es dueño del contrato; Vemper lo implementa **idéntico** (`isAvailable()` + `fulfill(req)` → `delivered|pending|failed(retryable)`). Sin RECONCILIAR.
4. **Saldo desconocido (Q-V1, resuelta)**: **fail-closed**. Si `balance` es NULL, el umbral es NULL o el último `provider_sync_runs` con `status='ok'` tiene más de 3 intervalos (45 min), la variante `provider_*` **se oculta**.
5. **`schema.sql` y `notes.md` están modificados en el worktree** por otra sesión; esta fase **no** los toca ni los commitea.

---

## 10. Actualización v2 (2026-12-10) — repaso contra el código real

> Base: `main` `619561d` (merges de `feat/admin-2`, `feat/entrega-u10`, `spec/cuenta-ciclo2`). Verificado leyendo el repo, no de memoria.

### 10.1 Lo que la v1 daba por futuro y **ya existe**

| Pieza | Estado real | Evidencia |
|---|---|---|
| `ProviderFulfillmentPort` | **Existe** | `src/features/entrega/ports/provider-fulfillment-port.ts:28-31` |
| `unavailableProviderPort` | **Existe** (falla tipado) | `:34-37` |
| `completeProviderDelivery` | **Existe** e idempotente | `src/features/entrega/application/complete-provider-delivery.ts:32-102` |
| Insert del intent | **Ya lo hace Entrega** | `src/features/entrega/application/consume-release.ts:127-134` |
| Envelope de entrega | `{ v:1, kind:"provider", result }` | `src/features/entrega/domain/content-envelope.ts:34-36` |
| Migraciones | `0001`–`0007`, `0010`, `0011`, `0013` | `db/migrations/` → **`0008` sigue libre** |

### 10.2 Lo que la v1 **no** vio y ahora es bloqueante

1. **`'vemper'` hardcodeado en el INSERT del intent** (`src/features/entrega/data/provider-orders.ts:15-17`):
   ```sql
   INSERT INTO provider_orders (order_item_id, provider, idempotency_key, status)
   VALUES ($1, 'vemper', $2, 'pending')
   ```
   Con dos proveedores, **toda** compra queda como Vemper. Es la enmienda **A-2**.
2. **`DEFAULT 'vemper'`** en `provider_orders`, `provider_requests`, `provider_sync_runs`, `provider_variants` (`db/schema.sql:827,853,884,902`).
3. **`v_variant_availability`**: `ELSE` genérico + `LEFT JOIN provider_variants` y **sin** saldo/frescura (`db/schema.sql:1143-1151`). No hay ningún `'vemper'` literal en la vista actual, pero tampoco hay condición de proveedor.
4. **Saldo global**: `store_settings.provider_low_balance_usd` (`db/schema.sql:1040`) — una sola columna para todos.
5. **`/admin/proveedores` es mock**: `src/features/admin/components/admin-proveedores-view.tsx` usa `adminMocks.suppliers` con `AdminSupplier` (`data/admin.types.ts:101-108`: `id`, `name`, `connectionType: api|manual`, `status: activo|inactivo|sin_configurar`, `lastSyncAt`) y nombres inventados ("StreamHub LatAm", "GiftCodes Wholesale", "Recargas Manuales BO" — `data/admin.ts:364-384`).
6. **`specs/admin` ya le cedió la pantalla**: `specs/admin/spec.md:127` ("Proveedores: se **referencia** la superficie de Vemper `0008`") y `specs/admin/spec.md:27` la lista como fuera de scope. Pero **`AC-DASH-5`** (`:201`) sigue esperando `provider_balance_last_usd`, una columna **global** que `0008` ya no va a crear así.
7. **`specs/catalogo` la cedió también**: `specs/catalogo/spec.md:72,89,124` asignan vista + linking a Vemper `0008`. Confirma que la pantalla es de esta fase, no de Admin.

### 10.3 Blast radius de la generalización (codegraph)

- `ProviderFulfillmentPort` → 6 callers (`consume-release.ts`, `entrega/infra/tick.ts`, el propio port) + `tests/entrega/integration.test.ts`. **Tocar la firma es cambio de contrato**: va por `specs/entrega-chat`.
- `completeProviderDelivery` → 1 caller. No hace falta tocarla.
- `fulfillment_type` en `src/`: `entrega/domain/types.ts:23`, `entrega/domain/delivery-plan.ts:17`, `entrega/application/consume-release.ts:155` → agregar un tipo nuevo son **3 archivos + 3 CHECKs en BD**; reutilizar `provider_code` es **cero**.
- `provider_variants` ya tiene `UNIQUE(provider, external_price_id)` (`db/schema.sql:1523`) y `provider_orders` ya tiene `UNIQUE(provider, idempotency_key)` (`:1491`) y `uq_provider_orders_one_live(order_item_id)` (`:2172`): **el modelo multi-proveedor del baseline alcanza**; lo que falta es el dinero y el ruteo.

### 10.4 Riesgo

Sigue **ALTO** (dinero + fulfillment + doble compra), ahora con **dos** contratos externos y una ventana de idempotencia más corta. Se mantiene el enfoque escalonado y **ZonaMovie primero**.

### 10.5 Contrato de ZonaMovie (verificado en `48d0d70`)

`docs/proveedores/zonamovie-api.md` llegó a `main` durante la fase. Corrige supuestos de la primera pasada de la v2: `GET /lines` **no** filtra por `notes` (la reconciliación es scan paginado), el permiso *Ver credenciales* es precondición operativa (`POST /lines` da 403 **antes** de cobrar), `GET /lines/{id}?credentials=false` es la lectura barata y los demos se marcan con `is_trial`. Ver `spec.md` §3.7.

---

## 9. Verdict (vigente)

Riesgo ALTO con dirección cerrada. Propose **omitido** por pedido explícito (hechos cerrados). Pasa a `spec.md`.

📚 Referencias: [schema.sql, 0001_baseline, 0002_sessions, specs/catalogo, specs/pagos, specs/antifraude, specs/acceso, specs/checkout, specs/checkout-pago, specs/checkout-ui, jobs-scheduling, error-contract, mutation-testing, database/notes, codegraph]
