# STATUS — Catálogo (enmienda 2ª, 2026-12-03)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | OK — contiene **ENMIENDA stakeholders (2026-12-03, 2ª)** y migración **`0003`** |
| `spec.md` | Reescrito — **aprobación DEV PENDIENTE** |
| `design.md` | Reescrito (`0003`, manual/derivado) — **PENDIENTE** |
| `tasks.md` | Alineado `0003` — apply bloqueado |
| Código / migración `0003` | **No empezado** |
| Gate `sdd-gate approve` | **SIN sellar** |

Propose: omitido (dirección cerrada).

**Preguntas abiertas Catálogo:** ninguna.

---

## Decisiones registradas (2ª enmienda)

- Cuatro precios por variante; cada slot **manual** (monto almacenado) o **derivado** (cost×(1+margin)); derivado solo en servidor al leer/comprar.
- **Eliminado:** descuentos variante/fechas, `reseller_discount_pct`, `min_margin_pct` como piso. Validación: precio ≥ costo conocido.
- Migración **`0003_catalogo_precios.sql`** (post `0002_sessions`, pre Checkout `0004`).
- `ResolvedUnitPrice` sin costo/margen/provider en DTO público.
- Visibilidad: client sin reseller session; caché rol+moneda.
- Diferidos (2): Checkout freeze; Cloudinary delete job.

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

## Diferidos Catálogo (2 / máx 3)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Create order re-resuelve; `orders.currency` BOB\|USD; freeze `fx_rate_to_bob` | Checkout `0004` | Gate Catálogo + apply |
| 2 | Job hard-delete `product_images` + Cloudinary | Catálogo ops | Post-CRUD imágenes |

---

## Qué falta aprobar

1. Aprobar `spec.md` + `design.md`.
2. `node .cursor/scripts/sdd/sdd-gate.mjs approve` — **solo tras OK DEV** (hoy **sin sellar**).
3. Sesión apply nueva según `tasks.md`.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**  
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**