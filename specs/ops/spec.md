# Spec — Ops: scheduler único de ticks

> Feature: `ops` · actualizada 2026-12-11 · base `main` `831626b` · Fuente: `specs/ops/explore.md` (evidencia `archivo:línea`, blast radius CodeGraph, inventario de ticks, flujos conectados + **addendum 2026-12-11**).
> **Decisiones DEV cerradas** (D-1…D-11, §12) y **alcance ampliado por el DEV**: las 3 purgas SQL y los tests de `runFulfillmentTick` se resuelven en **este** ciclo (§11); **D-10 aceptada** (`purge-tick` 1/día) y **las rutas de Proveedores entran al registro** (D-11, §1.5). La implementación corre en `feat/ops-apply`; el documento no crea migraciones ni configura el scheduler (esa parte es del DEV vía runbook, con OK por acción). Es la entrada de cron única de ops que `specs/vemper/spec.md:297` dejó diferida con dueño `ops/deploy` y disparador *go-live*.
> Riesgo **ALTO** (explore): el diff es chico pero **activa** el camino crítico `order.paid → antifraude → release → entrega` y el poll de pagos/reembolsos en producción, y el consumidor (scheduler) vive **fuera** del repo. Exige `sdd-propose` con rollback por paso antes de apply.
>
> **Enmienda 2026-12-12** (origen `specs/admin-proveedores`): `provider-sync` pasa de 15 a **30 min como piso**, con **due-check del intervalo efectivo por proveedor dentro de la ruta** (§1.5.2) y **cliente HTTP por proveedor** (§1.5.3); cambian el contrato de no-op (`200 { skipped: "not_due" }`), el umbral de heartbeat de ese tick y AC-OPS41/43 + AC-OPS47 nuevo. El sello anterior queda invalidado.

## Paths en scope

- `src/lib/ops/**`
- `src/lib/auth/**`
- `src/lib/errors/**`
- `src/lib/db/advisory-lock.ts`
- `src/app/api/internal/jobs/**`
- `src/app/api/cron/**`
- `src/features/checkout/lib/email/**`
- `src/features/payments/lib/**`
- `src/features/entrega/**`
- `docs/ops/**`
- `tests/ops/**`
- `tests/pagos/tick-auth.test.ts`
- `scripts/run-ops-tests.mjs`
- `scripts/ops-tick-config.mjs`
- `./.env.example`
- `.cursor/sdd.paths.json`

> `src/lib/db/advisory-lock.ts`, `src/features/{entrega,payments}/**` y `src/lib/errors/**` están por si `design` promueve el helper de lock, unifica el código de auth (D-5) o agrega el kick post-release del tick de proveedores (§1.5). Las funciones SQL de retención y el dominio de entrega **no** se editan; ver §10.

## ⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)

- `fraud-tick` y `pagos-tick`: tocados por el cambio (auth compartida, registro, lock nuevo), **sin test de ruta** hoy → se cubren con **caracterización + contrato** antes de tocarlos (AC-OPS8/9/10/11/13).
- `email-tick` y `pagos-tick`: **sin advisory lock** hoy → se cubre con **test de concurrencia sobre BD real** (AC-OPS29).
- Registro único, heartbeat y runbook **no existen** → tests y docs nuevos (AC-OPS1…7, 22…27).
- Deudas preexistentes: las dos que el DEV trajo a este ciclo (`runFulfillmentTick` sin test propio, purgas SQL sin disparador) **se resuelven acá** (§1.4, AC-OPS40). Lo que sigue en §10 ya no incluye ninguna de las dos.

## Problema

Hoy **nada dispara los ticks internos** (7 con los de proveedores). Explore probó que ningún proceso del repo los invoca, y que no existe `src/instrumentation*`, `setInterval`/`node-cron`, `.github/workflows`, `docker-compose*`, `vercel.json` ni cron de Dokploy versionado: el disparador es **cero**.

1. **El pipeline no avanza.** `confirmPayment`/`createOrder`/antifraude/entrega encolan en `jobs` (`confirm-payment.ts:145`, `create-order.ts:401`, `antifraud/data/jobs.ts:54-57`, `entrega/data/jobs.ts:118-129`) y **nadie drena**: `order.paid` no se evalúa, no se encola `order.release`, no hay entrega; los pedidos pagados quedan en `paid`.
2. **No salen los correos del outbox.** `email/pagos.refund_state` se acumula: `runRefundEmailTick` (`email-tick/route.ts:45`) nunca corre.
3. **La expiración no barre ni se pollea Binance.** `sweepExpireJobs` y `pollPendingBinancePayments` solo corren desde `POST /api/cron/pagos-tick` (`route.ts:38-42`), sin invocador.
4. **No hay registro único.** Cuatro rutas en **dos familias** (`/api/internal/jobs/{email,fraud,fulfillment}-tick` y `/api/cron/pagos-tick`) sin fuente única de cadencia, timeout, lote, lock, política de fallo ni contrato.
5. **La auth está duplicada y diverge.** Un solo `CRON_SECRET` con `timingSafeEqual` copiado **4 veces** (`email:17-22`, `fraud:11-16`, `fulfillment:16-21`, `pagos:10-14`; +2 copias en `provider-sync:19-24` y `provider-tick:18-23`) y códigos distintos: secreto del servidor ausente → 403 en `fraud`/`pagos` (`fraud:31-32`, `pagos:23-26`) pero 401 en `email`/`fulfillment`/`provider-*`; token malo → 401 con dos códigos. El helper único ya existe (`src/lib/auth/cron-auth.ts`, auditoría) pero sin doble secreto ni 503.
6. **El solapamiento es desparejo.** `fraud` (`4242001`) y `fulfillment` (`4245001`) toman advisory lock; **`email` y `pagos` no**: dos corridas dependen de `SKIP LOCKED` + `dedup_key`, y el `recoverStuck` (>5 min) puede devolver a `pending` un job en vuelo.
7. **Nadie se entera si deja de correr.** Sin heartbeat, sin tabla de runs, sin healthcheck (`Dockerfile` sin `HEALTHCHECK`, sin `/health`), sin colector: “un cron que falla en silencio es el modo de falla por defecto” (`jobs-scheduling.md` §5).
8. **El error del servidor y el de auth no están unificados.** Las 4 rutas viejas ya devuelven `internalFailure` (500) y comparten `cron-auth.ts`, pero las 2 de proveedores todavía devuelven `FORBIDDEN` en el `catch` y `401` cuando falta `CRON_SECRET`; además el helper no tiene ventana de doble secreto. El scheduler no puede distinguir “no reintentes” de “falló, reintentá”.

Lo pedido: registrar los ticks como **fuente única versionada**, fijar **el contrato que cualquier mecanismo de disparo debe cumplir** (la plataforma la decide el DEV), **rotar el secreto sin downtime**, dar **observabilidad sin migración**, y dejar **runbook de arranque/parada**.

## Scope (MoSCoW)

### Must

1. **Registro único de ticks, versionado en el repo** (§1). **Siete** entradas `active` (los 4 de drenaje + `purge-tick` + `provider-sync` + `provider-tick`) y **cero** `reserved`. Es **dato tipado en TS, no tabla**: cero migraciones. De él se derivan la config del scheduler, `docs/ops/ticks.md` y los tests de integridad.
2. **Contrato observable de las 7 rutas congelado** (§2): método, auth, códigos de éxito y significado de cada error. **No cambia** la forma de éxito (`{ data: … }` / `{ skipped: … }`). Cambios declarados: `email-tick`/`pagos-tick` responden `200 { skipped: "locked" }` al no obtener lock (el caso no existía), el error inesperado pasa a **5xx** y las 2 rutas de proveedores migran al helper de auth y al 500 (hoy responden 403).
3. **Locks de no-solapamiento en las 7 rutas** (§2.4): `email-tick` y `pagos-tick` adoptan advisory lock con clave propia; `provider-sync`/`provider-tick` ya usan lock **por proveedor** (`hashtext('<provider>:sync'|':tick')`) y el registro lo declara con `scope:"per-provider"`. Dos corridas simultáneas del mismo tick/proveedor → una procesa, la otra `200 { skipped }` con cero efectos.
4. **Auth: un solo helper y rotación sin downtime** (§4): se **extiende** `src/lib/auth/cron-auth.ts` (ya existe, gate único de la auditoría) en vez de crear otro archivo; `CRON_SECRET` + `CRON_SECRET_PREVIOUS` (opcional, solo en la ventana de rotación); procedimiento de 4 pasos con rollback.
5. **Requisitos mínimos del disparo** (§3), independientes de la plataforma: URL exacta, `POST`, `Bearer`, cadencia, timeout ≤ 30 s, no solapar, reintento en la cadencia siguiente, alerta por silencio, secreto solo en el almacén del scheduler, horarios escalonados.
6. **Observabilidad sin migración** (§5): línea `tick.finished`/`tick.failed` por corrida, contadores de respuesta como contrato, y heartbeat por **edad del job más viejo por cola** con umbral `2 × cadencia`. Tabla `tick_runs`: **diferida**.
7. **Runbook de arranque y parada** (§6) con orden de activación, verificaciones y qué **no** tocar.
8. **Señal de gate faltante**: agregar `**/app/api/internal/**` a `.cursor/sdd.paths.json:18` (hoy solo cubre `**/app/api/cron/**`). La señal que falta se agrega, no se compensa con prosa.
9. **Tests que lo demuestran** (§9, AC-OPS28…33): presupuesto numérico, concurrencia sobre BD real, contrato registro↔rutas↔doc, rotación, E2E del pipeline.
10. **Tick de purga** (`POST /api/internal/jobs/purge-tick`, AC-OPS34…39): una ruta que invoca las 3 funciones SQL de retención (`purge_expired_sessions()`, `purge_expired_user_tokens()`, `purge_refund_guest_contact()`), con lock propio, contrato propio, presupuesto de pared y **presupuesto por función**. Es la única pieza que **borra datos**: exige dry-run y dump antes de su primera corrida (§6.3).
11. **Tests de `runFulfillmentTick`** (AC-OPS40): el tramo del pipeline que este cambio empieza a ejecutar en producción deja de ser el único sin red propia.
12. **Ticks de Proveedores en el registro** (§1.5, AC-OPS41…46, D-11): `provider-sync` y `provider-tick` pasan de ranura a `active` con cadencia, lock **por proveedor**, lote/ritmo y heartbeat propios. El scheduler debe soportar el encargo del DEV: **ráfaga de hasta 100 pedidos a un proveedor**, **proveedor caído horas**, cola **en Postgres** (sin Redis/BullMQ): (a) **kick inmediato** tras el pago/release con el **tick periódico como respaldo**; (b) **lotes** de 50 con `FOR UPDATE SKIP LOCKED`; (c) **tope de ritmo por proveedor** (`max_orders_per_minute`) y presupuesto de pared que corta sin duplicar; (d) **heartbeat/alerta** si el tick de proveedores deja de correr (edad de `provider_orders` + última corrida `ok` de `provider_sync_runs`).

### Should

1. **Unificar códigos de auth** a `401 INTERNAL_TICK_UNAUTHORIZED` y `503 INTERNAL_TICK_NOT_CONFIGURED` cuando falta `CRON_SECRET` en el servidor (un misconfig no es “token inválido”). **Incorporado por D-5** (AC-OPS-S1); el helper existente gana el 503.
2. **Unificar la semántica de “no obtuve lock”**: `fraud-tick` devuelve `data.locked=false` y `fulfillment-tick` devuelve `{ skipped: "locked" }`. **Incorporado por D-6** (AC-OPS-S2).
3. **Declaraciones uniformes** `runtime`/`dynamic`/`maxDuration` en las 7 rutas (hoy `fraud` y `pagos` no las tienen). En self-hosted el corte real lo dan el presupuesto interno y el timeout del scheduler.
4. **Mutation testing del helper de auth** si se configura Stryker `ops`; si no, deuda con dueño y disparador.
5. **`tests/pagos/tick-auth.test.ts` ya importa `requireCronBearer`/`secretsEqual`** del helper único (auditoría); se mantiene así y deja de ser deuda.

### Could

- `tick_runs` (tabla durable por corrida): requiere migración. Disparador: cuando la señal de `jobs` no alcance (purgas, duración histórica).
- Registrar los 3 limpiadores de crecimiento (`idempotency_keys`, `webhook_events`, `jobs(done,dead)`) cuando existan como tick.

### Won't

- **Elegir la plataforma de disparo** (Dokploy cron / crontab-systemd / contenedor propio): **DECISIÓN DEV** (D-1); explore documentó que no hay evidencia en el repo.
- **Mover `sweepExpireJobs` fuera de `pagos-tick`** — instrucción DEV (memoria #326; deudas #323/#325). `pagos-tick` **no** es “poll de pagos”: expira y pollea.
- **Purga/limpieza del chat**: no existe (`src/features/chat/**` sin `purge|cleanup|expires_at|delete`) y fue **eliminada por enmienda** en `entrega-chat` (`STATUS.md:33,40,87,158`; `close-on-resolve.ts:1-19`). El repo decidió lo contrario: no se reabre ni se inventa.
- **Scheduler in-process** (`instrumentation.ts`, `setInterval`, `node-cron`): prohibido por el kit (`deploy-runtime.md:22-26`) y por `diffPatterns` de `sdd.paths.json`; corre una vez por instancia.
- **Crear migraciones, tablas o columnas** en este ciclo (incluidas `tick_runs`, `provider_accounts`, `0008`).
- **Cambiar** la lógica de dominio de los 4 workers, los payloads de `jobs`, la forma de éxito, ni el destino `email/pagos.refund_state`.
- **Reimplementar** `provider-sync`/`provider-tick` o su resiliencia (breaker, edad máxima, backoff): ya existen; este ciclo **solo los registra**, les da cadencia/lock/heartbeat y exige el kick + el respaldo reclamable (§1.5). El único cambio de comportamiento permitido en la cadena es el **kick post-release** y el `next_retry_at` inicial del intent (AC-OPS44).
- **Poner secretos** en el registro, docs, tests o repo. **Inventar** cadencia, volumen, canal de alerta o plataforma.

## 1. Registro único de ticks

Un **módulo de datos tipado** en `src/lib/ops/tick-registry.ts`: versionado, sin I/O, sin `process.env`, sin imports de `src/features/**`, sin `server-only` (lo consumen scripts y tests). **No es tabla**: es el artefacto que el scheduler, la doc y los tests leen.

### 1.1 Campos obligatorios por tick `active`

`id` (kebab-case, **inmutable**; es el `workerId` que el handler pasa al worker en `email-tick`, `fraud-tick`, `fulfillment-tick`, `pagos-tick`, y el proveedor en `provider-tick`/`provider-sync`) · `title` · `owner` (enum: checkout|antifraud|entrega|pagos|**ops**|**proveedores**) · `status` (`active`|`reserved`) · `route` (path exacto, **sin normalizar familia**) · `method` (`"POST"`) · `auth` (`"bearer:cron_secret"`; el esquema, **nunca el valor**) · `cadence` (`{ minutes, status: "proposed"|"dev-approved" }`) · `timeoutSeconds` (≤ 30) · `batchLimit` (debe **igualar la constante del código** cuando existe) · `batchMode` (opcional: solo `"retention-window"`, para un tick cuyo trabajo no se cuenta en filas) · `queryBudget` (**20** para los ticks que drenan filas; `"bounded-by-batch"` para los que fan-out HTTP: el conteo crece con el lote reclamado, **nunca** con el backlog total) · `durationBudgetSeconds` (**30**; **25** para fulfillment y **25** para los 2 de proveedores, que deben cortar antes del timeout de 30 s del scheduler) · `overlap` (`{ mode: "advisory-lock" }`; `mode:"none"` **prohibido**) con dos formas: `{ scope:"fixed", key:number }` (clave numérica del namespace `424_<slot>_001`) o `{ scope:"per-provider", keyExpr:"hashtext('<provider>:tick'|'<provider>:sync')" }` · `onOverlap` (`"200:skipped-locked"`, o `"200:skipped"` para `provider-sync`, que responde `in_progress`) · `providerParam` (solo proveedores: `"provider"`, regex `^[a-z][a-z0-9_]{1,31}$`) · `rateCap` (solo `provider-tick`: `{ source:"provider_accounts.max_orders_per_minute", enforcedBy:"tick", cadenceAligned:true }`) · `failurePolicy` (`{ ok:[200], retry:"next-cadence", noRetryOn:[401,403], alertAfterMisses:2 }`) · `successShape` (llaves de contadores) · `heartbeat` (`{ source, signals, maxSilenceMinutes: 2 × cadence }`; `source` ∈ `jobs`|`provider_orders`|`provider_sync_runs`).

> **`providerParam` y fan-out:** las 2 rutas de proveedores aceptan `?provider=<name>` (default `zonamovie`) y cada corrida toma **su** lock de proveedor. El scheduler crea **un job por proveedor habilitado** en `provider_accounts`; el registro declara una sola entrada por ruta y la doc/runbook derivan la lista. Un proveedor habilitado sin job se detecta por el heartbeat (§5.2), no se adivina.

Los tipos exactos, la tabla campo-por-campo, los valores por tick (`batchLimit` 10/20/5/50 + expire 20/poll 20; `durationBudgetSeconds` 30/25) y las claves de lock vigentes (5 fijas `4242001…4249001` + `hashtext` por proveedor) se fijan en `design.md` §Registro; esta spec fija **qué campos existen y qué invariantes cumplen** (AC-OPS1…3).

### 1.2 Entradas `reserved` (ranuras)

El tipo `ReservedTick` se conserva (solo `id`, `kind` (`sql`|`http`), `owner`, `purpose` y `plannedRoute` o `null`), pero **hoy no hay ninguna**: las 2 ranuras de proveedores pasaron a `active` por D-11 y las 3 purgas SQL son `active` dentro de `purge-tick` desde el 2026-12-10.

Una entrada `reserved` **no** puede tener handler ni invocador: el test de integridad verifica que no exista archivo de ruta para ella (AC-OPS5). Hoy el assert es el negativo: `reserved.length === 0` y cualquier `reserved` con ruta/invocador ⇒ rojo.


### 1.3 Derivaciones (fuente única ⇒ tres consumidores)

1. **Config del scheduler** (vive fuera del repo): `scripts/ops-tick-config.mjs` imprime `id`, `route`, `method`, `auth`, `cadence`, `timeoutSeconds`, `failurePolicy`, `onOverlap`. No hay un segundo lugar donde la config esté “de verdad”.
2. **Doc de ops** `docs/ops/ticks.md`: tabla derivada/verificada desde el registro.
3. **Tests de integridad** `tests/ops/tick-registry.test.mjs` (patrón `.mjs` que transpila TS con el `typescript` del proyecto, ver `filter-sort-products.smoke.mjs:1-25`).

### 1.4 `purge-tick` — el único tick que borra datos

Ruta `POST /api/internal/jobs/purge-tick`, `owner: "ops"`, que invoca **en una sola corrida** las tres funciones de retención ya existentes:

| Función | Qué borra / anonimiza | Ventana | Fuente |
|---|---|---|---|
| `purge_expired_sessions()` | filas de `sessions` revocadas o vencidas | 30 días | `db/migrations/0002_sessions.sql:17` |
| `purge_expired_user_tokens()` | filas de `user_tokens` consumidas/invalidadas/vencidas | 30–90 días según estado | `db/migrations/0010_cuenta.sql:31` |
| `purge_refund_guest_contact()` | `guest_whatsapp` (anonimiza, no borra la fila) | 30 días | `db/migrations/0007_entrega_chat.sql:72` |

Las tres son `SECURITY DEFINER`, **sin parámetros** y devuelven `integer` (`db/schema.sql:63`): el rol de la app no puede hacer el `DELETE` por sí mismo y **el lote no es configurable sin migración**. Por eso el registro declara `batchMode: "retention-window"`: la unidad de trabajo es la ventana de retención, no un número de filas; el presupuesto se protege con reloj de pared y `statement_timeout` por función (§2.5), **no** con un `LIMIT` inventado.

**Regla de destrucción (constitución → Datos destructivos):** la primera corrida en producción borra filas reales. Antes de activarla (§6.3) el DEV corre el dry-run de conteo y el dump de las tres tablas. Si no puede dumpear, no se activa.

### 1.5 Ticks de Proveedores (activos, D-11)

Las 2 rutas existen en `main` y dejan de ser ranura: `owner:"proveedores"`, `active`, `auth:"bearer:cron_secret"`. El scheduler las dispara **por proveedor** (`?provider=`), con lock propio por proveedor; el trabajo de resiliencia (breaker, edad máxima, backoff) es de `specs/vemper` y **no se reimplementa acá**.

| Tick | Ruta | Cadencia (D-11) | Lote | Lock | Heartbeat |
|---|---|---|---|---|---|
| `provider-sync` | `/api/internal/jobs/provider-sync` | **30 min** (piso de `provider_accounts.sync_interval_minutes`, editable por proveedor hasta 8 h — **enmienda 2026-12-12**, antes 15) | 1 corrida por proveedor; sin lote de filas | `hashtext('<provider>:sync')` | última corrida `ok` en `provider_sync_runs` |
| `provider-tick` | `/api/internal/jobs/provider-tick` | **1 min** (el tope de ritmo está definido **por minuto**) | `retry:50` (`RETRY_BATCH_LIMIT`) + `expire:100` + `purge:5000` | `hashtext('<provider>:tick')` | edad del backlog en `provider_orders` |

Evidencia (verificada en `main`): las rutas existen con `secretsEqual` local; `runProviderSync` toma `hashtext('<provider>:sync')` y escribe `provider_sync_runs` (`sync-catalog.ts:67-72`); `runProviderTick` toma `hashtext('<provider>:tick')` y reclama `RETRY_BATCH_LIMIT=50` (`tick.ts:40-44,54-62`; `retry-pending-orders.ts:39`); `provider_orders` tiene `ix_provider_orders_work` (`db/schema.sql:1969-1972`). En la rama `feat/vemper-apply` ya están el **kick post-release** (`d4b3fb7`), el breaker/ritmo/edad (`0015_proveedores_resiliencia.sql`) y la prueba de 100 pedidos (`b7a64a5`); este ciclo los **integra** al scheduler, no los rediseña.

#### 1.5.1 Cómo soporta el scheduler el encargo (100 en ráfaga, proveedor caído horas)

1. **Ejecución inmediata + respaldo.** El `fulfillment-tick` (en `feat/vemper-apply`, d4b3fb7; este ciclo **no** lo reimplementa) devuelve los proveedores con intents nuevos y dispara `runProviderTick` por cada uno **en el mismo request** (post-pago en segundos). El lock por proveedor hace idempotente un kick duplicado y un fallo del kick **no** degrada la release. El tick de 1 min es el **respaldo**. Condición de correctitud: todo intent nuevo debe ser reclamable por el respaldo. Hoy `insertProviderIntent` inserta `pending` **sin `next_retry_at`** (`src/features/entrega/data/provider-orders.ts:15-28`) y `claimDueForRetry` exige `next_retry_at IS NOT NULL AND <= now()` (`provider-orders.ts:130-152`) ⇒ un intent cuyo kick se omitió (lock tomado, error) **no lo ve** el tick periódico. Se cierra en AC-OPS44 fijando `next_retry_at = now()` al insertar (una línea, sin migración; columna ya existe).
2. **Lotes.** El tick reclama con `FOR UPDATE SKIP LOCKED` hasta **50** por corrida (`RETRY_BATCH_LIMIT`); 100 pedidos se drenan en **2 corridas** (≤ 2 min a 1/min). Cada orden se procesa fuera de TX y el reclamo es CAS, así que dos corridas no se pisan.
3. **Tope de ritmo por proveedor.** Con `0015` (`provider_accounts.max_orders_per_minute`), el tick recorta el lote efectivo **dentro de la corrida** (`effectiveBatch`); con cadencia de 1 min, el tope del lote **es** el ritmo por minuto. Si el proveedor baja el tope, la cola queda `pending` y avanza en las corridas siguientes (sin pérdida ni duplicado). El scheduler **no** conoce el tope: solo mantiene la cadencia estable. Sin `0015`, el lote queda fijo en 50 (R-9).
4. **Presupuesto de pared.** `provider-tick` declara `durationBudgetSeconds: 25` (el timeout del scheduler es 30): al agotarse, deja de reclamar y el resto sigue `pending` para la corrida siguiente. Sin esto, un lote de 50 llamadas lentas moriría por timeout del cliente **a mitad de vuelo** (trabajo ya commiteado + falso 5xx).
5. **Proveedor caído horas.** Con `0015`, el breaker por proveedor abre tras N fallos de red consecutivos, pausa la creación y hace **una** sonda barata con espera exponencial (1→15 min); las órdenes quedan `pending|unknown` con backoff 1→120 min y jitter. A las `max_order_age_minutes` (24 h default) pasan a `requires_action` + alerta admin; nunca se borran ni se crean órdenes nuevas. Con el breaker abierto, una corrida de 1 min cuesta **una** petición, no 50.
6. **Cola en Postgres.** Todo el estado ya vive en `provider_orders`/`provider_requests`/`provider_sync_runs` (`db/schema.sql:875-950`); no se agrega Redis ni BullMQ. El scheduler solo dispara HTTP cada minuto.

> **Dependencia declarada:** `provider-tick` cadencia 1 min y los puntos 3/5 dependen de la migración `0015` (breaker/ritmo/edad), dueña `specs/vemper` y presente en `feat/vemper-apply`. Si al apply de `ops` no está mergeada, el registro conserva `provider-tick` `active` con lote 50 y el tick drena sin tope por minuto ni breaker; el heartbeat sigue detectando el backlog. Se anota como dependencia, no se inventa la columna (`design.md` §Decisiones, R-9).

#### 1.5.2 Cadencia efectiva del sync: due-check por proveedor (enmienda 2026-12-12)

El scheduler dispara `provider-sync` cada **30 min** (piso), pero el intervalo **efectivo** es por
proveedor y lo decide la fila, no el cron: `provider_accounts.sync_interval_minutes` (rango `30..480`,
editable desde `/admin/proveedores/[provider]` según `specs/admin-proveedores` AC-SYNC-1).

- **Due-check en la ruta, no en el scheduler.** `provider-sync` resuelve el proveedor (`?provider=`),
  lee su `sync_interval_minutes` y lo compara con la última corrida registrada
  (`provider_sync_runs.started_at`, cualquier `status`) de ese proveedor. Si **no venció** ⇒
  `200 { skipped: "not_due" }`, sin llamadas al proveedor, sin fila nueva en `provider_sync_runs` y
  sin tocar el heartbeat. Comparar contra la última corrida *de cualquier status* (no solo `ok`) evita
  martillar un proveedor en fallo; la sonda barata y el backoff son de `specs/vemper`.
- **Sync forzado del admin**: `trigger='manual'` (columna aditiva de `specs/admin-proveedores`) salta
  el due-check y respeta su propio cooldown; el cron (`trigger='cron'`) nunca lo salta.
- **Consecuencia en el heartbeat (corrige AC-OPS43).** El umbral de silencio de `provider-sync` **no**
  es `2 × cadence`: es `2 × provider_accounts.sync_interval_minutes` **de ese proveedor** (con un
  intervalo de 8 h, `2 × cadence` = 60 min daría falsa alarma permanente). Los demás ticks conservan
  `2 × cadence`. La tabla proveedor→umbral de `docs/ops/heartbeat.md` sale de la fila, no de la
  constante.
- **Sin migración**: `sync_interval_minutes` y `provider_sync_runs.started_at` ya existen; el
  `trigger`/`requested_by` lo agrega la migración de `specs/admin-proveedores`.

#### 1.5.3 Cliente HTTP por proveedor (enmienda 2026-12-12)

`provider-sync`/`provider-tick` **no** comparten un cliente genérico: cada corrida resuelve el
adaptador del proveedor por nombre (`vemper`, `zonamovie`) y usa sus credenciales, límites y forma de
error. El encargo al scheduler es de **tiempo y ritmo**, no de transporte:

- El presupuesto de pared cubre el patrón de llamadas del proveedor: Vemper ≈ 1 `/balance` + N páginas
  de 100 `/products` por corrida (límite 100 `/products` y 30 `/balance`); ZonaMovie = 1 `/plans` +
  1 `/credits` con `429` + `Retry-After`.
- Un `429` del proveedor **no** se convierte en reintento en bucle dentro de la corrida: se respeta
  `Retry-After` y la corrida termina con `status:"failed"` en `provider_sync_runs` (el heartbeat lo
  ve). El reintento es la cadencia siguiente.
- Credenciales y endpoints por proveedor viven en el adaptador y en la config del servidor; el
  registro, docs y tests **no** llevan secretos (Won't de §Scope).

## 2. Contrato observable de las 7 rutas

Las 5 de `main` + las 2 de proveedores (§2.3) comparten el sobre `{data}|{error}` y los mismos códigos; lo que cambia es la forma de éxito, que **se congela** en los 7 casos porque el consumidor (scheduler) aún no existe.

### 2.1 Invariante de no-cambio

La forma de éxito existente se mantiene; solo se documenta y se testea. Cambios permitidos y declarados (el consumidor **todavía no existe**: cerrar el contrato ahora es gratis):

| Cambio | Por qué | Clase |
|---|---|---|
| Error inesperado → **5xx** `INTERNAL_ERROR` (`codes.ts:3,93`) en vez de 403 | Con 403 el scheduler no distingue “config rota” (no reintentar) de “falló” (reintentar): rompe la `failurePolicy` | **Must** |
| `email-tick`/`pagos-tick` → `200 { skipped: "locked" }` al no obtener lock | Reportar el no-op sin mentir con `{data}` de ceros. Additive: el caso no existía | **Must** (unificar 401/403 queda como Should S1) |

### 2.2 Tabla de contrato (la que el scheduler interpreta)

| Respuesta | Significado | Acción del scheduler |
|---|---|---|
| `200 { data: {…} }` | Corrió y devolvió contadores. **Cero ítems** es `200` con ceros, no error | OK: marcar corrida |
| `200 { skipped: "locked" }` | Otra corrida tiene el lock; **no** procesó | OK (no-op): marcar corrida |
| `401` (`INTERNAL_TICK_UNAUTHORIZED`, `codes.ts:51`) | Token ausente/incorrecto **o `CRON_SECRET` no configurado** tras unificar en `cron-auth.ts` (D-5: en las 7 rutas) | **Error de configuración**: no reintentar en bucle, alertar |
| `503` (`INTERNAL_TICK_NOT_CONFIGURED`) | `CRON_SECRET` no configurado en el servidor (D-5). Hoy las 2 rutas de proveedores devuelven `401` en ese caso: se alinean en AC-OPS45 | **Error de configuración**: alertar y no reintentar |
| `403` (`FORBIDDEN`, `codes.ts:4`) | Sólo histórico: `CRON_SECRET` no configurado en `fraud`/`pagos` antes de D-5. **Tras D-5 no existe** (pasa a `503`) | **Error de configuración**: alertar |
| `5xx` (`INTERNAL_ERROR`) | Fallo al procesar | Transitorio: reintentar en la **cadencia siguiente** |
| timeout del cliente | Excedió `timeoutSeconds`; puede seguir viva | Transitorio: reintentar en la cadencia siguiente; el lock evita solapar |

> **429** no aplica (interno con `Bearer`, sin rate limit); **sin CORS ni CSRF** (server-to-server, sin cookies).

Las **llaves de `{ data }`** por tick (hoy) y el detalle de `correlationId` faltante en `fraud`/`pagos` se fijan en `design.md` §Contrato; el AC-OPS8 las exige exactas. `correlationId` se agrega como **Should** dentro de las llaves existentes, sin romper el set.

### 2.3 Forma de éxito de los ticks de proveedores (se congela)

Verificado en `main` (no se inventa):

| Ruta | Éxito | No-op de lock | Falla de negocio del sync |
|---|---|---|---|
| `provider-tick` | `200 { data: { provider, locked:true, retry:{claimed, created, reconciled, failed, unknown, …}\|null, purged } }` | `200 { skipped: "locked" }` | — (cada orden reporta su outcome; un lote con fallos sigue siendo `200`) |
| `provider-sync` | `200 { data: { provider, status:"ok", reason:null, itemsSeen, itemsChanged, missing, propagated, skippedPlans, balance, error:null } }` | `200 { skipped: "in_progress" }` · `200 { skipped: "not_due" }` (due-check, §1.5.2) | `200 { data: { status:"failed", reason:null\|"not_configured", error, … } }` |

Consecuencias que el scheduler y el §5 deben respetar:

- **`status:"failed"` viaja en un `200`.** El scheduler marcaría la corrida “OK” aunque el sync falló; por eso la alerta de sync **no** puede basarse en el código HTTP: lee `provider_sync_runs.status` (heartbeat §5.2).
- `provider-sync` **no lee `?provider=` hoy**: ambas rutas usan el default `zonamovie` (`sync-catalog.ts:47`, `tick.ts:36`). El registro declara `providerParam` y la implementación (§4, AC-OPS45) lee, valida contra `provider_accounts` y propaga a los casos de uso; un proveedor desconocido ⇒ `422 VALIDATION_ERROR`, nunca un default silencioso.
- `provider-sync` declara hoy `maxDuration = 60` (`route.ts:15`): incompatible con `timeoutSeconds: 30`. Se alinea a 30 con presupuesto interno de 25 s, sin tocar la semántica del sync.

### 2.4 No-solapamiento (Must)

- Las **7** rutas toman **advisory lock de sesión** (`pg_try_advisory_lock`/`pg_advisory_unlock` en `finally`, patrón de `entrega/infra/advisory-lock.ts:8-14` y `fraud-tick.ts:74-78,98-103`).
- `email-tick`: lock **además** de `SKIP LOCKED`/`dedup_key`; cierra la ventana de `recoverStuck` (>5 min) despertando a un segundo worker sobre el job en vuelo.
- `pagos-tick`: un lock para la **corrida completa** (expire + poll), no uno por trabajo.
- `purge-tick`: un lock para la corrida completa (las 3 funciones), porque una segunda pasada concurrente sobre la misma ventana duplicaría trabajo y presionaría `sessions`/`user_tokens`/`refunds` sin necesidad.
- `provider-tick`/`provider-sync`: lock **por proveedor** (`hashtext('<provider>:tick')` / `hashtext('<provider>:sync')`, ya implementado). Dos proveedores corren en paralelo sin bloquearse; dos corridas del **mismo** proveedor se serializan. El lock se toma y se libera en la **misma conexión** (hoy ya es así: `connection` dedicada, `tick.ts:37-74`).
- Reusar el helper existente; si hay que compartirlo entre features, se promueve a `src/lib/db/advisory-lock.ts` (design decide). **Prohibido duplicarlo por cuarta vez.**
- Clave tomada por otra conexión ⇒ `200 { skipped: "locked" }` **sin** ejecutar trabajo.

### 2.5 Presupuesto del purgado (Must)

`purge-tick` no puede acotar filas (las funciones SQL no reciben parámetro, §1.4), así que se acota el **tiempo**:

- El pool fija `statement_timeout = 15 s` (`pool.ts:13,26`); el tick sube el techo **por transacción** (`SET LOCAL statement_timeout`) al valor que le queda de presupuesto.
- Cada función corre en **su propia transacción**, con `try/catch` individual: un fallo no arrastra a las otras dos y el resultado reporta cuál quedó sin correr.
- Antes de empezar cada función se consulta el reloj: si el presupuesto (`durationBudgetSeconds`) ya se consumió, las restantes se declaran `skipped` y se retoman en la cadencia siguiente (idempotente por ventana de retención).
- Una función que falla ⇒ `500 INTERNAL_ERROR` (§2.2): el scheduler reintenta en la cadencia siguiente; lo ya purgado no se repite con daño.

## 3. Mecanismo de disparo: requisitos mínimos (plataforma elegida: **(a)** por D-1)

| # | Requisito | Cómo se verifica |
|---|---|---|
| R1 | `POST` a la **URL exacta** del registro, sobre HTTPS (o red interna si el scheduler corre en el mismo host) | `docs/ops/scheduler.md` derivado del registro + checklist del runbook |
| R2 | `Authorization: Bearer <CRON_SECRET>`; el secreto vive **solo** en el almacén del scheduler | checklist; grep de secretos en el repo = vacío |
| R3 | Cadencia = `cadence.minutes`, por tick; **horarios escalonados** (no todo en `:00`) | doc + checklist del panel |
| R4 | Timeout por request = `timeoutSeconds` (≤ 30 s) | checklist del panel |
| R5 | **No solapar**: la garantía es del servidor (lock); si el scheduler solapa, la segunda corrida es `200 skipped` sin efectos | AC-OPS12/29 |
| R6 | **Reintento** en la cadencia siguiente, nunca inmediato ni backoff agresivo; **nunca** reintentar 401/403 | `failurePolicy` + checklist |
| R7 | **Alerta** si no hay corrida OK en `2 × cadencia`; canal decidido (D-4): **monitor externo** | §5 + runbook |
| R8 | La config se **deriva** del registro; divergencia = drift que se corrige en el repo, no en el panel | AC-OPS19 |
| R9 | Si el scheduler cae, el backlog **no se pierde**: los jobs quedan `pending` y drenan al volver | runbook §6.2 |

### 3.1 Las tres opciones evaluadas (D-1 resolvió por **(a)**; se conservan para el runbook)

| Opción | Qué vive fuera del repo | Cómo se versiona | Ventaja | Riesgo / si se cae |
|---|---|---|---|---|
| **(a) Programador de la plataforma** (Dokploy scheduled job / panel) | Un job por tick: URL, método, header, cadencia, timeout | Se documenta en el repo y se aplica **a mano** en el panel ⇒ drift posible | Cero infra nueva; lo opera quien ya opera el deploy | Config invisible en el repo y sin revisión; si el panel no ofrece scheduler (no verificable desde acá), no hay opción |
| **(b) crontab / systemd timer del host** | Unidad `systemd`/línea de crontab con `curl` y `EnvironmentFile` | El archivo puede vivir en `docs/ops/` pero se instala por SSH ⇒ drift host↔repo | Independiente del panel; `OnCalendar` + `journald`; reintento declarativo | Credencial en el host fuera del gestor de secretos de la app; opaco para el panel; puede quedar apuntando a una URL vieja tras un redeploy |
| **(c) Proceso propio** (contenedor/servicio en loop) | Un servicio más con loop, backoff y secreto por env | **Código en el repo**, testeable en CI; solo el deploy es externo | Reintento/backoff/single-flight propios y testables; no depende del panel | Un componente de runtime más en un VPS que ya comparte `pg-prod`; **nunca** in-process en Next |

> Escalera del kit: esto es **nivel 1** (reloj acotado, idempotente, baja frecuencia). El **nivel 2** (cola sobre Postgres tipo pg-boss) **no es un mecanismo de disparo**: es la escalada si aparece reintento con dead-letter/backpressure → `sdd-propose`, no esta spec.

## 4. Autenticación y rotación sin downtime

### 4.1 Contrato vigente (se conserva)

`Authorization: Bearer <CRON_SECRET>`; el esperado se lee de `process.env.CRON_SECRET` con `trim()`. Comparación **timing-safe** (longitudes distintas ⇒ `false` sin `throw`). El gate único **ya existe** en `main`: `src/lib/auth/cron-auth.ts` (`secretsEqual` + `requireCronBearer`), usado por `email-tick`, `fraud-tick`, `fulfillment-tick` y `pagos-tick`; las 2 rutas de proveedores todavía tienen su `secretsEqual` local. **No** existe `INTERNAL_JOBS_SECRET`. `.env.example:36` deja `CRON_SECRET` comentado.

### 4.2 Cambio Must: extender el gate existente (no crear otro) + doble secreto

- **Se extiende** `src/lib/auth/cron-auth.ts` (`831626b`), no se crea `src/lib/cron/secret.ts`. Agrega `verifyCronBearer({headers, action, ip, env?, sink?})` (pura, testeable) y conserva `requireCronBearer(req, instance)` como adapter de los handlers.
- Lee `CRON_SECRET` y `CRON_SECRET_PREVIOUS` (opcional), compara en tiempo constante contra **ambos**, devuelve `ok`/`reason` **sin** exponer el token. `ok` si coincide con el primario **o** el previo; previo vacío/ausente = deshabilitado.
- `CRON_SECRET` ausente ⇒ `503 INTERNAL_TICK_NOT_CONFIGURED` (código nuevo en `codes.ts`; hoy es 401). Token ausente/incorrecto ⇒ `401 INTERNAL_TICK_UNAUTHORIZED` en las **7**. `fraud`/`pagos` dejan de pasar `UNAUTHENTICATED`; las 2 de proveedores borran su helper local: **grep de `timingSafeEqual` en `src/app/api/**` = 0**.
- `CRON_SECRET_PREVIOUS` se documenta en `./.env.example` **comentado y sin valor**.
- La denegación emite evento de seguridad con el sink existente (`src/lib/log/security-event.ts:1-17`) con **IP + ruta + timestamp**, **sin** token ni header completo (constitución → Logging de seguridad siempre). `not_configured` no es evento de authn: `console.error` estructurado.

### 4.3 Procedimiento de rotación (sin downtime)

| Paso | Acción | Verificación |
|---|---|---|
| 0 | Generar secreto nuevo (≥ 32 bytes aleatorios) **fuera del repo** | no aparece en el repo |
| 1 | App: `CRON_SECRET=<nuevo>` + `CRON_SECRET_PREVIOUS=<viejo>`; redeploy | `curl` con viejo → 200; con nuevo → 200 |
| 2 | Actualizar el secreto en el scheduler, **un tick a la vez** | cada tick con corrida fresca en la ventana |
| 3 | Quitar `CRON_SECRET_PREVIOUS`; redeploy | viejo → 401; nuevo → 200 |
| Rollback | Volver al paso 1 con los valores invertidos | 200 con el secreto que tenga el scheduler |

Rotar `CRON_SECRET` **no** requiere tocar código ni el registro (el registro guarda el esquema, no el valor). Secretos nunca en `docs/`, registro, tests ni logs.

## 5. Observabilidad mínima: ¿cómo sé que dejó de correr?

### 5.1 Señales A y B — log por corrida y contadores (Must)

Una línea JSON al terminar (`type: "tick.finished"`) y una al fallar (`tick.failed`) con `type`, `tick` (= `id`), `ok`, `durationMs`, `correlationId` y los contadores de `successShape`; sin PII, sin secretos, sin body (patrón de `tick.ts:131,180,199,208-217` y `refund-state-email.ts:160-167`; `fraud` y `pagos` **no loguean** hoy y se agrega). El `{ data }` es contrato (§2.2): sirve para diagnóstico manual y verificación de humo del runbook; **no** se renombran ni se quitan llaves.

### 5.2 Señal C — heartbeat durable sin migración: edad del job más viejo por cola (Must)

Fuente: `jobs` (`db/schema.sql:497-515`: `status`, `queue`, `run_at`, `locked_at`, `finished_at`; índices `ix_jobs_ready`/`ix_jobs_stuck`). Tres consultas en `docs/ops/heartbeat.md`:

(1) **Backlog listo** — `now() - min(run_at)` por cola con `status='pending' AND run_at <= now()`; (2) **colgados** — `count(*)` con `status='processing' AND locked_at < now() - interval '5 minutes'`; (3) **muertos recientes** — `count(*)` con `status='dead' AND finished_at > now() - interval '24 hours'`.

| Tick | Cola(s) a vigilar | Umbral |
|---|---|---|
| `fraud-tick` | `post_payment`, `fraud` | `age > 2 × cadence` |
| `fulfillment-tick` | `fulfillment` | `age > 2 × cadence` |
| `email-tick` | `email` | `age > 2 × cadence` |
| `pagos-tick` | `checkout` (`order.expire`) | `age > 2 × cadence`; el poll Binance **no encola**: solo señal A |
| `purge-tick` | — (no encola ni drena colas) | sin heartbeat por cola: **solo señal A** (una línea por corrida). Un purge que deja de correr se detecta por la ausencia de `tick.finished`, no por `jobs` |

**Proveedores — el heartbeat no es `jobs`:** `provider-tick` y `provider-sync` no encolan en `jobs`; su señal C vive en las tablas del proveedor (`db/schema.sql:878-947`).

| Tick | Fuente / consulta | Umbral |
|---|---|---|
| `provider-tick` | edad del intent más viejo reclamable en `provider_orders` (`status IN ('pending','unknown') AND next_retry_at <= now()`, `ix_provider_orders_work`) + `count(*)` de `unknown` por proveedor | `age > 2 min` con backlog > 0 durante ≥ 2 cadencias ⇒ el tick no drena; `unknown > 0` ⇒ alerta de negocio (no se borra ni se crea orden nueva) |
| `provider-sync` | `provider_sync_runs`: último `status='ok'` y fallos de las últimas 2 h (`ix_provider_sync_runs_time`) | sin `ok` en **30 min** (2 × 15) o ≥ 2 fallos seguidos ⇒ alerta. **No** se mira el HTTP: un sync fallido responde `200 {status:"failed"}` |

Además, proveedor habilitado (`provider_accounts.enabled = true`) que no aparece en ninguna de esas consultas en 30 min ⇒ **falta su job** en el scheduler (drift del panel). Es la única forma de detectar el fan-out incompleto sin que el repo conozca la lista de proveedores.

**Regla única de alerta:** sin corrida OK en `2 × cadencia` → alerta (por tick); `age` de su cola `> 2 × cadencia` → alerta (por cola); `5xx`/timeout dos veces seguidas (`alertAfterMisses: 2`) → alerta. El canal es **DECISIÓN DEV** (D-4): la spec no inventa un mailer.

**Diferido explícito:** `tick_runs` (`tick`, `started_at`, `finished_at`, `status`, `counters`, `correlation_id`) **no** entra en este ciclo (requiere migración; `migrate ≠ boot`, `docs/dbmate-migrate.md:5-12`). Disparador: cuando la señal C no alcance (purgas, duración histórica).

## 6. Runbook de arranque y parada

Documento `docs/ops/runbook-ticks.md`, ejecutable por quien opera el VPS sin leer código.

### 6.1 Arranque

0. **Prerrequisito**: `CRON_SECRET` en el entorno de la app (hoy comentado en `.env.example:36`). Sin él, las **7** rutas responden `503 INTERNAL_TICK_NOT_CONFIGURED` (antes 401).
1. **Probar auth a mano** con `curl` por tick (secreto desde variable de shell, **nunca** pegado en el doc): 401 sin header; 200 con header; colas vacías ⇒ `200 {data}` con ceros. En proveedores, `?provider=<name>` de un proveedor **existente**; uno inexistente ⇒ 422.
2. **Verificar el backlog**: `select queue, status, count(*) from jobs group by 1,2`.
3. **Activar en orden de dependencia** — `email-tick` → `pagos-tick` → `fraud-tick` → `fulfillment-tick`: **email primero** porque es independiente y no toca dinero (D-9, decisión DEV); después pagos produce `order.paid` (y expira), antifraude lo convierte en `order.release` y entrega lo consume. `purge-tick` **no** entra en este orden: se activa aparte, al final y con dump (§6.3). Los **2 ticks de proveedores** van después (P4.6 del design): sync **30 min de piso con due-check por proveedor** (enmienda 2026-12-12; antes 15) y tick 1 min, **un job por proveedor habilitado**; mueven dinero, así que se activan con el resto ya estable y con OK del dev por acción en Dokploy.
4. **Verificar latencia funcional**: un pedido de prueba pasa `paid` → release en ≤ `2 × cadencia`; su correo de reembolso sale en ≤ `2 × cadencia` de `email-tick`; con proveedores activos, el intent sale del backlog en ≤ `2 × cadencia` de `provider-tick`.
5. **Registrar** qué opción de §3.1 se usó y dónde vive su config (D-1).

### 6.2 Parada (sin dejar estado raro)

1. **Desactivar en orden inverso** — `email` → `fulfillment` → `fraud` → `pagos`: se cortan primero los consumidores para que un productor no siga encolando hacia un consumidor detenido.
2. **No borrar ni tocar `jobs`**: los `pending` quedan como backlog y drenan al reanudar; `run_at` vencido no es error.
3. **Colgados**: los `processing` con `locked_at` viejo los recupera `recoverStuck` (>5 min) al reanudar (`tick.ts:133-136`, `refund-state-email.ts:108`). **Prohibido** `UPDATE` manual sobre `jobs`.
4. **Verificar**: `status='processing'` = 0 (o solo <5 min); conteo de `pending` por cola como línea base; `dead` no crece.
5. **Reanudar** en el orden de 6.1.3 y verificar que la `age` baje. Si solo se retira un tick, se retira ese job y se deja constancia (no se apaga el scheduler entero).
6. **`purge-tick`** se retira primero si hay que apagar todo: es el único que no produce nada para otros ticks.

### 6.3 Activación de `purge-tick` (la única que borra datos)

Orden obligatorio — **ningún paso se saltea**:

1. **Dry-run de conteo** (no borra): contar filas que cada función alcanzaría, con el mismo predicado de `0002_sessions.sql:17`, `0010_cuenta.sql:31` y `0007_entrega_chat.sql:72`. Si el número es grande o inesperado, se para acá.
2. **Dump** de `sessions`, `user_tokens` y `refunds` (con timestamp). **Si no se puede dumpear, no se activa** (constitución → Datos destructivos).
3. **Registrar** en el runbook: conteo esperado, tamaño del dump y quién autorizó.
4. **Activar** el job con la cadencia del registro y correr **una** vez a mano.
5. **Verificar** que el `{ data }` de esa corrida cuadre con el dry-run (misma magnitud) y que `tick.finished` quede con `ok:true`.
6. A partir de ahí corre solo. Reversión = desactivar el job; lo borrado no se recupera salvo del dump del paso 2.

## 7. Disposición de flujos conectados

Una disposición por **cada** fila de `specs/ops/explore.md` §Flujos conectados (13 filas).

| Flujo conectado | Disposición | Evidencia / AC |
|---|---|---|
| `POST /api/internal/jobs/fraud-tick` | **EN SCOPE** | Auth única, error → 5xx, registro, lock existente. Ruta sin test hoy ⇒ caracterización. AC-OPS8/10/11/14 |
| `POST /api/internal/jobs/fulfillment-tick` | **EN SCOPE** | Idem; conserva `{skipped:"locked"}` como forma canónica. AC-OPS9/10/12 |
| `POST /api/internal/jobs/email-tick` | **EN SCOPE** | Auth, lock nuevo, `{skipped:"locked"}`, contrato. AC-OPS9/12/29 |
| `POST /api/cron/pagos-tick` | **EN SCOPE** | Auth, lock nuevo, contrato, error → 5xx; `sweepExpireJobs` **no se mueve** (test lo fija). AC-OPS9/12/13 |
| `confirmPayment → jobs(post_payment/order.paid)` | **FUERA DE SCOPE / no afectado** | Productor y `dedup_key=order.paid:<orderId>` intactos (`confirm-payment.ts:145`); el registro solo lee contadores. La activación se cubre en AC-OPS30 |
| `fraud-tick → processOrderPaid → jobs(fulfillment/order.release)` | **FUERA DE SCOPE / no afectado** | `features/antifraud/application/fraud-tick.ts` no se edita; payload `{orderId}` de `order.release` sin cambios. AC-OPS30 |
| `fulfillment-tick → consumeRelease → deliveries/stock_units` | **FUERA DE SCOPE / no afectado** | `features/entrega/infra/tick.ts` no cambia de lógica; solo auth y `skipped` existente. AC-OPS30 |
| `createOrder → jobs(checkout/order.expire) → sweepExpireJobs` | **FUERA DE SCOPE / no afectado** | `expire-order.ts` no se toca; `pagos-tick` sigue llamándolo (AC-OPS13) |
| `refundNotification → jobs(email/pagos.refund_state) → email-tick` | **FUERA DE SCOPE / no afectado** | `refund-notification.ts:36` y el `dedup_key` sin cambios; el worker gana lock sin cambiar su contrato de envío |
| `purge_expired_sessions()` / `purge_expired_user_tokens()` / `purge_refund_guest_contact()` | **EN SCOPE (por decisión DEV del 2026-12-10)** | Las 3 funciones SQL **no se editan**; se las invoca desde `purge-tick` con lock, contrato y presupuesto propios (§1.4, §2.5). Borra datos ⇒ dry-run + dump antes de activar (§6.3). AC-OPS34…39 |
| `idempotency_keys` / `webhook_events` / `jobs(done,dead)` sin purga | **FUERA DE SCOPE / no afectado** | Ni en registro ni con limpieza nueva; deuda declarada por fase dueña |
| `provider-sync` / `provider-tick` (vemper) | **EN SCOPE (solo registro + contrato de disparo)** | Las rutas y su resiliencia ya existen en `main`/`feat/vemper-apply`; este ciclo las registra, les fija cadencia/lock/heartbeat y el kick post-release (AC-OPS41…46). **No** se reimplementan (§1.5, Won't) |
| `src/proxy.ts` / `src/lib/db/pool` / `docs/dbmate-migrate.md` | **FUERA DE SCOPE / no afectado** | `proxy.ts` no matchea estas rutas (`:37-44`); pool sin modificar; cero migraciones (AC-OPS7) |

## 8. Criterios de aceptación

### Registro único

- **AC-OPS1** Existe `src/lib/ops/tick-registry.ts` con las **7** entradas `active` y **todos** los campos de §1.1 poblados (sin `undefined`; `batchLimit` puede ser `[]` **solo** si `batchMode === "retention-window"`), `id` y `route` **únicos**, `method === "POST"`, `auth === "bearer:cron_secret"`, `overlap.mode === "advisory-lock"` (5 `fixed` + 2 `per-provider`), `queryBudget === 20` o `"bounded-by-batch"` (solo los 2 de proveedores), `providerParam`/`rateCap` solo donde §1.5 los declara.
- **AC-OPS2** Integridad registro↔rutas: por cada `active`, el archivo de `route` existe y exporta `POST`; donde hay worker, el `workerId` que pasa **es** el `id` del registro (`email:48`, `fraud:43`, `fulfillment:46`, `pagos:40`; proveedores no pasan `workerId`). Divergencia ⇒ rojo.
- **AC-OPS3** `batchLimit` coincide con la constante del código donde existe (`REFUND_EMAIL_TICK_LIMIT`=10, `FRAUD_TICK_LIMIT`=20, `FULFILLMENT_TICK_LIMIT`=5, `RETRY_BATCH_LIMIT`=50, importadas por el test) y con los valores documentados `archivo:línea` para `pagos` (expire ≤20, poll 20). `durationBudgetSeconds` = 30 (25 fulfillment, 25 los 2 de proveedores).
- **AC-OPS4** `docs/ops/ticks.md` coincide con el registro (**7** rutas, `id`, cadencia, timeout, lock, lote/`batchMode`) y `scripts/ops-tick-config.mjs` imprime la config desde el mismo registro; el test falla si la doc o la salida mencionan una ruta ausente o omiten una presente.
- **AC-OPS5** `TICK_REGISTRY` no tiene entradas `reserved` (`reserved.length === 0`): `provider-sync`/`provider-tick` son `active` y las 3 purgas también. Cualquier `reserved` con ruta o invocador ⇒ rojo.
- **AC-OPS6** El registro no contiene secretos ni lee entorno: `grep -E "process\.env|CRON_SECRET" src/lib/ops` → vacío; `grep -E "features/" src/lib/ops` → vacío (es dato, no dominio).
- **AC-OPS7** Assert negativo: el diff de este ciclo **no** contiene `db/migrations/**`, `CREATE TABLE`, `ALTER TABLE` ni `CREATE OR REPLACE FUNCTION` (ni `tick_runs`); no aparece purga/limpieza de chat nueva (`grep -ri "purge.*chat\|chat.*purge" src/ docs/` sin archivos nuevos).

### Contrato observable

- **AC-OPS8** Caracterización de forma: las **7** rutas devuelven `200 { data }` con **exactamente** el set de llaves del contrato (test de ruta; `fraud`, `pagos` y `purge` lo ganan antes de tocarse; los 2 de proveedores congelan `SyncResult`/`ProviderTickResult`).
- **AC-OPS9** Con el lock ya tomado, `email-tick`, `fulfillment-tick`, `pagos-tick`, `purge-tick` y `provider-tick` responden `200 { skipped: "locked" }` y **cero** efectos; `provider-sync` responde `200 { skipped: "in_progress" }`. `fraud-tick` responde `200 { skipped: "locked" }` tras D-6 y el registro lo documenta.
- **AC-OPS10** Tabla §2.2 implementada/documentada: `200` (incluye `skipped`) = OK; `401`/`403`/`503` = error de configuración; `5xx` = transitorio. Test: asserts de status en las rutas + checklist `curl` en `docs/ops/scheduler.md`.
- **AC-OPS11** Error inesperado → **500 `INTERNAL_ERROR`** (no 403) en las **7** rutas, con `code` + `correlationId`, sin stack ni detalle interno (test forzando un throw en el worker; incluye las 2 de proveedores, hoy con `FORBIDDEN`).
- **AC-OPS12** No-solapamiento: las **7** rutas toman advisory lock; las 5 claves fijas son **únicas** (`[4242001, 4245001, 4247001, 4248001, 4249001]`) y las 2 de proveedores usan `hashtext` por proveedor (ninguna coincide con las 5 para los proveedores habilitados); dos corridas **en paralelo** sobre BD real ⇒ una procesa y la otra `skipped`, con **un solo** efecto por ítem.
- **AC-OPS13** `pagos-tick` sigue invocando `sweepExpireJobs` (`route.ts:38-41`) y `pollPendingBinancePayments` (`:42`); el test de ruta lo afirma (prohibido mover el sweep).

### Auth y rotación

- **AC-OPS14** Un solo helper: `grep -rn "timingSafeEqual" src/app/api` → 0; **se extiende** `src/lib/auth/cron-auth.ts` (no se crea otro archivo) y es el único punto de comparación; longitudes distintas ⇒ `false` sin excepción; `trim()` aplicado; `verifyCronBearer` testeable sin `server-only`.
- **AC-OPS15** Doble secreto: (a) solo `CRON_SECRET` ⇒ el previo no acepta nada; (b) `CRON_SECRET` + `CRON_SECRET_PREVIOUS` ⇒ **ambos** dan 200 en las **7** rutas; (c) previo vacío/espacios ⇒ deshabilitado; (d) token de otro largo ⇒ 401 (no 500); (e) `CRON_SECRET` ausente ⇒ **503 `INTERNAL_TICK_NOT_CONFIGURED`** en las 7.
- **AC-OPS16** Rotación documentada con los 4 pasos y el rollback de §4.3; `.env.example` lista ambas variables **comentadas y sin valor**; grep de valor de secreto en `docs/`, `src/lib/ops` y `tests/ops` → vacío.
- **AC-OPS17** Denegación emite evento de seguridad (sink `src/lib/log/security-event.ts`) con IP + ruta + timestamp y **sin** token ni header completo (test con spy del sink).

### Disparo

- **AC-OPS18** `docs/ops/scheduler.md` contiene R1…R9 derivados del registro: **7** URL exactas, `POST`, `Bearer`, cadencia, timeout, política de reintento, alerta, escalonado, “config solo fuera del repo” y la **expansión por proveedor** (un job por `provider_accounts.enabled = true`, con `?provider=`).
- **AC-OPS19** Anti-drift: un test compara `docs/ops/scheduler.md` y la salida de `scripts/ops-tick-config.mjs` contra el registro; ruta, cadencia o timeout que no coincida ⇒ rojo.
- **AC-OPS20** El doc presenta las 3 opciones (§3.1) con qué vive fuera, versionado, ventaja, riesgo y qué pasa si se cae, y deja asentado que la **elección DEV fue (a)** (D-1, §12) con sus 4 ajustes.
- **AC-OPS21** La política de reintento/alerta está escrita como tabla status→acción (§2.2) y reflejada en `failurePolicy`: `ok:[200]`, `noRetryOn:[401,403]`, `retry:"next-cadence"`, `alertAfterMisses:2`.

### Observabilidad

- **AC-OPS22** Cada corrida emite **una** línea `tick.finished`/`tick.failed` con `tick`, `ok`, `durationMs`, `correlationId` y contadores; sin PII ni secretos (spy de consola en los **7** handlers). `correlationId` también en `fraud` y `pagos` (Should).
- **AC-OPS23** `docs/ops/heartbeat.md` contiene las 3 consultas de §5.2 sobre `jobs` **más** las de `provider_orders`/`provider_sync_runs`, y las tablas cola→umbral y proveedor→umbral con `2 × cadence`; la regla “sin corrida OK en `2 × cadencia` → alerta” aparece por tick, y `purge-tick` queda declarado como **solo señal A** (no drena colas).
- **AC-OPS24** Test de integridad del heartbeat: (a) las columnas usadas existen en `db/schema.sql:497-515` y `878-947`; (b) todo `heartbeat.maxSilenceMinutes` = `2 × cadence.minutes` (incluye `provider-sync` 30 = 2×15); (c) toda cola/tabla citada pertenece a un tick `active`; (d) `purge-tick.signals` es `[]` y ningún otro tick activo lo es.
- **AC-OPS25** Assert negativo de la señal diferida: no existe tabla `tick_runs` ni su migración; la doc la declara **diferida** con su disparador (§5).

### Runbook

- **AC-OPS26** `docs/ops/runbook-ticks.md` §Arranque: prerrequisito de `CRON_SECRET`, prueba de auth por tick, verificación de backlog, orden **`email → pagos → fraud → fulfillment`** (D-9), verificación de latencia con `2 × cadencia`, y §6.3 para `purge-tick` con dry-run + dump.
- **AC-OPS27** §Parada: orden inverso (con `purge-tick` primero), `processing` = 0 (o <5 min), backlog `pending` intacto y contado, prohibición de `UPDATE` manual sobre `jobs`, reanudación en el orden de arranque.

### Presupuesto (propiedad `Recurrente`) y segundo eje

- **AC-OPS28** Presupuesto por tick con **fixture de V = 500 ítems** encolados (`topology.md:49`: “≤ 30 s con 500 ítems”): **≤ 20 queries por corrida** (contador de queries), **≤ 30 s** de pared (≤ **25 s** fulfillment y ≤ **25 s** los 2 de proveedores), procesamiento acotado al `batchLimit`. `pagos-tick` mide la corrida completa (expire + poll) contra el mismo techo; si lo excede, **hallazgo** (no se relaja el techo).
- **AC-OPS29** Solapamiento real por tick, **BD real**: N = 2 corridas en paralelo ⇒ **1 efecto** (sin doble envío en `email-tick`, sin doble expire/poll en `pagos-tick`, sin doble purga en `purge-tick`, sin doble creación de orden en `provider-tick` para el **mismo proveedor**, y dos proveedores distintos **sí** corren en paralelo; para `fraud`/`fulfillment` una **carrera real**, no solo “lock pre-tomado” como hoy en `tests/antifraud/fraud-tick.test.ts:157`).
- **AC-OPS30** E2E sobre BD efímera: `order.paid` → `fraud-tick` → `order.release` → `fulfillment-tick` → `delivery`, con una corrida solapada en el medio ⇒ **una** entrega, **un** release, invariantes de estado respetados.
- **AC-OPS31** Rotación funcional ejecutada en test (AC-OPS15 b y c) con las **7** rutas y el scheduler simulado por `fetch` al handler.
- **AC-OPS32** Suite nivel 3 verde (`npm run test:ops` + `test:antifraud`, `test:entrega`, `test:pagos`, `test:checkout`). Mutation del helper de auth: si Stryker `ops` se configura, mutantes vivos = ❌; si no, deuda explícita (Should S4).
- **AC-OPS33** `.cursor/sdd.paths.json` incluye `**/app/api/internal/**` en `specRequired.paths` (inspección del diff o test del JSON), y ningún glob nuevo es demasiado ancho (≥2 segmentos literales).

### Tick de purga (alcance ampliado por el DEV)

- **AC-OPS34** Existe `POST /api/internal/jobs/purge-tick` en el registro como `active` (`owner: "ops"`, `batchMode: "retention-window"`, `batchLimit: []`) y su handler invoca **exactamente** las tres funciones `purge_expired_sessions()`, `purge_expired_user_tokens()` y `purge_refund_guest_contact()`, cada una **una** vez por corrida. Prohibido replicar el `DELETE` en TS o crear función/migración nueva.
- **AC-OPS35** Contrato: `200 { data: { sessions, userTokens, guestContact, skippedFunctions, durationMs, correlationId } }` (números o `null` por función no ejecutada), `200 { skipped: "locked" }` con el lock tomado, `500 INTERNAL_ERROR` si alguna función falla (con `correlationId`, sin detalle). El set de llaves lo fija `design.md` §1.4 y el test lo afirma exacto.
- **AC-OPS36** Presupuesto: cada función corre en su propia transacción con `SET LOCAL statement_timeout` acotado al remanente; al agotarse `durationBudgetSeconds`, las restantes quedan en `skippedFunctions` y **no** se ejecutan. Test: con la primera función bloqueada hasta el presupuesto, la segunda y la tercera no corren.
- **AC-OPS37** Fallo aislado: si la segunda función lanza, la tercera **sí** corre y la respuesta es `500`; el log `tick.failed` trae `errorCode` y el `{ data }` de lo que sí corrió en `counters`. Test con spy que hace fallar solo `purge_expired_user_tokens()`.
- **AC-OPS38** Idempotencia y no-destrucción fuera de ventana: dos corridas seguidas sobre el mismo fixture devuelven `n` y `0`; ninguna fila con antigüedad menor a la ventana (30/90 días de `0002`/`0010`/`0007`) se borra ni se anonimiza. Test sobre BD real con filas a un día del borde.
- **AC-OPS39** Gate de datos destructivos documentado: `docs/ops/runbook-ticks.md` §6.3 contiene el dry-run de conteo (con el predicado de cada migración), la exigencia de dump de `sessions`/`user_tokens`/`refunds` y la regla “sin dump no se activa”; un test de contenido (`rg`) lo verifica.

### Tests de `runFulfillmentTick` (deuda 1 cerrada en este ciclo)

- **AC-OPS40** Existe `tests/entrega/fulfillment-tick.test.ts` con, como mínimo: (a) camino feliz `order.release` → `delivered` con `stock_units` e intents coherentes; (b) `locked=false` cuando el lock ya está tomado y **cero** efectos; (c) `timedOut` cuando se agota el presupuesto de 25 s, con el resto intacto para la corrida siguiente; (d) `recoverStuck` devuelve a la cola un `processing` con `locked_at` > 5 min; (e) un `failed` y un `awaitingManual` clasificados como hoy. **Sin editar `src/features/entrega/infra/**`**: si un assert no pasa, se declara en §10 con el porqué antes de tocar código de dominio.

### Ticks de Proveedores (alcance D-11)

- **`AC-OPS41`** `provider-sync` y `provider-tick` son entradas **`active`** del registro con: `owner:"proveedores"`, `route` existente, `auth:"bearer:cron_secret"`, `cadence` **30**/1 `dev-approved` (**enmienda 2026-12-12**: sync 15 → 30, piso del intervalo por proveedor), `timeoutSeconds:30`, `durationBudgetSeconds:25`, `batchLimit` (`retry:50` = `RETRY_BATCH_LIMIT`; purge 5000), `overlap.scope:"per-provider"` con `hashtext`, `onOverlap` (`"200:skipped"` sync / `"200:skipped-locked"` tick), `queryBudget:"bounded-by-batch"` y `heartbeat` con su fuente. `reserved.length === 0`.
- **AC-OPS42** Las 2 rutas usan `requireCronBearer` (sin `secretsEqual` local, sin `timingSafeEqual` en `src/app/api`): `CRON_SECRET` ausente ⇒ `503 INTERNAL_TICK_NOT_CONFIGURED`; token malo ⇒ `401 INTERNAL_TICK_UNAUTHORIZED`; excepción desconocida ⇒ `500 INTERNAL_ERROR` (no `FORBIDDEN`); `maxDuration = 30` en ambas (sync hoy 60). Test de handler.
- **AC-OPS43** `docs/ops/heartbeat.md` incluye las consultas de proveedores (`provider_orders.next_retry_at` y `provider_sync_runs`), la tabla proveedor→umbral y la detección “proveedor habilitado sin job”. Test de contenido: toda tabla citada existe en `db/schema.sql` y todo umbral es `2 × cadence` — **salvo `provider-sync`**, que usa `2 × provider_accounts.sync_interval_minutes` del proveedor (AC-OPS47, enmienda 2026-12-12).
- **AC-OPS44** **Kick + respaldo reclamable** (el kick **no** se reimplementa: viene de `feat/vemper-apply`, d4b3fb7). Este ciclo garantiza el respaldo: todo intent insertado queda con `next_retry_at = now()` (una línea en `insertProviderIntent`, columna existente) ⇒ `claimDueForRetry` lo ve si el kick se omitió. Con la rama mergeada, test de integración: (a) el kick ejecuta el tick una vez; (b) lock ya tomado ⇒ skip idempotente; (c) kick forzado a fallar ⇒ release intacta y el intent sigue reclamable por el tick periódico. Si la rama no está mergeada al apply, la unidad deja solo `next_retry_at` + el test (c), y el kick se verifica al mergear (R-9).
- **AC-OPS45** `?provider=` implementado en ambas rutas: se lee, se valida contra `provider_accounts` (`^[a-z][a-z0-9_]{1,31}$`) y se propaga al caso de uso; ausente ⇒ default documentado (`zonamovie`); desconocido ⇒ `422 VALIDATION_ERROR` sin ejecutar trabajo. Test: default, válido, formato inválido y no habilitado.
- **AC-OPS46** **Ráfaga 100 y proveedor caído** sobre BD real (hereda la prueba de `feat/vemper-apply`): 100 intents de un proveedor ⇒ 2 corridas de 50, **sin pérdida ni duplicado**; con `max_orders_per_minute` menor que 50, el lote efectivo se recorta y el resto queda `pending`; con el breaker abierto, cada corrida hace **una** sonda y no 50 llamadas; pasada `max_order_age_minutes` el intent deja de reintentarse y pasa a `requires_action` (0015) sin borrarse. Test con cliente falso que cuenta llamadas y simula caída.
- **AC-OPS47** **Due-check por proveedor y cliente por proveedor** (enmienda 2026-12-12, §1.5.2–§1.5.3): `provider-sync` compara la última corrida de `provider_sync_runs` de **ese** proveedor contra `provider_accounts.sync_interval_minutes`; si no venció responde `200 { skipped: "not_due" }` sin llamar al proveedor ni insertar corrida (test: intervalo 480 con corrida reciente ⇒ sin llamadas; vencido ⇒ corre; `trigger='manual'` salta el due-check). El heartbeat de `provider-sync` usa `2 × sync_interval_minutes` del proveedor, no `2 × cadence` (test de contenido en `docs/ops/heartbeat.md`). Cada corrida usa el adaptador/credenciales del proveedor resuelto por `?provider=` (sin cliente genérico compartido) y un `429` con `Retry-After` cierra la corrida `failed` sin reintento interno.

### Incorporados (eran Should, aceptados por el DEV — D-5/D-6)

- **AC-OPS-S1** Auth unificada: `fraud`/`pagos` dejan de responder `UNAUTHENTICATED`; las **7** responden `401 INTERNAL_TICK_UNAUTHORIZED` por token ausente/incorrecto y `503 INTERNAL_TICK_NOT_CONFIGURED` por secreto de servidor ausente (`codes.ts` + `ERROR_HTTP_STATUS`).
- **AC-OPS-S2** `fraud-tick` responde `200 { skipped: "locked" }` como las otras **6**; se actualizan fixtures, registro y `successShape` (pierde `locked`).

### Should restantes (no bloquean)

- **AC-OPS-S3** Las **7** rutas declaran `runtime`, `dynamic` y `maxDuration` uniformes (30; `provider-sync` hoy 60 se alinea).
- **AC-OPS-S4** Mutation del helper de auth configurado, o deuda declarada con dueño y disparador (`ops`, al primer cambio del helper).
- **AC-OPS-S5** `tests/pagos/tick-auth.test.ts` deja de copiar `secretsEqual` e importa el helper único.

## 9. Testing por niveles

| Flujo | Nivel | Tests exigidos |
|---|---|---|
| Registro único + derivaciones + disparo | **2** (dato/config con reglas y contrato) | happy (7 entradas completas) + campos faltantes/duplicados ⇒ rojo + drift registro↔rutas↔doc↔salida del script; el panel no es testeable desde el repo |
| Contrato observable de las 7 rutas | **3** (auth + camino crítico) | caracterización + error + timeout + `skipped` + 401/403/503 + 500 + `?provider=` |
| Auth: helper único + doble secreto + rotación | **3** (auth) | unit de comparación + integración de los 7 handlers + ventana de rotación + evento de seguridad |
| No-solapamiento (locks) | **3** (concurrencia) | 2 corridas en paralelo sobre BD real ⇒ 1 efecto, por tick |
| Tick de purga (borra datos) | **3** (destructivo + presupuesto) | 500 aislado + skip por presupuesto + idempotencia + no-destrucción fuera de ventana + lock (AC-OPS34…39) |
| `runFulfillmentTick` | **3** (camino crítico sin red propia) | happy + locked + timedOut + recoverStuck + failed/awaitingManual (AC-OPS40) |
| Heartbeat · Runbook · E2E | **2 / — / 3** | integridad de columnas + `2 × cadence` + colas↔tick · AC de contenido (26/27/39, no se testea con HTTP) · `order.paid → release → delivery` con solapamiento |

BD de tests: Postgres local `127.0.0.1:5433` (`playnex_test`), migraciones reales, teardown garantizado (`test-infra`). **QA = PROD prohibido.** Mocks de producción prohibidos en lock/concurrencia/e2e.

### Segundo eje — camino crítico (4 señales declaradas, ninguna omitida)

| Señal | ¿Presente? | Clase de test / criterio |
|---|---|---|
| **Concurrencia** | **Sí** — 4 ticks sobre las mismas colas, `email`/`pagos` sin lock hoy; `recoverStuck` puede duplicar un envío | AC-OPS29: N=2 en paralelo sobre **BD real** ⇒ 1 efecto; AC-OPS12 unicidad. El `dedup_key` deriva del evento lógico (`order.paid:<id>`, `refund:<id>:done`), no del id de entrega: el test usa la misma clave en las dos corridas. `uq_jobs_dedup` cubre `pending\|processing` (`db/schema.sql:2078-2081`) |
| **Cruza un contrato** | **Sí** — consumidor **fuera del repo**: URL + `Bearer` + códigos + timeout | AC-OPS2/4/18/19: el **artefacto compartido es el registro**, verificado desde los dos lados. No hay dos mocks independientes |
| **Depende del tiempo** | **Sí, dos capas** — cadencia y umbral `2 × cadencia` (operativo, fuera del proceso); `recoverStuck` >5 min, `run_at`, backoff `attempts*30s` (ya cubiertos con `now` inyectado) | AC-OPS24: la regla y la tabla de umbrales se verifican por aritmética contra el registro; AC-OPS29 corre sobre BD real sin esperas de reloj |
| **Muta invariante de dinero/estado** | **Sí, por activación** — no introduce lógica nueva, pero habilita `pending→expired`, release post-`paid` y correos de reembolso | AC-OPS30 afirma efectos: un release, una entrega, un correo por transición. Los invariantes de cada dominio siguen siendo de su fase dueña |

### Requisito no funcional: cadencia (no hay número pedido ni en el repo)

`topology.md` §Observabilidad/Jobs está vacío y no hay medición de volumen. Propuesta del agente — **el DEV decide** (D-2):

| Tick | Propuesta | Requests/día | Techo queries/día (20/corrida) | Por qué |
|---|---|---|---|---|
| `pagos-tick` | **5 min** | 288 | 5.760 | El TTL de expiración es 15 min: barrer más espaciado deja vencidos sin liberar; el poll define cuánto espera el comprador para ver “pagado” |
| `fraud-tick` | **2 min** | 720 | 14.400 | Latencia de liberación post-pago percibida; el más laxo que evita que un pedido pagado espere más que el sweep de expiración |
| `fulfillment-tick` | **2 min** | 720 | 14.400 | Consume el `order.release` del tick anterior: mismo orden de magnitud para no arrastrar cola |
| `email-tick` | **15 min** | 96 | 1.920 | Correo de estado de reembolso: no depende del minuto; reduce 15× la carga frente a 1 min |
| `purge-tick` | **1440 min (1/día)** — `status:"dev-approved"` (D-10) | 1 | 20 | Retención de 30/90 días: barrer más de una vez al día no cambia nada y multiplica el riesgo de una corrida cara |
| `provider-sync` | **30 min** (D-11 · enmienda 2026-12-12) | 48 **por proveedor** | 960 | El sync es de catálogo/saldo, no de pedidos. 30 min es el **piso** de `provider_accounts.sync_interval_minutes` (30–480): el cron dispara al piso y el **due-check de la ruta** saltea el proveedor que no venció, así que un proveedor a 8 h no cuesta 48 corridas |
| `provider-tick` | **1 min** (D-11) | 1.440 **por proveedor** | 28.800 | El tope de ritmo (`max_orders_per_minute`) es por minuto: la cadencia debe ser 1 min para que el lote efectivo == ritmo. Con proveedor caído, el breaker hace 1 sonda por corrida |
| **Total (1 proveedor)** | — | **3.313/día** (~2,3 req/min) | **66.260/día** (~0,8 q/s) | Techo teórico; se multiplica por proveedores habilitados. Con cola vacía el consumo real es mucho menor y **no está medido** (D-3) |

Pregunta de negocio: **¿qué decisión se rompe si el dato llega más tarde?** Si la respuesta es “ninguna”, la cadencia puede ser más laxa. Si es “la confirmación del pago al comprador”, el ajuste correcto **no** es bajar a 30 s (8.640 req/día solo ese tick) sino evaluar push/webhook — eso va a `sdd-propose`.

## 10. Deuda explícita

| # | Deuda | Dueño | Disparador | Por qué queda |
|---|---|---|---|---|
| 1 | Crecimiento sin purga de `idempotency_keys`, `webhook_events` (`raw_body`), `jobs(done\|dead)` | fase dueña de cada tabla | primer crecimiento medido | Fuera del registro por scope (§ Won't) |
| 2 | `tick_runs` (registro durable por corrida) | `ops` | cuando la señal C no alcance | Requiere migración y este ciclo no crea ninguna |
| 3 | Mutation del helper de auth si Stryker `ops` no se configura | `ops` | primer cambio del helper | Should S4; no bloquea |
| 4 | **Hallazgo colateral, no de esta fase**: `fraud-tick` sigue leyendo `ANTIFRAUD_PURGE_DAYS` (`route.ts:18-23`) y `.env.example:39` mantiene el placeholder, aunque la enmienda de `specs/antifraude/spec.md` ordenó eliminar la variable | `antifraude` | apply de APPLY-A2 | No se toca en `ops`; se registra para que no se pierda |
| 5 | Índice sobre `jobs(status, finished_at)` para la consulta 3 del heartbeat | `ops` | cuando el volumen de `dead` haga lenta esa consulta | Crear índice = migración; prohibida este ciclo (R-3) |
| 6 | Lote configurable de las purgas (`LIMIT` por función) | `ops` | si una corrida de purga se acerca al presupuesto en producción | Requiere cambiar la firma de las 3 funciones SQL = migración; hoy se acota por tiempo (§2.5) |
| 7 | Índice por `status` en `provider_orders` para la consulta 5b del heartbeat | `ops` | cuando el volumen de `unknown` haga lenta esa consulta | Crear índice = migración; fuera de este ciclo (§5.2) |
| 8 | `provider-tick` sin tope por minuto ni breaker hasta que `0015` de `specs/vemper` esté mergeada | `vemper` (dueña) / `ops` (consumidor) | merge de `0015` | Este ciclo **no** reimplementa resiliencia (§1.5); el registro y el heartbeat funcionan igual (R-9) |

> Las deudas #1 y #2 del ciclo anterior (**`runFulfillmentTick` sin test propio** y **purgas SQL sin disparador**) **quedaron cerradas** en este ciclo por decisión DEV: AC-OPS40 y AC-OPS34…39.

## 11. Pedido incompleto / deuda a confirmar

✅ **Resuelto por el DEV el 2026-12-10 — se cierra bien, no queda como deuda**:

```
- Las 3 purgas SQL pasan a un tick propio: POST /api/internal/jobs/purge-tick
  (contrato, lock y presupuesto propios; §1.4, §2.5, AC-OPS34…39). Las
  funciones SQL NO se editan.
- runFulfillmentTick gana tests propios en este ciclo (§9, AC-OPS40), sin tocar
  src/features/entrega/infra/**.
- El borrado de datos reales queda detrás del gate de §6.3: dry-run + dump
  antes de activar; sin dump no se activa.
```

## 12. DECISIONES DEV — cerradas el 2026-12-10 (D-10/D-11 el 2026-12-11)

| ID | Decisión | Respuesta del DEV | Consecuencia en el código |
|---|---|---|---|
| **D-1** | Mecanismo de disparo | **(a) scheduled jobs de Dokploy.** Verificado contra la instancia desplegada: **v0.28.8** expone el router `schedule.*` (`schedule.list` de la app `web` → `[]`, cero disparadores hoy). El job es un **comando de shell dentro del contenedor** (`scheduleType:"application"`, `appName`, `shellType`, `command`, `timezone`, `enabled`), no un request del panel | Runbook derivado: `timeout 30 node -e "fetch(…)"` contra `http://127.0.0.1:3000`; **`curl` no existe** en `node:20-alpine` (verificado), `node`/`wget`/`timeout` sí |
| **D-2** | Cadencia por tick | **Aprobada tal cual** (§9): `pagos` 5 · `fraud` 2 · `fulfillment` 2 · `email` 15 min, más `purge` 1/día (**D-10, aceptada**) | `cadence.minutes` + `maxSilenceMinutes = 2 ×` |
| **D-3** | Volumen real por cola | **Medir después de P1**, no bloquea el apply | Umbrales quedan como regla `2 × cadencia` |
| **D-4** | Canal de alerta | **Monitor externo** + revisión de las 3 consultas | Sólo runbook/heartbeat, sin mailer nuevo |
| **D-5** | Códigos de auth | **Unificar**: `401 INTERNAL_TICK_UNAUTHORIZED` + `503 INTERNAL_TICK_NOT_CONFIGURED` | `codes.ts` gana un código; las **7** rutas mapean por `reason` en `cron-auth.ts` |
| **D-6** | Shape de “no procesé” | **Unificar** a `{ skipped: "locked" }` | `fraud-tick` pierde `data.locked`; `successShape` del registro se actualiza |
| **D-7** | Zona horaria | **UTC + offsets escalonados** (0/15/30/45 s) | Se fija `timezone:"UTC"` en cada job del panel |
| **D-8** | HTTP interno | **Sí, loopback**: el job corre dentro del contenedor ⇒ `http://127.0.0.1:3000`, sin pasar por TLS ni Traefik | El runbook no usa el dominio público |
| **D-9** | Orden de activación | **`email → pagos → fraud → fulfillment`** (email primero: independiente y sin dinero) + `purge` aparte, al final, con dump | §6.1.3 y §6.3 del runbook |
| **D-10** | Cadencia de `purge-tick` | **Aceptada: 1 vez al día** (2026-12-11) | `cadence.minutes: 1440`, `status:"dev-approved"` |
| **D-11** | Ticks de Proveedores | **Registrar `provider-sync` y `provider-tick`** (ya existen en `main`): sync **30 min como piso** —el intervalo efectivo por proveedor (`sync_interval_minutes`, 30–480) se resuelve con due-check dentro de la ruta (**enmienda 2026-12-12**; antes 15 min)—, tick 1 min, lock por proveedor, `?provider=`, `rateCap` por proveedor, heartbeat propio; **sin** Redis/BullMQ (cola en Postgres) | Registro `active` + helper de auth + `?provider=` + kick/respaldo reclamable (AC-OPS41…47) |

**Ajustes que la evidencia de D-1 impuso al diseño** (no son decisiones nuevas, son hechos verificados):

1. El comando del job **no puede usar `curl`**: se usa `node -e` (fetch global de Node 20) o `wget` de busybox.
2. El panel **no tiene timeout por corrida** ⇒ se pone en el comando con `timeout 30`, y el techo real lo sigue dando el presupuesto interno del tick.
3. El secreto **no se pega en el panel**: el comando hereda el env del contenedor, así que `CRON_SECRET` vive donde ya vive el resto de los secretos de la app. Se verifica en P0 con `node -e "Boolean(process.env.CRON_SECRET)"`.
4. **Prerrequisito de plataforma**: la app `web` desplegada hoy sólo tiene `NODE_ENV` y `NEXT_PUBLIC_APP_URL` — sin `DATABASE_URL` ni `CRON_SECRET`, con último deploy del 2026-12-02. Antes de P1 hay que redeployar el código actual y cargar el entorno, o los **7** ticks fallan aunque el cron esté perfecto. Los cambios en Dokploy se aplican en la fase final, **con OK del dev por acción**.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-12 sha256:62d526952a8e
