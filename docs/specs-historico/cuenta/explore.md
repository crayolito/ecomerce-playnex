# Explore — Cuenta del cliente + verificación de correo + recuperación

> Feature: `cuenta` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03
> Modo: **SOLO SPECS**. Única escritura de esta fase: `specs/cuenta/*`. Sin código de app, sin `package.json`, sin `schema.sql`, sin `.cursor/`, sin Dokploy, sin gate.
> Fuente de verdad: repo (`db/migrations/`, `src/`, `data/`, `specs/`). Si algo contradice estas notas, gana el repo.

---

## Memoria previa consultada

Engram no se invocó en esta sesión (`mem_*` no disponible en el catálogo dinámico; el CLI `engram` no se usó para no bloquear). Fuente de verdad = artefactos en disco + repo. Se releyó `specs/acceso/*` completo antes de escribir.

---

## 1. Problema que esta feature cierra

`specs/acceso/spec.md` cerró sesión/rol/login server, y dejó **deuda explícita** (AC-S4.8 / deudas §“Pedido incompleto”):

- verificación de correo,
- recuperación de contraseña,
- endpoint de cambio de contraseña que llame `revokeAllSessions(userId)`.

`specs/checkout/spec.md` también arrastra la deuda `email_verified_at` y el vínculo de pedidos de invitado (`EMAIL_NOT_VERIFIED`, `Link`).

Y las rutas `/cuenta/*` existen **solo como UI mock** (`data/account.ts` + `src/features/account/*`), sin sesión real, sin BD y con acciones falsas (recarga de billetera, ticket ficticio, avatar).

Esta feature cierra las tres cosas: ciclo de vida de la cuenta (verificar / recuperar / ajustar) + lectura real de `/cuenta/*`.

---

## 2. Evidencia de schema (lo que YA existe)

Fuente: `db/migrations/0001_baseline.sql` y `db/migrations/0002_sessions.sql`.

| Tabla/columna | Estado | Uso en esta feature |
|---|---|---|
| `users.email_verified_at timestamptz` | **Existe** (`0001` L90) | Se setea al consumir token de verificación. **No** se agrega columna |
| `users.password_hash text NOT NULL` | Existe | Reusa Argon2id de Acceso (`src/lib/auth/password.ts`) |
| `users.full_name`, `users.phone` | Existen | Edición en `/cuenta/ajustes` |
| `users.status`, `users.deleted_at`, `users.anonymized_at` | Existen | Fail-closed: anonimizado/borrado ⇒ no se emite ni consume token |
| `uq_users_email_active` (`citext`, `WHERE deleted_at IS NULL`) | Existe | Un solo usuario activo por correo; base del vínculo de invitado |
| `sessions` (`0002`) | Existe | `revokeAllSessions` ya entregado; purga `purge_expired_sessions()` |
| `orders.user_id`, `orders.guest_email`, `orders.access_token_hash` | Existen | `/cuenta/ordenes` (propias) + vínculo de invitado (mecanismo de Checkout) |
| `orders.status`, `orders.currency`, `orders.total` | Existen | Estado y montos (servidor, `numeric`) |
| `order_items.fulfillment_status`, `quantity`, snapshots | Existen | Estado por línea |
| `deliveries.content_enc bytea`, `delivered_at`, `source` | Existe | Giftcards = contenido entregado (solo dueño, descifrado server-side) |
| `wallets.balance numeric(14,2) CHECK (>=0)` | Existe | Saldo BOB solo lectura |
| `wallet_ledger` (`entry_type`, `amount`, `balance_after`, `created_at`, único `idempotency_key`) | Existe, append-only | Ledger solo lectura |
| `conversations.user_id`, `topic`, `status`, `last_message_at` | Existe | `/cuenta/soporte-garantias` = lista de conversaciones propias |
| `messages` | Existe (sin uso) | **Enmienda 2:** el hilo `/chat/[id]` **no existe**; la solicitud se abre en la superficie de Entrega-Chat (`/cuenta/soporte-garantias`). Cuenta no lee `messages` ni reimplementa el chat |
| `audit_log` | Existe | Eventos de seguridad (verificación, reset, cambio de password) |
| `jobs` | Existe | Envío de correo asíncrono (patrón Checkout) |

**No existe** ninguna tabla de tokens de un solo uso (verificación / reset). `schema.sql` L24 dice explícitamente que no incluye sesiones/refresh tokens; tampoco tokens de cuenta.

### Orden de migraciones (reservado, no tocar)

`0001_baseline` → `0002_sessions` → `0003_catalogo` → `0004_checkout` → `0005_pagos` → `0006_antifraude` → `0007_entrega_chat` → `0008_vemper` → (`0009` **sin asignar**) → **`0010_cuenta.sql`** (esta feature, aditiva).

No se edita `schema.sql` canónico; el dump regenerado es un chore fuera de ciclo.

---

## 3. Evidencia de código (Acceso ya entregado)

| Pieza | Path | Contrato real (leído) |
|---|---|---|
| Token opaco | `src/lib/tokens/opaque-token.ts` | `generateOpaqueToken(): { plaintext, hash }` (32 bytes); `hashOpaqueToken`; `verifyOpaqueToken` timing-safe |
| Sesión | `src/lib/session/get-session.ts` | `getSession(deps): Promise<SessionDTO \| null>`; relee rol/estado |
| Revocación | `src/lib/session/revoke-all-sessions.ts` | Revoca todas las sesiones del `user_id` |
| Creación/rotación | `create-session.ts`, `rotate-session.ts`, `rotation-order.ts` | TX + cookie post-commit |
| Cookie | `cookie.ts`, `cookie-options.ts`, `types.ts` | `playnex_session`, HttpOnly/Secure/Lax, 30d abs / 7d idle / throttle 5min |
| Password | `src/lib/auth/password.ts` | `hashPassword` / `verifyPassword` con `@node-rs/argon2` m=19456 t=2 p=1 |
| Login | `src/lib/auth/login.ts` | Zod → rate limit IP+cuenta → Argon2 → TX rotación; `INVALID_CREDENTIALS` uniforme; **no** exige `email_verified_at` |
| Rate limit | `src/lib/rate-limit/memory-rate-limit.ts` | `checkRateLimit`, `resetRateLimit`, `checkLoginRateLimits` (10/15min IP, 5/15min cuenta), Map in-process |
| Errores | `src/lib/errors/{codes,problem,action-error,correlation,shapes}.ts` | `UNAUTHENTICATED/FORBIDDEN/RATE_LIMITED/INVALID_CREDENTIALS/VALIDATION_FAILED`; RFC 9457 + shape Action |
| Pool | `src/lib/db/pool.ts`, `with-transaction.ts` | `getPool()` único; TX helper disponible |

**Observación menor (no bloquea):** `Clock` está declarado dos veces (`src/lib/session/types.ts` y `src/lib/rate-limit/memory-rate-limit.ts`) con la misma forma. Esta feature **reusa** uno; no unifica tipos (sería refactor ajeno).

**Gaps reales para esta feature:**

1. No hay caso de uso de **registro** (`/register` es UI estática). Sin registro no hay disparo natural de verificación para cuentas nuevas.
2. No hay **tokens de un solo uso** ni purga.
3. No hay **puerto de correo implementado**. `package.json` tiene `@react-email/components` y script `email:dev`, y hay plantillas en `emails/` (entrega manual / credenciales), pero **no** hay cliente de envío. Vendor cerrado: **Gmail SMTP** (variables en `.env.example`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`); el adaptador implementa el puerto `TransactionalEmail` de Checkout.
4. Las rutas `/cuenta/*` no tienen guard de sesión ni datos reales.

---

## 4. Dependencia crítica: Checkout

`specs/checkout/` (aprobación DEV **pendiente**, gate sin sellar) define en su `spec.md`/`design.md`:

- puerto tipado **`TransactionalEmail`** (adaptador **Gmail SMTP**; firma alineada en ambas specs);
- **Turnstile** Must en guest create + recover; verify server **pre-TX**; `CAPTCHA_FAILED`;
- `Link` de pedidos de invitado + `EMAIL_NOT_VERIFIED`;
- `recover` de pedidos (últimos 10) genérico + Turnstile.

Pero **el código de Checkout no existe** y el puerto `TransactionalEmail` **no está definido en el repo** (grep sin resultados fuera de una referencia genérica de skill). Consecuencia para esta fase:

- Se **consume** el puerto y no se define otro (`spec` lo declara; `design` fija la forma esperada de llamada).
- Se marca **RECONCILIAR** con `specs/checkout` cuando su design aterrice: firma exacta, si el envío se encola en `jobs`, y el contrato de `Link`/`claim`.
- El vínculo de pedidos de invitado se **reusa**, no se reimplementa.

---

## 5. Estado del front (lo que hay que cablear / quitar)

Fuente: `src/app/(cuenta)/**`, `src/features/account/**`, `data/account.ts`, `data/account.types.ts`.

| Ruta | Hoy (mock) | Qué queda tras esta feature |
|---|---|---|
| `/cuenta` | `AccountSummary` con `accountMocks` | Resumen real (sesión, órdenes, saldo, estado de correo) |
| `/cuenta/ordenes` | `AccountOrders` con `MOCK_ORDERS`; tabs todas/pendientes/completadas/canceladas | Órdenes propias paginadas + estado real + bloque “vincular pedidos” |
| `/cuenta/giftcards` | `AccountGiftcards` + `GiftcardItem` con `codigo` en claro y toggle “Ver código” | Contenido entregado del dueño; **sin** código en el payload de lista; reveal server-side |
| `/cuenta/billetera` | `AccountWallet` con **recarga** (denominaciones + monto manual + `setSaldoCentavos`) | **Solo lectura**: saldo + ledger BOB. Se elimina la recarga |
| `/cuenta/soporte-garantias` | Tickets mock + modal “Crear ticket” + canal **WhatsApp** | Lista de conversaciones propias (`conversations.user_id`) que abren `/chat/[id]` |
| `/cuenta/ajustes` | Avatar + upload + presets michi; correo editable; **país**; contraseña; desactivar | Nombre, teléfono, cambio de contraseña; correo **solo lectura** + banner verificar/reenviar. Se elimina avatar, país, 2FA |
| `/login`, `/register` | UI estática (`features/auth-pages/*`) | `/register` se cablea al caso de uso de registro; `/login` sigue la deuda de Acceso (transporte HTTP no cableado) — **ver spec** |

Campos a **quitar** del front (pedido DEV): **2FA**, **avatar**, **país**, **WhatsApp como canal**. Hoy: `AccountUser.twoFactorEnabled`, toda la sección Avatar, `settings.countryCodeDefault`/`countryLabelDefault` + `<select>` de país, y el bloque “WhatsApp” + `buildWhatsAppHref` en `account-support.tsx`.

Nota: `data/support.ts` y `emails/lib/email-links.ts` usan WhatsApp; **no** se tocan en esta feature (soporte público y correos de Entrega). El recorte es solo dentro de `/cuenta/*`.

También hay nav placeholders (`Recompensas`, `Ser Creador`) en `account-sidebar.tsx`: **no** se tocan (no pedidos).

---

## 6. Decisiones ya cerradas (no reabrir)

Del prompt DEV + `specs/acceso`:

| Tema | Decisión |
|---|---|
| Sesión | Propia (cookie opaca + hash en BD + Argon2id). **No** Auth.js/Clerk |
| Anti-enumeración | Respuestas **siempre genéricas** (registro, recuperación, reenvío) |
| Rate limit | Login, registro, recuperación, verificación |
| Turnstile | Registro + “olvidé mi contraseña” |
| Correo | Reusar puerto `TransactionalEmail` de Checkout. **No** definir otro. Vendor: **Gmail SMTP** (riesgo aceptado; migrar a transaccional = diferido #2) |
| Billetera | **Sin recarga**: solo saldo + ledger de solo lectura, BOB |
| Front | Quitar 2FA, avatar, país, WhatsApp como canal |
| Migración | `0010` aditiva |

Decisiones **delegadas a esta spec** (se fijan y justifican en `spec.md`): si el login puede operar sin verificar; si el cambio de correo entra o se difiere; qué datos muestra “giftcards”.

---

## Blast radius (codegraph)

> Flujos conectados según la evidencia del repo (ver §3 y §9). El grafo quedó re-indexado como primer gate del recibo; las llamadas citadas abajo salen de `src/lib/**` y `src/features/**` ya leídos en esta fase.

| Flujo conectado | ¿El cambio lo TOCA? | Test hoy | Nivel requerido |
|---|---|---|---|
| **Login** (`src/lib/auth/login.ts`) | **Sí (indirecto)**: no bloquea por `email_verified_at`; sí agrega rate limit de “cuenta no verificada” en pantalla. No se modifica el use case | Acceso nivel 3 (unit) | No degradar; tests de no-regresión |
| **Registro** (nuevo) | **Sí**: crea `users`, hashea password, sesión, emite token | No existe | **Nivel 3 + mutation** |
| **Sesiones** | **Sí**: `revokeAllSessions` al resetear password y al cambiar password; se conserva la actual en cambio | Nivel 3 Acceso | Nivel 3 + mutation (revocación) |
| **Vínculo pedidos invitado** (`orders.guest_email` + `Link` Checkout) | **Sí**: gate `email_verified_at`; se reusa `Link` | No existe (Checkout pendiente) | Nivel 3 (IDOR/BOLA) |
| **Checkout `recover`** | **Sí (contrato)**: comparte Turnstile y respuesta genérica | No existe | RECONCILIAR |
| **Pagos / billetera** | **Sí (lectura)**: `wallets` + `wallet_ledger` | Pagos pendiente | Nivel 2–3 (DTO allowlist) |
| **Entrega-chat** | **Sí (lectura)**: `conversations` propias y contenido entregado | Entrega pendiente | Nivel 3 (IDOR) |
| **Antifraude** | **No** (no lee cuenta) | — | — |
| **Catálogo / precios** | **No** (esta feature no calcula precios). Riesgo de caché compartida por datos de usuario | — | Assert `no-store` |
| **`audit_log`** | **Sí (escritura)** | — | Nivel 2 |
| **`jobs` (envío de correo)** | **Sí**: encolar o enviar post-commit | — | Nivel 3 (no bloquear TX) |
| **Migración `0010`** | **Sí**: tabla nueva + función de purga | — | Apply/rollback gated |

**Candidato #1 a romperse en silencio:** que el “reveal” de giftcards devuelva el contenido en el HTML del listado (quedaría en caché de proxy, historial o logs) o que `/cuenta/*` se marque con `use cache` y sirva datos de otro usuario. Se trata en `spec` con AC explícitos (`no-store` + DTO allowlist + fetch on demand).

---

## 8. Riesgo y tamaño

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | **Grande** | 2 flujos de auth nuevos + registro + 6 pantallas + migración + puerto de correo + tests/mutation |
| **Riesgo** | **ALTO** | Auth, tokens, recuperación de cuenta (account takeover si falla), IDOR en 6 lecturas, secretos en respuestas, caché compartida |
| **Complejidad de dominio** | Media-alta | Tokens de un solo uso con propósito, anti-enumeración, revocación selectiva vs total, vínculo invitado |
| **Reversible** | Parcial | Código reversible; `0010` deja tabla/datos de tokens (rollback DDL explícito) |
| **Volumen** | Desconocido | No se inventa: fixtures chicos + mutation sobre lógica; retención de tokens operativa |

---

## 9. Estado de tests de los flujos afectados

| Flujo | Hoy | Requerido |
|---|---|---|
| Emisión/consumo/expiración de token | No existe | **Nivel 3 + mutation** |
| Revocación de sesiones al resetear | Existe la función (Acceso) | **Nivel 3 + mutation** (llamada desde el flujo) |
| Registro | No existe | **Nivel 3** (Turnstile, rate limit, anti-enum) |
| Verificación de correo | No existe | **Nivel 3** (un solo uso, concurrencia, escaneo de link) |
| Recuperación de contraseña | No existe | **Nivel 3** (genérico, expiración, revoke-all) |
| `/cuenta/*` lecturas | Mock | **Nivel 3 IDOR** + DTO allowlist + `no-store` |
| Migración `0010` | No existe | Apply/rollback gated en `playnex_test` |

Segundo eje obligatorio: **concurrencia** (doble consumo de token), **tiempo** (expiración con clock inyectable), **contrato** (DTO allowlist / reuse `getSession`), **invariante** (`email_verified_at` monotónico; token de un solo uso).

---

## 10. NO VERIFICADO (no se da por cierto)

| ID | Dato | Estado | Dueño |
|---|---|---|---|
| `Q-CHECKOUT-EMAIL-PORT` | Firma del puerto `TransactionalEmail` alineada en specs; **código aún no existe** en el repo | **NO VERIFICADO** (código) | Checkout / cuenta-apply (RECONCILIAR) |
| `Q-CHECKOUT-LINK-CLAIM` | Contrato exacto de `Link`/`claim` de pedidos de invitado y semántica de `EMAIL_NOT_VERIFIED` | **NO VERIFICADO** | Checkout |
| `Q-MIGRATION-0009` | Slot `0009` sin asignar (¿reservado?) | **NO VERIFICADO** | DEV |
| `Q-ORDERS-CURRENCY` | `orders.currency` CHECK solo `BOB` en `0001`; Checkout `0004` lo amplía a `BOB|USD` | **NO VERIFICADO** (dependencia de orden) | Checkout |

> Cerrado (no son preguntas): vendor = Gmail SMTP; captcha = Cloudflare Turnstile. Nombres env Turnstile site/secret = **NO VERIFICADO** (no están en `.env.example`; falla cerrada). Ver tabla de cruce en `STATUS.md`.

---

## 11. Fuera de scope de esta feature

- Migrar Gmail SMTP → Postmark/Resend/SES (diferido #2); el consumo del puerto + adaptador Gmail sí entra.
- Cambiar la decisión de sesión de Acceso (cookie/Argon2/TTLs).
- Reimplementar el chat de Entrega o el vínculo de pedidos (se reusan).
- Recarga de billetera (explícitamente eliminada).
- Avatar, 2FA, país, WhatsApp como canal (se quitan).
- Editar `schema.sql`, `sdd.paths.json`, `.cursor/`, Dokploy, o specs vecinas.
- `sdd-gate approve` y `sdd-apply` (los ejecuta el DEV en sesión nueva).

---

## Propiedades del cambio

Resumen de las propiedades que disparan controles de la constitución (todas ya sustentadas en las secciones de arriba):

| Propiedad | ¿Aplica? | Dónde |
|---|---|---|
| **Toqué datos personales** (email, password, sesión, pedidos, ledger) | **Sí** | §1, §3, §5 — registro, verificación, reset, panel de cuenta |
| **Migración de esquema** | **Sí, aditiva** (`0010`: tabla de tokens + índices únicos + función de purga; rollback con `DROP`) | §2, §8 |
| **Contrato que cruza capas/servicios** | **Sí** — contrato de Server Action `{ ok: true, … }` / `{ ok: false, error: { code, correlationId, fields? } }` (enmienda 4 de `spec.md`) y DTO allowlist en lecturas | §6, §7 |
| **Dinero** | **Lectura solamente** — saldo/ledger BOB, sin recarga ni escritura | §5, §7 |
| **Auth / sesión** | **Sí** — registro, verificación de correo, recuperación, revocación selectiva vs total | §3, §6 |
| **Runtime (edge/node)** | **Sí** — Route Handlers con pool Postgres (node), más el matcher del `src/proxy.ts` de Storefront | §4, §7 |
| **Caché compartida** | **Sí** — `/cuenta/*` con `force-dynamic` + `no-store` y DTO allowlist | §7 (candidato #1) |
| **Antifraude** | **Sí** — señales pre-login (userId null) y post-login antes de emitir cookie (D12/D13/D18) | §4, §7 |

Preguntas abiertas de esta fase: las de §10 (`Q-CHECKOUT-EMAIL-PORT`, `Q-CHECKOUT-LINK-CLAIM`, `Q-MIGRATION-0009`, `Q-ORDERS-CURRENCY`). No se agregan nuevas sin evidencia.

---

## Ciclo 2 — re-exploración (2026-12-10) — U9/U11 desbloqueadas + correos de reembolso

> Reapertura SOLO SPECS. La evidencia cambió desde el ciclo original: Entrega-Chat, Storefront, Pagos-Reembolsos y Admin-Wire ya están en `main` (`c936d1f`). Todo lo de abajo se verificó archivo:línea en esta sesión; el grafo se re-indexó como primer gate del recibo.

### Blast radius (codegraph) — ciclo 2

| Flujo conectado | ¿El cambio lo TOCA? | Evidencia real | Nivel |
|---|---|---|---|
| **U9 giftcards / reveal** | **Sí (desbloquea)** | `flattenForView` (`src/features/entrega/domain/content-envelope.ts:109-150`); `canRevealOrderContent` (`src/features/entrega/domain/access-policy.ts:20-34`, firma `resource + viewer{role}`); `deliveries` (`db/migrations/0001_baseline.sql:501-517`); `order_items.fulfillment_type` (`0001:235`) | Nivel 3 (IDOR + secretos) |
| **U11 soporte-garantías** | **Sí (desbloquea)** | `listByUser` (`src/features/chat/data/conversations.ts:181-195`); `requestRefund` (`src/features/payments/lib/request-refund.ts:129-299`); `REFUND_ORDER_NOT_RELEASED` (`src/features/payments/lib/request-refund.ts:154-156`); `PaymentRefundPort` (`specs/entrega-chat/design.md` §contrato) | Nivel 3 (IDOR + contrato) |
| **Correos de reembolso (`jobs`)** | **Sí (gap)** | productor `enqueueRefundStateJob` (`src/features/payments/lib/refund-notification.ts:25-52`); puerto `TransactionalEmail` sólo 3 plantillas (`src/features/checkout/lib/email/transactional-email.ts:5-32`); sin worker de `queue='email'` | Nivel 3 (outbox/recovery) |
| **Email verificado Storefront** | **Sí (contrato)** | `SessionDTO` sin flag (`src/lib/session/types.ts:2`); `loadAccountSettings → AccountSettingsDTO.emailVerified` (`src/lib/account/queries/account-summary.ts:55-73`); `link` hardcodea `emailVerified:false` (`src/app/api/orders/[token]/link/route.ts:59-69`); `linkGuestOrderToUser` (`src/features/checkout/lib/order-access.ts:233-254`) | Nivel 3 (authz) |
| **Headers `/verificar-correo`, `/recuperar-contrasena`** | **No cambia; se refleja estado** | `tests/storefront/headers.test.ts` (matcher + `no-store`/`no-referrer` en HTML y RSC) | Ya probado |

**Riesgo del ciclo 2:** MEDIO. No se toca código; la enmienda alinea specs con contratos ya mergeados/sellados. El único gap real (worker/plantilla de reembolso) queda como propuesta cross-spec (**DECISIÓN DEV**), no como implementación.

**Contradicciones detectadas:** ver `spec.md` §«Reconciliaciones y contradicciones (cruce de specs, ciclo 2)» (C-C2C-1…6). Destacan: `viewer` sin `role` (resuelto), estado por ítem vs último refund por conversación (**DECISIÓN DEV**, owner Chat), `fulfillment_type` vs `deliveries.source` (resuelto), dueño del worker de correo (**DECISIÓN DEV**), email verificado vía Cuenta (resuelto en `specs/storefront`), nombre `AccountProfileDTO` vs `AccountSettingsDTO` (alias).

---

## 12. Lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias: `db/migrations/0001_baseline.sql`, `db/migrations/0002_sessions.sql`, `.cursor/skills/database/schema/schema.sql`, `specs/acceso/{explore,spec,design,tasks}.md`, `specs/checkout/{explore,spec,design,STATUS}.md`, `specs/pagos/{spec,design,STATUS}.md`, `specs/antifraude/STATUS.md`, `specs/entrega-chat/{spec,design,STATUS}.md`, `specs/catalogo/STATUS.md`, `src/lib/**`, `src/features/account/**`, `src/features/auth-pages/**`, `data/{account,auth-pages,support}.ts`, `emails/**`, `package.json`, `.env.example`, `.cursor/sdd.paths.json`.
