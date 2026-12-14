# Spec — Pagos: pago tardío (dinero recibido sobre pedido no pagable)

> Feature: `pagos-pago-tardio` · Fecha: 2026-12-14
> Base: `origin/main` (`51db9b5`) · Worktree: `../playnex-spec-tardio` · Rama: `spec/pagos-pago-tardio`
> Explore: `specs/pagos-pago-tardio/explore.md` (evidencia re-verificada en el repo).
> **SOLO SPECS en este ciclo:** no se toca `src/**`, `db/**`, `tests/**`, scripts, schema ni la app. No hay `apply` acá.
> Camino crítico nivel 3 (dinero). Deuda que cierra: `D-LATE-PAYMENT` de `specs/checkout-reanudar` (bloqueante para vender con dinero real).
> Decisiones D1–D5 tomadas por el dev; este spec las fija en ACs verificables. `Aprobado por dev` queda para el sello con `sdd-gate`.

## Paths en scope

- `specs/pagos-pago-tardio/**`
- `db/migrations/*_pagos_pago_tardio.sql`
- `.cursor/skills/database/schema/schema.sql`
- `.cursor/skills/database/schema/notes.md`
- `db/schema.sql`
- `src/features/payments/**`
- `src/features/checkout/**`
- `src/features/admin/**`
- `src/app/(admin)/admin/**`
- `src/app/api/webhooks/**`
- `src/app/api/cron/**`
- `src/lib/errors/codes.ts`
- `tests/pagos/**`
- `tests/admin/**`
- `tests/checkout/**`
- `scripts/run-pagos-tests.mjs`
- `scripts/run-admin-tests.mjs`

> `src/lib/errors/codes.ts` se incluye **solo** para agregar el código nuevo `LATE_PAYMENT_ALREADY_RESOLVED` (409) sin renombrar existentes; no se duplica en otros specs de este ciclo.

## Problema

Hoy un pago confirmado puede perderse en silencio:

1. **Sin verificar `expires_at`:** `confirmPayment` (`src/features/payments/lib/confirm-payment.ts:42-164`) bloquea `payments` y luego `orders`, pero solo exige `order.status === 'pending_payment'`. No lee `orders.expires_at`. Si el cron de expiración no corrió, un pago con `expires_at <= now` se acepta como `confirmed` + `orders.paid` + job `order.paid`; contradice `specs/pagos/spec.md:61` (“Pedido `pending_payment`, no expirado”) y la semántica efectiva de R2 de `checkout-reanudar` (la UI ya puede estar mostrando “expirado” y “Volver a comprar”).
2. **Después de `expireOrder`:** `expireOrder` (`src/features/checkout/lib/expire-order.ts:17-35`) pasa el pedido a `expired` y libera stock; `confirmPayment` ve `order.status !== 'pending_payment'` y lanza `ORDER_NOT_PAYABLE` (409) antes de escribir. El pago queda en `created`/`pending`; el dinero entró pero no queda rastro de conciliación ni evento de auditoría que ligue la confirmación al pedido.
3. **Cobertura de caminos:** el mismo agujero aplica a QR manual (`qr-bob.ts:39-84`), Binance webhook/poll (`binance-webhook.ts`, `binance-poll.ts`, `binance-apply-query.ts`) y wallet (`payWithWallet`), porque todos delegan en `confirmPayment`. El audit de QR se inserta recién después de `confirmPayment`, así que un 409 no deja audit.
4. **Cola admin ciega:** `src/features/admin/data/pending-qr.ts:26` solo lista QR `created|pending` y no contempla un estado de dinero recibido sin pedido pagable. No hay cola de conciliación ni opciones auditadas para resolver.
5. **Locks inconsistentes:** los caminos de confirmación bloquean `payments` antes que `orders`; `expireOrder` bloquea `orders` (UPDATE) antes que `stock_units`. Sin orden único, la carrera confirmación vs expiración puede depender del timing y no hay garantía explícita de serialización.

Resultado actual: si el cliente pagó tarde, el dinero entra y no queda ni rastro ni cola de revisión. **Es bloqueante para vender con dinero real.**

## Decisiones vinculantes (D1–D5)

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

## Contrato y superficies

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

## Migración propuesta — `NNNN_pagos_pago_tardio.sql`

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

## Criterios de aceptación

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

## Sentinels — resumen de archivos y casos mínimos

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

## Pruebas de concurrencia (diseño mínimo obligatorio en apply)

Todas corren sobre PostgreSQL real `playnex_spectardio_test` (`DATABASE_URL_TEST`, `playnex-pg-test` en `127.0.0.1:5433`), con migraciones reales y teardown garantizado; no se mockea la BD ni `expireOrder`.

- **Serialización determinista por lock:** para forzar “confirm primero” se ejecuta `confirmPayment` en la TX A hasta antes del commit (la TX sostiene lock de `orders`), se lanza `expireOrder` en la TX B y se verifica que B espera el lock de `orders`; al commitear A, B decide con el estado actualizado. Para forzar “expire primero”, la TX A ejecuta `expireOrder` y sostiene la TX abierta (lock de `orders`); la TX B ejecuta `confirmPayment` y espera; al commitear A, B clasifica `order_expired` y registra `late_confirmed`.
- **Concurrencia real:** además se ejecutan pares en `Promise.all` (N≥8) con el reloj inyectado; se captura cualquier error y se falla si aparece `40P01` (deadlock) o si se viola el invariante de resultado. Para el caso vigente se siembra `expires_at` futuro (reloj fijo); para el vencido, `expires_at <= now` con reloj fijo.
- **Replays concurrentes:** dos conexiones confirman el mismo pago tardío a la vez; la unicidad `payment_id` + lock de `orders` garantiza un solo caso/audit; ambas promesas resuelven con el mismo `lateConfirmationId` (o la perdedora reintenta y ve el mismo) sin error de unicidad no manejado.
- **Webhook/poll concurrentes:** se testea el mismo pago con `applyBinanceQueryToPayment` desde dos conexiones (`source:'webhook'` y `'poll'`) sobre pedido expirado; una inserta el caso, la otra converge por lock/idempotencia; el proveedor recibe `handled:true`; un solo `order.paid` ausente.
- **`expireOrder` + `confirmPayment` sobre pedido vigente:** invariantes exactas de AC-LP-09; nunca `orders.status='paid'` con stock `available`, nunca pago abierto al final, nunca dos jobs, nunca `ORDER_NOT_PAYABLE` lanzado por confirmación tardía.
- **Reloj determinista:** todos los casos usan `clock` inyectable (sin `Date.now()` en lógica); no se usan `setTimeout`/retries para esquivar carreras.

## Specs sellados a enmendar después (NO editados en este ciclo)

> Ningún spec sellado se modificó en esta sesión (solo `specs/pagos-pago-tardio/`). Esta tabla deja el conflicto concreto para el ciclo de enmiendas/apply posterior; el sello vigente de cada uno se preserva hasta que el dev apruebe su enmienda.

| Spec sellado | Conflicto concreto (AC / contrato) | Paths en conflicto | Acción de enmienda futura |
|---|---|---|---|
| `specs/pagos/spec.md` | `:61` declara precondición “Pedido `pending_payment`, no expirado” que recién ahora se implementa vía `late_confirmed`; `:64` “OK → `confirmed` + `paid` + job `order.paid`” asume que todo match es pagable y debe separar “pagable” de “tardío”; `:79` QR manual confirm no contempla resultado tardío; `:107-112` evento `order.paid` sigue intacto pero debe aclararse que no se emite en tardío. | `src/features/payments/**`, `src/app/api/webhooks/**`, `tests/pagos/**` (coinciden con Paths de este spec). | Enmienda de Pagos: incorporar estado `late_confirmed`, máquina D2 y remitir a `pagos-pago-tardio` como fuente de verdad del pago tardío; actualizar precondición `:61`. |
| `specs/antifraude/spec.md` | AC-G1/AC-G5 y flujo del gate asumen que solo un pedido `paid` (vía `order.paid`) entra a evaluación/retención/demora; el pago tardío no debe emitir `order.paid`, no entra a antifraude y no cambia stock `reserved` de un pedido pagado. `AC-G5` menciona `expire-order.ts` y `confirm-payment.ts`; `rejectHold` mantiene locks `orders → refunds` y debe seguir sin ciclo con `orders → payments`. | `src/features/payments/lib/confirm-payment.ts`, `src/features/checkout/lib/expire-order.ts` (listados en Paths de antifraude). | Enmienda aclaratoria: `late_confirmed` queda fuera de `order.paid`/antifraude/demora/retención; explicitar que el orden de locks `orders → payments` convive con `orders → refunds`; no cambia AC-G5 para pedidos `paid`. |
| `specs/admin/spec.md` | AC-ORD-17 (`:180-185`, `:304`) fija “pago/order `expired` ⇒ 409 `ORDER_NOT_PAYABLE`” al confirmar QR; con D1/D2 la confirmación QR tardía responde `ok` con `outcome:'late_confirmed'` y crea caso en cola “Pagos tardíos”. La pestaña “Pagos por confirmar” (`:180`) solo filtra `qr_bob` `created|pending` y no muestra tardíos. `D18` dice “`features/pagos` no se modifica”, pero este ciclo modifica Pagos y añade superficie Admin. | `src/features/admin/**`, `src/app/(admin)/admin/**`, `tests/admin/**` (coinciden con Paths de este spec). | Enmienda Admin ORD: reemplazar el 409 de AC-ORD-17 para pedido vencido por el resultado tardío + cola/tab “Pagos tardíos” + acción de resolución; actualizar `D18` para reconocer la mutación Pagos de pago tardío; mantener allowlist y sin montos del cliente. |
| `specs/checkout-reanudar/spec.md` | R5 (`explore.md:101,126-142`, `spec.md:26`) declara auditoría de solo lectura y “no se modifica `confirmPayment` (R5)”; AC-R2-5 (`spec.md:73-74`) exige tests existentes sin cambios, pero `tests/pagos/confirm-race.test.ts:156-221` cambia su expectativa de `ORDER_NOT_PAYABLE`+`pending` a `late_confirmed`+caso; R2 fija vencimiento efectivo por reloj en lecturas/`startOrderPayment` y ahora el mismo predicado rige `confirmPayment`. | `tests/pagos/**`, `src/features/checkout/**` (Paths del spec de checkout-reanudar). | Enmienda checkout-reanudar: retirar R5 como deuda/no-implementado y apuntar a `specs/pagos-pago-tardio`; precisar que R2 y D3 comparten predicado/reloj; permitir la actualización declarada del test de `confirm-race` (AC-R2-5) sin relajar R2. |
| `specs/entrega-chat/spec.md` | Contrato de `order.release`: `:122-128` documenta que el único productor es antifraude (`normal|delay|approve`) y que Entrega consume `fulfillment/order.release`; un `late_confirmed` no debe generar `order.release`, fulfillment, entrega ni cambio de `order_items`/`deliveries`. AC-E17 cita `releaseStockForOrder`/`expire-order.ts` y debe seguir siendo válido (el pago tardío no libera stock por sí solo; `expireOrder` sí). No hay Paths compartidos directos (nuestro spec no toca `src/features/entrega/**` ni `src/features/chat/**`). | Sin solapamiento de globs con los Paths de este spec; el conflicto es de contrato de eventos/AC (`order.paid`/`order.release`). | Enmienda aclaratoria en Entrega-Chat: un pago tardío nunca produce `order.paid`/`order.release`; la entrega de un caso resuelto manualmente es fuera del sistema (D5) y no se automatiza por esta vía. |
| `specs/pagos-montos/spec.md` | AC-MON-14 y tabla de modo de falla (`:93-102,208-211`) dicen “`MATCH` → `confirmPayment` → `payments.confirmed` + `orders.paid` + job `order.paid`” sin distinguir pedido pagable; con este spec un `MATCH` sobre pedido no pagable persiste `late_confirmed` sin `orders.paid`/job. `MISMATCH`/`NOT_YET` no cambian. | `src/features/payments/**`, `tests/pagos/**` (incluye `binance-apply-query.test.ts`, `binance-poll.test.ts`). | Enmienda pagos-montos: matizar `MATCH` como “pedido pagable ⇒ flujo actual; pedido no pagable ⇒ late_confirmed (spec pagos-pago-tardio)” y ajustar sentinels de `MATCH` tardío. |

### Specs que solo solapan por glob (sin conflicto de AC/contrato en este ciclo)

| Spec | Solapamiento | Por qué no requiere enmienda ahora |
|---|---|---|
| `specs/pagos-reembolsos/spec.md` | Sus paths incluyen `src/features/payments/lib/refund-*.ts` y `tests/pagos/refund-*.test.ts`, alcanzados por `src/features/payments/**` y `tests/pagos/**`. | D5: este feature no toca refunds, wallet credit, `refund-state` ni `approve/rejectRefundRequest`. Los archivos conviven sin cambio de contrato. |
| `specs/pagos/spec.md` (glob) | Ya figura arriba por conflicto de ACs; además solapa paths. | Se lista en la tabla principal, no acá. |
| `specs/admin/...` migración `0009_*` / `0013_*` | `db/migrations/**` de nuestro scope es solo `*_pagos_pago_tardio.sql` (literal acotado), no alcanza migraciones ajenas. | Sin solapamiento real: el glob de este spec está acotado por sufijo de archivo. |
| `specs/checkout-reanudar/spec.md` (paths) | Comparte `src/features/checkout/**` y `tests/pagos/**`; ya figura arriba por conflicto de ACs. | Se lista en la tabla principal. |

## Preguntas abiertas (máximo 3)

1. **Reactivación automática (D4):** ¿confirmás que se descarta en este ciclo y queda como deuda diferida para una spec posterior con re-reserva atómica total-o-nada? (Este spec asume que sí; si querés incluirla ahora, cambia alcance y estimación.)
2. **Nota de resolución `discarded`:** ¿1..300 caracteres es suficiente o preferís otro tope/obligatoriedad para las tres resoluciones? Este spec la exige solo en `discarded` y la deja opcional ≤300 en las otras dos.
3. **Cleanup de `needs_attention`:** ¿confirmás que resolver el caso tardío **no** debe limpiar `orders.needs_attention` automáticamente (se usa la acción existente `clearOrderAttention` con motivo/modal), o querés que la resolución lo limpie si no hay otras señales? Este spec asume no auto-limpiar.

## Desvíos y decisiones de redacción con porqué

- **Sin período de gracia (D3):** aunque la reserva de stock siga viva si el cron no corrió, se rechaza el pago como tardío (`effective_expired`) para ser deterministas y coherente con R2 (la UI ya muestra expirado y ofrece recompra); aceptar según el momento del cron sería no determinista y permitiría doble compra/doble débito.
- **Locks `orders → payments`:** se invierte el orden actual de los caminos de confirmación (hoy `payments → orders`) porque `expireOrder` y `rejectHold` ya empiezan por `orders`; sin un orden único la carrera confirmación/expiración no es serializable y puede haber deadlock. Se documenta en AC-LP-08 y se prueba en AC-LP-09.
- **`payments.status='late_confirmed'` como estado nuevo:** se elige un estado terminal explícito en `payments` (no reutilizar `mismatch`, que significa monto/moneda distinta, ni dejar `pending`, que permite reintentos y oculta el dinero recibido). `failure_reason` queda `NULL` porque no es un fallo de matching; el motivo de tardío vive en el caso (`reason`).
- **Caso separado `payment_late_confirmations`:** permite resolver con auditoría y motivo sin tocar `payments`/`orders`; `payment_id UNIQUE` da idempotencia en base. El `down` aborta si hay evidencia (regla de datos destructivos: la migración no borra dinero recibido).
- **`correlation_id` en `audit_log`:** hoy `audit_log` no tiene columna de correlación; se agrega nullable y sin backfill (aditiva) para cumplir D1 “evento de auditoría con correlación” con el mismo id del caso.
- **`adminConfirmQrBobPayment` deja de lanzar 409 por pedido vencido:** D1 dice que nada de lanzar excepción dejando el pago abierto; se convierte en resultado de negocio `late_confirmed` y se mantiene `ok` en el DTO. Los 409 preexistentes por pago terminal no confirmado (`failed`/`expired`/`mismatch`) se conservan para no tocar `specs/pagos-montos`/`admin` más allá de la enmienda listada.
- **`wallet` tardío no debita:** para no mover dinero sin pedido pagable; el débito se omite en la rama tardía (hoy ocurre antes de validar pedido; se reordena el chequeo para decidir antes de `wallet_ledger`).
- **Sin crear `refunds` automáticamente (D5):** la resolución es solo registro manual; integración con proveedores/wallet queda fuera de alcance.

## Deuda explícita

- **Reactivación automática de pedido (D4):** diferida; requiere spec posterior con re-reserva atómica multi-ítem, política de expiración y concurrencia/sobreventa. Costo de no hacerla ahora: todo pago tardío se resuelve manualmente en admin (volumen operativo).
- **Conciliación de `mismatch` (`specs/pagos-montos`):** sigue sin acción admin que confirme/reembolse; este spec no la absorbe ni crea flujo conjunto. Costo: revisión manual fuera de esta cola.
- **Reembolsos integrados con proveedores (D5):** fuera de alcance; `refunded_externally` solo registra que el admin lo hizo fuera.
- **Mutation testing (AC-LP-17):** si `mutation:pagos` no cubre el path nuevo, queda reporte/ajuste mínimo en apply/verify.
- **Loop/retry en `binance-poll` tras tardío:** el pago sale de `status='pending'` y no se reconsulta; si el proveedor reenvía el webhook, `handleBinancePayWebhook` con `late_confirmed` responde `handled:true` idempotente (no hay reintento infinito).
- **Specs sellados:** 6 filas de la tabla de enmiendas (5 con conflicto de AC/contrato + `pagos-montos`) quedan pendientes de enmienda aprobada por dev; no se editaron en este ciclo.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-14 sha256:ce4fe8c82766
