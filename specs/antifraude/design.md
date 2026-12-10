# Design — Antifraude (nivel A + nivel B)

> Feature: `antifraude` · Fecha: 2026-12-03 (enmienda)  
> Spec: `specs/antifraude/spec.md` · Explore: `explore.md` · Nivel B: `nivel-b.md` (ACTIVO)  
> **🔔 Checkpoint aprobación DEV: APROBADO** (sello 2026-12-09, autorización explícita del DEV a este agente)  
> Propose embebido (§Enfoque). Gate **sellado 2026-12-09**.  
> **Enmienda «reembolso por ítem» + purga por DB (2026-12-09, decisión DEV — vinculante).** (1) **Reject-hold:** reembolsa **todos los ítems no reembolsados** vía `createRefund` (comportamiento definido en Pagos, AC-R-21/22 de `specs/pagos-reembolsos`; este design **no** cambia el flujo TX de AC-A3 — la firma `createRefund(db: PoolClient, …)` queda igual). (2) **Purga con ventana por DB:** migración **`0012_fraud_settings_purge_window.sql`** agrega `fraud_settings.purge_window_days` (seed `NULL` ⇒ purga saltada, fail-closed); `fraud-tick/route.ts` **elimina** `purgeDaysFromEnv()` (`route.ts:19-23`) y `.env.example` pierde `ANTIFRAUD_PURGE_DAYS` (AC-A6/AC-A7/AC-P3/AC-TCK1); knob editable en settings Admin, expuesto en CFG (AC-CFG-7 admin). Unidad **APPLY-A2** en `tasks.md`. Sello previo `5ef46ef42cb4` invalidado (re-sello DEV).
>
> **Enmienda «cierre de huecos» (2026-12-10, SOLO SPECS):** (1) adapter del puerto **`OrderReleasePort`** de Pagos (`domain/is-released.ts` + `adapters/order-release-port.ts`) que responde `isReleasedForRefund` (AC-A9). (2) `rejectHold` con ítem que ya tiene solicitud activa: **DP-1 CERRADA** — reutiliza la fila (`requested`⇒`done` + ledger; `approved`⇒`done` sin ledger; `done`⇒no-op) con lock `orders → refunds` (§TX-Reject). (3) Settings: un control por **cada columna editable** de `fraud_settings` (AC-A5 ↔ AC-CFG-7). Sello previo invalidado; **a sellar por el DEV**.

---

## Enfoque

| Opción | Descripción | Por qué |
|---|---|---|
| **A — Gate post-pago + capas B (elegida)** | Consumir `order.paid`; puntaje puro; demora/retención; emitir `order.release`; cola admin; controles B en bordes; tick dedicado | Cumple “no entregar antes”; alinea Vemper hold + capas 1–2; evita gap Virtumall |
| B — Score solo en checkout | Flags al crear pedido | Dinero aún no capturado; señales de pago incompletas |
| C — Mezclar en `needs_attention` / ítems failed | Una sola cola ops | Gap Virtumall |
| D — Extender tick Pagos | Un solo endpoint tick | Rompe contrato Pagos (“no consume `post_payment`”) |

**Escalonado (riesgo ALTO):**  
1) migración `0006` A+B + puntaje/controles puros + tests  
2) gate worker + decisiones append-only + fail-closed  
3) delay job  
4) bordes B (puertos Acceso/Checkout)  
5) admin cola + reject→refund + listas  
6) settings admin A+B  
7) DTO cliente  
8) `fraud-tick` + purga  
9) Stryker  

Rollback = revertir unidad; dump antes de cualquier down con datos.

---

## Contratos con otras fases

| Fase | Contrato |
|---|---|
| **Pagos** | Emite `order.paid` en `post_payment` (interfaz estable). Antifraude **consume**. Reject llama TX-Refund / `original_method`. Tick Pagos **no** se toca. **Cierre 2026-12-10:** Antifraude **implementa** `OrderReleasePort` de Pagos (`isReleasedForRefund`, AC-A9); Pagos lo inyecta en `requestRefund` como compuerta (`REFUND_ORDER_NOT_RELEASED`). |
| **Checkout** | Puerto `releaseStockForOrder` en reject. Puerto `assertCheckoutAllowed` (B) antes de create. Checkout `0004` crea y congela **`orders.fx_rate_to_bob`** (NOT NULL, también en pedidos BOB). Expire **no** toca `paid`. |
| **Entrega** | Único consumidor de `order.release`. Diferido #1. |
| **Acceso** | `getSession`, rate-limit, errors/codes, pool/TX. Puertos `assertRegistrationAllowed` / `assertLoginAllowed` en apply (no reescribir `specs/acceso/`). |
| **Catálogo** | Contrato freeze: `orders.total` + `orders.currency` + **`orders.fx_rate_to_bob`**. Antifraude **lee la tasa del pedido**, no redefine precios ni columnas Catálogo. |

### `OrderReleasePort` — implementación de Antifraude (AC-A9, cierre 2026-12-10)

```ts
// Declarada por Pagos: src/features/payments/ports/order-release-port.ts
export type OrderReleasePort = {
  /** ¿El pedido tiene una decisión efectiva que permite reembolsar? (lee con el PoolClient de la TX) */
  isReleasedForRefund(db: PoolClient, orderId: string): Promise<boolean>;
};

// Implementación: src/features/antifraud/domain/is-released.ts (puro)
export function isReleasedForRefund(input: {
  kind: FraudDecisionKind | null;   // última fila por created_at DESC, id DESC
  outcome: FraudOutcome | null;
}): boolean {
  if (input.kind === null) return false;                    // sin evaluación
  if (input.kind === 'approved' || input.kind === 'delay_released') return true;
  if (input.kind === 'skipped') return true;                // evaluación saltada = normal
  if (input.kind === 'assessment' && input.outcome === 'normal') return true;
  return false;                                             // demora | retencion | assessment_failed | rejected
}

// Adapter: src/features/antifraud/adapters/order-release-port.ts (server-only)
// SELECT kind, outcome FROM fraud_decisions WHERE order_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1
```

- **Read-only**: no inserta decisiones, no encola jobs, no toca `orders.status`.
- **Una sola fuente de verdad:** la regla vive en `domain/is-released.ts` de Antifraude; Pagos la consume vía el puerto. Un test unitario de Pagos usa un stub del puerto, no una copia de la regla.
- **Ciclo**: Antifraude importa el **tipo** de Pagos; Pagos **no** importa Antifraude. El composition root cablea el adapter.

---

## Capas (Next App Router)

```
src/features/antifraud/
  domain/
    score.ts                 # puro: assessFraudScore
    decide.ts                # puro: decideOutcome (+ hardOverride B)
    edge-checks.ts           # puro: ipBlocked, domainBlocked, multiAccountCap, fingerprintCap
    is-released.ts           # puro: isReleasedForRefund (AC-A9, cierre 2026-12-10)
    types.ts
  application/
    assess-order.ts
    process-order-paid.ts
    process-delay.ts
    approve-hold.ts
    reject-hold.ts
    update-settings.ts
    assert-registration-allowed.ts
    assert-login-allowed.ts
    assert-checkout-allowed.ts
    register-fingerprint.ts
    purge-operational.ts
    admin-blocked-ips.ts
    admin-blocked-domains.ts
  data/
    fraud-settings.ts
    fraud-decisions.ts
    order-signals.ts
    blocked-ips.ts
    blocked-domains.ts
    registration-ip-observations.ts
    user-device-fingerprints.ts
    checkout-device-context.ts
    antifraud-events.ts
    jobs.ts
  ports/
    refund-port.ts
    stock-release-port.ts
  adapters/
    order-release-port.ts    # implementa OrderReleasePort de Pagos (AC-A9, cierre 2026-12-10)
app/api/internal/jobs/fraud-tick/route.ts
app/admin/…/fraud-*/          # cola, settings, listas
```

Dependencias hacia adentro: UI/actions → application → domain | data. Domain **sin** `pg`/`next`.

**Regla del adapter (cierre 2026-12-10):** Antifraude **implementa** la interfaz `OrderReleasePort` que **declara** Pagos (`src/features/payments/ports/order-release-port.ts`). Antifraude importa **solo el tipo** de la interfaz; Pagos no importa Antifraude. El cableado concreto (el adapter) vive en Antifraude y se inyecta desde el composition root de Pagos, así no hay ciclo `antifraud → payments` (`no-circular`).

---

## Dominio puro

```ts
type FraudSignalCode =
  | 'HIGH_VALUE'
  | 'MANUAL_REVIEW_AMOUNT'
  | 'NEW_ACCOUNT_OR_EMAIL'
  | 'FIRST_PURCHASE'
  | 'BURST_ORDERS'
  | 'CRYPTO_PAYMENT'
  | 'IP_BLOCKED'
  | 'DISPOSABLE_EMAIL'
  | 'MULTI_ACCOUNT_IP'
  | 'MULTI_ACCOUNT_FINGERPRINT'
  | 'ASSESSMENT_FAILED'
  | 'CURRENCY_RATE_MISSING'
  | 'SKIPPED';

type FraudSignals = {
  amountBob: string;
  paymentMethod: 'binance_pay' | 'qr_bob' | 'wallet' | string;
  accountAgeHours: number | null;
  priorPaidLikeCount: number;
  recentOrdersInWindow: number;
  hardHold: boolean; // hit B en gate
  hardHoldCodes: FraudSignalCode[];
};

type FraudSettingsSnapshot = {
  enabled: boolean;
  highValueThresholdBob: string | null;
  manualReviewThresholdBob: string | null;
  delayMinutes: number;
  scoreDelayAt: number;
  scoreHoldAt: number;
  points: {
    highValue: number;
    manualReview: number;
    newAccount: number;
    firstPurchase: number;
    burst: number;
    crypto: number;
    // knobs B opcionales — default 0 (no inventar puntos)
    ipBlocked: number;
    disposableEmail: number;
    multiAccount: number;
  };
  newAccountMaxHours: number;
  burstWindowMinutes: number;
  burstCount: number;
  // Nivel B
  blockIpEnabled: boolean;
  blockDisposableEmailEnabled: boolean;
  multiAccountEnabled: boolean;
  fingerprintEnabled: boolean;
  maxAccountsPerIp24h: number;      // default 3
  maxAccountsPerFingerprint: number; // default 1
  multiAccountWindowHours: number;   // default 24
};

type Outcome = 'normal' | 'demora' | 'retencion';
```

**Reglas `decideOutcome`:**  
1. Caller marca skip (`enabled=false`) → `normal` (sin hard hold).  
2. Si `hardHold` → `retencion`.  
3. Si `manualReviewThresholdBob` set y `amountBob >=` → `retencion`.  
4. Si `score >= scoreHoldAt` → `retencion`.  
5. Si `score >= scoreDelayAt` && `delayMinutes > 0` → `demora`.  
6. Else `normal`.

Conversión: `toBob(amount, currency, frozenRate)` puro; BOB→rate `1`; USD→`frozenRate` del pedido. Sin rate → no inventar (caller fail-closed).

---

## Armado de señales (application)

| Campo | Guest | Customer/Reseller |
|---|---|---|
| email key | `orders.guest_email` | `users.email` |
| age | now − MIN(created_at) orders by email | now − `users.created_at` |
| priorPaidLike | count same email status∈paid\|fulfilling\|completed AND id≠current | user_id **OR** guest_email=user.email |
| recent | ventana, status≠expired | igual |
| amountBob | convert(payload.amount, payload.currency, **orders.fx_rate_to_bob**) | igual |
| method | `payments.method_code` | igual |
| hardHold | IP listada / dominio listado / fingerprint over cap (contexto order) | igual |

**Tasa:** leer **`orders.fx_rate_to_bob`** del pedido (columna que Checkout `0004` crea y congela siempre, también en BOB). **No** `SELECT` último `exchange_rates`. **No** `payments.rate_to_bob` para umbrales. Ausente o no positiva → `CURRENCY_RATE_MISSING` → fail-closed.

---

## Nivel B — puertos de borde

### `assertRegistrationAllowed({ email, ip, fingerprintHeader })`

Orden: (si toggle) IP → dominio → multi-IP → fingerprint cap → registrar observación IP + fingerprint.  
Fallo I/O → reject + alerta.  
OK → void. Deny → `ACCESS_NOT_ALLOWED` + evento append-only (code interno).

### `assertLoginAllowed({ userId, ip, fingerprintHeader })`

IP blacklist + fingerprint (upsert seen). Sin revalidar dominio. Multi-IP **no**. Fail-closed I/O.

### `assertCheckoutAllowed({ buyerType, email?, userId?, ip, fingerprintHeader })`

- Guest: IP + dominio + fingerprint (tope cuentas / header required si toggle on). Persistir `checkout_device_context` al crear order (Checkout llama y luego create).  
- Cuenta: IP (+ fingerprint opcional no tope-bloqueo).  
Fail-closed I/O.

Fingerprint: normalizar header → validate allowlist → `sha256` hex. Nunca confiar solo en el valor cliente.

---

## Persistencia (migración `0006_antifraude.sql`)

### `fraud_settings` (singleton)

```sql
CREATE TABLE fraud_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  high_value_threshold_bob numeric(14,2)
    CHECK (high_value_threshold_bob IS NULL OR high_value_threshold_bob >= 0),
  manual_review_threshold_bob numeric(14,2)
    CHECK (manual_review_threshold_bob IS NULL OR manual_review_threshold_bob >= 0),
  delay_minutes integer NOT NULL DEFAULT 30
    CHECK (delay_minutes >= 0 AND delay_minutes <= 1440),
  score_delay_at integer NOT NULL DEFAULT 31 CHECK (score_delay_at >= 0),
  score_hold_at integer NOT NULL DEFAULT 51 CHECK (score_hold_at >= 0),
  points_high_value integer NOT NULL DEFAULT 30,
  points_manual_review integer NOT NULL DEFAULT 20,
  points_new_account integer NOT NULL DEFAULT 20,
  points_first_purchase integer NOT NULL DEFAULT 10,
  points_burst integer NOT NULL DEFAULT 15,
  points_crypto integer NOT NULL DEFAULT 5,
  points_ip_blocked integer NOT NULL DEFAULT 0,
  points_disposable_email integer NOT NULL DEFAULT 0,
  points_multi_account integer NOT NULL DEFAULT 0,
  new_account_max_hours integer NOT NULL DEFAULT 24 CHECK (new_account_max_hours > 0),
  burst_window_minutes integer NOT NULL DEFAULT 60 CHECK (burst_window_minutes > 0),
  burst_count integer NOT NULL DEFAULT 3 CHECK (burst_count > 0),
  purge_window_days integer
    CHECK (purge_window_days IS NULL OR purge_window_days > 0),  -- enmienda 2026-12-09 (migración `0012`): ventana de la purga; seed NULL ⇒ purga no corre; NUNCA env (AC-A6/AC-P3)
  -- Nivel B
  block_ip_enabled boolean NOT NULL DEFAULT false,
  block_disposable_email_enabled boolean NOT NULL DEFAULT false,
  multi_account_enabled boolean NOT NULL DEFAULT false,
  fingerprint_enabled boolean NOT NULL DEFAULT false,
  max_accounts_per_ip_24h integer NOT NULL DEFAULT 3 CHECK (max_accounts_per_ip_24h > 0),
  max_accounts_per_fingerprint integer NOT NULL DEFAULT 1 CHECK (max_accounts_per_fingerprint > 0),
  multi_account_window_hours integer NOT NULL DEFAULT 24 CHECK (multi_account_window_hours > 0),
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_fraud_bands CHECK (score_hold_at >= score_delay_at),
  CONSTRAINT ck_fraud_enable_thresholds CHECK (
    enabled = false OR (
      high_value_threshold_bob IS NOT NULL
      AND manual_review_threshold_bob IS NOT NULL
      AND manual_review_threshold_bob >= high_value_threshold_bob
    )
  )
);
INSERT INTO fraud_settings DEFAULT VALUES;
```

**Pantalla de settings (AC-A5, cierre 2026-12-10):** el formulario de Antifraude **no** ofrece campos sueltos: recorre el inventario de **columnas editables** (`enabled`, `high_value_threshold_bob`, `manual_review_threshold_bob`, `delay_minutes`, `score_delay_at`, `score_hold_at`, los 9 `points_*`, `new_account_max_hours`, `burst_window_minutes`, `burst_count`, `purge_window_days`, `block_ip_enabled`, `block_disposable_email_enabled`, `multi_account_enabled`, `fingerprint_enabled`, `max_accounts_per_ip_24h`, `max_accounts_per_fingerprint`, `multi_account_window_hours`) y renderiza **un control por columna** con el texto derivado de su `CHECK` (p. ej. `delay_minutes` = “minutos (0–1440)”; `max_accounts_per_fingerprint` = “solo aplica con huella activa”). `id`/`updated_by`/`updated_at` nunca vienen del cliente. Test de contrato por `information_schema.columns` (columna editable sin control ⇒ falla), espejo de AC-CFG-7 de `specs/admin`. Ningún umbral por env.

### `fraud_decisions` (append-only)

Igual núcleo A + codes B en `signal_codes`. Campos: order_id, payment_id, kind, outcome, score, signal_codes, amount_bob, currency, amount_original, fx_rate_to_bob, settings_snapshot, actor_*, reason, created_at.  
Kinds: `assessment|skipped|delay_released|approved|rejected|assessment_failed`.  
Trigger `forbid_mutation`. Índices order + open hold/delay.

**Idempotencia en base (AC-G4):** índice único parcial sobre `order_id` para filas **terminales** (p. ej. `WHERE kind IN ('skipped','approved','rejected','assessment_failed','delay_released') OR (kind='assessment' AND outcome IN ('normal','demora','retencion'))` — exact predicate en apply; una decisión terminal viva por pedido).  
`approve` / `reject` / `delay-release`: `SELECT … FROM orders WHERE id=$1 FOR UPDATE` **antes** de mutar.  
**No** confiar en `uq_jobs_dedup` (solo `pending`/`processing`).

### Tablas nivel B

```sql
CREATE TABLE antifraud_blocked_ips (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  ip inet NOT NULL UNIQUE,
  reason text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE antifraud_blocked_domains (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  domain citext NOT NULL UNIQUE,
  reason text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Operativa: purgable
CREATE TABLE registration_ip_observations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  ip inet NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_reg_ip_obs_ip_time ON registration_ip_observations (ip, created_at DESC);

CREATE TABLE user_device_fingerprints (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  fingerprint_hash char(64) NOT NULL, -- sha256 hex
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, fingerprint_hash)
);
CREATE INDEX ix_udf_hash ON user_device_fingerprints (fingerprint_hash);

CREATE TABLE checkout_device_context (
  order_id uuid PRIMARY KEY REFERENCES orders(id),
  fingerprint_hash char(64),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Append-only eventos de bloqueo borde
CREATE TABLE antifraud_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL,
  signal_code text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('system', 'user')),
  actor_user_id uuid REFERENCES users(id),
  meta jsonb NOT NULL DEFAULT '{}', -- sin email/IP/hash crudos; ids ok
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_antifraud_events_append_only
  BEFORE UPDATE OR DELETE ON antifraud_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
```

Grants app:  
- `fraud_decisions`, `antifraud_events`: SELECT/INSERT; **REVOKE DELETE**.  
- `fraud_settings`: SELECT/UPDATE.  
- Listas: SELECT/INSERT/UPDATE/DELETE (CRUD admin; dump si agente).  
- Operativas (`registration_ip_observations`, `user_device_fingerprints`, `checkout_device_context`): SELECT/INSERT/UPDATE + **DELETE** explícito para purga.  

Índice `guest_email` en orders: `CREATE INDEX IF NOT EXISTS` si Checkout `0004` aún no lo creó.

**No** columnas fraude en `orders`. **No** nuevos valores en CHECK `orders.status`.

---

## Jobs

### Entrada (Pagos — interfaz estable)

```json
{
  "queue": "post_payment",
  "type": "order.paid",
  "dedup_key": "order.paid:<orderId>",
  "payload": {
    "orderId": "<uuid>",
    "paymentId": "<uuid>",
    "paidAt": "<ISO-8601 UTC>",
    "currency": "BOB|USD",
    "amount": "<numeric string>"
  }
}
```

### Salidas

```json
{
  "queue": "fulfillment",
  "type": "order.release",
  "dedup_key": "order.release:<orderId>",
  "payload": { "orderId": "<uuid>", "paymentId": "<uuid>", "releasedAt": "<ISO UTC>", "via": "normal|delay|approve" }
}
```

```json
{
  "queue": "fraud",
  "type": "fraud.delay",
  "dedup_key": "fraud.delay:<orderId>",
  "run_at": "<paidAt + delayMinutes>",
  "payload": { "orderId": "<uuid>", "paymentId": "<uuid>", "decisionId": "<id>" }
}
```

### Tick dedicado

`POST /api/internal/jobs/fraud-tick`  
- Auth: `Authorization: Bearer <CRON_SECRET>` timingSafeEqual.  
- Advisory lock propio (namespace distinto al tick Pagos).  
- Procesa: `post_payment` / `order.paid`, `fraud` / `fraud.delay`, purga operativa. **Ventana de la purga** leída de `fraud_settings.purge_window_days` (seed `NULL` ⇒ purga saltada con log; **nunca** `process.env` — enmienda 2026-12-09, AC-TCK1). 
- **No** consume `fulfillment`.  
- Presupuesto: ≤20 queries, ≤30 s, lote acotado.  
- Observabilidad: inicio/fin/duración/ítems/`correlationId` + heartbeat.  
- Vacío: una query + return.

**Motivo (jobs-scheduling):** encolado nivel 0 en TX paid; drenaje nivel 2 SKIP LOCKED. Pagos ya fija que su `/jobs/tick` no consume `post_payment`. Extenderlo sería cambio de contrato ajeno y mezclaría expire/poll con señales. Cron Dokploy = diferido ops.

```mermaid
flowchart TD
  paid[Pagos TX paid] -->|job order.paid| postQ[post_payment]
  postQ --> fraudTick[fraud-tick]
  fraudTick --> gate[processOrderPaid]
  gate -->|normal o skipped| rel[order.release]
  gate -->|demora| delayJob[fraud.delay]
  gate -->|retencion| hold[espera admin]
  delayJob -->|vence via fraud-tick| rel
  hold -->|approve| rel
  hold -->|reject| refund[Pagos refund + cancel]
  edge[registro login checkout] -->|hit B| deny[ACCESS_NOT_ALLOWED]
  edge -->|OK| continueFlow[flujo normal]
  rel --> entrega[Entrega diferida]
```

---

## Transacciones

### TX-Assess (worker order.paid)

1. Lock order (`paid`).  
2. Si terminal fraud o `order.release` pending/done → no-op.  
3. Settings; `enabled=false` → skipped + release.  
4. Señales + tasa congelada + hardHold B; fallo/timeout/tasa ausente → throw (retry) / max → `assessment_failed` + retencion + audit/log alerta.  
5. score + decide.  
6. Insert assessment.  
7. Enqueue release **o** fraud.delay **o** nada.  
8. COMMIT. Sin HTTP.

### TX-DelayRelease

Solo si última abierta = demora (no `assessment_failed`). Insert `delay_released` + enqueue release. No-op si rejected/approved/failed.

### TX-Approve / TX-Reject

`FOR UPDATE` del pedido (AC-G4). approve→release; reject→cancel+stock+refund Pagos+cancel delay; audit; idempotente.

**Reject atómico (AC-A3):** puerto Pagos `createRefund(db: PoolClient, {orderId, paymentId, requestedBy})` **acepta la TX del llamador** → toda la saga reject en **una** TX compartida.  
Refund: **user** → wallet BOB (USD con `orders.fx_rate_to_bob`); **guest** → `original_method` manual (sin ledger) + alerta admin.  
Si el puerto dejara de aceptar TX → saga con estados explícitos + reintento (no aplica con la firma actual).

**Ítem con solicitud activa — DP-1 cerrada (decisión DEV 2026-12-10):** antes de reembolsar, la TX toma los locks en orden fijo `orders → refunds` (`SELECT … FROM orders WHERE id=$1 FOR UPDATE`, luego `SELECT … FROM refunds WHERE order_item_id = ANY($items) AND status IN ('requested','approved','done') FOR UPDATE`) y, por cada `order_item`:
1. **sin** fila de refund ⇒ `createRefund` inserta `done` (comportamiento vigente, AC-R-22);
2. con `requested` ⇒ **reutiliza** la fila (`status='done'`, `processed_at=now()`; ledger `refund_credit` con `idempotency_key='refund:<id>'` si el pedido tiene usuario), **sin** insertar otra;
3. con `approved` ⇒ `status='done'`, `processed_at=now()`, **sin** ledger (la devolución manual ya se coordinó; no se acredita dos veces);
4. con `done` ⇒ no-op.
Cada transición escribe `audit_log` `refund.done` con `actor_type='system'` y encola `refund:<id>:done` en la misma TX. Exento del tope por solicitud. El orden `orders → refunds` es el mismo que usan `approve`/`reject`/`adminMarkRefundDone` (DP-4 cerrada) para no generar deadlock.

### Stock en demora/retención (D-STOCK-PAID cerrado)

AC-G5 exige `reserved` intacto mientras `paid` en demora/retención.  
**Cerrado 2026-12-07:** `releaseStockForOrder` filtra `orders.status IN ('expired','cancelled')`; `expireOrder` solo `pending_payment`; sweep sobre `paid` + TTL vencido no libera (`expire-paid-sweep.test.ts`).  
`ck_stock_reserved_ttl` impide `reserved_until=NULL` con status `reserved` — no se toca el CHECK ni se usa infinity.

### Purga operativa (fraud-tick)

DELETE lote:  
- `registration_ip_observations` con `created_at` &lt; now − window.  
- `user_device_fingerprints` join users soft-deleted.  
- `checkout_device_context` si order tiene decisión terminal **o** status expire/cancel sin decisión.  

Dump si el **agente** ejecuta delete destructivo manual; el job de purga es retenición operativa documentada (como `jobs`).

---

## API / Actions

| Superficie | Auth | Notas |
|---|---|---|
| Admin review-queue | admin + RL | delay\|hold |
| Admin approve/reject | admin + RL | |
| Admin GET/PUT settings | admin + RL | knobs A+B |
| Admin CRUD blocked IPs/domains | admin + RL | |
| Admin multi-account signals / ip-groups | admin | allowlist |
| `fraud-tick` | CRON_SECRET | |
| Puertos B | llamados desde Acceso/Checkout server-only | sin endpoint público de score |

Errores: `FRAUD_SETTINGS_INVALID`, `FRAUD_NOT_IN_HOLD`, `FRAUD_ALREADY_RESOLVED`, `FRAUD_REASON_REQUIRED`, `CURRENCY_RATE_MISSING`, `ACCESS_NOT_ALLOWED`.  
RFC 9457 en routes; Actions `{ code, correlationId }`. Texto = catálogo cliente.

Comprador: **cero** endpoints que expongan score/razones/hash.

---

## UI

### Admin

- Cola Demora / Retención (incl. assessment_failed).  
- Settings: todos knobs A+B.  
- CRUD IPs / dominios.  
- Señales multi-cuenta / IP groups.  
- Tokens-only.

### Cliente

- «Procesando» en paid+hold/delay.  
- Errores borde: mensaje genérico vía `ACCESS_NOT_ALLOWED`.  
- Fingerprint: script cliente solo si toggle productivamente on (apply verifica paquete).

---

## PII / data-safety

| Guarda | No guarda / no expone |
|---|---|
| order_id, payment_id, codes, score, amount_bob, fx congelada, settings_snapshot | email, IP, UA, fingerprint crudo en decisions/events |
| hash fingerprint en tablas operativas | hash en DTO cliente |
| audit actor admin + IP admin | email/IP comprador en before/after |

Retención: ver Must #15. Go-live backup 7–14 d intacto.

---

## Seguridad situacional

| Señal | Control |
|---|---|
| Admin mutations | Authz + RL + audit |
| Bordes auth/checkout | RL Acceso + fail-closed listas |
| Tick | Bearer secret constant-time + lock |
| Fingerprint header | Allowlist + hash servidor |
| Config | Validación frontera + CHECK BD |
| Cliente | Allowlist DTO |
| Reject → dinero | Idempotencia refund Pagos |
| Jobs | dedup_key unique pending/processing |

---

## Testing / mutation

**Mutate set:** `domain/score.ts`, `domain/decide.ts`, `domain/edge-checks.ts` (+ `toBob`).  
**Integración:** TX-Assess fail-closed, delay vs approve, assessment_failed no auto-release, reject ledger, settings, DTO, append-only, tick lock, purga, bordes B.  
Harness: `playnex_test` gated. Stryker: OK `package.json` en apply (P6).  
**Mutantes:** «vivo = ❌» solo sobrevivientes **reales**; equivalentes → justificación por mutante en STATUS/recibo (patrón Pagos U8).

---

## Go-live / aviso admin

Producción exige `fraud_settings.enabled=true` + umbrales de monto cargados.  
Mientras `enabled=false`: banner/aviso admin (mismo patrón UX que `FX_RATE_MISSING`).

---

## Fingerprint dependencia (APPLY-B)

`@fingerprintjs/fingerprintjs` — **verificado 2026-12-07**:
- Licencia MIT (v5+): https://github.com/fingerprintjs/fingerprintjs/blob/master/docs/licensing.md
- LICENSE: https://github.com/fingerprintjs/fingerprintjs/blob/master/LICENSE
- API: `FingerprintJS.load({ monitoring: false })` → `get()` → `visitorId` — https://github.com/fingerprintjs/fingerprintjs/blob/master/docs/api.md  

Install solo en APPLY-B; specs **no** tocan `package.json` ni fijan versión.

---

📚 Referencias cargadas: [constitution-fases/codigo, spec/explore antifraude, specs/pagos evento, jobs-scheduling, data-safety, error-contract, security, mutation-testing, nextjs rol-por-archivo, database SKILL]
