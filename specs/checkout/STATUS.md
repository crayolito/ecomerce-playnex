# STATUS — Checkout (enmienda alineación + correo/captcha 2026-12-03)

## Estado
| Artefacto | Estado |
|---|---|
| explore/spec/design/tasks | Enmendados — **aprobación DEV: PENDIENTE** |
| Código / mig 0004 | No empezado |
| sdd-gate approve | **gate sin sellar** |

## Decisiones
- ResolvedUnitPrice; sin unit_price venta; sin descuentos variante/% reseller
- Freeze currency/total/unitarios/price_audience/**`orders.fx_rate_to_bob`** (nombre único; siempre, también BOB)
- FX ausente (sin fila `exchange_rates`) → **`FX_RATE_MISSING`** sin crear nada (BOB y USD) + requisito go-live + aviso admin + test
- BOB qr|wallet; USD binance_pay; **Turnstile Must en create guest + recover**; sin DevTools
- Snapshots `order_items`: `list_price`=amount resuelto (=`unit_price`), `promo_discount_pct`=0, `reseller_discount_pct`=0; costo DERIVADO vs MANUAL explícito
- Mig **0004**; orden Acceso 0002 → Catálogo 0003 → Checkout 0004 → Pagos 0005 → Antifraude 0006
- Pagos emite order.paid; Checkout no
- Email: **Gmail SMTP** implementa `TransactionalEmail` (post-commit); variables `SMTP_*` de `.env.example`
- Captcha: **Cloudflare Turnstile** (`siteverify`); nombres env site/secret = **NO VERIFICADO**
- Mutation totales/moneda/idempotencia; máx 3 diferidos

## Tabla de cruce final (Checkout ↔ Pagos ↔ Antifraude)

| Tema | Fuente de verdad (repo) | Checkout (0004) | Pagos (0005) | Antifraude (0006) |
|---|---|---|---|---|
| Moneda del pedido | `orders.currency` ∈ {BOB,USD}; VES prohibido | Fija `currency` al crear; BOB→`qr_bob`\|`wallet` (wallet solo `user_id`); USD→`binance_pay` | `payments.currency = orders.currency`; `amount_expected` en esa moneda | Umbrales en BOB; convierte el monto del pedido a BOB |
| Columnas de moneda y FX | `orders.currency`; `orders.fx_rate_to_bob` numeric(14,6) NOT NULL >0; `orders.total` en `orders.currency`; **no existe `total_usd`** | Crea `orders.fx_rate_to_bob` (0004); lo congela SIEMPRE (también BOB) | Lee `orders.fx_rate_to_bob` congelado para refund USD; `payments.amount_bob` NOT NULL; `rate_to_bob` informativo | Lee `orders.fx_rate_to_bob` congelado; nunca tasa viva ni `payments.rate_to_bob` |
| Estados del pedido | CHECK baseline: `pending_payment, paid, fulfilling, completed, expired, cancelled`; sin valores nuevos | Dueño de `pending_payment`/`expired` | `pending_payment`→`paid` (+job); no escribe `fulfilling` | Mantiene `paid` en demora/retención; reject→`cancelled` |
| Evento de pagado | tabla `jobs` | NO lo emite | Inserta `queue=post_payment`, `type=order.paid`, `dedup_key=order.paid:<orderId>` en la TX de paid | Lo consume; emite `order.release` (`queue=fulfillment`) |
| Números de migración | `0001` baseline + `0002` sessions aplicadas | **0004** | **0005** | **0006** |
| Reembolsos | `refunds` (`amount_bob`, `destination` wallet\|original_method, `status`, `processed_by`/`processed_at`, `external_ref`) | N/A (expone ports) | `user_id`→wallet BOB (USD con `fx_rate_to_bob`); guest→`original_method` manual, sin ledger | reject: guest→refund `original_method` + alerta; user→wallet BOB |

## Tabla de cruce final (correo + captcha · Checkout ↔ Cuenta)

| Tema | Valor cerrado |
|---|---|
| Correo | **Gmail SMTP** implementa el puerto `TransactionalEmail`. Envío **post-commit** (nunca en TX). Variables verificadas en `.env.example`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`. From distinto de `SMTP_USER` = **NO VERIFICADO**. |
| Riesgo Gmail | **Aceptado.** Topes (ventana 24 h): 500 msgs (Gmail personal / Workspace trial) o 2000 (Workspace pago); 100 destinatarios por mensaje SMTP. `SMTP_PASS` = app password (2FA). Entregabilidad débil de enlaces verificación/reset/credencial (reputación compartida, sin webhooks de rebote). Tipo de cuenta real = **NO VERIFICADO**. Fuentes: Google IMAP/SMTP docs (2026-11-03), límites Workspace. |
| Diferido migrar vendor | Diferido **#2 de `specs/cuenta`**: cambiar a Postmark/Resend/SES. Dueño ops + `cuenta`. Disparador: volumen cerca del tope, fallos repetidos de enlaces (rebote/spam), o pedido DEV antes de escalar. |
| Captcha | **Cloudflare Turnstile**. Módulo único dueño Checkout: `src/features/checkout/lib/turnstile/verify.ts`. Endpoint: `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` (`secret` + `response`; `remoteip` opcional). Fallo → `CAPTCHA_FAILED` (422). Superficies: Checkout guest create + recover; Cuenta registro + olvidé contraseña. Nombres env site/secret = **NO VERIFICADO**; sin secret ⇒ falla cerrada, sin bypass. |
| Puerto | Firma de `specs/cuenta/design.md` §5, copiada en `specs/checkout/design.md`. Un solo puerto; Cuenta consume (mapper si hace falta; sin fork). |

## Abiertas DEV
_(ninguna sobre email/captcha — cerradas en esta enmienda)_

## Diferidos
1. Adapter Pagos — Pagos
2. email_verified_at — Acceso
3. order.release — Entrega

> Migrar Gmail → proveedor transaccional = **diferido #2 de `specs/cuenta`** (no se suma un 4º aquí).

## Commit
Pathspec `specs/checkout/` + `specs/cuenta/` · autor git local · sin Co-authored-by · sin --no-verify · gate sin sellar · **aprobación DEV: PENDIENTE**

## Reglas/skills
constitution(+codigo/fases), sdd-workflow/pipeline, explore-first, project, codegraph, engram (no usado).
Skills: database, error-contract, mutation-testing, jobs-scheduling, security, test-infra señal.
Agentes sdd-explore/spec/design/tasks + orquestador (enmienda correo/captcha).
