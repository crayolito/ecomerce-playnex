# Explore — Antifraude (unificado)

> Feature: `antifraude` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03  
> **Única escritura de esta fase:** `specs/antifraude/`. Sin código de app / `package.json` / `schema.sql` / `.cursor/` / Dokploy / otros specs.  
> Referencias `docs/referencia/antifraude-{virtumall,vemper}.md` = **otros productos**: se adaptan, no se copian.  
> Camino crítico (dinero + fulfillment gate) → nivel **3**. Opt-out prototipo **prohibido**.

---

## Memoria previa consultada

- Engram MCP **no** disponible en esta sesión (sin tools `mem_*`). No bloquea.
- Fuente de verdad = artefactos en disco + schema + docs de referencia.
- Leídos: `docs/referencia/antifraude-virtumall.md`, `antifraude-vemper.md`; `.cursor/skills/database/schema/{schema.sql,notes.md}`; `specs/pagos/*` (enmienda multi-moneda 2026-12-03); `specs/checkout/*`; `specs/catalogo/*`; `specs/acceso/*`; `specs/base/*`.
- CodeGraph: `getSession`, rate-limit Acceso, UI mock `AccountOrders` (sin antifraude). Sin símbolos `fraud*` / `assessFraud*` en el repo PlayNex.

---

## Resumen de 10 líneas

1. Virtumall y Vemper comparten núcleo de puntaje (30/20/20/10/15/5) y bandas 31 / 51 + retención por monto; PlayNex unifica ese núcleo y **no** copia DevTools, PayPal, KYC docs ni referidos.
2. Virtumall evalúa en checkout y a veces entrega/liquida antes de revisar; mezcla antifraude y fallos de entrega en `UNDER_REVIEW` (gap). Vemper evalúa post-pago y no entrega mientras hay hold.
3. PlayNex: Pagos marca `paid` e inserta job `queue=post_payment` / `type=order.paid` (payload con `currency` + `amount`); **no** inicia entrega.
4. Antifraude es el consumidor de ese evento: gate → `normal` | `demora` | `retención` **antes** de cualquier entrega/liquidación.
5. Pedido comercial: `BOB` \| `USD` (contrato Pagos stakeholders; Checkout en disco aún solo BOB → RECONCILIAR). Umbrales en **BOB** de referencia + conversión.
6. Compradores: `guest` | `customer` | `reseller`. Invitados: señales por correo; registrados: cuenta + historial (incluye guest previo mismo email).
7. Cola admin **separada** de fallos de entrega. Rechazo → reembolso vía flujo Pagos. Cliente ve solo «Procesando».
8. Config en BD, todos los umbrales editables. Migración aditiva provisional **`0006`** (después de Pagos `0005`).
9. Nivel B (listas IP/dominios, multi-cuenta, fingerprint) = documento condicional aparte; inactivo hasta OK stakeholders.
10. Testing nivel 3 + mutation en puntaje y gate; sin stubs/TODO de producción.

---

## Propiedades del cambio

| Eje | Valor |
|---|---|
| Tamaño | Grande |
| Riesgo | **ALTO** — gate post-pago, dinero (reject→refund), retención, jobs |
| Dominio | Alta — puntaje + señales por rol de comprador + multi-moneda |
| Testing | Nivel **3** + 2º eje + mutation |
| Opt-out prototipo | Prohibido |

---

## Referencias externas (adaptar)

### Núcleo compartido (Virtumall ≈ Vemper)

| Señal | Puntos default |
|---|---|
| Alto valor (≥ highValue) | +30 |
| Monto revisión manual (≥ manualReview) | +20 |
| Cuenta / correo nuevo (&lt; 24 h) | +20 |
| Primera compra | +10 |
| Ráfaga (≥ 3 en 1 h) | +15 |
| Pago cripto | +5 |

Bandas: score ≥ 31 → demora (si minutos &gt; 0); ≥ 51 **o** monto ≥ manualReview → retención.

### Gaps a NO repetir

| Fuente | Gap | PlayNex |
|---|---|---|
| Virtumall | Entrega/payout antes de approve | Gate **antes** de entrega |
| Virtumall | Cola mezcla antifraude + fallos fulfillment | Cola antifraude **separada** |
| Virtumall | Umbral `requireManualReviewAbove` sin UI | **Todos** los knobs en admin |
| Virtumall | DevTools spoofable | **FUERA** |
| Vemper | PayPal mismatch / KYC docs / referidos | **FUERA** |
| Vemper | Dos motores legacy+panel | Un motor puro + un gate |

### Capas Vemper (Nivel B — condicional)

Listas negras IP / dominios desechables, límites multi-cuenta, fingerprint. No entran al Must del nivel A. Ver `nivel-b.md`.

---

## Estado del repo PlayNex

| Pieza | Estado |
|---|---|
| Código antifraude | **Ausente** |
| `specs/antifraude/` | Se crea en este ciclo |
| `specs/pagos/` | Evento `order.paid` en `post_payment` definido; tick **no** consume esa cola; migración provisional **`0005`** |
| `specs/checkout/` | Create/expire/stock; diferido «score antes de delivered»; disco aún moneda BOB-only |
| `specs/catalogo/` | Disco aún `unit_price`/Bs; stakeholders multi-precio → RECONCILIAR fuera de esta escritura |
| Acceso | `getSession`, pool, TX, RFC 9457, rate-limit memoria, rol `admin` |
| Schema | `orders` (buyer_type, guest_email, created_ip, status, currency CHECK BOB hoy), `payments`, `refunds`, `jobs`, `audit_log` append-only, `exchange_rates`, `store_settings` **sin** knobs fraude |
| Migraciones aplicadas | `0001`, `0002`. Provisionales: Checkout `0003`, Catálogo-precios (número TBD), Pagos `0005`, Antifraude **`0006`** |
| UI pedidos | Mock `AccountOrders` — sin score |

---

## CodeGraph / blast radius

| Símbolo / contrato | Impacto |
|---|---|
| Job `order.paid` (`post_payment`) | **EN SCOPE** — consumidor = antifraude |
| Job `order.release` (nuevo) | **EN SCOPE** emitir; **consumir = Entrega** (diferido) |
| `TX-Refund` / `refunds` Pagos | **EN SCOPE** invocar en reject; no redefinir |
| `releaseStockForOrder` Checkout | **EN SCOPE** puerto en reject |
| `getSession` / rate-limit / `audit_log` | Reuso Acceso |
| Tick Pagos | Extender para colas `post_payment` + `fraud` **o** tick dedicado documentado; sin solapamiento |
| `orders.status` CHECK | **No** agregar estados antifraude al CHECK |
| `needs_attention` | Ya Pagos (late/mismatch) — **no** reusar como cola fraude |
| `fulfillment_status=failed` | Entrega — **fuera** de cola antifraude |
| DevTools / PayPal / KYC / referidos | **FUERA** |

---

## Flujos conectados

| Flujo | ¿Lo toca? | Tests hoy | Nivel req. |
|---|---|---|---|
| Pagos `pending_payment→paid` + insert job | Consume evento; no cambia interfaz Pagos | Suite Pagos pendiente | 3 (gate) |
| Checkout expire / reserve stock | Reject libera stock; expire no toca `paid` | Suite Checkout pendiente | 3 (reject) |
| Entrega / Vemper | Solo tras `order.release` | N/A | Diferido Entrega |
| UI pedido comprador | Label genérico; hide score | Mock | 2 (DTO) |
| Admin review + settings | Nuevo | N/A | 2–3 |
| Acceso authz admin | Reuso | Parcial Acceso | 2 |
| Catálogo precios / FX | Solo lee `exchange_rates` vigente para convertir umbrales | N/A | Contrato |

---

## Señales adaptadas a PlayNex

| Señal | Guest | Customer / Reseller |
|---|---|---|
| Alto valor / revisión monto | `orders.total` convertido a BOB ref | Igual |
| Cuenta/correo nuevo | Ahora − `MIN(created_at)` pedidos con ese `guest_email` | `users.created_at` |
| Primera compra | 0 pedidos previos mismo email en `paid\|fulfilling\|completed` | Misma + pedidos guest previos con email del user |
| Ráfaga | Pedidos del email en ventana (default 60m), status ≠ `expired`, incluye actual | Por `user_id` (+ guest mismo email) |
| Cripto | `payments.method_code = binance_pay` | Igual |

Monto de scoring: total del pedido en su moneda → **convertir a BOB** con tasa inyectada (hoy BOB→tasa 1; USD→último `exchange_rates` USD/BOB). No usar nominal USDT crudo de pasarela.

Revendedor: **sin** exención; monto ya lleva descuento servidor.

---

## Jobs (señal jobs-scheduling)

| Trabajo | Tipo | Nivel |
|---|---|---|
| Consumir `order.paid` | Worker cola `post_payment` | 2 (SKIP LOCKED / tick) |
| Demora `fraud.delay` | `run_at` futuro → luego `order.release` | 2 |
| Emitir `order.release` | Outbox / job dedup | 0–1 |
| Retención / purge filas fraude | N/A — append-only, sin DELETE | — |

Prohibido scheduler in-process en `instrumentation.ts`. Reusar patrón tick + `CRON_SECRET`.

---

## Datos personales (data-safety + notes)

| Dato | Dónde vive | Retención esta fase |
|---|---|---|
| Correo | `users.email` / `orders.guest_email` | Historial de negocio — **no** se borra (notes) |
| IP | `orders.created_ip` | Historial pedido — **no** anonimizar aquí sin política DEV |
| Eventos fraude | `fraud_decisions` (nueva) | Códigos/score/montos/umbrales/`order_id` — **sin** copiar email/IP |
| Jobs payload | `jobs.payload` | Solo ids |
| `audit_log` | Existente | Sin PII comprador en before/after; IP admin OK |

Purge: decisiones append-only (trigger `forbid_mutation`); sin GRANT DELETE. Jobs `done` siguen política Pagos + dump previo si el agente borra.

---

## Riesgos y preguntas

| Riesgo | Mitigación en design |
|---|---|
| Entregar antes de gate (patrón Virtumall) | Solo Entrega consume `order.release` |
| Cola heterogénea | Tabla/cola propia; no `needs_attention` ni `failed` |
| Umbrales sin UI | Admin settings completo |
| Multi-moneda / Checkout disco BOB | Umbrales BOB + conversión; RECONCILIAR Checkout |
| Config rota → ventas trabadas vs abiertas | `enabled=false` → skip normal; config ausente/inválida → falla cerrada a retención |
| Race approve vs delay job | UPDATE condicional + dedup `order.release` |
| Número migración chocado | Provisional `0006`; renumerar al apply si hace falta |

**Pregunta abierta stakeholders:** ¿entra Nivel B? (STATUS)

---

## Diferidos previstos (≤3, formalizados en spec)

1. Consumir `order.release` — fase **Entrega**.  
2. Nivel B — fase **antifraude**, solo si stakeholders confirman.  
3. Renumerar `0006` si otra migración ocupa el número — al apply.

---

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: [constitution-codigo, herramientas-detalle, codegraph getSession/rate-limit, schema.sql orders/payments/jobs/audit_log/exchange_rates, notes.md data-safety, specs/pagos/* (evento post_payment), specs/checkout/*, specs/catalogo/* (disco), specs/acceso/*, docs/referencia antifraude virtumall+vemper, jobs-scheduling señal]
