# Spec — Secretos en reposo (`secretos-en-reposo`)

> Feature: `secretos-en-reposo` · base `main` @ `efc4cd0` · artefactos en `specs/secretos-en-reposo/`.
> Blast y evidencia: `specs/secretos-en-reposo/explore.md` (verifica y corrige `docs/auditoria/INFORME-2.md` §E).
> Camino crítico (webhook entrante + datos canjeables) ⇒ nivel 3 de la escala de Testing.
> Esta fase es **solo especificación**: no toca `src/**` ni `db/**`. No sella: la aprobación la escribe el DEV.

## Paths en scope

- `src/features/vemper/**`
- `src/features/payments/**`
- `src/app/api/webhooks/**`
- `src/app/api/internal/**`
- `src/lib/db/**`
- `src/lib/log/**`
- `db/migrations/**`
- `tests/vemper/**`
- `tests/ops/**`
- `tests/pagos/**`
- `.cursor/skills/database/schema/schema.sql`

## ⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)

- **Ruta `POST /api/webhooks/vemper`** (401, 429, handoff al caso de uso): tocada, **sin test hoy** → se cubre con AC-SEC-1.
- **Persistencia de `webhook_events`**: tocada, **sin ningún assert** sobre lo que se guarda → se cubre con AC-CENT-1/2.
- **`handleBinancePayWebhook`**: tocado (escribe `raw_body`/`payload`), **sin test de integración** (solo contrato de firma) → se cubre con AC-CENT-3; la confirmación de pago en sí queda fuera (deuda).
- **Retención de `webhook_events`**: no existe función ni test → se cubre con AC-RET-1/2.
- **`messages.kind='credential'`**: sin emisor y sin test → se cubre con AC-MSG-1.
- **Keyring ausente en el webhook** (recovery de fallo parcial): **sin test** → se cubre con AC-KEY-1.

## Problema

Datos canjeables quedan en claro en reposo y nadie los lee:

- `webhook_events.raw_body` (NOT NULL) y `.payload` guardan el POST completo del webhook de Vemper, incluidos `gift_cards` con `code` + `pin` (`src/features/vemper/domain/vemper-shape.ts:184-214`), vía `storeEvent` (`src/features/vemper/application/handle-webhook.ts:155-171`). El webhook de Binance además escribe **el mismo string dos veces** (`raw_body` y `payload`, `src/features/payments/lib/binance-webhook.ts:50-56`).
- Esas columnas son **write-only**: el único `SELECT` sobre la tabla es `processed_at` (`handle-webhook.ts:74-78`); no hay re-verificación de firma, ni UI, ni reconciliación que las lea. El comentario del DDL "para re-verificar firma" (`db/migrations/0001_baseline.sql:487`) describe una intención no implementada.
- `webhook_events` **no tiene purga** (`src/lib/db/purge.ts:19-23`), así que el dato canjeable vive indefinidamente; `provider_requests` sí tiene retención de 90 días (`db/migrations/0008_vemper.sql:118-135`).
- Defensa en profundidad faltante: la ruta del webhook no registra el rechazo por firma inválida (evento de seguridad obligatorio, `src/app/api/webhooks/vemper/route.ts:42-49`), y la tabla `messages` admite `kind='credential'` con `body` en texto plano (`db/migrations/0001_baseline.sql:549-551`) aunque ningún flujo lo emita.

Resultado: un dump, un backup, una réplica o un `SELECT` de soporte exponen códigos canjeables sin atacante sofisticado.

## Alcance — decisión por almacén (obligatoria, una fila por lugar pedido)

| Almacén | Qué se guarda hoy (evidencia) | Decisión | Por qué (trade-off) |
|---|---|---|---|
| `webhook_events.raw_body` + `.payload` | body crudo completo y body re-serializado; `gift_cards` con `code`/`pin` (`handle-webhook.ts:165-168`) | **No persistir el cuerpo.** Guardar `body_sha256` (bytea, sha256 de los bytes exactos recibidos), `body_bytes` (int) y `body_redacted` (jsonb, allowlist sin secretos). Se dejan de escribir `raw_body`/`payload` y se **scrubbean** las filas existentes | La firma HMAC se verifica **al recibir** sobre el buffer en memoria (`src/features/vemper/domain/webhook-signature.ts:33-45`); nadie vuelve a necesitar los bytes. Cifrar conservaría el secreto para siempre, acoplaría un canal de pago al keyring (sin llave ⇒ webhook 500, con datos retenidos igualmente expuestos si la llave se filtra) y no aporta lectura. Borrar es estrictamente más seguro y más simple que cifrar datos que nadie lee |
| `provider_orders.request_payload` | **nunca se escribe** (siempre `NULL`; no hay asignación en `src/`) | Sin cambio de datos. Fuera de la migración (columna muerta, sin secreto) | No hay secreto que borrar; tocarla es cosmética y arriesga el dump |
| `provider_orders.response_payload` | allowlist por construcción: ZonaMovie `safePayload` sin credenciales (`create-provider-order.ts:377-389`); Vemper `{external_order_id,status}` (`:205,239`) | Se mantiene la allowlist. **No** se cifra. Se agrega test centinela | El dato persistido no es secreto por diseño; cifrarlo agrega dependencia de llave sin eliminar el riesgo real (que la allowlist se rompa), y eso se cubre con test, no con AEAD |
| `provider_requests` | solo método/endpoint/status/duración/error; **sin columnas de body** (`0001_baseline.sql:465-477`) | Sin cambio | No hay dato entregable que persistir. Retención de 90 días ya existe |
| `audit_log.before/after` | snapshots de entidad/objetos chicos: `{status}`, `{rate}`, `{via}`, filas de catálogo allowlistadas (`src/features/admin/data/admin-mutation.ts:166-175`, `catalog-admin-ops.ts:70-105,439-440`) | Sin cifrado ni borrado. Se agrega test centinela y se declara la allowlist como contrato | Cifrar el audit rompería su función (append-only legible por soporte) sin un secreto demostrado que proteger |
| `messages.body` con `kind='credential'` | columna `text` plano; **ningún emisor** (`0001_baseline.sql:548-551`; único `INSERT` es `'text'`, `src/features/vemper/application/admin-chat-request.ts:63-65`) | **Prohibido a nivel DB**: la migración reduce el CHECK a `kind='text'` y aborta si existiera alguna fila `'credential'` | El chat dejó de ser canal de credenciales (decisión registrada en `specs/entrega-chat/STATUS.md`); las credenciales viajan cifradas en `deliveries`. Un CHECK es más barato y más fuerte que cifrar un camino sin emisor |
| Logs de aplicación | `logEvent` una línea JSON, strings ≤300 + redacción de DSN (`src/lib/log/app-log.ts:10-43`); webhook/ticks no loguean body; `internalFailure` loguea `describeError` (`src/lib/errors/internal-failure.ts:11-19`) | Sin cuerpo en logs + **evento de seguridad en el 401** del webhook. Test centinela sobre stdout/stderr | La fuga por log no está hoy; se fija con un test que capture el sentinel y con el rechazo auditado que pide la constitución (Logging de seguridad no es opt-in) |
| `payments.raw_confirmation` | body parseado del webhook Binance + Query Order (`src/features/payments/lib/confirm-payment.ts:118-131`); solo lectores en tests | **Fuera de scope** (deuda declarada) | No contiene datos entregables; es payload de pago. Cerrarlo pertenece a Pagos y no a esta spec |

## Scope (MoSCoW)

**Must**

1. Migración **`0017_webhook_events_redaccion.sql`** (aditiva + scrub idempotente):
   - `ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS body_sha256 bytea, ADD COLUMN IF NOT EXISTS body_bytes integer, ADD COLUMN IF NOT EXISTS body_redacted jsonb` y `ALTER COLUMN raw_body DROP NOT NULL`.
   - Función `redact_webhook_events(max_rows integer DEFAULT 5000)` `SECURITY DEFINER SET search_path = public`: por lote, para filas con `raw_body IS NOT NULL OR payload IS NOT NULL`, calcula `body_sha256 = sha256(convert_to(raw_body,'UTF8'))` y `body_bytes = octet_length(convert_to(raw_body,'UTF8'))` si faltan, y pone `raw_body = NULL, payload = NULL`. `body_redacted` queda `NULL` en filas históricas (no se re-deriva en SQL: el resumen es responsabilidad del código nuevo, una sola fuente).
   - La migración invoca la función en bucle hasta `0` (idempotente: segunda corrida no toca filas). El `ALTER COLUMN body_sha256 SET NOT NULL` **no** va acá: va en `0018`, después del deploy del código que siempre escribe el hash (si fuera en `0017`, el código viejo –que inserta sin hash– rompería el webhook con un 500 reintentable).
   - `REVOKE ALL ON FUNCTION ... FROM PUBLIC` + `GRANT EXECUTE` a `playnex_app_prod`/`playnex_app_qa` si existen (patrón `0008_vemper.sql:146-170`).
2. Migración **`0018_webhook_events_contract.sql`** (paso *contract*, deploy separado): re-ejecuta el scrub, **dropea** `raw_body`, `payload` y la función `redact_webhook_events`. `migrate:down` re-crea las columnas **nullable y vacías** (no revive datos).
3. Función **`purge_webhook_events(max_rows integer DEFAULT 5000)`** en `0017` (retención, misma forma que `purge_provider_requests`) + alta en `PURGE_FUNCTIONS` (`src/lib/db/purge.ts:19-23`) y su contador en la respuesta del tick.
4. `handle-webhook.ts`: `storeEvent` deja de recibir/escribir `rawBody` y `payload`; escribe `body_sha256`, `body_bytes`, `body_redacted` (allowlist de dominio en `webhook-redaction.ts`). El `JSON.parse` sigue sobre el body en memoria.
5. `binance-webhook.ts`: mismo cambio de columnas; `body_redacted` = `{biz_type, biz_id, data_present}`.
6. `messages`: CHECK reducido a `'text'` (en `0017`), con guarda que aborta si hay filas `'credential'`.
7. Ruta del webhook Vemper: al rechazar por firma inválida/secreto ausente, emitir evento de seguridad por el sink existente (`src/lib/log/security-event.ts`), sin body ni datos del payload.
8. Tests de los AC de abajo, incluido el **test centinela**.

**Should**

- Índice parcial `ix_webhook_events_pending` reutilizado para la purga; no se agrega índice nuevo (la purga filtra por `received_at`, ya indexado en `0001_baseline.sql:495`).

**Could**

- `body_redacted` con `event_type` derivado del payload para diagnóstico sin abrir el body.

**Won't**

- Cifrar `webhook_events`, `provider_orders`, `audit_log` o `messages` con el keyring (decisión argumentada arriba).
- `payments.raw_confirmation` (deuda de Pagos), `provider_orders.request_payload` (columna muerta), `stock_*`.`payload_enc` (ya cifrado).
- Cambiar la retención de `provider_requests`, `sessions`, `user_tokens`, `refund_guest_contact`.
- Tocar la firma HMAC ni el contrato HTTP del webhook.

## Criterios de aceptación

### Redacción del webhook (camino crítico)

- **AC-CENT-1 (centinela, ninguna tabla).** Test de integración con BD real: se firma y procesa un webhook de Vemper cuyo `code` es `GIFT-CENT-<uuid>` y su `pin` `PIN-CENT-<uuid>`. Después del 200: (a) un barrido de **todas** las columnas `text`/`json`/`jsonb` de **todas** las tablas de `information_schema` no encuentra ninguno de los dos sentinels; (b) `webhook_events` de ese evento tiene `body_sha256` igual a `sha256` de los bytes exactos del POST, `body_bytes` igual a su longitud, `body_redacted` con `gift_cards_count = 1` y sin `code`/`pin`; (c) el único lugar donde el sentinel existe en claro es `deliveries.content_enc` **descifrado con el keyring**. (d) El sentinel no aparece en stdout/stderr capturados durante la request.
- **AC-CENT-2 (body ilegible).** Un POST firmado con JSON inválido que contiene el sentinel no persiste el texto: la fila queda `processing_error='json_invalid'` con `body_sha256`/`body_bytes`, `raw_body`/`payload` en `NULL` (post-0018: columnas inexistentes) y el sentinel no aparece en ninguna tabla ni log.
- **AC-CENT-3 (Binance).** `handleBinancePayWebhook` con un body válido firmado: `body_sha256` igual al sha256 del body; `payload` ya no se escribe; el centinela embebido en `data` no aparece en claro en ninguna tabla ni log.
- **AC-RED-1 (allowlist del resumen).** `body_redacted` de Vemper solo puede contener `id`, `external_order_id`, `order_id`, `status`, `total_amount`, `gift_cards_count` (los tres identificadores existen en el body de Vemper: `src/features/vemper/domain/vemper-shape.ts:195-229`; `order_uuid` **no** existe y no forma parte de la allowlist); cualquier otro campo del body (incluido `error_message` y `gift_cards[*].code|pin`) no se copia. Test unitario de la función de dominio sobre un payload con todos los campos.
- **AC-ORD-1 (`provider_orders`).** Tras webhook `completed` + `create`/`reconcile` con credenciales en la respuesta del proveedor, ninguna fila de `provider_orders` contiene el sentinel ni las claves `gift_cards`/`credentials`; `request_payload` sigue `NULL`.
- **AC-AUD-1 (`audit_log`).** Tras el webhook fallido y una importación/anulación de stock admin con el sentinel en el contenido, ninguna fila de `audit_log` (ni las escritas por `insertProviderAudit` ni por `admin-mutation`) contiene el sentinel ni las claves `content_enc`/`payload_enc`/`code`/`pin`.

### Retención

- **AC-RET-1.** `purge_webhook_events(5000)` borra solo filas `(processed_at IS NOT NULL OR processing_error IS NOT NULL) AND received_at < now() - interval '90 days'`; **jamás** una fila `processed_at IS NULL AND processing_error IS NULL` (ventana de reintento viva). Fixture: 1 pendiente, 1 procesada vieja, 1 con error vieja, 1 procesada reciente → borra exactamente 2 y devuelve `2`.
- **AC-RET-2.** Idempotencia y lote: segunda llamada devuelve `0`; con `max_rows = 1` y dos víctimas borra una por llamada. El tick devuelve el contador `webhookEvents` junto a los otros tres y conserva presupuesto, `statement_timeout` y lock (los tests existentes de `purge-tick` se actualizan al nuevo contrato: 4 funciones, no 3 — ver §"Cambios a asserts existentes").
- **AC-RET-3.** El rol app **no** recibe `DELETE` sobre `webhook_events` (sigue en la allowlist de `scripts/pg-grants.test.mjs:26-29`, sin cambios); el borrado ocurre solo dentro de la función `SECURITY DEFINER`.

### Scrub de datos existentes

- **AC-SCR-1.** Con un fixture de N filas históricas con grep-able en `raw_body`/`payload`, después de `0017`: `SELECT count(*) FROM webhook_events WHERE raw_body IS NOT NULL OR payload IS NOT NULL` = `0`; cada fila tiene `body_sha256` = sha256 del `raw_body` original y `body_bytes` correcto. Re-ejecutar `redact_webhook_events()` no cambia ninguna fila (idempotencia verificada con el árbol de la tabla antes/después). El estado «después de `0017` y antes de `0018`» se alcanza con un ciclo `up`/`down` explícito sobre BD efímera (el harness compartido aplica todas las migraciones de una, `scripts/pg-test-harness.mjs:625`); si ese ciclo desestabiliza la suite, la observación se corre como paso de verificación del apply con la razón escrita en el test.
- **AC-SCR-2.** El `migrate:down` de `0017` re-crea la forma previa del esquema (columnas `raw_body NOT NULL` vacías no es posible: el down documenta que **no revive datos** y exige el dump; ver §Datos destructivos). `0018` revierte re-creando columnas nullable.

### Mensajes

- **AC-MSG-1.** `INSERT INTO messages (..., kind='credential', body='X')` falla con violación de CHECK (`23514`) y no persiste fila; `kind='text'` sigue funcionando (test de soporte existente verde).

### Fallos y seguridad

- **AC-KEY-1 (keyring ausente = fail-closed).** Sin `PLAYNEX_DATA_KEYRING`, un webhook `completed` con gift cards responde **500**, deja `deliveries` en `0` filas, `orders`/ítems sin cambio, y una fila `webhook_events` con `body_sha256` (sin cuerpo) y `processed_at IS NULL`. Restaurada la llave, el mismo POST reintentado entrega **una sola vez** (dedup + unique de `deliveries`).
- **AC-SEC-1.** Firma inválida o header ausente o secreto ausente ⇒ **401** sin tocar BD; rate limit ⇒ **429**; ambos emiten un evento de seguridad por el sink con `{event, action, userId, ip, at}` (`userId: null` porque el webhook no tiene sesión y el tipo `SecurityEvent` lo exige, `src/lib/log/security-event.ts:4-11`) y **sin** el body. Test de ruta con `console.warn` espiado.
- **AC-CONC-1 (segundo eje: concurrencia).** Dos POST simultáneos del mismo evento sobre BD real: `webhook_events` queda con **una** fila y `deliveries` con **una** entrega por ítem.
- **AC-HASH-1 (segundo eje: contrato/hash).** El `body_sha256` persistido se calcula sobre los **bytes exactos** que se verificaron (no sobre `JSON.stringify(JSON.parse(body))`): test con dos cuerpos semánticamente iguales y distinto espaciado ⇒ hashes distintos.

## Cambios a asserts existentes (declarado, no negociable por conveniencia)

- `tests/ops/purge-tick.test.ts:157` (`AC-OPS34: invoca exactamente las 3 funciones`) y `DATA_KEYS` (`:32-39`) fijan el contrato viejo. Esta spec **cambia el contrato** (4 funciones, contador `webhookEvents`): el assert se actualiza al contrato nuevo, no se relaja. Motivo escrito acá.
- `specs/vemper/spec.md` **INV-12** ("`webhook_events` es historial de negocio y no se borra por esta fase") queda **superseded** por esta spec para la retención y el contenido del cuerpo. `specs/vemper/spec.md` está **sin sellar** (`specs/vemper/STATUS.md`: "Gate: SIN SELLAR"), así que no se invalida ningún sello; la enmienda se aplicará en la sesión de `vemper` o en apply, no acá.

## Segundo eje — señales presentes

| Señal | Por qué aplica | Clase de test (AC) |
|---|---|---|
| **Concurrencia** | mismo `(source,event_id)` en paralelo; entrega única por ítem | AC-CONC-1 sobre BD real |
| **Cruza contrato** | bytes firmados vs hash persistido; contrato de columnas con el dump | AC-HASH-1 (+ dump regenerado) |
| **Depende del tiempo** | ventana de retención de 90 días vs reintentos del proveedor | AC-RET-1/2 con fechas en fixture (sin reloj real) |
| **Muta invariante** | `redact` idempotente (`f(f(x)) = f(x)`) y una entrega por ítem | AC-SCR-1 (idempotencia) + AC-CONC-1 |

## Datos destructivos — declaración previa (constitución → Datos destructivos)

- `0017` **borra contenido**: `raw_body` y `payload` de `webhook_events` se ponen en `NULL` (y `0018` dropea las columnas). No es reversible: el `migrate:down` no revive datos.
- Antes de aplicar en cualquier entorno con datos: **dump** de `webhook_events` con timestamp (`pg_dump -t webhook_events`) y, en producción, el dump diario vigente; el apply **para y avisa** con el conteo de filas afectadas (`SELECT count(*)`) antes de correr la migración. Sin dump, no se corre.
- Alcance del borrado: solo `webhook_events`; sin `CASCADE` (ninguna FK apunta a esta tabla) y sin tocar `payments`, `provider_orders` ni `deliveries`.

## Requisito no funcional y presupuesto (recurrente: purga)

- Presupuesto vigente del tick: pared **30 s**, techo por función **25 s**, lock `4249001`, 1 corrida a la vez (`src/lib/db/purge.ts:14-17`, `purge-tick/route.ts:20`). Con 4 funciones: **≤ 4 queries por función** (≤ 16 en total) y **V = 5000 filas** por función (fixture del test de presupuesto).
- Supuesto a validar en apply (no medido): `webhook_events` recibe **≤ 5000 filas/día**; si la tasa real fuera mayor, una corrida diaria de 5000 deja backlog y hay que subir `max_rows` o la cadencia. Volumen real: **NO VERIFICADO** (`explore.md` §6).
- Retención elegida: **90 días** (= la de `provider_requests`). Riesgo aceptado: si el proveedor re-entrega un evento idéntico pasados 90 días, se reprocesa; la entrega única queda protegida por `uq_deliveries_one_delivered` (`0001_baseline.sql:518`) y no hay efecto monetario duplicado.

## Modos de falla

| Falla | Comportamiento exigido |
|---|---|
| `PLAYNEX_DATA_KEYRING` ausente/corrupto | Entrega falla cerrada (`CONFIG_MISSING`/`KEYRING_INVALID`, `src/lib/crypto/data-keyring.ts:64-68`): webhook **500**, proveedor reintenta, **cero** texto plano persistido, evento con hash y `processed_at IS NULL` (AC-KEY-1) |
| Función `sha256`/`convert_to` no disponible | No aplica: PG 18 del repo (verificado en el harness local, `postgres:18`); las funciones son built-in desde PG 11 |
| Migración `0017` a medio correr | Transaccional (dbmate); el scrub es idempotente y re-corre |
| Deploy del código sin `0017` | INSERT falla por columna inexistente ⇒ webhook 500 ⇒ reintento del proveedor; **no** hay pérdida silenciosa. Orden exigido: `0017` antes del código |
| `0018` antes de que el código viejo deje de correr | INSERT del código viejo falla (42703) ⇒ 500 + reintento; `0018` solo se aplica **después** de confirmar el deploy del código nuevo |
| Fila histórica `kind='credential'` en prod | La migración **aborta** con mensaje claro (no borra ni cifra a ciegas): el DEV decide |
| Dump ausente antes del scrub | No se corre la migración (constitución) |

## Testing (escala de la constitución)

- Flujo nuevo/modificado nivel **3**: AC-CENT-1/2/3, AC-KEY-1, AC-CONC-1, AC-HASH-1 (recovery de fallo parcial + segundo eje).
- Integración con **BD efímera local Docker** (`postgres:18`, `playnex_test`), migraciones reales; sin mocks de repositorio para concurrencia y grants.
- Mutation (Stryker) sobre `webhook-redaction.ts` y la rebanada nueva de `handle-webhook.ts`: **recomendado una vez**; si no está configurado para `tests/vemper`, `verify` lo ofrece sin bloquear (constitución → Testing nivel 3). Config actual: `stryker.vemper.config.json` muta solo `error-classification.ts`.

## Deuda declarada (fuera de esta spec)

1. `payments.raw_confirmation` — dueño: Pagos. **Parcialmente mitigado aquí**: el webhook ya no se duplica entero; `binance-webhook.ts` persiste `{ webhook: <allowlist propia>, query }` en vez del evento parseado. Queda en claro la respuesta de Query Order (`query`) y el cierre de la columna es de Pagos.
2. `provider_orders.request_payload` es columna muerta (siempre `NULL`) — limpieza cosmética.
3. Los dos dumps divergen: `dbmate` apunta a `.cursor/skills/database/schema/schema.sql` (`.dbmate.yml:6`), que **no** contenía `0016`; `db/schema.sql` sí. Esta spec regenera **solo** el canónico (tras `0018`); `db/schema.sql` queda intacto y unificar dumps es deuda previa.
4. `handleBinancePayWebhook` sigue sin test de integración del flujo de confirmación.
5. `raw:<Date.now()>` como `event_id` de cuerpos ilegibles puede colisionar en el mismo ms (pierde una fila por `ON CONFLICT DO NOTHING`); no cambia con esta spec.
6. La activación del tick de purga en producción (cron en Dokploy) sigue siendo decisión del DEV (`scripts/ops-activation-plan.mjs`).
7. **Bug preexistente de Pagos, verificado**: `binanceQueryMatchesUsdExpectation` compara `amount_expected::text` de un `numeric(20,8)` (siempre `"X.00000000"`) contra un `toCents` que acepta ≤2 decimales, así que devuelve `false` siempre y la rama de `confirmPayment` del webhook de Binance es inalcanzable con el shape real. No se corrige acá (fuera de scope); dueño: Pagos.
8. **Mutation testing (Stryker)** no se ejecutó sobre `webhook-redaction.ts` ni sobre la rebanada nueva de `handle-webhook.ts`: `stryker.vemper.config.json` sigue mutando solo `error-classification.ts`. Recomendado por la escala nivel 3, no bloqueante; queda como deuda explícita.
9. La idempotencia del scrub (`f(f(x)) = f(x)`) y el `down` de `0018` quedan como **verificación del apply** (ciclo `up`/`down` real sobre la BD de test), no dentro de la suite: el harness aplica todas las migraciones juntas y el ciclo revierte el esquema compartido. AC-SCR-1/2 lo declaran.

ADR: decisions/0002-webhook-events-sin-cuerpo.md

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `patterns-by-layer.mdc`, `database/SKILL.md` + `runtime/topology.md`, `test-infra/SKILL.md`, `nextjs-reference/SKILL.md`, `explore.md`, `docs/auditoria/INFORME-2.md` §E, `specs/vemper/{spec,design}.md`, `specs/entrega-chat/{spec,STATUS}.md`, `specs/pagos/{spec,explore}.md`.

Aprobado por dev: 2026-12-12 sha256:202528f7f9ed
