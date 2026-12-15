# Orden de apply — `admin-core` (Parte A)

> Secuencia para `sdd-apply`. Cada tarea es chica, verificable y deja el árbol verde.
> **Regla de oro:** no se toca `feat/admin-proveedores`, `specs/checkout` ni el resolver; el pricing se consume, no se reimplementa.
> **No sellar** al terminar: `sdd-gate approve` es del dev.

## Precondiciones (gate de arranque)

- [ ] **P0.1** `specs/admin-core/spec.md` aprobada por el dev (checkpoint). Sin aprobación no se codea.
- [ ] **P0.2** Confirmar si `feat/admin-proveedores` está mergeada en la base del apply:
  - **Sí** ⇒ AC-RES-02 se implementa/verifica normalmente.
  - **No** ⇒ AC-RES-02 queda **bloqueado y declarado**; el resto de A avanza. No se agrega el pct por fuera del owner.
- [ ] **P0.3** Verificar que `ix_users_created_at_id` existe (`0009_admin_indexes.sql`) y que no se necesita migración en A.

---

## T1 — Helper `maskEmail` compartido

- **Archivos:** `src/lib/pii/mask-email.ts` (nuevo), `src/features/admin/lib/pii.ts` (pasa a re-exportar o se reemplazan imports), consumidores `src/features/admin/{application,data}/*`.
- **Qué:** mover la función pura tal cual (mismos outputs, `@` inválido ⇒ `•••`). Sin cambiar comportamiento.
- **Tests:** unit puro (2) con casos: normal, sin `@`, local de 1 char, email anonimizado.
- **Criterio de done:** `rg "from \"../lib/pii\""` sigue funcionando o se migran los 3 imports; tests verdes.

## T2 — Productos: capa de datos

- **Archivos:** `src/features/admin/data/catalog-admin-ops.ts`, `catalog-schemas.ts`, `catalog-admin-commands.ts`, `src/features/admin/actions/product-actions.ts` (sin cambiar la firma pública).
- **Qué:** input `{page,q,status,category}`; `listWithInput` (o generalización de `listWith`); SQL con `LEFT JOIN categories` viva, `LATERAL` cover, `count(product_variants)`; DTO camelCase `ProductRowDTO`; count con filtros.
- **Tests (nivel 3):** filtros combinados, `q` sin wildcards, `category=none`, conteo, DTO sin precio.
- **Criterio de done:** `listProductsAction` devuelve `AdminPage<ProductRowDTO>`; tests de catálogo verdes.

## T3 — Productos: UI real

- **Archivos:** `src/app/(admin)/admin/productos/page.tsx`, `src/features/admin/components/admin-products-view.tsx` (reescritura), componentes de drawer/variantes/categorías.
- **Qué:** RSC `force-dynamic` lee `searchParams`; isla con barra de filtros, tabla, paginación offset; drawer producto (campos exactos), tab variantes (4 slots, proveedor read-only, link), gestor de categorías con aviso `productCount`; portada por `public_id`.
- **Chequeos:** `rg "adminMocks"` ⇒ 0; `rg "providerVariantId|commission|list_price"` ⇒ 0; build + typecheck + lint.
- **Manual:** crear/editar/eliminar producto; crear variante manual y derivada; deshabilitar; categoría con producto; portada.

## T4 — Clientes: lectura + masking

- **Archivos:** `src/features/admin/data/customers.ts` (nuevo), `src/features/admin/application/list-customers.ts` (nuevo), `src/features/admin/actions/customer-actions.ts` (nuevo), página/isla `admin/clientes`.
- **Qué:** `listCustomers` con Zod estricto, `runAdminRead`, keyset `(created_at DESC, id)`, `limit 25`, cursor `${createdAt}|${id}`; DTO `CustomerRowDTO` con `maskEmail`; `spent*` (Should) por moneda; sin `phone`/`password_hash`.
- **Tests (nivel 3):** keyset sin huecos/duplicados, filtros, masking, `spent*`, allowlist; `EXPLAIN` p1 usa el índice.
- **Criterio de done:** listado real, sin mocks; filtros server-side.

## T5 — Clientes: UI

- **Archivos:** `src/app/(admin)/admin/clientes/page.tsx`, `admin-customers-view.tsx` (reescritura).
- **Qué:** tabla, filtros, keyset, badge “Anonimizado”, acciones por fila visibles según actor (el servidor revalida); sin checkbox/borrado; errores por `code`.
- **Chequeos:** `rg "adminMocks"` ⇒ 0; `rg "password_hash|phone|created_by"` ⇒ 0; build + manual.

## T6 — Clientes: moderación (mutaciones)

- **Archivos:** `src/features/admin/data/customers.ts` (comandos), `src/features/admin/application/set-customer-status.ts`, `set-customer-reseller.ts`, `customer-actions.ts`.
- **Qué:** `setCustomerStatusAction` / `setCustomerResellerAction` por `runAdminMutation`; `SELECT ... FOR UPDATE`; guardas self/admin/anonimizado/eliminado/estado; `revokeAllSessions` en la misma TX; audit `admin.user.*` allowlist; invalidar `catalog:price` al autorizar/revocar.
- **Tests (nivel 3):** guardas, revocación de sesiones, constraints `ck_reseller_*`, audit sin PII, authz/rate limit, concurrencia (2.ª 403/409, sin doble audit). Mutation admin si cubre los comandos.
- **Criterio de done:** AC-CLI-07..11 verdes; sin borrado de usuarios.

## T7 — Pricing / audiencia (verificación, no reimplementación)

- **Archivos:** tests de `resolveUnitPrice`/`audienceFor` y de `createOrder` (los que existan en el módulo dueño); **no** se edita `price-resolver.ts` ni `create-order.ts` salvo que el owner lo pida.
- **Qué:** AC-RES-01 (anónimo = client; solo reseller autenticado = reseller; audiencia no viene del cliente); AC-RES-02 (slot + pct + snapshot) si `feat/admin-proveedores` está; AC-RES-03 (rol habilita slots); AC-RES-04 (invalidación al moderar).
- **Bloqueo:** si P0.2 = No, marcar AC-RES-02 como **bloqueado** en verify y reportar el merge pendiente.
- **Criterio de done:** tests de audiencia verdes; ningún precio calculado en la UI.

## T8 — FX: helper + tarjeta

- **Archivos:** `src/features/admin/lib/fx-freshness.ts` (nuevo), `src/features/admin/components/admin-fx-card.tsx` (nuevo), `src/app/(admin)/admin/configuracion/page.tsx`, `admin-config-view.tsx`.
- **Qué:** `fxFreshness(createdAt, now)` con cortes 24/72 h; tarjeta con vigente, antigüedad server-side, badge textual + `aria-label`, publicación (`publishFxRateAction`), historial 20; sin editar/borrar; sin `created_by`.
- **Tests:** unit `fxFreshness` (bordes + fecha inválida); integración A-FX (publica/audita/invalida); regresión `FX_RATE_MISSING` con precio manual.
- **Criterio de done:** AC-FX-01..06 verdes; `rg "FX_RATE_STALE|fx_max_age_hours"` ⇒ 0.

## T9 — Evidencia EXPLAIN (sin migración)

- **Qué:** re-medir productos p1/offset/filtro/búsqueda, variantes por producto y clientes p1/filtro con los volúmenes declarados; registrar planes y tiempos en el recibo de verify. **No** crear índices.
- **Criterio de done:** AC-PERF-01..04 con evidencia; `ix_orders_admin_keyset` sigue reportado a `specs/admin`.

## T10 — Gates y cierre

- [ ] `npm run build` + typecheck + lint.
- [ ] Tests nivel 3 de catálogo/clientes/FX verdes.
- [ ] Chequeos estáticos de §10 del spec en 0.
- [ ] `git status` sin cambios en `src/**` fuera de lo planificado; sin migraciones en A.
- [ ] **No** correr `sdd-gate approve`; **no** escribir “Aprobado por dev”.

---

## Dependencias y orden

```
P0 → T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8 → T9 → T10
                         └─ T7 depende de P0.2 (rama admin-proveedores)
```

- **T1 antes de T4/T6** (masking) y **antes de Parte B**.
- **T7 no bloquea T8**; si P0.2 = No, T7 se ejecuta con AC-RES-02 marcado como bloqueado.
- **Parte B (`admin-soporte`) arranca después de T1 y T6**: consume `maskEmail` y la suspensión para su AC de login.
