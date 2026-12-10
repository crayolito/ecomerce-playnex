# Tasks — Antifraude (nivel A + nivel B) · enmienda cierre 2026-12-07

> Feature: `antifraude`  
> Explore/spec/design/nivel-b: en disco · Gate **sellado** 2026-12-07 · APPLY-A **cerrado** · APPLY-B **cerrado** (evidencia mutation/verify verde, commits por unidad)  
> Un solo gate SDD; **dos bloques de apply** bajo ese gate: **APPLY-A** luego **APPLY-B** (B depende de A cerrado).  
> Nivel B: **incluido**. Migración **`0006_antifraude.sql`**.

---

## Preflight

| # | Gate | Estado |
|---|---|---|
| P1 | OK DEV spec/design + `sdd-gate approve specs/antifraude` | **HECHO** sha256:5ef46ef42cb4 |
| P2 | Pagos `0005` + `order.paid` payload `{orderId,paymentId,paidAt,currency,amount}` | Verificado en cierre |
| P3 | Checkout `0004` + puerto stock; **arreglo stock post-paid / release filtrado** | **HECHO** (D-STOCK-PAID + filtro release) |
| P4 | Acceso: cablear bordes B; sobrevivir a reescritura registro Cuenta `0010` | APPLY-B |
| P5 | `playnex_test` integración | Gated |
| P6 | OK Stryker / tocar `package.json` | PENDIENTE apply |
| P7 | Fingerprint licencia+API | **Verificado** (MIT + load/get); install en APPLY-B |

**Asserts negativos:** no DevTools; no PayPal; no KYC docs; no referidos; no consumir `order.release`/Vemper; no editar tick Pagos; no editar `schema.sql` baseline a mano; no inventar umbrales seed; no stubs que fingen `paid`/refund; no scheduler en `instrumentation.ts`; no mezclar cola con fulfillment failed; no mailer inventado; no leer `exchange_rates` vigente para scoring; **no** depender de `uq_jobs_dedup` para AC-G4.

---

## Unidad 0 — Docs / aprobación

0. [x] Enmendar explore/spec/design/tasks/nivel-b/STATUS (sesión cierre 2026-12-07).  
1. [x] DEV aprueba spec + design (“todo vos” APPLY-A).  
2. [x] `sdd-gate.mjs approve specs/antifraude` (sellado 2026-12-07).

---

# APPLY-A — score, gate, tick, admin reject, DTO, eventos, purga A

> Cerrar APPLY-A completo antes de abrir APPLY-B.  
> **Bloqueante previo:** D-STOCK-PAID **cerrado** (sweep paid + release filtrado).

## Unidad A1 — Migración `0006` (núcleo A) + dominio puro

**AC:** AC-M1, AC-S1–S9 (dominio), AC-P2, AC-G4 (índice).

3. [x] `0006_antifraude.sql`: `fraud_settings` (seed enabled=false, montos NULL); `fraud_decisions` append-only + **índice único parcial terminal por `order_id`**; `antifraud_events`; grants; down limpio.  
4. [x] Regenerar `schema.sql` vía dbmate.  
5. [x] `domain/score.ts` + `decide.ts` + `toBob` + tests unitarios.  
6. [x] Contract types snapshot/signals.

**Commit sugerido:** `feat(antifraude): migracion 0006 nucleo A y dominio`

## Unidad A2 — Gate `order.paid` + fail-closed

**AC:** AC-G1–G6, AC-S7–S9, AC-P1.

7. [x] `order-signals.ts` + `assess-order.ts` + `process-order-paid.ts` (tasa congelada; hardHold stub-ready).  
8. [x] `enabled=false` → SKIPPED + release.  
9. [x] Fail-closed error/timeout/tasa → retry / `assessment_failed`.  
10. [x] Tests: idempotencia **vía índice + FOR UPDATE**, no solo dedup jobs; payload sin PII.

**Commit sugerido:** `feat(antifraude): gate order.paid fail-closed`

## Unidad A3 — Delay job + fraud-tick (cola A) + purga A

**AC:** AC-G1, AC-G5, AC-G6, AC-TCK1–TCK2, AC-P3 (parte A).

11. [x] `fraud.delay` + `process-delay.ts` con `FOR UPDATE`.  
12. [x] Route `POST /api/internal/jobs/fraud-tick`: CRON_SECRET, lock, consume `post_payment`+`fraud`; **no** fulfillment; **no** tocar tick Pagos.  
13. [x] Purga operativa A (sin tablas B si aún no existen / o no-op B).  
14. [x] Tests clock + tick lock.

**Commit sugerido:** `feat(antifraude): delay fraud-tick purga A`

## Unidad A4 — Settings + cola admin + approve/reject→refund

**AC:** AC-A1–A5, AC-GO1.

15. [x] GET/PUT settings; validación enable/thresholds; **aviso admin si enabled=false** (patrón FX_RATE_MISSING).  
16. [x] Review-queue delay|hold.  
17. [x] `approve-hold.ts` + `reject-hold.ts`: **misma TX** + `createRefund(PoolClient,…)` + stock port + `FOR UPDATE`; idempotente.  
18. [x] Authz admin + RL + tests race/idempotencia.

**Commit sugerido:** `feat(antifraude): settings cola approve reject`

## Unidad A5 — DTO cliente + eventos append-only

**AC:** AC-C1–C2, AC-P1–P2.

19. [x] Mapper «Procesando»; strip score/signals/hash.  
20. [x] Eventos append-only + forbid_mutation tests.

**Commit sugerido:** `feat(antifraude): dto procesando y eventos`

## Unidad A6 — Mutation APPLY-A + suite A

**AC:** AC-T1–T2 (subset A).

21. [x] Stryker `score`+`decide`(+toBob); sobreviviente real = ❌; equivalentes documentados.  
22. [x] Suite A verde; recibo verify prep.  

**Evidencia A6 (2026-12-07):** `npm run mutation:antifraud` → **100.00 %** (175 mutantes, 0 sobrevivientes, break 100 verde); `npm run test:antifraud` → **71/71** pass. Equivalentes neutralizados con pragma justificado en el nodo: `money.ts` (`format` scale=0 inalcanzable, `left<=right` con igualdad ya retornada, fallback de tasa no numérica → fail-closed) y `score.ts` (`ipBlocked>=0`/`true` con `ck points_* >= 0`: sumar 0 es no-op). Sin `Stryker disable` a nivel archivo.

**Commit sugerido:** `test(antifraude): stryker score decide APPLY-A`

**Cierre APPLY-A:** checklist STATUS + tests verdes + stock bloqueante resuelto.

---

## Unidad APPLY-A2 — Purga con ventana por DB (enmienda 2026-12-09)

> **Código post-cierre**: corre **solo después** del sello de esta spec (**PENDIENTE**, enmienda de cierre 2026-12-10). Sin Q- abiertas: migración y firmas definidas en `spec.md` (AC-A6/A7, AC-P3, AC-TCK1).

**AC:** AC-A6, AC-A7, AC-P3 (ventana), AC-TCK1 (purga).

- [ ] A2.1 Migración **`db/migrations/0012_fraud_settings_purge_window.sql`** (dueño antifraude, aditiva): `ALTER TABLE fraud_settings ADD COLUMN purge_window_days integer NULL CHECK (purge_window_days IS NULL OR purge_window_days > 0);` — seed `NULL` (purga no corre), `down` = `DROP COLUMN`. Up/down en `playnex_test` (gated).
- [ ] A2.2 `src/app/api/internal/jobs/fraud-tick/route.ts`: **eliminar** `purgeDaysFromEnv()` (`route.ts:19-23`) y su uso; `runFraudTick` recibe `purgeDays` leído de `fraud_settings.purge_window_days` (NULL ⇒ purga saltada con log, sin error).
- [ ] A2.3 **Eliminar** la línea `# ANTIFRAUD_PURGE_DAYS=` de `.env.example` (placeholder muerto).
- [ ] A2.4 GET/PUT settings de Antifraude: allowlist incluye `purge_window_days` (entero `> 0` o vacío ⇒ `NULL`); `audit_log` en cada cambio (AC-A7); knob visible/editable en la pantalla de settings.
- [ ] A2.5 Tests: (a) up/down `0012` en `playnex_test`; (b) purga corre con ventana cargada y se salta con `NULL`; (c) negativo: `grep -r "ANTIFRAUD_" src/ .env.example` vacío tras apply; (d) settings PUT persiste el knob (contrato Admin AC-CFG-7).
- [ ] A2.6 Mutation sobre el código modificado (`route.ts` lectura de settings / branch NULL) — sobreviviente real = ❌ (estándar AC-T2).

**Commit sugerido:** `feat(antifraude): purge window por db sin env`

---

## Unidad APPLY-A3 — Compuerta de reembolso + settings por columna (cierre 2026-12-10)

> **Código post-cierre**: corre **solo después** del sello de esta spec (a sellar por el DEV). Sin Q- abiertas: DP-1 y DP-4 quedaron **cerradas** (reutilización de la solicitud activa + lock `orders → refunds`), así que la rama entra en esta unidad.

**AC:** AC-A9 (puerto), AC-A5 (un control por columna).

- [ ] A3.1 `src/features/antifraud/domain/is-released.ts`: `isReleasedForRefund({kind, outcome})` puro con la tabla de AC-A9 (sin fila/`demora`/`retencion`/`assessment_failed`/`rejected` ⇒ `false`; `approved`/`delay_released`/`skipped`/`assessment+normal` ⇒ `true`). Unit con todas las combinaciones.- [ ] A3.2 `src/features/antifraud/adapters/order-release-port.ts`: implementa `OrderReleasePort` de Pagos; `SELECT kind, outcome FROM fraud_decisions WHERE order_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1` con el `PoolClient` recibido; **read-only**. Contract test contra la interfaz de Pagos; `no-circular` verde.
- [ ] A3.3 Cablear el adapter en el composition root de Pagos (`requestRefund` lo recibe; Pagos **no** importa `features/antifraud`). Test de integración: pedido sin decisión/demora/retención ⇒ `false`; `normal`/`skipped`/`approved`/`delay_released` ⇒ `true`.
- [ ] A3.4 Pantalla de settings de Antifraude: **un control por cada columna editable** de `fraud_settings` (inventario de AC-A5) con el texto derivado de su `CHECK`; `purge_window_days` incluido; `id`/`updated_by`/`updated_at` fuera del form. Test de contrato por `information_schema.columns` (columna editable sin control ⇒ ❌).
- [ ] A3.5 Mutation sobre `domain/is-released.ts` — sobreviviente real = ❌ (estándar AC-T2); `grep -R "process.env.*FRAUD" src/features/antifraud` vacío.
- [ ] A3.6 **`rejectHold` con solicitud activa (DP-1 cerrada, AC-A3):** `reject-hold.ts` mantiene el `SELECT … FROM orders … FOR UPDATE` **antes** de llamar a `createRefund` (lock #1) y **no** toca `refunds` ni el ledger por su cuenta: la reutilización es de `createRefund` (AC-R-22 de `specs/pagos-reembolsos`), dentro de la misma TX. Antifraude no duplica el `UPDATE` ni el asiento.
- [ ] A3.7 **Tests de integración del rechazo con solicitud previa:** ítem con `requested` de usuario ⇒ 1 sola fila `done` + 1 solo asiento `refund_credit`; con `requested` de invitado ⇒ `done` sin ledger; con `approved` ⇒ `done` sin ledger nuevo; con `done` ⇒ no-op; `audit_log refund.done` con `actor_type='system'` y job `refund:<id>:done`; dos rechazos concurrentes del mismo pedido ⇒ un solo efecto (lock `orders → refunds`).

**Commit sugerido:** `feat(antifraude): order release port y settings por columna`

---

# APPLY-B — IP, dominios, multi-cuenta, fingerprint, bordes, purga B

> **Depende de APPLY-A cerrado.**  
> Fingerprint: licencia/API ya verificadas en spec/design; install paquete aquí.

## Unidad B1 — Tablas/controles B + bordes

**AC:** AC-B1–B7, AC-S9.

23. [x] DDL B si no entró en A1: blocked ips/domains, observations, fingerprints, checkout_device_context + knobs B en settings. *(ya en `0006`)*  
24. [x] `edge-checks.ts` + `assert-registration/login/checkout-allowed`.  
25. [x] Fail-closed I/O; `ACCESS_NOT_ALLOWED`; eventos sin PII.  
26. [~] Puerto Acceso registro/login **estable** listo (`assertRegistrationAllowed` / `assertLoginAllowed`); **call-site diferido** — no hay backend Acceso en este repo (solo UI mock `auth-pages`). Sobrevive a Cuenta `0010` por diseño de puerto.  
27. [x] Contrato Checkout `assertCheckoutAllowed` cableado en `create-order.ts` (sin editar specs/checkout).

**Commit sugerido:** `feat(antifraude): controles borde nivel B`

## Unidad B2 — Fingerprint cliente + admin listas

**AC:** AC-B4–B5, AC-B7.

28. [x] Install `@fingerprintjs/fingerprintjs@5.3.0` + helper browser `monitoring:false`; allowlist/sha256 servidor en `edge-checks`.  
29. [~] Admin CRUD IP/dominios en `admin/commands` + `antifraud-actions` (server); **páginas UI admin aún no**. Señales multi-cuenta en asserts/score.

**Commit sugerido:** `feat(antifraude): fingerprint y listas admin`

## Unidad B3 — Purga B + mutation B + suite

**AC:** AC-P3, AC-T1–T3.

30. [x] Purga B en fraud-tick (observations, soft-deleted fingerprints, checkout_device_context) vía `data/purge.ts`.  
31. [x] Stryker `edge-checks` 100 % (211 killed); equivalentes documentados con pragma.  
32. [x] Suite completa A+B verde (`test:antifraud` 90/90).

**Commit sugerido:** `test(antifraude): stryker bordes B y suite`

---

## Diseño separado — stock post-paid (NO implementado en esta sesión)

> Checkout ya filtró `releaseStockForOrder` a `expired`\|`cancelled` (`paid` = no-op). Falta el resto de AC-G5.

- [x] **D-STOCK-PAID:** cerrado sin tocar CHECK/`infinity`: único release path + test sweep expire sobre `paid` con TTL vencido (`expire-paid-sweep.test.ts`). `ck_stock_reserved_ttl` impide `reserved_until=NULL` en `reserved`.
- [ ] **D-STOCK-REJECT:** reject Antifraude sobre `paid` → `cancelled` + `releaseStockForOrder` (ya permitido por filtro). Confirmar en design que el camino reject no depende de liberar mientras el pedido sigue `paid`.

## Fuera de tasks (explícito)

- Consumir `order.release` → Entrega (diferido #1).  
- Cron Dokploy `fraud-tick` → ops (diferido #2).  
- Editar specs/pagos, catalogo, acceso, checkout, cuenta → sesiones dueñas (salvo deuda orquestación documentada).  
- Filtro release post-paid → **hecho en Checkout** (sesión stock); queda D-STOCK-PAID arriba.  
- KYC / DevTools / PayPal / referidos → Won’t.

---

## Diferidos (3)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Consumir `order.release` | entrega | Ciclo Entrega |
| 2 | Cron Dokploy → `fraud-tick` | ops/deploy | Go-live cron |
| 3 | Cablear `assertRegistrationAllowed` / `assertLoginAllowed` en las rutas reales de registro/login | Cuenta (`0010`) / Acceso backend | Existencia de rutas de registro y login (hoy no hay backend Acceso; el test `call-sites-contract.test.ts` obliga a la llamada cuando aparezcan) |
