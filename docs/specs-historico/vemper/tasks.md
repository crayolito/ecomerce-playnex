# Tasks — Proveedores v2 (fulfillment automático multi-proveedor)

> Feature: `vemper` (carpeta histórica; alcance **N proveedores**) · v2: 2026-12-10 · v1: 2026-12-03
> Migración **`0008`** (aditiva) — **reservada, no se escribe en esta fase**
> Fuentes: `specs/vemper/spec.md` + `specs/vemper/design.md`
> **Aprobación DEV: PENDIENTE** · **Gate: sin sellar** · **Apply: NO iniciado**
> Regla: una unidad por sesión/PR cuando toque camino crítico. Ninguna unidad arranca sin cumplir su precondición.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

---

## Bloqueos por NO VERIFICADO

### ZonaMovie — VERIFICADO (`docs/proveedores/zonamovie-api.md`, commit `48d0d70`)

Rutas, auth (`X-API-Key`), saldo en créditos (`GET /credits`), planes con `is_trial`, `GET /lines` paginado con `notes` (sin filtro por notes), `POST /lines` con `plan_id`/`notes`/`Idempotency-Key` (10 min) y `GET /lines/{id}?credentials=false` están **documentados y verificados**. **No hay webhooks.**

Residual (no bloquea): tope horario exacto de contraseñas, límite por minuto exacto, largo máximo de `notes`. Se confirman al configurar el proveedor.

### Vemper (`NV-1…NV-7`) — sin cambios respecto de la v1

| ID | Se necesita para | Unidad bloqueada |
|---|---|---|
| **NV-1** `external_order_id` vs `order_id` | crear/consultar orden | **U5, U6** |
| **NV-2** payload real de create-order | crear orden | **U5** |
| **NV-3** rate limit de `GET /orders/:id` | sondeo/backoff | **U6** (ajuste fino; U2 deja el hook) |
| **NV-4** campo por producto vs `input_schema` | linking/field mapping | **U4** |
| **NV-5** header/nombre de auth | cliente HTTP real | **U2** (integración; el contrato se puede escribir) |
| **NV-6** esquema/header de firma | webhook | **U6** |
| **NV-7** payload de `order.completed`/`order.failed` | `event_id`/reconcile | **U6** |

> U0/Z0 resuelven estos puntos con llamadas de **solo lectura** ejecutadas por el usuario. Mientras un NV siga abierto, su unidad queda **BLOQUEADA**; no se implementa con un valor inventado.

---

## U0 — Verificación previa (solo lectura)

**Precondición:** credenciales de Vemper en un entorno controlado por el usuario.
**Entregable:** nota de verificación anexada a `STATUS.md` (§Preguntas abiertas) con evidencia (request/response redactado).

| # | Acción |
|---|---|
| 0.1 | `GET /balance` — confirmar forma y campo del saldo. |
| 0.2 | `GET /products` — confirmar `price_id`, `product_id`, `name`, `cost`, `stock`, `image`, `additional_fields_required`. |
| 0.3 | Confirmar el header/método de auth (**NV-5**). |
| 0.4 | Crear una orden de prueba mínima o revisar doc del payload (**NV-2**) y qué devuelve como id (**NV-1**). |
| 0.5 | `GET /orders/:id` — confirmar el identificador aceptado (**NV-1**) y observar headers de rate limit (**NV-3**). |
| 0.6 | Confirmar el esquema de firma del webhook (**NV-6**) y el payload de eventos (**NV-7**). |
| 0.7 | Confirmar el campo que pide cada producto de recarga (**NV-4**). |

**Criterio de cierre:** cada NV pasa a "VERIFICADO (fecha, evidencia)" en `STATUS.md`. Ningún supuesto se marca como cierto sin evidencia.

---

## U1 — Migración `0008_vemper.sql`

**Precondición:** ninguna (no depende de NV).
**Archivos:** `db/migrations/0008_vemper.sql`.
**AC:** AC-V29, AC-V30, AC-V31.

| # | Tarea |
|---|---|
| 1.1 | Escribir `-- migrate:up` con el DDL de `design.md` §2.2 (checks, `provider_accounts`, columnas, vista, función de purga, grants). |
| 1.2 | Escribir `-- migrate:down` (vista original, drop función/columnas, `DROP TABLE provider_accounts`, restaurar `DEFAULT 'vemper'`, checks `NOT VALID`). |
| 1.3 | Verificar en `playnex_proveedores_test`: aplicar `0001`+`0002`+`0003`+`0007`+`0008`; luego `down`; luego `up` otra vez. |
| 1.4 | Caso borde: variante `provider_code` con `provider_variant_id` y `price_mode='fixed'` debe **pasar** el CHECK nuevo. |
| 1.5 | Verificar que `price_mode`/`commission_pct`/`list_price` siguen existiendo y NOT NULL donde corresponde. |
| 1.6 | **`provider_accounts`**: semilla vacía (sin filas) — los valores reales los carga el dev. Verificar CHECK `ck_provider_accounts_rate` (créditos sin tasa → rechazo) y `provider ~ '^[a-z][a-z0-9_]{1,31}$'`. |
| 1.7 | **Quitar los `DEFAULT 'vemper'`** de `provider_orders`/`provider_requests`/`provider_sync_runs`/`provider_variants` y verificar que ningún INSERT existente dependa del default (hoy `insertProviderIntent` lo escribe explícito: **enmienda A-2**). |
| 1.8 | **Vista v2**: sin literales de proveedor, `ELSE false` explícito, `LEFT JOIN provider_accounts`. Verificar paridad de columnas con la vista actual (Catálogo la consume). |
| 1.9 | No tocar `schema.sql` canónico (regeneración = chore fuera de esta fase). |

**No mutation** (DDL); sí test de aplicación/rollback y de la matriz fail-closed de la vista.

---

## Z1 — Cliente ZonaMovie (`X-API-Key`)

**Precondición:** ninguna (contrato verificado en `docs/proveedores/zonamovie-api.md`).
**Archivos:** `adapters/zonamovie/http-zonamovie-client.ts`, `domain/error-classification.ts` (compartido), `data/provider-requests.ts`.
**AC:** AC-V1…AC-V4 (por proveedor), AC-V33, AC-V46.

| # | Tarea |
|---|---|
| Z1.1 | Adapter con `X-API-Key` desde env; **nunca** en logs ni en `provider_requests`. |
| Z1.2 | Timeouts (conexión/total) + `AbortController`; clasificación compartida con Vemper. |
| Z1.3 | `Idempotency-Key` por intento HTTP; registrar en `provider_requests` sin bodies sensibles. |
| Z1.4 | Test: sin `X-API-Key` → `FULFILLMENT_NOT_CONFIGURED` (503), sin llamada externa. |
| Z1.5 | Base `https://zone593.com:2096/api/v1/public`; `X-API-Key` en cabecera; errores con `detail`; `429` respeta `Retry-After`. |
| Z1.6 | Preflight `GET /me`: sin permiso *Ver credenciales de líneas* → proveedor `enabled=false` (AC-V46). |

**Mutation:** `error-classification.ts` (compartido).

---

## Z2 — Sync de planes/bouquets + créditos

**Precondición:** U1 aplicada.
**Archivos:** `application/sync-catalog.ts` (compartido), `data/provider-variants.ts`, `data/provider-accounts.ts`.
**AC:** AC-V5…AC-V10, AC-V34, AC-V36, AC-V37.

| # | Tarea |
|---|---|
| Z2.1 | Advisory lock **por proveedor** (`hashtext('zonamovie:sync')`). |
| Z2.2 | `GET /plans` (precio en créditos, `bouquets`, `is_trial`) + `GET /credits` (saldo); upsert por `(provider, external_price_id)`. |
| Z2.3 | Convertir costo: `credits × credits_usd_rate` half-up 4; guardar `cost_source_amount`/`cost_source_currency='CREDITS'`. |
| Z2.4 | Sin `credits_usd_rate` → no publicar el costo (corrida con motivo), nunca inventarlo. |
| Z2.5 | `provider_accounts`: actualizar `balance_amount` (créditos), `balance_checked_at`, alerta con dedup. |
| Z2.6 | Test: cambiar la tasa no reescribe filas ya calculadas. |

---

## Z3 — Crear línea con ventana corta + reconciliación

**Precondición:** U1 + Z1 + Z2; **enmiendas A-1/A-2/A-3 aprobadas** en `specs/entrega-chat`.
**Archivos:** `application/create-provider-order.ts`, `domain/reconcile-window.ts`, `data/provider-orders.ts`.
**AC:** AC-V15…AC-V20, AC-V39…AC-V43.

| # | Tarea |
|---|---|
| Z3.1 | Leer el intent `provider_orders(pending)` de Entrega con `provider='zonamovie'` (A-2). |
| Z3.2 | `domain/reconcile-window.ts` puro con reloj inyectable: decide crear vs reconciliar (4 bordes). |
| Z3.3 | `reconcile`: paginar `GET /lines?per_page=200&page=N` con tope + backoff y comparar `notes == "playnex:<order_item_id>"` del lado nuestro (la API **no** filtra por notes); si existe, leer `GET /lines/{id}?credentials=false` y adoptar estado + `external_order_id`. |
| Z3.4 | Crear con `POST /lines` `{"plan_id": N}`, `Idempotency-Key` nueva y `notes = externalRef`; **nunca** reusar una vencida. Manejar `ignored_fields`. |
| Z3.5 | Ambiguo → `unknown` + `next_retry_at`; reintentar reconciliación, jamás crear a ciegas. |
| Z3.6 | Tests: reloj congelado (dentro/fuera de ventana, encontrada/no encontrada), concurrencia 2 workers → 1 efecto, scan truncado por tope → `unknown` (nunca crear). |
| Z3.7 | Guardar siempre usuario/contraseña **de la respuesta** de `POST /lines` (el proveedor puede generarlos e ignorar los enviados). |

**Mutation obligatorio:** `reconcile-window.ts` + guard de no-doble-compra.

---

## Z4 — Sondeo sin webhooks

**Precondición:** Z3 operativa.
**Archivos:** `application/reconcile-provider-order.ts`, `application/retry-pending-orders.ts`, `src/app/api/internal/jobs/provider-tick/route.ts`.
**AC:** AC-V24, AC-V42.

| # | Tarea |
|---|---|
| Z4.1 | Tick protegido con `CRON_SECRET` + advisory lock por proveedor; lote ≤ 50 `FOR UPDATE SKIP LOCKED`. |
| Z4.2 | Sin evento entrante: `unknown` **no** se abandona a las 24 h; backoff tope 120 min. |
| Z4.3 | Estado con `GET /lines/{id}?credentials=false` (barato); entrega con `GET /lines/{id}` **una vez** (permiso + tope horario) → `completeProviderDelivery(...)` de Entrega con usuario, contraseña, servidor y enlaces M3U/EPG. |
| Z4.4 | Test: no se espera webhook; el ítem `unknown` se resuelve por sondeo. |

---

## Z5 — Demos / planes de prueba

**Precondición:** ninguna (`is_trial` verificado en `GET /plans`).
**AC:** AC-V47.

| # | Tarea |
|---|---|
| Z5.1 | Reflejar `is_trial` en el espejo (`provider_variants.raw`/`additional_fields`), sin columna nueva. |
| Z5.2 | Gate: un plan de prueba **no** se publica al público; sólo demo controlada. |
| Z5.3 | Test: plan de prueba no aparece en la vista de disponibilidad pública. |

---

## U2 — Cliente HTTP Vemper + observabilidad de llamadas

**Precondición:** NV-5 puede quedar abierto para el contrato; la integración real se bloquea hasta resolverlo.
**Archivos:** `src/features/vemper/ports/vemper-client.ts`, `adapters/http-vemper-client.ts`, `domain/error-classification.ts`, `data/provider-requests.ts`.
**AC:** AC-V1, AC-V2, AC-V3, AC-V4.

| # | Tarea |
|---|---|
| 2.1 | Definir `VemperClient` y `VemperCall` (design §4.2) sin `any`. |
| 2.2 | Implementar timeouts (conexión/total) desde env; abortar con `AbortController`. |
| 2.3 | Clasificación pura: `400`→business, `429`→rate_limited, `5xx`→transient, `401/403`→config, timeout→timeout. |
| 2.4 | Reintentos con backoff + jitter solo en `rate_limited`/`transient`/`timeout`. |
| 2.5 | Registrar cada intento en `provider_requests` (sin secretos ni bodies sensibles). |
| 2.6 | Tests unitarios de clasificación + **mutation** (`error-classification.ts`). |
| 2.7 | Test: `400` **no** se reintenta; `429` respeta `Retry-After`. |

**Mutation obligatorio:** `src/features/vemper/domain/error-classification.ts`.

---

## U3 — Sync de catálogo, espejo, imágenes, saldo y retención

**Precondición:** U1 aplicada en test; U2 con contrato estable.
**Archivos:** `application/sync-catalog.ts`, `application/raise-alerts.ts`, `application/purge-provider-requests.ts`, `ports/cloudinary-port.ts`, `adapters/cloudinary-uploader.ts`, `data/{provider-variants,sync-runs,settings}.ts`, `src/app/api/internal/jobs/vemper-sync/route.ts`.
**AC:** AC-V5 … AC-V10, AC-V26, AC-V28.

| # | Tarea |
|---|---|
| 3.1 | Endpoint protegido con `CRON_SECRET` + `timingSafeEqual`; 404/503 si falta. |
| 3.2 | Advisory lock `pg_try_advisory_lock(hashtext('vemper:sync'))` con liberación en `finally`. |
| 3.3 | Leer `/balance` + `/products` fuera de TX; upsert por lote en TX corta. |
| 3.4 | Marcar `missing_since` sin borrar; **nunca** tocar `is_enabled` ni `products.status`. |
| 3.5 | Descargar imagen (HTTPS, host allowlist, `image/*`, ≤5 MB) y subir a Cloudinary; persistir `image_public_id` + `image_hash`. |
| 3.6 | Propagar `cost_amount`/`cost_currency='USD'` a variantes vinculadas (nunca el precio). |
| 3.7 | Transición de saldo **por proveedor**: `provider_accounts.balance_amount`/`balance_checked_at`, dedup con `low_balance_alerted_at`. `v_variant_availability` **fail-closed**: oculta si no hay fila, `enabled=false`, balance/umbral NULL o último sync `ok` > `sync_interval_minutes × stale_after_intervals`. |
| 3.8 | `provider_sync_runs` con `status`, `items_seen/changed`, `balance`, `error` redactado. |
| 3.9 | `purge_provider_requests(5000)` una vez al día. |
| 3.10 | Test de concurrencia: dos invocaciones → una ejecuta. Test invariante: `is_enabled` sin cambios. |

**Mutation/invariante:** single-flight y "nunca publica" (tests de propiedad; mutation opcional en el guard si se aísla en función pura).

---

## U4 — Linking admin de variantes (**desbloqueada para proveedores con `input_schema={}` — enmienda E-2 aprobada**)

**Precondición:** U1 + U3 aplicadas; **verificación previa de Catálogo** (allowlist `0003` no rota + consumo de `v_variant_availability` con condición de saldo). Para **Vemper** sigue bloqueada por NV-4 (sus recargas piden campo por producto) hasta verificarlo con evidencia; para **ZonaMovie** el hallazgo de la enmienda desbloquea: `POST /lines` solo requiere `plan_id` ⇒ `input_schema = {}`.
**Archivos:** `application/link-provider-variant.ts`, `data/provider-variants.ts`, UI `src/features/vemper/components/*` + `src/app/(admin)/admin/proveedores/**`.
**AC:** AC-V11 … AC-V14 + E-1/E-2/E-3 (spec §Must-15).

| # | Tarea |
|---|---|
| 4.1 | Server Action/Route Handler con `getSession()` + `role==='admin'`. |
| 4.2 | Rate limit + allowlist estricta de campos. |
| 4.3 | Validar `provider_variants` activo y sin `missing_since`. |
| 4.4 | Escribir slots derivados + margen; `price_mode='commission'` (legado), `list_price=0`, `commission_pct=NULL`, `cost` desde el espejo. |
| 4.5 | `is_enabled=false` por defecto; habilitación explícita del admin. |
| 4.6 | `audit_log` `variant.provider_link` con before/after sin secretos. |
| 4.7 | Test BFLA: customer/reseller → `FORBIDDEN`; sin sesión → `UNAUTHENTICATED`. |
| 4.8 | Test: el monto derivado **no** se persiste; ninguna columna de precio cambia por linking. |
| 4.9 | `input_schema` mapeado a las keys verificadas en NV-4. |
| 4.10 | **Tomar la pantalla `/admin/proveedores`** hoy mock (`src/features/admin/components/admin-proveedores-view.tsx` + `adminMocks.suppliers`): reemplazar `AdminSupplier` inventado por datos reales de `provider_accounts`/`provider_sync_runs`. Coordinar con Admin (su spec la declara fuera de su scope y la referencia acá). Retirar el mock en el mismo PR, no dejarlo al lado. |
| 4.11 | **E-1 (enmienda aprobada):** últimas 20 `provider_requests` por proveedor en la tarjeta (`ORDER BY created_at DESC LIMIT 20`; columnas `created_at`, `method`, `endpoint`, `status_code`, `duration_ms`, `error` redactado). **AC-E1.1** el DTO serializado no contiene cuerpos de request/response ni valores de credencial (test serializa y busca `username`, `password`, `m3u`). **AC-E1.2** costo O(1) query por proveedor, sin N+1. |
| 4.12 | **E-2 (enmienda aprobada):** permitir linking solo para proveedores con `input_schema={}`; rechazo explícito de montos y de `own_stock`/`manual_chat`; precio derivado no persistido; baja (`provider_variant_id = null`) vuelve la variante a `manual_chat` sin precio huérfano. |
| 4.13 | **E-3 (enmienda aprobada):** columna `visible` del espejo leída de `v_variant_availability` con el motivo (`sin cuenta`, `cuenta deshabilitada`, `saldo desconocido`, `saldo < umbral`, `sync vencido`) resuelto por la vista; sin lógica nueva en TS (**AC-E3.1**) y sin inventar estado si la vista y la tarjeta discrepan (**AC-E3.2**). |

---

## U5 — Ejecutar intent de proveedor (**BLOQUEADA por NV-1, NV-2**)

**Precondición:** U1 + U2 + U3; NV-1 y NV-2 verificados. **Entrega `0007` ya inserta el intent** `provider_orders(pending)` en su TX-Release; esta unidad lo ejecuta, no lo crea. Requiere **A-1/A-2** aprobadas en `specs/entrega-chat`.
**Archivos:** `application/create-provider-order.ts`, `ports/provider-fulfillment-port.ts`, `domain/order-lifecycle.ts`, `data/provider-orders.ts`.
**AC:** AC-V15 … AC-V20.

| # | Tarea |
|---|---|
| 5.1 | Función pura que valida el intent (`status='pending'`) y que no haya otra orden viva; `attempt_no`/`idempotency_key` vienen de Entrega (no se recalculan). |
| 5.2 | Usar la `idempotency_key` del intent (formato `<order_item_id>-<attempt_no>`); nunca generar una nueva. El `provider` del intent viene de `provider_variants.provider` (**A-2**), no de un literal. |
| 5.3 | No llamar al proveedor si hay otra orden `processing|completed|unknown`; el `UNIQUE(provider,idempotency_key)` es la red final (no se INSERTa un segundo intent). |
| 5.4 | Chequeo previo de saldo conocido; si bajo → dejar `pending` + `next_retry_at` + alerta, sin llamar al proveedor. |
| 5.5 | Llamada HTTP fuera de TX; persistir outcome en TX corta con `request/response_payload` y `correlation_id` (UPDATE del intent). |
| 5.6 | `delivered` → invocar `completeProviderDelivery(...)` de Entrega (ella escribe `deliveries` cifrada + `order_item.fulfillment_status='delivered'` + estado del pedido). |
| 5.7 | `failed` (400) → `failed` + alerta + resolución por chat; sin texto del proveedor. |
| 5.8 | Tests de concurrencia (dos workers, mismo intent), reintento con misma clave, y `attempt_no` solo tras `failed` definitivo. |
| 5.9 | **Mutation** sobre `order-lifecycle.ts` y el guard de no-doble-compra. |

**Mutation obligatorio:** idempotencia/no doble compra.

---

## U6 — Webhook + sondeo (**BLOQUEADA por NV-1, NV-3, NV-6, NV-7**)

**Precondición:** U5 operativa; NV-1, NV-3, NV-6, NV-7 verificados. Opera sobre los intents `provider_orders` que **Entrega** dejó en `pending`.
**Archivos:** `domain/signature.ts`, `application/handle-webhook.ts`, `application/reconcile-provider-order.ts`, `application/retry-pending-orders.ts`, `src/app/api/webhooks/vemper/route.ts`, `src/app/api/internal/jobs/vemper-tick/route.ts`, `data/{webhook-events,provider-orders}.ts`.
**AC:** AC-V21 … AC-V25.

| # | Tarea |
|---|---|
| 6.1 | Leer body crudo; verificar firma con `timingSafeEqual` (longitud primero). |
| 6.2 | Inválida → 401 RFC 9457, log de seguridad, **sin** insert. |
| 6.3 | Válida → insert idempotente `event_id='<order_id>:<status>'` con `ON CONFLICT DO NOTHING`. |
| 6.4 | `reconcile`: `GET /orders/:id` **antes** de decidir; nunca confiar en el body. |
| 6.5 | Tick protegido con `CRON_SECRET` + advisory lock distinto; lote ≤50 `FOR UPDATE SKIP LOCKED`. |
| 6.6 | Backoff 1m→120m + jitter; `unknown` > 24 h → alerta y fin de sondeo automático. |
| 6.7 | `completed` → invocar `completeProviderDelivery` de Entrega (escribe `deliveries` + estado del pedido); `uq_deliveries_one_delivered` impide doble. |
| 6.8 | Tests: firma válida/inválida/longitud distinta; webhook duplicado no reprocesa; timeout→`unknown` no habilita nueva orden. |
| 6.9 | **Mutation** sobre `signature.ts` y `reconcile` (estados desconocidos). |

**Mutation obligatorio:** verificación de firma del webhook y estados desconocidos.

---

## U7 — Alertas, cola admin y observabilidad

**Precondición:** U3 + U5 + U6.
**Archivos:** `application/raise-alerts.ts`, UI admin (cola de fallos, historial de sync), `data/sync-runs.ts`.
**AC:** AC-V26, AC-V27.

| # | Tarea |
|---|---|
| 7.1 | Alerta única por transición de saldo bajo; reset al recuperarse. Test fail-closed: balance NULL / umbral NULL / sync stale → `provider_*` oculto. |
| 7.2 | Alerta única por `provider_order` fallido / máximo de reintentos. |
| 7.3 | Cola admin de fallos con acción "resolver por chat" (sin botón de reintento manual). |
| 7.4 | Historial de `provider_sync_runs` (saldo, ítems, error, fecha). |
| 7.5 | Token-only en UI; sin mostrar nombre/ids del proveedor al cliente. |
| 7.6 | Test: no hay N alertas por N corridas (dedup). |

---

## U9 — Resiliencia de proveedores (enmienda nueva — AC-RES)

**Precondición:** U1 aplicada (`provider_accounts`); tick de Z4/V6 operativo.
**Archivos:** `data/provider-accounts.ts` (columnas nuevas), `application/retry-pending-orders.ts`, `application/pause-provider.ts` (breaker), cola admin (`components`), `tests/vemper/provider-resilience.test.ts`.
**AC:** AC-RES-1 … AC-RES-10.

| # | Tarea |
|---|---|
| 9.1 | Columnas en `provider_accounts` (migración aditiva en la unidad `0008` correspondiente): `max_concurrent_orders` (default 5), `min_interval_ms` (default 0), `max_order_age_hours` (default 24), `circuit_state` (`closed|open|half_open`, default `closed`), `consecutive_failures` (default 0), `circuit_opened_at`, `circuit_threshold` (default 5). |
| 9.2 | Drenaje con tope: reclamar lote `FOR UPDATE SKIP LOCKED`; por proveedor, llamadas en vuelo ≤ `max_concurrent_orders` y separación ≥ `min_interval_ms`; sin Redis/BullMQ/Python. |
| 9.3 | Backoff exponencial (1m × 2^n, tope 120 m) + jitter ±20 % **persistido en `next_attempt_at`**; transitorio no consume `attempt_no` (INV-5). |
| 9.4 | Circuit breaker: abre tras `circuit_threshold` fallos consecutivos; `open` pausa llamadas; `half_open` sondea con **1** petición (`GET /balance` / `GET /credits`) con guard de single-flight; cierra al recuperar. Transición en TX corta con guard `WHERE circuit_state=…`. |
| 9.5 | Edad máxima: intents que exceden `max_order_age_hours` → `requires_action` + alerta dedup; cola admin con acción "solicitar reembolso" que delega en el caso de uso de Pagos; nunca borrado ni reintento automático. |
| 9.6 | **Prueba obligatoria** (integración, BD real): A) 100 pedidos pagados, proveedor simulado caído → recuperado: cero pérdidas, cero duplicados, drenaje respetando el ritmo; B) variante con saldo agotado: ítem retenido, sin llamada, drena al recargar. |
| 9.7 | **Mutation** sobre el dominio puro del breaker/backoff (`domain/retry-policy.ts` o equivalente aislado) y guard de no-doble-compra tras caída. |

---

## U8 — Cierre: suite, mutation y verificación
**Precondición:** U1–U7 completas en la rama de apply.

| # | Tarea |
|---|---|
| 8.1 | Suite completa en `playnex_test`: migraciones reales, transacción + rollback. |
| 8.2 | Stryker acotado a: `domain/order-lifecycle.ts`, `domain/error-classification.ts`, `domain/signature.ts`, `application/create-provider-order.ts`, `application/reconcile-provider-order.ts`. |
| 8.3 | Segundo eje: concurrencia (intent doble), contrato (error RFC 9457), tiempo (backoff/unknown/45 min stale), invariantes (nunca publica, nunca segunda orden, visibilidad fail-closed). |
| 8.4 | Confirmar cero mocks/stubs en producción; cero `any` para silenciar typecheck. |
| 8.5 | Verificar `provider_requests` sin secretos ni PII. |
| 8.6 | `npm run build` y typecheck verdes. |

---

## Orden sugerido

```
U0 (Vemper: verificación) ─┬─► U1 ─► Z1 ─► Z2 ─► Z3 ─► Z4 ─► Z5   ◄── ZonaMovie primero
                            │
                            └─► U2 ─► U3 ─┬─► U4 (E-2: input_schema={})
                                          ├─► U5 (NV-1/2)
                                          ├─► U6 (NV-1/3/6/7)
                                          └─► U9 (resiliencia AC-RES)
                                              └─► U7 ─► U8
```

**Por qué ZonaMovie primero:** su contrato está documentado (menos NV abiertos), **no** usa webhooks (elimina la maquinaria más frágil) y ejercita el caso más difícil de la generalización —créditos, tasa, ventana de idempotencia de 10 min y reconciliación—. Si el modelo aguanta ZonaMovie, Vemper entra como un adapter más.

**No se arranca U4/U5/U6** hasta que su NV esté verificado. **U1, Z1 y la parte de saldo de U7** pueden avanzar con la verificación en paralelo.

**Fuera de la v1:** renovar y convertir → `specs/proveedores-renovaciones` (no se toca acá).

---

## Checklist de cierre de cada unidad

- [ ] AC de la unidad verificados con test ejecutado.
- [ ] Mutation corrida cuando la unidad lo exige (salida + score pegados).
- [ ] Sin secretos en logs/BD; errores RFC 9457.
- [ ] Sin llamadas externas dentro de TX.
- [ ] Sin `any`/casts para silenciar typecheck.
- [ ] `STATUS.md` actualizado (NV resueltos / abiertos).

---

## Aprobación

```
Aprobación DEV: PENDIENTE
Gate: SIN SELLAR
Apply: NO iniciado
```
