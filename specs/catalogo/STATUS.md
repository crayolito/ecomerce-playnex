# STATUS — Catálogo (enmienda 2ª + corta FX/Vemper, 2026-12-03)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | OK — migración **`0003`**; freeze FX SIEMPRE; cruce Vemper (a)(b)(c) |
| `spec.md` | Paths en scope + AC listos — **aprobación DEV PENDIENTE** (sello externo) |
| `design.md` | Reescrito (`0003`, manual/derivado, freeze SIEMPRE) — listo para sello vía spec |
| `tasks.md` | Alineado `0003` — apply espera sello |
| Código / migración `0003` | **No empezado** |
| Gate `sdd-gate approve` | **SIN sellar** (el DEV corre approve) |

Propose: omitido (dirección cerrada).

**Preguntas abiertas Catálogo:** ninguna.

---

## Decisiones registradas (2ª + corta)

- Cuatro precios por variante; cada slot **manual** (monto almacenado) o **derivado** (cost×(1+margin)); derivado solo en servidor al leer/comprar.
- **Eliminado:** descuentos variante/fechas, `reseller_discount_pct`, `min_margin_pct` como piso. Validación: precio ≥ costo conocido.
- Migración **`0003_catalogo_precios.sql`** (post `0002_sessions`, pre Checkout `0004`).
- `ResolvedUnitPrice` sin costo/margen/provider en DTO público; `fxRateUsed` puede ser `null` (distinto de `orders.fx_rate_to_bob`).
- Visibilidad: client sin reseller session; caché rol+moneda.
- **`orders.fx_rate_to_bob` se congela SIEMPRE** (BOB y USD) en Checkout `0004`; nunca centinela `1`; sin tasa → `FX_RATE_MISSING`.
- **(a)** Vemper redefine `v_variant_availability` (fail-closed por saldo); Catálogo la consume; `0003` no la redefine.
- **(b)** Linking variante↔`provider_variants` y slots derivados `provider_*` = superficie admin Vemper, fuera del allowlist A3.
- **(c)** `price_mode` / `commission_pct` / `list_price` = **LEGADO** (Vemper `0008`); sin DROP; resolver no los lee para cobrar.
- Diferidos (2): Checkout freeze (implementación); Cloudinary delete job.

---

## Tabla de cruce FINAL (Catálogo ↔ Checkout ↔ Pagos ↔ Vemper ↔ vecinos)

| Tema | Valor cerrado |
|---|---|
| Moneda | Display y pedido `BOB`\|`USD` (`0004` relaja CHECK). VES prohibido. BOB→`qr_bob`\|`wallet`; USD→`binance_pay`. |
| Columna FX congelada | `orders.fx_rate_to_bob numeric(14,6) NOT NULL > 0`, congelada **SIEMPRE** (BOB y USD), la crea Checkout `0004`. Distintas: `payments.rate_to_bob` (informativo), `order_items.cost_fx_rate` (NULL si BOB), `exchange_rates.rate` (vigente), `ResolvedUnitPrice.fxRateUsed` (puede ser null). |
| Precios Catálogo | 4 slots + `ResolvedUnitPrice` + `exchange_rates` + `price_rounding_step`. Resolver no usa `list_price`/`price_mode`/`commission_pct` para cobrar. |
| **(a) Disponibilidad** | Vemper `0008` **redefine** `v_variant_availability` (fail-closed por saldo). Catálogo y Entrega **consumen**; `0003` no hace `CREATE OR REPLACE`. |
| **(b) Linking provider** | Variante↔`provider_variants` + slots derivados `provider_*` = admin Vemper (`admin/proveedores`). Allowlist A3 sigue rechazando `provider_*`/commission. |
| **(c) LEGADO** | `price_mode` / `commission_pct` / `list_price` quedan LEGADO (Vemper `0008`); sin DROP en `0003`; backfill BOB desde `list_price` se mantiene. |
| Estados del pedido | Catálogo no escribe `orders`. `pending_payment`/`expired` = Checkout; `paid` = Pagos; `fulfilling`/`completed` = Entrega; `cancelled` = Antifraude(reject)/soporte. |
| Evento pagado | Pagos inserta job `order.paid` (`queue=post_payment`). Antifraude consume → `order.release`. |
| Reembolsos | `user_id` → wallet BOB (USD: `total × fx_rate_to_bob` congelado, half-up 14,2). Invitado → `original_method` manual. **Q-GUEST-REFUND cerrada** en Pagos. |
| Migraciones | Acceso `0002` → Catálogo `0003` → Checkout `0004` → Pagos `0005` → Antifraude `0006` → Entrega `0007` → Vemper `0008`. |

---

## Flujo cross-fase (plan)

```mermaid
flowchart TB
  subgraph catalogo [Catalogo 0003]
    R[Resolver manual/derivado] --> DTO[ResolvedUnitPrice]
  end
  subgraph checkout [Checkout 0004]
    DTO --> CO[Create order: freeze amount+currency+fx_rate_to_bob ALWAYS]
    CO --> PP[pending_payment]
  end
  subgraph pagos [Pagos 0005]
    PP -->|confirm adapters| PAID[orders.paid]
    PAID --> JOB[insert job order.paid queue post_payment]
  end
  subgraph vecinos [Vecinos]
    JOB --> AF[Antifraude 0006]
    AF --> ENT[Entrega 0007]
    V[Vemper 0008] -->|redefine v_variant_availability| CAT_VIEW[Catalogo consume vista]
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
| 1 | Create order re-resuelve; `orders.currency` BOB\|USD; freeze `fx_rate_to_bob` **SIEMPRE** | Checkout `0004` | Gate Catálogo + apply |
| 2 | Job hard-delete `product_images` + Cloudinary | Catálogo ops | Post-CRUD imágenes |

---

## Enmienda corta (2026-12-03)

- Freeze FX condicional → **SIEMPRE** (BOB y USD).
- Anotaciones (a)(b)(c) Vemper; tabla de cruce FINAL sin contradicciones con Pagos/Checkout/Entrega.
- Commit pathspec: `specs/catalogo/` **y** `specs/entrega-chat/` (misma enmienda).
- Aprobación DEV: **PENDIENTE**. Gate: **sin sellar**.

## Qué falta aprobar

1. Aprobar `spec.md` + `design.md`.
2. `node .cursor/scripts/sdd/sdd-gate.mjs approve` — **solo tras OK DEV** (hoy **sin sellar**).
3. Sesión apply nueva según `tasks.md`.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**  
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**
