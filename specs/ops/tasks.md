# Tasks — Ops: scheduler único de ticks

> Fase `sdd-tasks` · 2026-12-10 · rama `spec/ops-cron` · Entrada: `specs/ops/{spec,design,explore}.md`. **Decisiones DEV cerradas** (D-1…D-10) y alcance ampliado: 21 unidades, incluidas `purge-tick` y los tests de `runFulfillmentTick`.
> Riesgo **ALTO**: el diff no cambia dominio, **activa** `order.paid → antifraude → release → entrega` + poll de pagos/reembolsos. Plan escalonado P0…P5 = `design.md` §6.

## Reglas del ciclo de implementación

- Una unidad = un commit, verde y revertible sola. `apply` implementa; el dev commitea **una** antes de la siguiente (`npm run sdd:verify` en verde).
- Tests **en la misma unidad** (constitución → Testing): contrato y concurrencia son nivel 3; BD real solo Docker local `127.0.0.1:5433`/`playnex_test` (`docs/pg-test-local.md`). **QA = PROD prohibido**; mocks de producción prohibidos en lock/concurrencia/e2e.
- Cero migraciones, `CREATE`/`ALTER`/`CREATE OR REPLACE FUNCTION`, `tick_runs` o scheduler in-process (`instrumentation.ts`/`setInterval`/`node-cron`).
- `purge-tick` (U20) **borra datos**: la unidad implementa y testea, pero **no** activa nada; la primera corrida real es del DEV con dry-run + dump (spec §6.3, P4.5).
- Secretos: nunca en repo, docs, tests ni logs. El registro guarda el **esquema** (`bearer:cron_secret`), no el valor.
- Frenos de activación: **todo** el diff va en el deploy **P0 con cero jobs**; ninguna unidad se activa. U11/U12 (locks) y U14 (línea por corrida) deben estar desplegadas **antes** de P1; P2/P3/P4 esperan la verificación del paso anterior (`design.md` §6).
- **R-2:** U10 toca `src/features/entrega/infra/advisory-lock.ts` (~6 líneas, cero cambio de comportamiento). Si el dev lo rechaza: copiar el helper a `lib/db` y anotar la duplicación como deuda.
- `*` = solo si el dev aprueba D-5/D-6 (`design.md` §Decisiones). Si no, la unidad cierra con el mapeo actual y el AC Should queda diferido.

## Unidad 1 — Registro canónico, puro, con tests de integridad

- `src/lib/ops/tick-registry.ts` (a crear) · `scripts/run-ops-tests.mjs` (a crear) · `tests/ops/tick-registry.test.mjs` (a crear) · `package.json` (`test:ops`).
- AC-OPS1, 2, 3, 5, 6, 7, 12 (claves únicas), 21 (datos). **5 `active`** (los 4 de drenaje + `purge-tick`) y **2 `reserved`** (`provider-sync`/`provider-tick`); `purge-tick` con `batchLimit:[]` + `batchMode:"retention-window"`, clave **4249001**. Verifica: `npm run test:ops` (IM-1…IM-8, constantes por regex, `reserved` sin ruta) y `rg "process\.env|CRON_SECRET|features/" src/lib/ops` = vacío.
- Commit: `feat(ops): registrar los 4 ticks y sus ranuras con tests de integridad`

## Unidad 2 — Config y doc derivadas del registro

- `scripts/ops-tick-config.mjs` (a crear) · `docs/ops/ticks.md` (a crear) · `tests/ops/tick-derivations.test.mjs` (a crear).
- AC-OPS4. Verifica: `node scripts/ops-tick-config.mjs` = 4 líneas JSONL con las 8 llaves fijas y orden por `id`; `npm run test:ops` (doc ↔ registro, sin ruta de más ni de menos).
- Commit: `feat(ops): derivar la config del scheduler y la doc del registro`

## Unidad 3 — Contrato de disparo: R1…R9 y anti-drift

- `docs/ops/scheduler.md` (a crear) · modo `--check` en `scripts/ops-tick-config.mjs` · `tests/ops/scheduler-drift.test.mjs` (a crear).
- AC-OPS10, 18, 19, 20, 21. Verifica: `node scripts/ops-tick-config.mjs --check` exit 0; `npm run test:ops` (ruta/cadencia/timeout divergentes ⇒ rojo). Las 3 opciones de §3.1 se presentan **sin elegir** (D-1).
- Commit: `docs(ops): fijar R1…R9, la tabla status→acción y las opciones de disparo`

## Unidad 4 — Helper único de auth y ventana de doble secreto

- `src/lib/cron/secret.ts` (a crear) · `.env.example` (ambas vars comentadas, sin valor) · `tests/ops/cron-secret.test.ts` (a crear).
- AC-OPS14 (implementación), 15, 16 (env + 4 pasos), 17. Verifica: `npm run test:ops` — matchea primario/previo, previo vacío deshabilitado, largo distinto ⇒ `false` sin throw, `trim()`, spy del sink con IP+ruta+timestamp y sin token.
- Commit: `feat(ops): centralizar la auth Bearer y la rotación con doble secreto`

## Unidad 5 — email-tick: helper + 500 + contrato (⚠️ flujo EN SCOPE)

- `src/app/api/internal/jobs/email-tick/route.ts` · `tests/ops/email-tick.contract.test.ts` (a crear).
- AC-OPS8, 11, 14, S1*, S3*. Caracterización: `tests/checkout/email-tick-route.test.ts` ya fija auth; el contrato nuevo fija el set exacto de llaves de `{ data }` y el 500 `INTERNAL_ERROR` con `correlationId`. Verifica: `npm run test:ops` + `npm run test:checkout`.
- Commit: `refactor(ops): migrar email-tick al helper de auth y al 500 tipado`

## Unidad 6 — fraud-tick: caracterización + helper + 500 (⚠️ flujo EN SCOPE)

- `src/app/api/internal/jobs/fraud-tick/route.ts` · `tests/ops/fraud-tick.contract.test.ts` (a crear).
- AC-OPS8, 10, 11, 14, S1*, S2*, S3*. **Orden interno:** primero el test (caracteriza `data.locked=false`), después el cambio. `purgeDaysFromEnv`/`ANTIFRAUD_PURGE_DAYS` **no se tocan** (deuda #6). Verifica: `npm run test:ops` + `npm run test:antifraud`.
- Commit: `refactor(ops): migrar fraud-tick al helper de auth con caracterización de ruta`

## Unidad 7 — fulfillment-tick: helper + 500 + contrato (⚠️ flujo EN SCOPE)

- `src/app/api/internal/jobs/fulfillment-tick/route.ts` · `tests/ops/fulfillment-tick.contract.test.ts` (a crear).
- AC-OPS8, 10, 11, 14, S1*, S3*. Conserva `{ skipped: "locked" }` como forma canónica y **no toca** `src/features/entrega/**`. Verifica: `npm run test:ops` + `npm run test:entrega`.
- Commit: `refactor(ops): migrar fulfillment-tick al helper de auth y al 500 tipado`

## Unidad 8 — pagos-tick: helper + 500 + sweep intacto (⚠️ flujo EN SCOPE)

- `src/app/api/cron/pagos-tick/route.ts` · `tests/ops/pagos-tick.contract.test.ts` (a crear).
- AC-OPS8, 10, 11, 13, 14, S1*, S3*. El test afirma `sweepExpireJobs` **antes** de `pollPendingBinancePayments`; moverlo es prohibido (memoria #326). Verifica: `npm run test:ops` + `npm run test:pagos` + `rg "timingSafeEqual" src/app/api` = 0 (cierra AC-OPS14).
- Commit: `refactor(ops): migrar pagos-tick al helper de auth y congelar su contrato`

## Unidad 9 — Rotación end-to-end contra las 5 rutas

- `tests/ops/cron-rotation.test.ts` (a crear).
- AC-OPS15, 16, 31. Verifica: `npm run test:ops` — primario+previo ⇒ 200 en las 5; solo previo ⇒ 401; sin `CRON_SECRET` ⇒ 401 (503 si S1); el scheduler se simula por `fetch` al handler.
- Commit: `test(ops): probar la ventana de rotación contra los 4 ticks`

## Unidad 10 — Helper de lock compartido; entrega delega (R-2)

- `src/lib/db/advisory-lock.ts` (a crear) · `src/features/entrega/infra/advisory-lock.ts` (delega, conserva `FULFILLMENT_TICK_LOCK_KEY`) · `tests/ops/advisory-lock.test.ts` (a crear).
- AC-OPS12 (helper único, sin cuarta copia). Verifica: `npm run test:ops` (try/release sobre BD real, clave 4245001 intacta) + `npm run test:entrega` sin cambios en `tests/entrega/tick-route.test.ts`.
- Commit: `refactor(ops): promover el advisory lock a lib/db sin cambiar el de entrega`

## Unidad 11 — Lock de email-tick (⚠️ flujo EN SCOPE)

- `src/app/api/internal/jobs/email-tick/route.ts` · `tests/ops/email-tick.lock.test.ts` (a crear).
- AC-OPS9, 12, 29. Lock **4247001** tomado en el handler, worker sobre la **misma** conexión (`runRefundEmailTick({ db: client })`), `finally` con unlock + `client.release()`. Verifica: `npm run test:ops` — lock tomado ⇒ `200 { skipped: "locked" }` y 0 filas tocadas.
- Commit: `feat(ops): lock de sesión en email-tick con 200 skipped`

## Unidad 12 — Lock de pagos-tick (⚠️ flujo EN SCOPE)

- `src/app/api/cron/pagos-tick/route.ts` · `tests/ops/pagos-tick.lock.test.ts` (a crear).
- AC-OPS9, 12, 13, 29. Lock **4248001** para la **corrida completa** (expire + poll), no uno por trabajo. Verifica: `npm run test:ops` — segunda corrida ⇒ `skipped` sin expire ni poll; `sweepExpireJobs` sigue invocado.
- Commit: `feat(ops): lock de corrida completa en pagos-tick`

## Unidad 13 — Carrera real N=2 en los 4 ticks

- `tests/ops/tick-overlap.test.ts` (a crear).
- AC-OPS12, 29. Dos corridas en paralelo sobre BD real con la **misma** `dedup_key` (`order.paid:<id>`, `refund:<id>:done`): un solo efecto por ítem; en `fraud`/`fulfillment` carrera real, no “lock pre-tomado”. Verifica: `npm run test:ops`.
- Commit: `test(ops): probar la carrera real de los 4 ticks sobre BD real`

## Unidad 14 — Una línea `tick.*` por corrida en los 4 handlers

- 4 `route.ts` de U5–U8 · `tests/ops/tick-observability.test.ts` (a crear).
- AC-OPS22 (y el `correlationId` de `fraud`/`pagos`). Se emite en el **handler**; los logs internos de `tick.ts` no se tocan. `counters` = `{ data }` o `{}`; sin PII ni secretos. Verifica: `npm run test:ops` (spy de consola, exactamente una línea por corrida) + suites de las 5 features.
- Commit: `feat(ops): emitir tick.finished/tick.failed por corrida`

## Unidad 15 — Docs de operación: heartbeat y runbook

- `docs/ops/heartbeat.md` (a crear) · `docs/ops/runbook-ticks.md` (a crear) · `tests/ops/heartbeat.test.mjs` (a crear).
- AC-OPS23, 24, 25, 26, 27. Test: columnas de `db/schema.sql:497-515`, `maxSilenceMinutes = 2 × cadence`, colas citadas ⊆ `heartbeat.signals` de ticks `active`, `tick_runs` declarada **diferida** con disparador. Runbook por `rg` (orden `pagos → fraud → fulfillment → email`, inverso al parar, prohibición de `UPDATE` sobre `jobs`).
- Commit: `docs(ops): documentar el heartbeat y el runbook de arranque/parada`

## Unidad 16 — Señal de gate para `app/api/internal`

- `.cursor/sdd.paths.json` (`specRequired.paths` += `**/app/api/internal/**`) · `tests/ops/gate-signals.test.mjs` (a crear).
- AC-OPS33. Verifica: `npm run test:ops` (el JSON contiene el glob y ningún glob nuevo tiene <2 segmentos literales). Opcional, no exigido: listar `scripts/run-ops-tests.mjs` junto a los otros runners.
- Commit: `chore(ops): agregar la señal de spec para app/api/internal`

## Unidad 17 — Presupuesto por tick con V = 500 ítems

- `tests/ops/tick-budget.test.ts` (a crear) · `tests/ops/fixtures/tick-volume.ts` (a crear).
- AC-OPS28. Contador de queries y reloj de pared por corrida: **≤ 20 queries**, **≤ 30 s** (≤ 25 s fulfillment), procesamiento acotado al `batchLimit`; `pagos-tick` mide expire + poll juntos. Si excede: **hallazgo**, no se relaja el techo. Verifica: `npm run test:ops`.
- Commit: `test(ops): medir 20 queries y 30 s por corrida con 500 ítems`

## Unidad 18 — E2E del pipeline y suite nivel 3

- `tests/ops/pipeline-e2e.test.ts` (a crear).
- AC-OPS30, 32. `order.paid → fraud-tick → order.release → fulfillment-tick → delivery` con una corrida solapada en el medio: **un** release, **una** entrega. Verifica: `npm run test:ops && npm run test:antifraud && npm run test:entrega && npm run test:pagos && npm run test:checkout`.
- Commit: `test(ops): cubrir order.paid→release→delivery con corrida solapada`

## Unidad 19 — Activación P0…P5 (operativa, sin diff de código)

- No escribe código ni rutas: ejecuta `design.md` §6 en el VPS (Dokploy/host) y anota en `docs/ops/runbook-ticks.md` qué opción se usó y dónde vive su config (D-1, D-4, D-7, D-8).
- Cierra AC-OPS18–21 en producción y D-9 (orden `pagos → fraud → fulfillment → email`). Verifica: P0 `curl` 401/200 con ceros + suite verde + baseline `jobs`; P1…P4 tres cadencias con `tick.finished ok` antes de pasar al siguiente; P5 rotación probada y alerta disparando. Reversión = desactivar el job (no se des-expira, no se des-envía).
- Commit: `docs(ops): registrar el mecanismo de disparo activado`

## Unidad 20 — `purge-tick`: las 3 purgas SQL con lock, presupuesto y contrato (⚠️ BORRA DATOS)

- `src/app/api/internal/jobs/purge-tick/route.ts` (a crear) · `src/lib/db/purge.ts` (a crear, infra de datos) · `tests/ops/purge-tick.test.ts` (a crear) · `docs/ops/runbook-ticks.md` (§6.3 del gate destructivo).
- AC-OPS34, 35, 36, 37, 38, 39. **Contrato**: `200 { data: { sessions, userTokens, guestContact, skippedFunctions, durationMs, correlationId } }`, `200 { skipped: "locked" }`, `500 INTERNAL_ERROR`. Cada función en su **propia** transacción con `SET LOCAL statement_timeout` acotado al remanente; al agotarse el presupuesto, las restantes van a `skippedFunctions` (**no** se ejecutan) y `null` en su contador.
- **Prohibido**: editar `db/migrations/**`, duplicar el `DELETE` en TS, agregar `LIMIT` inventado o crear función nueva. Se invocan `purge_expired_sessions()`, `purge_expired_user_tokens()` y `purge_refund_guest_contact()` tal cual (`0002:17`, `0010:31`, `0007:72`).
- Tests sobre BD real: 500 aislado (falla la 2ª y la 3ª corre), corte por presupuesto, idempotencia (`n` y luego `0`), **no-destrucción fuera de ventana** (filas a 1 día del borde intactas), lock pre-tomado ⇒ `skipped` con cero efectos.
- Verifica: `npm run test:ops` + `npm run test:cuenta` + `npm run test:entrega` + `npm run test:acceso` (sesiones y tokens son de esas fases).
- Commit: `feat(ops): purgar sesiones, tokens y contacto de invitado con lock y presupuesto`

## Unidad 21 — Tests propios de `runFulfillmentTick` (deuda 1, cerrada acá)

- `tests/entrega/fulfillment-tick.test.ts` (a crear). **Sin tocar `src/features/entrega/infra/**`.**
- AC-OPS40: (a) happy `order.release` → `delivered` con `stock_units` e intents coherentes; (b) `locked=false` con cero efectos; (c) `timedOut` al agotar los 25 s con el resto intacto; (d) `recoverStuck` devuelve a la cola un `processing` con `locked_at` > 5 min; (e) clasificación `failed`/`awaitingManual`.
- Si algún assert nuevo revela un comportamiento discutible del worker: **se declara en `spec.md` §10 con el porqué y no se toca el dominio** (constitución: el error rojo es información).
- Verifica: `npm run test:entrega` (y `npm run test:ops` sin regresiones).
- Commit: `test(entrega): cubrir el tick de fulfillment sin tocar el dominio`

## Deudas que NO se tocan

- `ANTIFRAUD_PURGE_DAYS` y `purgeDaysFromEnv()` (`fraud-tick/route.ts:18-23`): quedan vivos; no se “limpian de paso” (deuda #6, dueño `antifraude`).
- ~~Purgas SQL solo `reserved`~~ → **ahora en scope** (U20). Lo que sigue intocable: las **funciones** SQL no se editan ni se les cambia la firma.
- `sweepExpireJobs` se queda en `pagos-tick` (memoria #326); prohibido moverlo a otro tick.
- Purga de chat: eliminada por enmienda en `entrega-chat`; no se reabre ni se inventa.
- ~~`runFulfillmentTick` sin test propio~~ → **se cubre en U21** (deuda 1 cerrada). Lo intocable es el dominio de entrega.
- Mutación del helper de auth (S4): sin Stryker `ops`; deuda con dueño `ops`, disparador el primer cambio del helper. Índice de `(status, finished_at)` para la consulta 3 y `LIMIT` configurable de las purgas: deudas de migración (§10 de la spec).

## Trazabilidad AC → unidad

| AC-OPS | Unidad |
|---|---|
| 1, 2, 3, 5, 6, 7 | U1 |
| 4 | U2 |
| 8 | U5–U8 |
| 9 | U11, U12 |
| 10 | U3, U5–U8 |
| 11 | U5–U8 |
| 12 | U1 (claves), U10 (helper), U11–U13 (locks) |
| 13 | U8, U12 |
| 14 | U4 (helper), U8 (grep = 0) |
| 15, 16 | U4, U9 |
| 17 | U4 |
| 18 | U3 |
| 19 | U2, U3 |
| 20, 21 | U3 (21 además U1) |
| 22 | U14 |
| 23, 24, 25 | U15 |
| 26, 27 | U15, U19 |
| 28 | U17 |
| 29 | U11–U13 |
| 30 | U18 |
| 31 | U9 |
| 32 | U18 (mutation: deuda S4) |
| 33 | U16 |
| 34, 35, 36, 37, 38, 39 | U20 |
| 40 | U21 |
| S1, S3 | U5–U8 (`*` = D-5) |
| S2 | U6 (`*` = D-6) |
| S4 | deuda (U4) |

## Pronóstico de presupuesto (400 líneas cambiadas por commit)

| Unidad | Líneas estimadas | Unidad | Líneas estimadas |
|---|---|---|---|
| U1 | ~350 (el más ajustado) | U11 | ~140 |
| U2 | ~240 | U12 | ~155 |
| U3 | ~130 | U13 | ~150 |
| U4 | ~220 | U14 | ~140 |
| U5 | ~160 | U15 | ~110 |
| U20 | ~330 (ruta + `lib/db/purge.ts` + 5 tests) | U21 | ~230 |
| U6 | ~175 | U16 | ~30 |
| U7 | ~160 | U17 | ~200 |
| U8 | ~185 | U18 | ~180 |
| U9 | ~90 | U19 | ~10 |
| U10 | ~90 | — | — |

Riesgo de presupuesto 400 líneas: Medio
Unidades que lo superan: ninguna (U20 es la más ajustada: si pasa 400, se parte en “ruta+purge.ts” y “tests” sin cambiar el commit semántico)
¿Partir en PRs encadenados?: No

📚 Referencias cargadas: `specs/ops/{spec,design,explore}.md` · `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc` (`2c261a0a`), `constitution-fases.mdc` (`e3160314`), `sdd-workflow.mdc`, `project.mdc` · `.cursor/skills/backend-reference/references/jobs-scheduling.md`, `nextjs-reference/references/deploy-runtime.md`, `database/runtime/topology.md`, `test-infra/SKILL.md` · evidencia verificada: 4 `route.ts`, `scripts/run-entrega-tests.mjs`, `tests/{checkout/email-tick-route,entrega/tick-route,pagos/tick-auth}.test.ts`, `src/lib/errors/{codes,problem}.ts`, `src/lib/log/security-event.ts`, `src/lib/net/client-ip.ts:44`, `db/schema.sql`.
