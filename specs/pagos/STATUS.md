# STATUS — Pagos (cierre verificado 2026-12-07)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Enmendado (alineación) |
| `spec.md` | Enmendado — **aprobado** `Aprobado por dev: 2026-12-07 sha256:8e045702acf0` (sello en disco; no re-sellar) |
| `design.md` | Enmendado — total real `orders.total`; guest `original_method`; Binance settlement **NO VERIFICADO** |
| `tasks.md` | U0–U8 apply **HECHO** |
| Código / `0005` | **Migración + money/wallet/Binance/QR/refunds/tick/UI + mutation** (HEAD apply hasta `46b2b84`) |
| Gate | **SELLADO** — apply cerrado; re-sello DEV solo si hay cambio post-apply |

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
| Tick expire pedidos | `src/app/api/cron/pagos-tick/route.ts:38-41` llama `sweepExpireJobs` (Checkout). Escribe `expired` vía `expire-order.ts:19-22`. **DEFECTO de ownership de orquestación:** el tick de Pagos expira pedidos (no solo pagos). |
| Carreras | Doble gasto wallet: `tests/pagos/wallet-pay.test.ts` «carrera: dos payWithWallet…». Confirm idempotente secuencial: mismo archivo «confirm idempotente…». **Falta** test dedicado de dos `confirmPayment` simultáneos y de pago tardío tras `orders.status=expired`. |
| Mutation U8 | Score **94.94** (break 90); equivalentes documentados en money |

## Diferidos Pagos (1)

| # | Ítem | Disparador |
|---|---|---|
| 1 | Adapter QR proveedor real | Proveedor + credenciales |

## Defectos abiertos (código; no corregidos aquí)

1. **Tick Pagos expira pedidos** (`pagos-tick` → `sweepExpireJobs`). Dueño de `expired` = Checkout; mover sweep a cron/tick de Checkout o documentar excepción explícita + contrato.
2. **Carreras incompletas en suite:** sin prueba de dos confirmaciones simultáneas ni pago tardío post-expire (ver auditoría punto 9).

## Qué falta

1. Archive del ciclo (padre) tras sdd:verify verde de cierre.
2. Re-sello DEV solo si cambia contrato post-apply.

## Commit de este STATUS

- Pathspec: `specs/pagos/STATUS.md` únicamente
- Autor: identidad git local · sin Co-authored-by · sin `--no-verify`

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**
