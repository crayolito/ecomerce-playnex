# Design — Pagos y billetera

> Feature: `pagos` · Fecha: 2026-12-03 · Enmienda multi-moneda  
> Fuentes: `spec.md` + `explore.md`. Catálogo = dueño precios (no redefinir).  
> **🔔 Checkpoint DEV: PENDIENTE** · Gate **sin sellar**.

---

## Enfoque y alternativa

| | A (elegido) | B |
|---|---|---|
| Cola | `jobs` + tick | pg-boss/Redis |
| Post-pago | Emitir `order.paid` en cola `post_payment` (extensión antifraude) | Encolar `fulfillment` directo |
| Moneda | Matriz método↔moneda en use-case; montos en currency del order | Convertir todo a BOB al pagar |
| Externos | Adapters gated; núcleo BOB wallet primero | Esperar ambos providers |

**Escalonado:** (1) migración+money multi-currency compare (2) wallet BOB+expire+evento (3) refunds (4) UI por moneda (5) tick (6) Stryker (7) adapters. Rollback por paso; dump antes de down con datos.

---

## Límites de ownership (no redefinir)

| Dueño | Qué |
|---|---|
| **Catálogo** | 4 precios/variante, `auto_convert`, `exchange_rates`, redondeo al leer/comprar |
| **Checkout** | Crear order, `currency`, totales/snapshots, `pending_payment`, token acceso, stock |
| **Pagos** | payments/webhooks/wallet ledger runtime, confirm, expire, refunds de esta fase, evento `order.paid` |
| **Antifraude** (futuro) | Consumir `order.paid` y gatear entrega |
| **Entrega** | Cumplir tras gate |

Pagos **no** llama resolución de precio de catálogo al confirmar: lee el **order congelado**.

Preguntas abiertas (no depender): descuentos variante, reseller global, comisión Vemper, piso margen (`Q-CAT-DISC`).

---

## Contrato Checkout — PROPUESTO (RECONCILIAR)

Disco `specs/checkout/` aún “solo BOB / unit_price”. Marca **RECONCILIAR** cuando Checkout adopte moneda.

### OrderSnapshot (lectura Pagos)

```ts
type OrderSnapshot = {
  id: string;
  publicCode: string;
  buyerType: 'guest' | 'customer' | 'reseller';
  userId: string | null;
  guestEmail: string | null;
  currency: 'BOB' | 'USD';
  total: string;              // numeric en currency del pedido
  status: OrderStatus;
  expiresAt: string | null;   // ISO UTC
  needsAttention: boolean;
  accessTokenHash: Uint8Array | null; // server only
};
```

Authz: sesión dueña **o** token vs `access_token_hash` (helper Acceso). Emisión token = Checkout.

Escritura Pagos: `status`, `paid_at`, `needs_attention`, payments/refunds/ledger/webhook_events/audit/jobs.

---

## Capas / paths

Sin cambio de dirección de dependencias vs design previo:

`app` routes/actions → `features/payments/use-cases` → `data` → pool;  
`money.ts` / `idempotency.ts` / `webhook-verify.ts` puros;  
`providers/*` gated;  
UI checkout conformidad;  
migración provisional `db/migrations/0005_pagos.sql`.

---

## Matriz moneda ↔ método

```
order.currency=BOB → allow { qr_bob, wallet? }
  wallet? = userId != null && method enabled
order.currency=USD → allow { binance_pay }
```

Violation → `CURRENCY_METHOD_MISMATCH` (o `FORBIDDEN`).

---

## Payments — cambio aditivo (`amount_bob` existe)

Schema hoy: `currency`, `amount_expected`, `amount_received`, `amount_bob NOT NULL`, `rate_to_bob`.

**Propuesta aditiva (migración Pagos):**

1. Constraint método↔moneda (app + CHECK opcional):  
   - `wallet`\|`qr_bob` ⇒ `currency='BOB'`  
   - `binance_pay` ⇒ `currency='USD'` (o valor cerrado en **Q-USD-USDT**)
2. `amount_expected` / `amount_received` = montos en `payments.currency` (= `orders.currency`).  
   Confirmación: `amount_received` ≈ `amount_expected` (misma moneda; compare numeric).
3. `amount_bob`:  
   - **BOB:** `NOT NULL`, `amount_bob = amount_expected`.  
   - **USD:** hacer **nullable** (DROP NOT NULL) — opcional snapshot informativo vía `rate_to_bob` al crear/confirmar; **no** usar para validar confirmación.  
4. No borrar columnas; expand-contract.

Ledger/wallet siempre BOB → solo pagos BOB tocan `purchase_debit` / `refund_credit`.

---

## TX (resumen)

### TX-WalletPay (solo BOB)

Lock order (`pending_payment`, currency=BOB, not expired) + wallet → debit → payment confirmed (`amount_received=amount_expected`) → order paid → job `order.paid`. Sin HTTP.

### TX-ConfirmExternal

Tras query OK: si pending + monto OK en moneda pedido → confirmed+paid+job; si expired/mismatch/otro confirmed → refund path (USD: no wallet hasta Q-USD-REFUND).

### TX-Refund

Insert refund; si destination=wallet (solo BOB+user): un `refund_credit`; needs_attention; audit.

### TX-Expire

Order+open payments → expired.

---

## Evento `order.paid` — extensión antifraude

**Interfaz que Pagos expone (estable):**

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
  pagos[Pagos TX paid] -->|insert job order.paid| postQ[queue post_payment]
  postQ --> antifraude[Antifraude futuro]
  antifraude -->|ya / demora / retenido| entrega[Entrega]
```

- Pagos **no** conoce el gate: solo inserta el job.  
- Antifraude (fase posterior) puede ser el consumidor único de `post_payment` y encolar fulfillment cuando proceda.  
- Cambiar consumidores **no** exige cambiar Pagos si se respeta esta interfaz.  
- `specs/antifraude/` no existe: no diseñar scoring aquí.

---

## Webhooks / poll

Igual criterio previo: raw body → verify (Q-firma / Q-QR) → event row → query oficial → TX. Poll job por pago abierto; webhook adelanta `run_at`.

Binance: create/query docs oficiales; settlement USD/USDT = Q-USD-USDT.  
QR: sin cliente hasta Q-QR.

---

## API (borrador)

| Superficie | Notas |
|---|---|
| create/get payment | authz; rate limit; matriz moneda |
| webhooks binance / qr-bob | raw body |
| tick | CRON_SECRET timingSafeEqual |
| admin completeOriginalMethodRefund | role admin + audit |

Errores: extender codes (`CURRENCY_METHOD_MISMATCH`, `WALLET_CURRENCY`, `AMOUNT_MISMATCH`, …). UI por catálogo.

Display: BOB/USD formatters existentes; centavos solo donde el contrato UI lo pida — helper único testeado por moneda.

---

## Migración provisional `0005_pagos.sql`

```sql
-- migrate:up
CREATE UNIQUE INDEX uq_payments_one_open
  ON payments (order_id) WHERE status IN ('created', 'pending');

CREATE UNIQUE INDEX uq_ledger_one_reversal_per_payment
  ON wallet_ledger (payment_id) WHERE entry_type = 'purchase_reversal';

ALTER TABLE payments ALTER COLUMN amount_bob DROP NOT NULL;
-- app enforce: BOB => amount_bob IS NOT NULL AND amount_bob = amount_expected

-- migrate:down
ALTER TABLE payments ALTER COLUMN amount_bob SET NOT NULL; -- solo si no hay NULLs
DROP INDEX IF EXISTS uq_ledger_one_reversal_per_payment;
DROP INDEX IF EXISTS uq_payments_one_open;
```

Números de migración **provisionales** (nada aplicado). Regenerar `schema.sql` vía dbmate en apply. Sin CASCADE de historial.

**Nota:** Checkout debe permitir `orders.currency` ∈ {BOB,USD} **antes** — eso es migración Checkout, no Pagos.

---

## UI conformidad

- Métodos filtrados por `order.currency`.  
- QR solo flujo BOB.  
- Binance: CTA/redirect `checkout_url` (sin PayPal).  
- Wallet card solo BOB+sesión.  
- Countdown desde `expiresAt` server.  
- Tokens-only.

---

## Testing / mutation

Mutate: `money.ts` (compare multi-currency), idempotency, webhook-verify, decide débito (rechazo USD).  
Integración `playnex_test`; carreras; clock. Stryker en apply (P5).

---

## Seguridad situacional

Webhook firma; rate limit; cron secreto; montos server-side; allowlist; idempotency keys; hosts provider allowlist; deuda rate-limit multi-réplica heredada.

📚 Referencias cargadas: [constitution-fases/codigo, spec/explore pagos, schema payments, specs/catalogo ownership, specs/checkout, jobs-scheduling, data-safety, security, error-contract, mutation-testing]
