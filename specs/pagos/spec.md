# Spec — Pagos y billetera (PlayNexStore)

> Feature: `pagos` · Enmienda **2ª** 2026-12-03  
> Blast: `specs/pagos/explore.md`.  
> **Checkpoint DEV: PENDIENTE** — gate **sin sellar**. Camino crítico nivel 3.

---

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
- `amount_expected` = total pedido en esa moneda (servidor).
- **`amount_bob` NOT NULL** en todos los pagos (ver design — incluye USD).

## Must — crear / confirmar pago

- Pedido `pending_payment`, no expirado, authz, método habilitado.
- ≤1 pago abierto (`created`|`pending`) por pedido.
- Webhook: raw body + firma válida → persistir evento → **consulta oficial** → confirmar si snapshot proveedor coincide con expectativa (moneda + monto en **moneda del pedido** para Binance fiat; ver design).
- OK → `confirmed` + `paid` + job `order.paid` misma TX.
- Expiración job en `expires_at`.

## Must — Binance (no diferido)

- Pedido/pago en **USD**; Create Order v3 con `fiatAmount` + `fiatCurrency=USD`.
- Settlement preferido USDT según APIs nativas; columna/ snapshot provider aparte del total USD del pedido.
- Confirmación: Query estado PAID; comparar snapshot proveedor (**currency + totalFee** en sentido documentado) — **NUNCA** comparar `totalFee` USDT contra total USD del pedido.
- Requests firmadas **HMAC-SHA512**; webhooks verificados con **RSA** (`certificates-new`).
- Seed `payment_methods`: label currency USDT es solo etiqueta interna.
- **Caveat:** lista fiat USD en Binance **no verificada** en repo — aplicar con credenciales reales.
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
- Pedido USD:  
  `amount_bob = round_half_up(total_usd × orders.fx_rate_to_bob, 14,2)`  
  usando **tasa congelada en compra** (`orders.fx_rate_to_bob` de Checkout `0004`).
- **Prohibido:** rate vivo, Binance `totalFee` USDT, o acreditar USD en wallet.

### Invitado (sin `user_id`)

- **Q-GUEST-REFUND** — pregunta abierta:

| Opción | Descripción |
|---|---|
| **A** | `original_method` solo admin (como hoy extendido) |
| **B** | Crédito pendiente en `guest_email` hasta registro |
| **C** | Esperar soporte que vincule `user_id` |

Hasta decisión DEV: respuesta **tipada** (sin ledger); implementación = diferido #2.

### Admin

- Completar `original_method` donde aplique → `done` + audit (guest path según opción futura).

## Must — evento `order.paid`

- Cola: `post_payment`
- Tipo: `order.paid`
- `dedup_key`: `order.paid:<orderId>`
- Payload: `{ orderId, paymentId, paidAt, currency, amount }` (amount en moneda del pedido; `paidAt` ISO UTC)
- Pagos **no** encola fulfillment ni escribe `fulfilling`.

## Must — migración `0005_pagos.sql`

- Aditiva dbmate; **no** editar `0001`/`0002`/`0003`/`0004`/`0006`.
- Índices: ≤1 pago abierto/pedido; ≤1 `purchase_reversal`/payment.
- **`amount_bob` permanece NOT NULL** — revertir diseño previo que hacía DROP NOT NULL.
- Orden: después Checkout `0004`, en secuencia con Antifraude `0006`.

## Won't

- Crear pedido, columnas precio variante, admin FX Catálogo.
- Editar `specs/antifraude/*`, `specs/checkout*` artefactos, `0006`.
- Stubs PAID / pasarelas ficticias en prod.
- PayPal.
- Depender de descuentos/reseller%/min_margin del resolver Catálogo.

## Criterios de aceptación (muestra)

1. AC-C1: `0005` aditiva; `amount_bob` NOT NULL.
2. AC-M1: matriz moneda↔método.
3. AC-P*: confirmación idempotente + job dedup.
4. AC-R-WALLET: usuario USD pagado → refund wallet BOB con fx congelado (test fijo rate).
5. AC-R-GUEST: invitado → error tipado sin ledger (hasta Q-GUEST-REFUND).
6. AC-BIN: con credenciales testnet/sandbox — create+query; sin credenciales método disabled.

## Diferidos Pagos (2)

| # | Ítem | Disparador |
|---|---|---|
| 1 | Adapter QR proveedor real | Proveedor + credenciales |
| 2 | Política reembolso invitado | Resolución **Q-GUEST-REFUND** |

## Preguntas abiertas

| ID | Tema |
|---|---|
| **Q-GUEST-REFUND** | Opciones A / B / C (tabla arriba) |

Cerradas en esta enmienda: reembolso registrado USD→wallet BOB; Binance no stub; `amount_bob` NOT NULL.

## Apply gate

1. DEV aprueba spec + design.
2. Checkout `0004` con `fx_rate_to_bob` disponible para refunds USD.
3. Gate sellado antes apply; sesión fresca.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**  
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**

📚 Referencias: [explore.md, specs/catalogo/spec.md, constitution-fases, error-contract, data-safety, mutation-testing]