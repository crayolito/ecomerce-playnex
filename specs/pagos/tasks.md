# Tasks — Pagos y billetera

> Feature: `pagos` · Fecha: 2026-12-03 · Enmienda multi-moneda  
> Explore/spec/design: en disco · **🔔 Aprobado DEV: PENDIENTE** · Gate **sin sellar** · Apply **NO** autorizado  
> Orden: U0 → U1 `0005`+money → U2 wallet BOB+evento → U3 refunds → U4 UI → U5 tick → U6 Stryker → U7 adapters (gated)

---

## Preflight

| # | Gate | Estado |
|---|---|---|
| P1 | OK DEV spec/design + `sdd-gate approve specs/pagos` | **PENDIENTE — no sellar ahora** |
| P2 | Q-firma / Q-QR / Q-USD-USDT antes de U7 | PENDIENTE |
| P2b | Q-USD-REFUND antes de acreditar wallet en refunds USD | PENDIENTE (default: no wallet) |
| P3 | `playnex_test` para integración | Gated |
| P4 | No `.cursor/` / Dokploy / editar `0001`/`0002` / columnas precio Catálogo / create order | Assert |
| P5 | OK Stryker/`package.json` | PENDIENTE |
| P6 | Migraciones previas provisionales (Catálogo-precios, Checkout) aplicadas o contrato mock de order con `currency` en tests | Documentar en apply |

**Asserts negativos:** no stubs pasarela; no PayPal; no consumir `post_payment`/fulfillment; no wallet en USD; no crédito BOB por refund USD sin Q-USD-REFUND; no redefinir 4 precios/`auto_convert`; no scheduler en `instrumentation.ts`.

---

## Unidad 0 — Docs

0. [x] Enmienda explore/spec/design/tasks/STATUS multi-moneda + extensión antifraude.  
1. [ ] DEV aprueba.  
2. [ ] `sdd-gate.mjs approve` (humano; **no** en esta sesión).

---

## Unidad 1 — Migración `0005` + money multi-currency

**AC:** AC-C1, C2, C4, M3 bases.  
**Skills:** database, mutation-testing plan.

4. [ ] `db/migrations/0005_pagos.sql`: índices open/reversal; `amount_bob` nullable.  
5. [ ] Regenerar `schema.sql` vía dbmate en apply.  
6. [ ] `money.ts`: compare en moneda del pago; helpers display; tests BOB+USD.  
7. [ ] `idempotency.ts` + codes (`CURRENCY_METHOD_MISMATCH`, …).

**Commit:** `feat(pagos): migracion 0005 y money multi-currency`

---

## Unidad 2 — Wallet BOB + expire + evento `post_payment`

**AC:** AC-M1, M2, P2, P3, W5, E1, C3.

9. [ ] Repos allowlist payments/orders/wallets/jobs.  
10. [ ] `payWithWallet` — reject USD/guest; TX design.  
11. [ ] Matriz createPayment método↔moneda.  
12. [ ] Expire clock.  
13. [ ] Insert job cola `post_payment` / type `order.paid` + payload con currency/amount.  
14. [ ] Tests: wallet, rechazo USD, carrera, job dedup, expire.

**Commit:** `feat(pagos): wallet BOB y evento order.paid post_payment`

---

## Unidad 3 — Refunds + admin

**AC:** E2, R1–R3, W3 path.

15. [ ] TX-Refund BOB→wallet; guest→original_method.  
16. [ ] Path USD: `original_method` only hasta Q-USD-REFUND (assert no ledger credit).  
17. [ ] `purchase_reversal` + admin complete + audit.  
18. [ ] Lectura ledger/balance.  
19. [ ] Tests late/mismatch/USD no-wallet-credit.

**Commit:** `feat(pagos): reembolsos y accion admin`

---

## Unidad 4 — UI por moneda

**AC:** U1–U3.

20. [ ] RSC métodos filtrados por `order.currency`.  
21. [ ] Sin PayPal; wallet solo BOB+sesión.  
22. [ ] QR BOB; Binance CTA checkout_url cuando enabled.  
23. [ ] Billetera cuenta + header.  
24. [ ] Errores catálogo.  
25. [ ] Browser conformidad.

**Commit:** `feat(pagos): UI checkout pago multi-moneda`

---

## Unidad 5 — Tick / poll / retención

**AC:** J1–J3.

26. [ ] Tick + CRON_SECRET.  
27. [ ] Expire/poll/retención/cleanup gated backup.  
28. [ ] Lock + presupuesto.  
29. [ ] Doc cron Dokploy en STATUS (no configurar).  
30. [ ] Tests tick.

**Commit:** `feat(pagos): tick poll retencion`

---

## Unidad 6 — Suite + Stryker (P5)

**AC:** T1–T3.

31. [ ] Instalar Stryker acotado money/idempotency/verify/debit.  
32. [ ] `test:pagos` wire.  
33–34. [ ] Suite + stryker evidencia.

**Commit:** `test(pagos): nivel 3 y stryker`

---

## Unidad 7 — Adapters (P2)

**AC:** W1–W4, create externos.

35–40. [ ] Binance (Q-firma, Q-USD-USDT) + QR (Q-QR) + poll query + tests + `.env.example` nombres.  
**STOP** sin P2.

**Commit:** `feat(pagos): adapters tras decisiones DEV`

---

## Unidad 8 — Verify / archive

41–43. [ ] verify → archive → mem si Engram.

---

## Diferidos

1. Binance — Q-firma / Q-USD-USDT.  
2. QR — Q-QR.  
3. Consumir `order.paid` — antifraude → entrega.

📚 Referencias cargadas: [pagos explore/spec/design, acceso tasks formato, database, jobs-scheduling, data-safety, mutation-testing, error-contract]
