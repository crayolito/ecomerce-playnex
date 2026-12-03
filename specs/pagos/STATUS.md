# STATUS — Pagos (enmienda 2ª, 2026-12-03)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Reescrito enmienda 2ª |
| `spec.md` | Reescrito — reembolso **siempre** wallet BOB con `user_id`; **Q-GUEST-REFUND** abierta |
| `design.md` | Binance real; `amount_bob` NOT NULL — **PENDIENTE** |
| `tasks.md` | Alineado `0005` |
| Código / `0005` | **No empezado** |
| Gate | **SIN sellar** |

---

## Decisiones cerradas (2ª)

- Reembolso con `user_id`: **siempre** wallet BOB (USD usa `orders.fx_rate_to_bob` congelado, half-up 14,2).
- `amount_bob` **NOT NULL** en `0005` (revert DROP NOT NULL previo).
- Binance: cliente real con credenciales; disabled sin env; **no stub PAID**.
- QR: manual admin v1; adapter real diferido #1.
- Evento `order.paid` / `post_payment` sin cambios de interfaz.
- No editar Antifraude `0006`.

---

## Tabla cruzada Catálogo ↔ Pagos ↔ vecinos

| Tema | Catálogo | Pagos | Diferencias pendientes (Checkout / Antifraude) |
|---|---|---|---|
| Moneda | Display BOB\|USD; VES prohibido | Pedido BOB\|USD; BOB→qr_bob\|wallet; USD→binance_pay | Schema orders.currency CHECK solo BOB. checkout-pago UI PayPal+amountCentavos. Antifraude umbrales BOB; copy reseller menciona descuento |
| Campos moneda/FX | 4 slots + ResolvedUnitPrice + exchange_rates + price_rounding_step | payments.currency=orders.currency; amount_expected in order currency; amount_bob NOT NULL; Binance snapshot aparte | Checkout must add orders.fx_rate_to_bob in 0004; order_items still has promo/reseller discount pcts |
| Tipo de cambio | Latest USD→BOB for derived+cost floor | Refund USD uses frozen order rate | Antifraude still uses live rate for score — fix in their session |
| Estados | Does not write orders | pending_payment→paid\|expired | Checkout owns until pending_payment; Antifraude keeps paid during delay/hold |
| Evento pagado | N/A | Inserts order.paid post_payment | Antifraude consumes; reject still says wallet only user+BOB and original_method guest/USD — conflicts |
| Migraciones | 0003 | 0005 | 0002 sessions applied; Checkout 0004; Antifraude 0006 |

---

## Flujo cross-fase (plan)

```mermaid
flowchart TB
  subgraph catalogo [Catálogo 0003]
    R[Resolver manual/derivado] --> DTO[ResolvedUnitPrice]
  end
  subgraph checkout [Checkout 0004]
    DTO --> CO[Create order: freeze amount+currency+fx_rate_to_bob]
    CO --> PP[pending_payment]
  end
  subgraph pagos [Pagos 0005]
    PP -->|confirm adapters| PAID[orders.paid]
    PAID --> JOB[insert job order.paid queue post_payment]
  end
  subgraph vecinos [Vecinos sin editar en estas specs]
    JOB --> AF[Antifraude 0006]
    AF --> ENT[Entrega]
  end
```

```mermaid
flowchart LR
  pagosTx[Pagos TX paid] -->|insert job order.paid| postQ[queue post_payment]
  postQ --> antifraude[Antifraude]
  antifraude -->|ya / demora / retenido| entrega[Entrega]
```

---

## Preguntas abiertas

| ID | Estado |
|---|---|
| **Q-GUEST-REFUND** | **ABIERTA** — opciones A/B/C en `spec.md` |

---

## Diferidos Pagos (2)

| # | Ítem | Disparador |
|---|---|---|
| 1 | Adapter QR proveedor real | Proveedor + credenciales |
| 2 | Implementar política guest | Resolución Q-GUEST-REFUND |

---

## Qué falta

1. DEV aprueba spec + design.
2. Checkout `0004` listo para `fx_rate_to_bob`.
3. Sellar gate → apply sesión nueva.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**  
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**