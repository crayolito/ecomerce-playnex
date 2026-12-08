# Tasks — Cuenta del cliente + verificación de correo + recuperación

> Feature: `cuenta` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-03
> Fuente: `specs/cuenta/{explore,spec,design}.md` (aprobación DEV **PENDIENTE**, gate **sin sellar**).
> **Esta fase no implementa nada.** Estas tareas las ejecuta `sdd-apply` en sesión nueva, después del OK del DEV y del sellado del gate.

---

## 0. Preflight (bloqueante, sin código de app)

| # | Tarea | Salida | Bloquea si |
|---|---|---|---|
| U0.1 | Releer `constitution.mdc` + `constitution-codigo.mdc` + `constitution-fases.mdc` y registrar prueba de lectura en el PR | Hashes de lectura | No se leyeron |
| U0.2 | Verificar si Checkout ya publicó el puerto `TransactionalEmail` (path + firma) y el `Link`/`claim` | Decisión: consumir tal cual / mapper | No existe → implementar el **consumo contra la forma de `design.md §5`** y marcar RECONCILIAR (no fork) |
| U0.3 | Turnstile: nombres site/secret **NO VERIFICADO** (no en `.env.example`); vendor correo = Gmail SMTP (`SMTP_*`) | Sin secret Turnstile ⇒ falla cerrada; `SMTP_*` presentes para adapter | Sin `secret` ⇒ Turnstile falla cerrado (no se agrega bypass) |
| U0.4 | Confirmar slot `0009` libre y `0010` disponible | `ls db/migrations` | `0010` tomado → parar y renumerar con el DEV |
| U0.5 | Verificar que Entrega exporte `flattenForView` (`src/features/entrega/domain/content-envelope.ts`) **y** `canRevealOrderContent` (`src/features/entrega/domain/access-policy.ts`), ambos `server-only` | Paths de import | No exportados → **U9 y U11 se bloquean** (no se reemplazan por un filtro propio ni por un descifrado ad-hoc) |
| U0.6 | Verificar Stryker (`npx stryker --version`) | Instalado o plan de instalación en el PR de U2 | Sin mutation no se cierra el ciclo (AC-Q3) |
| U0.7 | Baseline: `npm run test:unit`, `npm run sdd:verify`, `npm run sdd:arch` | Verde | Rojo preexistente se documenta, no se “arregla de paso” |
| U0.8 | **Estado de Acceso (verificado 2026-12-08):** use cases `login`/`createSession`/`getSession`/`revokeAllSessions` existen; **`src/app/api/auth/` no existe** y `/login` es UI mock | Registro en el PR | No es bloqueante: reset usa `createSession` y `/cuenta` usa `getSession`. Si el DEV pide login real, es trabajo de Acceso |
| U0.9 | Verificar firmas de Antifraude: `assertRegistrationAllowed` / `recordRegistrationFacts` / `assertLoginAllowed` | Paths de import | Cambió la firma → parar y RECONCILIAR (no reescribir el puerto) |

> Si U0.2/U0.5 dan “no existe”, **no** se inventa: se implementa contra el contrato documentado y se abre RECONCILIAR con la fase dueña. Sin `TODO` en el código.

| U0.10 | **Headers de rutas con token (enmienda 3):** verificar que el `src/proxy.ts` de Storefront incluya `/verificar-correo/:path*` y `/recuperar-contrasena/:path*` en el matcher. | Evidencia del matcher + test HTTP (HTML y `?_rsc=`) | Si falta ⇒ **no** crear `middleware.ts`/`headers()` en Cuenta: se abre dependencia con Storefront (`BLOQUEADO-U7-U8-headers`) |

---

## 1. Unidades de implementación (orden estricto)

### U1 — Migración `0010_cuenta.sql`

| Campo | Detalle |
|---|---|
| **Paths** | `db/migrations/0010_cuenta.sql`, `tests/cuenta/migration-0010.test.ts` |
| **Qué** | DDL exacto de `design.md §3`: `user_tokens`, 3 constraints, 4 índices, `purge_expired_user_tokens()`, grants prod/qa, `down` idempotente |
| **No** | No edita `0001`/`0002`/`schema.sql`; no `DROP` de tablas existentes; no cascade |
| **Tests** | Archivo contiene tabla/función/`migrate:down`; apply→down→up gated en `playnex_test` (patrón `tests/acceso/migration-0002.test.ts`); `test:pg-grants` sigue verde |
| **AC** | AC-M1…M5 |
| **Pronóstico** | ~90 líneas SQL + ~45 test |

### U2 — Dominio de tokens

| Campo | Detalle |
|---|---|
| **Paths** | `src/lib/account/tokens/{user-token-policy,issue-user-token,consume-user-token}.ts`, `tests/cuenta/tokens.test.ts`, `tests/cuenta/fixtures/*` |
| **Qué** | TTLs (24 h / 30 min), elegibilidad de usuario, emisión con invalidación previa + `FOR UPDATE`, consumo atómico `UPDATE … RETURNING`, error tipado `TOKEN_INVALID` |
| **Reusa** | `generateOpaqueToken`, `hashOpaqueToken` (`src/lib/tokens/opaque-token.ts`), `Clock` de sesión |
| **Tests** | Nivel 3: doble emisión invalida; consumo concurrente (uno gana); vencido == now; usuario suspendido/anonimizado/borrado; propósito cruzado (token de reset no sirve para verify) |
| **Mutation** | `user-token-policy.ts`, `issue-user-token.ts`, `consume-user-token.ts` — matar guardas de estado y TTL |
| **AC** | AC-T1…T6, AC-Q2 |
| **Pronóstico** | ~180 líneas TS + ~220 test |

### U3 — Consumo del puerto de correo + plantillas

| Campo | Detalle |
|---|---|
| **Paths** | `src/lib/account/links.ts`, `src/lib/account/email-send.ts`, `emails/cuenta/verificar-correo.tsx`, `emails/cuenta/recuperar-contrasena.tsx`, `emails/cuenta/cuenta-existe.tsx`, `tests/cuenta/email-send.test.ts` |
| **Qué** | Llamada post-commit al puerto `TransactionalEmail`; `idempotencyKey`; plantillas con `email-shell`; URLs absolutas sin WhatsApp |
| **No** | No define un segundo puerto; no instala SDK de proveedor; no loguea `variables` |
| **Tests** | Con doble del puerto: éxito, fallo retryable/no-retryable (no rompe la respuesta), ausencia de token en logs |
| **AC** | AC-E1…E4 |
| **Pronóstico** | ~120 líneas TS/TSX + ~90 test |

### U4 — Verificación de correo

| Campo | Detalle |
|---|---|
| **Paths** | `src/lib/account/email-verification.ts`, `src/app/api/account/email-verification/{resend,confirm}/route.ts`, `src/app/(auth)/verificar-correo/page.tsx`, `src/features/cuenta/components/verify-email-banner.tsx`, tests |
| **Qué** | Reenviar (sesión, rate limit, invalida anterior), confirmar (público, POST, TX: consume + `email_verified_at` monotónico), página con confirmación explícita (no consume en GET). `no-store` + `no-referrer` **vienen del `src/proxy.ts` de Storefront** (U0.10); la página solo `force-dynamic` y no pisa headers |
| **Tests** | Reenvío invalida el previo; confirmar dos veces (idempotente); token vencido/usado/invalidado ⇒ mismo `TOKEN_INVALID`; escaneo del link no consume; log sin token; **headers presentes en HTML y `?_rsc=` de `/verificar-correo`** |
| **AC** | AC-V1…V8, AC-S5, AC-S6 |
| **Pronóstico** | ~170 líneas + página ~90 + tests ~180 |

### U5 — Recuperación + cambio de contraseña

| Campo | Detalle |
|---|---|
| **Paths** | `src/lib/account/password-reset.ts`, `src/lib/account/change-password.ts`, `src/lib/session/revoke-all-sessions.ts` (agregar `revokeAllSessionsExcept`), `src/app/api/auth/password-reset/{request,complete}/route.ts`, `src/app/api/account/password/route.ts`, `src/app/(auth)/recuperar-contrasena/page.tsx`, tests |
| **Qué** | Solicitud genérica + Turnstile + rate limit; completar con TX única (consume → update hash → `revokeAllSessions` → **`assertLoginAllowed`** → `createSession`) y cookie post-commit; cambio de contraseña con actual y revocación selectiva |
| **Reusa** | `hashPassword`, `verifyPassword`, `revokeAllSessions`, `createSession`, `setSessionCookie`, `readSessionCookie`, `assertLoginAllowed` (Antifraude) |
| **Tests** | Respuesta idéntica para cuenta inexistente/suspendida/borrada; Turnstile: token inválido/ausente, siteverify `success:false`, timeout/red, secret ausente → `CAPTCHA_FAILED` sin crear token; fuera de TX; sin log del token; token inválido no cambia hash; reset revoca todo; **deny de `assertLoginAllowed` ⇒ rollback: token no consumido, hash sin cambiar, sin cookie**; cambio conserva la actual; concurrencia de dos cambios; `CURRENT_PASSWORD_INVALID`; headers de `/recuperar-contrasena` (HTML y `?_rsc=`) emitidos por el proxy de Storefront, no por la página |
| **Mutation** | `password-reset.ts` (orden de operaciones) y `revoke-all-sessions.ts` |
| **AC** | AC-R1…R8, AC-P9 (parte password), AC-Q2 |
| **Pronóstico** | ~250 líneas + 2 páginas ~120 + tests ~260 |

### U6 — Registro + cableado `/register`

| Campo | Detalle |
|---|---|
| **Paths** | `src/lib/account/register-user.ts`, `src/lib/account/password-policy.ts`, `src/app/api/auth/register/route.ts`, `src/app/(auth)/register/page.tsx`, `src/features/auth-pages/components/register-form.tsx`, tests |
| **Qué** | Zod estricto (sin `role`), rate limit, Turnstile, **`assertRegistrationAllowed` antes de Argon2/INSERT**, Argon2 siempre (anti-timing), INSERT o rama existente, token + correo post-commit, **`recordRegistrationFacts` post-commit**, `202 { ok: true }` uniforme, **sin** sesión (D10) |
| **No** | No reabre login ni política de sesión de Acceso; no reescribe el puerto de Antifraude |
| **Tests** | Alta nueva vs email existente = misma respuesta/status; no crea usuario duplicado; rol `customer` fijo; sin cookie; Turnstile falla (`CAPTCHA_FAILED`, secret ausente, timeout) sin crear usuario; rate limit; **deny del borde (IP/dominio/fingerprint) ⇒ `ACCESS_NOT_ALLOWED` sin usuario/token/correo y sin hashing**; `recordRegistrationFacts` falla ⇒ el alta sigue válida |
| **AC** | AC-G1…G8 |
| **Pronóstico** | ~160 líneas + UI ~80 + tests ~150 |

### U7 — Shell real de `/cuenta`

| Campo | Detalle |
|---|---|
| **Paths** | `src/app/(cuenta)/cuenta/layout.tsx`, `src/app/(cuenta)/cuenta/page.tsx`, `src/lib/account/queries/account-summary.ts`, `src/lib/account/dto/{types,mappers}.ts`, `src/features/cuenta/**` |
| **Qué** | Guard `getSession()` → redirect `/login?next=`; layout con datos reales; resumen (nombre, correo verificado, saldo BOB, órdenes); banner de verificación; `force-dynamic` + `no-store` |
| **Tests** | Sin sesión redirige; sesión ve sus datos; DTO allowlist; `Cache-Control` |
| **AC** | AC-P1, AC-P2, AC-S2, AC-S3 |
| **Pronóstico** | ~140 líneas + tests ~90 |

### U8 — `/cuenta/ordenes` + vínculo de invitado

| Campo | Detalle |
|---|---|
| **Paths** | `src/app/(cuenta)/cuenta/ordenes/page.tsx`, `src/lib/account/queries/account-orders.ts`, `src/features/cuenta/components/orders/**`, tests |
| **Qué** | Lista propia paginada (cursor), estados por pedido/ítem, tabs existentes; bloque de vínculo que reusa `Link`/`claim` de Checkout y traduce `EMAIL_NOT_VERIFIED` |
| **Dependencia** | `Q-CHECKOUT-LINK-CLAIM` — si el contrato no existe, el bloque queda cableado a la interfaz documentada y RECONCILIAR (sin endpoint nuevo) |
| **Tests** | IDOR: pedido de otro usuario ⇒ 404/vacío; paginación sin duplicados; pedido de invitado no aparece como propio; `EMAIL_NOT_VERIFIED` muestra banner |
| **AC** | AC-P3, AC-P4, AC-S1 |
| **Pronóstico** | ~150 líneas + tests ~120 |

### U9 — `/cuenta/giftcards` + contenido on demand

| Campo | Detalle |
|---|---|
| **Paths** | `src/app/(cuenta)/cuenta/giftcards/page.tsx`, `src/lib/account/queries/{account-giftcards,account-delivery-content}.ts`, `src/app/api/account/deliveries/[orderItemId]/content/route.ts`, `src/features/cuenta/components/giftcards/**`, tests |
| **Qué** | Listado sin contenido; `POST` de contenido autorizado con **`canRevealOrderContent` de Entrega** (`viewer={kind:'user',userId}`) — no un `JOIN ... o.user_id` propio; descifrado + `flattenForView` de Entrega; ≤50 filas; `no-store`; rate limit; estado derivado (no inventar “usada”) |
| **No** | No selecciona `content_enc` en el listado; no reimplementa descifrado ni la política de acceso |
| **Dependencia** | **Bloque B:** requiere Entrega U2/U8 (`access-policy.ts` + `content-envelope.ts`) en el árbol (U0.5) |
| **Tests** | Foreign item ⇒ `RESOURCE_NOT_FOUND`; payload de lista sin contenido; truncado a 50; `no-store`; rate limit; assert de que el módulo importado es el de Entrega (no hay filtro local) |
| **AC** | AC-P5, AC-P6, AC-P6b, AC-S1, AC-S2, AC-S3 |
| **Pronóstico** | ~130 líneas + tests ~130 |

### U10 — `/cuenta/billetera` (solo lectura)

| Campo | Detalle |
|---|---|
| **Paths** | `src/app/(cuenta)/cuenta/billetera/page.tsx`, `src/lib/account/queries/account-wallet.ts`, `src/features/cuenta/components/wallet/**`, tests |
| **Qué** | **Adaptar la UI al `WalletDTO`**: `balance` **string** (`numeric → text` formateado en servidor) + `ledger[]` paginado (`id DESC`); **se elimina** recarga, denominaciones y monto manual de `account-wallet.tsx`. Cero aritmética float en cliente |
| **Tests** | Sin wallet ⇒ saldo 0 (`"0.00"`) y ledger vacío; ledger de otro usuario no aparece; DTO sin `idempotency_key`/`created_by`; `balance` es string en el contrato; no existe control de recarga en el DOM |
| **AC** | AC-P7, AC-P10, AC-S2 |
| **Pronóstico** | ~90 líneas + ~60 test (neto negativo por borrar recarga) |

### U11 — `/cuenta/soporte-garantias`

| Campo | Detalle |
|---|---|
| **Paths** | `src/app/(cuenta)/cuenta/soporte-garantias/page.tsx`, `src/lib/account/queries/account-conversations.ts`, `src/features/cuenta/components/support/**`, tests |
| **Qué** | Lista de `conversations.user_id = session.userId`; abre el detalle **en la superficie que define Entrega-Chat** (`/cuenta/soporte-garantias`, C5) — **sin** `/chat/[id]`, que ya no existe; se elimina el canal WhatsApp y el modal **“crear ticket”** de esta pantalla (crear solicitud es de Entrega-Chat) |
| **Dependencia** | **Bloque B:** requiere la migración/chat de Entrega (`conversations`, `messages`) en el árbol |
| **Tests** | Conversación ajena no aparece; `no-store`; sin `guest_email`/`access_token_hash` en DTO |
| **AC** | AC-P8, AC-S1, AC-S2 |
| **Pronóstico** | ~100 líneas + ~70 test |

### U12 — `/cuenta/ajustes` (perfil + password; sin avatar/país/2FA)

| Campo | Detalle |
|---|---|
| **Paths** | `src/app/(cuenta)/cuenta/ajustes/page.tsx`, `src/app/api/account/profile/route.ts`, `src/features/cuenta/components/settings/**`, tests |
| **Qué** | `PATCH` nombre/teléfono (Zod `.strict()`); correo solo lectura + banner verificar/reenviar; cambio de contraseña (U5); **elimina** avatar/presets/upload, `<select>` país, `twoFactorEnabled`, “desactivar cuenta” |
| **Tests** | `email`/`role` en body ⇒ `VALIDATION_FAILED`; cambio de nombre persiste; sin avatar ni país en el DOM; correo no editable |
| **AC** | AC-P9, AC-P10, AC-S2 |
| **Pronóstico** | ~120 líneas + ~110 (neto por borrar avatar/país) + tests ~110 |

### U13 — Transversal: errores, rate limit, seguridad

| Campo | Detalle |
|---|---|
| **Paths** | `src/lib/errors/codes.ts` (+ `problem.ts` si hace falta), `src/lib/account/rate-limit-keys.ts`, `src/lib/account/security-log.ts`, tests |
| **Qué** | Códigos nuevos (`TOKEN_INVALID`, `PASSWORD_POLICY_VIOLATION`, `CURRENT_PASSWORD_INVALID`, `RESOURCE_NOT_FOUND`) con HTTP + títulos; keys de rate limit; logger de seguridad sin secretos; `no-store` centralizado |
| **Tests** | Mapeo code→status; `Retry-After`; sanitización de `detail`; logs sin token/password |
| **AC** | AC-Q5, AC-S4, AC-S5, AC-S7 |
| **Pronóstico** | ~100 líneas + ~90 test |

### U14 — Cierre: limpieza de mocks, suite y mutation

| Campo | Detalle |
|---|---|
| **Paths** | `package.json` (script `test:cuenta`), `scripts/run-cuenta-tests.mjs`, `tests/cuenta/**`, `stryker.config.mjs` |
| **Qué** | `/cuenta/*` deja de importar `data/account.ts`; `npm run test:cuenta` sumado a `test:unit`; mutation ejecutada sobre el set de `design.md §13.3`; `sdd:verify` + `sdd:arch` verdes |
| **No** | No borra archivos de `features/account` de otras fases sin OK; sólo deja de importarlos |
| **Tests** | Suite completa verde; mutation sin mutantes vivos; sin `TODO`/stub/mocks en producción |
| **AC** | AC-Q1…Q4, AC-P10 |
| **Pronóstico** | ~60 líneas config + informe de mutation |

### U14b — Retiro de UI (enmienda 2): recarga, 2FA, avatar, crear ticket

| Campo | Detalle |
|---|---|
| **Paths** | `src/features/cuenta/components/**`, `src/app/(cuenta)/cuenta/**`, `src/features/account/**` (solo dejar de importar), tests de DOM |
| **Qué** | Retirar de la UI de cuenta: control de **recarga** de billetera, **2FA** (`twoFactorEnabled`), **avatar** (presets/upload), `<select>` de país, bloque **WhatsApp** (`account-support.tsx`) y el mock de **crear ticket**. No se construyen reemplazos. `data/account.ts` deja de alimentar `/cuenta/*` |
| **No** | No borra archivos de `features/account` de otras fases sin OK; solo elimina el render/import desde `/cuenta/*` |
| **Tests** | DOM sin recarga/2FA/avatar/país/WhatsApp/crear ticket; `data/account.ts` sin importadores en `/cuenta/*`; `grep` de `twoFactorEnabled` y `account-support` vacío en `(cuenta)` |
| **AC** | AC-P10, AC-P8 |
| **Dependencia** | Ninguna de backend; puede ir en el mismo PR que U10/U11/U12 |
| **Pronóstico** | ~80 líneas eliminadas + ~50 test |

---

## 2. Matriz de migración

| Ítem | Valor |
|---|---|
| Archivo | `db/migrations/0010_cuenta.sql` |
| Tipo | **Aditiva** (CREATE TABLE + CREATE FUNCTION + GRANT) |
| Tablas nuevas | `user_tokens` |
| Tablas modificadas | **Ninguna** |
| Datos borrados | **Ninguno** en `migrate:up` |
| `migrate:down` | `DROP FUNCTION IF EXISTS` + `DROP TABLE IF EXISTS user_tokens` (idempotente) |
| Rol app | `SELECT/INSERT/UPDATE` en `user_tokens`; `DELETE/TRUNCATE` revocado; `EXECUTE` de la purga |
| Tests | `tests/cuenta/migration-0010.test.ts` (archivo + apply/down/up gated), `npm run test:pg-grants` |
| Rollback operativo | Revertir la migración borra los tokens pendientes; los `email_verified_at` ya seteados **no** se tocan (correcto: la verificación fue real) |

**Dump previo:** no aplica (no hay operación destructiva sobre datos existentes). Si en algún momento se decide `DELETE` de tokens, la purga es **retención operativa documentada** y no corre en el deploy.

---

## 3. Mapa tarea → AC

| Unidad | AC cubiertos |
|---|---|
| U0 | AC-PROC.1, AC-PROC.2 (precondición y orden) |
| U1 | AC-M1–M5 |
| U2 | AC-T1–T6 |
| U3 | AC-E1–E4 |
| U4 | AC-V1–V8 |
| U5 | AC-R1–R8, AC-P9 |
| U6 | AC-G1–G8 |
| U7 | AC-P1, AC-P2 |
| U8 | AC-P3, AC-P4 |
| U9 | AC-P5, AC-P6, AC-P6b |
| U10 | AC-P7 |
| U11 | AC-P8 |
| U12 | AC-P9, AC-P10 |
| U13 | AC-S1–S7, AC-Q5 |
| U14 | AC-Q1–Q4, AC-Q2 |
| U14b | AC-P10, AC-P8 |

---

## 4. Orden de PRs (encadenados, revertibles)

**Bloque A (no depende de Entrega):**
1. **PR-1**: U1 (migración) — solo SQL + test.
2. **PR-2**: U2 + U3 (tokens + correo) — sin UI.
3. **PR-3**: U4 + U5 (verificación + reset/cambio).
4. **PR-4**: U6 (registro + `/register` + puerto de borde de Antifraude).
5. **PR-5**: U7 + U8 (shell + órdenes).
6. **PR-6**: U10 + U12 (billetera + ajustes).
7. **PR-7**: U13 (transversal: errores, rate limit, seguridad).
8. **PR-8**: U14 (limpieza de mocks + suite + mutation).

**Bloque B (después de que Entrega cierre content-envelope + chat):**
9. **PR-9**: U9 (`/cuenta/giftcards` + contenido on demand con `canRevealOrderContent`).
10. **PR-10**: U11 (`/cuenta/soporte-garantias`).

U9 y U11 no arrancan hasta que `canRevealOrderContent`, `flattenForView` y `conversations` existan en el árbol; no se cablean contra suposiciones.

Ningún PR necesita el anterior mergeado para compilar si se respetan los contratos; la migración va primero para que los tests de integración la encuentren.

---

## 5. Pronóstico

| Unidad | Líneas aprox. | Riesgo |
|---|---|---|
| U1 | ~135 | Bajo (aditiva) |
| U2 | ~400 (código + test) | **Alto** (invariantes de token) |
| U3 | ~210 | Medio (puerto no verificado) |
| U4 | ~440 | **Alto** (un solo uso + scanner) |
| U5 | ~630 | **Alto** (account takeover) |
| U6 | ~390 | **Alto** (anti-enum + Turnstile) |
| U7 | ~230 | Medio |
| U8 | ~270 | **Alto** (IDOR/vínculo) |
| U9 | ~260 | **Alto** (secretos) |
| U10 | ~150 | Bajo |
| U11 | ~170 | Medio |
| U12 | ~340 | Medio |
| U13 | ~190 | Medio |
| U14 | ~120 + mutation | Medio |
| U14b | ~80 eliminadas + ~50 test | Bajo (solo UI) |

Total ≈ **3.900–4.400 líneas** entre código, UI, tests y config. Es una fase **grande**; el pipeline completo se justifica (auth + dinero + datos personales).

---

## 6. Qué NO se hace en apply

- No editar `specs/` de otras features (reconciliaciones en `STATUS.md`).
- No tocar `sdd.paths.json` antes de tiempo: la señal `**/features/cuenta/**` se agrega en el PR-1 si el gate no dispara por `db/migrations/**`.
- No cambiar `getSession`, `login`, `cookie`, TTLs de sesión ni Argon2 params.
- No definir un segundo puerto de correo ni instalar SDK de proveedor.
- No crear endpoints de recarga, avatar, 2FA, país, WhatsApp **ni de “crear ticket”** (crear solicitud es de Entrega-Chat); en la UI esos controles se **retiran** (U14b).
- No exponer contenido entregado en listados, logs o `audit_log`.
- No `any`/casts para silenciar typecheck; no relajar asserts; no `TODO`/stub/mocks en producción.
- No `sdd-gate approve` desde el agente.

---

## 7. Criterio de cierre

- Todos los AC de `spec.md` con test que los cubra (mapa §3 sin huecos).
- `npm run test:unit` (incluye `test:cuenta`) verde; `npm run test:pg` / migración gated verdes donde haya `playnex_test`.
- `npm run sdd:verify` y `npm run sdd:arch` sin violaciones nuevas.
- Mutation ejecutada sobre el set de `design.md §13.3`, sin mutantes vivos.
- `STATUS.md` actualizado con evidencia y diferidos reales (sin inventar nuevos).

---

**Aprobación DEV: PENDIENTE.** Gate **sin sellar**.

Lectura: `.cursor/rules/constitution-codigo.mdc` **2c261a0a**
Lectura: `.cursor/rules/constitution-fases.mdc` **e3160314**

📚 Referencias: `specs/cuenta/{explore,spec,design}.md`, `specs/acceso/tasks.md`, `specs/checkout/tasks.md`, `specs/entrega-chat/tasks.md`, `tests/acceso/**`, `scripts/run-acceso-tests.mjs`, `scripts/pg-test-harness.mjs`, `mutation-testing`, `test-infra`, `database/SKILL.md`.
