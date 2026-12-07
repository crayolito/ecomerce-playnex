# STATUS — Pagos (enmienda alineación, 2026-12-03)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Enmendado (alineación) |
| `spec.md` | Enmendado — **aprobado** `2026-12-06 sha256:ace2202cf122`; **Q-GUEST-REFUND cerrada** |
| `design.md` | Enmendado — total real `orders.total`; guest `original_method`; Binance settlement **NO VERIFICADO** |
| `tasks.md` | U0–U8 apply **HECHO** |
| Código / `0005` | **Migración + money/wallet/Binance/QR/refunds/tick/UI + mutation** |
| Gate | **SELLADO** — apply cerrado; re-sello DEV solo si hay cambio post-apply |

---

## Decisiones cerradas (alineación)

- Reembolso con `user_id`: **siempre** wallet BOB (USD usa `orders.fx_rate_to_bob` congelado, half-up 14,2).
- Reembolso invitado (**Q-GUEST-REFUND RESUELTA**): `refunds.destination='original_method'`, MANUAL por método original; admin `done` con `processed_by`/`processed_at`/`external_ref`; **sin ledger**. Se elimina `REFUND_GUEST_POLICY_UNDEFINED`.
- `amount_bob` **NOT NULL** en `0005` (revert DROP NOT NULL previo); pedido BOB = `orders.total`; USD = `orders.total × orders.fx_rate_to_bob`.
- Total del pedido = `orders.total` en `orders.currency`; **no existe `orders.total_usd`**.
- Binance: cliente real con credenciales; disabled sin env; **no stub PAID**. `payment_methods.binance_pay.currency='USDT'` = etiqueta interna; moneda de liquidación **NO VERIFICADO** (verificar doc oficial).
- QR: manual admin v1; adapter real diferido #1.
- Evento `order.paid` / `post_payment` sin cambios de interfaz.
- No editar Antifraude `0006`; Antifraude reject alineado a estas reglas.

---

## Tabla de cruce final (sin contradicciones)

| Tema | Fuente de verdad (repo) | Checkout (0004) | Pagos (0005) | Antifraude (0006) |
|---|---|---|---|---|
| Moneda del pedido | `orders.currency` ∈ {BOB,USD}; VES prohibido | Fija `currency` al crear; BOB→`qr_bob`\|`wallet` (wallet solo `user_id`); USD→`binance_pay` | `payments.currency = orders.currency`; `amount_expected` en esa moneda | Umbrales en BOB; convierte el monto del pedido a BOB |
| Columnas de moneda y FX | `orders.currency`; `orders.fx_rate_to_bob` numeric(14,6) NOT NULL >0; `orders.total` en `orders.currency`; **no existe `total_usd`** | Crea `orders.fx_rate_to_bob` (0004); lo congela SIEMPRE (también BOB) | Lee `orders.fx_rate_to_bob` congelado para refund USD; `payments.amount_bob` NOT NULL; `rate_to_bob` informativo | Lee `orders.fx_rate_to_bob` congelado; nunca tasa viva ni `payments.rate_to_bob` |
| Estados del pedido | CHECK baseline: `pending_payment, paid, fulfilling, completed, expired, cancelled`; sin valores nuevos | Dueño de `pending_payment`/`expired` | `pending_payment`→`paid` (+job); no escribe `fulfilling` | Mantiene `paid` en demora/retención; reject→`cancelled` |
| Evento de pagado | tabla `jobs` | NO lo emite | Inserta `queue=post_payment`, `type=order.paid`, `dedup_key=order.paid:<orderId>` en la TX de paid | Lo consume; emite `order.release` (`queue=fulfillment`) |
| Números de migración | `0001` baseline + `0002` sessions aplicadas | **0004** | **0005** | **0006** |
| Reembolsos | `refunds` (`amount_bob`, `destination` wallet\|original_method, `status`, `processed_by`/`processed_at`, `external_ref`) | N/A (expone ports) | `user_id`→wallet BOB (USD con `fx_rate_to_bob`); guest→`original_method` manual, sin ledger | reject: guest→refund `original_method` + alerta; user→wallet BOB |

---

## Flujo cross-fase (plan)

```mermaid
flowchart TB
  subgraph catalogo [Catalogo 0003]
    R[Resolver manual/derivado] --> DTO[ResolvedUnitPrice]
  end
  subgraph checkout [Checkout 0004]
    DTO --> CO[Create order: freeze total+currency+fx_rate_to_bob]
    CO --> PP[pending_payment]
  end
  subgraph pagos [Pagos 0005]
    PP -->|confirm adapters| PAID[orders.paid]
    PAID --> JOB[insert job order.paid queue post_payment]
  end
  subgraph vecinos [Vecinos]
    JOB --> AF[Antifraude 0006]
    AF --> ENT[Entrega]
  end
```

---

## Preguntas abiertas

Ninguna. **Q-GUEST-REFUND cerrada.**

---

## Diferidos Pagos (1)

| # | Ítem | Disparador |
|---|---|---|
| 1 | Adapter QR proveedor real | Proveedor + credenciales |

---

## Mutation (U8)

- Set: `money.ts`, `binance-hmac.ts`, `binance-webhook-verify.ts`, `refund-policy.ts`
- Score **94.94** (break 90; 4 mutantes equivalentes en early-return/compare de `money.ts`)
- Wall 15m; corrida ~2m; reporte `reports/mutation/pagos.json`

## Qué falta

1. `sdd-verify` / archive del ciclo (padre).
2. Re-sello DEV solo si cambia contrato post-apply.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**
