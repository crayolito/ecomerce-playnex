# Design — Secretos en reposo (`secretos-en-reposo`)

> Traduce `specs/secretos-en-reposo/spec.md` a plan técnico. **No escribe código de app**: los sketches son contrato, no diff.
> Base `main` @ `efc4cd0`. Decisión de un solo sentido: `decisions/0002-webhook-events-sin-cuerpo.md` (status `proposed`, la acepta el DEV).

## 1. Capas afectadas y dirección de dependencias

| Capa | Archivo | Cambio | Regla |
|---|---|---|---|
| **Domain** (Vemper) | `src/features/vemper/domain/webhook-redaction.ts` *(nuevo)* | función pura `redactVemperWebhookPayload` (allowlist) | sin `pg`, sin `next/*`, sin `server-only` — no importa frameworks |
| **Infra de datos compartida** | `src/lib/db/webhook-body.ts` *(nuevo)* | `digestWebhookBody(rawBody)` → `{ sha256, bytes }` (`node:crypto`) | reutilizado por los **dos** escritores de `webhook_events`; evita dos semánticas de hash |
| **Application** (Vemper) | `src/features/vemper/application/handle-webhook.ts` | `storeEvent` deja de escribir `raw_body`/`payload`; escribe `body_sha256`/`body_bytes`/`body_redacted` | mismo archivo y mismo patrón; **no** se extrae ni se renombra nada más |
| **Lib** (Pagos) | `src/features/payments/lib/binance-webhook.ts` | idem, con su propia allowlist inline (`biz_type`, `biz_id`, `data_present`) | no depende de Vemper: cada proveedor redacta su shape |
| **Controller** | `src/app/api/webhooks/vemper/route.ts` | 401/429 emiten evento de seguridad (sin body) | el controller no gana lógica de negocio |
| **Infra de ops** | `src/lib/db/purge.ts` | 4ª función de retención + contador `webhookEvents` | sigue el patrón exacto de las 3 existentes |
| **Log compartido** | `src/lib/log/security-event.ts` | unión `SecurityEvent["event"]` + `"webhook_signature_invalid"` | extender el tipo, no crear un sink nuevo |
| **Schema** | `db/migrations/0017_*.sql`, `0018_*.sql` + `.cursor/skills/database/schema/schema.sql` (dump) | ver §4 | dbmate, paso de deploy aparte |

Dirección: `route (controller) → application (handle-webhook) → domain (redaction) + lib/db (digest)`; `infra` no importa `application`. No se introduce Clean Architecture nueva: el módulo ya tiene esta forma y el cambio la respeta.

## 2. Contratos / interfaces

```ts
// src/lib/db/webhook-body.ts
export type WebhookBodyDigest = { sha256: Buffer; bytes: number };
export function digestWebhookBody(rawBody: string): WebhookBodyDigest;
// sha256 de Buffer.from(rawBody, "utf8") — los BYTES EXACTOS verificados, no JSON.stringify(JSON.parse(x))

// src/features/vemper/domain/webhook-redaction.ts
export type RedactedWebhookBody = Record<string, unknown>;
export function redactVemperWebhookPayload(payload: Record<string, unknown>): RedactedWebhookBody;
// allowlist cerrada: id, external_order_id, order_id, status, total_amount, gift_cards_count
// NUNCA: gift_cards[*] (code/pin/serial/value), error_message, ni el resto del body

// src/features/vemper/application/handle-webhook.ts (privada, misma firma pública del caso de uso)
type StoredEventInput = {
  rawBody: string;
  eventType: string | null;
  externalOrderId: string | null;
  redacted: RedactedWebhookBody | null;
  processingError: string | null;
};
```

`handleVemperWebhook(deps, { rawBody })` **no** cambia de firma: el controller no se entera.

## 3. Dónde vive cada pieza

- **Reglas de redacción** = dominio de cada proveedor (`webhook-redaction.ts`, y la allowlist de Binance inline en su lib). Son reglas de "qué de este evento es seguro persistir", no de transporte.
- **Hash** = infraestructura de datos (`lib/db/webhook-body.ts`): un solo lugar decide que se hashean los bytes UTF-8.
- **Persistencia** = la que ya existe: `storeEvent` (privada de `handle-webhook.ts`) y el `INSERT` de `binance-webhook.ts`. **No** se crea un repository nuevo: hoy no hay `data/webhook-events.ts` y agregarlo obligaría a mover el flujo de dedup (fuera de scope).
- **Retención** = función SQL + entrada en `PURGE_FUNCTIONS` (patrón `purge_provider_requests`). Sin `DELETE` en TS.

## 4. Esquema — migraciones

### 4.1 `0017_webhook_events_redaccion.sql` (expand + scrub)

```sql
-- migrate:up
ALTER TABLE webhook_events
  ADD COLUMN IF NOT EXISTS body_sha256   bytea,
  ADD COLUMN IF NOT EXISTS body_bytes    integer,
  ADD COLUMN IF NOT EXISTS body_redacted jsonb;

ALTER TABLE webhook_events ALTER COLUMN raw_body DROP NOT NULL;   -- el código nuevo inserta NULL

CREATE OR REPLACE FUNCTION redact_webhook_events(max_rows integer DEFAULT 5000)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  WITH victims AS (
    SELECT id FROM webhook_events
     WHERE raw_body IS NOT NULL OR payload IS NOT NULL
     ORDER BY id LIMIT max_rows
  )
  UPDATE webhook_events w
     SET body_sha256 = COALESCE(w.body_sha256, sha256(convert_to(w.raw_body, 'UTF8'))),
         body_bytes  = COALESCE(w.body_bytes,  octet_length(convert_to(w.raw_body, 'UTF8'))),
         raw_body    = NULL,
         payload     = NULL
    FROM victims v WHERE w.id = v.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION redact_webhook_events(integer) FROM PUBLIC;

-- scrub de lo existente, por lotes, hasta vaciar (idempotente)
DO $$ DECLARE n integer; BEGIN
  LOOP n := redact_webhook_events(5000); EXIT WHEN n = 0; END LOOP;
END $$;

CREATE OR REPLACE FUNCTION purge_webhook_events(max_rows integer DEFAULT 5000)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  WITH victims AS (
    SELECT id FROM webhook_events
     WHERE (processed_at IS NOT NULL OR processing_error IS NOT NULL)
       AND received_at < now() - interval '90 days'
     ORDER BY received_at LIMIT max_rows
  )
  DELETE FROM webhook_events w USING victims v WHERE w.id = v.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION purge_webhook_events(integer) FROM PUBLIC;

-- mensajes: 'credential' prohibido (sin emisor; las credenciales van cifradas en deliveries)
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM messages WHERE kind = 'credential') THEN
    RAISE EXCEPTION 'messages.kind=credential con % filas: cifrar/purgar antes de prohibir', (SELECT count(*) FROM messages WHERE kind='credential');
  END IF;
END $$;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE messages ADD CONSTRAINT messages_kind_check CHECK (kind = 'text');

-- grants (idempotente, patrón 0008_vemper.sql:146-170)
GRANT EXECUTE ON FUNCTION purge_webhook_events(integer) TO playnex_app_prod;  -- dentro de IF EXISTS(rol)
-- idem playnex_app_qa
  
-- migrate:down
DROP FUNCTION IF EXISTS purge_webhook_events(integer);
DROP FUNCTION IF EXISTS redact_webhook_events(integer);
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_kind_check;
ALTER TABLE messages ADD CONSTRAINT messages_kind_check CHECK (kind IN ('text','credential'));
-- `raw_body SET NOT NULL` NO es incondicional: tras el scrub toda fila histórica
-- lo tiene NULL y rellenarlas con '' sería inventar datos (el ALTER falla con
-- 23502 sobre filas scrubeadas; comprobado en U2). Si no quedaron nulas se
-- restaura el NOT NULL; si quedaron, el down avisa con `RAISE NOTICE` y deja la
-- columna nullable (el esquema previo exacto se recupera con el dump, no con un
-- ALTER sobre un cuerpo borrado). Implementación: `0017_webhook_events_redaccion.sql`.
DO $$
DECLARE null_rows integer;
BEGIN
  SELECT count(*) INTO null_rows FROM webhook_events WHERE raw_body IS NULL;
  IF null_rows > 0 THEN
    RAISE NOTICE 'webhook_events.raw_body queda nullable: % filas sin cuerpo (scrub de 0017)', null_rows;
  ELSE
    ALTER TABLE webhook_events ALTER COLUMN raw_body SET NOT NULL;
  END IF;
END $$;
ALTER TABLE webhook_events DROP COLUMN IF EXISTS body_redacted, DROP COLUMN IF EXISTS body_bytes, DROP COLUMN IF EXISTS body_sha256;
```

Puntos que el apply **no** puede improvisar:

- `SET NOT NULL` de `body_sha256` **no va en `0017`**: entre la migración y el deploy del código, el código viejo inserta sin esa columna y el NOT NULL lo rompería (500 en el webhook). Va en `0018`.
- `body_redacted` histórico queda `NULL`: no se re-deriva en SQL. Duplicar la allowlist en SQL crearía dos fuentes de verdad; `event_id` (`<order>:<status>`) ya conserva el contexto de las filas viejas.
- `sha256()` y `convert_to()` son built-in (PG ≥ 11; el repo corre PG 18 verificado en el harness local). No se agrega extensión.
- `messages_kind_check` se recrea con el nombre real del baseline (`0001_baseline.sql:549`): `DROP CONSTRAINT IF EXISTS` + `ADD CONSTRAINT` es idempotente.
- La guarda de `messages` **aborta** si hay filas `'credential'` (hoy 0 emisores; prod NO VERIFICADO). No se borra ni se cifra a ciegas.
- Down: recupera la forma vieja **sin revivir datos** (los cuerpos ya no existen). El down es de esquema, no de datos: la restauración es el dump (§8).

### 4.2 `0018_webhook_events_contract.sql` (contract, deploy separado)

```sql
-- migrate:up
ALTER TABLE webhook_events
  ADD COLUMN IF NOT EXISTS body_sha256 bytea,   -- no-op si ya existe
  ADD COLUMN IF NOT EXISTS body_bytes integer,
  ADD COLUMN IF NOT EXISTS body_redacted jsonb;
DO $$ DECLARE n integer; BEGIN   -- red de seguridad: hashea lo que el código viejo escribió en la ventana
  LOOP n := redact_webhook_events(5000); EXIT WHEN n = 0; END LOOP;
END $$;
ALTER TABLE webhook_events ALTER COLUMN body_sha256 SET NOT NULL;
ALTER TABLE webhook_events DROP COLUMN raw_body, DROP COLUMN payload;
DROP FUNCTION IF EXISTS redact_webhook_events(integer);

-- migrate:down
ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS raw_body text, ADD COLUMN IF NOT EXISTS payload jsonb;
-- body_* se dejan intactas: borrarlas destruiría los hashes. Revert exacto = dump.
```

**Precondición dura:** `0018` solo corre cuando el deploy con el código nuevo está confirmado en producción. Si el código viejo sigue vivo, el `INSERT` falla con `42703` ⇒ webhook 500 ⇒ reintento del proveedor (recuperable, no silencioso, pero evitable).

### 4.3 Dump

`dbmate` escribe `.cursor/skills/database/schema/schema.sql` (`.dbmate.yml:6`). Ese archivo está desactualizado respecto de `0016` (no contiene `closed_by_type`). El apply regenera **solo el canónico** después de `0017` (y de nuevo tras `0018`) desde la BD local migrada (`dbmate dump`). `db/schema.sql` queda como deuda previa (divergencia existente, no la causa este cambio).

## 5. Flujo feliz y errores de negocio

**Feliz (Vemper, `completed` con gift cards):**
1. Route: rate limit → secreto → `verifyWebhookSignature(rawBody)` sobre el buffer en memoria.
2. `handleVemperWebhook`: `JSON.parse` (memoria) → `digestWebhookBody(rawBody)` + `redactVemperWebhookPayload(parsed)` → `INSERT` de la fila con hash/resumen (sin cuerpo) → dedup por `processed_at` → `normalizeVemperOrder` → `completeProviderDelivery` (contenido cifrado en `deliveries.content_enc`) → `markProcessed`.
3. El cuerpo se descarta al terminar la función.

**Errores:**
- Firma inválida / header ausente / secreto ausente → **401** `WEBHOOK_UNAUTHORIZED`, **sin** tocar BD, con evento de seguridad `{event:"webhook_signature_invalid", action:"webhook.vemper", ip}` (sin body, sin datos del payload).
- Rate limit → **429** + evento `rate_limited` (mismo sink).
- JSON inválido → fila `processing_error='json_invalid'` con hash/bytes, sin cuerpo; respuesta 200 `ignored` (reintentar basura no la arregla; comportamiento actual).
- Keyring ausente/corrupto → `CONFIG_MISSING`/`KEYRING_INVALID` suben al route → **500** (`internalFailure`), la fila queda con hash y `processed_at IS NULL`; el proveedor reintenta y, con la llave presente, entrega una vez.
- Proveedor caído después de persistir el evento → mismo caso: sin `processed_at`, el reintento re-procesa; la entrega única la garantiza `uq_deliveries_one_delivered`.

## 6. Límite de transacción

**No cambia.** `storeEvent` y `markProcessed` siguen en autocommit y la entrega sigue en su TX propia (`completeProviderDelivery`). El cambio solo altera *qué columnas* se escriben. Abrir un Unit of Work que cubra evento+entrega sería otro cambio (explore lo marcó como hueco preexistente) y no es requisito para "sin texto plano en reposo"; se deja como deuda declarada, no se mezcla.

## 7. Retención, presupuesto y concurrencia

- `PURGE_FUNCTIONS` pasa a 4 entradas; `PurgeCounters` gana `webhookEvents: number | null`; la respuesta del tick lo incluye (contrato aditivo, no breaking).
- Presupuesto: cada función = `BEGIN` + `SET LOCAL statement_timeout` + `SELECT fn()` + `COMMIT` = ≤ 4 queries ⇒ ≤ 16; más lock (2) ⇒ ≤ 18 por corrida, bajo el techo de 20 de `runtime/topology.md`. Pared: 30 s con techo 25 s por función (si la 4ª no entra por presupuesto, aparece en `skippedFunctions` — comportamiento existente).
- `V = 5000` filas por función en el test de presupuesto; `DELETE` por lote con `ORDER BY received_at LIMIT max_rows` y sin `SKIP LOCKED` (igual que `purge_provider_requests`; la corrida tiene advisory lock).
- Solapamiento: lock `4249001` ya existente ⇒ dos ticks simultáneos ⇒ uno solo ejecuta (test vigente).

## 8. Datos, dump y rollback (orden de deploy)

| Paso | Qué se aplica | Rollback |
|---|---|---|
| 0 | **Dump** `webhook_events` (timestamp) + `SELECT count(*)` de filas afectadas | — (sin dump no se sigue) |
| 1 | `0017` (expand + scrub + purga + messages) | `migrate:down 0017` (esquema; los cuerpos ya no vuelven) |
| 2 | Deploy del código (deja de escribir `raw_body`/`payload`) | revert del PR (el código viejo vuelve a escribir en columnas que ya son nullable) |
| 3 | Verificación: `SELECT count(*) FROM webhook_events WHERE raw_body IS NOT NULL` = 0 tras la próxima ventana de webhooks | re-ejecutar `redact_webhook_events()` (idempotente) |
| 4 | `0018` (scrub final + `SET NOT NULL` + drop de columnas) | `migrate:down 0018` (recrea columnas vacías) |

Producción no corre nada de esto sin el dump diario declarado (constitución → Datos destructivos).

## 9. Logs

- No se agrega logging de cuerpos. Se agrega **solo** el evento de seguridad del rechazo (401/429), con `{event, action, userId: null, ip, at}` — el sink ya existe y su contrato prohíbe bodies/secretos (`src/lib/log/security-event.ts:1-20`; `userId` es obligatorio en el tipo y el webhook no tiene sesión).
- Volumen: el rate limit (120/min/IP) acota los eventos por IP; un ataque distribuido puede generar volumen — aceptado y visible (no se agrega dedup de logs en esta fase).
- `console.error("admin catalog mutation failed", {..., error})` (`admin-mutation.ts:143`) queda igual: no recibe payloads.

## 10. Testing — mapa AC → archivo

| AC | Archivo | Tipo |
|---|---|---|
| AC-CENT-1, AC-RED-1, AC-KEY-1, AC-CONC-1, AC-HASH-1 | `tests/vemper/credential-egress.test.ts` *(nuevo)* | integración BD real + unitario de dominio |
| AC-CENT-2 | `tests/vemper/credential-egress.test.ts` | integración BD real |
| AC-CENT-3 | `tests/pagos/webhook-redaction.test.ts` *(nuevo)* | integración BD real |
| AC-ORD-1, AC-AUD-1 | `tests/vemper/credential-egress.test.ts` | integración BD real |
| AC-RET-1/2/3 | `tests/ops/purge-webhook-events.test.ts` *(nuevo)* + `tests/ops/purge-tick.test.ts` (contrato de 4 funciones) | integración BD real |
| AC-SCR-1/2 | `tests/ops/purge-webhook-events.test.ts` o `tests/vemper/credential-egress.test.ts` | integración BD real (migración aplicada) |
| AC-MSG-1 | `tests/vemper/credential-egress.test.ts` | integración BD real |
| AC-SEC-1 | `tests/vemper/credential-egress.test.ts` (ruta con sink espiado) | integración sin BD para 401/429 |

El **barrido del centinela** se implementa con una query dinámica sobre `information_schema.columns` (`data_type IN ('text','character varying','json','jsonb')`), `count(*)` por columna con `col::text LIKE '%<sentinel>%'`, y se declara en el test que `bytea` queda fuera del barrido (el único `bytea` con contenido entregable es `deliveries.content_enc`, cifrado; se verifica descifrando con el keyring). Los logs se capturan espiando `console.log/warn/error` durante la request.

El estado «después de `0017`, antes de `0018`» que exige AC-SCR-1 **no** se obtiene del harness compartido (`ensureSchemaOnce` aplica todas las migraciones, `scripts/pg-test-harness.mjs:625`): se observa con un ciclo `up`/`down` explícito sobre BD efímera, o como paso de verificación del apply si el ciclo desestabiliza la suite — con la razón escrita en el test (tarea 9.4 del `tasks.md`).

La suite de Vemper se corre con `node scripts/run-vemper-tests.mjs` (**no existe** `npm run test:vemper` en `package.json`); `tests/vemper/**` se auto-gatea con el harness.

## 11. ADR

`decisions/0002-webhook-events-sin-cuerpo.md` — **status `proposed`**: la acepta el DEV en este checkpoint. Si la rechaza, la alternativa es cifrar con el keyring (opción B del ADR) y este design cambia en §4 (columnas `*_enc`) y en el modo de falla del webhook (keyring ausente ⇒ 500 al persistir, no solo al entregar).

## 12. NO VERIFICADO (declarado, no inventado)

- Volumen real de `webhook_events` (filas hoy / 12 meses) y tasa diaria de webhooks: sin medición. El supuesto ≤ 5000 filas/día sostiene la corrida diaria de la purga; si se supera, hay backlog (declarado en la spec).
- Que producción tenga `PLAYNEX_DATA_KEYRING` válido (archivos reales no se abren por regla; `.env.example:24` vacío).
- Ventana de reintentos del proveedor: si Vemper reintenta más de 90 días, la purga podría borrar la fila de dedup antes del último reintento; mitigado por `uq_deliveries_one_delivered`, no medido.
- Filas `messages.kind='credential'` en producción: la guarda de la migración lo resuelve fallando, no asumiendo 0.
- Cuál dump es el canónico en CI: `dbmate` apunta al del skill; `db/schema.sql` existe y está más nuevo. Se regenera el canónico.

## 13. Fuera de alcance (deuda que este design no toca)

`payments.raw_confirmation` (Pagos; el webhook ya se persiste redactado, queda `query`), `provider_orders.request_payload` (columna muerta), unificación de dumps, test de integración de `handleBinancePayWebhook` (confirmación), activación del cron de purga en Dokploy, **bug preexistente** de `binanceQueryMatchesUsdExpectation` (8 decimales vs. `toCents` ≤2: la confirmación de Binance es inalcanzable; dueño Pagos) y **mutation testing** no ejecutado sobre los módulos nuevos (Stryker muta solo `error-classification.ts`).

📚 Referencias cargadas: `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `patterns-by-layer.mdc`, `database/SKILL.md` + `runtime/topology.md`, `test-infra/SKILL.md`, `nextjs-reference/SKILL.md` (+ rol por archivo por el route handler), `spec.md`, `explore.md`, `decisions/0001-*.md` y `decisions/0002-*.md`, `specs/vemper/design.md` §9/§11, `specs/entrega-chat/design.md` §3.1 (keyring), `specs/pagos/spec.md`.
