# Spec — Pagos y billetera

> Feature: `pagos` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03  
> Fuente de blast: `specs/pagos/explore.md`.  
> **🔔 Checkpoint aprobación DEV: PENDIENTE** — artefactos escritos de corrido; no se espera en esta sesión.  
> Dinero = camino crítico nivel 3. **Opt-out prototipo prohibido.**

---

## ⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)

- Flujos de cobro, webhook, ledger, reembolso y carreras: **sin tests hoy** → se cubren con suite nivel 3 nueva (AC abajo). El opt-out de `checkout-pago` **queda invalidado** al cablear dinero.
- Clientes HTTP Binance Pay / QR Bs: **bloqueados** hasta respuestas DEV (preguntas §Preguntas bloqueantes). Wallet + máquina de estados + reembolsos + jobs + UI de métodos habilitados **sí** entran.
- Consumir `order.paid` / entrega / Vemper: **fuera** (fase Entrega).
- Crear pedido / `0003` / Checkout: **fuera**.

---

## Problema

Existe la maqueta de `/checkout/pago` y `/checkout/pago/qr` y el DDL de pagos/billetera, pero **no** hay cobro real, confirmación, ledger, reembolsos ni transición `pending_payment` → `paid` con trabajo de entrega encolado. Sin esto el checkout no cierra dinero de forma segura.

## Scope (MoSCoW)

### Must

1. **Contrato con Checkout (provisional, reconciliar)**  
   Checkout dueño hasta `pending_payment`. Pagos dueño de `pending_payment` → `paid` | `expired`. Lectura mínima del pedido documentada en design. Si aparece `specs/checkout/`, alinear shapes sin inventar campos.

2. **Métodos de pago**  
   Solo `binance_pay`, `qr_bob`, `wallet` desde `payment_methods` con `is_enabled = true`. PayPal **fuera** del runtime. Invitado: sin `wallet` (oculto o `FORBIDDEN`). Todo monto de pedido en **BOB**. Admin de habilitación de métodos = **fuera** (resto admin); el código solo lee `is_enabled`.

3. **Crear pago**  
   - Entrada: pedido `pending_payment` no expirado + método habilitado + authz (sesión dueña o token de pedido).  
   - Salida: fila `payments` (`created`/`pending`), `amount_bob = orders.total`, `expires_at` server.  
   - `qr_bob`: persistir `qr_payload` y `expires_at` (imagen/URL solo si el proveedor la da).  
   - `binance_pay`: `provider_ref` / `checkout_url` según doc oficial tras OK bloqueante.  
   - `wallet`: **no** llama externos; ver Must 6.  
   - Como máximo **un** pago abierto (`created`|`pending`) por pedido (índice `0004`).  
   - Rate limit create.

4. **Consultar pago**  
   Lectura allowlist (status, montos display, expires_at, checkout_url/qr sin secretos). Rate limit.

5. **Confirmación externa (Binance / QR) — tras desbloqueo proveedor**  
   - Webhook: body **crudo** → verificar firma (esquema oficial elegido) en tiempo constante → insert `webhook_events` solo si válida; inválida → log seguridad **sin** body/secretos.  
   - Webhook = disparador; confirmación = **consulta oficial** posterior (Binance: POST query).  
   - Replay `(source, event_id)` → mismo efecto (idempotente).  
   - Poll de respaldo: job por pago abierto, backoff + jitter; adelantar al webhook.  
   - Confirmar solo si monto recibido **coincide** con `orders.total` (comparación `numeric`, cero float). Entonces: `payments.status=confirmed`, `orders.status=paid`, `paid_at`, encolar job `order.paid` **en la misma TX**.  
   - Hasta desbloqueo: métodos externos permanecen `is_enabled=false` y **sin** cliente productivo (prohibido stub).

6. **Pagar con billetera**  
   - Solo `buyer_type` con `user_id` (customer/reseller).  
   - TX única: `SELECT … FOR UPDATE` wallet + order; insert `purchase_debit` (`idempotency_key = pay:<payment_id>`); `payments.confirmed`; `orders.paid`; job `order.paid`.  
   - Sin HTTP dentro de la TX.  
   - Saldo insuficiente / carrera → error de negocio; `CHECK (balance >= 0)` + unique debit.

7. **Expiración**  
   Job en `expires_at`: pedido `pending_payment` → `expired`; pagos abiertos → `expired`. Reloj UTC inyectable en tests.

8. **Casos borde obligatorios**  
   - **Pago tardío** (proveedor confirma después de `expired`): **no** volver a `paid`; **no** encolar entrega. Cliente/reseller → `refunds.destination=wallet` + un `refund_credit` (`idempotency_key` `refund:<refund_id>`). Invitado → `original_method`, `requested`, sin ledger. Ambos: `needs_attention=true` + `audit_log` (actor system/webhook).  
   - **Monto distinto**: pago → `mismatch` (no ocupa el único confirmed). Reembolso por **monto recibido**, misma bifurcación. Mientras el refund del mismatch no esté `done`, no abrir otro cobro del pedido.  
   - **Doble confirmación concurrente**: una gana `uq_payments_one_confirmed`; la perdedora con fondos capturados → camino reembolso.  
   - **`purchase_reversal`**: solo conciliación si hubo `purchase_debit` y el pedido **no** quedó `paid`; un por `payment_id`; no sumar a `refund_credit` del mismo hecho.  
   - **`admin_adjustment`**: permitido por DDL; **sin** endpoint en esta fase.

9. **Reembolsos + acción admin**  
   - Tabla `refunds`; un crédito ledger por refund (`uq_ledger_one_credit_per_refund`).  
   - **Única** acción admin de esta fase: marcar refund `original_method` como `done` con `processed_by`, `processed_at`, `external_ref` opcional + fila `audit_log`.  
   - Movimientos visibles en billetera del cliente (paginado).

10. **Evento entrega (solo encolar)**  
    Al COMMIT de `paid`, insert job:
    - `queue`: `fulfillment`
    - `type`: `order.paid`
    - `dedup_key`: `order.paid:<orderId>`
    - `payload`: `{ orderId, paymentId, paidAt }` (ISO-8601 UTC)  
    No pasar a `fulfilling`. No consumir la cola.

11. **Jobs tick interno**  
    `POST /api/internal/jobs/tick` autenticado con `CRON_SECRET` vía `timingSafeEqual`. Procesa: expiración, poll respaldo, retención. Presupuesto: ≤20 queries, ≤30 s, sin solapamiento (lock). No consume `fulfillment`.

12. **Retención / limpieza**  
    - No borrar filas `webhook_events` (idempotencia). Tras **90 días**, `raw_body` → `[redacted]`.  
    - Jobs `done` antiguos: hard-delete permitido (allowlist rol).  
    - Sin dump diario go-live declarado → **no** ejecutar limpieza destructiva (`GO_LIVE_DATA_BLOCKED` / data-safety).

13. **Migración `0004_pagos.sql`**  
    Aditiva dbmate. No editar `0001`/`schema.sql` en baseline a mano en apply de negocio: regenerar canónico según skill database. Índices refuerzo: un abierto por pedido; un `purchase_reversal` por `payment_id`. Hueco `0003` intacto.

14. **UI conformidad**  
    `/checkout/pago` y `/checkout/pago/qr` consumen datos reales; mismos componentes/tokens; countdown desde `expiresAt` server; sin PayPal; wallet solo con sesión. `/cuenta/billetera` + header leen ledger/saldo reales.

15. **Errores / seguridad / tiempo**  
    - Errores proveedor → codes de negocio + Problem Details; nunca body crudo a UI.  
    - Logs: sin secretos, sin cuerpos webhook/pasarela. Eventos seguridad siempre.  
    - Rate limit create/consulta/webhook abuso.  
    - UTC everywhere.

### Should

- Códigos de error pagos documentados en catálogo (`PAYMENT_*`, `WALLET_*`, `REFUND_*`, extender Acceso).  
- `data-testid` existentes preservados donde la UI no cambie de estructura.  
- Heartbeat/log estructurado del tick (inicio/fin/ítems/`correlationId`).

### Won't

- Crear pedido, stock, cupones, `0003`.  
- Entrega, Vemper, chat.  
- Admin de métodos / dashboard completo.  
- Recarga de billetera / HTTP `admin_adjustment`.  
- Stubs/mocks de producción de pasarelas.  
- Configurar cron Dokploy desde el agente (documentar para DEV).  
- Auth.js / cambiar Acceso.

---

## Preguntas bloqueantes (DEV)

### Q1 — Binance Pay: moneda “todo en Bs”

Schema siembra `binance_pay` como `USDT` + `rate_to_bob`. Docs oficiales recuperadas **no** listan BOB. Opciones:

| Opción | Efecto |
|---|---|
| **A** | Cobrar en USDT con tasa BOB→USDT **verificable** (fuente + quién fija `rate_to_bob`) y mostrar equivalente en UI en Bs |
| **B** | Usar fiat amount de Binance **solo si** BOB está soportado en la cuenta merchant (evidencia en panel Binance) |
| **C** | Dejar `binance_pay` deshabilitado hasta evidencia; wallet/QR primero |

### Q2 — Binance Pay: esquema de firma del webhook

| Opción | Evidencia |
|---|---|
| **A RSA-SHA256** + certificados (`certificates` / `certificates-new`) | Ejemplo oficial webhook + docs certificates |
| **B HMAC-SHA512** como common rules de notificación | Common rules “receiving data” |
| **Elegir una**; no dual |

### Q3 — Proveedor QR en Bs

| Opción | Notas |
|---|---|
| **OpenBCB** | Oficial; onboarding pesado; firma a confirmar en swagger |
| **ATC Red Enlace** | Doc `BOB`; webhook header estático → disparador + consulta |
| **Otro** (nombrar + doc oficial) | |
| **Ninguno aún** | `qr_bob` off; resto de la fase avanza |

Hasta Q1–Q3: planificar e implementar todo lo **no** dependiente (wallet, estados, refunds, jobs, UI métodos enabled, tests núcleo). Sin clientes HTTP productivos de Binance/QR.

---

## Criterios de aceptación (verificables)

### Contrato / migración

1. **AC-C1** Existe `db/migrations/0004_pagos.sql` aditiva; no modifica `0001`/`0002`; no crea `0003`.  
2. **AC-C2** Índices: ≤1 pago `created|pending` por `order_id`; ≤1 `purchase_reversal` por `payment_id`.  
3. **AC-C3** Design documenta contrato Checkout provisional con marca **reconciliar**.

### Crear / consultar / wallet

4. **AC-P1** Create pago rechaza método disabled, pedido no `pending_payment`, expirado, o sin authz → codes tipados.  
5. **AC-P2** Create wallet sin `user_id` → rechazo; con saldo OK → TX atómica paid + debit + job.  
6. **AC-P3** Dos débitos concurrentes del mismo saldo: exactamente uno confirma paid; el otro falla sin sobregiro.  
7. **AC-P4** Consulta no filtra secretos ni `raw_confirmation` completo al cliente.  
8. **AC-P5** Rate limit create → `RATE_LIMITED` + `Retry-After` en HTTP.

### Confirmación / idempotencia / firma (módulo núcleo + adapters cuando existan)

9. **AC-W1** Firma inválida: no inserta `webhook_events`; log seguridad sin body.  
10. **AC-W2** Mismo `event_id` dos veces: un solo efecto de negocio.  
11. **AC-W3** Confirmación con monto ≠ total → `mismatch` + refund path; pedido no `paid`.  
12. **AC-W4** Dos confirms concurrentes: un solo `confirmed` por pedido.  
13. **AC-W5** Tras paid: exactamente un job `order.paid` con `dedup_key` dado (retry no duplica).

### Expiración / tardío

14. **AC-E1** Reloj avanza past `expires_at` → order `expired`, pagos abiertos `expired`.  
15. **AC-E2** Confirmación post-expired → refund path; no `paid`; `needs_attention=true`.

### Reembolsos / ledger UI

16. **AC-R1** Refund wallet: un solo `refund_credit` por `refund_id` (retry idempotente).  
17. **AC-R2** Admin marca `original_method` done → audit_log con actor admin.  
18. **AC-R3** `/cuenta/billetera` lista entradas del usuario (paginado); header saldo = `wallets.balance`.

### UI

19. **AC-U1** `/checkout/pago` lista solo métodos enabled (+ wallet si sesión); sin PayPal.  
20. **AC-U2** QR view usa `expiresAt` server; tokens-only (sin hex producto).  
21. **AC-U3** Errores proveedor muestran mensaje de catálogo, no payload crudo.

### Jobs / retención

22. **AC-J1** Tick sin secreto válido → 401/403; comparación constant-time.  
23. **AC-J2** Tick con lock: dos corridas → una ejecuta.  
24. **AC-J3** Retención raw_body 90d testeada con clock; no borra fila event.

### Testing / mutation

25. **AC-T1** Suite nivel 3 ejecutada (unit + integración PG gated `playnex_test`) cubre AC-P2/P3, W1–W5, E1–E2, R1.  
26. **AC-T2** Mutation (Stryker) acotada a: compare montos, decide idempotencia, verify firma, decide débito. Mutante vivo en esa lógica = ❌ verify.  
27. **AC-T3** Reloj inyectable: cero `Date.now()` no inyectado en lógica bajo test de expiry/backoff/rate.

### Seguridad / logs

28. **AC-S1** Assert negativo: logs de webhook/pasarela sin raw body ni secretos.  
29. **AC-S2** Allowlist campos escritura payments/refunds/ledger (nunca body entero al ORM/SQL).

---

## Testing — escala

| Flujo | Nivel |
|---|---|
| Create/consulta allowlist | 2 |
| Wallet debit + paid + job | **3** |
| Webhook firma + dedup + confirm | **3** |
| Mismatch / late payment | **3** |
| Carreras (doble confirm, doble gasto) | **3** + BD real |
| Tick jobs / retención | 2–3 |
| UI páginas | gate visual + build |

Camino crítico: **sí**. Mutation: **sí** (módulos acotados).

---

## Paths en scope (apply)

- `db/migrations/0004_pagos.sql` (+ regeneración `schema.sql` vía dbmate según skill)
- `src/features/payments/**` (o paths equivalentes fijados en design)
- `src/app/api/webhooks/**`, `src/app/api/internal/jobs/tick/**`
- `src/app/(shop)/checkout/pago/**`
- `src/features/checkout/**` (cableado datos; conformidad)
- `src/app/(cuenta)/cuenta/billetera/**` + data wallet header
- Acción admin mínima refund
- Tests pagos + config Stryker acotada
- `.env.example` claves públicas de nombres (sin secretos)
- `specs/pagos/**`

**Fuera de paths:** `.cursor/`, Dokploy mutate, `0001`/`0002` edit, Vemper, chat, resto admin.

---

## 🛑 Pedido incompleto / deuda

### Diferidos explícitos (≤3)

| # | Qué | Fase dueña | Disparador |
|---|---|---|---|
| 1 | Cliente Binance productivo + firma/moneda | `pagos` | Respuestas Q1+Q2 + credenciales |
| 2 | Cliente QR Bs productivo | `pagos` | Respuesta Q3 + credenciales |
| 3 | Consumir `order.paid` / fulfillment | `entrega` | Ciclo Entrega |

### Deuda heredada (no abierta aquí)

- Rate-limit multi-réplica (Acceso).  
- `GO_LIVE_DATA_BLOCKED` sin destino dump (Base).

¿Cerramos Q1–Q3 antes de apply de adapters externos, o apply núcleo wallet primero con externos off? **Recomendación:** apply núcleo + UI + tests; adapters tras Q1–Q3.

---

## Aprobación

- Spec: **PENDIENTE DEV**  
- Gate: paths pagos/checkout/pago/wallet/webhooks/jobs en `sdd.paths.json` cuando se autorice tooling (sesión aparte si toca `.cursor/`).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: [constitution-codigo.mdc, constitution-fases.mdc, specs/pagos/explore.md, schema.sql, error-contract, data-safety.md, jobs-scheduling.md, mutation-testing/SKILL.md, test-infra espíritu, nextjs-reference señales]
