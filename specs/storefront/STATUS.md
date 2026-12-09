# STATUS — Storefront (camino de venta real)

> Feature nueva. Ciclo SDD abierto el 2026-12-08. **Esta sesión escribe SOLO `specs/storefront/`**: no tocó `src/`, `db/`, `tests/` ni specs de otras fases.

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | **EN DISCO** (sdd-explore · riesgo **ALTO** · camino crítico de dinero) |
| `spec.md` | **EN DISCO + SELLADA por el DEV** (2026-12-08, commit `3acb123`): el sello vigente es `Aprobado por dev: 2026-12-08 sha256:c1877d15a757` (enmienda 4; dígesto verificado 2026-12-09). **La enmienda 5 (2026-12-09, puerto real de Entrega/B4) lo invalida** hasta el re-sello |
| `design.md` | **EN DISCO** (capas, contratos Zod, límites de TX, mapa de tests, entrega escalonada; enmienda 5 actualiza §2/§4.4/§8) |
| `tasks.md` | **EN DISCO** (U0–U8, 30 tareas con pathspec y verificación; enmienda 5 reescribe T18) |
| Código / migración | **NO INICIADO** (apply no autorizado; no hay migraciones previstas) |
| Gate | **SIN SELLAR** — `spec.md` lleva `Aprobado por dev: 2026-12-08 sha256:c1877d15a757` (válido al cierre de la enmienda 4, commit `3acb123`), que la **enmienda 5 de 2026-12-09 vuelve a invalidar** (cambió el cuerpo; el gate lo detecta). Re-sellar **solo el DEV**: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/storefront` |

## Checkpoints pendientes del dev

1. **Dirección de la spec** (MoSCoW + AC). Bloquea `design`/`tasks` como aprobados.
2. **Decisión D1 — carrito en `localStorage`** con revalidación server-side. Trade-offs y reversibilidad en `spec.md` §Decisiones.
3. **Resuelto por la enmienda 3** (2026-12-08) — ya no requiere decisión:
   - Pedido se crea al confirmar método en **`/checkout/pago` (sin token)**; con token solo queda `/checkout/pago/[token]/qr`. `/checkout/pago/[token]` se elimina como pantalla (AC-SF-31).
   - `claim` responde **404 `ORDER_NOT_FOUND`** (el código real de `order-access.ts`), sin filtrar existencia (AC-SF-20).
   - Headers por **`src/proxy.ts`** (Next 16, verificado en `node_modules/next/dist/docs`), matcher con `/pedido/:path*`, `/checkout/pago/:path*`, `/api/orders/:path*` + rutas con token de Cuenta (AC-SF-18).
4. **Sello del gate**: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/storefront` — **solo el dev**, no el agente.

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
| `start-payment.ts` no persiste `qr_payload`/`provider_ref` para `qr_bob` | Pagos | **abierta** (V5); T13 lo implementa con diff mínimo y cierre en `test:pagos` + `mutation:pagos` |
| Rate limit in-memory (1 réplica) y dos módulos de rate limit sin unificar | repo | declarado, no se unifica |
| `link` bloqueado por falta de `emailVerified` en sesión | Acceso | fail-closed `EMAIL_NOT_VERIFIED` |

## Contradicciones registradas (no se editaron specs ajenas)

Ver `spec.md` §Contradicciones detectadas (9 ítems), incluidas: `checkout/explore.md:17`, `checkout/spec.md:20`, `catalogo/spec.md:68,119,212`, `entrega-chat/spec.md:228` (AC-S9), `checkout/tasks.md:42`, `checkout/spec.md:40,54,57` y la forma 403 vs 404 de IDOR.

## Commits de este ciclo

- Autor: identidad git local · sin `Co-authored-by` · sin `--no-verify`.
- Commits por pathspec sobre `specs/storefront/**` únicamente (el commit conjunto lo hace otra sesión).
