# Tasks — Secretos en reposo (`secretos-en-reposo`)

> Fase `sdd-tasks` · 2026-12-12 · base `main` @ `efc4cd0` · worktree `/root/proyectos/playnex-spec-e1`,
> rama `spec/e1-secretos-reposo` (HEAD `0bdded8` = base + `explore.md`/`spec.md`/`design.md`).
> Entrada: `specs/secretos-en-reposo/{spec,design,explore}.md` + `decisions/0002-webhook-events-sin-cuerpo.md`.
> Riesgo **ALTO** (datos canjeables, migración destructiva, webhook externo sobre fulfillment).
> **Aprobado por dev: PENDIENTE** — la aprobación la escribe el DEV; esta fase no sella ni commitea.

## Reglas del ciclo

- Una unidad = un commit verde y revertible solo. `apply` implementa; el dev commitea **una** antes de la siguiente con `npm run sdd:verify` en verde.
- Tests **en la misma unidad** (constitución → Testing). Nivel 3 (AC-CENT-1/2/3, AC-KEY-1, AC-CONC-1, AC-HASH-1) pegado a su implementación, no al final.
- **Orden de deploy obligatorio** (`design.md` §8): U2 (`0017`) → U3 (dump) → U4–U8 (código) → U9 (`0018`) → dump. `0018` nunca antes de confirmar el deploy del código nuevo: un `0018` adelantado rompe el webhook viejo con `42703` ⇒ 500 + reintento.
- Comandos reales del repo: `node scripts/run-vemper-tests.mjs` (**no existe** `npm run test:vemper`), `npm run test:ops`, `npm run test:pagos`, `npm run test:entrega`, `npm run test:admin-suite`, `npm run test:migrations`, `npm run test:pg-grants`.
- BD: efímera local Docker `playnex_<slug>_test` en `:5433` (`test-infra/SKILL.md`). QA = PROD prohibido; concurrencia y grants sin mocks.
- Prohibido: abrir `.env`/`.env.local`, escribir `db/schema.sql`, editar `spec.md`/`design.md`/`explore.md`, relajar o borrar asserts. El **único** cambio de assert declarado es T8.1 (`spec.md` §"Cambios a asserts existentes").

## Unidad 1 — Dominio: redacción con allowlist y digest de bytes exactos

- `src/features/vemper/domain/webhook-redaction.ts` (a crear) · `src/lib/db/webhook-body.ts` (a crear) · `tests/vemper/credential-egress.test.ts` (a crear, sección pura).
- Sin `pg`, sin `next/*`, sin `server-only` en el dominio (design §1).

| # | Tarea |
|---|---|
| 1.1 | `redactVemperWebhookPayload(payload)` puro con allowlist cerrada: `id`, `external_order_id`, `order_id`, `status`, `total_amount`, `gift_cards_count` (los tres identificadores existen en el body de Vemper, `vemper-shape.ts:195-229`; `order_uuid` no existe y fue retirado de spec/design). Nunca `gift_cards[*]` (`code`/`pin`/`serial_number`/`value`), nunca `error_message`, nunca el resto del body. AC-RED-1. |
| 1.2 | `digestWebhookBody(rawBody)` → `{ sha256: Buffer, bytes: number }` con `node:crypto`: sha256 de `Buffer.from(rawBody, "utf8")` y `Buffer.byteLength` de esos mismos bytes. Una sola fuente de hash para los dos escritores. AC-HASH-1. |
| 1.3 | Test unitario: payload con todos los campos (incluido `gift_cards` con `code`/`pin`) ⇒ solo las llaves de la allowlist y `gift_cards_count` correcto; dos cuerpos semánticamente iguales con distinto espaciado ⇒ hashes distintos; cuerpo con multibyte (`ñ`, emoji) ⇒ `bytes` = byteLength, no `.length`. AC-RED-1, AC-HASH-1. |
| 1.4 | Mutación acotada a `webhook-redaction.ts` + `webhook-body.ts` (recomendado por constitución nivel 3, **no bloqueante**): `stryker.vemper.config.json` hoy muta solo `error-classification.ts`. Si extender la config excede el alcance del dev, queda deuda declarada sin bloquear `verify`. |

Verifica: `node scripts/run-vemper-tests.mjs` · `npm run lint` · `npm run sdd:arch`.
Commit: `feat(vemper): redactar el body del webhook y hashear los bytes exactos`

## Unidad 2 — Migración `0017`: expand, scrub, purga y CHECK de messages (BORRA DATOS)

- `db/migrations/0017_webhook_events_redaccion.sql` (a crear) · `tests/ops/purge-webhook-events.test.ts` (a crear).
- Orden interno: caracterización → pre-vuelo destructivo → `migrate:up` → `migrate:down` → tests → flip de asserts.

| # | Tarea |
|---|---|
| 2.1 | **Caracterización previa** (flujos EN SCOPE sin cobertura: retención, `messages.kind='credential'`, forma de `webhook_events`), **antes** de crear `0017`: fija el estado actual con BD real — (a) `pg_proc` sin `purge_webhook_events` ni `redact_webhook_events`; (b) `webhook_events.raw_body` `NOT NULL` y sin `body_sha256`/`body_bytes`/`body_redacted` (`information_schema`); (c) `INSERT messages` con `kind='credential'` se acepta; (d) una fila con `received_at` > 90 días y `processed_at NOT NULL` sobrevive. Verde con `npm run test:ops` antes de 2.3. AC-SCR-1, AC-MSG-1, AC-RET-1. |
| 2.2 | **Pre-vuelo destructivo (🔔 PARAR y avisar)**, antes de correr la migración: `pg_dump -t webhook_events` con timestamp; `SELECT count(*)` de filas afectadas (`raw_body IS NOT NULL OR payload IS NOT NULL`); `SELECT count(*) FROM messages WHERE kind='credential'`; `SELECT count(*)` de víctimas de purga (`(processed_at IS NOT NULL OR processing_error IS NOT NULL) AND received_at < now() - interval '90 days'`); `count(*)` total de la tabla. Avisar al dev con los números y esperar OK. Sin dump no se corre (constitución → Datos destructivos). **NO VERIFICADO en prod:** volumen de la tabla, tasa de webhooks, filas `kind='credential'` (explore §6, design §12). En BD de test anotar 0 y seguir. |
| 2.3 | `migrate:up` según `design.md` §4.1: 3 columnas (`body_sha256 bytea`, `body_bytes integer`, `body_redacted jsonb`) + `ALTER COLUMN raw_body DROP NOT NULL`; `redact_webhook_events(max_rows DEFAULT 5000)` `SECURITY DEFINER SET search_path = public` (sha256/`octet_length` de `convert_to(raw_body,'UTF8')` con `COALESCE` para no re-hashear, `raw_body = NULL`, `payload = NULL`) + `REVOKE ALL ... FROM PUBLIC`; bucle `DO $$` hasta `0`; `purge_webhook_events(max_rows DEFAULT 5000)` (solo procesadas o con error, `received_at < now() - 90 days`, `ORDER BY received_at LIMIT max_rows`, sin `SKIP LOCKED`) + `REVOKE`; guarda que **aborta** con mensaje y conteo si hay `kind='credential'`; recrear `messages_kind_check` como `kind = 'text'`; `GRANT EXECUTE` de ambas funciones dentro de `IF EXISTS (pg_roles)` para prod y qa (patrón `db/migrations/0008_vemper.sql:146-170`). `SET NOT NULL` de `body_sha256` **no** va acá (va en 0018). |
| 2.4 | `migrate:down` según `design.md` §4.1: drop de ambas funciones, `messages_kind_check` de 2 valores, `raw_body SET NOT NULL`, drop de `body_*`; comentario explícito de que **no revive datos** (la restauración es el dump). |
| 2.5 | Tests SQL sobre BD real: AC-SCR-1 (fixture con centinela grep-able en `raw_body` y `payload`; tras up: 0 filas con cuerpo, `body_sha256` = sha256 del `raw_body` original, `body_bytes` correcto, `body_redacted` NULL en históricas; re-ejecutar `redact_webhook_events()` no cambia ninguna fila); AC-RET-1 (1 pendiente + 1 procesada vieja + 1 con error vieja + 1 procesada reciente ⇒ borra 2, devuelve 2, pendiente y reciente intactas; fechas de fixture, sin reloj real); AC-RET-2 SQL (segunda llamada `0`; `max_rows=1` con 2 víctimas borra una por llamada); AC-RET-3 (`has_table_privilege` de DELETE sobre `webhook_events` = false para el rol de tests; `scripts/pg-grants.test.mjs` verde **sin editar**); AC-MSG-1 (`23514` en `credential`, `text` sigue OK con conversación real de fixture). |
| 2.6 | Flip declarado de los asserts de 2.1 al contrato nuevo, en este mismo commit, con el porqué escrito en el test (cambió por spec, no por conveniencia). |
| 2.7 | AC-SCR-2 en archivo propio: `down 0017` ⇒ forma previa (`raw_body NOT NULL`, sin `body_*`, CHECK de 2 valores) y `up` de nuevo en `finally`; requiere `DBMATE_ALLOW_DOWN=<bd de test>` (`scripts/dbmate.mjs:9-14`). Si el ciclo dentro de la suite desestabiliza otros archivos, se corre como paso del apply y el test queda fuera de la suite **con la razón escrita** (no en silencio). |
| 2.8 | Verificación de migración desde cero en BD nueva (`node scripts/dbmate.mjs up` sobre `playnex_<slug>_test`) y `npm run test:migrations` verde. |

Verifica: `npm run test:migrations` · `npm run test:ops` · `npm run test:pg-grants`.
Commit: `feat(db): migración 0017 con redacción, scrub y purga de webhook_events`

## Unidad 3 — Dump canónico alineado a `0017`

- `.cursor/skills/database/schema/schema.sql` (regenerado; `.dbmate.yml:6`). **No** se toca `db/schema.sql` (deuda previa declarada, `spec.md` §Deuda 3).

| # | Tarea |
|---|---|
| 3.1 | `node scripts/dbmate.mjs dump` sobre la BD local migrada. El diff arrastra también `0016` (el dump no lo contenía): declararlo en el commit, no "arreglarlo". |
| 3.2 | Verificar: `npm run test:migrations` (0001 ⊂ dump) y `git diff --stat` limitado a ese archivo. |

Verifica: `npm run test:migrations`.
Commit: `chore(db): regenerar el dump canónico tras 0017`

## Unidad 4 — Webhook Vemper: hash + resumen, nunca el cuerpo (caso de uso)

- `src/features/vemper/application/handle-webhook.ts` · `tests/vemper/credential-egress.test.ts` (extiende) · `tests/vemper/vemper-webhook.test.ts` (solo si el contrato lo exige).

| # | Tarea |
|---|---|
| 4.1 | **Caracterización previa** (flujo EN SCOPE sin cobertura: persistencia de `webhook_events`), antes de tocar `storeEvent`: webhook `completed` firmado con gift cards ⇒ la fila guarda `raw_body` = POST exacto y `payload` = body re-serializado, `body_sha256` NULL, y el dedup por `(source,event_id)` no duplica. Verde antes de 4.3. |
| 4.2 | **Caracterización previa** (flujo EN SCOPE: keyring ausente), antes del cambio: sin `PLAYNEX_DATA_KEYRING`, webhook `completed` con gift cards ⇒ 500, `deliveries` 0 filas, `processed_at IS NULL` (fail-closed actual de la entrega). Se extiende en 4.7. AC-KEY-1 (parte 1). |
| 4.3 | `storeEvent` deja de recibir/escribir `rawBody`/`payload`: `digestWebhookBody(rawBody)` + `redactVemperWebhookPayload(parsed)` y `INSERT` con `body_sha256`, `body_bytes`, `body_redacted`, `processing_error`; `JSON.parse` sigue en memoria; `event_id`, `ON CONFLICT` y `markProcessed` sin cambios; `handleVemperWebhook(deps, { rawBody })` conserva su firma (el controller no se entera). AC-CENT-1(b), AC-CENT-2. |
| 4.4 | AC-RED-1 (integración): `body_redacted` de la fila real solo tiene las llaves de la allowlist, con `gift_cards_count = 1`; ni `code`/`pin` ni `error_message`. |
| 4.5 | AC-HASH-1 (DB): `body_sha256` = sha256 de los bytes exactos verificados; dos POST con distinto espaciado ⇒ hashes distintos (nunca `JSON.stringify(JSON.parse(body))`). |
| 4.6 | **Test centinela (tarea propia).** Sentinels `GIFT-CENT-<uuid>` (`code`) y `PIN-CENT-<uuid>` (`pin`); tras el 200: (a) barrido dinámico de `information_schema.columns` con `data_type IN ('text','character varying','json','jsonb')` de **todas** las tablas, `count(*)` por columna con `col::text LIKE '%<sentinel>%'` = 0 (`bytea` excluido del barrido y verificado aparte); (b) el único lugar en claro es `deliveries.content_enc` **descifrado con el keyring** (`openContent`); (c) `console.log/warn/error` espiados durante la request ⇒ el sentinel no aparece en stdout/stderr; (d) AC-CENT-2: POST firmado con JSON inválido que contiene el sentinel ⇒ `processing_error='json_invalid'` con hash/bytes, sin cuerpo, sin sentinel en tablas ni logs. |
| 4.7 | AC-KEY-1 (recovery): sin keyring ⇒ 500, `deliveries` 0, fila con `body_sha256` y `processed_at IS NULL`; restaurada la llave, el mismo POST entrega **una vez** (dedup + `uq_deliveries_one_delivered`). **NO VERIFICADO:** que prod tenga un `PLAYNEX_DATA_KEYRING` válido (`.env.example:24` vacío); el test lo configura explícito, no lo asume. |
| 4.8 | AC-CONC-1 (segundo eje concurrencia, BD real): dos POST simultáneos del mismo evento ⇒ **una** fila en `webhook_events` y **una** entrega por ítem; sin mocks de repositorio. |

Verifica: `node scripts/run-vemper-tests.mjs` · `npm run test:entrega` · `npm run test:pg`.
Commit: `feat(vemper): persistir hash y resumen del webhook sin el cuerpo`

## Unidad 5 — Centinela transversal: `provider_orders` y `audit_log` (sin cambio de código)

- `tests/vemper/credential-egress.test.ts` (extiende) · helper de barrido reutilizado de 4.6 (una sola fuente).

| # | Tarea |
|---|---|
| 5.1 | AC-ORD-1: webhook `completed` + `create-provider-order`/`reconcile-provider-order` con credenciales en la respuesta ⇒ ninguna fila de `provider_orders` con el sentinel ni las llaves `gift_cards`/`credentials`; `request_payload` sigue `NULL`. |
| 5.2 | AC-AUD-1: webhook `failed` + importación/anulación de stock admin con el sentinel en el contenido ⇒ ninguna fila de `audit_log` (ni `insertProviderAudit` ni `admin-mutation`) con el sentinel ni las llaves `content_enc`/`payload_enc`/`code`/`pin`. |
| 5.3 | El barrido de columnas vive en un solo helper compartido por 4.6 y 5.1/5.2; prohibido duplicar la query. |

Verifica: `node scripts/run-vemper-tests.mjs` · `npm run test:admin-suite`.
Commit: `test(vemper): centinela sobre provider_orders y audit_log`

## Unidad 6 — Binance: mismo contrato de columnas, allowlist propia

- `src/features/payments/lib/binance-webhook.ts` · `tests/pagos/webhook-redaction.test.ts` (a crear).

| # | Tarea |
|---|---|
| 6.1 | **Caracterización previa** (flujo EN SCOPE sin test de integración: `handleBinancePayWebhook`), antes del cambio: hoy `raw_body` y `payload` reciben **el mismo string** y `body_sha256` es NULL. AC-CENT-3 (parte 1). |
| 6.2 | Cambiar el `INSERT`: `body_sha256`/`body_bytes` (vía `digestWebhookBody`) + `body_redacted` = `{ biz_type, biz_id, data_present }`; deja de escribir `raw_body` y `payload`. Allowlist inline en la lib (no depende de Vemper). |
| 6.3 | AC-CENT-3: `body_sha256` = sha256 del body recibido; `payload`/`raw_body` ya no se escriben; el sentinel embebido en `data` no aparece en claro en ninguna tabla ni log. |

Verifica: `npm run test:pagos`.
Commit: `feat(pagos): guardar hash y resumen del webhook Binance sin el cuerpo`

## Unidad 7 — Ruta del webhook: rechazo auditado (401/429)

- `src/app/api/webhooks/vemper/route.ts` · `src/lib/log/security-event.ts` (extender la unión) · `tests/vemper/credential-egress.test.ts`.

| # | Tarea |
|---|---|
| 7.1 | **Caracterización previa** (flujo EN SCOPE sin test: ruta `POST /api/webhooks/vemper`), antes del cambio: sin secreto / sin header / firma inválida ⇒ 401 sin tocar BD; rate limit ⇒ 429; hoy ninguno emite evento (`console.warn` no recibe `{type:"security"}`). AC-SEC-1 (parte 1). |
| 7.2 | Extender la unión `SecurityEvent["event"]` con `"webhook_signature_invalid"` (design §1). Sin sink nuevo; `rate_limited` ya existe. |
| 7.3 | Emitir por `consoleSecuritySink` en el 401 (`webhook_signature_invalid`) y en el 429 (`rate_limited`), acción `webhook.vemper`, con IP y timestamp, **sin** body ni datos del payload. El tipo exige `userId` (`src/lib/log/security-event.ts:4-11`) ⇒ `userId: null` (shape fijado en AC-SEC-1: `{event, action, userId, ip, at}`). |
| 7.4 | AC-SEC-1 (parte 2): test con `console.warn` espiado — ambos rechazos emiten exactamente una línea `{type:"security"}` con `{event, action, ip, at}` y sin body; 401/429 no ejecutan queries. |

Verifica: `node scripts/run-vemper-tests.mjs` · `npm run test:ops`.
Commit: `feat(vemper): auditar el rechazo del webhook sin exponer el body`

## Unidad 8 — Retención en el tick: 4ª función y contador (contrato declarado)

- `src/lib/db/purge.ts` · `tests/ops/purge-tick.test.ts` · `tests/ops/purge-webhook-events.test.ts`.

| # | Tarea |
|---|---|
| 8.1 | **Cambio de asserts declarado en `spec.md:108` — NO se relaja:** `tests/ops/purge-tick.test.ts` pasa de 3 a 4 funciones y `DATA_KEYS` suma `webhookEvents`. Motivo escrito en el test: el contrato cambió por spec. `DATA_KEYS` está en `:32-39` y el test `AC-OPS34` en `:157` (la spec cita esas líneas reales). |
| 8.2 | `PURGE_FUNCTIONS` += `{ fn: "purge_webhook_events", key: "webhookEvents" }`; `PurgeCounters.webhookEvents: number \| null`. Sin tocar presupuesto (30 s / 25 s), transacción por función ni `statement_timeout`. |
| 8.3 | El tick devuelve `webhookEvents` junto a los otros tres contadores (contrato aditivo); conserva lock `4249001`, presupuesto y `skippedFunctions` (si la 4ª no entra por presupuesto, aparece ahí). ≤ 4 queries por función (design §7). AC-RET-2 (parte tick). |
| 8.4 | AC-RET-1 extremo a extremo con el tick: la fila pendiente (`processed_at IS NULL AND processing_error IS NULL`) **nunca** se borra aunque tenga 91 días; las procesadas/con error viejas sí. Fixture en `tests/ops/purge-webhook-events.test.ts`. |
| 8.5 | AC-RET-3: el rol app sigue **sin** `DELETE` sobre `webhook_events` (`scripts/pg-grants.test.mjs` pasa sin editar); el borrado ocurre solo dentro de `SECURITY DEFINER`. |

Verifica: `npm run test:ops` · `npm run test:pg-grants`.
Commit: `feat(ops): purgar webhook_events desde el tick con contador propio`

## Unidad 9 — Migración `0018`: contract final y dump (solo tras el deploy del código)

- `db/migrations/0018_webhook_events_contract.sql` (a crear) · `.cursor/skills/database/schema/schema.sql` · transición de asserts de 2.1/2.5/6.1.

| # | Tarea |
|---|---|
| 9.1 | `migrate:up` según `design.md` §4.2: re-scrub con `redact_webhook_events` (bucle hasta 0, red de seguridad para lo que escriba el código viejo en la ventana), `body_sha256 SET NOT NULL`, `DROP COLUMN raw_body, payload`, `DROP FUNCTION redact_webhook_events`. `migrate:down` recrea `raw_body text`/`payload jsonb` nullable vacías y deja `body_*` intactas. |
| 9.2 | Precondición dura en la cabecera de la migración y en el mensaje del commit: **no se aplica hasta confirmar el deploy del código nuevo** (design §8 paso 4). |
| 9.3 | AC-SCR-2 post-0018: `down 0018` devuelve columnas nullable vacías (no revive datos). |
| 9.4 | **Transición declarada** de los asserts que pierden sentido al existir `0018`: 2.1(a)(b), 2.5 (AC-SCR-1 sobre el estado intermedio 0017) y 6.1 (Binance con `raw_body`) se reescriben al contrato final (`information_schema` sin `raw_body`/`payload`, `body_redacted` histórico NULL). El scrub intermedio queda cubierto por el ciclo up/down de 2.7 o pasa a paso de verificación del apply, con la razón escrita. El estado 0017-antes-de-0018 se observa con ciclo `up`/`down` explícito (AC-SCR-1 y design §10 ya lo declaran; el harness aplica todo, `scripts/pg-test-harness.mjs:625`). |
| 9.5 | Regenerar el dump canónico (`node scripts/dbmate.mjs dump`) tras 0018. `db/schema.sql` intacto. |

Verifica: `npm run test:migrations` · `npm run test:ops` · `node scripts/run-vemper-tests.mjs` · `npm run test:pagos`.
Commit: `feat(db): migración 0018 que retira el cuerpo del webhook`

## Trazabilidad AC → unidad

| AC | Unidad |
|---|---|
| AC-RED-1 | U1 (unitario), U4 (integración) |
| AC-HASH-1 | U1 (unitario), U4 (DB) |
| AC-CENT-1 | U4 (T4.6) |
| AC-CENT-2 | U4 (T4.6 d) |
| AC-CENT-3 | U6 |
| AC-ORD-1, AC-AUD-1 | U5 |
| AC-KEY-1 | U4 (T4.2 caracterización, T4.7 recovery) |
| AC-SEC-1 | U7 |
| AC-CONC-1 | U4 (T4.8) |
| AC-RET-1 | U2 (SQL), U8 (tick) |
| AC-RET-2 | U2 (SQL), U8 (tick y contrato) |
| AC-RET-3 | U2, U8 |
| AC-SCR-1 | U2 (T2.1 caracterización, T2.5) |
| AC-SCR-2 | U2 (T2.7), U9 (T9.3) |
| AC-MSG-1 | U2 (T2.1 caracterización, T2.5) |

## Inconsistencias detectadas (spec y design corregidos en el mismo commit que este tasks.md; lo que sigue documenta el antes/después)

1. `order_uuid` en la allowlist (AC-RED-1 / design §2) **no existe** en el body de Vemper: `vemper-shape.ts:195-229` lee `id`, `external_order_id`, `order_id`. **Resuelto:** spec y design usan `id`, `external_order_id`, `order_id`, `status`, `total_amount`, `gift_cards_count`.
2. `spec.md` AC-SEC-1 pedía `{event, action, ip, at}`, pero `SecurityEvent` exige `userId: string | null` (`src/lib/log/security-event.ts:4-11`). **Resuelto:** AC-SEC-1 y design §9 fijan `{event, action, userId: null, ip, at}`.
3. `spec.md:108` citaba `tests/ops/purge-tick.test.ts:48-55` (`DATA_KEYS`) y `:156-170` (`AC-OPS34`); real: `DATA_KEYS` en `:32-39` y el test en `:157`, lista ordenada que hoy no incluye `webhookEvents`. **Resuelto:** la spec cita las líneas reales.
4. AC-SCR-1 asume estado observable entre `0017` y `0018`, pero el harness aplica todas las migraciones juntas (`scripts/pg-test-harness.mjs:625`). **Resuelto:** AC-SCR-1 y design §10 declaran que ese estado se alcanza con ciclo `up`/`down` explícito (T2.7/T9.4).
5. `test:vemper` no existe en `package.json`; la suite de Vemper se corre con `node scripts/run-vemper-tests.mjs` (design §10 ahora lo dice).

## Deudas que NO se tocan

- `payments.raw_confirmation` (dueño Pagos), `provider_orders.request_payload` (columna muerta), unificación de dumps (`db/schema.sql`), retención de `provider_requests`/`sessions`/`user_tokens`/`refund_guest_contact`, `raw:<Date.now()>` como `event_id` de cuerpos ilegibles, activación del cron de purga en Dokploy, test de integración de la confirmación de pago Binance.

## Pronóstico de presupuesto (400 líneas cambiadas por commit/PR)

| Unidad | Líneas estimadas |
|---|---|
| U1 | ~175 |
| U2 | ~320 (migración ~100 + tests ~220) |
| U3 | 0 contadas (snapshot generado; si el gate lo cuenta: ~+180) |
| U4 | ~290 (handler ~60 + tests ~230) |
| U5 | ~150 (solo tests) |
| U6 | ~160 |
| U7 | ~115 |
| U8 | ~95 |
| U9 | ~80 (+0 por dump) |

Excluidos: `specs/`, lockfiles y snapshots (el dump regenerado). `Sí` a PRs encadenados no es por tamaño sino por el orden expand/contract: `0017` y el código pueden ir en un PR y `0018` en otro (o commits separados con migrate como paso de deploy aparte); un solo PR con ambas migraciones aplica `0018` antes del deploy del código y rompe el webhook viejo con `42703`.

Riesgo de presupuesto 400 líneas: Medio
Unidades que lo superan: ninguna
¿Partir en PRs encadenados?: Sí

📚 Referencias cargadas: `specs/secretos-en-reposo/{explore,spec,design}.md`, `decisions/0002-webhook-events-sin-cuerpo.md`, `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc` (`2c261a0a`), `constitution-fases.mdc` (`e3160314`), `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `specs/ops/tasks.md` y `specs/vemper/tasks.md` (formato), y evidencia del repo: `src/lib/db/purge.ts`, `src/app/api/internal/jobs/purge-tick/route.ts`, `src/app/api/webhooks/vemper/route.ts`, `src/features/vemper/application/handle-webhook.ts`, `src/features/vemper/domain/vemper-shape.ts`, `src/features/payments/lib/binance-webhook.ts`, `src/lib/log/security-event.ts`, `tests/ops/purge-tick.test.ts`, `scripts/pg-grants.test.mjs`, `scripts/dbmate.mjs`, `scripts/verify-migrations.mjs`, `scripts/pg-test-harness.mjs`, `.dbmate.yml`, `db/migrations/{0001_baseline,0008_vemper}.sql`, `package.json` (scripts reales).
