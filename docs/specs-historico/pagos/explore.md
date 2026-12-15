# Explore — Pagos y billetera (PlayNexStore)

> Feature: `pagos` · Fecha: 2026-12-03
> **Enmienda de alineación (misma fecha):** columna única `orders.fx_rate_to_bob`; total real `orders.total` (no existe `total_usd`); **Q-GUEST-REFUND resuelta** (invitado = `original_method` manual); `binance_pay` con moneda de liquidación **NO VERIFICADO**.
> **Única escritura:** `specs/pagos/`. Sin código / `schema.sql` / `package.json` / `.cursor` / otros specs.

## Memoria previa consultada

- Engram: sin memorias previas que sustituyan `explore.md` / `spec.md` / `design.md` de Pagos. Fuente de verdad = este artefacto + repo.
- Catálogo enmienda 2ª: `specs/catalogo/*` (`0003`, `ResolvedUnitPrice`, sin `unit_price` en venta).
- Checkout: `specs/checkout/*` (`0004`) — congela `orders.fx_rate_to_bob` SIEMPRE (también BOB) y `orders.total` en `orders.currency`.
- Antifraude: `specs/antifraude/*` (`0006`) — consume `order.paid`; reject usa reembolso de esta fase.
- Acceso: `0002_sessions` aplicado.

## Blast radius (codegraph)

| Área | Impacto |
|---|---|
| `PaymentMethodStep`, `/checkout/pago` | Métodos por `orders.currency` |
| Wallet UI | Ledger **solo BOB** |
| Webhooks Binance/QR | Firma + consulta oficial |
| Create order / precio variante | **FUERA** — Checkout + Catálogo |
| Antifraude consume `order.paid` | **FUERA** — solo interfaz estable |

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | **Parcial.** Código se revierte con PR. Migración `0005` deja índices/seed en PG → no solo revert. Piso riesgo ≥ **MEDIO**. |
| **Quién consume** | Checkout (`StartPaymentPort`), Antifraude (`order.paid`), UI `/checkout/pago`, admin QR/refund. Contrato interno + Binance Pay externo. |
| **Cuándo corre** | Request-driven (create/confirm/webhook/refund) + tick/cron expire/poll. Job `order.paid` post-TX en cola `post_payment`. |
| **Qué volumen** | Desconocido — no inventar. Tests con fixtures chicos + mutation sobre money/firma/refund. |
| **Dinero / auth / datos sensibles** | **Sí — dinero (pagos, wallet, refunds, webhooks).** → riesgo **ALTO**. Nivel 3 + mutation + 2º eje (concurrencia/idempotencia). |

## Dominio cerrado (alineación)

1. `orders.currency` ∈ {BOB, USD} — columna/DDL dueño Checkout `0004`.
2. Mapeo: BOB → `qr_bob` \| `wallet` (wallet requiere `user_id`); USD → `binance_pay` únicamente.
3. `payments.currency = orders.currency`; `amount_expected` = `orders.total` en esa moneda (servidor). **No existe `orders.total_usd`**.
4. **`amount_bob` NOT NULL** en payments — también pedidos USD: `round_half_up(orders.total × orders.fx_rate_to_bob, 14,2)`; pedido BOB: `amount_bob = orders.total`. `rate_to_bob` es informativo (NO se usa para umbrales ni refunds de decisión).
5. Reembolso con `user_id`: **siempre** crédito wallet BOB — incluye pedidos USD con `orders.fx_rate_to_bob` congelado. **Nunca** rate vivo ni `totalFee` USDT de Binance.
6. **Reembolso invitado (Q-GUEST-REFUND RESUELTA):** sin `user_id` → `refunds.destination='original_method'`, devolución **MANUAL** por el método original; el admin la marca `done` con `processed_by`/`processed_at`/`external_ref`; **sin** ledger de billetera. No hay error `REFUND_GUEST_POLICY_UNDEFINED`.
7. Binance: **no diferido** como stub — cliente real si credenciales; `is_enabled=false` sin creds; **prohibido** stub PAID. `payment_methods.binance_pay.currency='USDT'` es **etiqueta interna** del seed; el contrato usa pedido/moneda del pedido (`USD`). Moneda real de liquidación de Binance Pay: **NO VERIFICADO** (verificar en doc oficial antes de fijar comparación de settlement).
8. QR: proveedor desconocido → puerto/adapter; v1 admin confirm manual + `audit_log`; adapter real diferido #1.
9. Evento `order.paid` en cola `post_payment` — interfaz estable para Antifraude.
10. Migración Pagos: **`0005`** (después Checkout `0004`, antes de Antifraude `0006`).

---

## Riesgo

| Eje | Valor |
|---|---|
| Tamaño | Grande |
| Riesgo | **ALTO** (dinero, webhooks, ledger, multi-moneda) |
| Testing | Nivel **3** + mutation |

---

## Flujos

| Flujo | Scope |
|---|---|
| Create/get payment por moneda | SÍ |
| Binance create + Query PAID + webhook RSA | SÍ (sin stub) |
| QR manual admin v1 | SÍ |
| Wallet purchase BOB | SÍ |
| Refund user → wallet BOB siempre | SÍ |
| Refund guest → `original_method` manual | SÍ (resuelto) |
| Consumir antifraude/entrega | NO |
| Columnas precio Catálogo | NO |

---

## Tensiones con vecinos (resueltas)

- `orders.currency` CHECK solo BOB en baseline → Checkout `0004`.
- Reembolso USD/guest vs antifraude reject → **alineado** (guest `original_method`, user wallet BOB).
- `orders.total_usd` inexistente → usar `orders.total` en `orders.currency`.

---

## Verdict

Dirección cerrada; **Q-GUEST-REFUND resuelta**. Propose omitido.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias: [specs/catalogo/explore.md, specs/checkout/spec.md, specs/antifraude/STATUS.md, schema payments/orders/refunds, checkout-pago explore]
