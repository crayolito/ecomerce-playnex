# STATUS — Proveedores v2 (2026-12-10)

> Carpeta histórica `specs/vemper`; el alcance es **N proveedores** (Vemper + ZonaMovie).
> Base de trabajo: `spec/proveedores` desde `main` `48d0d70` (incluye `docs/proveedores/zonamovie-api.md`).

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | OK — actualizado a v2 con el código real de `main` (`619561d`) y el contrato de ZonaMovie |
| `spec.md` | Escrito v2 — **aprobación DEV PENDIENTE** |
| `design.md` | Escrito v2 — **aprobación DEV PENDIENTE** |
| `tasks.md` | Escrito v2 — apply **BLOQUEADO** por NV-Z y NV-1…NV-7 |
| Código / migración `0008` | `0008` y el cliente ZonaMovie ya están en `feat/proveedores-apply`; probe de Vemper en `feat/vemper-apply` |
| `sdd-gate approve specs/vemper` | **NO sellado** |
| Aprobación DEV | **PENDIENTE** |

Modo: **specs-only**. Sin código, sin migraciones, sin `package.json`, sin `schema.sql`, sin `.cursor/`, sin Dokploy, sin servidor.

---

## Qué cambió en la v2

La v1 (2026-12-03) se escribió antes de que Entrega `0007`, Pagos `0005` y Admin estuvieran en `main`, y asume un solo proveedor. La v2 corrige contra el código real:

| # | Hallazgo en `main` | Corrección en v2 |
|---|---|---|
| 1 | `ProviderFulfillmentPort` **existe** con `isAvailable()` sin proveedor | Enmiendas A-1/A-2/A-3 en `specs/entrega-chat` (dueño) |
| 2 | `insertProviderIntent` escribe **`'vemper'` a mano** (`src/features/entrega/data/provider-orders.ts:15-17`) | A-2: `provider` sale de `provider_variants.provider` |
| 3 | `completeProviderDelivery` **existe** y ya es idempotente | Se invoca tal cual; no se duplica |
| 4 | `provider_orders`/`provider_requests`/`provider_sync_runs`/`provider_variants` tienen `DEFAULT 'vemper'` | `0008` los elimina |
| 5 | `v_variant_availability` **no** mira saldo ni frescura; el `ELSE` trata cualquier tipo desconocido como proveedor | Vista v2: ramas explícitas, `ELSE false`, `LEFT JOIN provider_accounts` |
| 6 | Saldo/umbral **globales** (`store_settings.provider_low_balance_usd`) | `provider_accounts` (una fila por proveedor) |
| 7 | `/admin/proveedores` es **mock** con `AdminSupplier` inventado | U4 lo toma y retira el mock; Admin ya lo declara fuera de su scope |
| 8 | ZonaMovie: ventana de idempotencia **10 min** y **sin webhooks** | Reconciliar antes de reintentar (`GET /lines` por `notes`) |

---

## Decisiones registradas (no reabrir sin enmienda)

- **Modelo multi-proveedor**: `provider_accounts` con saldo, umbral, alerta, `cost_currency`, `credits_usd_rate`, `sync_interval_minutes`, `stale_after_intervals`, `has_webhooks`, `idempotency_window_seconds`.
- **Ningún proveedor literal en SQL**: `provider` entra por dato (variante → intent → adapter).
- **Costo canónico USD**; créditos se convierten con la tasa del proveedor y el origen queda auditado (`cost_source_amount`/`cost_source_currency`).
- **Fail-closed por proveedor** en la vista: sin fila, `enabled=false`, saldo/umbral NULL, saldo < umbral o sync viejo → oculto.
- **Reconciliar antes de crear** cuando la ventana de idempotencia venció: adjuntar la línea existente, nunca crear a ciegas.
- **ZonaMovie primero**, Vemper después con sus NV cerrados.
- **v1 sólo crea líneas y demos**: renovar y convertir → `specs/proveedores-renovaciones`.
- **`provider_code` basta** para ZonaMovie en v1 (`DECISIÓN DEV D-1`).
- Sin webhooks de stock (ninguno de los dos los tiene).
- Proveedor invisible para el cliente; imágenes re-subidas a Cloudinary (`public_id` únicamente).

---

## Migración `0008` — reservada (no escrita en esta fase)

| Acción | Detalle |
|---|---|
| `CREATE TABLE provider_accounts` | saldo/umbral/tasa/capacidades por proveedor |
| `DROP DEFAULT` | `provider_orders`, `provider_requests`, `provider_sync_runs`, `provider_variants` |
| `provider_variants.cost_source_amount` / `cost_source_currency` | origen del costo en créditos |
| `DROP` + `ADD ck_variant_provider_link` | sin acoplar a `price_mode` |
| `DROP ck_variant_commission_needs_cost` | el costo lo exige el resolver de Catálogo |
| `CREATE OR REPLACE VIEW v_variant_availability` | fail-closed por proveedor, sin literales |
| `purge_provider_requests(max_rows)` | retención 90 días por lotes |
| `down` | no destructivo; checks `NOT VALID`; restaura `DEFAULT 'vemper'` y dropea `provider_accounts` |
| `store_settings.provider_low_balance_usd` | **legado inerte** (`DECISIÓN DEV D-2`) |

> `0003` puede aplicarse antes o después de `0008` sin conflicto. Migraciones presentes hoy en `main`: `0001`–`0007`, `0010`, `0011`, `0013` → **`0008` sigue libre**.

---

## Preguntas abiertas

### ZonaMovie — VERIFICADO (`docs/proveedores/zonamovie-api.md`)

| Dato | Verificado |
|---|---|
| Base / auth | `https://zone593.com:2096/api/v1/public` + `X-API-Key` |
| Saldo | `GET /credits` (créditos) y `GET /me` |
| Catálogo | `GET /plans` (créditos, `bouquets`, `is_trial`) |
| Líneas | `GET /lines` paginado (`per_page` ≤ 200) **con `notes`, sin filtro por notes** |
| Ficha | `GET /lines/{id}` (credenciales, permiso + tope horario) y `?credentials=false` (barato, sin permiso) |
| Crear | `POST /lines` `{"plan_id": N}` + `notes` + `Idempotency-Key` (10 min) |
| Renovar/convertir | existen en la API; **fuera de la v1** |
| Webhooks | **no existen** |

Residual (no bloquea): tope horario exacto de contraseñas, límite por minuto y largo máximo de `notes`.

### Vemper — contrato verificado (`docs/proveedores/vemper-api.md`, 2026-12-10)

> Evidencia: `docs/proveedores/vemper-samples.md` (probe de solo lectura: 4 GET, 1 req/s, sin crear pedidos) +
> documentación pública v2.1 (`https://vemper.games/api-docs`). Contrato destilado en `docs/proveedores/vemper-api.md`.

| NV | Estado | Evidencia / qué falta |
|---|---|---|
| **NV-5** auth | **CERRADO** | Par obligatorio `X-API-Key` + `X-Secret-Key`; base `https://api.vemper.games/api/v2`. `GET /balance` → 200 con el par. |
| **NV-2** payload create | **CERRADO (doc)** | `{ order_id, products:[{ price_id, quantity, additional_fields? }] }`; se usa `price_id`, no `product_id`. |
| **NV-4** campo por producto | **CERRADO (runtime)** | `additional_fields_required` real: `player_id` y `server_id` (**snake_case**), no los labels `"User ID"`/`"Server"` de la doc. |
| **NV-3** rate limit | **CERRADO (parcial)** | `x-ratelimit-limit`: 30 (`/balance`), 100 (`/products`); 429 con `Retry-After`. Cuota exacta de `GET /orders/:id`: **abierta**, no bloquea el adapter (backoff con tope). |
| **NV-1** ids | **ABIERTO (runtime)** | Create devuelve `order.id` **y** `order.external_order_id`; la doc sondea con `external_order_id` pero su curl no lo aclara. Se implementa con el valor devuelto y se confirma con una orden real. |
| **NV-6** firma webhook | **ABIERTO (runtime)** | Doc: `X-Webhook-Signature: sha256=<hex>`, HMAC-SHA256. **La doc se contradice sobre qué se firma** (body crudo vs re-serializado); se implementa body crudo (INV-6) y se verifica con el primer webhook real. |
| **NV-7** payload eventos | **CERRADO (doc)** | `order.completed` / `order.failed` con `order_id`, `order_uuid`, `status`, `items[]`, `gift_cards[]`; sin id de evento ⇒ `event_id = <order_id>:<status>`. |

#### Discrepancias documentación ↔ API real (afectan la implementación)

1. **Envelope**: la doc dice `{ success, … }`; la API devuelve **`{ data: … }`** (verificado en balance, products y categories).
2. **Keys de campos adicionales**: `player_id`/`server_id` reales vs `"User ID"`/`"Server"` documentados.
3. **Imágenes con `http://`**: la allowlist SSRF exige HTTPS → se reescribe el esquema en hosts de confianza o se omite la imagen.
4. **Saldo de la cuenta: 0.49 USD** → el sync marcará saldo bajo y la vista fail-closed ocultará las variantes hasta recargar.
5. **Idempotencia por `order_id` sin ventana documentada** → `provider_accounts.idempotency_window_seconds = NULL` para Vemper (AC-V43: sin reconciliación preventiva).

#### Credenciales en el entorno del probe

`VEMPER_API_KEY` y `VEMPER_SECRET_KEY` **presentes**; `VEMPER_WEBHOOK_SECRET` **vacía** (hay que fijarla al
configurar el webhook: si se omite, el proveedor genera un secreto que no conocemos). La base URL **no** está
en `.env.local`: se pasa al probe por entorno y debe agregarse a la config del deploy.

Ninguna NV se marca como cerrada por inferencia: la forma del string de la llave no se usó como evidencia.


### Decisiones de producto pendientes

| ID | Pregunta | Propuesta actual |
|---|---|---|
| **D-1** | ¿`provider_code` basta para ZonaMovie? | **Sí** en v1; `provider_account` sólo si hace falta distinguir en reporting |
| **D-2** | `store_settings.provider_low_balance_usd`: ¿drop o legado? | **Legado inerte** |
| **D-3** | Unidad del saldo/umbral de ZonaMovie | **Créditos**; USD sólo para el costo |
| **D-4** | ¿ZonaMovie primero? | **Sí** |
| **D-5** | ¿El doc de ZonaMovie es la fuente definitiva? | **Sí**, pero sus datos se cargan por config, no se inventan en fixtures |
| **D-6** | ¿`reconcile` como método **opcional** del puerto? | **Sí** |
| **D-7** | ¿Renovar/convertir va a spec futura propia? | **Sí**: `specs/proveedores-renovaciones` |

---

## Tabla cruzada con los specs tocados

| Tema | Este spec (Proveedores v2) | Vecino | Estado |
|---|---|---|---|
| **Puerto** | Lo **implementa**; no lo redefine | `specs/entrega-chat` (dueño) | **ENMIENDA A-1/A-2/A-3** aplicada en el dueño, marcada aparte |
| **Intent `provider_orders`** | Lo **ejecuta** | Entrega inserta `pending` (`0007`) | Reconciliado: el `provider` del intent es dato (A-2) |
| **`v_variant_availability`** | La **redefine** (0008) | Catálogo `0003` la **consume** | Reconciliado: mismas columnas, sin literales |
| **`/admin/proveedores`** | **Dueño** de la superficie real | Admin la declara **fuera de su scope** y la referencia | Reconciliado: U4 toma la pantalla y retira el mock |
| **`provider_low_balance_usd`** | Deja de leerla | Admin `AC-CFG-1` la lista como setting de Vemper | Reconciliado: pasa a `provider_accounts` (enmienda en Admin) |
| **`provider_balance_last_usd`** | Reemplazada por `provider_accounts.balance_amount` | Admin `AC-DASH-5` la espera de `0008` | Reconciliado: dashboard lee por proveedor (enmienda en Admin) |
| **`fulfillment_type`** | `provider_code` reutilizado | Entrega/Admin/Catálogo ya lo soportan | Sin cambio de contrato en v1 |

---

## Flujo (plan)

```mermaid
flowchart TB
  subgraph sync [Sync por proveedor]
    P[GET catálogo + saldo] --> M[(provider_variants + provider_sync_runs)]
    M --> A[(provider_accounts: saldo/tasa/alerta)]
    M --> C[cost USD a product_variants vinculadas]
    A --> V[v_variant_availability fail-closed]
  end
  subgraph admin [Admin]
    L[linking variante] --> S[slots derivados + is_enabled]
    L --> UI[/admin/proveedores real/]
  end
  subgraph fulfill [Fulfillment]
    E[Entrega: TX-Release inserta intent con provider] --> PO[(provider_orders pending)]
    PO --> VT[tick del proveedor: fulfill HTTP fuera TX]
    VT -->|ventana vencida| R[reconcile GET /lines por notes]
    R -->|existe| AD[adoptar línea]
    R -->|no existe| VT
    VT -->|completed| CD[completeProviderDelivery de Entrega]
    W[webhook, sólo has_webhooks] --> VT
    VT -->|400| F[failed + alerta + chat]
  end
```

---

## Deuda y notas de esta fase

- **`AC-R1/R2 runtime` (Cuenta) es flaky**: falló 2 de 5 corridas del verify base sin cambios de código que lo expliquen. Fuera de alcance; se registra para su fase dueña.
- **`docs/proveedores/zonamovie-api.md` llegó a `main` durante esta fase** (commit `48d0d70`). La spec se corrigió contra ese documento: reconciliación por scan paginado (no hay filtro por `notes`), preflight del permiso *Ver credenciales*, lecturas baratas con `credentials=false` y demos por `is_trial`.
- `specs/admin/spec.md:27` menciona "migraciones `0001`–`0008` y `0010`": falta `0011` y `0013` en esa enumeración (drift menor, se corrige en el commit de Admin).

---

## Apply — estado al 2026-12-10 (rama `feat/proveedores-apply`)

| Unidad | Estado | Evidencia |
|---|---|---|
| **Z2** cliente ZonaMovie (`X-API-Key`, timeouts, 429/Retry-After, clasificación, throttle propio) | ✅ | `tests/vemper/zonamovie-client.test.ts` |
| **Z3** sync de planes/bouquets + créditos + saldo + alerta | ✅ | `tests/vemper/sync-catalog.test.ts` |
| **Z3** gate de planes de prueba (`is_trial`) | ✅ | `tests/vemper/trial-gate.test.ts` |
| **Z4** crear línea con ventana de idempotencia + reconciliación por `notes` | ✅ | `tests/vemper/create-provider-order.test.ts` |
| **Z5** sondeo/reconciliación de líneas + entrega con credenciales una sola vez | ✅ | `tests/vemper/reconcile-provider-order.test.ts` |
| Tick interno con lock por proveedor + purga | ✅ | `tests/vemper/provider-tick-route.test.ts` |
| Ruta interna del sync con `CRON_SECRET` | ✅ | `provider-sync/route.ts` |
| Smoke manual + runbook | ✅ | `scripts/zonamovie-smoke-create.mjs`, `docs/proveedores/zonamovie-runbook.md` |
| **U4.10** pantalla `/admin/proveedores` real (mock retirado) | ✅ | `tests/vemper/admin-providers.test.ts` |
| **U4.1–U4.9** linking variante ↔ plan | ✅ **ZonaMovie** (Vemper sigue bloqueada por NV-4) | ver `ENMIENDA-admin-proveedores.md` (E-2, aprobada y fundida): `POST /lines` solo requiere `plan_id` ⇒ `input_schema={}`. Implementado en `feat/reveal-cierre` (abajo) |
| **E-1** últimas `provider_requests` en la tarjeta | ✅ | `a1fc755` · `tests/vemper/admin-providers.test.ts` |
| **E-3** disponibilidad `visible` por variante | ✅ | `a1fc755` · leída de `v_variant_availability`, sin lógica en TS |
| **U9** resiliencia (AC-RES-1..10) | 🔜 enmienda nueva, por implementar | spec §3.9/§4 + design §8.4 + tasks U9 |

El throttle del cliente es nuevo respecto del spec: `ZONAMOVIE_MIN_INTERVAL_MS`
(default 250 ms, 0 lo desactiva), aplicado antes de cada request incluidos los
reintentos. El límite real de la clave sigue sin documentarse (residual ya anotado).

## Qué falta

1. **DEV:** confirmar `GET /orders/:id` (`id` vs `external_order_id`) y la firma real del webhook con una orden/webhook de prueba. Es lo único que queda abierto de NV-1/NV-6.
2. **DEV:** agregar `VEMPER_API_BASE_URL=https://api.vemper.games/api/v2` al entorno del deploy (hoy no está en `.env.local`) y fijar `VEMPER_WEBHOOK_SECRET` al configurar el webhook.
3. **Recargar el saldo de Vemper**: 0.49 USD. Con saldo bajo la vista fail-closed oculta sus variantes.
4. DEV revisa `spec.md` + `design.md` (D-1…D-7): **sello estampado el 2026-12-12** (`sha256:438d4c86aff6`, commit `4bc524b`).
5. Aprobar las **enmiendas A-1/A-2/A-3** en `specs/entrega-chat`.
6. Cargar `provider_accounts` real (umbral y tasa) cuando el dev aporte los valores.
7. Sellamiento del gate: **hecho** el 2026-12-12 (`sha256:438d4c86aff6`). Re-sellarlo o revertirlo sigue siendo acción del DEV.

## Enmiendas fundidas en esta sesión (2026-12-10, aprobadas por el dev)

| Enmienda | Qué cambia | Dónde quedó |
|---|---|---|
| `ENMIENDA-admin-proveedores.md` (E-1/E-2/E-3) | Últimas `provider_requests` en la tarjeta; linking habilitado para `input_schema={}` (ZonaMovie) con verificación previa de Catálogo; columna `visible` de la vista en el espejo | spec §Must-15, tasks 4.11–4.13; sello invalidado (re-sello DEV) |
| `ENMIENDA-01-paths.md` (auditoría A-03) | Sección `## Paths en scope` (`src/features/vemper/**`, `tests/vemper/**`, `scripts/run-vemper-tests.mjs`) | spec §11 (antes de §12 Aprobación) |
| **Resiliencia (nueva)** | Cola en Postgres (`SKIP LOCKED`), ritmo/concurrencia por proveedor, backoff persistido en `next_attempt_at`, breaker por proveedor, edad máxima 24 h → `requires_action` con reembolso, reconciliar antes de reintentar, saldo agotado retiene, comprador ve "procesando", ejecución inmediata + tick de respaldo; webhook de Vemper según doc (sin URL de verificación documentada) | spec §Must-16, §3.9, §4 (AC-RES-1..10), §7 (U9), §8; design §8.4; tasks U9 |

---

## Apply — Resiliencia y Escala + Vemper U5/U6/U7 (rama `feat/vemper-apply`, 2026-12-11)

> Ciclo C1–C10 sobre `main` `831626b`. Requisito de Resiliencia y Escala + unidades U5/U6/U7.
> Cada commit ≤ 400 líneas con `npm run sdd:verify` verde (15 gates, BD `playnex_vemper_test` en `127.0.0.1:5433`).

### Resiliencia (requisito transversal — vale para Vemper y ZonaMovie)

| # | Entregable | Estado | Evidencia |
|---|---|---|---|
| R1 | Cola en Postgres con `FOR UPDATE SKIP LOCKED` (claim de trabajo, sin doble consumo) | ✅ | `claimDueForRetry`/`claimForWork` + `expireAgedIntents`; `tests/vemper/load-resilience.test.ts` fase 1 |
| R2 | Circuit-breaker **persistido** por proveedor: abre con N fallos seguidos, pausa creaciones, sondea con 1 petición (`probe`), cierra al recuperar | ✅ | `domain/resilience.ts` + `infra/tick.ts`; fases 1–2 de la prueba de carga |
| R3 | Edad máxima configurable (24 h default): vencidos → `requires_action` con alerta, salen del circuito | ✅ | `expireAgedIntents` + `max_order_age_minutes` (0015); `requires_action` nunca se reclama |
| R4 | Backoff exponencial con **jitter** persistido en `next_retry_at` (20 % del delay) | ✅ | `nextRetryAt(nowMs, retry, RESILIENCE_JITTER_RATIO)`; aserción de distintos `next_retry_at` en fase 1 |
| R5 | Límite de ritmo y concurrencia por proveedor (`max_orders_per_minute`, lote efectivo) | ✅ | `effectiveBatch` + test "ritmo" de la carga |
| R6 | Saldo insuficiente → intent **retenido** (`deferred`), nunca `failed`; comprador ve "procesando" | ✅ | fase 3 de la prueba de carga (`low_balance`, 5 pendings) |

### Vemper

| Unidad | Entregable | Estado | Evidencia |
|---|---|---|---|
| U5 | Crear orden (`price_id`, `quantity`, `additional_fields` reales NV-4) + sondeo `GET /orders/:id` + entrega cifrada única | ✅ | `create-provider-order.ts` / `reconcile-provider-order.ts` / `vemper-fulfillment.ts`; `tests/vemper/vemper-fulfillment.test.ts` |
| U6 | Webhook con firma HMAC-SHA256 sobre **body crudo** (`sha256=`, timing-safe), idempotencia `<order_id>:<status>`, route con rate limit | ✅ | `webhook-signature.ts` / `handle-webhook.ts` / `/api/webhooks/vemper`; `tests/vemper/vemper-webhook.test.ts` |
| U7 (mínimo) | Alertas deduplicadas (`audit_log`): saldo bajo (transición), fallo por agotamiento, breaker abierto, requiere-acción | ✅ | `raise-alerts.ts` + `writeBalanceWithAlert` + tick; `tests/vemper/alerts-admin-failures.test.ts` (7.6: 6 corridas → 1 alerta) |
| U7 (mínimo) | Cola admin de fallos con "resolver por chat" (sin reintento manual, AC-V27); token-only 7.5 | ✅ | `/admin/proveedores/fallos` + `admin-failures.ts` + `admin-chat-request.ts`; conversación + marca en la MISMA TX |
| U7 | Historial de `provider_sync_runs` en la pantalla de proveedores | ✅ (preexistente U4.10) | `listRecentSyncRuns` en `getAdminProviders` |

### Escala y ejecución inmediata

| # | Entregable | Estado | Evidencia |
|---|---|---|---|
| C4 | Kick post-pago/post-release: el mismo ciclo que detecta intents nuevos dispara `runProviderTick({ provider })` | ✅ | `consume-release.ts` / entrega tick / `fulfillment-tick/route.ts`; `providersWithNewIntents` |
| C6 | EXPLAIN (FORMAT JSON) contra datos grandes (200k/50k): índices parciales usados, sin seq scan | ✅ | `scripts/verify-provider-scalability.mjs` + `npm run test:provider-scalability` |
| C7 | Barrels de feature (`entrega`, `admin`, `account` + `admin/data`) y lint sin warnings de la feature | ✅ | arch-guard: warnings de Vemper 24 → 1 (barrel server exento); lint 13 → 2 preexistentes de `data-table` |
| C8 | Prueba de carga 100 pedidos: caído → breaker → recuperado → drenado; saldo agotado; ritmo | ✅ | `tests/vemper/load-resilience.test.ts` (4 fases, BD real) |

### Cierre

| # | Entregable | Estado | Evidencia |
|---|---|---|---|
| C10 | Script de registro Vemper (preflight sólo lectura + create con `--yes-gastar-saldo`, enmascarado) | ✅ | `scripts/vemper-smoke-create.mjs` (preflight probado; create **pendiente de red/saldo** — igual que el smoke de ZonaMovie) |

**Deuda aceptada explícita de este ciclo:**
- NV-1/NV-6 siguen **ABIERTOS en runtime**: sin red hacia `api.vemper.games` en este entorno ni saldo (0.49 USD), la confirmación con orden/webhook real queda para el runbook (script listo, no ejecutado).
- Arch-guard conserva ~152 warnings `features-se-consumen-por-indice` de features ajenas a este ciclo (deuda preexistente declarada en la propia regla; sólo los 24 de Vemper fueron cerrados con barrels).
- U8 (mutation testing Stryker) queda fuera de este ciclo: la unidad de cierre exige suite completa y presupuesto de mutantes que no se corrieron acá.

---

## Apply — Enmienda admin-proveedores E-1/E-2/E-3 (rama `feat/reveal-cierre`, 2026-12-12)

| Unidad | Estado | Commit | Evidencia |
|---|---|---|---|
| **E-1** últimas 20 `provider_requests` por proveedor en la tarjeta | ✅ | `a1fc755` | `data/provider-requests.ts` con allowlist de columnas (`created_at`, `method`, `endpoint`, `status_code`, `duration_ms`, `error`), una query por proveedor (sin N+1). La tabla **no guarda** cuerpos: el test verifica la ausencia de esas columnas en el esquema y que el DTO serializado no contiene `username`, `password` ni `m3u` |
| **E-3** disponibilidad `visible` del espejo | ✅ | `a1fc755` | `admin-providers.ts` lee `visible` agregado por plan desde `v_variant_availability`; la tarjeta **no** recalcula saldo/frescura. Test: oculta con cuenta deshabilitada o sin sync, publicada con sync ok, `null` sin variantes vinculadas |
| **E-2** linking variante ↔ plan (solo `input_schema={}`) | ✅ | `de0315a` (código) + `2b5c230` (tests) | `data/provider-link.ts`, `application/link-provider-variant.ts` y la server action; `NO_INPUT_LINK_PROVIDERS=['zonamovie']`. Allowlist estricta (rechaza montos), rechazo de `own_stock`/`manual_chat` y de proveedores que piden datos por producto, precio **derivado** (`price_mode='commission'`, `list_price=0`, los 4 slots en `derived` con su margen y sin monto, `cost` copiado del espejo) y baja que vuelve a `manual_chat` sin costo ni monto huérfano. La corrección de los slots es el commit `506b1cd` (`de0315a` los dejaba en `manual`, sin derivar el precio). Tests de BFLA y audit `variant.provider_link` en `tests/vemper/admin-link.test.ts` |

**Alcance de E-2:** no hay control de UI para el alta; se expone como server action admin. La pantalla solo muestra el espejo y las llamadas (E-1/E-3).

**Pendiente declarado:** la lista `NO_INPUT_LINK_PROVIDERS` vive en código, no en la DB (no existe `provider_accounts.input_schema`; la spec E-2 la asume). Administrarla desde la DB requiere migración y otra sesión.

**Verify:** cada commit con `npm run sdd:verify` exit 0 (15 gates, BD real en `:5433`) y worktree == index al momento del commit.

**Nota de artefacto:** el bloque «Aprobación DEV: PENDIENTE / Gate: SIN SELLAR / Apply: NO iniciado» que quedó al final de `spec.md` está desactualizado; el sello vigente es `Aprobado por dev: 2026-12-12 sha256:438d4c86aff6`. No se corrige el texto porque editar `spec.md` invalidaría el hash del sello.

---

## Reglas y skills usadas

**Reglas:** `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`.

**Skills / refs:** `database` (schema), `error-contract`, `mutation-testing`, `test-infra`, `backend-reference`, `data-safety` (retención).

---

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**

📚 Referencias: [specs/vemper/{explore,spec,design,tasks}.md, db/schema.sql, db/migrations/, src/features/entrega/{ports,application,data}, src/features/admin/components/admin-proveedores-view.tsx, data/admin.ts, specs/{catalogo,entrega-chat,admin}]
