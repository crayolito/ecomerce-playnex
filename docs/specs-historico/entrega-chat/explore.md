# Explore — Entrega + Chat (PlayNexStore)

> Feature: `entrega-chat` · Repo: `ecommerce` · Fecha: 2026-12-03
> Modo: **SOLO SPECS** — sin código de app, sin migración aplicada, sin gate sellado, sin Dokploy.
> Fuentes leídas: `db/migrations/0001_baseline.sql`, `db/migrations/0002_sessions.sql`, `.cursor/skills/database/schema/schema.sql`, `specs/{catalogo,checkout,pagos,antifraude,acceso}/`, `src/`, `data/`, `scripts/`, `package.json`, `.env.example`, `sdd.paths.json`.

## 0. Memoria previa

- Sesión nueva. Sin `mem_*` por pedido explícito. Fuente de verdad = repo.
- Contrato de entrada ya cerrado por Antifraude (`specs/antifraude/design.md` §Jobs):
  `queue=fulfillment`, `type=order.release`, `dedup_key=order.release:<orderId>`,
  payload `{ orderId, paymentId, releasedAt, via: "normal"|"delay"|"approve" }`.
  **Entrega es el único consumidor.**

## 1. Qué existe hoy (evidencia)

### 1.1 El baseline YA tiene el modelo de entrega y chat

`db/migrations/0001_baseline.sql` (aplicado) define:

| Tabla | Columnas relevantes | Restricciones que condicionan el diseño |
|---|---|---|
| `orders` | `status` (`pending_payment\|paid\|fulfilling\|completed\|expired\|cancelled`), `needs_attention`, `access_token_hash`, `public_code`, `paid_at`, `completed_at` | `public_code` **no** es credencial; el enlace seguro es `access_token_hash` |
| `order_items` | `fulfillment_type`, `fulfillment_status` (`pending\|reserved\|processing\|awaiting_manual\|delivered\|failed\|cancelled`), `failure_reason`, `input_data`, `quantity` | `failure_reason` es interno y nunca se muestra |
| `stock_units` | `payload_enc bytea`, `status` (`available\|reserved\|delivered\|void`), `order_item_id`, `reserved_until`, `delivered_at` | `available/void` ⇒ `order_item_id IS NULL`; `reserved` ⇒ `reserved_until NOT NULL`; `reserved/delivered` ⇒ `order_item_id NOT NULL` |
| `deliveries` | `source` (`own_stock\|provider\|admin_manual`), `status` (`pending\|delivered\|failed`), `content_enc bytea`, `delivered_by`, `delivered_at` | `delivered` ⇒ `content_enc NOT NULL AND delivered_at NOT NULL`; `admin_manual+delivered` ⇒ `delivered_by NOT NULL`; único `(order_item_id) WHERE status='delivered'` |
| `provider_orders` | `attempt_no`, `idempotency_key`, `external_order_id`, `status` (`pending\|processing\|completed\|failed\|unknown`), `retry_count`, `next_retry_at` | `UNIQUE(provider, idempotency_key)`; **un solo pedido vivo por item** |
| `conversations` | `user_id`, `guest_email`, `order_id`, `order_item_id`, `topic` (`manual_request\|order_issue\|general`), `status` (`open\|closed`), `access_token_hash`, `last_message_at`, `closed_at`, `closed_by` | `ck_conv_party`: `user_id` o `guest_email`; `ck_conv_issue_needs_order`: `order_issue` ⇒ `order_id NOT NULL` |
| `messages` | `sender_type` (`customer\|admin\|system`), `sender_user_id`, `kind` (`text\|credential`), `body` (1..4000), `read_at`, `created_at` | trigger `touch_conversation` actualiza `last_message_at` |
| `refunds` | `conversation_id`, `destination` (`wallet\|original_method`), `status` (`requested\|done\|rejected`), `external_ref`, `processed_by` | enlace explícito chat ↔ reembolso |
| `jobs` | `queue`, `type`, `payload`, `status`, `run_at`, `attempts`, `max_attempts`, `locked_at`, `locked_by`, `dedup_key` | `uq_jobs_dedup` solo cubre `pending\|processing` |
| `audit_log` | `actor_type`, `actor_user_id`, `action`, `entity_type`, `entity_id`, `before`, `after`, `ip` | append-only (trigger) |
| `store_settings` | `reservation_ttl_minutes` (15), etc. | singleton `id boolean` |

**Conclusión:** no hacen falta tablas nuevas de entrega ni de chat. La migración `0007` es **aditiva y mínima** (settings + índices + purga), no un set de tablas.

### 1.2 Migraciones y orden

- `0001_baseline.sql` — aplicado. `0002_sessions.sql` — aplicado.
- `0003` (Catálogo), `0004` (Checkout), `0005` (Pagos), `0006` (Antifraude) son **contratos de vecinos**; hoy **no están en disco**. `specs/*/STATUS.md` los fija en ese orden.
- `0007` (esta fase) depende de que `0006` exista para que haya productor real de `order.release`. Se documenta como preflight, no como bloqueo de specs.
- `scripts/verify-migrations.mjs` exige que `0001` sea equivalente a `schema.sql` canónico. `0007` **no** toca `schema.sql` (regeneración = chore de apply, fuera de esta sesión).

### 1.3 Infra reutilizable (no reinventar)

| Pieza | Path | Qué aporta |
|---|---|---|
| Pool único | `src/lib/db/pool.ts` | `getPool()`, `max=5`, `statement_timeout=15s` |
| TX | `src/lib/db/with-transaction.ts` | `withTransaction(fn)` |
| Sesión | `src/lib/session/get-session.ts` | `getSession(): SessionDTO \| null` (`{userId, role}`) |
| Token opaco | `src/lib/tokens/opaque-token.ts` | `generateOpaqueToken`, `hashOpaqueToken`, `verifyOpaqueToken` (timing-safe) |
| Rate limit | `src/lib/rate-limit/memory-rate-limit.ts` | `checkRateLimit({key,limit,windowMs,clock})`; 1 réplica |
| Errores | `src/lib/errors/{codes,problem,action-error,correlation}.ts` | RFC 9457 + shape de Action |
| Keyring | `scripts/keyring-blob.mjs` | AES-256-GCM: `encodeKeyringBlob`/`decodeKeyringBlob`, `parseKeyringEnvValue`, env `PLAYNEX_DATA_KEYRING` |
| Tests | `tests/acceso/*`, `scripts/run-acceso-tests.mjs`, `scripts/pg-test-harness.mjs`, `scripts/pg-grants.test.mjs` | runner con `--experimental-strip-types` + stub `server-only`; harness `playnex_test` |
| Scripts | `package.json` | `test:keyring`, `test:pg`, `test:acceso`, `dbmate`, `sdd:arch`, `sdd:verify` |

### 1.4 Front actual (mocks, una sola fuente en `data/`)

| Superficie | Archivo | Estado |
|---|---|---|
| Confirmación de pedido `/pedido/[id]` | `src/app/(shop)/pedido/[id]/page.tsx` + `src/features/order-confirmation/*` | mock (`data/order-confirmation.ts`) |
| Credenciales entregadas | `credentials-section.tsx`, `credential-fields.tsx` (`{label,value}` + copiar) | presentacional, reutilizable |
| Pendiente manual | `manual-delivery-pending.tsx` ("menos de 24h") | copy hardcodeado |
| Detalle por ítem | `account-access-item.tsx` (acordeón) | presentacional |
| Admin entregas | `src/app/(admin)/admin/entregas-manuales/page.tsx` + `admin-entregas-view.tsx` | mock; `manual-delivery.ts` con umbral `12 h` |
| Admin soporte | `src/app/(admin)/admin/soporte/page.tsx` + `admin-soporte-view.tsx` | mock de **tickets**; `/admin/tickets` redirige |
| Ayuda de cuenta | `src/app/(cuenta)/cuenta/soporte-garantias/page.tsx` + `AccountSupport` | canales WhatsApp + "Chat en vivo" sin backend |

No hay `src/app/api/**` hoy. No existe backend de chat, ni consumidor de `order.release`, ni `ProviderFulfillmentPort`.

### 1.5 Lo que esta fase debe crear (desde cero)

- Consumidor `order.release` + tick dedicado.
- `ProviderFulfillmentPort` (interfaz) y su ausencia controlada (sin stub que finja entrega).
- Entrega `own_stock` (descifrar `payload_enc` → cifrar `content_enc`).
- Entrega manual admin + `audit_log`.
- Vista cliente de contenido entregado con autorización por dueño o token.
- Backend de chat (conversaciones, mensajes, token de invitado, rate limit, auto-cierre, reembolso como puerto).
- UI real cableada sobre los componentes existentes (sin cambiar lenguaje visual).

## 2. Flujos conectados (blast radius)

```mermaid
flowchart TD
  subgraph pagos [Pagos 0005]
    P1[TX confirm] -->|orders.paid| P2[job post_payment order.paid]
  end
  subgraph fraud [Antifraude 0006]
    P2 --> F1[fraud-tick]
    F1 -->|normal delay vencido approve| F2[job fulfillment order.release]
    F1 -->|reject| F3[cancelled + releaseStockForOrder + refund Pagos]
  end
  subgraph entrega [Entrega 0007 - esta fase]
    F2 --> E1[fulfillment-tick]
    E1 --> E2{por item}
    E2 -->|own_stock| E3[reserved a delivered]
    E2 -->|manual_chat| E4[awaiting_manual]
    E2 -->|provider_code topup| E5[ProviderFulfillmentPort]
    E3 --> E6[deliveries.content_enc]
    E4 --> E7[/admin/entregas-manuales]
    E7 --> E6
    E5 --> E6
    E6 --> E8[orders paid a fulfilling a completed]
    E2 -->|fallo| E9[item failed + needs_attention]
  end
  subgraph chat [Chat - esta fase]
    C1[cliente abre] --> C2[conversations]
    C2 --> C3[messages]
    C3 -->|refund| C4[PaymentRefundPort]
    C4 -->|refunds.conversation_id| R1[Pagos refund]
  end
  E6 --> V1[cliente: sesion duena o token]
  E9 --> A1[admin: fallos y awaiting_manual]
  C2 --> A2[admin: conversaciones]
```

**Consumidores externos que esta fase no edita:** `specs/pagos`, `specs/antifraude`, `specs/checkout`, `specs/catalogo`, `specs/acceso`.

## 3. Riesgo: ALTO

| Señal | Por qué |
|---|---|
| Entrega = fulfillment | Una entrega duplicada expone códigos dos veces; una pérdida deja al cliente sin producto |
| Secretos en reposo | `stock_units.payload_enc` → `deliveries.content_enc` (AES-256-GCM) |
| Dinero adyacente | Reembolsos se solicitan desde chat y se ejecutan en Pagos |
| Máquina de estados | `paid → fulfilling → completed` con `needs_attention`; toca columnas compartidas con vecinos |
| Exactly-once | `order.release` duplicado + reintentos de jobs + concurrencia de ticks |
| PII | `conversations.guest_email`, `messages.body` (credenciales en plano hoy) |
| Frontera de auth | Acceso de invitado por token a pedido y a chat (IDOR/BOLA) |

## 4. Nivel de tests actual (evidencia)

| Área | Hoy | Requerido por esta fase |
|---|---|---|
| Acceso (sesión, token, rate limit, errores) | **Nivel 3** (`tests/acceso/*`, mutation setup) | reutilizar |
| Keyring AES-GCM | **Nivel 3** (`scripts/keyring-blob.test.mjs`, `test:keyring`) | reutilizar como contrato |
| Front confirmación | smoke (`format-credentials.smoke.mjs`) | niveles 1–2 (render + authz del DTO) |
| Front admin entregas/soporte | smoke (`admin.smoke.mjs`) | niveles 1–2 |
| Entrega backend | **0** | **Nivel 3 + mutation** |
| Chat backend | **0** | **Nivel 3 + mutation** en authz/participante |

## 5. Contratos de vecinos (leídos; no se editan)

| Fase | Contrato |
|---|---|
| **Pagos** | Dueño de `paid`. `orders.paid` → job `post_payment/order.paid`. Reembolso: `user_id` ⇒ wallet BOB; invitado ⇒ `original_method` manual (la fase Pagos tiene `Q-GUEST-REFUND` abierta — esta spec la resuelve del lado chat como **manual**, ver reconciliaciones) |
| **Antifraude** | Emite `order.release` (unique consumidor = Entrega). Rechazo: `paid→cancelled`, libera stock vía puerto, ítems `cancelled`, refund Pagos. Cola admin antifraude **no** mezcla `fulfillment_status=failed` ni `needs_attention` |
| **Checkout** | Reserva `own_stock` (`reserved` + `reserved_until`), congela precio/moneda/FX, emite token de acceso del pedido. `0004` menciona "unique order_issue open" → posible solape de índice con chat (reconciliar) |
| **Catálogo / Admin** | Stock propio: Admin escribe `payload_enc` con envelope **D2** `{ v:1, fields:[{label,value}] }`. Entrega descifra/passthrough al envelope `kind:"stock"` y aplana en vista con `flattenForView` |
| **Cuenta** | Reusa descifrado + `flattenForView` exportado (server-only); no reimplementa aplanado |
| **Vemper** | Implementa el `ProviderFulfillmentPort` (contrato idéntico, dueño `0007`); ejecuta el intent `provider_orders` que Entrega inserta (HTTP fuera de TX) y llama `completeProviderDelivery` al `completed` |
| **Acceso** | `getSession`, `hashOpaqueToken`/`verifyOpaqueToken`, rate limit en memoria (1 réplica), error-contract |

## 6. Decisiones que esta fase debe cerrar (y justificar en design/STATUS)

1. **Tick dedicado vs compartido** → dedicado.
2. **`order.release` duplicado** → no-op idempotente por ítem + unique de entrega.
3. **Chat sobre pedido `completed`** → permitido para `order_issue` / `general`; `manual_request` solo en `awaiting_manual`.
4. **Stock `reserved` si el pedido se rechaza** → puerto `releaseStockForOrder` (lo invoca Antifraude) + liberación propia si un ítem `own_stock` falla.
5. **SSE vs polling** → ~~polling 5s con backoff (justificación numérica en design §9)~~ **SUPERADO (enmienda 1h, DEV):** no hay conversación libre ni mensajes; sin hilo no hay nada que sondear. Ver `design.md` §2.5 y §4 bis.

## 7. NO VERIFICADO (marcar como tarea; nunca dar por cierto)

| ID | Dato | Estado |
|---|---|---|
| `Q-KEYRING-KEY-SOURCE` | Origen en runtime de la clave AES-256 de 32 bytes. `.env.example` documenta `PLAYNEX_DATA_KEYRING` como **blob** (versión+nonce+ct+tag) y `scripts/keyring-blob.mjs` exige una clave externa; **ningún módulo de `src/` la carga o deriva** | **RESUELTA por diseño** (Unidad 0): cargador server-only único; `PLAYNEX_DATA_KEYRING` como **keyring con byte de versión de clave**, una clave por tienda, nunca en BD/logs. La clave real la aporta el usuario |
| `Q-STOCK-PAYLOAD-SHAPE` | Estructura JSON de `stock_units.payload_enc` | **CERRADA (vista)** — Admin D2 `{v:1,fields[]}`; Entrega: passthrough al almacenar + aplanado D2 en `flattenForView` |
| `Q-ENTREGA-FLATTEN-EXPORT` | Path exportable de `flattenForView` para Cuenta | **CERRADA** — `src/features/entrega/domain/content-envelope.ts` (`server-only`) |
| `Q-VEMPER-FULFILLMENT-API` | Endpoints, payloads, entrega de códigos y semántica de estado de Vemper | **NO VERIFICADO** |
| `Q-PROVIDER-SETTLEMENT` | Quién paga el costo al proveedor y cuándo; reintentos definitivos | **NO VERIFICADO** |
| `Q-CHECKOUT-ORDER-ISSUE-INDEX` | Si Checkout `0004` crea el índice "unique order_issue open" | **NO VERIFICADO** (coordinar en apply) |

## 8. Reconciliaciones detectadas (sin editar vecinos)

1. `specs/pagos` `Q-GUEST-REFUND` **ABIERTA** vs decisión cerrada del DEV para esta fase: **invitado ⇒ refund `original_method` manual**. El chat implementa esa política; Pagos debe alinear su servicio.
2. `specs/checkout/design.md` menciona "unique order_issue open". Si `0004` lo crea, `0007` no debe duplicarlo; se usará `CREATE UNIQUE INDEX IF NOT EXISTS` y se verifica en apply.
3. `sdd.paths.json` no incluye `**/features/entrega/**` ni `**/features/chat/**`. Sí incluye `db/migrations/**` y `**/app/api/v*/**`, así que el gate ya se dispara por la migración y las rutas; agregar las dos señales es tarea de apply (no se edita config en SOLO SPECS).

## Propiedades del cambio

- **Aditivo, cero destructivo.** `0007_entrega_chat.sql` solo agrega columnas, índices y **una** función; no crea tablas (el modelo vive en `0001`), no borra filas y no toca `0001`/`0002` ni `schema.sql` canónico (AC-M1).
- **Módulos nuevos, no modificados.** `src/features/entrega/**` y `src/features/chat/**` **no existen hoy** (verificado: 0 archivos en el árbol). `src/lib/crypto/` tampoco existe: `data-keyring.ts` es nuevo (U0).
- **Consume infra de Acceso sin modificarla:** `getSession` (`src/lib/session/get-session.ts`), `hashOpaqueToken`/`verifyOpaqueToken` (`src/lib/tokens/opaque-token.ts`), rate limit, error-contract.
- **Un solo insumo de vecinos: el job `fulfillment/order.release`.** Payload verificado en `src/features/antifraud/data/jobs.ts:40-45` → `{ orderId, paymentId, releasedAt, via }`. Entrega no edita Antifraude, Pagos, Checkout ni Catálogo.
- **Headers HTTP fuera de alcance.** `Referrer-Policy: no-referrer` + `Cache-Control: no-store` de `/pedido/:path*` los emite `src/proxy.ts` de Storefront (enmienda 3); Entrega **no** toca `next.config.ts` ni agrega middleware propio (AC-S9).
- **Contratos sin implementación activa → fallo tipado, nunca simulación.** `ProviderFulfillmentPort` (Vemper) y `PaymentRefundPort` (Pagos) son puertos: sin adapter, `PROVIDER_PORT_UNAVAILABLE` y decisión de refund bloqueada; prohibido fingir entrega o acreditar desde el chat.
- **`citext` disponible** en la BD para el contacto de soporte (`db/migrations/0001_baseline.sql:32`).
- **`messages` queda sin uso:** existe en `0001`, no se borra, y esta fase no la lee, no la escribe y no le otorga grants.

## Memoria previa consultada

- `mem_search` (engram, proyecto `playnexstore`), query `"entrega chat fulfillment order.release 0007 keyring"` → **0 resultados** (2026-12-08, sesión de apply). No hay memoria previa que contradiga al repo.
- La sesión de SOLO SPECS original corrió **sin `mem_*`** por pedido explícito (ver §0). Fuente de verdad: `specs/entrega-chat/{spec,design,tasks}.md`, `db/migrations/`, `src/` y `schema.sql` canónico.
- Contrato de `order.release` reconfirmado contra el **código**, no contra memoria: `src/features/antifraud/data/jobs.ts:40-45`.

## Blast radius (codegraph)

`codegraph impact` / `codegraph explore` sobre los símbolos que esta fase **lee o hereda** (ninguno se modifica):

| Símbolo | Símbolos afectados | Evidencia |
|---|---|---|
| `releaseStockForOrder` | 13 | `src/features/checkout/lib/stock.ts:61`; `antifraud/application/reject-hold.ts:38`; `antifraud/admin/commands.ts:147`; `checkout/lib/expire-order.ts:14,44`; `tests/checkout/expire-order.test.ts`; `tests/pagos/confirm-race.test.ts` |
| `enqueueFraudJob` | 19 | `antifraud/data/jobs.ts:16`; `approve-hold.ts:24`; `admin/commands.ts:147`; `process-delay.ts:27`; `fraud-tick.ts:150`; `tests/antifraud/process-delay.test.ts` |
| `createRefund` | 6 | `payments/lib/refunds.ts:24`; `antifraud/application/reject-hold.ts:38`; `antifraud/admin/commands.ts:147`; `tests/pagos/refunds.test.ts` |
| `flattenForView` | 0 | **no existe** todavía; se crea en U2 (`entrega/domain/content-envelope.ts`) |

- **Riesgo de adyacencia:** `reject-hold.ts:38` y `fraudAdminCommands:147` tocan **stock y reembolsos**. Esta fase no los edita, pero un cambio de contrato en `createRefund`/`releaseStockForOrder` los rompe; por eso el reembolso entra por `PaymentRefundPort` propio y `requestRefund` **no** reutiliza `createRefund` (AC-C10).
- **Precedente de ruta de tick:** `src/app/api/internal/jobs/fraud-tick/route.ts` (Bearer + advisory lock). Se sigue el patrón, no se reimplementa distinto.

## 9. Evidencia de comandos (esta sesión)

- `git status --short` → solo `schema.sql` / `notes.md` modificados por fuera (no se tocan).
- `ls specs/` → no existía `entrega-chat/`.
- `ls db/migrations/` → `0001_baseline.sql`, `0002_sessions.sql`.
- `grep -r "payload_enc|content_enc|keyring|advisory"` en `src/` → **0 coincidencias** (nada implementado).
- `grep -r "PLAYNEX_DATA_KEYRING"` → solo `.env.example`, `specs/base/*`, `scripts/keyring-blob.*`.

---

📚 Referencias cargadas: `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc` (sin `mem_*` por pedido), `jobs-scheduling.md`, `database/SKILL.md`, `error-contract/SKILL.md`, `mutation-testing/SKILL.md`, `test-infra` (señal), `nextjs-reference` (rol por archivo), `frontend-layers.mdc`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
