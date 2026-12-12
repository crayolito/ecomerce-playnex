# Explore — Google login (OAuth 2.0 Authorization Code + PKCE)

> Fase de solo lectura. Este ciclo es **SPEC**: no se toca `src/**`, no se crean migraciones y no se
> llama a Google. Evidencia del repo: `INFORME-2.md` §C, `specs/acceso`, `specs/cuenta`,
> `db/migrations/0001_baseline.sql` y los casos de uso reales de auth.
> Fecha: 2026-12-12 · Base: `main` · Dueño del apply: sesión futura.

## Memoria previa consultada

- **#1686/#1695** Proveedores v2 dejó claro el patrón de este repo: migraciones aditivas, casos de uso
  server-only, rate limit en memoria (1 réplica), acciones con schema estricto y audit. Aplica igual acá.
- **#1693** Vemper: la verificación de contratos externos se hace contra el proveedor real con probe de
  solo lectura. Para Google **no** se llamó a ningún endpoint; los contratos citados son los públicos
  documentados (discovery/OIDC) y el apply debe verificarlos en runtime con un cliente de prueba.
- **#1706** Worktrees de specs: commits solo de documentos; el dev sella.
- Búsquedas de “google / oauth / login” no devuelven memoria previa de implementación: **no existe**.

## Qué existe hoy (evidencia)

- **Esquema**: `users.password_hash text NOT NULL`
  (`db/migrations/0001_baseline.sql:83`), `email citext NOT NULL`, `email_verified_at`,
  `anonymized_at`, `last_login_at`, rol y estado. **No** hay tabla de identidades ni columnas OAuth
  (`INFORME-2.md` §C-1). `user_tokens` (migración `0010_cuenta`) soporta `email_verify` y
  `password_reset`.
- **Login**: `src/lib/auth/login.ts:53` busca por email, exige `password_hash` y verifica con Argon2id;
  error uniforme `INVALID_CREDENTIALS`; rate limit por IP+cuenta; al éxito rota sesión y setea cookie.
  El tipo `UserRow.password_hash` es `string`: con `NULL` el flujo actual explotaría.
- **Registro**: `src/features/cuenta/application/register-user.ts` crea `users` con hash, token de
  verificación y correo post-commit; anti-enumeración con Argon2 señuelo en la rama existente.
- **Recuperación**: `requestPasswordReset` (`password-reset.ts:60`) responde siempre igual, pero **solo
  emite token** si el usuario existe; el correo siempre es `cuenta.password_reset` sin mirar el método
  de acceso. `completePasswordReset` setea `password_hash`, revoca todas las sesiones, pasa el borde
  antifraude y crea sesión nueva.
- **Cambio**: `changePassword` (`change-password.ts:33`) exige contraseña actual; con hash `NULL`
  devuelve `CURRENT_PASSWORD_INVALID` (engañoso para una cuenta solo-Google).
- **UI**: `login-form.tsx`, `register-form.tsx` y `password-reset-form.tsx` no tienen botón de Google
  ni aviso permanente. `password-form.tsx`/`password-reset-form.tsx` muestran `err.detail` crudo
  (`INFORME-2.md` §C-4).
- **Sesión**: `sessions` con token hasheado, cookie HttpOnly/Secure/SameSite=Lax, rotación al login,
  `revokeAllSessions` y `revokeSession` ya existen (`src/lib/session/*`). Logout idempotente
  (`logoutAction`). No hay `reauthenticated_at`.
- **Seguridad**: `logSecurityEvent` estructurado (nunca secretos) y `audit_log` para mutaciones
  privilegiadas. Rate limit en `Map` de proceso (`memory-rate-limit.ts`), deuda multi-réplica C-3.
- **Antifraude**: `assertRegistrationAllowed` (IP, dominio desechable, multi-cuenta, fingerprint) y
  `assertLoginAllowed` existen; el fingerprint exige header del cliente, que un redirect OAuth no tiene.
- **Env**: `NEXT_PUBLIC_APP_URL` ya existe (`links.ts`) y es la base de URLs públicas; no hay
  `GOOGLE_CLIENT_ID`/`SECRET` en `.env.example`.

## Propiedades del cambio

| Propiedad | Respuesta | Consecuencia |
|---|---|---|
| **Reversible** | Parcial: la migración es aditiva, pero el rollback debe abortar si ya hay cuentas solo-Google (`password_hash NULL`); dropear `user_identities` sin resolverlas les quita el acceso. | Riesgo mínimo MEDIO; rollback declarado y con guarda. |
| **Quién consume** | Google es un contrato **externo** (OIDC: issuer, audience, JWKS, claims). También consumen el login el front, checkout y admin. | Riesgo ALTO; contract test contra el artefacto/claims y verificación runtime en apply. |
| **Cuándo corre** | No: el flujo es a demanda del usuario (authorization code). | Sin presupuesto de cron; sí timeouts/red. |
| **Qué volumen** | Crece con la base de usuarios; las lecturas son por `UNIQUE (provider, provider_subject)` y por email; sin scans. | Tests con fixture de varias identidades/colisiones. |
| **Dinero / auth / datos sensibles** | Sí: autenticación, sesión, correo personal, vinculación de cuentas. | Riesgo ALTO aunque el diff sea chico. |
| **Infra** | Sí: migración con `ALTER` + tabla nueva; arranque de rutas OAuth y redirect URI. | Riesgo mínimo MEDIO; `database/SKILL.md` + `topology.md`. |

## Riesgo

**ALTO.** Un fallo de `state`/`nonce`/PKCE abre CSRF/login-CSRF; aceptar `email_verified` falso o
vincular por email sin verificación permite **account takeover**; un `redirect_uri` mal validado
filtra códigos. Además la migración de `password_hash` a nullable toca login, registro, reset y
cambio: cuatro flujos críticos. Mitigación: verificación estricta de claims, state/nonce de un solo
uso, linking solo con verificación en ambos lados, reemplazo de cuenta no verificada con revocación
total, rate limit en start/callback y tests de seguridad por cada rechazo.

## Blast radius (codegraph)

| Símbolo | Consumidores / archivos | Impacto |
|---|---|---|
| `login` | `auth-core`/`loginAction`, tests de acceso y cuenta | Debe aceptar `password_hash NULL` sin enumerar y con trabajo constante. |
| `requestPasswordReset` | route `/api/auth/password-reset/request`, tests de cuenta | Debe mirar identidades y elegir template; misma respuesta/tiempo. |
| `completePasswordReset` | route `/api/auth/password-reset/complete`, tests | Ya permite fijar hash a una cuenta solo-Google; verificar revocación y sesión. |
| `changePassword` | route `/api/account/password`, UI `/cuenta/ajustes`, tests | Hash `NULL` ⇒ `PASSWORD_NOT_SET`, no `CURRENT_PASSWORD_INVALID`; UI guía a recovery. |
| `createSession` / `rotateSessionInTransaction` | login, reset, OAuth callback | Reusar; nunca crear sesión sin rotar la cookie previa. |
| `registerUser` | `registerAction`, tests | Sin cambios de contrato; una cuenta Google-only no debe romper la rama existente. |
| `assertRegistrationAllowed` | registro, Google first-login | Aplicar bordes sin fingerprint (no hay formulario) y documentar. |
| `TransactionalEmailPort` | templates `cuenta.email_verify`, `cuenta.password_reset`, `cuenta.account_exists` | Nuevo template `cuenta.google_only`; contenido según método real. |
| `AccountSettingsDTO` / UI de ajustes | `account-settings.tsx`, `account-summary.tsx` | Mostrar métodos vinculados, crear contraseña y desvincular Google. |
| `v_variant_availability` / checkout | no aplica | Sin cambios. |

## Flujos conectados (entrada obligatoria para spec)

| Flujo conectado | ¿El cambio lo TOCA? | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `login` (email+password) | sí: `password_hash` nullable | sí (`tests/acceso`, `tests/cuenta`) | 3 / 3 |
| `registerUser` + `registerAction` | sí: cuenta preexistente Google-only | sí | 3 / 3 |
| `requestPasswordReset` | sí: template y emisión según identidad | sí (`runtime.integration`) | 3 / 3 |
| `completePasswordReset` | sí: crear contraseña en cuenta Google-only | sí | 3 / 3 |
| `changePassword` | sí: hash `NULL` | sí (`account-flows`) | 3 / 3 |
| `logoutAction` / `revokeSession` | sí: sesiones OAuth son las mismas | sí | 3 / 3 |
| `getSession` | no: no cambia shape ni política | sí | 3 / 3 |
| `TransactionalEmailPort` | sí: template nuevo | sí (mocks de correo) | 2 / 3 |
| Antifraude registro/login | sí: first-login Google | sí | 3 / 3 |
| UI login/registro/reset/ajustes | sí: botón, aviso, métodos, unlink | parcial | 2 / 3 |
| Rate limit memoria | sí: claves nuevas; no se arregla multi-réplica | sí | 2 / 3 |
| Env/deploy | sí: 2 variables y redirect URI | no | 1 / 2 |

## Estado de tests y deuda visible

- Cubiertos: login (éxito/fallo/rate limit/suspendido), registro anti-enumeración, reset
  request/complete, cambio de contraseña, sesión/rotación, logout, antifraude.
- **Huecos**: no hay test de OAuth (no existe), ni de identidades, ni de linking/reemplazo, ni de
  timing uniforme en reset con/sin cuenta, ni de unlink. Se cubren con esta spec (nivel 3).
- **Segundo eje**: concurrencia (dos callbacks simultáneos para el mismo `sub`/email ⇒ una cuenta;
  linking vs registro concurrente), contrato externo (claims OIDC/JWKS, `email_verified`),
  tiempo (exp del state/nonce/code, expiración de sesión), invariante de auth (una cuenta nunca queda
  sin método de acceso; identidad única por `sub`).
- **Deuda previa**: rate limit multi-réplica (C-3) y `err.detail` crudo en formularios (C-4). Esta
  spec corrige el segundo en las pantallas que toca y **no** arregla C-3 (lo declara).

## Decisiones abiertas para el checkpoint

1. **Cuenta local sin verificar + Google verificado**: el dev ordena **reemplazar** (borrar hash,
   marcar verificado, revocar sesiones/tokens) en vez del paso de confirmación que sugería C-2.3. Se
   documenta el porqué (control del correo por Google) y el riesgo de datos creados por un tercero.
2. **Crear contraseña en cuenta solo-Google**: el dev pide “desde el correo”. Propuesta: el correo
   incluye el botón de Google **y** un enlace de un solo uso para crear contraseña; la UI de ajustes
   deriva a “olvidé mi contraseña” en vez de duplicar el flujo.
3. **Rate limit**: esta spec usa el `Map` existente y declara multi-réplica como deuda de
   `specs/acceso`/`ops`; no introduce un store compartido.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: `nextjs-reference/SKILL.md`, `backend-reference/SKILL.md`,
`database/SKILL.md`, `error-contract/SKILL.md`, `frontend-reference/SKILL.md`.
