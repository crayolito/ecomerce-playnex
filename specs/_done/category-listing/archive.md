# Archive — category-listing

> Fecha cierre: 2026-12-01  
> Verify: **PASS** (`specs/category-listing/verify.md`)  
> Spec aprobada: sha256:8534a63b5e76  
> Ruta: mediana (explore → spec → apply → verify; design/tasks omitidos)

## Qué cambió

Listing estático por categoría bajo App Router:

- **Ruta** `src/app/(shop)/categorias/[slug]/page.tsx` — `generateStaticParams` desde las 8 `HeaderCategory.id`, `notFound()` si slug desconocido, chrome vía `StoreHeader`/`StoreFooter` (sin editarlos).
- **Feature** `src/features/category-listing/` — isla cliente de filtros (search / stock / orden), grid de `ProductCard`, empty states (`category` vs `filters`), helpers `resolve-category-products` + `filter-sort-products`.
- **Puente de datos:** slug (`HeaderCategory.id`) → `category.label` → `Product.category` (prohibido filtrar por slug directo).
- **Fixtures** `data/shop-home.ts` densificados (Home-shaped): varias cats con ≥2 productos; `musica` / `entretenimiento` siguen vacías → empty state Must.

## Por qué

Los 8 links del nav Categorías apuntaban a `/categorias/{id}` y 404eaban. Se cerró el destino con vista de venta mock (filtros + grid) reutilizando chrome y `ProductCard`, sin API/auth/pagos.

## Cómo probar

1. `npm run dev`
2. Abrir `/` → panel **Categorías** → clic en **Gift Cards** → `/categorias/gift-cards` con grid (≥1 card; densificado = 3).
3. Probar filtros: stock `en-stock` / `agotado` / `todos`; búsqueda por nombre; orden `precio` / `nombre`; reset.
4. Abrir `/categorias/musica` o `/categorias/entretenimiento` → empty state visible (`data-testid="category-empty-state"`).
5. URL desconocida (p. ej. `/categorias/no-existe`) → not-found.
6. Layout: bajo `lg` filtros arriba; en `lg+` sidebar izquierda + grid.

Smoke de cierre (verify): `npm run build` ✅ (exit 0); eslint scoped feature ✅; smoke Node de `filterAndSortProducts` ✅. Suite Vitest = opt-out.

## Deuda técnica explícita (aceptada)

| Deuda | Notas |
|---|---|
| **Vitest nivel 2** (stock / sort / search / empty) | Opt-out prototipo; verify = build + asserts + smoke lib |
| **Ampliar fixtures** `musica` / `entretenimiento` | Should parcial; empty state Must mientras vacías |
| **Paginación / filtros server-side** | Aceptada hasta API; mock cerrado |
| **API / auth / pagos / precios servidor** | Won't — UI display only |
| **Unificar stock Home ↔ PDP** | Won't — vocabularios separados |
| Tooling SDD | Sin `sdd:verify` / `sdd.receipt.json`; token-lint no configurado |
| Lint repo | Rojo por `categories-panel.tsx` (fuera de scope); feature-scoped limpio |

## Commits vs unidades

Ruta mediana: **sin `tasks.md`**. Unidades lógicas implícitas: data densificación · feature (lib+components) · page `[slug]` · archive.

| Unidad lógica | Commit esperado | Estado en repo |
|---|---|---|
| Densificar `shop-home` products | `feat(shop-home): densificar productos por categoría` | ❌ **sin commit** (working tree / staged parcial) |
| Feature `category-listing` | `feat(category-listing): filtros, grid y empty states` | ❌ untracked |
| Page `[slug]` | `feat(shop): page categorias/[slug] estática` | ❌ untracked |
| Archive | `docs(category-listing): archivar spec tras verify PASS` | pendiente (este cierre; **sin commit** por pedido del DEV) |

**Hallazgo:** `git log` no tiene commits de category-listing; feature + ruta están **untracked**; `data/shop-home.ts` modificado en worktree. No hay commits por unidad.

**Presupuesto líneas (app/data feature, sin lock/specs):** ~442 LOC nuevas en feature+page + densificación de mocks → **cerca/supera ~400**. Recomendación: 2–3 commits (data / feature+page / archive) o PRs encadenados si se agrupa con otras features dirty del worktree — **no mezclar** cart-view / support / auth-pages / product-detail en el mismo PR.

## Commit sugerido de cierre (cuando el DEV lo pida)

Preferible por unidades; si se agrupa feature + archive:

```
feat(category-listing): listing por categoría con filtros mock

Incluye specs/_done/category-listing (archive post-verify PASS).
```

Solo archive (si el código ya está commiteado):

```
docs(category-listing): archivar spec tras verify PASS
```

**No** incluir `.env*`, credenciales ni archivos de debug. **No** incluir cambios ajenos del worktree (header/CSS/cart/support/PDP).

## Archivos clave

- `src/app/(shop)/categorias/[slug]/page.tsx`
- `src/features/category-listing/components/**`
- `src/features/category-listing/lib/**`
- `data/shop-home.ts` (densificación)
- `specs/_done/category-listing/` (esta carpeta tras mv)

## Fuera de este cierre

No se mezcla otra feature. No se modifica código de app en archive (solo `specs/`). Pedido del DEV: **sin commits** en este paso.
