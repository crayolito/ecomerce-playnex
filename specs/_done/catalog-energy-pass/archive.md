# Archive — catalog-energy-pass

> Fecha cierre: 2026-12-01  
> Verify: **PASS** (`specs/catalog-energy-pass/verify.md`)  
> Spec aprobada: sha256:9c62f52f7a3e  
> Ruta: mediana → grande (explore → spec → tasks Fase 1 → apply → verify; Fase 2 apply page-a-page)

## Qué cambió

### Fase 1 — Catálogo

- **Rutas** `/catalogo` y `/categoria/[slug]` montan el mismo `CategoryListingClient` (`initialCategoryId: null | slug`).
- **Redirect legacy** `/categorias/[slug]` → `/categoria/[slug]`.
- **Feature** evolucionada en `src/features/category-listing/` (sin listing paralelo): filtros categoría (solo catálogo) / precio / platform / sort, sticky ~25/75 desktop, bottom sheet mobile, “Cargar más” pageSize 12, empty + Limpiar filtros, breadcrumb, contador `"{n} productos"`.
- **Datos:** `Product.platform` + densificado a **26** productos en `data/shop-home.ts`; nav hrefs → `/categoria/{id}`; CTA Home “Ver todas las ofertas” → `/catalogo`.
- **Tests nivel 2:** smoke Node `filter-sort-products.smoke.mjs` (precio, platform, 4 sorts, empty).

### Fase 2 — Energía / atmósfera

Elevate + atmósfera tokens brand/action (referencia HeroCarousel), en orden:

1. Soporte (`/soporte`)
2. Auth login/register (ancla mobile; `preventDefault` intacto)
3. PDP (sin tocar contratos variantes/precio)
4. Carrito (cabecera / empty / summary)
5. Cuenta Resumen + `AccountLayout` (sin subpáginas nuevas)

## Por qué

1. El listing solo vivía en `/categorias/[slug]` con filtros legacy; faltaba catálogo global, ruta singular, redirect, filtros del brief y densificado.
2. Home ya tenía atmósfera; Soporte/Auth/PDP/Carrito/Cuenta seguían planas o con huecos mobile. Se elevó presentación sin cablear API/auth/pagos.

## Cómo probar

### Smoke / CI local

```bash
npm run build
node src/features/category-listing/lib/filter-sort-products.smoke.mjs
```

Esperado: build exit 0; smoke `OK filter-sort-products smoke (26 products)`.

### Rutas (manual, `npm run dev`)

| Ruta | Qué mirar |
|---|---|
| `/catalogo` | Checklist categorías; filtros precio/platform/sort; contador filtrados; grid |
| `/categoria/gift-cards` (u otra de las 8) | Categoría locked (sin checklist); breadcrumb Inicio / {label} |
| `/categorias/gift-cards` | Redirect a `/categoria/gift-cards` |
| `/categoria/no-existe` | not-found |
| Mobile listing | Botón Filtros → sheet (Escape/cerrar); “Cargar más” de a 12 |
| Empty filtros | Copy exacto + Limpiar filtros |
| `/` CTA ofertas | → `/catalogo` |
| `/soporte`, `/login`, `/register`, PDP, `/carrito`, `/cuenta` | Atmósfera/elevate; forms auth sin submit real |

## Deuda técnica explícita (aceptada)

| Deuda | Notas |
|---|---|
| **Vitest formal** + `npm test` | Cierre mínimo = smoke Node; Could |
| **Sync filtros ↔ querystring** | Won't este ciclo; URLs no shareables |
| **`soldCount` real** | Sort “más vendidos” por badge; sin métrica API |
| **`npm run sdd:verify` / recibo** | Script ausente; verify = build + smoke + inspección |
| Token-lint | No configurado; gate visual = inspección manual |
| Test paridad redirect automatizado | Deuda OK (spec) |
| PDP para densificados sin mock | `canNavigate` actual; cards “muertas” aceptadas |
| Worktree fuera de scope | `hero-carousel.tsx`, `admin/page.tsx` — **no** mezclar en commit de esta feature |

## Commits vs unidades

`git log` no muestra commits dedicados a `catalog-energy-pass`. Código + specs están en working tree / untracked junto a otras features.

| Unidad | Commit esperado | Estado |
|---|---|---|
| Fase 1 data (`platform` + 26 productos + hrefs) | `feat(shop-home): platform y densificado catálogo` | ❌ sin commit |
| Fase 1 listing + rutas + redirect + smoke | `feat(catalog): /catalogo, /categoria y filtros brief` | ❌ sin commit |
| Fase 2 energía 5 superficies | `feat(ui): atmósfera elevate en soporte/auth/pdp/cart/cuenta` | ❌ sin commit |
| Archive | `docs(catalog-energy-pass): archivar spec tras verify PASS` | pendiente (**sin commit** por pedido del DEV) |

**Hallazgo:** cero commits por unidad de trabajo. Al commitear, **separar** diffs ajenos (HeroCarousel Home, Admin) del PR de esta feature. Worktree mezclado con auth/cart/account/support base — no un solo PR monstruo si supera ~400 LOC netas de app (recomendación: PRs/commits por fase).

## Commit sugerido de cierre (cuando el DEV lo pida)

Por unidades, o si el código ya está en HEAD:

```
docs(catalog-energy-pass): archivar spec tras verify PASS
```

Feature + archive (si aún untracked):

```
feat(catalog): catálogo unificado y atmósfera elevate site-wide

Incluye specs/_done/catalog-energy-pass (archive post-verify PASS).
```

**No** incluir `.env*`, credenciales, debug, ni diffs de `hero-carousel` / `admin` ajenos a esta feature.

## Archivos clave

- `src/app/(shop)/catalogo/page.tsx`
- `src/app/(shop)/categoria/[slug]/page.tsx`
- `src/app/(shop)/categorias/[slug]/page.tsx` (redirect)
- `src/features/category-listing/**`
- `data/shop-home.ts`, `data/shop-home.types.ts`
- Superficies Fase 2: support, auth-pages, product-detail, cart-view, account
- `specs/_done/catalog-energy-pass/` (esta carpeta tras mv)

## Fuera de este cierre

No se mezcla otra feature. No se modifica código de app en archive (solo `specs/`). Pedido del DEV: **sin commits** en este paso.
