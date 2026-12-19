# pagos-pago-tardio

Objetivo: ningún pago confirmado se pierde en silencio — registrar la confirmación tardía sobre pedido no pagable, con auditoría, cola admin de conciliación y migración propia; sin efectos de pedido pagado.

Origen: specs/pagos-pago-tardio/spec.md (sello dev 2026-12-14 sha256:ce4fe8c82766), movida a docs/specs-historico/pagos-pago-tardio/ en la migración SDD→ODD. Criterios, decisiones D1-D5, contrato, migración propuesta y deuda copiados textuales.

Paths: db/migrations/*_pagos_pago_tardio.sql, db/migrations/0035_hardening_observabilidad.sql, .cursor/skills/database/schema/schema.sql, .cursor/skills/database/schema/notes.md, db/schema.sql, src/features/payments/**, src/features/checkout/**, src/features/admin/**, src/app/(admin)/admin/**, src/app/api/webhooks/**, src/app/api/cron/**, src/lib/errors/codes.ts, tests/pagos/**, tests/admin/**, tests/checkout/**, tests/observabilidad/db/audit-migration-0035.test.ts, scripts/run-pagos-tests.mjs, scripts/run-admin-tests.mjs
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-15 sha256:4dbdd8598734 (sellado por agente; dev dijo: "Apruebo ambos documentos")

## Specs

### Problema

Hoy un pago confirmado puede perderse en silencio:

1. **Sin verificar `expires_at`:** `confirmPayment` (`src/features/payments/lib/confirm-payment.ts:42-164`) bloquea `payments` y luego `orders`, pero solo exige `order.status === 'pending_payment'`. No lee `orders.expires_at`. Si el cron de expiración no corrió, un pago con `expires_at <= now` se acepta como `confirmed` + `orders.paid` + job `order.paid`; contradice `specs/pagos/spec.md:61` (“Pedido `pending_payment`, no expirado”) y la semántica efectiva de R2 de `checkout-reanudar` (la UI ya puede estar mostrando “expirado” y “Volver a comprar”).
2. **Después de `expireOrder`:** `expireOrder` (`src/features/checkout/lib/expire-order.ts:17-35`) pasa el pedido a `expired` y libera stock; `confirmPayment` ve `order.status !== 'pending_payment'` y lanza `ORDER_NOT_PAYABLE` (409) antes de escribir. El pago queda en `created`/`pending`; el dinero entró pero no queda rastro de conciliación ni evento de auditoría que ligue la confirmación al pedido.
3. **Cobertura de caminos:** el mismo agujero aplica a QR manual (`qr-bob.ts:39-84`), Binance webhook/poll (`binance-webhook.ts`, `binance-poll.ts`, `binance-apply-query.ts`) y wallet (`payWithWallet`), porque todos delegan en `confirmPayment`. El audit de QR se inserta recién después de `confirmPayment`, así que un 409 no deja audit.
4. **Cola admin ciega:** `src/features/admin/data/pending-qr.ts:26` solo lista QR `created|pending` y no contempla un estado de dinero recibido sin pedido pagable. No hay cola de conciliación ni opciones auditadas para resolver.
5. **Locks inconsistentes:** los caminos de confirmación bloquean `payments` antes que `orders`; `expireOrder` bloquea `orders` (UPDATE) antes que `stock_units`. Sin orden único, la carrera confirmación vs expiración puede depender del timing y no hay garantía explícita de serialización.

Resultado actual: si el cliente pagó tarde, el dinero entra y no queda ni rastro ni cola de revisión. **Es bloqueante para vender con dinero real.**

### Decisiones vinculantes (D1–D5)

### D1 — Ningún pago confirmado se pierde en silencio

Toda confirmación (webhook Binance, poll Binance, confirmación manual QR, wallet/interna) que llegue sobre un pedido no pagable —`pending_payment` con `expires_at <= now`, `expired`, `cancelled`, o cualquier estado distinto de `pending_payment`— **se persiste** con estado explícito `payments.status='late_confirmed'`, se crea un caso en `payment_late_confirmations` (`status='open'`), se marca `orders.needs_attention=true` y se escribe un evento de auditoría con `correlation_id` en la **misma transacción**. **No se lanza excepción dejando el pago abierto** por el hecho de ser tardío.

### D2 — La confirmación tardía no dispara efectos de pedido pagado

Una confirmación tardía:

- **Nunca** emite `order.paid`, `order.release` ni job de fulfillment/antifraude.
- **Nunca** cambia `orders.status` a `paid` (ni a `expired`/`cancelled` por sí sola; `expireOrder` sigue siendo el dueño de materializar la expiración y liberar stock).
- **Nunca** debita billetera (`wallet_ledger`/`wallets`) ni acredita/reembolsa.
- **Nunca** reserva/libera stock por esta vía; si el pedido sigue `pending_payment` con reloj vencido, el stock sigue como esté hasta que corra `expireOrder` (que lo libera) o hasta que el admin resuelva manualmente.
- Se persiste con `payments.amount_received`, `confirmed_at`, `raw_confirmation` (misma allowlist/redacción que el camino normal) y `failure_reason` queda `NULL`; `payments.status='late_confirmed'`.

Máquina de estados de Pagos:

```
created|pending ──(pagable)──▶ confirmed      (flujo actual: orders.paid + job order.paid)
        │
        └──(no pagable / tardío)──▶ late_confirmed  (caso open + needs_attention + audit; SIN order.paid)
```

Estados terminales para confirmación: `confirmed`, `late_confirmed`, `failed`, `expired`, `mismatch`. Reconfirmar un `late_confirmed` es idempotente (devuelve el mismo caso; no crea segundo pago lógico).

Caso de conciliación (`payment_late_confirmations.status`):

```
open ──▶ resolved_fulfilled_manually
  │
  ├────▶ resolved_refunded_externally
  │
  └────▶ resolved_discarded  (resolution_note obligatoria, 1..300)
```

- Solo un usuario con `role='admin'` verificado en servidor (acción admin `runAdminMutation`) puede resolver.
- Opciones de resolución: `fulfilled_manually` (se cumplió manualmente fuera del sistema), `refunded_externally` (reembolsado/acreditado fuera del sistema), `discarded` (descartado con motivo; `resolution_note` no vacía). `resolution_note` opcional ≤300 en las otras dos.
- La resolución es **terminal e irreversible**; no toca `orders.status`, `payments.status`, `jobs`, `stock_units`, `wallets`, `wallet_ledger` ni crea `refunds`. Solo actualiza el caso + auditoría. Un segundo intento (o distinto) → `LATE_PAYMENT_ALREADY_RESOLVED` (409), sin mutar ni auditar de nuevo.
- `orders.needs_attention` no se limpia automáticamente al resolver el caso (el admin conserva la acción existente `clearOrderAttention` para no borrar otra señal de atención del mismo pedido).

### D3 — Política de gracia: NO hay gracia; determinista y serializada

**Regla única (fuente de verdad):** después de adquirir `orders FOR UPDATE`, con un único instante `now` obtenido del reloj inyectable (`clock.now()`; en producción `new Date()` una sola vez), un pedido es **pagable** si y solo si:

```
order.status === 'pending_payment'
&& (order.expires_at === null || order.expires_at > now)
```

En cualquier otro caso la confirmación es **tardía** y se clasifica con el primer motivo que aplica:

| Condición (evaluada bajo lock de `orders`) | `reason` |
|---|---|
| `status === 'pending_payment'` y `expires_at !== null` y `expires_at <= now` | `effective_expired` |
| `status === 'expired'` | `order_expired` |
| `status === 'cancelled'` | `order_cancelled` |
| cualquier otro estado (`paid`, `fulfilling`, `completed`, etc.) | `order_not_payable` |

- **Reconciliación con R2 de `checkout-reanudar`:** mismo predicado que AC-R2-1 (`expiresAt === null` no vence mientras `pending_payment`; `expiresAt <= now` es `expired` efectivo). La UI que muestra “expirado” y el servidor que confirma usan la misma frontera temporal; nunca se acepta como pagado un pedido que la UI ya declaró vencido.
- **No hay período de gracia:** ni “si el cron no corrió, aceptar”. El cron solo materializa en DB lo que el reloj ya declaró; el resultado no puede depender de cuándo corrió el worker. Un pago que llega después de `expires_at` es tarde aunque el stock siga reservado.
- **Serialización con `expireOrder`:** orden global de adquisición de locks para las rutas de confirmación/expiración: **`orders` → `payments` → (`payment_late_confirmations` | `wallets`/`wallet_ledger`)**. `expireOrder` adquiere explícitamente `orders FOR UPDATE` antes de actualizar estado y luego libera stock (`orders → stock_units`). Se eliminan los bloqueos `payments FOR UPDATE` previos al lock de `orders` en `applyBinanceQueryToPayment`, `handleBinancePayWebhook` y `adminConfirmQrBobPayment`; el lock canónico lo toma el camino de confirmación.
- **`expireOrder`:** conserva su contrato condicional (`pending_payment` → `expired` + libera stock; no-op si ya no está `pending_payment`), pero lee el estado bajo `FOR UPDATE` y decide con ese estado. `sweepExpireJobs` mantiene su `SKIP LOCKED` sobre jobs; no se agrega espera innecesaria.

### D4 — Reactivación automática: descartada en este ciclo

Se descarta “reactivar el pedido si el stock sigue disponible” (análisis de carreras y sobreventa en `explore.md` §D4): riesgo de re-reserva parcial multi-ítem, unidades ya tomadas por otra compra (`SKIP LOCKED`), contradicción con R2/R3 (el cliente pudo recomprar), doble débito/doble entrega y resultado dependiente del momento del cron. La solución de este ciclo es **D1 + D2 + cola admin**. Si negocio la quiere, va en spec posterior con re-reserva atómica total-o-nada, política de nueva expiración y pruebas de concurrencia multi-ítem; queda como deuda explícita.

### D5 — Sin integración de reembolsos con proveedores

No se llama a Binance, QR ni se acredita wallet desde la resolución. El admin registra el resultado manual (`fulfilled_manually` / `refunded_externally` / `discarded`) en el caso + auditoría; la devolución/acreditación/cumplimiento efectivos ocurren fuera del sistema según runbook operativo. No se crea `refunds` automáticamente.

### Contrato y superficies

### Resultado de confirmación (`ConfirmPaymentResult`)

Se conservan los campos actuales y se agregan campos de resultado explícitos (cambio interno/observable documentado):

```ts
export type LateConfirmationReason =
  | "effective_expired"
  | "order_expired"
  | "order_cancelled"
  | "order_not_payable";

export type LateConfirmationSource =
  | "webhook"
  | "poll"
  | "admin_manual"
  | "wallet"
  | "internal";

export type ConfirmPaymentResult = {
  paymentId: string;
  orderId: string;
  outcome: "confirmed" | "late_confirmed";
  /** true si el pago ya estaba en estado terminal (confirmed o late_confirmed). */
  alreadyConfirmed: boolean;
  /** id del caso en payment_late_confirmations; null si outcome === "confirmed". */
  lateConfirmationId: string | null;
};
```

- `confirmPayment` acepta además opcionales `source` (default `"internal"`), `correlationId` (default determinista `payment:<paymentId>`; no vacío), `actorType` (`system`|`webhook`|`user`, default `system`), `actorUserId` (solo `admin_manual`), `ip` (solo admin). El `now` sale de `clock` una sola vez y se usa para decisión y timestamps.
- Replay: si el pago ya está `confirmed`, devuelve `outcome:"confirmed", alreadyConfirmed:true`; si ya está `late_confirmed`, devuelve el `lateConfirmationId` existente, `outcome:"late_confirmed", alreadyConfirmed:true`; no reinserta caso/audit/job.

### `applyBinanceQueryToPayment`

- `MATCH` ahora devuelve `{ result: "MATCH", alreadyConfirmed, outcome: "confirmed" | "late_confirmed", lateConfirmationId }`; un `MATCH` sobre pedido no pagable **persiste late** y responde `handled:true` en webhook (2xx al proveedor, sin reintento inútil).
- `pollPendingBinancePayments`: cuenta `confirmed` **solo** cuando `result === "MATCH" && outcome === "confirmed"`; un `MATCH` tardío cuenta en `skipped` (el pago ya salió de `pending`, no se reconsulta).
- `MISMATCH` / `NOT_YET` conservan su comportamiento (`specs/pagos-montos`), sin cambios.
- `source`: `"webhook"` o `"poll"`; `correlationId`: el del webhook (`eventId`) o `binance-poll:<paymentId>`; el mismo se persiste en el caso y en el audit.

### `adminConfirmQrBobPayment` / QR manual

- Resultado: `{ paymentId, orderId, alreadyConfirmed, outcome, lateConfirmationId }`. Sobre pedido no pagable **no lanza 409**: registra late, responde `ok` y la UI admin informa que quedó en “Pagos tardíos” (conciliación), no como confirmación exitosa de pedido pagado.
- `ConfirmQrPaymentDTO` (Admin) agrega `outcome` y `lateConfirmationId`. Audit de Pagos `payments.qr_bob.confirm` conserva su acción y allowlist ampliada con `outcome` y `lateConfirmationId` (sin montos, email ni payload); el audit de Admin `admin.qr_confirm` incluye `orderId`, `alreadyConfirmed`, `outcome`, `lateConfirmationId` (sin datos personales).
- `source: "admin_manual"`, `actorType: "user"`, `actorUserId` de la sesión, `ip` saneada; `correlationId` determinista `qr-bob:<paymentId>` salvo que el caller pase uno.
- La action admin valida método `qr_bob` con lectura sin lock; el lock canónico `orders → payments` ocurre dentro del camino de confirmación. Si el pago ya está `late_confirmed` o `confirmed`, replay idempotente.

### Cola admin de pagos tardíos

- Nueva pestaña/sección **“Pagos tardíos”** en `/admin/pedidos` (junto a “Pagos por confirmar”), visible para admin autenticado; patrón de `AdminPendingQrPanel`/`DataTable` existente. Paginada en servidor, keyset `(created_at ASC, id ASC)` (FIFO), `limit` 1..50 default 20, `no-store`.
- Filtra **solo** `payment_late_confirmations.status='open'` y hace join a `payments`/`orders`. El total se calcula con el mismo `WHERE` que la lista.
- `LatePaymentQueueItemDTO` (allowlist exacta, sin `raw_confirmation`, `qr_payload`, `checkout_url`, email/nombre del cliente, IP ni credenciales de entrega):
  `{ id, paymentId, orderId, publicCode, methodCode, amountExpected, amountReceived, currency, orderStatus, orderExpiresAt, reason, source, correlationId, createdAt }` (`orderExpiresAt` `string|null`; montos `string` desde `numeric::text`, nunca float).
- Acción `listLatePaymentsAction(raw)` → `runAdminRead` (rol admin; input `{cursor?, limit?}` estricto; cursor opaco `${createdAt}|${id}` inválido → `VALIDATION_FAILED`).
- Acción `resolveLatePaymentAction(raw)` → `runAdminMutation`:
  - Input estricto: `{ lateConfirmationId: uuid, resolution: "fulfilled_manually" | "refunded_externally" | "discarded", reason?: string }`; `reason` trim ≤300; si `resolution==="discarded"` exige 1..300 (`VALIDATION_FAILED` 422 con `fields.reason`).
  - Rate limit propio por admin (`admin:late-payment-resolve:<userId>`, 60/h) además del techo global de `runAdminMutation`; errores `RATE_LIMITED` 429 con `Retry-After` y evento de seguridad vía mecanismo existente.
  - Caso inexistente → `RESOURCE_NOT_FOUND` 404. Caso no `open` → **`LATE_PAYMENT_ALREADY_RESOLVED`** 409 (código nuevo en `codes.ts` + mapa HTTP 409 + título de catálogo), sin mutar ni auditar.
  - TX atómica: lock del caso `FOR UPDATE`; actualiza `status`, `resolved_by` (actor), `resolved_at`, `resolution_note`; inserta audit de Pagos `payments.late_confirmation.resolved` (`entity_type='payment_late_confirmation'`, `entity_id=id`, `actor_type='user'`, `actor_user_id`, `correlation_id` del caso, `before {status:'open'}`, `after {status, ...(reason ? {reason} : {})}`, `ip`); `runAdminMutation` inserta además `admin.late_payment.resolve` (`entity_type='payment_late_confirmation'`, `entity_id=id`, `before {status:'open'}`, `after {status}`, sin PII ni montos). Ambas auditorías o rollback total.
  - UI de resolución con modal/acciones y campo motivo visible solo para `discarded`; sin inputs de monto/estado; refresca lista y total; mensajes de éxito/error por catálogo, accesibles (WCAG AA). No se requiere nueva decisión estética: extiende componentes/tokens admin existentes.

### Auditoría de confirmación tardía

En la TX del pago tardío se inserta `audit_log`:

- `actor_type`: `'webhook'` si `source='webhook'`; `'user'` si `source='admin_manual'`; `'system'` en `poll`/`wallet`/`internal`.
- `actor_user_id`: admin solo en `admin_manual`; `NULL` en el resto.
- `action='payments.late_confirmation.recorded'`, `entity_type='payment'`, `entity_id=paymentId`.
- `correlation_id` = `correlationId` del caso (mismo string, no vacío; default `payment:<paymentId>`).
- `before`: `{ paymentStatus: <created|pending>, orderStatus: <estado> }`.
- `after`: `{ lateConfirmationId, orderId, paymentStatus: "late_confirmed", reason, source }` (allowlist; **sin** email, nombre, `raw_confirmation`, `qr_payload`, `provider_ref`, montos ni IP del cliente).
- `ip`: solo en `admin_manual` (saneada); `NULL` en webhook/poll/wallet.
- Replay no inserta segundo audit.

### Errores y contrato HTTP

- Sin códigos nuevos para la confirmación tardía: es un **resultado de negocio exitoso** (no error) en `confirmPayment`, `adminConfirmQrBobPayment` y webhook/poll.
- Único código nuevo: `LATE_PAYMENT_ALREADY_RESOLVED` (409), en `src/lib/errors/codes.ts` (constante + status + título). Se usan existentes: `RESOURCE_NOT_FOUND` 404, `VALIDATION_FAILED` 422, `RATE_LIMITED` 429, `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `ORDER_NOT_FOUND` 404 (payment inexistente en QR/confirm), `ORDER_NOT_PAYABLE` 409 (precondiciones no tardías existentes: estados de pago terminal no confirmado, input de start payment R2).
- Mensajes de error: RFC 9457 con `code` + `correlationId`, vía `toActionError`/`toProblemResponse` existentes; nunca stack/SQL.

### Migración propuesta — `NNNN_pagos_pago_tardio.sql`

> Nombre con placeholder **`NNNN`**: el apply toma el siguiente número libre de `db/migrations/` (posterior a `0024`) y lo nombra `NNNN_pagos_pago_tardio.sql`. Migración **aditiva** dbmate (`-- migrate:up` / `-- migrate:down`), misma TX; no edita migraciones previas. No se fija número acá.

```sql
-- migrate:up
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments
  ADD CONSTRAINT payments_status_check
  CHECK (status IN ('created','pending','confirmed','failed','expired','mismatch','late_confirmed'));

ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payment_late_confirmed;
ALTER TABLE payments
  ADD CONSTRAINT ck_payment_late_confirmed
  CHECK (status <> 'late_confirmed' OR (confirmed_at IS NOT NULL AND amount_received IS NOT NULL));

ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS correlation_id text;

CREATE TABLE IF NOT EXISTS payment_late_confirmations (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  payment_id uuid NOT NULL UNIQUE REFERENCES payments(id),
  order_id uuid NOT NULL REFERENCES orders(id),
  reason text NOT NULL CHECK (reason IN ('effective_expired','order_expired','order_cancelled','order_not_payable')),
  source text NOT NULL CHECK (source IN ('webhook','poll','admin_manual','wallet','internal')),
  correlation_id text NOT NULL CHECK (btrim(correlation_id) <> ''),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','resolved_fulfilled_manually','resolved_refunded_externally','resolved_discarded')),
  resolved_by uuid REFERENCES users(id),
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_late_resolution_consistent CHECK (
    (status = 'open' AND resolved_by IS NULL AND resolved_at IS NULL AND resolution_note IS NULL)
    OR (status <> 'open' AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)
  ),
  CONSTRAINT ck_late_discard_note CHECK (
    status <> 'resolved_discarded'
    OR (resolution_note IS NOT NULL AND btrim(resolution_note) <> '')
  ),
  CONSTRAINT ck_late_note_len CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 300)
);

CREATE INDEX IF NOT EXISTS ix_payment_late_open
  ON payment_late_confirmations (created_at ASC, id ASC)
  WHERE status = 'open';

-- migrate:down
-- Guardia anti-destrucción: el down NO borra evidencia de dinero recibido.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM payment_late_confirmations)
     OR EXISTS (SELECT 1 FROM payments WHERE status = 'late_confirmed')
     OR EXISTS (SELECT 1 FROM audit_log WHERE correlation_id IS NOT NULL) THEN
    RAISE EXCEPTION 'down NNNN_pagos_pago_tardio abortado: existen pagos tardíos o auditoría correlacionada; preservar la evidencia';
  END IF;
END $$;

DROP INDEX IF EXISTS ix_payment_late_open;
DROP TABLE IF EXISTS payment_late_confirmations;
ALTER TABLE audit_log DROP COLUMN IF EXISTS correlation_id;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payment_late_confirmed;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments
  ADD CONSTRAINT payments_status_check
  CHECK (status IN ('created','pending','confirmed','failed','expired','mismatch'));
```

Notas de migración/apply:

- `uq_payments_one_confirmed` (parcial `status='confirmed'`) y `uq_payments_one_open` (`created|pending`) no cambian: `late_confirmed` queda fuera de ambos; el caso tiene `payment_id UNIQUE` y evita dos primarios tardíos.
- `ix_payment_late_open` sirve lista FIFO y conteo de `open`; no se agregan índices no usados. `correlation_id` en `audit_log` es nullable (filas históricas `NULL`), sin backfill; `ix_audit_entity`/`ix_audit_time` existentes siguen sirviendo las lecturas.
- `down` aborta con cualquier evidencia (caso, pago `late_confirmed` o audit correlacionado): no es un borrado silencioso. Actualizar el snapshot canónico `.cursor/skills/database/schema/schema.sql` en el apply de migración (y `db/schema.sql` si el flujo de dump lo exige), **sin** dejar cambios de schema generados por suites de tests (higiene: restaurar a HEAD si una suite los deja modificados).
- `npm run test:migrations` debe pasar; el apply valida `up` y `down` en `playnex_spectardio_test` (BD local `:5433`) y en una BD limpia.

### Criterios de aceptación

> Todos los AC son verificables en `npm test`/suites de Pagos, Admin y Checkout contra PostgreSQL real `playnex_spectardio_test` (sin mocks de BD). Los sentinels son nombres de archivo/caso que deben existir y pasar en apply/verify.

### AC-LP-01 — Predicado de pagabilidad puro, determinista y con reloj inyectable

- Existe una función pura única (p. ej. `classifyOrderForConfirmation({ status, expiresAt, now })` en `src/features/payments/lib/late-payment-policy.ts` o equivalente de dominio) usada por `confirmPayment`: pagable ⇔ `status==='pending_payment' && (expiresAt===null || expiresAt > now)`; en caso contrario devuelve `LateConfirmationReason` con la precedencia de la tabla D3.
- Cubre `<`, `==` y `>`; `expiresAt === null` con `pending_payment` ⇒ pagable; `expiresAt === null` con `expired` ⇒ `order_expired`; `cancelled` ⇒ `order_cancelled`; `paid|fulfilling|completed` ⇒ `order_not_payable`. No usa `Date.now()`/`new Date()` en la lógica; el `now` es parámetro/reloj inyectado.
- Property-based determinista sin dependencias nuevas (semilla fija/N≥200 casos válidos): `pagable ⇔ pending_payment && (expiresAt null || expiresAt > now)`; si no es pagable siempre hay exactamente un `reason` del enum; `now` igual produce igual resultado.
- **Sentinel:** `tests/pagos/late-payment-policy.test.ts` → `"pagable iff pending_payment y (expires_at null o > now); resto late"`, `"pending_payment con expires_at == now → effective_expired"`, `"expires_at null con pending_payment → pagable"`, `"expired/cancelled/paid/fulfilling/completed → razón correspondiente"`, `"property: clasificación pagable ⇔ pending_payment && (expires_at null || expires_at > now)"`.

### AC-LP-02 — Confirmación con `expires_at` vencido y cron sin correr: registra tardío, no lanza

- Dado un pedido `pending_payment` con `expires_at <= now` (reloj inyectado), `confirmPayment` **no lanza**: persiste `payments.status='late_confirmed'`, `amount_received`, `confirmed_at`, `raw_confirmation`; `failure_reason` queda `NULL`.
- Crea exactamente 1 fila `payment_late_confirmations` `status='open'`, `reason='effective_expired'`, `source` y `correlation_id` no vacío; setea `orders.needs_attention=true` y **no** cambia `orders.status` (sigue `pending_payment`); no inserta job `order.paid` ni `order.release`; no toca `stock_units` (reservadas siguen reservadas hasta `expireOrder`).
- Devuelve `{ outcome:"late_confirmed", alreadyConfirmed:false, lateConfirmationId:<id> }`.
- Para método `wallet`: **no** inserta `wallet_ledger` `purchase_debit` ni modifica `wallets.balance`/crea wallet por pago tardío.
- **Sentinel:** `tests/pagos/late-payment.test.ts` → `"confirmPayment con expires_at vencido y status pending_payment registra late_confirmed sin lanzar"`, `"wallet tardío no inserta purchase_debit ni cambia balance"`.

### AC-LP-03 — Confirmación tras `expireOrder`: el pago no se pierde

- Con pedido `expired` y stock liberado (unidades `available`), `confirmPayment` **no lanza `ORDER_NOT_PAYABLE`**: registra `late_confirmed` + caso `open` `reason='order_expired'` + `orders.needs_attention=true` + audit; `orders.status` sigue `expired`; stock sigue `available`; cero jobs `order.paid`/`order.release`; `payments.status` nunca queda `pending`.
- **Sentinel:** `tests/pagos/late-payment.test.ts` → `"confirmPayment tras expireOrder registra late_confirmed y conserva order expired y stock available"`.

### AC-LP-04 — Otros estados no pagables clasifican con motivo correcto

- Pedido `cancelled` ⇒ caso `reason='order_cancelled'`; pedido `paid`/`fulfilling`/`completed` ⇒ `order_not_payable`; en todos los casos persiste `late_confirmed` + caso + audit y no emite jobs ni cambia `orders.status`.
- **Sentinel:** `tests/pagos/late-payment.test.ts` → `"confirmPayment sobre cancelled registra reason order_cancelled"`, `"sobre paid/fulfilling/completed registra reason order_not_payable"`.

### AC-LP-05 — Auditoría con correlación y allowlist (sin PII ni montos)

- El audit `payments.late_confirmation.recorded` tiene `actor_type`/`actor_user_id`/`ip` según la fuente, `entity_type='payment'`, `entity_id=paymentId`, `correlation_id` igual al caso, `before` con exactamente `{paymentStatus, orderStatus}`, `after` con exactamente `{lateConfirmationId, orderId, paymentStatus:"late_confirmed", reason, source}`.
- Ningún audit de pago tardío incluye email/nombre, `raw_confirmation`, `qr_payload`, `provider_ref`, montos ni IP de cliente; `audit_log` conserva el trigger append-only (UPDATE/DELETE rechazados).
- **Sentinel:** `tests/pagos/late-payment.test.ts` → `"audit de pago tardío no contiene PII, payload crudo ni montos"`; `tests/admin/late-payments.test.ts` → `"audit_log sigue append-only para auditoría de pagos tardíos"`.

### AC-LP-06 — Idempotencia y replay de confirmación tardía

- Reenviar `confirmPayment` sobre el mismo pago `late_confirmed` devuelve el mismo `lateConfirmationId`, `outcome:"late_confirmed"`, `alreadyConfirmed:true`; no crea segundo caso, segundo audit, ni jobs; `payments.confirmed_at`/`amount_received` no se reescriben.
- **Sentinel:** `tests/pagos/late-payment.test.ts` → `"replay de confirmación tardía devuelve el mismo lateConfirmationId y no duplica caso/audit/job"`.

### AC-LP-07 — Todos los orígenes de confirmación cubiertos (QR, Binance webhook/poll, wallet/interno)

- `adminConfirmQrBobPayment` sobre pedido no pagable registra tardío (`source='admin_manual'`, `actorType='user'`, `actorUserId`/`ip` del admin), devuelve `ok` con `outcome:'late_confirmed'` y `lateConfirmationId`, sin 409; audit `payments.qr_bob.confirm` y `admin.qr_confirm` reflejan el outcome (allowlist sin montos/PII); la fila desaparece de “Pagos por confirmar” (`qr_bob` `created|pending`) y aparece en “Pagos tardíos”.
- `applyBinanceQueryToPayment` con `MATCH` sobre pedido no pagable devuelve `MATCH` con `outcome:'late_confirmed'` y `lateConfirmationId`, persiste late (`source='webhook'|'poll'`, correlation del webhook/`binance-poll:<id>`) y **no** emite `order.paid`; `handleBinancePayWebhook` responde `handled:true` (2xx al proveedor); `pollPendingBinancePayments` cuenta `skipped` (no `confirmed`) y no vuelve a consultar el pago. `MISMATCH`/`NOT_YET` no cambian.
- **Sentinel:** `tests/pagos/qr-bob.test.ts` → `"admin QR sobre pedido expirado registra late_confirmed y responde ok con lateConfirmationId (sin 409)"`; `tests/admin/qr-confirm.test.ts` → `"confirmación QR tardía devuelve outcome late_confirmed y audita sin montos"`; `tests/pagos/binance-apply-query.test.ts` → `"applyBinanceQueryToPayment MATCH sobre pedido expirado registra late_confirmed sin order.paid"`; `tests/pagos/binance-poll.test.ts` → `"poll con pago tardío cuenta skipped, no confirmed"`; `tests/pagos/binance-late.test.ts` → `"webhook Binance con pedido expirado devuelve handled true y pago late_confirmed"`.

### AC-LP-08 — Orden de locks y `expireOrder` serializado

- `expireOrder` adquiere `SELECT ... FROM orders WHERE id=$1 FOR UPDATE` antes de decidir/actualizar; si el pedido no existe devuelve `not_found`; si no está `pending_payment` devuelve `not_pending` sin tocar stock; si está `pending_payment` actualiza a `expired` y luego llama `releaseStockForOrder` (`orders → stock_units`).
- Todos los caminos que confirman (`confirmPayment`, `adminConfirmQrBobPayment`, `applyBinanceQueryToPayment`, `handleBinancePayWebhook`) adquieren el lock de `orders` **antes** del de `payments`; no queda ningún `SELECT ... FROM payments ... FOR UPDATE` previo a un lock de `orders` en esos caminos. `wallet` se bloquea después de `payments`; el caso nuevo se inserta/lee después.
- Prueba de bloqueo real: con una TX que sostiene `orders FOR UPDATE`, `expireOrder` en otra conexión espera y al commit de la primera decide con el estado actualizado; no hay error de deadlock.
- **Sentinel:** `tests/pagos/late-payment-concurrency.test.ts` → `"expireOrder espera lock de orders y luego decide con estado actualizado"`, `"carreras repetidas confirm/expire no producen deadlock (40P01)"`.

### AC-LP-09 — Concurrencia: confirmación vs `expireOrder` (BD real, nivel 3)

Sobre PostgreSQL real (`playnex_spectardio_test`), dos conexiones/transacciones independientes, ejecutando el código real sin mocks, con orden determinista por retención de lock y además N iteraciones concurrentes (`Promise.all`):

1. **Pedido vigente, confirmación normal vs expiración:** el resultado final es exactamente uno de:
   - `orders.status='paid'`, `payments.status='confirmed'`, stock `reserved`, 0 filas late, 1 job `order.paid`, `expireOrder` devuelve `expired:false`; o
   - `orders.status='expired'`, `payments.status='late_confirmed'`, stock `available`, 1 fila late `open` `reason='order_expired'`, 0 jobs `order.paid`.
   Nunca: pedido `paid` con stock `available`; pago `pending`/abierto; excepción `ORDER_NOT_PAYABLE` por la confirmación; dos jobs; stock liberado en el mismo commit que `paid`.
2. **Pedido con reloj vencido, confirmación tardía vs expiración (cualquiera adquiere el lock primero):** siempre `payments.status='late_confirmed'`, `orders.status='expired'`, stock `available`, 1 caso `open`, 0 jobs `order.paid`; si `confirmPayment` corre primero y el pedido queda `pending_payment`, `expireOrder` luego lo expira y libera stock; nunca `paid`.
3. **Dos confirmaciones concurrentes (mismo pago) con reloj vencido o tras expiración:** exactamente 1 fila `payment_late_confirmations`, 1 audit `payments.late_confirmation.recorded`, 0 jobs; ambas respuestas devuelven el mismo `lateConfirmationId` (una `alreadyConfirmed:false`, la otra `true`) o una espera y converge; sin error de unicidad no controlado.
4. **Webhook + poll concurrentes sobre pedido expirado:** convergen a `late_confirmed` con un solo caso/audit y sin `order.paid`.
- **Sentinel:** `tests/pagos/late-payment-concurrency.test.ts` → `"carrera confirmPayment vs expireOrder sobre pedido vigente: paid+reserved o expired+late_confirmed+available; nunca paid con stock liberado ni pago perdido"`, `"carrera confirmPayment con reloj vencido vs expireOrder: siempre late_confirmed, nunca paid, sin order.paid"`, `"dos confirmPayment concurrentes tardíos: un solo caso, un solo audit, mismo lateConfirmationId"`, `"webhook y poll concurrentes sobre pedido expirado convergen a un solo late_confirmed"`; `tests/pagos/binance-poll.test.ts` → `"webhook y poll concurrentes..."` (o en el archivo de concurrencia).

### AC-LP-10 — Recovery de fallo parcial y atomicidad (nivel 3)

- Fallo inyectado después de persistir el pago tardío o al insertar el caso/audit/`needs_attention` revierte **todo** la TX: `payments` sigue en su estado previo, no existe fila late, no queda audit ni `needs_attention=true`, no hay job; un reintento posterior funciona normal.
- Rollback explícito de una TX que ejecutó confirmación tardía deja cero rastros parciales.
- Resolución admin: si falla la escritura de auditoría, revierte también la transición del caso (queda `open`, `resolved_by/at` nulos); no hay estado parcial.
- **Sentinel:** `tests/pagos/late-payment.test.ts` → `"fallo inyectado en pago tardío revierte pago, caso, needs_attention y audit"`, `"rollback de TX tardía no deja rastros parciales"`; `tests/admin/late-payments.test.ts` → `"fallo de audit revierte la resolución y deja el caso open"`.

### AC-LP-11 — Migración, constraints e índices

- La migración `NNNN_pagos_pago_tardio.sql` aplica sobre BD limpia y sobre la actual; `payments.status` acepta `late_confirmed`; `ck_payment_late_confirmed` exige `confirmed_at` y `amount_received` para `late_confirmed`; `payment_late_confirmations` rechaza `payment_id` duplicado (unique), `reason`/`source`/`status` fuera de enum, `correlation_id` vacío, fila `open` con `resolved_*`, resuelta sin `resolved_by/at`, `resolved_discarded` sin nota y nota >300; `ix_payment_late_open` existe (parcial `status='open'`).
- `down` falla con evidencia existente (no borra) y revierte limpio en BD sin datos tardíos (restaura `payments_status_check` sin `late_confirmed`, elimina tabla/índice/columna).
- **Sentinel:** `tests/pagos/late-payment-migration.test.ts` → `"migración NNNN: constraints de payments/casos y guardia down con evidencia"`; `npm run test:migrations` verde.

### AC-LP-12 — Cola admin: visible, paginada, FIFO, allowlist

- `listLatePayments` (lectura admin con `runAdminRead`, `no-store`) devuelve solo casos `open`, orden FIFO `(created_at ASC, id ASC)`, paginación keyset con `nextCursor` estable, `total` con el mismo `WHERE`, `limit` 1..50; cursor inválido ⇒ `VALIDATION_FAILED`; input con campos extra ⇒ rechazado; sin sesión 401 y no-admin 403.
- Cada ítem cumple la allowlist exacta del contrato (sin `raw_confirmation`, `qr_payload`, `checkout_url`, email/nombre, IP ni datos de entrega); montos string.
- Un pago tardío recién persistido aparece en la cola; al resolverse desaparece de `open` (y el total baja).
- **Sentinel:** `tests/admin/late-payments.test.ts` → `"cola admin lista solo casos open paginados FIFO por (created_at,id) con total estable"`, `"DTO de cola admin no expone raw_confirmation, qr_payload, email ni datos de entrega"`, `"listLatePayments exige admin (401/403)"`, `"pago tardío aparece en la cola y desaparece al resolverlo"`.

### AC-LP-13 — Resolución admin: máquina de estados, autorización, validación y auditoría

- Tres resoluciones (`fulfilled_manually`, `refunded_externally`, `discarded`) actualizan `status='resolved_*'`, `resolved_by=actor`, `resolved_at`, `resolution_note` (opcional ≤300; obligatoria no vacía en `discarded`); escriben audit `payments.late_confirmation.resolved` con `correlation_id` del caso y `admin.late_payment.resolve` con allowlist `{status}`; ambos en la misma TX.
- La resolución **no** modifica `orders`/`payments`/`jobs`/`stock_units`/`wallets`/`wallet_ledger` ni crea `refunds`; `orders.needs_attention` queda como estaba (no se auto-limpia).
- Seguridad: sin sesión 401; `customer`/`reseller` 403; input extra ⇒ 422; `discarded` sin motivo o >300 ⇒ 422 con `fields.reason`; id malformado ⇒ 422; id inexistente ⇒ 404 `RESOURCE_NOT_FOUND`; caso no `open` ⇒ 409 `LATE_PAYMENT_ALREADY_RESOLVED`; rate limit propio 60/h + global ⇒ 429 `RATE_LIMITED` y evento de seguridad; SQL parametrizado; nunca se acepta estado/monto/motivo fuera del schema.
- Replay/segundo intento no muta ni duplica audit. Fallo de audit revierte transición (AC-LP-10).
- **Sentinel:** `tests/admin/late-payments.test.ts` → `"resolveLatePayment registra resolución, resolved_by/at y audits sin mover dinero/pedido/stock"`, `"resolveLatePayment rechaza input extra, no admin, motivo faltante, id inexistente y caso ya resuelto"`, `"replay de resolución no produce segundo audit ni cambio"`.

### AC-LP-14 — Superficie admin visible y usable

- `/admin/pedidos` muestra la pestaña/sección **“Pagos tardíos”** con los casos `open`: pedido (`publicCode`), método, monto esperado/recibido y moneda, estado del pedido, motivo, fecha, correlación y acciones de resolución; paginación “Ver más” en servidor; estados loading/vacío/error accesibles (`role="alert"`/anuncios); sin cálculo de montos en cliente; el motivo de descarte se captura en modal y se envía solo en `discarded`.
- La confirmación manual de QR tardía muestra mensaje claro de “pago tardío registrado para conciliación” (no “pedido pagado” ni error genérico) y refresca la lista de pendientes; la UI extiende componentes/tokens admin existentes (conformidad visual de `sdd-verify`).
- **Sentinel:** `tests/admin/late-payments-panel.test.ts` (estático/componente) → `"AdminLatePaymentsPanel se monta en /admin/pedidos con paginación y acciones de resolución"`, `"panel no calcula ni envía montos; motivo solo para descartar"`, `"confirmación QR tardía informa conciliación y refresca la lista"`.

### AC-LP-15 — No regresión del flujo normal y compatibilidad de consumidores

- Pedido `pending_payment` con `expires_at > now` (o `null`) sigue: `payments.status='confirmed'`, `orders.status='paid'`, 1 job `order.paid`, 0 filas late, 0 audit late, `outcome:'confirmed'`, `lateConfirmationId:null`; wallet debita normal; QR normal idempotente; Binance `MATCH` normal confirma y poll cuenta `confirmed`; `MISMATCH`/`NOT_YET` sin cambios.
- Tests existentes que se adaptan **solo** por el cambio de contrato declarado (sin relajar intención): `tests/pagos/confirm-race.test.ts` (el caso “pago tardío” ahora espera `late_confirmed`, caso `order_expired`, 0 jobs, stock available, `needs_attention=true` en vez de `ORDER_NOT_PAYABLE`+`pending`), `tests/pagos/qr-bob.test.ts` y `tests/admin/qr-confirm.test.ts` (DTO/audit con `outcome`/`lateConfirmationId`; allowlist de audit actualizada), `tests/pagos/binance-apply-query.test.ts` y `tests/pagos/binance-poll.test.ts` (shape de `MATCH` con outcome; conteo skipped). Ningún otro assert existente se borra ni se debilita.
- Suites verdes: `npm run test:pagos`, `npm run test:admin-suite`, `npm run test:checkout`, `npm run test:antifraude` (para `rejectHold`/stock), `npm run test:unit`, `npm run test:migrations`, `npm run sdd:verify` (gates del recibo) y `npm run sdd:arch`.
- **Sentinel:** suites existentes + nuevos archivos de AC-LP-01..14; `tests/pagos/late-payment-regression.test.ts` → `"confirmación pagable mantiene confirmed+paid+job y no crea caso tardío"`.

### AC-LP-16 — Seguridad y logging de eventos

- Confirmación tardía: no se loguea `raw_confirmation`/`qr_payload`/secretos; el log de seguridad (si existe sink) puede registrar ids/correlación sin PII. Resolución admin: rol verificado en servidor, rate limit, auditoría; 404/403 no filtran si un id existe (mismo código que inexistente/no-admin).
- Eventos de seguridad existentes (`authz_denied`, `rate_limited`) se disparan en la resolución admin vía `runAdminMutation`; no hay endpoint público nuevo ni debug/seed.
- **Sentinel:** cubierto por AC-LP-12/13/05 (`tests/admin/late-payments.test.ts`, `tests/pagos/late-payment.test.ts`); `tests/admin/authz-matrix.test.ts` incluye la nueva action `resolveLatePaymentAction`/`listLatePaymentsAction` si la matriz lista actions admin.

### AC-LP-17 — Mutation testing del módulo crítico (si configurado)

- El módulo puro de clasificación (`late-payment-policy`) y la transición de confirmación tardía quedan cubiertos por mutación con `npm run mutation:pagos` (Stryker config existente) o, si el script no aplica al path nuevo, se declara en `sdd-verify` la configuración/ajuste mínimo. No deben sobrevivir mutantes en el predicado de pagabilidad ni en la decisión `confirmed` vs `late_confirmed`.
- **Sentinel:** reporte de mutación en apply/verify con score del módulo nuevo y mutantes sobrevivientes justificados (o deuda explícita en el recibo).

### Sentinels — resumen de archivos y casos mínimos

| Archivo | Casos sentinels mínimos |
|---|---|
| `tests/pagos/late-payment-policy.test.ts` | `"pagable iff pending_payment y (expires_at null o > now); resto late"`, `"pending_payment con expires_at == now → effective_expired"`, `"expires_at null con pending_payment → pagable"`, `"expired/cancelled/paid/fulfilling/completed → razón correspondiente"`, `"property: clasificación pagable ⇔ pending_payment && (expires_at null || expires_at > now)"` |
| `tests/pagos/late-payment.test.ts` | `"confirmPayment con expires_at vencido y status pending_payment registra late_confirmed sin lanzar"`, `"wallet tardío no inserta purchase_debit ni cambia balance"`, `"confirmPayment tras expireOrder registra late_confirmed y conserva order expired y stock available"`, `"confirmPayment sobre cancelled registra reason order_cancelled"`, `"sobre paid/fulfilling/completed registra reason order_not_payable"`, `"audit de pago tardío no contiene PII, payload crudo ni montos"`, `"replay de confirmación tardía devuelve el mismo lateConfirmationId y no duplica caso/audit/job"`, `"fallo inyectado en pago tardío revierte pago, caso, needs_attention y audit"`, `"rollback de TX tardía no deja rastros parciales"` |
| `tests/pagos/late-payment-concurrency.test.ts` | `"expireOrder espera lock de orders y luego decide con estado actualizado"`, `"carreras repetidas confirm/expire no producen deadlock (40P01)"`, `"carrera confirmPayment vs expireOrder sobre pedido vigente: paid+reserved o expired+late_confirmed+available; nunca paid con stock liberado ni pago perdido"`, `"carrera confirmPayment con reloj vencido vs expireOrder: siempre late_confirmed, nunca paid, sin order.paid"`, `"dos confirmPayment concurrentes tardíos: un solo caso, un solo audit, mismo lateConfirmationId"`, `"webhook y poll concurrentes sobre pedido expirado convergen a un solo late_confirmed"` |
| `tests/pagos/qr-bob.test.ts` | `"admin QR sobre pedido expirado registra late_confirmed y responde ok con lateConfirmationId (sin 409)"` |
| `tests/pagos/binance-apply-query.test.ts` | `"applyBinanceQueryToPayment MATCH sobre pedido expirado registra late_confirmed sin order.paid"` |
| `tests/pagos/binance-poll.test.ts` | `"poll con pago tardío cuenta skipped, no confirmed"` |
| `tests/pagos/binance-late.test.ts` | `"webhook Binance con pedido expirado devuelve handled true y pago late_confirmed"` |
| `tests/pagos/late-payment-migration.test.ts` | `"migración NNNN: constraints de payments/casos y guardia down con evidencia"` |
| `tests/pagos/late-payment-regression.test.ts` | `"confirmación pagable mantiene confirmed+paid+job y no crea caso tardío"` |
| `tests/admin/late-payments.test.ts` | `"cola admin lista solo casos open paginados FIFO por (created_at,id) con total estable"`, `"DTO de cola admin no expone raw_confirmation, qr_payload, email ni datos de entrega"`, `"listLatePayments exige admin (401/403)"`, `"pago tardío aparece en la cola y desaparece al resolverlo"`, `"resolveLatePayment registra resolución, resolved_by/at y audits sin mover dinero/pedido/stock"`, `"resolveLatePayment rechaza input extra, no admin, motivo faltante, id inexistente y caso ya resuelto"`, `"replay de resolución no produce segundo audit ni cambio"`, `"fallo de audit revierte la resolución y deja el caso open"`, `"audit_log sigue append-only para auditoría de pagos tardíos"` |
| `tests/admin/late-payments-panel.test.ts` | `"AdminLatePaymentsPanel se monta en /admin/pedidos con paginación y acciones de resolución"`, `"panel no calcula ni envía montos; motivo solo para descartar"`, `"confirmación QR tardía informa conciliación y refresca la lista"` |
| `tests/admin/qr-confirm.test.ts` | `"confirmación QR tardía devuelve outcome late_confirmed y audita sin montos"` |

### Pruebas de concurrencia (diseño mínimo obligatorio en apply)

Todas corren sobre PostgreSQL real `playnex_spectardio_test` (`DATABASE_URL_TEST`, `playnex-pg-test` en `127.0.0.1:5433`), con migraciones reales y teardown garantizado; no se mockea la BD ni `expireOrder`.

- **Serialización determinista por lock:** para forzar “confirm primero” se ejecuta `confirmPayment` en la TX A hasta antes del commit (la TX sostiene lock de `orders`), se lanza `expireOrder` en la TX B y se verifica que B espera el lock de `orders`; al commitear A, B decide con el estado actualizado. Para forzar “expire primero”, la TX A ejecuta `expireOrder` y sostiene la TX abierta (lock de `orders`); la TX B ejecuta `confirmPayment` y espera; al commitear A, B clasifica `order_expired` y registra `late_confirmed`.
- **Concurrencia real:** además se ejecutan pares en `Promise.all` (N≥8) con el reloj inyectado; se captura cualquier error y se falla si aparece `40P01` (deadlock) o si se viola el invariante de resultado. Para el caso vigente se siembra `expires_at` futuro (reloj fijo); para el vencido, `expires_at <= now` con reloj fijo.
- **Replays concurrentes:** dos conexiones confirman el mismo pago tardío a la vez; la unicidad `payment_id` + lock de `orders` garantiza un solo caso/audit; ambas promesas resuelven con el mismo `lateConfirmationId` (o la perdedora reintenta y ve el mismo) sin error de unicidad no manejado.
- **Webhook/poll concurrentes:** se testea el mismo pago con `applyBinanceQueryToPayment` desde dos conexiones (`source:'webhook'` y `'poll'`) sobre pedido expirado; una inserta el caso, la otra converge por lock/idempotencia; el proveedor recibe `handled:true`; un solo `order.paid` ausente.
- **`expireOrder` + `confirmPayment` sobre pedido vigente:** invariantes exactas de AC-LP-09; nunca `orders.status='paid'` con stock `available`, nunca pago abierto al final, nunca dos jobs, nunca `ORDER_NOT_PAYABLE` lanzado por confirmación tardía.
- **Reloj determinista:** todos los casos usan `clock` inyectable (sin `Date.now()` en lógica); no se usan `setTimeout`/retries para esquivar carreras.


### Deuda explícita

- **Reactivación automática de pedido (D4):** diferida; requiere spec posterior con re-reserva atómica multi-ítem, política de expiración y concurrencia/sobreventa. Costo de no hacerla ahora: todo pago tardío se resuelve manualmente en admin (volumen operativo).
- **Conciliación de `mismatch` (`specs/pagos-montos`):** sigue sin acción admin que confirme/reembolse; este spec no la absorbe ni crea flujo conjunto. Costo: revisión manual fuera de esta cola.
- **Reembolsos integrados con proveedores (D5):** fuera de alcance; `refunded_externally` solo registra que el admin lo hizo fuera.
- **Mutation testing (AC-LP-17):** si `mutation:pagos` no cubre el path nuevo, queda reporte/ajuste mínimo en apply/verify.
- **Loop/retry en `binance-poll` tras tardío:** el pago sale de `status='pending'` y no se reconsulta; si el proveedor reenvía el webhook, `handleBinancePayWebhook` con `late_confirmed` responde `handled:true` idempotente (no hay reintento infinito).
- **Specs sellados:** 6 filas de la tabla de enmiendas (5 con conflicto de AC/contrato + `pagos-montos`) quedan pendientes de enmienda aprobada por dev; no se editaron en este ciclo.


## Tasks

- T1 (S1) inline hecho (cd00cd1) — AC-LP-01..04, AC-LP-08: predicado de pagabilidad puro y confirmación tardía que registra en vez de rechazar; orden de locks serializado. Evidencia: `late-payment-policy.ts`, `confirm-payment.ts`, `expire-order.ts`, tests de policy/late/concurrency verdes.
- T2 (S2) inline hecho (cd00cd1) — AC-LP-05, AC-LP-16: auditoría de confirmación tardía con correlación y allowlist; logging de eventos. Evidencia: audit `payments.late_confirmation.recorded` y allowlist verificados en `late-payment.test.ts`/`late-payments.test.ts`.
- T3 (S3) inline hecho (cd00cd1) — AC-LP-06: idempotencia y replay de confirmación tardía. Evidencia: replay devuelve mismo `lateConfirmationId` sin duplicar caso/audit/job.
- T4 (S4) inline hecho (cd00cd1) — AC-LP-07: cubrir QR manual, Binance webhook/poll y wallet con el mismo camino. Evidencia: tests qr-bob, binance-apply-query, binance-poll, binance-late, admin qr-confirm.
- T5 (S5) inline hecho (cd00cd1) — AC-LP-09, AC-LP-10: concurrencia confirmación vs expireOrder y recovery de fallo parcial (BD real, nivel 3). Evidencia: `late-payment-concurrency.test.ts` (locks reales, Promise.all, sin 40P01) y fallos inyectados con rollback.
- T6 (S6) inline hecho (cd00cd1) — AC-LP-11: migración, constraints e índices (diseño en Specs → migración propuesta). Evidencia: `0042_pagos_pago_tardio.sql` (renumerada desde `0030` al mergear con main), `late-payment-migration.test.ts`, `test:migrations` verde, snapshot `db/schema.sql` + índice regenerado.
- T7 (S7) inline hecho (cd00cd1) — AC-LP-12..14: cola admin de pagos tardíos (visible, FIFO, resolución con máquina de estados y auditoría). Evidencia: `late-payments.ts` data/application/actions, panel en `/admin/pedidos`, tests `late-payments.test.ts`/`late-payments-panel.test.ts`/matriz authz.
- T8 (S8) inline hecho (cd00cd1) — AC-LP-15, AC-LP-17: no regresión del flujo normal y mutation del módulo crítico. Evidencia: `late-payment-regression.test.ts`, suites verdes en recibo, `mutation:pagos` 97.31% global y `late-payment-policy.ts` 30 killed / 0 survived.
## Log

- L1: pedido original no registrado (Engram sin prompts; primera mención: specs/pagos-pago-tardio/spec.md, exploración por el hueco de dinero descubierto en checkout-reanudar R5).
- L2: migración SDD→ODD (ronda 7): spec original movida a docs/specs-historico/pagos-pago-tardio/spec.md (sello dev 2026-12-14 sha256:ce4fe8c82766). Este documento la sucede; criterios y decisiones D1-D5 textuales.
- L3: sin código en main: la spec está integrada como documentos, el apply nunca corrió. Es bloqueante para vender con dinero real (D-LATE-PAYMENT de checkout-reanudar).
- L4 (2026-12-15): apply T1–T6 reanudado tras aprobación de Specs. Implementados `classifyOrderForConfirmation` puro con reloj inyectable, `confirmPayment` con resultado `late_confirmed`, auditoría correlacionada con allowlist, replay idempotente, cobertura de QR/Binance webhook+poll/wallet, locks `orders → payments → late/wallets` y `expireOrder` con `orders FOR UPDATE`, recovery por rollback y migración `0030_pagos_pago_tardio.sql` con guardia down. Risk: item 1 (migración/datos), item 2 (authz admin/rate limit), item 3 (contratos `ConfirmPaymentResult`/`ApplyBinanceQueryResult`/audit), item 4 (locks/concurrencia); verificación: suites pagos/checkout/admin contra PG real, tests de concurrencia/migración y recibo.
- L5 (2026-12-15): T7 implementado: cola admin FIFO keyset `(created_at ASC, id ASC)` con allowlist estricta, acciones `listLatePaymentsAction`/`resolveLatePaymentAction`, resolución terminal validada, rate limit 60/h propio, auditoría doble en TX, `LATE_PAYMENT_ALREADY_RESOLVED` 409 y panel “Pagos tardíos” en `/admin/pedidos` con modal de descarte; matriz authz actualizada. Ajustes de robustez: limpieza transaccional aislada para casos abiertos residuales de corridas previas en tests admin, wrapper transaccional en poll Binance y esquema temporal para test down de migración. Risk: item 2 (authz/acciones admin), item 3 (DTOs/auditoría/UI); verificación: `tests/admin/late-payments.test.ts`, `late-payments-panel.test.ts`, `authz-matrix.test.ts`.
- L6 (2026-12-15): T8 cerrado: `late-payment-regression.test.ts` cubre flujo pagable normal; `mutation:pagos` ampliado con `late-payment-policy.ts` y su test runner. Resultado observado `reports/mutation/pagos.json` (2026-12-15 16:37): `late-payment-policy.ts` 30 Killed / 0 Survived (12 Ignored); global 181/(181+5) = 97.31% (176 Killed + 5 Timeout / 186); sobrevivientes preexistentes en `amount-match.ts` (1) y `money.ts` (4), justificados como deuda ajena al path nuevo. Snapshot `db/schema.sql` actualizado con migración 0030 e índice de esquema regenerado/verificado con `schema-index --check`. Risk: item 6 cubierto (mutación/tests); sin cambios de producción en T8.
- L7 (2026-12-15): recibo SDD final: `PLAYNEX_TEST_DB=playnex_spectardio_admin_test NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify` exit 0, tree `09a8aec3018c3398f0b21f45928112cd209844b0` (commit `cd00cd1` coincide con ese tree). Antes del recibo final se corrigieron dos errores de typecheck destapados por el primer verify (`export type { LatePaymentQueueRow }` sin import y narrowing de unión en test de concurrencia) y la contaminación de la cola admin por casos abiertos acumulados en la BD de tests (aislamiento por helper dentro de la TX con rollback). La guía de 400 líneas se superó (4076 líneas stageadas; 3932 en el commit) porque la solución correcta abarca 18 ACs con migración, máquina de estados, cola admin UI, tests de concurrencia/recovery, snapshot de esquema e índice regenerado; no se partió artificialmente. Suites finales: pagos 222/222, admin 294/294, checkout 178/178, storefront 171 pass/6 skip, tests:pg/migrations/catálogo/resto verdes; build/typecheck/lint/arch/unit verdes.

=== RECIBO SDD ===
tree 09a8aec3018c3398f0b21f45928112cd209844b0
head 7773866ace0ab1a91258479ee0b0dfb46e0adb57
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
build: exit 0 · npm run build
test:pg-db-integration: exit 0 · node scripts/pg-test-preflight.mjs --require --run "node --test scripts/pg-test-db.integration.test.mjs"
test:cuenta: exit 0 · npm run test:cuenta
test:email: exit 0 · npm run test:email
test:theme: exit 0 · npm run test:theme
test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
test:pg: exit 0 · npm run test:pg
test:entrega: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"
test:pagos: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"
test:antifraude: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"
test:admin: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:admin-suite"
test:storefront: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:storefront"
test:checkout: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"
test:acceso: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"
test:ops: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"
test:paginas: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"
test:home-editable: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"
test:migrations: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"
test:catalogo: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"
test:pg-isolation: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================

- L8 (2026-12-15): verificación final por AC: AC-LP-01..17 ✅ contra recibo/suites anteriores; seguridad revisada (allowlist DTO, authz 401/403, rate limit 429 + eventos, input estricto, SQL parametrizado, sin PII/secretos en audit); frontend revisado (panel con semántica, modal accesible, acciones deshabilitadas durante submit, tokens existentes, sin cálculo de montos en cliente); contrato de errores con `LATE_PAYMENT_ALREADY_RESOLVED` 409 y catálogo; migración reversible con guardia anti-destrucción y snapshot canónico actualizado. Estado: cerrada. Próximo paso: revisión/PR humano (no se pushea ni mergea por iniciativa). 📚 Referencias cargadas: verificacion/SKILL.md, constitution-fases.mdc, constitution-codigo.mdc, mutation-testing/SKILL.md, database/SKILL.md.

- L9 (2026-12-19): integración en main tras F1–F8. La rama se basó en `7773866` (15-dic) y main avanzó con la hoja de ruta; al mergear se resolvieron los conflictos de `src/app/(admin)/admin/pedidos/page.tsx` (se conserva la lista unificada con filtros de F6 y se monta el panel de pagos tardíos en Suspense; la cola «Pagos por confirmar» permanece en `/admin/configuracion/pagos`), `src/features/payments/lib/qr-bob.ts` (flujo `late_confirmed` + `correlation_id` en audit) y el documento ODD. La migración `0030_pagos_pago_tardio.sql` se renumeró a `0042_pagos_pago_tardio.sql` porque main ya ocupa 0030–0041; su `up` es idempotente con `audit_log.correlation_id` de 0035. El `down` de `0035_hardening_observabilidad.sql` se ajustó a la versión renumerada `0042` y tolera que `0042` ya haya soltado la columna (fallaba el ciclo completo de downs en BD efímera con `42703`); se actualizó `tests/observabilidad/db/audit-migration-0035.test.ts` a la guardia 0042 con el caso de columna ya ausente, y se verificó bajando todas las migraciones hasta 0025 y re-aplicando con bootstrap. `db/schema.sql` y `.cursor/skills/database/schema/**` se regeneraron con dbmate dump + schema-index desde la BD local de tests. `tests/paginas/content-actions.test.ts` pasó a usar una base efímera propia: creaba páginas y versiones append-only que no se pueden borrar y acumulaban filas en la BD compartida hasta romper `U-12 listContentPages` (paginación exacta); se recrearon las bases locales de test `playnex_s1_test` y `playnex_int14_test` para descartar esas filas residuales de tests previos (datos solo de test). Verificación: typecheck, test:migrations, test:paginas 169/169 sin residuos (content_pages = 2 legales), test:pagos 222/222, test:admin-suite 369/369, test:checkout 179/179 y recibo SDD sensible completo antes del commit del merge. Sin backups ni cambios de producción.

- L10 (2026-12-19): mergeado en main en `b17b9e4` ("merge: integrar pago tardío con cola admin y migración 0042"); recibo SDD verde 27/27 sobre tree `7f1c0438c699`; rama local `feat/pagos-pago-tardio` eliminada (estaba mergeada). Se amplió el `Paths:` del documento para cubrir `db/migrations/0035_hardening_observabilidad.sql` y su test de migración, por el ajuste de compatibilidad del down con la renumeración 0042. Feature cerrada en main.

- L11 (2026-12-19): deuda de baseline PROD cerrada. La DB de producción (`playnex_pgprod`, contenedor Postgres del VPS) estaba en `0038`; se aplicaron `0039_productos_requisitos_instrucciones_html`, `0040_provider_product_images`, `0041_manual_fulfillment_type` y `0042_pagos_pago_tardio` desde el SQL de cada migración, en transacción con registro en `schema_migrations`, vía `psql` remoto sin exponer secretos. Verificado en read-only: versiones `0039..0042` presentes; `provider_product_images` y `payment_late_confirmations` creadas; columnas de requisitos/instrucciones y `manual_fulfillment_type`/`provider_product_image_id` presentes; 7 constraints nuevas, `payments_status_check` con `late_confirmed` y 4 índices nuevos. Sin backups (OK explícito del dev "nada de backups") y sin tocar la app desplegada ni hacer push.
