# STATUS — Catálogo (2026-12-03)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Reescrito (enmienda 4 precios / BOB-USD) |
| `spec.md` | Reescrito — **aprobación DEV PENDIENTE** (invalidada la del 2026-12-02) |
| `design.md` | Reescrito — **aprobación DEV PENDIENTE** |
| `tasks.md` | Reescrito (apply bloqueado hasta aprobaciones + Acceso + gate) |
| Código / migración `0002` | **No empezado** (fuera de esta sesión de specs) |
| Gate `sdd-gate approve` | **SIN sellar** |

Propose: omitido (dirección stakeholders cerrada en enmienda).

---

## Decisiones registradas (enmienda — no reabrir sin stakeholders)

- Cuatro precios por variante: `price_client_bob|usd`, `price_reseller_bob|usd` + `auto_convert`.
- Venta: resolver servidor por rol×moneda; **no** SQL `unit_price(...)` ni overlays pendientes.
- `auto_convert`: BOB = USD × último `exchange_rates` (USD→BOB) con `price_rounding_step`; sin batch de BOB derivados.
- Selector tienda: **BOB/USD** (VES eliminado del modelo).
- Caché: PriceSlot dinámico; clave audiencia **rol + moneda**; FX/precios invalidan tags.
- Admin: 4 precios, toggle auto_convert, pantalla FX append-only, rate limit + audit.
- Migración documentada: **`0002_catalogo_precios.sql`** aditiva, antes de Checkout `0003`.
- Contrato `ResolvedUnitPrice` para Checkout/Pagos; BOB→`qr_bob`, USD→Binance (Pagos implementa).
- Pedido congela amount+currency (+fx); cambios posteriores no lo afectan (Checkout).
- Sin cablear checkout/pagos/Vemper en apply Catálogo.
- Máx. 3 diferidos; sin TODO/stubs de producción.

---

## Preguntas abiertas para el DEV

1. **Descuentos por variante con fechas** — ¿vuelven al resolver? ¿cómo interactúan con los 4 precios?
2. **Descuento global revendedor** (`reseller_discount_pct`) — ¿se aplica encima del precio reseller?
3. **Comisión sobre costo Vemper** / `list_price_from_cost` — ¿entra y cuándo?
4. **Piso de margen** (`min_margin_pct`) — ¿acota el precio resuelto?

---

## Qué falta aprobar

1. Aprobar o enmendar **`spec.md`** (enmienda).
2. Aprobar o enmendar **`design.md`**.
3. Responder preguntas 1–4 (no bloquean el diseño del resolver base).
4. Tras OK: `node .cursor/scripts/sdd/sdd-gate.mjs approve` **antes** de apply.
5. Apply en **sesión nueva** siguiendo `tasks.md` (Acceso en `main` primero).

---

## Diferidos (3)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Create order re-resuelve; `orders.currency` BOB\|USD; freeze | Checkout | Gate Catálogo + reopen vs contrato |
| 2 | Cobro BOB=`qr_bob` / USD=Binance | Pagos | Tras Checkout multi-moneda |
| 3 | Job hard-delete `product_images` + Cloudinary | Catálogo ops | Post-CRUD imágenes + OK retención |

---

## Siguiente paso

1. DEV revisa `specs/catalogo/{explore,spec,design,tasks,STATUS}.md` y responde preguntas.
2. DEV aprueba spec + design → sellar gate.
3. Sesión SDD fresca → M0 migración → L1… según `tasks.md`.
4. Abrir reopen Checkout/Pagos cuando toque diferidos 1–2 (no en el apply Catálogo).

---

## Reglas y skills usadas en esta sesión de specs

**Reglas:** `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`, `herramientas-detalle.mdc` (prueba de lectura).

**Skills / refs:** `database` (schema/notes), `error-contract`, `mutation-testing`, `test-infra`, `frontend-reference` (índice), `nextjs-reference` (cache-render, rol-por-archivo).

**Agentes:** escritura de artefactos de corrido por orquestador (enmienda); checkpoints marcados pendientes sin detenerse; gate sin sellar.
