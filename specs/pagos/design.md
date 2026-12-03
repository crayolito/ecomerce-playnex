# Design — Pagos y billetera (PlayNexStore)

> Enmienda **2ª** 2026-12-03 · Aprobación DEV **PENDIENTE** (gate sin sellar)  
> Fuentes: `specs/pagos/explore.md` + `specs/pagos/spec.md`

## 1. Capas

```
checkout/pago UI → Server Actions / Route Handlers
  → PaymentService (use cases)
  → adapters: BinancePayClient | QrBobPort (manual v1)
  → db: payments, wallet_ledger, webhook_events, jobs
```

- Montos y moneda **solo servidor** desde `orders` congelado.
- Catálogo no entra aquí.

## 2. `amount_bob` (NOT NULL)

| Momento | Regla |
|---|---|
| Create payment BOB | `amount_bob = amount_expected` (BOB) |
| Create payment USD | `amount_bob = round_half_up(orders.total_usd × orders.fx_rate_to_bob, 14, 2)` — requiere `fx_rate_to_bob` NOT NULL en order USD |
| Confirm / ledger | Mantener NOT NULL; refunds y wallet usan esta columna para equivalente BOB |

**Revert:** migración `0005` **no** hace `ALTER COLUMN amount_bob DROP NOT NULL`.

## 3. Binance Pay adapter (implementación real)

### 3.1 Config

- Env: API key/secret, webhook public keys, merchant id — `is_enabled` en seed/método solo true si env completo.

### 3.2 Create

- `fiatCurrency = USD`, `fiatAmount = orders.total` (string decimal).
- Guardar en `payments`: `provider_ref`, snapshot JSON (fiat + settlement hints).
- Preferir settlement USDT en respuesta Create Order v3; **no** mezclar USDT fee con USD total en comparación de confirmación.

### 3.3 Confirm

- Webhook RSA (`certificates-new`) → idempotency → **Query Order** oficial.
- PAID si estado proveedor + snapshot `currency` + `totalFee` (campo fiat documentado en integración) coincide con expectativa del pago USD.
- **Nunca:** `totalFee` USDT == `amount_expected` USD.

### 3.4 Requests

- Firmas request: **HMAC-SHA512** según doc Binance Pay.

### 3.5 Sin credenciales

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
  amount_bob = round_half_up(order.total * order.fx_rate_to_bob, 14, 2)  -- if order.currency = USD
  amount_bob = order.total_bob_equivalent or payments.amount_bob         -- if BOB
```

- Una fila ledger por refund.
- Log evento seguridad: refund + userId + orderId.

### 6.2 Guest — bloqueado hasta Q-GUEST-REFUND

- Código ej. `REFUND_GUEST_POLICY_UNDEFINED` (422/501 según error-contract).
- Sin INSERT ledger.

### 6.3 Late payment / mismatch

- Paths existentes; USD late: refund registrado si `user_id` con regla 6.1; guest según política futura.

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
| tick interno | `CRON_SECRET` |

Errores: `CURRENCY_METHOD_MISMATCH`, `WALLET_CURRENCY`, `AMOUNT_MISMATCH`, `REFUND_GUEST_POLICY_UNDEFINED`, …

## 10. Testing

- Nivel 3: wallet+paid+job; idempotencia webhook; refund USD con fx congelado; guest sin ledger.
- Mutation: `money.ts` compare; HMAC verify helper.
- Binance: integración sandbox opcional en CI si secrets; sino contract tests con recorded fixtures.

## 11. Seguridad

- Webhook firma; rate limit; allowlist writes; no secretos en logs; timing-safe cron.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**  
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**

📚 Referencias: [spec.md, explore.md, schema payments, error-contract, data-safety, jobs-scheduling]