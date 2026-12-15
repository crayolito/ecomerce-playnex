# Spec — Cuenta del cliente + verificación de correo + recuperación

> Feature: `cuenta` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03
> Fuente: `specs/cuenta/explore.md` + decisiones cerradas del DEV + repo (`db/migrations/`, `src/lib/**`).
> **Aprobación DEV: APROBADA (2026-12-08).** El DEV dio instrucción explícita de ejecutar el ciclo completo («hacelo todo vos»); el sello `sdd-gate approve` lo corrió el agente por esa autorización, no por iniciativa propia.
> **Fase:** apply en el worktree `playnex-cuenta` (rama `feat/cuenta-app`). Artefactos en `specs/cuenta/`; código de app según `## Paths en scope`.
>
> **Enmienda 4 (2026-12-08) — PARTE D, transporte de auth:** **`V-auth` es la PRIMERA unidad de apply** de esta feature: `loginAction`, `logoutAction` y `registerAction` (Server Actions) sobre `login()` de Acceso y la lógica de registro de V6, con el contrato de acción `{ ok: true, … }` / `{ ok: false, error: { code, correlationId, fields? } }` de `specs/acceso`, cookie de sesión y cableado de `login-form`/`register-form` existentes (AC-A1…A11, §Dependencias, D16). **Acceso queda CERRADO**: su transporte de auth no se reabre ahí. **`logout` no existía** (ni use case dedicado ni UI). **Admin (`requireAdmin`) y toda la UI de sesión dependen de `V-auth`**: sin ella nadie inicia sesión, ni siquiera el admin.
>
> **Enmienda 3 (2026-12-08):** las rutas con token (`/verificar-correo`, `/recuperar-contrasena` — el reset vive ahí) se agregan al **matcher del `src/proxy.ts` de Storefront** como dependencia; Cuenta **no** crea otro mecanismo de headers (AC-S6, §Dependencias). `/cuenta/*` mantiene `force-dynamic` + `no-store` propios.
>
> **Enmienda 2 (2026-12-08):** WhatsApp **no** es canal de soporte (solo contacto de reembolso del invitado, ver `Q-REFUND-GUEST-CONTACT` en `specs/entrega-chat`); “crear ticket” fuera de alcance; recarga/2FA/avatar se retiran de la UI; la billetera consume `WalletDTO` (`balance` string + `ledger[]`). Ver E1/E2.
>
> **Enmienda ciclo 2 (2026-12-10) — SOLO SPECS, sello PENDIENTE.** Reabre la spec archivada `specs/_done/cuenta` para alinear dependencias ya cerradas en `main` y reflejar el estado real de pruebas:
> 1. **U9 giftcards DESBLOQUEADA**: el contrato real de Entrega ya está en `main` (`flattenForView` en `src/features/entrega/domain/content-envelope.ts`; `canRevealOrderContent` en `src/features/entrega/domain/access-policy.ts`). Se reconcilian AC-P5/P6/P6b con las firmas y columnas reales.
> 2. **U11 soporte-garantías** alineada al contrato final de `requestRefund` **por ítem** (`src/features/payments/lib/request-refund.ts`): `conversationId` + `orderItemId`, `REFUND_ORDER_NOT_RELEASED` 409 con copy genérico y sin monto/destino del cliente. Ver AC-P8.
> 3. **Correos de reembolso (outbox `jobs`) — gap cross-spec.** El productor existe (`src/features/payments/lib/refund-notification.ts`), pero **no** hay consumidor ni plantilla `pagos.refund_state`. Propuesta de unidad + dueño + AC en §«Ciclo 2 — Correos de reembolso» (**DECISIÓN DEV**).
> 4. **Email verificado para Storefront**: se resuelve del lado de Storefront leyendo `emailVerified` del read-model de Cuenta, no de Acceso (decisión sellada de Acceso intacta). Enmienda corta en `specs/storefront` (D8 y AC-SF-21), fuera de este archivo.
> 5. **AC-S6 / AC-V6 (headers de rutas con token)**: estado real reflejado — cubiertos por `tests/storefront/headers.test.ts` (HTML y RSC de `/verificar-correo` y `/recuperar-contrasena`, matcher y control negativo).
>
> Sello: `Aprobado por dev: PENDIENTE` (esta sesión **no** sella). Los cambios de contrato de API/BD/migraciones quedan listados como DEUDA o DECISIÓN DEV; no se implementa código de app.
>
> **Enmienda 5 (2026-12-12, sesión de enmiendas; origen `specs/google-login`):** (a) la **recuperación distingue método** — template nuevo `cuenta.google_only` para cuentas sin `password_hash` (AC-R1/AC-R9/AC-E3); (b) **cambio de contraseña** con `password_hash NULL` ⇒ **`PASSWORD_NOT_SET`** y la UI ofrece crear contraseña por el flujo de recuperación (AC-P9); (c) `/cuenta/ajustes` lista los **métodos de acceso vinculados** (`contraseña` / `google` desde `user_identities`) con `LAST_AUTH_METHOD` al intentar desvincular el último, y el DTO de ajustes los expone por allowlist (AC-P9/AC-S2); (d) se agregan los codes `PASSWORD_NOT_SET` y `LAST_AUTH_METHOD`. La tabla `user_identities` y el `password_hash` nullable son migración de `specs/google-login`, no de esta spec. El sello `sha256:98a01f1861f9` queda invalidado; el re-sello es solo del DEV.

---

## Paths en scope

- `db/migrations/0010_cuenta.sql`
- `src/features/cuenta/**`
- `src/app/(cuenta)/**`
- `src/app/(auth)/register/page.tsx`
- `src/app/(auth)/login/page.tsx`
- `src/app/(auth)/verificar-correo/**`
- `src/app/(auth)/recuperar-contrasena/**`
- `src/app/api/account/**`
- `src/app/api/auth/password-reset/**`
- `src/lib/account/**`
- `src/lib/auth/actions/**` (nuevo — `loginAction` / `logoutAction` / `registerAction`, enmienda 4)
- `src/lib/net/**` (IP del cliente: **fuente única** `resolveClientIp`, enmienda 4)
- `src/lib/session/**` (sesión por cookie: `setSessionCookie`/`clearSessionCookie`/`readSessionCookie` consumidos por `V-auth`; y `revokeAllSessionsExcept` aditivo, D6)
- `src/features/auth-pages/**`
- `src/components/turnstile/**` (componente compartido `TurnstileWidget`; enmienda 2026-12-14)
- `src/lib/email/**` (consumo del puerto; **no** adapter real)
- `emails/cuenta/**`
- `tests/cuenta/**`
- `tests/checkout/**` (sentinel/contratos compartidos de Turnstile; enmienda 2026-12-14)
- `specs/cuenta/**`

> **Sin Route Handler nuevo de auth (enmienda 4):** el transporte es **Server Action**; no se crea `/api/auth/register` ni `/api/auth/login` en paralelo (un solo camino por operación). `src/app/api/auth/password-reset/**` se mantiene tal cual (V5).
> **`src/lib/auth/login.ts`, `src/lib/session/{cookie,cookie-options,create-session,get-session,revoke-session}.ts` NO se modifican**: `V-auth` los **consume** (Acceso cerrado). Solo es aditivo `revokeAllSessionsExcept` (D6) en `src/lib/session/revoke-all-sessions.ts`.

> `sdd.paths.json` **no** se edita en esta sesión. El gate igual dispara por `db/migrations/**`, `**/app/**/auth/**` y `**/features/auth/**`; en apply se agrega la señal `**/features/cuenta/**` (tarea de apply, no de esta spec).

## Dependencias — estado real verificado en repo (2026-12-08)

**Acceso (login / sesión / revocación): casos de uso EXISTEN; el transporte se asigna a Cuenta (`V-auth`, enmienda 4).** Verificado archivo:línea, no supuesto:

| Pieza | Archivo | Firma |
|---|---|---|
| Login (caso de uso) | `src/lib/auth/login.ts:48` | `login(input: LoginInput, deps?: LoginDeps): Promise<LoginResult>` |
| Hash | `src/lib/auth/password.ts:6,10` | `hashPassword(plain): Promise<string>`, `verifyPassword(plain, hash): Promise<boolean>` (Argon2id) |
| Crear sesión | `src/lib/session/create-session.ts:9` | `createSession(input)` (inserta `sessions` + payload de cookie) |
| Leer sesión | `src/lib/session/get-session.ts:29` | `getSession(deps?): Promise<SessionDTO \| null>` |
| Revocar una sesión | `src/lib/session/revoke-session.ts:8` | `revokeSession({ plaintext \| sessionId, client?, clock? }): Promise<number>` |
| Revocar todo | `src/lib/session/revoke-all-sessions.ts:7` | `revokeAllSessions(userId)` |
| Revocar “excepto la actual” | **NO EXISTE** | Se agrega en esta feature (D6) en el mismo archivo |
| **Logout (use case / UI / acción)** | **NO EXISTE** | Lo agrega `V-auth` (enmienda 4): revoca la sesión actual + limpia cookie |
| IP del cliente | `src/lib/net/client-ip.ts` (**commiteado en esta rama** `feat/cuenta-app` en `102aae5`; fuente única) | `resolveClientIp({ headers }, TRUST_PROXY_HOPS?) → string \| null` |

- **Acceso queda CERRADO (enmienda 4).** `specs/acceso/archive.md` declaró la deuda “Transporte HTTP / UI de login no cableado”; el DEV la **asigna a Cuenta** como `V-auth`. No se reabre `specs/acceso` ni se editan sus artefactos.
- **Estado real:** `src/app/api/auth/` **NO EXISTE** (verificado: `src/app/api/` solo tiene `cron/`, `internal/`, `webhooks/`); no hay Route Handler ni Server Action de login/registro; `/login` y `/register` son **UI mock** (`src/features/auth-pages/**`, `src/app/(auth)/{login,register}/page.tsx`) con `onSubmit` que solo hace `preventDefault()`.
- **Dependencia del transporte:** `V-auth` requiere `src/lib/net/client-ip.ts` **commiteado**; ya está en esta rama (`feat/cuenta-app`, `102aae5`). `U0.11` solo verifica que siga versionado (no se duplica el parser de `x-forwarded-for`).
- **`V-auth` es la primera unidad de apply y bloquea TODO el login:** sin ella no hay forma de autenticarse en la app, **ni siquiera el admin** (`requireAdmin` en `src/features/admin/data/admin-mutation.ts:73` y `src/features/entrega/actions/run-admin-action.ts:75` depende de una sesión que solo se crea por `loginAction`). Toda la UI de sesión (topbar/estado de cuenta, `/cuenta/*`, `/login`, `/register`, logout) depende de la misma unidad.
- Lo único que **falta y es de esta feature** en sesiones es `revokeAllSessionsExcept(userId, currentSessionId)` (`src/lib/session/**` está en scope).


**Antifraude (puerto de borde): EXISTE. Esta fase lo consume, no lo reescribe.**

| Pieza | Archivo | Firma |
|---|---|---|
| Registro | `src/features/antifraud/application/assert-registration-allowed.ts` | `assertRegistrationAllowed(db, {email, ip, fingerprintHeader?, now?}) → {fingerprintHash}` |
| Observación post-INSERT | misma | `recordRegistrationFacts(db, {userId, ip, fingerprintHash})` |
| Login | `src/features/antifraud/application/assert-login-allowed.ts` | `assertLoginAllowed(db, {userId, ip, fingerprintHeader?})` |

- Ambos lanzan error de dominio (deny tipado vía `runEdge`) cuando bloquean; **no** devuelven boolean. En apply se propaga como el código que ya mapea Antifraude (no se inventa uno nuevo).
- `assertLoginAllowed` **no** revalida dominio ni tope de IP; sí IP en lista + fingerprint.

**Entrega (revelado de contenido):** `canRevealOrderContent(order, viewer)` vive en `src/features/entrega/domain/access-policy.ts` (planificado en `specs/entrega-chat`, U2/U8). Cuenta **lo importa**, no reimplementa el filtro (V9).

**Storefront (headers de rutas con token) — enmienda 3:** `/verificar-correo` y `/recuperar-contrasena` (donde vive el reset) se agregan al matcher del **único** `src/proxy.ts` de Storefront (`/verificar-correo/:path*`, `/recuperar-contrasena/:path*`), que emite `Cache-Control: no-store` + `Referrer-Policy: no-referrer` en HTML y RSC (AC-SF-18 de `specs/storefront`). **Cuenta no crea otro mecanismo** (ni `middleware.ts`, ni `headers()` en `next.config.ts`) y verifica que su página no pise esos headers. **Tensión declarada:** estas rutas llevan el token en **query string** (el link del correo), a diferencia del token-en-segmento de `/pedido`; se compensa con `no-referrer`, matcher propio y prohibición de loguear el query string (AC-S6).

---

## Problema

`specs/acceso` dejó fuera verificación de correo, recuperación de contraseña y el endpoint de cambio de contraseña que dispara `revokeAllSessions`. `specs/checkout` arrastra `EMAIL_NOT_VERIFIED` y el vínculo de pedidos de invitado. Y las 6 rutas `/cuenta/*` son mock: no validan sesión, no leen BD, permiten “recargar saldo” y muestran tickets/avatares ficticios.

Sin esta feature una cuenta no tiene ciclo de vida (no puede verificar su correo, no puede recuperar su contraseña, no puede cambiar la clave revocando las demás sesiones), el invitado que compró nunca puede reclamar sus pedidos y la cuenta muestra datos falsos.

---

## Outcomes

1. Un usuario verifica su correo con un token de un solo uso; `users.email_verified_at` queda seteado una sola vez.
2. Un usuario recupera su contraseña sin filtrar si la cuenta existe; al completar, **todas** las sesiones se revocan y se crea una nueva.
3. Un usuario cambia su contraseña desde `/cuenta/ajustes`; las **otras** sesiones se revocan y la actual sobrevive.
4. El invitado con correo verificado **vincula** sus pedidos usando el mecanismo de Checkout (no uno nuevo).
5. `/cuenta/*` lee datos reales del usuario autenticado, con IDOR/BOLA cerrado, DTO allowlist y `no-store`.
6. La billetera es **solo lectura** (saldo + ledger BOB) y la UI consume el `WalletDTO` (`balance` string + `ledger[]`). **Fuera del alcance de UI:** recarga, 2FA y avatar (se retiran los mocks; no se construyen). En `/cuenta/*` **no** hay canal WhatsApp: el WhatsApp aparece únicamente como dato de contacto del reembolso del invitado (capturado en la solicitud de Entrega-Chat) y como contacto del admin en `/pedido` y `/soporte`.
7. Todo error sale por error-contract RFC 9457 con `code` + `correlationId`; ningún token ni código se loguea.

---

## Decisiones (cerradas + delegadas, con justificación)

| # | Tema | Decisión | Por qué |
|---|---|---|---|
| D1 | ¿Login sin verificar? | **Permitido.** El login no bloquea por `email_verified_at`; la cuenta muestra banner persistente “Verificá tu correo” con reenvío | `specs/acceso` ya cerró que `email_verified_at` **no** entra en el fail-closed (AC-S4.4) ni bloquea login (AC-S5.6). Bloquear ahora rompería un contrato sellado; con Gmail SMTP como vendor (riesgo de entregabilidad) el banner + reenvío evita cuentas atrapadas. La verificación gatea **solo** el vínculo de pedidos de invitado, que es donde hay dinero |
| D2 | Cambio de correo | **DIFERIDO #1** (no entra en este ciclo) | Requiere sub-flujo propio: verificar el correo nuevo con propósito `change_email`, confirmación en ambos correos, y decidir qué pasa con pedidos ya vinculados al correo viejo. Infla una feature ya grande y toca el mismo invariante que el vínculo de invitado. Entra cuando el DEV lo pida |
| D3 | ¿Qué es “giftcards”? | **Contenido digital entregado** (códigos/claves) de ítems `own_stock` / `provider_code` / `provider_topup` ya entregados | Es el único contenido real que la tienda produce. Se lee de `deliveries.content_enc` vía el aplanado allowlist de Entrega (`flattenForView`), **nunca** el blob. Estado “usada” no existe en BD hoy → la UI muestra el estado derivado de la entrega, no inventa un flag |
| D4 | Registro | **Entra en este ciclo** (caso de uso server + cableado de `/register`) | Es el disparador natural de la verificación para cuentas nuevas (sin registro, `email_verify` solo aplicaría a usuarios preexistentes). Reusa primitivas de Acceso; **no** reabre la decisión de sesión |
| D5 | Reset de contraseña | Consume token → `revokeAllSessions(userId)` → **crea sesión nueva** y setea cookie | El usuario acaba de probar control del correo; forzar un login extra no aporta seguridad y empeora la UX. Revocar todo antes de crear garantiza que ningún token viejo sobreviva |
| D6 | Cambio de contraseña (ajustes) | Revoca **todas menos la actual** (`revokeAllSessionsExcept(userId, currentSessionId)`) | El pedido DEV dice “revoca otras sesiones”. Expulsar al usuario de la sesión en la que está escribiendo sería hostil y no está pedido |
| D7 | Tokens | Tabla nueva `user_tokens` en `0010` (no se reusa `sessions`) | `sessions` es autenticación; los tokens de un solo uso tienen otro ciclo (propósito, expiración corta, consumo). Mezclarlos rompería `getSession` y los grants de `0002` |
| D8 | Longitud de contraseña | **Mínimo 8, máximo 128**, sin reglas de composición | NIST: longitud mínima y permitir frases largas; no exigir símbolos/mayúsculas. Aplica a registro, reset y cambio |
| D9 | Envío de correo | **Post-commit**, nunca dentro de la TX de BD | Regla innegociable #1. La TX inserta el token y commitea; el envío ocurre después (directo por el puerto o encolado en `jobs` — RECONCILIAR con Checkout) |
| D10 | ¿Registro crea sesión? | **No.** Registro responde `{ ok: true }` genérico (equivalente funcional del `202` del contrato HTTP: misma respuesta en ambas ramas y sin cookie) y el usuario inicia sesión después | Con anti-enumeración (AC-G2) una respuesta idéntica **no puede** entregar una cookie sólo en la rama “cuenta nueva”: el cliente no podría distinguir y quedaría un login fantasma. Sin cookie, ambas ramas son indistinguibles. D1 permite loguearse sin verificar, así que la UX no se rompe. No toca la política de sesión de Acceso |
| **D16** | Transporte de auth (enmienda 4) | **`V-auth` en Cuenta, PRIMERA unidad de apply**: `loginAction`, `logoutAction` y `registerAction` (Server Actions) sobre `login()` de Acceso y la lógica de registro de V6, con el contrato de acción `{ ok: true, … }` / `{ ok: false, error: { code, correlationId, fields? } }`, cookie de sesión, IP **solo** desde `src/lib/net/client-ip.ts` y cableado de `login-form`/`register-form`. `logout` es **nuevo** (no existía). Acceso queda **CERRADO** (`specs/acceso` y `login()`/cookie no se editan) | `login()` está implementado y testeado pero **sin transporte público**: la app no puede iniciar sesión, **ni el admin** (`requireAdmin` depende de la sesión). Cuenta ya es dueña de la sesión de cookie (D5) y del registro (D4); partir el transporte entre dos fases produce dos implementaciones del mismo camino. La IP no se resuelve con `x-forwarded-for` ad-hoc: hay un módulo único y fail-closed (`TRUST_PROXY_HOPS`) |
| **D17** | `registerAction` y el `202` (decisiones DEV 2026-12-08) | **`registerAction` es Server Action; la equivalencia observable del `202` queda ACEPTADA** (misma respuesta `{ ok: true }` en ambas ramas, sin cookie; no se exige `202` literal ni se abre Route Handler paralelo) | Un solo transporte por operación; la Action no emite status HTTP y forzar un Route Handler produciría dos caminos o dejaría el form fuera de contrato |
| **D18** | `Q-ACCESO-LOGIN-HOOK` (decisiones DEV 2026-12-08) | **ACEPTADO tal como está:** pre-chequeo `assertLoginAllowed({userId:null})` antes de credenciales + chequeo por usuario antes de escribir la cookie; `login()` y Acceso no se editan | Acceso cerrado; el hook por usuario necesita `userId`, que solo existe post-`login()` |
| **D19** | Anti-enumeración del registro (decisiones DEV 2026-12-08) | **Nuevo AC-A11:** el registro no filtra existencia del correo por tiempo ni efectos observables; ambas ramas ejecutan el mismo trabajo (Argon2 con hash señuelo si el correo existe) y el correo sale post-commit | Un `202` idéntico no basta si la rama existente hace menos trabajo (latencia observable) |
| **E1** | WhatsApp en `/cuenta` (enmienda 2) | **No hay canal WhatsApp en la UI de cuenta.** El WhatsApp solo existe como dato de contacto del reembolso del invitado (capturado en la solicitud de Entrega-Chat, E.164, visible solo en Admin ORD, purgado a 30 días) y como contacto del admin (`store_settings.support_whatsapp`) mostrado en `/pedido` y `/soporte` | Evita contradecir `Q-REFUND-GUEST-CONTACT` (decisión vinculante del DEV): el reembolso al invitado se coordina fuera del sistema y la spec solo registra estados. Un “canal WhatsApp de soporte” implicaría un flujo de mensajería que nadie especifica |
| **E2** | Recarga / 2FA / avatar / crear ticket (enmienda 2) | **Fuera del alcance de UI**: se retiran los mocks, no se construyen. La billetera consume `WalletDTO` (`balance` string + `ledger[]`); la creación de solicitudes es de Entrega-Chat | El pedido DEV recorta el alcance; los mocks actuales simulan capacidades sin backend (`account-mock.ts`) y confunden al usuario. Crear ticket es una mutación de Entrega-Chat, no de Cuenta |

---

## Scope (MoSCoW)

### Must

| Slice | Qué |
|---|---|
| **V-auth** (enmienda 4) | **Transporte de auth — PRIMERA unidad de apply.** Server Actions `loginAction`, `logoutAction`, `registerAction`: `login()` de Acceso + `assertLoginAllowed` **antes** de verificar credenciales y antes de crear la sesión; registro con la lógica de V6 (`assertRegistrationAllowed` **antes** de Argon2/INSERT, 202-equivalente sin auto-login); `logout` (revoca la sesión actual + limpia cookie, inexistente hasta ahora); cookie de sesión sobre `setSessionCookie`/`clearSessionCookie`; IP **solo** de `src/lib/net/client-ip.ts`; contrato de acción de `specs/acceso`; cableado de `login-form`/`register-form` |
| **V1** | Migración `0010_cuenta.sql` aditiva: `user_tokens` (propósito, hash, expiración, consumo, invalidación), índices, `purge_expired_user_tokens()`, grants |
| **V2** | Dominio de tokens: emitir (invalida el vigente previo), consumir (un solo uso, atómico), expirar; reusa `generateOpaqueToken`/`hashOpaqueToken` |
| **V3** | Puerto de correo: consumo de `TransactionalEmail` (no se define otro) + 2 plantillas (`verificar-correo`, `recuperar-contrasena`) sin token en logs |
| **V4** | **Verificación de correo**: emitir al registrarse, reenviar (rate limit), consumir; set de `email_verified_at` idempotente |
| **V5** | **Recuperación de contraseña**: solicitud siempre genérica + Turnstile; completar con token; `revokeAllSessions` + `assertLoginAllowed` + sesión nueva; Argon2id |
| **V6** | **Registro server**: `assertRegistrationAllowed` (Antifraude) → Turnstile + rate limit + Argon2 + emisión de verificación + `recordRegistrationFacts` post-commit; anti-enumeración; **sin** auto-login |
| **V7** | `/cuenta` shell real: guard de sesión, layout sin mocks, resumen con estado de correo |
| **V8** | `/cuenta/ordenes`: órdenes propias paginadas + estado; bloque de vínculo de invitado con `Link` de Checkout y `EMAIL_NOT_VERIFIED` |
| **V9** | `/cuenta/giftcards`: contenido entregado del dueño; listado **sin** contenido; reveal on demand server-side autorizado con `canRevealOrderContent` de Entrega (sin filtro propio); `no-store` |
| **V10** | `/cuenta/billetera`: saldo BOB + ledger solo lectura paginado, consumiendo el `WalletDTO` (`balance` **string** + `ledger[]`); **se elimina la recarga** de la UI |
| **V11** | `/cuenta/soporte-garantias`: conversaciones propias (`conversations.user_id`) que abren la solicitud de Entrega; se elimina el mock de tickets y el **canal** WhatsApp (el WhatsApp **no** es canal de soporte: solo es contacto de reembolso del invitado, purgado a 30 días, y contacto del admin en `/pedido` y `/soporte`). **Enmienda 6 de Entrega-Chat (2026-12-10):** una solicitud `cerrada` muestra el aviso "Solicitud cerrada" **sin** acciones habilitadas y sin reapertura — la pantalla refleja el estado y `closed_by` que expone el lector de Entrega-Chat, no inventa estados (AC-C18 del owner) |
| **V12** | `/cuenta/ajustes`: nombre, teléfono, cambio de contraseña (revoca otras), correo solo lectura + verificar/reenviar; **se retiran de la UI** avatar, país y 2FA |
| **V13** | Seguridad transversal: IDOR por objeto en cada lectura, DTO allowlist, rate limits, logging de seguridad sin secretos, `no-store` |
| **V14** | Tests nivel 3 + segundo eje + **mutation** en tokens (emisión/consumo/expiración) y revocación de sesiones |

### Should

- Inbox de cuenta con contador de órdenes pendientes derivado (sin queries N+1).
- Mensaje de estado de correo en `/cuenta` (verificado / pendiente) con CTA de reenvío.
- Enlace directo de cada orden al detalle de Entrega (`/pedido/[id]`) cuando el pedido es propio.

### Could

- “Reenviar verificación” desde `/login` post-intento sobre cuenta no verificada (sin filtrar existencia).
- Job de purga periódica de tokens (hoy función invocable; el cron es de ops).

### Won't (explícito)

- Cambio de correo (diferido #1).
- Migrar Gmail SMTP → proveedor transaccional (diferido #2); el adaptador Gmail **sí** entra en apply.
- Recarga de billetera / depósitos / cualquier mutación de saldo. La UI **solo lee** `WalletDTO` (`balance` string + `ledger[]`); la recarga se retira de la UI.
- **Crear ticket**: fuera de alcance. La creación de solicitudes/reembolsos es de Entrega-Chat (`/cuenta/soporte-garantias`); `/cuenta` solo lista y abre lo existente.
- **Retirar de la UI** (no se construyen): recarga, avatar, 2FA, país y WhatsApp como canal en `/cuenta/*`.
- Implementar el chat o el vínculo de pedidos de invitado (se reusan).
- Editar `schema.sql`, specs vecinas, `.cursor/`, Dokploy.
- `sdd-gate approve` / `sdd-apply` por el agente.

---

## Criterios de aceptación

### V-auth — Transporte de auth (Must, **primera unidad de apply** — enmienda 4)

1. **AC-A1** Existen `src/lib/auth/actions/{login,logout,register}.ts` con `"use server"` y son el **único** transporte de login/logout/registro: no se crea `src/app/api/auth/login` ni `/api/auth/register` (un camino por operación). Ninguna Server Action expone secretos al cliente; solo se importan desde `login-form.tsx` / `register-form.tsx`.
2. **AC-A2** `loginAction` delega en `login()` de Acceso (no reimplementa credenciales) y devuelve el contrato de acción de `specs/acceso`: `{ ok: true }` o `{ ok: false, error: { code, correlationId, fields? } }` con los `code`s de Acceso (`INVALID_CREDENTIALS`, `RATE_LIMITED`, `VALIDATION_FAILED`) + `ACCESS_NOT_ALLOWED` del borde. La cookie se escribe **solo** en la rama `ok` con `setSessionCookie(plaintext)` post-commit (jamás con un `setCookie` fabricado).
3. **AC-A3** **IP: fuente única `src/lib/net/client-ip.ts`.** Las acciones resuelven IP con `resolveClientIp({ headers: await headers() })`; **prohibido** leer `x-forwarded-for` directamente en `src/lib/auth/actions/**` o `src/features/auth-pages/**` (assert estático en test). `TRUST_PROXY_HOPS` ausente/inválido ⇒ IP `null` (**fail-closed**, sin confiar en el extremo izquierdo spoofeable). El módulo ya está **commiteado en esta rama** (`feat/cuenta-app`, `102aae5`); U0.11 solo verifica que siga versionado.
4. **AC-A4** **Borde de Antifraude antes de verificar credenciales:** `loginAction` llama `assertLoginAllowed(db, { userId: null, ip, fingerprintHeader })` **antes** de `login()` (IP en lista + fingerprint requerido, fail-closed si las settings no se pueden leer). Un deny se propaga como `ACCESS_NOT_ALLOWED` (403) y **nunca** como `INVALID_CREDENTIALS` (no lo disfraza de credencial inválida). El chequeo por usuario del mismo puerto (tope de multi-cuenta por fingerprint) corre **después** de `login()` y **antes** de escribir la cookie: si deniega, se revoca la sesión recién creada (`revokeSession({plaintext})`), **no** se escribe cookie y la respuesta es `ACCESS_NOT_ALLOWED`. No se modifica `login()` (Acceso cerrado): el hook por usuario se cubre con este orden.
5. **AC-A5** **Logout nuevo (no existía):** `logoutAction` lee la cookie (`readSessionCookie()`), revoca esa sesión (`revokeSession({ plaintext })`), limpia la cookie (`clearSessionCookie()`) y responde `{ ok: true }`. Sin cookie ⇒ `{ ok: true }` idempotente, sin error ni escritura. Tras el logout, la cookie revocada **no autentica** en el siguiente request (`getSession()` ⇒ `null`).
6. **AC-A6** **Registro sin auto-login y sin enumeración:** `registerAction` ejecuta la lógica de V6 (AC-G1…G8) y responde `{ ok: true }` **idéntico** en alta nueva y correo existente, **sin cookie** y sin `userId`. **Equivalencia observable del `202` — ACEPTADA por el DEV (2026-12-08):** una Server Action no emite status HTTP; se preserva el `202` como equivalente observable (misma respuesta `{ ok: true }` en ambas ramas, sin cookie, sin filtrar existencia). No se exige `202` literal ni se abre un Route Handler paralelo (un solo camino por operación; design §2bis.5). `assertRegistrationAllowed` corre **antes** de Argon2 y del `INSERT`; deny ⇒ `ACCESS_NOT_ALLOWED` sin usuario/token/correo. `recordRegistrationFacts` post-commit.
7. **AC-A7** **Anti-enumeración uniforme:** login responde `INVALID_CREDENTIALS` a email inexistente / suspendido / anonimizado / borrado / password incorrecta (mismo `code`, sin `fields`, sin `detail` que distinga); registro responde igual en ambas ramas; ningún mensaje incluye email, `userId` ni nombres de tabla. Ningún log de las acciones contiene `password`, `token` ni email completo.
8. **AC-A8** **Formularios cableados:** `src/features/auth-pages/components/login-form.tsx` y `register-form.tsx` invocan las acciones (pending/disabled durante el envío; `fields` del error se mapean a errores inline; `RATE_LIMITED` muestra espera; error genérico en el resto). Se elimina el `onSubmit` que solo hacía `preventDefault()` ("frontera prototipo: sin red / sin Server Action de auth"). El botón de Google/OAuth sigue **fuera de alcance**.
9. **AC-A9** **`V-auth` bloquea todo el login, incluido Admin:** se declara que `requireAdmin` (`src/features/admin/data/admin-mutation.ts:73`, `src/features/entrega/actions/run-admin-action.ts:75`) y toda la UI de sesión (`/cuenta/*`, `/login`, `/register`, logout, estado de sesión del storefront) dependen de `V-auth`. Sin `V-auth` no hay sesión que crear: el admin tampoco puede entrar. Prohibido un bypass temporal (cookie/seed/`role` fijo) para “destrabar” Admin.
10. **AC-A10** **Tests:** `tests/cuenta/auth-actions.test.ts` (nivel 3 gated PG): login ok escribe cookie y error nunca; deny pre-lookup ⇒ `ACCESS_NOT_ALLOWED` sin sesión creada; deny por usuario ⇒ sesión revocada y sin cookie; logout idempotente e invalida; registro respuesta idéntica en ambas ramas **sin cookie**; IP: `x-forwarded-for` spoofeado en el extremo izquierdo se ignora y sin hops confiables ⇒ `null`; assert estático de que no hay lectura directa de `x-forwarded-for` en `src/lib/auth/actions/**`; contrato de acción (code/status-equivalente) compartido con `specs/acceso`.
11. **AC-A11** **Anti-enumeración temporal/observable (registro):** el registro no filtra la existencia del correo por tiempo ni por efectos observables. Ambas ramas ejecutan el mismo trabajo: Zod → rate limit → Turnstile → `assertRegistrationAllowed` → `hashPassword` (en la rama de correo existente se hashea un **hash señuelo** fijo para gastar el mismo CPU Argon2id) → TX con la misma forma (INSERT condicionado o rama genérica) → COMMIT → `recordRegistrationFacts` → envío de correo **post-commit** (verificación en alta nueva; aviso de cuenta existente en la rama existente). El test demuestra la **misma estructura de ejecución** en ambas ramas (mismo orden y mismo número de pasos observables: `hashPassword` invocado, envío después del commit, misma respuesta `{ ok: true }`), sin medir tiempos exactos.

### V1 — Migración `0010` (Must)

1. **AC-M1** `db/migrations/0010_cuenta.sql` es **aditiva**: crea `user_tokens`; **no** modifica `0001`/`0002` ni `schema.sql`. Aplica y revierte limpio en `playnex_test` (gated).
2. **AC-M2** `user_tokens` tiene: `id uuidv7 PK`, `user_id uuid NOT NULL REFERENCES users(id)`, `purpose text CHECK IN ('email_verify','password_reset')`, `token_hash bytea NOT NULL UNIQUE`, `expires_at timestamptz NOT NULL`, `consumed_at timestamptz`, `invalidated_at timestamptz`, `created_at timestamptz NOT NULL DEFAULT now()`; `CHECK (consumed_at IS NULL OR invalidated_at IS NULL)`.
3. **AC-M3** Índice parcial `UNIQUE (user_id, purpose) WHERE consumed_at IS NULL AND invalidated_at IS NULL` (un token vigente por usuario y propósito).
4. **AC-M4** `purge_expired_user_tokens()` `SECURITY DEFINER` con `search_path=public`: borra consumidos > 90 días, invalidados > 30 días y vencidos-sin-usar > 30 días. `REVOKE ALL ... FROM PUBLIC`; rol app con `SELECT/INSERT/UPDATE` y **sin** `DELETE` sobre `user_tokens`; `GRANT EXECUTE` de la purga (patrón `0002`).
5. **AC-M5** `down` idempotente: `DROP FUNCTION IF EXISTS` + `DROP TABLE IF EXISTS`. Sin `DROP` de tablas preexistentes.

### V2 — Dominio de tokens (Must)

6. **AC-T1** Emisión: 32 bytes CSPRNG vía `generateOpaqueToken()`; en BD **solo** `hashOpaqueToken(plaintext)`; el plaintext **nunca** se persiste ni se loguea.
7. **AC-T2** Emisión invalida el token vigente previo del mismo `(user_id, purpose)` en la **misma TX** (`invalidated_at = now()`), luego inserta el nuevo; el índice de AC-M3 nunca se viola.
8. **AC-T3** Consumo atómico: `UPDATE ... SET consumed_at = now() WHERE token_hash = $1 AND purpose = $2 AND consumed_at IS NULL AND invalidated_at IS NULL AND expires_at > now() RETURNING user_id`. 0 filas ⇒ token inválido (mismo código para inexistente/vencido/usado/invalidado).
9. **AC-T4** TTL: `email_verify` = **24 h**; `password_reset` = **30 min**. Reloj inyectable para tests de borde.
10. **AC-T5** Usuario `deleted_at NOT NULL`, `anonymized_at NOT NULL` o `status <> 'active'` ⇒ **no** se emite token y el endpoint responde genérico (no se filtra el estado de la cuenta).
11. **AC-T6** Mutation: matar mutantes en las guardas de estado (`consumed_at`, `invalidated_at`, `expires_at`) y en el `purpose`.

### V3 — Puerto de correo (Must)

12. **AC-E1** El envío usa el puerto **`TransactionalEmail`** de Checkout; esta feature **no** define un segundo puerto. Si la firma no cubre plantillas con variables ⇒ se marca **RECONCILIAR** en `design.md` y se adapta en apply (no se inventa).
13. **AC-E2** El envío ocurre **después del commit** de la TX que creó el token. Ninguna llamada al proveedor dentro de una TX de BD.
14. **AC-E3** Plantillas `emails/cuenta/verificar-correo.tsx` y `emails/cuenta/recuperar-contrasena.tsx`: link absoluto desde `NEXT_PUBLIC_APP_URL`, sin token en subject/preview, `Referrer-Policy: no-referrer` en la página destino. **Enmienda 2026-12-12:** se suma **`emails/cuenta/google-only.tsx`** (id `cuenta.google_only`) con el mismo contrato de link/headers y la advertencia de que la cuenta usa Google; el selector de plantilla es AC-R9.
15. **AC-E4** Fallo de envío: no rompe la respuesta ni borra el token; queda log de seguridad sin token y el usuario puede reenviar (sujeto a rate limit).

### V4 — Verificación de correo (Must)

16. **AC-V1** Al registrarse (V6) se emite token `email_verify` y se envía el correo post-commit.
17. **AC-V2** Reenvío `POST /api/account/email-verification/resend`: requiere sesión; usa el correo del **usuario de la sesión** (no un email del body); rate limit (ver tabla); respuesta genérica `{ ok: true }`.
18. **AC-V3** Consumo `POST /api/account/email-verification/confirm` con `{ token }`: **POST**, no GET (un GET lo consumiría un escáner de correo o el prefetch del navegador). En éxito: `UPDATE users SET email_verified_at = now() WHERE id = $1 AND email_verified_at IS NULL`, en la **misma TX** del consumo.
19. **AC-V4** Idempotencia: si el usuario ya estaba verificado y presenta un token válido, responde éxito sin error y sin tocar `email_verified_at` (monotónico, nunca se limpia).
20. **AC-V5** Token inválido/vencido/usado/invalidado ⇒ **`TOKEN_INVALID`** (mismo code, sin distinguir), HTTP 422, sin revelar email ni estado.
21. **AC-V6** La página `/verificar-correo?token=…` es pública, `no-store`, `no-referrer` (headers del `src/proxy.ts` de Storefront, AC-S6); solo muestra el botón de confirmación; el `token` no se escribe en `localStorage` ni se loguea. **Estado ciclo 2:** la parte de headers está **probada** por `tests/storefront/headers.test.ts` (cubre `/verificar-correo?token=…` y `/verificar-correo/token` en HTML y RSC `?_rsc=`); el resto (página pública, confirmación en POST, token no persistido) sigue siendo de Cuenta.
22. **AC-V7** Verificado el correo, el banner desaparece y el bloque de vínculo de invitado en `/cuenta/ordenes` se habilita.
23. **AC-V8** Reenviar **invalida** el token anterior: el link del correo previo responde `TOKEN_INVALID` y sólo el último emitido sirve (índice `uq_user_tokens_one_pending`).

### V5 — Recuperación de contraseña (Must)

23. **AC-R1** `POST /api/auth/password-reset/request` con `{ email, turnstileToken }`: **siempre** responde `{ ok: true }` (200/202) — cuenta inexistente, suspendida, anonimizada o borrada → misma respuesta. **Enmienda 2026-12-12:** la cuenta **solo-Google** (`password_hash IS NULL`) **sí** es elegible y recibe token `password_reset` (sirve para **crear** contraseña, AC-R3); lo que cambia es el **template**, nunca la respuesta ni el status. Cuentas no elegibles (inexistente/suspendida/anonimizada/borrada) siguen sin token.
24. **AC-R2** Cloudflare Turnstile se verifica **server-side** (módulo Checkout `src/features/checkout/lib/turnstile/verify.ts` → `POST https://challenges.cloudflare.com/turnstile/v0/siteverify`) antes de cualquier query de cuenta; fallo / timeout / secret ausente ⇒ `CAPTCHA_FAILED`. Sin bypass. **Enmienda 2026-12-14:** nombres env canónicos fijados por `specs/checkout-turnstile` = `TURNSTILE_SITE_KEY` (cliente, runtime por prop) y `TURNSTILE_SECRET_KEY` (servidor); guard R5 de claves de prueba en producción; fail-closed sin widget si falta site key.
25. **AC-R3** `POST /api/auth/password-reset/complete` con `{ token, newPassword }`: valida política (D8); consume token (AC-T3); `UPDATE users SET password_hash = …`; `revokeAllSessions(userId)`; crea sesión nueva y setea cookie. Todo en **una TX** salvo el set-cookie (post-commit).
26. **AC-R4** Token inválido/vencido/usado ⇒ `TOKEN_INVALID` genérico. Contraseña que no cumple política ⇒ `PASSWORD_POLICY_VIOLATION` con `fields` (no revela nada de la cuenta).
27. **AC-R5** Tras completar, cualquier cookie de sesión previa del usuario deja de autenticar.
28. **AC-R6** Ningún log contiene `token`, `newPassword`, `password_hash` ni `email` completo (se loguea `userId` si existe y `correlationId`).
28b. **AC-R7** **`reset/complete` pasa por el puerto de borde de login antes de crear la sesión.** Dentro de la misma TX: consumir token → `UPDATE password_hash` → `revokeAllSessions` → `assertLoginAllowed(db, { userId, ip, fingerprintHeader })` (`src/features/antifraud/application/assert-login-allowed.ts:29`) → crear sesión → COMMIT → set-cookie post-commit. Un deny lanza `BusinessError(ACCESS_NOT_ALLOWED)` (403) y hace **rollback**: el token **no** se consume y la contraseña **no** cambia (el usuario reintenta; el deny es por IP/fingerprint y no filtra nada más). El set-cookie, como siempre, es post-commit.
28c. **AC-R8** El deny de Antifraude **no** se mezcla con el flujo anti-enumeración de AC-R1: la solicitud (`request`) nunca invoca el puerto de login (solo Turnstile + genérico); el puerto se consulta **solo** en `complete`, donde ya se prueba control del correo.
28d. **AC-R9 (recuperación según método — enmienda 2026-12-12)** El contenido del correo se elige por el método de la cuenta: con `password_hash IS NOT NULL` ⇒ template actual `recuperar-contrasena` (id `cuenta.password_reset`); con `password_hash IS NULL` ⇒ **`cuenta.google_only`**, que dice que la cuenta **usa Google**, incluye el botón de ingreso y, según D-G2 de `specs/google-login`, un enlace de un solo uso (30 min) para **crear** contraseña. Correo inexistente ⇒ no se envía nada. Test por rama y por contenido (no se le dice “restablecé tu contraseña” a una cuenta Google-only sin nombrar Google). La respuesta, el token y `complete` son los mismos (AC-R3): al completar, la cuenta queda con hash + verificación monotónica y el login por contraseña pasa a funcionar.

### V6 — Registro (Must)

29. **AC-G1** `registerAction` (Server Action, `src/lib/auth/actions/register.ts`) con `{ fullName, email, phone?, password, turnstileToken }`: Zod en servidor; Turnstile; rate limit; Argon2id (Acceso) en la misma frontera.
30. **AC-G2** Correo ya existente (activo) ⇒ **misma** respuesta `{ ok: true }` que un alta nueva; no se crea un segundo usuario ni se emite token para el existente, y se envía al titular un correo “tu cuenta ya existe / recuperá tu contraseña”. Nunca “este correo ya está registrado”.
31. **AC-G3** Registro exitoso: `INSERT users (role='customer')` + token `email_verify` + envío post-commit; `email_verified_at` queda `NULL`. **No** se crea sesión (D10): la respuesta es `{ ok: true }` genérica y el usuario inicia sesión después (D1 permite login sin verificar).
32. **AC-G4** Rate limit de registro por IP y por correo normalizado (tabla). Turnstile inválido ⇒ `CAPTCHA_FAILED` sin crear usuario.
33. **AC-G5** Mutación concurrente del mismo correo: el índice `uq_users_email_active` evita duplicados; el segundo request cae en la rama genérica (sin error 500).
34. **AC-G6** No se otorga `reseller` por registro (rol `customer`); no se acepta `role` del body (allowlist de campos).
35. **AC-G7** **Puerto de borde de Antifraude ANTES de Argon2/INSERT.** El registro llama `assertRegistrationAllowed(db, { email, ip, fingerprintHeader })` (`src/features/antifraud/application/assert-registration-allowed.ts:35`) **antes** de hashear la contraseña y antes del `INSERT`. Un deny (IP en lista, dominio descartable, tope por IP, tope/ausencia de fingerprint, settings ilegibles) se propaga tal cual: `ACCESS_NOT_ALLOWED` (403, un solo código, sin enumerar la regla; el motivo interno queda en `antifraud_events` — `edge-deny.ts:25-46,49-67`). **No** se crea usuario, **no** se emite token, **no** se envía correo. Un deny **no** es un fallo de validación: no se reescribe como `VALIDATION_FAILED`.
36. **AC-G8** **Observación post-commit.** Con el usuario ya creado (TX commiteada) se llama `recordRegistrationFacts(db, { userId, ip, fingerprintHash })` (`assert-registration-allowed.ts:81`) con el `fingerprintHash` que devolvió el puerto. Fuera de la TX del `INSERT`; su fallo se loguea y **no** revierte el registro ni se muestra al cliente. Sin `fingerprintHash` (toggle apagado y sin header) solo se registra la IP.

### V7–V12 — Páginas `/cuenta/*` (Must)

35. **AC-P1** Toda página bajo `/cuenta/*` exige sesión: `getSession() === null` ⇒ redirect a `/login?next=…` (navegación) o `UNAUTHENTICATED` (API). Nunca renderiza datos de otro usuario.
36. **AC-P2** `/cuenta` muestra: nombre, estado de correo (verificado/pendiente + CTA reenvío), saldo BOB (0 si no hay fila `wallets`), cantidad de órdenes y últimos movimientos. Sin datos mock.
37. **AC-P3** `/cuenta/ordenes` lista **solo** `orders.user_id = session.userId`, paginado (cursor por `created_at,id`), con `status` del pedido y estado por ítem según allowlist. `no-store`.
38. **AC-P4** Bloque de vínculo: si `email_verified_at IS NULL` ⇒ CTA deshabilitada con copy “Verificá tu correo para vincular pedidos”; si está verificado ⇒ invoca el **mecanismo `Link` de Checkout** (no un endpoint nuevo) y traduce `EMAIL_NOT_VERIFIED` a ese estado.
39. **AC-P5** `/cuenta/giftcards` lista **solo** entregas de ítems de pedidos del usuario (`orders.user_id = session.userId`), con `deliveries.status='delivered'` y `deliveries.content_enc IS NOT NULL`, y filtro por **`order_items.fulfillment_type IN ('own_stock','provider_code','provider_topup')`** (contenido digital). **Reconciliación ciclo 2 (el repo gana):** el filtro de tipo es `order_items.fulfillment_type`; `deliveries.source` es otra columna (`own_stock|provider|admin_manual`, `0001:501-515`) y **no** comparte los códigos de `fulfillment_type` (`0001:235`). La lista **no** incluye contenido: nunca se selecciona `deliveries.content_enc`.
40. **AC-P6** `POST /api/account/deliveries/[orderItemId]/content` devuelve el contenido aplanado por la allowlist de Entrega (≤ 50 filas, valor ≤ 2000 chars), **solo** si el `order_item` pertenece a un pedido del usuario; si no ⇒ `RESOURCE_NOT_FOUND` (404, sin filtrar existencia). `no-store`. Rate limit.
40b. **AC-P6b (reconciliado ciclo 2)** El control de acceso del reveal usa `canRevealOrderContent(resource, viewer)` de **Entrega** (`src/features/entrega/domain/access-policy.ts`, ya en `main`), **sin** un filtro propio de Cuenta. Firma real: `resource = OwnedResource { userId: string | null; accessTokenHash: Buffer | null }`; `viewer: SessionViewer` = `{ kind:'user'; userId: string; role:'customer'|'reseller'|'admin' } | { kind:'guest'; token: string | null } | { kind:'none' }` (`access-policy.ts:10-39`). En U9 siempre hay sesión, así que se pasa `{ kind:'user', userId: session.userId, role: session.role }` (**no** omitir `role`: la firma real lo exige; el boceto previo `{kind:'user', userId}` estaba incompleto). Cuenta no reimplementa la política ni consulta `orders.user_id` por su cuenta: si Entrega cambia la regla, Cuenta la hereda. **U9 desbloqueada:** `canRevealOrderContent` y `flattenForView` (`src/features/entrega/domain/content-envelope.ts`, export `flattenForView(content) → DeliveryField[]`, límites `VIEW_MAX_ROWS=50` / `VIEW_MAX_VALUE=2000`) ya existen en `main`; el reveal se cablea en apply sin filtro ad-hoc.
41. **AC-P7** `/cuenta/billetera` consume el `WalletDTO` (`balance` **string** formateado en servidor desde `numeric`, + `ledger[]` con `id`, `type`, `amount` string, `createdAt`, `ref`) paginado `id DESC`. **No** existe control de recarga ni mutación de saldo. Nunca se hace aritmética float en cliente.
42. **AC-P8 (reconciliado ciclo 2 — `requestRefund` por ítem)** `/cuenta/soporte-garantias` lista **solo** `conversations.user_id = session.userId` (paginado, `no-store`) **consumiendo el lector público de Entrega-Chat** (`listByUser`, hoy en `src/features/chat/data/conversations.ts:181-195`), sin duplicar la query en Cuenta. Cada conversación abre su detalle **en la superficie que define Entrega-Chat** (`/cuenta/soporte-garantias`, AC-C6/C15); Cuenta no inventa una ruta de detalle ni un contrato de query propio.
    - **Acción de reembolso = contrato final por ítem** (`src/features/payments/lib/request-refund.ts:129-299`): `requestRefund(db, { conversationId, orderId, orderItemId, reason, requestedByUserId, guestWhatsapp? }, orderRelease)`. El usuario **elige el ítem** (`orderItemId` obligatorio, botones tipados, AC-C15); `reason` ≤ 280 sin HTML; **nunca** manda monto ni destino (server-side). La acción del chat (`refund_request`, `PaymentRefundPort`) devuelve el mismo `refundId` si se repite sobre la misma conversación + ítem (idempotente, AC-R-02).
    - **Compuerta antifraude:** si Pagos responde `REFUND_ORDER_NOT_RELEASED` (409, `request-refund.ts:154-156`; pedido no liberado por antifraude o sin evaluación), la pantalla muestra un **copy genérico** —sin mencionar antifraude, retención, score ni revisión— y **no** crea nada (AC-R-24/AC-C10). Otros 409 del contrato (`REFUND_ITEM_ALREADY_ACTIVE`, `REFUND_EXCEEDS_ITEM_PAID`) y `REFUND_ITEM_NOT_IN_ORDER` (404) se mapean por su copy; el motivo interno de rechazo **nunca** se muestra (solo `audit_log`, Admin).
    - **Estado por ítem:** el texto simple `solicitado / aprobado / completado / rechazado` y el botón por ítem son **propiedad de Entrega-Chat** (AC-C15) y de `/pedido/[token]` (AC-SF-33 de Storefront). Cuenta **no** reimplementa el estado por ítem ni lo deriva de un `refund` suelto; si el DTO de la conversación solo expone el último refund, eso es un gap del **dueño Chat**, no de Cuenta (ver contradicción C-C2C-2 abajo).
    - Sin “crear ticket” propio ni canal WhatsApp en esta pantalla: el WhatsApp es solo dato de contacto del reembolso del invitado (Entrega-Chat, AC-C14), nunca un canal.
43. **AC-P9** `/cuenta/ajustes` permite editar `full_name` y `phone` (allowlist); correo es de **solo lectura** (D2); cambio de contraseña exige la actual (`CURRENT_PASSWORD_INVALID` si no coincide) y aplica D6; no hay avatar, país, 2FA ni desactivar cuenta. **Enmienda 2026-12-12:** con `password_hash IS NULL` (cuenta solo-Google) el cambio devuelve **`PASSWORD_NOT_SET`** (nunca `CURRENT_PASSWORD_INVALID`) y la UI explica “tu cuenta usa Google; creá una contraseña desde el correo de recuperación” con el enlace al flujo de AC-R9. La pantalla lista los **métodos vinculados** (`contraseña` si `password_hash IS NOT NULL`; `google` por filas de `user_identities`) y permite vincular/desvincular con confirmación (el flujo OAuth es de `specs/google-login`); desvincular el **último** método ⇒ `LAST_AUTH_METHOD` (409) sin tocar datos, y un fallo no borra la sesión ni muestra internos.
44. **AC-P10** Se **retiran de la UI** de cuenta: `twoFactorEnabled`, sección Avatar/presets/upload, `<select>` de país, el bloque WhatsApp de `account-support.tsx`, **la recarga** de billetera y el mock de **crear ticket**. `data/account.ts` deja de alimentar `/cuenta/*` (los fixtures, si quedan para tests, viven en `tests/cuenta/fixtures`).

### V13 — Seguridad (Must)

45. **AC-S1** **IDOR/BOLA:** toda lectura filtra por `user_id`/`order_item_id` derivado de la sesión; ningún `userId` se toma de body/query. Recurso ajeno ⇒ `RESOURCE_NOT_FOUND` (404), no 403 (no filtra existencia).
46. **AC-S2** **DTO allowlist**: órdenes, giftcards, billetera, conversaciones y ajustes devuelven solo los campos declarados en `design.md`. Nunca `password_hash`, `access_token_hash`, `content_enc`, `payload_enc`, `failure_reason`, `cost_*`, `token_hash`. **Enmienda 2026-12-12:** el DTO de ajustes suma `authMethods: Array<{ provider: 'password' | 'google'; linkedAt: string }>` — **solo** el nombre del proveedor y la fecha, nunca `provider_user_id`, `email_at_provider`, tokens ni hashes.
47. **AC-S3** `no-store` + render dinámico en todo `/cuenta/*` y en las APIs de cuenta; prohibido `'use cache'`/`revalidate` compartido. Sin precios de revendedor ni datos por usuario en caché compartida.
48. **AC-S4** Rate limit (tabla) en registro, recuperación (request/complete), reenvío de verificación, cambio de contraseña y reveal de contenido; `RATE_LIMITED` + `Retry-After` cuando hay transporte HTTP.
49. **AC-S5** Logging de seguridad **siempre**: verificación emitida/consumida, reset solicitado/completado, cambio de password, authz denegada, rate limit. Incluye `correlationId`, `userId` (si existe), IP; **nunca** token/código/password/email completo.
50. **AC-S6** Tokens en URL tratados como secreto: `no-store`, `no-referrer`, sin analytics, sin logs de acceso con query string. **Los headers de `/verificar-correo` y `/recuperar-contrasena` los emite el único `src/proxy.ts` de Storefront** (dueño del archivo; matcher con ambas rutas, AC-SF-18 / enmienda 3); Cuenta **no** crea middleware, `headers()` en `next.config.ts` ni otro mecanismo — solo declara la dependencia y verifica que su página no pise los headers (enmienda 3). **Estado ciclo 2 (probado):** `tests/storefront/headers.test.ts` ya verifica el matcher completo y `Cache-Control: no-store` + `Referrer-Policy: no-referrer` en HTML y RSC (`?_rsc=`) para `/verificar-correo?token=…`, `/verificar-correo/token`, `/recuperar-contrasena?token=…` y `/recuperar-contrasena/token`, con control negativo fuera del matcher. No queda deuda de test de headers del lado de Cuenta.
51. **AC-S7** Errores RFC 9457 (`code` + `correlationId`); `detail`/`title` sin internals (nombres de tabla, stack, DSN).

### V14 — Calidad / testing (Must)

52. **AC-Q1** Tests nivel 3 en: emisión/consumo/expiración de token, registro, recuperación, revocación selectiva/total, y las 6 lecturas de cuenta (IDOR).
53. **AC-Q2** Segundo eje:
    - **Concurrencia:** dos consumos simultáneos del mismo token ⇒ exactamente uno gana; dos reenvíos simultáneos ⇒ un solo token vigente.
    - **Tiempo:** clock inyectable; borde `expires_at == now()` ⇒ inválido.
    - **Contrato:** DTO allowlist testeado campo por campo; `getSession` reusado sin cambiar su shape.
    - **Invariante:** `email_verified_at` nunca se limpia; token consumido no vuelve a servir.
54. **AC-Q3** **Mutation** sobre el módulo de tokens (emitir/consumir/expirar) y sobre la revocación al cambiar/resetear contraseña. Mutantes vivos = ❌.
55. **AC-Q4** Cero `TODO`, stubs o mocks en caminos de producción. Fixtures de test en `tests/cuenta/fixtures` (fuente única).
56. **AC-Q5** Errores nuevos en `src/lib/errors/codes.ts` con mapeo HTTP, siguiendo el patrón existente.

### Apply gate (proceso)

57. **AC-PROC.1** `sdd-apply` **no** arranca hasta: (a) OK explícito del DEV a spec + design + tasks, y (b) `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/cuenta` (lo sella el DEV). Esta sesión **no** corre approve ni apply.
58. **AC-PROC.2 (actualizado ciclo 2)** **Orden de apply por dependencia real:** **`V-auth` PRIMERO (PR-0)**, sola — sin ella no hay sesión y no se puede probar ninguna otra unidad (ni Admin). Luego U1–U8 y U12 (migración, tokens, correo, verificación, reset, shell, órdenes, ajustes). **U9 (giftcards) y U11 (soporte) quedan DESBLOQUEADAS en este ciclo:** `main` ya contiene `flattenForView` (`src/features/entrega/domain/content-envelope.ts`), `canRevealOrderContent` (`src/features/entrega/domain/access-policy.ts`) y `conversations`/`listByUser` (`src/features/chat/data/conversations.ts`), y el contrato `requestRefund` por ítem (`src/features/payments/lib/request-refund.ts`). Se cablean contra esos artefactos reales; no se reimplementa filtro, descifrado, chat ni reembolso. Detalle en `tasks.md` (U0.4/PR-9/PR-10).

---

## Códigos de error nuevos

| Código | HTTP | Uso |
|---|---|---|
| `TOKEN_INVALID` | 422 | Token inexistente/vencido/usado/invalidado (mismo code siempre) |
| `PASSWORD_POLICY_VIOLATION` | 422 | No cumple mínimo 8 / máximo 128 (`fields`) |
| `CURRENT_PASSWORD_INVALID` | 422 | Cambio de contraseña con actual incorrecta |
| `PASSWORD_NOT_SET` | 409 | Cambio de contraseña en cuenta **solo-Google** (`password_hash IS NULL`); nunca se confunde con `CURRENT_PASSWORD_INVALID` (enmienda 2026-12-12) |
| `LAST_AUTH_METHOD` | 409 | Desvincular el **último** método de acceso (contraseña o Google) en `/cuenta/ajustes`; la cuenta quedaría sin método (enmienda 2026-12-12) |
| `EMAIL_NOT_VERIFIED` | 403 | Vínculo de invitado sin correo verificado (lo emite Checkout; se propaga) |
| `CAPTCHA_FAILED` | 422 | Turnstile inválido / siteverify fallido / secret ausente (módulo Checkout; se reusa) |
| `RESOURCE_NOT_FOUND` | 404 | Recurso ajeno/inexistente en lecturas de cuenta |
| `ACCESS_NOT_ALLOWED` (reuso Antifraude) | 403 | Deny del borde en registro y en reset/complete (sin enumerar la regla) |
| `RATE_LIMITED` (reuso) | 429 | Con `Retry-After` |
| `VALIDATION_FAILED` (reuso) | 422 | Zod |

---

## Rate limits (1 réplica, Map en memoria como Acceso)

| Superficie | Key | Límite | Ventana |
|---|---|---|---|
| Registro | `register:ip:${ip}` | 5 | 1 h |
| Registro | `register:email:${emailNorm}` | 3 | 1 h |
| Recuperación — solicitud | `reset:ip:${ip}` | 5 | 1 h |
| Recuperación — solicitud | `reset:account:${emailNorm}` | 3 | 1 h |
| Recuperación — completar | `reset:complete:ip:${ip}` | 10 | 1 h |
| Reenvío de verificación | `verify:resend:user:${userId}` | 3 | 1 h |
| Reenvío de verificación | `verify:resend:ip:${ip}` | 5 | 1 h |
| Cambio de contraseña | `password:change:user:${userId}` | 5 | 1 h |
| Reveal de contenido | `delivery:content:user:${userId}` | 30 | 1 h |
| Login | (existente, Acceso) | 10 IP / 5 cuenta | 15 min |

Nota: rate-limit multi-réplica sigue siendo deuda de Acceso; esta feature no la cambia.

---

## DTO allowlist (resumen; detalle en `design.md`)

| DTO | Incluye | Nunca incluye |
|---|---|---|
| `AccountSummaryDTO` | nombre, email verificado (bool), saldo BOB (string), counts | `password_hash`, tokens, `anonymized_at` |
| `AccountOrderDTO` | `id`, `publicCode`, `status`, `createdAt`, `total`, `currency`, ítems (`productTitle`, `variantName`, `quantity`, `fulfillmentStatus`, `deliveredAt`) | `failure_reason`, `cost_*`, `access_token_hash`, `created_ip` |
| `GiftcardListItemDTO` | `orderItemId`, `productTitle`, `quantity`, `deliveredAt`, `availableRows` (bool) | contenido, `content_enc`, `payload_enc` |
| `DeliveryContentDTO` | `rows: { label, value }[]` (≤ 50) | blob, bytes, ids de `stock_units` |
| `WalletDTO` | `balance` (string), `ledger[]` (`entryType`, `amount`, `balanceAfter`, `createdAt`, `note`) | `refund_id` internals, `idempotency_key`, `created_by` |
| `ConversationListItemDTO` | `id`, `topic`, `status`, `lastMessageAt`, `orderCode?` | `guest_email`, `access_token_hash`, `sender_user_id` |
| `AccountProfileDTO` **(= `AccountSettingsDTO` en código)** | `fullName`, `phone`, `email`, `emailVerified` | `password_hash`, `role` sensible, tokens |

> **Reconciliación de nombre (ciclo 2):** el spec usa `AccountProfileDTO`; el repo expone el mismo contrato como **`AccountSettingsDTO`** (`src/lib/account/dto/types.ts:58-63`) y lo lee con **`loadAccountSettings(db, userId)`** (`src/lib/account/queries/account-summary.ts:55-73`), que devuelve `emailVerified: boolean` derivado de `users.email_verified_at`. No existe un tipo `AccountProfileDTO` en `src/`; se mantiene el nombre del spec como alias conceptual y se cita el símbolo real. `loadAccountSummary` (`account-summary.ts:25-46`) expone el mismo flag en `AccountSummaryDTO`.

---

## Flujos conectados — disposición

| Flujo | Disposición | Test |
|---|---|---|
| Login | **Caso de uso NO se modifica**; el **transporte sí** (`V-auth`: `loginAction` sobre `login()`, `assertLoginAllowed` pre-credenciales, cookie post-commit). Se agrega banner/CTA de verificación en UI. `email_verified_at` no bloquea (D1) | Nivel 3 acción + no-regresión unit Acceso |
| Logout | **EN SCOPE (nuevo, no existía):** `logoutAction` revoca la sesión actual + limpia cookie, idempotente | Nivel 3 (cookie revocada no autentica) |
| Registro | **EN SCOPE** (nuevo, transporte por `registerAction`; sin Route Handler) | Nivel 3 + mutation |
| Admin (`requireAdmin`) / UI de sesión | **DEPENDE de `V-auth`** (AC-A9): `requireAdmin` de Admin y de Entrega exige una sesión que solo `loginAction` crea. Sin `V-auth` no entra nadie, ni el admin. No hay bypass | Nivel 3 login → `requireAdmin` |
| Sesiones / `revokeAllSessions` | **EN SCOPE** (consumo + variante “excepto actual”) | Nivel 3 + mutation |
| Vínculo pedidos invitado | **EN SCOPE** (gate verificado; reusa `Link` de Checkout) | Nivel 3 IDOR + RECONCILIAR |
| Checkout `recover` | **Comparte contrato** (Turnstile + genérico). No se edita Checkout | RECONCILIAR |
| Billetera / ledger | **EN SCOPE lectura** | Nivel 2–3 allowlist |
| Entrega-chat | **EN SCOPE lectura** (`conversations.user_id`) | Nivel 3 IDOR |
| Contenido entregado | **EN SCOPE lectura** (reusa `flattenForView`) | Nivel 3 IDOR + no-store |
| Antifraude (borde) | **EN SCOPE consumo** (`assertRegistrationAllowed` en registro, `recordRegistrationFacts` post-commit, `assertLoginAllowed` en login (`userId:null` pre-credenciales + `userId` pre-cookie) y en reset/complete). No se reescribe el puerto | Nivel 3 (deny ⇒ sin usuario / sin sesión / sin cookie) |
| Catálogo / precios | **FUERA** (no afectado) | Assert sin caché compartida |
| Migración `0010` | **EN SCOPE** | Apply/rollback gated |

---

## Pedido incompleto / deuda

```
🛑 El pedido tal cual deja deuda:
- Falta / se saltea: cambio de correo | Costo: el usuario con correo equivocado no puede corregirlo solo (soporte manual) | Para cerrarlo: diferido #1 (propósito change_email + doble confirmación)
- Falta / se saltea: migrar Gmail SMTP → proveedor transaccional | Costo: topes diarios y entregabilidad débil de enlaces | Para cerrarlo: diferido #2 (disparador abajo)
- Falta / se saltea: vínculo histórico masivo de pedidos de invitado | Costo: pedidos viejos se vinculan uno a uno con el mecanismo de Checkout | Para cerrarlo: diferido #3
¿Lo cerramos bien, o lo dejo como deuda explícita?
```

**Propuesta:** los tres quedan como **diferidos explícitos** con motivo, fase dueña y disparador (abajo). Ninguno es un `TODO` ni un stub: el mecanismo de cuenta funciona con el puerto + adaptador Gmail SMTP.

---

## Ciclo 2 — Correos de reembolso (outbox `jobs`) — propuesta de unidad

**Gap verificado (2026-12-10).** Los cambios de estado del reembolso encolan un job en `jobs` dentro de la misma TX (`src/features/payments/lib/refund-notification.ts:25-52`): `queue='email'`, `type='pagos.refund_state'`, `dedup_key='refund:<refundId>:<status>'`, `payload={ template:'pagos.refund_state', to, refundId, status }`, con `status ∈ requested|approved|done|rejected`. Hoy **no existe consumidor** de `queue='email'` (los ticks existentes son `fulfillment-tick`, `fraud-tick` y `pagos-tick`; este último sólo hace expire sweep + poll Binance) ni **plantilla** `pagos.refund_state` (el puerto `TransactionalEmail` sólo declara `cuenta.email_verify`, `cuenta.password_reset` y `cuenta.account_exists`, `src/features/checkout/lib/email/transactional-email.ts:5-32`). Resultado: el job queda en outbox y **nunca se envía**.

**Quién es el dueño (evidencia del repo).** El **puerto** `TransactionalEmail` es **de Checkout** (`specs/checkout/design.md:20` "dueño Checkout; Cuenta consume"); su archivo y su render viven en `src/features/checkout/lib/email/transactional-email.ts`, y `src/lib/jobs/**` está en el **scope de Checkout** (`specs/checkout/spec.md:18`). Cuenta **compone** el adaptador Gmail SMTP (`src/features/cuenta/lib/email.ts:14-26`) pero no define el contrato. Propuesta: dueño **Checkout**; Cuenta sigue componiendo el adaptador.

**Unidad propuesta (consumidor + plantilla) — owner: Checkout.**
- **Plantilla:** agregar al union `TransactionalEmailMessage` la variante `{ template:'pagos.refund_state'; to; variables:{ orderCode?: string | null; status: 'solicitado'|'aprobado'|'completado'|'rechazado' } }` con render **texto simple** (sin motivo interno de rechazo, sin montos internos, sin datos de otro usuario). El `payload` del job ya trae `refundId`/`status`/`to`; el consumidor resuelve `orderCode` desde el pedido o lo omite.
- **Consumidor/worker:** claim de `jobs` `queue='email' AND type='pagos.refund_state'` con `FOR UPDATE SKIP LOCKED`, envío por el puerto `TransactionalEmail`, `markJobDone` / `requeueJob` (backoff) / `markJobDead` según `SendResult { ok, retryable }`. Idempotente por `dedup_key` + estado del job. Cableado en un tick interno autenticado (nuevo `/api/internal/jobs/email-tick` con Bearer `CRON_SECRET`, o extensión del tick existente), nunca en el caso de uso.
- **AC propuestas (a sellar por el DEV en el spec owner):**
  - **AC-RE-1** El consumidor procesa sólo `queue='email' AND type='pagos.refund_state'`, con claim `SKIP LOCKED`, y actualiza el job a `done|pending|dead`; un job ya `done` no reenvía (dedup + estado).
  - **AC-RE-2** Render en texto simple del estado; **nunca** incluye `reason`, `guest_whatsapp`, montos internos, tokens ni datos de otro usuario.
  - **AC-RE-3** `SendResult { ok:false, retryable:true }` ⇒ `requeueJob` con backoff; `retryable:false` o `attempts >= max_attempts` ⇒ `dead` con alerta; el estado del reembolso **no** se revierte.
  - **AC-RE-4** El productor (`enqueueRefundStateJob`) no cambia: sigue en la TX de la decisión; el consumidor no abre la TX del reembolso.

**DECISIÓN DEV — dueño del consumidor.** Mi propuesta es **Checkout** (puerto + `src/lib/jobs/**`). Alternativa: **Cuenta** es dueña del worker genérico de email (ya compone el adaptador) y Checkout sólo extiende el union del puerto; en ese caso la unidad se documenta en `specs/cuenta` y los AC-RE se mueven allí. **No** se implementa acá: cualquiera de las dos opciones exige un commit de código en el spec owner (fuera de esta enmienda SOLO SPECS).

**Contradicción detectada (a resolver por el DEV).** `specs/pagos-reembolsos/spec.md` AC-R-10b dice "el envío lo hace el worker ... a través del puerto `TransactionalEmail` existente (dueño Checkout)" y `tests/pagos/refund-notification.test.ts:5-7` declara "el worker real y la plantilla `pagos.refund_state` son de Checkout y todavía no existen". Esta enmienda **no** contradice esa titularidad: confirma Checkout como dueño y deja el gap como deuda cross-spec. Si el DEV elige Cuenta, hay que corregir AC-R-10b y el comentario del test en el mismo ciclo.

---

## Diferidos (3 / máximo 3)

| # | Ítem | Motivo | Fase dueña | Disparador |
|---|---|---|---|---|
| 1 | Cambio de correo | Requiere verificar el correo nuevo + confirmación en el viejo + decidir pedidos ya vinculados | `cuenta` (ciclo 2) | Pedido explícito del DEV / post-lanzamiento |
| 2 | Migrar Gmail SMTP → proveedor transaccional (Postmark/Resend/SES) | Gmail no es transaccional: tope 500/2000 msgs/día, app password, entregabilidad débil de enlaces verificación/reset/credencial | ops + `cuenta` | Volumen cerca del tope, fallos repetidos de enlaces (rebote/spam), o pedido DEV antes de escalar |
| 3 | Vínculo masivo/retroactivo de pedidos de invitado | El mecanismo de Checkout vincula por pedido; el bulk necesita criterio anti-abuso | `checkout` | Definición de `Link`/`claim` en Checkout |

---

## Reconciliaciones y contradicciones (cruce de specs, ciclo 2)

Verificado contra el repo y las specs vecinas (`specs/entrega-chat`, `specs/pagos-reembolsos`, `specs/checkout`, `specs/storefront`). Lo que depende de decisión del DEV queda marcado.

- **C-C2C-1 — `canRevealOrderContent` (Cuenta ↔ Entrega).** El spec/design pedían `viewer = {kind:'user', userId}`; la firma real exige `role` (`src/features/entrega/domain/access-policy.ts:10-39`). **Resuelto:** AC-P6b pasa `{kind:'user', userId, role: session.role}`.
- **C-C2C-2 — estado de reembolso por ítem (Cuenta ↔ Entrega-Chat).** `specs/pagos-reembolsos` AC-R-02/AC-R-04b y `specs/entrega-chat` AC-C15 definen **una solicitud por ítem** (un pedido puede tener varios refunds). El lector actual de chat (`listByUser`, `src/features/chat/data/conversations.ts:181-195`) devuelve **un** refund (el último) por conversación, no el estado por ítem. **DECISIÓN DEV:** el estado por ítem lo debe exponer el DTO de Entrega-Chat (owner `specs/entrega-chat`, AC-C15) y no derivarse en Cuenta. Mientras el DTO no lo exponga, `/cuenta/soporte-garantias` no inventa estado por ítem: lista la conversación y el último estado, y se registra como deuda del owner Chat.
- **C-C2C-3 — giftcards: `fulfillment_type` vs `deliveries.source`.** El spec usaba "`source`/`fulfillment_type`" de forma ambigua; el filtro digital correcto es `order_items.fulfillment_type IN ('own_stock','provider_code','provider_topup')` (`db/migrations/0001_baseline.sql:235`); `deliveries.source ∈ own_stock|provider|admin_manual` (`0001:501-515`) no comparte esos códigos. **Resuelto:** AC-P5 usa `fulfillment_type` + `deliveries.status='delivered'` + `content_enc IS NOT NULL`.
- **C-C2C-4 — correos de reembolso (Cuenta ↔ Checkout ↔ Pagos).** El productor (Pagos, `refund-notification.ts`) y el dueño esperado del worker/plantilla (Checkout, AC-R-10b) coinciden; falta la unidad. **DECISIÓN DEV:** dueño Checkout (propuesta en §Ciclo 2) vs worker genérico en Cuenta.
- **C-C2C-5 — email verificado para Storefront (Storefront ↔ Cuenta ↔ Acceso).** `specs/storefront` D8 decía "fail-closed hasta que Acceso exponga el flag". Acceso está **sellado** y `SessionDTO` sigue sin `emailVerified` (`src/lib/session/types.ts:2`). **Resuelto fuera de este archivo:** Storefront lee `emailVerified` del read-model de Cuenta (`AccountSettingsDTO`/`loadAccountSettings`) vía su superficie pública; no se toca Acceso. Ver enmienda en `specs/storefront` D8/AC-SF-21.
- **C-C2C-6 — nombre del DTO.** `AccountProfileDTO` (spec) = `AccountSettingsDTO` (código). Ver nota en §DTO allowlist; no se renombra el tipo existente.

---

## NO VERIFICADO (tarea de verificación, no se da por cierto)

| ID | Dato | Efecto |
|---|---|---|
| `Q-CHECKOUT-EMAIL-PORT` | Firma alineada en specs; código del puerto aún no existe | Se consume la forma de `design.md` §5; RECONCILIAR en apply |
| `Q-CHECKOUT-LINK-CLAIM` | Contrato de `Link`/`claim` + `EMAIL_NOT_VERIFIED` | El bloque de órdenes se adapta al contrato real |
| `Q-MIGRATION-0009` | Slot libre | `0010` reservado por el DEV |
| `Q-ORDERS-CURRENCY` | `orders.currency` BOB\|USD depende de Checkout `0004` | DTO de monto soporta ambas; display por moneda |
| `Q-NET-CLIENT-IP` | **CERRADO (2026-12-08):** `src/lib/net/client-ip.ts` está **commiteado en esta rama** (`feat/cuenta-app`, `102aae5`) | `V-auth` lo consume; U0.11 solo verifica que siga versionado. Prohibido duplicar el parser de `x-forwarded-for` |
| `Q-ACCESO-LOGIN-HOOK` | **ACEPTADO por el DEV (2026-12-08)** tal como está: `assertLoginAllowed` no se cablea dentro de `login()` (Acceso cerrado) y el chequeo por usuario necesita `userId` | `V-auth` hace el pre-chequeo (`userId: null`) antes de credenciales y el chequeo por usuario **antes de escribir la cookie** (deny ⇒ revoca la sesión recién creada). No se modifica `login()` |

> Cerrado: vendor = **Gmail SMTP** (`SMTP_HOST`/`SMTP_PORT`/`SMTP_SECURE`/`SMTP_USER`/`SMTP_PASS`). Captcha = **Cloudflare Turnstile**. Nombres env Turnstile site/secret = **NO VERIFICADO** (falla cerrada).

---

## Anti-lista

- No escribir código de app, ni tocar `package.json`/`schema.sql`/`.cursor/`/Dokploy.
- No sellar gate ni ejecutar apply.
- No reabrir Acceso: `login()` y las piezas de cookie/sesión se **consumen**, no se editan (enmienda 4).
- No crear un Route Handler HTTP de login/registro en paralelo a `V-auth` (un solo camino por operación).
- No resolver la IP con `x-forwarded-for` ad-hoc: solo `src/lib/net/client-ip.ts`.
- No definir un segundo puerto de email.
- No reimplementar chat ni vínculo de invitado.
- No recargar billetera, no avatar, no 2FA, no país, no WhatsApp en cuenta.
- No exponer contenido entregado en el listado ni en logs.
- No `any`/casts para silenciar typecheck; no tests relajados.
- No editar specs vecinas (se documentan reconciliaciones en `STATUS.md`).

---

## Cobertura decisión → artefacto

| Decisión | Spec | Design | Tasks |
|---|---|---|---|
| D16 transporte de auth (`V-auth`, Acceso cerrado) | AC-A1…A11, D16, §Dependencias | §2bis | U-auth |
| D17 `registerAction` + equivalencia del `202` aceptada | AC-A6, D17 | §2bis.5 | U-auth (absorbe U6) |
| D18 `Q-ACCESO-LOGIN-HOOK` aceptado | AC-A4, D18 | §2bis.3/§15 | U-auth |
| D19 anti-enumeración temporal (AC-A11) | AC-A11, D19 | §6.2 | U-auth (absorbe U6) |
| D1 login sin verificar | AC-P2, AC-P4 | §2 | U4, U8 |
| D2 cambio de correo diferido | Dif. #1, AC-P9 | §2, §12 | U12 |
| D3 giftcards = contenido entregado | AC-P5, AC-P6 | §7 | U9 |
| D4 registro en scope | AC-G1–G6 | §6 | U-auth (absorbe U6) |
| D5 reset crea sesión nueva | AC-R3 | §8 | U5 |
| D6 cambio revoca otras | AC-P9, AC-S | §8 | U12 |
| D7 tabla `user_tokens` | AC-M1–M5 | §4 | U1 |
| D8 política de contraseña | AC-R4, AC-G1 | §9 | U5, U6, U12 |
| D9 correo post-commit | AC-E2 | §5 | U3, U4, U5 |
| D10 registro sin auto-login | AC-G2, AC-G3 | §6 | U-auth (absorbe U6) |

---

## Enmienda (2026-12-14, origen `specs/checkout-turnstile`)

> Autorizada por escrito por el dev en la misma sesión (solo `specs/**`, sin `src/**` ni apply).
> Re-sello de `specs/cuenta/spec.md` autorizado con `sdd-gate` + `read-proof` en verde.

- **Qué cambia:** la UI de Turnstile de Cuenta (`src/features/cuenta/components/turnstile-slot.tsx`,
  montada en registro `/register` vía `RegisterForm` y en recuperación de contraseña
  `/recuperar-contrasena` vía `PasswordResetForm`/`RequestResetForm`) deja de ser un input manual y
  pasa a consumir el **mismo** componente compartido `TurnstileWidget` (`src/components/turnstile/**`)
  y el **mismo** puerto server-side `createTurnstileCaptchaPort` de
  `src/features/checkout/lib/turnstile/verify.ts` (vía `src/features/cuenta/lib/captcha.ts`).
  No se duplica widget, cargador de script ni parser de siteverify.
- **Site key runtime:** `/register` y `/recuperar-contrasena` se resuelven request-time
  (`connection()` o equivalente dentro de su `Suspense`) y leen `TURNSTILE_SITE_KEY` en servidor con
  el resolver compartido (`resolveTurnstileSiteKey`), pasando `siteKey` como prop a los formularios
  cliente. Prohibido `NEXT_PUBLIC_*` o leer `process.env.TURNSTILE_SITE_KEY` en
  `src/features/cuenta/**` o `src/features/auth-pages/**`.
- **Guard R5 y fail-closed:** el resolver y `verify.ts` rechazan claves de prueba (`^[123]x0{10,}`)
  en producción. Sin site key usable (ausente/vacía/R5) en producción, registro y recuperación
  muestran el mismo estado de error accesible (`role="alert"`), bloquean el submit y **nunca**
  renderizan el input manual. En `NODE_ENV !== "production"` sin site key se conserva el input
  manual de desarrollo (`data-testid="turnstile-token-input"`).
- **Cierre de D-4 de `specs/checkout-turnstile`:** los ACs medibles de registro y recuperación son
  AC-CUENTA-1…AC-CUENTA-6 de `specs/checkout-turnstile/spec.md` (widget único, site key runtime,
  estados prod/no-prod, lifecycle/`CAPTCHA_FAILED`, y sentinel de HTML productivo sin input manual
  en esas pantallas). El contrato público de las acciones/endpoints de Cuenta no cambia.
- **Paths añadidos:** `src/components/turnstile/**` y `tests/checkout/**` (sentinel/contratos
  compartidos). El resto de los paths de Cuenta (`src/features/cuenta/**`,
  `src/features/auth-pages/**`, `src/app/(auth)/register/page.tsx`,
  `src/app/(auth)/recuperar-contrasena/**`, `tests/cuenta/**`) ya estaban en scope.
- **Sin sellar por esta sesión fuera de autorización:** el sello se re-emite solo con
  `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/cuenta` y `read-proof` verde.

## Aprobación

**Aprobación DEV (ciclo original): APROBADA (2026-12-08).** Gate sellado con `sdd-gate.mjs approve specs/cuenta` por instrucción explícita del DEV («hacelo todo vos»). Fase original: apply en `playnex-cuenta` (`feat/cuenta-app`).

**Ciclo 2 (enmienda 2026-12-10):** reapertura documentada solo specs. **Enmienda 2026-12-14:** sello
re-emitido con `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/cuenta` por autorización escrita
del dev para incluir Turnstile de Cuenta en el ciclo `checkout-turnstile`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias: `specs/cuenta/explore.md`, `specs/acceso/{spec,design}.md`, `specs/checkout/{spec,design}.md`, `specs/pagos/design.md`, `specs/entrega-chat/{spec,design}.md`, `db/migrations/{0001,0002}`, `src/lib/**`, `error-contract`, `mutation-testing`, `test-infra`, `database/SKILL.md`.

Aprobado por dev: 2026-12-14 sha256:c2bf348f7bd7
