# Spec — Catálogo y precios (PlayNexStore)

> **Estado aprobación:** PENDIENTE DEV (enmienda 2026-12-03). La aprobación previa 2026-12-02 (“todo en Bs” + `unit_price()` venta + Won’t FX/ALTER) queda **INVALIDADA**. Gate **sin** sellar hasta OK explícito.

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- Resolver precio rol×moneda + `auto_convert`/FX: sin tests → **nivel 3 + mutation + invariante conversión (L1)**
- Caché fuga guest↔reseller y BOB↔USD → **AC rechazo HTML/payload (L1/caché)**
- Admin 4 precios + FX append-only + rate limit → **nivel 2 + BFLA/mass assignment + rate limit**
- Selector BOB/USD (retirar VES) → **UI + tipos + formatters**
- Migración aditiva `0002` → **apply post-gate; verify checklist database**
- `canAccessAdmin` / sesión → **BLOQUEA apply hasta Acceso en main**
- Create order multi-moneda / Pagos QR|Binance → **fuera de implementación; contrato en esta spec**

## Problema

La tienda y el admin viven sobre mocks. El front calcula promo en cliente y muestra USD/VES. El schema baseline tiene un solo `list_price`, función SQL `unit_price(...)` (promo/reseller/margen) y `orders.currency = BOB`. Stakeholders exigen **cuatro precios independientes por variante** (cliente/reseller × BOB/USD), conversión opcional vía FX global, y que el pedido congele moneda+monto. Outcome: **contrato e implementación Catálogo** alineados a ese modelo; Checkout/Pagos consumen el contrato en sus fases.

## Outcome

1. Guest/customer/reseller ven el importe que produce el **resolver servidor** para su audiencia × moneda elegida (`BOB`|`USD`), idéntico al que Checkout re-resolverá al comprar.
2. Con `auto_convert`, BOB mostrado/cobrado = f(USD, último `exchange_rates`, `price_rounding_step`) calculado en servidor; sin batch de BOB derivados.
3. Admin edita 4 precios, toggle `auto_convert`, y publica tipo de cambio (append-only); rate limit + audit.
4. Front selector **BOB/USD** (sin VES); **nunca** convierte ni elige columna de precio.
5. DTO público limpio (sin costo/proveedor/margen interno). Contrato `ResolvedUnitPrice` documentado para Checkout/Pagos.

## Scope (MoSCoW)

### Must — slices

| Slice | Qué |
|---|---|
| **M0** | Migración dbmate **`0002_catalogo_precios.sql`** (provisional): columnas 4 precios + `auto_convert`; backfill desde `list_price` → BOB client/reseller; sin DROP de `list_price` ni de función `unit_price`. Números **antes** de Checkout `0003`. Doc en design; apply post-gate |
| **L1** | Resolver precio (sin página): lee columnas / FX; DTO `ResolvedUnitPrice`; visibilidad; tests integración + **mutation** + invariante conversión; cero fórmula de display en front |
| **L2** | `/catalogo` lista paginada servidor, precio L1, `is_available`, cover, vacío/error RFC 9457, conformidad UI |
| **L3** | `/categoria/[slug]` filtrada; hidden/deleted → 404; redirect `/categorias`→`/categoria` |
| **L4** | `/productos/[slug]` (desde `[id]`): variantes, precio por rol+moneda, disponibilidad, `input_schema`→form, CTA **sin** checkout |
| **L5** | Home: solo destacados (`is_featured`, tope 8). Hero/footer siguen fixture |
| **A1** | Admin categorías: CRUD soft-delete, authz, audit, rate limit, lista paginada |
| **A2** | Admin productos: igual + `public_id`/cover. **SIN** upload widget. **SIN** borrar `product_images` |
| **A3** | Admin variantes: `own_stock`\|`manual_chat`, `price_mode=fixed`, **4 precios** + `auto_convert`, `is_enabled`, `input_schema` v1; rechaza `provider_*`/commission. Audit + rate limit |
| **A4** | `store_settings`: **`price_rounding_step`** alimenta redondeo FX. `reseller_discount_pct` / `min_margin_pct` visibles pero **sin efecto en resolver** hasta stakeholders. TX + audit |
| **A-FX** | Admin tipo de cambio: INSERT `exchange_rates` (USD→BOB); sin UPDATE/DELETE; invalida caché; rate limit; audit |

### Must — precios / moneda / roles

- Resolver único en servidor (módulo TS `server-only` + SQL de lectura). **No** usar `unit_price(...)` SQL ni `list_price_from_cost` en camino de venta esta fase.
- Audiencia: `guest` ≡ `customer` ≡ admin-en-tienda → **client**; `reseller` → **reseller**.
- Moneda request: solo `BOB` \| `USD`. VES **prohibido** en tipos/UI.
- `auto_convert=false`: devolver columna almacenada `price_{audience}_{currency}`; si NULL/ausente → `VARIANT_PRICE_INCOMPLETE`.
- `auto_convert=true` + `USD`: devolver USD almacenado del rol (obligatorio).
- `auto_convert=true` + `BOB`: `round_up_to_step(usd * rate, step)` con **último** row `exchange_rates` (`base_currency=USD`,`quote_currency=BOB`); sin rate → `FX_RATE_MISSING`.
- Front no calcula ni convierte; display formatea el DTO ya resuelto.
- Pedido (contrato): Checkout re-resuelve, congela `amount` + `currency` (+ `fxRateUsed` si aplica); cambios posteriores de precio/FX **no** mutan el snapshot.
- Pagos (contrato): `currency=BOB` → método QR bancario (`qr_bob`); `currency=USD` → Binance Pay. Catálogo no implementa cobro.
- Overlays pendientes (descuento variante, reseller%, comisión Vemper, piso margen): **no** aplicados por el resolver hasta respuesta stakeholders.

### Must — caché

- Ninguna fn que resuelva o devuelva importe lleva `'use cache'`.
- Shell/media cacheable sin montos; **PriceSlot** dinámico (rol + moneda) en `<Suspense>` propio si el padre cachea.
- Criterios rechazo: HTML/payload guest **no** contiene precio reseller; respuesta de una moneda **no** filtra el importe de la otra audiencia/moneda del fixture.

### Must — calidad / sin deuda oculta

- Camino crítico precio+FX: nivel 3 + mutation (Stryker) sobre resolver/conversión; segundo eje invariante conversión; harness PG proyecto (`playnex_test`), no inventar compose Virtumall.
- Errores RFC 9457 (`error-contract`): códigos estables abajo.
- Rate limit en mutaciones admin (variantes precios, settings, FX).
- Retención: `exchange_rates` append-only (**no** limpieza destructiva de rates). Limpieza operativa = allowlist jobs existente; Cloudinary delete = diferido #3.
- Prohibidos TODO, stubs y mocks de producción en el camino real.

### Should

- Invalidación tags `catalog:price*` / `catalog:fx` en writes admin/FX.
- `data-testid` estables (listados, PDP precio, selector moneda, admin FX).
- Fixtures `/data` con shape DTO; campo incierto → `null`.

### Could

- Prefetch página catálogo; empty states ilustrados.

### Won't

- Cablear carrito/checkout/create order (solo contrato).
- Implementar clientes Binance/QR (fase Pagos).
- Sync Vemper / `price_mode=commission` / UI commission.
- Aplicar descuento variante, reseller% global, comisión costo o piso margen **hasta** respuesta stakeholders.
- DROP `list_price` o función `unit_price` en `0002`.
- Hard delete filas de negocio; borrar imágenes / job Cloudinary (diferido #3).
- Upload widget Cloudinary; CMS `page_versions`.
- Reescribir `specs/checkout/*` o `specs/pagos/*` en esta sesión.
- Sellar `sdd-gate approve` sin OK DEV.

## Contrato `ResolvedUnitPrice` (Checkout / Pagos)

```ts
type StoreCurrency = "BOB" | "USD";
type RoleAudience = "client" | "reseller";

type ResolvedUnitPrice = {
  variantId: string;
  amount: string;           // decimal estable, no float JS como fuente
  currency: StoreCurrency;
  roleAudience: RoleAudience;
  autoConvert: boolean;
  fxRateUsed: string | null; // rate USD→BOB si auto_convert && currency BOB; si no null
};
```

| Consumidor | Obligación |
|---|---|
| Catálogo (tienda) | Resuelve para display; moneda del request/header |
| Checkout | En TX create: **re-resuelve** ignorando monto cliente; persiste snapshot; expande `orders.currency` a BOB\|USD (su migración) |
| Pagos | Cobra `orders.total` en `orders.currency`; BOB→`qr_bob`, USD→`binance_pay` |

Specs Checkout/Pagos actuales (“solo BOB”, `unit_price()` SQL) quedan **desalineadas** hasta sus reaperturas (diferidos 1–2).

## Códigos de error (contrato)

| code | Cuándo | HTTP típico |
|---|---|---|
| `PRICE_CURRENCY_INVALID` | Moneda ≠ BOB\|USD | 422 |
| `FX_RATE_MISSING` | auto_convert BOB sin rate | 503 o 422 (design fija uno) |
| `VARIANT_PRICE_INCOMPLETE` | Falta columna requerida | 422 |
| `VARIANT_POLICY_VIOLATION` | provider/commission/etc. | 422 |
| `INPUT_SCHEMA_INVALID` | Zod input_schema | 422 |
| `CATALOG_UNAVAILABLE` | fallo lectura catálogo | 503 |
| `UNAUTHENTICATED` / `FORBIDDEN` | Acceso admin | 401 / 403 |
| `RATE_LIMITED` | admin mutación | 429 + Retry-After |

Éxito: `{ data, meta? }`. UI mapea `code` → copy; sin filtrar internos.

## Flujos EN / FUERA

| Flujo | Scope | Tests |
|---|---|---|
| Resolver + FX + rol | EN | L1 nivel 3 + mutation |
| Selector BOB/USD | EN | UI + tipos |
| Admin 4 precios / FX | EN | A3/A-FX |
| Create order / freeze | CONTRATO | Checkout |
| Cobro QR/Binance | CONTRATO | Pagos |
| Vemper overlays | FUERA | — |

## Criterios de aceptación (verificables)

### M0 / schema

1. Migración `0002` añade `price_client_bob`, `price_client_usd`, `price_reseller_bob`, `price_reseller_usd`, `auto_convert boolean NOT NULL DEFAULT false` con CHECKs `>= 0` donde aplique.
2. Backfill: `price_client_bob` y `price_reseller_bob` ← `list_price`; USD quedan NULL hasta admin.
3. No DROP de `list_price` ni de `unit_price()` function.
4. Numeración provisional documentada: **antes** de `0003_checkout`.

### L1 resolver

5. Misma variante+rol+moneda+fixtures → mismo `amount` en dos lecturas.
6. `auto_convert` BOB usa último rate y `price_rounding_step`; mutar rate cambia **siguiente** lectura, no inventa UPDATE sobre rates viejos.
7. Guest y customer → misma audiencia `client`; reseller → `reseller` cuando precios diferenciales existen.
8. Moneda inválida → `PRICE_CURRENCY_INVALID`.
9. auto_convert sin rate → `FX_RATE_MISSING`.
10. Stryker sobre módulo resolver/conversión: mutantes de aritmética/selección de columna **muertos**; prohibido reimplementar segunda fórmula “solo para test”.
11. Property/invariante: BOB convertido ≥ usd×rate redondeado según step documentado; amount string parseable decimal.

### Caché / audiencia

12. Ningún export de precio con `'use cache'`.
13. Fixture reseller < client: payload/HTML guest **no** contiene amount reseller.
14. Fixture BOB ≠ USD: respuesta pedida en BOB **no** debe servirse cacheada como USD.

### Tienda L2–L5

15. Listados/PDP usan L1; paginación servidor; hidden/deleted/disabled filtrados.
16. PDP por slug; cards linkean slug; CTA sin create order.
17. Errores lectura → Problem Details con `code` + `correlationId`.
18. Selector UI solo BOB|USD; tipos mock sin VES; formatters aceptan BOB|USD.

### Admin A1–A4 / A-FX

19. Solo `role===admin` (sesión Acceso); resto 401/403.
20. Allowlist campos; mass assignment de columnas internas rechazado/ignorado.
21. A3: edita 4 precios + `auto_convert`; con auto_convert, BOB no se persiste como verdad (USD obligatorio; BOB preview server-only o read-only).
22. A-FX: solo INSERT rate>0; intento UPDATE/DELETE no expuesto / falla en DB trigger.
23. Append rate o save precios invalida tags de caché precio/FX.
24. Rate limit mutación → 429 `RATE_LIMITED`.
25. `audit_log` before/after en writes sensibles.
26. A4: cambiar `price_rounding_step` afecta siguiente conversión; cambiar reseller%/min_margin **no** cambia resolver (assert negativo hasta stakeholders).

### Negativos globales

27. Diff de apply Catálogo **no** implementa create order ni adapters Binance/QR.
28. Sin TODO/stubs de producción en resolver/FX/admin.
29. Máximo 3 diferidos (tabla abajo); sin cuarta deuda silenciosa.

## Pedido incompleto / deuda aceptada

🛑 Overlays de pricing (descuento variante+fechas, reseller% global, comisión Vemper, piso margen) quedan **fuera del resolver** hasta respuesta DEV. Costo: precios “finales” = columnas/FX solamente. Cierre: responder preguntas STATUS y reopen spec.

## Diferidos (exactamente 3)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Create order re-resuelve; `orders.currency` BOB\|USD; freeze snapshot | Checkout | Gate Catálogo + reopen checkout vs este contrato |
| 2 | Cobro BOB=`qr_bob` / USD=Binance según currency | Pagos | Tras Checkout multi-moneda |
| 3 | Job hard-delete `product_images` + Cloudinary | Catálogo ops | Post-CRUD imágenes admin + OK retención |

## Apply gate

1. DEV aprueba esta spec (+ design) y sella gate.
2. Fase **Acceso** (sesión/roles) en `main`.
3. Zod disponible en deps (ya verde según ciclo previo; revalidar en apply).
4. Sesión fresca de apply; **no** en chat largo de specs.

## Preguntas abiertas (no bloquean diseño del resolver)

1. ¿Descuentos por variante con fechas vuelven al resolver?
2. ¿`reseller_discount_pct` global se aplica encima del precio reseller?
3. ¿Comisión sobre costo Vemper / `list_price_from_cost`?
4. ¿Piso `min_margin_pct` vuelve a acotar el precio?

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: [specs/catalogo/explore.md, constitution-fases.mdc, constitution-codigo.mdc, database/schema/schema.sql, error-contract/SKILL.md, mutation-testing/SKILL.md, test-infra/SKILL.md, nextjs-reference/cache-render.md]
