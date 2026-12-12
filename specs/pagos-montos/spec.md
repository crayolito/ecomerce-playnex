# Spec — Pagos: montos, redondeo y tolerancia (matching USD de Binance Pay)

> Feature: `pagos-montos` · Fecha: 2026-12-12
> Base: `origin/main` (`57e3abd`). Evidencia y medición: `specs/pagos-montos/explore.md`.
> **Estado: PENDIENTE DE APROBACIÓN DEL DEV. Esta spec NO está sellada. NO pasa a apply.**
> Esta sesión solo escribe `specs/pagos-montos/`. **No toca `src/**`, `db/**`, `tests/**` ni el gate.**
> Fuentes leídas: `specs/pagos/{spec,design,STATUS,binance-settlement-P5}.md`; `specs/_done/secretos-en-reposo/spec.md` §Deuda #7; `src/features/payments/**`; `tests/pagos/**`; `db/migrations/0001_baseline.sql`.

## Paths en scope

- `src/features/payments/**`
- `src/features/checkout/**`
- `src/app/api/webhooks/**`
- `tests/pagos/**`
- `scripts/run-pagos-tests.mjs`
- `specs/pagos-montos/**`

## Problema

`binanceQueryMatchesUsdExpectation` (`src/features/payments/lib/binance-client.ts:135`) decide si un pago Binance está pagado comparando el monto fiat USD del proveedor contra `payments.amount_expected`. Hoy **no cierra con la forma real del dato**:

- `payments.amount_expected` es `numeric(20,8)` y se lee como `amount_expected::text` ⇒ **siempre** llega con 8 decimales (`"10.00000000"`), verificado contra PostgreSQL 18 local.
- La función convierte a centavos con un regex que acepta **≤2 decimales**: `^(\d+)(?:\.(\d{0,2}))?$`. Con 8 decimales, `toCents` devuelve `null` y la función devuelve `false`.

Medición con el código real (detalle en `explore.md`): con `"10.00000000"` contra `"10.00000000"` el resultado es **`false`**. La rama de `confirmPayment` del webhook **y** del poll de Binance es inalcanzable con el shape real. El pago queda `pending` en silencio hasta expirar; no se marca revisión, no se alerta y no se entrega (fail-closed accidental, pero roto).

**Corrección de la premisa (medida, no supuesta):** la función **no trunca** a 2 decimales: **rechaza** todo valor con más de 2 decimales. Por eso no “acepta de menos” (nunca devuelve `true` con montos distintos), pero **rechaza de más** (falso negativo masivo, incluido el monto exacto). El riesgo que describe la premisa —representar dinero en centavos— es real; el síntoma medido es peor que un truncamiento.

## Alcance

### Dentro

- Regla de comparación de montos USD para `binance_pay`: parseo exacto, equivalencia de representación, redondeo y tolerancia.
- Modo de falla **fail-closed** en webhook y poll: el pago queda **en revisión**, nunca se confirma ni se entrega.
- Guarda contra doble cobro al reintentar un pago en revisión (flujo conectado con Checkout).
- Tests de nivel 3 (borde + propiedad + segundo eje) y mutation de la regla.

### Fuera (Won't)

- Moneda/forma de settlement de Binance Pay (sigue **NO VERIFICADO**, P5). No se fija comparación de settlement.
- Conciliación manual del pago en revisión (confirmar o reembolsar desde admin): solo se deja el estado y la guarda.
- Implementación on-chain (TRC20/ERC20/BEP20) y sus decimales por red.
- `payments.raw_confirmation` en claro (dueño Pagos/secretos-en-reposo).
- Cambiar el contrato HTTP público más allá de lo mínimo indicado en AC-MON-15.

## Decisión: regla de comparación, redondeo y tolerancia

### R1 — Parseo exacto (sin `Number`, sin float)

- Se acepta el string tras `trim()` externo, con forma `^\d+(?:\.\d+)?$`: sin signo, sin exponente, sin comas, sin espacios internos, con al menos un dígito antes y después del punto.
- Se parsea a unidades enteras + escala con `BigInt` (misma convención que `compareDecimals` en `money.ts`). **Prohibido** `Number`/`parseFloat` para montos.
- Entrada inválida (`""`, `"1e1"`, `"10,00"`, `"10.00.00"`, `"-10.00"`, `"10."`, `".5"`, `null`, etc.) ⇒ **no decidible** ⇒ `MISMATCH` (fail-closed), nunca `MATCH`.

### R2 — Dominio `numeric(20,8)`

- Tras normalizar (R3), el valor debe caber en `numeric(20,8)`: ≤12 dígitos enteros y ≤8 decimales significativos. Fuera de dominio ⇒ `MISMATCH`.
- Zeros a la derecha **no** son “decimales significativos”: `"10.000000000"` es `10` y es válido.

### R3 — Equivalencia de representación (normalización)

- Se eliminan los ceros a la derecha de la parte decimal y se comparan los valores numéricos exactos. `10`, `10.0`, `10.00`, `10.00000000` son **el mismo monto**.
- Esta normalización **no** es redondeo: no cambia el valor, solo su representación.

### R4 — Comparación exacta (tolerancia 0)

- `MATCH` si y solo si los dos valores normalizados son **exactamente iguales**. Tolerancia `0` en la unidad mínima.
- **No se redondea** al centavo ni a la unidad mínima para forzar igualdad. `10.004` ≠ `10.00`; `10.005` ≠ `10.01`; `9.996` ≠ `10.00`.
- Fundamento: cualquier redondeo a la unidad mínima abre una ventana donde un pago **menor** al esperado se acepta como igual (falso positivo). En dinero, un falso positivo es peor que un falso negativo: el falso negativo deja el pago en revisión; el falso positivo entrega sin haber cobrado.

### R5 — Redondeo: dónde sí y dónde nunca

- **Matching: nunca** se redondea. Solo se normaliza representación (R3).
- **Display y equivalencia BOB** (`amount_bob`, refunds): sigue la regla existente `money.ts` half-up 14,2. **No** se usa para decidir un match.
- Si el proveedor reporta más decimales significativos que la moneda, **no se recortan**: el exceso es una diferencia real ⇒ `MISMATCH` (revisión).

### Tabla por moneda y red

| Moneda | Riel / red | Precisión de comparación | Tolerancia | Redondeo para match | Estado |
|---|---|---|---|---|---|
| `USD` | `binance_pay` (fiat) | exacta, hasta 8 decimales (`numeric(20,8)`); el origen `orders.total` es `numeric(14,2)` | **0** (unidad mínima `1e-8`) | **ninguno** | **VERIFICADO** (esquema + medición) |
| `BOB` | `qr_bob` (manual admin) | exacta a 2 decimales | **0** | **ninguno** | **VERIFICADO** (esquema); no usa este helper |
| `BOB` | `wallet` | exacta a 2 decimales | n/a | n/a | no usa este helper |
| `USDT` | on-chain `TRC20` / `ERC20` / `BEP20` | decimales por red: **NO VERIFICADO** | 0 en la unidad mínima de la red (propuesta, no implementada) | **ninguno** | **NO VERIFICADO** / fuera de alcance |

> La tolerancia `0` es la regla por defecto. Una tolerancia ≠ 0 exige evidencia del proveedor (formato real de `orderAmount`) y aprobación explícita del dev; **no se inventa**.

## Modo de falla — fail-closed (nunca entrega)

El resultado de la regla debe distinguir **tres** casos; un `boolean` no alcanza para el modo de falla:

| Resultado | Condición | Efecto |
|---|---|---|
| `NOT_YET` | `query.status !== "PAID"` | No se confirma, no se cambia estado, no se encola `order.paid`. El poll reintenta. |
| `MISMATCH` | `status = PAID` y (moneda del query ≠ USD **o** `payments.currency` ≠ USD **o** monto `null`/no parseable **o** parseable ≠ esperado) | `payments.status='mismatch'` + `failure_reason`; `orders.needs_attention=true`; `orders.status` sigue `pending_payment`; **sin** `amount_received`, **sin** `order.paid`, **sin** entrega; retry bloqueado. |
| `MATCH` | `status = PAID` **y** moneda `USD` **y** monto exacto | Flujo actual: `confirmPayment` (misma TX) → `payments.confirmed` + `orders.paid` + job `order.paid` dedup. |

Reglas del modo de falla:

1. **`confirmPayment` solo se llama con `MATCH`.** Ningún camino `NOT_YET`/`MISMATCH` confirma, escribe `amount_received` ni emite `order.paid`.
2. **Atomicidad:** la transición `payments.status='mismatch'` + `failure_reason` + `orders.needs_attention=true` ocurre en la **misma TX** del procesamiento del webhook/poll (todo o nada). Un fallo a mitad revierte y deja el pago `pending` para reintento.
3. **Idempotencia:** webhook y poll comparten el mismo clasificador. Un `MISMATCH` repetido deja el pago en `mismatch` (no alterna estados); un replay no duplica efectos.
4. **Sin 5xx por mismatch definitivo:** la decisión es final; la respuesta al proveedor debe ser 2xx (idempotente) para no provocar reintentos inútiles. Un fallo de infraestructura real sigue siendo 500.
5. **`failure_reason`** (interno, no expuesto al cliente; el allowlist de `order-read` ya lo excluye) usa solo:
   - `PAYMENT_AMOUNT_MISMATCH`
   - `PAYMENT_AMOUNT_UNPARSEABLE`
   - `PAYMENT_CURRENCY_MISMATCH`
6. **Log de seguridad siempre** (no opt-in): un evento estructurado por cada `MISMATCH` con `paymentId`, `orderId`, `methodCode`, `currency`, `expected` normalizado, `receivedRaw`, `source` (`webhook`|`poll`), `providerRef`, `correlationId`. Cero secretos y cero PII.
7. **Nunca se usa `totalFee`** (posible settlement USDT) contra el total USD; se preserva la decisión P5.

## Criterios de aceptación

### AC-MON-01 — Forma real `numeric(20,8)` y equivalencia de representación

Dado un pago `PAID` en `USD`, todos estos pares son `MATCH`:

| `expectedUsdAmount` | `fiatAmount` |
|---|---|
| `"10.00000000"` | `"10.00000000"` |
| `"10.00000000"` | `"10.00"` |
| `"10.00000000"` | `"10.0"` |
| `"10.00000000"` | `"10"` |
| `"10.00000000"` | `"010.00000000"` |
| `"10.00000000"` | `"10.000000000"` |

### AC-MON-02 — Monto exacto (regresión del contrato actual)

- `"10.00"` vs `"10.00"` ⇒ `MATCH`.
- `totalFee = "999.00"` con `fiatAmount = "10.00"` ⇒ `MATCH` (`totalFee` no se compara).
- `"9.99"` vs `"10.00"` ⇒ `MISMATCH`.
- Los pares y resultados existentes de `tests/pagos/binance.contract.test.ts` se conservan; **no se elimina ni se relaja ningún caso**. Si el retorno pasa a tri-estado, se adapta el literal esperado (`true` → `MATCH`, `false` → `MISMATCH`/`NOT_YET`) sin cambiar la intención del assert.

### AC-MON-03 — Un satoshi menos

- `"10.00000000"` vs `"9.99999999"` ⇒ `MISMATCH`.
- `"0.01000000"` vs `"0.00999999"` ⇒ `MISMATCH`.

### AC-MON-04 — Un satoshi más

- `"10.00000000"` vs `"10.00000001"` ⇒ `MISMATCH`.

### AC-MON-05 — `10.005` (medio centavo)

> `10.005` y `0.00999999` son **sondas de borde del helper** sobre el dominio `numeric(20,8)`. Un `orders.total` real es `numeric(14,2)` (máximo 2 decimales significativos); no se afirma que existan pedidos de 3+ decimales. El helper debe ser correcto igual para todo el dominio de `amount_expected`.

- `"10.00500000"` vs `"10.00500000"` ⇒ `MATCH` (exacto).
- `"10.00000000"` vs `"10.00500000"` ⇒ `MISMATCH`.
- `"10.00500000"` vs `"10.00000000"` ⇒ `MISMATCH`.
- `"10.00"` vs `"10.005"` ⇒ `MISMATCH` (no hay half-up a `10.01`).

### AC-MON-06 — `0.00999999`

- `"0.00999999"` vs `"0.00999999"` ⇒ `MATCH`.
- `"0.00999999"` vs `"0.01"` ⇒ `MISMATCH`.
- `"0.00999999"` vs `"0.00"` ⇒ `MISMATCH`.
- `"0.01000000"` vs `"0.00999999"` ⇒ `MISMATCH`.

### AC-MON-07 — Equivalencia USD (no BOB, no `totalFee`, no settlement)

- `fiatCurrency = "USDT"` ⇒ `MISMATCH` (aunque el número coincida).
- `fiatCurrency = "USD"` y `fiatAmount = "69.60"` contra `expected = "10.00"` (equivalente BOB) ⇒ `MISMATCH`.
- `fiatAmount = "10.00"` con `totalFee = "999.00"` ⇒ `MATCH`.
- La comparación **nunca** usa `payments.amount_bob`, `rate_to_bob`, `totalFee` ni la moneda de settlement.
- El caller valida además `payments.currency='USD'` (matriz USD→`binance_pay`); si no, `MISMATCH` sin confirmar.

### AC-MON-08 — Sin redondeo ni truncamiento

- `"10.00"` vs `"10.004"`, `"10.005"`, `"10.009"` ⇒ `MISMATCH`.
- `"10.00"` vs `"9.996"`, `"9.995"` ⇒ `MISMATCH`.
- `"0.01"` vs `"0.005"` ⇒ `MISMATCH` (no half-up).

### AC-MON-09 — Parseo falla cerrado

- `"1e1"`, `""`, `" "`, `"10,00"`, `"10.00.00"`, `"NaN"`, `"Infinity"`, `"-10.00"`, `"+10.00"`, `"10."`, `".5"`, `null` ⇒ `MISMATCH`.
- `"  10.00 "` vs `"10.00"` ⇒ `MATCH` (solo se recorta whitespace externo).

### AC-MON-10 — Dominio `numeric(20,8)` y precisión

- `"999999999999.99999999"` vs sí mismo ⇒ `MATCH`.
- `"999999999999.99999999"` vs `"999999999999.99999998"` ⇒ `MISMATCH`.
- `"1000000000000.00000000"` (13 enteros) ⇒ `MISMATCH` (fuera de dominio).
- `"0.000000001"` (9 decimales significativos) ⇒ `MISMATCH` (fuera de dominio).
- La implementación no usa `Number`/float para montos.

### AC-MON-11 — Propiedad: no falso positivo (invariante de dinero)

Generador determinista (semilla fija + lista de bordes), **sin dependencia nueva** (no hay `fast-check` en el repo), N ≥ 1000 pares válidos `(a, b)` en dominio:

- Si el resultado es `MATCH`, entonces `normalize(a)` y `normalize(b)` son numéricamente iguales.
- Si `a ≠ b` numéricamente, el resultado **nunca** es `MATCH`.

### AC-MON-12 — Propiedad: reflexividad e invariancia de representación

Para todo `a` válido:

- `match(a, a) = MATCH`.
- `match(a, a + "0"*z) = MATCH` para cualquier cantidad de ceros a la derecha.
- Simetría: `match(a, b) = match(b, a)`.

### AC-MON-13 — Propiedad: unidad mínima

Para todo `a` válido donde `a ± 1e-8` siga en dominio:

- `match(a, a - 1e-8) = MISMATCH`.
- `match(a, a + 1e-8) = MISMATCH`.

### AC-MON-14 — Fail-closed en webhook y poll

- `NOT_YET`: webhook y poll no confirman, no cambian `payments`/`orders`, no encolan `order.paid`.
- `MISMATCH`: `payments.status='mismatch'`, `failure_reason` de la lista, `orders.needs_attention=true`, `orders.status='pending_payment'`, `amount_received` queda `NULL`, sin job `order.paid`, sin entrega.
- En ningún caso `NOT_YET`/`MISMATCH` llama a `confirmPayment`.
- Replay del mismo evento y ejecución concurrente webhook+poll: el resultado converge (no alterna), sin doble `confirmed` ni doble `order.paid`.

### AC-MON-15 — No doble cobro por retry

- `startOrderPayment` **no crea** un pago nuevo si el pedido tiene `needs_attention=true` o un pago `mismatch` pendiente de revisión; responde con el código existente `ORDER_NOT_PAYABLE` (sin alta de código público nuevo).
- La UI `/pedido/[token]` no ofrece “reintentar” cuando `payment.status === 'mismatch'` (owner: Checkout).
- Tras la conciliación manual del admin (fuera de alcance), al bajar `needs_attention` el retry vuelve a estar disponible.

### AC-MON-16 — Concurrencia y replay (segundo eje, BD real)

- Test de concurrencia sobre PostgreSQL local (no mock): webhook + poll simultáneos para el mismo pago ⇒ como máximo **un** `confirmed` y **cero** `order.paid` duplicados.
- Si ambos clasifican `MISMATCH`, ambos convergen a `mismatch` (idempotente).
- Re-entrega del mismo evento lógico (mismo `event_id` o distinto id de entrega) ⇒ mismo resultado, sin efectos dobles.

### AC-MON-17 — Log de seguridad

- Cada `MISMATCH` emite **siempre** un log estructurado con `paymentId`, `orderId`, `expected`, `receivedRaw`, `currency`, `source`, `providerRef`, `correlationId`.
- El log no contiene secretos ni datos personales; `receivedRaw` es el monto del proveedor, no el cuerpo completo.

### AC-MON-18 — Tests y mutation

- `tests/pagos/binance.contract.test.ts`: se agregan AC-MON-01..10 sin borrar los asserts actuales.
- `tests/pagos/binance-poll.test.ts` (o integración equivalente): transición a `mismatch` y no-confirmación.
- Test de concurrencia/replay de AC-MON-16 con el harness PG local existente.
- Mutation: la regla pura de comparación se agrega a `stryker.pagos.config.json` (`mutate`). Si el apply decide no tocarlo, queda **deuda explícita** (no bloquea el spec, sí el cierre del camino crítico según la constitución).

## Testing (escala de la constitución)

- **Nivel 3** (dinero): happy path + errores + bordes + recovery de fallo parcial (mismatch no confirma) + segundo eje.
- **Segundo eje**:
  - *Concurrencia*: AC-MON-16, BD real.
  - *Replay/idempotencia*: AC-MON-14/16.
  - *Invariante de dinero*: AC-MON-11/12/13 (property determinista).
- **Mutation**: AC-MON-18; Stryker sobre el módulo puro de comparación.
- **Contrato**: el contract test es el artefacto compartido; no dos mocks independientes.

## Deuda declarada

1. `amount_received` se llena con `row.amount_expected`, no con el monto reportado por el proveedor. Con match exacto son numéricamente iguales, pero la auditoría pierde la representación cruda. Recomendación: guardar el `fiatAmount` normalizado; si no entra en este apply, deuda.
2. `payments.raw_confirmation` sigue guardando la respuesta de Query Order en claro (deuda de Pagos/secretos-en-reposo).
3. No hay acción admin para resolver un `mismatch` (confirmar/reembolsar). La spec deja el estado y la guarda; la conciliación es deuda de Pagos/Admin.
4. Settlement de Binance Pay sigue **NO VERIFICADO** (P5). Esta spec no lo toca.
5. Implementación on-chain y decimales por red: fuera de alcance.
6. `mutation:pagos` hoy no incluye `binance-client.ts`; si la regla no se extrae a un módulo puro, mutation queda como deuda.

## NO VERIFICADO (no se inventa)

- Formato/precisión real de `orderAmount` en Query Order (number vs string, 2 vs 8 decimales, artefactos float). **Se verifica con sandbox/credenciales antes de aceptar cualquier tolerancia ≠ 0.**
- Moneda/forma de settlement de Binance Pay (P5). **NO VERIFICADO.**
- Decimales por red on-chain (USDT TRC20/ERC20/BEP20). **NO VERIFICADO.**
- Política de reintento del webhook de Binance ante 2xx/4xx/5xx. **NO VERIFICADO.**
- Volumen real de pagos y tasa de webhooks. **NO VERIFICADO.**

## Preguntas abiertas (para el dev)

1. ¿Confirmás **tolerancia 0** para USD fiat hasta verificar el formato real de `orderAmount`? (Recomendación: sí; fail-closed.)
2. ¿Usamos el estado existente `mismatch` + `orders.needs_attention` como “en revisión”, sin migración? (Recomendación: sí.)
3. ¿Aceptás bloquear el retry con `ORDER_NOT_PAYABLE` (sin código público nuevo) y ocultar el botón en la UI cuando el pago está en `mismatch`? (Recomendación: sí.)
4. ¿La conciliación del `mismatch` queda como deuda explícita de Pagos/Admin en este ciclo? (Recomendación: sí.)
5. ¿Se extrae la regla a un módulo puro y se agrega a Stryker en apply? (Recomendación: sí.)

## Aprobación

- [ ] El DEV revisó la regla R1–R5 y la tabla por moneda/red.
- [ ] El DEV confirma tolerancia `0` para USD/BOB y el modo de falla `mismatch` + `needs_attention`.
- [ ] El DEV confirma la guarda de retry (AC-MON-15) y el owner Checkout.
- [ ] El DEV confirma que settlement sigue **NO VERIFICADO** y fuera de alcance.
- [ ] El DEV decide si la conciliación del `mismatch` es deuda aceptada.
- [ ] El sellado lo hace el DEV con `sdd-gate approve`; **esta sesión no sella**.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: `specs/pagos-montos/explore.md`, `specs/pagos/{spec,design,STATUS,binance-settlement-P5}`, `specs/_done/secretos-en-reposo/spec.md` (§Deuda #7), `src/features/payments/lib/*`, `tests/pagos/*`, `db/migrations/0001_baseline.sql`, `constitution-fases` (nivel 3 + segundo eje), `error-contract` (códigos tipados), `database/schema` (payments/orders).
