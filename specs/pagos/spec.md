# Spec — Pagos y billetera (PlayNexStore)

> Feature: `pagos` · Enmienda **alineación 2026-12-03**
> Blast: `specs/pagos/explore.md`.
> Camino crítico nivel 3.

## Paths en scope

- `db/migrations/0005*`
- `.cursor/skills/database/schema/schema.sql`
- `.cursor/skills/database/schema/notes.md`
- `src/features/payments/**`
- `src/features/wallet/**`
- `src/features/checkout/**`
- `src/app/(shop)/checkout/**`
- `src/app/api/webhooks/**`
- `src/app/api/cron/**`
- `src/lib/errors/**`
- `src/lib/db/**`
- `src/lib/jobs/**`
- `src/lib/rate-limit/**`
- `tests/pagos/**`
- `tests/payments/**`
- `tests/wallet/**`
- `data/checkout-pago.ts`
- `data/checkout-pago.types.ts`
- `scripts/run-pagos-tests.mjs`
- `scripts/run-pagos-mutation-tests.mjs`
- `scripts/pg-test-harness.mjs`
- `docs/pg-test-local.md`
- `./.env.example`
- `specs/pagos/**`

## ⚠️ FLUJOS SIN COBERTURA

- Cobro/webhook/ledger/idempotencia: suite nivel 3 nueva.
- Antifraude/entrega: **fuera**.
- Create order / `0004`: **fuera** (Checkout).

---

## Problema

Existe DDL de payments/wallet y UI maqueta, sin cobro real ni `pending_payment`→`paid` con evento post-pago. Stakeholders exigen pedido multi-moneda, confirmación en moneda del pedido, reembolso registrado **siempre** a wallet BOB si hay `user_id`, e integración Binance real (no stub) cuando hay credenciales.

## Must — moneda y métodos

| `orders.currency` | Métodos |
|---|---|
| `BOB` | `qr_bob`, `wallet` (wallet solo con `user_id`) |
| `USD` | `binance_pay` solamente |

- Rechazar wallet en pedido USD (`FORBIDDEN` / código tipado).
- Solo métodos `is_enabled=true` compatibles con moneda del pedido.
- `payments.currency = orders.currency`.
- `amount_expected` = `orders.total` en esa moneda (servidor). **No existe `orders.total_usd`.**
- **`amount_bob` NOT NULL** en todos los pagos (ver design — incluye USD).

## Must — crear / confirmar pago

- Pedido `pending_payment`, no expirado, authz, método habilitado.
- ≤1 pago abierto (`created`|`pending`) por pedido.
- Webhook: raw body + firma válida → persistir evento → **consulta oficial** → confirmar si snapshot proveedor coincide con expectativa (moneda + monto en **moneda del pedido** para Binance fiat; ver design).
- OK → `confirmed` + `paid` + job `order.paid` misma TX.
- Expiración job en `expires_at`.

## Must — Binance (no diferido)

- Pedido/pago en **USD**; Create Order v3 con `fiatAmount` + `fiatCurrency=USD`.
- **`payment_methods.binance_pay.currency='USDT'` es etiqueta interna** del seed; el contrato usa `payments.currency = orders.currency = 'USD'`. No confundir etiqueta con moneda de liquidación.
- Settlement: **NO VERIFICADO** — la moneda/forma real de liquidación de Binance Pay se verifica contra la doc oficial en apply (tarea de verificación). No se afirma un dato no confirmado ni se fija comparación de settlement sin confirmarlo.
- Confirmación: Query estado PAID; comparar snapshot proveedor (**currency + totalFee** en sentido documentado) — **NUNCA** comparar `totalFee` USDT contra `orders.total` USD.
- Requests firmadas **HMAC-SHA512**; webhooks verificados con **RSA** (`certificates-new`).
- Sin credenciales: `binance_pay.is_enabled=false`; **prohibido** simular PAID en producción.

## Must — QR BOB

- Proveedor **desconocido** → patrón port/adapter.
- Implementación inicial: admin **confirma manualmente** pago QR + `audit_log` (idempotente).
- Adapter automático con proveedor real: **diferido #1** (disparador: proveedor + credenciales).

## Must — wallet (BOB)

- TX atómica: lock order+wallet → `purchase_debit` → paid → evento.
- Guest / USD: rechazo antes de TX wallet.

## Must — reembolsos

### Usuario con `user_id` (incluye pedidos USD)

- **Siempre** crédito ledger wallet **BOB** (única entrada por refund).
- Pedido USD: `amount_bob = round_half_up(orders.total × orders.fx_rate_to_bob, 14,2)` usando **tasa congelada en compra** (`orders.fx_rate_to_bob` de Checkout `0004`).
- Pedido BOB: `amount_bob = orders.total`.
- **Prohibido:** rate vivo, Binance `totalFee` USDT, o acreditar USD en wallet.

### Invitado (sin `user_id`) — RESUELTA

- `refunds.destination = 'original_method'`; reembolso **MANUAL** por el método original.
- El admin lo marca `done` con `processed_by`, `processed_at` y `external_ref` (CHECK `ck_refund_done` lo exige).
- **Sin** ledger de billetera (no hay `wallet_credit` para invitados).
- Alerta/registro para el admin (cola de reembolsos pendientes). Ya **no** existe `REFUND_GUEST_POLICY_UNDEFINED`.

### Admin

- Completa `original_method` (guest) → `done` + audit; persona que procesa queda en `processed_by`.

## Must — evento `order.paid`

- Cola: `post_payment`
- Tipo: `order.paid`
- `dedup_key`: `order.paid:<orderId>`
- Payload: `{ orderId, paymentId, paidAt, currency, amount }` (amount = `orders.total` en moneda del pedido; `paidAt` ISO UTC)
- Pagos **no** encola fulfillment ni escribe `fulfilling`.

## Must — migración `0005_pagos.sql`

- Aditiva dbmate; **no** editar `0001`/`0002`/`0003`/`0004`/`0006`.
- Índices: ≤1 pago abierto/pedido; ≤1 `purchase_reversal`/payment.
- **`amount_bob` permanece NOT NULL** — revertir diseño previo que hacía DROP NOT NULL.
- Orden: después Checkout `0004`, en secuencia con Antifraude `0006`.

## Won't

- Crear pedido, columnas precio variante, admin FX Catálogo.
- Editar `specs/antifraude/*`, `specs/checkout/*` artefactos, `0006`.
- Stubs PAID / pasarelas ficticias en prod.
- PayPal.
- Depender de descuentos/reseller%/min_margin del resolver Catálogo.

## Criterios de aceptación (muestra)

1. AC-C1: `0005` aditiva; `amount_bob` NOT NULL.
2. AC-M1: matriz moneda↔método.
3. AC-P*: confirmación idempotente + job dedup.
4. AC-R-WALLET: usuario USD pagado → refund wallet BOB con fx congelado `orders.fx_rate_to_bob` (test fijo rate).
5. AC-R-GUEST: invitado → refund `original_method` manual, `destination='original_method'`, sin fila `wallet_ledger`, admin lo cierra con `processed_by`/`processed_at`/`external_ref`.
6. AC-BIN: con credenciales testnet/sandbox — create+query; sin credenciales método disabled. Comparación de settlement solo tras verificar moneda (NO VERIFICADO hasta entonces).
7. AC-NO-TOTAL-USD: ninguna query/contrato usa `total_usd`; el total es `orders.total` en `orders.currency`.

## Diferidos Pagos (1 / máx 3)

| # | Ítem | Disparador |
|---|---|---|
| 1 | Adapter QR proveedor real | Proveedor + credenciales |

## Preguntas abiertas

Ninguna. **Q-GUEST-REFUND cerrada** (=`original_method` manual).

## Apply gate

1. DEV aprueba spec + design.
2. Checkout `0004` con `orders.fx_rate_to_bob` disponible para refunds USD.
3. Gate sellado antes apply; sesión fresca.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias: [explore.md, specs/catalogo/spec.md, specs/checkout/spec.md, constitution-fases, error-contract, data-safety, mutation-testing]

Aprobado por dev: 2026-12-07 sha256:8e045702acf0
