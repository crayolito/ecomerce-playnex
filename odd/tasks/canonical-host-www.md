# canonical-host-www — redirección www→apex e iconos iOS

Objetivo: redirigir `www.playnexstore.com` al dominio canónico (`https://playnexstore.com`) conservando ruta y query (la cookie de state de OAuth es host-only y el callback vive en el apex), y agregar `icon.png`/`apple-icon.png` de marca para iOS/Android. Branch: `main` · Runner: `node --test` (`tests/security/canonical-host.test.ts`) + `npm run sdd:verify` (zona sensible: gates + gatesSensibles).

Paths: src/proxy.ts, src/lib/security/canonical-host.ts, src/app/icon.png, src/app/apple-icon.png, tests/security/canonical-host.test.ts
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-16 sha256:95f38094a24e (sellado por agente; dev dijo: "si")

## Specs

- **S1** — Redirección canónica `www` → apex en el proxy.
  - Hecho actual: Traefik enruta `playnexstore.com` y `www.playnexstore.com` al mismo servicio (`passHostHeader: true`); la app responde 200 en ambos hosts y `NEXT_PUBLIC_APP_URL` es `https://playnexstore.com` (verificado en producción con el `redirect_uri` de Google). No existe redirección de host en `src/proxy.ts`.
  - Decisión: función pura `canonicalHostRedirectUrl` en `src/lib/security/canonical-host.ts` (sin dependencias nuevas) e invocación temprana en `src/proxy.ts` (antes de la puerta admin y del resto de headers):
    - Normaliza el host entrante (minúsculas, sin puerto). Solo redirige si empieza con `www.` y el resto (apex) coincide con el host de `NEXT_PUBLIC_APP_URL`; si la variable no está definida, el apex se deriva quitando `www.`; si el host de `NEXT_PUBLIC_APP_URL` no coincide ni con el host ni con el apex (dominio ajeno), no redirige (fail-closed).
    - Respuesta HTTP **308** con `Location: <origin de NEXT_PUBLIC_APP_URL><pathname><search>` (ej. `https://playnexstore.com/login?a=1`), preservando ruta y query y método; aplica a todas las rutas que cubre el matcher vigente (HTML y API, incluido `/api/auth/google/start`).
    - La respuesta conserva la correlación (`x-correlation-id` y `x-request-id`) y la única CSP Report-Only del proxy; el apex y hosts ajenos no se redirigen.
  - AC: `tests/security/canonical-host.test.ts`: `www` en `/login?x=1` → 308 `Location: https://playnexstore.com/login?x=1`; `www` en `/api/auth/google/start?intent=login` → 308 al apex; apex → sin redirect; `www.otro-dominio.com` → sin redirect; host con mayúsculas y puerto se normaliza; headers de correlación presentes; `POST` preserva método (308).
- **S2** — Iconos de marca para iOS/Android.
  - Hecho actual: solo existe `src/app/favicon.ico` (logo de marca) y `public/brand/logo.jpeg` (1254×1254).
  - Decisión: generar `src/app/icon.png` (512×512) y `src/app/apple-icon.png` (180×180) desde `public/brand/logo.jpeg`, sin tocar `favicon.ico` ni `layout.tsx`.
  - AC: en producción `/login` emite `<link rel="apple-touch-icon" ...>` y `<link rel="icon" ... type="image/png">`; `GET /icon.png` y `GET /apple-icon.png` devuelven 200 `image/png` con tamaño esperado; `/favicon.ico` sigue sirviendo el ICO de marca (sha256 de `src/app/favicon.ico`).

## Tasks

- [x] T1 (S1, inline): helper puro + integración en `src/proxy.ts` + test RED/GREEN `tests/security/canonical-host.test.ts`. Evidencia: RED `ERR_MODULE_NOT_FOUND` de `canonical-host.ts`; GREEN 7/7; `test:security` 24/24; `tests/storefront/headers.test.ts` + `tests/admin/admin-gate.test.ts` 22/22. `Risk: item 3 (lógica de borde del proxy compartida por todas las rutas; se cubre con tests del proxy y la suite completa)`.
- [x] T2 (S2, inline): generar `src/app/icon.png` (512×512, PNG RGB sin alpha) y `src/app/apple-icon.png` (180×180, PNG RGB sin alpha) desde `public/brand/logo.jpeg`. `Risk: none` (assets nuevos).
- [x] T3 (S1-S2, inline): `sdd:verify` 27/27 gates verdes con recibo (BD de test limpia `playnex_canonical_www_test`, `NEXT_PUBLIC_APP_URL=https://playnexstore.com` en el entorno del comando); commit `a54bd36` en `main`; push; deploy Dokploy `UA7F5XIGqzmHlqoHAT2U8` `done`; verificación en producción OK; documento cerrado.

## Log

- **L1** (2026-12-16, dev): "si" — respuesta a la pregunta previa del agente: "¿Querés que también agregue `icon.png`/`apple-icon.png` para iOS, o que resuelva el redirect `www → apex`?": autoriza ambas.
- **L2** (2026-12-16 17:03–17:26, agente): otra sesión concurrente trabajó `feat/admin-login-panel` en el mismo checkout y lo mergeó/pusheó a `main` (`0b51379` + cierre `6e1e6c9`). Para no contaminar ese índice/verify, mi trabajo se retiró del árbol compartido (respaldo en `/tmp/canonical-host-www-backup`) y se reaplicó sobre `main` `6e1e6c9`: patch de `src/proxy.ts` + archivos nuevos restaurados; test focal 7/7 y `test:security` 24/24 verdes antes del verify.
- **L3** (2026-12-16, agente): primer `sdd:verify` en `main` falló en 2 gates ajenos al diff: (a) `build` porque `.env.local` local tiene `NEXT_PUBLIC_APP_URL=http://localhost:3000` (el guard de producción exige el dominio público); se corrió con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` en el entorno del comando; (b) `test:paginas` por datos residuales en la BD de test `playnex_int14_test`: `content_pages` tenía 23 filas `acc-*` acumuladas por `tests/paginas/content-actions.test.ts` (crea una página real por corrida y solo limpia `sessions`), y `tests/paginas/content-repo-pg.test.ts:43` asume `total - 20 <= 20`. No se tocó ese test ni se borraron filas; se verificó sobre BD limpia `playnex_canonical_www_test` (`node scripts/pg-test-db.mjs ensure canonical_www`). Queda como hallazgo de higiene para el dev.
- **L4** (2026-12-16, agente): `PLAYNEX_TEST_DB=playnex_canonical_www_test NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify` → 27/27 gates verdes, recibo emitido (tree `db06e953441c8b49c020c0defb66c51acfacad22`). `Risk: item 3 (lógica de borde compartida del proxy)`.

```
=== RECIBO SDD ===
tree db06e953441c8b49c020c0defb66c51acfacad22
head 6e1e6c994628deaf5b2cf62af8aba63a520f10f9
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
==================
```

- **L5** (2026-12-16, agente): commit de unidad `a54bd36` (`feat(security): redirigir www al dominio canónico e iconos de app`, 6 archivos, 199 inserciones, sin trailers de IA), push `6e1e6c9..a54bd36` a `origin/main`; pre-commit y pre-push del SDD gate OK (`zona sensible cubierta por: canonical-host-www`). Deploy manual en Dokploy: deployment `UA7F5XIGqzmHlqoHAT2U8` `done` (21:40:59Z → 21:43:30Z, `errorMessage: null`, `description: Commit: a54bd369a1d55809cf0dde0d1dafa039f64b3d12`).
- **L6** (2026-12-16, agente): verificación en producción (`https://playnexstore.com`, 21:45Z):
  - `GET https://www.playnexstore.com/login?x=1` → `308`, `Location: https://playnexstore.com/login?x=1`, `x-correlation-id`/`x-request-id` presentes, una sola CSP `report-only` y HSTS `max-age=86400`.
  - `GET https://www.playnexstore.com/` → `308` → `https://playnexstore.com/`; `GET https://www.playnexstore.com/api/auth/google/start?intent=login` → `308` → `https://playnexstore.com/api/auth/google/start?intent=login`; siguiendo redirecciones `www/login?x=1` → `200` en `https://playnexstore.com/login?x=1` (1 redirect). Apex `/login` → `200` sin redirect; `/api/auth/google/start?intent=login` → `302` a Google con `redirect_uri=https%3A%2F%2Fplaynexstore.com%2Fapi%2Fauth%2Fgoogle%2Fcallback`.
  - `/login` emite `<link rel="icon" href="/favicon.ico?...ico" sizes="48x48" type="image/x-icon">`, `<link rel="icon" href="/icon.png?icon...png" sizes="512x512" type="image/png">` y `<link rel="apple-touch-icon" href="/apple-icon.png?apple-icon...png" sizes="180x180" type="image/png">`. `GET /icon.png` → `200 image/png` 101396 bytes (512×512, sin alpha); `GET /apple-icon.png` → `200 image/png` 15501 bytes (180×180, sin alpha); `GET /favicon.ico` → `200 image/x-icon`, sha256 `9105ad4d...d03e5` igual a `src/app/favicon.ico`.
  - Smoke: `/` 200, `/login` 200, `/soporte` 200, `/cuenta` 200, `/admin` 404 (puerta activa), `/api/orders` 405. `Estado: cerrada`.
- **L7** (2026-12-16, agente): `📚 Referencias cargadas: [test-infra, constitution-fases]`.
