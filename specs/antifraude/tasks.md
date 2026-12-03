# Tasks — Antifraude (nivel A)

> Feature: `antifraude` · Fecha: 2026-12-03  
> Explore/spec/design: en disco · **🔔 Aprobado DEV: PENDIENTE** · Gate **sin sellar** · Apply **NO** autorizado  
> Orden: U0 → U1 `0006`+score → U2 gate worker → U3 delay → U4 admin reject/approve → U5 settings UI → U6 DTO cliente → U7 tick → U8 Stryker  
> Nivel B: **no** entra en estas tasks.

---

## Preflight

| # | Gate | Estado |
|---|---|---|
| P1 | OK DEV spec/design + `sdd-gate approve specs/antifraude` | **PENDIENTE — no sellar ahora** |
| P2 | Pagos `0005` + evento `order.paid` disponible (o harness mock de job con interfaz estable) | Documentar en apply |
| P3 | Checkout puerto `releaseStockForOrder` (o contrato tipado + adaptador real cuando exista) | Documentar |
| P4 | `playnex_test` para integración | Gated |
| P5 | OK Stryker / tocar `package.json` | PENDIENTE |
| P6 | Stakeholders Nivel B | **No bloquea** nivel A; ver STATUS |

**Asserts negativos:** no DevTools; no PayPal; no KYC docs; no referidos; no fingerprint/listas; no consumir `order.release`/Vemper; no editar `schema.sql` baseline a mano; no inventar umbrales seed; no stubs que fingen `paid`/refund; no scheduler en `instrumentation.ts`; no mezclar cola con fulfillment failed.

---

## Unidad 0 — Docs / aprobación

0. [x] Escribir explore/spec/design/tasks/nivel-b/STATUS.  
1. [ ] DEV aprueba spec + design.  
2. [ ] `sdd-gate.mjs approve specs/antifraude` (humano; **no** en esta sesión).  
3. [ ] Confirmar respuesta STATUS: ¿Nivel B? (default: no).

---

## Unidad 1 — Migración `0006` + dominio puro

**AC:** AC-M1, AC-S1–S7, AC-P2 (DDL trigger).  
**Skills:** database, mutation-testing (plan mutate set).

4. [ ] `db/migrations/0006_antifraude.sql`: `fraud_settings` + seed `enabled=false` + montos NULL; `fraud_decisions` append-only; índices; grants; índice `guest_email` IF NOT EXISTS; down limpio.  
5. [ ] Regenerar `schema.sql` vía dbmate en apply (no editar baseline a mano).  
6. [ ] `domain/score.ts` + `decide.ts` + `toBob` + tests unitarios tabla de casos (defaults, bandas, delay=0, crypto, USD+rate).  
7. [ ] Contract types `FraudSignals` / settings snapshot.

**Commit sugerido:** `feat(antifraude): migracion 0006 y puntaje puro`

---

## Unidad 2 — Gate `order.paid`

**AC:** AC-G1–G5, AC-S8, AC-P1.  
**Skills:** jobs-scheduling, test-infra, error-contract.

8. [ ] `order-signals.ts`: queries guest/user + prior/burst (excluye actual en prior).  
9. [ ] `assess-order.ts` + `process-order-paid.ts`: settings, rate FX, score, decision row, enqueue release o delay o hold.  
10. [ ] `enabled=false` → SKIPPED + release.  
11. [ ] Fail-closed: rate missing / settings broken → retry; max attempts → `assessment_failed` hold.  
12. [ ] Tests integración: idempotencia dedup, no fulfillment, payload sin PII.

**Commit sugerido:** `feat(antifraude): gate order.paid post_payment`

---

## Unidad 3 — Delay job

**AC:** AC-G1, AC-G5; race.  
**Skills:** jobs-scheduling.

13. [ ] Insert `fraud.delay` con `run_at`; worker `process-delay.ts` → `delay_released` + `order.release`.  
14. [ ] Tests clock: no release antes de `run_at`; no-op si rejected/approved.

**Commit sugerido:** `feat(antifraude): job fraud.delay`

---

## Unidad 4 — Admin cola + approve/reject

**AC:** AC-A1–A4, reject money path.  
**Skills:** error-contract, security, test-infra.

15. [ ] List review-queue (delay|hold) paginada; allowlist; **excluye** failed items / needs_attention.  
16. [ ] `approve-hold.ts` + audit + release.  
17. [ ] `reject-hold.ts`: reason required; cancel order; stock port; refund port Pagos; cancel delay job; idempotente.  
18. [ ] Authz admin + rate limit.  
19. [ ] Tests: approve vs delay race; reject un crédito; non-admin FORBIDDEN.

**Commit sugerido:** `feat(antifraude): cola admin approve reject`

---

## Unidad 5 — Settings admin

**AC:** AC-A5.  

20. [ ] GET/PUT settings — **todos** los knobs visibles.  
21. [ ] Validación enable + thresholds + bands; 422 codes.  
22. [ ] Audit before/after (sin PII).  
23. [ ] UI admin settings conformidad.

**Commit sugerido:** `feat(antifraude): settings admin editables`

---

## Unidad 6 — DTO cliente «Procesando»

**AC:** AC-C1, AC-C2.  
**Skills:** frontend-reference (índice), nextjs rol-por-archivo.

24. [ ] Mapper pedido comprador: strip score/signals; label Procesando.  
25. [ ] Tests contrato / assert negativo campos.  
26. [ ] UI cuenta/pedido: sin copy fraude.

**Commit sugerido:** `feat(antifraude): dto cliente procesando`

---

## Unidad 7 — Tick

**AC:** tick consume `post_payment` + `fraud`; no `fulfillment`.  

27. [ ] Extender tick Pagos **o** route interna documentada; CRON_SECRET; lock; presupuestos.  
28. [ ] Tests: no solapamiento; no consume fulfillment.

**Commit sugerido:** `feat(antifraude): tick post_payment y fraud`

---

## Unidad 8 — Mutation + suite

**AC:** AC-T1–T3.  
**Skills:** mutation-testing, test-infra.

29. [ ] Con P5: Stryker mutate `score.ts` + `decide.ts` (+ toBob). Mutante vivo = ❌.  
30. [ ] Suite completa verde; assert negativo Won’t.  
31. [ ] Recibo verify prep (cuando toque verify).

**Commit sugerido:** `test(antifraude): stryker score y gate`

---

## Fuera de tasks (explícito)

- Consumir `order.release` → Entrega.  
- Nivel B → `nivel-b.md` tras OK.  
- Renumerar `0006` → al apply si choca.  
- Dokploy cron wiring → OPS humano.  
- Enmendar specs/pagos o checkout → sesiones dueñas.

---

## Skills por unidad

| U | Skills |
|---|---|
| U1 | database, mutation-testing |
| U2 | jobs-scheduling, test-infra, error-contract |
| U3 | jobs-scheduling |
| U4 | error-contract, security, test-infra |
| U5 | error-contract, frontend-reference |
| U6 | frontend-reference, nextjs rol-por-archivo |
| U7 | jobs-scheduling |
| U8 | mutation-testing, test-infra |

---

📚 Referencias cargadas: [specs/antifraude/{explore,spec,design}.md, constitution Testing, database, jobs-scheduling, data-safety, mutation-testing, error-contract, test-infra, nextjs-reference]
