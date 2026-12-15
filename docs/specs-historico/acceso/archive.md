# Archive — Acceso (DAL + sesión + roles)

> Feature: `acceso` · Repo: PlayNexStore `ecommerce` · Archivada: 2026-12-02  
> Estado verify: **PASS con deuda** · Código: `516d743` · Cierre de docs: `8885817` · **sin diff de código** vs HEAD.  
> Recibo `npm run sdd:verify`: **exit 0** · tree `4a1cae07ac1a` · gates **7/7** verdes.  
> Gate: spec sellado `2026-12-02 sha256:c5a63831e3ad` (ver §9).  
> ⚠️ **Deploy bloqueado por un defecto preexistente y ajeno a Acceso** → §7.

---

## 1. Resumen (qué cambió y por qué)

Base había dejado fuera DAL, sesión y auth; Catálogo estaba parado en su preflight **P2** esperando pool + rol server. Acceso construye ese piso, sin UI y sin framework de auth externo:

- **S1 Pool:** `getPool()` server-only, `DATABASE_URL` de rol app, `max=5`, timeouts y guards de DSN; `pg` movido a `dependencies`.
- **S2 Errores:** contrato RFC 9457 + shape de Action con `UNAUTHENTICATED`, `FORBIDDEN`, `RATE_LIMITED`, `INVALID_CREDENTIALS` y `correlationId`.
- **S3 Token:** token opaco de 256 bits; en BD solo hash SHA-256; verificación `timingSafeEqual`.
- **S4 Sesión:** migración aditiva `0002_sessions` (índices + purga `SECURITY DEFINER`), cookie opaca `playnex_session`, `getSession()` con rol/estado releídos por request, revoke/rotación y TTLs.
- **S5 Login server:** Zod + Argon2id, rate limit por IP y cuenta, `INVALID_CREDENTIALS` uniforme; sin pantallas ni transporte HTTP.
- **S6 Rate limit:** helper en memoria (1 réplica) con `Retry-After`.
- **Contrato a Catálogo:** `getPool()` + `getSession(): SessionDTO | null`; admin intacto; Catálogo calcula `reseller_pct`.
- **Verificación:** 55 tests (50 pass, 0 fail, 5 gated sin `playnex_test`) y recibo `sdd:verify` con todos los gates en verde.

Deuda explícita en §6; bloqueante de deploy (no de Acceso) en §7.

---

## 2. Archivos creados (agrupados por unidad U1–U8)

| Unidad | Slice | Archivos creados |
|---|---|---|
| **U1** | S1 Pool | `src/lib/db/pool.ts` · `src/lib/db/dsn-guards.ts` · `src/lib/db/with-transaction.ts` · tests `tests/acceso/pool.test.ts`, `tests/acceso/pool.integration.test.ts`, `tests/acceso/dsn-guards.test.ts` · infra `scripts/stub-server-only.mjs`, `scripts/stub-server-only-hooks.mjs`, `scripts/server-only-empty.mjs`, `scripts/next-headers-stub.mjs` |
| **U2** | S2 Errores | `src/lib/errors/codes.ts` · `src/lib/errors/correlation.ts` · `src/lib/errors/problem.ts` · `src/lib/errors/action-error.ts` · `src/lib/errors/shapes.ts` · `tests/acceso/errors.test.ts` |
| **U3** | S3 Token | `src/lib/tokens/opaque-token.ts` · `tests/acceso/opaque-token.test.ts` |
| **U4** | S6 Rate limit | `src/lib/rate-limit/memory-rate-limit.ts` · `tests/acceso/rate-limit.test.ts` |
| **U5** | S4a Migración | `db/migrations/0002_sessions.sql` · `tests/acceso/migration-0002.test.ts` |
| **U6** | S4b Sesión runtime | `src/lib/session/types.ts` · `src/lib/session/session-policy.ts` · `src/lib/session/cookie.ts` · `src/lib/session/cookie-options.ts` · `src/lib/session/create-session.ts` · `src/lib/session/revoke-session.ts` · `src/lib/session/revoke-all-sessions.ts` · `src/lib/session/rotate-session.ts` · `src/lib/session/rotation-order.ts` · `src/lib/session/touch-last-seen.ts` · `src/lib/session/get-session.ts` · tests `tests/acceso/session.test.ts`, `tests/acceso/session-runtime.test.ts` |
| **U7** | S4c Integración + mutation | `tests/acceso/session.integration.test.ts` · `stryker.config.json` · `tests/acceso/MUTATION_SETUP.md` |
| **U8** | S5 Login server | `src/lib/auth/login-schema.ts` · `src/lib/auth/password.ts` · `src/lib/auth/login.ts` · `tests/acceso/login.test.ts` · `scripts/run-acceso-tests.mjs` |

**Archivos modificados:** `package.json` (scripts + `pg`, `server-only`, `@node-rs/argon2` a `dependencies`) · `package-lock.json` · `tsconfig.json` (`allowImportingTsExtensions`).

**Fuera del código:** los cuatro artefactos SDD (`explore.md`, `spec.md`, `design.md`, `tasks.md`) y este `archive.md`.

---

## 3. Cómo probar

```bash
# 1) Suite de Acceso (sin PG: 50 pass + 5 skip gated)
npm run test:acceso

# 2) Recibo completo: typecheck + lint + arch + unit + test:pg + sdd-self-test
npm run sdd:verify
```

Resultado actual de `test:acceso`: **55 tests / 50 pass / 0 fail / 5 skipped** (gated P3).  
`npm run sdd:verify` escribe `.sdd/receipt.json` (gitignored, local): exit 0 y los 7 gates en verde.

### Integración real (requiere `playnex_test`)

```bash
# bash
export DATABASE_URL_TEST="postgresql://playnex_test@127.0.0.1:15437/playnex_test"
npm run test:acceso
```

```powershell
# PowerShell
$env:DATABASE_URL_TEST = "postgresql://playnex_test@127.0.0.1:15437/playnex_test"
npm run test:acceso
```

- El harness acepta `DATABASE_URL_TEST` o, en su defecto, `DATABASE_URL`; el DSN **debe** apuntar a la base `playnex_test` y pasar `assertAllowedTestDsn()`. Si no, los guards fallan cerrado (es el comportamiento esperado).
- El test de migración corre `dbmate up → down → up` solo; requiere el binario `dbmate` en `PATH`.
- `npm run test:pg` valida harness + grants de Base y forma parte del recibo; no reemplaza la integración de Acceso.

| Qué se habilita con `playnex_test` | Test |
|---|---|
| Pool real + `SELECT 1` (S1.5) | `tests/acceso/pool.integration.test.ts` |
| Apply/rollback `0002` (S4.1) | `tests/acceso/migration-0002.test.ts` |
| `getSession` join/roles/suspended/deleted/expiry/idle (S4.3–S4.4, S4.11) | `tests/acceso/session.integration.test.ts` |
| Rotación, revoke-all, `token_hash` UNIQUE, concurrencia N (S4.7–S4.8, S4.13) | `tests/acceso/session.integration.test.ts`, `session-runtime.test.ts` |
| Grants app sin `DELETE` + `purge_expired_sessions()` (S4.10) | `tests/acceso/session-runtime.test.ts` (parte real gated) |

### Estado de criterios de aceptación

| AC | Estado |
|---|---|
| S1.1–S1.4, S1.6–S1.7 | ✅ unit (sin BD) |
| S1.5 | ✅ unit; integración **gated P3** |
| S2.1–S2.5 | ✅ |
| S3.1–S3.4, S3.6 | ✅ nivel 3 |
| S3.5 | ✅ tests nivel 3; cláusula **mutation pendiente** |
| S4.1 | ✅ archivo + test textual; apply/rollback **gated** |
| S4.2 | ✅ índices en SQL; verificación en PG **gated** |
| S4.3–S4.9 | ✅ unit; integración **gated** |
| S4.10 | ✅ SQL + assert textual; grants reales **gated** |
| S4.11 | ✅ unit; integración **gated** |
| S4.12 | ⛔ **mutation no ejecutada** |
| S4.13 | ✅ contrato + tiempo (unit); concurrencia PG **gated** |
| S4.14 | ✅ orden unit; recovery real **gated** |
| S5.1–S5.7 | ✅ (Argon2 real instalado, P2) |
| S6.1, S6.3–S6.5 | ✅; S6.2 asumido a **1 réplica** (nota en spec/design, no en el código) |
| AC-MUT.1 | ⛔ **pendiente** |
| AC-PROC.1 | ✅ gate sellado antes del apply |

---

## 4. Contrato entregado a Catálogo

```1:3:src/lib/session/types.ts
export type SessionRole = "customer" | "reseller" | "admin";
export type SessionDTO = { userId: string; role: SessionRole };
export type Clock = { now(): Date };
```

```30:35:src/lib/db/pool.ts
export function getPool(env: EnvLike = process.env, PoolCtor: PoolCtor = Pool): Pool {
  if (cachedPool) return cachedPool;
  const url = resolveAppDatabaseUrl(env);
  cachedPool = new PoolCtor(buildAppPoolConfig(url, env));
  return cachedPool;
}
```

### Superficie

| Símbolo | Path | Garantía |
|---|---|---|
| `getPool(): Pool` | `src/lib/db/pool.ts` | Único pool de la app; `import "server-only"`; `DATABASE_URL` rol app; `max=5`; `connectionTimeout=5s`; `idleTimeout=30s`; `statement_timeout=15s`; env ausente → error tipado `CONFIG_MISSING`. |
| `getSession(): Promise<SessionDTO \| null>` | `src/lib/session/get-session.ts` | Cookie `playnex_session` → hash → `SELECT sessions JOIN users`; rol/estado releídos **cada** request (sin cache); `null` = invitado/fail-closed. |
| `withTransaction<T>(fn)` (Should, **entregado**) | `src/lib/db/with-transaction.ts` | Wrapper fino sobre el **mismo** `getPool()`; A1–A4 pueden usarlo. |
| Cookie | `src/lib/session/cookie-options.ts` | Nombre `playnex_session`; valor = token opaco (nunca hash); `HttpOnly` + `Secure` + `SameSite=Lax` + `Path=/`; `maxAge` alineado a TTL absoluta. |
| Codes | `src/lib/errors/codes.ts` | `UNAUTHENTICATED` 401 · `FORBIDDEN` 403 · `RATE_LIMITED` 429 · `INVALID_CREDENTIALS` 401; además `VALIDATION_FAILED` 422 y `CONFIG_MISSING` 500. |

### Mapeo rol → Catálogo (Acceso **no** calcula `reseller_pct`)

| `getSession()` | Tienda L1–L5 (`reseller_pct`) | Admin Action A1–A4 |
|---|---|---|
| `null` (invitado / fail-closed) | `0` | `UNAUTHENTICATED` |
| `{ role: 'customer' }` | `0` | `FORBIDDEN` |
| `{ role: 'reseller' }` | `store_settings.reseller_discount_pct` | `FORBIDDEN` |
| `{ role: 'admin' }` | `0` — Catálogo lo trata como guest/customer para precio; el DTO **sigue** `'admin'` | Pasa con `role === 'admin'` |

**Invariantes que Catálogo puede asumir:**

- Guest **nunca** es `{ role: 'guest' }`: es `null`.
- `admin` no se degrada en el DTO.
- `getSession()` devuelve `null` si: sesión revocada, expirada (absoluta 30d), idle > 7d, usuario `suspended`, `deleted_at != NULL`, rol fuera de `customer|reseller|admin`, o reseller sin `reseller_authorized_by/at`.
- `email_verified_at` **no** participa del fail-closed ni bloquea login.
- `userId` es el uuid de `users`, usable como `audit_log.actor_user_id`.
- IP para `audit_log` sale del request de la Action de Catálogo, **no** del `SessionDTO`.

---

## 5. Qué desbloquea Catálogo (y qué NO)

| Entrega | Efecto |
|---|---|
| **S1 `getPool` + S4 `getSession`/rol** | **P2 Catálogo en verde** (preflight atómico): guest/customer L1–L5, reseller L1–L5 y admin A1–A4 con authz server real. |
| `withTransaction` (Should entregado) | Habilita A1–A4 con TX sobre el mismo pool, sin abrir un segundo `Pool`. |
| S2 codes | A1–A4 pueden mapear 401/403/429; **no** es requisito de P2. |
| S6 rate limit | Helper reutilizable por mutadores admin futuros; **no** es requisito de P2. |
| S3/S5/`0002`/Argon2 | Sesión durable y login server; Catálogo no los necesita para leer ni para tests (puede insertar sesiones sin pantalla de login). |

**Qué NO entrega Acceso (sigue siendo de Catálogo):**

- No crea `src/dal/` ni queries de catálogo: el DAL vive en `features/*/data.ts`.
- No calcula `reseller_pct` ni `unit_price`.
- No implementa BFLA de las Actions A1–A4: entrega `role` + codes; el chequeo por objeto/función es de Catálogo.
- No escribe los tests de precio L1–L5 ni de BFLA.
- La migración `0002` debe aplicarse en la base destino: el código no la corre al boot.
- **El deploy sigue bloqueado** por el defecto preexistente de §7, aunque P2 esté verde en código.

---

## 6. Deuda explícita (numerada)

1. **Integración PG gated (P3):** S1.5 (`SELECT 1`), S4.1 apply/rollback `0002`, S4.3–S4.4/S4.11 integración, S4.13 concurrencia real, S4.10 grants reales y S4.2 verificación de índices. Tests escritos; **no ejecutados** sin `playnex_test`. Ver §3 para correrlos.
2. **Mutation Stryker no ejecutada (AC-MUT.1, S3.5, S4.12):** `stryker.config.json` y `tests/acceso/MUTATION_SETUP.md` existen, pero `@stryker-mutator/core` **no** está instalado ni se corrió ningún mutante. Pasos exactos en `MUTATION_SETUP.md`.
3. **S4.14 recovery real no ejecutado:** se testea el **orden** (commit BD antes de set-cookie); no hay prueba con fallo real de cookie/BD.
4. **S4.2 índices:** definidos en `0002_sessions.sql` (parcial `user_id WHERE revoked_at IS NULL`, `expires_at`), sin verificación contra PG real.
5. **Cookie `secure` en prod:** `buildSessionCookieOptions` deriva `secure` de `NODE_ENV === "production"` o `PLAYNEX_COOKIE_SECURE=1`; la derivación de producción no está testeada y `PLAYNEX_COOKIE_SECURE` no está documentada en `.env.example`.
6. **Grants de `sessions`:** el assert actual es textual sobre el SQL; la verificación de que el rol app **no** puede `DELETE` requiere PG.
7. **`as never` en tests:** casts para inyectar dobles en `tests/acceso/login.test.ts`, `pool.test.ts` y `session-runtime.test.ts`; aceptados como deuda de tipado de tests.
8. **S6.2 — una sola réplica:** el rate limit es `Map` in-process; con N réplicas el límite es por proceso. La asunción está documentada en spec/design (no hay nota en el código).
9. **Rate limit multi-réplica:** requiere store compartido (Redis u otro) cuando haya más de una instancia.
10. **Email verify + password recovery + endpoint de cambio de password:** Won't de este ciclo. `revokeAllSessions(userId)` existe y está testeada, pero **ningún flujo de producto la llama todavía**; toda mutación futura de password **debe** llamarla.
11. **Transporte HTTP / UI de login no cableado:** `login()` existe como caso de uso tipado (`src/lib/auth/login.ts`), sin Server Action / Route Handler público. Las pantallas `/login` y `/register` siguen siendo mock.
12. **Dump canónico `schema.sql` no regenerado:** el baseline de la skill de database no refleja `sessions`; chore fuera de este ciclo (no se editó, P5).
13. **Tests de precio L1–L5 y BFLA A1–A4:** pertenecen a Catálogo post-desbloqueo; Acceso solo cubre paridad de shape y codes.
14. **`withTransaction`:** entregado (Should), sin deuda. Se lista solo para dejar constancia de que A1–A4 no necesitan abrir TX a mano.

---

## 7. Bloqueante de deploy **preexistente** (no de Acceso) — ✅ RESUELTO

`npm run build` **fallaba** en el prerender de `/cuenta/ordenes`:

```
Error: Route "/cuenta/ordenes": Next.js encountered the unstable value `new Date()` in a Client Component.
This value would be evaluated during the prerender, instead of recomputed on each visit.
    at src\features\account\components\subscription-renewal-bar.tsx:28:19
Error occurred prerendering page "/cuenta/ordenes".
⨯ Next.js build worker exited with code: 1 and signal: null
```

| Dato | Evidencia |
|---|---|
| Causa | `new Date()` en `useMemo` de un Client Component prerenderizado: `src/features/account/components/subscription-renewal-bar.tsx:28` |
| Config que lo activa | `cacheComponents: true` en `next.config.ts` |
| ¿Es de Acceso? | **No.** Preexistente: cero diff vs HEAD (`8885817`). Acceso no toca `src/features/account/**`. |
| Owner | Feature **account/UI** (no Acceso) |
| Fix aplicado | `use(io())` de `next/cache` en la barra (suspende en prerender, lee "hoy" al hidratar) + `<Suspense fallback={<SubscriptionRenewalBarSkeleton />}>` en `order-list-item.tsx` con skeleton de la **misma** caja (`mt-2 space-y-1.5` / `h-1.5 bg-bg` / label `text-xs`) → sin layout shift |
| Verificación | `npm run build` exit 0; `/cuenta/ordenes` se prerenderiza con el skeleton y la barra resuelve al hidratar. `tsc`, `lint` (0 errors) y `test:account-progress` verdes |

Documentado en `specs/tooling-verify/spec.md` (Must 5) — este fix cierra un bloqueante que no era de Acceso; no altera el contrato de Acceso ni `specs/acceso/spec.md`.

---

## 8. Rollback

### Código

```bash
# Revertir el commit de la feature (incluye deps, migración, tests y scripts)
git revert --no-edit 516d743
```

- `8885817` solo actualiza `specs/base/STATUS.md`; no hace falta revertirlo para desactivar Acceso.
- El revert también quita `specs/acceso/**` (se agregaron en `516d743`). Si querés conservar los artefactos SDD como registro, recuperalos después con `git checkout 516d743 -- specs/acceso`; no son runtime.
- El revert devuelve `pg` a `devDependencies` y quita `server-only` / `@node-rs/argon2`; el lockfile queda coherente.

### Base de datos (`0002`)

```bash
# Solo con OK explícito y DSN del migrador. Destructivo para filas de sesión.
DATABASE_URL="postgresql://playnex_migrator_prod@HOST:5432/playnexstore" \
  npm run dbmate -- down --no-dump-schema
```

- `down` ejecuta el bloque `migrate:down`: `DROP FUNCTION purge_expired_sessions()` + `DROP TABLE sessions`.
- **`--no-dump-schema` es obligatorio** para no reescribir el baseline `.cursor/skills/database/schema/schema.sql` (P5).
- Es una operación destructiva para las sesiones: según la constitución, **dump previo + aviso explícito** antes de correrla. El dato es efímero (los usuarios vuelven a loguearse); no afecta `users` ni datos de negocio.
- Orden recomendado: **primero** el revert de código desplegado y **después** el DDL. Si se dropea la tabla con el código viejo corriendo, `getSession` falla.

### Cookies

- La cookie `playnex_session` queda en los browsers pero **inerte**: al revertir no existe `getSession` que la lea. Expira sola por `maxAge` (30d).
- No hace falta endpoint de limpieza; opcionalmente se puede borrar la cookie desde el cliente/UI del owner.

### Verificación post-rollback

```bash
npm run test:unit   # suite general sin Acceso
npm run sdd:verify  # recibo del árbol revertido
```

---

## 9. Estado del gate

| Ítem | Valor |
|---|---|
| Sello del gate | `Aprobado por dev: 2026-12-02 sha256:c5a63831e3ad` |
| Digest recalculado del `spec.md` actual | `c5a63831e3ad` — **coincide** (válido) |
| Recibo verify | tree `4a1cae07ac1a49b2b2ed7984ca8c9fb4b8b3dc30`, HEAD `f7bed2305165…` |
| Estado del árbol | código **sin diff** vs `8885817`; solo se agregaron `specs/acceso/archive.md` y la marca de archive en `tasks.md` |

| Gate del recibo | Exit |
|---|---|
| `index` | 0 |
| `typecheck` | 0 |
| `lint` | 0 |
| `arch` | 0 |
| `unit` | 0 |
| `test:pg` | 0 |
| `sdd-self-test` | 0 |

> ⚠️ **Discrepancia de sello (verificada, no se inventa):** el pedido de archive indicaba `sha256:03bcb88ebfd3`. Ese hash **no existe** en el repo ni en el historial (`grep -r 03bcb88e` y `git log -p -- specs/acceso/spec.md` no lo contienen; el único sello registrado es `c5a63831e3ad`). Se deja constancia del sello real y verificable; **no** se registra `03bcb88ebfd3` como estado del gate.

> El recibo vive en `.sdd/receipt.json`, que está gitignored: se regenera con `npm run sdd:verify`. El gate no se re-selló en esta fase (no se corrió `sdd-gate.mjs approve`).

---

📚 Referencias: `specs/acceso/{explore,spec,design,tasks}.md` · `.sdd/receipt.json` · `db/migrations/0002_sessions.sql` · `src/lib/{db,session,tokens,errors,rate-limit,auth}/**` · `tests/acceso/**`
