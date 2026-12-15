# Explore — Montos de pago: matching USD de Binance Pay

> Feature: `pagos-montos` · Fecha: 2026-12-12
> Worktree `spec/pagos-montos` creado desde `origin/main` (`57e3abd`).
> **Única escritura: `specs/pagos-montos/`.** No se tocó `src/**`, `db/**`, `tests/**` ni el gate.
> Nota de ruta: el pedido citaba `src/features/pagos`; en el repo el feature es **`src/features/payments`** (verificado). Se leyó ahí.

## Memoria previa consultada

- `specs/pagos/spec.md` — MUST Binance (AC-BIN), confirmación por Query Order PAID + moneda/monto; `totalFee` **nunca** se compara contra el total USD.
- `specs/pagos/design.md` §3.3–3.4 — confirmación y settlement; §3.4 y `binance-settlement-P5.md`: **settlement NO VERIFICADO**.
- `specs/pagos/STATUS.md` — estado del ciclo Pagos y sus deudas.
- `specs/secretos-en-reposo` §Deuda #7 — **no existe en `origin/main`** como carpeta activa; la copia vigente está en `specs/_done/secretos-en-reposo/` del worktree `spec/e1-secretos-reposo`. Documenta el mismo bug: `numeric(20,8)` (`"X.00000000"`) contra un `toCents` que acepta ≤2 decimales ⇒ la rama de confirmación de Binance es inalcanzable.
- Engram (`mem_context`, proyecto `playnexstore`): sin memoria específica de `pagos-montos`/`toCents`. La fuente de verdad es el repo.

## Blast radius (codegraph)

| Símbolo / archivo | Rol | Consumidores |
|---|---|---|
| `binanceQueryMatchesUsdExpectation` (`src/features/payments/lib/binance-client.ts:135`) | Regla de match USD (status + currency + monto) | `binance-webhook.ts` (`handleBinancePayWebhook`), `binance-poll.ts` (`pollPendingBinancePayments`); test `tests/pagos/binance.contract.test.ts` |
| `compareDecimals` (`src/features/payments/lib/money.ts:44`) | Comparación decimal exacta con `BigInt` (convención existente) | `create-payment.ts`, `refund-state.ts`; test `tests/pagos/money.unit.test.ts` |
| `confirmPayment` (`src/features/payments/lib/confirm-payment.ts:23`) | Único camino a `payments.confirmed` + `orders.paid` + job `order.paid` | Webhook, poll, wallet |
| `payments.status` CHECK (`db/migrations/0001_baseline.sql:405-406`) | Estados: `created`, `pending`, `confirmed`, `failed`, `expired`, **`mismatch`** | `mismatch` **no tiene escritor** en Pagos hoy (grep) |
| `orders.needs_attention` (`0001_baseline.sql`) | Bandera de revisión humana; el admin la baja con `clear-order-attention.ts` | Admin, Entrega |
| `startOrderPayment` (`src/features/checkout/lib/order-payment.ts`) | Start/retry: devuelve pago abierto o crea uno nuevo | `/api/orders/[token]/payment`; UI `/pedido/[token]` |

Flujo real: `Query Order` → `binanceQueryMatchesUsdExpectation` → (si `true`) `confirmPayment` → `payments.confirmed` + `orders.paid` + job `order.paid` (misma TX). Antifraude/Entrega consumen `order.paid`; **Pagos no entrega directo**.

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | **Sí**: solo código (sin migración, sin esquema, sin datos). El worktree no toca `db/**`. |
| **Quién consume** | Webhook Binance, poll backup, Checkout (retry), Antifraude/Entrega aguas abajo vía `order.paid`. |
| **Cuándo corre** | Webhook (request-driven) + poll periódico (`pagos-tick`/cron). |
| **Qué volumen** | **Desconocido** — no se inventa. Tests con fixtures chicos + property determinista. |
| **Dinero / auth / datos sensibles** | **Dinero** → riesgo **ALTO**. Nivel **3** + segundo eje (concurrencia/replay) + mutation. |

## Medición con el código real

Se importó el módulo real (`src/features/payments/lib/binance-client.ts`) con el loader que stubea `server-only` (`scripts/stub-server-only.mjs`) y se llamó a `binanceQueryMatchesUsdExpectation` con los valores bajo análisis. No se modificó el repo.

### Forma real del dato en PostgreSQL

Contenedor local `playnex-pg-test` (`postgres:18`, DSN de test en `.env.local`):

```
SELECT '10.005'::numeric(20,8)::text, '0.00999999'::numeric(20,8)::text,
       10::numeric(20,8)::text, 10.5::numeric(20,8)::text;
→ 10.00500000 | 0.00999999 | 10.00000000 | 10.50000000
```

`payments.amount_expected` es `numeric(20,8)` (`db/migrations/0001_baseline.sql:408`) y los dos callers lo leen como `amount_expected::text`. Por lo tanto el valor que recibe la función **siempre trae 8 decimales** (p. ej. `"10.00000000"`). El origen `orders.total` es `numeric(14,2)` (`0001_baseline.sql:292`): el total del pedido tiene a lo sumo 2 decimales significativos.

### Resultados (función real)

| `expectedUsdAmount` | `query.fiatAmount` | Resultado | `toCents(exp)` / `toCents(fiat)` |
|---|---|---|---|
| `"10.005"` | `"10.005"` | **false** | `null` / `null` |
| `"10.005"` | `"10.00"` | **false** | `null` / `1000` |
| `"10.005"` | `"10.01"` | **false** | `null` / `1001` |
| `"0.00999999"` | `"0.00999999"` | **false** | `null` / `null` |
| `"0.00999999"` | `"0.00"` | **false** | `null` / `0` |
| `"0.00999999"` | `"0.01"` | **false** | `null` / `1` |
| `"10.00"` | `"10.00"` | true | `1000` / `1000` |
| `"10.00"` | `"9.99"` | false | `1000` / `999` |
| `"10.00"` | `"10.01"` | false | `1000` / `1001` |
| `"10.00"` | `"10.000"` | **false** | `1000` / `null` |
| `"10.00"` | `"10.005"` | **false** | `1000` / `null` |
| `"10.00000000"` | `"10.00000000"` | **false** | `null` / `null` |
| `"10.00000000"` | `"10.00"` | **false** | `null` / `1000` |
| `"10.00000000"` | `"10.00000001"` | **false** | `null` / `null` |
| `"10.00000000"` | `"9.99999999"` | **false** | `null` / `null` |
| `"999999999999.99999999"` | `"999999999999.99999999"` | **false** | `null` / `null` |

### Conclusión de la medición (corrige la premisa)

- **No hay truncamiento a centavos.** El regex `/^(\d+)(?:\.(\d{0,2}))?$/` **rechaza** cualquier string con más de 2 decimales y devuelve `null`; `ca === null || cb === null` ⇒ `false`. El `.slice(0, 2)` es inalcanzable para >2 decimales porque el regex ya los excluye.
- **No acepta de menos.** Nunca devuelve `true` cuando los valores difieren: para `true` ambos lados deben parsear a centavos exactos e iguales.
- **Rechaza de más (falso negativo masivo).** Con la forma real (`"X.00000000"`) **ambos** lados son `null` ⇒ `false` **siempre**, incluso con montos idénticos. La rama de `confirmPayment` del webhook/poll de Binance es **inalcanzable** con el shape real.
- **`10.005` y `0.00999999`** dan `false` en todas las combinaciones (no hay redondeo medio-arriba ni truncamiento que los acerque a `10.00`/`0.01`).
- El "satoshi" de `numeric(20,8)` es `1e-8`: `10.00000001` y `9.99999999` también dan `false` (hoy por rechazo de parseo, no por comparación).

## Flujos conectados y riesgo que la spec debe cerrar

1. **Webhook** (`binance-webhook.ts`): si el match da `false`, devuelve `{ handled: false, paymentId }` y la ruta responde **200**. El pago queda `pending` en silencio; no se marca revisión ni se alerta.
2. **Poll** (`binance-poll.ts`): si el match da `false`, `skipped += 1` y sigue. Mismo silencio.
3. **Estado `mismatch`**: existe en el CHECK y la UI lo rotula "monto no coincide", pero **nadie lo escribe**. Es el estado natural para "en revisión" sin migración.
4. **Retry / doble cobro**: `startOrderPayment` crea un pago nuevo si no hay uno abierto (`created`/`pending`). Un pago en `mismatch` **no es abierto** ⇒ un reintento podría crear un segundo pago mientras el proveedor ya cobró. La spec debe impedir el retry mientras haya revisión pendiente (guarda en Checkout + `orders.needs_attention`).
5. **Formato del proveedor**: `queryOrder` arma `fiatAmount = String(data.orderAmount)` (`binance-client.ts:117-121`). Si Binance devuelve number, `String()` normaliza; la precisión/forma real de `orderAmount` es **NO VERIFICADO**.
6. **`totalFee`**: se parsea pero **nunca** se compara contra el total USD (correcto; P5). La spec lo preserva.

## Riesgos y segundo eje

| Riesgo | Detalle |
|---|---|
| Falso positivo (entregar con monto distinto) | Es el riesgo que la regla debe hacer imposible. Hoy no ocurre por accidente (rechaza todo), pero un "fix" ingenuo a `toCents` con `Number`/redondeo podría crearlo. |
| Falso negativo (no confirmar un pago válido) | Hoy es el estado permanente con el shape real. |
| Concurrencia / replay | Webhook + poll pueden correr en paralelo para el mismo pago; el evento puede re-entregarse. Debe haber como máximo un `confirmed` y ningún `order.paid` duplicado (ya hay `confirm-race.test.ts`; la spec agrega el caso de mismatch). |
| Doble cobro por retry | Ver flujo 4. |
| Trazabilidad | `amount_received` hoy se llena con `row.amount_expected`, no con el monto reportado por el proveedor. Deuda declarada. |

## Ambigüedades / NO VERIFICADO (no se inventa)

- Precisión y formato reales de `orderAmount` en Query Order (2, 8 decimales, number vs string, artefactos float). **NO VERIFICADO** — se verifica con sandbox/credenciales antes de fijar cualquier tolerancia ≠ 0.
- Moneda/forma de settlement de Binance Pay. **NO VERIFICADO** (P5). Esta spec no la fija.
- Decimales por red on-chain (USDT TRC20/ERC20/BEP20). **NO VERIFICADO**; no hay implementación on-chain en el repo.
- Volumen real de pagos y tasa de webhooks. **NO VERIFICADO**.
- Si Binance reintenta el webhook ante 2xx/4xx/5xx y con qué política. **NO VERIFICADO**.

## Deuda / fuera de alcance

- `payments.raw_confirmation` guarda la respuesta de Query Order (`query`) en claro; dueño Pagos/secretos-en-reposo. **Fuera**.
- `amount_received` = `amount_expected` (no el monto crudo del proveedor). **Deuda** (no afecta la igualdad exacta, pero sí la auditoría).
- Settlement / conciliación del pago en revisión (acción admin para confirmar o reembolsar un `mismatch`). **Fuera**; la spec solo deja el estado y la guarda.
- `mutation:pagos` hoy no muta `binance-client.ts`. **Deuda** a cerrar en apply si la regla se extrae a un módulo puro.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: `specs/pagos/{spec,design,STATUS,binance-settlement-P5}`, `specs/_done/secretos-en-reposo/spec.md` (§Deuda #7), `db/migrations/0001_baseline.sql` (payments/orders), `src/features/payments/lib/*`, `tests/pagos/*`, `stryker.pagos.config.json`.
