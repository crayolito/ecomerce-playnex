# Spec — Checkout (ENMIENDA multi-moneda · ResolvedUnitPrice · mig 0004 · alineación)

> Fuentes: explore.md + stakeholders + enmienda de alineación 2026-12-03. **Invalidá** spec previa (solo BOB / unit_price / 0003).
> **Checkpoint DEV: PENDIENTE**. Gate **sin sellar**.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

## Paths en scope

- `db/migrations/0004*`
- `.cursor/skills/database/schema/schema.sql`
- `src/features/checkout/**`
- `src/app/(shop)/checkout/**`
- `src/app/(shop)/pedido/**`
- `src/lib/errors/**`
- `src/lib/db/**`
- `src/lib/jobs/**`
- `tests/checkout/**`
- `data/checkout.ts`
- `data/checkout.types.ts`
- `data/checkout-pago.ts`
- `data/checkout-pago.types.ts`
- `scripts/pg-test-harness.mjs`
- `scripts/run-checkout-tests.mjs`
- `scripts/run-checkout-mutation-tests.mjs`
- `docs/pg-test-local.md`
- `.cursor/skills/database/schema/notes.md`
- `specs/checkout/**`

## Dominio cerrado
- Precio: re-resolve TX vía **ResolvedUnitPrice**. Sin unit_price() venta. Sin descuentos variante/fechas. Sin reseller_discount_pct.
- Audiencia: guest/customer/admin tienda → client; solo sesión reseller → reseller.
- Freeze siempre: currency BOB|USD, total, unitarios, price_audience, **`orders.fx_rate_to_bob` numeric(14,6) NOT NULL > 0**. Se congela **también en pedidos BOB** (guarda la tasa USD→BOB vigente al comprar). Nunca fx=1.
- **Tipo de cambio ausente (decisión cerrada):** si no existe fila vigente en `exchange_rates` (USD→BOB), crear pedido **BOB o USD falla de forma tipada `FX_RATE_MISSING`** y **no se crea nada** (pre-TX, sin fila `orders`/`order_items`/reserva). Nunca se asume una tasa.
  - (1) **Requisito de go-live:** cargar una tasa USD→BOB antes de abrir ventas.
  - (2) **Aviso admin:** el admin de FX muestra un aviso visible cuando no existe tasa vigente.
  - (3) **Test:** caso cubierto en la suite nivel 3 (falla tipada, cero escrituras).
- discount_total=0. Métodos: BOB qr_bob|wallet (no guest wallet); USD binance_pay. Mismatch → CURRENCY_METHOD_MISMATCH. Guest+wallet → WALLET_NOT_FOR_GUEST.
- Turnstile **Must** en crear pedido de invitado **y en recuperar mis pedidos** → CAPTCHA_FAILED (mismo manejo) + rate limit. Sin DevTools/cupón. Poll 5s.
- Pagos dueño →paid + order.paid. Checkout no inserta payments ni emite evento.

## Snapshots de `order_items` (freeze por línea)
- `list_price` (NOT NULL): precio de lista resuelto en `orders.currency` al momento de comprar (= `ResolvedUnitPrice.amount`). Como no hay descuentos por variante/% reseller, `unit_price = list_price`.
- `promo_discount_pct` = **0** y `reseller_discount_pct` = **0** (siempre; columnas NOT NULL del baseline, sin efecto).
- `unit_price` = `list_price`; `line_total` = `unit_price × quantity` (CHECK baseline).
- Costo (snapshot informativo, no se muestra al cliente):
  - Variante **DERIVADO** (slot derivado del costo): `cost_amount`/`cost_currency` = costo de la variante; `cost_fx_rate` = tasa USD→BOB usada en la resolución (= `orders.fx_rate_to_bob`); `cost_bob` = costo unitario en Bs.
  - Variante **MANUAL**: `cost_amount`/`cost_currency` = costo de la variante si está cargado, si no NULL; `cost_fx_rate` = NULL; `cost_bob` = costo en Bs si conocido, si no NULL.

## Must
1. Create order + freeze (incl. `fx_rate_to_bob`) + reserva SKIP LOCKED + jobs + StartPayment post-commit
2. Idempotencia mig **0004**
3. Turnstile guest create **+ recover**
4. Expire dueño Checkout
5. Get-by-token + poll
6. Recover últimos 10 (Turnstile + RL)
7. Claim order_issue
8. Link + EMAIL_NOT_VERIFIED
9. error-contract + RL + audit
10. Mig **0004_checkout.sql** documentada
11. Nivel 3 + mutation totales/moneda/idempotencia + 2º eje
12. Retención idempotency/email
13. FX ausente → `FX_RATE_MISSING` sin escrituras + aviso admin + test (decisión B)

## AC clave
- AC-MIG: currency BOB|USD; price_audience; `fx_rate_to_bob` numeric(14,6) NOT NULL >0 (backfill última tasa o FAIL); idempotency_keys; ix guest_email; unique order_issue; no DROP legado items; no plan 0003_checkout
- AC-C: ignore price/total/role cliente; ResolvedUnitPrice por línea; matriz métodos; idempotency; FX fail-closed; invariantes line_total/total
- AC-FX: sin `exchange_rates` vigente → `FX_RATE_MISSING` para pedido BOB **y** USD, sin fila `orders`/`order_items`/stock reservado; pedido con tasa → `orders.fx_rate_to_bob` NOT NULL igual a la tasa vigente, también BOB
- AC-G: `list_price` NOT NULL = amount resuelto; `promo_discount_pct`=0 y `reseller_discount_pct`=0; `unit_price`=`list_price`; snapshots de costo coherentes con DERIVADO vs MANUAL
- AC-E: expire condicional; no-op si paid; sweep ≤20
- AC-A: token allowlist; recover genérico + **Turnstile** (CAPTCHA_FAILED); claim/link
- AC-S: Stryker mutantes vivos dinero/authz = fail

## Codes
IDEMPOTENCY_CONFLICT, VARIANT_UNAVAILABLE, INSUFFICIENT_STOCK, INPUT_DATA_INVALID, GUEST_EMAIL_MISMATCH, WALLET_NOT_FOR_GUEST, CURRENCY_METHOD_MISMATCH, CAPTCHA_FAILED, EMAIL_NOT_VERIFIED, ORDER_NOT_FOUND.
Propagar: **FX_RATE_MISSING**, VARIANT_PRICE_INCOMPLETE, PRICE_CURRENCY_INVALID.

## Rate limits (1 réplica)
Create 10/10min IP · Recover 5/h IP · Poll 60/min IP · Claim 10/h IP · Link 10/h user

## Captcha
**Cloudflare Turnstile** (cerrado). Verify server-side pre-TX en `src/features/checkout/lib/turnstile/verify.ts`: `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` (JSON o form: `secret` + `response`, `remoteip` opcional). Token ≤2048 chars, validez 300 s, un solo uso. `success: false` / timeout / secret ausente → `CAPTCHA_FAILED` (falla cerrada, sin bypass). Superficies: guest create + recuperar mis pedidos (recover). Nombres de variables site/secret = **NO VERIFICADO** (no están en `.env.example`).

## Email
Puerto tipado `TransactionalEmail` (firma alineada con `specs/cuenta/design.md` §5). Adaptador concreto: **Gmail SMTP** post-commit (nunca dentro de TX). Variables verificadas en `.env.example`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` (app password). From distinto de `SMTP_USER` = **NO VERIFICADO**. Riesgo aceptado: topes Gmail (500 personal/trial o 2000 Workspace/día; 100 destinatarios SMTP), app password, entregabilidad débil de enlaces-credencial. Migrar a Postmark/Resend/SES = diferido #2 de `specs/cuenta` (no se suma un 4º diferido aquí).

## Reembolso invitados (RESUELTA — dueño Pagos)
Invitado sin `user_id` → `refunds.destination='original_method'`, devolución MANUAL por el método original; admin la marca `done` con `processed_by`/`processed_at`/`external_ref`; **sin** ledger de billetera. Usuarios con `user_id` → siempre wallet BOB (convertido con `orders.fx_rate_to_bob`). Ver `specs/pagos/`.

## Diferidos (3)
1. StartPayment real + payments + order.paid — Pagos
2. email_verified_at — Acceso
3. order.release — Entrega

Checkpoint aprobación — **PENDIENTE**.

📚 Referencias: constitution-codigo, constitution-fases, error-contract, mutation-testing, database, security, jobs-scheduling, explore.md

Aprobado por dev: 2026-12-06 sha256:3b49d58fb32f
