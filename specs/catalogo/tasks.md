# Tasks — Catálogo y precios (PlayNexStore)

> Enmienda stakeholders **2ª** + corta FX/Vemper (2026-12-03) · Apply **bloqueado** hasta: aprobación DEV spec+design + `sdd-gate approve` + Acceso en `main`.  
> Esta sesión: **solo artefactos**; no implementar código. Freeze `fx_rate_to_bob` = **SIEMPRE** (contrato Checkout).

## Preflight

| ID | Check | Estado al escribir tasks |
|---|---|---|
| P1 | Spec+design aprobados + gate sellado | **ROJO** (pendiente DEV; **no sellar** en esta sesión) |
| P2 | Fase Acceso (`0002_sessions`) en `main` | Verificar en apply |
| P3 | Zod en deps | Revalidar en apply |
| P4 | Harness PG `playnex_test` usable | Base |

**Asserts globales (apply):**
- No create order / no adapters Binance|QR productivos.
- No `'use cache'` en resolver ni exports de importe.
- No VES en tipos/UI selector.
- No descuentos variante/fechas, `reseller_discount_pct`, `min_margin_pct` en resolver.
- Derivado **nunca** persiste amount ni batch job.
- No TODO/stubs de producción.
- Máx. **2** diferidos (spec).

**Contrato only:** Checkout freeze `fx_rate_to_bob` SIEMPRE (BOB y USD); Pagos cobro — no cablear en apply Catálogo. Consumir `v_variant_availability` (Vemper redefine); no redefinir en `0003`.

---

## Unidad 0 — M0 Migración `0003`

**Flujos:** schema aditivo 4 slots (modo/monto/margen).

1. [ ] **Escribir** `db/migrations/0003_catalogo_precios.sql` según design (4× modo + monto + margen; backfill BOB client+reseller manual desde `list_price`). Sin DROP `list_price`/`unit_price`.
2. [ ] **Correr** migración en `playnex_test`; assert columnas y backfill.
3. [ ] **Regenerar** `schema.sql` vía dbmate en sesión apply. AC M0 1–4.

_Commit sugerido:_ `feat(catalogo): migración 0003 precios 4 slots manual/derivado`

---

## Unidad 1 — L1 Resolver + mutation

4. [ ] **Caracterización** tests baseline (sin resolver).
5. [ ] **`price-resolver.ts` `server-only`:** audiencia; allowlist moneda; manual vs derivado; FX; DTO `ResolvedUnitPrice`.
6. [ ] **Errores RFC 9457:** `PRICE_CURRENCY_INVALID`, `FX_RATE_MISSING`, `VARIANT_PRICE_INCOMPLETE`, `PRICE_BELOW_COST`, `PRICE_MODE_INVALID`.
7. [ ] **Tests integración PG:** client vs reseller; BOB vs USD; derivado con cost USD+rate; guest≡customer.
8. [ ] **Invariante:** derivado = round_up(cost×(1+m/100)); property conversión.
9. [x] **Stryker** acotado al resolver; mutantes vivos = ❌. **U1.9 cierre 2026-12-05:** A local score **100**, **174 killed / 0 survived / 0 timeout** (~**12 min**, `timeoutMS=20000`, PG `127.0.0.1:5433`). Gate `mutation:catalogo:gate` (incremental false, break 100): exit **0**, **0 survived**, compare vs A local **PASS** (solo Timeout↔Killed permitido; flips=0), wall ~**15–17 min** — ver `docs/mutation-catalogo.md`.
10. [ ] **Assert negativo:** no `unit_price(`; no reseller%/promo/min_margin.

_Commit:_ `feat(catalogo): L1 resolver manual/derivado con mutation`

---

## Unidad 2 — Caché / PriceSlot

11. [ ] PriceSlot dinámico (rol+moneda).
12. [ ] Tags `catalog:price*` / `catalog:fx` + invalidación admin.
13. [ ] Tests rechazo fuga guest↔reseller y BOB↔USD.

---

## Unidad 3 — Selector BOB/USD

14. [ ] `StoreHeader` BOB|USD; quitar VES.
15. [ ] Fixtures `data/*` alineados a DTO.
16. [ ] Formatters usan `currency` del DTO.

---

## Unidad 4–7 — L2–L5 tienda

17–24. [ ] Listados, categoría, PDP, home destacados — precio L1; errores Problem Details; CTA sin checkout.

---

## Unidad 8 — Admin A1–A4 + A-FX

25–32. [ ] CRUD categorías/productos; A3 cuatro slots; A-FX INSERT only; audit + rate limit; assert A4 reseller%/min_margin no mueven resolver.

---

## Unidad 9 — Verify

33. [ ] `sdd-verify` / suite + mutation verde; gate visual UI BOB/USD.

---

## Post-apply (fuera de Catálogo)

- Reopen Checkout para diferido #1 (`0004`).
- Pagos consume contrato; no tocar en apply Catálogo.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**  
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**