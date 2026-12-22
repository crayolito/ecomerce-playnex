# admin-config-submenu-y-listas-bloqueo — submenú de Configuración, listas de bloqueo editables y aclaración de moneda en umbrales

Objetivo: ordenar la navegación de Configuración en el sidebar admin (un solo ítem con submenú Antifraude/Pagos), permitir gestionar desde `/admin/configuracion/antifraude` las listas de IPs bloqueadas y dominios desechables (las actions ya existen, faltaba la UI) y aclarar en la ayuda de los umbrales que los pedidos en USD se convierten a Bs con la tasa congelada.

Paths: src/features/admin/components/**, src/features/admin/lib/**, src/app/(admin)/admin/configuracion/**, tests/admin/**, odd/tasks/admin-config-submenu-y-listas-bloqueo.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-22 sha256:41c3e7bad5bc (sellado por agente; dev dijo: "Submenú + pantalla de listas bloqueadas (con doc ODD) + texto de ayuda de moneda")

## Specs

### S1 — Submenú desplegable «Configuración» en el sidebar admin

Pedido textual: «esos 3 me dijeron podes ahcerlo mejro una ves presion configaurion se despleige un pequelo menu de esas 2 opcion es muy dereini condigao de anrigu o pago que se farua o o pagos sabes a que me refiero ?». Selección del dev en la consulta de alcance: «Submenú + pantalla de listas bloqueadas (con doc ODD) + texto de ayuda de moneda».

- En `admin-sidebar.tsx`, «Configuración» deja de convivir con 2 ítems planos: queda como ítem con link a `/admin/configuracion` + botón de despliegue (chevron del set existente, sin emoji) accesible (`type="button"`, `aria-expanded`, `aria-controls`, `aria-label`), que muestra/oculta un submenú con 2 hijos: **Antifraude** (`/admin/configuracion/antifraude`, `AdminShieldIcon`) y **Pagos** (`/admin/configuracion/pagos`, `AdminPaymentsIcon`).
- El submenú se abre automáticamente al estar en `/admin/configuracion` o en cualquiera de sus subrutas; el botón permite colapsarlo/abrirlo. En el drawer móvil el toggle NO cierra el drawer; los links de los hijos sí usan `onNavigate`.
- `sectionTitleForPath` no cambia su resultado: `/admin` → «Dashboard», `/admin/configuracion` → «Configuración», `/admin/configuracion/antifraude` → «Configuración de antifraude», `/admin/configuracion/pagos` → «Configuración de pagos».
- Solo se resalta (clase activa + `aria-current="page"`) el ítem de la ruta actual: el padre no se marca activo cuando la ruta es de un hijo.
- Se conservan los literales que los tests existentes exigen en el source: `href: "/admin/configuracion/antifraude"`, `href: "/admin/configuracion/pagos"`, `AdminShieldIcon`, `AdminPaymentsIcon`, `AdminChevronDownIcon` y `? "bg-bg text-action-text"`.

### S2 — Listas de IPs bloqueadas y dominios desechables editables desde antifraude

Pedido textual: «deone sta la lsita para agregaAR?» (sobre «Bloquear IPs de la lista») y «este igual» (sobre «Bloquear emails desechables de la lista»).

- Debajo del formulario de los 25 campos de `/admin/configuracion/antifraude` se muestran dos secciones: **IPs bloqueadas** y **Dominios de email desechables**, con listado (más reciente primero), alta (valor + motivo opcional) y baja («Quitar»).
- La UI consume las Server Actions admin ya existentes (`listFraudBlockedListsAction`, `addFraudBlockedIpAction`, `removeFraudBlockedIpAction`, `addFraudBlockedDomainAction`, `removeFraudBlockedDomainAction`). No cambian backend, esquema, validaciones Zod, authz, rate limit ni `audit_log`.
- La lectura inicial se hace en el Server Component (`listBlockedLists`) y se pasa como snapshot inicial; si esa lectura falla, la sección muestra error con botón **Reintentar** sin tumbar el resto de la página (el formulario de settings sigue vivo).
- Estados: vacío por primer uso diferenciado («No hay IPs bloqueadas todavía.» / «No hay dominios bloqueados todavía.»), error de acción inline (mensaje legible por `code`/`fields`, nunca el `code` crudo; `correlationId` solo para fallos inesperados), éxito con toast, botones deshabilitados mientras hay una acción en curso (anti doble submit), contador de entradas con `aria-live="polite"`.
- Accesibilidad: `<label>` real + ayuda enlazada con `aria-describedby` en cada input; alertas con `role="alert"` (vía `ConfigAlert`); foco visible con las clases `ADMIN_*_CLASS` existentes.
- La copy aclara que agregar a la lista no bloquea por sí solo: eso lo deciden los interruptores «Bloquear IPs de la lista» y «Bloquear emails desechables de la lista»; un pedido pagado desde esa IP o dominio queda retenido igual.
- Límite conocido del backend existente: `listBlockedIps`/`listBlockedDomains` traen hasta 100 entradas (`ORDER BY created_at DESC`). La UI lo declara cuando la lista llega al tope; no se cambia el contrato en esta feature.

### S3 — Ayuda de moneda en los umbrales de monto

Pedido textual: «que sepa tenemo 2 tipos de valor umbral … solo hay en Bolvianos y en Dolares en al tien que recmeodno ?»; selección del dev: «… + texto de ayuda de moneda».

- Las ayudas de «Umbral de alto valor (Bs)» y «Umbral de revisión manual (Bs)» en `fraud-settings-fields.ts` aclaran que los pedidos en dólares se convierten a bolivianos con la tasa de cambio congelada al momento de la compra (la conversión real que hace `assessOrder`).
- La descripción del bloque «Umbrales de monto y decisión» en la vista lo resume del mismo modo.
- No cambian columnas, keys, tipos, rangos, validaciones ni contrato de `fraud_settings`; se cumplen los asserts de contrato de S10 (ayuda 60–600 caracteres, con «Rango:» y «Ejemplo:», sin nombres técnicos ni guion bajo).

### S4 — Pruebas y regresión

- Tests nuevos en `tests/admin/` para el submenú (render + estáticos), las listas bloqueadas (render + estáticos) y la aclaración de moneda.
- Ajustes declarados: `tests/admin/fraud-settings-ui.test.ts` sigue exigiendo los 25 campos, grupos y ayudas válidas; se agrega la aserción de la aclaración USD. `tests/admin/admin-ux-shell.test.ts` suma `sectionTitleForPath("/admin/configuracion/antifraude")` y `/admin/configuracion`. Ningún assert existente se relaja.
- Verificación: tests focalizados, `npm run typecheck`, `npm run lint`, `npm run sdd:arch` y `npm run sdd:verify` en la BD de test aislada.
- Riesgo: none — UI admin y lectura/CRUD sobre actions existentes con authz/rate limit/audit intactos; sin cambios de contrato, BD, auth ni pagos.

## Tasks

- [x] T1 · Crear doc ODD, espejo Engram y aprobación sellada por `sdd-gate`.
- [x] T2 · Tests RED: submenú de sidebar, listas de bloqueo en antifraude y ayuda de moneda.
- [x] T3 · S1: implementar el submenú desplegable en `admin-sidebar.tsx`.
- [x] T4 · S2/S3: implementar `AdminFraudBlockedLists` + page antifraude + ayudas de moneda.
- [x] T5 · Correr tests focalizados, typecheck, lint y arch.
- [x] T6 · `npm run sdd:verify`, recibo en el Log y cierre.

## Log

- L1 — Pedido original del dev (verbatim): «Me dijeron a nivel administrativo los sigueinte cambios - [DOM `/admin/configuracion`] »Configuración« - [DOM `/admin/configuracion/antifraude`] »Configuración de antifraude« - [DOM `/admin/configuracion/pagos`] »Configuración de pagos« esos 3 me dijeron podes ahcerlo mejro una ves presion configaurion se despleige un pequelo menu de esas 2 opcion es muy dereini condigao de anrigu o pago que se farua o o pagos sabes a que me refiero ? - [DOM `highValueThresholdBob` / `manualReviewThresholdBob`] que sepa tenemo 2 tipos de valor umbral … solo hay en Bolvianos y en Dolares en al tien que recmeodno ? - [DOM `scoreDelayAt`] - [DOM switch bloqueo IP] - [DOM »Bloquear IPs de la lista«] deone sta la lsita para agregaAR? [DOM »Bloquear emails desechables de la lista«] este igual - [DOM switch] esto lo ahace al ascar la ip publica al registor del usauro nove ? cualuda uda emma avisas breve aclara dudas si se peud ehace ro no». Respuesta de aclaración + consulta de alcance; el dev seleccionó: «Submenú + pantalla de listas bloqueadas (con doc ODD) + texto de ayuda de moneda».

- **L2 — Implementación y verificación focal (2026-12-22):** RED observado en `tests/admin/admin-config-submenu.test.ts` (sin `aria-expanded` ni `AdminChevronDownIcon`), `tests/admin/fraud-blocked-lists-ui.test.ts` (módulo ausente) y `tests/admin/fraud-settings-ui.test.ts` (ayuda sin mención de dólares/tasa congelada). GREEN: sidebar con grupo desplegable «Configuración» (hijo activo solo en su ruta, padre activo solo en `/admin/configuracion`, toggles con estado derivado por ruta sin `useEffect`), `AdminFraudBlockedLists` con alta/baja/motivo, estados vacío/error/retry/toast y `useTransition`, page antifraude con `Promise.all` de `getFraudSettings` + `listBlockedLists`, y ayudas de umbrales con conversión USD→Bs por tasa congelada. Tests focales 21/21; `typecheck`, `lint` (0 errores), `arch` verdes.

- **L3 — Verificación SDD y commit de unidad (2026-12-22):** `env -u NODE_ENV -u CLOUDINARY_CLOUD_NAME NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_admincfg_verify_test npm run sdd:verify` → exit 0, **26/26** gates (`sensible: true`), árbol `19b0cecb8cdd9fc6332c0e27477fa54891362000`, head `82a71e0d50769f0b437caace38b30084c878116b`. Commit de unidad `2c368c1` (857 líneas stageadas > guía de 400: no se partió porque el submenú, la UI de listas y la ayuda de moneda son el mismo cambio de superficie de configuración admin pedido en una sola unidad y comparten doc ODD/tests; las `rules` de UI admin y los tests nuevos explican el volumen). Corridas previas fallaron solo por flakes ajenos preexistentes que pasaron solos en la corrida final: `sanitize-perf` p95 (CPU), orden de mensajes de chat por empate de timestamp, `vemper/load-resilience` breaker y `ops/provider-burst` (timing). Recibo:

=== RECIBO SDD ===
tree 19b0cecb8cdd9fc6332c0e27477fa54891362000
head 82a71e0d50769f0b437caace38b30084c878116b
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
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
==================

- **L4 — Merge a `main` (2026-12-22, UTC):** merge `--no-ff --no-commit` de `feat/admin-config-submenu-y-listas-bloqueo` sobre `main` al día (`82a71e0`) con el doc en `Estado: abierta` (el gate de pre-commit rechaza un doc cerrado en el árbol del merge; el cierre va después en `main`, igual que las features previas). `env -u NODE_ENV -u CLOUDINARY_CLOUD_NAME NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_admincfg_merge_v4_test npm run sdd:verify` → exit 0, **26/26** gates (`sensible: true`), recibo `tree 3a99783de2ea33013d565c7bd4675d045a9d864a`, `head 82a71e0d50769f0b437caace38b30084c878116b`. Commit de merge `334411e`. Corridas previas del verify en el merge cayeron por flakes ajenos preexistentes (`email-templates-data` conflicto de versión, orden de mensajes de chat empate de timestamp) que pasaron en la corrida verde siguiente. El push y el deploy se hicieron al volver la red (18:46 UTC, ver L5).

- **L5 — Push y deploy a producción (2026-12-22, 18:46–18:50 UTC):** al volver la conectividad, `git fetch origin` (origin/main seguía en `82a71e0`) y `git push origin main` → `82a71e0..8d370f0  main -> main`, gate pre-push verde («zona sensible cubierta por: cerradas, commiteadas mientras estaban abiertas: admin-config-submenu-y-listas-bloqueo»). Dokploy no tomó autoDeploy en ~40 s; se disparó `application-deploy` una vez sobre `web` (`BkJWAT5796PoXLsaCUlX2`): deployment `ej_C-9RuvZ_eO8uMW2z5C` → `done` (`errorMessage: null`, 18:46:06Z → 18:50:43Z, `description: Commit: 8d370f0ced379f767b2c768df4892370ffb952ff`). Smoke post-deploy: `GET /` 200, `/login` 200, `/soporte` 200; `/admin`, `/admin/configuracion`, `/admin/configuracion/antifraude` y `/admin/configuracion/pagos` → 404 (puerta activa sin cookie); `POST /api/internal/jobs/email-tick` sin bearer → 401 `application/problem+json`. Sin migraciones ni cambios de variables. `Estado: cerrada`.
