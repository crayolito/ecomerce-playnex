# Explore — Antifraude (enmienda nivel B)

> Feature: `antifraude` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03  
> **Enmienda:** Nivel B entra (IP / dominios / multi-cuenta / fingerprint). KYC docs y DevTools **fuera**.  
> **Única escritura de esta fase:** `specs/antifraude/`. Sin código de app / `package.json` / `schema.sql` / `.cursor/` / Dokploy / otros specs.  
> Referencias `docs/referencia/antifraude-{virtumall,vemper}.md` = **otros productos**: se adaptan, no se copian.  
> Camino crítico (dinero + fulfillment gate + bordes auth) → nivel **3**. Opt-out prototipo **prohibido**.  
> Sesión fresca, sin memoria Engram (pedido explícito).

---

## Memoria previa consultada

- Engram: **no** consultado (sesión sin memoria por instrucción).
- Fuente de verdad = artefactos en disco + schema + docs de referencia + enmienda aprobada.
- Leídos: `docs/referencia/antifraude-{virtumall,vemper}.md`; `.cursor/skills/database/schema/{schema.sql,notes.md}`; `specs/pagos/*`; `specs/catalogo/*` (enmienda 4 precios); `specs/acceso/*`; artefactos previos `specs/antifraude/*`; `jobs-scheduling.md`; `data-safety.md`.
- `specs/checkout/`: **no existe** en disco (solo `checkout-pago` / `checkout-ui` legacy). Contrato freeze FX = dueño Checkout en sesión aparte.
- CodeGraph: sin símbolos `fraud*` en PlayNex. Acceso: `getSession`, rate-limit. UI mock sin antifraude.

---

## Resumen de 10 líneas

1. Núcleo de puntaje compartido Virtumall/Vemper (30/20/20/10/15/5) + bandas 31/51; PlayNex **no** copia DevTools, PayPal, KYC docs ni referidos.
2. Pagos marca `paid` e inserta `queue=post_payment` / `type=order.paid` (payload con `currency` + `amount`); **no** inicia entrega.
3. Antifraude consume ese evento → gate `normal` \| `demora` \| `retención` **antes** de cualquier entrega; emite `order.release`.
4. Umbrales en **BOB**; pedido USD convierte con la tasa **congelada en el pedido** al comprar (`fxRateUsed` contrato Catálogo→Checkout); si falta → fail-closed retención.
5. Fail-closed: error/timeout del puntaje → retención + alerta admin (cola/audit/log); **nunca** libera solo.
6. **Nivel B ENTRA:** listas IP/dominios, multi-cuenta, fingerprint — registro / login / checkout invitado (+ IP también checkout cuenta); se combina con A (hit duro fuerza retención en gate).
7. Compradores `guest` \| `customer` \| `reseller`. Cola admin **separada**. Cliente solo «Procesando»; sin score/razones.
8. Tick **dedicado** `fraud-tick` (no extender tick Pagos). Migración **`0006_antifraude.sql`** (A+B). Orden: Acceso `0002` → Catálogo `0003` → Checkout `0004` → Pagos `0005` → Antifraude `0006`.
9. Privacidad: mínimo PII; purga operativa de observaciones IP / fingerprints soft-deleted / contexto checkout; `fraud_decisions` append-only sin email/IP/hash.
10. Testing nivel 3 + mutation en puntaje, gate y controles B; sin TODO/stubs/mocks de producción.

---

## Propiedades del cambio

| Eje | Valor |
|---|---|
| Tamaño | Grande |
| Riesgo | **ALTO** — gate post-pago, dinero (reject→refund), retención, jobs, bordes auth |
| Dominio | Alta — puntaje + señales por rol + multi-moneda + capas B |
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

### Capas Vemper (Nivel B — **ACTIVO** en esta enmienda)

| Capa | Adaptación PlayNex |
|---|---|
| Lista negra IP | Registro, login, checkout (guest+cuenta); gate fuerza retención si `created_ip` listada |
| Dominios desechables | Registro + checkout guest; gate fuerza retención |
| Multi-cuenta | Caps editables (defaults Vemper documentados: 3/IP·24h, 1/fingerprint); evaluación en registro |
| Fingerprint | Header tipado; hash SHA-256 servidor; registro/login/checkout guest |

### Gaps a NO repetir

| Fuente | Gap | PlayNex |
|---|---|---|
| Virtumall | Entrega/payout antes de approve | Gate **antes** de entrega |
| Virtumall | Cola mezcla antifraude + fallos fulfillment | Cola antifraude **separada** |
| Virtumall | Umbral sin UI | **Todos** los knobs en admin |
| Virtumall | DevTools spoofable | **FUERA** |
| Vemper | PayPal mismatch / KYC docs / referidos | **FUERA** |
| Vemper | Dos motores legacy+panel | Un motor puro + un gate + controles B |

---

## Estado del repo PlayNex

| Pieza | Estado |
|---|---|
| Código antifraude | **Ausente** |
| `specs/antifraude/` | Enmienda esta sesión (A+B) |
| `specs/pagos/` | Evento `order.paid` en `post_payment` definido; tick **no** consume esa cola; migración provisional **`0005`** |
| `specs/checkout/` | **No existe**; freeze `fxRateUsed` + `orders.currency` BOB\|USD = contrato Catálogo → dueño Checkout `0004` (RECONCILIAR en sesión Checkout) |
| `specs/catalogo/` | Enmienda 4 precios + `auto_convert` + freeze FX; STATUS aún documenta migración provisional `0002_catalogo_precios` (**diferencia**: decisión números fija Catálogo = **`0003`**) |
| Acceso | `getSession`, pool, TX, RFC 9457, rate-limit, rol `admin`; **0002 aplicada** (`0002_sessions.sql`) |
| Schema | `orders` (buyer_type, guest_email, created_ip, status, currency CHECK BOB hoy), `payments` (`rate_to_bob` informativo), `jobs`, `audit_log`, `exchange_rates` — **sin** knobs fraude ni tablas B |
| Migraciones aplicadas | `0001`, `0002` (Acceso). Provisionales: Catálogo **`0003`**, Checkout **`0004`**, Pagos **`0005`**, Antifraude **`0006`** |
| UI pedidos | Mock — sin score |

---

## CodeGraph / blast radius

| Símbolo / contrato | Impacto |
|---|---|
| Job `order.paid` (`post_payment`) | **EN SCOPE** — consumidor = antifraude |
| Job `order.release` (nuevo) | **EN SCOPE** emitir; **consumir = Entrega** (diferido) |
| `TX-Refund` / `refunds` Pagos | **EN SCOPE** invocar en reject; no redefinir |
| `releaseStockForOrder` Checkout | **EN SCOPE** puerto en reject |
| `assertCheckoutAllowed` / `assertRegistrationAllowed` / `assertLoginAllowed` | **EN SCOPE** puertos B; cableado Acceso/Checkout en apply |
| `getSession` / rate-limit / `audit_log` | Reuso Acceso |
| Tick `fraud-tick` dedicado | **EN SCOPE**; **no** extender tick Pagos |
| `orders.status` CHECK | **No** agregar estados antifraude |
| `needs_attention` / `fulfillment_status=failed` | **No** reusar como cola fraude |
| DevTools / PayPal / KYC / referidos | **FUERA** |

---

## Flujos conectados

| Flujo | ¿Lo toca? | Tests hoy | Nivel req. |
|---|---|---|---|
| Pagos `pending_payment→paid` + insert job | Consume evento; no cambia interfaz Pagos | Suite Pagos pendiente | 3 (gate) |
| Checkout create / expire / stock | Reject libera stock; expire no toca `paid`; create llama puerto B | Suite Checkout pendiente | 3 |
| Registro / login Acceso | Puertos B (IP/dominio/multi/fingerprint) | Parcial Acceso | 3 (bordes) |
| Entrega / Vemper | Solo tras `order.release` | N/A | Diferido Entrega |
| UI pedido comprador | Label genérico; hide score | Mock | 2 (DTO) |
| Admin review + settings + listas B | Nuevo | N/A | 2–3 |
| Catálogo precios / FX | Solo lee tasa **congelada del pedido**; no redefine precios | N/A | Contrato |

---

## Señales adaptadas a PlayNex (nivel A)

| Señal | Guest | Customer / Reseller |
|---|---|---|
| Alto valor / revisión monto | `orders.total` convertido a BOB con **tasa congelada** | Igual |
| Cuenta/correo nuevo | Ahora − `MIN(created_at)` pedidos con ese `guest_email` | `users.created_at` |
| Primera compra | 0 pedidos previos mismo email en `paid\|fulfilling\|completed` | Misma + pedidos guest previos con email del user |
| Ráfaga | Pedidos del email en ventana (default 60m), status ≠ `expired`, incluye actual | Por `user_id` (+ guest mismo email) |
| Cripto | `payments.method_code = binance_pay` | Igual |

Monto de scoring: total del pedido en su moneda → BOB con tasa **congelada en el pedido** (BOB→1; USD→`fxRateUsed` del order). **No** usar último `exchange_rates` al evaluar. **No** usar `payments.rate_to_bob` (informativo Pagos). Sin tasa USD → fail-closed.

Revendedor: **sin** exención; monto ya lleva descuento servidor.

---

## Nivel B — dónde corre

| Control | Registro | Login | Checkout guest | Checkout cuenta | Gate post-pago |
|---|---|---|---|---|---|
| IP blacklist | sí | sí | sí | sí | fuerza retención si `created_ip` listada |
| Dominio desechable | sí | no | sí | no | fuerza retención si dominio del correo listado |
| Multi-cuenta por IP | sí | no | no | no | n/a (pre-auth) |
| Fingerprint / tope cuentas | sí | sí | sí | no (sesión ya autenticada) | hit duro → retención |

Combinación con A: rechazo en borde = sin pedido pagado (código genérico `ACCESS_NOT_ALLOWED`). En gate, hit duro gana a bandas → `retencion`. Fallo/timeout leyendo listas en borde → **rechazar** acción + alerta admin (fail-closed del control). Toggle apagado = skip de ese control.

---

## Jobs (señal jobs-scheduling)

| Trabajo | Tipo | Nivel |
|---|---|---|
| Consumir `order.paid` | Worker cola `post_payment` vía **`fraud-tick`** | 2 (SKIP LOCKED) |
| Demora `fraud.delay` | `run_at` futuro → luego `order.release` | 2 |
| Emitir `order.release` | Outbox / job dedup | 0–1 |
| Purga operativa B | Mismo `fraud-tick`, lote acotado | 2 |
| Tick Pagos | **No** se extiende (contrato: no consume `post_payment`) | — |

**Decisión tick:** ruta dedicada `POST /api/internal/jobs/fraud-tick` + `CRON_SECRET` timingSafeEqual + advisory lock propio. Motivo: Pagos fija que su tick no consume `post_payment`; extenderlo cambiaría ese contrato y mezclaría expire/poll con queries de señales. Encolado = nivel 0 en TX paid; drenaje = nivel 2. Presupuesto ≤20 queries / ≤30 s. Sin scheduler en `instrumentation.ts`. Cron Dokploy = diferido ops.

---

## Datos personales (data-safety + notes)

| Dato | Dónde vive | Retención |
|---|---|---|
| Correo | `users.email` / `orders.guest_email` | Historial negocio — **no** se borra; **no** se copia a fraud_* |
| IP pedido | `orders.created_ip` | Historial pedido — **no** anonimizar aquí |
| Listas IP/dominios | tablas admin | Hasta delete explícito admin (+ dump si agente) |
| Observaciones IP registro | operativa | Purga al pasar ventana del knob |
| Fingerprints cuenta | hash + user_id + seen | Hard-delete cuando user soft-deleted |
| Contexto checkout | order_id + hash | Purga tras decisión terminal o expire/cancel sin decisión |
| `fraud_decisions` / eventos bloqueo | append-only | **Nunca** DELETE |
| Jobs payload | solo ids | Política Pagos + dump si agente borra |

Grant DELETE **nuevo y explícito** solo tablas operativas B. Go-live: dump diario 7–14 d (`GO_LIVE_DATA_BLOCKED`) no se relaja.

---

## Riesgos y mitigaciones

| Riesgo | Mitigación en design |
|---|---|
| Entregar antes de gate | Solo Entrega consume `order.release` |
| Cola heterogénea | Tabla/cola propia; no `needs_attention` ni `failed` |
| Multi-moneda / tasa | Solo tasa congelada del pedido; falta → retención |
| Config rota → liberar ventas | `enabled=false` → skip; error/timeout → retención |
| Race approve vs delay | UPDATE condicional + dedup `order.release` |
| Listas caídas abren alta | Fail-closed en borde |
| Fingerprint spoofable | Nunca única frontera; allowlist + hash servidor |
| Disco Catálogo/Pagos/Checkout desalineados en números/STATUS | Señalar diferencias; **no** editar otros specs |

---

## Diferencias con otros specs (consume, no edita)

| Spec | Situación en disco | Antifraude |
|---|---|---|
| `specs/pagos/` | Interfaz `order.paid` estable; STATUS aún dice antifraude «no existe» / catálogo `unit_price` | Adopta evento; **no** edita Pagos |
| `specs/catalogo/` | 4 precios + freeze FX; STATUS migración provisional `0002_*` | Consume contrato freeze; números: Catálogo = **`0003`** (señalar drift) |
| `specs/checkout/` | Ausente | Contrato: `fxRateUsed` + puerto `assertCheckoutAllowed` → sesión Checkout `0004` |
| `specs/acceso/` | Construido / archive | Puertos B en apply; **no** reescribe Acceso |

---

## Diferidos previstos (≤3, formalizados en spec)

1. Consumir `order.release` — fase **entrega**.  
2. Cron Dokploy que dispara `fraud-tick` — fase **ops/deploy**.  

Nivel B **no** es diferido. Renumerar `0006` **no** es diferido (número fijo).

---

Lectura: .cursor/rules/constitution-codigo.mdc 2ec5e90d  
Lectura: .cursor/rules/herramientas-detalle.mdc 417c72cd

📚 Referencias cargadas: [constitution-codigo, herramientas-detalle, schema.sql orders/payments/jobs/audit_log/exchange_rates, notes.md data-safety, specs/pagos evento post_payment, specs/catalogo freeze FX, specs/acceso, docs/referencia antifraude virtumall+vemper, jobs-scheduling, data-safety]
