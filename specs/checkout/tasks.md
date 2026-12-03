# Tasks — Checkout (ENMIENDA)

> Apply **bloqueado** hasta OK spec+design + `sdd-gate.mjs approve specs/checkout`.  
> Mig **0004_checkout.sql**. Precio **ResolvedUnitPrice**. Captcha **Turnstile**. Sin stubs que fingen paid. Sin plan 0003_checkout.

## Preflight
- [ ] P0 Acceso main + contrato ResolvedUnitPrice (Catálogo 0003)
- [ ] P1 Gate approve specs/checkout
- [ ] P2 Email vendor (bloquea solo adapter)
- [ ] P3 Turnstile keys

## U0 — codes + input_schema + mig 0004
1. [ ] Codes + CAPTCHA_FAILED + CURRENCY_METHOD_MISMATCH
2. [ ] input-schema.v1 si ausente
3. [ ] `0004_checkout.sql` + tests mig gated

## U1 — create dinero
4. [ ] CatalogPricePort consume ResolvedUnitPrice (cero unit_price SQL venta)
5. [ ] DAL stock SKIP LOCKED + ReleaseStockPort
6. [ ] Repo orders freeze
7. [ ] createOrder TX + StartPayment post-commit
8. [ ] Tests nivel 3 dinero/moneda/idempotencia/FX

## U2 — expire
9. [ ] Expire job + sweep + carrera vs paid

## U3 — acceso
10. [ ] Get-by-token + poll
11. [ ] Recover + Turnstile
12. [ ] Claim + link

## U4 — puertos
13. [ ] Turnstile verify
14. [ ] TransactionalEmail port (adapter tras P2)
15. [ ] StartPaymentPort tipado multi-moneda (binding = diferido Pagos)

## U5 — UI
16. [ ] Checkout sin cupón; moneda; Turnstile guest
17. [ ] /pedido/[token]

## U6 — mutation + verify
18. [ ] Stryker mutate set
19. [ ] Suite PG + sdd:verify

## Diferidos
1. Adapter Pagos + order.paid
2. email_verified_at Acceso
3. order.release Entrega
