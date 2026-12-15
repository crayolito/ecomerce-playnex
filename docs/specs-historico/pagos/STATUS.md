# STATUS — Pagos (cierre verificado 2026-12-07)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Enmendado (alineación) |
| `spec.md` | Enmendado — **aprobado** `Aprobado por dev: 2026-12-07 sha256:8e045702acf0` (sello en disco; no re-sellar) |
| `design.md` | Enmendado — total real `orders.total`; guest `original_method`; Binance settlement **NO VERIFICADO** |
| `tasks.md` | U0–U8 apply **HECHO** |
| Código / `0005` | **Migración + money/wallet/Binance/QR/refunds/tick/UI + mutation** (HEAD apply hasta `937c5ff`) |
| Gate | **SELLADO** — apply cerrado; re-sello DEV solo si hay cambio post-apply |

> **Nota de enmienda 2026-12-09 «reembolso por ítem»:** la enmienda vigente vive en `specs/pagos-reembolsos` (AC-R-01..23) y **supersede** el flujo refund de este spec cerrado (todo refund con `order_item_id`, prorrateo por línea; wallet/`original_method` sin cambios). Puntero en `design.md` §6. El sello `8e045702acf0` de `spec.md` queda **intacto** (no se re-sella).

---

## Decisiones cerradas (alineación)

- Reembolso con `user_id`: **siempre** wallet BOB (USD usa `orders.fx_rate_to_bob` congelado, half-up 14,2).
- Reembolso invitado (**Q-GUEST-REFUND RESUELTA**): `refunds.destination='original_method'`, MANUAL; **sin ledger**.
- `amount_bob` **NOT NULL** en `0005`; pedido BOB = `orders.total`; USD = `orders.total × orders.fx_rate_to_bob`.
- Total del pedido = `orders.total` en `orders.currency`; **no existe `orders.total_usd`**.
- Binance: cliente real; `payment_methods.binance_pay.currency='USDT'` = **etiqueta interna** (no se compara contra `orders.currency` en create). Settlement **NO VERIFICADO**.
- QR: manual admin v1; adapter real diferido #1.
- Evento `order.paid` payload real = `{orderId, paymentId, paidAt, currency, amount}` (`confirm-payment.ts:154-160`).
- Puerto refund: `createRefund(db: PoolClient, {orderId, paymentId, requestedBy})` — **acepta la TX del llamador** (no abre pool propio).

---

## Tabla de cruce final (sin contradicciones)

| Tema | Fuente de verdad (repo) | Checkout (0004) | Pagos (0005) | Antifraude (0006) |
|---|---|---|---|---|
| Moneda del pedido | `orders.currency` ∈ {BOB,USD}; VES prohibido | Fija `currency` al crear; BOB→`qr_bob`\|`wallet` (wallet solo `user_id`); USD→`binance_pay` | `payments.currency = orders.currency`; `amount_expected` en esa moneda | Umbrales en BOB; convierte el monto del pedido a BOB |
| Columnas de moneda y FX | `orders.currency`; `orders.fx_rate_to_bob` numeric(14,6) NOT NULL >0; `orders.total` en `orders.currency`; **no existe `total_usd`** | Crea `orders.fx_rate_to_bob` (0004); lo congela SIEMPRE (también BOB) | Lee `orders.fx_rate_to_bob` congelado para refund USD; `payments.amount_bob` NOT NULL; `rate_to_bob` informativo | Lee `orders.fx_rate_to_bob` congelado; nunca tasa viva ni `payments.rate_to_bob` |
| Estados del pedido | CHECK baseline | Dueño de `pending_payment`/`expired` | `pending_payment`→`paid` (+job); no escribe `fulfilling` | Mantiene `paid` en demora/retención; reject→`cancelled` |
| Evento de pagado | tabla `jobs` | NO lo emite | Inserta `queue=post_payment`, `type=order.paid`, `dedup_key=order.paid:<orderId>` en la TX de paid | Lo consume; emite `order.release` (`queue=fulfillment`) |
| Números de migración | `0001`+`0002` | **0004** | **0005** | **0006** |
| Reembolsos | `refunds` | N/A | `user_id`→wallet BOB; guest→`original_method` | reject usa `createRefund` en TX del llamador |

---

## Evidencia auditoría 2026-12-07 (solo lectura)

| Punto | Hallazgo |
|---|---|
| `payment_methods.currency` | Usos en `src/`: `create-payment.ts:64-73` (SELECT `is_enabled, currency` — **solo chequea `is_enabled`**); `start-payment.ts:58/63` (toggle `is_enabled` binance). **Ninguno compara** contra `orders.currency`. Seed USDT = etiqueta (`0005_pagos.sql`) → **no** bloquea USD→binance_pay. |
| Tick expire pedidos | `pagos-tick/route.ts:38-41` → `sweepExpireJobs`. **Deuda de orquestación aceptada:** único disparador TTL hoy; no mover hasta exista tick Checkout. Dueño de escribir `expired` = Checkout. |
| Carreras | Wallet: `wallet-pay.test.ts`. Confirm concurrente + pago tardío post-expire: `tests/pagos/confirm-race.test.ts` (verdes 2026-12-07). |
| Mutation U8 | Score **94.94** (break 90); equivalentes documentados en money |

## Diferidos Pagos (1)

| # | Ítem | Disparador |
|---|---|---|
| 1 | Adapter QR proveedor real | Proveedor + credenciales |

## Deuda de orquestación (aceptada — no mover ahora)

1. **`pagos-tick` → `sweepExpireJobs`:** único disparador TTL de expire de pedidos. Dueño de `expired` = Checkout. Queda en `tasks.md` hasta cron/tick de Checkout.

## Qué falta

1. Archive del ciclo (padre) tras sdd:verify verde de cierre.
2. Re-sello DEV solo si cambia contrato post-apply.

## Commit de este STATUS

- Pathspec: `specs/pagos/STATUS.md` (junto a deuda orquestación / verify)
- Autor: identidad git local · sin Co-authored-by · sin `--no-verify`

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**
