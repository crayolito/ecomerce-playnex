# Tasks — Pagos y billetera (PlayNexStore)

> Enmienda 2ª 2026-12-03 · Apply bloqueado hasta spec+design aprobados + gate + Checkout `0004` con `fx_rate_to_bob`.

## Preflight

| ID | Check | Estado |
|---|---|---|
| P1 | Spec+design + gate | **ROJO** (sin sellar) |
| P2 | Catálogo contrato aprobado (opcional bloqueo blando) | Paralelo |
| P3 | Checkout `0004` aplicado con `orders.fx_rate_to_bob` | **Requerido** antes refund USD |
| P4 | Harness `playnex_test` | Base |

**Asserts:** no stub PAID prod; `amount_bob` NOT NULL; no editar `0006` antifraude.

---

## Unidad 0 — Migración `0005`

1. [ ] Escribir `db/migrations/0005_pagos.sql` (índices; **sin** DROP NOT NULL `amount_bob`).
2. [ ] Apply en `playnex_test`; regenerar schema en sesión apply.

---

## Unidad 1 — Dominio money + create payment

3. [ ] `money.ts`: compare decimales; `bobEquivalentFromUsd(total, fxFrozen)`.
4. [ ] Create payment: matriz moneda↔método; populate `amount_bob`.
5. [ ] Tests AC-M1, AC-M3.

---

## Unidad 2 — Wallet BOB

6. [ ] TX purchase debit + paid + job.
7. [ ] Rechazo USD/guest; tests nivel 3 + carreras.

---

## Unidad 3 — Binance adapter (real)

8. [ ] Client HMAC-SHA512; create USD; persist snapshot.
9. [ ] Webhook RSA + query PAID; confirm sin comparar USDT fee vs USD total.
10. [ ] Feature flag `is_enabled` sin env.
11. [ ] Tests contract + sandbox si credenciales CI.

---

## Unidad 4 — QR manual v1

12. [ ] `QrBobPort` + manual admin confirm + audit.
13. [ ] UI BOB qr_bob only.

---

## Unidad 5 — Refunds

14. [ ] Refund con `user_id`: **siempre** wallet BOB (BOB y USD orders).
15. [ ] Guest: `REFUND_GUEST_POLICY_UNDEFINED` sin ledger (hasta Q-GUEST-REFUND).
16. [ ] Tests fx congelado fijo.

---

## Unidad 6 — Jobs / expire / tick

17. [ ] Expire orders; poll backup; `order.paid` dedup.
18. [ ] Tick `CRON_SECRET`.

---

## Unidad 7 — UI conformidad

19. [ ] `/checkout/pago` métodos por moneda; sin PayPal en lógica Pagos.

---

## Unidad 8 — Verify

20. [ ] Suite nivel 3 + Stryker acotado; gate sin sellar hasta DEV.

## Diferidos (no en apply inicial)

- #1 Adapter QR real.
- #2 Política guest post **Q-GUEST-REFUND**.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**  
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**