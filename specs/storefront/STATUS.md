# STATUS — Storefront (camino de venta real)

> Feature nueva. Ciclo SDD abierto el 2026-12-08. **APPLY COMPLETO en el worktree `../playnex-storefront` (rama `feat/storefront-app`)**: código + tests de U0–U8 sobre `main`. Sigue fuera de alcance `specs/pagos-reembolsos`, `specs/admin`, `specs/entrega-chat`, `specs/antifraude`, `db/migrations` y la lógica de reembolsos.

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | **EN DISCO** (sdd-explore · riesgo **ALTO** · camino crítico de dinero) |
| `spec.md` | **EN DISCO — ENMIENDA 7 (2026-12-10), sello PENDIENTE** (el `sha256:312ffa15809c` del 2026-12-09 quedó invalidado al cambiar D8/AC-SF-21: `link` lee `emailVerified` del read-model de Cuenta) |
| `design.md` | **EN DISCO** (capas, contratos Zod, límites de TX, mapa de tests, entrega escalonada; enmienda 5 actualiza §2/§4.4/§8) |
| `tasks.md` | **EN DISCO** (U0–U8, 30 tareas con pathspec y verificación; enmienda 5 reescribe T18) |
| Código / migración | **APLICADO** (U0–U8 en 8 commits; sin migraciones nuevas) |
| Gate | **PENDIENTE de re-sello** por la enmienda 7 (solo el DEV: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/storefront`) |

## Checkpoints pendientes del dev

1. **Dirección de la spec** (MoSCoW + AC). Bloquea `design`/`tasks` como aprobados.
2. **Decisión D1 — carrito en `localStorage`** con revalidación server-side. Trade-offs y reversibilidad en `spec.md` §Decisiones.
3. **Resuelto por la enmienda 3** (2026-12-08) — ya no requiere decisión:
   - Pedido se crea al confirmar método en **`/checkout/pago` (sin token)**; con token solo queda `/checkout/pago/[token]/qr`. `/checkout/pago/[token]` se elimina como pantalla (AC-SF-31).
   - `claim` responde **404 `ORDER_NOT_FOUND`** (el código real de `order-access.ts`), sin filtrar existencia (AC-SF-20).
   - Headers por **`src/proxy.ts`** (Next 16, verificado en `node_modules/next/dist/docs`), matcher con `/pedido/:path*`, `/checkout/pago/:path*`, `/api/orders/:path*` + rutas con token de Cuenta (AC-SF-18).
4. **Sello del gate**: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/storefront` — **solo el dev**, no el agente.
8. **Enmienda 8 (2026-12-10, fundida de `ENMIENDA-01-paths-y-t26.md` — aprobada):** globs `data/*` corregidos a archivos exactos en `spec.md` §Paths (el gate descartaba `data/cart-view*`, `data/checkout-pago*` y `data/order-confirmation*` por anchos) y **T26 marcada hecha** con evidencia (`rg pedidoHref src/features/product-detail` → 0 resultados). Sello invalidado; re-sello solo del DEV.
9. **Enmienda 7 (2026-12-10) — pendiente de decisión y re-sello:** `link` pasa a leer `emailVerified` del read-model de Cuenta (`AccountSettingsDTO` vía `loadAccountSettings`) en vez de esperar a Acceso; Acceso queda sellado y sin cambios. El dev aprueba la enmienda y re-sella el gate antes de implementarla.

## Alcance de la feature

1. Carrito con estado en cliente (D1) y revalidación de precio/stock/FX en `createOrder`.
2. Route Handlers de `createOrder`, quote, start/retry payment, lectura de pedido, recover/claim/link.
3. `/checkout`, `/checkout/pago` (método, sin token) y `/checkout/pago/[token]/qr` reales (sin countdown ficticio; estado desde `payments`).
4. `/pedido/[token]` real: 6 estados → copy español, ítems según `OrderDeliveryViewDTO`, headers `no-store`/`no-referrer`, poll 5 s.
5. Recover/claim/link y CTA del PDP (agrega al carrito).
6. Un único formateador BOB/USD y copy de **todos** los errores de checkout/pagos.

**Fuera de alcance:** login/registro/verificación de email (dueño `specs/acceso`; la sesión y el rol son dependencia declarada), proveedores de pago, fulfillment/descifrado, admin/antifraude.

## Deuda heredada que el camino real asume

| Deuda | Origen | Estado |
|---|---|---|
| **D-STOCK-PAID**: pedido `paid` deja `stock_units` en `reserved` con `reserved_until` | Checkout/Pagos | **CERRADA** (commit `978a6ad` + `tests/checkout/release-stock-paid.test.ts`); el stock lo consume el fulfillment (`delivered`) o el vaciado admin de unidades huérfanas |
| `payment_methods.currency='USDT'` vs `orders.currency='USD'` | Pagos | se mapea por código; inconsistencia registrada |
| QR BOB confirmado por admin (v1 manual) | Pagos | copy explícito; **dependencia bloqueante de go-live**: sin la pantalla "Pagos por confirmar" de Admin ORD no hay venta de punta a punta (S12) |
| `start-payment.ts` no persiste `qr_payload`/`provider_ref` para `qr_bob` | Pagos | **CERRADA** (U4/T13, commit `9832cd5`): `qr_bob` persiste `qr_payload` + `provider_ref`; cierre en `test:pagos` + `mutation:pagos` |
| Rate limit in-memory (1 réplica) y dos módulos de rate limit sin unificar | repo | declarado, no se unifica. Todos los límites de esta feature son **por réplica** (1 en el deploy actual): recover 5/h, claim 10/h, link 10/h por usuario |
| `link` sin `emailVerified` en sesión | Acceso (sellado) | fail-closed `EMAIL_NOT_VERIFIED` (403); **enmienda 7 (2026-12-10):** el guard lee el flag del read-model de Cuenta (`loadAccountSettings` → `AccountSettingsDTO.emailVerified`) y lo pasa a `linkGuestOrderToUser`; `null` ⇒ fail-closed. No se toca Acceso |
| QR BOB se confirma a mano desde Admin ORD | Pagos/Admin | **bloqueante de go-live**: `/checkout/pago/[token]/qr` muestra el QR real y el copy de confirmación manual; sin la pantalla "Pagos por confirmar" de Admin ORD la venta `qr_bob` no cierra de punta a punta (S12) |

## Contradicciones registradas (no se editaron specs ajenas)

Ver `spec.md` §Contradicciones detectadas (9 ítems), incluidas: `checkout/explore.md:17`, `checkout/spec.md:20`, `catalogo/spec.md:68,119,212`, `entrega-chat/spec.md:228` (AC-S9), `checkout/tasks.md:42`, `checkout/spec.md:40,54,57` y la forma 403 vs 404 de IDOR.

## Commits de este ciclo

- Autor: identidad git local · sin `Co-authored-by` · sin `--no-verify`.
- Un commit por unidad (U0–U8), cada uno con su propio `npm run sdd:verify` verde:

| Unidad | Commit | Contenido |
|---|---|---|
| U0 | `45132a1` | Contrato de pedidos, catálogo de errores, mapeo de métodos |
| U1 | `a74323f` | Moneda única sin default en formateadores |
| U2 | `6e1a60a` | Carrito cliente sobre `localStorage` |
| U3 | `9fece27` | Quote del servidor y checkout real |
| U4 | `9832cd5` | Alta de pedido y pago reales (incluye T13: `qr_payload`/`provider_ref` en `qr_bob`) |
| U6 | `aa07251` | Lectura de pedido real, 404 y headers (`src/proxy.ts`) |
| U5 | `9892455` | QR real del pago con countdown inyectado |
| U7 | `a047ae8` | Recover/claim/link + CTA del PDP |
| U8 | *(este commit)* | Suite `test:storefront`, mutación, STATUS |

- U5 se commiteó después de U6 porque el QR real consume el endpoint de lectura (dependencia declarada en `tasks.md` §Orden y dependencias).

## Evidencia del APPLY (2026-12-10)

- `npm run sdd:verify`: verde en **cada** commit (receipt con `lint`, `typecheck`, `arch`, `unit`, `test:pg`, `test:entrega`, `test:pagos`, `test:antifraude`, `test:checkout`, `test:acceso` en exit 0).
- `npm run test:storefront` (nuevo): **92/92** contra `playnex_storefront_test` en `127.0.0.1:5433` (teardown por `after` en cada test con pool).
- `npm run mutation:storefront` (nuevo): **100 %** sobre `expiry-countdown`, `order-status-copy`, `order-status-poller` y `build-pdp-cart-line` (75 killed + 1 timeout, 0 survived).
- `test:checkout` y `test:pagos` verdes (incluyen `release-stock-paid.test.ts` y el contrato de `start-payment`).
- Un solo contenedor `playnex-pg-test` (`:5433`), base propia del worktree `playnex_storefront_test`.

### Mutantes equivalentes (documentados)

Se marcan con `// Stryker disable next-line …` en el código, con el porqué:

| Archivo | Mutante | Por qué es equivalente |
|---|---|---|
| `order-confirmation/lib/expiry-countdown.ts` | `if (!expiresAt) return 0/false` → `if (false)` | Sin la guarda, `Date.parse(null)` → `NaN` y el flujo siguiente devuelve igual 0 / `false` |
| `order-confirmation/lib/expiry-countdown.ts` | `if (Number.isNaN(end)) return false` → `if (false)` | `NaN <= nowMs` ya es `false` |
| `order-confirmation/lib/expiry-countdown.ts` | `totalSeconds > 0` → `>= 0` | Con `0`/`-0` ambas ramas formatean `"00:00"` |

Los demás mutantes del set se matan con tests (incluidos el tick programado del poll y el código no-string de Problem Details).

### Desvíos y límites conocidos

- **Smoke de navegador del PDP no se pudo correr en el worktree**: `next dev` (turbopack) no resuelve `node_modules` symlinkeado (`node_modules -> ../ecommerce/node_modules`) y el MCP de navegador del entorno devolvió error interno. Sustituto determinista: `tests/storefront/pdp-cta.test.ts` cubre agregar → persistir en `localStorage` → releer (`addLine` + `writeStoredCart` + `readStoredCart`) y el payload exacto de la línea.
- `tests/storefront/*` todavía **no** está en el JSON de señales del recibo (`sdd.paths.json`); se corre con `npm run test:storefront`. Incorporarlo al recibo es una decisión del dev (toca config del gate).
- El commit de U7 incluyó `src/features/checkout/lib/order-access.ts` y `src/features/checkout/components/order-recover-client.tsx` (fuera del pathspec literal de `tasks.md`, ambos requeridos por T23–T25).
