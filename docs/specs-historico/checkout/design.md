# Design — Checkout (ENMIENDA multi-moneda · alineación)

> Propose omitido. **Checkpoint design DEV: PENDIENTE**. Gate sin sellar.

## Invalidación
unit_price/reseller% → ResolvedUnitPrice · 0003 → **0004** · amountBob → amount+BOB|USD+priceAudience+**fx_rate_to_bob** · captcha no → **Turnstile (create guest + recover)** · `orders.total_usd` → **no existe** (`orders.total` en `orders.currency`).

## ADR
- A: jobs Postgres SKIP LOCKED para expire/email
- B: **Cloudflare Turnstile** verify pre-TX → `CAPTCHA_FAILED` (módulo único; Cuenta lo reusa)
- C: Puerto `TransactionalEmail`; adaptador **Gmail SMTP** (variables `.env.example`); riesgo Gmail aceptado; migrar a proveedor transaccional = diferido #2 de Cuenta

## Capas
Actions (Zod/RL/Turnstile) → use-cases → data/repos → ports: CatalogPricePort | StartPaymentPort | TransactionalEmail | ReleaseStockPort

Mig: `db/migrations/0004_checkout.sql`
Turnstile: `src/features/checkout/lib/turnstile/verify.ts` — `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` (`secret` + `response`; `remoteip` opcional). Nombres env site/secret = **NO VERIFICADO**; sin secret ⇒ falla cerrada.
Tests: `tests/checkout/**` + Stryker mutate totales/moneda/idempotencia

## Puerto `TransactionalEmail` (dueño Checkout; Cuenta consume)

Firma alineada con `specs/cuenta/design.md` §5 (sin segundo puerto):

```ts
type TransactionalEmailMessage =
  | { template: "cuenta.email_verify"; to: string; variables: { fullName: string; verifyUrl: string; expiresInHours: number } }
  | { template: "cuenta.password_reset"; to: string; variables: { fullName: string; resetUrl: string; expiresInMinutes: number } }
  | { template: "cuenta.account_exists"; to: string; variables: { fullName: string; loginUrl: string; forgotUrl: string } };

type SendResult =
  | { ok: true; providerMessageId: string | null }
  | { ok: false; code: string; retryable: boolean };

interface TransactionalEmailPort {
  send(message: TransactionalEmailMessage & { correlationId: string; idempotencyKey: string }): Promise<SendResult>;
}
```

Adaptador Gmail SMTP: lee `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`; render de plantilla + envío **después** del commit. No loguear `variables` (pueden contener tokens). From ≠ `SMTP_USER` = **NO VERIFICADO**.

## Mig 0004 (conceptual)
- CHECK currency IN (BOB, USD)
- `price_audience` client|reseller
- **`fx_rate_to_bob` numeric(14,6) NOT NULL CHECK (> 0)** — nombre ÚNICO (Catálogo/Pagos/Antifraude leen el mismo). Se congela SIEMPRE, también en pedidos BOB.
- backfill de la última tasa USD→BOB al aplicar; si no hay tasa → la migración **FAIL** (go-live exige cargar tasa antes).
- idempotency_keys + GRANT DELETE; ix guest_email; unique order_issue open
- items promo/reseller pct = 0; NO DROP

## Create flow
pre: Zod + RL + **Turnstile (create guest)** + matriz métodos + **lookup de tasa (última fila `exchange_rates` USD→BOB)**.
- Sin tasa vigente → `FX_RATE_MISSING` **antes de abrir TX**: no se crea `orders`, ni `order_items`, ni se reserva stock. Aplica a pedido **BOB y USD**.
- Con tasa → se propaga al freeze.

TX: audience, ResolvedUnitPrice por línea, reserve SKIP LOCKED, freeze order (`currency`, `total`, `fx_rate_to_bob`, `price_audience`), snapshots de items, jobs, audit.
post: StartPaymentPort (fallo tipado no borra pedido; prohibido fingir paid).

## Snapshots de `order_items`
| Campo | DERIVADO (slot del costo) | MANUAL |
|---|---|---|
| `list_price` (NOT NULL) | amount resuelto en `orders.currency` | amount resuelto en `orders.currency` |
| `promo_discount_pct` | 0 | 0 |
| `reseller_discount_pct` | 0 | 0 |
| `unit_price` | = `list_price` | = `list_price` |
| `line_total` | `unit_price × quantity` | `unit_price × quantity` |
| `cost_amount` / `cost_currency` | costo de la variante | costo de la variante o NULL |
| `cost_fx_rate` | tasa USD→BOB usada (= `orders.fx_rate_to_bob`) | NULL |
| `cost_bob` | costo unitario en Bs | costo en Bs si conocido, si no NULL |

## StartPaymentCommand
```ts
{
  orderId, publicCode, amount, currency: 'BOB'|'USD',
  buyerType, userId, priceAudience, fxRateToBob,
  expiresAt, methodCode, correlationId
}
```
`fxRateToBob` se toma de `orders.fx_rate_to_bob` (congelado), nunca de `exchange_rates` vigente.

Checkout no inserta payments ni emite order.paid. Cadena: Pagos paid → post_payment order.paid → Antifraude → order.release.

## Contratos con vecinos (alineados)
- **Catálogo**: consume `ResolvedUnitPrice`. El admin de FX (A-FX de Catálogo) muestra aviso visible cuando no hay tasa vigente (requisito de go-live); Checkout solo lo consume.
- **Pagos**: usa `orders.fx_rate_to_bob` para refund BOB de pedidos USD.
- **Antifraude**: lee `orders.fx_rate_to_bob` congelada (no tasa viva, no `payments.rate_to_bob`).

## Estados
pending_payment/expired = Checkout · paid = Pagos · fulfilling/completed = Entrega

## Pendientes DEV
Aprobar spec+design. Gate sin sellar. (Email vendor y Turnstile cerrados en esta enmienda; nombres Turnstile env = NO VERIFICADO.) Reembolso invitados: **resuelto** (Pagos, `original_method`).

📚 Referencias: constitution-codigo, constitution-fases, database, error-contract, jobs-scheduling, security, explore, spec
