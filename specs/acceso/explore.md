# Explore — Acceso (DAL + sesión + roles)

> Feature: `acceso` · Repo: PlayNexStore `ecommerce` · Fecha: 2026-12-02  
> **Única escritura de esta fase:** este archivo. Sin código de app, sin commits, sin tocar `src/`, `package.json`, `.cursor/`, `schema.sql`, Dokploy ni otros specs.  
> Propósito: Base dejó **fuera** DAL, sesión y auth. Catálogo (artefactos sellados) está parado en **preflight P2** esperando Acceso. Este explore mapea el piso real del repo y alinea el contrato que Catálogo ya asumió **sin enmendar Catálogo**.

---

## Memoria previa consultada

- Engram CLI **disponible** (`engram search`). Engram MCP **no** estaba usable en esta sesión (catálogo dinámico sin tools `mem_*`). No bloquea: fuente de verdad = este artefacto + repo.
- sin resultados para `"acceso session auth DAL pool"` / `"getSession"` / `"cookie opaca"`.
- `#1691` (discovery) auth-pages deuda post-archive → auth runtime **Won't** en ese ciclo; Vitest opt-out prototipo; globs gate diferidos. Implica: `/login` `/register` son UI mock; Acceso **no** hereda opt-out — auth real = camino crítico nivel 3.
- `#1689` (decision) Verify auth-pages PASS → frontera explícita: sin middleware/cookies/DAL. Implica: cablear sesión real es **ciclo nuevo**, no extensión silenciosa del prototipo.
- `#1646` / `#1648` (architecture) foundation-scaffold → DDL en skill `database/schema`, sin auth/BD cableada; deuda auth/migraciones. Implica: schema `users` + `access_token_hash` ya existen; runtime app sigue sin DAL.
- Búsquedas `"DAL"` / `"catalogo"` / `"auth"` devolvieron memorias de UI mock (header, PDP, catalog-energy-pass) **sin** contrato de sesión server — no sustituyen `specs/catalogo/*` ni este explore.
- `engram get` / `mem_get_observation` **no** existen en CLI v3.7.2 de esta máquina → se usó el resumen de `search` + evidencia de repo. Si hace falta profundidad de observación: vía MCP `mem_get_observation` cuando esté disponible.

---

## Decisión ADR YA CERRADA (DEV — no reabrir)

Documentada como **tomada**. Propose de proveedor de auth **omitido**.

| Tema | Decisión cerrada |
|---|---|
| Proveedor | Sesiones **propias mínimas**. **SIN** Auth.js / Better Auth / Clerk |
| Cookie | Token **opaco** 256 bits aleatorio; en BD solo **hash**; `HttpOnly` + `Secure` + `SameSite=Lax`; comparación **timing-safe**; reutiliza helper de hash del acceso de invitado (`orders`/`conversations.access_token_hash`) |
| Persistencia | Migración **dbmate `0002` ADITIVA**: tabla `sessions` (`id`, `user_id` FK, `token_hash` único, `created_at`, `expires_at`, `last_seen_at`, `revoked_at`). **NO** editar `schema.sql` baseline en este ciclo; dump regenera canónico **fuera** |
| `getSession()` | `SELECT sessions JOIN users`; relee `role` / `status` / `deleted_at` **cada request**; `null` = invitado; inválida si `suspended` / soft-deleted |
| Ciclo de vida | Entregar `revokeAllSessions` (toda mutación futura de password **debe** llamarla; endpoint cambio/recovery = deuda); **rotar** token al login; expiración **absoluta** + por **inactividad** |
| Password | Argon2id — **proponer** `@node-rs/argon2` y **esperar OK DEV** antes de instalar; login **rate-limited**; error **uniforme** (sin enumeración de email) |
| Fuera / deuda | Verificación email + recovery password: **FUERA** |
| Mutation | Mutation-testing en resolución de **rol**, **revocación** y **verificación de token** |

Schema header actual (`schema.sql` L24): *«NO incluye: sesiones/refresh tokens (depende de tu libreria de auth)»* — coherente con greenfield; Acceso **agrega** `sessions` por `0002`, no por editar el baseline.

---

## Handoff Catálogo (artefactos en disco — 2026-12-02 alineación)

| Pregunta | Evidencia |
|---|---|
| ¿Existe `specs/catalogo/` hoy? | **Sí** (`spec.md`, `design.md`, `tasks.md`, `explore.md` en disco). |
| Nota histórica | Al explore original la carpeta faltaba y el contrato se recuperó de transcripts; **ya no aplica** la deuda de restauración. |
| ¿Enmendar Catálogo desde Acceso? | **No.** Acceso alinea su contrato (`getPool` + `getSession`) a lo que Catálogo ya asumió. |

**Contrato Catálogo que Acceso debe satisfacer (NO enmendar Catálogo):**

### De `design.md` §3 — Precio / rol

```
session.role (Base/Acceso)
  → guest | customer  ⇒ reseller_pct = 0
  → reseller          ⇒ reseller_pct = store_settings.reseller_discount_pct
  → admin en tienda Catálogo: tratar como customer/guest para *display*
     PERO Acceso debe devolver role='admin' intacto
     (A1–A4 usan role === 'admin' en servidor)
```

### De `design.md` §6 — Authz

- Admin Actions/routes: sesión → `role === 'admin'`; no-auth → `401`/`UNAUTHENTICATED`; auth no-admin → `403`/`FORBIDDEN`.
- `canAccessAdmin` / `AdminGuard` = **UI-only**; no sustituyen check server.
- Rate limit mutaciones admin; audit_log; errores vía error-contract.

### De `design.md` §8 — Dependencias Base → ahora **Acceso**

1. Pool / client PG usable desde `server-only`.
2. Sesión server con `role` ∈ `customer` \| `reseller` \| `admin` (guest = sin sesión → pct 0).
3. (Ideal) helper TX + rate-limit mutación + IP para audit.

Si faltan al apply de Catálogo → **STOP**. No segundo cliente BD. No auth mock como “prod”.

### Preflight Catálogo (`tasks.md`)

| Gate | Qué pide |
|---|---|
| **P2** | pool/DAL `server-only` + sesión/role (`customer`\|`reseller`\|`admin`; guest = sin sesión → `reseller_pct=0`) |

`getSession() === null` ⇒ guest. Spec/design Catálogo no exigen el nombre exacto `getSession` en §3 (hablan de `session.role`); el ADR Acceso fija `getSession()` como API canónica.

---

## Desbloqueo Catálogo (mapa de entregables Acceso)

| Entrega Acceso | ¿Desbloquea Catálogo? | Qué abre |
|---|---|---|
| **Solo pool + DAL lectura** | **Parcial** | Lectura guest **L1–L5** (`getSession` null → `reseller_pct=0`). **NO** case reseller ni A1–A4 |
| **Sesión + rol** (`getSession` con `role` real) | **Sí (resto)** | Precio reseller L1–L5 + authz admin **A1–A4** |
| Helper token hash / login HTTP / `0002` / Argon2 **solos** | **No** | No desbloquean slices Catálogo por sí solos (habilitan sesión durable / passwords; Catálogo consume **rol**, no el mecanismo) |

Zod: chore aparte / ya en `dependencies` (`zod@4.6.7` en `package.json` al explorar). Acceso **planifica** esquemas Zod compartidos **server-only**; no absorbe validador `input_schema` de Catálogo.

---

## Estado actual del repo (evidencia)

### 1. DAL / pool / `server-only` / `pg`

| Pieza | Estado |
|---|---|
| `src/dal/` | **No existe** |
| `src/lib/` | Solo `.gitkeep` (carpeta LIVIANA foundation) |
| `import 'server-only'` en `src/` | **Cero** matches |
| Cliente `Pool` / `from 'pg'` en `src/` | **Cero** |
| `pg` en `package.json` | Solo **`devDependencies`** (`^8.23.1`) — harness/migrations; **gap** para runtime app |
| `server-only` paquete | **Ausente** de deps |
| `@node-rs/argon2` / argon2 | **Ausente** (ADR: proponer, no instalar sin OK) |
| `zod` | **Presente** en `dependencies` (`4.6.7`) — chore ya aterrizó; Acceso no lo “inventa” |
| ORM (Prisma/Drizzle) | **No** |

### 2. Sesión / proxy / auth pages

| Pieza | Estado |
|---|---|
| `src/proxy.ts` / `middleware.ts` | **Ausentes** (Next 16 recomienda `proxy.ts` para chequeo **optimista** — auth.md; nunca única barrera) |
| `getSession` | **No existe** en código |
| Auth pages | `src/app/(auth)/login` + `register` + `src/features/auth-pages/*` — UI estática, comentarios “sin auth runtime” |
| Admin sesión | `AdminSessionProvider` **client** + mocks `data/admin`; `canAccessAdmin(role === "admin")` — smoke `admin.smoke.mjs` |
| Cookies de sesión | **Cero** |

### 3. Base / harness / migraciones

| Pieza | Estado (post-Base repo; OPS incompleto) |
|---|---|
| `db/migrations/0001_baseline.sql` | **Presente** (~780 líneas) = schema canónico |
| `.dbmate.yml` + `scripts/dbmate.mjs` + `docs/dbmate-migrate.md` | Presentes; migrate ≠ boot |
| `0002` / tabla `sessions` | **No existen** |
| Harness | `scripts/pg-test-harness.mjs` (+ tests): guards `_test` / rol `playnex_test` / pool≤5 / TX+rollback; excepción Virtumall documentada |
| Apply PG real | **Gated** (`VERIFY_MIGRATIONS_GATED` / `TEST_HARNESS_GATED`) — Unidades OPS 7–9 Base **pendientes** (verify-prep): sin PG provisionado, sin túnel vivo garantizado |
| `.env.example` | DSN roles documentados comentados; `PLAYNEX_DATA_KEYRING=`; `AUTH_SECRET`/`NEXTAUTH_URL` comentados (legado plantilla — ADR **no** adopta Auth.js) |
| Runtime Next | Self-hosted Dokploy; `output: "standalone"`; `next@16.4.6` Active LTS (`versiones-seguridad.md`) |

### 4. Helper guest `access_token_hash`

| Pieza | Estado |
|---|---|
| DDL | `orders.access_token_hash bytea UNIQUE`; `conversations.access_token_hash bytea UNIQUE` |
| Invariante recuperar-pedido | Documentada en `notes.md` (rotar últimos 10; respuesta genérica; rate limit futuro) — **sin** HTTP en Base |
| Helper hash en `src/` / `scripts/` | **No** hay implementación de token↔hash timing-safe para guest/sesión. Acceso debe **crearlo** como pieza compartida (ADR: reutilizar el mismo helper) |

---

## Schema relevante (`users` + reseller + tokens)

Fuente: `.cursor/skills/database/schema/schema.sql` (+ espejo `0001`).

**`users`:** `password_hash text NOT NULL`; `role` CHECK `customer|reseller|admin`; `status` `active|suspended`; `deleted_at`; `email_verified_at`; `last_login_at`;  
**`ck_reseller_authorized`:** reseller exige `reseller_authorized_by` + `reseller_authorized_at`;  
**`ck_reseller_not_self`:** autorizador ≠ self;  
índice único parcial email activo.

**Guest = sin fila de sesión** (no hay role `guest` en BD). `orders.buyer_type` sí admite `'guest'|'customer'|'reseller'` — distinto de `users.role`.

**`audit_log`:** `actor_*`, `action`, `entity_*`, `ip inet` — listo para IP audit cuando Acceso/Catálogo escriban.

**`store_settings.reseller_discount_pct`:** fuente del pct reseller (Catálogo).

---

## Patrón Next del proyecto vs dónde nace pool/sesión

Patrón detectado (foundation + features UI):

- `src/app/` = routing (route groups `(shop)` `(admin)` `(auth)`).
- `src/features/<feature>/` = UI/dominio de feature.
- `src/lib/` = **reservado** infra (hoy vacío) — alineado a `nextjs-reference/references/estructura.md`: *cliente BD, auth config, logger*.
- Mocks en `/data`; smokes `node …smoke.mjs` por feature.

**Dónde nacería Acceso (mapeo, no diseño detallado):**

| Pieza | Ubicación natural (patrón kit + repo) |
|---|---|
| Pool PG `server-only` | `src/lib/db/` (compartido; Rule of Three ya cumplida: Catálogo + Acceso + futuros) |
| `getSession` / cookies / revoke | `src/lib/auth/` o `src/lib/session/` `server-only` |
| Helper token-hash | `src/lib/crypto/` o `src/lib/tokens/` — **único** para sesión + guest |
| Rate-limit + error base | `src/lib/` compartido (`code` + `correlationId`) |
| Login/register Actions | Cableado futuro sobre `features/auth-pages` — **pantallas FUERA de scope Acceso** (solo piso server) |
| DAL de dominio catálogo | **No** es Acceso; Catálogo pone `features/.../data.ts` encima del pool |

Precedencia: constitución > nextjs-reference (`auth.md`, `rol-por-archivo.md`) > este explore.

---

## Blast radius (codegraph)

- `.codegraph/` **existe**.
- MCP `project-0-ecommerce-codegraph`: **falló** al invocar (`Cannot call tool before MCP process client is registered` / discovery error). **Declarado una vez.** Se usó **CLI** `codegraph explore` / `codegraph impact` / `codegraph callers`.

| Consulta / símbolo | Resultado resumido |
|---|---|
| `codegraph explore "getSession pool DAL auth"` | **Sin** pool/DAL/`getSession`. Hits = admin mock session + auth-pages layouts + `canAccessAdmin` smoke |
| `codegraph impact canAccessAdmin` | `can-access-admin.ts` → `AdminGuard` → `admin/layout.tsx`; smoke duplica función. **Tests:** smoke happy/negativos mínimos; **no** BFLA server |
| `codegraph impact AdminSessionProvider` | Solo `admin/layout.tsx` (mock). Sin tests en 3 hops |
| `codegraph explore "token hash access_token"` | Sin helper runtime; solo DDL/docs fuera del grafo TS |
| Callers BD / `DATABASE_URL` en app | **Cero** en `src/` |

**Resumen:** hoy el blast radius **runtime de negocio es vacío** (no hay consumidores de pool/sesión). El radio real es **contratos futuros**: Catálogo P2, admin A1–A4, checkout/pagos posteriores, harness que aplicará `0002`, y UI mock admin/auth que **no** debe confundirse con frontera de confianza.

---

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | **Parcial.** Código + cookie se revierten con PR. Migración `0002` deja tabla/datos de sesión en PG → **no** solo revert. Piso riesgo ≥ **MEDIO**. |
| **Quién consume** | **Nadie externo hoy** (sin partner/móvil). Consumidor interno crítico: feature **Catálogo** (contrato sellado) + futuros checkout/admin. Señal “cruza un contrato” **interna** (Catálogo asume shape de rol) → spec debe fijar contrato `getSession` + tests de paridad. No partner externo → no sube solo por eso a ALTO, pero auth sí. |
| **Cuándo corre** | Request-driven (login, `getSession` por request). **Sin** cron de Acceso en scope. Limpieza de sesiones vencidas = potencial job futuro (**no** en este explore como Must). Rate-limit = en request. |
| **Qué volumen** | **Hoy: 0** sesiones/usuarios en PG PlayNex (OPS Base pendiente). 12 meses: **desconocido** — no inventar; tests con fixtures chicos + mutation sobre lógica; volumen de filas no es el eje principal. |
| **Dinero / auth / datos sensibles** | **Sí — auth + password_hash + cookies + rol que altera precio reseller (dinero futuro/inmediato vía Catálogo).** → riesgo **ALTO** aunque el diff sea chico. |
| **Infra** | **Sí.** Migración `0002` dbmate; posiblemente mover `pg` a `dependencies`; `server-only`; DSN rol **app** por entorno. Cargar `database/SKILL.md`. **No** editar baseline `schema.sql` en ciclo; regeneración canónica fuera. Historial prod: greenfield / OPS Base aún sin instancia → apply Acceso PG depende de Base OPS o `playnex_test` vía túnel. |

---

## Clasificación

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | **Grande** | Varias capas: pool, DAL base, migración, sesión, hash tokens, rate-limit, error-contract, tests nivel 3 + mutation; varios archivos nuevos bajo `src/lib/` + `db/migrations/0002` |
| **Riesgo** | **ALTO** | Auth + password + cookie opaca + rol que gobierna precio; migración de estado; Catálogo bloqueado en P2; superficie IDOR/BFLA/enumeración |
| **Complejidad de dominio** | **Media-alta** | Dominio de sesión propio (no framework); reglas reseller en schema; frontera guest vs users.role; **sin** email-verify/recovery (acota) |
| **Tipo** | Feature **nueva** sobre greenfield de app (bajo acoplamiento TS hoy) + **alto** acoplamiento de **contrato** con Catálogo sellado |
| **Framework** | Next 16 self-hosted (no Angular/Nest) → skills Next + database + error-contract + mutation-testing |
| **Refactor legacy** | **No** (no hay auth legacy que reescribir). Sí hay **UI mock** que no debe promoverse a frontera de confianza |

Justificación en una línea: **ALTO** porque introduce la frontera de confianza (sesión/rol/password) de la que dependen precio reseller y admin, con migración y dinero futuro, aunque el call graph actual esté vacío.

---

## Flujos conectados (tabla obligatoria)

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| Catálogo precio `unit_price` + `reseller_pct` (L1–L5) | **sí** — consume `session.role` / `getSession` null→guest pct0; reseller→`store_settings` | no (SQL/rol) | sin tests / **nivel 3 + mutation** (camino crítico precio; lo escribe Catálogo tras Acceso) |
| Catálogo admin A1–A4 (`role==='admin'`) | **sí** — authz server sobre rol Acceso | no (BFLA real) | sin tests / **nivel 3 + BFLA** (Catálogo) |
| `canAccessAdmin` / `AdminGuard` / `AdminSessionProvider` | **sí (indirecto)** — dejan de ser fuente de verdad; UI puede seguir mock hasta cablear | smoke mínimo role===admin | happy parcial / **no** sustituye authz server (Acceso no “arregla” UI en scope) |
| Auth-pages `/login` `/register` | **no pantallas** (Won't Acceso) — **sí** el piso login server cuando nazca Action | no (runtime) | prototipo UI / login real → **nivel 3** |
| Pool/`DATABASE_URL` rol app | **sí** — nace en Acceso | harness refuse sí; pool app no | harness parcial / pool app **nivel 2–3** integración |
| Migración `0002` `sessions` | **sí** — nueva tabla FK `users` | no | sin tests / apply+rollback en `playnex_test` **requerido** |
| Helper token-hash + `orders`/`conversations.access_token_hash` | **sí** — mismo helper; no implementa recuperar-pedido HTTP | no | sin tests / **nivel 3 + mutation** verificación token |
| `getSession` join users (status/deleted) | **sí** — API canónica | no | sin tests / **nivel 3 + mutation rol** |
| Revocación masiva / rotación login | **sí** | no | sin tests / **nivel 3 + mutation + recovery** |
| Rate-limit login + error uniforme | **sí** | no | sin tests / nivel 2–3 + anti-enumeración |
| error-contract (`code`+`correlationId`) | **sí** — base compartida | no en app | sin tests / contrato + tests paridad mínima |
| Harness `playnex_test` / dbmate | **sí** — debe cargar `0001`+`0002` | harness unit gated | gated / requerido para integración Acceso |
| Checkout / pagos / wallet / Vemper | **no** (fuera de scope) | n/a | — |
| Dokploy Environment / create PG | **no mutar en Acceso docs-only**; **depende** de Base OPS para DSN real | n/a | OPS Base pendiente = **dependencia externa** |

**Candidato #1 a romperse en silencio:** Catálogo asume `role` server y Acceso entrega shape distinto (`guest` como string en sesión, admin degradado a customer en el DTO de sesión, o rol cacheado sin releer `users`) → precios/authz incorrectos con tests de UI verdes. Marcar para 🛑 en spec (paridad contrato Catálogo §3/§8).

---

## Estado de tests — flujos afectados + segundo eje

### Escala (constitución → Testing)

Auth / resolución de rol / verificación de token / revocación = **camino crítico → nivel 3** + segundo eje + **mutation** (pedido explícito DEV).

| Flujo Acceso | Nivel actual | Nivel requerido | Hueco / deuda |
|---|---|---|---|
| Pool + timeouts + `server-only` boundary | sin tests app | 2 (errores DSN/ausencia env) | deuda: suite integración pool |
| `getSession` + rol + suspended/deleted | sin | **3** + mutation rol | **deuda total** |
| Cookie hash timing-safe / token verify | sin | **3** + mutation verify | **deuda total** |
| Revoke-all + rotación login | sin | **3** + mutation revoke + recovery parcial | **deuda total** |
| Login Argon2 + rate-limit + anti-enum | sin | **3** (seguridad) | **deuda total**; Argon2 sujeto a OK install |
| Migración `0002` | sin | apply limpio en `playnex_test` | deuda hasta OPS/túnel |
| `canAccessAdmin` smoke | happy role check | no es frontera | no elevar a “auth probada” |

### Segundo eje (flujos críticos)

| Señal | ¿Presente en diseño Acceso? | ¿Cubierta hoy? | Deuda de dimensión |
|---|---|---|---|
| **Concurrencia** | Revoke-all vs request concurrente; rotación token | no | test carrera revoke/login o unique `token_hash` + assert |
| **Cruza un contrato** | Shape `getSession` ↔ Catálogo §3/§8 | no | test de paridad rol→pct / admin intacto |
| **Depende del tiempo** | `expires_at` + inactividad `last_seen_at` | no | reloj inyectable / freeze |
| **Muta invariante dinero/estado** | Rol reseller altera precio; no muta ledger aquí | n/a ledger | invariante de **autorización/estado sesión** sí (revoked_at) |

---

## Dependencias Base y gaps

### Dependencias (prerrequisitos)

| Dependencia | Estado | Implicación Acceso |
|---|---|---|
| `0001` baseline + dbmate pipeline | Repo OK | `0002` se apila encima |
| Harness `playnex_test` + guards | Repo OK; happy PG **gated** | Tests integración Acceso necesitan túnel + OPS o skip documentado hasta entonces |
| DSN roles app (`playnex_app_*`) | Plantilla `.env.example`; **host sin PG** | Pool app no se valida en prod hasta Base OPS |
| Schema `users` + constraints reseller | OK | Login/rol se apoyan en DDL existente |
| Excepción test-infra Virtumall | Documentada | No exigir compose Virtumall |

### Gaps explícitos

1. **`pg` solo en `devDependencies`** — mover a `dependencies` requiere **OK DEV aparte** (tasks P6 / tarea 1a); no duplicar.
2. **`server-only` ausente** — fitness function de frontera no instalada.
3. **Sin helper token-hash** — hay que crearlo (sesión + guest).
4. **Sin tabla `sessions`** — `0002` aditiva.
5. **OPS Base incompleta** — sin PG real, integración end-to-end gated.
6. **`specs/catalogo/` en disco** — Acceso alinea contrato; **no** enmendar Catálogo.
7. Plantilla `.env.example` aún menciona Auth.js/Google — **ruido** vs ADR propio; limpieza = posible tarea Acceso o chore env (no reabrir Auth.js).

---

## Skills señaladas para fases siguientes

| Señal | Skill / referencia | Cuándo |
|---|---|---|
| Next + DAL + proxy | `nextjs-reference/SKILL.md`, `rol-por-archivo.md`, `auth.md`, `estructura.md`, `deploy-runtime.md`, `versiones-seguridad.md` | spec → design → apply |
| Migración `0002` | `database/SKILL.md` + `schema/notes.md` + docs dbmate | spec/design/apply |
| Errores login/API | `error-contract/SKILL.md` | design/apply |
| Seguridad authz/rate-limit | `constitution-fases.mdc` + `backend-reference/references/security.md` | spec/verify |
| Tests BD | `test-infra/SKILL.md` (excepción PlayNex) + harness existente | apply/verify |
| Mutation rol/token/revoke | `mutation-testing/SKILL.md` | verify (nivel 3) |
| Frontend pantallas | **No cargar** para apply Acceso core (Won't pantallas); si se cablea Action sobre forms existentes, `frontend-reference` puntual |
| Angular/Nest | **No** |

---

## Qué NO harás (anti-scope de esta feature / de este explore)

- Enmendar `specs/catalogo/*` ni absorber Catálogo L1–A4.
- Instalar `@node-rs/argon2` (u otra lib) **sin OK DEV**.
- Editar `schema.sql` baseline / regenerar dump canónico en este ciclo.
- Adoptar Auth.js / Better Auth / Clerk / OAuth Google “porque la plantilla lo menciona”.
- Implementar verificación email, recovery password, pantallas nuevas, checkout, pagos, Vemper, Cloudinary delete.
- Mutar Dokploy / provisionar PG (ops Base).
- Promover `AdminSessionProvider` / `canAccessAdmin` a frontera de confianza.
- Escribir código en `src/` o cambiar `package.json` en **esta** fase explore.
- Commits.

---

## Riesgo y handoff

- **Riesgo declarado: ALTO** — auth + rol con impacto en precio + migración `sessions` + Catálogo bloqueado en P2.
- **Tamaño: grande** — pipeline SDD completo recomendado; propose de proveedor **cerrado** (ADR arriba).
- Siguiente fase: `sdd-spec` sobre este explore (contratos `getSession`, pool, `0002`, tests nivel 3 + mutation, desbloqueo escalonado Catálogo).
- Checkpoint DEV tras spec.

---

## Cierre

📚 **Referencias cargadas:**  
`constitution-codigo.mdc` · `herramientas-detalle.mdc` · `nextjs-reference/SKILL.md` (+ `auth.md`, `rol-por-archivo.md`, `estructura.md`, `versiones-seguridad.md`) · `database/SKILL.md` (+ `schema/schema.sql`, `schema/notes.md`) · `error-contract/SKILL.md` · `mutation-testing/SKILL.md` (existencia) · `specs/base/{explore,spec,design,verify-prep,tasks}.md` · `specs/_done/auth-pages/explore.md` · contrato Catálogo recuperado de transcripts (`design` §3/§6/§8, `tasks` preflight) · CodeGraph CLI · Engram CLI search · `package.json` · `.env.example` · `.dbmate.yml` · `scripts/pg-test-harness.mjs` · `next.config.ts`

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
