# Archive — cart-view

> Fecha cierre: 2026-12-01  
> Verify: **PASS** (`specs/cart-view/verify.md`)  
> Spec aprobada: sha256:5ab19765929c  
> Ruta: mediana (explore → spec → apply → verify; design/tasks omitidos)

## Qué cambió

Vista estática **Carrito de compras** bajo App Router:

- **Mocks tipados** `data/cart-view.types.ts` + `data/cart-view.ts` — estados `filled` (3 disponibles + 1 OOS, promo activa −500 centavos, fee 50) y `empty` (`items: []`).
- **Feature** `src/features/cart-view/` — `CartViewClient`, `CartItem`, `OrderSummary`, `EmptyCart`, `ProductTile` local (TILE_PX 144 + sombra PDP), `lib/cart-totals.ts` (centavos enteros; OOS fuera del subtotal).
- **Page** `src/app/(shop)/carrito/page.tsx` — chrome import-only `StoreHeader`/`StoreFooter`; default filled; `?empty=1` → mock vacío; Suspense por `searchParams` (cacheComponents).
- **Estado local mock:** qty / eliminar / vaciar; stepper compacto local (sin tocar PDP); CTA «Proceder al pago →» noop y disabled con OOS.
- **Layout:** encabezado fuera del grid; `lg:grid-cols-[1fr_380px]` + aside sticky (reuso utilidad `globals.css`).

## Por qué

No existía ruta/feature/mocks de carrito. Se maquetó la superficie UI (filled / empty / OOS / resumen con descuento) sin cablear pagos, persistencia, auth ni editar Header/Footer/PDP.

## Cómo probar

1. `npm run dev`
2. Abrir `/carrito` → lista filled + resumen (subtotal 11000 − 500 + 50 = **10550**); 1 ítem «Ya no disponible»; CTA disabled por OOS
3. Abrir `/carrito?empty=1` → `EmptyCart` («Tu carrito está vacío»; CTA «Explorar catálogo» → `/`)
4. En filled: «Vaciar carrito» → empty; stepper/eliminar actualizan totales; «Editar» → `/productos/{productId}` si hay `requiredFieldValue`
5. Smoke de cierre (verify): `npm run build` ✅; eslint scope cart-view ✅

## Deuda técnica explícita (aceptada — intacta)

| Deuda | Notas |
|---|---|
| **Vitest / tests nivel 2** (totales, CTA OOS, empty, stepper/eliminar) | Opt-out prototipo; verify = build + asserts |
| **Link Header `#` → `/carrito`** | Won't; diff Header prohibido |
| **Unificar ProductTile cart↔PDP** | Duplicación visual deliberada |
| **Unificar stepper cart↔PDP** | Rule of Three; stepper local |
| **Checkout real / pagos / precios servidor** | CTA noop |
| Auth / sesión / persistencia / stock reales | Won't |
| Token success / verde descuento | Won't (`text-action`) |
| Extender PriceBreakdown | Won't (`OrderSummary` propio) |
| Señal `sdd.paths.json` cart* | Diferida |
| Colección carrito unbounded / API | Aceptada hasta API |
| Tooling SDD | Sin `sdd:verify` / `sdd.receipt.json`; token-lint ausente |

## Commits vs unidades

Design/tasks omitidos (ruta mediana). Feature completa en working tree.

| Unidad lógica | Commit esperado | Estado en repo |
|---|---|---|
| 1 — Tipos/mocks | `feat(cart-view): tipos y fixtures filled/empty` | ❌ **sin commit** (untracked) |
| 2 — Feature UI + totals | `feat(cart-view): lista, resumen, empty y cart-totals` | ❌ sin commit |
| 3 — Page `/carrito` | `feat(shop): page carrito estática con ?empty=1` | ❌ sin commit |
| 4 — Archive | `docs(cart-view): archivar spec tras verify PASS` | pendiente (DEV; este ciclo **sin** commit pedido) |

**Hallazgo:** `git log` no tiene commits de cart-view. Paths app/data/specs están **untracked** (`??`). No hay commits por unidad; un commit monolítico mezclaría data + feature + page + archive.

**Presupuesto líneas (app/data, sin lock/specs):** ~778 LOC nuevas → **supera ~400**. Recomendación: commits/PRs encadenados por unidad (mocks → feature → page → archive), cada uno ≤ ~60 min de lectura.

## Commit sugerido de cierre (cuando el DEV lo pida)

Preferible por unidad, último paso:

```
docs(cart-view): archivar spec tras verify PASS
```

Si se agrupa feature + archive (no ideal vs unidades):

```
feat(cart-view): vista estática /carrito filled y empty

Incluye specs/_done/cart-view (archive post-verify PASS).
```

**No** incluir `.env*`, credenciales ni archivos de debug. **No** mezclar WIP ajeno (`store-header`, `quantity-stepper`, `product-hero`, `globals.css`, `categories-panel`).

## Archivos clave

- `data/cart-view.ts` / `data/cart-view.types.ts`
- `src/features/cart-view/**`
- `src/app/(shop)/carrito/page.tsx`
- `specs/_done/cart-view/` (esta carpeta tras mv)

## Fuera de este cierre

No se mezcla otra feature. No se modifica código de app en archive (solo `specs/`). WIP ajeno del worktree queda fuera del veredicto cart-view.
