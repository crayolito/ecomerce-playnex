# Tasks — Pagos y billetera (PlayNexStore)

> Enmienda alineación 2026-12-03 · Apply bloqueado hasta spec+design aprobados + gate + Checkout `0004` con `orders.fx_rate_to_bob`.

## Preflight

| ID | Check | Estado |
|---|---|---|
| P1 | Spec+design + gate | **VERDE** (sellado 2026-12-06) |
| P2 | Catálogo contrato aprobado (opcional bloqueo blando) | Paralelo |
| P3 | Checkout `0004` aplicado con `orders.fx_rate_to_bob` | **Requerido** antes refund USD |
| P4 | Harness `playnex_test` | Base |
| P5 | Verificar moneda de liquidación de Binance Pay (doc oficial) | **NO VERIFICADO** — antes de fijar settlement |

**Asserts:** no stub PAID prod; `amount_bob` NOT NULL; no editar `0006` antifraude; no usar `total_usd`.

---

## Unidad 0 — Migración `0005`

1. [x] Escribir `db/migrations/0005_pagos.sql` (índices; **sin** DROP NOT NULL `amount_bob`).
2. [x] Apply en `playnex_test`; regenerar schema en sesión apply.

---

## Unidad 1 — Dominio money + create payment

3. [x] `money.ts`: compare decimales; `bobEquivalentFromUsd(total, fxFrozen)` con `orders.fx_rate_to_bob`.
4. [x] Create payment: matriz moneda↔método; populate `amount_bob` desde `orders.total` (BOB) o `orders.total × fx` (USD).
5. [x] Tests AC-M1, AC-M3, AC-NO-TOTAL-USD.

---

## Unidad 2 — Wallet BOB

6. [x] TX purchase debit + paid + job.
7. [x] Rechazo USD/guest; tests nivel 3 + carreras.

---

## Unidad 3 — Binance adapter (real)

8. [x] Client HMAC-SHA512; create USD (`fiatAmount = orders.total`); persist snapshot.
9. [x] Webhook RSA + query PAID; confirm sin comparar USDT fee vs total USD.
10. [x] Feature flag `is_enabled` sin env.
11. [x] Tests contract + sandbox si credenciales CI.
12. [x] P5: verificar settlement contra doc oficial; documentar resultado (NO VERIFICADO hasta entonces).

---

## Unidad 4 — QR manual v1

13. [x] `QrBobPort` + manual admin confirm + audit.
14. [x] UI BOB qr_bob only.

---

## Unidad 5 — Refunds

15. [x] Refund con `user_id`: **siempre** wallet BOB (BOB y USD orders) con `orders.fx_rate_to_bob` congelado.
16. [x] Refund guest: `destination='original_method'`, `status='requested'`, **sin ledger**; admin mark-done con `processed_by`/`processed_at`/`external_ref` + audit.
17. [x] Tests fx congelado fijo; guest sin fila `wallet_ledger`; mark-done idempotente.

---

## Unidad 6 — Jobs / expire / tick

18. [x] Expire orders; poll backup; `order.paid` dedup.
19. [x] Tick `CRON_SECRET`.

---

## Unidad 7 — UI conformidad

20. [x] `/checkout/pago` métodos por moneda; sin PayPal en lógica Pagos.

---

## Unidad 8 — Verify

21. [x] Suite nivel 3 + Stryker acotado; gate sin sellar hasta DEV.

## Diferidos (no en apply inicial)

- #1 Adapter QR real.

## Deuda de orquestación (post-apply)

- [ ] **Tick Checkout para expire:** hoy `pagos-tick` es el único disparador de `sweepExpireJobs` (TTL pedidos). Dueño de `expired` = Checkout; cuando exista cron/tick de Checkout, mover el sweep allí y dejar `pagos-tick` solo en poll/pagos. **No bloquear** apply Pagos.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**
