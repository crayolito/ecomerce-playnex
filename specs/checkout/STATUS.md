# STATUS — Checkout (enmienda alineación 2026-12-03)

## Estado
| Artefacto | Estado |
|---|---|
| explore/spec/design/tasks | Enmendados (alineación) — **aprobación DEV: PENDIENTE** |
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
- Email: Postmark recomendado (pendiente DEV)
- Mutation totales/moneda/idempotencia; máx 3 diferidos

## Tabla de cruce final (sin contradicciones)
| Tema | Fuente de verdad (repo) | Checkout (0004) | Pagos (0005) | Antifraude (0006) |
|---|---|---|---|---|
| Moneda del pedido | `orders.currency` ∈ {BOB,USD}; VES prohibido | Fija `currency` al crear; BOB→`qr_bob`\|`wallet` (wallet solo `user_id`); USD→`binance_pay` | `payments.currency = orders.currency`; `amount_expected` en esa moneda | Umbrales en BOB; convierte el monto del pedido a BOB |
| Columnas de moneda y FX | `orders.currency`; `orders.fx_rate_to_bob` numeric(14,6) NOT NULL >0; `orders.total` en `orders.currency`; **no existe `total_usd`** | Crea `orders.fx_rate_to_bob` (0004); lo congela SIEMPRE (también BOB) | Lee `orders.fx_rate_to_bob` congelado para refund USD; `payments.amount_bob` NOT NULL; `rate_to_bob` informativo | Lee `orders.fx_rate_to_bob` congelado; nunca tasa viva ni `payments.rate_to_bob` |
| Estados del pedido | CHECK baseline: `pending_payment, paid, fulfilling, completed, expired, cancelled`; sin valores nuevos | Dueño de `pending_payment`/`expired` | `pending_payment`→`paid` (+job); no escribe `fulfilling` | Mantiene `paid` en demora/retención; reject→`cancelled` |
| Evento de pagado | tabla `jobs` | NO lo emite | Inserta `queue=post_payment`, `type=order.paid`, `dedup_key=order.paid:<orderId>` en la TX de paid | Lo consume; emite `order.release` (`queue=fulfillment`) |
| Números de migración | `0001` baseline + `0002` sessions aplicadas | **0004** | **0005** | **0006** |
| Reembolsos | `refunds` (`amount_bob`, `destination` wallet\|original_method, `status`, `processed_by`/`processed_at`, `external_ref`) | N/A (expone ports) | `user_id`→wallet BOB (USD con `fx_rate_to_bob`); guest→`original_method` manual, sin ledger | reject: guest→refund `original_method` + alerta; user→wallet BOB |

## Abiertas DEV
1. Proveedor email (Postmark/Resend/SES)
2. Turnstile keys

## Diferidos
1. Adapter Pagos — Pagos
2. email_verified_at — Acceso
3. order.release — Entrega

## Commit
Pathspec `specs/checkout/` · autor git local · sin Co-authored-by · sin --no-verify · gate sin sellar

## Reglas/skills
constitution(+codigo/fases), sdd-workflow/pipeline, explore-first, project, codegraph, engram (no usado).
Skills: database, error-contract, mutation-testing, jobs-scheduling, security, test-infra señal.
Agentes sdd-explore/spec/design/tasks + orquestador (reescritura final).
