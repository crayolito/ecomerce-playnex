# admin-login-panel — login admin emite cookie de puerta y redirige a /admin

Objetivo: que un login exitoso con rol `admin` caiga siempre en `/admin` (el servidor emite la cookie firmada de la puerta si falta), y que `/cuenta` y sus subrutas redirijan al admin a `/admin`. Branch: `feat/admin-login-panel` · Entrega: commit de unidad en la rama · Runner: `node --test` focal + `npm run sdd:verify`.

Paths: src/features/admin/lib/admin-gate.ts, src/features/auth-pages/actions/auth-actions.ts, src/features/auth-pages/actions/auth-core.ts, src/features/auth-pages/lib/post-login-target.ts, src/app/(cuenta)/cuenta/layout.tsx, tests/cuenta/auth-actions.test.ts, tests/admin/admin-gate.test.ts, docs/ops/runbook-admin-gate.md, odd/tasks/admin-login-panel.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-16 sha256:93b2af4f79cf (sellado por agente; dev dijo: "Al login admin, el servidor emite la cookie de puerta y redirige a /admin | Sí: /cuenta y sus subrutas redirigen a /admin")

## Specs

- **S1** — Destino de login del rol admin. Pedido verbatim del dev: "a ver intein incinar secion como admin y no me mando a admin enteinde deberia care en esa no en cuenta ya que es un admin no puede compara ni nada neno tener saldo o cosas asi". Decisión confirmada por el dev (opciones elegidas en AskQuestion): "Al login admin, el servidor emite la cookie de puerta y redirige a /admin" y "Sí: /cuenta y sus subrutas redirigen a /admin". Tras login por correo/contraseña exitoso con `role === "admin"`, `loginAction` devuelve `{ ok: true, redirectTo: "/admin" }` (ya no `/cuenta`). Un `nextPath` interno seguro (`startsWith("/")` y no `startsWith("//")`) se sigue respetando, salvo que apunte a `/cuenta` o `/cuenta/**` (con query/hash incluidos), que para admin se ignora y resuelve a `/admin`. Cliente y revendedor conservan su comportamiento: `/cuenta` por defecto y `nextPath` seguro respetado.
- **S2** — Emisión de la cookie de puerta en el login admin. Si `ADMIN_GATE_SECRET` está presente, después de un login admin exitoso el servidor emite la cookie `playnex_admin_gate` firmada con `signAdminGateCookie` (HMAC-SHA256), con los mismos flags que `src/proxy.ts`: `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, `Max-Age=30 días`; no la reemite si el request ya trae una cookie válida. Si la variable está ausente/vacía (puerta apagada) no emite cookie y el admin igual va a `/admin` (fail-open preservado). Si la verificación/emisión lanza, falla cerrado: el destino es `/` (storefront), ni `/admin` ni `/cuenta`. Asunción declarada: emitir la cookie en el login admin no debilita la puerta porque la autorización real sigue siendo sesión + rol admin, y `/api/admin/**` ya es alcanzable con sesión admin sin la puerta (`odd/tasks/admin-puerta.md` S1). La decisión pura de emitir o no se aísla en `adminGateCookieToIssue(secret, currentCookie)` en `src/features/admin/lib/admin-gate.ts` (devuelve `null` sin secreto o con cookie ya válida).
- **S3** — `/cuenta` bloqueado para el rol admin. En `src/app/(cuenta)/cuenta/layout.tsx`, si la sesión tiene `role === "admin"`, se redirige a `/admin` (cubre `/cuenta` y subrutas como `/cuenta/ajustes`, `/cuenta/billetera`, `/cuenta/ordenes`, `/cuenta/giftcards`, `/cuenta/soporte-garantias`). Sin sesión se mantiene `/login?next=/cuenta`; cliente y revendedor no cambian. Asunción declarada: el admin gestiona su contraseña por el flujo de recuperación, no por `/cuenta/ajustes`.
- **S4** — Contrato de `runLoginAction`: se reemplaza la dependencia `canViewAdminArea` por `ensureAdminGateAccess?: () => Promise<boolean> | boolean`, implementada por el borde `src/features/auth-pages/actions/auth-actions.ts` (lee el secreto; si no hay, `true`; si la cookie existente es válida, `true`; si falta o es inválida, emite la cookie nueva y `true`), y se invoca SOLO cuando el rol autenticado es `admin`. Se actualizan las dos aserciones existentes de `tests/cuenta/auth-actions.test.ts` que fijaban el comportamiento anterior (`admin sin puerta accesible cae en /cuenta` y `canViewAdminArea que lanza falla cerrado a /cuenta`), porque el requisito S1/S2/S4 cambia el contrato; no se relaja ninguna otra aserción. Tests test-first (RED observado antes de implementar, luego GREEN): admin con emisión ok → `/admin`; admin con `nextPath` `/cuenta` y `/cuenta/ajustes` → `/admin`; admin con `nextPath` `/admin/pedidos` → `/admin/pedidos`; admin con `ensureAdminGateAccess` que retorna `false` o lanza → `/`; customer/reseller no invocan `ensureAdminGateAccess` y van a `/cuenta`; `adminGateCookieToIssue` devuelve `null` con secreto ausente o cookie válida y cookie correcta (firma verificable y flags `HttpOnly/Secure/SameSite=Strict/Path=/`) cuando falta o es inválida.
- **S5** — Documentación: `docs/ops/runbook-admin-gate.md` se actualiza para indicar que el login admin exitoso emite la cookie de puerta (sin debilitar la autorización) y que `/cuenta` redirige al admin a `/admin`.
- **S6** — Verificación: tests focales (`node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test tests/cuenta/auth-actions.test.ts tests/admin/admin-gate.test.ts`), `npm run typecheck`, `npm run lint`, `npm run sdd:arch`; si se commitea, `npm run sdd:verify` con recibo pegado en `## Log`. `Risk: item 2 (flujo de autenticación y emisión de la cookie de control de acceso admin), item 3 (cambio de contrato de runLoginAction y del guard de /cuenta)`.

## Tasks

- [x] **T1** (S1–S6) — Documento ODD abierto y aprobado con `sdd-gate.mjs approve odd/tasks/admin-login-panel.md --dev-dijo "..."` (sello `2026-12-16 sha256:93b2af4f79cf`); `read-proof.mjs check` verde. Route: inline.
- [x] **T2** (S4) — RED observado antes de implementar: `node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test tests/cuenta/auth-actions.test.ts tests/admin/admin-gate.test.ts` falló en las aserciones nuevas (admin con `ensureAdminGateAccess` seguía en `/cuenta`, helper `adminGateCookieToIssue` inexistente y aserciones estáticas sin el guard/emisión). Route: inline.
- [x] **T3** (S1–S4) — GREEN: `adminGateCookieToIssue` en `admin-gate.ts`; `ensureAdminGateAccess` en `auth-actions.ts`; `runLoginAction` usa `ensureAdminGateAccess` solo para admin; `resolvePostLoginTarget` ignora `/cuenta` para admin y cae a `/` si la puerta no se asegura; layout de `/cuenta` redirige admin a `/admin`. Focales: 39/39 pass (26 auth-actions + 13 admin-gate). Route: inline.
- [x] **T4** (S5) — `docs/ops/runbook-admin-gate.md` actualizado (login admin emite cookie, `/cuenta` redirige a `/admin`, fail-closed a `/`, recuperación). Route: inline.
- [x] **T5** (S6) — Focales + typecheck + lint + arch + `npm run sdd:verify` (27/27 gates, recibo `tree b7d4724d7b3a`) y commit de unidad `94956a3`. Route: inline.

## Log

- **L1** — Pedido del dev (2026-12-16): "a ver intein incinar secion como admin y no me mando a admin enteinde deberia care en esa no en cuenta ya que es un admin no puede compara ni nada neno tener saldo o cosas asi".
- **L2** — Decisión del dev (2026-12-16, AskQuestion): "Al login admin, el servidor emite la cookie de puerta y redirige a /admin" y "Sí: /cuenta y sus subrutas redirigen a /admin".
- **L3** — Diagnóstico previo (solo lectura): producción tiene la puerta activa (`GET /admin` → 404 con `x-middleware-rewrite: /404-`); `login-destino-por-rol` S2 manda a `/cuenta` al admin sin cookie `playnex_admin_gate`; la cookie solo se entregaba en `/_admin-gate/<ADMIN_GATE_SECRET>`.
- **L4** — Implementación y verificación local (2026-12-16): focales `node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test tests/cuenta/auth-actions.test.ts tests/admin/admin-gate.test.ts` → 39/39 pass; `npm run typecheck` exit 0; `npm run lint` 0 errores (26 warnings preexistentes); `npm run sdd:arch` 868 módulos, 0 errores, 243 warnings. Tests existentes reescritos por cambio de contrato (S4): `admin sin puerta accesible cae en /cuenta` y `canViewAdminArea que lanza falla cerrado a /cuenta` pasan a `admin con puerta no asegurable cae a /` y `admin con puerta asegurada va a /admin`, sin tocar otras aserciones. `Risk: item 2 (flujo de autenticación y emisión de la cookie de control de acceso admin), item 3 (contrato de runLoginAction y guard de /cuenta)`.
- **L5** — Verificación completa y commit de unidad (2026-12-16): `NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_adminpanel_test npm run sdd:verify` → exit 0, **27/27** gates (6 gates + 21 gatesSensibles, `sensible: true`); recibo `tree b7d4724d7b3a0b1033d080aaf3e380e4324122a9`, `head 65cbbf434072417ec53e944e62d29b6fe0acc06d`. El primer intento terminó rojo sin mostrar el gate fallido en el tail; la re-ejecución completa salió verde 27/27 (gate rojo no reproducido). Commit de unidad `94956a3` (`feat(auth): login admin emite cookie de puerta y va directo a /admin`, 9 archivos, 236 inserciones, 51 eliminaciones, 0 trailers de IA). Pendiente de decisión del dev: push de `feat/admin-login-panel`, merge a `main`, deploy y prueba manual en producción (admin sin cookie → login → `/admin`; admin entra a `/cuenta` → `/admin`).

- **L6** — Merge y deploy #10 (2026-12-16, UTC): `git merge --no-ff --no-commit feat/admin-login-panel` en `main` al día (`65cbbf4`) → `NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_adminpanel_merge_test npm run sdd:verify` → exit 0, **27/27** gates (`6 gates + 21 gatesSensibles`, `sensible: true`), recibo `tree dc0a7c9cc2bf54b16a3f7180faa22d370ebc42bc`. Commit de merge `0b51379` (`Merge branch 'feat/admin-login-panel'`), push `65cbbf4..0b51379` a `origin/main`. Deploy disparado con `application-deploy` (Dokploy no lo tomó por autoDeploy): deployment `8_KcEp7Q_YWW32N0f_BgY` `done` (21:20:52Z → 21:23:29Z, `errorMessage: null`) con `description: Commit: 0b513793106761ccf6459aa3d944b0065dbbaf98`. Smoke post-deploy: `GET /admin` 404 (puerta activa), `GET /login` 200, `GET /cuenta` 200. Pendiente: prueba manual del dev en producción (admin sin cookie → login → `/admin`; admin entra a `/cuenta` → `/admin`). `Estado: cerrada`.

=== RECIBO SDD ===
tree b7d4724d7b3a0b1033d080aaf3e380e4324122a9
head 65cbbf434072417ec53e944e62d29b6fe0acc06d
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
build: exit 0 · npm run build
test:pg-db-integration: exit 0 · node scripts/pg-test-preflight.mjs --require --run "node --test scripts/pg-test-db.integration.test.mjs"
test:cuenta: exit 0 · npm run test:cuenta
test:email: exit 0 · npm run test:email
test:theme: exit 0 · npm run test:theme
test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
test:pg: exit 0 · npm run test:pg
test:entrega: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"
test:pagos: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"
test:antifraude: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"
test:admin: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:admin-suite"
test:storefront: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:storefront"
test:checkout: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"
test:acceso: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"
test:ops: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"
test:paginas: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"
test:home-editable: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"
test:migrations: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"
test:catalogo: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"
test:pg-isolation: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"
test:observabilidad-db: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:observabilidad-db"
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================
