# Archive — Cuenta del cliente (auth, verificación, reset y panel)

> Feature: `cuenta` · Repo: PlayNexStore (`ecommerce`) · Worktree: `playnex-cuenta` · Rama: `feat/cuenta-app` (base `origin/main`)
> Archivada: 2026-12-08 · HEAD del apply: `1942b3c`
> Tree del índice verificado: `b68a55a3fd1c66ff9646761f5ce08dfc7ca5040d`
> Veredicto de `sdd-verify`: **LISTO PARA ARCHIVAR** (PASS con deuda) · Recibo: 7/7 gates exit 0 · 42/42 tests · mutation 100 % (66/66 killed)
> Sello de la spec: `Aprobado por dev: 2026-12-08 sha256:102feb1a7bf6` · Gate sellado el 2026-12-08
> Artefactos finales: `specs/_done/cuenta/` (`archive.md`, `explore.md`, `spec.md`, `design.md`, `tasks.md`, `STATUS.md`)

---

## 1. Resumen — qué cambió y por qué

Cuenta estaba fuera del árbol: el login existía como caso de uso en Acceso pero **no tenía transporte HTTP**, `/login` y `/register` eran mock, no había logout, verificación de correo ni recuperación de contraseña, y `/cuenta/*` renderizaba fixtures. Esta feature cierra la superficie completa de cuenta del cliente, sin reabrir Acceso y sin tocar Checkout/Entrega.

Orden real de apply: **`V-auth` primero (PR-0)**. Sin `loginAction` no se crea ninguna sesión y **nadie entra, ni el Admin** (`requireAdmin` depende de una sesión que solo esa acción produce); por eso se implementó sola antes que el resto.

| Bloque | Qué entrega | Por qué |
|---|---|---|
| **`V-auth`** | `loginAction` / `logoutAction` (nuevo, no existía) / `registerAction`; formularios cableados; sin Route Handler `/api/auth/{login,register}` | Único transporte de auth (un camino por operación). `loginAction` delega en `login()` de Acceso; `assertLoginAllowed` corre **antes** de credenciales (`userId:null`) y **antes** de escribir la cookie (deny ⇒ revoca la sesión recién creada); `assertRegistrationAllowed` corre **antes** de Argon2/INSERT; `recordRegistrationFacts` **post-commit**; cookie **post-commit**. IP solo de `resolveClientIp`. Registro con hash señuelo en la rama de correo existente (AC-A11: misma estructura de ejecución, sin fuga temporal) |
| **U1** | `db/migrations/0010_cuenta.sql`: `user_tokens` + índice parcial de un solo vigente + `purge_expired_user_tokens()` + grants + `down` idempotente | Tokens de un solo uso con retención operativa; aditiva, sin tocar tablas existentes |
| **U2** | `src/lib/account/tokens/**`: 32 bytes CSPRNG, en BD solo hash SHA-256, TTL 24 h / 30 min, emisión con invalidación previa `FOR UPDATE`, consumo atómico `UPDATE … RETURNING` | Account takeover por reset: token hasheado, un solo uso, un solo vigente por usuario/propósito |
| **U3** | `src/features/cuenta/lib/{email,smtp-transport}.ts` sobre el puerto `TransactionalEmail` | Envío post-commit (nunca dentro de TX). **R-1:** el adapter renderiza texto plano; se omiten las plantillas TSX para no dejar código muerto (contrato cumplido: template + variables + idempotencyKey, sin token en logs) |
| **U4** | `email-verification.ts`, `POST /api/account/email-verification/{confirm,resend}`, `/verificar-correo` + banner/confirm | El GET del link **no** consume (escáner de correo); confirmación explícita por POST; reenvío invalida el token previo |
| **U5** | `password-reset.ts`, `change-password.ts`, `POST /api/auth/password-reset/{request,complete}`, `POST /api/account/password`, `/recuperar-contrasena` | Solicitud genérica anti-enumeración + Turnstile; `complete` en una TX (consume → hash → `revokeAllSessions` → `assertLoginAllowed` → `createSession` → cookie post-commit); cambio revoca todas menos la actual |
| **U7** | Shell `/cuenta` con guard `getSession()` → `/login?next=`; resumen con datos reales | Ninguna página renderiza datos de otro usuario; sin mock |
| **U8** | `/cuenta/ordenes` con cursor `(created_at,id)` y filtro por sesión | IDOR/BOLA: recurso ajeno ⇒ `RESOURCE_NOT_FOUND`, no 403 |
| **U10** | `/cuenta/billetera` solo lectura sobre `WalletDTO` (`balance` string) | Sin recarga ni mutación de saldo; cero aritmética float en cliente |
| **U12** | `/cuenta/ajustes`: `PATCH` nombre/teléfono (allowlist), correo solo lectura, cambio de password | Sin avatar/país/2FA; `email`/`role` en body ⇒ `VALIDATION_FAILED` |
| **U13** | Códigos nuevos (`TOKEN_INVALID`, `PASSWORD_POLICY_VIOLATION`, `CURRENT_PASSWORD_INVALID`, `RESOURCE_NOT_FOUND`), keys de rate limit, security log | Contrato RFC 9457 + logging de seguridad sin secretos |
| **U14 / U14b** | Suite `tests/cuenta/**`, `test:cuenta` en `test:unit`, mutation, retiro de recarga/2FA/avatar/país/WhatsApp/crear-ticket | Cierre verificable; `data/account.ts` deja de alimentar `/cuenta/*` |
| **U9 / U11** | **Bloqueadas** por Entrega (D15): placeholder honesto sin datos inventados, retiradas del sidebar | `canRevealOrderContent`/`flattenForView`/`conversations` todavía no existen; prohibido cablear contra suposiciones o filtros propios |

---

## 2. Entregables y evidencia por unidad

| Unidad | Archivos principales en el árbol | Evidencia |
|---|---|---|
| `U-auth` (PR-0) | `src/features/auth-pages/actions/{auth-core,auth-actions}.ts`, `components/{login-form,register-form}.tsx`, `lib/{device-fingerprint,action-error-message}.ts`, `src/app/(auth)/login/page.tsx`, `tests/cuenta/auth-actions.test.ts` | 13 tests; sin lectura directa de `x-forwarded-for` (assert estático) |
| U1 | `db/migrations/0010_cuenta.sql`, `tests/cuenta/migration-0010.test.ts` | apply/down/up gated por `playnex_test` |
| U2 | `src/lib/account/tokens/*` | un solo vigente; vencido con reloj congelado; concurrencia 5→1 |
| U3 | `src/features/cuenta/lib/{email,smtp-transport}.ts` | reconciliación R-1 en `STATUS.md §17.2` |
| U4 | `email-verification.ts`, `src/app/api/account/email-verification/{confirm,resend}/route.ts`, `src/app/(auth)/verificar-correo/page.tsx`, `verify-email-{banner,confirm}.tsx` | consumo en POST; reenvío invalida |
| U5 | `password-reset.ts`, `change-password.ts`, `src/app/api/auth/password-reset/{request,complete}/route.ts`, `src/app/api/account/password/route.ts`, `src/app/(auth)/recuperar-contrasena/page.tsx` | reset revoca sesiones y crea una nueva; deny de borde ⇒ rollback |
| U7 | `src/app/(cuenta)/cuenta/{layout,page}.tsx`, `queries/account-summary.ts`, `cuenta-shell.tsx` | guard de sesión |
| U8 | `src/app/(cuenta)/cuenta/ordenes/page.tsx`, `queries/account-orders.ts` (+ fix de cursor de verify) | IDOR + cursor manipulado no llega a `$n::uuid` |
| U10 | `src/app/(cuenta)/cuenta/billetera/page.tsx`, `queries/account-wallet.ts` (+ fix de orden de verify) | cursor numérico con ids 79..104 |
| U12 | `src/app/(cuenta)/cuenta/ajustes/page.tsx`, `src/app/api/account/profile/route.ts`, `queries/account-profile.ts` (nuevo), `profile-form.tsx`, `password-form.tsx` | allowlist; query extraída del controller |
| U13 | `src/lib/errors/{codes,problem}.ts`, `src/lib/account/{rate-limit-keys,security-log,links}.ts` | mapping code→status; logs sin token/password |
| U14 | `scripts/run-cuenta-tests.mjs`, `scripts/run-cuenta-mutation{,-tests}.mjs`, `stryker.cuenta.config.json`, `package.json` (`mutation:cuenta`), `tests/cuenta/**` | 42 tests; mutation 66/66 |
| U14b | `src/features/cuenta/components/**`, `src/app/(cuenta)/cuenta/**` | DOM sin recarga/2FA/avatar/país/WhatsApp/crear-ticket |

**Pendiente de commit al archivar** (staged sobre `1942b3c`, 15 archivos de código/tests/scripts = 1.415 inserciones / 23 borrados, más `STATUS.md`):

- `tests/cuenta/{runtime.integration,account-flows.integration,policy.unit,revocation.unit}.test.ts` (runtime 697 líneas, account-flows 355).
- `scripts/run-cuenta-mutation.mjs`, `scripts/run-cuenta-mutation-tests.mjs`, `stryker.cuenta.config.json`, `package.json` (`mutation:cuenta`).
- `scripts/run-cuenta-tests.mjs` (`--test-concurrency=1`: `migration-0010` hace dbmate down/up y un test PG en paralelo podría ver `user_tokens` ausente).
- `src/lib/account/queries/account-profile.ts` (query extraída de la ruta), fixes en `account-wallet.ts` (`ORDER BY wallet_ledger.id` en vez del alias `id::text`), `account-orders.ts`, `email-verification.ts` (loguea `userId`), `profile/route.ts`, `cuenta-shell.tsx` (íconos existentes en lugar de glifos).
- `specs/cuenta/STATUS.md` (§17.3/§17.4).

---

## 3. Commits y unidades — hallazgo de proceso

| Commit | Tipo | Contenido |
|---|---|---|
| `102aae5` | `feat(net)` | `resolveClientIp` como fuente única de la IP (precondición de `U-auth`, commiteado antes) |
| `8a497e7` | `test(infra)` | `PLAYNEX_TEST_PORT` configurable (soporte de la suite PG) |
| `4c91b03` / `0258df0` | `docs(specs)` | Enmienda 4 (`V-auth`) y aprobación DEV + sello del gate |
| **`1942b3c`** | **`feat(cuenta)`** | **Bloque A completo**: `U-auth` + U1–U5, U7, U8, U10, U12, U13 y U14 parcial (65 archivos, 4.662 inserciones / 81 borrados) |
| **pendiente** | cierre | Tests PG/mutation, scripts, fixes de verify, `STATUS.md`, este `archive.md` y el move a `specs/_done/` |

> ⚠️ **Hallazgo (no se tapa):** el apply del bloque A quedó en **un único commit** (`1942b3c`) que mezcla 11 unidades, en vez de los PRs encadenados `PR-0…PR-7` que planificaba `tasks.md §4`. Ningún commit corresponde 1:1 a una unidad con sus tests adentro. No se reescribe historia para "corregirlo": queda declarado. Consecuencia práctica: `git revert 1942b3c` revierte la feature entera (§8), y el PR total supera largamente el presupuesto de revisión (§7).

---

## 4. Cómo probar

Requisito: PG local de test levantado (`playnex_test`) en el puerto 5434. **Nunca** apuntar a QA/prod; el harness falla cerrado si el DSN no es la base de test.

```bash
# 1) Suite del módulo — 42 tests (16 contra PG real). Sin el env, los PG quedan gated.
DATABASE_URL_TEST=postgresql://playnex_test:local_playnex_test_only@127.0.0.1:5434/playnex_test?sslmode=disable \
PLAYNEX_TEST_PORT=5434 \
npm run test:cuenta

# 2) Mutation (Stryker) sobre las políticas puras — no requiere PG.
#    Esperado: 100.00 % (66/66 killed, 0 survived).
npm run mutation:cuenta

# 3) Recibo completo (7 gates). DEBE correrse con el mismo env para que los 16 PG no se salteen.
DATABASE_URL_TEST=postgresql://playnex_test:local_playnex_test_only@127.0.0.1:5434/playnex_test?sslmode=disable \
PLAYNEX_TEST_PORT=5434 \
npm run sdd:verify

# 4) Gates sueltos, si hay que aislar un rojo
npx tsc --noEmit
npm run lint
node .cursor/scripts/sdd/arch-guard.mjs src
npm run test:unit          # incluye test:cuenta
npm run test:pg            # harness + grants
```

| Qué habilita `playnex_test` | Dónde |
|---|---|
| Migración `0010` apply → down → up | `tests/cuenta/migration-0010.test.ts` |
| Lecturas de cuenta (resumen/ajustes, órdenes con cursor e IDOR, billetera, perfil) | `tests/cuenta/runtime.integration.test.ts` (12 casos) |
| Registro (nueva/existente con igual trabajo, carrera G5), reset, verificación, cambio de password | `tests/cuenta/account-flows.integration.test.ts` (4 casos) |

Resultado esperado: **42 tests, 0 fail, 0 skipped** con el env; sin él, los 16 PG se saltean (exit 0 pero sin evidencia de runtime). El script usa `--test-concurrency=1` a propósito (ver §2).

---

## 5. Estado de criterios de aceptación

| AC | Estado |
|---|---|
| AC-A1…A11 (`V-auth`) | ✅ nivel 3 |
| AC-M1…M5 (`0010`) | ✅ (apply/down/up gated PG) |
| AC-T1…T6 (tokens) | ✅ + mutation |
| AC-E1…E4 (correo) | ✅ con **R-1** (adapter texto plano; sin plantillas TSX) |
| AC-V1…V8 (verificación) | ✅; **AC-V6 (headers `no-referrer`) ⛔ bloqueado** — ver deuda 1 |
| AC-R1…R8 (reset / cambio) | ✅ |
| AC-G1…G8 (registro) | ✅ (absorbido por `U-auth`) |
| AC-P1…P4, P7, P9, P10 | ✅ |
| AC-P5, AC-P6, AC-P6b (U9 giftcards) | ⛔ bloqueado por Entrega (D15) — placeholder honesto |
| AC-P8 (U11 soporte) | ⛔ bloqueado por Entrega (D15) — placeholder honesto; el retiro de WhatsApp/crear-ticket sí se hizo |
| AC-S1…S5, AC-S7 | ✅ |
| AC-S6 (headers de rutas con token) | ⛔ **bloqueado** — `src/proxy.ts` no existe en la rama (ver deuda 1) |
| AC-Q1…Q5 | ✅ (42 tests, mutation 100 %, sin `TODO`/stub/mock en producción) |
| AC-PROC.1 / AC-PROC.2 | ✅ (gate sellado; orden `V-auth` primero) |

**Bug corregido en verify:** `account-wallet.ts` ordenaba por el alias `id::text` (`ORDER BY id DESC`) → orden lexicográfico (`99 > 104`) y cursor roto al cruzar 100. Ahora `ORDER BY wallet_ledger.id DESC`; el test fija ids 79..104 con `OVERRIDING SYSTEM VALUE`. **Hardening:** cursor manipulado en pedidos (`|no-uuid`) y billetera (`1e20`, `-1`) ya no llega a `$n::uuid`/`$n::bigint` (antes 500): se ignora y sirve la primera página.

---

## 6. Deuda explícita (copiada de `STATUS.md §17.3` / §17.4 — no se silencia)

1. **`BLOQUEADO-U7-U8-headers` (AC-S6 / AC-V6).** `src/proxy.ts` **no existe** en `feat/cuenta-app` (`git ls-files` vacío para `proxy.ts`/`middleware.ts`; `next.config.ts` sin `headers()`). La spec (enmienda 3) prohíbe que Cuenta cree middleware/headers propios: Storefront es dueño del matcher `/verificar-correo/:path*` + `/recuperar-contrasena/:path*`. Sin ese archivo, esas rutas con token en query string **no emiten** `Cache-Control: no-store` + `Referrer-Policy: no-referrer`.
   *Impacto:* los links de verificación/reset viajan con el token en la URL y hoy no llevan esas dos cabeceras; el resto de la mitigación (POST para consumir, sin log del query string, `force-dynamic`) sí está.
   *Disparador:* Storefront mergea su `proxy.ts` a la rama base; ahí se verifica el matcher con test HTTP en HTML y `?_rsc=`. *No* se compensa creando un segundo mecanismo.

2. **U9 (giftcards) y U11 (soporte-garantías) bloqueadas por Entrega (D15).** Requieren `canRevealOrderContent` (`src/features/entrega/domain/access-policy.ts`) y `flattenForView` (`content-envelope.ts`), más `conversations`/`messages`. Quedaron **placeholders honestos, sin mocks ni datos inventados**, y retiradas del sidebar. *Disparador:* Entrega cierra content-envelope + chat (PR-9/PR-10 de `tasks.md`).

3. **Manejador global de errores 500 no `problem+json`** — preexistente en el repo, no introducido por esta feature. Las rutas nuevas sí responden RFC 9457 con `code` + `correlationId`; un 500 inesperado fuera de ese camino no mantiene el contrato. *Cerrarlo:* handler global (`error.tsx`/middleware de errores) que mapee a Problem Details.

4. **`correlationId` no visible en la UI.** Se emite y se loguea, pero el usuario no lo ve (no hay "copiá este código para soporte"). *Cerrarlo:* mostrar `correlationId` en el estado de error de formularios/páginas.

5. **Sin token-lint de literales visuales.** No hay gate que detecte hex/spacing literales en componentes; la conformidad se verificó a mano en `sdd-verify` (glifos reemplazados por `MenuIcon`/`CloseIcon`). *Cerrarlo:* regla de lint/arch que prohíba literales visuales en `features/**`.

6. **`correlationId` de 5xx sin observabilidad.** Se genera y aparece en la respuesta/log de seguridad, pero no se reporta a un colector (no hay integración de errores). *Cerrarlo:* sink de errores 5xx con `correlationId` como clave.

7. **Gmail SMTP como transporte de correo (diferido #2 del spec).** Gmail no es transaccional: tope 500/2000 mensajes por ventana de 24 h, app password con 2FA, entregabilidad débil de enlaces de verificación/reset. Riesgo **aceptado**. *Disparador:* volumen cerca del tope, fallos repetidos de enlaces (rebote/spam) o pedido del DEV antes de escalar. *Cerrarlo:* migrar el adapter a Postmark/Resend/SES manteniendo el mismo puerto `TransactionalEmail`.

> Diferidos del spec que siguen vigentes y **no** son deuda nueva de este cierre: **#1 cambio de correo** (ciclo 2 de `cuenta`) y **#3 vínculo masivo/retroactivo de pedidos de invitado** (Checkout). Fuera de alcance por decisión del DEV, no por olvido.

---

## 7. Presupuesto de PR y `SDD_SIZE_EXCEPTION`

| Medida | Valor |
|---|---|
| Feature vs `0258df0` | 73 archivos, **6.068 inserciones** / 81 borrados (incluye specs) |
| `1942b3c` solo | 65 archivos, 4.662 / 81 |
| Commit de cierre (código/tests/scripts, sin `specs/` ni lockfile) | **1.415 / 23 = 1.438 líneas contadas** |
| Presupuesto del gate (`budget.maxLines`) | 400 |

**Recomendación: el commit de cierre va con `SDD_SIZE_EXCEPTION=1`.**

- El commit de cierre **solo** ya supera el presupuesto (1.438 líneas contadas; `specs/` queda excluido por el gate).
- El recibo está atado al **tree exacto del índice** (`b68a55a3…`). Partir el staged en dos commits obliga a re-verificar cada tree parcial (y `account-profile.ts` se extrajo del controller: un corte puede dejar el typecheck intermedio rojo).
- El bloque A ya está commiteado como una sola unidad; los PRs encadenados `PR-0…PR-7` **no son retroactivos** sin reescribir historia.
- El tamaño era conocido y aceptado al planificar: `tasks.md §5` pronosticó ~3.900–4.400 líneas para una fase **grande** (auth + dinero + datos personales).

**Hallazgo de proceso:** si el objetivo es respetar ≤400 líneas por PR, el corte debía hacerse por unidad de `tasks.md` (`PR-0`…`PR-7`) en apply. Para las próximas features grandes, el commit por unidad no es cosmético: es lo que permite revertir una unidad sin arrastrar las demás.

---

## 8. Rollback

**Orden:** primero el commit de cierre, después el bloque A.

```bash
# 1) Revertir el cierre (tests/scripts/fixes/archivo). El archivo de la spec se va del árbol.
git revert --no-edit <sha-del-commit-de-cierre>

# 2) Revertir el bloque A completo (V-auth + migración + páginas + panel).
git revert --no-edit 1942b3c
```

- `git revert 1942b3c` quita también `specs/cuenta/**` de ese commit. Si se quieren conservar los artefactos SDD como registro, recuperarlos después con `git checkout 1942b3c -- specs/cuenta` (no son runtime).
- **Base de datos (`0010`)** — operación destructiva para tokens pendientes:

```bash
# Solo con OK explícito del DEV y dump previo de las tablas afectadas (constitución → Datos destructivos).
DATABASE_URL="postgresql://…/playnexstore" npm run dbmate -- down --no-dump-schema
```

- `down` hace `DROP FUNCTION purge_expired_user_tokens()` + `DROP TABLE user_tokens`. Los `email_verified_at` ya seteados **no** se tocan (la verificación fue real). Las cuentas y contraseñas no se modifican.
- **Cookies:** la cookie `playnex_session` queda inerte al revertir `V-auth` (ya no hay `loginAction` que la emita); expira por `maxAge`.
- **Verificación post-rollback:** `npm run test:unit` y `npm run sdd:verify` (re-emitir el recibo sobre el árbol revertido).

---

## 9. Sello, gate y estado del cierre

| Ítem | Valor |
|---|---|
| Sello de la spec | `Aprobado por dev: 2026-12-08 sha256:102feb1a7bf6` |
| Gate | Sellado el 2026-12-08 (`sdd-gate.mjs approve specs/cuenta`) por instrucción explícita del DEV |
| Recibo verify | tree `b68a55a3fd1c…`, HEAD `1942b3c`, 7/7 gates exit 0 |
| Tests | 42/42 (0 fail, 0 skipped con `playnex_test`) · mutation 100 % (66/66) |
| Ubicación final | `specs/_done/cuenta/` |

> El recibo vive en `.sdd/receipt.json` (gitignored): se regenera con `npm run sdd:verify`. **Debe regenerarse después del `git mv`**: el move cambia el tree del índice y el gate compara el tree exacto. No se re-selló el gate en esta fase.

---

## 10. Cierre — qué incluye el commit y mensaje sugerido

El commit de cierre debe incluir, además de lo que ya está staged: `specs/cuenta/archive.md` y el `git mv specs/cuenta specs/_done/cuenta`. Secuencia para el padre:

```bash
git add specs/cuenta/archive.md
git mv specs/cuenta specs/_done/cuenta
git add -A specs

# El move + archive cambian el tree: re-emitir el recibo ANTES de commitear.
DATABASE_URL_TEST=postgresql://playnex_test:local_playnex_test_only@127.0.0.1:5434/playnex_test?sslmode=disable \
PLAYNEX_TEST_PORT=5434 \
npm run sdd:verify

SDD_SIZE_EXCEPTION=1 git commit -m "chore(cuenta): cerrar bloque A con suite PG, mutation y archivado"
```

**Mensaje sugerido (formato `tipo(scope): imperativo`):**

```
chore(cuenta): cerrar bloque A con suite PG, mutation y archivado
```

Alternativa si se prefiere resaltar el bugfix de verify (mismo commit, no partir):

```
fix(cuenta): corregir orden de billetera y cerrar bloque A con suite PG
```

**Higiene verificada:** sin credenciales, tokens ni archivos de debug en el staged (`grep` de `local_playnex_test_only`, `SMTP_PASS`, `BEGIN … KEY`, `password=…`, `console.log`, `debugger`, `TODO/FIXME` → sin coincidencias). El único artefacto local es `.sdd/receipt.json` (gitignored por diseño).

---

📚 Referencias: `specs/_done/cuenta/{explore,spec,design,tasks,STATUS}.md` · `db/migrations/0010_cuenta.sql` · `src/features/{auth-pages,cuenta}/**` · `src/lib/account/**` · `src/lib/session/revoke-all-sessions.ts` · `tests/cuenta/**` · `scripts/run-cuenta-{tests,mutation}.mjs` · `stryker.cuenta.config.json` · `.sdd/receipt.json`
