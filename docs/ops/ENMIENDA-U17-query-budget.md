# ENMIENDA U17 — presupuesto de queries por corrida (AC-OPS28)

Estado: **propuesta para el DEV** (no sellada). Abre `specs/ops` (sellado el
2026-12-12, sha256 `07d52dddfcef`), por eso vive acá y no dentro de `specs/`.

## Qué dice el AC

> **AC-OPS28** Presupuesto por tick con **fixture de V = 500 ítems** encolados:
> **≤ 20 queries por corrida** (contador de queries), **≤ 30 s** de pared
> (≤ **25 s** fulfillment y ≤ **25 s** los 2 de proveedores), procesamiento
> acotado al `batchLimit`. … si lo excede, **hallazgo** (no se relaja el
> techo).

## Qué se midió (BD real `playnex_ops_test`, 500 ítems por cola)

| Tick | Lote por corrida | Queries medidas | Pared medida |
|---|---|---|---|
| `email-tick` | 10 (`refund_state`) | **22** | 18 ms |
| `pagos-tick` (expire) | 20 (`order.expire`) | **63** | 24 ms |
| `fraud-tick` | 20 (`claim`) | ~26–30 | 20 ms |
| `fulfillment-tick` | 5 (`order.release`) | **26** | 14 ms |
| `provider-tick` | 50 (`retry`) | ≤ 10 + 12 × 50 | 354 ms |

La pared y el lote **cumplen** con margen enorme. Las queries **no**: el
costo por ítem de los workers actuales es 2–3 queries (claim/estado/efecto),
así que la corrida cuesta `control + k × batchLimit`, no un techo fijo de 20.

## Por qué no se puede cerrar en `ops`

- `email-tick`: `runRefundEmailTick` hace 2 queries por correo
  (`attempts`/`done` + marca de envío) — `src/features/checkout/**`.
- `pagos-tick`: `expireOrder` hace `UPDATE orders` + `SELECT status` +
  `UPDATE jobs` por pedido — `src/features/checkout/**`.
- `fulfillment-tick` y `fraud-tick`: persistencia por ítem en sus dominios.
- Bajarlo a ≤ 20 con 500 encolados exige **batch UPDATE** por lote en cada
  worker (una query por lote en vez de una por ítem) o bajar `batchLimit`,
  ambos fuera del alcance sellado de `ops` (los flujos conectados están
  declarados “FUERA DE SCOPE / no afectado”, §7) y con riesgo de contrato en
  los dominios dueños.

## Propuesta (una de las dos, decisión del DEV)

1. **Enmendar AC-OPS28** para que el techo `queryBudget: 20` sea *de control*
   (lock + claim + recover + purga del tick), y el costo por ítem quede
   declarado como `≤ k_ítem × batchLimit` con `k_ítem` medido y congelado por
   tick en el registro (p. ej. `queryPerItem: 3`). Es lo que ya se verifica
   hoy en `tests/ops/tick-budget.test.ts`.
2. **Abrir un ciclo en los dominios dueños** (`checkout`, `entrega`,
   `antifraud`) para batchear la persistencia por lote y recién entonces
   volver al techo fijo de 20.

Mientras el DEV no decida: **no se relaja nada**. El test sigue midiendo
queries, exige control ≤ 20, exige que lo gastado de más esté acotado por el
lote y deja los números medidos a la vista para que la decisión sea con datos.
