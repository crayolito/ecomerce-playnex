# Tasks — Ops: scheduler único de ticks

> Fase `sdd-tasks` · actualizado 2026-12-11 · rama `spec/ops-cron` · Entrada: `specs/ops/{spec,design,explore}.md`. **Decisiones DEV cerradas** (D-1…D-11), D-5/D-6 incluidas: **25 unidades**, con `purge-tick`, los tests de `runFulfillmentTick` y los 2 ticks de proveedores.
> Riesgo **ALTO**: el diff no cambia dominio, **activa** `order.paid → antifraude → release → entrega` + poll de pagos/reembolsos + creación de órdenes en proveedor. Plan escalonado P0…P5 = `design.md` §6.

## Reglas del ciclo de implementación

- Una unidad = un commit, verde y revertible sola. `apply` implementa; el dev commitea **una** antes de la siguiente (`npm run sdd:verify` en verde).
- Tests **en la misma unidad** (constitución → Testing): contrato y concurrencia son nivel 3; BD real solo Docker local `127.0.0.1:5433`/`playnex_test` (`docs/pg-test-local.md`). **QA = PROD prohibido**; mocks de producción prohibidos en lock/concurrencia/e2e.
- Cero migraciones, `CREATE`/`ALTER`/`CREATE OR REPLACE FUNCTION`, `tick_runs` o scheduler in-process (`instrumentation.ts`/`setInterval`/`node-cron`).
- `purge-tick` (U20) **borra datos**: la unidad implementa y testea, pero **no** activa nada; la primera corrida real es del DEV con dry-run + dump (spec §6.3, P4.5).
- Secretos: nunca en repo, docs, tests ni logs. El registro guarda el **esquema** (`bearer:cron_secret`), no el valor.
- Frenos de activación: **todo** el diff va en el deploy **P0 con cero jobs**; ninguna unidad se activa. U11/U12 (locks) y U14 (línea por corrida) deben estar desplegadas **antes** de P1; P2/P3/P4 esperan la verificación del paso anterior (`design.md` §6).
- **R-2:** U10 toca `src/features/entrega/infra/advisory-lock.ts` (~6 líneas, cero cambio de comportamiento). Si el dev lo rechaza: copiar el helper a `lib/db` y anotar la duplicación como deuda.
- `*` **ya no aplica:** D-5 y D-6 están cerradas (2026-12-10), así que el 503/401 unificado y `fraud → {skipped:"locked"}` entran en este ciclo sin condición. D-10 (purga 1/día) y D-11 (proveedores) también cerradas.
- **Dokploy:** ninguna unidad crea/edita jobs. La activación (U19) y los cambios en Dokploy se ejecutan en la fase final, **con OK del DEV por acción**.

## Unidad 1 — Registro canónico, puro, con tests de integridad

- `src/lib/ops/tick-registry.ts` (a crear) · `scripts/run-ops-tests.mjs` (a crear) · `tests/ops/tick-registry.test.mjs` (a crear) · `package.json` (`test:ops`).
- AC-OPS1, 2, 3, 5, 6, 7, 12 (claves únicas), 21, 41 (datos). **7 `active`** (los 4 de drenaje + `purge-tick` + `provider-sync` + `provider-tick`) y **0 `reserved`**; `purge-tick` con `batchLimit:[]` + `batchMode:"retention-window"`, clave **4249001**; los 2 de proveedores con `scope:"per-provider"`, `providerParam`, `rateCap` (solo tick) y `queryBudget:"bounded-by-batch"`. Verifica: `npm run test:ops` (IM-1…IM-8, constantes por regex, `reserved.length === 0`) y `rg "process\.env|CRON_SECRET|features/" src/lib/ops` = vacío.
- Commit: `feat(ops): registrar los 7 ticks (incluye proveedores) con tests de integridad`

## Unidad 2 — Config y doc derivadas del registro

- `scripts/ops-tick-config.mjs` (a crear) · `docs/ops/ticks.md` (a crear) · `tests/ops/tick-derivations.test.mjs` (a crear).
- AC-OPS4, 18 (expansión). Verifica: `node scripts/ops-tick-config.mjs` = **7 líneas JSONL** con las 8 llaves fijas (+`providerParam` en las 2 de proveedores), orden por `id`; la doc explica el fan-out por proveedor; `npm run test:ops` (doc ↔ registro, sin ruta de más ni de menos).
- Commit: `feat(ops): derivar la config del scheduler y la doc del registro`

## Unidad 3 — Contrato de disparo: R1…R9 y anti-drift

- `docs/ops/scheduler.md` (a crear) · modo `--check` en `scripts/ops-tick-config.mjs` · `tests/ops/scheduler-drift.test.mjs` (a crear).
- AC-OPS10, 18, 19, 20, 21. Verifica: `node scripts/ops-tick-config.mjs --check` exit 0; `npm run test:ops` (ruta/cadencia/timeout divergentes ⇒ rojo). Las 3 opciones de §3.1 se documentan y se deja asentado que D-1 eligió **(a)**; se agrega la expansión por proveedor.
- Commit: `docs(ops): fijar R1…R9, la tabla status→acción y las opciones de disparo`

## Unidad 4 — Extender el gate único de auth y ventana de doble secreto

- `src/lib/auth/cron-auth.ts` (**extender**, no crear otro) · `src/lib/errors/codes.ts` (`INTERNAL_TICK_NOT_CONFIGURED` 503) · `.env.example` (ambas vars comentadas, sin valor) · `tests/ops/cron-secret.test.ts` (a crear).
- AC-OPS14 (implementación), 15, 16 (env + 4 pasos), 17. Verifica: `npm run test:ops` — matchea primario/previo, previo vacío deshabilitado, largo distinto ⇒ `false` sin throw, `trim()`, `not_configured` ⇒ 503, spy del sink con IP+ruta+timestamp y sin token.
- Commit: `feat(ops): extender cron-auth con doble secreto y 503 de configuración`

## Unidad 5 — email-tick: contrato congelado (auth ya migrada)

- `src/app/api/internal/jobs/email-tick/route.ts` · `tests/ops/email-tick.contract.test.ts` (a crear).
- AC-OPS8, 11, 14, S1, S3. **No hay que migrar auth**: ya usa `requireCronBearer` y `internalFailure` (500). La unidad congela el set exacto de llaves de `{ data }` y el 500 `INTERNAL_ERROR` con `correlationId`. Verifica: `npm run test:ops` + `npm run test:checkout`.
- Commit: `test(ops): congelar el contrato de email-tick`

## Unidad 6 — fraud-tick: caracterización + 401 unificado (⚠️ flujo EN SCOPE)

- `src/app/api/internal/jobs/fraud-tick/route.ts` · `tests/ops/fraud-tick.contract.test.ts` (a crear).
- AC-OPS8, 10, 11, 14, S1, S2, S3. **Orden interno:** primero el test (caracteriza `data.locked=false`), después el cambio (quitar `UNAUTHENTICATED` y pasar a `{skipped:"locked"}`). `purgeDaysFromEnv`/`ANTIFRAUD_PURGE_DAYS` **no se tocan** (deuda #4). Verifica: `npm run test:ops` + `npm run test:antifraud`.
- Commit: `refactor(ops): alinear fraud-tick al 401 y al skipped-locked`

## Unidad 7 — fulfillment-tick: contrato congelado (auth ya migrada)

- `src/app/api/internal/jobs/fulfillment-tick/route.ts` · `tests/ops/fulfillment-tick.contract.test.ts` (a crear).
- AC-OPS8, 10, 11, 14, S1, S3. Conserva `{ skipped: "locked" }` como forma canónica y **no toca** `src/features/entrega/**`. Verifica: `npm run test:ops` + `npm run test:entrega`.
- Commit: `test(ops): congelar el contrato de fulfillment-tick`

## Unidad 8 — pagos-tick: 401 unificado y sweep intacto (⚠️ flujo EN SCOPE)

- `src/app/api/cron/pagos-tick/route.ts` · `tests/ops/pagos-tick.contract.test.ts` (a crear).
- AC-OPS8, 10, 11, 13, 14, S1, S3. El test afirma `sweepExpireJobs` **antes** de `pollPendingBinancePayments`; moverlo es prohibido (memoria #326). Cambio: quitar `UNAUTHENTICATED` (401 `INTERNAL_TICK_UNAUTHORIZED`). Verifica: `npm run test:ops` + `npm run test:pagos` + `rg "timingSafeEqual" src/app/api` = 0 (cierra AC-OPS14 junto con U22).
- Commit: `refactor(ops): alinear pagos-tick al 401 unificado sin mover el sweep`

## Unidad 9 — Rotación end-to-end contra las 7 rutas

- `tests/ops/cron-rotation.test.ts` (a crear).
- AC-OPS15, 16, 31. Verifica: `npm run test:ops` — primario+previo ⇒ 200 en las **7**; solo previo ⇒ 401; sin `CRON_SECRET` ⇒ **503**; el scheduler se simula por `fetch` al handler.
- Commit: `test(ops): probar la ventana de rotación contra los 7 ticks`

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

## Unidad 13 — Carrera real N=2 en los ticks (incluye proveedores)

- `tests/ops/tick-overlap.test.ts` (a crear).
- AC-OPS12, 29. Dos corridas en paralelo sobre BD real con la **misma** `dedup_key` (`order.paid:<id>`, `refund:<id>:done`): un solo efecto por ítem; en `fraud`/`fulfillment` carrera real, no “lock pre-tomado”. Para proveedores: dos corridas del **mismo** proveedor ⇒ una crea, la otra `skipped`; dos proveedores distintos ⇒ ambas avanzan. Verifica: `npm run test:ops`.
- Commit: `test(ops): probar la carrera real de los ticks sobre BD real`

## Unidad 14 — Una línea `tick.*` por corrida en los 7 handlers

- Los 7 `route.ts` (U5–U8 + U22 + `purge-tick`) · `tests/ops/tick-observability.test.ts` (a crear).
- AC-OPS22 (y el `correlationId` de `fraud`/`pagos`). Se emite en el **handler**; los logs internos de `tick.ts` no se tocan. `counters` = `{ data }` o `{}`; sin PII ni secretos. Verifica: `npm run test:ops` (spy de consola, exactamente una línea por corrida) + suites de las features.
- Commit: `feat(ops): emitir tick.finished/tick.failed por corrida`

## Unidad 15 — Docs de operación: heartbeat y runbook

- `docs/ops/heartbeat.md` (a crear) · `docs/ops/runbook-ticks.md` (a crear) · `tests/ops/heartbeat.test.mjs` (a crear).
- AC-OPS23, 24, 25, 26, 27, **43**. Test: columnas de `db/schema.sql:497-515` y `878-947`, `maxSilenceMinutes = 2 × cadence`, colas/tablas citadas ⊆ `heartbeat.signals` de ticks `active`, `tick_runs` declarada **diferida** con disparador, y las consultas de proveedores (`provider_orders`/`provider_sync_runs` + “habilitado sin job”). Runbook por `rg` (orden de activación, inverso al parar, prohibición de `UPDATE` sobre `jobs`, expansión por proveedor).
- Commit: `docs(ops): documentar el heartbeat y el runbook de arranque/parada`

## Unidad 16 — Señal de gate para `app/api/internal`

- `.cursor/sdd.paths.json` (`specRequired.paths` += `**/app/api/internal/**`) · `tests/ops/gate-signals.test.mjs` (a crear).
- AC-OPS33. Verifica: `npm run test:ops` (el JSON contiene el glob y ningún glob nuevo tiene <2 segmentos literales). Opcional, no exigido: listar `scripts/run-ops-tests.mjs` junto a los otros runners.
- Commit: `chore(ops): agregar la señal de spec para app/api/internal`

## Unidad 17 — Presupuesto por tick con V = 500 ítems

- `tests/ops/tick-budget.test.ts` (a crear) · `tests/ops/fixtures/tick-volume.ts` (a crear).
- AC-OPS28. Contador de queries y reloj de pared por corrida: **≤ 20 queries**, **≤ 30 s** (≤ 25 s fulfillment y proveedores), procesamiento acotado al `batchLimit`; `pagos-tick` mide expire + poll juntos. Si excede: **hallazgo**, no se relaja el techo. Verifica: `npm run test:ops`.
- Commit: `test(ops): medir 20 queries y 30 s por corrida con 500 ítems`

## Unidad 18 — E2E del pipeline y suite nivel 3

- `tests/ops/pipeline-e2e.test.ts` (a crear).
- AC-OPS30, 32. `order.paid → fraud-tick → order.release → fulfillment-tick → delivery` con una corrida solapada en el medio: **un** release, **una** entrega. Verifica: `npm run test:ops && npm run test:antifraud && npm run test:entrega && npm run test:pagos && npm run test:checkout`.
- Commit: `test(ops): cubrir order.paid→release→delivery con corrida solapada`

## Unidad 19 — Activación P0…P5 (operativa, sin diff de código)

- No escribe código ni rutas: ejecuta `design.md` §6 en el VPS (Dokploy/host) y anota en `docs/ops/runbook-ticks.md` qué opción se usó y dónde vive su config (D-1, D-4, D-7, D-8). **Cada cambio en Dokploy requiere OK explícito del DEV por acción**; el agente no crea/edita jobs por iniciativa.
- Cierra AC-OPS18–21 en producción, D-9 y la activación de D-11 (P4.6: `provider-sync` 15 min + `provider-tick` 1 min por proveedor). Verifica: P0 `curl` 401/503/200 con ceros + suite verde + baseline `jobs` y `provider_orders`; P1…P4 tres cadencias con `tick.finished ok` antes de pasar al siguiente; P4.5 purga con dump; P4.6 dos cadencias de sync `ok` y tick con `claimed>0` cuando hay backlog; P5 rotación probada y alerta disparando. Reversión = desactivar el job (no se des-expira, no se des-envía, la orden del proveedor no se borra).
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

## Unidad 22 — Proveedores: gate de auth, 500 tipado y `?provider=`

- `src/app/api/internal/jobs/provider-sync/route.ts` · `src/app/api/internal/jobs/provider-tick/route.ts` · `tests/ops/provider-routes.test.ts` (a crear).
- AC-OPS42, 45. Borra el `secretsEqual` local y usa `requireCronBearer` (401/503); `catch` desconocido ⇒ 500 `INTERNAL_ERROR` (no `FORBIDDEN`); `maxDuration = 30` en sync (hoy 60). Lee `?provider=` con regex, lo valida contra `provider_accounts`, lo propaga a `runProviderSync`/`runProviderTick`; ausente ⇒ default `zonamovie`; desconocido ⇒ `422 VALIDATION_ERROR` sin ejecutar trabajo. Verifica: `npm run test:ops` + `npm run test:vemper`; `rg "timingSafeEqual" src/app/api` = 0.
- Commit: `feat(ops): unificar auth y provider param en las rutas de proveedores`

## Unidad 23 — Proveedores: respaldo reclamable (el kick viene de `feat/vemper-apply`)

- `src/features/entrega/data/provider-orders.ts` (`insertProviderIntent`: `next_retry_at = now()`) · `tests/ops/provider-kick.test.ts` (a crear).
- AC-OPS44. **No se reimplementa el kick** (vive en `feat/vemper-apply`, d4b3fb7) ni se toca `src/features/entrega/infra/**`. Este ciclo cierra el hueco del respaldo: el intent queda reclamable por el tick periódico. Si la rama está mergeada, se corre también el test de integración del kick (una vez, idempotente, fallo no rompe release). Verifica: `npm run test:ops` + `npm run test:entrega` — (a) intent sin kick sigue reclamable (`claimDueForRetry` lo ve); (b) si hay kick, lock tomado ⇒ skip; (c) kick fallido ⇒ release intacta.
- Commit: `fix(entrega): dejar reclamable el intent de proveedor desde el alta`

## Unidad 24 — Proveedores: ráfaga 100, ritmo y caída

- `tests/ops/provider-burst.test.ts` (a crear, BD real) · fixture de 100 intents.
- AC-OPS46. 100 intents ⇒ 2 corridas de 50 sin pérdida ni duplicado; `max_orders_per_minute` recorta el lote efectivo; breaker abierto ⇒ **una** sonda por corrida, no 50 llamadas; edad máxima ⇒ `requires_action` (0015) sin borrar. **Dependencia declarada:** si `0015` no está mergeada, el test se marca `skip` con la razón y se registra la deuda R-9; no se inventa la columna. Verifica: `npm run test:ops` + `npm run test:vemper`.
- Commit: `test(ops): cubrir ráfaga de 100, tope de ritmo y proveedor caído`

## Unidad 25 — Proveedores: contrato observable congelado

- `tests/ops/provider-contract.test.ts` (a crear).
- AC-OPS8, 41 (formas). Afirma exacto `{ data: SyncResult }` / `{ skipped: "in_progress" }` / `{ data: { status:"failed" } }` en sync, y `{ data: ProviderTickResult }` / `{ skipped: "locked" }` en tick; `reserved.length === 0` y `successShape` del registro == llaves reales. Verifica: `npm run test:ops`.
- Commit: `test(ops): congelar el contrato de los ticks de proveedores`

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
| 1, 2, 3, 5, 6, 7, 41 | U1 |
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
| 41 | U1, U25 |
| 42 | U22 |
| 43 | U15 |
| 44 | U23 |
| 45 | U22 |
| 46 | U24 |
| S1, S3 | U5–U8, U22 |
| S2 | U6 |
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
| U10 | ~90 | U22 | ~180 |
| U21 | ~230 | U23 | ~120 |
| U24 | ~170 | U25 | ~90 |

Riesgo de presupuesto 400 líneas: Medio
Unidades que lo superan: ninguna (U20 es la más ajustada: si pasa 400, se parte en “ruta+purge.ts” y “tests” sin cambiar el commit semántico)
¿Partir en PRs encadenados?: No

📚 Referencias cargadas: `specs/ops/{spec,design,explore}.md` · `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc` (`2c261a0a`), `constitution-fases.mdc` (`e3160314`), `sdd-workflow.mdc`, `project.mdc` · `.cursor/skills/backend-reference/references/jobs-scheduling.md`, `nextjs-reference/references/deploy-runtime.md`, `database/runtime/topology.md`, `test-infra/SKILL.md` · evidencia verificada: 4 `route.ts`, `scripts/run-entrega-tests.mjs`, `tests/{checkout/email-tick-route,entrega/tick-route,pagos/tick-auth}.test.ts`, `src/lib/errors/{codes,problem}.ts`, `src/lib/log/security-event.ts`, `src/lib/net/client-ip.ts:44`, `db/schema.sql`.
