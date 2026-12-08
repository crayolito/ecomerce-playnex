# STATUS — Storefront (camino de venta real)

> Feature nueva. Ciclo SDD abierto el 2026-12-08. **Esta sesión escribe SOLO `specs/storefront/`**: no tocó `src/`, `db/`, `tests/` ni specs de otras fases.

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | **EN DISCO** (sdd-explore · riesgo **ALTO** · camino crítico de dinero) |
| `spec.md` | **EN DISCO** (MoSCoW, 27 AC, dependencias, testing/mutation, NO VERIFICADO, contradicciones) |
| `design.md` | **EN DISCO** (capas, contratos Zod, límites de TX, mapa de tests, entrega escalonada) |
| `tasks.md` | **EN DISCO** (U0–U8, 30 tareas con pathspec y verificación) |
| Código / migración | **NO INICIADO** (apply no autorizado; no hay migraciones previstas) |
| Gate | **SIN SELLAR** — `spec.md` termina en `Aprobado por dev: PENDIENTE` |

## Checkpoints pendientes del dev

1. **Dirección de la spec** (MoSCoW + AC). Bloquea `design`/`tasks` como aprobados.
2. **Decisión D1 — carrito en `localStorage`** con revalidación server-side. Trade-offs y reversibilidad en `spec.md` §Decisiones.
3. **Puntos que requieren decisión explícita:**
   - Pedido se crea al confirmar método (`/checkout/pago/[token]`), no en `/checkout` — acepta el diseño de 3 pasos con token en el segmento.
   - `claim` responde **404 `ORDER_NOT_FOUND`** (no filtra existencia) en lugar del 403 del test de seguridad genérico; el pedido a dev es si prefiere 403.
   - Headers de `/pedido` por `src/proxy.ts` (Next 16) en vez de `headers()` de `next.config.ts` → requiere enmienda del dueño de `specs/entrega-chat` (AC-S9).
4. **Sello del gate**: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/storefront` — **solo el dev**, no el agente.

## Alcance de la feature

1. Carrito con estado en cliente (D1) y revalidación de precio/stock/FX en `createOrder`.
2. Route Handlers de `createOrder`, quote, start/retry payment, lectura de pedido, recover/claim/link.
3. `/checkout`, `/checkout/pago/[token]` y `/checkout/pago/[token]/qr` reales (sin countdown ficticio; estado desde `payments`).
4. `/pedido/[token]` real: 6 estados → copy español, ítems según `OrderDeliveryViewDTO`, headers `no-store`/`no-referrer`, poll 5 s.
5. Recover/claim/link y CTA del PDP (agrega al carrito).
6. Un único formateador BOB/USD y copy de **todos** los errores de checkout/pagos.

**Fuera de alcance:** login/registro/verificación de email (dueño `specs/acceso`; la sesión y el rol son dependencia declarada), proveedores de pago, fulfillment/descifrado, admin/antifraude.

## Deuda heredada que el camino real asume

| Deuda | Origen | Estado |
|---|---|---|
| **D-STOCK-PAID**: pedido `paid` deja `stock_units` en `reserved` con `reserved_until` | Checkout/Pagos | heredada, no se corrige acá |
| `payment_methods.currency='USDT'` vs `orders.currency='USD'` | Pagos | se mapea por código; inconsistencia registrada |
| QR BOB confirmado por admin (v1 manual) | Pagos | copy explícito, sin promesa de detección automática |
| Rate limit in-memory (1 réplica) y dos módulos de rate limit sin unificar | repo | declarado, no se unifica |
| `link` bloqueado por falta de `emailVerified` en sesión | Acceso | fail-closed `EMAIL_NOT_VERIFIED` |

## Contradicciones registradas (no se editaron specs ajenas)

Ver `spec.md` §Contradicciones detectadas (9 ítems), incluidas: `checkout/explore.md:17`, `checkout/spec.md:20`, `catalogo/spec.md:68,119,212`, `entrega-chat/spec.md:228` (AC-S9), `checkout/tasks.md:42`, `checkout/spec.md:40,54,57` y la forma 403 vs 404 de IDOR.

## Commits de este ciclo

- Autor: identidad git local · sin `Co-authored-by` · sin `--no-verify`.
- Commits por pathspec sobre `specs/storefront/**` únicamente (el commit conjunto lo hace otra sesión).
