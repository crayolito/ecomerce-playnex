# Design — Pagos y billetera (PlayNexStore)

> Enmienda **alineación 2026-12-03** · Aprobación DEV **PENDIENTE** (**gate sin sellar**)
> Fuentes: `specs/pagos/explore.md` + `specs/pagos/spec.md`

## 1. Capas

```
checkout/pago UI → Server Actions / Route Handlers
  → PaymentService (use cases)
  → adapters: BinancePayClient | QrBobPort (manual v1)
  → db: payments, wallet_ledger, webhook_events, jobs
```

- Montos y moneda **solo servidor** desde `orders` congelado (`orders.total`, `orders.currency`, `orders.fx_rate_to_bob`).
- Catálogo no entra aquí.

## 2. `amount_bob` (NOT NULL)

| Momento | Regla |
|---|---|
| Create payment BOB | `amount_bob = orders.total` (BOB) |
| Create payment USD | `amount_bob = round_half_up(orders.total × orders.fx_rate_to_bob, 14, 2)` — `fx_rate_to_bob` NOT NULL en el pedido (congelada siempre por Checkout `0004`) |
| Confirm / ledger | Mantener NOT NULL; refunds y wallet usan esta columna para equivalente BOB |

**Columnas reales:** el total del pedido es `orders.total` (numeric, en `orders.currency`). **No existe `orders.total_usd`.** `payments.amount_expected` va en `orders.currency`; `payments.rate_to_bob` es informativo (no se usa para umbrales ni refunds de decisión).

**Revert:** migración `0005` **no** hace `ALTER COLUMN amount_bob DROP NOT NULL`.

## 3. Binance Pay adapter (implementación real)

### 3.1 Config

- Env: API key/secret, webhook public keys, merchant id — `is_enabled` en seed/método solo true si env completo.

### 3.2 Create

- `fiatCurrency = USD`, `fiatAmount = orders.total` (string decimal).
- Guardar en `payments`: `provider_ref`, snapshot JSON (fiat + settlement hints).
- **`payment_methods.binance_pay.currency='USDT'` es etiqueta interna del seed**, no la moneda del pago: el pago es `payments.currency = orders.currency = 'USD'`.

### 3.3 Confirm

- Webhook RSA (`certificates-new`) → idempotency → **Query Order** oficial.
- PAID si estado proveedor + snapshot `currency` + `totalFee` (campo fiat documentado en integración) coincide con expectativa del pago USD.
- **Nunca:** `totalFee` USDT == `amount_expected` USD.

### 3.4 Settlement — NO VERIFICADO

La moneda/forma real de liquidación (settlement) de Binance Pay **NO VERIFICADO** en repo. Se verifica contra la **doc oficial de Binance Pay** en apply (tarea de verificación en `tasks.md`) antes de fijar cualquier comparación de settlement. Mientras no se confirme, no se afirma ni se codifica una moneda de liquidación.

### 3.5 Requests

- Firmas request: **HMAC-SHA512** según doc Binance Pay.

### 3.6 Sin credenciales

- No registrar adapter activo; método disabled; tests usan mocks **solo en test**, no en prod.

## 4. QR BOB — puerto + v1 manual

```ts
interface QrBobPort {
  createPaymentIntent(...): Promise<{ displayPayload: string; providerRef: string }>;
  queryStatus(providerRef: string): Promise<QrBobStatus>;
}
```

- v1: `ManualQrBobAdapter` — admin action marca pagado; escribe `audit_log`; idempotencia por `payment_id`.
- Diferido #1: adapter real cuando `Q-PROVIDER` + credenciales.

## 5. Wallet BOB

- Misma TX que `paid` + `purchase_debit` + job evento.
- Rechazo explícito si `orders.currency !== 'BOB'` o sin `user_id`.

## 6. Reembolsos

### 6.1 `user_id` presente — **siempre wallet BOB**

```text
ledger_credit:
  amount_bob = round_half_up(orders.total × orders.fx_rate_to_bob, 14, 2)  -- if order.currency = USD
  amount_bob = orders.total                                             -- if order.currency = BOB
  destination = 'wallet'
```

- Una fila ledger por refund.
- Log evento seguridad: refund + userId + orderId.

### 6.2 Guest (sin `user_id`) — `original_method` MANUAL (resuelta)

> **Nota de enmienda 2026-12-09 «reembolso por ítem» (solo puntero — no invalida el sello de `spec.md`):** la enmienda vigente (**`specs/pagos-reembolsos`**, AC-R-21/22) ordena que **todo** refund lleve `order_item_id` (una fila por línea, monto prorrateado; `rejectHold` = filas por ítem). Los INSERT de §6.1/§6.2 de este design **se ejecutan ahora con `order_item_id` de la línea** (o una fila por línea en `rejectHold`); el monto pasa a ser el de la línea. Reglas destino (wallet BOB / `original_method`) **sin cambios**. Fuente de verdad: `specs/pagos-reembolsos/spec.md` (AC-R-01..23).

- `INSERT refunds (order_id, payment_id, amount_bob, destination='original_method', status='requested')`.
- `amount_bob`: pedido BOB → `orders.total`; pedido USD → `round_half_up(orders.total × orders.fx_rate_to_bob, 14,2)` (registro del equivalente BOB).
- **Sin** fila `wallet_ledger`.
- El admin completa la devolución por el método original y marca `status='done'` con `processed_by`, `processed_at`, `external_ref` (CHECK `ck_refund_done`).
- Alerta/registro en cola admin de reembolsos pendientes.
- Ya **no** existe `REFUND_GUEST_POLICY_UNDEFINED`.

### 6.3 Late payment / mismatch

- Paths existentes; USD late: refund registrado con regla 6.1 (user) o 6.2 (guest).

## 7. Evento antifraude

```json
{
  "queue": "post_payment",
  "type": "order.paid",
  "dedup_key": "order.paid:<orderId>",
  "payload": {
    "orderId": "<uuid>",
    "paymentId": "<uuid>",
    "paidAt": "<ISO-8601 UTC>",
    "currency": "BOB|USD",
    "amount": "<numeric string>"
  }
}
```
`amount` = `orders.total` en `orders.currency`.

```mermaid
flowchart LR
  pagosTx[Pagos TX paid] -->|insert job order.paid| postQ[queue post_payment]
  postQ --> antifraude[Antifraude 0006]
  antifraude -->|ya / demora / retenido| entrega[Entrega]
```

## 8. Migración `0005_pagos.sql`

```sql
-- migrate:up (esencial)
CREATE UNIQUE INDEX uq_payments_one_open
  ON payments (order_id) WHERE status IN ('created', 'pending');

CREATE UNIQUE INDEX uq_ledger_one_reversal_per_payment
  ON wallet_ledger (payment_id) WHERE entry_type = 'purchase_reversal';

-- amount_bob: MANTENER NOT NULL (no DROP NOT NULL)

-- migrate:down
DROP INDEX IF EXISTS uq_ledger_one_reversal_per_payment;
DROP INDEX IF EXISTS uq_payments_one_open;
```

- Añadir columnas snapshot Binance si faltan — allowlist en spec apply.
- No tocar migración `0006` Antifraude.

## 9. API superficies

| Ruta | Notas |
|---|---|
| create/get payment | authz; matriz moneda |
| webhooks `/api/webhooks/binance-pay` | raw body RSA |
| QR confirm admin | role admin + audit |
| refund guest mark-done (admin) | role admin + audit + `processed_by`/`processed_at`/`external_ref` |
| tick interno | `CRON_SECRET` |

Errores: `CURRENCY_METHOD_MISMATCH`, `WALLET_CURRENCY`, `AMOUNT_MISMATCH`, `REFUND_ALREADY_DONE`, `FORBIDDEN`.

## 10. Testing

- Nivel 3: wallet+paid+job; idempotencia webhook; refund USD con `orders.fx_rate_to_bob` congelado; guest refund `original_method` sin ledger; admin mark-done.
- Mutation: `money.ts` compare; HMAC verify helper.
- Binance: integración sandbox opcional en CI si secrets; sino contract tests con recorded fixtures.
- Assert: cero uso de `total_usd`.

## 11. Seguridad

- Webhook firma; rate limit; allowlist writes; no secretos en logs; timing-safe cron.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**

📚 Referencias: [spec.md, explore.md, schema payments/refunds/wallet_ledger, error-contract, data-safety, jobs-scheduling]
