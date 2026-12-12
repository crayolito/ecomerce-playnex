# Explore — `secretos-en-reposo`

> Fase `sdd-explore`. Solo lectura del código de la app; la única escritura es este archivo.
> Worktree: `/root/proyectos/playnex-spec-e1`, rama `spec/e1-secretos-reposo`, HEAD `efc4cd0`
> (idéntico a `main`). Índice CodeGraph consultado sobre `/root/proyectos/ecommerce` en el
> mismo commit. No se abrió `.env` ni `.env.local`; los datos de entorno salen de
> `.env.example` y de `docs/ops/env-produccion.md` (que solo lista nombres/estado).

Punto de partida: `docs/auditoria/INFORME-2.md` §E (líneas ~580-620), hallazgos E-1…E-4.
Este documento verifica cada afirmación contra el repo y reporta las correcciones en
`## Correcciones al informe`.

---

## Propiedades del cambio

| Propiedad | Respuesta con evidencia |
|---|---|
| **Reversible** | **Parcialmente.** Cifrar `webhook_events.payload`/`raw_body` o `messages.body` es reversible *si el texto plano se conserva* y solo se agrega una columna `*_enc` (patrón aditivo de `0016`: "las filas históricas quedan … no se reescribe ni se borra ningún dato", `db/migrations/0016_entrega_chat_cierre_trazado.sql:16-18`). Si en cambio se **sobrescribe** el texto plano o se rota la llave sin conservar la anterior, el revert del PR no devuelve los datos: la reversibilidad depende del keyring. Además una purga (`DELETE`) es **irreversible por diseño** (hoy `webhook_events` no tiene `DELETE` para el rol app: `db/migrations/0008_vemper.sql:157`). ⇒ riesgo mínimo **MEDIO**. |
| **Quién consume** | **Interno hoy; el proveedor consume el contrato HTTP, no la tabla.** Nada fuera del repo lee `webhook_events` (ningún `SELECT` a `raw_body`/`payload` en `src/`: el único `SELECT` es `processed_at`, `src/features/vemper/application/handle-webhook.ts:74-78`). Vemper consume el **webhook entrante** (firma sobre body crudo, `src/app/api/webhooks/vemper/route.ts:36-49`) y ese contrato externo no cambia si lo persistido cambia. No aplica "consumidor externo" a la columna. |
| **Cuándo corre** | **Sí, sin humano: webhooks entrantes y ticks.** El webhook corre por POST del proveedor (`route.ts:24`); `purge-tick` (`src/app/api/internal/jobs/purge-tick/route.ts:30`, cadencia 1/día en `docs/ops/ticks.md:17`) y el tick de proveedor que llama `purge_provider_requests(5000)` (`src/features/vemper/infra/tick.ts:216-218`). Ninguno de los 4-5 ticks tiene disparador dentro del repo: la plataforma es decisión del DEV (`scripts/ops-activation-plan.mjs:11-17`; memoria #1688). ⇒ riesgo mínimo **MEDIO**; presupuesto y solapamiento ya existen para `purge-tick` (`PURGE_BUDGET_MS = 30_000`, `PURGE_FUNCTION_CAP_MS = 25_000`, `src/lib/db/purge.ts:15-17`, advisory lock `4249001` en `route.ts:20`). |
| **Qué volumen** | **NO VERIFICADO (no hay medición).** Baseline declarado: 100 000 pedidos (`docs/escalabilidad.md:5-13`). Relación derivable: 1 fila por `(source,event_id)` = `<order_id>:<status>` ⇒ **máx. 2 filas por pedido Vemper** (`handle-webhook.ts:136-138,163-168`); el webhook de pagos suma 1 fila por evento Binance (`src/features/payments/lib/binance-webhook.ts:50-56`). Además cada POST con JSON ilegible crea una fila propia `raw:<Date.now()>` (`handle-webhook.ts:163`), acotada solo por el rate limit de 120/min/IP (`route.ts:26-30`). Falta: conteo real en prod, tasa de webhooks por pedido y de reintentos del proveedor. Lo único "medido" en el repo es sintético para `EXPLAIN` (50 000 filas, `scripts/verify-provider-scalability.mjs:124-148`). |
| **Dinero / auth / datos sensibles** | **Sí, dinero canjeable.** `raw_body`/`payload` del webhook de Vemper contienen `gift_cards` con `code`+`pin` (`src/features/vemper/domain/vemper-shape.ts:175-181,200-214`), que son el mismo dato que Entrega cifra en `deliveries.content_enc` (`src/features/entrega/application/complete-provider-delivery.ts:69-70`). Un dump/backup/`SELECT` de soporte expone códigos canjeables. ⇒ riesgo **ALTO** aunque el diff sea chico. |
| **Infra** | **Sí.** Requiere migración nueva (columna/índice/función de retención), GRANTs (el rol app **no** tiene `DELETE` sobre `webhook_events`: `db/migrations/0008_vemper.sql:157,167`) y probable `SECURITY DEFINER` como `purge_provider_requests` (`0008_vemper.sql:118-135`). Toca cómo corre el deploy en tanto "migrar es paso aparte" (`.dbmate.yml:2-4`, `scripts/dbmate.mjs:3-14`). ⇒ mínimo **MEDIO**; cargar `database/SKILL.md`. |

---

## Memoria previa consultada

Consultas a Engram (`project-0-ecommerce-engram`, proyecto `playnexstore`):

- `mem_search "webhook vemper gift card secreto"` → **sin resultados**.
- `mem_search "keyring datos en reposo cifrado"` → **sin resultados**.
- `mem_search "purga retención webhook_events"` → **sin resultados**.
- `mem_search "auditoría secretos E-1 credenciales"` → **sin resultados**.
- `mem_search "Ops explore 4 ticks islas purga"` → **#1688** *Ops explore: 4 ticks islas, 2 sin lock, cero disparador* → confirma que `webhook_events`, `idempotency_keys` y `jobs` no tienen purga, que las 3 funciones de `purge.ts` solo las llaman tests, y que no hay cron en el repo. **Coincide con el repo** (ver §4).
- `mem_search "webhook firma cruda U6 vemper"` → **#1700** *Ciclo Vemper C1-C10 cerrado* → U6 implementó "webhook firma cruda"; `tests/vemper/` tiene 183 tests; el runner usa `--test-concurrency=1`. **Coincide con el repo.**
- `mem_context` → 148 observaciones; ninguna adicional sobre secretos en reposo.

**Memoria que el repo contradice (para `mem_review`):** #1688/#1700 mencionan `provider_accounts` como inexistente/reservada; hoy la tabla **existe** (`db/migrations/0008_vemper.sql`, `db/schema.sql:852`) y `0015` la extendió (breaker/ritmo/edad). **Gana el repo.**

---

## Blast radius (codegraph)

Salida resumida de `codegraph_explore` (índice de `/root/proyectos/ecommerce` @ `efc4cd0`):

| Símbolo | Consumidores / archivos | Tests que lo cubren |
|---|---|---|
| `handleVemperWebhook` (`src/features/vemper/application/handle-webhook.ts:47`) | 1 caller: `src/app/api/webhooks/vemper/route.ts:52` | `tests/vemper/vemper-webhook.test.ts` |
| `storeEvent` (`handle-webhook.ts:155`) | 1 caller: `handleVemperWebhook` | vía caller: `tests/vemper/vemper-webhook.test.ts` |
| `normalizeVemperOrder` (`src/features/vemper/domain/vemper-shape.ts:196`) | 3 callers: `create-provider-order.ts`, `reconcile-provider-order.ts`, `handle-webhook.ts` | `tests/vemper/vemper-webhook.test.ts`, `tests/vemper/create-provider-order.test.ts` |
| `sealContent` (`src/features/entrega/infra/keyring.ts:27`) | **15 callers** en `deliver-own-stock.ts`, `deliver-manual.ts`, `complete-provider-delivery.ts` | `tests/entrega/integration.test.ts`, `tests/entrega/delivery-content.test.ts`, `tests/admin/entrega-content-contract.test.ts`, `tests/ops/pipeline-e2e.test.ts` (+1) |
| `openContent` (`keyring.ts:37`) | **6 callers** en `get-order-delivery-view.ts`, `deliver-own-stock.ts`, `get-item-content.ts` | `tests/entrega/delivery-content.test.ts`, `tests/admin/entrega-content-contract.test.ts` (+2) |
| `runRetentionPurge` (`src/lib/db/purge.ts:48`) | 1 caller: `src/app/api/internal/jobs/purge-tick/route.ts:45` | `tests/ops/purge-tick.test.ts` |
| `PURGE_TICK_LOCK_KEY` (`purge-tick/route.ts:20`) | 1 caller (mismo archivo) | `tests/ops/purge-tick.test.ts` |

Nota del índice: `webhook_events` no es símbolo indexado (tabla SQL): su uso se verificó con `rg`
sobre `src/`, `db/`, `tests/` y `scripts/` (ver §3 y §4).

---

## 1. Keyring de Entrega — cómo funciona hoy

**Archivos:** `src/lib/crypto/data-keyring.ts` (cargador único), `src/features/entrega/infra/keyring.ts`
(wrapper de contenido), `scripts/keyring-blob.mjs` (AES), `scripts/keyring-blob.test.mjs` (tests),
`tests/admin/stock-crypto.test.ts` (rotación), `.env.example:22-25`.

### 1.1 Formato del material de llave (env)

`src/lib/crypto/data-keyring.ts:8-18` documenta el contrato:

```
base64( [u8 versión activa] + N × ( [u8 versión] + 32 bytes de clave AES-256 ) )
```

Parseo real: `data-keyring.ts:40-62` (base64 estricto `:42-44`, longitud `:46-47`, versión activa
1..255 `:49-50`, duplicados prohibidos `:55-57`, la activa debe existir `:60`). Se lee **solo** de
`process.env.PLAYNEX_DATA_KEYRING` (`:65`), con caché por valor crudo (`:29,69-72`).

### 1.2 Formato del blob cifrado (por valor)

`scripts/keyring-blob.mjs:3`:

```
blob = 1 byte versión + 12 nonce + ciphertext + 16 tag
```

`KEYRING_BLOB_VERSION = 1` (`keyring-blob.mjs:12`), nonce aleatorio de 12 bytes (`:57-60`),
`createCipheriv("aes-256-gcm", key, nonce)` (`:67`), tag de 16 bytes (`:69-74`), salida
`versión|nonce|ciphertext|tag` (`:76-81`). Decode valida largo/versión y lanza
`KeyringBlobError("auth tag invalid or ciphertext corrupt")` si el tag no cierra (`:93-121`).

**El byte de versión del blob es de LAYOUT (siempre 1), NO identifica la llave.** La versión de
llave no viaja en el ciphertext: para descifrar, `openContent` prueba la activa primero y luego
**todas** las demás (`keyring.ts:42-58`). Consecuencias para reutilizarlo:
- Rotación **soportada**, pero por *trial decryption* — con N llaves cada lectura cuesta hasta N
  intentos AES-GCM. No hay `key_version` por fila.
- **Sin AAD**: `encodeKeyringBlob`/`decodeKeyringBlob` no usan `cipher.setAAD` (no aparece en todo
  `keyring-blob.mjs`). El blob **no está atado** a tabla/columna/fila: un blob válido de
  `deliveries` se puede reinsertar en otra fila y descifra igual. Si se reusa para otras tablas,
  esto es una restricción de diseño a declarar (no un bug del keyring actual).
- El blob no incluye `kid` ni metadatos de tabla: reutilizarlo exige un envelope propio por uso
  (hoy `buildProviderEnvelope`/`buildStockEnvelope`/`buildManualEnvelope`,
  `complete-provider-delivery.ts:69`, `deliver-own-stock.ts:55`, `deliver-manual.ts:63`).

### 1.3 Qué pasa si falta o está corrupta (¿fail-closed?)

- **Falta/ vacía** → `BusinessError(CONFIG_MISSING)` (`data-keyring.ts:64-68`). En la práctica es
  **fail-closed antes de escribir**: `deliverOwnStock` llama `getActiveKey()` como primer paso
  (`src/features/entrega/application/deliver-own-stock.ts:33-34`, comentario "sin keyring no hay
  entrega ni marca de fallo de datos"). Si mañana el webhook cifra al persistir, **sin keyring el
  webhook respondería 500** y el proveedor reintentaría (route `:57-60`).
- **Corrupta / sin la versión usada** → `BusinessError(KEYRING_INVALID)` (`data-keyring.ts:31-34`,
  `:42-60`, `:96-102`). `copyKey` rechaza no-Buffer (`:85-88`); errores **nunca** incluyen el valor
  ni su longitud (`:32`, `:17-18`).
- **Blob ilegible con todas las llaves** → `ContentDecodeError` (`keyring.ts:17-24,60`), que el
  caller distingue de fallo de configuración: `deliver-own-stock.ts:47-53` marca el ítem
  `unstockPayload`; `get-item-content.ts:94-98` mapea a `KEYRING_INVALID`.

### 1.4 Dónde vive el ciphertext hoy

`deliveries.content_enc bytea` se crea en el **baseline**, no en una migración posterior
(`db/migrations/0001_baseline.sql:506`, comentario "JSON cifrado: codigos, claves, o {message}").
No hay `content_enc`/equivalente en `webhook_events`, `provider_orders`, `provider_requests`,
`audit_log` ni `messages` (ver §3).

**Estado operativo:** `.env.example:24` declara la variable **vacía** ("Plantilla SIN valor") y
`docs/ops/env-produccion.md:32` la reporta "vacía / ausente en todos". Es decir: el keyring está
implementado y testeado, pero **su material real no está verificado en este repo** (vive en
Dokploy/`.env.local`, que no se abren por regla). NO VERIFICADO: que prod tenga una llave válida.

**Veredicto de reutilización:** el keyring sirve como primitiva AEAD, pero **no alcanza tal cual**
para `webhook_events`/`messages` si se pretende consultar por fila: (a) no hay `kid` por fila,
(b) no hay AAD/contexto, (c) el blob es opaco para SQL (no se puede filtrar ni buscar por contenido
sin descifrar en la app). Cualquier uso nuevo hereda esas restricciones y, para rotación masiva,
el costo de N intentos por lectura. Esto lo decide `sdd-design`, no acá.

---

## 2. Webhook de Vemper de punta a punta

### 2.1 Ruta HTTP

`src/app/api/webhooks/vemper/route.ts`:

- Rate limit por IP 120/min (`:26-34`), `resolveClientIp` (`:25`).
- Secreto: `process.env.VEMPER_WEBHOOK_SECRET` (`:36`).
- `rawBody = await req.text()` (`:37`) — se lee **antes** de parsear; la firma se valida sobre esos
  bytes (`:44`). Cabecera `X-Webhook-Signature` (`:38-40`, constante en
  `webhook-signature.ts:11`).
- Sin secreto, sin header o firma inválida → **401 `WEBHOOK_UNAUTHORIZED` sin tocar BD** (`:42-49`).
  El comentario del esquema "SOLO se insertan eventos con firma VALIDA"
  (`db/migrations/0001_baseline.sql:479-481`) se cumple por construcción.
- Con firma válida llama `handleVemperWebhook({ db, correlationId }, { rawBody })` (`:52-55`).
- Cualquier throw → `internalFailure(..., "webhook_vemper_failed", err)` → 500 para que el proveedor
  reintente (`:57-61`).

### 2.2 Firma

`src/features/vemper/domain/webhook-signature.ts`:
- **HMAC-SHA256** sobre el body crudo en UTF-8, hex minúsculas (`:24-26`).
- Header `sha256=<hex>` con prefijo obligatorio; 64 hex (`:13-21`).
- Comparación **timing-safe** con chequeo de longitud (`:33-45`).
- Únicos llamadores: la ruta (`route.ts:44`) y los vectores de test
  (`tests/vemper/vemper-webhook.test.ts:77-92`). **No se re-verifica después**: no hay reintento ni
  reconciliación que reconstruya el body y revalide la firma (ver §2.4).

### 2.3 `handleVemperWebhook` — dedup, transacción e inserción

`src/features/vemper/application/handle-webhook.ts`:

- `JSON.parse(rawBody)`; si falla → `storeEvent(..., "json_invalid")` y `ignored` (`:51-59`).
- Si no es objeto → `storeEvent(..., "payload_not_object")` y `ignored` (`:60-63`).
- Objeto → `storeEvent` **siempre** (antes de cualquier decisión) (`:64-67`), con `eventType` y
  `externalOrderId` derivados del body (`:40-45,33-38`).
- Dedup: lee `processed_at` por `(source,event_id)` (`:74-81`). `event_id` = `<order_id>:<status>`
  (`:136-138`) porque Vemper no manda id de evento.
- Intent: `provider_orders.idempotency_key = order_id` o `external_order_id` (`:140-153`).
- `order.failed` → `saveIntent(failed)` + `insertProviderAudit` (`:92-107`).
- `completed` sin gift cards → `markProcessed(..., "no_content_yet")` y deja que el sondeo entregue
  (`:109-118`).
- `completed` con gift cards → `normalizeVemperOrder` → `vemperDeliveryContent` →
  `completeProviderDelivery` (TX de Entrega, contenido cifrado) → `markProcessed` (`:89-90,120-126`).

**No hay transacción que cubra insert + procesamiento**: `storeEvent` (`:164-169`) y
`markProcessed` (`:179-184`) son sentencias separadas en autocommit (el `db` es un `Pool`,
`:19-22`). Si el proceso muere entre ambas, `processed_at` queda `NULL` y un reintento vuelve a
procesar; la idempotencia real la da `completeProviderDelivery` (`deliveries` unique por ítem
`db/migrations/0001_baseline.sql:518`).

**Insert exacto** (`:164-169`):

```sql
INSERT INTO webhook_events (source, event_id, event_type, raw_body, payload, processing_error)
VALUES ($1, $2, $3, $4, $5::jsonb, $6)
ON CONFLICT (source, event_id) DO NOTHING
```

- `raw_body` = **string completo del POST**.
- `payload` = `JSON.stringify(parsed)` = **el body crudo re-serializado**, NO el objeto normalizado.
  `normalizeVemperOrder` se usa para entregar, pero su salida **nunca se persiste** en
  `webhook_events`.
- `provider_order_id` **nunca se setea** para Vemper (la columna existe,
  `0001_baseline.sql:490`; el diseño decía "si se resuelve", `specs/vemper/design.md:621`).
- En conflicto no se actualiza el body: **gana el primer body recibido**.

### 2.4 ¿Para qué se guarda `raw_body`? ¿Alguien lo lee? — VEREDICTO

Evidencia exhaustiva (`rg "raw_body|rawBody"` en `src/`, `db/`, `tests/`, `scripts/`):

| Uso | Ubicación |
|---|---|
| Escritura Vemper | `handle-webhook.ts:165-168` |
| Escritura Binance Pay | `src/features/payments/lib/binance-webhook.ts:51-55` (guarda el body **dos veces**: en `raw_body` y en `payload`) |
| Lectura | **ninguna.** El único `SELECT` sobre la tabla es `processed_at` (`handle-webhook.ts:74-78`) y, en tests, `processing_error` (`tests/vemper/vemper-webhook.test.ts:204`) |
| Re-verificación de firma | **no existe**: `verifyWebhookSignature` solo se llama en `route.ts:44` y en tests |
| Reconciliación / polling | **no lee la tabla**: `reconcile-provider-order.ts:153-224` hace `GET /orders/:id` y normaliza la respuesta en memoria |
| Soporte / admin | **no hay UI ni query**: `rg "webhook" src/features/admin src/app/(admin)` → sin resultados |

**Conclusión:** `raw_body` (y `payload`) son **write-only**. El comentario
`db/migrations/0001_baseline.sql:487` ("bytes originales (para re-verificar firma)") describe una
intención que **nunca se implementó**: no hay camino que reconstruya el body para revalidar. Su
valor actual es forense/manual (mirar a ojo qué mandó el proveedor), y ese es exactamente el motivo
por el que el dato canjeable queda en claro indefinidamente.

---

## 3. Schema real (migraciones + dumps)

### 3.1 `webhook_events` — `db/migrations/0001_baseline.sql:482-495`

| Columna | Tipo | Restricciones |
|---|---|---|
| `id` | `bigint` | identity PK |
| `source` | `text` | NOT NULL (`'binance_pay' \| 'qr_bob' \| 'vemper'`, comentario) |
| `event_id` | `text` | NOT NULL |
| `event_type` | `text` | NULL |
| `raw_body` | `text` | **NOT NULL** |
| `payload` | `jsonb` | NULL |
| `payment_id` | `uuid` | FK `payments(id)` |
| `provider_order_id` | `uuid` | FK `provider_orders(id)` |
| `received_at` | `timestamptz` | NOT NULL DEFAULT `now()` |
| `processed_at` | `timestamptz` | NULL |
| `processing_error` | `text` | NULL |
| — | — | `UNIQUE (source, event_id)` (`:494`) |
| — | — | `CREATE INDEX ix_webhook_events_pending ON webhook_events (received_at) WHERE processed_at IS NULL` (`:495`) |

Dump: `db/schema.sql:1288-1301`, unique `db/schema.sql:1757-1761`, índice `db/schema.sql:2115-2118`.
No hay migración 0002-0016 que altere `webhook_events` (`rg` sobre `db/migrations`).

### 3.2 `provider_orders` — `0001_baseline.sql:434-463`

`request_payload jsonb` y `response_payload jsonb` (`:447-448`), ambos NULL, sin cifrado ni
retención. `UNIQUE (provider, idempotency_key)` (`:455`), unique parcial por
`external_order_id` (`:457-458`), único "vivo" por ítem (`:460-461`), índice de trabajo
(`:462-463`).

### 3.3 `provider_requests` — `0001_baseline.sql:465-477`

Solo `method`, `endpoint`, `status_code`, `duration_ms`, `correlation_id`, `error`, `created_at`.
**Sin columna de body.** Índice `ix_provider_requests_time` (`:478`). Retención declarada en el
propio DDL ("define retención (ej. 90 días)", `:465`).

### 3.4 `messages` — `0001_baseline.sql:543-559`

`kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text','credential'))` (`:549-550`),
`body text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000)` (`:551`). Dump:
`db/schema.sql:563-576` (checks `messages_kind_check`, `messages_body_check`).
**Ningún código escribe `kind='credential'`**: `rg "credential"` en `src/` no encuentra el valor, y
el único `INSERT INTO messages` (soporte de proveedores) usa `'text'`
(`src/features/vemper/application/admin-chat-request.ts:63-65`).

### 3.5 `audit_log` — `0001_baseline.sql:682-698`

`before jsonb`, `after jsonb` (`:689-690`), append-only por trigger (`:696-698`). No hay columna
`changed_keys` ni helper que reduzca a nombres de campo (`rg "changed_keys" src` → sin resultados).

### 3.6 Grants del rol de aplicación

`db/migrations/0008_vemper.sql:152-159` (prod) y `:162-169` (qa):

- `GRANT SELECT, INSERT, UPDATE ON TABLE webhook_events` (`:157`/`:167`).
- `provider_requests`: `SELECT, INSERT, DELETE` (`:155`/`:165`).
- `provider_orders`: `SELECT, INSERT, UPDATE` (`:154`/`:164`).
- `GRANT EXECUTE ON FUNCTION purge_provider_requests(integer)` (`:159`/`:169`).

`db/migrations/0001_baseline.sql:767-771` documenta la política global: `REVOKE DELETE, TRUNCATE`
sobre todas las tablas y `GRANT DELETE` **solo** a `product_images`, `jobs`, `provider_requests`.
`scripts/pg-grants.test.mjs:26-29` fija esa allowlist (`ALLOWLIST_DELETE`) y **no menciona
`webhook_events`** (no hay assert de sus grants).

⇒ Consecuencia: el rol app **puede leer** todos los `raw_body`/`payload`, **no puede borrarlos**.
Una purga nueva necesita `SECURITY DEFINER` (patrón `purge_provider_requests`,
`0008_vemper.sql:118-135`) o un GRANT nuevo.

### 3.7 Dumps — divergencia observada

Hay **dos** dumps: `.dbmate.yml:6` apunta a `.cursor/skills/database/schema/schema.sql` (91430 B) y
existe `db/schema.sql` (100080 B). El segundo contiene `0016` (`closed_by_type`, 3 ocurrencias); el
primero **no** (`rg -c closed_by_type` → 0). No es parte del alcance, pero la spec debe declarar
cuál se regenera al agregar la migración (NO VERIFICADO cuál es el canónico en CI).

---

## 4. Retención y purga

- `src/lib/db/purge.ts:19-23`: **exactamente 3** funciones — `purge_expired_sessions`,
  `purge_expired_user_tokens`, `purge_refund_guest_contact`. Presupuesto: 30 s de pared, 25 s por
  función, cada una en su propia transacción con `SET LOCAL statement_timeout` (`:15-17,73-79`).
  Un fallo no corta las demás (`:81-88`).
- Disparador: `POST /api/internal/jobs/purge-tick` (`src/app/api/internal/jobs/purge-tick/route.ts:30`),
  auth `Bearer CRON_SECRET` (`requireCronBearer`, `:31`), advisory lock `4249001` (`:20,39-43`),
  `maxDuration = 30` (`:15`). El propio handler dice que **no se activa en el deploy** y que la
  primera corrida real la hace el DEV con dump + dry-run (`:27-28`). Cadencia declarada 1/día
  (`docs/ops/ticks.md:17`); el cron lo genera `scripts/ops-activation-plan.mjs:29-37` con
  `--purge-time` obligatorio (no se inventa la hora).
- **`provider_requests` sí tiene retención**: función `purge_provider_requests(max_rows DEFAULT 5000)`
  de 90 días, `SECURITY DEFINER` (`db/migrations/0008_vemper.sql:118-135`), invocada en el tick de
  proveedor: `SELECT purge_provider_requests(5000)` (`src/features/vemper/infra/tick.ts:216-218`).
  Se ejecuta **solo si el provider-tick corre**; no hay cron en el repo (memoria #1688).
- **`webhook_events`: ninguna purga.** `rg "DELETE FROM webhook_events|TRUNCATE webhook_events"`
  → 0 resultados en todo el repo. Tampoco `provider_orders`, `audit_log` (append-only por trigger) ni
  `messages`.

---

## 5. Logs — ¿algún camino loguea body/payload/credenciales?

- `src/lib/log/app-log.ts:25-43`: log plano JSON; recorta strings a 300 chars (`:10,37`);
  `describeError` redacta credenciales de DSN (`:12-23`).
- `internalFailure` (`src/lib/errors/internal-failure.ts:11-19`) loguea **solo**
  `describeError(err)` — nunca el body.
- `tick.finished/failed` loguea contadores numéricos + `describeError` (`src/lib/ops/tick-run-log.ts:50-63`).
- `describeFailure` (Vemper) devuelve `kind[:status]` (`src/features/vemper/domain/error-classification.ts:91-95`)
  y es lo único que va a `provider_requests.error` (`src/features/vemper/data/provider-requests.ts:4-6,23-37`).
- `console.*` en `src/features/vemper`, `src/app/api/webhooks/**` y `src/app/api/internal/**`:
  **sin resultados** de `rg`. Los `console.error` existen en `admin-mutation.ts:143` y similares, con
  `{ action, correlationId, error }`, no con payloads.
- Riesgo residual verificado: los errores de `pg` no se serializan con parámetros (node-pg expone
  `message`, el `detail` no se loguea). No encontré path que loguee el body crudo.
- **Hallazgo adyacente (no está en el informe):** `payments.raw_confirmation jsonb`
  (`0001_baseline.sql:417`) recibe el body parseado del webhook de Binance **más** la respuesta de
  Query Order: `confirm-payment.ts:118-131` con `JSON.stringify(input.rawConfirmation)`, alimentado
  desde `binance-webhook.ts:120-125` (`{ webhook: parsed, query }`). No trae gift cards, pero es otro
  almacén de payload de proveedor en claro.

---

## 6. Volumen — estado

- **NO VERIFICADO**: no hay filas medidas de `webhook_events` en prod ni estimación documentada
  propia de esta tabla. Lo que falta: (a) conteo real (`SELECT count(*)`), (b) tasa diaria de
  webhooks por proveedor, (c) tasa de reintentos, (d) conteo de filas `raw:*` por JSON inválido.
- Lo único citable: baseline de negocio 100 000 pedidos (`docs/escalabilidad.md:9`), de donde se
  deriva un techo de ~2 filas por pedido Vemper (completed/failed) + eventos de pago. Es una
  **cota derivada del código**, no una medición.
- La prueba de escala existente usa datos sintéticos de 50 000 filas para `EXPLAIN`
  (`scripts/verify-provider-scalability.mjs:124-160`), no un volumen real.

---

## 7. Tests existentes de los flujos tocados

| Archivo | Qué cubre | BD |
|---|---|---|
| `tests/vemper/vemper-webhook.test.ts` | Vectores de firma (`:58-92`), idempotencia/dedup + entrega única (`:146-176`), `failed` con auditoría (`:177-197`), JSON roto se registra e ignora (`:198-209`), nombre de header (`:210-212`) | Firma: puro. Handler: **BD real** (`skip: !hasDb`), `withTestTransaction` |
| `scripts/keyring-blob.test.mjs` | Round-trip encode/decode (`:32-54`), truncado/versión/tag/vacío (`:55-105`), contrato `.env.example` (`:106-131`) | Sin BD |
| `tests/admin/stock-crypto.test.ts` | Round-trip, IV por operación, `k_hash ≠ k_enc`, rotación v1→v2 (`:82-97`), clave ausente/versión falta (`:99-117`) | Sin BD |
| `tests/ops/purge-tick.test.ts` | Auth 401/503 (`:144`), invoca **exactamente las 3** funciones (`:157`), presupuesto (`:178-215`), fallo parcial (`:216`), lock (`:229`), contrato de ventanas (`:243`) | Mixto (mock de queryable + BD gated) |
| `tests/entrega/integration.test.ts` | Entrega end-to-end; `content_enc` es binario opaco (`:200-206`) | BD real |
| `tests/entrega/delivery-content.test.ts` | Reveal del dueño, admin 404, rate limit (`:108-202`) | BD real |
| `tests/vemper/vemper-fulfillment.test.ts` | `content_enc` **no contiene** `CODE-123` (`:259-265`) | BD real |
| `tests/admin/entrega-content-contract.test.ts` | Serialización no filtra `content_enc` (`:111-125`) | BD real |
| `tests/pagos/binance.contract.test.ts` | Firma HMAC/RSA sobre body crudo (`:18-76`), match USD (`:77`) | Sin BD |
| `tests/ops/tick-registry.test.mjs` | El registro/documentación declara `purge_provider_requests(5000)` (`:153`) | Sin BD |

**Huecos relevantes:** (a) no hay test de la **ruta** del webhook (401, rate limit, secreto ausente);
(b) ningún test lee `webhook_events.raw_body`/`payload` para afirmar qué se persiste; (c) no hay
test de integración de `handleBinancePayWebhook` (solo contrato de firma); (d) `purge-tick` no
cubre `webhook_events` porque la función no existe.

---

## 8. Precedentes de migración de datos

- **Backfill idempotente en SQL dentro de la migración** (patrón a respetar):
  `0003_catalogo_precios.sql:44-53` → `UPDATE product_variants SET ... WHERE price_client_bob_amount IS NULL`;
  `0004_checkout.sql:12-14` → `UPDATE orders SET price_audience='client' WHERE price_audience IS NULL`
  y luego `SET NOT NULL`; `0005_pagos.sql:8` → `UPDATE payment_methods`.
- **Backfill con validación/abort**: `0004_checkout.sql:16-30` usa `DO $$ ... SELECT rate ...` para
  fallar si falta la tasa (migración que no inventa datos).
- **Cambio no destructivo sin backfill**: `0013_pagos_refund_item_not_null.sql:1-10`
  (`CHECK ... NOT VALID`, "aplica a filas nuevas sin backfill ni VALIDATE");
  `0016_entrega_chat_cierre_trazado.sql:9-18` (aditiva, nullable, "no se reescribe ni se borra").
- **Rollback:** las 15 migraciones tienen `-- migrate:down` (verificado con `rg -c`); `dbmate`
  exige `DBMATE_ALLOW_DOWN=<bd>` para bajar en no-test (`scripts/dbmate.mjs:9-14`).
- `scripts/verify-migrations.mjs:38-80` valida markers `migrate:up`/`migrate:down` y que
  `schema.sql` sea superconjunto del baseline; no valida equivalencia byte a byte desde que el dump
  se regeneró.

⇒ Patrón esperado si hay que sanear filas existentes: `UPDATE` acotada e idempotente en la
migración (o `SECURITY DEFINER` por lotes como `purge_provider_requests`) + `migrate:down` explícito
que **no** destruya datos sin llave.

---

## Correcciones al informe (`docs/auditoria/INFORME-2.md` §E)

1. **E-1, viñeta 3 — "`payload` (JSON normalizado)"**: falso. `payload` es el **body crudo
   re-serializado** (`handle-webhook.ts:64-67,168`); `normalizeVemperOrder`
   (`vemper-shape.ts:196-229`) se usa solo para entregar y **nunca se persiste** en
   `webhook_events`.
2. **E-1 — "tabla que además se consulta para idempotencia"**: matiz. Se consulta **solo**
   `processed_at` (`handle-webhook.ts:74-78`). Ni `raw_body` ni `payload` tienen lector.
3. **E-1 — columna "para re-verificar firma"**: el comentario del DDL
   (`0001_baseline.sql:487`) es intención muerta; no hay código que reconSTRUYA ni revalide.
4. **E-3 — `audit_log`: "`changed_keys` con nombres de campo (`admin/data/audit-log.ts:35`)"**:
   falso. Ese archivo no existe y no hay `changed_keys` en `src/`. Lo real:
   `admin-mutation.ts:166-175` inserta `before`/`after` con la **fila de la entidad** (columnas
   allowlisted de la query) y otros escritores guardan objetos chicos (`{status}`, `{reason}`,
   `{via}`, `{deliveryId}` — `entrega/data/audit.ts:14-31`, `payments/lib/refunds.ts:271-284`,
   `reject-refund.ts:100-113`). No encontré valores de gift cards ni credenciales en `audit_log`.
5. **E-3 — `provider_orders` "allowlist (`create-provider-order.ts:379-390`)"**: correcto pero
   parcial. Esa allowlist (`safePayload`, `:378-389`) es la de **ZonaMovie**; Vemper persiste
   `{ external_order_id, status }` (`:205,:239`). Y **`request_payload` nunca se escribe**: no hay
   ninguna asignación de `requestPayload` en `src/` (solo el tipo y el patch en
   `data/provider-orders.ts:223,246`), por lo que hoy está siempre `NULL`.
6. **E-2 — falta un dato**: no es cierto que no exista retención de `provider_requests`.
   `purge_provider_requests(5000)` existe desde `0008_vemper.sql:118-135` y el tick la invoca
   (`infra/tick.ts:216-218`). Lo que **sí** carece de purga es `webhook_events` (y
   `provider_orders`, `audit_log`, `messages`).
7. **E-3 — falta un almacén**: `payments.raw_confirmation` guarda el body parseado del webhook de
   Binance + la respuesta de Query Order (`confirm-payment.ts:118-131`, `binance-webhook.ts:120-125`).
   No son gift cards, pero es payload de proveedor en claro y el informe no lo lista.
8. **E-3 — `messages.kind='credential'` sin emisor**: confirmado (`0001_baseline.sql:549-550`;
   único `INSERT` con `'text'` en `admin-chat-request.ts:63-65`).
9. **E-3 — logs "OK"**: confirmado y más fuerte de lo que dice el informe: no hay `console.*` en
   las rutas de webhook/ticks ni logging de bodies; solo `describeError` recortado a 300 chars.
10. **E-1 — la fila de webhook de Binance también duplica el body**: `raw_body` y `payload` reciben
    **el mismo string** (`binance-webhook.ts:55`), duplicando el almacenamiento del payload de pago.

---

## Flujos conectados (entrada de `sdd-spec`)

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave compartida) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| Webhook Vemper — ruta `POST /api/webhooks/vemper` (`route.ts:24-62`) | **sí**: es el productor de `raw_body`/`payload`; la firma se calcula con el body completo | **no** (no hay test de ruta; solo del handler) | sin tests / **2** (camino crítico: entrada externa) |
| Webhook Vemper — caso de uso `handleVemperWebhook` + `storeEvent` | **sí**: define qué filas y qué columnas se escriben; dedup por `(source,event_id)` | sí (`vemper-webhook.test.ts:146-209`) | happy + errores / **3** (webhook crítico: exige segundo eje + mutation) |
| Firma `verifyWebhookSignature` (`webhook-signature.ts`) | **sí** si se deja de persistir el body: no cambia la verificación en tránsito, pero cualquier cambio de shape afecta al productor | sí (vectores, `:58-92`) | happy + errores y bordes / **2** |
| Reconciliación/poll Vemper (`reconcile-provider-order.ts:153-224`, `retry-pending-orders.ts`, `infra/tick.ts`) | **no** lee `webhook_events`; comparte `normalizeVemperOrder` (productor de gift cards) y `provider_orders` | sí (`reconcile-provider-order.test.ts`) | happy + errores / **3** (camino crítico de fulfillment) |
| Entrega/fulfillment (`complete-provider-delivery.ts`, `deliveries.content_enc`, keyring) | **sí**: si se reusa o extiende el keyring (formato de blob, envelope, rotación) | sí (`entrega/integration.test.ts:200-206`, `delivery-content.test.ts`, `vemper-fulfillment.test.ts:259-265`) | happy + errores y bordes / **3**; **falta mutation** (no hay `stryker.entrega.*`) |
| Soporte/admin que lee `webhook_events` | **no**: no existe hoy (ningún `SELECT` fuera del handler ni UI) | — | n/a / n/a |
| Ops/purga (`purge-tick`, `runRetentionPurge`, `purge_provider_requests`) | **sí**: hay que agregar retención para `webhook_events` y respetar presupuesto/lock/grants | sí (`tests/ops/purge-tick.test.ts`) | happy + errores / **2**; no cubre `webhook_events` |
| Pagos Binance (`binance-webhook.ts`, `payments.raw_confirmation`) | **sí**: comparte `webhook_events.raw_body`/`payload` (inserta el mismo string dos veces) | parcial (`binance.contract.test.ts` solo firma) | happy de contrato / **3** (pago) |
| Mensajes / soporte (`messages.kind='credential'`) | **sí** si se cifra `body`: cambia el contrato de lectura del hilo | **no** (no hay emisor de `credential`) | sin tests / **2** si se habilita el emisor |
| Observabilidad (`app-log.ts`, `tick-run-log.ts`) | **no**: no loguea contenido; solo `describeError` recortado | sí (`tests/pagos/internal-failure.test.ts`) | happy + errores / **2** |

**Flujo crítico sin test que el cambio toca = candidato #1 a romperse en silencio:** la **ruta** del
webhook de Vemper (401/rate-limit/handoff al handler) hoy no tiene test; y la persistencia
`raw_body`/`payload` no tiene **ningún** assert (ni de contenido ni de cifrado).

---

## Riesgo y tamaño

- **Riesgo: ALTO.** Justificación en una línea: el cambio toca **datos canjeables (código+PIN)** en
  una tabla sin cifrado ni retención, exige migración + posible función `SECURITY DEFINER` + grants,
  y el flujo es un **webhook externo** sobre el camino crítico de fulfillment, con la ruta sin test y
  sin mutation en el handler.
- **Tamaño estimado (prospectivo, no implementado):** 1 migración nueva (columna(s) `*_enc`
  y/o purga), 1-3 archivos de aplicación (webhook + retención), 1-2 scripts/SQL de retención, y
  tests de webhook/purga/entrega. Toca 3 capas (route handler, caso de uso, data/SQL) + schema.
  Hoy el trabajo fue **solo lectura**.
- **Refactor de legacy de riesgo alto** ⇒ `sdd-propose` debe usar **plan escalonado** con rollback
  por paso (no big-bang): primero cifrar lo nuevo, después backfill por lotes, y purga al final.

---

## Deuda de tests y segundo eje (por flujo crítico)

| Flujo | Señal del segundo eje | ¿Cubierta hoy? |
|---|---|---|
| Webhook Vemper | **Concurrencia**: `INSERT ... ON CONFLICT DO NOTHING` + `SELECT processed_at` read-then-write; dos POST simultáneos del mismo evento pueden pasar el check de duplicado y competir por la entrega (la red final es el unique de `deliveries`, `0001_baseline.sql:518`) | **NO** — el test de duplicado es secuencial (`vemper-webhook.test.ts:155-176`); no hay test de carrera |
| Webhook Vemper | **Cruza contrato**: firma HMAC sobre bytes crudos; si el body persistido cambia de forma, la re-verificación futura (si se implementa) debe usar exactamente esos bytes | Parcial — hay vectores de firma, no hay test de "lo persistido reproduce la firma" |
| Webhook Vemper | **Depende del tiempo**: ventana de retención vs ventana de reintentos del proveedor; `raw:<Date.now()>` como `event_id` para bodies ilegibles | **NO** |
| Webhook Vemper / Entrega | **Muta invariante**: una sola entrega por ítem (`uq_deliveries_one_delivered`); `completeProviderDelivery` debe ser idempotente bajo reintento del webhook | Parcial — idempotencia secuencial cubierta; sin test de carrera ni mutation del handler |
| Purga | **Concurrencia / volumen**: `SECURITY DEFINER` por lotes como `purge_provider_requests(5000)`, sin `SKIP LOCKED` en el `DELETE` | **NO** para `webhook_events` (no existe); `purge-tick` cubre presupuesto/lock |
| Keyring | **Cruza contrato**: formato de blob vs `.env.example` y rotación v1→v2 | **SÍ** (`keyring-blob.test.mjs:106-131`, `stock-crypto.test.ts:82-97`) |

**Deuda de tests (visible, no se escribe acá):** (1) ruta del webhook sin tests; (2) ningún assert
sobre lo que se persiste en `webhook_events`; (3) sin test de concurrencia del webhook;
(4) sin mutación sobre `handle-webhook.ts`/`webhook-signature.ts` (Stryker Vemper solo muta
`error-classification.ts`, `stryker.vemper.config.json`); (5) `purge-tick` sin cobertura de una
purga de `webhook_events`; (6) `handleBinancePayWebhook` sin test de integración.

---

## NO VERIFICADO

- Que producción tenga un `PLAYNEX_DATA_KEYRING` válido: `.env.example:24` está vacío y
  `docs/ops/env-produccion.md:32` lo reporta ausente; los archivos reales no se abren por regla.
- Volumen real de `webhook_events` (filas hoy y en 12 meses) y tasa de webhooks/reintentos.
- Cuál de los dos dumps (`db/schema.sql` vs `.cursor/skills/database/schema/schema.sql`) es el
  canónico en CI; el segundo no contiene `0016`.
- Que la ventana de reintentos de Vemper permita una retención de 90 días sin perder capacidad de
  diagnóstico (no hay documentación de reintentos en el repo).
- Si existe algún proceso externo (Dokploy, soporte con `psql`) que lea `webhook_events` fuera del
  repo: por definición fuera del alcance de esta exploración.

---

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: `.cursor/rules/constitution-codigo.mdc` (prueba de lectura), `.cursor/rules/herramientas-detalle.mdc` (prueba de lectura), `.cursor/rules/constitution.mdc` + `sdd-workflow.mdc` + `codegraph.mdc` + `engram.mdc` (siempre activas del workspace), `docs/auditoria/INFORME-2.md` §E, `specs/vemper/design.md` (§9 webhook/retención), `docs/escalabilidad.md`, `docs/ops/ticks.md`. Skills: no se cargó ninguna skill de referencia todavía (esta fase es de exploración; `database/SKILL.md` se dispara en spec/design por la migración).
