# Spec — Acceso (DAL + sesión + roles)

> Feature: `acceso` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-02  
> Fuente: `specs/acceso/explore.md` + dirección ADR cerrada (DEV).  
> **Única escritura de esta fase:** este archivo. Sin código, sin commits, sin `sdd-gate approve`, sin arrancar `sdd-apply`.
>
> **Enmienda 2026-12-12** (origen `specs/google-login`): el **método de login** deja de ser solo contraseña. `users.password_hash` pasa a **nullable** (migración de `specs/google-login`, no de esta spec) y una cuenta puede autenticarse por **identidad externa** (`user_identities`). Cambian AC-S5.1 y se agrega AC-S5.8; `getSession`, cookie, rotación, revocación y TTL **no** cambian. El sello `sha256:c5a63831e3ad` queda invalidado; el re-sello es solo del DEV.

---

## Paths en scope

> Globs para el gate (esta sesión **no** edita `sdd.paths.json`).

- `src/lib/db/**`
- `src/lib/auth/**`
- `src/lib/session/**`
- `src/lib/crypto/**`
- `src/lib/tokens/**`
- `src/lib/errors/**`
- `src/lib/rate-limit/**`
- `db/migrations/0002*`
- `tests/acceso/**`
- `specs/acceso/**`
- `scripts/run-acceso-tests.mjs`
- `scripts/stub-server-only.mjs`
- `scripts/stub-server-only-hooks.mjs`
- `scripts/server-only-empty.mjs`

> Nota: ubicaciones exactas bajo `src/lib/` las fija `sdd-design`; los globs cubren las carpetas naturales del explore. Si design elige nombres distintos dentro de `src/lib/`, el glob `src/lib/**/*.ts` sigue capturando el diff.

## ⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)

- **Catálogo precio L1–L5 (unit_price + reseller_pct):** contrato de rol lo provee Acceso; tests de precio/regresión Catálogo los escribe **Catálogo** tras desbloqueo — Acceso cubre **paridad de shape** `getSession` (AC-S4). Sin test de precio en Acceso → **deuda explícita aceptada** (pertenece a Catálogo).
- **Catálogo admin A1–A4:** Acceso entrega `role === 'admin'` intacto + codes `UNAUTHENTICATED`/`FORBIDDEN`; BFLA de Actions de Catálogo → **Catálogo**. Acceso: test de contrato de rol admin (AC-S4).
- **`canAccessAdmin` / `AdminGuard` / `AdminSessionProvider`:** smoke UI existente; **no** son frontera — Acceso **no** los eleva. Sin test server nuevo aquí → **deuda explícita / fuera de scope** (UI mock).
- **Auth-pages pantallas `/login` `/register`:** Won't Acceso. Login **server** sí (S5) con tests nivel 3.
- **Checkout / pagos / wallet / Vemper:** fuera de scope — no afectados.
- **Flujos Acceso S1–S6 (pool, errores, token-hash, sesión, login server, rate-limit):** tocados, **sin tests hoy** → se cubren con tests nuevos (caracterización no aplica: greenfield) según AC abajo + mutation en rol/revoke/token.

⚠️ Si el DEV no acepta la deuda de tests de precio/BFLA en Catálogo (no en Acceso), no apruebe esta spec hasta acordar ownership; el contrato de rol Acceso **sí** queda testeado aquí.

---

## Problema

Base dejó fuera DAL, sesión y auth. Catálogo (contrato sellado) está parado en **preflight P2** esperando:

1. Pool / client PG usable desde `server-only`.
2. Sesión server con `role` ∈ `customer` \| `reseller` \| `admin` (guest = sin sesión → `reseller_pct = 0`).

Hoy (evidencia `explore.md`):

- No hay `src/dal/` (y Acceso **no** lo crea: el DAL de dominio vive en `features/*/data.ts` de Catálogo; Acceso entrega `getPool` + `getSession`).
- No hay `Pool`/`pg` en runtime app (`pg` solo en `devDependencies`), ni `server-only`.
- No existe `getSession`, cookies de sesión, ni tabla `sessions`.
- Auth-pages y admin session son UI mock — **no** frontera de confianza.
- Helper timing-safe para `access_token_hash` / sesión **no existe**.
- `specs/catalogo/` **está en disco** — Acceso **alinea** el contrato; **no** enmienda esos artefactos.

Sin Acceso, Catálogo no puede aplicar slices L1–L5 (reseller) ni A1–A4 con authz server real.

---

## Dirección ADR (cerrada — no reabrir)

| Tema | Decisión |
|---|---|
| Proveedor | Sesiones **propias mínimas**. Sin Auth.js / Better Auth / Clerk |
| Cookie | Token opaco **256 bits**; en BD solo **hash**; `HttpOnly` + `Secure` + `SameSite=Lax`; comparación **timing-safe**; helper compartido con guest `access_token_hash` |
| Persistencia | Migración dbmate **`0002` ADITIVA**: tabla `sessions` (`id` uuidv7, `user_id` FK, `token_hash` UNIQUE `bytea`, `created_at`, `expires_at` **absoluta no se estira**, `last_seen_at`, `revoked_at`). **NO** editar `schema.sql` baseline |
| Índices | Parcial `user_id WHERE revoked_at IS NULL`; índice `expires_at` |
| `getSession` | `SELECT sessions JOIN users`; relee `role`/`status`/`deleted_at` **cada request**; `null` = invitado; fail-closed si `suspended`/`deleted` o reseller que viole constraints. **`email_verified_at` no entra** en el fail-closed (verify = deuda) |
| Admin | `role` queda `'admin'` **intacto** (Catálogo A1–A4). Display de precio en tienda lo decide Catálogo |
| Login | Rota **ESA** sesión (revoca cookie previa de ese browser); otros devices siguen |
| Password / compromiso | Entregar y testear `revokeAllSessions(userId)`; **toda** mutación futura de password **debe** llamarla. Este ciclo **no** implementa endpoint de cambio/recovery |
| TTLs default | Absoluta **30d**; inactividad **7d**; throttle `last_seen_at` **5min**; purga filas expired/revoked **>30d** vía función `SECURITY DEFINER` (app **NO** tiene `DELETE` en `sessions`) |
| Argon2 | Proponer `@node-rs/argon2`; **NO instalar** sin OK DEV aparte |
| Email verify + recovery | **Deuda / Won't** este ciclo |
| Zod | `zod@4.6.7` **verificado** en `dependencies` de `package.json` — Acceso usa Zod ya instalado para esquemas **server-only** del body de login cuando se implemente la función. Esta fase docs **no** cablea Actions HTTP públicos hasta design |
| Mutation | Obligatoria sobre resolución de **rol**, **revocación** y **verificación de token** |
| `pg` runtime | Mover `pg@^8.23.1` de `devDependencies` → `dependencies` (**solo** con OK DEV aparte = preflight P6). No duplicar copia |

---

## Cobertura ADR → artefactos

| Punto ADR | Spec | Design | Tasks | Estado |
|---|---|---|---|---|
| Sesiones propias; sin Auth.js / Better Auth / Clerk | ADR + Won't | ADR opción A | asserts negativos | **cubierto** |
| Cookie opaca 256 bits; solo hash en BD; HttpOnly + Secure + SameSite=Lax; timing-safe | AC-S3.*, AC-S4.6 | cookie + `opaque-token` | tareas 8, 17 | **cubierto** |
| `0002` aditiva dbmate; columnas pedidas; **no** editar `schema.sql` | AC-S4.1–2 | DDL exacto (+ uuidv7, `bytea`, índices, purga = detalle cerrado) | tareas 14–15 | **cubierto** |
| `getSession` JOIN; relee `role`/`status`/`deleted_at`; `null` = invitado | AC-S4.3–5 | flujo `getSession` | tarea 19 | **cubierto** |
| Rotación al login (esa cookie); otras sesiones permanecen | AC-S4.7 | TX login | tareas 20, 27 | **cubierto** |
| Revocar **todas** al cambiar contraseña | AC-S4.8 | `revokeAllSessions` + invariante futura | tarea 18 | **a medias** — función sí; endpoint cambio/recovery = Won't |
| Expiración absoluta 30d + inactividad 7d (+ throttle 5min) | AC-S4.9 | TTLs | tareas 18–19 | **cubierto** |
| Argon2id `@node-rs/argon2`; install con OK aparte | AC-S5.4 | OWASP params | tarea 26 + P2 | **cubierto** |
| Rate limit login + error uniforme | S5/S6 | rate-limit + codes | tareas 11–13, 27 | **cubierto** |
| Email verify + password recovery | deudas / Won't | deudas | asserts negativos | **cubierto** (deuda explícita) |
| Mover `pg` a `dependencies` con OK aparte | Must gated P6 | “Qué NO” + P6 | tarea **1a** + P6 | **cubierto** (tras esta alineación) |
| Interfaz Catálogo: `getPool` + shape `getSession` / rol | AC-S1.6, AC-S4.5, AC-S4.13 | contrato + mapeo | tareas 3, 16, 21 | **cubierto** (tras esta alineación) |

---

## Resumen para aprobar (checkpoint)

Apruebas **spec + design + tasks**. **No** se sella el gate y el apply **no** arranca hasta que lo digas.

1. Sesión propia: cookie opaca 256 bits, solo hash en BD, HttpOnly + Secure + SameSite=Lax. Sin Auth.js, Better Auth ni Clerk.
2. Migración `0002` aditiva (`sessions`: id, user_id FK, token_hash único, created_at, expires_at, last_seen_at, revoked_at). No se edita `schema.sql`.
3. `getSession()` relee `role`, `status` y `deleted_at` cada request. `null` = invitado. `admin` queda `'admin'`. Catálogo traduce null/customer/admin-en-tienda → `reseller_pct = 0`; reseller → settings; A1–A4 exigen `role === 'admin'`.
4. DAL de Acceso = `getPool()` en `src/lib/db/pool.ts`. Catálogo consulta desde `features/*/data.ts`. Acceso no escribe queries de catálogo ni `src/dal/`.
5. Mover `pg@^8.23.1` de `devDependencies` a `dependencies` es la tarea **1a** y **no corre sin un OK tuyo aparte** (P6).
6. Argon2id `@node-rs/argon2` queda propuesto. Instalarlo es **otro OK** (P2). Sin ese OK no hay verify de password en prod.
7. Login rota solo la sesión de ese browser, con rate limit y `INVALID_CREDENTIALS` uniforme. `revokeAllSessions` se entrega y se testea; el cambio de contraseña que la llama, la verificación de correo y la recuperación quedan deuda.
8. `withTransaction` es Should para A1–A4. Si no entra ahora, esas mutaciones usan el mismo pool.

**Slices Catálogo** (el preflight P2 de Catálogo es **atómico**: su apply no arranca hasta pool **y** sesión en `main`; el “parcial” es orden de valor, no apply adelantado de L1):

- **S1 pool (`getPool`)** — valor guest de L1–L5 (`reseller_pct = 0`). No abre reseller ni A1–A4. En `main` junto con S4 cumple P2 para lecturas.
- **S4 `getSession` + rol** — reseller en L1–L5 y authz de A1–A4. Junto con S1 deja P2 en verde.
- **S2 codes + S6 rate limit** — no son P2. A1–A4 (tarea 33 Catálogo) los consumen para 401/403/429. L1–L5 no.
- **`0002`, token, login, Argon2** — no abren slices. Hacen sesión durable; tests Catálogo pueden insertar sesiones sin pantalla de login.
- **Tarea 1a (`pg` en dependencies)** — prerrequisito de runtime del pool; sin ella S1 no es desplegable. No abre un slice sola.
- **`withTransaction` (Should)** — solo A1–A4. L1–L5 leen sin TX de escritura.

---

## Scope (MoSCoW)

### Must

- **S1 Pool** — `getPool()` server-only, `DATABASE_URL` rol app, pool ≤5, timeouts, guards DSN; instalar `server-only`; **mover `pg` a `dependencies` gated P6** (OK DEV aparte).
- **S2 Errores** — RFC 9457 + Action shape; codes `UNAUTHENTICATED`, `FORBIDDEN`, `RATE_LIMITED`, `INVALID_CREDENTIALS`.
- **S3 Token-hash** — 256 bits, hash-only en persistencia, `timingSafeEqual`, reject por length mismatch; mutation verify.
- **S4 Sesión+roles** — migración `0002` + `getSession` + cookie + rotación login + `revokeAllSessions` + expiraciones + purga; mutation rol + revoke. Endpoint cambio de password / recovery = Won't.
- **S5 Login server** — rate limit, error uniforme (anti-enumeración), Argon2 **propuesto** (install gated); **sin pantallas**; **no** exige `email_verified_at`.
- **S6 Rate limit** — helper reutilizable, memoria (1 réplica), `429` + `Retry-After`.
- Contrato consumidor Catálogo: `getPool()` + `getSession(): SessionDTO | null` (guest null; admin intacto; reseller/customer) — ver AC-S1.6 / AC-S4.5 / design mapeo.
- Tests nivel 3 + segundo eje + mutation donde aplica (ver Testing).
- Documentar desbloqueo Catálogo y qué corre sin BD vs con `0001`/`0002`.

### Should

- Esquemas Zod server-only para body de login (cuando design cablee la función).
- Limpiar ruido Auth.js en `.env.example` **solo si** entra en paths de apply Acceso (chore env; no reabrir Auth.js).
- **`withTransaction(fn)`** fino sobre `getPool()` (Catálogo §5 A1–A4). L1–L5 no lo necesitan. Si no entra: A* abre `BEGIN` con un client del **mismo** pool — **nunca** un segundo `Pool`.

### Could

- Captura IP helper para `audit_log` (ideal Catálogo §8; la IP sale del request de la Action, no del `SessionDTO`; no bloquea P2).
- `proxy.ts` optimista (nunca única barrera) — solo si design lo justifica; authz real sigue en server.

### Won't (este ciclo)

- Pantallas login/register nuevas o cableado UI mock → frontera.
- Email verification / password recovery.
- Editar `schema.sql` baseline / dump canónico regenerado.
- Adoptar Auth.js / Better Auth / Clerk / OAuth.
- Checkout, pagos, wallet, Vemper, Cloudinary.
- Mutar Dokploy / provisionar PG (OPS Base).
- Enmendar `specs/catalogo/*` ni implementar L1–A4.
- Instalar `@node-rs/argon2` sin OK DEV (P2).
- Mover `pg` a `dependencies` sin OK DEV (P6).
- Endpoint de cambio de contraseña / email verify / recovery.
- `sdd-apply` / `sdd-gate approve` hasta OK explícito DEV.

---

## Disposición de flujos conectados

| Flujo (explore) | Disposición | Evidencia / plan de test |
|---|---|---|
| Catálogo precio L1–L5 | **EN SCOPE** (contrato de rol) | Acceso: AC-S4 paridad shape. Precio/SQL: Catálogo post-desbloqueo |
| Catálogo admin A1–A4 | **EN SCOPE** (contrato `role==='admin'` + codes) | Acceso: AC-S4 admin intacto + S2 codes. BFLA Actions: Catálogo |
| `canAccessAdmin` / AdminGuard / AdminSessionProvider | **FUERA DE SCOPE / no afectado** (runtime) | Acceso no modifica esos símbolos; no son frontera. Smoke UI intacto |
| Auth-pages pantallas | **FUERA DE SCOPE** | Won't UI; S5 es piso server sin pantallas |
| Pool / `DATABASE_URL` rol app | **EN SCOPE** | S1 + tests integración/guards |
| Migración `0002` `sessions` | **EN SCOPE** | S4 + apply en `playnex_test` cuando OPS/túnel |
| Helper token-hash + guest columns | **EN SCOPE** (helper; no HTTP recuperar-pedido) | S3 + mutation; no implementa orders/conversations HTTP |
| `getSession` join users | **EN SCOPE** | S4 + mutation rol + reloj |
| Revocación / rotación | **EN SCOPE** | S4 + mutation + concurrencia + recovery |
| Rate-limit login + error uniforme | **EN SCOPE** | S5 + S6 |
| error-contract base | **EN SCOPE** | S2 + contract tests |
| Harness `playnex_test` / dbmate | **EN SCOPE** (consumidor) | Documentar gated; no reescribir harness Base |
| Checkout / pagos / wallet / Vemper | **FUERA DE SCOPE / no afectado** | No toca símbolos/filas de esos módulos |
| Dokploy / create PG | **FUERA DE SCOPE / no afectado** | Acceso no muta OPS; depende de Base OPS para DSN real |

---

## Desbloqueo Catálogo (obligatorio)

> El preflight **P2 de Catálogo** es **atómico** (pool **y** sesión en `main`). “Parcial” = orden de valor / qué slices ganan semántica; **no** autoriza apply adelantado de L1 sin S4.

| Entrega Acceso | ¿Desbloquea Catálogo? | Qué abre |
|---|---|---|
| **Solo pool (S1 `getPool`)** | **Parcial (valor)** | Guest L1–L5 (`getSession` null → `reseller_pct=0`). **NO** reseller ni A1–A4 |
| **Sesión + rol (S4 `getSession`)** | **Sí (resto)** | Reseller L1–L5 + admin A1–A4; con S1 deja P2 Catálogo en verde |
| **S2 codes + S6 rate limit** | **No** (P2) | A1–A4 los consumen (401/403/429); L1–L5 no |
| Token-hash / login / `0002` / Argon2 **solos** | **No** | Sesión durable; tests Catálogo pueden insertar sesiones sin pantalla de login |
| Tarea 1a (`pg` → `dependencies`) | **No** (slice) | Prerrequisito runtime de S1; sin ella el pool no es desplegable |
| `withTransaction` (Should) | **No** (P2) | Solo A1–A4; L1–L5 leen sin TX de escritura |

Orden de valor para Catálogo: S1 → S4 (rol) → resto.

---

## Criterios de aceptación

### S1 — Pool (Must)

1. **AC-S1.1** Existe un módulo de pool PG importable solo desde código server (`import 'server-only'` o equivalente enforceable). Un import desde Client Component / archivo sin frontera server **falla en build/test** de frontera.
2. **AC-S1.2** El pool lee DSN de variable de entorno de rol **app** (no superuser; no `playnex_test` en runtime app). Ausencia de env → fail-closed con error tipado (no crash opaco sin `code`).
3. **AC-S1.3** `max` del pool ≤ **5**. Timeouts de conexión/query configurados (valores exactos en design; test asserta que no son “ilimitados”/default peligroso sin timeout).
4. **AC-S1.4** Guards de DSN: rechazan host/URL que apunten a QA/prod accidental en tests (alineado a harness: target `_test` / rol de test solo en harness). Runtime app **nunca** usa URL de QA como target de tests.
5. **AC-S1.5** Test (nivel 2): happy path query trivial **o** mock controlado del pool + caminos de error (env ausente, DSN inválido). Integración real contra PG: ver matriz `playnex_test`.
5b. **AC-S1.6** Interfaz exportada para Catálogo: `getPool(): Pool` desde `src/lib/db/pool.ts` (**un solo** pool en la app). Acceso **no** crea `src/dal/` ni queries de catálogo. Mover `pg` a `dependencies` = tarea 1a gated **P6** (OK DEV aparte). `withTransaction` = Should (AC-S1.7 si se implementa).
5c. **AC-S1.7** (Should) Si se entrega `withTransaction(fn)`: firma fina sobre el mismo `getPool()`; A1–A4 pueden usarla. Si no: documentado que Catálogo abre `BEGIN` con un client del mismo pool.

### S2 — Errores (Must)

6. **AC-S2.1** Emisión HTTP (Route Handlers): Problem Details RFC 9457 con `code` + `correlationId` obligatorios; `Content-Type: application/problem+json` cuando hay respuesta HTTP.
7. **AC-S2.2** Emisión Server Action / valor retornado: shape `{ ok: false, error: { code, correlationId, fields? } }` — mismos `code`s que HTTP.
8. **AC-S2.3** Codes mínimos exportados y documentados: `UNAUTHENTICATED`, `FORBIDDEN`, `RATE_LIMITED`, `INVALID_CREDENTIALS`. Mapeo status: 401 / 403 / 429 / 401 (o 400 según design, **uniforme** y sin filtrar existencia de email).
9. **AC-S2.4** Contract test: provider verifica el artefacto de contrato (tipo/schema compartido); consumer de test consume el mismo artefacto (no dos mocks independientes).
10. **AC-S2.5** `detail`/`title` no incluyen internals (stack, nombres de tabla, DSN).

### S3 — Token-hash (Must)

11. **AC-S3.1** Generación de token: **256 bits** de entropía criptográfica.
12. **AC-S3.2** Persistencia: solo **hash** en BD/columnas (`token_hash` / `access_token_hash`); el plaintext **nunca** se escribe en BD ni logs.
13. **AC-S3.3** Verificación usa comparación **timing-safe**; si longitudes difieren → **reject** (sin comparar parcial).
14. **AC-S3.4** El mismo helper sirve sesión y guest `access_token_hash` (un solo módulo).
15. **AC-S3.5** Tests nivel 3 + **mutation testing** sobre verificación de token (Stryker sobre el módulo; si Stryker no está, verify ofrece setup una vez sin bloquear archive — constitución; igual se exigen tests de verify/reject).
16. **AC-S3.6** Segundo eje — **sin concurrencia** en el helper puro de hash (declarado). **Cruza contrato:** no (helper interno). **Depende del tiempo:** no. **Invariante:** hash(token) estable; plaintext ≠ stored.

### S4 — Sesión + roles (Must)

17. **AC-S4.1** Migración `db/migrations/0002_*.sql` **aditiva**: crea `sessions` con columnas ADR; **no** modifica `schema.sql` baseline.
18. **AC-S4.2** Índices: parcial `user_id WHERE revoked_at IS NULL`; índice sobre `expires_at`.
19. **AC-S4.3** `getSession()`: JOIN `sessions`↔`users`; relee `role`, `status`, `deleted_at` **cada** invocación (sin cache de rol entre requests en el helper).
20. **AC-S4.4** Sin cookie / sesión inválida → `null` (invitado). `suspended`, soft-deleted, o reseller que viole `ck_reseller_*` → fail-closed → **`null`** (**nunca** sesión privilegiada). **`email_verified_at` no participa** en el fail-closed (verify = deuda).
21. **AC-S4.5** Shape de sesión para Catálogo: `getSession(): Promise<SessionDTO | null>` con `SessionDTO = { userId: string; role: 'customer' | 'reseller' | 'admin' }`; **admin permanece `'admin'`** (no degradar en el DTO). Guest = `null` (prohibido `{ role: 'guest' }`). Acceso **no** calcula `reseller_pct` — eso lo hace el selector de Catálogo sobre este shape (mapeo en design).
22. **AC-S4.6** Cookie: HttpOnly + Secure + SameSite=Lax; valor = token opaco (no hash).
23. **AC-S4.7** Login rota **esa** sesión del browser (revoca la cookie/sesión previa de ese client); otras sesiones del mismo user **permanecen**.
24. **AC-S4.8** Existe y se testea `revokeAllSessions(userId)`: `revoked_at` en **todas** las sesiones del user. Cualquier mutación **futura** de password **debe** llamarla. Este ciclo **no** implementa endpoint de cambio de password ni recovery.
25. **AC-S4.9** Expiración absoluta **30d** desde `created_at` (**no** se estira). Inactividad **7d** basada en `last_seen_at`. Throttle de update `last_seen_at`: mínimo intervalo **5min**.
26. **AC-S4.10** Purga: función SQL `SECURITY DEFINER` borra/filas expired o revoked con antigüedad **>30d**; rol app **sin** privilegio `DELETE` directo sobre `sessions` (verificado por grants o test de permiso).
27. **AC-S4.11** Tests nivel 3: happy + suspended/deleted/reseller inválido + expiración absoluta + inactividad + rotación + revoke-all.
28. **AC-S4.12** **Mutation testing** sobre resolución de **rol** y **revocación**.
29. **AC-S4.13** Segundo eje:
    - **Concurrencia:** N revoke-all / login en paralelo sobre el mismo user → estado final consistente (todas revoked o rotación con `token_hash` UNIQUE; 1 efecto de negocio por invariante). BD real cuando `playnex_test` disponible.
    - **Cruza contrato:** test de paridad shape `getSession` ↔ Catálogo §3/§8 — tabla de mapeo en design (null→guest pct0; customer pct0; reseller→settings; admin intacto en DTO / tienda pct0; fail-closed→null; `userId` usable para audit). Acceso **no** asserta el número de `unit_price` (eso es Catálogo).
    - **Depende del tiempo:** reloj inyectable/congelable para `expires_at` / inactividad / throttle `last_seen_at`.
    - **Invariante de estado:** sesión con `revoked_at IS NOT NULL` nunca autentica; property o equivalentes sobre “revocada ⇒ getSession null”.
30. **AC-S4.14** Recovery fallo parcial: si falla a mitad de rotación/revoke (p.ej. set-cookie vs UPDATE), no queda ventana donde el token viejo y el nuevo sean ambos válidos sin diseño explícito; test documenta el invariante elegido en design.

### S5 — Login server (Must — sin pantallas)

31. **AC-S5.1** Función/caso de uso de login server-only: valida credenciales contra `users.password_hash`; **no** implementa UI. **Enmienda 2026-12-12:** si `password_hash IS NULL` (cuenta solo-Google / identidad externa) el login por contraseña falla con el **mismo** `INVALID_CREDENTIALS` uniforme y el mismo perfil de tiempo — nunca un error que revele “esta cuenta no tiene contraseña” ni que existe. La autenticación de esas cuentas es por `user_identities` (flujo de `specs/google-login`); el login por contraseña no las crea ni las modifica.
32. **AC-S5.2** Error uniforme: email inexistente y password incorrecta → mismo `INVALID_CREDENTIALS` (sin enumeración). Suspended/soft-deleted → mismo code.
33. **AC-S5.3** Rate limit aplicado (S6) en la frontera de login.
34. **AC-S5.4** Argon2id: diseño/docs proponen `@node-rs/argon2`. **Install = gated a OK DEV aparte (P2)**; hasta el OK, tests de verify password pueden usar stub/doble **solo** si queda documentado y el cableado real es tarea bloqueada — preferible: no mergear login que verifique passwords en prod sin la lib aprobada.
35. **AC-S5.5** Body de login validado con **Zod** (`zod@4.6.7` ya en `dependencies`) en esquema **server-only** cuando se implemente la función. Esta spec **no** exige cablear Route Handler/Action HTTP público hasta design; sí exige que la validación de frontera exista al implementar S5.
36. **AC-S5.6** Login exitoso: crea sesión + set cookie + rotación según AC-S4.7; actualiza `last_login_at` si el schema lo permite sin ampliar scope DDL. **`email_verified_at` no bloquea** el login (verify = deuda).
37. **AC-S5.7** Tests nivel 3: happy, bad password, unknown email (mismo code), rate-limited, usuario suspended/deleted. Seguridad: sin token → comportamiento unauthenticated en callers que exijan sesión.
37b. **AC-S5.8 (método de login — enmienda 2026-12-12)** El método se **deriva del dato**, no de un flag nuevo: contraseña ⇔ `password_hash IS NOT NULL`; identidad externa ⇔ filas en `user_identities`. Una cuenta activa conserva **al menos uno** (invariante de `specs/google-login` AC-ID-4; Acceso lo consume, no lo duplica). Esta spec **no** crea la tabla ni altera `password_hash`: la migración (DROP NOT NULL + `user_identities` + rollback abortado si quedan cuentas sin método) es de `specs/google-login`. Test: usuario con `password_hash NULL` ⇒ login por contraseña `INVALID_CREDENTIALS`, `getSession` intacto para su sesión vigente, y el shape de `SessionDTO` no cambia.

### S6 — Rate limit (Must)

38. **AC-S6.1** Helper reutilizable (login + futuros mutadores admin Catálogo).
39. **AC-S6.2** Backend en **memoria** (asume **1 réplica**). Documentado: multi-réplica = deuda / no soportado en este ciclo.
40. **AC-S6.3** Al exceder: respuesta/valor con `RATE_LIMITED`; HTTP `429` + header `Retry-After` cuando hay transporte HTTP.
41. **AC-S6.4** Señales: IP + identificador de cuenta cuando exista (nunca lockout duro solo por email como único vector — constitución situacional).
42. **AC-S6.5** Tests: bajo umbral pasa; sobre umbral 429/`RATE_LIMITED`; `Retry-After` presente en HTTP. Reloj inyectable si la ventana depende del tiempo.

### Matriz `playnex_test`

| Qué | Sin BD migrada | Requiere `0001` | Requiere `0001`+`0002` |
|---|---|---|---|
| Unit token-hash / timing-safe / length mismatch | ✅ | — | — |
| Unit/contract errores + codes + Action shape | ✅ | — | — |
| Unit rate-limit memoria + Retry-After (mock clock) | ✅ | — | — |
| Guards DSN / env ausente / frontera `server-only` | ✅ (build/unit) | — | — |
| Zod schema login body | ✅ | — | — |
| Pool connect + query trivial | — | ✅ (ideal) | — |
| `getSession` join users / roles / suspended | — | — | ✅ |
| Rotación, revoke-all, unique `token_hash`, concurrencia | — | — | ✅ |
| Grants app sin DELETE + función purga | — | — | ✅ |
| Apply/rollback migración `0002` | — | baseline previo | ✅ apply `0002` |

Si OPS Base / túnel no está: tests que requieren PG quedan **gated** (mismo patrón Base: documentar skip + razón); unit/contract **no** gated. Rojo o sin correr suite unit = no hecho. Integración gated ≠ opt-out de nivel 3 sobre lógica pura.

### Mutation testing (Must en módulos críticos)

43. **AC-MUT.1** Stryker (o stack del skill) sobre: resolución de **rol**, **revocación**, **verificación de token**. Si no configurado: verify ofrece setup una vez; tests de comportamiento nivel 3 siguen siendo obligatorios.

### Apply gate (proceso)

44. **AC-PROC.1** `sdd-apply` **NO arranca** hasta: (a) OK DEV a esta `spec.md`, y (b) `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/acceso`. Documentado aquí; esta sesión de spec **no** corre approve ni apply.

---

## Testing — escala y segundo eje (resumen)

| Flujo | Nivel | Segundo eje |
|---|---|---|
| S1 Pool | 2 (+ integración gated) | sin concurrencia crítica de negocio; no contrato Catálogo; no tiempo de sesión; sin invariante dinero |
| S2 Errores | 2 + contract test | **Cruza contrato** (artefacto compartido) |
| S3 Token-hash | **3** + mutation verify | sin concurrencia (helper); sin tiempo; invariante hash |
| S4 Sesión/rol/revoke | **3** + mutation rol+revoke | concurrencia + contrato Catálogo + tiempo + invariante revoked |
| S5 Login | **3** | rate-limit tiempo; anti-enum; sin ledger |
| S6 Rate limit | 2–3 | **Depende del tiempo** (ventana); reloj inyectable |

Logging de debug: **no** pedido → no entra en scope (eventos de seguridad login fallido / authz: sí, constitución — design fija dónde).

---

## Pedido incompleto / deudas explícitas

```
🛑 El pedido tal cual deja deuda (aceptar o cerrar en checkpoint):
- Falta / se saltea: email verify + password recovery + endpoint cambio de password | Costo: cuentas sin ciclo de vida completo; revoke-all existe pero nadie lo dispara desde un flujo de password en este ciclo | Para cerrarlo: feature aparte post-Acceso (debe llamar revokeAllSessions)
- Falta / se saltea: dump canónico `schema.sql` regenerado con `sessions` | Costo: baseline skill desalineado del runtime hasta chore | Para cerrarlo: chore fuera de ciclo Acceso (NO editar baseline aquí)
- Falta / se saltea: OPS Base PG provisionado / túnel | Costo: integración `playnex_test` gated; P2 Catálogo en local sin PG | Para cerrarlo: Unidades OPS Base 7–9
- Falta / se saltea: install `@node-rs/argon2` (P2) | Costo: login real bloqueado o stub | Para cerrarlo: OK DEV aparte + apply deps
- Falta / se saltea: mover `pg` a `dependencies` (P6) | Costo: pool no desplegable en prod si queda solo en devDependencies | Para cerrarlo: OK DEV aparte + tarea 1a
- Falta / se saltea: pantallas login/register cableadas a sesión real | Costo: UI sigue mock | Para cerrarlo: feature UI post-piso server
- Falta / se saltea: rate-limit multi-réplica | Costo: con >1 réplica el límite es por proceso | Para cerrarlo: store compartido (Redis/etc.) cuando haya N réplicas
- Falta / se saltea: tests de precio L1–L5 y BFLA A1–A4 | Costo: regresiones de Catálogo no atrapadas en Acceso | Para cerrarlo: apply Catálogo post-desbloqueo
- Falta / se saltea (Should): `withTransaction` helper | Costo: A1–A4 abren TX a mano sobre el mismo pool | Para cerrarlo: tarea Should S1 o chore post-P2
¿Lo cerramos bien, o lo dejo como deuda explícita?
```

**Propuesta de spec:** dejarlas como **deuda explícita** (Won't / gated / Should) salvo que el DEV pida cerrar alguna antes de approve.

> Nota: `specs/catalogo/` y `specs/acceso/explore.md` **están en disco**. No hay deuda de “restaurar desde transcripts”.

---

## Seguridad situacional (disparada)

| Señal | Control en scope Acceso |
|---|---|
| API/auth pública (login) | Rate limit IP+cuenta; 429 + Retry-After; error uniforme |
| Sesiones por cookies | SameSite=Lax (+ Secure + HttpOnly); CSRF token adicional = Could/design si SameSite insuficiente para el threat model |
| Password | Argon2id (gated install); nunca loguear secretos |
| Authz | Rol releído cada request; fail-closed suspended/deleted; codes 401/403 |
| Dependencias | Lockfile; Argon2 solo con OK; Zod ya presente |

Tests de seguridad mínimos en Acceso: BFLA no aplica a Actions de Catálogo aquí; sí: sin sesión → no rol admin; token inválido → null; mass-assignment N/A en login body (allowlist Zod).

---

## Propiedades del cambio → criterios

| Propiedad (explore) | Criterio |
|---|---|
| Reversible parcial (`0002`) | Rollback de código ≠ drop automático de datos sesión; documentado en design/archive |
| Consumidor Catálogo | AC-S4.5 + AC-S4.13 contrato |
| Request-driven (sin cron Must) | Purga vía función SQL invocable; job periódico = Could/fuera |
| Volumen hoy 0 | Fixtures chicos OK; mutation sobre lógica |
| Auth/dinero vía rol | Nivel 3 + mutation obligatorios |
| Infra migración | AC-S4.1–2; no editar baseline |

**No recurrente** (sin cron Must Acceso) → no aplican presupuestos N/T/V de corrida.  
**No consumidor externo partner** → no OpenAPI público; contrato interno `getSession` + error codes.  
**Volumen que crece:** sesiones pueden crecer → purga AC-S4.10 mitiga; tests de comportamiento de sesión no dependen de volumen masivo en este ciclo.

---

## Fuera de alcance (anti-lista)

- Enmendar `specs/catalogo/*`; instalar Argon2 sin OK (P2); mover `pg` sin OK (P6); editar `schema.sql`; Auth.js; email verify / recovery / endpoint cambio de password; pantallas; checkout/pagos; Dokploy PG; promover UI admin mock a frontera; crear `src/dal/`; commits; `sdd-gate approve` / `sdd-apply` por el agente.

---

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por DEV: **SÍ — 2026-12-02** (spec + design + tasks). Continuación 2026-12-02 (“segui ok”): **P6** (`pg`) OK · **P2** (Argon2) OK · gate + apply autorizados.

---

📚 Referencias cargadas: `constitution-codigo.mdc` · `constitution-fases.mdc` · `specs/acceso/explore.md` · `error-contract/SKILL.md` · `package.json` (zod@4.6.7 en dependencies) · dirección ADR cerrada (prompt DEV)

Aprobado por dev: 2026-12-12 sha256:89c78e1f7e2a
