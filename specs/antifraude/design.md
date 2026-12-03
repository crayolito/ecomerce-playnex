# Design — Antifraude (nivel A)

> Feature: `antifraude` · Fecha: 2026-12-03  
> Spec: `specs/antifraude/spec.md` · Explore: `explore.md`  
> **🔔 Checkpoint aprobación DEV: PENDIENTE**  
> Propose embebido (§Enfoque). Nivel B: `nivel-b.md` (no implementable aquí).

---

## Enfoque

| Opción | Descripción | Por qué no / sí |
|---|---|---|
| **A — Gate post-pago (elegida)** | Consumir `order.paid`; puntaje puro; demora/retención; emitir `order.release`; cola admin separada; config BD | Cumple “no entregar antes”; alinea Vemper hold + evita gap Virtumall |
| B — Score en checkout | Persistir flags al crear pedido | Dinero aún no capturado; señales de pago incompletas; patrón Virtumall |
| C — Mezclar en `needs_attention` / ítems failed | Una sola cola ops | Gap conocido Virtumall; contaminaría Pagos/Entrega |

**Escalonado (riesgo ALTO):**  
1) migración + puntaje puro + tests  
2) gate worker + decisiones append-only  
3) delay job  
4) admin cola + reject→refund  
5) settings admin  
6) DTO cliente «Procesando»  
7) Stryker  
Rollback = revertir unidad; dump antes de cualquier down con datos.

---

## Contratos con otras fases

| Fase | Contrato |
|---|---|
| **Pagos** | Emite `order.paid` en `post_payment` (interfaz estable). Antifraude **consume**. Reject llama TX-Refund / path `original_method` existente. |
| **Checkout** | Puerto `releaseStockForOrder` en reject. Expire **no** toca `paid`. |
| **Entrega** | Único consumidor de `order.release`. Diferido #1. |
| **Acceso** | `getSession`, rate-limit, errors/codes, pool/TX. |
| **Catálogo** | Solo lectura `exchange_rates` vigente para conversión; no redefine precios. |

**RECONCILIAR (no editar otros specs aquí):** Checkout disco aún `currency=BOB` only; Pagos stakeholders BOB\|USD. Design asume payload Pagos con `currency` + `amount`.

---

## Capas (Next App Router)

```
src/features/antifraud/
  domain/
    score.ts              # puro: assessFraudScore
    decide.ts             # puro: decideOutcome (bandas, enabled, fail modes inputs)
    types.ts              # FraudSignals, FraudSettingsSnapshot, Outcome
  application/
    assess-order.ts       # arma señales (I/O) + llama puro + persiste decisión
    process-order-paid.ts # worker order.paid
    process-delay.ts      # worker fraud.delay
    approve-hold.ts
    reject-hold.ts        # cancel + stock + refund port
    update-settings.ts
  data/
    fraud-settings.ts
    fraud-decisions.ts
    order-signals.ts      # queries historial guest/user
    jobs.ts               # insert order.release / fraud.delay
  ports/
    refund-port.ts        # → Pagos
    stock-release-port.ts # → Checkout
app/api/internal/jobs/…   # tick consume post_payment + fraud (o route dedicada)
app/admin/…/fraud-*/      # cola + settings (Server Actions)
```

Dependencias hacia adentro: UI/actions → application → domain | data. Domain **sin** `pg`/`next`.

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
  | 'ASSESSMENT_FAILED'
  | 'SKIPPED';

type FraudSignals = {
  amountBob: string; // numeric string post-conversión
  paymentMethod: 'binance_pay' | 'qr_bob' | 'wallet' | string;
  accountAgeHours: number | null; // null = desconocido → no suma NEW_*
  priorPaidLikeCount: number; // excluye pedido actual
  recentOrdersInWindow: number; // incluye actual
};

type FraudSettingsSnapshot = {
  enabled: boolean;
  highValueThresholdBob: string | null;
  manualReviewThresholdBob: string | null;
  delayMinutes: number;
  scoreDelayAt: number;      // default 31
  scoreHoldAt: number;       // default 51
  points: {
    highValue: number;
    manualReview: number;
    newAccount: number;
    firstPurchase: number;
    burst: number;
    crypto: number;
  };
  newAccountMaxHours: number; // default 24
  burstWindowMinutes: number; // default 60
  burstCount: number;         // default 3
};

type ScoreResult = {
  score: number;
  codes: FraudSignalCode[];
};

type Outcome = 'normal' | 'demora' | 'retencion';
```

**Reglas `decideOutcome`:**  
1. Si caller marca skip (`enabled=false`) → `normal`.  
2. Si `manualReviewThresholdBob` set y `amountBob >=` → `retencion`.  
3. Si `score >= scoreHoldAt` → `retencion`.  
4. Si `score >= scoreDelayAt` && `delayMinutes > 0` → `demora`.  
5. Else `normal`.

Conversión: `toBob(amount, currency, rate)` puro; rate inyectado (1 si BOB).

---

## Armado de señales (application)

| Campo | Guest | Customer/Reseller |
|---|---|---|
| email key | `orders.guest_email` | `users.email` (join) |
| age | now − MIN(created_at) orders by email | now − `users.created_at` |
| priorPaidLike | count orders same email status∈paid\|fulfilling\|completed AND id≠current | same by user_id **OR** guest_email=user.email |
| recent | count created_at≥now−window, status≠expired, email/user scope | igual |
| amountBob | convert(payload.amount, payload.currency, rate) | igual |
| method | `payments.method_code` del `paymentId` | igual |

Rate: último `exchange_rates` donde `base_currency='USD' AND quote_currency='BOB'` si currency=USD; si BOB → `1`. Si falta tasa para USD → **fail-closed** (no inventar).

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
  new_account_max_hours integer NOT NULL DEFAULT 24 CHECK (new_account_max_hours > 0),
  burst_window_minutes integer NOT NULL DEFAULT 60 CHECK (burst_window_minutes > 0),
  burst_count integer NOT NULL DEFAULT 3 CHECK (burst_count > 0),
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

### `fraud_decisions` (append-only)

```sql
CREATE TABLE fraud_decisions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id),
  payment_id uuid REFERENCES payments(id),
  kind text NOT NULL CHECK (kind IN (
    'assessment', 'skipped', 'delay_released', 'approved', 'rejected', 'assessment_failed'
  )),
  outcome text CHECK (outcome IN ('normal', 'demora', 'retencion')),
  score integer,
  signal_codes text[] NOT NULL DEFAULT '{}',
  amount_bob numeric(14,2),
  currency char(3),
  amount_original numeric(20,8),
  fx_rate_to_bob numeric(14,6),
  settings_snapshot jsonb NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('system', 'user')),
  actor_user_id uuid REFERENCES users(id),
  reason text, -- reject reason / notes
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_fraud_decisions_order ON fraud_decisions (order_id, created_at DESC);
CREATE INDEX ix_fraud_decisions_open ON fraud_decisions (created_at DESC)
  WHERE kind = 'assessment' AND outcome IN ('demora', 'retencion');
CREATE TRIGGER trg_fraud_decisions_append_only
  BEFORE UPDATE OR DELETE ON fraud_decisions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
```

Estado “abierto” en cola = última decisión del order es `assessment` con outcome demora/retencion **y** no hay `approved|rejected|delay_released` posterior. (Query en data layer; índice de apoyo.)

Grants: app SELECT/INSERT on `fraud_decisions`; SELECT/UPDATE on `fraud_settings`; **REVOKE DELETE**. Sin alterar allowlist DELETE histórica salvo jobs ya permitidos.

**No** columnas fraude en `orders` (evita mezclar con fulfillment). Opcional futuro: vista materializada — fuera de v1.

---

## Jobs

### Entrada (Pagos — no modificar interfaz)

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

### Salidas antifraude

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

Tick: procesar `post_payment` (order.paid) y `fraud` (fraud.delay) con SKIP LOCKED / advisory lock; **no** consumir `fulfillment`. Presupuesto topology: ≤20 queries, ≤30 s. Auth `CRON_SECRET` timingSafeEqual (reuso Pagos).

```mermaid
flowchart TD
  paid[Pagos TX paid] -->|job order.paid| postQ[post_payment]
  postQ --> gate[processOrderPaid]
  gate -->|normal o skipped| rel[order.release]
  gate -->|demora| delayJob[fraud.delay]
  gate -->|retencion| hold[espera admin]
  delayJob -->|vence| rel
  hold -->|approve| rel
  hold -->|reject| refund[Pagos refund + cancel]
  rel --> entrega[Entrega diferida]
```

---

## Transacciones

### TX-Assess (worker order.paid)

1. Lock order (`paid`).  
2. Si ya hay terminal fraud (`approved|rejected|delay_released`) o `order.release` pending/done → no-op idempotente.  
3. Load settings; si `enabled=false` → insert decision skipped + enqueue release.  
4. Load signals + rate; si falla → throw (retry) / al max → decision `assessment_failed` + outcome retencion.  
5. score + decide.  
6. Insert `fraud_decisions` assessment.  
7. Enqueue release **o** fraud.delay **o** nada.  
8. COMMIT. Sin HTTP.

### TX-DelayRelease

1. Verificar última decisión abierta = demora.  
2. Insert `delay_released`.  
3. Enqueue `order.release`.  
4. Si ya rejected/approved → no-op.

### TX-Approve

Admin authz → insert `approved` → enqueue release → `audit_log`.

### TX-Reject

Admin authz + reason:  
1. Lock order `paid`.  
2. Insert `rejected`.  
3. `orders.status=cancelled`.  
4. `releaseStockForOrder`.  
5. order_items → `cancelled`.  
6. Invocar puerto refund Pagos (misma TX si el puerto lo permite; si Pagos exige TX propia, documentar boundary + compensación — **preferir misma TX** via función compartida).  
7. `audit_log`.  
8. Cancelar job `fraud.delay` pending (status dead o delete allowlist jobs).

---

## API / Actions (borrador)

| Superficie | Auth | Notas |
|---|---|---|
| `GET` admin fraud review-queue | admin | pagina delay\|hold; allowlist campos + score/codes |
| `POST` admin approve `:orderId` | admin + RL | |
| `POST` admin reject `:orderId` | admin + RL | body `{ reason }` |
| `GET/PUT` admin fraud settings | admin + RL | PUT validate ck_fraud_* |
| Tick interno | CRON_SECRET | consume post_payment + fraud |

Errores (codes nuevos): `FRAUD_SETTINGS_INVALID`, `FRAUD_NOT_IN_HOLD`, `FRAUD_ALREADY_RESOLVED`, `FRAUD_REASON_REQUIRED`, `CURRENCY_RATE_MISSING`. Cliente catálogo; RFC 9457 en routes.

Comprador: **cero** endpoints fraude; DTO pedido filtra campos.

---

## UI

### Admin

- Cola: tabs Demora / Retención; monto, método, buyer_type, score, codes, release_at (delay).  
- Acciones Approve / Reject (modal motivo).  
- Settings: **todos** los knobs listados en `fraud_settings` + toggle enabled; copy alineado (high_value ≠ revisión forzada).  
- Tokens-only / design-language existente.

### Cliente

- Map status: `paid` con hold/delay abierto → «Procesando».  
- Sin badge “En revisión” que filtre fraude vs ops (ops = Entrega aparte).

---

## PII / data-safety

| Guarda | No guarda |
|---|---|
| order_id, payment_id, codes, score, amount_bob, fx, settings_snapshot | email, IP comprador, UA, fingerprint |
| audit actor admin + IP admin | email/IP en before/after del comprador |

Retención: filas `fraud_decisions` = historial (nunca DELETE). Jobs done: política Pagos + dump si agente borra. No anonimizar `orders.created_ip` en esta fase.

---

## Seguridad situacional

| Señal | Control |
|---|---|
| Admin mutations | Authz rol + rate limit + audit |
| Tick | Bearer secret constant-time |
| Config | Validación frontera + CHECK BD |
| Cliente | Allowlist DTO |
| Reject → dinero | Idempotencia refund Pagos |
| Jobs | dedup_key unique pending/processing |

---

## Testing / mutation

**Mutate set:** `domain/score.ts`, `domain/decide.ts` (+ `toBob` si vive aparte).  
**Integración:** TX-Assess, delay vs approve race (clock), reject ledger unique, settings enable guard, DTO assert, append-only trigger, tick lock.  
Harness: `playnex_test` gated (notes). Stryker: OK `package.json` en apply (P5 tasks).

---

## Índices / performance

Queries de señales: índices existentes `ix_orders_user`, `ix_orders_status_time`; Checkout añade `ix_orders_guest_email_created` — **dependencia**: si Checkout `0003` no aplicado, esta migración incluye el índice guest_email **si falta** (IF NOT EXISTS) para no bloquear.

---

📚 Referencias cargadas: [constitution-fases/codigo, spec/explore antifraude, specs/pagos design evento, jobs-scheduling, data-safety, error-contract, security, mutation-testing, nextjs rol-por-archivo, database SKILL]
