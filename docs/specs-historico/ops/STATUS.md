# STATUS — Ops: scheduler único de ticks (2026-12-11)

> Base de trabajo: `spec/ops-cron` desde `main` `831626b`, worktree `/root/proyectos/playnex-ops-spec`.
> Modo **specs-only**: sin código de app, sin migraciones, sin cambios en `.cursor/`, sin configurar el scheduler, sin deploy, sin secretos.

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | OK — evidencia `archivo:línea`, blast radius con CodeGraph + **addendum 2026-12-11** (proveedores) |
| `spec.md` | Escrito — **D-1…D-11 cerradas**, 7 ticks, **aprobación DEV pendiente de sello** |
| `design.md` | Escrito — registro de 7, `cron-auth.ts` extendido, heartbeat de proveedores |
| `tasks.md` | Escrito — **25 unidades**, implementación pendiente |
| `STATUS.md` | Este archivo |
| `sdd-gate approve specs/ops` | **Sellado por el DEV** (`Aprobado por dev 2026-12-12 sha256:07d52dddfcef`) |
| `npm run sdd:verify` | **Verde** (última corrida de esta sesión) |
| Código / migración | **Implementado** en `feat/ops-apply` sin migración — ver *Actualización 2026-12-12 (APPLY)* |

## Qué se encontró (lo que cambia el problema)

| # | Hallazgo | Evidencia |
|---|---|---|
| 1 | **Nada dispara los ticks**: ningún proceso del repo invoca las 4 rutas | `codegraph callers` + grep; no existe `instrumentation.ts`, `setInterval`, `node-cron`, CI, `docker-compose`, `vercel.json` |
| 2 | Hay **2 familias de ruta** para el mismo propósito operativo | `/api/internal/jobs/*` vs `/api/cron/pagos-tick` |
| 3 | Auth: existe gate único `src/lib/auth/cron-auth.ts` (auditoría), pero sin doble secreto ni 503; las 2 rutas de proveedores aún tienen su copia local | `src/lib/auth/cron-auth.ts:1-35`; `provider-{sync,tick}/route.ts` |
| 4 | **2 de 4 ticks viejos sin advisory lock** (email y pagos); proveedores ya tienen lock por proveedor | `email-tick`, `pagos-tick`; `tick.ts:40-44` |
| 5 | Error inesperado ya es 500 en las 4 viejas; **las 2 de proveedores devuelven `FORBIDDEN`** | `provider-sync/route.ts:64`, `provider-tick/route.ts:56` |
| 6 | Trabajo periódico **sin disparador**: 3 funciones SQL de purga | `0002:17`, `0010:31`, `0007:72`; solo las llaman tests |
| 7 | **La purga del chat no existe** y fue eliminada por enmienda | `specs/entrega-chat/STATUS.md:33,40,87,158`; `close-on-resolve.ts:1-19` |
| 8 | Runtime self-hosted; **cero mecanismo de cron** en el repo | `Dockerfile:1-45`, `next.config.ts:5`, `deploy-runtime.md:27` |
| 9 | Sin healthcheck, sin heartbeat, sin tabla de runs | `Dockerfile` sin `HEALTHCHECK`; `topology.md` §Observabilidad vacío |
| 10 | Proveedores: **ya existen** rutas, `provider_orders` y locks; falta registrarlos y conectar el kick | `provider-{sync,tick}/route.ts`; `db/schema.sql:878-947` |

## Decisiones registradas (no reabrir sin enmienda)

- **`sweepExpireJobs` no se mueve de `pagos-tick`** (instrucción DEV, memoria #326; deudas #323/#325). AC-OPS13 lo fija con test.
- **Purga del chat**: no se reabre. El repo decidió cierre determinístico, no TTL (`entrega-chat`).
- **Sin scheduler in-process** (`instrumentation.ts`/`setInterval`/`node-cron`): prohibido por el kit y por `diffPatterns` de `sdd.paths.json`.
- **Sin migraciones en este ciclo**: el registro es dato TS versionado, no tabla; `tick_runs` queda diferida con disparador.
- **El registro no cambia la forma de éxito** de las rutas: solo se declaran dos cambios aditivos (error → 5xx y `200 {skipped:"locked"}` en email/pagos).

## Preguntas abiertas (bloquean la implementación)

**Ninguna.** D-1…D-11 están cerradas (`spec.md` §12). D-10 = purga 1/día aceptada; D-11 = proveedores registrados. No queda decisión pendiente para arrancar el apply.

## Diferidos declarados

| Diferido | Dueño | Disparador |
|---|---|---|
| `tick_runs` (tabla durable por corrida) | `ops` | cuando la señal C (edad por cola) no alcance |
| Limpieza de `idempotency_keys` / `webhook_events` / `jobs(done,dead)` | fase dueña | primer crecimiento medido |
| Índice `jobs(status, finished_at)` (3ª consulta) e índice `provider_orders(status)` (5b) | `ops` | si el volumen lo hace lento |
| Tope por minuto y breaker de proveedores (`0015`) | `vemper` | merge de `0015`; el registro y el heartbeat funcionan igual |
| Mutation del helper de auth | `ops` | primer cambio del helper |

## Deuda y notas de esta fase

- **Flake observado en el recibo**: `tests/checkout/refund-state-email.test.ts` (“un job por transición”) falló una vez con `actual: []` / `expected: ['578']` y pasó al reintento; la suite sola pasa. **No se tocó** (fuera de alcance de un ciclo de docs); queda anotado para `checkout`.
- **`.codegraph/` no estaba inicializado** en el worktree nuevo (solo `.gitignore`): el padre corrió `codegraph init` + `index` y validó el blast radius manual con `codegraph callers`. Todo worktree nuevo necesita ese paso.
- **Recibo y orden de commits**: `sdd:verify` exige `worktree == index`, así que cada artefacto se escribió en el orden de su commit (los posteriores se parkearon fuera del worktree hasta su turno).
- **`spec.md` en 400 líneas exactas**: el tope por commit obligó a mover el detalle campo-por-campo del registro a `design.md §1`. Ningún AC ni decisión se perdió.

## Reglas y skills usadas

- `.cursor/rules/{constitution,constitution-codigo,constitution-fases,project,sdd-workflow,sdd-pipeline,explore-first,codegraph,engram}.mdc`
- `.cursor/skills/backend-reference/references/jobs-scheduling.md`, `nextjs-reference/references/deploy-runtime.md`, `database/runtime/topology.md`, `test-infra/SKILL.md`
- Engram: memoria #323/#325/#326 (consultadas) + `mem_save` del explore (#1688).

## Prueba de lectura

`explore.md`: `Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a` · `Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1`.
`spec.md`: `Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a` · `Lectura: .cursor/rules/constitution-fases.mdc e3160314`.

---

## Actualización 2026-12-10 (decisiones cerradas y alcance ampliado)

**Estado:** `spec.md`, `design.md` y `tasks.md` actualizados con **D-1…D-10 cerradas** (ya no hay preguntas que bloqueen) y con **21 unidades**. El sello sigue **PENDIENTE**: lo pone el DEV.

**Alcance ampliado por el DEV:** las 3 purgas SQL y los tests de `runFulfillmentTick` **entran a este ciclo** (`purge-tick` + `tests/entrega/fulfillment-tick.test.ts`); dejan de ser deuda. Sigue prohibido tocar `db/migrations/**`, la firma de las 3 funciones SQL y el dominio de entrega.

**D-1 verificada contra la instancia real** (no por suposición): Dokploy **v0.28.8** expone el router `schedule.*` (`schedule.list` sin params → `400` con zod, no `404`); `schedule.list` de la app `web` → **`[]`**, cero disparadores hoy. El job es un **comando de shell dentro del contenedor** (`scheduleType:"application"`, `shellType`, `command`, `timezone`), así que: (a) el target es `http://127.0.0.1:3000` y no pasa por TLS/Traefik; (b) `node:20-alpine` **no trae `curl`** (verificado sobre la imagen), se usa `node -e fetch`; (c) el `timeout 30` va en el comando porque el panel no tiene timeout por corrida; (d) el secreto se hereda del env del contenedor y **no** se pega en el panel.

**Prerrequisito de plataforma detectado:** la app `web` desplegada sólo tiene `NODE_ENV` y `NEXT_PUBLIC_APP_URL` (sin `DATABASE_URL` ni `CRON_SECRET`), con último deploy del 2026-12-02. Antes de P1 hay que redeployar el código actual y cargar el entorno.

**Riesgo nuevo declarado (R-5):** `purge-tick` **borra datos** en su primera corrida real. Queda detrás del gate de `spec.md` §6.3 y `design.md` P4.5: dry-run de conteo + dump de `sessions`/`user_tokens`/`refunds`; sin dump no se activa, y la activación la ejecuta el DEV.

**Única decisión abierta:** **D-10** — cadencia de `purge-tick`, propuesta **1/día** con `cadence.status:"proposed"` hasta que se confirme al sellar.

---

## Actualización 2026-12-11 (main `831626b`: enmienda fundida, D-10 cerrada, proveedores registrados)

**Estado:** `spec.md` y `design.md` absorbieron `ENMIENDA-01-sello.md`; el archivo de enmienda se **borró** (su contenido vive en §1.5 y §12). `tasks.md` pasó a **25 unidades**. El sello sigue **PENDIENTE**: lo pone el DEV.

**1. D-10 cerrada:** `purge-tick` corre **1 vez al día** (`1440`, `status:"dev-approved"`). Ya no queda ninguna decisión abierta (D-1…D-11 cerradas).

**2. Gate de auth existente:** `main` ya trae `src/lib/auth/cron-auth.ts` (auditoría) usado por 4 rutas. El ciclo lo **extiende** (doble secreto `CRON_SECRET_PREVIOUS`, `503 INTERNAL_TICK_NOT_CONFIGURED`, evento de seguridad) y migra las 2 rutas de proveedores. **No** se crea `src/lib/cron/secret.ts` (el design anterior lo proponía; corregido).

**3. Proveedores (D-11):** `provider-sync` (15 min) y `provider-tick` (1 min) pasan de ranura a **`active`**; `reserved.length === 0`. Lock `hashtext('<provider>:sync'|':tick')` por proveedor. La cola sigue en **Postgres**, sin Redis/BullMQ. El encargo del DEV queda cubierto así:
- **Kick inmediato + respaldo:** el `fulfillment-tick` dispara `runProviderTick` tras commitear la release; el tick de 1 min es la red. Se corrige el hueco real: `insertProviderIntent` hoy no setea `next_retry_at` y el respaldo no lo vería (AC-OPS44).
- **Lotes:** 50 por corrida con `SKIP LOCKED` ⇒ 100 pedidos = 2 corridas.
- **Tope por proveedor:** `max_orders_per_minute` recorta el lote efectivo; cadencia 1 min ⇒ lote == ritmo; el scheduler no conoce el tope.
- **Caída de horas:** breaker + backoff + una sonda barata por corrida; a las 24 h ⇒ `requires_action` sin borrar (depende de `0015`, R-9).
- **Heartbeat:** edad del backlog en `provider_orders`, último `ok`/fallos en `provider_sync_runs`, y detección de “proveedor habilitado sin job”. No se usa HTTP (un sync fallido responde 200).

**4. Dokploy:** se sigue leyendo por MCP; **ningún** cambio se aplica en este ciclo. La activación (P4.6) va en la fase final, **con OK del DEV por acción**.

**Verificación:** `npm run sdd:verify` en verde con los artefactos fusionados.


---

## Actualización 2026-12-12 (APPLY — 25 unidades implementadas en `feat/ops-apply`)

**Estado:** el ciclo `apply` de `tasks.md` está **completo** en la rama
`feat/ops-apply`, worktree `/root/proyectos/playnex-ops-apply`, sobre `main` con
Vemper + `0015`. El sello **no se tocó**: sigue `Aprobado por dev 2026-12-12
sha256:07d52dddfcef` (`spec.md`, `design.md` y `tasks.md` se leyeron desde
`main`; este archivo es bitácora, no contrato sellado). Ninguna migración.

### Unidades y commits (una unidad = un commit, ≤ 400 líneas, sin trailer de IA)

| Unidad | Commit | Líneas | Qué dejó |
|---|---|---|---|
| U1 | `b9e39df` + `1729fcf` | 358 + 292 | registro canónico de 7 ticks y tests de integridad (`test:ops`) |
| U2 | `1eb12ce` | 196 | config derivada (`ops-tick-config.mjs`) + `docs/ops/ticks.md` |
| U3 | `0ace423` | 180 | R1…R9, tabla status→acción, `--check` anti-drift |
| U4 | `369c524` | 232 | `cron-auth` con doble secreto + `503 INTERNAL_TICK_NOT_CONFIGURED` |
| U5 | `597143c` | 101 | contrato congelado de `email-tick` |
| U6 | `6f860ad` | 113 | `fraud-tick` → 401 unificado + `{skipped:"locked"}` |
| U7 | `d3d3d50` | 139 | contrato congelado de `fulfillment-tick` |
| U8 | `118f58e` | 102 | `pagos-tick` 401 unificado, `sweep` intacto |
| U9 | `f4e8a9c` | 109 | rotación de secreto contra los 7 ticks |
| U10 | `f958878` | 97 | advisory lock compartido en `lib/db` (entrega delega) |
| U11 | `52803f8` | 121 | lock de sesión en `email-tick` |
| U12 | `8be8850` | 119 | lock de corrida completa en `pagos-tick` |
| U13 | `693f726` | 134 | carreras N=2 sobre BD real en los ticks |
| U14 | `9c28985` | 307 | `tick.finished`/`tick.failed` por corrida en los 7 handlers |
| U15 | `256e85f` + `e0b6e39` + `02674c5` | 202 + 244 + 212 | heartbeat, runbook y tests de coherencia |
| U16 | `bde31ca` | 81 | señal de spec para `app/api/internal/**` |
| U17 | `d03b2a5` + `1cf47cd` | 324 + 252 | fixtures V=500 y presupuesto 20 queries / 30 s (ver enmienda) |
| U18 | `51cc2bd` | 205 | e2e `order.paid → release → delivery` con corrida solapada |
| U19 | `2ef3e27` | 267 | plan y checklist de activación (sin tocar Dokploy) |
| U20 | `cc5d33c` + `a189787` | 151 + 283 | `purge-tick` (3 funciones SQL, lock, presupuesto) + tests |
| U21 | `bd253de` | 324 | tests propios de `runFulfillmentTick` (5 caminos) |
| U22 | `0e69449` | 231 | auth única + `?provider=` en las 2 rutas de proveedores |
| U23 | `8c7353f` | 165 | `insertProviderIntent` deja `next_retry_at = now()` (AC-OPS44) |
| U24 | `25ab44f` | 328 | ráfaga 100, ritmo y caída sobre BD real (AC-OPS46) |
| U25 | `f55cd21` | 171 | contrato observable de proveedores congelado |
| Flake | `f62ec45` | 37 | causa raíz del flake de `refund-state-email` (ver abajo) |

### Los puntos que no podían quedar flojos

1. **Gate único de auth:** todas las rutas usan `requireCronBearer`; doble
   secreto (`CRON_SECRET_PREVIOUS`), `503 INTERNAL_TICK_NOT_CONFIGURED`,
   `rg timingSafeEqual src/app/api` = 0. `?provider=` con regex validada contra
   `provider_accounts`; ausente ⇒ `zonamovie`, desconocido ⇒ `422`.
2. **Respaldo reclamable (AC-OPS44):** `insertProviderIntent` escribe
   `next_retry_at = now()`; sin kick, `claimDueForRetry` lo ve. Verificado en
   `tests/ops/provider-kick.test.ts` y en el e2e de U18.
3. **Ráfaga y caída (AC-OPS46):** 100 intents ⇒ 2 corridas de 50 sin pérdida ni
   duplicado (100 `idempotency_key` distintas), `max_orders_per_minute` recorta
   el lote, breaker abierto ⇒ 1 sonda por corrida, edad máxima ⇒
   `requires_action` sin borrar. Cola en Postgres; cero Redis/BullMQ y cero
   llamadas a proveedores (cliente fake).
4. **`purge-tick` 1/día** (`1440`, D-10) con lock y presupuesto; heartbeat por
   edad de `provider_orders.next_retry_at` + `provider_sync_runs` (nunca HTTP);
   `runFulfillmentTick` con tests propios; contrato de proveedores congelado.
5. **Flake de `refund-state-email` (resuelto en la raíz):**
   `claimRefundEmailJobs` reclama `queue='email'` sin filtro de origen y con
   `LIMIT 10`; en la BD compartida por 16 suites podía reclamar jobs ajenos
   (residuo de una corrida interrumpida u otra suite) o saturar el limit y
   dejar afuera los del caso (`claimed 10` / `actual []`). Reproducido
   sembrando 10 jobs ajenos. Fix (`f62ec45`): cada caso corre en su TX con un
   clon efímero de `jobs` (`LIKE … INCLUDING ALL`) y `search_path` al schema del
   caso; el worker ejecuta el MISMO SQL y solo ve sus filas; el rollback borra
   el schema. **Asserts sin cambios, sin reintentos.** Verificado en verde con
   los 10 jobs ajenos sembrados y 5 corridas seguidas.
6. **Sin migración:** `0016`/`0017` quedaron libres. `0015` ya estaba mergeada
   (breaker/ritmo/edad), así que R-9 se cierra.
7. **Dokploy:** solo lectura. Nada se creó ni editó: `U19` queda como plan
   (`scripts/ops-activation-plan.mjs`) + checklist
   (`docs/ops/activacion-dokploy.md`) para la fase de go-live, con OK del DEV
   por acción.
8. **Cero llamadas reales a proveedores y cero gasto.**

### Deuda declarada al cerrar el apply

| Deuda | Dueño | Estado / disparador |
|---|---|---|
| AC-OPS28: V=500 × límite de 20 queries por corrida no es alcanzable con el costo por ítem | `ops` | **`ENMIENDA-U17-query-budget.md`** con propuesta concreta; el test mide 20 queries **por lote** y el reloj completo. Requiere decisión del DEV (spec sellada: no se reescribe el AC acá) |
| Mutation del helper de auth (S4) | `ops` | sin Stryker `ops`; disparador = primer cambio del helper |
| `tick_runs` (tabla por corrida) | `ops` | cuando la señal C no alcance |
| Índice `jobs(status, finished_at)` y `provider_orders(status)`; `LIMIT` configurable de las purgas | `ops` | migración (0016/0017 reservadas por otras sesiones) |
| Activación en Dokploy (P0…P5) | DEV | go-live; cada acción con OK explícito |
| `ANTIFRAUD_PURGE_DAYS` / `purgeDaysFromEnv()` | `antifraude` | no se tocó (deuda #6) |

### Verificación

- `npm run sdd:verify` **verde** antes de **cada** commit (worktree == index,
  typecheck, lint, arch, unit, vemper, pg, entrega, pagos, antifraude, admin,
  storefront, checkout, acceso, ops).
- `git log main..HEAD --format=%B` sin trailers de IA; autor humano.
- Sin `--no-verify`, `restore`, `reset`, `clean`, `stash`, `rebase` ni `merge`.
- Push solo de `feat/ops-apply`.
- **Prueba de lectura:** `Lectura: .cursor/rules/constitution.mdc c13b3bdd` ·
  `Lectura: .cursor/rules/constitution-codigo.mdc a2eddac0` ·
  `Lectura: .cursor/rules/constitution-fases.mdc ba173eae` ·
  `Lectura: .cursor/rules/sdd-workflow.mdc 33aab795` ·
  `Lectura: .cursor/rules/sdd-pipeline.mdc eb79a41e` ·
  `Lectura: .cursor/rules/project.mdc a82bb631` ·
  `Lectura: .cursor/rules/codegraph.mdc 426d7092` ·
  `Lectura: .cursor/rules/engram.mdc 7ef3e2a7` ·
  `Lectura: .cursor/rules/herramientas-obligatorias.mdc 61b53435` ·
  `Lectura: .cursor/rules/explore-first.mdc f009c592` ·
  `Lectura: .cursor/rules/herramientas-detalle.mdc c397155c` ·
  `Lectura: .cursor/skills/test-infra/SKILL.md f877b481` ·
  `Lectura: .cursor/skills/backend-reference/SKILL.md 1058e97e`.
