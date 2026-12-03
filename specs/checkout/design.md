# Design — Checkout

> Feature: `checkout` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03  
> Fuentes: `specs/checkout/explore.md` + `specs/checkout/spec.md` (aprobación formal **PENDIENTE**).  
> Propose omitido (dirección DEV cerrada).  
> **Checkpoint aprobación design DEV: PENDIENTE.**

---

## ADR: cola de expiración sobre Postgres (tabla `jobs`)

> Status: **proposed → accepted al aprobar design** (sin componente runtime nuevo tipo Redis).

### Contexto

Hay que expirar `pending_payment` y liberar `own_stock` de forma idempotente, con reintentos, sin Redis, en VPS self-hosted Dokploy.

### Opciones

| Opción | Resumen |
|---|---|
| A — Tabla `jobs` del schema + worker proceso/ Dokploy cron | Nivel 2 jobs-scheduling; SKIP LOCKED; sin Redis |
| B — Cron HTTP solo (sin cola) | Simple; pierde reintento/backoff fino |
| C — BullMQ + Redis | Nivel 3; componente nuevo; overkill hoy |

### Decisión

**A.** Encolar `order.expire` y emails en la TX de create; worker consume `jobs` con `FOR UPDATE SKIP LOCKED`; barrido periódico como red de seguridad. Auth del trigger HTTP: Bearer secreto timing-safe.

### Consecuencias

- Bien: transaccional con el pedido; un solo Postgres; alineado a schema.
- Mal: polling de cola carga el mismo PG — presupuestos N/T/V en spec; topology jobs vacíos hoy.
- Confirmación: tests expire + solapamiento + carrera vs paid.

No se crea archivo en `decisions/` en este ciclo (puede promoverse en archive si DEV pide).

---

## Versión de contrato

- **Nuevo** contrato interno tipado (Server Actions + opcional Route Handlers).
- **Breaking** futuro: renombrar codes/fields de create/recover = bump/deprecar.
- DDL `0003` **aditiva** → no rompe `0001`/`0002`.
- Contrato Pagos: propuesto abajo; marcar reconciliación cuando exista `specs/pagos/`.

---

## Capas y paths

Dependencias hacia adentro. Runtime self-hosted → pool persistente OK; rate-limit memoria OK con **1 réplica**.

```
app/(shop)/checkout/** , pedido/[token] , api/cron/** (expire/sweep)
  ↓
features/checkout/actions/*   ('use server' — Zod + RL + use-case)
  ↓
features/checkout/lib/*       (use-cases: create, expire, recover, claim, link, get-by-token)
  ↓
features/checkout/data/*      (repos server-only SQL)
  ↓
lib/{db,session,tokens,errors,rate-limit}  (Acceso)
  ↓
ports: TransactionalEmail , StartPayment
  ↓
PostgreSQL
```

| Pieza | Path propuesto |
|---|---|
| Migración | `db/migrations/0003_checkout.sql` |
| input_schema v1 (si ausente) | `src/features/product-detail/lib/input-schema.v1.ts` |
| Create schema Zod | `src/features/checkout/lib/create-order-schema.ts` |
| Create use-case | `src/features/checkout/lib/create-order.ts` |
| Price args (reuse/extend Catálogo) | `src/features/product-detail/lib/unit-price-args.ts` **o** `src/features/checkout/lib/unit-price-args.ts` si Catálogo aún no lo entregó — **una sola** implementación; Rule of Three → promover compartido |
| Stock reserve/release | `src/features/checkout/data/stock.ts` |
| Orders repo | `src/features/checkout/data/orders.ts` |
| Idempotency | `src/features/checkout/data/idempotency.ts` |
| Expire | `src/features/checkout/lib/expire-order.ts` |
| Job worker helpers | `src/features/checkout/lib/jobs-worker.ts` |
| Recover | `src/features/checkout/lib/recover-orders.ts` |
| Claim | `src/features/checkout/lib/claim-order-entry.ts` |
| Link | `src/features/checkout/lib/link-order-to-account.ts` |
| Get by token | `src/features/checkout/lib/get-order-by-token.ts` |
| Email port | `src/features/checkout/lib/email/port.ts` |
| Email adapter | `src/features/checkout/lib/email/adapter-*.ts` (Postmark default recomendado) |
| Payment port | `src/features/checkout/lib/payments/start-payment.ts` |
| Payment noop/stub tipado | Implementación que **falla cerrado** o no-op documentado hasta Pagos — **prohibido** mock que finja `paid` |
| Actions | `src/features/checkout/actions/*.ts` |
| Cron routes | `src/app/api/cron/order-expire/route.ts`, `.../order-sweep/route.ts`, `.../checkout-cleanup/route.ts` |
| Página pedido | `src/app/(shop)/pedido/[token]/page.tsx` (reemplaza id mock) |
| Poll action/route | `src/features/checkout/actions/get-order-status.ts` |
| Error codes | extender `src/lib/errors/codes.ts` |
| Tests | `tests/checkout/**` |
| Stryker | extender `stryker.config.json` mutate set Checkout |

Client components **nunca** importan pool/`server-only`.

---

## Migración 0003 (aditiva)

```sql
-- migrate:up (esquema conceptual; SQL final en apply)

CREATE TABLE idempotency_keys (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  scope        text NOT NULL,              -- 'create_order'
  actor_key    text NOT NULL,              -- 'ip:…' | 'user:<uuid>' | 'guest:<email>'
  idem_key     text NOT NULL,
  request_hash bytea NOT NULL,
  order_id     uuid REFERENCES orders(id),
  response_snapshot jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  UNIQUE (scope, actor_key, idem_key)
);
CREATE INDEX ix_idempotency_keys_expires ON idempotency_keys (expires_at);

CREATE INDEX ix_orders_guest_email_created
  ON orders (guest_email, created_at DESC)
  WHERE guest_email IS NOT NULL;

CREATE UNIQUE INDEX uq_conversations_one_open_order_issue
  ON conversations (order_id)
  WHERE topic = 'order_issue' AND status = 'open' AND order_id IS NOT NULL;

-- GRANT DELETE ON idempotency_keys TO playnex_app_prod / playnex_app_qa (IF EXISTS roles)
-- SELECT/INSERT/UPDATE según necesidad; REVOKE DELETE en orders (ya)
```

Down: drop indexes + table. **No** tocar baseline.

---

## Flujo create (TX)

```
begin
  resolve session → buyer_type + reseller_pct args
  validate Zod (items, guest emails, idem key, methodCode)
  rate limit
  lock/check idempotency_keys
  load store_settings (ttl, margins, step, reseller_pct)
  for each line:
    load variant+product (enabled, not deleted)
    check v_variant_availability
    validate input_data vs input_schema v1
    compute unit_price(...) SQL
    insert order_items snapshots
    if own_stock: SELECT … FOR UPDATE SKIP LOCKED LIMIT qty → reserved
  insert orders pending_payment expires_at
  insert idempotency row
  insert jobs order.expire + email order_access (payload includes plaintext token once)
  audit ORDER_CREATED
commit
→ startPayment(command) outside TX
→ return { orderId, publicCode, accessToken, expiresAt, paymentHint }
```

**Invariantes TX:** todo o nada; cero HTTP externo; Clock inyectable; `discount_total=0`.

### Args `unit_price`

| buyer | reseller_pct |
|---|---|
| guest / customer / admin(tienda) | 0 |
| reseller | `store_settings.reseller_discount_pct` |

`promo_pct` desde ventana descuento variante (misma lógica Catálogo). `cost_bob` / `min_margin_pct` / `step` desde settings + variante.

---

## Estados

### Order (`orders.status`)

| Estado | Dueño transición |
|---|---|
| `pending_payment` | Checkout (create) |
| `expired` | Checkout (expire job/sweep) |
| `cancelled` | Futuro / admin — **no** Must esta fase salvo items cancelled en expire |
| `paid` | **Solo Pagos** |
| `fulfilling` / `completed` | Entrega (fuera) |

Expire:

```sql
UPDATE orders
SET status = 'expired', updated_at = now()
WHERE id = $1
  AND status = 'pending_payment'
  AND expires_at <= $2
RETURNING id;
```

Si 0 rows → no tocar stock.

### Item fulfillment (Checkout)

| Evento | `fulfillment_status` |
|---|---|
| create own_stock reserved | `reserved` |
| create otros | `pending` |
| expire | `cancelled` |

---

## Puerto Pagos (exacto)

```ts
/** Checkout llama esto POST-COMMIT. Pagos es dueño de payments + transición a paid. */
export type StartPaymentCommand = {
  orderId: string;
  publicCode: string;
  amountBob: string; // decimal string estable, no float
  currency: "BOB";
  buyerType: "guest" | "customer" | "reseller";
  userId: string | null;
  expiresAt: string; // ISO UTC
  methodCode: "binance_pay" | "qr_bob" | "wallet";
  correlationId: string;
};

export type StartPaymentResult =
  | { kind: "redirect"; url: string; paymentId: string }
  | { kind: "qr"; qrPayload: string; paymentId: string; expiresAt: string }
  | { kind: "wallet_confirmed"; paymentId: string } // solo no-guest; Pagos debita
  | { kind: "accepted"; paymentId: string }; // pending async

export interface StartPaymentPort {
  startPayment(cmd: StartPaymentCommand): Promise<StartPaymentResult>;
}
```

**Reglas:**

1. Checkout rechaza `guest + wallet` antes de llamar.
2. Pagos confirma cobro con:

```sql
UPDATE orders
SET status = 'paid', paid_at = now()
WHERE id = $1
  AND status = 'pending_payment'
  AND expires_at > now()
RETURNING id;
```

3. Si 0 rows → no liberar stock aquí; Pagos maneja mismatch/refund según su fase.
4. Hasta existir adaptador: puerto tipado + implementación que **no** marque paid; UI puede mostrar pedido pendiente + “pago aún no cableado” sin fingir éxito. Marcado **RECONCILIAR** con `specs/pagos/`.

---

## Puerto email

```ts
export type EmailTemplate = "order_access" | "order_recovery";

export type SendEmailCommand = {
  to: string;
  template: EmailTemplate;
  correlationId: string;
  vars: {
    publicCode?: string;
    accessUrl?: string;      // contiene token plaintext
    accessUrls?: string[];   // recovery
    expiresAt?: string;
  };
};

export interface TransactionalEmail {
  send(cmd: SendEmailCommand): Promise<{ providerMessageId: string }>;
}
```

Worker: lee job → `send` → on success clear payload secrets + mark done. Timeout explícito. Retry backoff solo si idempotente respecto al provider (dedup_key).

### Comparativa proveedores (pregunta DEV)

| Proveedor | Ventajas | Desventajas |
|---|---|---|
| **Postmark (recomendado)** | Transaccional puro; buena entregabilidad del enlace-credencial; streams | Onboarding dominio; costo |
| Resend | DX rápida; API simple | Reputación IP compartida en planes chicos |
| Amazon SES | Barato a volumen | Sandbox, DNS, IAM, más ops |
| Gmail SMTP | Ya en `.env.example` | Topes diarios; app password; no apto enlace-credencial |

Default de design hasta OK DEV: **Postmark**. Adapter detrás del puerto.

---

## Recover / Claim / Link / Get

### Recover

1. Normalize email.
2. RL IP; soft cap email (contador memoria o job count reciente).
3. TX: select últimos 10 orders por email (guest_email o users.email join); rotate `access_token_hash` cada uno; enqueue `order_recovery` con nuevos plaintext tokens en payload.
4. Siempre return genérico.

### Claim

1. Authz: order token OR session owner (user_id match / linked).
2. Insert conversation `order_issue` ON CONFLICT unique open → return existing.
3. Generate conversation access token (hash only stored).
4. Return entry URL/token; **no** messages.

### Link

1. `getSession()` required.
2. Load user `email_verified_at`; null → `EMAIL_NOT_VERIFIED`.
3. Match citext email to `guest_email`.
4. Update `user_id`, `buyer_type` from current role; clear guest fields per CHECK (`buyer_type <> guest` ⇒ user_id NOT NULL; guest_email may remain or null — **design:** set `guest_email` unchanged for audit trail **solo si** CHECK lo permite; CHECK guest requiere guest_email; non-guest no exige null guest_email → **permitido dejar guest_email**).

### Get by token

1. Hash token; select order by `access_token_hash`.
2. Map allowlist DTO.
3. Polling client: 5s interval if status===pending_payment && document.visible; stop on expired|paid|cancelled|completed|fulfilling.

---

## Seguridad

- Frontera Zod en actions.
- Queries parametrizadas.
- Allowlist response fields.
- Mass assignment: nunca body→ORM directo.
- CSRF: cookie SameSite=lax ya; mutations vía Server Actions same-site.
- Cron: `Authorization: Bearer` secreto env, `timingSafeEqual`.
- Captcha: **no** en v1 hasta respuesta DEV (pregunta abierta).
- Antifraude DevTools: **no** implementar señal cliente (security.md). SCORE entrega diferido.

---

## Observabilidad

Sin vendor nuevo (`topology.md` vacío).

| Evento | Canal |
|---|---|
| ORDER_CREATED / EXPIRED / ACCESS_ROTATED / LINKED / CLAIM_OPENED | `audit_log` append-only |
| rate_limit, token_fail, total_mismatch, authz_denied | security log estructurado |
| job heartbeat | application log start/end/duration/items |

Atributos: `orderId`, `publicCode`, `buyerType`, `total`, `correlationId`. Nunca token/hash/PII excesiva.

Recomendación **una vez**: error tracker (Sentry u otro) — **no** configurar en esta fase.

---

## UI (apply)

- Quitar `DiscountCode` / DEMO10 del checkout real.
- Resumen muestra totales **servidor** (Bs).
- CTA create → redirect `/pedido/{accessToken}` (o pago hint si Pagos responde).
- Reemplazar `/pedido/[id]` mock por `[token]`.
- Tokens visuales existentes (`bg|surface|text|muted|action|…`).
- Prototipos `specs/checkout-ui` / `checkout-pago` no son fuente de verdad de negocio.

---

## Testing design

| Clase | Dónde |
|---|---|
| Unit | schemas, args precio, verify token binding, DTO mappers |
| Integración PG | create/reserve/expire/idempotency/recover (`playnex_test`, gated) |
| Concurrencia | stock last unit; dual expire; idempotency parallel |
| Tiempo | Clock fake expiry |
| Contrato | error codes + StartPaymentCommand shape freeze test |
| Invariante | totals / line_total |
| Mutation | Stryker mutate set acotado |
| Seguridad | IDOR token; guest no reseller price; wallet guest reject |

Harness: mismo que Acceso (`DATABASE_URL_TEST` → `playnex_test`). QA nunca target.

---

## Diagrama estados order (Checkout ∪ Pagos)

```mermaid
stateDiagram-v2
  [*] --> pending_payment: Checkout.create
  pending_payment --> expired: Checkout.expire
  pending_payment --> paid: Pagos.confirm
  paid --> fulfilling: Entrega
  fulfilling --> completed: Entrega
  pending_payment --> cancelled: FuturoAdmin
```

🔔 **Checkpoint:** aprobación formal de este design por el DEV — **PENDIENTE**.

📚 Referencias cargadas: `explore.md`, `spec.md`, `jobs-scheduling.md`, `security.md`, `error-contract`, `database/SKILL.md`, `logging.md` (obs negocio), Acceso design (sesión/token)
)
