# Explore — Pagos y billetera

> Feature: `pagos` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03  
> **Única escritura de esta fase:** artefactos en `specs/pagos/`. Sin código de app, sin tocar `package.json`, `schema.sql`, `.cursor/`, Dokploy ni otros specs.  
> Sesión fresca. Dinero = camino crítico nivel 3: **opt-out de prototipo no vale**.

---

## Memoria previa consultada

- Engram MCP **no** disponible en esta sesión (catálogo dinámico sin tools `mem_*`). No bloquea: fuente de verdad = este artefacto + repo.
- Continuación con evidencia de disco: `specs/acceso/*`, `specs/catalogo/*`, `specs/base/*`, `specs/checkout-pago/*`, `specs/checkout-ui/*`, schema, `src/`, `docs/`, `.env.example`.

---

## CodeGraph

- Existe `.codegraph/`. Se usó MCP `codegraph_explore` sobre checkout/pago/QR.
- Blast radius UI: `PaymentMethodStep`, `QrPaymentView`, `PaymentDetails`, pages `/checkout/pago` y `/checkout/pago/qr` — callers solo en esas pages; **cero tests** de cobro. `CheckoutViewClient` sigue mock hasta fase Checkout.

### Blast radius (codegraph)

| Símbolo / path | Impacto |
|---|---|
| `PaymentMethodStep` / `payment-method-step.tsx` | EN SCOPE — cablear métodos reales; quitar PayPal; CTA crea pago |
| `QrPaymentView` / `qr-payment-view.tsx` | EN SCOPE — `expiresAt` del servidor; datos reales |
| `PaymentDetails` / `QrCodeDisplay` | EN SCOPE — props desde contrato real (centavos + payload) |
| `checkoutPagoMocks` / `data/checkout-pago*` | Sustituir consumo; mocks dejan de ser fuente de verdad runtime |
| `AccountWallet` / `/cuenta/billetera` | EN SCOPE lectura — ledger real (paginado) |
| `StoreHeader` `walletBalanceCentavos` | EN SCOPE lectura — saldo desde `wallets.balance` |
| `getSession` / `withTransaction` / `problem.ts` / rate-limit | **Reuso** Acceso; no reimplementar |
| `orders` / creación pedido | **FUERA** — dueño Checkout; no existe `specs/checkout/` aún |
| `provider_orders` / Vemper / deliveries | **FUERA** — fase Entrega |
| Admin completo | **FUERA** salvo **una** acción: marcar reembolso `original_method` como `done` + `audit_log` |

---

## Resumen de 10 líneas (estado del repo)

1. Baseline PG 18 (`schema.sql` v1.1 / `0001`): `payment_methods`, `payments`, `webhook_events`, `refunds`, `wallets`, `wallet_ledger` (append-only + trigger), `jobs`, `audit_log`, `orders` solo `BOB`.
2. Migraciones en disco: `0001_baseline.sql`, `0002_sessions.sql`. **No** existe `0003`. Acceso reservó 0002; Checkout 0003; esta fase reserva **0004**.
3. **No** existe `specs/checkout/` — contrato `pending_payment` → Pagos se **propone** en design y se marca para reconciliar.
4. UI `/checkout/pago` + `/checkout/pago/qr` = maqueta (`specs/checkout-pago`): mocks, PayPal, countdown cliente; opt-out prototipo **invalidado** por dinero.
5. Acceso entregó: `getPool`, `withTransaction`, sesión (`customer|reseller|admin`), RFC 9457, rate-limit memoria, Argon2 login.
6. Métodos schema: `binance_pay` (USDT), `qr_bob` (BOB), `wallet` (BOB) — `is_enabled=false` por defecto.
7. Invariantes DDL: `uq_payments_one_confirmed`, `uq_payments_provider_ref`, un crédito por refund, un débito por payment, `balance >= 0`.
8. `.env.example` menciona `PAYMENT_*` / `CRON_SECRET` sin valores; **cero** credenciales de pasarela en el repo.
9. Docs oficiales Binance Pay existen (create/query/webhook). Proveedor QR Bs **no** elegido (OpenBCB / ATC / AGETIC).
10. Topology: VPS compartido; **cero** jobs de pagos corriendo hoy; presupuesto default ≤20 queries / ≤30 s / sin solapamiento.

---

## Propiedades del cambio

| Eje | Valor |
|---|---|
| **Tamaño** | **Grande** — varios archivos, capas, flujos conectados (pipeline completo) |
| **Riesgo** | **ALTO** — dinero, webhooks, ledger, concurrencia, expiración, reembolsos |
| **Complejidad de dominio** | Alta — máquina de estados pedido/pago + ledger + proveedores externos |
| **Nivel testing** | **3** (camino crítico) + segundo eje + mutation acotada |
| **Opt-out prototipo** | **Prohibido** |
| **Peso arquitectónico** | Clean liviano Next (rol-por-archivo): routes/actions → use-cases → data → pool; sin Nest |

---

## Qué existe hoy (evidencia)

### Schema / DDL (fuente de verdad dinero)

| Pieza | Estado |
|---|---|
| `payment_methods` | Seed 3 códigos; `is_enabled` default false; `config` jsonb **no secreta** |
| `payments` | Estados `created\|pending\|confirmed\|failed\|expired\|mismatch`; `amount_bob`, `rate_to_bob`, `qr_payload`, `checkout_url`, `provider_ref` |
| `uq_payments_one_confirmed` | Un confirmed por `order_id` |
| `webhook_events` | `UNIQUE (source, event_id)`; solo firma válida; `raw_body` texto |
| `refunds` | `destination` wallet \| original_method; status requested\|done\|rejected |
| `wallets` / `wallet_ledger` | Ledger verdad; trigger aplica saldo; forbid UPDATE/DELETE ledger |
| `jobs` | Cola mínima SKIP LOCKED-ready; `dedup_key` único en pending/processing |
| `orders.status` | `pending_payment` → `paid` \| `expired` \| …; `needs_attention` |
| Soft/hard delete | Historial `orders`/`payments`/`wallet_ledger`/`audit_log` **nunca** se borran (`notes.md`) |

### App runtime

| Pieza | Estado |
|---|---|
| Pool / TX | `src/lib/db/pool.ts`, `with-transaction.ts` |
| Sesión | `getSession(): SessionDTO \| null` |
| Errores | `codes.ts`, `problem.ts` (RFC 9457), Action shape |
| Rate limit | Memoria (deuda multi-réplica Acceso) |
| Checkout UI | `/checkout` mock; `/checkout/pago` + `/qr` mock |
| Billetera UI | `/cuenta/billetera` + header saldo — **mocks** |
| Route handlers pagos | **Ninguno** |
| Cliente Binance / QR | **Ninguno** |
| Stryker | **No** instalado; suite = `node --test` / smokes |

### Docs / env

| Pieza | Estado |
|---|---|
| `docs/dbmate-migrate.md` | Migrate aparte del boot Next |
| `docs/backups-go-live.md` | Dump diario 7–14 días; sin destino → `GO_LIVE_DATA_BLOCKED` |
| `.env.example` | Placeholders pagos/cron; sin secretos reales |

---

## Flujos conectados (disposición)

| Flujo | Disposición |
|---|---|
| Crear/consultar pago (wallet, QR, Binance) | **EN SCOPE** |
| Confirmar pago (webhook + poll) | **EN SCOPE** |
| Expirar pedido / pago abierto | **EN SCOPE** |
| Conciliar monto distinto / pago tardío | **EN SCOPE** |
| Reembolso wallet + admin `original_method` + audit | **EN SCOPE** |
| Ledger visible en `/cuenta/billetera` + header | **EN SCOPE** |
| UI `/checkout/pago` + `/qr` datos reales (conformidad) | **EN SCOPE** |
| Migración `0004` aditiva | **EN SCOPE** |
| Job `order.paid` encolado al pasar a paid | **EN SCOPE** (solo enqueue) |
| Consumir job / entrega / Vemper | **FUERA** (fase Entrega) |
| Crear pedido / stock reserve / `0003` | **FUERA** (Checkout) |
| Admin métodos de pago / resto admin | **FUERA** |
| Chat / tickets | **FUERA** |
| Recarga de billetera | **FUERA** (sin recarga; solo ledger tipos dados) |

---

## Dominio YA CERRADO (no reabrir)

- Métodos: `binance_pay`, `qr_bob`, `wallet`. Todo cobro del pedido en **Bs** (`orders.currency = BOB`).
- Una sola confirmada por pedido; referencia única por proveedor; monto confirmado = total pedido.
- Webhook: firma sobre **raw body** + `timingSafeEqual` (o equivalente constant-time del algoritmo oficial); disparador → confirmación por **consulta oficial** (Binance = POST query, no inventar GET).
- Poll lento con backoff + jitter.
- Idempotencia `webhook_events`.
- Billetera: ledger append-only; tipos `refund_credit`, `purchase_debit`, `purchase_reversal`, `admin_adjustment`; todos con `idempotency_key`. Sin recarga.
- Pago wallet: débito + `paid` **atómicos**; sin HTTP externo dentro de la TX. Invitado sin billetera.
- Reembolsos: tabla `refunds`; wallet (cliente) u `original_method` (invitado, manual). Un crédito por reembolso.
- Al `paid`: encolar inicio de entrega; esta fase termina en **pedido pagado + trabajo encolado**.
- Errores de proveedor nunca crudos a UI; sin secretos/cuerpos en logs; error-contract; rate limit; UTC.

---

## Proveedores — evidencia oficial (sin inventar)

### Binance Pay

| Capacidad | Evidencia |
|---|---|
| Create order | `POST /binancepay/openapi/v2/order` (docs Binance Open Platform) |
| Query order | `POST /binancepay/openapi/v2/order/query` |
| Firma saliente API | HMAC-SHA512 de `timestamp + "\n" + nonce + "\n" + body + "\n"` |
| Webhook | Ejemplo oficial: RSA-SHA256 sobre el mismo string + certificados `certificates` / `certificates-new`; common rules también mencionan HMAC en notificaciones → **PREGUNTA BLOQUEANTE** (un solo esquema) |
| Moneda BOB | **No** encontrada en docs recuperadas; seed schema = `USDT` + `rate_to_bob` → **PREGUNTA BLOQUEANTE** (cómo cobramos “todo en Bs”) |
| Credenciales en repo | **Ausentes** |

### QR en Bs

| Opción | Pros | Contras |
|---|---|---|
| **OpenBCB (BCB)** | QR oficial Estado; gen + consulta + notificación; sin costo API declarado | Cuenta transitoria, VPN/IP fija; swagger no leído aquí → firma desconocida |
| **ATC / Red Enlace QR Simple** | Doc pública; moneda `BOB`; OAuth2; gen + consulta + webhook | Webhook = header estático, **no** firma de raw body → solo disparador + confirmación por consulta |
| **Pasarela AGETIC** | Infra Estado | Orientada a entidades públicas / Banco Unión — no default tienda privada |

→ **PREGUNTA BLOQUEANTE**: elegir proveedor (o “ninguno hasta contrato”). Hasta entonces: `qr_bob` deshabilitado, **sin** cliente HTTP de producción (prohibido stub).

---

## Contrato con Checkout (provisional)

Checkout **dueño** hasta `pending_payment`. Pagos dueño de `pending_payment` → `paid` | `expired`.

Lectura mínima del pedido (propuesta — reconciliar cuando exista `specs/checkout/`):

- `id`, `public_code`, `buyer_type`, `user_id` | guest fields, `total` (numeric BOB), `status`, `expires_at`, `access_token_hash`, `needs_attention`

Escritura Pagos: `status`/`paid_at`/`needs_attention`, filas `payments`/`refunds`/`wallet_*`/`webhook_events`/`audit_log`/`jobs`.

Authz pedido: sesión dueña **o** token de acceso de pedido (hash) — el mecanismo exacto de guest token lo fija Checkout; Pagos reusa el helper de hash Acceso.

---

## Jobs / scheduling (señal)

| Trabajo | Tipo | Nivel jobs-scheduling |
|---|---|---|
| Encolar `order.paid` al COMMIT de paid | Evento / outbox en misma TX | 0 (tabla `jobs` existente) |
| Poll respaldo pagos abiertos | Reacción diferida con backoff | 2 vía `jobs` + tick autenticado |
| Expirar pedido/pago en `expires_at` | Reloj | 1–2: job programado en `run_at`, no poll agresivo |
| Retención `webhook_events.raw_body` / jobs done | Reloj | 1 + data-safety (dump diario) |

Prohibido: scheduler in-process en `instrumentation.ts`. Tick: `POST /api/internal/jobs/tick` + `CRON_SECRET` `timingSafeEqual`. Configurar cron Dokploy = **fuera** de esta escritura de specs (task apply/OPS).

---

## Testing / mutation — mapa

| Área | Nivel | Segundo eje |
|---|---|---|
| Comparar montos (numeric) | 3 | invariante + mutation |
| Idempotencia webhook / ledger keys | 3 | concurrencia BD real + mutation |
| Firma raw body | 3 | contrato + mutation |
| Débito wallet + paid atómico | 3 | carrera doble gasto + recovery TX |
| Pago tardío / mismatch → refund | 3 | tiempo (clock inyectable) |
| Rate limit create/poll | 2–3 | tiempo |
| UI conformidad | Gate visual verify | tokens; sin hex |

Harness: `playnex_test` + `scripts/pg-test-harness.mjs` (excepción documentada vs compose virtumall). Runner: `node --test` / smokes. Stryker: instalar en **apply** (toca `package.json`); mutate acotado a módulos de montos/idempotencia/firma/débito.

---

## Riesgos y deuda visible

| Riesgo | Mitigación en spec/design |
|---|---|
| Sin `specs/checkout/` | Contrato propuesto + marca reconciliar |
| Sin proveedor QR / sin BOB Binance | Preguntas bloqueantes; planificar wallet + máquina estados |
| Rate limit memoria multi-réplica | Heredar deuda Acceso; documentar |
| GO_LIVE sin dump diario | Limpieza retención no corre sin backup |
| UI PayPal / mocks | Remover de runtime; no reintroducir |
| `admin_adjustment` | Schema OK; **sin** HTTP en esta fase |

### Diferidos (máx 3)

1. Cliente HTTP + firma Binance Pay productivos — **fase dueña: pagos** — disparador: respuesta DEV (esquema firma webhook + política Bs/USDT).
2. Cliente HTTP QR Bs — **fase dueña: pagos** — disparador: elección de proveedor + credenciales.
3. Consumir job `order.paid` / entrega — **fase dueña: entrega** — disparador: inicio ciclo Entrega.

---

## Skills / reglas disparadas (matriz fase Pagos)

| Señal | Cargar |
|---|---|
| Dinero / webhooks / ledger | constitución + `constitution-fases` (nivel 3, 2º eje) |
| Migración `0004` | `database/SKILL.md` + schema notes |
| Jobs / poll / tick | `jobs-scheduling.md` + topology |
| Retención / delete jobs | `data-safety.md` |
| Errores API | `error-contract` |
| Mutation montos/firma/wallet | `mutation-testing` |
| HTTP+BD tests | `test-infra` (espíritu + harness PlayNex) |
| Next routes/actions | `nextjs-reference` (rol-por-archivo, deploy-runtime, actions-routes-errores) |
| UI existente | frontend-reference conformidad (no CREACIÓN) |
| Seguridad situacional | `security.md` (webhook, rate limit, idempotency, secrets) |

---

## Próximo artefacto

`spec.md` (Must/AC verificables) → checkpoint **pendiente DEV** (no detener pipeline de escritura).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: [constitution-codigo.mdc, herramientas-detalle.mdc, codegraph_explore checkout/pago, schema.sql pagos/wallet/jobs, notes.md, topology.md, specs/acceso/*, specs/catalogo/design (capas), specs/checkout-pago/*, specs/base/*, jobs-scheduling.md, data-safety.md, .env.example, docs oficiales Binance Pay + OpenBCB/ATC (WebSearch)]
