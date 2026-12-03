# Tasks — Checkout (ENMIENDA alineación)

> Apply **bloqueado** hasta OK spec+design + `sdd-gate.mjs approve specs/checkout`.
> Mig **0004_checkout.sql**. Precio **ResolvedUnitPrice**. Captcha **Turnstile (create + recover)**. Sin stubs que fingen paid. Sin plan 0003_checkout.

## Preflight
- [ ] P0 Acceso main + contrato ResolvedUnitPrice (Catálogo 0003)
- [ ] P1 Gate approve specs/checkout
- [ ] P2 Email vendor (bloquea solo adapter)
- [ ] P3 Turnstile keys
- [ ] P4 Tasa USD→BOB cargada (go-live) + aviso admin sin tasa (contrato Catálogo A-FX)

## U0 — codes + input_schema + mig 0004
1. [ ] Codes + CAPTCHA_FAILED + CURRENCY_METHOD_MISMATCH + FX_RATE_MISSING
2. [ ] input-schema.v1 si ausente
3. [ ] `0004_checkout.sql` (`currency` BOB|USD, `price_audience`, `fx_rate_to_bob` NOT NULL >0, backfill última tasa o FAIL) + tests mig gated

## U1 — create dinero
4. [ ] CatalogPricePort consume ResolvedUnitPrice (cero unit_price SQL venta)
5. [ ] FX pre-TX: lookup última `exchange_rates`; sin tasa → `FX_RATE_MISSING` sin escrituras (BOB y USD)
6. [ ] DAL stock SKIP LOCKED + ReleaseStockPort
7. [ ] Repo orders freeze (`fx_rate_to_bob` siempre, incl. BOB)
8. [ ] Snapshots `order_items` (list_price=unit_price, pct=0, costo DERIVADO vs MANUAL)
9. [ ] createOrder TX + StartPayment post-commit
10. [ ] Tests nivel 3 dinero/moneda/idempotencia/FX ausente

## U2 — expire
11. [ ] Expire job + sweep + carrera vs paid

## U3 — acceso
12. [ ] Get-by-token + poll
13. [ ] Recover + **Turnstile (CAPTCHA_FAILED)** + RL
14. [ ] Claim + link

## U4 — puertos
15. [ ] Turnstile verify (create guest + recover)
16. [ ] TransactionalEmail port (adapter tras P2)
17. [ ] StartPaymentPort tipado multi-moneda (binding = diferido Pagos)

## U5 — UI
18. [ ] Checkout sin cupón; moneda; Turnstile guest
19. [ ] /pedido/[token]

## U6 — mutation + verify
20. [ ] Stryker mutate set
21. [ ] Suite PG + sdd:verify

## Diferidos
1. Adapter Pagos + order.paid
2. email_verified_at Acceso
3. order.release Entrega
