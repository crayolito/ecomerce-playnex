# Tasks — Checkout (ENMIENDA alineación)

> Apply **bloqueado** hasta OK spec+design + `sdd-gate.mjs approve specs/checkout`.
> Mig **0004_checkout.sql**. Precio **ResolvedUnitPrice**. Captcha **Turnstile (create + recover)**. Sin stubs que fingen paid. Sin plan 0003_checkout.

## Preflight
- [ ] P0 Acceso main + contrato ResolvedUnitPrice (Catálogo 0003)
- [ ] P1 Gate approve specs/checkout
- [ ] P2 Adaptador Gmail SMTP del puerto `TransactionalEmail` (variables `SMTP_*` de `.env.example`; envío post-commit)
- [ ] P3 Turnstile: nombres site/secret **NO VERIFICADO** — sin secret ⇒ falla cerrada (no bypass)
- [ ] P4 Tasa USD→BOB cargada (go-live) + aviso admin sin tasa (contrato Catálogo A-FX)

## U0 — codes + input_schema + mig 0004
1. [x] Codes + CAPTCHA_FAILED + CURRENCY_METHOD_MISMATCH + FX_RATE_MISSING
2. [x] input-schema.v1 si ausente
3. [x] `0004_checkout.sql` (`currency` BOB|USD, `price_audience`, `fx_rate_to_bob` NOT NULL >0, backfill última tasa o FAIL) + tests mig gated

## U1 — create dinero
4. [x] CatalogPricePort consume ResolvedUnitPrice (cero unit_price SQL venta)
5. [x] FX pre-TX: lookup última `exchange_rates`; sin tasa → `FX_RATE_MISSING` sin escrituras (BOB y USD)
6. [x] DAL stock SKIP LOCKED + ReleaseStockPort
7. [x] Repo orders freeze (`fx_rate_to_bob` siempre, incl. BOB)
8. [x] Snapshots `order_items` (list_price=unit_price, pct=0, costo DERIVADO vs MANUAL)
9. [x] createOrder TX + StartPayment post-commit
10. [x] Tests nivel 3 dinero/moneda/idempotencia/FX ausente

## U2 — expire
11. [x] Expire job + sweep + carrera vs paid

## U3 — acceso
12. [x] Get-by-token + poll
13. [x] Recover + **Turnstile (CAPTCHA_FAILED)** + RL
14. [x] Claim + link

## U4 — puertos
15. [x] Turnstile verify (`siteverify`; guest create + recover; tests: token inválido/ausente, `success:false`, timeout/red, secret ausente → `CAPTCHA_FAILED`; fuera de TX; sin log del token; fallo no crea pedido)
16. [x] TransactionalEmail port + adaptador Gmail SMTP (P2); firma alineada con Cuenta §5
17. [x] StartPaymentPort tipado multi-moneda (binding = diferido Pagos)

## U5 — UI
18. [x] Checkout sin cupón; moneda; Turnstile guest
19. [x] /pedido/[token]

## U6 — mutation + verify
20. [x] Stryker mutate set (módulos puros money/party/fx/stock-plan + method-matrix/idempotency/stock; break 100; create-order orquestación = test:checkout PG)
21. [x] Suite PG + sdd:verify

## Post-cierre (2026-12-07)

22. [x] `releaseStockForOrder` filtra `orders.status IN ('expired','cancelled')` — `paid` no-op (`tests/checkout/release-stock-paid.test.ts`)

## Diferidos
1. Adapter Pagos + order.paid
2. email_verified_at Acceso
3. order.release Entrega
4. Orquestación: tick/cron Checkout para `sweepExpireJobs` (hoy vive en `pagos-tick`; deuda aceptada)
