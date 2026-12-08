# STATUS — Checkout (cierre verificado 2026-12-07)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` / `spec.md` / `design.md` / `tasks.md` | En disco; sello en `spec.md`: `Aprobado por dev: 2026-12-06 sha256:3b49d58fb32f` |
| Código / mig `0004` | **HECHO** en main (`3204e9b`…`a315825` + IDOR `633141d` + BOM probe `ca0f307`) |
| `tasks.md` U0–U6 | Marcadas `[x]` (incl. tarea 21 suite PG + sdd:verify) |
| Gate | **SELLADO** vía línea de aprobación en `spec.md` (no re-sellar en esta sesión) |

> Corrección 2026-12-07: el STATUS previo decía «código no empezado / gate sin sellar». Eso **contradecía** el historial git y el sello en `spec.md`. Lo real = apply Checkout cerrado en código; STATUS era basura documental.

## Evidencia de cierre (auditoría solo lectura)

| Ítem | Evidencia | Veredicto |
|---|---|---|
| Apply U0–U6 | Commits `3204e9b`, `fd85c2c`, `14046c4`, `1e50dd0`, `587aa6f`, `a315825` | HECHO |
| IDOR token A≠B | `tests/checkout/order-access.test.ts` («token pedido A no abre pedido B»); fix `633141d` | HECHO |
| BOM `pg-cluster-probe` | `ca0f307`; file hoy empieza `23 21` (`#!`), sin UTF-8 BOM | HECHO |
| Dueño `orders.status='expired'` | `src/features/checkout/lib/expire-order.ts:19-22` (`expireOrder`) | Checkout escribe |
| Liberación stock | `releaseStockForOrder` filtra `orders.status IN ('expired','cancelled')` (`stock.ts`); `paid` = no-op. `expireOrder` libera tras `pending_payment→expired`. `confirmPayment` **no** limpia `reserved_until` en `paid`. Sin sweeper por `reserved_until` en `src/` | Filtro **HECHO** (AC-E / AC-G5); queda TTL/`allocated` en paid |

## Decisiones (sin reabrir)

- ResolvedUnitPrice; freeze `currency`/`total`/`fx_rate_to_bob`; FX ausente → `FX_RATE_MISSING`
- BOB `qr_bob`|`wallet`; USD `binance_pay`; Turnstile guest create+recover
- Mig **0004**; Pagos emite `order.paid`; Checkout no
- Email Gmail SMTP; Captcha Turnstile (nombres env site/secret = NO VERIFICADO)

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
| Correo | **Gmail SMTP** implementa el puerto `TransactionalEmail`. Envío **post-commit**. Variables `.env.example`: `SMTP_*`. |
| Captcha | **Cloudflare Turnstile** (`siteverify`). Superficies: Checkout guest create + recover; Cuenta registro + olvidé. Nombres env = **NO VERIFICADO**. |

## Diferidos

1. Adapter Pagos — Pagos (binding StartPayment ya existe en Pagos)
2. email_verified_at — Acceso
3. order.release — Entrega

## Defectos / deuda abiertos

1. **Stock post-paid (parcial):** filtro de release **cerrado** (`expired`\|`cancelled`). Queda: en transición a `paid`, limpiar/`null` `reserved_until` o pasar a estado no-liberable por TTL (`allocated`/`sold`) — diseño Antifraude (no implementado aquí). Sin sweeper TTL en `src/`.
2. **Orquestación expire vía Pagos:** `pagos-tick` sigue invocando `sweepExpireJobs` (único disparador TTL hoy). Dueño de `expired` = Checkout; **deuda de orquestación** — no mover hasta exista tick/cron de Checkout. Ver `specs/pagos/STATUS.md` / `tasks.md`.

> Contrato Checkout sellado: **AC-E** («expire condicional; no-op si paid»). El filtro en `releaseStockForOrder` refuerza ese invariante; **no** requiere re-aprobación. AC-G5 (Antifraude) ya exigía el filtro de status.

## Commit de este STATUS

- Pathspec: `specs/checkout/STATUS.md` (junto al fix stock / verify)
- Autor: identidad git local · sin Co-authored-by · sin `--no-verify`
