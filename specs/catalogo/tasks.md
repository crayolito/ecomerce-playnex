# Tasks — Catálogo y precios (PlayNexStore)

> Enmienda 2026-12-03 · Apply **bloqueado** hasta: aprobación DEV spec+design + `sdd-gate approve` + Acceso en `main`.  
> Esta sesión: **solo artefactos**; no implementar código.

## Preflight

| ID | Check | Estado al escribir tasks |
|---|---|---|
| P1 | Spec+design aprobados + gate sellado | **ROJO** (pendiente DEV; no sellar en esta sesión) |
| P2 | Fase Acceso (sesión/roles/pool) en `main` | Verificar en apply |
| P3 | Zod en deps | Revalidar en apply |
| P4 | Harness PG `playnex_test` usable | Base |

**Asserts globales negativos (apply):**
- No create order / no adapters Binance|QR productivos.
- No `'use cache'` en resolver ni exports de importe.
- No VES en tipos/UI selector.
- No aplicar reseller%/promo/min_margin/commission en resolver.
- No TODO/stubs de producción.
- Máx. 3 diferidos (spec).

**Flujos EN SCOPE:** M0, L1–L5, A1–A4, A-FX, selector BOB/USD.  
**Contrato only:** Checkout freeze multi-moneda; Pagos QR/Binance.

---

## Unidad 0 — M0 Migración `0002`

**Flujos:** schema aditivo 4 precios + `auto_convert`.

1. [ ] **Escribir** `db/migrations/0002_catalogo_precios.sql` según design (ADD COLUMN ×4 + `auto_convert` + backfill BOB desde `list_price`). Sin DROP `list_price`/`unit_price`.
2. [ ] **Correr** migración en `playnex_test` vía harness; assert columnas existen; rollback doc (down) si el proyecto usa down files.
3. [ ] **Regenerar** `schema.sql` vía dbmate en sesión apply (no ahora). AC M0 1–4.

_Commit sugerido:_ `feat(catalogo): migración 0002 precios multi-moneda`

---

## Unidad 1 — L1 Resolver + mutation

**Flujos:** precio rol×moneda, auto_convert, FX.

4. [ ] **Caracterización:** documentar ausencia de resolver; tests baseline.
5. [ ] **`price-resolver.ts` `server-only`:** audiencia desde sesión; currency allowlist; SELECT columnas / `round_up_to_step`+rate; DTO `ResolvedUnitPrice`.
6. [ ] **Errores:** `PRICE_CURRENCY_INVALID`, `FX_RATE_MISSING`, `VARIANT_PRICE_INCOMPLETE` vía error-contract.
7. [ ] **Tests integración PG:** client vs reseller; BOB vs USD; auto_convert con rate R1→R2; guest≡customer.
8. [ ] **Property/invariante** conversión + step.
9. [ ] **Stryker** mutate set acotado al selector/resolver; mutantes vivos = ❌. AC L1 5–11.
10. [ ] **Assert** no llama `unit_price(` SQL en camino venta; no aplica settings reseller/min_margin.

_Commit:_ `feat(catalogo): L1 resolver precio rol+moneda con mutation`

---

## Unidad 2 — Caché / PriceSlot

11. [ ] **PriceSlot** dinámico (rol+moneda); sin `'use cache'` en precio.
12. [ ] **Tags** `catalog:price` / `catalog:fx` + helper invalidación.
13. [ ] **Test rechazo** fuga guest←reseller y BOB↔USD. AC 12–14.

_Commit:_ `feat(catalogo): PriceSlot dinámico por rol y moneda`

---

## Unidad 3 — Selector BOB/USD + formatters

14. [ ] **`StoreHeader`:** opciones BOB|USD; quitar VES.
15. [ ] **Tipos/fixtures** `data/*`: `currency: "BOB"|"USD"`; alinear mocks a DTO (null donde falte certeza).
16. [ ] **`formatPrice` / `formatVariantPrice`:** currency del DTO; retirar hardcode USD-only donde contradiga.
17. [ ] **Retirar** `effectiveUnitPriceCentavos` del camino display de descuentos. AC 18.

_Commit:_ `fix(catalogo): selector BOB/USD y formatters`

---

## Unidad 4 — L2 `/catalogo`

18. [ ] DAL lista paginada + L1 precio + `v_variant_availability` + cover.
19. [ ] UI conformidad + empty/error RFC 9457 `CATALOG_UNAVAILABLE`.
20. [ ] Tests listado nivel 2. AC 15, 17.

_Commit:_ `feat(catalogo): listado /catalogo con precios servidor`

---

## Unidad 5 — L3 categoría

21. [ ] Lista filtrada por slug; 404 hidden/deleted.
22. [ ] Mantener redirect `/categorias`→`/categoria`. Tests.

_Commit:_ `feat(catalogo): /categoria/[slug] con precio L1`

---

## Unidad 6 — L4 PDP slug

23. [ ] Migrar ruta `[id]`→`[slug]`; cards linkean slug.
24. [ ] Variantes + PriceSlot + `input_schema`→form; CTA sin checkout.
25. [ ] Tests PDP nivel 2. AC 15–17.

_Commit:_ `feat(catalogo): PDP por slug con precio por rol+moneda`

---

## Unidad 7 — L5 Home destacados

26. [ ] Sección featured SQL (`is_featured`, tope 8); resto fixture.
27. [ ] Precios vía L1/PriceSlot.

_Commit:_ `feat(catalogo): home destacados desde BD`

---

## Unidad 8 — A1 Categorías admin

28. [ ] CRUD soft-delete + authz admin + audit + rate limit + lista paginada.
29. [ ] Tests BFLA / mass assignment. AC 19–20, 24–25.

_Commit:_ `feat(catalogo): admin categorías`

---

## Unidad 9 — A2 Productos admin

30. [ ] CRUD productos + `public_id`/cover; **sin** delete images; **sin** upload widget.
31. [ ] Tests authz. AC 19–20.

_Commit:_ `feat(catalogo): admin productos`

---

## Unidad 10 — A3 Variantes 4 precios

32. [ ] Form/actions: 4 precios + `auto_convert` + policy `own_stock`\|`manual_chat` fixed.
33. [ ] Validación frontera USD requerido al enable / auto_convert; códigos `VARIANT_*`.
34. [ ] Audit + rate limit; invalidar `catalog:price`.
35. [ ] Re-correr Stryker si toca args del resolver. AC 21, 23–25, 27–28.

_Commit:_ `feat(catalogo): admin variantes multi-precio`

---

## Unidad 11 — A4 Settings + A-FX

36. [ ] A4: write `price_rounding_step`; assert reseller%/min_margin **no** cambian L1.
37. [ ] A-FX: pantalla INSERT `exchange_rates`; sin UPDATE/DELETE UI.
38. [ ] Invalidar `catalog:fx` + `catalog:price`; rate limit; audit.
39. [ ] Tests: nuevo rate cambia siguiente BOB auto_convert; AC 22–26.

_Commit:_ `feat(catalogo): admin FX y rounding step`

---

## Unidad 12 — Cierre verify prep

40. [ ] Checklist verify: AC Must, mutation L1, BFLA admin, sin VES, sin unit_price venta, 3 diferidos only.
41. [ ] Confirmar contrato `ResolvedUnitPrice` exportable tipado para Checkout (path estable documentado).

---

## Diferidos (no tasks de apply)

| # | Dueño | Disparador |
|---|---|---|
| 1 Checkout multi-moneda + freeze | Checkout | Gate Catálogo + reopen |
| 2 Pagos BOB QR / USD Binance | Pagos | Post Checkout |
| 3 Cloudinary delete job | Catálogo ops | Post imágenes + retención |

📚 Referencias cargadas: [specs/catalogo/spec.md, specs/catalogo/design.md, mutation-testing/SKILL.md, error-contract/SKILL.md, test-infra/SKILL.md, database/SKILL.md]
