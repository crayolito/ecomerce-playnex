# Verify — cart-view

> Fecha: 2026-12-01  
> Spec: `specs/cart-view/spec.md` (aprobada 2026-12-01 sha256:5ab19765929c)  
> Explore: `specs/cart-view/explore.md` (riesgo BAJO; ruta mediana)  
> Design/tasks: omitidos (ruta mediana)  
> Nota de entorno: hay `.git`; **sin `npm run sdd:verify`** en `package.json` y sin `sdd.receipt.json` → gates por **`npm run build` + asserts estructurales** (opt-out Vitest declarado en spec; prototipo sin camino crítico).  
> Worktree: **WIP ajeno** fuera de paths cart-view (p. ej. `store-header`, `product-hero`, `quantity-stepper`, `globals.css`, `categories-panel`) — **no** cuenta como fallo de esta feature.

## Prueba de lectura (constitución)

- `.cursor/rules/constitution-fases.mdc` — código **e3160314**
- `.cursor/rules/constitution-codigo.mdc` — código **2c261a0a**
- `frontend-reference/references/design-language.md` (modo **CONFORMIDAD**)
- `error-contract/SKILL.md` — N/A runtime (sin API de errores en scope)

---

## Recibo / gates deterministas

| Gate | Resultado | Evidencia |
|---|---|---|
| `npm run sdd:verify` | ⚠️ **NO EJECUTADO** | Comando: `npm run sdd:verify` → **Missing script: "sdd:verify"** (`SDD_VERIFY_EXIT:1`). Scripts package: `dev`, `build`, `start`, `lint`. Sin `sdd.receipt.json`. Gate script existe en `.cursor/scripts/sdd/` pero no cableado. |
| `npm run build` | ✅ **PASS** | Comando: `npm run build` → **exit 0** (`BUILD_EXIT:0`). Salida: `Compiled successfully in 4.4s`; `Finished TypeScript in 9.2s`; ruta `◐ /carrito` listada. |
| typecheck (vía build) | ✅ **PASS** | Incluido en `next build` (exit 0). |
| `npm run lint` (repo) | ⚠️ **WIP ajeno** | `npm run lint` → **exit 1**: error en `categories-panel.tsx` (setState in effect) — **fuera de scope cart-view**. |
| eslint paths cart-view | ✅ **PASS** | `npx eslint src/features/cart-view/**/*.{ts,tsx} src/app/(shop)/carrito/page.tsx data/cart-view.ts data/cart-view.types.ts` → **CART_LINT_EXIT:0**. |
| token-lint / dependency-cruiser | ⚠️ **NO EJECUTADO** | Sin stylelint/design-lint ni `sdd:arch` en package. **Recomendación única:** configurar token-lint (`design-lint.md`) en ciclo de tooling. Inspección manual hex abajo. |
| Suite unit/e2e / Vitest / `test:pg` | ⚠️ **OPT-OUT** | Spec: Won't Vitest; prototipo UI sin camino crítico. Happy path = build + asserts. Deuda nivel 2 totales/CTA/OOS/empty **intacta**. |
| Runtime endpoint/query BD | ⚠️ **N/A** | Diff no toca Route Handlers ni queries; UI estática + mocks. |

---

## Criterios de aceptación (spec 1–19)

### 1. Ruta `/carrito` — ✅ PASS

**Evidencia:** existe `src/app/(shop)/carrito/page.tsx`; renderiza `StoreHeader` + `<main>` + `StoreFooter`; `params.empty === "1"` → `cartViewMocks.empty`, default → `filled`; build lista `◐ /carrito`. Suspense alrededor de `searchParams` (cacheComponents).

### 2. Feature files — ✅ PASS

Existen:

- `components/cart-view-client.tsx`
- `components/cart-item.tsx`
- `components/order-summary.tsx`
- `components/empty-cart.tsx`
- `components/product-tile.tsx`
- `lib/cart-totals.ts`

### 3. Mocks — ✅ PASS

`data/cart-view.types.ts` + `data/cart-view.ts`: `CartItem` con campos Must 9; `promotion` + `serviceFeeCentavos`. Filled: **3** `disponible: true` + **1** OOS; promo `activa: true`, `descuentoCentavos: 500`; empty `items: []`.

### 4. Chrome import-only — ✅ PASS (cart-view)

Page importa `StoreHeader` / `StoreFooter` desde shop-home. Paths cart-view **no** editan esos archivos (`git status --short` cart = solo `A` en data/feature/page).

**WIP ajeno (documentado, no FAIL):** `store-header.tsx` tiene diff en worktree (`+7/−63`); `store-footer.tsx` **sin** diff. Cart-view no los modifica.

### 5. Layout grid + sticky — ✅ PASS

`cart-view-client.tsx`: encabezado **fuera** del grid; `grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-6`; aside `lg:sticky lg:top-20 h-fit`. Utilidad en `globals.css` L64–72 **sigue presente** (`@layer utilities` + `.lg\:grid-cols-\[1fr_380px\]`).

**WIP ajeno:** `globals.css` tiene diff (`+36`) — no atribuible a cart-view; utilidad grid intacta.

### 6. Encabezado copy — ✅ PASS

Un `h1` «Carrito de compras»; subtítulo `N producto(s) en tu carrito`; «Vaciar carrito» solo cuando `items.length > 0` (si vacío → `EmptyCart`, sin botón).

### 7. CartItem filled — ✅ PASS (estructural)

Tile + nombre + `categoría · variante` + precios vía `formatVariantPrice` / `lineTotalCentavos`; stepper local `CompactQuantityStepper` con ids `cart-qty-{id}`; eliminar → `onRemove`. Sin import de `QuantityStepper` PDP.

### 8. Entrega instantánea — ✅ PASS

Pill si `entregaInstantanea`: `bg-bg` / `text-action` / `border-surface` — sin hex nuevos.

### 9. Editar — ✅ PASS

Link `/productos/{productId}` cuando `requiredFieldValue` string no vacío.

### 10. OOS — ✅ PASS

`disponible: false` → badge «Ya no disponible», `opacity-60`, stepper `disabled`, eliminar activo, `data-testid="cart-item-oos"`.

### 11. OrderSummary — ✅ PASS

Título «Resumen del pedido»; Subtotal con n; Descuento condicional `text-action` + signo `−`; «Cargo de servicio» si `showFee`; Total; microcopy candado SVG + «Pago seguro y encriptado».

**Contrato aritmética (fixture filled):** subtotal **11000** (OOS excluido), descuento **500**, fee **50**, total **10550** — alineado a `cart-totals.ts` + `data/cart-view.ts`. Smoke números `SMOKE_EXIT:0` (`ok: true`).

### 12. CTA pago — ✅ PASS

Texto «Proceder al pago →»; `data-testid="cart-checkout-cta"`; `disabled={checkoutDisabled}` con `hasOos`; sin `onCheckout` pasado desde client → noop; clases `disabled:opacity-40 disabled:cursor-not-allowed`.

### 13. EmptyCart `?empty=1` — ✅ PASS

Page: `empty=1` → mock empty → client con `items=[]` → `<EmptyCart />`. Copy «Tu carrito está vacío»; CTA «Explorar catálogo» → `/`; `data-testid="empty-cart"`. También tras «Vaciar carrito».

### 14. ProductTile local TILE_PX 144 — ✅ PASS (cart-view)

`product-tile.tsx`: `TILE_PX = 144` + `TILE_SHADOW` idéntico a PDP. **Cero import** de `product-hero`.

**WIP ajeno:** `product-hero.tsx` tiene diff en worktree — no de cart-view.

### 15. Stepper / PriceBreakdown PDP intactos — ✅ PASS (cart-view)

Cart no importa `quantity-stepper` ni `price-breakdown`. `price-breakdown.tsx` **sin** diff.  

**WIP ajeno:** `quantity-stepper.tsx` tiene diff (`+10/−3`) — documentado, no FAIL cart-view.

### 16. Tokens / deps — ✅ PASS

- `#hex` / `rgb(`/`hsl(` en feature+page+data: **sin matches** (solo `rgba` en `TILE_SHADOW` duplicado PDP — decisión aprobada #1).
- `package.json` deps UI: solo `next`, `react`, `react-dom` (`extraDeps []`).
- Íconos SVG inline (Trash/Lock/Empty/Plus/Minus); cero emoji-como-ícono.

### 17. Sin cableado prohibido — ✅ PASS

`rg fetch/axios/"use server"/dangerouslySetInnerHTML/localStorage` en cart-view + page → **SEC_CLEAN**. Sin Route Handlers de carrito/auth/pagos. Layouts/admin no en scope de feature.

### 18. Build — ✅ PASS

`npm run build` → **exit 0** (re-corrido en esta verificación).

### 19. Asserts estructurales — ✅ PASS

Existencia paths Must + strings/testids: `Carrito de compras`, `empty-cart`, `Ya no disponible`, `Proceder al pago`, `lg:grid-cols-[1fr_380px]`, `text-action` en descuento, `cart-item-oos`, `order-summary`, `cart-checkout-cta`, `product-tile`, `TILE_PX`.

---

## Flujos conectados (explore → disposición spec)

| Flujo | Disposición | Verificación |
|---|---|---|
| Nueva ruta + `features/cart-view/*` | EN SCOPE | Build `/carrito` + archivos Must + lint scope 0 |
| EmptyCart | EN SCOPE | `?empty=1` + vaciar → EmptyCart; sin Vitest → deuda |
| OrderSummary + cart-totals | EN SCOPE | Fuente + fixture 11000/−500/+50=10550; sin Vitest → deuda |
| StoreHeader / StoreFooter | FUERA / no afectado | Import-only; footer sin diff; header WIP **ajeno** |
| QuantityStepper / PriceBreakdown / ProductHero | FUERA / no afectado | Cero imports; breakdown limpio; hero/stepper WIP **ajeno** |
| formatVariantPrice | EN SCOPE (consumo) | Import sin cambiar firma; tipado en build |
| Grid utility globals | EN SCOPE (consumo) | Clase en JSX; utilidad presente; globals WIP **ajeno** no la borra |
| Stub pedido / Home / checkout | FUERA | CTA noop; Links → `/` outbound |

---

## Seguridad (constitución)

| Chequeo | Resultado |
|---|---|
| IDOR / authz objeto | N/A — sin API/auth |
| Injection | N/A — sin queries; texto mock escapado por React |
| Secretos / misconfig | N/A — sin env nuevos en feature |
| Valores críticos cliente | Montos mock display-only; CTA no cobra |
| Logging seguridad | N/A — sin eventos auth |
| Señales situacionales (API/JWT/upload/pagos…) | **Ausentes** en este ciclo |

## Frontend — lenguaje visual (CONFORMIDAD)

| Punto | Resultado |
|---|---|
| Modo | **CONFORMIDAD** (tokens shop/PDP) |
| Tokens | `bg\|surface\|text\|muted\|action\|brand` vía utilidades; hover `brightness-125` / active `brightness-90`; focus `outline-action`; CTA disabled opacity-40 |
| Literales | Cero hex de producto; `TILE_SHADOW` rgba = duplicado PDP aprobado |
| 5 estados interacción | Botones/links con hover/active/focus/disabled; OOS atenuado |
| A11y base | Un `h1`; labels sr-only en stepper; aria-label eliminar; touch ≥24px (`min-h-10`/`min-h-11`) |
| Separación | Presentación + estado local mock; **cero** fetch HTTP |
| Doble submit | CTA disabled con OOS; sin red |
| token-lint | Ausente → recomendación tooling (una vez) |

## Testing (escala)

| Flujo | Nivel | Estado |
|---|---|---|
| Page + EmptyCart + tile | 1 | Cubierto por build + asserts estructurales |
| CartItem qty/remove/OOS | 2 | **Deuda explícita** (opt-out Vitest) |
| OrderSummary + cart-totals | 2 | **Deuda explícita** (opt-out Vitest); contrato source+fixture verificado |
| Camino crítico / 2º eje | — | N/A (declarado ausente) |

Asserts de test existentes: **no** se debilitaron (cero archivos `*.test.*` tocados por cart-view).

---

## Deuda explícita (intacta — spec)

| Ítem | Estado |
|---|---|
| Vitest / tests nivel 2 totales–CTA–OOS–empty | **Aceptada (prototipo)** |
| Unificar ProductTile cart↔PDP | **Aceptada** |
| Unificar stepper cart↔PDP | **Aceptada (Rule of Three)** |
| Link Header `#` → `/carrito` | Won't |
| Checkout / pagos / precios servidor | Won't |
| Auth / sesión / persistencia / stock reales | Won't |
| Token success / verde descuento | Won't (`text-action`) |
| Extender PriceBreakdown | Won't |
| Señal `sdd.paths.json` cart* | Diferida |
| Colección carrito unbounded / API | **Aceptada hasta API** |

---

## WIP ajeno (fuera de veredicto cart-view)

| Path | Diff en worktree | Nota |
|---|---|---|
| `store-header.tsx` | sí (+7/−63) | No import-editado por cart-view |
| `store-footer.tsx` | no | — |
| `product-hero.tsx` | sí | Cart duplica tile; no edita |
| `quantity-stepper.tsx` | sí | Cart usa stepper local |
| `price-breakdown.tsx` | no | OrderSummary propio |
| `globals.css` | sí (+36) | Utilidad grid 1fr+380px **sigue presente** |
| `categories-panel.tsx` | lint error | Rompe `npm run lint` repo; fuera de scope |

---

## Veredicto

# ✅ PASS — listo para archive

Todos los AC 1–19 de la spec aprobada pasan bajo el contrato de verify declarado (build + asserts estructurales + opt-out Vitest). Deuda explícita sin silenciar. Diffs Won't en worktree = WIP ajeno, no fallos de cart-view.

📚 Referencias cargadas: [constitution-fases.mdc e3160314, constitution-codigo.mdc 2c261a0a, specs/cart-view/spec.md, specs/cart-view/explore.md, frontend-reference/references/design-language.md, frontend-reference/references/design-lint.md (ausencia token-lint), specs/_done/product-detail/verify.md (patrón opt-out)]
