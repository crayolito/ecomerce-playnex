# Design — Checkout (ENMIENDA multi-moneda)

> Propose omitido. **Checkpoint design DEV: PENDIENTE**. Gate sin sellar.

## Invalidación
unit_price/reseller% → ResolvedUnitPrice · 0003 → **0004** · amountBob → amount+BOB|USD+priceAudience+fxRateUsdBob · captcha no → **Turnstile**.

## ADR
- A: jobs Postgres SKIP LOCKED para expire/email
- B: Turnstile (vs hCaptcha/reCAPTCHA) verify pre-TX → CAPTCHA_FAILED
- C: TransactionalEmail puerto; Postmark recomendado; vendor bloqueado

## Capas
Actions (Zod/RL/Turnstile) → use-cases → data/repos → ports: CatalogPricePort | StartPaymentPort | TransactionalEmail | ReleaseStockPort

Mig: `db/migrations/0004_checkout.sql`  
Turnstile: `src/features/checkout/lib/turnstile/verify.ts`  
Tests: `tests/checkout/**` + Stryker mutate totales/moneda/idempotencia

## Mig 0004 (conceptual)
- CHECK currency IN (BOB,USD)
- price_audience client|reseller
- fx_rate_usd_bob numeric(14,6) NOT NULL >0; backfill última tasa o FAIL
- idempotency_keys + GRANT DELETE; ix guest_email; unique order_issue open
- items promo/reseller pct = 0; NO DROP

## Create flow
pre: Zod+RL+(guest Turnstile)+matriz métodos  
TX: audience, FX, ResolvedUnitPrice por línea, reserve SKIP LOCKED, freeze order, jobs, audit  
post: StartPaymentPort (fallo tipado no borra pedido; prohibido fingir paid)

## StartPaymentCommand
```ts
{
  orderId, publicCode, amount, currency: 'BOB'|'USD',
  buyerType, userId, priceAudience, fxRateUsdBob,
  expiresAt, methodCode, correlationId
}
```
Checkout no inserta payments ni emite order.paid. Cadena: Pagos paid → post_payment order.paid → Antifraude → order.release.

## Estados
pending_payment/expired = Checkout · paid = Pagos · fulfilling/completed = Entrega

## Señales sin editar
Catálogo auto_convert/0002 vs MANUAL|DERIVADO/0003 · Antifraude FX vigente vs freeze · Pagos fx_rate_to_bob alias de fx_rate_usd_bob

## Pendientes DEV
Aprobar spec+design · email vendor · reembolso invitados A/B/C · Turnstile keys

📚 Referencias: constitution-codigo, constitution-fases, database, error-contract, jobs-scheduling, security, explore, spec
