# Design — Cuenta del cliente + verificación de correo + recuperación

> Feature: `cuenta` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03
> Fuente: `specs/cuenta/spec.md` (aprobación DEV **APROBADA 2026-12-08**) + código real (`src/lib/**`, `db/migrations/**`).
> **Gate sellado.** Fase de apply en `playnex-cuenta` (`feat/cuenta-app`).
> Principio: **reusar** primitivas de Acceso, Checkout, Pagos y Entrega. Esta fase **no** las reescribe.
>
> **Enmienda 2:** WhatsApp no es canal de soporte (§10.6); `WalletDTO` con `balance` string + `ledger[]` (§10.5); sin `/chat/[id]` ni “crear ticket”; recarga/2FA/avatar se retiran de la UI.

---

## 1. Principios de diseño

1. **Server-first**: lectura en Server Components; mutación en Route Handlers / Server Actions con error-contract RFC 9457. Nada de datos de cuenta en el cliente antes de renderizar.
2. **Un solo camino de sesión**: `getSession()` de Acceso; **un solo camino de login/logout** (`V-auth`, Server Actions). Ninguna query de cuenta confía en `userId` del cliente.
3. **Una sola fuente de token**: `generateOpaqueToken` / `hashOpaqueToken` de Acceso. SHA-256 de 32 bytes aleatorios ⇒ búsqueda por índice único, sin comparación secreta.
3b. **Una sola fuente de IP**: `resolveClientIp` de `src/lib/net/client-ip.ts` para todo lo que `V-auth` audita o limita. Sin parsers ad-hoc.
4. **Un solo puerto de correo**: el `TransactionalEmail` de Checkout. Esta fase no define otro.
5. **TX corta**: toda llamada externa (proveedor de correo, Turnstile) **fuera** de la TX de BD.
6. **DTO allowlist**: se mapea a mano; nunca `SELECT *` hacia la respuesta.
7. **Sin caché compartida**: `no-store` + render dinámico; cero `'use cache'` en `/cuenta/*`.

---

## 2. Arquitectura por capas y paths

```
src/lib/account/                     ← dominio + casos de uso (server-only)
  tokens/
    user-token-policy.ts             TTLs, propósitos, errores tipados
    issue-user-token.ts              invalida previo + inserta (TX del caller)
    consume-user-token.ts            UPDATE ... RETURNING (TX del caller)
  register-user.ts                   UC registro (Turnstile → hash → INSERT → token → correo post-commit)
  email-verification.ts              UC emitir/reenviar/confirmar
  password-reset.ts                  UC solicitar/completar
  change-password.ts                 UC cambiar contraseña (revoca otras)
  links.ts                           URLs absolutas (verify/reset) — sin WhatsApp
  rate-limit-keys.ts                 keys + límites (Map existente)
  security-log.ts                    log de seguridad sin secretos
  queries/                           lecturas por usuario (server-only)
    account-summary.ts
    account-orders.ts
    account-giftcards.ts
    account-delivery-content.ts
    account-wallet.ts
    account-conversations.ts
  dto/
    mappers.ts                       row → DTO allowlist (puro, testeable)
    types.ts                         DTOs públicos

src/lib/session/revoke-all-sessions.ts   ← SE EXTIENDE: revokeAllSessionsExcept()
src/lib/auth/actions/                    ← NUEVO (V-auth, enmienda 4: transporte de auth)
  login.ts                               loginAction (server action)
  logout.ts                              logoutAction (server action)
  register.ts                            registerAction (server action)
src/lib/net/client-ip.ts                 ← CONSUMIDO (fuente única de IP; commiteado en `102aae5`)
src/app/(cuenta)/cuenta/**               ← páginas reales (Server Components) + actions
src/app/(auth)/verificar-correo/page.tsx
src/app/(auth)/recuperar-contrasena/page.tsx
src/app/api/auth/password-reset/** 
src/app/api/account/**                    ← resend/confirm/password/profile/deliveries
src/features/cuenta/**                    ← UI (client components) sobre los componentes de `features/account`
src/features/auth-pages/**                ← cableado de login-form / register-form (V-auth)
emails/cuenta/*.tsx                       ← plantillas React Email
tests/cuenta/*.test.ts                    ← nivel 3 (node --test + strip-types)
scripts/run-cuenta-tests.mjs              ← runner (patrón `run-acceso-tests.mjs`)
```

> **Sin Route Handler de login/registro:** `src/app/api/auth/` sigue sin existir para login/registro; el transporte es `V-auth` (Server Actions). `src/app/api/auth/password-reset/**` (V5) es la única superficie `/api/auth/*` y no cambia.

**Qué NO se mueve:** `src/features/account/**` y `data/account.ts` se **reutilizan como base visual**. Se les quita el uso de mocks y los campos retirados; los componentes que quedan mock (p. ej. `subscription-renewal-bar`, `create-ticket-modal`) se dejan de importar en `/cuenta/*` y se marcan para limpieza en su fase dueña (no se borran archivos de otra feature sin OK).

**Tipo `Clock`:** se reusa `src/lib/session/types.ts` (`{ now(): Date }`). No se unifican declaraciones duplicadas (refactor ajeno).

---

## 2bis. Transporte de auth — `V-auth` (PRIMERA unidad de apply, enmienda 4)

**Por qué acá:** Acceso dejó `login()` como caso de uso **sin transporte** (deuda declarada en `specs/acceso/archive.md`). El DEV asigna el transporte a Cuenta y **cierra Acceso**: `login()`, `revoke-session`, `cookie`, `cookie-options` y `create-session` se **consumen sin editar**.

### 2bis.1 Contrato

Se reusa el contrato de acción **existente** (`src/lib/errors/action-error.ts` + `ActionErrorSchema` en `src/lib/errors/shapes.ts`):

```ts
{ ok: true }                                   // éxito (sin datos: la UI navega)
{ ok: false; error: { code: string; correlationId: string; fields?: Record<string, string[]> } }
```

`code` = el mismo del mapeo HTTP (`ERROR_HTTP_STATUS`); `detail`/`title` sin internals (AC-S7 de Acceso).

### 2bis.2 Archivos

| Archivo | Responsabilidad |
|---|---|
| `src/lib/auth/actions/login.ts` | `loginAction`: IP → pre-chequeo de borde → `login()` → chequeo por usuario → cookie |
| `src/lib/auth/actions/logout.ts` | `logoutAction`: `readSessionCookie` → `revokeSession` → `clearSessionCookie` |
| `src/lib/auth/actions/register.ts` | `registerAction`: transporte del UC de registro (§6), sin lógica propia |
| `src/features/auth-pages/components/login-form.tsx` | cableado a `loginAction` (pending, `fields` inline, error genérico) |
| `src/features/auth-pages/components/register-form.tsx` | cableado a `registerAction` (idem) |

No se crea `src/app/api/auth/login` ni `/api/auth/register`: **un camino por operación**.

### 2bis.3 `loginAction`

```
1. headers = await headers();  ip = resolveClientIp({ headers })        // null si TRUST_PROXY_HOPS falta/no es válido
2. assertLoginAllowed(db, { userId: null, ip, fingerprintHeader })     // ANTES de credenciales (IP + fingerprint requerido)
     deny → toActionError(ACCESS_NOT_ALLOWED) — no se toca la credencial
3. result = login({ email, password, ip, existingToken: await readSessionCookie() })
4. !result.ok → toActionError(result.error)                            // INVALID_CREDENTIALS / RATE_LIMITED / VALIDATION_FAILED
5. assertLoginAllowed(db, { userId: result.data.session.userId, ip, fingerprintHeader })
     deny → revokeSession({ plaintext: result.data.setCookie.value }) + clearSessionCookie() + ACCESS_NOT_ALLOWED
6. setSessionCookie(result.data.setCookie.value)                       // post-commit
7. return { ok: true }
```

Notas de diseño (no supuestos):

- `login()` ya aplica rate limit de Acceso y rota la sesión existente dentro de una TX; la Action **no** reimplementa nada de eso.
- `assertLoginAllowed` con `userId: null` es el caso documentado del puerto (“chequeo previo al lookup”, `assert-login-allowed.ts:28`): cubre IP en lista y exigencia de fingerprint **antes** de verificar credenciales (AC-A4).
- El chequeo por usuario (tope de multi-cuenta por fingerprint) **necesita `userId`**, que sólo se conoce después de `login()`. Por eso corre **antes de escribir la cookie**: si deniega, se revoca la sesión recién creada y **la cookie nunca sale del servidor**. Es la única forma sin editar `login()` (Acceso cerrado) — **aceptado por el DEV como `Q-ACCESO-LOGIN-HOOK` (2026-12-08)**.
- Un deny **nunca** se mapea a `INVALID_CREDENTIALS` (no disfraza el bloqueo de credencial inválida).

### 2bis.4 `logoutAction`

```
1. plaintext = await readSessionCookie()
2. si plaintext ≠ null → revokeSession({ plaintext })
3. clearSessionCookie()
4. return { ok: true }
```

Idempotente: sin cookie responde `{ ok: true }` sin escribir nada. No redirige dentro de la Action (la navegación la hace el cliente). Después del logout, `getSession()` con esa cookie devuelve `null`.

### 2bis.5 `registerAction`

Transporte fino sobre el UC de §6: Zod, rate limit, Turnstile, **`assertRegistrationAllowed` antes de Argon2/INSERT**, INSERT o rama existente, token + correo post-commit, `recordRegistrationFacts` post-commit. Respuesta **idéntica** en ambas ramas: `{ ok: true }` sin cookie y sin `userId`. AC-G1…G8 se cumplen igual que con Route Handler; cambia sólo el transporte.

**Equivalencia observable del `202` — ACEPTADA por el DEV (2026-12-08).** Una Server Action **no emite status HTTP**: el `202` del contrato se preserva como **equivalente observable** (misma respuesta `{ ok: true }` en las dos ramas, sin cookie, sin filtrar existencia). No se exige `202` literal ni se abre un Route Handler paralelo: sería **dos** transportes para el registro (Action para el form + Route Handler para el status) o dejaría el form fuera de contrato. Decisión registrada y aprobada: se mantiene la Action y se da por cumplida la equivalencia observable.

### 2bis.6 IP — fuente única

`resolveClientIp({ headers })` de `src/lib/net/client-ip.ts` (**commiteado en esta rama** `feat/cuenta-app`, `102aae5`; U0.11 solo verifica que siga versionado). Prohibido leer `x-forwarded-for` en `src/lib/auth/actions/**` y en `src/features/auth-pages/**` (assert estático). `TRUST_PROXY_HOPS` ausente/inválido ⇒ `null` (fail-closed, el extremo izquierdo es spoofeable).

> Fuera de `V-auth` hay lecturas directas de `x-forwarded-for` (`src/features/entrega/actions/run-admin-action.ts:128`, `src/features/admin/data/admin-runtime.ts:13`, `src/app/api/webhooks/binance-pay/route.ts:12`). **No se tocan**: otra fase, otro riesgo aceptado. `V-auth` no hereda ese patrón.

### 2bis.7 Dependencia dura: Admin y toda la UI de sesión

`requireAdmin` (`src/features/admin/data/admin-mutation.ts:73`, `src/features/entrega/actions/run-admin-action.ts:75`) exige una sesión; `V-auth` es el **único** productor de sesión. Sin `V-auth` no entra nadie, **ni el admin** (AC-A9). Prohibido un bypass temporal (cookie/seed/rol fijo). Por eso es la primera unidad de apply.

### 2bis.8 Tests

`tests/cuenta/auth-actions.test.ts` (nivel 3, gated PG):

- login ok escribe cookie; error y deny **nunca** escriben cookie.
- deny pre-lookup ⇒ `ACCESS_NOT_ALLOWED` y **ninguna** fila de sesión nueva.
- deny por usuario ⇒ sesión revocada y sin cookie.
- logout idempotente; la cookie revocada no autentica en el siguiente request.
- registro: respuesta idéntica en ambas ramas, **sin cookie**.
- IP: `x-forwarded-for` con extremo izquierdo spoofeado se ignora; sin hops válidos ⇒ `null`; assert estático de que las actions no leen el header.
- contrato: provider y consumer importan el **mismo** `ActionErrorSchema` (no dos mocks).

---


## 3. Modelo de datos — `db/migrations/0010_cuenta.sql`

Aditiva. `0009` queda sin asignar (no se toca). Estilo calcado de `0002_sessions.sql`.

```sql
-- migrate:up

BEGIN;

CREATE TABLE user_tokens (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id        uuid NOT NULL REFERENCES users(id),
  purpose        text NOT NULL CHECK (purpose IN ('email_verify', 'password_reset')),
  token_hash     bytea NOT NULL,
  expires_at     timestamptz NOT NULL,
  consumed_at    timestamptz,
  invalidated_at timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_user_tokens_terminal_exclusive
    CHECK (consumed_at IS NULL OR invalidated_at IS NULL),
  CONSTRAINT ck_user_tokens_consumed_after_created
    CHECK (consumed_at IS NULL OR consumed_at >= created_at),
  CONSTRAINT ck_user_tokens_invalidated_after_created
    CHECK (invalidated_at IS NULL OR invalidated_at >= created_at)
);

CREATE UNIQUE INDEX uq_user_tokens_token_hash ON user_tokens (token_hash);
CREATE UNIQUE INDEX uq_user_tokens_one_pending
  ON user_tokens (user_id, purpose)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;
CREATE INDEX ix_user_tokens_user_purpose ON user_tokens (user_id, purpose, created_at DESC);
CREATE INDEX ix_user_tokens_expires_at ON user_tokens (expires_at) WHERE consumed_at IS NULL;

CREATE OR REPLACE FUNCTION purge_expired_user_tokens()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM user_tokens
  WHERE (consumed_at IS NOT NULL AND consumed_at < now() - interval '90 days')
     OR (invalidated_at IS NOT NULL AND invalidated_at < now() - interval '30 days')
     OR (consumed_at IS NULL AND invalidated_at IS NULL AND expires_at < now() - interval '30 days');
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION purge_expired_user_tokens() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE user_tokens TO playnex_app_prod;
    REVOKE DELETE, TRUNCATE ON TABLE user_tokens FROM playnex_app_prod;
    GRANT EXECUTE ON FUNCTION purge_expired_user_tokens() TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE user_tokens TO playnex_app_qa;
    REVOKE DELETE, TRUNCATE ON TABLE user_tokens FROM playnex_app_qa;
    GRANT EXECUTE ON FUNCTION purge_expired_user_tokens() TO playnex_app_qa;
  END IF;
END $$;

COMMIT;

-- migrate:down

BEGIN;

DROP FUNCTION IF EXISTS purge_expired_user_tokens();
DROP TABLE IF EXISTS user_tokens;

COMMIT;
```

Notas de diseño:

- **`consumed_at` vs `invalidated_at`**: `consumed_at` = usado con éxito; `invalidated_at` = superado por un token más nuevo. Separarlos permite auditar “reenvié 3 veces” sin confundirlo con “se usó”.
- **Sin `ON DELETE CASCADE`**: `user_id REFERENCES users(id)` sin cascade (política del baseline; borrar usuario no es una operación de la app). Si el usuario se anonimiza, los tokens se purgan por tiempo.
- **`purge_expired_user_tokens`** es la única vía de `DELETE` para el rol app (mismo patrón que `0002`). No se exponen endpoints de purga; la invoca el cron/ops.
- **Sin `schema.sql`**: el dump canónico se regenera en un chore aparte. `verify-migrations` valida archivo + apply/rollback gated.
- Verificar en apply si el harness necesita grants explícitos a `playnex_test`; si sí, se agrega al mismo bloque `DO $$` (no se asume).

---

## 4. Dominio de tokens

### 4.1 Política (`user-token-policy.ts`)

```ts
export type UserTokenPurpose = "email_verify" | "password_reset";
export const USER_TOKEN_TTL_MS: Record<UserTokenPurpose, number> = {
  email_verify: 24 * 60 * 60 * 1000,   // 24 h
  password_reset: 30 * 60 * 1000,      // 30 min
};
```

### 4.2 Emisión (`issue-user-token.ts`)

Contrato:

```ts
type IssueUserTokenInput = {
  userId: string;
  purpose: UserTokenPurpose;
  client: PoolClient;   // el caller abre la TX
  clock?: Clock;
};
type IssueUserTokenResult =
  | { ok: true; tokenId: string; plaintext: string; expiresAt: Date }
  | { ok: false; code: "ACCOUNT_NOT_ELIGIBLE" };
```

Algoritmo (dentro de la TX del caller):

1. `SELECT status, deleted_at, anonymized_at FROM users WHERE id = $1 FOR UPDATE` ⇒ si no elegible (`status<>'active'`, `deleted_at`/`anonymized_at` no nulos) → `ACCOUNT_NOT_ELIGIBLE` (el caller responde genérico).
2. `UPDATE user_tokens SET invalidated_at = $now WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL AND invalidated_at IS NULL`.
3. `generateOpaqueToken()` → `{ plaintext, hash }`.
4. `INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at, created_at) VALUES (...) RETURNING id`.
5. Devolver `plaintext` **sólo** al caller para el envío post-commit. Nunca loguearlo.

`FOR UPDATE` sobre `users` serializa dos emisiones concurrentes del mismo usuario; el índice `uq_user_tokens_one_pending` es la red de seguridad (si igual colisiona, la TX falla y el caller reintenta una vez o devuelve genérico).

### 4.3 Consumo (`consume-user-token.ts`)

```ts
type ConsumeUserTokenInput = { plaintext: string; purpose: UserTokenPurpose; client: PoolClient; clock?: Clock };
type ConsumeUserTokenResult = { ok: true; userId: string; tokenId: string } | { ok: false; code: "TOKEN_INVALID" };
```

```sql
UPDATE user_tokens
   SET consumed_at = $now
 WHERE token_hash = $hash
   AND purpose = $purpose
   AND consumed_at IS NULL
   AND invalidated_at IS NULL
   AND expires_at > $now
RETURNING id, user_id;
```

- 0 filas ⇒ `TOKEN_INVALID` (mismo code para inexistente/vencido/usado/invalidado).
- El borrado de `plaintext`/`hash` es inmediato; no se cachea.
- Toda la operación ocurre en la TX del caso de uso (el caller). Si el caso de uso falla después, el `consumed_at` se revierte por rollback — **correcto**: el token no se quema por un error interno.

### 4.4 Invariantes

| Invariante | Cómo se garantiza |
|---|---|
| Un token vigente por (user, purpose) | Índice parcial `uq_user_tokens_one_pending` |
| Un solo uso | UPDATE condicionado a `consumed_at IS NULL` (atómico) |
| No reutilizar el anterior tras reenviar | `invalidated_at` en la emisión |
| `email_verified_at` monotónico | `WHERE email_verified_at IS NULL` en el UPDATE |
| Sin secretos en BD | solo `token_hash` (SHA-256) |

---

## 5. Puerto de correo — `TransactionalEmail` (consumido, no definido)

**NO VERIFICADO**: el puerto no existe en el repo. Forma esperada por esta fase (a **reconciliar** con `specs/checkout/design.md` cuando aterrice):

```ts
type TransactionalEmailMessage =
  | { template: "cuenta.email_verify"; to: string; variables: { fullName: string; verifyUrl: string; expiresInHours: number } }
  | { template: "cuenta.password_reset"; to: string; variables: { fullName: string; resetUrl: string; expiresInMinutes: number } }
  | { template: "cuenta.account_exists"; to: string; variables: { fullName: string; loginUrl: string; forgotUrl: string } };

type SendResult =
  | { ok: true; providerMessageId: string | null }
  | { ok: false; code: string; retryable: boolean };

interface TransactionalEmailPort {
  send(message: TransactionalEmailMessage & { correlationId: string; idempotencyKey: string }): Promise<SendResult>;
}
```

Reglas de integración:

1. **Un solo puerto**: se importa el tipo desde el módulo que Checkout publique. Si la firma real es distinta, se escribe un **mapper** en `src/lib/account/evidencia` y se marca `RECONCILIAR` (no se fork del puerto, no se define un segundo).
2. **Fuera de TX**: el caso de uso commitea el token y **después** llama `port.send(...)`. Si el envío falla, no se revierte el token (el usuario puede reenviar).
3. **Idempotency key**: `"<purpose>:<userId>:<tokenId>"` para que el proveedor deduplique reintentos.
4. **Sin token en logs/analytics**: el `verifyUrl`/`resetUrl` contiene el plaintext; se construye en memoria y se pasa al puerto. El adapter **no** debe loguear `variables`.
5. **Vendor**: **Gmail SMTP** (cerrado). El adaptador concreto implementa este puerto leyendo `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` (verificados en `.env.example`; comentario “Gmail app password”). From distinto de `SMTP_USER` = **NO VERIFICADO**. Envío post-commit. Riesgo aceptado (topes 500/2000 msgs/día, app password, entregabilidad); migrar a Postmark/Resend/SES = diferido #2.

Plantillas (`emails/cuenta/*.tsx`) reusan `emails/components/email-shell.tsx` y `emails/lib/email-brand.ts`. **No** reusan `getOrderSupportWhatsAppHref`.

```ts
// links.ts
const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "http://localhost:3000";
export const verifyEmailUrl = (t: string) => `${base}/verificar-correo?token=${encodeURIComponent(t)}`;
export const resetPasswordUrl = (t: string) => `${base}/recuperar-contrasena?token=${encodeURIComponent(t)}`;
```

---

## 6. Registro (`register-user.ts` + `registerAction`)

> **Transporte (enmienda 4):** el UC se expone por `registerAction` (Server Action, §2bis.5). **No** hay `POST /api/auth/register`. El contrato observable es `{ ok: true }` genérico en ambas ramas (equivalente funcional del `202`, sin cookie), no un status HTTP.

### 6.1 Contrato

| Campo | Regla |
|---|---|
`fullName` | trim, 2..120
`email` | Zod email, normalizado a lower/trim, ≤ 254
`phone` | opcional, trim, 6..20, allowlist de caracteres
`password` | 8..128 (D8)
`turnstileToken` | requerido, string no vacío

Respuesta **siempre** `{ ok: true }` (202-equivalente). Nunca 409 por email existente (D10/AC-G2).

### 6.2 Flujo

```
1. Zod (VALIDATION_FAILED)
2. rate limit register:ip + register:email (RATE_LIMITED)
3. Turnstile verify server-side via Checkout module → siteverify, fuera de TX (CAPTCHA_FAILED)
4. assertRegistrationAllowed(db, { email, ip, fingerprintHeader })   -- Antifraude, ANTES de hashear
     deny → ACCESS_NOT_ALLOWED (403); event interno en antifraud_events; sin usuario/token/correo
     ok   → { fingerprintHash }
5. hashPassword (Argon2id, fuera de TX; es CPU)
6. TX:
     INSERT INTO users (email, password_hash, full_name, phone, role, status)
       VALUES ($1,$2,$3,$4,'customer','active')
       ON CONFLICT (uq_users_email_active) DO NOTHING            -- o SELECT previo FOR UPDATE
       RETURNING id, email, full_name
     si INSERT devolvió fila  → issue-user-token(email_verify)
     si no (email existente)  → no token
   COMMIT
7. post-commit:
     recordRegistrationFacts(db, { userId, ip, fingerprintHash })   -- observación; su fallo se loguea y NO revierte
     nuevo      → port.send(cuenta.email_verify)
     existente  → port.send(cuenta.account_exists)
8. responder { ok: true }   -- 202-equivalente: idéntico en ambas ramas, sin cookie
```

**Orden del puerto (no negociable, AC-G7/G8):** `assertRegistrationAllowed` corre **antes** de Argon2 y del `INSERT` — un IP/dominio/fingerprint bloqueado no debe costar hashing ni crear fila. El deny es `BusinessError(ACCESS_NOT_ALLOWED)`: un único código 403 sin enumerar la regla (`src/features/antifraud/application/edge-deny.ts:25-46`), y el puerto es fail-closed ante error de IO (`failClosedEdge`, `:49-67`) — jamás convierte un fallo de lectura de listas en un alta. `recordRegistrationFacts` va **después** del commit (necesita `userId`), y su fallo no rompe la respuesta.

Detalles:

- **Anti-enumeración temporal/observable (AC-A11)**: ambas ramas ejecutan el **mismo trabajo** y en el mismo orden — Zod → rate limit → Turnstile → `assertRegistrationAllowed` → `hashPassword` (en la rama de correo existente se hashea un **hash señuelo** fijo para gastar el mismo CPU Argon2id) → TX con la misma forma → COMMIT → `recordRegistrationFacts` → envío de correo **post-commit** (verificación en alta nueva; aviso de cuenta existente en la rama existente). El test demuestra la misma **estructura de ejecución** (mismo orden y número de pasos observables) en ambas ramas, sin medir tiempos exactos.
- `ON CONFLICT` sobre índice parcial: PostgreSQL requiere el predicado del índice (`ON CONFLICT (email) WHERE deleted_at IS NULL DO NOTHING`) — verificar en apply. Alternativa robusta: `SELECT ... FOR UPDATE` por `lower(email)` + insert; si hay carrera, el segundo recibe `unique_violation` y se trata como “existente”. Se prefiere el `SELECT` explícito para poder distinguir sin excepción.
- **No** se crea sesión (D10).
- Nunca se acepta `role` del body (allowlist).

---

## 7. Verificación de correo

### 7.1 Endpoints

| Método | Path | Auth | Body | Éxito | Errores |
|---|---|---|---|---|---|
| POST | `/api/account/email-verification/resend` | sesión | `{}` | `202 { ok: true }` | `UNAUTHENTICATED`, `RATE_LIMITED`, `TOKEN_INVALID`? no |
| POST | `/api/account/email-verification/confirm` | pública | `{ token }` | `200 { ok: true, emailVerifiedAt }` | `TOKEN_INVALID`, `RATE_LIMITED`, `VALIDATION_FAILED` |

`resend` usa el email del usuario de la sesión (no del body) ⇒ no hay enumeración posible. Si ya está verificado ⇒ `200 { ok: true, alreadyVerified: true }` sin emitir token.

### 7.2 Confirmación (TX)

```
1. rate limit verify:confirm:ip
2. Zod token (base64url, 32..512)
3. TX:
     consume-user-token(email_verify)           -- 0 filas → TOKEN_INVALID
     UPDATE users SET email_verified_at = now()
       WHERE id = $userId AND email_verified_at IS NULL
   COMMIT
4. log de seguridad (userId, tokenId, correlationId; sin token)
5. 200 { ok: true, emailVerifiedAt }
```

### 7.3 Página `/verificar-correo`

- Server Component público, `dynamic = "force-dynamic"`. Los headers `Cache-Control: no-store` + `Referrer-Policy: no-referrer` **no** se declaran acá (no existe segment config `headers`): los emite el `src/proxy.ts` de **Storefront** (matcher `/verificar-correo/:path*`, AC-S6/enmienda 3).
- Lee `token` de `searchParams`; **no** consume en el render (escáner de correo / prefetch). Renderiza un botón “Confirmar mi correo” que hace `POST` al endpoint.
- Si no hay token ⇒ estado “link incompleto”, sin llamar al backend.
- Tras éxito: CTA a `/login` (o `/cuenta` si ya hay sesión).
- El token no se guarda en `localStorage` ni en analytics.

---

## 8. Recuperación y cambio de contraseña

### 8.1 Solicitud (`POST /api/auth/password-reset/request`)

```
1. Zod { email, turnstileToken }
2. rate limit reset:ip + reset:account   (RATE_LIMITED → 429 con Retry-After)
3. Turnstile verify via Checkout siteverify (fuera de TX) (CAPTCHA_FAILED)
4. TX:
     SELECT id, email, full_name FROM users
       WHERE lower(email::text)=lower($1) AND deleted_at IS NULL AND anonymized_at IS NULL AND status='active'
       FOR UPDATE
     si existe → issue-user-token(password_reset)
   COMMIT
5. post-commit (sólo si existe):
     port.send(cuenta.password_reset)
6. SIEMPRE 202 { ok: true }
```

Puntos finos:

- Query de cuenta **después** de Turnstile y rate limit (evita sondear con captcha barato).
- No se distingue “no existe”, “suspendida”, “anonimizada”, “borrada”.
- Fallo de envío ⇒ 202 igual; log de error sin PII.

### 8.2 Completar (`POST /api/auth/password-reset/complete`)

```
1. Zod { token, newPassword }              (PASSWORD_POLICY_VIOLATION)
2. rate limit reset:complete:ip
3. hashPassword(newPassword)               (fuera de TX; CPU)
4. TX (una sola):
     consume-user-token(password_reset)    -- 0 filas → TOKEN_INVALID
     UPDATE users SET password_hash=$1, updated_at=now() WHERE id=$userId
     revokeAllSessions(userId, { client, clock })
     assertLoginAllowed(db, { userId, ip, fingerprintHeader })   -- Antifraude, ANTES de crear la sesión
        deny → BusinessError(ACCESS_NOT_ALLOWED) 403; rollback de esta TX
     createSession({ userId, role, client, clock })   -- devuelve plaintext
   COMMIT
5. post-commit: setSessionCookie(plaintext)
6. log de seguridad (userId, outcome)
7. 200 { ok: true, session: { userId, role } }
```

- **Orden del puerto (AC-R7):** `assertLoginAllowed` va **después** de consumir el token y actualizar el hash, y **antes** de `createSession`. Motivo: quien completa el reset ya probó control del correo; el borde de login es el último control antes de entregar una sesión nueva (IP en lista corta `IP_BLOCKED`). Un deny hace rollback de la TX — el token **no** queda consumido y la contraseña **no** cambia, así que el usuario puede reintentar; el deny no filtra nada más allá de `ACCESS_NOT_ALLOWED`.
- `assertLoginAllowed` **no** revalida dominio ni tope de IP; sí IP en lista y fingerprint (con `userId` ya resuelto, registra `last_seen`/`upsert` del fingerprint: `src/features/antifraud/application/assert-login-allowed.ts:29-63`).

- `createSession` (Acceso) devuelve `plaintext`; la cookie se setea **post-commit** (patrón `rotation-order`). Si el commit falla, no hay cookie.
- El rol se lee de la fila del usuario dentro de la TX (nunca del body).
- Revocar **todas** (D5) es intencional: un atacante con sesión viva pierde acceso.

### 8.3 Cambio de contraseña desde `/cuenta/ajustes`

`POST /api/account/password` (sesión) con `{ currentPassword, newPassword }`.

```
1. getSession()                            (UNAUTHENTICATED)
2. rate limit password:change:user
3. Zod + política                          (PASSWORD_POLICY_VIOLATION)
4. TX:
     SELECT password_hash, role FROM users WHERE id=$userId AND deleted_at IS NULL FOR UPDATE
     verifyPassword(currentPassword, hash) (fuera de TX? ver nota)
     hashPassword(newPassword)
     UPDATE users SET password_hash=$1, updated_at=now()
     revokeAllSessionsExcept(userId, currentTokenHash, { client, clock })
   COMMIT
5. 200 { ok: true }
```

- `currentTokenHash` = `hashOpaqueToken(await readSessionCookie())` (ambos ya exportados). No se cambia el shape de `getSession`.
- **`revokeAllSessionsExcept`** se **agrega** a `src/lib/session/revoke-all-sessions.ts`:

```ts
export async function revokeAllSessionsExcept(
  userId: string,
  keepTokenHash: Buffer,
  opts?: { client?: PoolClient; clock?: Clock },
): Promise<number> {
  const now = (opts?.clock ?? systemClock).now().toISOString();
  const runner = opts?.client ?? getPool();
  const res = await runner.query(
    `UPDATE sessions SET revoked_at = $1
      WHERE user_id = $2 AND revoked_at IS NULL AND token_hash <> $3`,
    [now, userId, keepTokenHash],
  );
  return res.rowCount ?? 0;
}
```

- Argon2 `verify` (CPU ~50 ms) **se ejecuta fuera de la TX** (paso 3.5: abrir TX solo para las escrituras). El `SELECT ... FOR UPDATE` va en la TX de escritura; si alguien cambió el hash en el medio, el `verify` ya se hizo contra una lectura previa — se acepta (ventana mínima) o se re-verifica dentro de la TX. **Decisión:** leer hash fuera de TX, verificar fuera, luego TX con `UPDATE ... WHERE id=$1` y revocación. La carrera relevante (dos cambios simultáneos) la resuelve `FOR UPDATE` si se re-lee; se documenta como riesgo aceptado y se cubre con test de concurrencia (uno gana, el otro `CURRENT_PASSWORD_INVALID`).

---

## 9. Política de contraseña (D8)

```ts
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export function validatePassword(p: string): { ok: true } | { ok: false; codes: string[] } {
  const codes: string[] = [];
  if (p.length < PASSWORD_MIN) codes.push("too_short");
  if (p.length > PASSWORD_MAX) codes.push("too_long");
  if (p !== p.normalize("NFC")) codes.push("must_be_nfc");  // opcional, ver nota
  return codes.length ? { ok: false, codes } : { ok: true };
}
```

- Sin reglas de composición (NIST). Sin bloqueo de caracteres.
- `PASSWORD_POLICY_VIOLATION` mapea `fields: { password: codes }`.
- El campo se descarta de memoria al salir del handler; nunca se loguea.

---

## 10. Lecturas de cuenta — queries y DTO

Todas las queries reciben `userId` **sólo** desde `getSession()`.

### 10.1 `/cuenta` — `account-summary.ts`

```sql
SELECT u.full_name, u.email, u.email_verified_at,
       COALESCE(w.balance, 0)::text AS balance,
       (SELECT count(*) FROM orders o WHERE o.user_id = u.id) AS orders_count
  FROM users u
  LEFT JOIN wallets w ON w.user_id = u.id
 WHERE u.id = $1 AND u.deleted_at IS NULL;
```

`AccountSummaryDTO`: `{ fullName, email, emailVerified, balance, ordersCount }`.

### 10.2 `/cuenta/ordenes` — `account-orders.ts`

```sql
SELECT o.id, o.public_code, o.status, o.created_at, o.currency, o.total::text AS total,
       oi.id AS item_id, oi.product_title, oi.variant_name, oi.quantity,
       oi.fulfillment_status, d.delivered_at
  FROM orders o
  LEFT JOIN order_items oi ON oi.order_id = o.id
  LEFT JOIN deliveries d ON d.order_item_id = oi.id AND d.status = 'delivered'
 WHERE o.user_id = $1
   AND ($2::timestamptz IS NULL OR (o.created_at, o.id) < ($2, $3))
 ORDER BY o.created_at DESC, o.id DESC
 LIMIT 20;
```

- Sin `orders.access_token_hash`, `guest_email`, `guest_phone`, `failure_reason`, `cost_*`.
- `status` se traduce a etiqueta UI en el mapper; se conserva el valor crudo en el DTO para no inventar estados.
- Tabs de la UI: `todas | pendientes | completadas | canceladas` mapean a `status` sin guardar estado de UI en servidor.

### 10.3 Vínculo de invitado — **RECONCILIAR**

Se invoca el mecanismo `Link`/`claim` de Checkout. Esta fase **no** escribe `orders.user_id`. El bloque de UI:

- `email_verified_at IS NULL` ⇒ CTA deshabilitada + link a verificar.
- verificado ⇒ acción que llama al flujo de Checkout; si responde `EMAIL_NOT_VERIFIED` (no debería con correo verificado) ⇒ mismo banner.
- **NO VERIFICADO** `Q-CHECKOUT-LINK-CLAIM`: nombre de ruta/action y payload. Se adapta en apply.

### 10.4 `/cuenta/giftcards` — `account-giftcards.ts`

```sql
SELECT oi.id AS order_item_id, oi.product_title, oi.quantity,
       d.delivered_at, d.source
  FROM order_items oi
  JOIN orders o ON o.id = oi.order_id
  JOIN deliveries d ON d.order_item_id = oi.id AND d.status = 'delivered'
 WHERE o.user_id = $1
   AND o.status = 'completed'
   AND oi.fulfillment_status = 'delivered'
   AND oi.fulfillment_type IN ('own_stock','provider_code','provider_topup')
 ORDER BY d.delivered_at DESC, oi.id DESC
 LIMIT 50;
```

- **Nunca** se selecciona `d.content_enc` en el listado.
- `availableRows: true` si existe delivery entregada (el contenido se pide aparte).

`POST /api/account/deliveries/[orderItemId]/content`:

```ts
// Enmienda "reveal por ítem" (AC-E19/AC-E19b de specs/entrega-chat): Cuenta consume
// el puerto sellado de Entrega — sin query propio a deliveries ni keyring local.
import type { DeliveryContentPort } from "@/features/entrega/ports/delivery-content-port";

const result = await deliveryContentPort.getItemContent({
  orderItemId,
  viewer: { kind: "user", userId: session.userId, role: session.role }, // firma real de access-policy (AC-P6b)
});
// result.fields → Array<{ label, value }> ya aplanado y truncado (≤50/2000) por el dueño.
```

- **La autorización, el descifrado y el aplanado son de Entrega (dueño único `application/get-item-content.ts`):** `canRevealOrderContent` (admin ⇒ `RESOURCE_NOT_FOUND`), keyring y `flattenForView` viven adentro del puerto; Cuenta **no** reimplementa ni importa `features/entrega/infra/keyring` (antes: "descifrado con el keyring de Entrega" — reemplazado por el puerto, AC-E19b). Toda negativa del puerto es `RESOURCE_NOT_FOUND` (404) sin filtrar existencia.
- **Dependencia de apply:** el puerto lo define `specs/entrega-chat` (AC-E19); Cuenta lo implementa/cablea en su U9 una vez fusionada esa enmienda (deuda §18.2 resuelta por la enmienda 5 de Entrega).
- Límites garantizados por el dueño: ≤ 50 filas, `label` ≤ 80, `value` ≤ 2000; truncar y marcar `truncated` adentro del puerto.
- `no-store`, `RESOURCE_NOT_FOUND` si no hay fila (lo decide el puerto).

### 10.5 `/cuenta/billetera` — `account-wallet.ts`

```sql
SELECT COALESCE(w.balance, 0)::text AS balance FROM wallets w WHERE w.user_id = $1;

SELECT id, entry_type, amount::text AS amount, balance_after::text AS balance_after,
       created_at, note
  FROM wallet_ledger
 WHERE user_id = $1 AND ($2::bigint IS NULL OR id < $2)
 ORDER BY id DESC
 LIMIT 25;
```

- **`WalletDTO` (contrato que consume la UI):**
  ```ts
  type WalletDTO = {
    balance: string;              // numeric → text, formateado en servidor (BOB)
    ledger: Array<{
      id: string;
      type: string;               // wallet_ledger.entry_type (allowlist; no se inventa un enum nuevo)
      amount: string;             // numeric → text, sin signo
      balanceAfter: string;       // numeric → text
      createdAt: string;          // ISO-8601
      ref?: string | null;        // `note` de wallet_ledger (visible)
    }>;
    nextCursor: string | null;
  };
  ```
- `numeric → text` en SQL: el cliente nunca hace aritmética con floats. Formato BOB en UI (`formatBs` ya existe).
- Sin `idempotency_key`, `refund_id`, `payment_id`, `created_by`.
- Sin recarga: se elimina el bloque y los handlers de `account-wallet.tsx` (enmienda 2).

### 10.6 `/cuenta/soporte-garantias` — `account-conversations.ts`

```sql
SELECT c.id, c.topic, c.status, c.last_message_at, o.public_code
  FROM conversations c
  LEFT JOIN orders o ON o.id = c.order_id
 WHERE c.user_id = $1
 ORDER BY c.last_message_at DESC NULLS LAST, c.id DESC
 LIMIT 20;
```

- Sólo `user_id = session.userId`; invitado no aplica (esa pantalla es de sesión).
- El detalle de una solicitud se abre **dentro de la superficie de Entrega-Chat** (`/cuenta/soporte-garantias`); **no** hay `/chat/[id]` (enmienda 2: esas rutas y sus tokens se eliminaron). Cuenta no define una ruta de detalle nueva. Esta fase no lee `messages`.
- Sin canal WhatsApp: el WhatsApp solo aparece como contacto de reembolso del invitado en Admin ORD (Entrega-Chat) y como `store_settings.support_whatsapp` en `/pedido` y `/soporte`.

### 10.7 `/cuenta/ajustes` — `account-summary.ts` + `POST /api/account/profile`

- `GET` (Server Component): `full_name`, `email`, `phone`, `email_verified_at`.
- `PATCH` con allowlist `{ fullName?, phone? }`; `email`/`role`/`status` rechazados si vienen (Zod `.strict()`).

---

## 11. Seguridad

### 11.1 Matriz IDOR (test obligatorio por fila)

| Recurso | Query debe filtrar por | Recurso ajeno |
|---|---|---|
| Órdenes | `orders.user_id = session.userId` | `RESOURCE_NOT_FOUND` |
| Ítems/entregas | join a `orders.user_id` | `RESOURCE_NOT_FOUND` |
| Contenido entregado | `order_items → orders.user_id` | `RESOURCE_NOT_FOUND` |
| Billetera | `wallets.user_id` | 0 / vacío (no 404: no filtra existencia) |
| Ledger | `wallet_ledger.user_id` | lista vacía |
| Conversaciones | `conversations.user_id` | lista vacía / 404 si se pide por id |
| Perfil | `users.id = session.userId` | — |

### 11.2 Headers y caché

- `/cuenta/*`, `/api/account/*`: `Cache-Control: no-store`, `Pragma: no-cache`, `Referrer-Policy: no-referrer` en las respuestas del Route Handler/RSC.
- **`/verificar-correo` y `/recuperar-contrasena` (rutas con token en query):** los headers los emite el **único `src/proxy.ts` de Storefront** (dueño del archivo; matcher `/verificar-correo/:path*` + `/recuperar-contrasena/:path*`, AC-SF-18). Cuenta **no** crea `middleware.ts`, **no** agrega `headers()` en `next.config.ts` y **no** declara `headers` como segment config (no existe). Test: las dos rutas responden con `no-store`/`no-referrer` en HTML y `?_rsc=`; un path fuera del matcher queda como control negativo.
- `export const dynamic = "force-dynamic"` en cada `page.tsx` de cuenta.
- Prohibido `'use cache'`, `revalidate` compartido, `fetch` con `next: { revalidate }` sobre datos de usuario.

### 11.3 Rate limit (keys nuevas, mismo `checkRateLimit`)

Se agregan a `src/lib/account/rate-limit-keys.ts` (no se toca el módulo de Acceso):

```ts
export const REGISTER_IP = { limit: 5,  windowMs: 60*60*1000 };
export const REGISTER_EMAIL = { limit: 3, windowMs: 60*60*1000 };
export const RESET_IP = { limit: 5, windowMs: 60*60*1000 };
export const RESET_ACCOUNT = { limit: 3, windowMs: 60*60*1000 };
export const RESET_COMPLETE_IP = { limit: 10, windowMs: 60*60*1000 };
export const VERIFY_RESEND_USER = { limit: 3, windowMs: 60*60*1000 };
export const VERIFY_RESEND_IP = { limit: 5, windowMs: 60*60*1000 };
export const VERIFY_CONFIRM_IP = { limit: 10, windowMs: 60*60*1000 };
export const PASSWORD_CHANGE_USER = { limit: 5, windowMs: 60*60*1000 };
export const DELIVERY_CONTENT_USER = { limit: 30, windowMs: 60*60*1000 };
```

En rate-limit se verifica **antes** de Turnstile para no gastar verificación externa en floods; pero el mensaje al usuario es el mismo (`RATE_LIMITED`). El orden `rate limit → Turnstile → query` evita amplificación.

### 11.4 Logging de seguridad

```ts
type SecurityEvent =
  | "email_verify_issued" | "email_verify_consumed" | "email_verify_resend"
  | "password_reset_requested" | "password_reset_completed" | "password_changed"
  | "register_new" | "register_existing" | "captcha_failed" | "authz_denied" | "rate_limited";
```

Campos: `level:"security"`, `type`, `correlationId`, `userId?`, `ip`, `outcome`, `at`. **Nunca**: `token`, `password`, `password_hash`, `email` completo (se permite dominio o hash), `content`.

### 11.5 Errores

- Route Handlers: `toProblemResponse(error, { instance })` (`src/lib/errors/problem.ts`) — ya agrega `Retry-After` en `RATE_LIMITED`.
- Server Actions (si se usa alguna): `action-error.ts` shape `{ code, correlationId }`.
- Códigos nuevos en `codes.ts` + `ERROR_HTTP_STATUS` + `DEFAULT_TITLES` (AC-Q5).

---

## 12. Flujos feliz + errores (resumen)

| Flujo | Feliz | Errores de negocio |
|---|---|---|
| **Login (`V-auth`)** | `{ ok: true }` + cookie post-commit | `INVALID_CREDENTIALS` (uniforme), `VALIDATION_FAILED`, `RATE_LIMITED`, `ACCESS_NOT_ALLOWED` (borde; sin crear/mantener sesión) |
| **Logout (`V-auth`)** | `{ ok: true }`; sesión revocada + cookie limpia | ninguno (idempotente sin sesión) |
| Registro | `{ ok: true }` genérico (equivalente al 202); correo de verificación; **sin** cookie | `CAPTCHA_FAILED`, `RATE_LIMITED`, `VALIDATION_FAILED`, `ACCESS_NOT_ALLOWED` (borde) |
| Verificar | 200 + `email_verified_at` | `TOKEN_INVALID`, `RATE_LIMITED` |
| Reenviar | 202 | `UNAUTHENTICATED`, `RATE_LIMITED` |
| Reset solicitar | 202 siempre | `CAPTCHA_FAILED`, `RATE_LIMITED`, `VALIDATION_FAILED` |
| Reset completar | 200 + sesión nueva; todas revocadas | `TOKEN_INVALID`, `PASSWORD_POLICY_VIOLATION` |
| Cambiar contraseña | 200; otras sesiones revocadas | `UNAUTHENTICATED`, `CURRENT_PASSWORD_INVALID`, `PASSWORD_POLICY_VIOLATION`, `RATE_LIMITED` |
| Órdenes / giftcards / billetera / chat | lista DTO | `UNAUTHENTICATED` (redirect), `RESOURCE_NOT_FOUND` |
| Contenido entregado | `rows[]` | `RESOURCE_NOT_FOUND`, `RATE_LIMITED` |

---

## 13. Testing y mutation

### 13.1 Infra

- `tests/cuenta/*.test.ts` con `node --test --experimental-strip-types --import ./scripts/stub-server-only.mjs` (mismo runner que `tests/acceso`).
- `scripts/run-cuenta-tests.mjs` (copia del patrón `run-acceso-tests.mjs`).
- `package.json` → `"test:cuenta"` sumado a `test:unit` (sólo en apply).
- Integración con BD real: `playnex_test` gated (`scripts/pg-test-harness.mjs`), igual que `migration-0002.test.ts`.

### 13.2 Matriz nivel 3

| Caso | Tipo | AC |
|---|---|---|
| Emitir dos veces invalida el primero | Invariante | AC-T2, AC-V8 |
| Consumo concurrente: uno solo gana | Concurrencia | AC-T3, AC-Q2 |
| Token vencido (`expires_at == now`) | Tiempo | AC-T4 |
| Usuario anonimizado/borrado/suspendido no emite | Fail-closed | AC-T5 |
| Registro email existente = misma respuesta | Anti-enum | AC-G2 |
| Registro con deny de borde (IP/dominio/fingerprint) ⇒ sin usuario, sin token, sin correo | Frontera Antifraude | AC-G7 |
| `recordRegistrationFacts` falla post-commit ⇒ el registro sigue siendo válido | Resiliencia | AC-G8 |
| Reset `complete` con deny de login ⇒ rollback; token no consumido, password sin cambiar | Frontera + TX | AC-R7 |
| Turnstile inválido no crea usuario | Frontera | AC-G4 |
| Reset: token consumido + password actualizado + todas revocadas (atómico) | TX | AC-R3, AC-Q2 |
| Cambio de password: actual sobrevive, otras revocadas | Sesiones | AC-P9 |
| Cada lectura rechaza recurso ajeno | IDOR | AC-S1 |
| DTO no incluye columnas prohibidas | Contrato | AC-S2 |
| `no-store` en respuestas de cuenta | Caché | AC-S3 |
| Logs sin token/password | Privacidad | AC-S5 |

### 13.3 Mutation set (obligatorio)

| Archivo | Qué deben matar los tests |
|---|---|
| `src/lib/account/tokens/user-token-policy.ts` | TTLs (24 h / 30 min), propósitos válidos |
| `src/lib/account/tokens/issue-user-token.ts` | invalidación previa; elegibilidad del usuario |
| `src/lib/account/tokens/consume-user-token.ts` | cada guarda (`consumed_at`, `invalidated_at`, `expires_at`, `purpose`) |
| `src/lib/session/revoke-all-sessions.ts` | `revoked_at IS NULL`, `token_hash <> keep` |
| `src/lib/account/password-reset.ts` | orden consume → update → revoke; genérico en request |

Config: Stryker (`@stryker-mutator/core`) se agrega en apply (cambio de `package.json` permitido en esa fase y declarado). `tests/acceso/MUTATION_SETUP.md` documenta el patrón; esta feature debe dejarlo **ejecutado**, no documentado (AC-Q3).

---

## 14. Orden de apply (para `tasks.md`)

**Bloque A — primero (sin dependencia de Entrega):** **V-auth**, V1, V2, V3, V4, V5, V6, V7, V8, V10, V12.
**Bloque B — después de que Entrega cierre content-envelope y chat:** **V9** (giftcards) y **V11** (soporte). Requieren `canRevealOrderContent`, `flattenForView` y `conversations` de Entrega ya en el árbol.

0. **V-auth — PR-0, sola y primera** (enmienda 4): `src/lib/net/client-ip.ts` ya commiteado en la rama (`102aae5`, U0.11) → `loginAction`/`logoutAction`/`registerAction` + cableado de `login-form`/`register-form` + `tests/cuenta/auth-actions.test.ts`. Sin esta unidad no hay sesión: **ni Admin puede operar** (AC-A9). El registro se transporta por la Action (V6 queda absorbida; no hay Route Handler de registro).
1. **V1** `0010` + tests de migración (gated).
2. **V2** Dominio de tokens + tests + mutation.
3. **V3** Puerto de correo (consumo) + plantillas.
4. **V4** Verificación (endpoints + página) + tests.
5. **V5** Reset + cambio de password (incl. `revokeAllSessionsExcept`) + tests + mutation.
6. **V6** Registro (con `assertRegistrationAllowed`/`recordRegistrationFacts`) + cableado `/register`.
7. **V7** `/cuenta` shell.
8. **V8** `/cuenta/ordenes` (+ vínculo RECONCILIAR).
9. **V10** `/cuenta/billetera` (sin recarga).
10. **V12** `/cuenta/ajustes` (sin avatar/país/2FA).
11. **Bloque B — V9** `/cuenta/giftcards` + contenido on demand (usa `canRevealOrderContent` + `flattenForView` de Entrega; sin filtro propio).
12. **Bloque B — V11** `/cuenta/soporte-garantias` (usa `conversations` de Entrega; sin mock ni WhatsApp).
13. Limpieza de mocks + errores nuevos + `test:cuenta` en `test:unit`.

Cada paso es un PR chico encadenado; si un paso rompe, se revierte solo ese paso (la migración es aditiva, no hay big-bang).

---

## 15. Reconciliaciones y NO VERIFICADO

| ID | Qué | Acción |
|---|---|---|
| `Q-CHECKOUT-EMAIL-PORT` | Firma alineada en specs; código aún ausente | Mapper en `src/lib/account/` si hace falta; **no** fork. Marcar en el PR de apply |
| `Q-CHECKOUT-LINK-CLAIM` | Ruta/action y payload del vínculo de invitado | El bloque de `/cuenta/ordenes` se cablea al contrato real |
| `Q-MIGRATION-0009` | Slot libre | `0010` reservado; no se toca |
| `Q-ORDERS-CURRENCY` | `orders.currency` BOB\|USD (Checkout `0004`) | El DTO lleva `currency`; el formateo respeta la moneda |
| `Q-ENTREGA-FLATTEN-EXPORT` | Si `flattenForView` y `canRevealOrderContent` de Entrega son importables | **CERRADO en specs** (`content-envelope.ts` + `access-policy.ts`, ambos `server-only`); en apply se verifica el export. Si no está, U9/U11 **se bloquean** (no se reimplementa el filtro) |
| `Q-ACCESO-HTTP-LOGIN` | **CERRADO por asignación (enmienda 4):** `src/app/api/auth/` no existe para login/registro; el transporte lo implementa `V-auth` en Cuenta como Server Actions. Acceso **no** se reabre | `login()` se consume tal cual; deny del borde y cookie post-commit viven en la Action (§2bis) |
| `Q-NET-CLIENT-IP` | **CERRADO (2026-12-08):** `src/lib/net/client-ip.ts` está **commiteado en esta rama** (`feat/cuenta-app`, `102aae5`) | `V-auth` lo consume; U0.11 solo verifica que siga versionado; prohibido duplicar el parser |
| `Q-ACCESO-LOGIN-HOOK` | **ACEPTADO por el DEV (2026-12-08)** tal como está: `assertLoginAllowed` no está cableado dentro de `login()` (Acceso cerrado); el chequeo por usuario necesita `userId` | Pre-chequeo (`userId:null`) antes de credenciales + chequeo por usuario antes de escribir la cookie; deny ⇒ revoca la sesión recién creada (§2bis.3) |
| `Q-ANTIFRAUDE-EDGE-ORDER` | Orden verificado del puerto: `assertRegistrationAllowed` antes de Argon2/`INSERT`; `assertLoginAllowed` antes de `createSession` en reset | Implementado tal cual en §6.2/§8.2; deny = `ACCESS_NOT_ALLOWED` con rollback |

> Cerrado: Gmail SMTP + Cloudflare Turnstile. Nombres env Turnstile site/secret = **NO VERIFICADO** (falla cerrada).

---

## 16. Lo que este design **no** hace

- No implementa cambio de correo (diferido #1).
- No migra a Postmark/Resend/SES (diferido #2); el adaptador Gmail SMTP sí entra.
- No implementa chat, entrega ni vínculo de invitado (los reusa).
- No reabre Acceso: `login()`, `revoke-session`, `cookie`, `cookie-options` y `create-session` se **consumen** sin editar (§2bis).
- No crea `src/app/api/auth/{login,register}`: el transporte de auth es `V-auth` (Server Actions), un camino por operación.
- No resuelve IP con `x-forwarded-for` fuera de `src/lib/net/client-ip.ts` (y no migra las lecturas directas de Admin/Entrega/webhook: otra fase).
- No toca `sessions` fuera de la función nueva `revokeAllSessionsExcept`.
- No modifica `getSession`, `login`, `cookie`, ni políticas de Acceso.
- No recarga billetera, no avatar, no 2FA, no país, no “crear ticket”; **no** hay canal WhatsApp en `/cuenta/*` (el WhatsApp es solo contacto de reembolso del invitado en Entrega-Chat y `support_whatsapp` en `/pedido`/`/soporte`). Los mocks se retiran de la UI (U14b).

---

## Aprobación

**Aprobación DEV: APROBADA (2026-12-08).** Gate **sellado** por instrucción explícita del DEV.

Lectura: `.cursor/rules/constitution-codigo.mdc` **2c261a0a**
Lectura: `.cursor/rules/constitution-fases.mdc` **e3160314**

📚 Referencias: `specs/cuenta/{explore,spec}.md`, `specs/acceso/{spec,design}.md`, `specs/checkout/{spec,design}.md`, `specs/pagos/design.md`, `specs/entrega-chat/design.md`, `db/migrations/{0001,0002}`, `src/lib/**`, `tests/acceso/**`, `scripts/pg-test-harness.mjs`, `database/SKILL.md`, `error-contract`, `mutation-testing`, `test-infra`.
