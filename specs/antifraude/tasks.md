# Tasks — Antifraude (nivel A + nivel B)

> Feature: `antifraude` · Fecha: 2026-12-03 (enmienda)  
> Explore/spec/design/nivel-b: en disco · **🔔 Aprobado DEV: PENDIENTE** · Gate **sin sellar** · Apply **NO** autorizado  
> Orden: U0 → U1 `0006`+domain → U2 gate → U3 delay → U4 bordes B → U5 admin → U6 settings/listas → U7 DTO → U8 fraud-tick+purga → U9 Stryker  
> Nivel B: **incluido** (no condicional).

---

## Preflight

| # | Gate | Estado |
|---|---|---|
| P1 | OK DEV spec/design + `sdd-gate approve specs/antifraude` | **PENDIENTE — no sellar ahora** |
| P2 | Pagos `0005` + evento `order.paid` (interfaz estable) | Documentar en apply |
| P3 | Checkout `0004`: `orders.fx_rate_to_bob` congelada + puerto stock + llama `assertCheckoutAllowed` | Contrato |
| P4 | Acceso: cablear `assertRegistrationAllowed` / `assertLoginAllowed` | Apply (no reescribir specs/acceso) |
| P5 | `playnex_test` integración | Gated |
| P6 | OK Stryker / tocar `package.json` | PENDIENTE apply |
| P7 | Verificar `@fingerprintjs/fingerprintjs` (o API real) antes de install | Apply; sin stub |

**Asserts negativos:** no DevTools; no PayPal; no KYC docs; no referidos; no consumir `order.release`/Vemper; no editar tick Pagos; no editar `schema.sql` baseline a mano; no inventar umbrales seed; no stubs que fingen `paid`/refund; no scheduler en `instrumentation.ts`; no mezclar cola con fulfillment failed; no mailer inventado; no leer `exchange_rates` vigente para scoring.

---

## Unidad 0 — Docs / aprobación

0. [x] Enmendar explore/spec/design/tasks/nivel-b/STATUS (esta sesión).  
1. [ ] DEV aprueba spec + design.  
2. [ ] `sdd-gate.mjs approve specs/antifraude` (humano; **no** en esta sesión).

---

## Unidad 1 — Migración `0006` + dominio puro

**AC:** AC-M1, AC-S1–S9 (dominio), AC-P2 (DDL).  
**Skills:** database, mutation-testing (plan mutate set).

3. [ ] `db/migrations/0006_antifraude.sql`: `fraud_settings` (A+B knobs, seed enabled=false, montos NULL, toggles B off, caps 3/1); `fraud_decisions` append-only; tablas B (blocked ips/domains, observations, fingerprints, checkout_device_context, antifraud_events); índices; grants DELETE solo operativas; índice guest_email IF NOT EXISTS; down limpio sin cascade historial.  
4. [ ] Regenerar `schema.sql` vía dbmate en apply.  
5. [ ] `domain/score.ts` + `decide.ts` + `edge-checks.ts` + `toBob` + tests unitarios (defaults, bandas, delay=0, crypto, USD+tasa congelada, hardHold B, fail inputs).  
6. [ ] Contract types snapshot/signals.

**Commit sugerido:** `feat(antifraude): migracion 0006 y dominio A+B`

---

## Unidad 2 — Gate `order.paid` + fail-closed

**AC:** AC-G1–G6, AC-S7–S9, AC-P1.  
**Skills:** jobs-scheduling, test-infra, error-contract.

7. [ ] `order-signals.ts`: queries guest/user + prior/burst + hardHold desde IP/dominio/contexto fingerprint.  
8. [ ] `assess-order.ts` + `process-order-paid.ts`: settings, **tasa congelada del order**, score, decisión, enqueue release/delay/hold.  
9. [ ] `enabled=false` → SKIPPED + release.  
10. [ ] Fail-closed: error/timeout/tasa ausente → retry; max → `assessment_failed` hold + audit/log; reintento no libera.  
11. [ ] Tests integración: idempotencia, no fulfillment, payload sin PII, hardHold B.

**Commit sugerido:** `feat(antifraude): gate order.paid fail-closed`

---

## Unidad 3 — Delay job

**AC:** AC-G1, AC-G5, AC-G6.  
**Skills:** jobs-scheduling.

12. [ ] Insert `fraud.delay` con `run_at`; worker `process-delay.ts` → `delay_released` + `order.release`.  
13. [ ] Tests clock: no release antes de `run_at`; no-op si rejected/approved/`assessment_failed`.

**Commit sugerido:** `feat(antifraude): job fraud.delay`

---

## Unidad 4 — Bordes nivel B (puertos)

**AC:** AC-B1–B6.  
**Skills:** error-contract, security, test-infra.

14. [ ] `assert-registration-allowed.ts` + observación IP + fingerprint upsert.  
15. [ ] `assert-login-allowed.ts` (IP + fingerprint; sin dominio/multi-IP).  
16. [ ] `assert-checkout-allowed.ts` (guest vs cuenta) + persist `checkout_device_context`.  
17. [ ] Fail-closed I/O en bordes; code `ACCESS_NOT_ALLOWED`; eventos append-only sin PII.  
18. [ ] Rate limit reuso Acceso; tests reloj inyectable.  
19. [ ] Cablear llamadas desde Acceso registro/login y documentar contrato Checkout (sin editar specs ajenos).  
20. [ ] Fingerprint header allowlist + sha256; P7 verificar paquete cliente antes de UI.

**Commit sugerido:** `feat(antifraude): controles borde nivel B`

---

## Unidad 5 — Admin cola + approve/reject

**AC:** AC-A1–A4.  
**Skills:** error-contract, security, test-infra.

21. [ ] Review-queue delay|hold (incl. assessment_failed); excluye failed/needs_attention.  
22. [ ] `approve-hold.ts` + audit + release.  
23. [ ] `reject-hold.ts`: reason; cancel; stock port; refund Pagos (user→wallet BOB con `orders.fx_rate_to_bob`; guest→`original_method` manual sin ledger + alerta admin); cancel delay; idempotente.
24. [ ] Authz admin + rate limit.
25. [ ] Tests: race approve vs delay; un crédito (user); guest sin ledger + mark-done; FORBIDDEN.

**Commit sugerido:** `feat(antifraude): cola admin approve reject`

---

## Unidad 6 — Settings + listas B UI

**AC:** AC-A5, AC-B7.  

26. [ ] GET/PUT settings — knobs A+B visibles; validación enable/thresholds/bands; 422.  
27. [ ] CRUD blocked IPs / domains + audit + RL.  
28. [ ] Señales multi-cuenta / IP groups (allowlist admin).  
29. [ ] UI conformidad tokens.

**Commit sugerido:** `feat(antifraude): settings y listas admin`

---

## Unidad 7 — DTO cliente «Procesando»

**AC:** AC-C1, AC-C2.  
**Skills:** frontend-reference (índice), nextjs rol-por-archivo.

30. [ ] Mapper pedido: strip score/signals/releaseAt/hash; label Procesando.  
31. [ ] Tests contrato / assert negativo.  
32. [ ] UI cuenta/pedido: sin copy fraude.

**Commit sugerido:** `feat(antifraude): dto cliente procesando`

---

## Unidad 8 — `fraud-tick` + purga

**AC:** AC-TCK1–TCK2, AC-P3.  
**Skills:** jobs-scheduling, data-safety.

33. [ ] Route `POST /api/internal/jobs/fraud-tick`: CRON_SECRET, lock, consume `post_payment`+`fraud`, no fulfillment.  
34. [ ] Purga operativa lote: observations fuera ventana; fingerprints soft-deleted; checkout_device_context terminal/expired.  
35. [ ] Tests: no solapamiento; presupuesto; purga; tick Pagos intacto.  
36. [ ] Documentar diferido #2: cron Dokploy (ops).

**Commit sugerido:** `feat(antifraude): fraud-tick y purga`

---

## Unidad 9 — Mutation + suite

**AC:** AC-T1–T3.  
**Skills:** mutation-testing, test-infra.

37. [ ] Con P6: Stryker mutate `score.ts` + `decide.ts` + `edge-checks.ts` (+ toBob). Mutante vivo = ❌.  
38. [ ] Suite completa verde; assert negativo Won’t.  
39. [ ] Recibo verify prep (cuando toque verify).

**Commit sugerido:** `test(antifraude): stryker score gate y bordes`

---

## Fuera de tasks (explícito)

- Consumir `order.release` → Entrega (diferido #1).  
- Cron Dokploy `fraud-tick` → ops (diferido #2).  
- Editar specs/pagos, catalogo, acceso, checkout → sesiones dueñas.  
- KYC docs / DevTools / PayPal / referidos → Won’t.

---

## Skills por unidad

| Unidad | Skills |
|---|---|
| U1 | database, mutation-testing |
| U2–U3 | jobs-scheduling, test-infra, error-contract |
| U4 | error-contract, security, test-infra |
| U5–U6 | error-contract, security, frontend-reference |
| U7 | frontend-reference, nextjs-reference |
| U8 | jobs-scheduling, data-safety |
| U9 | mutation-testing, test-infra |

---

## Diferidos (2)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Consumir `order.release` | entrega | Ciclo Entrega |
| 2 | Cron Dokploy → `fraud-tick` | ops/deploy | Go-live cron |
