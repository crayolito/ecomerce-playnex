# Explore — Ops: scheduler único de ticks

> Fase `sdd-explore` (solo lectura del código; única escritura: este archivo).
> Worktree: `/root/proyectos/playnex-ops-spec`, rama `spec/ops-cron`, base `ed8c52d`.
> Fecha: 2026-12-10. Alcance: documentar el estado real de los ticks internos y del disparo periódico, con evidencia `archivo:línea`, antes de especificar un registro único de ticks + mecanismo de disparo.
>
> **Problema que se investiga:** hoy nada dispara los ticks internos, así que el pipeline no avanza (`order.paid` → antifraude → release → entrega) ni salen los correos del outbox.

---

## Memoria previa consultada

- `mem_search "cron tick scheduler jobs interno"` → **sin resultados**.
- `mem_search "internal jobs secret antifraude fulfillment email"` → **sin resultados**.
- `mem_search "tick"` → 10 memorias; relevantes (leídas completas con `mem_get_observation`):
  - **#323 (decision) Cierre Checkout+Pagos + enmienda antifraude** → registra que **`pagos-tick` invoca `sweepExpireJobs`** y lo deja como deuda de orquestación; también que no había test de confirmaciones simultáneas ni de pago tardío post-expire. Implica: el alcance de `pagos-tick` **no es solo Binance**; el registro único no debe asumir que ese tick es "poll de pagos".
  - **#325 (bugfix) `releaseStockForOrder` filtra expired|cancelled** → “`pagos-tick` sigue con `sweepExpireJobs` (**deuda orquestación**)”. Implica: mover ese sweep de ruta es un cambio de contrato operativo, no cosmético.
  - **#326 (session_summary)** → instrucción explícita del DEV: **“No mover `sweepExpireJobs` fuera de `pagos-tick`”**. Implica: la spec de `ops` **no puede** reorganizar el trabajo entre ticks sin enmienda/OK del DEV; solo puede registrarlos y dispararlos.
- Sin contradicciones memoria↔repo detectadas. No se marca ninguna para `mem_review`.

---

## Blast radius (codegraph)

> **CodeGraph indexado en el worktree por el padre** (`codegraph init` + `codegraph index`: 688 archivos, 10.115 nodos, 25.475 edges). La tabla de abajo se armó con `rg`/`Read` `(manual)` y se **validó con `codegraph callers`**; las salidas del grafo confirman que ningún símbolo tiene invocador fuera de su route handler y de los tests.

Salidas del grafo (`codegraph callers`, resumidas a invocadores):
- `runFraudTick` → `POST src/app/api/internal/jobs/fraud-tick/route.ts:41` + `tests/antifraud/fraud-tick.test.ts`.
- `runFulfillmentTick` → `POST src/app/api/internal/jobs/fulfillment-tick/route.ts:44` + import de la ruta. **Sin tests.**
- `runRefundEmailTick` → `POST src/app/api/internal/jobs/email-tick/route.ts:45` + `tests/checkout/refund-state-email-flow.test.ts`.
- `sweepExpireJobs` → `POST src/app/api/cron/pagos-tick/route.ts:38` + `tests/checkout/expire-order.test.ts`; `pollPendingBinancePayments` → mismo route `:42` + `tests/pagos/binance-poll.test.ts`.
- `purgeOperationalData` → `runFraudTick` (`fraud-tick.ts:94`) + `tests/antifraud/edge-controls.test.ts`.
- Ningún resultado del grafo apunta a `instrumentation.ts`, `setInterval`, `node-cron` ni CI: el disparador externo no existe en el repo.

Consumidores y productores por símbolo (grep/read `(manual)` validado con `codegraph callers`):

| Símbolo / ruta | Consumidores / invocadores | Archivos |
|---|---|---|
| `POST /api/internal/jobs/email-tick` | **Nadie en el repo** fuera de tests (grep de `internal/jobs|email-tick` sin `specs/`, `tests/`, `src/app/api/` → 0 hits). Solo `tests/checkout/email-tick-route.test.ts` importa el handler | `src/app/api/internal/jobs/email-tick/route.ts` |
| `POST /api/internal/jobs/fraud-tick` | **Nadie en el repo**; solo el dominio vía `tests/antifraud/fraud-tick.test.ts` (que importa `runFraudTick`, **no** el handler) | `src/app/api/internal/jobs/fraud-tick/route.ts` |
| `POST /api/internal/jobs/fulfillment-tick` | **Nadie en el repo**; solo `tests/entrega/tick-route.test.ts` importa el handler | `src/app/api/internal/jobs/fulfillment-tick/route.ts` |
| `POST /api/cron/pagos-tick` | **Nadie en el repo**; ningún test importa el handler | `src/app/api/cron/pagos-tick/route.ts` |
| `runFraudTick` | Solo el route handler y `tests/antifraud/fraud-tick.test.ts` | `src/features/antifraud/application/fraud-tick.ts` |
| `runFulfillmentTick` | Solo el route handler (grep en `tests/`: **0** hits de `runFulfillmentTick`) | `src/features/entrega/infra/tick.ts` |
| `runRefundEmailTick` | Route handler + `tests/checkout/refund-state-email.test.ts` + `refund-state-email-flow.test.ts` | `src/features/checkout/lib/email/refund-state-email.ts` |
| `sweepExpireJobs` | `POST /api/cron/pagos-tick` + `tests/checkout/expire-order.test.ts` + `expire-paid-sweep.test.ts` | `src/features/checkout/lib/expire-order.ts` |
| `pollPendingBinancePayments` | `POST /api/cron/pagos-tick` + `tests/pagos/binance-poll.test.ts` | `src/features/payments/lib/binance-poll.ts` |
| `purgeOperationalData` | `runFraudTick` (línea 94) + `tests/antifraud/edge-controls.test.ts:453` | `src/features/antifraud/data/purge.ts` |
| `purge_expired_sessions()` / `purge_expired_user_tokens()` / `purge_refund_guest_contact()` | **Solo tests** (ver §Trabajo periódico sin disparador) | `db/migrations/0002,0007,0010` |

**Conclusión del blast radius:** los cuatro endpoints de tick son **islas**: ningún proceso del repo los invoca, no hay `instrumentation.ts` (`ls src/instrumentation*` → no existe), no hay `setInterval`/`node-cron`, no hay CI (`.github/workflows` inexistente), `docker-compose` inexistente y `vercel.json` inexistente. El “disparador” es, hoy, **cero**.

---

## Inventario de ticks (estado real)

Leyenda: “lote” = tamaño máximo de trabajo por corrida; “test hoy” = test **que toca esa ruta o ese worker**, no cobertura del pipeline completo.

| Tick | Ruta | Método | Auth | `runtime` / `dynamic` / `maxDuration` | Lock / dedup | Idempotente | Lote | Qué dispara | Test hoy |
|---|---|---|---|---|---|---|---|---|---|
| **email-tick** | `/api/internal/jobs/email-tick` | POST | `Bearer CRON_SECRET`, `timingSafeEqual`; falta secreto o token malo → **401 `INTERNAL_TICK_UNAUTHORIZED`** (`route.ts:30-40`) | `nodejs` / `force-dynamic` / `30` (`route.ts:11-13`) | **Sin advisory lock**; reclama con `FOR UPDATE SKIP LOCKED` + recupera `processing` colgados >5 min (`refund-state-email.ts:73-88,108`) | Sí: `dedup_key` + `alreadySent` + estado del job (`refund-state-email.ts:143-157,215-218`) | `REFUND_EMAIL_TICK_LIMIT = 10` (`refund-state-email.ts:27`) | Consume `email / pagos.refund_state` → `jobs` + puerto SMTP. No toca `refunds` (`refund-state-email.ts:12-20`) | 3 de ruta (`tests/checkout/email-tick-route.test.ts`) + 8 del worker (`refund-state-email.test.ts`) + 1 flujo |
| **fraud-tick** | `/api/internal/jobs/fraud-tick` | POST | `Bearer CRON_SECRET`, `timingSafeEqual`; **secreto ausente → 403 `FORBIDDEN`**; token malo → **401 `UNAUTHENTICATED`** (`route.ts:30-38`) | `nodejs` / **sin `dynamic`** / **sin `maxDuration`** (`route.ts:7`) | `pg_try_advisory_lock(4242001)` + unlock en `finally` (`fraud-tick.ts:74-78,98-103`) | Sí: lock + `SKIP LOCKED` + estado del job (`fraud-tick.ts:112-139`) | `FRAUD_TICK_LIMIT = 20` (`fraud-tick.ts:14`) + presupuesto 30 s (`:16,85-91`) | Drena `post_payment/order.paid` y `fraud/fraud.delay`; escribe `fraud_decisions`, libera/re tiene pedidos, encola `fulfillment/order.release`, purga señales (`fraud-tick.ts:44-48,94`) | 6 integración del worker (`tests/antifraud/fraud-tick.test.ts:86,122,157,189,229,273`); **la ruta no tiene test** |
| **fulfillment-tick** | `/api/internal/jobs/fulfillment-tick` | POST | `Bearer CRON_SECRET`, `timingSafeEqual`; → **401 `INTERNAL_TICK_UNAUTHORIZED`** (`route.ts:29-41`) | `nodejs` / `force-dynamic` / `30` (`route.ts:10-12`) | `pg_try_advisory_lock(4245001)` propio (`advisory-lock.ts:4,8-14`) + recupera colgados >5 min (`tick.ts:25,133-136`) | Sí: lock + `SKIP LOCKED` + estado del job (`tick.ts:139-142`) | `FULFILLMENT_TICK_LIMIT = 5` (`tick.ts:22`) + presupuesto 25 s (`:24,146-155`) | Consume `fulfillment/order.release` → `deliveries`, `order_items`, `stock_units`, intents `provider_orders`, `audit_log`; alerta `awaiting_manual`; **nunca** llama APIs externas (`tick.ts:95-100,195-205`) | 3 de ruta/auth + lock (`tests/entrega/tick-route.test.ts`); **sin test directo de `runFulfillmentTick`** |
| **pagos-tick** | `/api/cron/pagos-tick` (familia **distinta**: `/api/cron/`) | POST | `Bearer CRON_SECRET`, `timingSafeEqual`; **secreto ausente → 403 `FORBIDDEN`**; token malo → **401 `UNAUTHENTICATED`** (`route.ts:22-34`) | `nodejs` / **sin `dynamic`** / **sin `maxDuration`** (`route.ts:8`) | **Sin advisory lock**; `sweepExpireJobs` usa `SKIP LOCKED` (`expire-order.ts:70`); el poll Binance **no** toma lock (`binance-poll.ts:21-49`) | Sí por operación: expiración condicional `pending_payment→expired` (`expire-order.ts:18-23`) y `confirmPayment` con dedup (`binance-poll.ts:71-76`) | expire ≤20 (`expire-order.ts:39`) ; poll 20 (clamp 1–50) (`binance-poll.ts:30`) | `sweepExpireJobs` + `pollPendingBinancePayments` (dos trabajos en un handler, `route.ts:38-42`) | **Ninguno** (ver §Tests: la ruta no tiene test) |

### Contratos de respuesta (divergentes, a fijar en spec)

- `email-tick` → `200 { data: { claimed, sent, duplicated, retried, dead, recovered, correlationId } }` (`route.ts:50`, tipo en `refund-state-email.ts:56-65`).
- `fraud-tick` → `200 { data: { locked, claimed, assessed, released, delayed, retried, failed, purged, timedOut } }` (`route.ts:46`, tipo en `fraud-tick.ts:28-38`).
- `fulfillment-tick` → `200 { skipped: "locked" }` si no obtuvo lock (`route.ts:49-51`); si no, `200 { data: {...} }` (`route.ts:52`).
- `pagos-tick` → `200 { data: { expire: {claimed,expired,skipped}, poll: {scanned,confirmed,skipped} } }` (`route.ts:43-45`).

### Inconsistencias que el registro único va a heredar (hallazgos, no propuesta)

1. **Dos familias de ruta** (`/api/internal/jobs/*` vs `/api/cron/*`) con el **mismo propósito operativo**; `specs/vemper` además planea `/api/internal/jobs/provider-sync` y `provider-tick` (`specs/vemper/design.md:35-36`).
2. **Códigos de error de auth distintos para el mismo caso** (`401 INTERNAL_TICK_UNAUTHORIZED` vs `403 FORBIDDEN` + `401 UNAUTHENTICATED`); los tres códigos existen en `src/lib/errors/codes.ts:1,4,51` con status `401/403/401` (`:92-136`).
3. **`dynamic`/`maxDuration` desparejos**: solo `email-tick` y `fulfillment-tick` los declaran; `fraud-tick` y `pagos-tick` no (el budget interno de `fraud-tick` sí corta a 30 s).
4. **Contrato de “skipped”** existe solo en `fulfillment-tick`; `fraud-tick` devuelve `locked:false` dentro de `data`; `email-tick` no tiene lock que pueda skipear.

---

## Autenticación — estado real

- **Las 4 rutas** leen `process.env.CRON_SECRET` (`email:30`, `fraud:30`, `fulfillment:29`, `pagos:22`); **no existe `INTERNAL_JOBS_SECRET`** en ningún punto del repo (grep de `CRON_SECRET|INTERNAL_JOBS_SECRET` → solo `CRON_SECRET` + specs).
- **Un solo secreto para todas** las rutas internas (mismo nombre de variable). `.env.example:36` lo deja **comentado** (`# CRON_SECRET=`), en el bloque “Auth / pagos / cron (**cuando se agreguen** — no van en este ciclo de deploy)” (`.env.example:31`).
- **Comparación timing-safe en las 4**, pero el helper está **duplicado 4 veces** (`secretsEqual` local: `email:17-22`, `fraud:11-16`, `fulfillment:16-21`, `pagos:10-14`). **No hay helper compartido** en `src/lib/**` ni `src/shared/**` (no existe `src/shared`): grep de `timingSafeEqual` solo encuentra las 4 rutas, `src/lib/tokens/opaque-token.ts:20` (tokens, otro uso) y `src/features/payments/lib/binance-hmac.ts:21` (firma HMAC).
- **No hay rate limit ni IP-allowlist** en estas rutas; `src/proxy.ts` **no** las matchea (`matcher` solo `/pedido`, `/checkout/pago`, `/api/orders`, `/verificar-correo`, `/recuperar-contrasena`; `src/proxy.ts:37-44`).
- **Convención divergente en specs**: `specs/entrega-chat/design.md:572` fija `401 INTERNAL_TICK_UNAUTHORIZED`; `specs/vemper/tasks.md:191` fija “**404/503** si falta el secreto”. El código cumple entrega-chat y **no** vemper (que aún no existe).

---

## Locks, solapamiento, idempotencia y lotes (por tick)

| Pregunta | email-tick | fraud-tick | fulfillment-tick | pagos-tick |
|---|---|---|---|---|
| ¿Toma advisory lock? | **No** | Sí, `4242001` | Sí, `4245001` | **No** |
| Dos corridas simultáneas | Cada job lo reclama **uno solo** (`SKIP LOCKED`); riesgo: el `recoverStuck` (>5 min) puede devolver a `pending` un job que un worker lento aún está enviando → doble envío mitigado por `dedup_key`/`alreadySent` | La segunda corrida **sale sin procesar** (`locked=false`) | La segunda sale `{skipped:"locked"}` | Ambas corren: el sweep es seguro por `SKIP LOCKED` + update condicional; el poll puede consultar Binance dos veces y `confirmPayment` es idempotente por dedup, pero **no hay test de carrera** |
| Procesa por lotes | Sí, 10 | Sí, 20 + 30 s | Sí, 5 + 25 s | Sí, 20 / 20 |
| Reintento/backoff | `pending` con backoff, `dead` al agotar (`refund-state-email.ts:242-253`) | backoff `attempts*30s` ≤10 min (`fraud-tick.ts:256-271`) | `requeueJob` (`tick.ts:186-191`) | expiración = estado final; poll reintenta en la próxima corrida |
| Recupera colgados | Sí, >5 min | **No** (solo `attempts`/`dead`) | Sí, >5 min | **No** |

`uq_jobs_dedup` cubre **solo** `pending|processing` (`db/schema.sql:2078-2081`) — no sirve como idempotencia post-`done` (ya documentado en `specs/antifraude/spec.md` AC-G4 y usado así por `alreadySent`).

---

## Trabajo periódico que HOY NO TIENE DISPARADOR

### a) Funciones SQL de purga (existen, con `GRANT EXECUTE`, sin invocador en la app)

| Función | Dónde | Qué hace | Invocador hoy |
|---|---|---|---|
| `purge_expired_sessions()` | `db/migrations/0002_sessions.sql:17`; `db/schema.sql:63` | borra sesiones expiradas o >30 días | **Solo tests** (`tests/acceso/session.integration.test.ts:40`); 0 llamadas en `src/` |
| `purge_expired_user_tokens()` | `db/migrations/0010_cuenta.sql:31`; `db/schema.sql:85` | borra tokens consumidos/expirados >30 días | **Solo tests** (`tests/cuenta/migration-0010.test.ts:25`); 0 en `src/` |
| `purge_refund_guest_contact()` | `db/migrations/0007_entrega_chat.sql:72`; `db/schema.sql:106` | `refunds.guest_whatsapp = NULL` 30 días post-estado terminal | **Solo tests** (`tests/entrega/integration.test.ts:527,595`); 0 en `src/` |

`specs/entrega-chat/design.md:313` lo dice explícito: *“`purge_refund_guest_contact()` corre por **cron de ops** (invocable; el cron es de ops, igual que la purga de tokens de Cuenta)”*. **Son los tres candidatos naturales del registro único.**

### b) Acumulación sin purga (crecimiento, no corrección)

| Tabla | Evidencia | Situación |
|---|---|---|
| `idempotency_keys` | `db/schema.sql:483-495`; índice `ix_idempotency_keys_expires_at:1763-1766`; **ningún `DELETE`** en `src/` | crece para siempre; solo se lee/inserta/actualiza (`src/features/checkout/lib/idempotency.ts:32,52`) |
| `webhook_events` | `db/schema.sql:1209-1221` (`raw_body` completo) | solo `INSERT`/`UPDATE` (`binance-webhook.ts:51,103`); retención de cuerpo crudo **no definida** |
| `jobs` (`done`/`dead`) | `db/schema.sql:497-515`; sin `DELETE FROM jobs` en `src/` | histórico de jobs crece; `ix_jobs_ready`/`ix_jobs_stuck` son parciales y no lo frenan |
| `provider_requests` | comentario de esquema “90 días”; `specs/vemper/tasks.md:3.9` `purge_provider_requests(5000)` 1×día | **previsto, no implementado** (no existe `src/features/vemper`) |

### c) Lo que el pedido suponía y el repo desmiente: **purga/limpieza del chat**

- `src/features/chat/**` **no tiene** `purge`, `cleanup`, `expires_at`, `delete` ni sweep (grep: 0 hits).
- `db/schema.sql:325-350` (`conversations`) y `:534-550` (`messages`) **no tienen** columna de expiración; `messages` quedó **sin uso**.
- `specs/entrega-chat/STATUS.md:33,40,87,158` y `design.md:320,579,648`: **la purga de chat fue eliminada por enmienda (1h)**, “no hay mensajes ni credenciales”; el cierre es determinístico (`close-on-resolve.ts:1-19`), **no** periódico (“nunca un TTL”, `close-on-resolve.ts:8-9`).
- **Conclusión:** no hay trabajo de chat pendiente de disparo. Lo que sí falta disparar es la **familia SQL de purgas (a)**. Si el pedido quería “limpieza del chat”, el repo ya decidió lo contrario y **reabrirlo exige enmienda del DEV**.

### d) Lo que YA tiene disparador (para no duplicar)

| Trabajo | Dónde se ejecuta hoy |
|---|---|
| Purga de señales antifraude (`registration_ip_observations`, `user_device_fingerprints`, `checkout_device_context`) | dentro de `runFraudTick` (`fraud-tick.ts:94-96` → `purge.ts:31-92`), **solo si** `fraud_settings.purge_window_days` no es NULL (AC-P3/AC-TCK1) |
| Expiración de pedidos `pending_payment` | `sweepExpireJobs` en `pagos-tick` (`route.ts:38-41`) |
| Poll backup Binance | `pollPendingBinancePayments` en `pagos-tick` (`route.ts:42`) |
| Cierre de conversaciones por resolución | evento, no TTL (`close-on-resolve.ts`) |
| Drenaje de `order.paid`/`fraud.delay` y `order.release` | `fraud-tick` / `fulfillment-tick` |

---

## Ranura Proveedores (specs/vemper) — previsto, **no existe**

- **Diferido declarado y con dueño:** `specs/vemper/spec.md:297` → *“Entrada de cron **única** de ops (pagos, antifraude, entrega, `<provider>-sync`, `<provider>-tick`, checkout) — No se ejecuta nada en el servidor en esta fase — Dueño: **ops/deploy** — Disparador: **Go-live**”*. **Esta feature `ops` es esa entrada.**
- **Rutas previstas:** `app/api/internal/jobs/provider-sync/route.ts` y `.../provider-tick/route.ts`, `Authorization: Bearer CRON_SECRET` (`specs/vemper/design.md:35-36,382,642`).
- **Cadencia prevista:** `provider_accounts.sync_interval_minutes` **default 15** y `stale_after_intervals` **default 3** (`specs/vemper/spec.md:95-96`); single-flight por proveedor con `advisory lock` `hashtext('<provider>:sync')` (`spec.md:48,151`; `tasks.md` Z4.1: “lock por proveedor, lote ≤50 `FOR UPDATE SKIP LOCKED`”).
- **Tablas que lo soportan:**
  - **`provider_accounts` — NO EXISTE** en `db/schema.sql` (grep: 0). Es la tabla de la migración `0008` **reservada, no escrita** (`specs/vemper/STATUS.md:54`).
  - Sí existen: `provider_orders` (`db/schema.sql:824-848`), `provider_requests` (`:850-863`), `provider_sync_runs` (`:882-895`, incluye `balance numeric(14,2)`), `provider_variants` (`:900-928`).
  - Nota: `provider_sync_runs.balance` es `numeric(14,2)`, mientras la spec habla de `provider_accounts.balance_amount numeric(14,4)` en créditos/USD — a validar cuando se escriba `0008`.
- **Conclusión:** hoy `provider-sync`/`provider-tick` **no tienen código, ni tabla, ni ruta**. El registro único debe dejarles **una ranura registrable** (id estable + cadencia + estado), sin crearlas.

---

## Entorno de despliegue y mecanismos de programación disponibles

### Runtime: **self-hosted (Docker/Dokploy en VPS)**, no Vercel

| Evidencia | Archivo:línea |
|---|---|
| Dockerfile multi-stage, `node:20-alpine`, copia `.next/standalone`, `CMD ["node","server.js"]` | `Dockerfile:1-45` (`CMD` en `:45`) |
| `output: "standalone"` + `cacheComponents` | `next.config.ts:5-7` |
| Next `16.4.6` | `package.json:61` |
| `migrate ≠ boot`: el contenedor **no** corre migraciones | `docs/dbmate-migrate.md:5-12`; `Dockerfile` sin migrate |
| VPS Hostinger `187.127.17.128` con Dokploy + PlayNex + `pg-prod` | `.cursor/skills/database/runtime/topology.md` (§Hosts) |
| `vercel.json` / `nixpacks.toml` / `docker-compose*.yml` / `.github/workflows` | **no existen** (lo comprobé) |
| `README.md` “Deploy on Vercel” | boilerplate de create-next-app (`README.md:32-36`), **no** decisión del proyecto |

### Mecanismos de programación que ofrece la plataforma — **NO HAY EVIDENCIA: DECISIÓN DEV**

- **En el repo no hay ningún mecanismo de cron:** ni `instrumentation.ts` (no existe `src/instrumentation*`), ni `setInterval`/`node-cron` (grep 0 en `src/`), ni config de cron de Dokploy, ni crontab/systemd, ni workflows de CI.
- El único “cron” documentado es el **dump diario de backups**, y es **tarea del DEV en el panel** (`docs/backups-go-live.md:37`: *“Job / cron de dump **diario** configurado en ese destino”*; `:36` destino “Dokploy y/o S3-compatible”).
- La referencia del kit lo deja abierto a propósito: *“disparado por el **scheduler de la plataforma (Dokploy/cron del host)** o Vercel Cron”* (`.cursor/skills/nextjs-reference/references/deploy-runtime.md:27`), y **prohíbe** scheduler in-process en Next (`:22-26`; también `specs/_done/dokploy-first-deploy/explore.md:35,60`).
- `specs/base/explore.md:209`: *“Next sin scheduler in-process; … cron plataforma o cola PG”*; y `topology.md` (§Observabilidad / Jobs / Tablas grandes): **“Vacío — ver plantilla previa; el DEV completa al medir”**, con presupuesto por defecto **≤20 queries/corrida; ≤30 s; un proceso a la vez**.
- **Por lo tanto:** si el disparo será (a) cron de Dokploy, (b) crontab del host, (c) systemd timer, (d) un contenedor/servicio aparte que haga `fetch`, o (e) cola sobre Postgres (nivel 2), **es una DECISIÓN DEV que la spec debe pedir explícitamente**. No hay evidencia para elegir una y no se inventa. Consecuencia de contrato: (a)-(d) implican un consumidor **fuera del repo** (URL + `CRON_SECRET` + cadencia + timeout/retry viven en el panel/host).

---

## Observabilidad existente

| Pieza | Estado | Evidencia |
|---|---|---|
| Logger estructurado | **Sí, ad-hoc por módulo**: `console.info/error(JSON.stringify({ type, correlationId, ... }))`. No hay librería de logger | `tick.ts:131,180,199,208-217`; `refund-state-email.ts:160-167`; `fraud-tick.ts` **no loguea** inicio/fin (solo devuelve contadores) |
| `correlationId` | Sí, en entrega y email (`newCorrelationId()`); **no** en fraud ni pagos | `tick.ts:109`; `refund-state-email.ts:184` |
| Eventos de seguridad | Sí, sink de consola | `src/lib/log/security-event.ts:1-17` |
| Healthcheck | **No hay**: sin `HEALTHCHECK` en `Dockerfile`, sin endpoint `/health`/`healthz` (grep 0) | `Dockerfile:1-45` |
| Heartbeat / monitor externo | **No hay**. El kit lo exige como propiedad del job (`backend-reference/references/jobs-scheduling.md` §5: *“y un **heartbeat** … Un cron que falla en silencio es el modo de falla por defecto”*); entrega lo resolvió como “el log estructurado **es** el heartbeat si no hay monitor” (`specs/entrega-chat/design.md:584`) | `design.md:584` |
| Registro de que un tick corrió (tabla) | **No existe** tabla de runs/heartbeat de ticks. Sí existe `provider_sync_runs` (solo para sync de proveedores) | `db/schema.sql:882-895` |
| Métricas | No hay exporter/OTEL; `topology.md` §Observabilidad vacío | `topology.md` |

**Qué habría que registrar para “el tick corrió”:** hoy solo se puede inferir de logs (que nadie colecta) o del estado de `jobs`. No hay fuente durable por tick.

---

## Patrón de spec del repo (para que `sdd-spec` mantenga el estilo)

- **`specs/base/spec.md`**: banner de política de tests; `## ⚠️ FLUJOS SIN COBERTURA`; `## Paths en scope`; `## Problema`; `## Scope (MoSCoW)` con `### Must/Should/Could/Won't`; `## 🛑 Deuda / bloqueos explícitos`; `## Disposición de flujos conectados`; `## Criterios de aceptación` agrupados por tema con AC-*; `## Testing — resumen para verify`; `## Fuera de esta spec`. AC con bullets `- **AC-A1.** …`.
- **`specs/antifraude/spec.md`**: `## Paths en scope`, `## Problema`, `## Scope (MoSCoW)`, `## Criterios de aceptación (verificables)` con **lista numerada** `N. **AC-TCK1** …`, `## Escala de testing`, `## Diferidos (máx. 3)`, `## Decisiones cerradas por el DEV`, `## Pedido incompleto / deuda`.
- **`specs/vemper/spec.md`**: numeración de secciones (`## 0. Qué cambió`, `## 1. Problema`, `## 2. Scope`, `## 3. Modelo`, `## 4. Criterios` con bullets `- **AC-V32** …`, `## 5. Contrato de errores`, `## 6. Diferidos y spec futura`, `## 7. Bloqueos`, `## 8. Testing`, `## 9. Deuda explícita`, `## 10. DECISIONES DEV pendientes`, `## 11. Aprobación`).
- **`STATUS.md`**: `# STATUS — <feature> (<fecha>)`; `## Estado del ciclo`; `## Decisiones registradas (no reabrir sin enmienda)`; tablas de cruce; `## Preguntas abiertas`; `## Diferidos`; `## Deuda y notas`; `## Reglas / skills`; **`## Prueba de lectura`** (`specs/vemper/STATUS.md:176`).
- **Testing por escala**: spec declara AC-T (suite) y AC de mutation cuando es camino crítico (`antifraude` AC-T1/T2).
- **Gate:** `.cursor/sdd.paths.json` exige spec para `**/app/api/cron/**` **pero no** para `**/app/api/internal/**` (`:18`); sí tiene `diffPatterns` para `setInterval(` y `export const runtime =` (justificación ya escrita: scheduler in-process corre por instancia). **Hallazgo para spec:** si `ops` toca `api/internal/**`, agregar ese glob al JSON (la señal faltante se agrega, no se compensa con prosa).

---

## Propiedades del cambio

| Propiedad | Pregunta | Respuesta | Implicancia |
|---|---|---|---|
| **Reversible** | ¿Se vuelve atrás con un revert? | **Parcial.** Revertir la config del scheduler (panel/host) es inmediato y no toca datos; si la spec agrega **tabla/columnas** de registro de ticks, la migración es aditiva y reversible con `down`, pero **deja filas** y el estado operativo ya cambió (jobs drenados, pedidos liberados, correos enviados). Nunca se “des-envía” un correo. | Riesgo mínimo **MEDIO**. Rollback por paso: apagar disparo ≠ revertir efectos ya producidos. |
| **Quién consume** | ¿Alguien externo al repo depende de la respuesta/evento? | **Sí, tras el cambio.** La config del disparo vive **fuera del repo** (Dokploy/host/CI). Ese consumidor depende de: URL exacta, `Bearer CRON_SECRET`, códigos 200/401, y de que la corrida no exceda el timeout del scheduler. Hoy **nadie** consume. | Señal **“Cruza un contrato”** aplica a las 4 rutas + la futura de proveedores. La spec debe fijar el contrato y un test de paridad ruta↔scheduler documentado. Si se unifica auth/forma de respuesta → **ALTO**. |
| **Cuándo corre** | ¿Se ejecuta sin que un humano lo pida? | **Sí, recurrente.** Los ticks son **reacción a eventos disfrazada de reloj** (drenan `jobs` que encolan `confirm-payment.ts:145`, `create-order.ts:401`, `antifraud/data/jobs.ts:54-57`, `entrega/data/jobs.ts:118-129`, `refund-notification.ts:36`), pero el disparo es de reloj/poll. ¿In-process o proceso aparte? **no decidido**; el kit prohíbe in-process en Next y exige proceso aparte/scheduler de plataforma. Límite de CPU: VPS compartido con `pg-prod` (1.5 GB) → `topology.md` sin límites declarados. | Riesgo mínimo **MEDIO**; cargar `database/SKILL.md` y `backend-reference/references/jobs-scheduling.md`; la spec exige **presupuesto** (n queries, T segundos, solapamiento) y **heartbeat**. Cadencia: **no existe número en el repo** → decisión DEV. |
| **Qué volumen** | ¿Cuántas filas/ítems hoy y en 12 meses? | **No medible**: `topology.md` “Jobs/Tablas grandes” **vacío**; no hay acceso a prod desde el agente. Lo único acotado por diseño: fraud ≤20 jobs/30 s, fulfillment ≤5/25 s, email ≤10, expire ≤20, poll ≤50. Crecimiento sin purga en `jobs`(`done|dead`), `idempotency_keys`, `webhook_events` (`raw_body`). | El test de `ops` debe llevar fixture de volumen + el registro debe exponer contadores para medir. Los presupuestos por defecto de `topology.md` (≤20 q / ≤30 s / un proceso) son el techo actual. |
| **Dinero / auth / datos sensibles** | ¿Toca saldo, precio, permisos, sesión, datos personales? | **Sí, de forma indirecta pero directa en efecto:** activa la liberación de pedidos pagados (antifraude/entrega), el poll de pagos Binance (`confirmPayment` → `wallet_ledger`/`jobs`) y los correos de reembolso (con email de comprador). No cambia reglas de negocio ni fórmulas; **sí** decide **cuándo** ocurren. La auth de las rutas es parte del cambio. | Riesgo **ALTO** por sensibilidad, aunque el diff sea chico (la constitución lo dice explícito). |
| **Infra** | ¿Toca migraciones/esquema/arranque/deploy/observabilidad? | **Probable sí**: (a) el disparo es config de deploy/panel; (b) si hay registro durable de ticks, migración nueva; (c) heartbeat/observabilidad. `migrate ≠ boot` está fijado (`docs/dbmate-migrate.md:5-12`) y no se puede tocar. | Riesgo mínimo **MEDIO**; cargar `database/SKILL.md` y leer `topology.md`. Verificar: ¿el historial de migraciones de prod refleja el esquema real? **No verificable desde acá** (el agente no se conecta al VPS) → si la spec incluye migración, es **bloqueante preguntar**, no asumir. |

---

## Riesgo: **ALTO**

**Justificación (una línea por eje):**

- **Sensibilidad:** el cambio no modifica la lógica de dinero, pero **activa** el camino crítico `order.paid → antifraude → release → entrega` y el poll de pagos/reembolsos en producción. Un disparo mal configurado (URL, secreto, cadencia, timeout) deja pedidos pagados sin liberar y reembolsos sin notificar; un disparo duplicado depende de locks que hoy son **desparejos** (2 de 4 ticks sin lock).
- **Consumidor externo:** el scheduler vive fuera del repo; las 4 rutas pasan a ser un contrato operativo (URL + secreto + respuesta), hoy con **auth y forma de respuesta divergentes**.
- **Recurrente + infra:** riesgo mínimo MEDIO por definición (cron/deploy); se suma a lo anterior.
- **Blast radius:** 4 ticks + 5 colas de `jobs` + 3 funciones SQL de purga + (futuro) proveedores. Los flujos afectados son camino crítico.
- **Tamaño:** chico/mediano (registro + disparo + posible migración), pero **el tamaño no baja el riesgo**; la constitución prohíbe subestimarlo por chico.

**Consecuencia de proceso:** `sdd-propose` **obligatorio** con plan escalonado y rollback por paso (no big-bang); `apply` no toca prod sin OK explícito del DEV por paso; la decisión de plataforma de cron es **previa** a la spec.

---

## Estado de tests de los flujos afectados

Escala de la constitución: 1 CRUD/sin lógica · 2 con lógica (happy+errores+bordes) · 3 camino crítico (+recovery +segundo eje + mutation).

| Flujo tocado | Nivel **actual** | Nivel **requerido** | Hueco (deuda visible) |
|---|---|---|---|
| `runFraudTick` (drena `order.paid`/`fraud.delay`) | **3** — 6 tests con BD real: drena y encola release, no consume otras colas, lock ocupado, fail-closed, delay vencido, `run_at` futuro (`tests/antifraud/fraud-tick.test.ts:86-273`); mutation antifraude 100 % (STATUS) | 3 | ninguno de nivel; **la ruta HTTP no tiene test** (solo el worker) |
| `runFulfillmentTick` (release/entrega) | **1** — solo auth/lock de la ruta (`tests/entrega/tick-route.test.ts`); **0 tests de `runFulfillmentTick`** (grep 0); la TX-Release se cubre por partes en `tests/entrega/integration.test.ts` | 3 | **HUECO GRANDE**: orquestación del tick (budget, stuck recovery, `awaiting_manual`, dead/requeue) sin test propio |
| `runRefundEmailTick` (outbox email) | **2–3** — 8 tests: un job por transición, dedup no reenvía, texto sin datos, retryable/no-retryable→dead, payload inválido, recupera colgados, no toca `refunds` (`refund-state-email.test.ts:118-371`) + 1 flujo + 3 de ruta | 3 | falta **concurrencia** (dos workers sobre el mismo job) y presupuesto/timeout |
| `POST /api/cron/pagos-tick` (expire + poll) | **0–1** — **ningún test importa el handler**; `tests/pagos/tick-auth.test.ts:1-21` **duplica** `secretsEqual` en el test en vez de importar la ruta; componentes: 2 tests de sweep (`expire-order.test.ts:78,146`, `expire-paid-sweep.test.ts:90`) y 1 de poll (`binance-poll.test.ts:8`) | 3 | **HUECO GRANDE**: ruta sin test (auth ni composición), carrera sweep+poll, contrato de respuesta |
| `purge_expired_sessions` / `purge_expired_user_tokens` / `purge_refund_guest_contact` | **2** — las funciones están cubiertas por tests de integración que las invocan | 2 (la función) + **3 para el disparo** | falta el test del **registro/disparo** (idempotencia, no-solapamiento, fallo de una purga no frena las demás) |
| Registro único de ticks + mecanismo de disparo | **no existe** | 3 (es orquestación de camino crítico + contrato) | todo |

### Segundo eje — deudas de dimensión (camino crítico, sin test hoy)

| Dimensión | Dónde | Estado |
|---|---|---|
| **Concurrencia** | `email-tick`: sin advisory lock; `recoverStuck` puede reclamar un job en vuelo >5 min (sin presupuesto que corte antes) → doble intento de envío (mitigado por `dedup_key`) | sin test de dos workers simultáneos |
| **Concurrencia** | `pagos-tick`: sin lock; dos corridas pueden correr el sweep (seguro) y el poll (dos queries a Binance + `confirmPayment` idempotente) | sin test de carrera |
| **Concurrencia** | `fraud`/`fulfillment`: lock implementado, pero el test de “segunda corrida” es solo “lock ya tomado” (fraud:157); no hay dos **procesos** compitiendo | test de lock pre-tomado, no de carrera real |
| **Cruza un contrato** | Las 4 rutas pasan a ser consumidas por un scheduler **fuera del repo**; auth/respuesta divergentes | 0 tests de paridad; `specs` contradictorias (401 vs 404/503) |
| **Depende del tiempo** | backoff (`attempts*30s`), `run_at`, stale recovery 5 min, ventanas de purga | cubierto parcialmente con `now` inyectado; no hay test de “reloj/cadencia del scheduler” |
| **Muta invariante de dinero/estado** | expiración `pending→expired` y release post-`paid` | cubierto por antifraude/checkout; el **disparo** que los activa no está cubierto |

---

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave compartida) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `POST /api/internal/jobs/fraud-tick` | **Sí** — el registro lo invoca y fija cadencia/contrato; unificación de auth/respuesta lo cambia | **No** (solo el worker `runFraudTick`) | ruta `0` / `3` |
| `POST /api/internal/jobs/fulfillment-tick` | **Sí** — idem (contrato `skipped:"locked"`) | Sí (auth+lock) | ruta `1` / `3`; worker `0–1` / `3` |
| `POST /api/internal/jobs/email-tick` | **Sí** — idem (sin lock: el registro no puede asumir “uno a la vez”) | Sí (auth) + worker | `2–3` / `3` |
| `POST /api/cron/pagos-tick` | **Sí** — idem; **no se puede mover `sweepExpireJobs`** (instrucción DEV, memoria #326) | **No** (la ruta; componentes sí) | `0–1` / `3` |
| Cadena `confirm-payment → jobs(post_payment/order.paid)` | **Sí, indirecto** — sus jobs empiezan a drenarse; el productor no cambia | Sí (pagos suite) | `2–3` / `3` |
| Cadena `fraud-tick → processOrderPaid → jobs(fulfillment/order.release)` | **Sí, indirecto** — se activa el consumo | Sí (antifraude) | `3` / `3` |
| Cadena `fulfillment-tick → consumeRelease → deliveries/stock_units` | **Sí, indirecto** — se activa el consumo | Parcial (integración) | `2` / `3` |
| `create-order → jobs(checkout/order.expire)` → `pagos-tick/sweepExpireJobs` | **Sí, indirecto** — se activa el sweep | Sí (checkout) | `2–3` / `3` |
| `refund-notification → jobs(email/pagos.refund_state)` → `email-tick` | **Sí, indirecto** | Sí (checkout/pagos) | `2–3` / `3` |
| `purge_expired_sessions()` / `purge_expired_user_tokens()` / `purge_refund_guest_contact()` (SQL) | **Sí** — candidatos #1 del registro; si `ops` las invoca, define quién/cuándo | Solo la función (integración) | `2` (función) / `3` (disparo) |
| `idempotency_keys` / `webhook_events` / `jobs(done,dead)` sin purga | **No hoy** — no están en el registro; deuda que `ops` puede o no cerrar | No | `0` / a decidir en spec |
| `provider-sync` / `provider-tick` (vemper) | **No** — no existe código ni `provider_accounts`; solo ranura de registro | No | `n/a` (futuro) |
| `src/proxy.ts` / `src/lib/db/pool` / `docs/dbmate-migrate.md` | **No** — no se tocan (el pool se comparte, no se modifica) | Sí | `2–3` / mantener |

**Candidato #1 a romperse en silencio:** las **4 rutas de tick** (2 sin test de ruta, 1 sin test de worker, auth divergente) consumidas por un scheduler **que no existe todavía** y que, cuando exista, nadie testeará desde el repo. Dispara el 🛑 en `spec` salvo que la spec declare el contrato + test de paridad explícitos.

---

## Huecos que `sdd-spec` debe adjudicar (entrada, no propuesta)

1. **Decisión DEV de plataforma de disparo** (Dokploy cron / crontab host / systemd / contenedor aparte / cola PG). Sin eso, la spec no puede fijar contrato.
2. **Cadencia por tick** (no hay número en el repo; solo presupuestos ≤30 s/≤20 q de `topology.md`).
3. **Unificar o no** auth/forma de respuesta de las 4 rutas (hoy 401 vs 403, `data` vs `skipped`). Unificar = cambio de contrato de rutas existentes.
4. **Registro durable del tick** (tabla nueva?) vs solo log/heartbeat. Si hay tabla → migración nueva, y el agente no puede verificar el historial de prod.
5. **Qué entra al registro**: las 4 rutas + 3 purgas SQL + (ranura) proveedores. ¿`idempotency_keys`/`webhook_events`/`jobs` entran en este ciclo o quedan deuda?
6. **Señal de gate faltante**: agregar `**/app/api/internal/**` a `.cursor/sdd.paths.json` (hoy solo `**/app/api/cron/**`).
7. **No reabrir**: purga de chat (eliminada por enmienda `entrega-chat` 1h) y “no mover `sweepExpireJobs` fuera de `pagos-tick`” (DEV, #326).

---

## Referencias cargadas

- `.cursor/rules/constitution-codigo.mdc` (prueba de lectura), `.cursor/rules/herramientas-detalle.mdc` (prueba de lectura)
- `specs/base/{spec,design,explore}.md`, `specs/entrega-chat/{design,STATUS}.md`, `specs/antifraude/{spec,design,explore,tasks}.md`, `specs/vemper/{spec,design,tasks,STATUS}.md`, `specs/pagos/{design,tasks}.md`, `specs/cuenta/{spec,STATUS}.md`, `specs/storefront/explore.md`, `specs/_done/dokploy-first-deploy/explore.md`
- `.cursor/skills/backend-reference/references/jobs-scheduling.md`, `.cursor/skills/nextjs-reference/references/deploy-runtime.md`, `.cursor/skills/database/runtime/topology.md`
- `docs/backups-go-live.md`, `docs/dbmate-migrate.md`, `docs/pg-test-local.md`
- Engram: #323, #325, #326

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
