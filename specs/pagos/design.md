# Design — Pagos y billetera

> Feature: `pagos` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03  
> Fuentes: `specs/pagos/spec.md` + `specs/pagos/explore.md`.  
> **🔔 Checkpoint aprobación DEV: PENDIENTE**  
> Propose omitido como archivo aparte: dirección + alternativa viven aquí (§Enfoque).

---

## Enfoque y alternativa (propose embebido)

| | Enfoque elegido (A) | Alternativa más simple (B) |
|---|---|---|
| Cola | Tabla `jobs` ya en baseline + tick HTTP con `CRON_SECRET` | pg-boss / Redis |
| Confirmación | Webhook disparador → consulta oficial; poll lento backup | Solo poll agresivo |
| Capas | Feature `payments` + lib puro montos/firma; routes/actions delgados | Todo en route handlers |
| Externos | Adapters tras Q1–Q3; núcleo wallet primero | Esperar ambos proveedores para cualquier apply |

**Elegido A.** Criterio: menos runtime nuevo en VPS compartido; cumple jobs-scheduling nivel 0–2; riesgo ALTO exige plan escalonado (núcleo → adapters).

**Plan escalonado (rollback por paso):**

1. `0004` + dominio montos/idempotencia/ledger helpers + tests  
2. Wallet pay + expire + job enqueue + tick stub  
3. Refunds + admin acción + UI billetera  
4. UI checkout/pago cableada a métodos enabled  
5. Adapters Binance/QR **solo** tras Q1–Q3  
Rollback: revert commit del paso; DDL `0004` down si aún no hay filas de negocio (dump antes si las hay).

---

## Versión del contrato

- **HTTP nuevo** (interno + webhooks + create/get pago): versión implícita v1 sin prefix `/v1` (mismo patrón tienda). Agregar fields = expand; quitar/renombrar = BREAKING.  
- **Evento `order.paid`**: contrato fijo abajo; cambiar shape = BREAKING para fase Entrega.  
- **DDL `0004`**: aditiva.

---

## Contrato con Checkout — PROPUESTO (reconciliar)

> **Marca: RECONCILIAR** cuando exista `specs/checkout/`. No hay `specs/checkout/` hoy.

### OrdenSnapshot (lectura Pagos)

```ts
type OrderSnapshot = {
  id: string;                 // uuid
  publicCode: string;
  buyerType: 'guest' | 'customer' | 'reseller';
  userId: string | null;
  guestEmail: string | null;
  totalBob: string;           // numeric as string
  currency: 'BOB';
  status: 'pending_payment' | 'paid' | 'fulfilling' | 'completed' | 'expired' | 'cancelled';
  expiresAt: string | null;   // ISO UTC
  needsAttention: boolean;
  accessTokenHash: Uint8Array | null; // solo server
};
```

### Transiciones que escribe Pagos

| Desde | Hacia | Quién |
|---|---|---|
| `pending_payment` | `paid` | confirm wallet o consulta oficial OK + monto igual |
| `pending_payment` | `expired` | job expiración |
| `paid` | — | Pagos **no** escribe más estados de pedido |

Campos escritos: `status`, `paid_at`, `needs_attention`, `updated_at`.

### Authz pedido

- Sesión: `session.userId === order.userId`.  
- Invitado / link: opaque token → hash timing-safe vs `orders.access_token_hash` (helper Acceso). Checkout define emisión del token; Pagos solo verifica.

---

## Capas y paths

```
app/(shop)/checkout/pago/**          page (RSC) — carga datos, pasa props
app/api/payments/**                  Controllers HTTP (create/get) opcional si no Actions
app/api/webhooks/binance-pay/**      Controller webhook (raw body)
app/api/webhooks/qr-bob/**           Controller webhook (tras Q3)
app/api/internal/jobs/tick/route.ts  Controller tick
features/checkout/**                 Presentación (conformidad)
features/payments/actions.ts         Controllers Action
features/payments/use-cases.ts       Orquestación TX
features/payments/data.ts            Repos SQL server-only
features/payments/money.ts           Puro: compare amounts
features/payments/idempotency.ts     Puro: keys / decide replay
features/payments/webhook-verify.ts  Puro/adapter: verify signature
features/payments/providers/*        Adapters HTTP externos (gated Q1–Q3)
features/account/**                  Lectura ledger UI
lib/db/*, lib/session/*, lib/errors/*, lib/rate-limit/*  Reuso Acceso
db/migrations/0004_pagos.sql
```

Dependencias **hacia adentro**: UI → actions/use-cases → data → pool. Providers no importan UI. `money`/`idempotency` sin `pg`/`next`.

---

## Máquina de estados

### Pedido (subset Pagos)

```
pending_payment --[confirm OK]--> paid --> (Entrega consume job)
pending_payment --[expires_at]--> expired
expired --[late provider OK]--> expired (refund; needs_attention)
```

### Pago

```
created → pending → confirmed
                 → failed | expired | mismatch
```

Reglas:

- ≤1 `confirmed` / order (`uq_payments_one_confirmed`).  
- ≤1 abierto `created|pending` / order (`0004`).  
- `mismatch` no es `confirmed`.  
- Confirmación externa: webhook → query; nunca confiar solo en el push.

---

## Límites de transacción

### TX-WalletPay

1. `BEGIN`  
2. Lock order `FOR UPDATE` — status debe ser `pending_payment` y `expires_at > now`  
3. Lock wallet `FOR UPDATE` (crear wallet `ON CONFLICT DO NOTHING` antes si falta)  
4. Insert payment `pending`→ path directo a confirmed en misma TX  
5. Insert `wallet_ledger` `purchase_debit` amount negativo, key `pay:<paymentId>`  
6. Update payment `confirmed` + `amount_received = amount_bob`  
7. Update order `paid` + `paid_at`  
8. Insert job `order.paid`  
9. `COMMIT`  
Sin HTTP.

### TX-ConfirmExternal

1. Tras query OK y firma previa validada  
2. Lock order + evaluar status  
3. Si `pending_payment` y monto igual → confirmed + paid + job  
4. Si `expired` → refund path (TX-Refund)  
5. Si monto ≠ → `mismatch` + TX-Refund  
6. Si ya `paid` con otro payment → refund path para este cobro  
Unique violations = idempotencia / ganador de carrera.

### TX-Refund

- Insert `refunds`  
- Si destination wallet: ensure wallet; insert `refund_credit` key `refund:<refundId>`  
- Set `needs_attention`  
- `audit_log`  
- Un crédito por refund (unique).

### TX-Expire

- Order → `expired`; open payments → `expired`.

---

## Evento `order.paid` (contrato Entrega)

```json
{
  "queue": "fulfillment",
  "type": "order.paid",
  "dedup_key": "order.paid:<orderId>",
  "payload": {
    "orderId": "<uuid>",
    "paymentId": "<uuid>",
    "paidAt": "<ISO-8601 UTC>"
  }
}
```

Consumidor: **fase Entrega** (diferido #3). Pagos solo inserta.

---

## Webhooks y poll

1. Leer `request.text()` / raw bytes **antes** de `JSON.parse`.  
2. Verificar firma (algoritmo = Q2 / Q3). Constant-time compare de digest/HMAC.  
3. Inválida → 401/400 + security log (ip, ts, source, correlationId) — **sin** raw body.  
4. Válida → upsert lógico `webhook_events`; si `processed_at` set → return 200.  
5. Encolar/ejecutar query oficial; aplicar TX-ConfirmExternal.  
6. Marcar `processed_at`.

Poll job: `type=payments.poll`, payload `{ paymentId }`, `run_at` = now + backoff(attempt)+jitter. Max attempts acotado. Webhook puede `UPDATE jobs SET run_at=now()` del poll pendiente.

---

## Providers (diseño de puertos; implementaciones gated)

```ts
interface PaymentProvider {
  readonly code: 'binance_pay' | 'qr_bob';
  createPayment(input: CreateProviderInput): Promise<ProviderCreateResult>;
  queryPayment(providerRef: string): Promise<ProviderQueryResult>;
  verifyWebhook(headers: Headers, rawBody: string): Promise<WebhookVerifyResult>;
}
```

Hasta Q1–Q3: **no** registrar adapters en el composition root. `wallet` no implementa este puerto.

### Binance (borrador post-Q1/Q2)

- Create: `POST /binancepay/openapi/v2/order`  
- Query: `POST /binancepay/openapi/v2/order/query`  
- Outbound sign: HMAC-SHA512 payload `timestamp\nnonce\nbody\n`  
- Webhook: según Q2 (RSA certs **o** HMAC — uno)

### QR Bs (borrador post-Q3)

- OpenBCB o ATC según elección.  
- Si webhook sin firma de body (ATC): verificar header secreto + **obligatorio** query antes de confirmar.

---

## API / Actions (borrador)

| Superficie | Auth | Notas |
|---|---|---|
| `createPayment` Action o `POST /api/payments` | sesión o order token | rate limit |
| `getPayment` | idem | allowlist |
| `POST /api/webhooks/binance-pay` | firma proveedor | raw body |
| `POST /api/webhooks/qr-bob` | firma/header según Q3 | raw body |
| `POST /api/internal/jobs/tick` | `Authorization: Bearer CRON_SECRET` | timingSafeEqual |
| Admin `completeOriginalMethodRefund` | `role===admin` | audit_log |

Errores: extender `codes.ts` — ejemplos: `PAYMENT_METHOD_DISABLED`, `ORDER_NOT_PAYABLE`, `PAYMENT_EXPIRED`, `WALLET_INSUFFICIENT`, `AMOUNT_MISMATCH`, `WEBHOOK_INVALID`, `REFUND_NOT_FOUND`. Mapear HTTP vía error-contract. UI cataloga mensajes.

Unidades monetarias:

- BD / dominio: `numeric` BOB 2 decimales (string en TS).  
- UI: centavos enteros (`QrPaymentProps.amountCentavos`) = `round(total*100)` con helper único testeado.

---

## Migración `0004_pagos.sql` (contenido previsto)

```sql
-- migrate:up
CREATE UNIQUE INDEX uq_payments_one_open
  ON payments (order_id)
  WHERE status IN ('created', 'pending');

CREATE UNIQUE INDEX uq_ledger_one_reversal_per_payment
  ON wallet_ledger (payment_id)
  WHERE entry_type = 'purchase_reversal';

-- migrate:down
DROP INDEX IF EXISTS uq_ledger_one_reversal_per_payment;
DROP INDEX IF EXISTS uq_payments_one_open;
```

Sin DROP de tablas de negocio. Sin CASCADE nuevos. Grants: sin ampliar DELETE allowlist.

Tras apply migrate: regenerar `schema.sql` con dbmate (`schema_file`) — skill database.

---

## UI conformidad

- Reusar `PaymentMethodStep`, cards, `QrPaymentView`, `QrCodeDisplay`, `PaymentDetails`.  
- Mapear ids UI: `binance_pay` / `qr_bob` / `wallet` (dejar de usar `binance-pay`, `qr-boliviano`, `paypal`).  
- Server Components cargan métodos enabled + order totals; client solo interacción.  
- Countdown: `expiresAt` ISO del pago server.  
- Billetera cuenta: listar `wallet_ledger` del user (paginado); saldos header desde `wallets`.  
- Tokens `bg|surface|text|muted|action|warning|brand|success|danger`; cero hex producto.

---

## Testing design

| Módulo mutate (Stryker) | Por qué |
|---|---|
| `features/payments/money.ts` | compare montos |
| `features/payments/idempotency.ts` | replay / keys |
| `features/payments/webhook-verify.ts` | firma |
| `features/payments/use-cases.ts` (débito decide) | wallet path |

Runner: detectar `node --test` → Stryker **command** runner si no hay vitest/jest. Thresholds high 80 / low 60; break solo en esos archivos con acuerdo. Instalar deps en apply (toca `package.json`).

Integración: harness `playnex_test`; TX rollback por test; concurrencia real (`Promise.all` dos clients).

Clock: inyectar `Clock` como Acceso.

---

## Seguridad situacional (checklist)

| Señal | Control |
|---|---|
| Webhook entrante | Firma raw body + dedup + no log body |
| API pública create | Rate limit + authz objeto |
| Cron tick | Bearer secreto timing-safe |
| Dinero | Server-side amounts; allowlist writes |
| Idempotency | keys ledger + webhook_events + job dedup |
| SSRF | Providers solo hosts allowlist oficiales |
| Multi-réplica rate limit | Deuda heredada Acceso |

---

## Observabilidad

- Security log: webhook invalid, authz deny, admin refund.  
- Tick: start/end/duration/items/`correlationId`.  
- Logging debug opt-in; nunca secretos.

---

## Fuera de este design

Vemper, deliveries, chat, admin methods UI, recarga wallet, Dokploy cron apply, Auth.js.

📚 Referencias cargadas: [constitution-fases.mdc, constitution-codigo.mdc, specs/pagos/spec.md, explore.md, database/SKILL.md, jobs-scheduling.md, data-safety.md, security.md, error-contract, mutation-testing, nextjs rol-por-archivo/deploy-runtime, patterns-by-layer, frontend conformidad]
