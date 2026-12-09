# Explore — `pagos-reembolsos` (reembolsos: solicitud, aprobación y rechazo)

> Fase: **sdd-explore** · Fecha: 2026-12-08 · Feature **nueva** (`specs/pagos-reembolsos/`) · **SOLO SPECS** (no se toca `src/`, `db/` ni `tests/`).
> Riesgo: **ALTO** (dinero). Dominio: **complejidad media** → caso de uso + dominio puro, sin Clean Architecture completa.
> Fuente de verdad: el repo. Todo hallazgo de abajo lleva `archivo:línea`.
>
> **Nota de enmienda (2026-12-09, reembolso por ítem — NO altera este registro histórico):** este explore se escribió el 2026-12-08. Quedó **obsoleto** por el esquema real y la decisión DEV: (a) la afirmación «no hay constraint que impida dos `confirmed`» es **falsa** — `uq_payments_one_confirmed` existe en `0001_baseline.sql:429`; (b) **Q4 quedó RESUELTA por el DEV**: `rejectHold` reembolsa todos los ítems no reembolsados vía `createRefund` y está **exento** del tope por ítem (AC-R-22 de `spec.md`); (c) Q1/Q2/Q3 quedaron cerradas como DEC-1/2/3 en `spec.md` (prorrateo por línea, una activa por ítem, texto simple sin motivo interno). La verdad vigente vive en `spec.md`/`design.md`.

## 0. Cómo se hizo esta fase

- Solo lectura: `Read`/`grep` sobre `db/migrations/`, `src/features/payments`, `src/features/antifraud`, `src/features/chat`, `src/lib/errors`, `tests/pagos`, `specs/{pagos,admin,entrega-chat,storefront}`.
- `codegraph_explore` sobre `createRefund`, `adminMarkRefundDone`, `refund_credit`, `wallet_ledger`, `rejectHold`, `approveRefundRequest`.
- Memoria: ver `## Memoria previa consultada`. No se ejecutaron escrituras ni migraciones.

## 1. Problema que esta fase cierra

Hoy existen **dos caminos de reembolso desconectados**:

1. **Automático** (Antifraude): `rejectHold` → `createRefund` acredita billetera en la misma TX, sin decisión humana (`src/features/antifraud/application/reject-hold.ts:99-104`).
2. **Solicitud** (Entrega-Chat): `PaymentRefundPort.requestRefund` **solo** crea `refunds.status='requested'` y no acredita (`specs/entrega-chat/spec.md:149-161`).

**No existe el caso de uso que resuelve la solicitud.** Admin ORD la necesita (`specs/admin/spec.md:163-167`) y el contrato de Pagos la promete (`specs/entrega-chat/spec.md:167-168`): `approveRefundRequest` / `rejectRefundRequest`. `createRefund` **no sirve** para aprobar: inserta una fila **nueva** `done` y acredita, dejando la `requested` colgada (verificado abajo, `refunds.ts:67-99`).

## 2. Evidencia del repo (verificada, no de memoria)

### 2.1 Tabla `refunds` — `0001`

`db/migrations/0001_baseline.sql:565-586`:

| Elemento | Evidencia | Valor |
|---|---|---|
| PK / FK | `:566-570` | `id uuid uuidv7`, `order_id NOT NULL`, `payment_id NOT NULL`, `order_item_id`, `conversation_id` |
| Monto | `:571` | `amount_bob numeric(14,2) NOT NULL CHECK (amount_bob > 0)` |
| Destino | `:573` | `destination CHECK (destination IN ('wallet','original_method'))` |
| **Estado** | `:574` | `status CHECK (status IN ('requested','done','rejected'))` — **no existe `approved`** |
| Motivo / ref | `:575-576` | `reason text`, `external_ref text` |
| Actores | `:577-579` | `requested_by`, `processed_by`, `processed_at` |
| CHECK done | `:583` | `ck_refund_done`: `status<>'done' OR (processed_by IS NOT NULL AND processed_at IS NOT NULL)` |
| Índice | `:585` | `ix_refunds_order (order_id)` |

**No hay** índice por `conversation_id` en `0001` ni unicidad por `(order_id, payment_id)`: dos reembolsos del mismo pedido son insertables hoy (tope = problema de aplicación).

### 2.2 Borrador `0007` (NO commiteado al momento de esta fase; ver `## Propiedades del cambio`)

`db/migrations/0007_entrega_chat.sql` (untracked en el worktree del vecino):

- `:41-46` `refunds.guest_whatsapp text` + `ck_refund_guest_whatsapp_e164` (`^\+[1-9][0-9]{7,14}$`).
- `:53-56` `uq_refunds_one_active_per_conversation` — `UNIQUE (conversation_id) WHERE conversation_id IS NOT NULL AND status IN ('requested','done')`. **`rejected` queda fuera** → permite reintentar.
- `:86-100` `purge_refund_guest_contact()` — purga a 30 días de `status IN ('done','rejected')`.

> ⚠️ Con la máquina de estados de esta spec (`approved`) ese índice **deja un agujero**: un refund `approved` no bloquea un segundo `requested` de la misma conversación. Ver `## Contradicciones` C4 y design §2.

### 2.3 Billetera / ledger — `0001`

- `:600-627` `wallet_ledger`: `amount CHECK (amount <> 0)`, `balance_after` **lo escribe el trigger**, `idempotency_key text NOT NULL UNIQUE` (`:611`).
- `:615-618` `ck_ledger_sign`: `refund_credit`/`purchase_reversal` ⇒ `amount > 0`.
- `:620-622` `ck_ledger_refs`: `refund_credit` ⇒ `refund_id IS NOT NULL`.
- `:626-627` `uq_ledger_one_credit_per_refund (refund_id) WHERE entry_type='refund_credit'` → **un solo crédito por refund**.
- `:632-641` `wallet_apply_entry()` (BEFORE INSERT) suma a `wallets.balance` y rellena `balance_after`; `wallets.balance CHECK (balance >= 0)` (`:595`).
- `:644-645` `wallet_ledger` append-only (`forbid_mutation`).

### 2.4 `createRefund` — `src/features/payments/lib/refunds.ts:24-115`

| Aspecto | Evidencia | Comportamiento |
|---|---|---|
| Lock | `:40-44` | `SELECT ... FROM orders WHERE id=$1 FOR UPDATE` |
| Precondición de estado | `:47-49` | `status` debe ser `paid` **o** `cancelled`, si no `VALIDATION_FAILED` |
| Monto | `:51-55` | `amountBobFromOrder({currency,total,fxRateToBob})` — BOB pasa, USD `half-up(total×fx,14,2)` |
| Destino | `:57` + `refund-policy.ts:4-7` | `user_id` ⇒ `wallet`; invitado ⇒ `original_method` |
| **Registrado** | `:58-100` | crea `wallets` si falta, inserta refund **`status='done'`** con `processed_by=requestedBy`, **inserta ledger** `refund_credit` con `idempotency_key='refund:<id>'` → **acredita al crear** |
| Invitado | `:102-108` | inserta **`status='requested'`**, sin ledger |

**Conclusión 1:** `createRefund` **sí acredita billetera al crear** para registrados, en la misma TX (el trigger suma el saldo). Para invitado solo registra la intención.

### 2.5 `adminMarkRefundDone` — `refunds.ts:118-169`

| Aspecto | Evidencia | Comportamiento |
|---|---|---|
| Validación | `:128` | `external_ref` obligatorio (trim no vacío) |
| Lock | `:134` | `SELECT ... FOR UPDATE` |
| No encontrado | `:138` | `ORDER_NOT_FOUND` (código equivocado para un refund; ver C5) |
| Destino | `:139` | si no es `original_method` ⇒ `FORBIDDEN` |
| Idempotencia | `:140-142` | `done` ⇒ `{alreadyDone:true}` (200, no error) |
| Otro estado | `:143` | si no es `requested` ⇒ `REFUND_ALREADY_DONE` (409) |
| Update | `:146-154` | `requested`→`done` + `processed_by/at` + `external_ref` |
| Auditoría | `:156-166` | `audit_log` `payments.refund.mark_done` |

**Conclusión 2:** `adminMarkRefundDone` trabaja **solo** `original_method` y **solo** desde `requested`. Hoy lo usan únicamente los tests (`tests/pagos/refunds.test.ts:155,162`) — no hay superficie productiva.

### 2.6 Cómo lo usa Antifraude (reject-hold)

`src/features/antifraud/application/reject-hold.ts:86-104`: dentro de **su** TX (decisión + cancelación + stock), llama `createRefund(db, {orderId, paymentId, requestedBy: adminUserId})`.

- Registrado ⇒ el rechazo de retención **acredita billetera sin paso de aprobación** (efecto ya vigente).
- Invitado ⇒ deja `requested` que **nadie resuelve** (no hay cola admin implementada).
- **Riesgo de adyacencia:** si el tope por pedido se aplica también aquí, un pedido con una solicitud de chat previa haría fallar `rejectHold` a mitad de TX.

### 2.7 Lo que espera `PaymentRefundPort`

`specs/entrega-chat/spec.md:149-160` (contrato) y `:161-169` (semántica):

- `requestRefund` **solo** crea `requested` + `conversation_id` + `reason`; **idempotente por conversación** (`requested|done` ⇒ devuelve el mismo `refundId`); un `rejected` previo permite reintentar.
- **No** escribe ledger, **no** marca `done`, **no** acredita (`:161`).
- Pagos resuelve destino y monto en servidor; el chat **no** manda montos (`:162`).
- `guestWhatsapp` opcional, solo invitado, E.164, nunca logueado (`:158-159`).
- **Ítem ya `delivered`**: la solicitud nace igual; decide solo el admin (`:169`).

### 2.8 Lo que asume Admin ORD

`specs/admin/spec.md`:

| AC | Evidencia | Exige |
|---|---|---|
| AC-ORD-7 | `:162` | cola `status='requested'`, FIFO `created_at ASC, id`, DTO con `itemDelivered` |
| AC-ORD-8 | `:163` | wallet: lock `WHERE status='requested' FOR UPDATE`, 0 filas ⇒ `REFUND_ALREADY_PROCESSED` (409); `UPDATE ... done`; ledger `idempotency_key='refund:<refundId>'`; `audit_log` `refund.approve`; **nunca recalcula montos** |
| AC-ORD-9 | `:164` | invitado: `UPDATE ... done, external_ref=$ref WHERE status='requested'` — **sin ledger**; **marca `done` en el mismo paso** |
| AC-ORD-10 | `:165` | `reject`: `reason` trim 1..300, `UPDATE ... rejected WHERE status='requested'`, `audit_log` `refund.reject` `{reason}`; motivo **no** tiene columna |
| AC-ORD-12 | `:167` | rol admin, rate limit, `audit_log` con `ip`, `REFUND_NOT_FOUND` 404, 2 aprobaciones ⇒ 1 ledger + 409 |
| Códigos | `:283-286` | `REFUND_NOT_FOUND` 404, `REFUND_ALREADY_PROCESSED` 409, `REFUND_ACTION_NOT_ALLOWED` 409, `REFUND_REJECT_REASON_REQUIRED` 422 |

**Ninguno de esos 4 códigos existe todavía:** `src/lib/errors/codes.ts` solo tiene `REFUND_ALREADY_DONE` (`:35`, 409) y `REFUND_REQUEST_INVALID` (`:65`, 422).

### 2.9 Dinero (función pura reutilizable)

`src/features/payments/lib/money.ts`: `bobEquivalentFromUsd` (`:58-79`) implementa `round_half_up` a 2 decimales con `BigInt`, sin float; `amountBobFromOrder` (`:82-89`). **Ya cumple** «USD × fx congelado, half-up 14,2» — no se reescribe.

### 2.10 Columnas de soporte

- `orders.total`/`currency`/`fx_rate_to_bob`: `0001:236-241` + `0004_checkout.sql:10,22,46,49` (`currency IN ('BOB','USD')`, `fx_rate_to_bob NOT NULL > 0`).
- `order_items.line_total numeric(14,2) CHECK (line_total = unit_price * quantity)`: `0001:209,225`.
- `payments.amount_bob numeric(14,2) NOT NULL`: `0001:290`.
- `audit_log`: `0001:680-691` (`actor_type`, `actor_user_id`, `action`, `entity_type`, `entity_id`, `before`, `after`, `ip inet`), append-only `:694-696`.

## 3. Semántica actual — resumen en una tabla

| Caso | Quién | Estado inicial | Estado final | Ledger | Evidencia |
|---|---|---|---|---|---|
| Retención rechazada, registrado | Antifraude | — | `done` | sí (+saldo) | `reject-hold.ts:99-104` + `refunds.ts:67-99` |
| Retención rechazada, invitado | Antifraude | — | `requested` | no | `refunds.ts:102-108` |
| Solicitud de chat (cualquiera) | Entrega-Chat | — | `requested` | no | `entrega-chat/spec.md:161` |
| Aprobación, registrado | Admin ORD | `requested` | `done` | sí | `admin/spec.md:163` |
| Aprobación, invitado | Admin ORD | `requested` | `done` | no | `admin/spec.md:164` |
| Rechazo | Admin ORD | `requested` | `rejected` | no | `admin/spec.md:165` |

## 4. Flujos conectados y blast radius

- **Entra:** `PaymentRefundPort` (Entrega-Chat) → `requestRefund`.
- **Sale/consume:** Admin ORD → `approveRefundRequest` / `rejectRefundRequest`.
- **Vecinos que NO se editan:** Antifraude (`reject-hold`), Checkout (stock), Entrega-Chat, Admin.
- **Acoplamiento de lock:** `createRefund` toma `orders FOR UPDATE` (`refunds.ts:42`). El nuevo caso de uso debe tomar locks en el **mismo orden** (`orders` → `refunds`) o `rejectHold` y una aprobación concurrente pueden deadlockear.

## 5. Contradicciones detectadas (no se editan specs vecinas)

| # | Contradicción | Evidencia | Resolución propuesta |
|---|---|---|---|
| **C1** | El prompt pide `requested → approved → done \| rejected`, pero el CHECK de `refunds.status` **no admite `approved`** | `0001:574` | Migración **`0011_pagos_reembolsos.sql`** aditiva: relajar el CHECK + `approved_by`/`approved_at`. Sin ella, `approved` es imposible. |
| **C2** | AC-ORD-9 (invitado) marca `done` **al aprobar**, mientras el pedido es «aprobar y **luego** `adminMarkRefundDone`» | `admin/spec.md:164` vs prompt | Se adopta el pedido (3 estados). **Requiere reconciliar AC-ORD-9**; no se edita `specs/admin` en esta fase (dependencia declarada). |
| **C3** | El mismo verbo «aprobar» produce `done`+ledger en AC-ORD-8 (registrado) y `done` sin ledger en AC-ORD-9 (invitado) | `admin/spec.md:163-164` | Wallet: `approved`→`done` + ledger en la **misma TX** (dos transiciones atómicas). Invitado: `approved` (sin ledger) y `done` solo con `adminMarkRefundDone`. |
| **C4** | `uq_refunds_one_active_per_conversation` filtra `IN ('requested','done')`: un `approved` no bloquea un segundo `requested` | `0007:53-56` | `0011` redefine el índice parcial incluyendo `'approved'`. |
| **C5** | `adminMarkRefundDone` responde `ORDER_NOT_FOUND` cuando falta el **refund** y `alreadyDone` (200) cuando ya está `done`; AC-ORD-8/9/10 exigen `REFUND_NOT_FOUND` (404) y `REFUND_ALREADY_PROCESSED` (409) | `refunds.ts:138,140-143` vs `admin/spec.md:163-165` | Los casos de uso nuevos usan la semántica de Admin ORD. **`adminMarkRefundDone` no se toca** (compatibilidad con tests de Pagos); queda deuda D1. |
| **C6** | Dos semánticas de idempotencia conviven: `requestRefund` es idempotente por conversación (devuelve el mismo id), `approve` es 409 | `entrega-chat/spec.md:161` vs `admin/spec.md:163` | Se declara: **crear** es idempotente; **decidir** es 409. No es bug, es contrato distinto por verbo. |

## 6. Riesgo y tamaño

- **Riesgo: ALTO** (dinero, doble crédito, concurrencia, invariante de saldo). Rollback por paso obligatorio.
- **Tamaño: mediana** — 1 migración aditiva + 3 casos de uso + 1 dominio puro (`refund-state.ts`) + tests.
- **Atomicidad:** aprobar (wallet) = `refunds` + `wallet_ledger` + `audit_log` en **una** TX; el trigger de saldo es la única escritura sobre `wallets`.

## 7. Estado de tests de los flujos afectados

- `tests/pagos/refunds.test.ts:109,142,155,162` — cubre `createRefund` wallet (USD→BOB 69.60) y guest + `mark-done` idempotente. **Nivel 2** (happy + idempotencia), sin concurrencia ni tope.
- `tests/antifraud/*` cubren `rejectHold` con refund (nivel 3 del vecino).
- **No existe** ningún test de `approveRefundRequest`/`rejectRefundRequest` (no existen).
- Harness: `scripts/pg-test-harness.mjs` (`withTestTransaction`, `ensureSchemaOnce`), `npm run test:pagos`.

## 8. NO VERIFICADO (no se asume)

1. **`0007` no está commiteada** (untracked al escribir esto). Esta spec **asume** que aterriza antes (`guest_whatsapp`, índice por conversación) y **degrada**: si no está, `requestRefund` no persiste `guest_whatsapp` y usa su propio guard de duplicado.
2. **Config de Traefik/Dokploy** para `x-forwarded-for` — no aplica a esta feature (sin UI), pero Admin ORD sí la necesita.
3. Si un pedido puede tener **más de un pago confirmado** (reintentos): `reject-hold.ts:115-124` toma el último confirmado; el tope por pedido debe sumar contra **ese** pago. No hay constraint que impida dos `confirmed`.
4. **Montos por ítem:** no está definido si un reembolso parcial se expresa por `order_item_id` con `line_total` o siempre por total del pedido. Ver `## Preguntas abiertas` Q1.

## 9. Preguntas abiertas (negocio — NO se inventan)

- **Q1 — Reembolso parcial por ítem.** `refunds.order_item_id` existe (`0001:569`) y `order_items.line_total` está disponible (`0001:225`). ¿El monto de una solicitud con `order_item_id` debe ser el `line_total` del ítem (BOB con fx congelado) o el total del pedido? Afecta el tope y la cola de Admin. **Propuesta por defecto:** ítem ⇒ `line_total` convertido; sin ítem ⇒ total del pedido.
- **Q2 — ¿Se permite más de un reembolso activo por pedido?** El índice de `0007` es por **conversación**, no por pedido. ¿El tope es `SUM(activos) ≤ lo pagado` (permite parciales sucesivos) o **uno solo** por pedido? **Propuesta:** suma ≤ pagado, con lock de `orders`.
- **Q3 — Visibilidad del estado `approved` para el cliente.** Con 3 estados, el cliente vería «en proceso» donde antes veía «listo». ¿Se expone `approved` en el DTO del chat/pedido o se colapsa a `requested` en la vista pública? **Propuesta:** colapsar en vista cliente; `approved` es interno de Admin.
- **Q4 — ¿`rejectHold` queda sujeto al tope?** Si se aplica, un pedido con solicitud previa hace fallar el rechazo antifraude. **Propuesta:** `rejectHold` **exento** del tope (es cancelación total por fraude) y se documenta la excepción; alternativa: aplicarlo y devolver `REFUND_EXCEEDS_PAID`.

## Propiedades del cambio

- **Aditivo, cero destructivo.** `0011_pagos_reembolsos.sql` solo: relaja un `CHECK` (DROP+ADD constraint, sin tocar filas), agrega 2 columnas nullable, **redefine** un índice parcial y agrega un índice de soporte. Sin `DROP COLUMN`, sin `DROP TABLE`, sin backfill.
- **Módulos existentes NO se modifican:** `createRefund`, `adminMarkRefundDone`, `refund-policy`, `money`, `reject-hold` quedan intactos (deuda D1 declarada). Se **agregan** archivos nuevos en `src/features/payments/lib/`.
- **Un solo archivo compartido con el vecino:** `src/lib/errors/codes.ts` (4 códigos nuevos). **No se lista en `## Paths en scope`** para no envenenar el gate de otros commits mientras esta spec esté `PENDIENTE`; el contrato de códigos sí queda fijado en `spec.md` §Errores y la edición pertenece a la unidad que lo reclame (ver design §7).
- **Contrato de lectura:** `PaymentRefundPort` (Entrega-Chat) y `approveRefundRequest`/`rejectRefundRequest` (Admin ORD) son contratos **entre fases**; se fijan firmas exactas en `design.md` §3.
- **`approved` requiere migración:** sin `0011` aplicada, los casos de uso fallan cerrado con `REFUND_STATE_UNSUPPORTED`, nunca simulan. (Anti-invención.)
- **Dependencia de `0007`:** si no está aplicada, `guest_whatsapp` y el índice por conversación no existen → `requestRefund` valida duplicado con su propio `SELECT ... FOR UPDATE` + `uq` existente si aparece.

## Memoria previa consultada

- `specs/entrega-chat/spec.md` §3 (`:149-169`) — contrato del puerto y decisión de dueño (Admin ORD decide, Pagos ejecuta).
- `specs/admin/spec.md` — AC-ORD-7..12 (`:162-167`) y tabla de códigos (`:283-286`).
- `specs/pagos/{spec.md:87-104,135-136}`, `specs/pagos/design.md:77-98` — regla de reembolso BOB/fx y guest manual.
- No se consultó Engram en esta sesión (el dev pidió SOLO SPECS y el repo ya contiene el contrato en las specs vecinas). Si Engram está disponible, el cierre lo guarda el padre.

## Blast radius (codegraph)

`codegraph_explore` sobre los símbolos de la fase:

| Símbolo | Dependientes | Evidencia |
|---|---|---|
| `createRefund` | 3 call sites + tests | `antifraud/application/reject-hold.ts:99`; `tests/pagos/refunds.test.ts:109,142` |
| `adminMarkRefundDone` | 1 call site + tests | `tests/pagos/refunds.test.ts:155,162` |
| `rejectHold` | 3 call sites (admin) | `antifraud/admin/commands.ts:133`; `admin/actions/antifraud-actions.ts:22`; `tests/antifraud/admin-commands.test.ts` |
| `amountBobFromOrder` | usado por `createRefund` | `payments/lib/refunds.ts:51` |
| `findActiveRefundByConversation` | 0 (WIP del vecino, untracked) | `src/features/chat/data/refunds.ts:37` |

- **Cero cambios en símbolos existentes** ⇒ blast radius de escritura = 0 sobre el vecino. El riesgo real es de **contrato** (firmas nuevas) y de **lock order** compartido con `rejectHold`.

## 10. Evidencia de comandos (esta sesión)

- `git status --porcelain -uall` → árbol con el apply de `entrega-chat` en vuelo (74 paths ajenos). **No se commiteó nada en esta fase.**
- `grep -rn "createRefund\|adminMarkRefundDone" src/ tests/` → call sites de §2.4/§2.5.
- `node -e "…specDigest…"` → `specs/storefront` declarado `10d70f48be56` vs real `26d6205f39c5` ⇒ **sello inválido** (usado en Parte B3).

---

📚 Referencias cargadas: `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`, `patterns-by-layer.mdc`, `database/SKILL.md`, `error-contract/SKILL.md`, `mutation-testing/SKILL.md`, `test-infra/SKILL.md`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
