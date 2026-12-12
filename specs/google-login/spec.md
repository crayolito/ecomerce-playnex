# Spec — Google login (OAuth 2.0 Authorization Code + PKCE)

> Estado: **PENDIENTE de aprobación del dev**. Ciclo **SPEC**: no toca `src/**`, no crea migraciones,
> no llama a Google ni gasta cuotas. El apply va en un ciclo separado detrás del gate.
> Base: `main` 2026-12-12. Explore: `specs/google-login/explore.md`.

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- OAuth (start/callback), identidades, linking/reemplazo, unlink, correo según método y uniformidad
  de tiempos: **no tienen test hoy porque no existen** → se cubren con tests nuevos de nivel 3 en
  esta spec (no quedan como deuda).
- `changePassword` con hash `NULL` y `requestPasswordReset` por identidad: tocados sin test específico
  → se cubren con caracterización + tests nuevos.
- Deuda que **no** se cierra acá: rate limit multi-réplica (C-3) y `detail` crudo fuera de las
  pantallas de esta spec (C-4).

## Paths en scope

- `src/app/api/auth/google/**`
- `src/features/auth-pages/**`
- `src/features/cuenta/**`
- `src/features/account/**`
- `src/lib/auth/**`
- `src/lib/account/**`
- `src/lib/session/**`
- `src/lib/rate-limit/**`
- `src/lib/errors/codes.ts`
- `db/migrations/*.sql`

## Problema

Hoy solo se entra con correo + contraseña: `users.password_hash` es `NOT NULL`
(`0001_baseline.sql:83`), no existe tabla de identidades y el login
(`src/lib/auth/login.ts:53`) asume un hash presente. Un usuario que se registró con Google no tiene
camino: ni botón, ni callback, ni vinculación. La recuperación además manda siempre el mismo correo
genérico (`password-reset.ts`), que a una cuenta solo-Google le dice “restablecé tu contraseña” aunque
no tenga contraseña; y los formularios no avisan que existe el método Google (`INFORME-2.md` §C-1,
C-2.4, C-2.5). El objetivo del dev: registrarse o entrar con correo/contraseña **o** con Google, de
forma fácil y rápida, sin abrir account takeover.

## Scope (MoSCoW)

**Must**
- OAuth Authorization Code + PKCE con `state`, `nonce` y verificación estricta de claims.
- Tabla `user_identities` + `users.password_hash` nullable, con orden de migración y rollback.
- Vinculación por correo solo con verificación en ambos lados; cuenta local no verificada se
  **reemplaza** (no se vincula).
- Recuperación/cambio con contenido real según método; cuenta solo-Google puede crear contraseña.
- Aviso permanente en formularios y botón de Google.
- Anti-enumeración, uniformidad de respuesta/tiempos, rate limit y auditoría.
- Logout, desvincular Google solo si hay otro método, errores en español sin detalle técnico.
- Checklist manual del dev (Google Cloud, redirect URI dev/prod).

**Should**
- Reautenticación explícita antes de desvincular (si el dev pide más fricción que la contraseña).
- Mostrar `last_login_at` por método en ajustes.

**Could**
- Vincular Google a una cuenta con contraseña desde ajustes (incluido en Must como flujo, UI simple).
- Passkeys/otros proveedores: fuera.

**Won't**
- Store de rate limit compartido (deuda C-3), refresh tokens de Google, acceso a APIs de Google más
  allá de `openid email profile`, migración automática masiva de usuarios, 2FA.

## Requisito no funcional y su costo

No hay requisito de “tiempo real”. El flujo agrega **2 requests a Google** por login (authorize +
token) más JWKS (cacheado); el costo es despreciable frente al login actual. La uniformidad pedida es
de **tiempos de respuesta** en recuperación: la respuesta no espera al SMTP; se encola/`after()` el
envío y ambas ramas ejecutan el mismo trabajo observable (test con puerto de correo lento).

## Dependencias y enmiendas (van aparte, no se editan acá)

- **`specs/acceso`**: S4/S5 asumen contraseña; se enmienda “método de login” y la nota de
  `password_hash` para admitir identidad externa. `getSession`/cookie/rotación **no** cambian.
- **`specs/cuenta`**: recuperación distingue método (nuevo template), cambio de contraseña con
  `PASSWORD_NOT_SET`, DTO de ajustes con métodos vinculados. D1 (login sin verificar) sigue vigente.
- **`specs/ops`/`specs/acceso`**: deuda de rate limit multi-réplica permanece; esta spec no la cambia.
- `INFORME-2.md` C-2.3 (paso de confirmación) queda **superado** por la orden del dev de reemplazar la
  cuenta no verificada; se documenta el porqué y el riesgo.

## Decisiones abiertas

- **D-G1 — Cuenta local sin verificar.** El dev ordena: al entrar con Google verificado, si el correo
  ya existe y `email_verified_at IS NULL`, se **reemplaza** la cuenta (hash a `NULL`, verificación
  seteada, tokens invalidados, sesiones revocadas) y se vincula la identidad. Nunca se vincula sin
  ese reemplazo. Alternativa (más fricción): correo de confirmación al titular. Se implementa la
  orden del dev; el AC deja el test de takeover.
- **D-G2 — Crear contraseña desde el correo.** Propuesta: el correo de una cuenta solo-Google dice
  “tu cuenta usa Google” + botón, y ofrece un enlace de un solo uso (30 min) para **crear** contraseña.
  Alternativa: correo solo informativo y CTA “crear contraseña” tras entrar con Google. Se implementa
  la propuesta salvo que el dev elija la alternativa antes de aprobar.
- **D-G3 — Rate limit.** Se reusa el `Map` en memoria (1 réplica) para las claves nuevas; multi-réplica
  queda como deuda explícita que pasa a la spec de **Hardening** (decisión del dev, 2026-12-12).

## Criterios de aceptación

### AC-OAUTH — Flujo Authorization Code + PKCE

1. **AC-OAUTH-1** `GET /api/auth/google/start` (intent `login|link`, allowlist) genera `state` (≥32
   bytes), `nonce` (≥32 bytes) y `code_verifier` (43–128 chars) con CSPRNG; envía
   `code_challenge=S256(verifier)` y `code_challenge_method=S256`. Persiste state/nonce/verifier en
   cookies `HttpOnly; Secure; SameSite=Lax; Path=/` con TTL **10 min**, o en un store server-side
   equivalente; el `client_secret` **nunca** viaja en la URL.
2. **AC-OAUTH-2** El redirect a Google usa exactamente `response_type=code`, `client_id`,
   `redirect_uri` derivado de `NEXT_PUBLIC_APP_URL` + `/api/auth/google/callback`, `scope=openid email
   profile`, `state`, `nonce`; `prompt=select_account` (login) y `prompt=login` (link/reautenticación).
   El `redirect_uri` es idéntico al registrado en Google Cloud (sin barra final).
3. **AC-OAUTH-3** `GET /api/auth/google/callback` rechaza: falta/ mismatch de `state` (comparación
   timing-safe), state vencido (>10 min), replay (la cookie/registro se consume **antes** del
   intercambio y no se puede reusar), `error=access_denied`, y `code` ausente. Todos devuelven
   `OAUTH_FAILED` genérico y no crean/modifican cuentas.
4. **AC-OAUTH-4** El intercambio es `POST` al token endpoint con `grant_type=authorization_code`,
   `code`, `redirect_uri`, `client_id`, `client_secret` y `code_verifier`; timeout explícito (≤5 s),
   sin reintentos (el code es de un solo uso). Un fallo de red/timeout ⇒ `OAUTH_FAILED`, nunca 500 con
   detalle.
5. **AC-OAUTH-5** El ID token se valida **antes** de actuar: firma RS256 contra JWKS de Google (kid,
   cache con TTL y rotación), `iss` de Google, `aud === GOOGLE_CLIENT_ID`, `azp` si viene,
   `exp`/`iat` con skew ≤60 s, `nonce` igual al emitido, `sub` no vacío, `email` presente y
   `email_verified === true` (booleano; se rechaza `"true"`, `1`, ausente). Alg `none`/HS* ⇒ rechazo.
6. **AC-OAUTH-6** Solo se acepta `email_verified=true`. Si es falso/ausente ⇒
   `GOOGLE_EMAIL_NOT_VERIFIED`, sin crear usuario ni identidad, con copy claro (“Tu correo de Google
   no está verificado…”). Test por cada claim inválido (firma, iss, aud, exp, nonce, email_verified).
7. **AC-OAUTH-7** Al éxito se **rota** la sesión (revoca la sesión de la cookie actual si existe, crea
   una nueva, setea cookie) y se redirige a un destino **relativo allowlist** (`/`, `/cuenta`); un
   `returnTo` externo/absoluto se descarta. Test de open redirect.
8. **AC-OAUTH-8** Fallos no enumeran: “no existe”, “existe sin Google”, “identidad de otro usuario” y
   “suspendido/borrado” devuelven el **mismo** `OAUTH_FAILED`, mismo status y copy. La única excepción
   es `GOOGLE_EMAIL_NOT_VERIFIED` (no revela cuentas) y `GOOGLE_EMAIL_MISMATCH` en intent=link.

### AC-ID — Tabla de identidades y migración

9. **AC-ID-1** `user_identities` tiene: `id uuid PK default uuidv7()`, `user_id uuid NOT NULL
   REFERENCES users(id)` (sin cascade destructivo), `provider text NOT NULL CHECK (provider IN
   ('google'))`, `provider_subject text NOT NULL`, `email_at_provider citext NOT NULL`,
   `email_verified boolean NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, y
   `UNIQUE (provider, provider_subject)`, `UNIQUE (user_id, provider)`. Índice por `user_id`.
   La escritura del rol app se limita a SELECT/INSERT/UPDATE/DELETE de esa tabla (grants del proyecto).
10. **AC-ID-2** `users.password_hash` pasa a **nullable** con `ALTER TABLE ... DROP NOT NULL` en
    migración nueva (no se edita `0001`). El login y los tipos (`UserRow`) aceptan `NULL`; no se
    agrega default ni se backfillea con valores falsos.
11. **AC-ID-3** Orden de migración: (1) `ALTER users DROP NOT NULL`; (2) `CREATE TABLE user_identities`;
    (3) índices/constraints/grants. Rollback: (1) `DROP TABLE user_identities`; (2) intentar
    `SET NOT NULL` **guardado** por un `DO` que aborta con mensaje si existe algún
    `password_hash IS NULL` (cuentas solo-Google), sin borrar usuarios ni datos; el runbook explica
    cómo resolverlas antes de revertir. Tests de apply/rollback en BD efímera, incluido el aborto.
12. **AC-ID-4** Invariante de aplicación: una cuenta activa nunca queda sin método de acceso (hash o
    identidad). Se verifica en unlink y con test; no se implementa trigger.
13. **AC-ID-5** Un DTO de identidad expuesto al cliente solo incluye `provider` y `createdAt`; nunca
    `provider_subject`, `email_at_provider` ni tokens.

### AC-LINK — Vinculación, reemplazo y alta

14. **AC-LINK-1** El callback busca **primero** `(google, sub)`. Si existe, inicia sesión de ese
    usuario y **no** re-vincula por correo; si el correo del proveedor cambió, solo actualiza
    `email_at_provider`/`email_verified` (audit) sin tocar la cuenta ni fusionar datos.
15. **AC-LINK-2** Sin identidad, si existe usuario por correo (normalizado, `citext`) con
    `email_verified_at IS NOT NULL`: vincula la identidad al mismo usuario en **una TX**, audit
    `auth.google.linked`, y crea sesión.
16. **AC-LINK-3 (D-G1)** Si existe usuario por correo con `email_verified_at IS NULL`: **reemplaza**,
    no vincula. En una TX: invalida tokens pendientes (`email_verify`, `password_reset`), revoca
    **todas** las sesiones, `password_hash=NULL`, `email_verified_at=now()` (monotónico), completa
    `full_name` solo si era `NULL`, inserta la identidad y audita `auth.google.replaced` con
    `before/after` sin secretos. La contraseña local deja de funcionar y las sesiones viejas quedan
    inválidas; test explícito de ambos.
17. **AC-LINK-4** Si el usuario por correo está suspendido, soft-deleted o anonimizado ⇒ no se vincula,
    no se crea identidad, `OAUTH_FAILED` genérico y log de seguridad. Si el `sub` ya está vinculado a
    **otro** usuario ⇒ rechazo genérico + log (posible conflicto de identidad), nunca segunda fila.
18. **AC-LINK-5** Sin usuario: alta con `role='customer'`, `status='active'`, `email_verified_at=now()`,
    `password_hash=NULL`, `full_name` de Google, `phone=NULL`; inserta identidad, audita
    `auth.google.registered` y crea sesión. Se aplican los bordes antifraude que no dependen de un
    formulario (IP bloqueada, dominio desechable, tope de cuentas por IP); el fingerprint/Turnstile no
    aplica a un redirect y se declara. Un deny ⇒ `ACCESS_NOT_ALLOWED` sin cuenta ni identidad.
19. **AC-LINK-6** Intent=link (usuario ya logueado): exige sesión; el correo de Google debe coincidir
    con el de la cuenta (case-insensitive) y estar verificado; si no ⇒ `GOOGLE_EMAIL_MISMATCH`, sin
    vincular. Si la identidad ya pertenece al mismo usuario ⇒ éxito idempotente. El state del intent
    link está ligado al `userId` (store server-side o cookie firmada) y no puede usarse para loguear a
    otro usuario (test de login-CSRF).
20. **AC-LINK-7** Concurrencia (BD real): 5 callbacks simultáneos con el mismo `sub`/correo ⇒ **un**
    usuario, **una** identidad; sin violar `UNIQUE` ni crear cuentas duplicadas. Si dos identidades
    distintas reclaman el mismo correo, gana la que crea la cuenta y la otra recibe `OAUTH_FAILED`.

### AC-SES — Sesión, logout y desvinculación

21. **AC-SES-1** Las sesiones OAuth son las mismas `sessions`: `getSession`, `revokeSession`, TTL,
    inactividad y `logoutAction` no cambian. Test: login Google → logout → cookie limpia y sesión
    revocada; `getSession` devuelve `null`.
22. **AC-SES-2** Desvincular Google exige sesión, rate limit y **otro método** (`password_hash IS NOT
    NULL`); si es el único método ⇒ `LAST_AUTH_METHOD`, sin borrar nada. Exige confirmar la contraseña
    actual (Argon2) y revoca las demás sesiones; audit `auth.google.unlinked`. Test de ambos caminos.
23. **AC-SES-3** Ajustes muestra: contraseña (sí/no), Google (vinculado sí/no), “Vincular Google”,
    “Desvincular” (deshabilitado con explicación si es el único método) y “Crear contraseña” cuando no
    hay hash (deriva a recuperación). Nunca expone `sub` ni correo del proveedor.

### AC-REC — Recuperación y cambio según método

24. **AC-REC-1** `requestPasswordReset` mantiene la respuesta uniforme (“si existe, te enviamos un
    correo”) y la misma status/copy para: cuenta con contraseña, cuenta solo-Google y correo
    inexistente. No hay `detail` que distinga.
25. **AC-REC-2** Con hash existente se envía el template actual `cuenta.password_reset`. Con cuenta
    solo-Google se envía `cuenta.google_only`: dice que la cuenta **usa Google**, incluye el botón/URL
    de ingreso y, según D-G2, un enlace de un solo uso (30 min) para **crear** contraseña. El correo
    inexistente no envía nada. Test por rama y por contenido (no se afirma “restablecé” a una cuenta
    Google-only sin nombrar Google).
26. **AC-REC-3** `completePasswordReset` permite fijar contraseña a una cuenta solo-Google: consume el
    token, setea `password_hash`, marca `email_verified_at` (si faltara, monotónico) y revoca todas
    las sesiones; el login con contraseña pasa a funcionar y el de Google sigue funcionando.
27. **AC-REC-4** `changePassword` con `password_hash NULL` devuelve `PASSWORD_NOT_SET` (no
    `CURRENT_PASSWORD_INVALID`); la UI explica “tu cuenta usa Google; creá una contraseña desde el
    correo de recuperación”. Con hash existente, el comportamiento actual no cambia.
28. **AC-REC-5** Uniformidad temporal/observable: la respuesta HTTP no espera al SMTP (envío posterior
    con `after`/job), ambas ramas ejecutan el mismo trabajo de emisión (token + hash) y el test
    estructural demuestra la misma secuencia; con un puerto de correo lento, la diferencia de tiempo
    entre cuenta existente y no existente es ≤50 ms. Nada de `return` temprano en la rama inexistente.
29. **AC-REC-6** Rate limits existentes de reset se aplican también a la rama Google-only; no se puede
    usar para enumerar (misma respuesta bajo el límite).

### AC-UI — Formularios y errores

30. **AC-UI-1** Login y registro muestran el botón “Continuar con Google” (branding de Google, sin
    emoji) y el aviso **permanente** “¿Te registraste con Google? Usá el botón” junto al campo de
    contraseña, visible **siempre** (no solo tras un error). Recuperación muestra el mismo aviso.
31. **AC-UI-2** Botón con estado loading/disabled que evita doble submit; navegación por teclado,
    labels accesibles y contraste AA; errores con `aria-live`.
32. **AC-UI-3** Los formularios mapean `code` → copy en español y **nunca** renderizan `err.detail` ni
    mensajes de excepción. Copy mínimo: `OAUTH_FAILED` (“No pudimos completar el ingreso con Google.
    Probá de nuevo.”), `GOOGLE_EMAIL_NOT_VERIFIED`, `GOOGLE_EMAIL_MISMATCH`, `LAST_AUTH_METHOD`,
    `RATE_LIMITED` (“Esperá unos minutos”), `PASSWORD_NOT_SET`. El `correlationId` no se muestra crudo
    (o se muestra como referencia corta, nunca stack/SQL/proveedor).
33. **AC-UI-4** La pantalla de ajustes de cuenta lista métodos y permite vincular/desvincular con
    confirmación; un fallo no borra la sesión ni muestra internos.

### AC-SEG — Seguridad, auditoría y rate limit

34. **AC-SEG-1** `state`/`nonce`/PKCE son la defensa CSRF del callback; el intent=link además liga el
    state al `userId` de la sesión. Tests de state ausente/ajeno/reusado, nonce ajeno, code reusado y
    open redirect.
35. **AC-SEG-2** Solo `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` en env (nunca `NEXT_PUBLIC_*` para el
    secreto); si faltan, el start falla cerrado con `CONFIG_MISSING` y sin filtrar valores. El
    `redirect_uri` se deriva de `NEXT_PUBLIC_APP_URL`; dev define las URIs de dev y prod en Google.
36. **AC-SEG-3** Rate limit (Map existente, 1 réplica, D-G3): start 10/15 min por IP; callback 20/15
    min por IP; link/unlink 5/h por usuario. Al exceder: `RATE_LIMITED`, HTTP 429 +
    `Retry-After` cuando hay transporte. La deuda multi-réplica queda escrita en la spec.
37. **AC-SEG-4** Auditoría de seguridad **siempre**, sin secretos ni tokens/codes: `oauth_start`,
    `oauth_callback_failed` (code), `oauth_login` (userId), `auth.google.linked`,
    `auth.google.replaced`, `auth.google.registered`, `auth.google.unlinked`, `rate_limited`,
    `authz_denied`, y logout. Nunca email completo, `sub`, `code`, `client_secret` ni ID token.
38. **AC-SEG-5** Mutaciones de identidad (link/replace/unlink) escriben `audit_log` con actor/tipo de
    entidad y `before/after` sin datos sensibles; el log estructurado es adicional, no sustituto.

### AC-DEV — Acciones manuales del dev (runbook)

39. **AC-DEV-1** Checklist en `docs/ops/google-oauth.md` (sin secretos): crear proyecto en Google
    Cloud; configurar OAuth consent screen (tipo externo/interno, scopes `openid email profile`);
    crear OAuth Client ID tipo **Web**; autorizar redirect URIs **exactas**:
    dev `http://localhost:3000/api/auth/google/callback` y prod
    `https://<dominio-de-prod>/api/auth/google/callback` (sin barra final, sin wildcard); cargar
    `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` en dev y prod (nunca en repo); publicar la app o agregar
    test users mientras esté en testing; rotar el secreto si se filtra.
40. **AC-DEV-2** Síntomas y resolución documentados: `redirect_uri_mismatch`, `invalid_client`,
    consent screen en testing sin test user, y cómo verificar que el callback usa la URI registrada.
    Smoke manual de dev y prod después de configurar (login y link).

### AC-TEST — Testing y segundo eje

41. **AC-TEST-1** Niveles: OAuth callback, linking/reemplazo, identidades, recuperación por método y
    unlink = **nivel 3** (happy + rechazos + recovery de fallo parcial: TX, timeout del token endpoint,
    correo que falla); UI = nivel 2.
42. **AC-TEST-2** Tests de seguridad obligatorios: state/nonce mismatch, alg `none`, `aud`/`iss`
    inválidos, `exp` vencido, `email_verified` falso, replay de code, open redirect, login-CSRF en
    intent=link, unlink como único método, y queue de identidad concurrente.
43. **AC-TEST-3** Segundo eje: **concurrencia** en BD real (callbacks simultáneos ⇒ 1 cuenta/identidad);
    **contrato externo** con fixtures de ID token/JWKS y verificación de claims; **tiempo** con reloj
    congelado para state/nonce (10 min) y tokens (30 min); **invariante de auth** (cuenta activa
    siempre con ≥1 método; un `sub` ⇒ una identidad).
44. **AC-TEST-4** Mutation testing sobre verificación de state/nonce/PKCE y la decisión de linking si
    Stryker está configurado; si no, `verify` ofrece el setup una vez sin bloquear.
45. **AC-TEST-5** Tests de migración up/down (incluido el aborto del rollback con cuentas solo-Google) y
    ausencia de llamadas reales a Google (HTTP mockeado). Ningún assert existente se relaja.

## Fuera de alcance (explícito)

- Rate limit compartido/multi-réplica (C-3 → deuda de **Hardening**), proveedores distintos de Google,
  refresh tokens y APIs de
  Google, 2FA/passkeys, migración masiva de usuarios existentes.
- Cambios a `getSession`, cookie o TTL de sesión (los de `specs/acceso` quedan).
- Las pantallas de proveedores (ver `specs/admin-proveedores`).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314


📚 Referencias cargadas: `nextjs-reference/SKILL.md`, `backend-reference/SKILL.md`,
`database/SKILL.md`, `error-contract/SKILL.md`, `frontend-reference/SKILL.md`.

Aprobado por dev: 2026-12-12 sha256:a0e584db76b3
