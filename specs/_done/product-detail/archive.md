# Archive — product-detail

> Fecha cierre: 2026-12-01  
> Verify: **PASS** (`specs/product-detail/verify.md`)  
> Spec aprobada: sha256:a58e686cd3c7  
> Ruta: mediana (explore → spec → apply → verify; design omitido)

## Qué cambió

PDP estática de PlayNexStore bajo App Router:

- **Mocks tipados** `data/product-detail.types.ts` + `data/product-detail.ts` — producto demo `prod-gift` (≥6 variantes, ≥5 available + 1 OOS, required fields, fee en centavos, USD).
- **Feature** `src/features/product-detail/` — 8 componentes Must + `ProductDetailClient` + helper thin `format-variant-price` que reusa `formatPrice` de shop-home.
- **Page** `src/app/(shop)/productos/[id]/page.tsx` — resuelve mock, `notFound()` si id ausente, reusa `StoreHeader`/`StoreFooter` **sin** editarlos.
- **Home → detalle:** `ProductCard` enlaza a `/productos/{id}` **solo si** existe mock en product-detail (`getProductById`) y el producto no está agotado — hoy solo `prod-gift` evita 404 en el resto del catálogo Home.

## Por qué

No existía PDP ni navegación desde Home. Se maquetó el detalle estático (prototipo UI) alineando ids con Home y dejando pagos/API/auth fuera de scope.

## Cómo probar

1. `npm run dev`
2. Abrir `/`
3. Clic en **Gift Card Digital** → debe ir a `/productos/prod-gift`
4. Verificar: hero, grid 3 variantes (1 OOS), PurchaseBox sticky desktop, CTA «Continuar» disabled sin variante / required vacío, tabs Descripción / Cómo funciona / Términos
5. URL desconocida (p. ej. `/productos/no-existe`) → not-found
6. Otros productos del Home **sin** mock de detalle: ProductCard no navega (guard `hasDetail`)

Smoke de cierre ya corrido en verify: `npm run build` ✅, `npm run lint` ✅.

## Deuda técnica explícita (aceptada)

| Deuda | Notas |
|---|---|
| **Vitest / Playwright** | Opt-out prototipo; flujos ProductCard→nav y PurchaseBox/CTA/variantes sin suite nivel 2 |
| **API / DAL / Route Handlers** | Sin backend; solo mocks `/data` |
| **Auth / sesión** | Fuera de scope |
| **Pagos / checkout** | CTA noop; sin pasarela |
| **Detalles de otros productos Home** | Solo `prod-gift` en fixtures; resto sin Link (guard) o 404 si se fuerza URL |
| Tooling SDD | Sin script `sdd:verify` / `sdd.receipt.json` cableado; token-lint no configurado |

## Commits vs unidades (`tasks.md`)

| Unidad | Commit esperado | Estado en repo |
|---|---|---|
| 1 — Tipos/mocks | `feat(product-detail): tipos y fixtures tipados prod-gift` | ❌ **sin commit** (working tree) |
| 2 — Presentacionales | `feat(product-detail): hero variantes e info presentacionales` | ❌ sin commit |
| 3 — PurchaseBox | `feat(product-detail): PurchaseBox con estado local UI` | ❌ sin commit |
| 4 — Page `[id]` | `feat(shop): page productos/[id] estática` | ❌ sin commit |
| 5 — ProductCard Link | `feat(shop-home): ProductCard enlaza a /productos/[id]` | ❌ sin commit |
| 6 — Build cierre | `chore(product-detail): cierre build y asserts estructurales` | omitible si sin diff; verify en recibo |

**Hallazgo:** `git log` solo tiene el commit inicial del scaffold (`b6e5ad8`). Toda la feature está **uncommitted**. No hay commits por unidad; un solo commit monolítico mezclaría 1–5.

**Presupuesto líneas (app/data, sin lock/specs):** ~890 LOC nuevas/tocadas → **supera ~400**. Recomendación: PRs/commits encadenados por unidad (1→5) contra la misma rama feature, o al menos 2–3 commits (data+feature / page / ProductCard+archive).

## Commit sugerido de cierre (si se agrupa)

Si el DEV acepta un commit único de feature + archive (no ideal vs unidades):

```
feat(product-detail): PDP estática prod-gift y link condicional desde Home

Incluye specs/_done/product-detail (archive post-verify PASS).
```

Preferible (por unidad, últimos pasos):

```
docs(product-detail): archivar spec tras verify PASS
```

tras los commits de unidades 1–5. **No** incluir `.env*`, credenciales ni archivos de debug.

## Archivos clave

- `data/product-detail.ts` / `data/product-detail.types.ts`
- `src/features/product-detail/**`
- `src/app/(shop)/productos/[id]/page.tsx`
- `src/features/shop-home/components/product-card.tsx` (guard `hasDetail`)
- `specs/_done/product-detail/` (esta carpeta tras `git mv`)

## Fuera de este cierre

No se mezcla otra feature. No se modifica código de app en archive (solo `specs/`).
