# Tasks — Pagos y billetera

> Feature: `pagos` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03  
> Explore: `specs/pagos/explore.md` (riesgo **ALTO**)  
> Spec: `specs/pagos/spec.md` (**🔔 Aprobado por DEV: PENDIENTE**)  
> Design: `specs/pagos/design.md` (**🔔 Aprobado por DEV: PENDIENTE**)  
> Propose: embebido en design §Enfoque.  
>
> **Orden de slices:** U0 preflight → U1 `0004`+money/idempotency → U2 wallet+expire+job → U3 refunds+admin → U4 UI → U5 tick/retención → U6 Stryker+suite → U7 adapters (gated Q1–Q3).  
> **Apply: NO autorizado** hasta approve DEV + `sdd-gate.mjs approve specs/pagos`.

**Artefactos en disco:** `explore.md` ✅ · `spec.md` ✅ · `design.md` ✅ · `tasks.md` ✅ · `STATUS.md` ✅

---

## Preflight apply (gates — NO negociables)

| # | Gate | Estado |
|---|---|---|
| P1 | OK DEV spec/design/tasks + `sdd-gate.mjs approve specs/pagos` | **PENDIENTE** |
| P2 | Respuestas Q1–Q3 (spec) antes de U7 adapters | **PENDIENTE** (U1–U6 pueden avanzar con externos off) |
| P3 | `playnex_test` OPS/túnel para integración PG | Gated como Acceso/Base |
| P4 | **No** tocar `.cursor/` / Dokploy / editar `0001`/`0002` / inventar `0003` | Assert negativo |
| P5 | OK DEV para instalar Stryker (`package.json`) en U6 | **PENDIENTE** |
| P6 | Credenciales proveedor solo en env/Dokploy — nunca en repo | Siempre |

**Asserts negativos globales:**

- No stubs/mocks de producción de Binance/QR.  
- No PayPal en runtime.  
- No consumir `fulfillment` / Vemper / chat.  
- No crear pedidos / stock.  
- No HTTP `admin_adjustment` / recarga.  
- No scheduler en `instrumentation.ts`.  
- No `--no-verify` / secretos en logs.  
- No cascade/delete de `orders`/`payments`/`wallet_ledger`/`audit_log`.

---

## Unidad 0 — Docs / contrato sellado

**Deps:** —  
**Skills:** pipeline SDD.  
**Pronóstico:** solo specs (esta sesión).

0. [x] Escribir `explore.md`, `spec.md`, `design.md`, `tasks.md`, `STATUS.md` en `specs/pagos/`.  
1. [ ] **DEV** aprueba spec + design (checkpoints).  
2. [ ] `sdd-gate.mjs approve specs/pagos` (humano).  
3. [ ] Si hace falta glob en `sdd.paths.json`: sesión tooling aparte (no en apply pagos sin OK).

**Verificación:** artefactos en disco; STATUS actualizado.

---

## Unidad 1 — Migración `0004` + núcleos puros

**Flujos:** DDL + money/idempotency.  
**AC:** AC-C1, AC-C2, bases AC-T2/T3.  
**Deps:** P1.  
**Skills:** `database/SKILL.md`, `mutation-testing` (plan mutate), constitución Testing.  
**Pronóstico líneas:** ~200–350.

4. [ ] Crear `db/migrations/0004_pagos.sql` (up/down) con índices `uq_payments_one_open` y `uq_ledger_one_reversal_per_payment`.  
5. [ ] Tras migrate en test: regenerar `schema.sql` vía dbmate según skill (no editar baseline a mano).  
6. [ ] `features/payments/money.ts`: compare `numeric`/string BOB; `bobToCentavos` / inverso; tests.  
7. [ ] `features/payments/idempotency.ts`: keys `pay:`, `refund:`; decide replay; tests.  
8. [ ] Extender `codes.ts` + titles pagos/wallet/refund/webhook (sin romper Acceso).

**Commit sugerido:** `feat(pagos): migracion 0004 y nucleos money idempotency`

---

## Unidad 2 — Wallet pay + expire + enqueue job

**Flujos:** TX-WalletPay, TX-Expire, job `order.paid`.  
**AC:** AC-P1 (wallet), AC-P2, AC-P3, AC-W5, AC-E1.  
**Deps:** U1.  
**Skills:** database, test-infra, jobs-scheduling, error-contract.  
**Pronóstico:** ~400–700.

9. [ ] `data.ts`: repos payments/orders/wallets/jobs (allowlist columnas).  
10. [ ] `use-cases.ts`: `payWithWallet` (TX design); reject guest.  
11. [ ] `use-cases.ts`: `expireOrder` / expire open payments (clock inyectable).  
12. [ ] Encolar job contrato exacto design al paid.  
13. [ ] Actions/route create+get mínimos para wallet path + rate limit.  
14. [ ] Tests nivel 3: happy wallet, insufficient, carrera doble gasto (BD), expire clock, job dedup.

**Commit sugerido:** `feat(pagos): cobro billetera atomico y expiracion`

---

## Unidad 3 — Reembolsos + admin acción + ledger UI data

**Flujos:** late/mismatch refund, admin original_method, lectura billetera.  
**AC:** AC-E2, AC-W3 (path refund), AC-R1–R3.  
**Deps:** U2.  
**Skills:** data-safety, error-contract, security (audit).  
**Pronóstico:** ~350–600.

15. [ ] TX-Refund wallet + original_method requested.  
16. [ ] `purchase_reversal` path (solo si debit sin paid) + unique.  
17. [ ] Admin action `completeOriginalMethodRefund` + `audit_log` + authz admin.  
18. [ ] Data layer lectura ledger paginado + balance header.  
19. [ ] Tests: un crédito por refund; late payment; mismatch; admin audit.

**Commit sugerido:** `feat(pagos): reembolsos ledger y accion admin`

---

## Unidad 4 — UI `/checkout/pago` + QR + billetera (conformidad)

**Flujos:** UI datos reales.  
**AC:** AC-U1–U3, AC-R3 UI.  
**Deps:** U2 (wallet); métodos externos pueden estar off.  
**Skills:** frontend-reference conformidad, nextjs estructura, anti hex.  
**Pronóstico:** ~300–500.

20. [ ] Pages RSC cargan métodos `is_enabled` + order snapshot (fixture/pedido real cuando Checkout exista; hasta entonces harness de pedido de test).  
21. [ ] Remover PayPal del runtime; mapear codes schema.  
22. [ ] CTA crea pago; QR view `expiresAt` server + centavos helper.  
23. [ ] `/cuenta/billetera` + header saldo desde BD.  
24. [ ] Errores UI vía catálogo codes (no raw).  
25. [ ] Browser verify conformidad tokens + flujos empty methods / wallet only.

**Nota:** Sin pedido real de Checkout, usar pedidos insertados en `playnex_test` / seed de test **único** en fixtures — no inventar segunda fuente de productos.

**Commit sugerido:** `feat(pagos): cablear checkout pago y billetera a datos reales`

---

## Unidad 5 — Tick jobs + poll skeleton + retención

**Flujos:** tick, poll schedule, retención raw_body.  
**AC:** AC-J1–J3.  
**Deps:** U2.  
**Skills:** jobs-scheduling, data-safety, deploy-runtime (no instrumentation cron).  
**Pronóstico:** ~250–400.

26. [ ] `POST /api/internal/jobs/tick` + `CRON_SECRET` timingSafeEqual.  
27. [ ] Worker: expire due; run due `payments.poll` (no-op query hasta U7); retención 90d raw_body; cleanup jobs done (gated backup).  
28. [ ] Lock sin solapamiento + presupuesto queries.  
29. [ ] Documentar en STATUS el cron Dokploy para DEV (no configurar desde agente).  
30. [ ] Tests tick auth, lock, retención con clock.

**Commit sugerido:** `feat(pagos): tick interno poll y retencion webhook`

---

## Unidad 6 — Suite cierre + mutation testing

**Flujos:** AC-T1–T3, verify prep.  
**Deps:** U1–U5; P5.  
**Skills:** `mutation-testing/SKILL.md`, test-infra.  
**Pronóstico:** ~150–300 + config.

31. [ ] Con P5: instalar Stryker + command/runner adecuado; `mutate` solo money/idempotency/webhook-verify/debit decide.  
32. [ ] Script npm `test:pagos` / wire `test:unit` o doc exacta.  
33. [ ] Correr suite; evidencia en verify futuro.  
34. [ ] Correr `npx stryker run …`; mutantes vivos críticos = fail.

**Commit sugerido:** `test(pagos): suite nivel 3 y stryker acotado`

---

## Unidad 7 — Adapters Binance / QR (GATED P2)

**Flujos:** create/query/webhook externos.  
**AC:** AC-W1–W4, create externos.  
**Deps:** P1 + **P2 (Q1–Q3)** + credenciales env.  
**Skills:** security, error-contract, nextjs actions-routes.  
**Pronóstico:** ~500–900.

35. [ ] Implementar `PaymentProvider` Binance según Q1/Q2 + docs oficiales.  
36. [ ] Webhook route raw body + verify + query confirm.  
37. [ ] Implementar provider QR según Q3.  
38. [ ] Poll job llama `queryPayment`.  
39. [ ] Tests firma inválida, replay, mismatch, race confirm (BD).  
40. [ ] Actualizar `.env.example` **nombres** de vars (sin valores secretos).

**STOP sin P2:** dejar puertos + tests de núcleo; cero HTTP fake.

**Commit sugerido:** `feat(pagos): adapters binance y qr tras decisiones DEV`

---

## Unidad 8 — Verify / archive (post-apply)

41. [ ] `sdd-verify` contra spec AC + constitución.  
42. [ ] `sdd-archive` con diferidos Q/Entrega listados.  
43. [ ] Padre: `mem_session_summary` si Engram disponible.

---

## Matriz skills por unidad

| Unidad | Skills |
|---|---|
| U1 | database, mutation-testing (plan), constitución Testing |
| U2 | database, test-infra, jobs-scheduling, error-contract |
| U3 | data-safety, error-contract, security |
| U4 | frontend conformidad, nextjs estructura |
| U5 | jobs-scheduling, data-safety, deploy-runtime |
| U6 | mutation-testing, test-infra |
| U7 | security, error-contract, nextjs routes |

---

## Diferidos (eco spec)

1. Binance productivo — disparador Q1+Q2.  
2. QR productivo — disparador Q3.  
3. Consumir `order.paid` — fase Entrega.

📚 Referencias cargadas: [specs/pagos/{explore,spec,design}.md, specs/acceso/tasks.md formato, constitution-codigo Testing, database, jobs-scheduling, data-safety, mutation-testing, error-contract, test-infra, nextjs-reference]
