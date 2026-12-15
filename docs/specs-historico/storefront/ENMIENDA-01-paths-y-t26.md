# ENMIENDA 01 — `specs/storefront`: globs anchos y T26 obsoleta

**Estado:** propuesta, requiere aprobación del dev y re-sellado (`sha256`).
**Motivo (auditoría A-06):** el propio `sdd-gate.mjs` descarta tres globs del scope por anchos:

```
specs/storefront/spec.md: glob(s) demasiado anchos en "## Paths en scope":
  data/cart-view*, data/checkout-pago*, data/order-confirmation* (mínimo 2 segmentos literales)
```

Es decir, la spec cree cubrir esas áreas y **no las cubre**. Además `tasks.md:105` (T26) pide "eliminar `pedidoHref`/`/pedido/${slug}` de `PurchaseBox` y `PurchaseBottomBar`" y sigue sin marcar: `rg pedidoHref src/features/product-detail` → **0 resultados**.

**Propuesta 1 — scope.** Reemplazar las tres líneas por globs con dos segmentos literales, según los archivos reales:

```md
- `data/cart-view/**`
- `data/checkout-pago/**`
- `data/order-confirmation/**`
```

(Si los fixtures viven como archivos sueltos y no en carpetas, la alternativa correcta es listar el archivo exacto; `data/cart-view*` nunca cuenta.)

**Propuesta 2 — T26.** Marcar la tarea como hecha con la evidencia: `- [x] **T26 — CTA del PDP.** … (verificado: sin `pedidoHref` en `src/features/product-detail/`, 2026-12-10)`.
