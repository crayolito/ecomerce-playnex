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
| `sdd-gate approve specs/ops` | **NO sellado** (`Aprobado por dev: PENDIENTE`) |
| `npm run sdd:verify` | **Verde** (última corrida de esta sesión) |
| Código / migración | **No empezado** (fuera de esta sesión) |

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
