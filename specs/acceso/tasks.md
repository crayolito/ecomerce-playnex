# Tasks — Acceso (DAL + sesión + roles)

> Feature: `acceso` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-02  
> Explore: `specs/acceso/explore.md` (riesgo **ALTO**; ADR proveedor cerrado)  
> Spec: `specs/acceso/spec.md` (AC S1–S6 + AC-MUT + AC-PROC; **Aprobado por DEV: SÍ — 2026-12-02**)  
> Design: `specs/acceso/design.md` (paths + DDL `0002` + ADR sesión opaca; **Aprobado por DEV: SÍ — 2026-12-02**)  
> Propose: **omitido** (proveedor cerrado en explore).  
>
> **Orden de slices:** S1 Pool → S2 Errores → S3 Token → S6 Rate limit → S4 Sesión/`0002` → S5 Login.  
> **Apply: AUTORIZADO** por DEV 2026-12-02 (“segui ok”) — tras `sdd-gate.mjs approve`.  
> Preflight: P1 docs OK · **P2 Argon2 OK** · **P6 pg OK** · P3 integración gated · P4/P5 vigentes.

**Artefactos verificados en disco:** `explore.md` ✅ · `spec.md` ✅ · `design.md` ✅  
**Archivada:** 2026-12-02 → `specs/acceso/archive.md` (verify PASS con deuda; bloqueante de deploy ajeno en archive §7).

---

## Preflight apply (gates — NO negociables)

Antes de que `sdd-apply` toque `src/` / `db/` / `package.json`, **todos** deben estar en verde o STOP explícito:

| # | Gate | Estado esperado |
|---|---|---|
| P1 | **OK explícito DEV** a spec/design/tasks + `sdd-gate.mjs approve specs/acceso` | **VERDE** docs 2026-12-02; gate se sella en esta sesión |
| P2 | **Argon2 OK DEV** antes de instalar `@node-rs/argon2` o mergear verify de password real (S5 / AC-S5.4) | **VERDE** 2026-12-02 (“segui ok”) — apply puede instalar `@node-rs/argon2` |
| P3 | **`playnex_test` OPS / túnel** para integración PG (`0001`+`0002`) | Obligatorio para ACs gated; sin túnel → unit/contract verdes; integración **gated** (mismo patrón Base) |
| P4 | **No tocar `.cursor/`** en esta feature; globs `sdd.paths.json` solo con OK DEV / sesión tooling | Assert negativo. Apply **puede** añadir `server-only` y (con P6) mover `pg`; Argon2 con P2 |
| P5 | **NO** editar `schema.sql` baseline / dump canónico; **NO** mutar Dokploy / provisionar PG | Deuda explícita (spec); apply Acceso no lo cierra |
| P6 | **OK DEV aparte** para **mover** `pg@^8.23.1` de `devDependencies` → `dependencies` (no duplicar) | **VERDE** 2026-12-02 (“segui ok”) — tarea **1a** autorizada |

**Asserts negativos globales (cada unidad los rechequea al cerrar):**

- **No** Auth.js / Better Auth / Clerk / OAuth.
- **No** pantallas `/login` `/register` ni elevar `AdminSessionProvider` / `canAccessAdmin` a frontera.
- **No** email verify / password recovery / endpoint cambio de password (sí: `revokeAllSessions` testeada).
- **No** enmendar `specs/catalogo/*` ni implementar L1–A4.
- **No** crear `src/dal/` ni queries de catálogo en Acceso.
- **No** checkout / pagos / wallet / Vemper / Cloudinary delete.
- **No** plaintext de token/password en BD ni logs.
- **No** `DELETE` directo de app sobre `sessions` (solo `purge_expired_sessions()`).
- **No** exigir `email_verified_at` en login / `getSession` fail-closed.

---

## Unidad 1 — S1: Pool PG `server-only` + guards DSN

**Slice:** S1  
**Flujos EN SCOPE:** Pool / `DATABASE_URL` rol app — explore (hoy **sin tests** app).  
**Criterios AC:** AC-S1.1 … AC-S1.7.  
**Deps:** Preflight P1; P6 antes de 1a; P4 no autoriza el move de `pg`.  
**Skills:** `nextjs-reference` (`estructura.md`, `deploy-runtime.md`) · `database/SKILL.md` · `test-infra/SKILL.md` (espíritu guards).  
**Pronóstico líneas:** ~160–280.

1a. [x] **Mover `pg` a `dependencies` (gated P6)** — Con **OK DEV aparte (P6)**: mover `pg@^8.23.1` de `devDependencies` → `dependencies` (**no** duplicar). Lockfile coherente. **Sin P6 → STOP** en este ítem.  
    _Hecho:_ `pg` solo en `dependencies`; AC-S1.6 prerrequisito runtime. **No** abre slice Catálogo sola.

1. [x] **Deps `server-only`** — Añadir paquete `server-only` a `dependencies`. Lockfile coherente. **No** instalar Argon2 aquí. **No** mover `pg` aquí (eso es 1a + P6).  
   _Hecho:_ frontera server instalable. AC-S1.1 prerrequisito.

2. [x] **Guards DSN** — Crear `src/lib/db/dsn-guards.ts`: rechazar DSN de test/QA/prod accidental según flags (`NODE_ENV=test` / harness); runtime app **nunca** usa URL de QA como target de tests.  
   _Hecho:_ unit tests guards. AC-S1.4.

3. [x] **Pool `getPool` `server-only`** — Crear `src/lib/db/pool.ts`: `import 'server-only'`; exportar **`getPool(): Pool`** (único pool); lee `DATABASE_URL` rol **app**; `max ≤ 5`; `connectionTimeoutMillis=5000`; `idleTimeoutMillis=30000`; `statement_timeout` ~15s; ausencia env → error tipado fail-closed (`CONFIG_MISSING` o equivalente con `code`). **No** crear `src/dal/`.  
   _Hecho:_ assert config + frontera + símbolo exportado. AC-S1.1–S1.3, S1.6.

3b. [x] **(Should) `withTransaction`** — Opcional: `src/lib/db/with-transaction.ts` fino sobre `getPool()`. Si se omite: documentar en comentario/README de unidad que A1–A4 abren `BEGIN` con un client del **mismo** pool. AC-S1.7.  
    _Hecho:_ helper presente **o** deuda Should explícita. **No** bloquea P2 Catálogo.

4. [x] **Tests S1 nivel 2** — Env ausente / DSN inválido; max≤5 y timeouts; frontera `server-only`; contract: `getPool` exportable (mock OK). Happy `SELECT 1` **gated** a `0001` + P3.  
   _Hecho:_ suite unit siempre; integración documentada gated. AC-S1.5–S1.6.

**Verificación unidad:** unit S1 verde; `npm run sdd:verify` no exige PG si gated; P6 respetado.  
**Desbloqueo Catálogo:** **Parcial (valor)** — guest L1–L5 (`getSession` aún null → `reseller_pct=0`). **NO** reseller ni A1–A4. P2 Catálogo sigue atómico (necesita S4 también).  
**Commit sugerido:** `feat(acceso): pool getPool server-only con guards DSN`

---

## Unidad 2 — S2: Error contract (RFC 9457 + Action shape)

**Slice:** S2  
**Flujos EN SCOPE:** error-contract base — explore (sin tests hoy).  
**Criterios AC:** AC-S2.1 … AC-S2.5.  
**Deps:** Unidad 1 opcional (errores puros; no dependen del pool). Preferible tras S1 para orden de capas.  
**Skills:** `error-contract/SKILL.md` · `nextjs-reference` (`actions-routes-errores.md`).  
**Pronóstico líneas:** ~140–220.

5. [x] **Codes + correlation** — `src/lib/errors/codes.ts` + `correlation.ts`: exportar `UNAUTHENTICATED`, `FORBIDDEN`, `RATE_LIMITED`, `INVALID_CREDENTIALS`; `newCorrelationId()`. Documentar mapeo 401 / 403 / 429 / 401. AC-S2.3.

6. [x] **Adapters HTTP + Action** — `problem.ts` (`toProblemResponse` → `application/problem+json`, RFC 9457, `code`+`correlationId`); `action-error.ts` (`{ ok:false, error:{ code, correlationId, fields? } }`). `detail`/`title` **sin** internals (stack, tablas, DSN). AC-S2.1, S2.2, S2.5.

7. [x] **Contract test** — Un artefacto TypeScript/Zod del shape Problem + Action; provider y consumer de test importan el **mismo** módulo (no dos mocks). AC-S2.4.

**Verificación unidad:** contract + unit codes verdes.  
**Desbloqueo Catálogo:** **No** (habilita codes para A*; no entrega rol).  
**Commit sugerido:** `feat(acceso): contrato errores UNAUTHENTICATED FORBIDDEN RATE_LIMITED`

---

## Unidad 3 — S3: Token opaco + hash timing-safe + mutation verify

**Slice:** S3  
**Flujos EN SCOPE:** Helper token-hash + guest columns (helper; no HTTP) — explore (sin tests).  
**Criterios AC:** AC-S3.1 … AC-S3.6 · AC-MUT.1 (verify token).  
**Deps:** ninguna de BD.  
**Skills:** `mutation-testing/SKILL.md` · `backend-reference/references/security.md` · constitución → Testing.  
**Pronóstico líneas:** ~180–280.

8. [x] **Módulo `opaque-token`** — `src/lib/tokens/opaque-token.ts` (puro): `generateOpaqueToken` 256 bits CSPRNG; `hashOpaqueToken` (SHA-256 → 32 bytes); `verifyOpaqueToken` con `timingSafeEqual`; length mismatch → `false` **sin** compare parcial. Un solo helper sesión + guest `access_token_hash`. AC-S3.1–S3.4, S3.6.

9. [x] **Tests nivel 3 token** — Gen 256 bits; hash estable; reject length mismatch; path timing-safe; invariante plaintext ≠ stored. AC-S3.5 (tests).

10. [x] **Mutation verify token** — Stryker (o setup skill una vez si falta) mutate set **`src/lib/tokens/opaque-token.ts`**. Mutantes vivos en verify = ❌. Si Stryker no configurado: verify ofrece setup; tests nivel 3 siguen obligatorios (AC-MUT.1).  
    _Hecho:_ reporte acotado al módulo token.

**Verificación unidad:** tests S3 + mutation verify (o setup documentado).  
**Desbloqueo Catálogo:** **No**.  
**Commit sugerido:** `feat(acceso): token opaco hash timing-safe con mutation`

---

## Unidad 4 — S6: Rate limit en memoria (1 réplica)

**Slice:** S6  
**Flujos EN SCOPE:** Rate-limit login + helper reutilizable — explore (sin tests).  
**Criterios AC:** AC-S6.1 … AC-S6.5.  
**Deps:** Unidad 2 (codes `RATE_LIMITED`); Clock inyectable (puede vivir en `session/types` o módulo clock mínimo aquí).  
**Skills:** `constitution-fases.mdc` (controles situacionales) · `backend-reference/references/security.md`.  
**Pronóstico líneas:** ~120–200.

11. [x] **Helper memoria** — `src/lib/rate-limit/memory-rate-limit.ts`: `checkRateLimit({ key, limit, windowMs, clock? })`; `resetRateLimit` para tests; Map in-process. Documentar: **1 réplica**; multi-réplica = deuda. AC-S6.1–S6.2.

12. [x] **Señales login + HTTP** — Keys `login:ip:${ip}` y `login:account:${emailNorm}`; ambas deben pasar. Al exceder: `RATE_LIMITED`; helper/doc para HTTP `429` + `Retry-After`. AC-S6.3–S6.4.

13. [x] **Tests S6** — Bajo umbral pasa; sobre umbral `RATE_LIMITED` / 429; `Retry-After` presente en transporte HTTP mock; reloj inyectable. AC-S6.5.

**Verificación unidad:** suite rate-limit verde.  
**Desbloqueo Catálogo:** **No** (habilita mutaciones admin futuras; no es P2).  
**Commit sugerido:** `feat(acceso): rate-limit memoria con Retry-After`

---

## Unidad 5 — S4a: Migración dbmate `0002_sessions`

**Slice:** S4 (DDL)  
**Flujos EN SCOPE:** Migración `0002` `sessions` — explore (sin tests).  
**Criterios AC:** AC-S4.1, AC-S4.2, AC-S4.10 (función + grants en SQL).  
**Deps:** `0001` presente (Base); P3 para apply real.  
**Skills:** `database/SKILL.md` · `schema/notes.md` · docs dbmate.  
**Pronóstico líneas:** ~90–160 (SQL design ~70 + test apply/rollback gated).

14. [x] **Migración aditiva** — Crear `db/migrations/0002_sessions.sql` **exacta** al design (tabla `sessions`, índices `uq_sessions_token_hash`, `ix_sessions_user_active` parcial, `ix_sessions_expires_at`, `purge_expired_sessions()` SECURITY DEFINER, grants SELECT/INSERT/UPDATE + REVOKE DELETE a roles app, down drop). **NO** editar `schema.sql`. AC-S4.1–S4.2, S4.10 (DDL).

15. [x] **Test apply/rollback `0002` (gated P3)** — Artefacto de test: apply limpio sobre `0001` en `playnex_test`; down limpia. Sin túnel → skip documentado ≠ opt-out.  
    _Hecho:_ exit ≠ 0 si SQL roto cuando PG disponible.

**Verificación unidad:** archivo migración presente; test gated documentado.  
**Desbloqueo Catálogo:** **No** (tabla sola sin `getSession`).  
**Commit sugerido:** `feat(db): migración 0002 sessions aditiva`

---

## Unidad 6 — S4b: Sesión server (`getSession` + cookie + revoke/rotate)

**Slice:** S4 (runtime)  
**Flujos EN SCOPE:** `getSession` join users; revocación/rotación; contrato Catálogo §3/§8 — explore (sin tests).  
**Criterios AC:** AC-S4.3 … AC-S4.9, AC-S4.11 (unit), AC-S4.13 (contrato shape + tiempo unit), AC-S4.14.  
**Deps:** Unidades 1, 3, 5 (pool + token + DDL). Cookie adapter Next.  
**Skills:** `nextjs-reference` (`auth.md`, `rol-por-archivo.md`) · constitución → Testing.  
**Pronóstico líneas:** ~280–380.

16. [x] **Tipos + clock** — `src/lib/session/types.ts`: `SessionDTO` allowlist `{ userId, role }` con `role ∈ customer|reseller|admin`; `getSession(): Promise<SessionDTO | null>`; guest = `null` (nunca `role:'guest'`; no degradar admin); `Clock` + `systemClock`. AC-S4.5.

17. [x] **Cookie adapter** — `src/lib/session/cookie.ts` (`server-only`): nombre `playnex_session`; HttpOnly + Secure + SameSite=Lax; valor = plaintext opaco (nunca hash). AC-S4.6.

18. [x] **Persistencia sesión** — `create-session.ts`, `revoke-session.ts`, `revoke-all-sessions.ts`, `touch-last-seen.ts` (`server-only`): TTLs 30d absoluta / 7d idle / throttle 5min; **`revokeAllSessions(userId)`** por `user_id` (testeada; **sin** endpoint cambio de password — invariante: toda mutación futura de password **debe** llamarla); touch separado de read. AC-S4.7–S4.9.

19. [x] **`getSession`** — `src/lib/session/get-session.ts`: JOIN sessions↔users; relee role/status/deleted_at cada invocación; fail-closed → `null` (revoked, expired, idle, suspended, deleted, reseller inválido); **no** chequea `email_verified_at`; admin **intacto**. Touch post-read no invalida si falla. AC-S4.3–S4.4.

20. [x] **Recovery rotación (invariante design)** — Documentar+codificar: commit BD **antes** set-cookie; nunca dos tokens válidos; test unit del orden. AC-S4.14.

21. [x] **Tests unit/contrato S4 (sin BD o con mocks)** — Paridad shape ↔ Catálogo (design mapeo): `null`→guest pct0; `customer` pct0; `reseller`; `admin` intacto en DTO; fail-closed→null; `userId` presente; revoked ⇒ null; reloj congelable expiración/idle/throttle. **No** assertar `unit_price`. AC-S4.5, AC-S4.11 (parcial), AC-S4.13 contrato+tiempo.

**Verificación unidad:** unit/contract S4 verdes; grep sin cache de rol entre requests en helper.  
**Desbloqueo Catálogo:** **Sí (resto)** — reseller L1–L5 + admin A1–A4 (cuando `getSession` entrega rol real).  
**Commit sugerido:** `feat(acceso): getSession cookie opaca revoke y rotación`

---

## Unidad 7 — S4c: Integración `playnex_test` + mutation rol/revoke + concurrencia

**Slice:** S4 (cierre camino crítico)  
**Flujos EN SCOPE:** getSession/revoke en PG; harness consumidor — explore.  
**Criterios AC:** AC-S4.10 (grants runtime), AC-S4.11–S4.13 (integración + mutation + concurrencia), AC-MUT.1.  
**Deps:** Unidades 5–6; Preflight **P3**.  
**Skills:** `test-infra/SKILL.md` · `mutation-testing/SKILL.md` · harness `scripts/pg-test-harness.mjs`.  
**Pronóstico líneas:** ~200–320.

22. [x] **Integración PG (gated)** — Happy getSession; suspended/deleted/reseller inválido; expiry absoluta; idle; throttle; rotación esa sesión (otras permanecen); revoke-all; `token_hash` UNIQUE; app **sin** DELETE en `sessions`; `purge_expired_sessions()` ejecutable. Sin P3 → skip documentado. AC-S4.10–S4.11.

23. [x] **Concurrencia** — N revoke-all / login paralelo mismo user → estado final consistente (todas revoked o unique hash). AC-S4.13 concurrencia.

24. [x] **Mutation rol + revoke** — Stryker mutate set: `get-session.ts`, `revoke-session.ts`, `revoke-all-sessions.ts`. Mutantes vivos = ❌. Setup si falta (AC-MUT.1).

**Verificación unidad:** integración gated OK o skip explícito; mutation rol/revoke verde o setup ofrecido + tests nivel 3 unit.  
**Desbloqueo Catálogo:** confirma U6 (no nuevo gate).  
**Commit sugerido:** `test(acceso): integración sesión y mutation rol revoke`

---

## Unidad 8 — S5: Login server (sin pantallas) + Zod + Argon2 gated

**Slice:** S5  
**Flujos EN SCOPE:** Login server + rate-limit + anti-enum — explore (sin tests runtime). Auth-pages UI = **FUERA**.  
**Criterios AC:** AC-S5.1 … AC-S5.7 · usa S4.7, S6.  
**Deps:** Unidades 2–4, 6; **P2** para install Argon2 real.  
**Skills:** `error-contract/SKILL.md` · `backend-reference/references/security.md` · `nextjs-reference` (`auth.md`) · OWASP params (design).  
**Pronóstico líneas:** ~220–340.

25. [x] **Zod login schema** — `src/lib/auth/login-schema.ts` (`server-only`): email trim+email; password no vacío max ~256. Tests ok/fail. **No** agregar Zod (ya en deps). AC-S5.5.

26. [x] **Password port** — `src/lib/auth/password.ts` (`server-only`): API `verifyPassword` / `hashPassword`. Tras **P2**: `@node-rs/argon2` Argon2id m=19456 t=2 p=1. Sin P2: **no** mergear verify prod; no instalar. AC-S5.4.

27. [x] **Use-case `login`** — `src/lib/auth/login.ts` (`server-only`, **sin** `next/*` crudo de cookies en el use-case): Zod → rate-limit IP+account → lookup user → verifyPassword → TX (revoke existingToken + INSERT sesión + `last_login_at`) → payload `setCookie` post-commit. Errores uniformes `INVALID_CREDENTIALS` (unknown email, bad password, suspended/deleted). **`email_verified_at` no bloquea**. Log seguridad sin secretos. **No** cablear Action/RH HTTP público. AC-S5.1–S5.3, S5.6.

28. [x] **Tests nivel 3 login** — Happy (mock repo + stub/lib password según P2); bad password ≡ unknown email (mismo code); rate-limited; suspended/deleted → mismo code; sin sesión → callers mapean `UNAUTHENTICATED`. AC-S5.7.

29. [x] **(Should) Limpiar ruido Auth.js en `.env.example`** — Solo si entra en paths apply; documentar cookie/`DATABASE_URL` app; **cero** secretos. No reabrir Auth.js.

**Verificación unidad:** suite S5 verde; Argon2 solo si P2; grep sin pantallas auth tocadas como frontera.  
**Desbloqueo Catálogo:** **No** por sí solo (login habilita sesión durable; Catálogo consume **rol** de S4).  
**Commit sugerido:** `feat(acceso): login server rate-limited anti-enum sin UI`

---

## Tabla desbloqueo Catálogo por unidad

> P2 Catálogo es **atómico** (pool + sesión en `main`). “Parcial” = orden de valor.

| Unidad | Entrega | ¿Desbloquea Catálogo P2? | Qué abre |
|---|---|---|---|
| U1 / 1a | S1 `getPool` + move `pg` (P6) | **Parcial (valor)** | Guest L1–L5 (`null` → pct 0). **NO** reseller ni A1–A4. 1a = prerrequisito runtime, no slice sola |
| U1 / 3b | `withTransaction` (Should) | **No** | Solo facilita A1–A4; L1–L5 no lo necesitan |
| U2 | S2 Errores | **No** (P2) | Codes 401/403/429 para A1–A4 |
| U3 | S3 Token | **No** | Mecanismo hash |
| U4 | S6 Rate limit | **No** (P2) | Helper mutaciones admin (tarea 33 Catálogo) |
| U5 | S4a `0002` | **No** | Tabla; sin API rol |
| U6 | S4b `getSession`+rol | **Sí (resto)** | Reseller L1–L5 + admin A1–A4; con U1 → P2 verde |
| U7 | S4c tests/mutation | Confirma U6 | Confianza nivel 3 |
| U8 | S5 Login | **No** (habilita durable) | Sesión vía login; tests Catálogo pueden insertar sesiones sin UI |

Orden de valor P2: **U1 → U6 → resto**.

---

## Matriz `playnex_test` — qué AC sin BD vs con migraciones

| Qué / AC | Sin BD | Requiere `0001` | Requiere `0001`+`0002` |
|---|---|---|---|
| Token-hash / timing-safe / length (AC-S3.*) | ✅ U3 | — | — |
| Errores + codes + Action shape (AC-S2.*) | ✅ U2 | — | — |
| Rate-limit memoria + Retry-After (AC-S6.*) | ✅ U4 | — | — |
| Guards DSN / env / `server-only` (AC-S1.1–4) | ✅ U1 | — | — |
| Zod login body (AC-S5.5) | ✅ U8 | — | — |
| Login unit mock/stub (AC-S5.7 parcial) | ✅ U8 | — | — |
| Paridad shape `SessionDTO` (AC-S4.5, S4.13 contrato) | ✅ U6 | — | — |
| Pool connect + `SELECT 1` (AC-S1.5) | — | ✅ U1 gated | — |
| Apply/rollback `0002` (AC-S4.1) | — | baseline | ✅ U5 gated |
| `getSession` join / roles / suspended (AC-S4.3–4, S4.11) | — | — | ✅ U7 gated |
| Rotación, revoke-all, unique, concurrencia (AC-S4.7–8, S4.13) | — | — | ✅ U7 gated |
| Grants sin DELETE + purge (AC-S4.10) | — | — | ✅ U7 gated |

Sin P3: unit/contract **obligatorios en verde**; integración **gated** ≠ opt-out de nivel 3 sobre lógica pura.

---

## Skills por unidad

| Unidad | Skills / refs |
|---|---|
| U1 S1 | `nextjs-reference` (estructura, deploy-runtime) · `database/SKILL.md` · `test-infra` (guards) |
| U2 S2 | `error-contract/SKILL.md` · `actions-routes-errores.md` |
| U3 S3 | `mutation-testing/SKILL.md` · `backend-reference/security.md` · constitución Testing |
| U4 S6 | `constitution-fases.mdc` · `backend-reference/security.md` |
| U5 S4a | `database/SKILL.md` · notes dbmate · estilo `0001` |
| U6 S4b | `nextjs-reference` (auth, rol-por-archivo) · constitución Testing |
| U7 S4c | `test-infra/SKILL.md` · `mutation-testing/SKILL.md` · harness Base |
| U8 S5 | `error-contract` · security · auth.md · design Argon2/OWASP |

**No cargar** para Acceso core: Angular/Nest · `frontend-reference` UI (Won't pantallas).

---

## Mapa tarea → slice / criterio

| Unidad | Tareas | Slice | Criterios AC (spec) |
|---|---|---|---|
| 1 | 1a, 1–4, 3b (Should) | S1 | AC-S1.1–S1.7 (+ P6 para 1a) |
| 2 | 5–7 | S2 | AC-S2.1–S2.5 |
| 3 | 8–10 | S3 | AC-S3.1–S3.6, AC-MUT.1 (token) |
| 4 | 11–13 | S6 | AC-S6.1–S6.5 |
| 5 | 14–15 | S4a | AC-S4.1–S4.2, S4.10 (DDL) |
| 6 | 16–21 | S4b | AC-S4.3–S4.9, S4.11/13/14 (unit) |
| 7 | 22–24 | S4c | AC-S4.10–S4.13, AC-MUT.1 (rol/revoke) |
| 8 | 25–29 | S5 | AC-S5.1–S5.7 (+ P2 Argon2) |

---

## Fuera de scope / Qué NO (no crear tareas de implementación)

- Enmendar `specs/catalogo/*` (artefactos **ya** en disco; Acceso solo alinea contrato).
- Instalar `@node-rs/argon2` **sin** OK DEV (P2).
- Mover `pg` a `dependencies` **sin** OK DEV (P6) — la tarea **1a** existe pero está gated.
- Editar `schema.sql` baseline / regenerar dump canónico.
- Auth.js / Better Auth / Clerk / OAuth Google.
- Email verification / password recovery / endpoint cambio de password.
- Crear `src/dal/` o queries de catálogo.
- Pantallas login/register o promover UI admin mock a frontera.
- Cablear Route Handler / Server Action HTTP público de login (use-case tipado sí; transporte HTTP = post-ciclo).
- Checkout, pagos, wallet, Vemper, Cloudinary.
- Mutar Dokploy / provisionar PG (OPS Base).
- Rate-limit multi-réplica / Redis.
- IP audit helper (Could; IP sale del request de la Action).
- `proxy.ts` optimista (Could).
- Commits; `sdd-apply` / `sdd-gate approve` por el agente hasta OK DEV.

---

## Pronóstico de presupuesto de revisión (400 líneas / unidad)

| Unidad | Comportamiento | Pronóstico (add+del excl. lock/`specs`/snapshots) | ¿>400? |
|---|---|---|---|
| 1 — S1 Pool | 1a pg + server-only + getPool + guards + tests (+ Should TX) | ~160–280 | No |
| 2 — S2 Errores | codes + adapters + contract | ~140–220 | No |
| 3 — S3 Token + mutation | opaque-token + tests + Stryker | ~180–280 | No |
| 4 — S6 Rate limit | memoria + tests clock | ~120–200 | No |
| 5 — S4a `0002` | SQL + test apply gated | ~90–160 | No |
| 6 — S4b Sesión runtime | getSession/cookie/revoke + unit | ~280–380 | No |
| 7 — S4c Integración + mutation | PG gated + Stryker rol/revoke | ~200–320 | No |
| 8 — S5 Login | Zod + password + login + tests | ~220–340 | No |

```
Riesgo de presupuesto 400 líneas: Medio
Unidades que lo superan: ninguna
¿Partir en PRs encadenados?: Sí
```

> **PRs encadenados (recomendado):**  
> **PR1** = U1–U4 (piso: pool + errores + token + rate-limit) — desbloqueo Catálogo **parcial** (guest).  
> **PR2** = U5–U7 (sesión + `0002` + tests/mutation) — desbloqueo Catálogo **completo** (rol).  
> **PR3** = U8 (login server; Argon2 solo con P2).  
> Cada PR ≤ 400/unidad y revertible. Si U6/U8 se acercan a 400 en apply, partir commit **antes** de `SDD_SIZE_EXCEPTION=1`.

---

## 🔔 Checkpoint — Apply gate

**`sdd-apply` NO arranca** hasta:

1. OK explícito del DEV a **spec + design + esta `tasks.md`**, y  
2. `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/acceso` (AC-PROC.1), y  
3. Reconocer preflight: **P6** antes de tarea 1a (`pg`); **P2** antes de Argon2/password real; P3 para verde integración; P4/P5 anti-scope.

Docs (**spec/design/tasks**): **aprobados por DEV 2026-12-02**.  
P6 (`pg`) / P2 (Argon2): **OK** 2026-12-02 (“segui ok”).  
Gate formal + apply: se ejecutan en esta sesión tras `sdd-gate.mjs approve`.

---

## Conteo de tareas por slice

| Slice | Tareas (ids) | Cantidad |
|---|---|---|
| S1 | 1a, 1–4, 3b (Should) | **6** (1 Should) |
| S2 | 5–7 | **3** |
| S3 | 8–10 | **3** |
| S6 | 11–13 | **3** |
| S4a–c | 14–24 | **11** |
| S5 | 25–29 | **5** |
| **Total** | 1a + 1–29 + 3b | **31** (1 Should) |

**Path:** `specs/acceso/tasks.md`

📚 Referencias cargadas: `specs/acceso/explore.md` · `specs/acceso/spec.md` · `specs/acceso/design.md` · `specs/base/tasks.md` (formato) · `specs/catalogo/tasks.md` (formato transcript) · `constitution-codigo.mdc` (Testing) · `constitution-fases.mdc` · `error-contract/SKILL.md` · `database/SKILL.md` · `mutation-testing/SKILL.md` · `nextjs-reference` (auth / estructura / deploy-runtime) · `test-infra/SKILL.md` · `backend-reference/references/security.md`
