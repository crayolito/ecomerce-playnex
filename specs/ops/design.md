# Design — Ops: scheduler único de ticks

> Fase `sdd-design` · 2026-12-10 · rama `spec/ops-cron` · Entrada: `specs/ops/spec.md` (contrato; **no se contradice**) + `specs/ops/explore.md` (evidencia `archivo:línea`).
> Ciclo **solo especificación**: este documento no escribe código de app. Firmas en bloques `ts` son **PROPUESTA** para el ciclo de implementación.
> Riesgo **ALTO** (explore) ⇒ §6 plan escalonado con rollback por paso; el `sdd-propose` se pliega ahí (decisión de alcance del DEV).

## Índice

0. Capas afectadas · 1. Registro canónico · 2. Consumidores del registro · 3. Helper de auth · 4. Locks · 5. Observabilidad · 6. Plan escalonado · 7. Límites y no-objetivos · 8. Compatibilidad y contrato · ADR · Decisiones DEV · Referencias.

## 0. Capas afectadas y dirección de dependencias

| Pieza | Capa | Archivo | Depende de |
|---|---|---|---|
| Registro | **dato de config** (puro, sin I/O) | `src/lib/ops/tick-registry.ts` (nuevo) | **nada** — 0 imports (AC-OPS6) |
| Auth | adaptador HTTP compartido | `src/lib/auth/cron-auth.ts` (**extender**) | `node:crypto`, `errors/codes`, `log/security-event` |
| Lock genérico | infra de datos | `src/lib/db/advisory-lock.ts` (nuevo) | `pg` (tipos) + clave por parámetro |
| Lock de entrega | infra de feature (delegación) | `src/features/entrega/infra/advisory-lock.ts` (6 líneas) | el de `lib/db` |
| 7 handlers | **controller** (borde HTTP) | routes existentes (4 + 2 proveedores + `purge-tick`) | auth + lock + registro + worker existente |
| Purga (nuevo) | infra de datos + controller | `src/lib/db/purge.ts` + `purge-tick/route.ts` | `pg` (tipos) + el helper de lock; **no** importa `features/**` |
| Workers | dominio (lógica intacta) | `fraud-tick.ts`, `tick.ts`, `refund-state-email.ts`, `expire-order.ts`, `binance-poll.ts` | no se editan (salvo lock de §4) |
| Vistas | tooling / docs / tests | script, 4 docs, 1 test | registro (una sola dirección) |

Dirección: `script/docs/test → registro`; `handler → auth|lock|registro|worker`; `registro → nadie`. El registro **no** importa `features/**` ni lee entorno (AC-OPS6); las rutas **no** contienen lógica de negocio (solo auth → lock → worker → mapeo de respuesta).

## 1. Registro canónico (`src/lib/ops/tick-registry.ts`)

### 1.1 Tipos propuestos

```ts
// PROPUESTA — src/lib/ops/tick-registry.ts (cero imports)
type SuccessLeaf = "count" | "id" | "bool";
type TickOwner = "checkout" | "antifraud" | "entrega" | "pagos" | "ops" | "proveedores";
export type SuccessShape = { readonly [k: string]: SuccessLeaf | SuccessShape | null };
type BatchRule = { readonly job: string; readonly limit: number; readonly source: string };
type Overlap =
  | { readonly mode: "advisory-lock"; readonly scope: "fixed"; readonly key: number; readonly takenBy: "worker" | "handler" }
  | { readonly mode: "advisory-lock"; readonly scope: "per-provider";
      readonly keyExpr: "hashtext('<provider>:tick')" | "hashtext('<provider>:sync')";
      readonly takenBy: "worker" | "handler" };
export type ActiveTick = { readonly status: "active"; readonly id: string; /* campos de §1.2 */ };
export type ReservedTick = { readonly status: "reserved"; readonly id: string;
  readonly kind: "sql" | "http"; readonly owner: TickOwner; readonly purpose: string;
  readonly plannedRoute: string | null };
export const TICK_REGISTRY = [ /* 7 active + 0 reserved */ ] as const satisfies readonly (ActiveTick | ReservedTick)[];
export function advisoryLockKey(id: string): number; // throws si el id es reserved o no existe (sólo scope:"fixed")
```

### 1.2 Campo por campo (solo entradas `active`)

| Campo | Tipo TS | Invariante |
|---|---|---|
| `status` | `"active"` | discriminante; `reserved` usa `ReservedTick` |
| `id` | `string` | kebab-case, **inmutable**, == `workerId` que el handler pasa al worker (`email:48`, `fraud:43`, `fulfillment:46`, `pagos:40`); único (AC-OPS2) |
| `title` | `string` | no vacío, ≤ 80 |
| `owner` | `"checkout"\|"antifraud"\|"entrega"\|"pagos"\|"ops"\|"proveedores"` | ≥ 1 tick por dueño |
| `route` | `` `/api/${string}` `` | == path del archivo de ruta; único |
| `method` | `"POST"` | literal |
| `auth` | `"bearer:cron_secret"` | esquema, **nunca** valor; las 7 rutas pasan por `requireCronBearer` |
| `cadence` | `{ minutes: number; status: "proposed"\|"dev-approved" }` | `minutes ≥ 1`; D-2 y D-10 **cerradas** ⇒ todas `dev-approved` |
| `timeoutSeconds` | `number` | `1 ≤ timeout ≤ 30` (R4) y `≥ durationBudgetSeconds` |
| `batchLimit` | `readonly BatchRule[]` | cada `limit` == constante del código (AC-OPS3) y `source` cita el archivo:constante; `pagos` tiene 2 reglas; `purge` tiene `[]` **sólo** con `batchMode` |
| `batchMode` (opcional) | `"retention-window"` | obligatorio si `batchLimit` está vacío: declara que la unidad de trabajo es la ventana de retención, no filas |
| `queryBudget` | `20` | literal, techo de `topology.md` |
| `durationBudgetSeconds` | `number` | 30; **25** fulfillment y **25** `provider-tick` (corta antes del timeout de 30) |
| `overlap` | `Overlap` | `mode:"none"` prohibido; las 5 fijas usan `scope:"fixed"` con `key` único (AC-OPS12); los proveedores usan `scope:"per-provider"` con `hashtext` (cada proveedor tiene su clave; el hash es int4 y **no** pertenece al namespace por diseño, así que el test comprueba que ningún proveedor habilitado colisione con las 5 fijas) |
| `onOverlap` | `"200:skipped-locked"` \| `"200:skipped"` | literal; `provider-sync` responde `{skipped:"in_progress"}` ⇒ `"200:skipped"` |
| `providerParam` (opcional) | `"provider"` | solo proveedores; la ruta valida `^[a-z][a-z0-9_]{1,31}$` y contra `provider_accounts` |
| `rateCap` (opcional) | `{ source:"provider_accounts.max_orders_per_minute"; enforcedBy:"tick"; cadenceAligned:true }` | solo `provider-tick`; el scheduler no aplica el tope |
| `failurePolicy` | `{ ok: readonly [200]; retry:"next-cadence"; noRetryOn: readonly [401,403]; alertAfterMisses: 2 }` | idéntico en los 7 (AC-OPS21) |
| `successShape` | `SuccessShape` | llaves exactas de `{ data }` (§1.4) |
| `heartbeat` | `{ signals: readonly string[]; maxSilenceMinutes: number }` | `maxSilenceMinutes === 2 * cadence.minutes` (AC-OPS24) |

> `batchLimit` es lista y no número porque `pagos-tick` ejecuta **dos** trabajos (`sweepExpireJobs` + `pollPendingBinancePayments`, `route.ts:38-42`) con topes independientes. `takenBy` es elaboración de `overlap` (no campo nuevo de la spec): dice **dónde** vive el lock y permite el test de drift de §4.

### 1.3 Valores por tick

| Campo | `email-tick` | `fraud-tick` | `fulfillment-tick` | `pagos-tick` | `purge-tick` |
|---|---|---|---|---|---|
| `route` | `/api/internal/jobs/email-tick` | `/api/internal/jobs/fraud-tick` | `/api/internal/jobs/fulfillment-tick` | `/api/cron/pagos-tick` | `/api/internal/jobs/purge-tick` |
| `owner` | checkout | antifraud | entrega | pagos | **ops** |
| `cadence.minutes` (D-2/D-11) | 15 | 2 | 2 | 5 | **1440** (`status:"dev-approved"`, D-10) |
| `timeoutSeconds` | 30 | 30 | 30 | 30 | 30 |
| `durationBudgetSeconds` | 30 | 30 | **25** | 30 | 30 |
| `batchLimit` | `refund_state:10` (`REFUND_EMAIL_TICK_LIMIT`, `refund-state-email.ts:27`) | `claim:20` (`FRAUD_TICK_LIMIT`, `fraud-tick.ts:14`) | `order.release:5` (`FULFILLMENT_TICK_LIMIT`, `tick.ts:22`) | `order.expire:20` (`EXPIRE_SWEEP_LIMIT`, `expire-order.ts:39`) + `binance.poll:20` (`binance-poll.ts:31`, clamp 1–50: se registra el default, no el techo) | `[]` + `batchMode:"retention-window"` (las 3 funciones SQL no reciben parámetro) |
| `queryBudget` | 20 | 20 | 20 | 20 | 20 |
| `overlap.key` | **4247001** | 4242001 (`fraud-tick.ts:14`) | 4245001 (`advisory-lock.ts:4`) | **4248001** | **4249001** |
| `overlap.takenBy` | handler | worker | worker | handler | handler |
| `heartbeat.signals` | `["email"]` | `["post_payment","fraud"]` | `["fulfillment"]` | `["checkout"]` | `[]` (sólo señal A) |

**Ticks de proveedores (D-11) — columnas propias, mismo registro:**

| Campo | `provider-sync` | `provider-tick` |
|---|---|---|
| `route` | `/api/internal/jobs/provider-sync` | `/api/internal/jobs/provider-tick` |
| `owner` | proveedores | proveedores |
| `cadence.minutes` | **15** (`dev-approved`; coincide con `provider_accounts.sync_interval_minutes` default 15) | **1** (`dev-approved`; el tope de ritmo es por minuto) |
| `timeoutSeconds` / `durationBudgetSeconds` | 30 / **25** | 30 / **25** |
| `batchLimit` | `[]` + `batchMode` no aplica: 1 corrida por proveedor, sin lote de filas; se declara `sync:1` con `source:"sync-catalog.ts"` (un sync concurrente por proveedor lo impide el lock) | `retry:50` (`RETRY_BATCH_LIMIT`, `retry-pending-orders.ts:39`) + `expire:100` (`expireAgedIntents` en `0015`) + `purge:5000` (`purge_provider_requests(5000)`, `tick.ts:64-67`) |
| `queryBudget` | `"bounded-by-batch"` (fan-out HTTP: 1 subida + 1 saldo + N variantes, **nunca** el backlog) | `"bounded-by-batch"` (1 reclamo + hasta 50 órdenes + 1 purge) |
| `overlap` | `scope:"per-provider"`, `keyExpr:"hashtext('<provider>:sync')"`, `takenBy:"worker"` (`sync-catalog.ts:67-72`) | `scope:"per-provider"`, `keyExpr:"hashtext('<provider>:tick')"`, `takenBy:"worker"` (`tick.ts:40-44`) |
| `onOverlap` | `"200:skipped"` (`in_progress`) | `"200:skipped-locked"` (`locked`) |
| `providerParam` | `"provider"` | `"provider"` |
| `rateCap` | — | `{ source:"provider_accounts.max_orders_per_minute", enforcedBy:"tick", cadenceAligned:true }` |
| `heartbeat` | `{ source:"provider_sync_runs", signals:["last-ok-age","consecutive-failures"], maxSilenceMinutes: 30 }` | `{ source:"provider_orders", signals:["backlog-age","requires-action"], maxSilenceMinutes: 2 }` |
| `successShape` | `provider, status, reason, itemsSeen, itemsChanged, missing, propagated, skippedPlans, balance, error` (`SyncResult`, `sync-catalog.ts:25-37`) | `provider, locked, retry{claimed,created,reconciled,failed,unknown,deferred}, purged` (`ProviderTickResult`, `tick.ts:17-23`; detalle de `RetryBatchResult`) |

`failurePolicy` es **idéntico en los 7**: `ok:[200]`, `retry:"next-cadence"`, `noRetryOn:[401,403]`, `alertAfterMisses:2`.

**Presupuesto de tiempo:** `fulfillment`, `provider-sync` y `provider-tick` tienen margen real (25 s internos vs 30 s de timeout) porque hacen fan-out HTTP: cortar antes de que el scheduler aborte evita un falso timeout con trabajo ya commiteado. Para los otros cuatro `durationBudgetSeconds = timeoutSeconds = 30` (techo de R4): si un tick agota los 30 s, el scheduler puede registrar `timeout` con el trabajo ya commiteado. Es **seguro por idempotencia** (la cadencia siguiente reintenta y el lock evita solapar) pero cuenta como 5xx/timeout para `alertAfterMisses` → **riesgo residual R-1** (§Riesgos).

**Unicidad de las claves de lock (4247001 / 4248001 / 4249001):**

1. Convención: namespace `424_<slot>_001` documentado en `src/lib/db/advisory-lock.ts`; hoy `slot 2` = fraud, `slot 4` = fulfillment; `slot 7` (email), `slot 8` (pagos) y `slot 9` (purga) estaban libres.
2. Evidencia de no-colisión intra-repo: el único `pg_try_advisory_lock` en `src/` con clave numérica fuera del helper de entrega es `fraud-tick.ts:75` ⇒ 2 call sites fijos, 2 claves. Los dos de proveedores usan `hashtext` por proveedor. Verificado por grep.
3. Garantía ejecutable: `advisoryLockKey(id)` deriva la clave de la entrada (un solo origen, no constantes sueltas) y el test de integridad afirma `new Set(5 claves fijas).size === 5`, rango `[4240001, 4249999]`, que cada clave aparece en **un** archivo de `src/` (grep count = 1) y que ninguna clave de proveedor habilitado coincide con las 5.
4. Drift de las legacy: los handlers de `fraud`/`fulfillment` siguen usando su constante; el test compara `registry.overlap.key` contra el literal leído del fuente (`fraud-tick.ts:14`, `advisory-lock.ts:4`) — divergencia ⇒ rojo (AC-OPS3/12).

### 1.4 `successShape` — llaves exactas congeladas

| Tick | Llaves de `{ data }` | Fuente (tipo del worker · envelope de la ruta) |
|---|---|---|
| `email-tick` | `claimed, sent, duplicated, retried, dead, recovered, correlationId` | `refund-state-email.ts:55-65` · `route.ts:50` |
| `fraud-tick` | `locked, claimed, assessed, released, delayed, retried, failed, purged, timedOut` | `fraud-tick.ts:28-38` · `route.ts:46` |
| `fulfillment-tick` | `locked, claimed, processed, noop, delivered, failed, awaitingManual, providerIntents, retried, dead, recovered, alerts, timedOut` | `tick.ts:26-42` · `route.ts:49-52` |
| `pagos-tick` | `expire{claimed,expired,skipped}`, `poll{scanned,confirmed,skipped}` (anidado) | `route.ts:38-45` |
| `purge-tick` | `sessions, userTokens, guestContact, skippedFunctions, durationMs, correlationId` | nuevo (`lib/db/purge.ts`); `null` por función no ejecutada, `skippedFunctions` = `string[]` |
| `provider-sync` | `provider, status, reason, itemsSeen, itemsChanged, missing, propagated, skippedPlans, balance, error` | `SyncResult` (`sync-catalog.ts:25-37`) · `route.ts:56-59` |
| `provider-tick` | `provider, locked, retry{claimed,created,reconciled,failed,unknown,deferred}, purged` | `ProviderTickResult` (`tick.ts:17-23`) · `route.ts:47-51` |

`purge-tick` devuelve `null` (no `0`) por función **no ejecutada**: `0` significaría “corrió y no encontró nada”, que es información distinta y la alerta no debe confundirlas. `correlationId` viaja en `{ data }` de `email-tick` y de `purge-tick`; agregarlo a los otros exigiría tocar dominio (`tick.ts` no lo retorna). En logs sí va siempre (§5.1). `fraud-tick` conserva `locked:false` hasta Should S2/D-6.

**`provider-sync` y el 200 engañoso:** un sync fallido devuelve `200 { data: { status:"failed" } }`, no 5xx. `successShape` incluye `status` para que el contrato sea explícito, pero la **alerta va por `provider_sync_runs`** (§5.2): mirar HTTP diría “verde” con el catálogo desactualizado. No se cambia el 200 en este ciclo (sería contrato nuevo de `specs/vemper`); se documenta y se alerta por DB.

### 1.5 Entradas `reserved` (0 ranuras)

Las 2 ranuras `provider-*` pasaron a `active` por D-11 (las rutas ya existen en `main`) y las 3 purgas son `active` dentro de `purge-tick` (D-10). El tipo `ReservedTick` se mantiene para el futuro, pero `TICK_REGISTRY` no tiene ninguna entrada `reserved` y el test afirma `reserved.length === 0` (AC-OPS5). Una `reserved` con ruta/invocador sigue siendo drift.

### 1.6 Invariantes ejecutables (las prueba `tests/ops/tick-registry.test.mjs`, §2.3)

IM-1 siete `active` completos (ningún `undefined`; `batchLimit:[]` sólo con `batchMode`); IM-2 `id`/`route` únicos; IM-3 `method`/`auth`/`onOverlap` literales; IM-4 `overlap.mode === "advisory-lock"` en los 7 (5 `fixed` + 2 `per-provider`); IM-5 `batchLimit` == constante del fuente; IM-6 `maxSilenceMinutes === 2 × cadence.minutes` (excepción declarada: `provider-sync` 30 = 2×15); IM-7 señales de heartbeat ⊆ colas o tablas reales (`db/schema.sql:497-515`, `875-950`); IM-8 `reserved.length === 0` y ninguna `reserved` con ruta invocable. Mapeo a AC-OPS1…6, 24.

## 2. Consumidores del registro (un origen, tres vistas, cero drift)

### 2.1 `scripts/ops-tick-config.mjs`

Salida **determinista** (sin fecha, sin orden de hash): una línea JSON por tick `active`, ordenadas por `id`, con **exactamente 8 llaves** y orden fijo — `id, method, route, auth, cadence, timeoutSeconds, failurePolicy, onOverlap` — más `providerParam` como **novena llave sólo** en los dos ticks de proveedores:

```
{"id":"email-tick","method":"POST","route":"/api/internal/jobs/email-tick","auth":"bearer:cron_secret","cadence":{"minutes":15,"status":"dev-approved"},"timeoutSeconds":30,"failurePolicy":{"ok":[200],"retry":"next-cadence","noRetryOn":[401,403],"alertAfterMisses":2},"onOverlap":"200:skipped-locked"}
{"id":"provider-tick","method":"POST","route":"/api/internal/jobs/provider-tick","auth":"bearer:cron_secret","cadence":{"minutes":1,"status":"dev-approved"},"timeoutSeconds":30,"failurePolicy":{…},"onOverlap":"200:skipped-locked","providerParam":"provider"}
```

**Fan-out por proveedor:** el script imprime **una** línea por tick, no por proveedor (el repo no sabe qué proveedores están habilitados en la DB). `docs/ops/scheduler.md` documenta la expansión: por cada fila `enabled = true` de `provider_accounts` se crea un job con la línea base + `?provider=<name>`. Un proveedor habilitado sin job se detecta por el heartbeat (§5.2), que es el único lugar que mira el estado real.

Se transpila el registro sin instalar nada (mismo patrón que §2.3). Modo `--check`: compara su propia salida con el bloque cercado de `docs/ops/scheduler.md` y **sale 1** si difieren — así el anti-drift (AC-OPS19) tiene **una** implementación, y el test sólo invoca el script. No imprime secretos (el `auth` es el esquema).

### 2.2 Documentos derivados

| Documento | Sección | Deriva de |
|---|---|---|
| `docs/ops/ticks.md` | tabla activa: `id`, ruta, dueño, cadencia+`status`, timeout, budget, lote, clave de lock, `onOverlap`, `failurePolicy`; tabla `reserved`; nota “derivado — editar el registro” | registro completo |
| `docs/ops/scheduler.md` | bloque JSONL **verbatim** de §2.1; R1…R9 con valores concretos; las 3 opciones de spec §3.1; “config sólo fuera del repo”; D-1/D-7/D-8 abiertas | bloque (script) + registro |
| `docs/ops/heartbeat.md` | las 3 consultas de §5.2 sobre `jobs` + las 2 sobre `provider_sync_runs`/`provider_orders`; tabla cola→umbral y tabla proveedor→umbral desde `heartbeat.signals` + `maxSilenceMinutes`; regla de alerta | `heartbeat` de cada tick |
| `docs/ops/runbook-ticks.md` | orden de arranque/parada (prosa, no derivable); checklist con los 7 `id`, la expansión por proveedor y umbrales | `id` + `heartbeat` |

Ningún doc “explica” un valor propio: si un número aparece en un doc y no en el registro, es drift.

### 2.3 `tests/ops/tick-registry.test.mjs`

Patrón pedido (`filter-sort-products.smoke.mjs:1-25`, `transpileModule` en `:20-33`): `node:assert/strict`, `createRequire`, `require("typescript")`, `ts.transpileModule` a un `mkdtempSync`, `import()` del `.js` resultante. El registro **no tiene imports**, así que transpila aislado (sin `server-only` ni grafo de features — motivo por el que no se importa el worker). Las constantes del código se leen por **regex del fuente** (`/export const FRAUD_TICK_LIMIT = (\d+)/`), no por import: evita arrastrar `server-only` y el pool. Checks: IM-1…IM-8, salida del script == esperado, `--check` verde, doc↔registro (7 rutas ni más ni menos; `reserved` vacío), y el assert negativo de AC-OPS7 (`db/migrations/**` sin cambios nuevos).

Runner: `scripts/run-ops-tests.mjs`, clonando la forma de `scripts/run-entrega-tests.mjs:38-54` (`node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test --test-concurrency=1`).

## 3. Helper de auth (`src/lib/auth/cron-auth.ts` — **se extiende, no se crea**)

`main` ya tiene el gate único de la auditoría (`831626b`): `secretsEqual(a,b)` + `requireCronBearer(req, instance, unauthorizedCode?)`, usado por `email-tick`, `fraud-tick`, `fulfillment-tick` y `pagos-tick`. Faltan tres cosas para D-5: **doble secreto**, **`not_configured` → 503** y **evento de seguridad**. Se agregan ahí; crear `src/lib/cron/secret.ts` sería un segundo gate y está **prohibido** por la spec §4.2.

### 3.1 Firma extendida (compatible con el call site actual)

```ts
// src/lib/auth/cron-auth.ts (extiende el existente)
export type CronAuthResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "not_configured" | "missing_token" | "invalid_token" };

export function verifyCronBearer(input: {
  headers: Headers; action: string; ip: string | null;
  env?: { CRON_SECRET?: string; CRON_SECRET_PREVIOUS?: string };
  sink?: SecurityEventSink;
}): CronAuthResult;

// adapter que ya usan las 4 rutas: mismo nombre, tercer parámetro pasa a opciones
export function requireCronBearer(req: Request, instance: string): Response | null;
```

`verifyCronBearer` es la función pura y testeable (sin `server-only`: recibe `Headers` como dato y la IP ya resuelta). `requireCronBearer` conserva la firma de 2 argumentos y mapea el resultado a `Response`; **deja de aceptar** el tercer `unauthorizedCode` (fraud/pagos lo pasan hoy con `UNAUTHENTICATED` — ver §3.4).

### 3.2 Algoritmo

1. `primary = (env.CRON_SECRET ?? "").trim()`; `previous = (env.CRON_SECRET_PREVIOUS ?? "").trim()`.
2. `primary` vacío ⇒ `not_configured` (aunque venga token). Con D-5 **cerrada**: 503 `INTERNAL_TICK_NOT_CONFIGURED`.
3. `authorization` que no empieza con `"Bearer "` o token vacío ⇒ `missing_token` (mismo parseo que hoy).
4. Comparación timing-safe: `Buffer.from(token)` vs `Buffer.from(primary)`; **longitudes distintas ⇒ `false` sin `throw`** (mismo criterio que `email:17-22`).
5. Si no coincide y `previous` no está vacío, se repite contra `previous` (**dos** comparaciones, ninguna corta-circuito por tiempo; el orden no revela cuál coincidió).
6. Sin coincidencia ⇒ `invalid_token`. La función **no lanza** y no devuelve qué secreto coincidió.
7. Denegación: emite `sink` (default `consoleSecuritySink`) — `missing_token` → `authn_missing`, `invalid_token` → `authz_denied`, con `action`, `ip`, `at`, `userId: null`; **sin** token ni header completo. `not_configured` **no** es evento de authn: va como `console.error` estructurado (es misconfig del servidor).

### 3.3 Mapeo `reason` → respuesta (sin cambiar el 200)

| `reason` | Hoy en `main` | Con D-5 (cerrada) |
|---|---|---|
| `not_configured` | `email`/`fulfillment` → 401 `INTERNAL_TICK_UNAUTHORIZED`; `fraud`/`pagos` → 401 `UNAUTHENTICATED`; `provider-*` → 401 `INTERNAL_TICK_UNAUTHORIZED` | **503 `INTERNAL_TICK_NOT_CONFIGURED`** (código nuevo en `codes.ts` + `ERROR_HTTP_STATUS` 503) en las 7 |
| `missing_token` / `invalid_token` | email/fulfillment → 401 `INTERNAL_TICK_UNAUTHORIZED`; fraud/pagos → 401 `UNAUTHENTICATED`; provider-* → 401 `INTERNAL_TICK_UNAUTHORIZED` | 401 `INTERNAL_TICK_UNAUTHORIZED` en las 7 |
| `ok` | ejecuta el worker → `200 { data }` / `200 { skipped }` | igual (el 200 **no** cambia) |

`INTERNAL_TICK_UNAUTHORIZED` ya existe (`codes.ts:51`). **`INTERNAL_TICK_NOT_CONFIGURED` no existe** (`codes.ts` no lo tiene): se agrega con status 503 y título; es el único código nuevo del ciclo. La denegación emite `consoleSecuritySink` (`security-event.ts:13-16`) con `action`, `ip`, `at`, `userId:null`; `not_configured` **no** es evento de authn: va como `console.error` estructurado (misconfig del servidor).

### 3.4 Puntos de reemplazo reales (verificados en `main`)

| Ruta | Hoy | Cambio |
|---|---|---|
| `provider-sync/route.ts` | `secretsEqual` **19-24**, `import` **1**, auth **31-43**, `catch`→`FORBIDDEN` **60-64**, `maxDuration=60` **15** | borrar helper local; `requireCronBearer(req, INSTANCE)`; `catch` desconocido → `INTERNAL_ERROR` 500; `maxDuration=30`; leer `?provider=` validado (AC-OPS45) |
| `provider-tick/route.ts` | `secretsEqual` **18-23**, `import` **1**, auth **29-41**, `catch`→`FORBIDDEN` **52-56** | ídem; `maxDuration=30` (ya 30); leer `?provider=` |
| `fraud-tick/route.ts` | `requireCronBearer(req, INSTANCE, UNAUTHENTICATED)` **24** | quitar el 3.er argumento → 401 `INTERNAL_TICK_UNAUTHORIZED` |
| `pagos-tick/route.ts` | `requireCronBearer(req, INSTANCE, UNAUTHENTICATED)` **18** | ídem |
| `email-tick/route.ts`, `fulfillment-tick/route.ts` | ya usan el helper, `internalFailure` para 5xx | **sin cambios** |

Post-condición AC-OPS14: `grep -rn "timingSafeEqual" src/app/api` → 0 (hoy 2: los provider). `tests/pagos/tick-auth.test.ts:1-21` (copia local) se reescribe para importar el helper (Should S5).

**Error inesperado (AC-OPS11):** las 4 rutas viejas ya devuelven `internalFailure(...)` (500) para `unknown`; las **2 de proveedores** todavía devuelven `FORBIDDEN` (`provider-sync:64`, `provider-tick:56`). Pasan a `INTERNAL_ERROR` (500) con `correlationId`, sin `detail` ni stack. Es cambio de **controller**, no de dominio.

## 4. Locks (no-solapamiento)

| Tick | Dónde se toma | Helper / clave | Liberación |
|---|---|---|---|
| `fraud-tick` | **worker** `runFraudTick` (`fraud-tick.ts:74-78`) | inline `pg_try_advisory_lock` · 4242001 | `finally` `fraud-tick.ts:98-103` |
| `fulfillment-tick` | **worker** `runFulfillmentTick` (`tick.ts:18-21` importa el helper) | `entrega/infra/advisory-lock.ts:8-14` · 4245001 | `finally` (`tick.ts:220`) |
| `email-tick` | **handler** (nuevo) | `lib/db/advisory-lock.ts` · 4247001 | `finally`: `release` + `client.release()` |
| `pagos-tick` | **handler** (nuevo) | `lib/db/advisory-lock.ts` · 4248001 | `finally`: `release` + `client.release()` |
| `purge-tick` | **handler** (nuevo) | `lib/db/advisory-lock.ts` · 4249001 | `finally`: `release` + `client.release()`; las 3 funciones corren en la **misma** conexión, en transacciones separadas |
| `provider-sync` | **worker** `runProviderSync` (`sync-catalog.ts:67-72`) | inline `pg_try_advisory_lock(hashtext('<provider>:sync'))` · conexión dedicada | `finally`: `pg_advisory_unlock` en la **misma** conexión + `release` |
| `provider-tick` | **worker** `runProviderTick` (`tick.ts:37-74`) | inline `pg_try_advisory_lock(hashtext('<provider>:tick'))` · conexión dedicada | `finally`: `pg_advisory_unlock` en la **misma** conexión + `release` |

**Proveedores y el lock de sesión:** el lock vive en el worker, no en el handler, y se toma sobre una conexión dedicada (`db.connect()`), liberada en `finally`. Esto ya es correcto en `main` y **no se mueve**: dos proveedores distintos no se bloquean; el mismo proveedor sí (una corrida a la vez). El `skip` se reporta como `200` (§2.3 de la spec), no como error.

**Por qué el lock de `fraud`/`fulfillment` no se mueve al handler:** un advisory lock de sesión tomado en el handler y vuelto a pedir en el worker **desde otra conexión** devuelve `false` en el worker (bloqueo propio entre sesiones) ⇒ el tick se auto-saltaría en cada corrida. Mover el lock exigiría editar dominio (`fraud-tick.ts`/`tick.ts`), prohibido por spec §7. `overlap.takenBy` documenta la asimetría y el test la verifica.

**`purge-tick` y el pool:** retiene **una** conexión toda la corrida (≤ 30 s) y ejecuta las 3 funciones en esa misma sesión; cada función abre `BEGIN … COMMIT` propia con `SET LOCAL statement_timeout = min(25 s, remanente)`. El `statement_timeout` de sesión del pool (15 s, `pool.ts:13,26`) queda **elevado** sólo dentro de esa transacción: no se cambia el pool ni el `statement_timeout` global.

**Promoción del helper (decisión):** se crea `src/lib/db/advisory-lock.ts` con `tryAcquireAdvisoryLock(client, key)` / `releaseAdvisoryLock(client, key)` y `src/features/entrega/infra/advisory-lock.ts` **pasa a delegar** conservando `FULFILLMENT_TICK_LOCK_KEY` y las dos funciones exportadas. Criterio: copiar sería la **cuarta** duplicación (prohibido por spec §2.4); mover el archivo y reescribir imports de `tick.ts` es refactor de paso (constitución). La delegación deja `tick.ts` y `tests/entrega/tick-route.test.ts:8` **sin cambios**. **Declarado explícito: toca `src/features/entrega/infra/**`** (diff de ~6 líneas, cero cambio de comportamiento); si el DEV prefiere no tocarlo, la alternativa es copiar el helper a `lib/db` y dejar entrega como está — pero entonces quedan dos implementaciones y el AC de duplicación falla.

**Fallo de lock:** `pg_try_advisory_lock` devuelve `false` ⇒ **no se ejecuta trabajo** y la ruta responde `200 { skipped: "locked" }` (email/pagos/fulfillment). `fraud` mantiene `data.locked=false` (Should S2/D-6). El lock se toma **antes** de llamar al worker; si `pool.connect()` falla, es `500 INTERNAL_ERROR` (transitorio), no `skipped`.

**Interacción con el pool:** `POOL_MAX = 5` (`pool.ts:8`). Cada corrida retiene **1** conexión mientras dura (≤ 30 s) y los workers toman las suyas; `statement_timeout = 15 s` (`pool.ts:10,26`) no afecta al lock (query trivial). Tras el lock, `email-tick` ejecuta el worker **sobre esa misma conexión** (`runRefundEmailTick({ db: client })`, `Queryable`): no necesita más conexiones. `pagos-tick` deja el lock en su cliente y corre `sweepExpireJobs(pool)` (que abre la suya) y `pollPendingBinancePayments(pool)`.

## 5. Observabilidad

### 5.1 Línea por corrida — se emite en el **handler**, no en el worker

Motivo: el worker no conoce el desenlace HTTP (`skipped`, auth, 500) y `fulfillment` ya loguea adentro (`tick.ts:208-217`, tipo `fulfillment.tick.finish`). Regla: **una** línea `tick.*` por corrida, en el handler; los logs internos existentes **no se tocan** y no se confunden con la señal (tipo distinto).

```json
{"type":"tick.finished","tick":"email-tick","ok":true,"status":200,"durationMs":842,"correlationId":"…","counters":{"claimed":3,"sent":3,"duplicated":0,"retried":0,"dead":0,"recovered":0,"correlationId":"…"}}
{"type":"tick.failed","tick":"pagos-tick","ok":false,"status":500,"durationMs":30001,"correlationId":"…","errorCode":"INTERNAL_ERROR","counters":{}}
```

| Campo | Tipo | Regla |
|---|---|---|
| `type` | `"tick.finished"\|"tick.failed"` | uno por corrida |
| `tick` | `string` | == `id` del registro |
| `ok` / `status` | `boolean` / `number` | `ok = status === 200` |
| `durationMs` | `number` | `Date.now() - startedAt` |
| `correlationId` | `string` | el del worker si lo devuelve (`email`); si no, generado por el handler con `newCorrelationId()` — cubre el Should de fraud/pagos |
| `counters` | `Record<string,unknown>` | el `{ data }` tal cual; `{}` en `skipped`/error. Sin PII ni payload |
| `errorCode` | `string` (sólo `failed`) | `code` del `BusinessError`, nunca `detail`/stack |

### 5.2 Heartbeat — 3 consultas e índices

```sql
-- 1) backlog listo (age por cola)  → ix_jobs_ready (queue, run_at) WHERE status='pending'  [schema.sql:1770-1773]
SELECT queue, now() - min(run_at) AS age FROM jobs WHERE status='pending' AND run_at <= now() GROUP BY queue;
-- 2) colgados                      → ix_jobs_stuck (locked_at) WHERE status='processing'      [schema.sql:1777-1780]
SELECT count(*) FROM jobs WHERE status='processing' AND locked_at < now() - interval '5 minutes';
-- 3) muertos recientes             → SIN índice que la cubra (status='dead' + finished_at)
SELECT count(*) FROM jobs WHERE status='dead' AND finished_at > now() - interval '24 hours';
```

La 1 y la 2 usan índice parcial existente. La 3 **no**: `jobs` no tiene índice sobre `(status, finished_at)` (los dos índices son parciales sobre `pending`/`processing`, `db/schema.sql:1770,1777`). Se acepta hoy por volumen bajo y se declara **deuda** (crear índice = migración, prohibido este ciclo). Regla única: `age > 2 × cadence` por cola; sin corrida OK en `2 × cadence` por tick; `alertAfterMisses = 2`. Canal = D-4 (monitor externo).

**Proveedores — corazón por tabla, no por `jobs`** (estos ticks no usan la cola `jobs`):

```sql
-- 4) backlog de proveedor: edad del intent más viejo listo para reintento → ix_provider_orders_work (next_retry_at)
SELECT provider, now() - min(next_retry_at) AS age, count(*) AS pending
FROM provider_orders
WHERE status IN ('pending','unknown') AND next_retry_at IS NOT NULL AND next_retry_at <= now()
GROUP BY provider;
-- 5) sync por proveedor: último ok y fallos → ix_provider_sync_runs_time (provider, started_at DESC)
SELECT provider, max(started_at) FILTER (WHERE status='ok') AS last_ok,
       count(*) FILTER (WHERE status='failed') AS failures
FROM provider_sync_runs
WHERE started_at > now() - interval '2 hours'
GROUP BY provider;
-- 5b) órdenes en estado incierto (hoy; tras 0015 se suma status='requires_action')
SELECT provider, count(*) FROM provider_orders WHERE status='unknown' GROUP BY provider;
```

| Tick | Fuente | Umbral |
|---|---|---|
| `provider-tick` | consulta 4 (`backlog-age`) + 5b (`unknown`) | `age > 2 min` con `pending > 0` durante ≥ 2 cadencias ⇒ el tick no está drenando; `unknown > 0` ⇒ alerta de negocio (tras `0015`, `requires_action` ⇒ alerta admin) |
| `provider-sync` | consulta 5 (`last-ok-age`, `failures`) | sin `ok` en 30 min (2 × 15) o ≥ 2 fallos consecutivos ⇒ alerta. **No** se mira el HTTP: `200 {status:"failed"}` mentiría |

**Proveedor habilitado sin job:** se detecta comparando `provider_accounts.enabled = true` contra los grupos de las consultas 4/5; un proveedor habilitado que nunca aparece en `provider_sync_runs` en 30 min ⇒ falta su job (drift del panel). Es la única forma de no adivinar la lista de proveedores desde el repo.

**Índices:** la 4 usa `ix_provider_orders_work` (parcial por `status`, **sin** `provider`: agrupa por proveedor tras filtrar; volumen bajo lo tolera). La 5 usa `ix_provider_sync_runs_time (provider, started_at DESC)`. La 5b escanea `provider_orders` por `status` sin índice propio: se acepta y se declara deuda junto con R-3 (crear índice = migración, fuera de este ciclo).

`purge-tick` **no encola ni drena** ninguna cola: no tiene señal C. Su única señal es A (una línea `tick.finished` por corrida), y el monitor externo lo cubre con la misma regla de silencio. No se le inventa una consulta de `jobs`.

## 6. Plan escalonado con rollback (riesgo ALTO, nunca big-bang)

Principio: **un solo deploy de código**; el escalón es la **activación de cada job** en la plataforma (D-1). Observar antes de disparar.

| Paso | Qué se despliega / activa | Verificación | Reversión | Punto de no retorno |
|---|---|---|---|---|
| **P0** Observar | Deploy del diff completo (registro, helper, locks, `purge-tick`, docs, tests) con **cero** jobs en el scheduler; `CRON_SECRET` cargado (y `CRON_SECRET_PREVIOUS` vacío). **Prerrequisito de plataforma verificado:** la app tiene `DATABASE_URL` y `CRON_SECRET` (hoy sólo `NODE_ENV` y `NEXT_PUBLIC_APP_URL`, último deploy 2026-12-02) | `node -e "fetch(...)"` sin header → 401; con header → `200 {data}` con ceros; `grep timingSafeEqual src/app/api` = 0; suite nivel 3 verde; baseline `select queue,status,count(*)` y `min(run_at)` | Redeploy de la imagen anterior. Sin efectos sobre datos | Ninguno |
| **P1** `email-tick` ON | 1 job, 15 min (D-2, D-9). Independiente y sin dinero: es el ensayo más barato del mecanismo | 2 cadencias con `tick.finished ok`; `sent + duplicated == claimed`; ningún `dead` nuevo | Desactivar; el outbox retiene | **1er correo enviado** (no se des-envía) |
| **P2** `pagos-tick` ON | 1 job, 5 min (D-2). Expira vencidos y confirma Binance — solo si P1 lleva ≥ 2 cadencias estable | 3 cadencias seguidas con `tick.finished ok`, `poll/expire` coherentes, `dead` no crece, query 1 de `checkout` baja | Desactivar el job (config): el backlog queda `pending` | **1ª confirmación de pago Binance** o 1ª expiración real (no se des-expira) |
| **P3** `fraud-tick` ON | 1 job, 2 min (D-2) | Backlog `post_payment` drena; aparecen `fulfillment/order.release`; `assessment_failed` no crece; sin eventos de seguridad | Desactivar: releases quedan encolados | **1er release** post-`paid` (estado de pedido ya cambió) |
| **P4** `fulfillment-tick` ON | 1 job, 2 min (D-2) | Un pedido de prueba recorre `paid→release→delivery`; `stock_units` e intents coherentes; `awaiting_manual` sólo si corresponde | Desactivar: entregas hechas no se deshacen; `processing` lo recupera `recoverStuck` (>5 min) | **1ª entrega** (stock descontado, aviso enviado) |
| **P4.5** `purge-tick` ON | 1 job, 1/día (D-10 **cerrada**) — **sólo con dry-run + dump hechos** (spec §6.3). Es el único paso que **borra datos**, y el único que el agente no puede ejecutar: lo corre el DEV | Dry-run de conteo registrado; dump de `sessions`/`user_tokens`/`refunds` con timestamp; la primera corrida manual devuelve una magnitud coherente con el dry-run | Desactivar el job; lo borrado sólo vuelve del dump | **Primera fila borrada** |
| **P4.6** `provider-sync` + `provider-tick` ON (D-11) | 2 jobs **por proveedor habilitado** en `provider_accounts`: sync 15 min, tick 1 min. Sólo si la migración `0015` (breaker/ritmo/edad) está mergeada; si no, el tick drena sin tope ni breaker (R-9) y se activa igual con esa deuda declarada | 2 cadencias de sync con `provider_sync_runs.status='ok'`; `provider-tick` con `retry.claimed>0` cuando hay backlog y `0` sin él; lock por proveedor (dos proveedores en paralelo); `grep hashtext` = 2 call sites | Desactivar ambos jobs: los intents quedan `pending` en Postgres y drenan al reactivar. **No** se borra ni se re-crea nada | **Primera orden creada en el proveedor** (dinero real) |
| **P5** Cerrar | Alertas (D-4) + drill de rotación (§4.3 de spec, AC-OPS15) + registrar en `runbook-ticks.md` el mecanismo y dónde vive la config (D-1) | `--check` verde; rotación probada (viejo y nuevo → 200, luego viejo → 401); alerta dispara al desactivar un job a propósito | Volver al secreto anterior | Ninguno |

Notas: el orden **`email → pagos → fraud → fulfillment`** es el que eligió el DEV (**D-9**): el mecanismo de disparo se prueba primero con el tick más barato e inocuo, y el dinero entra recién en P2. `purge` va aparte (P4.5) porque destruye datos y exige dump; los proveedores van después (P4.6) porque mueven dinero y dependen de `0015`. D-5, D-6, D-10 y D-11 están **cerradas**, así que P0 ya incluye el contrato unificado (`401`/`503` + `{skipped:"locked"}` en `fraud` + helper extendido) y su verificación — no hay escalón posterior para esos códigos.

**Dokploy (punto 4 del DEV):** los cambios en Dokploy **no** se ejecutan en este ciclo. Se leen por MCP (`application-one`, `project-all`, `application-search`) para confirmar app host y variables; en P4.6/P5, **cada** creación/edición de scheduled job se propone por acción y requiere **OK explícito** del DEV antes de aplicarla. El agente no crea, edita ni borra jobs de Dokploy por iniciativa propia.

**Mecanismo concreto (D-1 = (a)):** cada job es `scheduleType:"application"`, `applicationId` de `web`, `timezone:"UTC"`, `shellType:"sh"`, `enabled:true`, y un `command` con esta forma (una por tick, cambiando ruta y segundos de offset):

```sh
timeout 30 node -e 'fetch("http://127.0.0.1:3000/api/internal/jobs/email-tick",{method:"POST",headers:{authorization:"Bearer "+process.env.CRON_SECRET}}).then(r=>r.text()).then(t=>console.log(t)).catch(e=>{console.error(e);process.exit(1)})'
```

Por qué así y no `curl`: la imagen es `node:20-alpine` y **no trae `curl`** (verificado sobre la imagen real); sí trae `node` (con `fetch`) y `timeout` de busybox. El secreto se lee del env del contenedor, así que **no** se pega en el panel.

## 7. Límites y no-objetivos

Cero migraciones, cero tablas/columnas (ni `tick_runs`), cero cambio de payloads de `jobs`, cero scheduler in-process (`instrumentation.ts`/`setInterval`/`node-cron`), `sweepExpireJobs` **se queda** en `pagos-tick` (`route.ts:38-41`), **no se crean** rutas nuevas: las 2 de proveedores ya existen y sólo se registran (§1.3), no se toca lógica de dominio ni el `dedup_key`. **Sí** se agrega `purge-tick` (decisión DEV): invoca las 3 funciones SQL existentes **sin editarlas** y sin `LIMIT` inventado — el acotamiento es por tiempo (§4) y por ventana de retención. Fuera: `idempotency_keys`/`webhook_events`/`jobs(done,dead)` sin purga (§10 de spec).

## 8. Compatibilidad y contrato congelado

Consumidor hoy: **ninguno** (explore: 0 invocadores fuera de tests). Se congela para el scheduler externo: `POST` + path exacto del registro, `Authorization: Bearer <CRON_SECRET>` (sin body, sin cookies ⇒ sin CSRF/CORS), `200 {data}` / `200 {skipped:…}` = OK, `401`/`403`/`503` = configuración (no reintentar), `4xx`/`5xx`/timeout = transitorio (reintentar en la cadencia siguiente), códigos de éxito inmutables. **Única excepción a “sin query params”:** los 2 ticks de proveedores aceptan `?provider=<name>` (validado contra `provider_accounts`); el resto no. **Sin bump de versión**: no hay consumidor previo y los cambios de contrato (error → 500; `skipped` nuevo en email/pagos; `?provider=`) son aditivos/nuevos casos, no rompen un shape existente. Primer cambio que rompa una llave de §1.4 sí exigirá versionar o deprecar (expand-contract).

## ADR

No hay ADR aceptado que cubra esto (`decisions/` sólo tiene `0001-playnex-pg-single-instance-dokploy.md`). Por regla de esta fase queda **propuesto** `decisions/0002-ops-tick-contract.md` (no se escribió aquí: `sdd-design` sólo escribe `specs/`); contenido:

- **Contexto:** 4 rutas isla sin invocador, 2 de proveedores sin gate común (hoy 7 con `purge-tick`), auth con helper pero sin rotación, 2 de 5 fijas sin lock, consumidor futuro fuera del repo (explore, riesgo ALTO).
- **Opciones:** A) scheduler de plataforma; B) crontab/systemd del host; C) proceso propio en loop; D) no hacer nada (pipeline se queda sin disparo).
- **Decisión:** el **registro versionado** es la interfaz estable (`TICK_REGISTRY` + script + docs + test de paridad); el mecanismo de disparo es **externo y lo elige el DEV (D-1)**; scheduler in-process **prohibido** (ya cubierto por `diffPatterns` de `.cursor/sdd.paths.json:56`); el single-flight lo garantiza el servidor con advisory lock de sesión.
- **Consecuencias:** bien — contrato y config viven en el repo, testeables sin plataforma; mal — la config del panel puede divergir (se corrige en el repo, no en el panel) y hay un componente operativo nuevo si D-1 = (c). Costo de revertir: borrar el registro y desactivar jobs; ningún dato migrado.
- **Confirmación (fitness function):** `tests/ops/tick-registry.test.mjs` + `node scripts/ops-tick-config.mjs --check` en la suite (`test:ops`); divergencia doc↔registro = rojo.

## Decisiones DEV referenciadas

| ID | Dónde la usa el diseño | Impacto si cambia |
|---|---|---|
| **D-1 (resuelta)** | mecanismo: **(a) scheduled jobs de Dokploy v0.28.8**, comando shell dentro del contenedor (§6) | fija el `command` del runbook (`node -e`, no `curl`) y el target `127.0.0.1:3000` |
| **D-2 (resuelta)** | `cadence.minutes` (`dev-approved`) de las 5 fijas (§1.3) | recalcula `maxSilenceMinutes` (2×) y el bloque del script |
| D-3 | umbrales `2 × cadencia`, sin cifras inventadas (§5.2) | sólo afina umbrales |
| D-4 | canal de alerta (§5.2, P5) | sólo runbook/heartbeat |
| **D-5 (resuelta)** | §3.3 (503 + 401 unificado) y `codes.ts` | el helper extendido gana `INTERNAL_TICK_NOT_CONFIGURED` 503 |
| **D-6 (resuelta)** | `fraud-tick` → `{skipped:"locked"}` | cambia `successShape` de fraud |
| D-7 | horarios escalonados (§8, R3) | sólo config del scheduler |
| D-8 | HTTPS vs interno (§8) | sólo config del scheduler |
| **D-9 (resuelta)** | **orden de activación**: **`email → pagos → fraud → fulfillment`** + `purge` aparte con dump + proveedores en P4.6 | sólo cambia el runbook y el plan (§6), no el código |
| **D-10 (cerrada 2026-12-11)** | cadencia de `purge-tick`: **1 vez al día**, `1440` `dev-approved` | fijo; cambiarlo sólo toca `cadence.minutes` y el bloque del script |
| **D-11 (nueva, 2026-12-11)** | registro de `provider-sync` (15 min) y `provider-tick` (1 min), lock por proveedor, `?provider=`, `rateCap` | si cambia: cadencias del registro + expansión por proveedor del scheduler; el código de los workers no cambia |

## Riesgos residuales (para `tasks`)

R-1: `timeoutSeconds == durationBudgetSeconds` en email/fraud/pagos ⇒ falso timeout al límite (§1.3); mitigado por idempotencia + lock. R-2: promoción del lock toca `entrega/infra/**` (§4); alternativa declarada. R-3: consulta 3 de heartbeat sin índice y 5b por `status` sin índice (§5.2) ⇒ deuda de migración. R-4: `ANTIFRAUD_PURGE_DAYS` sigue vivo en `fraud/route.ts:18-23` (deuda #4 de spec) — `design` **no** lo toca, pero `tasks` debe evitar “limpiar de paso”.
R-5: `purge-tick` **borra datos** en su primera corrida real: mitigado por el gate de dump/dry-run (spec §6.3); el riesgo no es del código sino de la activación, y por eso P4.5 lo ejecuta el DEV, no el agente.
R-6: la primera purga puede ser la más cara de todas (backlog histórico de meses) y acercarse al presupuesto: se resuelve con el corte por reloj de §2.5 (lo que no entra queda para la corrida siguiente) — no se sube el techo.
R-7: `provider-sync` devuelve `200 {status:"failed"}`: si el monitor mira HTTP, el catálogo queda desactualizado “en verde” (mitigado: heartbeat por `provider_sync_runs`, §5.2).
R-8: las rutas de proveedores hoy ignoran `?provider=` y usan `zonamovie`: la expansión multi-proveedor depende de AC-OPS45; sin eso, registrar dos jobs por proveedor los haría chocar contra el mismo default (mitigado: se implementa antes de activar P4.6).
R-9: `provider-tick` con lote 50, `rateCap` y breaker dependen de `0015` de `specs/vemper`; si no está mergeada al activar, se drena sin tope por minuto ni breaker (se declara deuda y el heartbeat sigue vigilando).

## 📚 Referencias cargadas

- `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc` (prueba de lectura `2c261a0a`), `constitution-fases.mdc` (`e3160314`), `sdd-workflow.mdc`, `project.mdc`.
- `.cursor/skills/backend-reference/references/jobs-scheduling.md` (§2 escalera, §5 cuatro propiedades), `.cursor/skills/nextjs-reference/references/deploy-runtime.md`, `.cursor/skills/database/runtime/topology.md`.
- Evidencia: 7 route handlers, `fraud-tick.ts:14,28-38,74-78,98-103`, `entrega/infra/tick.ts:19-24,26-42,208-217`, `entrega/infra/advisory-lock.ts:4-21`, `refund-state-email.ts:27,55-65`, `expire-order.ts:39`, `binance-poll.ts:31`, `codes.ts:1-4,51,92-94,136`, `problem.ts:44-58`, `security-event.ts:1-17`, `client-ip.ts:47-53`, `pool.ts:8-26`, `auth/cron-auth.ts:1-35`, `internal/jobs/provider-sync/route.ts:15,19-64`, `internal/jobs/provider-tick/route.ts:18-56`, `vemper/infra/tick.ts:17-74`, `vemper/application/sync-catalog.ts:25-77`, `vemper/application/retry-pending-orders.ts:39`, `db/schema.sql:497-515,878-947,1770-1780,1969-1986`, `filter-sort-products.smoke.mjs:1-25`, `scripts/run-entrega-tests.mjs:38-54`, `.cursor/sdd.paths.json:18,56`.
