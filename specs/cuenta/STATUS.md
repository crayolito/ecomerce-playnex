# STATUS — specs/cuenta

> Feature: Cuenta del cliente + verificacion de correo + recuperacion de contrasena
> Proyecto: PlayNexStore ecommerce · Fecha: 2026-12-03
> Fase: APPLY en curso (worktree `playnex-cuenta`, rama `feat/cuenta-app`).
> Aprobacion DEV: APROBADA (2026-12-08) por instruccion explicita («hacelo todo vos») · Gate: SELLADO.

---

## 0. Ciclo 2 (2026-12-10) — SOLO SPECS, sello PENDIENTE

> Reapertura desde `specs/_done/cuenta` (inverso del archivo `be45ae9`). Base: `main` `c936d1f` (merges de `feat/storefront-app`, `feat/pagos-reembolsos-app`, `feat/admin-wire`; `sdd:verify` verde). **No se escribió código de app ni migraciones.**

| Ítem | Estado |
|---|---|
| U9 giftcards | **DESBLOQUEADA** contra el contrato real de Entrega (`flattenForView`, `canRevealOrderContent`) |
| U11 soporte-garantías | **Alineada** al `requestRefund` por ítem (`REFUND_ORDER_NOT_RELEASED` 409, copy genérico) |
| Correos de reembolso (`jobs` outbox) | **Gap propuesto**: consumidor + plantilla `pagos.refund_state`; dueño **Checkout** (DECISIÓN DEV) |
| Email verificado Storefront | Resuelto vía read-model de Cuenta en `specs/storefront` (D8/AC-SF-21), sin tocar Acceso |
| AC-S6 / AC-V6 headers | **Probados** por `tests/storefront/headers.test.ts` |

- **Contradicciones cruzadas:** ver `spec.md` §«Reconciliaciones y contradicciones (cruce de specs, ciclo 2)» (C-C2C-1…6).
- **Sello:** `Aprobado por dev: PENDIENTE`. El DEV debe sellar con `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/cuenta`.

---

## 1. Estado de los artefactos

| Artefacto | Path | Estado | Contenido |
|---|---|---|---|
| Explore | specs/cuenta/explore.md | escrito + enmienda | Schema real, Acceso, front mock, blast radius, riesgo ALTO, Gmail SMTP + Turnstile cerrados |
| Spec | specs/cuenta/spec.md | escrito + enmiendas 1–4 | D1-D19, E1-E2, MoSCoW (V-auth primera), AC (AC-A1…A11 + AC-S6 con headers delegados), diferidos, NO VERIFICADO |
| Design | specs/cuenta/design.md | escrito + enmiendas 1–4 | DDL 0010, puerto correo (Gmail), Turnstile siteverify, §2bis transporte de auth (V-auth), §11.2 con proxy de Storefront |
| Tasks | specs/cuenta/tasks.md | escrito + enmiendas 1–4 | U0-U14 (+U0.10 headers, U0.11 client-ip, **U-auth PR-0**, U6 absorbida), preflight Turnstile/Gmail, tests captcha |
| Status | specs/cuenta/STATUS.md | este archivo | Cierre + tablas de cruce |

No se escribio codigo de aplicacion. Sin cambios en package.json, schema.sql, .cursor/, Dokploy, ni specs fuera de checkout+cuenta.

---

## 2. Decisiones fijadas (detalle en spec.md)

| # | Decision | Estado |
|---|---|---|
| D1 | Login sin verificar permitido; verificacion gatea solo vinculo pedidos invitado | Fijada |
| D2 | Cambio de correo diferido (#1) | Fijada |
| D3 | Giftcards = contenido digital entregado de items own_stock/provider_code/provider_topup completed | Fijada |
| D4 | Registro entra en scope; reusa primitivas de Acceso | Fijada |
| D5 | Reset: revokeAllSessions + sesion nueva | Fijada |
| D6 | Cambio password: revoca todas menos la actual (revokeAllSessionsExcept) | Fijada |
| D7 | Tokens en user_tokens (0010), no en sessions | Fijada |
| D8 | Politica password 8..128, sin composicion | Fijada |
| D9 | Envio de correo post-commit, nunca en TX | Fijada |
| D10 | Registro no auto-loguea: `{ ok: true }` genérico (202-equivalente) sin cookie | Fijada |
| D11 | Correo = Gmail SMTP sobre TransactionalEmail; captcha = Cloudflare Turnstile | Fijada (enmienda) |
| D12 | Registro: `assertRegistrationAllowed` (Antifraude) **antes** de Argon2/INSERT; `recordRegistrationFacts` **post-commit** | Fijada (enmienda 2026-12-08) |
| D13 | Reset/complete: `assertLoginAllowed` dentro de la TX, **antes** de `createSession`; deny ⇒ rollback (sin cookie) | Fijada (enmienda 2026-12-08) |
| D14 | V9 giftcards: reveal autorizado con `canRevealOrderContent` de Entrega, **sin** filtro propio | Fijada (enmienda 2026-12-08) |
| D15 | Orden de apply: V1–V8, V10, V12 primero; **V9 y V11** después de que Entrega cierre content-envelope + chat | Fijada (enmienda 2026-12-08) |
| D16 | **Transporte de auth (`V-auth`) es de Cuenta y es la PRIMERA unidad de apply** (`loginAction`/`logoutAction`/`registerAction`, IP solo de `src/lib/net/client-ip.ts`, cookie de sesión). Acceso queda **CERRADO**; `logout` no existía | Fijada (enmienda 4, 2026-12-08) |
| D17 | **`registerAction` es Server Action y la equivalencia observable del `202` queda ACEPTADA por el DEV** (respuesta `{ ok: true }` idéntica en ambas ramas, sin cookie; no se exige `202` literal ni Route Handler paralelo) | Aceptada (decisiones DEV, 2026-12-08) |
| D18 | **`Q-ACCESO-LOGIN-HOOK` ACEPTADO tal como está**: pre-chequeo `userId:null` antes de credenciales + chequeo por usuario antes de la cookie; `login()` no se edita | Aceptada (decisiones DEV, 2026-12-08) |
| D19 | **AC-A11 anti-enumeración temporal/observable**: ambas ramas del registro ejecutan el mismo trabajo (Argon2 con hash señuelo si el correo existe, correo post-commit); test de misma estructura de ejecución | Fijada (decisiones DEV, 2026-12-08) |

---

## 3. Riesgos y puntos de atencion

| # | Riesgo | Mitigacion |
|---|---|---|
| R1 | Account takeover via reset | Token 32 bytes, hash BD, TTL 30 min, un solo uso, generico, revoke-all, mutation |
| R2 | Consumo por escaner de correo | Confirmacion POST; render no consume |
| R3 | IDOR/BOLA en lecturas | Filtro session.userId; RESOURCE_NOT_FOUND |
| R4 | Fuga contenido entregado | Listado sin contenido; reveal on demand; no-store |
| R5 | Cache compartida | force-dynamic + no-store |
| R11 | Rutas con token sin `no-referrer`/`no-store` (enmienda 3) | Dependencia de Storefront: `/verificar-correo` y `/recuperar-contrasena` van al matcher de su `src/proxy.ts` (AC-SF-18); Cuenta **no** crea middleware propio. Test HTTP en HTML y `?_rsc=` (U0.10/U4/U5) |
| R6 | Llamada externa en TX | Envio post-commit |
| R7 | Puerto TransactionalEmail sin codigo | Firma alineada; mapper; RECONCILIAR |
| R8 | Tocar Acceso | Solo agrega revokeAllSessionsExcept |
| R9 | Gmail SMTP (topes, app password, entregabilidad) | Riesgo aceptado; diferido #2 |
| R10 | Registro sin puerto de borde (multicuenta por IP/fingerprint) | `assertRegistrationAllowed` antes de Argon2/INSERT; deny ⇒ `ACCESS_NOT_ALLOWED` sin usuario ni token |
| R12 | **`V-auth` bloquea todo el login (incluido Admin)** | Es PR-0 y se implementa sola; `requireAdmin` no tiene bypass. Sin `V-auth` no hay sesión: se declara, no se "destraba" con cookie/seed/rol fijo |
| R13 | Transporte de auth duplicado (Action + Route Handler) | Un camino por operación: `loginAction`/`registerAction`; no se crea `/api/auth/login|register` |
| R14 | IP spoofeada vía `x-forwarded-for` | `resolveClientIp` cuenta hops desde la derecha con `TRUST_PROXY_HOPS`; sin hops válidos ⇒ `null` (fail-closed). Prohibido parsear el header en las actions |
| R15 | `assertLoginAllowed` sin hook dentro de `login()` (Acceso cerrado) | Pre-chequeo `userId:null` antes de credenciales + chequeo por usuario antes de la cookie (deny ⇒ sesión revocada). **Aceptado por el DEV** `Q-ACCESO-LOGIN-HOOK` |

---

## 4. Diferidos (3 / maximo 3)

| # | Item | Motivo | Fase duena | Disparador |
|---|---|---|---|---|
| 1 | Cambio de correo | Sub-flujo completo | cuenta (ciclo 2) | Pedido explicito del DEV |
| 2 | Migrar Gmail SMTP a proveedor transaccional (Postmark/Resend/SES) | Gmail no es transaccional: tope 500/2000 msgs/dia, app password, entregabilidad debil | ops + cuenta | Volumen cerca del tope, fallos repetidos de enlaces, o pedido DEV |
| 3 | Vinculo masivo/retroactivo de pedidos de invitado | Bulk necesita criterio anti-abuso | checkout | Definicion de Link/claim en Checkout |

Sin mas diferidos.

---

## 5. Preguntas abiertas / NO VERIFICADO

| ID | Pregunta | Estado | Dueno |
|---|---|---|---|
| Q-CHECKOUT-EMAIL-PORT | Firma alineada en specs; codigo del puerto aun no existe | NO VERIFICADO (codigo) | Checkout / apply |
| Q-CHECKOUT-LINK-CLAIM | Contrato Link/claim y EMAIL_NOT_VERIFIED | NO VERIFICADO | Checkout |
| Q-MIGRATION-0009 | Slot 0009 sin asignar | NO VERIFICADO | DEV |
| Q-ORDERS-CURRENCY | orders.currency BOB\|USD (Checkout 0004) | NO VERIFICADO | Checkout |
| Q-ENTREGA-FLATTEN-EXPORT | Si `flattenForView` **y** `canRevealOrderContent` de Entrega son importables | **CERRADO en specs** (routes fijas en Entrega: `content-envelope.ts` + `access-policy.ts`); en apply se verifica el export | Entrega / apply |
| Q-ACCESO-HTTP-LOGIN | **CERRADO por asignación (enmienda 4):** no había transporte de login; el DEV lo asigna a Cuenta (`V-auth`), Acceso queda cerrado | **RESUELTO** | Cuenta (`V-auth`, PR-0) |
| Q-NET-CLIENT-IP | **RESUELTO (2026-12-08):** `src/lib/net/client-ip.ts` está **commiteado** en esta rama (`feat/cuenta-app`, `102aae5`) | **RESUELTO**; U0.11 solo verifica `git ls-files src/lib/net` (no duplicar el parser) | Cuenta (`V-auth`) |
| Q-ACCESO-LOGIN-HOOK | `assertLoginAllowed` no está cableado dentro de `login()` y el chequeo por usuario requiere `userId` | **ACEPTADO por el DEV (2026-12-08):** pre-chequeo `userId:null` antes de credenciales + chequeo por usuario antes de la cookie (deny ⇒ revoca la sesión recién creada). No se edita `login()` | Cuenta (`V-auth`) |
| Q-ANTIFRAUDE-EDGE-ORDER | Orden de los puertos de borde (`assertRegistrationAllowed` pre-hash, `assertLoginAllowed` pre-`createSession`) | **VERIFICADO en repo** (firmas en `src/features/antifraud/application/*`) | Antifraude / apply |

Resueltas (quitadas): Q-EMAIL-VENDOR, Q-TURNSTILE-KEYS.

Nombres env Turnstile site/secret = NO VERIFICADO (tabla de cruce; no es pregunta abierta de vendor).

---

## 6. Desalineaciones / reconciliaciones

1. Checkout — firma TransactionalEmail alineada; codigo aun no existe → RECONCILIAR en apply.
2. Checkout recover — comparte Turnstile; modulo unico.
3. Entrega-chat — reusa flattenForView y la superficie `/cuenta/soporte-garantias`; **`/chat/[id]` no existe** (enmienda 2).
4. Pagos — billetera solo lectura.
5. Acceso — **CERRADO (enmienda 4):** único cambio aditivo en su código `revokeAllSessionsExcept` (D6). El **transporte de auth** lo implementa Cuenta (`V-auth`: `loginAction`/`logoutAction`/`registerAction`) sobre `login()` y las piezas de sesión/cookie, sin editarlas. `logout` no existía; lo agrega Cuenta. `src/app/api/auth/{login,register}` **no** se crea.
6. sdd.paths.json — falta senal features/cuenta (apply).
7. schema.sql canonico — no se actualiza en esta fase.
8. Deuda Acceso (rate-limit multi-replica) — sigue de Acceso.

---

## 7. Tabla de cruce final (correo + captcha · Checkout ↔ Cuenta)

| Tema | Valor cerrado |
|---|---|
| Correo | Gmail SMTP implementa el puerto TransactionalEmail. Envio post-commit (nunca en TX). Variables verificadas en .env.example: SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS. From distinto de SMTP_USER = NO VERIFICADO. |
| Riesgo Gmail | Aceptado. Topes (ventana 24 h): 500 msgs (Gmail personal / Workspace trial) o 2000 (Workspace pago); 100 destinatarios por mensaje SMTP. SMTP_PASS = app password (2FA). Entregabilidad debil de enlaces verificacion/reset/credencial. Tipo de cuenta real = NO VERIFICADO. Fuentes: Google IMAP/SMTP docs (2026-11-03), limites Workspace. |
| Diferido migrar vendor | Diferido #2 de specs/cuenta: cambiar a Postmark/Resend/SES. Dueno ops + cuenta. Disparador: volumen cerca del tope, fallos repetidos de enlaces (rebote/spam), o pedido DEV antes de escalar. |
| Captcha | Cloudflare Turnstile. Modulo unico dueno Checkout: src/features/checkout/lib/turnstile/verify.ts. Endpoint: POST https://challenges.cloudflare.com/turnstile/v0/siteverify (secret + response; remoteip opcional). Fallo → CAPTCHA_FAILED (422). Superficies: Checkout guest create + recover; Cuenta registro + olvide contrasena. Nombres env site/secret = NO VERIFICADO; sin secret ⇒ falla cerrada, sin bypass. |
| Puerto | Firma de specs/cuenta/design.md §5, copiada en specs/checkout/design.md. Un solo puerto; Cuenta consume (mapper si hace falta; sin fork). |

---

## 8. Verificacion de la fase

| Check | Resultado |
|---|---|
| Solo specs/cuenta (+ specs/checkout en esta enmienda) | OK |
| package.json / db / schema.sql / .cursor / Dokploy intactos | OK |
| Gate sellado | SI (2026-12-08, `sdd-gate.mjs approve specs/cuenta` por instruccion del DEV) |
| sdd-apply | EN CURSO (worktree `playnex-cuenta`) |

---

## 9. Proximos pasos (fuera de esta sesion)

1. DEV revisa explore → spec → design → tasks y responde §5.
2. **`src/lib/net/client-ip.ts` ya está commiteado** en esta rama (`102aae5`); U0.11 solo verifica que siga versionado (no duplicar el parser).
3. Gate sellado 2026-12-08 por instruccion explicita del DEV.
4. Apply: **U-auth (V-auth, PR-0) primero**, después U1–U8/U10/U12. V9/V11 bloqueadas por Entrega.

---

## 11. Enmienda (2026-12-08) — puertos de borde, orden de apply, V9

- **D12 (AC-G7/G8):** el registro llama `assertRegistrationAllowed` **antes** de Argon2 y del `INSERT` (deny ⇒ `ACCESS_NOT_ALLOWED` 403, sin usuario/token/correo) y `recordRegistrationFacts` **post-commit** (su fallo no revierte el alta). design §6.2/tasks U6.
- **D13 (AC-R7/R8):** `reset/complete` llama `assertLoginAllowed` dentro de la TX, **antes** de `createSession`; deny ⇒ rollback (token no consumido, hash sin cambiar, sin cookie). `request` nunca consulta el puerto de login.
- **D14 (AC-P6b):** el reveal de giftcards autoriza con `canRevealOrderContent(order, {kind:'user',userId})` de Entrega — sin `JOIN ... o.user_id` propio.
- **D15 (AC-PROC.2):** orden de apply V1–V8, V10, V12 primero; **V9 y V11 después** de que Entrega cierre content-envelope + chat (PR-9/PR-10). tasks §4.
- **Estado de Acceso (verificado):** use cases existen; sin transporte HTTP de login → deuda de Acceso, **no** bloqueante (reset usa `createSession`, `/cuenta` usa `getSession`).
- Aprobación DEV: **PENDIENTE**. Gate: **sin sellar**. Sin `Co-authored-by`, sin `--no-verify`.

---

## 13. Enmienda 2 (2026-12-08) — WhatsApp no es canal, recorte de UI, WalletDTO

- **E1 (AC-P8, AC-P10):** `/cuenta/*` **no** tiene canal WhatsApp. El WhatsApp es solo dato de contacto del reembolso del invitado (Entrega-Chat, E.164, visible solo en Admin ORD, purgado a 30 días, `Q-REFUND-GUEST-CONTACT` ya resuelta) y `store_settings.support_whatsapp` visible en `/pedido` y `/soporte`. Corregidas `spec.md` (~6, ~79, V11, Won't, AC-P8), `design.md` §10.6 y §16.
- **E2 (AC-P7, AC-P10):** se **retiran de la UI** recarga de billetera, 2FA, avatar y el mock de “crear ticket”; **crear ticket queda fuera de alcance** (la creación de solicitudes es de Entrega-Chat). La billetera consume `WalletDTO` (`balance` **string** + `ledger[]`) — `design.md` §10.5. Nueva unidad **U14b** (retiro de UI) y U10/U11 actualizadas; matriz §3 y pronóstico §5 alineados.
- Sin cambios en `/chat/[id]`: esa ruta **no existe** tras la enmienda 1h; `/cuenta/soporte-garantias` abre el detalle en la superficie de Entrega-Chat (U11).
- Aprobación DEV: **PENDIENTE**. Gate: **sin sellar**.

---

## 14. Enmienda 3 (2026-12-08) — headers de rutas con token

- **C1 (AC-S6, AC-V6, §Dependencias, design §7.3/§11.2):** `/verificar-correo` y `/recuperar-contrasena` (el reset vive ahí; no hay `/reset`) se agregan al matcher del **único `src/proxy.ts` de Storefront** (`/verificar-correo/:path*`, `/recuperar-contrasena/:path*`), que emite `Cache-Control: no-store` + `Referrer-Policy: no-referrer` en HTML y RSC. Cuenta **no** crea `middleware.ts`, ni `headers()` en `next.config.ts`, ni declara `headers` como segment config (no existe; se retiró de design §7.3).
- **Dependencia declarada:** Storefront es dueño del archivo; Cuenta solo verifica el matcher y que su página no pise headers. Si falta, `BLOQUEADO-U7-U8-headers` (U0.10), sin mecanismo alternativo.
- **Tensión declarada:** estas rutas llevan el token en **query string** (link del correo), a diferencia del token-en-segmento de `/pedido`; se compensa con `no-referrer`, matcher propio y prohibición de loguear el query string.
- Aprobación DEV: **PENDIENTE**. Gate: **sin sellar**.

---

## 15. Enmienda 4 (2026-12-08) — PARTE D: transporte de auth (`V-auth`), Acceso cerrado

- **D1 (D16, AC-A1…A11, tasks U-auth/PR-0):** `V-auth` es la **PRIMERA unidad de apply**: `loginAction`, `logoutAction` y `registerAction` (Server Actions, `src/lib/auth/actions/**`). `loginAction` sobre `login()` de Acceso con `assertLoginAllowed` **antes** de verificar credenciales (`userId:null`) y chequeo por usuario **antes** de escribir la cookie (deny ⇒ `revokeSession` + `clearSessionCookie`); cookie post-commit con `setSessionCookie`. `registerAction` sobre la lógica de V6 (`assertRegistrationAllowed` **antes** de Argon2/INSERT, respuesta `{ ok: true }` idéntica en ambas ramas — equivalente funcional del `202` — **sin cookie/auto-login**). IP **solo** de `src/lib/net/client-ip.ts`. Contrato `{ ok: true }` / `{ ok: false, error: { code, correlationId, fields? } }` reusado de `specs/acceso` (`toActionError` + `ActionErrorSchema`). `login-form`/`register-form` cableados (se elimina el `preventDefault()` sin red). Sin Route Handler `/api/auth/{login,register}`. **U6 queda absorbida** por `U-auth` (no hay dos transportes).
- **D2 (§Paths en scope, STATUS §6.5):** se agregan `src/lib/net/**`, la **sesión por cookie** (`src/lib/session/**`, consumida; aditivo solo `revokeAllSessionsExcept`) y `src/lib/auth/actions/**` + `src/features/auth-pages/**`. Se **registra que Acceso queda cerrado** (no se reabre `specs/acceso` ni se edita `login()`/cookie) y que **`logout` no existía** (ni use case ni UI): lo agrega `V-auth`. Se retira `src/app/api/auth/register/**` del scope (transporte = Action).
- **D3 (AC-A9, §Dependencias, design §2bis.7):** **Admin (`requireAdmin` en `src/features/admin/data/admin-mutation.ts:73` y `src/features/entrega/actions/run-admin-action.ts:75`) y toda la UI de sesión dependen de `V-auth`**: sin ella no se crea ninguna sesión y **nadie inicia sesión, ni el admin**. Prohibido un bypass temporal (cookie/seed/rol fijo) para destrabar Admin; por eso `V-auth` es PR-0.
- **Fuera de `V-auth`:** las lecturas directas de `x-forwarded-for` en Entrega-Admin (`run-admin-action.ts:128`), Admin (`admin-runtime.ts:13`) y el webhook de Binance (`binance-pay/route.ts:12`) **no se tocan** (otra fase, otro riesgo aceptado). `V-auth` no hereda el patrón.
- Aprobacion DEV: PENDIENTE. Gate: sin sellar.

---

## 16. Decisiones del DEV (2026-12-08) — enmienda 4 cerrada

| # | Decision | Impacto |
|---|---|---|
| D17 | `registerAction` es Server Action; la **equivalencia observable del `202` queda aceptada** (misma respuesta `{ ok: true }` en ambas ramas, sin cookie; no `202` literal ni Route Handler paralelo) | spec AC-A6, design §2bis.5, tasks U6 |
| D18 | **`Q-ACCESO-LOGIN-HOOK` aceptado tal como está**: pre-chequeo `userId:null` antes de credenciales + chequeo por usuario antes de la cookie; `login()` no se edita | spec AC-A4/Q-ACCESO-LOGIN-HOOK, design §2bis.3/§15, tasks U-auth |
| D19 | **Nuevo AC-A11:** registro sin fuga de existencia por tiempo ni efectos observables; ambas ramas ejecutan el mismo trabajo (Argon2 con hash señuelo si el correo existe) y el correo sale post-commit; test de misma estructura de ejecución | spec AC-A11, design §6.2, tasks U-auth |
| — | **`Q-NET-CLIENT-IP` RESUELTO:** `src/lib/net/client-ip.ts` ya commiteado en esta rama (`102aae5`) | spec §Dependencias/AC-A3, design §2bis.6/§15, tasks U0.11/U-auth/PR-0 |

---

## 12. Lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Referencias: specs/cuenta/{explore,spec,design,tasks}.md, specs/checkout/{spec,design}, .env.example.

---

## 17. Apply — evidencia (2026-12-08, worktree `playnex-cuenta`)

### 17.1 Implementado (Bloque A)

| Unidad | Archivos | Estado |
|---|---|---|
| U-auth | `src/features/auth-pages/actions/{auth-core,auth-actions}.ts`, `login-form`, `register-form`, `turnstile-slot`, `lib/{device-fingerprint,action-error-message}`, `src/app/(auth)/login/page.tsx`, `tests/cuenta/auth-actions.test.ts` | OK — 13 tests verdes |
| U1 | `db/migrations/0010_cuenta.sql`, `tests/cuenta/migration-0010.test.ts` | OK (apply/down/up gated por `playnex_test`) |
| U2 | `src/lib/account/tokens/*` | OK (sin cambios de contrato) |
| U3 | `src/features/cuenta/lib/{email,smtp-transport}.ts` | OK con reconciliación R-1 |
| U4 | `email-verification.ts`, `src/app/api/account/email-verification/{confirm,resend}/route.ts`, `src/app/(auth)/verificar-correo/page.tsx`, `verify-email-{banner,confirm}.tsx` | OK — consume en POST, GET no gasta el token |
| U5 | `password-reset.ts`, `change-password.ts`, `src/app/api/auth/password-reset/{request,complete}/route.ts`, `src/app/api/account/password/route.ts`, `src/app/(auth)/recuperar-contrasena/page.tsx` | OK |
| U7 | `src/app/(cuenta)/cuenta/{layout,page}.tsx`, `queries/account-summary.ts`, `cuenta-shell.tsx` | OK — guard `getSession()` → `/login?next=` |
| U8 | `src/app/(cuenta)/cuenta/ordenes/page.tsx`, `queries/account-orders.ts` | OK — cursor `(created_at,id)`, sin columnas internas |
| U10 | `src/app/(cuenta)/cuenta/billetera/page.tsx`, `queries/account-wallet.ts` | OK — solo lectura, `balance` string |
| U12 | `src/app/(cuenta)/cuenta/ajustes/page.tsx`, `src/app/api/account/profile/route.ts`, `profile-form.tsx`, `password-form.tsx` | OK — sin avatar/país/2FA |
| U13 | `src/lib/errors/{codes,problem}.ts`, `src/lib/account/{rate-limit-keys,security-log,links}.ts` | OK |
| U14 (parcial) | `scripts/run-cuenta-tests.mjs`, `package.json` (`test:cuenta` en `test:unit`), `tests/cuenta/*` | OK — mutation `mutation:cuenta` (17.4) |

### 17.2 Reconciliaciones registradas en apply

- **R-1 (U3):** el puerto `TransactionalEmail` de Checkout renderiza texto plano dentro del adapter (`subjectFor`/`renderText`); no consume archivos `emails/cuenta/*.tsx`. Se **omiten las plantillas TSX** para no dejar código muerto; el contrato (template + variables + `idempotencyKey`, envío post-commit, sin token en logs) se cumple.
- **R-2 (paths de U-auth):** `loginAction`/`logoutAction`/`registerAction` viven en `src/features/auth-pages/actions/**` y no en `src/lib/auth/actions/**` como decía `tasks.md`: `.cursor/dependency-cruiser.cjs` prohíbe `src/lib/**` → `src/features/**` (error), y estas actions consumen Antifraude + Cuenta. Se agregaron señales `**/features/auth-pages/**`, `**/features/cuenta/**`, `**/lib/account/**`, `**/lib/net/**` a `.cursor/sdd.paths.json`.
- **R-3 (V9/V11):** `/cuenta/giftcards` y `/cuenta/soporte-garantias` quedan **bloqueadas** por Entrega (U0.5). Se reemplazaron los mocks por un placeholder honesto (sin datos inventados) y se retiraron del sidebar.
- **R-4 (wallet `amount`):** se conserva el signo de `wallet_ledger.amount` (design §10.5 decía “sin signo”): el panel muestra abono/cargo y quitar el signo perdería información de la fuente.

### 17.3 Diferidos reales que quedan abiertos

| Ítem | Motivo | Disparador |
|---|---|---|
| U9/U11 | Bloqueadas por Entrega (D15) | Entrega cierra `content-envelope` + chat |
| **`BLOQUEADO-U7-U8-headers` (AC-S6/AC-V6)** | `src/proxy.ts` **no existe** en `feat/cuenta-app` (`git ls-files` vacío para `proxy.ts`/`middleware.ts`; `next.config.ts` sin `headers()`). La spec (enmienda 3) prohíbe que Cuenta cree middleware/headers propios: Storefront es dueño del matcher `/verificar-correo/:path*` + `/recuperar-contrasena/:path*`. Sin ese archivo, esas rutas con token en query string no emiten `Cache-Control: no-store` + `Referrer-Policy: no-referrer`. | Storefront mergea su `proxy.ts` a la rama base; ahí se verifica el matcher (test HTTP en HTML y `?_rsc=`) |

Cerrados en 17.4 (no son deuda): mutation de las políticas de auth + revocación y los tests nivel 3 con PG. Deuda menor declarada: manejador global de errores (500 no `problem+json`, preexistente en el repo), `correlationId` no visible en la UI, sin token-lint de literales visuales, `correlationId` de 5xx sin reporte a observabilidad.

### 17.4 Verify — evidencia (2026-12-08, `sdd-verify`)

| Gate | Evidencia |
|---|---|
| Recibo | `DATABASE_URL_TEST=…:5434/playnex_test PLAYNEX_TEST_PORT=5434 npm run sdd:verify` → 7 gates exit 0 |
| Runtime PG (endpoints/queries) | 16 casos contra `playnex_test` real: resumen/ajustes, pedidos paginados `(created_at,id)` + IDOR + cursor manipulado, billetera con cursor numérico (ids 79..104), perfil (allowlist), tokens (un solo vigente, vencido con reloj congelado, concurrencia 5→1), registro (nueva/existente con el mismo trabajo, carrera G5), cambio de password (revoca todas menos la actual, password actual inválida, política), reenvío de verificación, reset (hash + revoca sesiones + sesión nueva, rollback por política y por deny de borde), solicitud genérica anti-enumeración. **42 tests del módulo, 0 fail, 0 skipped** |
| Bug corregido (verify) | `account-wallet.ts` usaba `ORDER BY id DESC` sobre el alias `id::text` → orden lexicográfico (99 > 104) y cursor roto al cruzar 100. Ahora `ORDER BY wallet_ledger.id DESC`; el test fija ids 79..104 (`OVERRIDING SYSTEM VALUE`) para que sea determinista |
| Hardening (verify) | Cursor manipulado en pedidos (`|no-uuid`) y billetera (`1e20`, `-1`) ya no llega a `$n::uuid`/`$n::bigint` (antes 500): se ignora y se sirve la primera página |
| Mutation (nivel 3) | `npm run mutation:cuenta` — Stryker sobre `password-policy.ts`, `user-token-policy.ts` y `revoke-all-sessions.ts` (AC-Q3): **100.00 % (66/66 killed, 0 survived)**. `OptionalChaining` excluido: el bag de opciones siempre se pasa (mutante equivalente) |
| Lenguaje visual | El shell móvil usaba glifos `☰`/`✕` como ícono → reemplazados por `MenuIcon`/`CloseIcon` existentes (`src/features/account/components/account-nav-icons.tsx`). Cero hex/spacing literales en `features/cuenta`, `features/auth-pages`, `app/(cuenta)` |
| Error contract | Rutas nuevas: POST-only, `toProblemResponse` (RFC 9457 con `code` + `correlationId`), `Cache-Control: no-store`; 401 antes de tocar el body en las rutas con sesión. El `UPDATE` de perfil salió del controller a `lib/account/queries/account-profile.ts` |
| Higiene | Sin `console.log` de debug en `src/lib/account`, `features/cuenta`, `features/auth-pages`, `app/(cuenta)`, `app/api/account`, `app/api/auth/password-reset`; `email_verify_consumed` ahora loguea `userId` (antes `null`) |

---

## 18. Apply ciclo 2 — evidencia (2026-12-10, worktree `playnex-cuenta-apply2`)

### 18.1 U9 — `/cuenta/giftcards` (parcial, AC-P5)

| Ítem | Detalle |
|---|---|
| Implementado | `src/lib/account/queries/account-giftcards.ts` + `AccountGiftcardDTO`/`AccountGiftcardsDTO` en `src/lib/account/dto/types.ts` + `tests/cuenta/giftcards.integration.test.ts` |
| Query (AC-P5, tal cual el spec) | `orders.user_id = $1`, `deliveries.status='delivered'`, `deliveries.content_enc IS NOT NULL`, `order_items.fulfillment_type IN ('own_stock','provider_code','provider_topup')`; nunca selecciona `content_enc`; `LIMIT 50` |
| Tests | Aislamiento por usuario; exclusión de `manual_chat` y de entregas no `delivered`; allowlist exacta del DTO; tope de 50 filas |
| Commit | `9d78676 feat(cuenta): listar contenido digital entregado del usuario (AC-P5)` — 264 líneas, `sdd:verify` exit 0 |
| Sin cambios | No hay ruta de reveal, ni botón “Ver contenido”, ni UI de giftcards en este commit |

### 18.2 Deuda declarada — AC-P6 / AC-P6b (reveal por ítem): RESUELTA POR ENMIENDA (2026-12-10)

| Campo | Detalle |
|---|---|
| **Qué faltaba** | `POST /api/account/deliveries/[orderItemId]/content` (contenido aplanado ≤50 filas / valor ≤2000, `no-store`, rate limit) y su botón en `/cuenta/giftcards` |
| **Por qué** | `design.md §10.4` ordenaba descifrar con el keyring de Entrega, lo que obligaba a Cuenta a importar `features/entrega/infra/keyring` (`features-se-consumen-por-indice`). Entrega **no exponía** lector por ítem: su único puerto (`OrderDeliveryViewPort`) es por pedido y su `OrderDeliveryItemDTO` no lleva `orderItemId` |
| **Resolución** | **Enmienda 5 de `specs/entrega-chat` (fundida 2026-12-10):** `DeliveryContentPort` (`ports/delivery-content-port.ts` + `application/get-item-content.ts`, AC-E19/AC-E19b) — autoriza con `canRevealOrderContent`, descifra con su keyring y aplana con `flattenForView`; 404 sin filtrar; rate limit; `no-store`. `design.md §10.4` de esta spec quedó ajustado: Cuenta consume **solo** el puerto (sin keyring local). Implementación de referencia validada: `/root/proyectos/_parking-cuenta-u9-b/` |
| **Pendiente de apply** | Cablear el puerto en la U9 de Cuenta (ruta + botón), según `tasks.md` U9 actualizado |
| **Mientras tanto** | El contenido entregado **se ve en `/pedido/[token]`** (Storefront); `/cuenta/giftcards` lista sin contenido y el reveal falla cerrado (la ruta no existe ⇒ 404) |

### 18.3 Desviación de SQL a reconciliar

- **AC-P5 se aplicó tal cual el spec.** `design.md §10.4` agrega además `o.status = 'completed'` y `oi.fulfillment_status = 'delivered'`, que el AC no pide. **No se agregó** el filtro más estricto; queda para reconciliar en la misma enmienda de Entrega (§18.2).

### 18.4 Correos de reembolso (AC-RE-1…4) — IMPLEMENTADO (owner Checkout, autorizado por el DEV)

| Ítem | Detalle |
|---|---|
| Plantilla | Variante `pagos.refund_state` en el union `TransactionalEmailMessage` (`src/features/checkout/lib/email/transactional-email.ts`): texto simple con el estado traducido (`solicitado/aprobado/completado/rechazado`) y `orderCode` opcional |
| Consumidor | `src/features/checkout/lib/email/refund-state-email.ts`: claim `queue='email' AND type='pagos.refund_state'` con `FOR UPDATE SKIP LOCKED`, reusando los helpers de jobs de Entrega (`markJobDone`/`markJobDead`/`requeueJob`); recupera `processing` colgados y no reenvía un `dedup_key` ya `done` |
| Tick | `POST /api/internal/jobs/email-tick` con Bearer `CRON_SECRET` timing-safe (patrón de `fulfillment-tick`). Cola propia: no consume `fulfillment` ni `post_payment` |
| AC-RE-2 | El render nunca incluye `reason`, `guest_whatsapp`, montos, tokens ni datos de otro usuario: el test inspecciona el **cuerpo y el asunto reales** del adapter |
| AC-RE-3 | `retryable` ⇒ `pending` con backoff; `retryable:false` o intentos agotados ⇒ `dead` + alerta estructurada (`email.refund_state.dead`) |
| AC-RE-4 | El productor no cambia y el consumidor **no** lee ni escribe `refunds`: un fallo de correo nunca revierte el estado |
| Flujo punta a punta | `tests/checkout/refund-state-email-flow.test.ts`: `requestRefund` → job → tick → correo «solicitado»; `approveRefundRequest` → job → tick → correo «completado»; 2 jobs `done`, 2 correos, cero duplicados al repetir el tick |
| Commits | `1755846` (plantilla + worker), `855b2c5` (tests del worker), `8439444` (tick + tests de auth) |

**Deuda menor:** el comentario de `tests/pagos/refund-notification.test.ts:5-7` («el worker real… todavía no existen») quedó desactualizado; `tests/pagos` es del owner Pagos y no se tocó en esta unidad.

### 18.5 U11 — `/cuenta/soporte-garantias` (AC-P8) — IMPLEMENTADO

| Ítem | Detalle |
|---|---|
| Lector | `listRequests` de Entrega-Chat (`listByUser`) con el `userId` de la sesión: Cuenta **no** duplica la query ni crea ruta de detalle (prohibido por la spec) |
| UI | `src/features/cuenta/components/support/support-requests-list.tsx` + etiquetas de tipo/estado de solicitud y de reembolso en `status-labels.ts`. Sin WhatsApp, sin «crear ticket», sin mock |
| Tests | Aislamiento por usuario (terceros e invitados fuera), allowlist exacta del DTO (sin `guest_email`, hash, `order_id`), motivo interno de rechazo fuera del DTO, rechazo sin sesión, pantalla `force-dynamic` sin canales retirados |
| Commit | `26193b2` |
| Reconciliación | `tasks.md` preveía `src/lib/account/queries/account-conversations.ts`; **no se creó** porque `src/lib/**` no puede importar `src/features/**` (arch-guard `compartido-no-importa-features`, severidad error). La página consume el feature directamente desde `app/` |

### 18.6 Storefront D8 / AC-SF-21 — IMPLEMENTADO

| Ítem | Detalle |
|---|---|
| Cambio | `POST /api/orders/[token]/link` resuelve `emailVerified` con `loadAccountSettings(pool, session.userId)`; la lógica vive en `src/features/checkout/lib/link-order.ts` (`linkOrderForSession`) con loader inyectable |
| Caminos | sin sesión ⇒ 401 `UNAUTHENTICATED`; `emailVerified=false` o cuenta inexistente (`null`) ⇒ 403 `EMAIL_NOT_VERIFIED` fail-closed; verificado ⇒ 200 `{ linked: true }`; token inválido/ya vinculado ⇒ 404 (sin cambio) |
| Sin tocar | `SessionDTO` y Acceso (sellados): el flag es de Cuenta; el loader recibe el `userId` de la **sesión**, nunca un id del request (test de IDOR) |
| Tests | `tests/storefront/link-order.test.ts`: tres caminos con fake del loader + pedido de invitado real en PG, status HTTP real vía `toProblemResponse`, 404, y guard de regresión contra `emailVerified: false` hardcodeado |
| Commit | `67e76e4` |
| Pendiente del owner | `specs/storefront/design.md:187` y `tasks.md:105` siguen describiendo el flag hardcodeado (deriva ítem 12 de esa spec): se alinean cuando Storefront lo selle |

## 19. Apply ciclo 2 (bis) — evidencia (2026-12-12, worktree `playnex-reveal`, rama `feat/reveal-cierre`)

### 19.1 U9 — AC-P6 / AC-P6b: reveal por ítem — IMPLEMENTADO

| Ítem | Detalle |
|---|---|
| Qué se cierra | La deuda de §18.2: `/cuenta/giftcards` ya revela el contenido entregado por ítem, y la ruta que faltaba existe |
| Ruta | `POST /api/account/deliveries/[orderItemId]/content` (`src/app/api/account/deliveries/[orderItemId]/content/route.ts`): sesión obligatoria (401 sin ella), `no-store` en todas las respuestas, problemas en RFC 9457 |
| Dueño del descifrado | Entrega, vía `DeliveryContentPort` (`getItemContent`, AC-E19/E19b). Cuenta **no** importa `features/entrega/infra/keyring` ni consulta `deliveries`: recibe filas ya aplanadas |
| UI | `src/features/cuenta/components/giftcards-list.tsx`: botón por giftcard que hace el reveal contra la ruta y muestra `{label, value}[]`; error de negocio sin filtrar internos |
| Tests | Entrega `tests/entrega/delivery-content.test.ts` (BD real): dueño ve filas aplanadas y nunca el blob, admin ⇒ 404, ítem ajeno y sin delivery ⇒ el mismo 404 sin filtrar, id malformado ⇒ 404 sin tocar la BD, rate limit ⇒ 429. Cuenta `tests/cuenta/delivery-content-isolation.test.ts`: guard de que `features/cuenta` no importa `entrega/infra` ni consulta `deliveries`. La ruta HTTP no tiene test propio: se apoya en el puerto ya cubierto |
| Commits | Entrega `1b9aded` (puerto) · Cuenta `45fa2f9` (ruta + UI + tests) |

### 19.2 U11 — aviso de solicitud cerrada (AC-C18) — IMPLEMENTADO

| Ítem | Detalle |
|---|---|
| Cambio | `src/features/cuenta/components/support/support-requests-list.tsx`: si la solicitud está `closed` muestra «Solicitud cerrada» y no ofrece acciones; el estado viene del cierre trazado de Chat (`closed_by_type`) |
| Sin tocar | La spec sellada: la redacción espejo propuesta sigue en `specs/cuenta/ENMIENDA-cierre-solicitudes.md` |
| Commit | `9806911` |

**Verify:** ambos commits con `npm run sdd:verify` exit 0 (15 gates con BD real en `:5433`) y worktree == index al momento del commit.
