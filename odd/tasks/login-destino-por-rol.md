# login-destino-por-rol — destino de login según rol (admin → /admin)

Objetivo: que el login por correo/contraseña mande al admin a `/admin` (si la puerta admin lo permite) y a cliente/revendedor a `/cuenta`, conservando `?next=` seguro y el flujo de la puerta. Branch: `feat/login-destino-por-rol` · Entrega: commit de unidad en la rama · Runner: `node --test` focal + `npm run sdd:verify`.

Paths: src/features/auth-pages/actions/auth-core.ts, src/features/auth-pages/actions/auth-actions.ts, src/features/auth-pages/components/login-form.tsx, src/features/auth-pages/lib/post-login-target.ts, src/app/(admin)/admin/layout.tsx, tests/cuenta/auth-actions.test.ts, tests/admin/authz-matrix.test.ts, odd/tasks/login-destino-por-rol.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-16 sha256:3e16619a07f3 (sellado por agente; dev dijo: "Sí, aplicá el redireccionamiento por rol (admin → /admin; cliente y revendedor → /cuenta)")

## Specs

- **S1** — Los tres roles existentes (`customer`, `reseller`, `admin`) mantienen su comportamiento; solo cambia el destino por defecto después de un login por correo/contraseña exitoso. Pedido verbatim del dev: "entre como admin pero no me redigiiro a cosas como un adminitnri si no como un cunet ucalqueir por que cuneta orden me madno por que ?" y "que sepa son 3 roles el revenednonr cleinte el admini debe ver lo del admin :v". Decisión confirmada por el dev: "Sí, aplicá el redireccionamiento por rol (admin → /admin; cliente y revendedor → /cuenta)".
  - `reseller` y `customer` siguen yendo a `/cuenta`.
  - `admin` va a `/admin` cuando la zona admin es accesible en este request (ver S2); si no lo es, va a `/cuenta`.
- **S2** — Accesibilidad de la zona admin (integración con la feature `admin-puerta`, sin debilitarla): si `ADMIN_GATE_SECRET` está ausente/vacío la puerta está apagada y `/admin` es accesible; si está activo, `/admin` es accesible solo con cookie `playnex_admin_gate` válida (verificada con `verifyAdminGateCookie`). Si la puerta está activa y la cookie falta o es inválida, el admin logueado cae en `/cuenta` (no se manda a un 404 de `/admin`). Asunción declarada: la decisión reutiliza los helpers existentes de `src/features/admin/lib/admin-gate.ts` y falla cerrada (`false`) si la verificación lanza.
- **S3** — `nextPath`: si es una ruta interna segura (`startsWith("/")` y no `startsWith("//")`), se respeta por encima del destino por rol (ej. `/login?next=/admin/pedidos`). Si no es segura, se ignora y aplica el destino por rol. El cálculo se hace en el servidor (Server Action) y el cliente solo navega al `redirectTo` devuelto.
- **S4** — Flujo de la puerta: `/admin` y `/admin/**` sin sesión redirigen a `/login?next=/admin` (antes `/login`, perdiendo el destino); con sesión de rol no-admin se mantiene `redirect("/")`. Así el recorrido URL de puerta → `/admin` → login → panel admin funciona en una sola pasada.
- **S5** — Contrato de la Server Action `loginAction`/`runLoginAction`: en éxito devuelve `{ ok: true, redirectTo: string }` (destino de navegación calculado en servidor, nunca un valor de sesión ni rol crudo); en error mantiene el shape público existente. Este cambio de shape invalida deliberadamente las dos aserciones existentes `assert.deepEqual(result, { ok: true })` de `tests/cuenta/auth-actions.test.ts` (líneas previas a esta feature: 85 y 141), que se actualizan a `{ ok: true, redirectTo: "/cuenta" }` en el mismo commit porque el requisito S1/S3 cambia el contrato; no se relaja ninguna otra aserción.
- **S6** — Fuera de alcance: el login con Google (`src/app/api/auth/google/callback/route.ts` y `google-auth-flows.ts`) conserva su `returnTo`/destino por defecto actual (`/cuenta/ajustes` o `/cuenta`). No se tocan checks de autorización (el layout admin sigue exigiendo `role === "admin"`) ni auditoría/logs.
- **S7** — Tests test-first (RED observado antes de implementar, luego GREEN) en `tests/cuenta/auth-actions.test.ts` y `tests/admin/authz-matrix.test.ts`: admin con puerta accesible → `/admin`; admin con puerta activa sin cookie válida → `/cuenta`; reseller → `/cuenta`; customer → `/cuenta`; `nextPath` seguro se respeta; `nextPath` protocol-relative (`//evil.example`) se ignora; si la verificación de puerta lanza, falla cerrada a `/cuenta`; el layout admin sin sesión redirige a `/login?next=/admin`.
- **S8** — Verificación: tests focales verdes, `typecheck` y `arch` (si toca capas) verdes; si se commitea, `npm run sdd:verify` con recibo pegado en `## Log`. `Risk: item 2 (flujo de autenticación y redirección post-login), item 3 (shape de respuesta de loginAction consumido por el cliente)`.

## Tasks

- [x] **T1** (S1–S8) — Documento ODD abierto y aprobado (`2026-12-16 sha256:3e16619a07f3`) con `sdd-gate.mjs approve odd/tasks/login-destino-por-rol.md --dev-dijo "Sí, aplicá el redireccionamiento por rol (admin → /admin; cliente y revendedor → /cuenta)"`; `read-proof.mjs check` verde. Route: inline.
- [x] **T2** (S7) — RED observado antes de implementar: `node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test tests/cuenta/auth-actions.test.ts tests/admin/authz-matrix.test.ts` falló con `actual { ok: true }` vs `expected { ok: true, redirectTo: ... }` y con el assert del layout admin esperando `/login?next=/admin`. Route: inline.
- [x] **T3** (S1–S5) — GREEN: creado `src/features/auth-pages/lib/post-login-target.ts`; modificados `auth-core.ts`, `auth-actions.ts`, `login-form.tsx` y `src/app/(admin)/admin/layout.tsx`. Tests focales: 24/24 pass (18 auth-actions + 6 authz-matrix). `npm run typecheck` exit 0; `npm run lint` 0 errores (24 warnings preexistentes); `arch-guard` 862 módulos, 0 errores. Route: inline.
- [x] **T4** (S8) — `npm run sdd:verify` verde 26/26 (6 gates + 20 gatesSensibles) sobre `PLAYNEX_TEST_DB=playnex_loginrol_test` y `NEXT_PUBLIC_APP_URL=https://playnexstore.com`; recibo `tree 30b44e87d5da` y commit `6133006`. Doc y espejo Engram al día. Route: inline.

## Log

- **L1** — Mensajes del dev en la sesión (2026-12-16): "entre como admin pero no me redigiiro a cosas como un adminitnri si no como un cunet ucalqueir por que cuneta orden me madno por que ?" y "que sepa son 3 roles el revenednonr cleinte el admini debe ver lo del admin :v". Aclaración previa: el login de producción está OK con `role: admin` en BD, pero `/login` siempre navega a `/cuenta` y `/admin` está protegido por la puerta `playnex_admin_gate`.
- **L2** — Decisión del dev (2026-12-16, opción elegida en AskQuestion): "Sí, aplicá el redireccionamiento por rol (admin → /admin; cliente y revendedor → /cuenta)".
- **L3** — Implementación (2026-12-16): `loginAction` calcula `redirectTo` en servidor (`resolvePostLoginTarget`); `canViewAdminArea` lee la cookie de puerta con `verifyAdminGateCookie` en el borde (`auth-actions.ts`) y falla cerrado; si la puerta está activa sin cookie válida el admin cae en `/cuenta`. `nextPath` se valida en servidor (se rechaza `//host`). `/admin` sin sesión conserva `?next=/admin`. Asunción declarada: el login con Google queda fuera de alcance (S6).
- **L4** — Verificación (2026-12-16): tests focales `tests/cuenta/auth-actions.test.ts` + `tests/admin/authz-matrix.test.ts` 24/24; `typecheck` exit 0; `lint` 0 errores (24 warnings preexistentes); `arch` 862 módulos 0 errores. `npm run sdd:verify` con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` y `PLAYNEX_TEST_DB=playnex_loginrol_test`: primer intento contra `playnex_int14_test` falló en `test:paginas` por drift preexistente de esa BD local (faltaban grants de `playnex_app_prod` en `content_pages` y había 20 páginas residuales que rompían `content-repo-pg`; no relacionado con este diff). Se reparó lo aditivo (GRANT de 0025 a `playnex_app_prod` en `playnex_int14_test`) y se pasó a una BD de test nueva y aislada (`playnex_loginrol_test`, según `docs/pg-test-local.md`). Segundo intento: flake del benchmark `sanitize-perf` (p95 101.70 ms > 100 ms, pasa standalone 3/3 a 61–87 ms). Tercer intento: exit 0, **26/26** gates (6 gates + 20 gatesSensibles). `Risk: item 2 (flujo de autenticación y redirección post-login), item 3 (shape de respuesta de loginAction consumido por el cliente)`. Commit de unidad `6133006` (tree `30b44e87d5da0db3af6ddab5817c574ec2119884`, 0 trailers de IA) en `feat/login-destino-por-rol`; push y merge quedan pendientes de decisión del dev.

=== RECIBO SDD ===
tree 30b44e87d5da0db3af6ddab5817c574ec2119884
head 4a0f543e51d39c1230a6a614f53008534bdf1f40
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

- **L5** — Integración a `main` y deploy #8 (2026-12-16, UTC): simulación `git merge-tree --write-tree --messages main feat/login-destino-por-rol` limpia (0 conflictos; base `4a0f543`). Merge `--no-ff --no-commit` en `main` y verificación completa contra BD nueva y limpia `playnex_loginrol_merge_test` (cluster `playnex-local-test`): **27/27 gates** (`6 gates + 21 gatesSensibles`, `sensible: true`), recibo `tree f231303abe07c8fa689d62ec21c629be173cda30`, `head 4a0f543e51d39c1230a6a614f53008534bdf1f40`. Commit de merge: `ce1682389c5da35ac3a628a44529d3f00e74897b` (`parents 4a0f543 + 28c9769`). Push `4a0f543..ce16823` a `origin/main`; Dokploy no creó deployment por autoDeploy en 3 minutos, se disparó `application-deploy` UNA vez: deployment `pB5yxpZiBiA7aCvZQAkAI` `done` (17:19:30Z → 17:22:45Z, `errorMessage: null`) con `description: Commit: ce1682389c5da35ac3a628a44529d3f00e74897b`. Rollback preparado: imagen actual de `4a0f543` (`sha256:ec4ee6e8f060…`) etiquetada `playnexstore-web-jomfk5:rollback-4a0f543`; deployment previo `HsC6qeoEosQuhUJ8_lso7` (`done`, `4a0f543`). Verificación post-deploy: contenedor `running`, `RestartCount` 0, imagen nueva `sha256:0d8260bd5e2a…`; logs de 10 min sin `"level":"error"` (0) ni errores DB/crash; ticks `ok:true` (`email-tick` ×1, `fraud-tick` ×5, `fulfillment-tick` ×5, `pagos-tick` ×2), `ok:false` 0; `GET /` 200, `/login` 200, `/soporte` 200, `/admin` 404 (puerta); `x-correlation-id` presente; `POST /api/internal/jobs/email-tick` sin bearer 401 `application/problem+json`. Pendiente: pruebas manuales del dev en celular (cliente/reseller → `/cuenta`, admin con cookie de puerta → `/admin`, admin sin cookie → `/cuenta`, contraseña mala, `next` seguro). `Estado: cerrada`.
- **L6** — Pruebas manuales en celular (2026-12-16): el dev confirmó todos los casos OK (cliente → `/cuenta`; reseller → `/cuenta`; admin con cookie de puerta → `/admin`; admin sin cookie → `/cuenta`; contraseña mala; `next` seguro). Cierre operativo autorizado por el dev: se eliminó del VPS la etiqueta `playnexstore-web-jomfk5:rollback-4a0f543` (`docker rmi --force`, solo untag; la imagen `sha256:ec4ee6e8f060…` queda sin tag y retenida por el contenedor saliente del deploy 7; el contenedor en ejecución `sha256:0d8260bd5e2a…` siguen `running` con `RestartCount` 0 y no se tocó). Se conserva `playnexstore-web-jomfk5:rollback-6b7dcbe`. `Estado: cerrada`.
