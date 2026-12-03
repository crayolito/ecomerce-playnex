# Spec — Checkout (ENMIENDA multi-moneda · ResolvedUnitPrice · mig 0004)

> Fuentes: explore.md + stakeholders. **Invalidá** spec previa (solo BOB / unit_price / 0003).  
> **Checkpoint DEV: PENDIENTE**. Gate **sin sellar**.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/constitution-fases.mdc e3160314

## Dominio cerrado
- Precio: re-resolve TX vía **ResolvedUnitPrice**. Sin unit_price() venta. Sin descuentos variante/fechas. Sin reseller_discount_pct.
- Audiencia: guest/customer/admin tienda → client; solo sesión reseller → reseller.
- Freeze siempre: currency BOB|USD, total, unitarios, price_audience, **fx_rate_usd_bob NOT NULL**. Sin tasa → FX_RATE_MISSING. Nunca fx=1.
- discount_total=0. Métodos: BOB qr_bob|wallet (no guest wallet); USD binance_pay. Mismatch → CURRENCY_METHOD_MISMATCH. Guest+wallet → WALLET_NOT_FOR_GUEST.
- Pagos dueño →paid + order.paid. Checkout no inserta payments ni emite evento.
- Turnstile Must guest create+recover → CAPTCHA_FAILED. Sin DevTools/cupón. Poll 5s.

## Must
1. Create order + freeze + reserva SKIP LOCKED + jobs + StartPayment post-commit
2. Idempotencia mig **0004**
3. Turnstile guest create+recover
4. Expire dueño Checkout
5. Get-by-token + poll
6. Recover últimos 10
7. Claim order_issue
8. Link + EMAIL_NOT_VERIFIED
9. error-contract + RL + audit
10. Mig **0004_checkout.sql** documentada
11. Nivel 3 + mutation totales/moneda/idempotencia + 2º eje
12. Retención idempotency/email

## AC clave
- AC-MIG: currency BOB|USD; price_audience; fx_rate_usd_bob NOT NULL (backfill o fail); idempotency_keys; ix guest_email; unique order_issue; no DROP legado items; no plan 0003_checkout
- AC-C: ignore price/total/role cliente; ResolvedUnitPrice por línea; matriz métodos; idempotency; FX fail-closed; invariantes line_total/total
- AC-E: expire condicional; no-op si paid; sweep ≤20
- AC-A: token allowlist; recover genérico+Turnstile; claim/link
- AC-S: Stryker mutantes vivos dinero/authz = fail

## Codes
IDEMPOTENCY_CONFLICT, VARIANT_UNAVAILABLE, INSUFFICIENT_STOCK, INPUT_DATA_INVALID, GUEST_EMAIL_MISMATCH, WALLET_NOT_FOR_GUEST, CURRENCY_METHOD_MISMATCH, CAPTCHA_FAILED, EMAIL_NOT_VERIFIED, ORDER_NOT_FOUND.  
Propagar: FX_RATE_MISSING, VARIANT_PRICE_INCOMPLETE, PRICE_CURRENCY_INVALID.

## Rate limits (1 réplica)
Create 10/10min IP · Recover 5/h IP · Poll 60/min IP · Claim 10/h IP · Link 10/h user

## Captcha
Turnstile (elegido) vs hCaptcha vs reCAPTCHA — verify server pre-TX.

## Email
Puerto tipado; **Postmark recomendado** / Resend / SES; Gmail descartado; adapter bloqueado hasta OK DEV.

## Reembolso invitados (ABIERTA)
A original_method (compatible Pagos) · B wallet tras link BOB · C datos por email. Dueño Pagos.

## Diferidos (3)
1. StartPayment real + payments + order.paid — Pagos
2. email_verified_at — Acceso
3. order.release — Entrega

Checkpoint aprobación — **PENDIENTE**.

📚 Referencias: constitution-codigo, constitution-fases, error-contract, mutation-testing, database, security, jobs-scheduling, explore.md
