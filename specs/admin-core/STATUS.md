# STATUS — `specs/admin-core`

> Feature: **Admin core** — productos, variantes, categorías, clientes/revendedores y FX.
> Proyecto: PlayNexStore `ecommerce` · Fecha: 2026-12-13
> Estado: **integrado a `main`** vía merge `7d034f6` (rama `feat/admin-core`, 24 commits).
> Verificación: `sdd:verify` 17/17 gates en verde sobre el árbol de integración.
> Nota: este archivo **no está hasheado**; anotar deuda acá **no invalida** el sello de `spec.md` y **no se re-selló**.

---

## 1. Deuda abierta

| ID | Prioridad | Dónde | Problema | Medición | Fix propuesto | Dueño |
|---|---|---|---|---|---|---|
| **AC-PERF-02** | **p1** | `src/features/admin/data/catalog-admin-ops.ts:349-351` — subquery de portada `LEFT JOIN LATERAL (SELECT public_id, version FROM product_images WHERE product_id = p.id AND is_cover LIMIT 1)` | La consulta de portada del listado de productos no cumple el objetivo de `AC-PERF-02` (página 1 / offset 9k, filtro y búsqueda ≤ 10 ms) | **16,5–21 ms vs 10 ms** objetivo | Cambiar la query de portada a un **join no correlacionado** | `specs/admin` |

Referencia: `specs/admin-core/spec.md` — AC-PERF-02 (sección Performance).
