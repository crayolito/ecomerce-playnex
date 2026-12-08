# Design — Acceso (DAL + sesión + roles)

> Feature: `acceso` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-02  
> Fuentes: `specs/acceso/spec.md` (AC S1–S6 + cobertura ADR) + `specs/acceso/explore.md` (**en disco**) + `specs/catalogo/{design,spec,tasks}.md` (**en disco**; **no** enmendar).  
> **Única escritura de esta fase:** este archivo (alineación docs). Sin código de app, sin commits, sin `decisions/` fuera de `specs/acceso/`, sin `sdd-gate approve`, sin arrancar `sdd-apply`.

---

## ADR — Sesión propia opaca (cookie + hash en BD)

> Status: **accepted** por DEV 2026-12-02 (dirección de producto ya cerrada; este ADR fija el diseño técnico). Continuación (“segui ok”): P6 + P2 OK; gate + apply autorizados.  
> **Promoción:** si el DEV lo pide en apply/archive, copiar a `decisions/0002-playnex-opaque-session-cookie.md`. **Esta fase no crea** `decisions/` fuera de `specs/acceso/`.

### Contexto y problema

Base dejó fuera DAL/sesión/auth. Catálogo (P2) necesita `getSession` con `role` real y pool `server-only`. El explore marcó riesgo **ALTO**, migración `0002` **parcialmente irreversible** (código se revierte; filas/tabla de sesión quedan hasta rollback DDL), y consumidor interno Catálogo. Obliga a decidir el mecanismo de sesión **antes** de apply.

### Opciones consideradas

| Opción | Resumen |
|---|---|
| A — Sesiones propias mínimas | Cookie opaca 256 bits; solo hash en BD; helpers propios |
| B — Auth.js / NextAuth | Framework + adapters; más superficie; plantilla `.env` lo menciona |
| C — Better Auth / Clerk | SaaS o kit más pesado; acoplamiento externo |

### Decisión

**Opción A** — sesiones propias mínimas. Criterio: self-hosted Dokploy, sin orgs/SSO hoy, Catálogo solo necesita rol server, y el DEV cerró proveedor en explore/spec.

### Consecuencias

- Bien: control total de revoke/rotación/TTL; un helper de hash sirve sesión + guest `access_token_hash`; sin Auth.js.
- Mal: hay que mantener crypto, rate-limit, purga y tests nivel 3; multi-réplica rate-limit = deuda; revertir en 12 meses implica reescribir login/sesión y migrar cookies.
- Confirmación: tests de `getSession`/revoke/token + mutation Stryker; grants sin `DELETE` en `sessions`; contract test shape ↔ Catálogo.

### Confirmación fitness

- Tests nivel 3 + mutation sobre rol / revoke / verify token.
- Migración `0002` apply/rollback en `playnex_test` (gated OPS).
- Paridad shape `SessionDTO` documentada aquí y testeada (AC-S4.13).

---

## Versión del contrato

- **No hay bump de API HTTP público:** Acceso no expone Route Handler/Action HTTP cableado en este ciclo (frontera = función tipada interna).
- **Contrato interno nuevo:** `getSession(): SessionDTO | null` + codes de error. Consumidor: Catálogo. Agregar fields al DTO = expand OK; quitar/renombrar `userId`/`role` = BREAKING → bump/deprecar.
- **DDL:** `0002` aditiva → no rompe `0001`.

---

## Capas afectadas y dirección de dependencias

Runtime: **self-hosted** (`next start` / standalone Dokploy) → pool persistente OK; rate-limit in-memory OK **solo con 1 réplica** (deploy-runtime).

```
app/ (Controllers futuros — FUERA de este ciclo)
  ↓
features/*/actions.ts  ('use server' — valida Zod, llama use-case; no nace en Acceso Must)
  ↓
src/lib/auth/*         (casos de uso: login — sin next/*, sin cookies crudas)
  ↓
src/lib/session/*      (orquestación sesión + cookie helpers server)
  ↓
src/lib/tokens/*       (dominio crypto token opaco — puro)
src/lib/errors/*       (contrato errores — puro + adapters HTTP/Action)
src/lib/rate-limit/*   (infra memoria)
src/lib/db/*           (infra PG)
  ↓
PostgreSQL (rol app)
```

Dependencias **solo hacia adentro**: use-case no importa `next/headers`; cookie adapter sí. `tokens` y `errors` no importan `db` ni `next/*`.

### Paths definitivos (nombres cerrados)

| Pieza | Path | Rol de capa |
|---|---|---|
| Pool / `getPool` | `src/lib/db/pool.ts` | Infra · `import 'server-only'` · **único** pool de la app |
| `withTransaction` (Should) | `src/lib/db/with-transaction.ts` | Infra · fino sobre `getPool()` · opcional este ciclo |
| Tipos pool / guards DSN | `src/lib/db/dsn-guards.ts` | Infra |
| Token opaco + hash + verify | `src/lib/tokens/opaque-token.ts` | Dominio crypto (puro; sin `server-only` obligatorio si no toca secretos de env — preferible puro) |
| Codes + tipos error | `src/lib/errors/codes.ts` | Contrato |
| Problem Details HTTP | `src/lib/errors/problem.ts` | Adapter HTTP |
| Action error shape | `src/lib/errors/action-error.ts` | Adapter Action |
| Correlation id | `src/lib/errors/correlation.ts` | Infra mínima |
| Rate limit memoria | `src/lib/rate-limit/memory-rate-limit.ts` | Infra |
| Session DTO + clock | `src/lib/session/types.ts` | Contrato sesión |
| Cookie read/write/clear | `src/lib/session/cookie.ts` | Adapter Next cookies · `server-only` |
| `getSession` | `src/lib/session/get-session.ts` | Caso de uso lectura · `server-only` |
| `createSession` | `src/lib/session/create-session.ts` | Persistencia sesión · `server-only` |
| `revokeSession` | `src/lib/session/revoke-session.ts` | Persistencia · `server-only` |
| `revokeAllSessions` | `src/lib/session/revoke-all-sessions.ts` | Persistencia · `server-only` |
| `touchLastSeen` | `src/lib/session/touch-last-seen.ts` | Persistencia throttle · `server-only` |
| Login use-case | `src/lib/auth/login.ts` | Caso de uso · `server-only` · **sin UI** |
| Zod login | `src/lib/auth/login-schema.ts` | Frontera validación · `server-only` |
| Password Argon2 | `src/lib/auth/password.ts` | Adapter crypto · `server-only` · **gated install** |
| Migración | `db/migrations/0002_sessions.sql` | DDL |

Barrels opcionales (`index.ts`) solo si apply los necesita para imports limpios — no obligatorios en design.

---

## Contratos / interfaces

### Interfaz que Catálogo importa (P2)

Catálogo **no** pide `src/dal/`. Sus `features/*/data.ts` importan el pool de Acceso; el selector de precio (`unit-price-args.ts`) y las Actions admin leen el rol. Acceso **no** escribe queries de catálogo.

```ts
// src/lib/db/pool.ts — server-only
getPool(): Pool   // un solo Pool en la app; DATABASE_URL rol app

// src/lib/session/get-session.ts — server-only
getSession(): Promise<SessionDTO | null>

type SessionRole = 'customer' | 'reseller' | 'admin';
type SessionDTO = {
  userId: string; // uuid — Catálogo lo usa en audit_log.actor_user_id
  role: SessionRole;
};
// Guest = null. Nunca { role: 'guest' }. Prohibido degradar admin en el DTO.
```

```ts
// Should — src/lib/db/with-transaction.ts
withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T>
// Si no se entrega: A1–A4 abren BEGIN con un client de getPool(). Nunca un segundo Pool.
```

### Mapeo rol → Catálogo (Acceso **no** calcula `reseller_pct`)

El selector de Catálogo aplica esto **encima** del retorno de `getSession()`. Contract test Acceso afirma el shape; **no** el número de `unit_price`.

| `getSession()` | Tienda (L1–L5 `reseller_pct`) | Admin Action (A1–A4) |
|---|---|---|
| `null` (invitado / fail-closed) | `0` | `UNAUTHENTICATED` |
| `{ role: 'customer' }` | `0` | `FORBIDDEN` |
| `{ role: 'reseller' }` | `store_settings.reseller_discount_pct` | `FORBIDDEN` |
| `{ role: 'admin' }` | Catálogo trata como customer/guest → `0` (DTO **sigue** `'admin'`) | `role === 'admin'` → pasa |

Fail-closed de Acceso (→ `null`, Catálogo los ve invitado):

- `status <> 'active'` (`suspended`)
- `deleted_at IS NOT NULL`
- reseller que viola semántica `ck_reseller_*` (`authorized_by`/`at` NULL)
- sesión revoked / expired absoluta / idle

**`email_verified_at` no entra** en el fail-closed ni bloquea login (verify = deuda).

IP para `audit_log`: sale del **request** de la Action de Catálogo, **no** del `SessionDTO`.

Admin permanece `'admin'` intacto en el DTO. Catálogo decide display de precio en tienda; Acceso no degrada admin.

### Token helper (S3)

```ts
generateOpaqueToken(): { plaintext: string; hash: Buffer }  // 256 bits CSPRNG
hashOpaqueToken(plaintext: string): Buffer                  // SHA-256 → 32 bytes
verifyOpaqueToken(plaintext: string, storedHash: Buffer): boolean
  // length mismatch → false sin timingSafeEqual parcial
  // equal length → crypto.timingSafeEqual
```

Mismo módulo para `sessions.token_hash` y futuros `orders`/`conversations.access_token_hash`.

### Clock inyectable (segundo eje tiempo)

```ts
type Clock = { now(): Date };
const systemClock: Clock;
```

`getSession`, throttle `last_seen_at`, rate-limit y TTLs reciben `Clock` en tests.

### Login input (Zod) → use-case

```ts
// login-schema.ts — server-only
LoginBodySchema: { email: string (email), password: string (min length ≥ 1; max razonable p.ej. 256) }

type LoginInput = { email: string; password: string; ip?: string; existingToken?: string | null };
type LoginResult =
  | { ok: true; data: { session: SessionDTO; setCookie: { name: string; value: string; ...flags } } }
  | { ok: false; error: { code; correlationId; fields? } };
```

**Frontera hasta Action/RH:** Acceso implementa `login(input)` tipado. **No** cablea `actions.ts` ni `route.ts` en este ciclo. Quien cablee después: parsea con el mismo Zod → llama `login` → setea cookie / mapea error.

### Password port (gated)

```ts
verifyPassword(plain: string, passwordHash: string): Promise<boolean>
hashPassword(plain: string): Promise<string>  // solo si hace falta seed/tests; registro = Won't
```

Implementación real: `@node-rs/argon2` tras OK DEV. Hasta entonces: módulo con API fija; apply **no mergea** verify de prod sin lib (spec AC-S5.4).

---

## Límite de transacción (Unit of Work)

| Operación | Límite TX | Qué incluye |
|---|---|---|
| **Login + rotación** | **UNA TX** | (1) si `existingToken` → hash → `UPDATE sessions SET revoked_at = now() WHERE token_hash = $h AND revoked_at IS NULL`; (2) `INSERT` sesión nueva; (3) `UPDATE users SET last_login_at = now() WHERE id = $u`. Cookie **fuera** de TX (después de commit). |
| **revokeSession** | 1 statement | `UPDATE … SET revoked_at` por `token_hash` o `id` |
| **revokeAllSessions** | 1 statement | `UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`. **Este ciclo** entrega y testea la función; **no** hay endpoint de cambio de password. Toda mutación **futura** de password **debe** llamarla (invariante documentada). |
| **touchLastSeen** | 1 statement | `UPDATE … SET last_seen_at` con predicado throttle |
| **getSession** | lectura | SELECT JOIN; touch en **UPDATE separado** post-read (fallo touch ≠ invalidar sesión) |
| **Purga** | función SQL | App llama `SELECT purge_expired_sessions()`; no `DELETE` directo |
| **withTransaction** (Should) | 1 TX | Wrapper fino: `BEGIN` → `fn(client)` → `COMMIT`/`ROLLBACK` sobre un client de `getPool()` |

### Recovery rotación (AC-S4.14) — invariante elegido

**Orden:** commit BD **antes** de set-cookie.

1. Si falla TX → no cookie nueva; token viejo sigue válido (si no se revocó) → usuario reintenta login.  
2. Si TX OK y set-cookie falla → sesión nueva existe en BD pero browser no tiene cookie → usuario parece deslogueado; token viejo **ya revoked** → **no** hay ventana con dos tokens válidos. Re-login.  
3. Prohibido: set-cookie del nuevo token **antes** de revocar el viejo en BD.

Concurrencia: `token_hash UNIQUE` + revoke-all atómico; N login paralelos → N filas o unique conflict manejado; estado final: a lo sumo las no-revoked coherentes; nunca plaintext en BD.

---

## DDL exacto — `db/migrations/0002_sessions.sql`

Evidencia FK: ✅ `users(id)` existe — `schema.sql` / `0001` L76+.  
✅ `uuidv7()` — PG 18 (notes.md).  
✅ App sin `DELETE` en historial — notes allowlist; `sessions` **no** entra en allowlist DELETE.

```sql
-- migrate:up

BEGIN;

CREATE TABLE sessions (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id       uuid NOT NULL REFERENCES users(id),
  token_hash    bytea NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz
);

CREATE UNIQUE INDEX uq_sessions_token_hash ON sessions (token_hash);
CREATE INDEX ix_sessions_user_active ON sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX ix_sessions_expires_at ON sessions (expires_at);

-- Purga: solo filas expired o revoked con antigüedad > 30d (respecto de expires_at / revoked_at).
-- SECURITY DEFINER: el rol app NO tiene DELETE sobre sessions.
CREATE OR REPLACE FUNCTION purge_expired_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM sessions
  WHERE (
      (revoked_at IS NOT NULL AND revoked_at < now() - interval '30 days')
      OR (expires_at < now() - interval '30 days')
    );
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION purge_expired_sessions() FROM PUBLIC;

-- Grants a roles app (idempotente si el rol no existe en playnex_test: usar DO blocks).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE sessions TO playnex_app_prod;
    REVOKE DELETE, TRUNCATE ON TABLE sessions FROM playnex_app_prod;
    GRANT EXECUTE ON FUNCTION purge_expired_sessions() TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE sessions TO playnex_app_qa;
    REVOKE DELETE, TRUNCATE ON TABLE sessions FROM playnex_app_qa;
    GRANT EXECUTE ON FUNCTION purge_expired_sessions() TO playnex_app_qa;
  END IF;
  -- playnex_test es dueño en harness; no requiere grants especiales.
END $$;

COMMIT;

-- migrate:down

BEGIN;

DROP FUNCTION IF EXISTS purge_expired_sessions();
DROP TABLE IF EXISTS sessions;

COMMIT;
```

**NO** editar `.cursor/skills/database/schema/schema.sql` en este ciclo. Dump canónico regenerado = chore fuera (deuda explícita).

TTLs (app, no columnas extra):

| Constante | Valor |
|---|---|
| Absoluta | `expires_at = created_at + 30 days` (no se estira) |
| Inactividad | válida si `now - last_seen_at ≤ 7 days` |
| Throttle touch | actualizar `last_seen_at` solo si `now - last_seen_at ≥ 5 minutes` |

---

## `getSession` — flujo

```
cookie `playnex_session` ausente/vacía
  → null (guest)

plaintext = cookie value
hash = hashOpaqueToken(plaintext)
SELECT s.id, s.expires_at, s.last_seen_at, s.revoked_at,
       u.id AS user_id, u.role, u.status, u.deleted_at,
       u.reseller_authorized_by, u.reseller_authorized_at
  FROM sessions s
  JOIN users u ON u.id = s.user_id
 WHERE s.token_hash = $hash
 LIMIT 1

fila ausente                                    → null
revoked_at IS NOT NULL                          → null
expires_at <= now()                             → null   (absoluta)
now() - last_seen_at > 7d                       → null   (inactividad)
u.deleted_at IS NOT NULL                         → null
u.status <> 'active' (suspended)                → null
u.role = 'reseller' AND viola ck semántica
  (authorized_by/at NULL — fail-closed app)    → null
u.role NOT IN (customer|reseller|admin)         → null
-- email_verified_at: NO se chequea (verify = deuda)

OK → SessionDTO { userId: u.id, role: u.role }
     + fire-and-forget / await separado:
       touchLastSeen(sessionId) si throttle 5min
```

- Relee `role`/`status`/`deleted_at` **cada** invocación (sin cache de rol).
- Fail-closed → **`null`**, no DTO a medias. Callers que exijan auth mapean `null` → `UNAUTHENTICATED`.
- Admin: `role === 'admin'` se devuelve **tal cual**.
- Login **no** exige `email_verified_at`.

---

## Cookie

| Campo | Valor |
|---|---|
| Nombre | `playnex_session` |
| Valor | plaintext opaco (base64url o hex del buffer 32 bytes) — **nunca** el hash |
| `httpOnly` | `true` |
| `secure` | `true` (prod/QA); en test local documentar override solo en harness |
| `sameSite` | `lax` |
| `path` | `/` |
| `maxAge` / `expires` | alineado a TTL absoluta restante (o 30d desde creación) |

**Rotación en login:** revoca sesión de **esa** cookie (`existingToken`) dentro de la TX; otras sesiones del user **permanecen**. Setea cookie nueva post-commit.

CSRF: SameSite=Lax + Server Actions Origin check del framework. Route Handlers mutadores con cookie = Could futuro (spec). No token CSRF extra en Must.

---

## Argon2id — propuesta `@node-rs/argon2`

**Fuente leída en esta fase:** [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) (WebFetch 2026-12-02).

Resumen OWASP: preferir **Argon2id**. Mínimos equivalentes listados; recomendación destacada en intro: **19 MiB, t=2, p=1**.

**Params propuestos para PlayNex (apply tras OK install):**

| Parámetro | Valor | Nota OWASP |
|---|---|---|
| Variant | Argon2id | Obligatorio |
| memory (`m`) | **19456** KiB (**19 MiB**) | Config mínima citada: m=19456, t=2, p=1 |
| iterations (`t`) | **2** | |
| parallelism (`p`) | **1** | |
| Salt | lo gestiona la lib | No reinventar |

Alternativas OWASP de igual defensa (tradeoff CPU/RAM): m=47104/t=1/p=1, m=12288/t=3/p=1, etc. PlayNex fija **19 MiB / t=2 / p=1** salvo benchmark en host que demuestre necesidad de otra fila equivalente.

- **Install:** gated OK DEV (no en esta fase).  
- PHC string en `users.password_hash` (formato que emita `@node-rs/argon2`).  
- Nunca loguear password ni hash.

---

## Zod (login)

- Dep: `zod@4.6.7` **ya** en `dependencies` — no agregar Zod.
- Esquema **solo** en `src/lib/auth/login-schema.ts` con `import 'server-only'`.
- Campos: `email` (trim + email), `password` (string no vacío, max length).
- Validación falla → Action shape `fields` / HTTP 422 con `errors[]` **cuando** exista transporte; use-case recibe ya parseado o retorna code de validación sin filtrar existencia de cuenta.
- Frontera: hasta exista Action/RH, tests importan el schema + `login()` directo (constitución: invocar sin UI).

---

## Rate limit (S6)

### API

```ts
type RateLimitKey = string;
type RateLimitResult =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSec: number };

function checkRateLimit(opts: {
  key: RateLimitKey;
  limit: number;
  windowMs: number;
  clock?: Clock;
}): RateLimitResult;

function resetRateLimit(key: RateLimitKey): void; // tests
```

### Keys login

| Señal | Key |
|---|---|
| IP | `login:ip:${ip}` |
| Cuenta | `login:account:${normalizedEmail}` |

Ambas deben pasar; si **cualquiera** excede → `RATE_LIMITED`. **Nunca** lockout solo por email como único vector (constitución situacional).

### Premisa

- Backend: **Map in-memory** en proceso Node.
- **1 réplica** Dokploy. Multi-réplica = deuda explícita (Redis u otro store).
- Umbrales exactos (p.ej. 10 / 15 min IP; 5 / 15 min account): apply puede ajustar con OK DEV; design fija **doble señal** + `Retry-After`.

HTTP: status **429** + header `Retry-After: <seconds>`. Action: mismo `code: 'RATE_LIMITED'`.

---

## Error contract (S2)

### Codes → status

| `code` | HTTP | Uso |
|---|---|---|
| `UNAUTHENTICATED` | **401** | Sin sesión / sesión null cuando se exige auth |
| `FORBIDDEN` | **403** | Sesión OK, rol insuficiente (Catálogo A*) |
| `RATE_LIMITED` | **429** | Rate limit; + `Retry-After` |
| `INVALID_CREDENTIALS` | **401** | Login: email inexistente **o** password mala — **mismo** code (anti-enum) |

### Helpers

- `toProblemResponse(error, { instance? })` → `Response` con `Content-Type: application/problem+json`, body RFC 9457 (`type` puede ser `about:blank` hasta docs), `code`, `correlationId`, `title`/`detail` **sin** internals.
- `toActionError(error)` → `{ ok: false, error: { code, correlationId, fields? } }`.
- `newCorrelationId()` — uuid/ulid.

Contract test: un artefacto TypeScript/Zod del shape Problem + Action; provider y consumer de test importan el **mismo** módulo.

### Logging seguridad (siempre)

Login fallido (`INVALID_CREDENTIALS`), rate-limit, authz denegada: log con `correlationId`, IP, userId si existe — **sin** password. Dónde: llamadas desde `login` / callers authz; `onRequestError` no reemplaza eventos de seguridad.

---

## Flujo feliz + errores de negocio

### Login (S5)

```
parse Zod → rate-limit IP+account
  → select user by email (activo, deleted_at null)
  → verifyPassword
  → TX rotación + createSession + last_login_at
  → setCookie payload
  → { ok: true, data: { session, setCookie } }
```

| Condición | `code` |
|---|---|
| Rate limit | `RATE_LIMITED` |
| Email desconocido | `INVALID_CREDENTIALS` |
| Password incorrecta | `INVALID_CREDENTIALS` |
| User suspended / soft-deleted | `INVALID_CREDENTIALS` (uniforme; no filtrar) |
| Éxito | — |

### Callers que exigen sesión

| Condición | `code` |
|---|---|
| `getSession() === null` | `UNAUTHENTICATED` |
| Rol ≠ requerido (p.ej. no admin) | `FORBIDDEN` |

---

## Pool (S1) — valores

API canónica: **`getPool(): Pool`** exportada desde `src/lib/db/pool.ts` (`import 'server-only'`). Un solo pool. Catálogo importa este símbolo; Acceso no crea `src/dal/`.

| Parámetro | Valor |
|---|---|
| Env | `DATABASE_URL` (rol **app** del entorno; no migrator; no `playnex_test` en runtime app) |
| Dep `pg` | Hoy en `devDependencies` (`^8.23.1`). **Mover** a `dependencies` = tarea **1a**, gated preflight **P6** (OK DEV aparte). No duplicar. `server-only` = paquete nuevo en deps del pool (tarea distinta). |
| `max` | **5** |
| `connectionTimeoutMillis` | **5000** |
| `idleTimeoutMillis` | **30000** |
| Statement / query | `statement_timeout` vía options o `SET` al conectar — **no** ilimitado (p.ej. **15s**) |
| Ausencia env | error tipado con `code` (p.ej. `CONFIG_MISSING`) fail-closed |
| Guards test | reutilizar espíritu harness: rechazar DSN cuyo db name no sea de test cuando `NODE_ENV=test` / flag harness; runtime app nunca apunta a QA como target de tests |
| `withTransaction` | **Should** — ver contratos arriba |

---

## Testing design

### Sin `playnex_test` (siempre verdes locales)

| Módulo | Tests |
|---|---|
| `opaque-token` | gen 256 bits; hash estable; length mismatch reject; timing-safe path |
| `errors/*` | contract Problem + Action; codes; sin internals en detail |
| `memory-rate-limit` | bajo/sobre umbral; Retry-After; clock freeze |
| `dsn-guards` / pool config | env ausente; timeouts configurados; max≤5 |
| `login-schema` | Zod ok/fail |
| `login` (unit) | mock repo + stub password; anti-enum; rate-limit |
| Paridad shape SessionDTO + `getPool` export | contract test: shape `{ userId, role }` / `null`; mapeo documentado (null/customer/admin-tienda → pct0 semántica; reseller; admin intacto); símbolo `getPool` importable (mock OK sin BD) |

### Con `0001` (gated OPS/túnel)

- Pool connect + `SELECT 1`.

### Con `0001`+`0002` (gated)

- `getSession` join / suspended / deleted / reseller inválido / expiry / idle / throttle.
- Rotación, revoke-all, unique `token_hash`, concurrencia N.
- Grants: app sin `DELETE` en `sessions`; `purge_expired_sessions()` ejecutable.
- Apply/rollback `0002`.

Skip documentado si sin túnel ≠ opt-out de unit nivel 3.

### Mutation (Stryker) — módulos a mutar

Si Stryker no está: verify ofrece setup una vez (Vitest/node runner según stack real del repo; hoy smokes `*.mjs` — apply elige runner al configurar).

| `mutate` | Por qué |
|---|---|
| `src/lib/session/get-session.ts` | resolución de **rol** / fail-closed |
| `src/lib/session/revoke-session.ts` + `revoke-all-sessions.ts` | **revocación** |
| `src/lib/tokens/opaque-token.ts` | **verificación** token |

Excluir: schemas Zod, types, migrations SQL, cookie wrapper fino.

---

## Desbloqueo Catálogo

> P2 de Catálogo es **atómico** (pool + sesión en `main`). “Parcial” = orden de valor.

| Entrega Acceso | Desbloquea | Abre |
|---|---|---|
| **S1** `getPool` | **Parcial (valor)** | Guest **L1–L5** (`getSession` null → `reseller_pct = 0`) |
| **S4** `getSession` + rol | **Sí (resto)** | Reseller **L1–L5** + admin **A1–A4**; con S1 → P2 verde |
| S2 codes + S6 rate limit | **No** (P2) | Consumidos por A1–A4 (401/403/429) |
| S3 / S5 / `0002` / Argon2 solos | **No** | Sesión durable; tests pueden insertar sesiones |
| Tarea 1a (`pg` → deps) | **No** (slice) | Prerrequisito runtime de S1 |
| `withTransaction` (Should) | **No** (P2) | Solo A1–A4 |

Orden de valor P2: **S1 → S4 → resto**.

---

## UI — no aplica (Won't Acceso)

Modo: **N/A**. Este ciclo **no** toca pantallas ni componentes visuales (Won't login/register UI; no eleva AdminGuard). Gate de lenguaje visual de verify **no** se dispara por Acceso core. Si un apply futuro cablea Action sobre forms existentes → conformidad con UI auth-pages existente (fuera de este design).

---

## Qué NO harás

- Escribir fuera de `specs/acceso/` en esta alineación; crear `decisions/0002-*.md` fuera de `specs/acceso/`.
- Editar `schema.sql` baseline / regenerar dump canónico.
- Instalar `@node-rs/argon2` **sin** OK P2; **mover `pg`** **sin** OK P6; agregar `server-only` sin apply autorizado.
- Cablear pantallas, Auth.js, email verify, recovery, endpoint cambio de password, checkout, pagos, Dokploy PG.
- Enmendar `specs/catalogo/*` ni implementar L1–A4.
- Crear `src/dal/` o queries de catálogo en Acceso.
- Arrancar `sdd-apply` o `sdd-gate approve` desde esta fase / hasta OK DEV.
- Promover `canAccessAdmin` / `AdminSessionProvider` a frontera.
- Rate-limit multi-réplica / Redis en este ciclo.

---

## Deudas explícitas (heredadas de spec)

Email verify / recovery / endpoint cambio de password (sí: `revokeAllSessions` testeada) · dump `schema.sql` · OPS PG/túnel · install Argon2 (P2) · mover `pg` (P6) · pantallas · rate-limit multi-réplica · `withTransaction` si se omite (Should) · tests precio/BFLA en Catálogo.

`specs/catalogo/` y `explore.md` **están en disco** — no hay deuda de restauración.

---

## Checkpoint

**Aprobado por DEV: SÍ — 2026-12-02** (docs). Gate formal: **sellado** 2026-12-02. Apply: **autorizado** (“segui ok”; P2 Argon2 + P6 `pg` OK).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/constitution-fases.mdc e3160314

---

📚 Referencias cargadas: `constitution-codigo.mdc` · `constitution-fases.mdc` · `specs/acceso/spec.md` · `specs/acceso/explore.md` (en disco) · `specs/catalogo/{design,spec,tasks}.md` (en disco; no enmendar) · `nextjs-reference` (`auth.md`, `rol-por-archivo.md`, `estructura.md`, `deploy-runtime.md`, `actions-routes-errores.md`) · `database/SKILL.md` + `schema/notes.md` + `schema.sql` (users) · `error-contract/SKILL.md` · `backend-reference/references/security.md` · `mutation-testing/SKILL.md` · `frontend-reference/references/design-language.md` (N/A UI) · OWASP Password Storage Cheat Sheet (WebFetch) · `db/migrations/0001_baseline.sql` (estilo migrate) · `.cursor/templates/adr.md`
