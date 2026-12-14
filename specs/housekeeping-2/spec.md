# Spec — HOUSEKEEPING-2 (H1–H6)

> Worktree: `/root/proyectos/playnex-spec-hk2` · rama `spec/housekeeping-2` · base `51db9b5`
> Fecha: 2026-12-14
> Depende de: `specs/housekeeping-2/explore.md` (evidencia de blast radius y barrido)
> Diseño: `specs/housekeeping-2/design.md` · Tareas: `specs/housekeeping-2/tasks.md`

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/constitution-fases.mdc e3160314

## Problema

Seis deudas de higiene operativa acumuladas, todas verificadas en el repo:

1. **H1:** tests y scripts que invocan `dbmate` escriben `.cursor/skills/database/schema/schema.sql` (y potencialmente `db/schema.sql`) sin pedirlo, y los tests de migración comparten una BD de worktree (o usan nombres fijos globales como `playnex_google_migration_test`). Un `down/up` de test puede ensuciar el worktree o interferir entre corridas/worktrees. El recibo SDD no detecta si un gate modificó un esquema versionado.
2. **H2:** en un worktree fresco `npm run typecheck` (`npx tsc --noEmit`) falla porque faltan `next-env.d.ts` y `.next/types/routes.d.ts`; `npx next typegen` a su vez falla por el guard `assertPublicAppUrl` cuando no hay `NEXT_PUBLIC_APP_URL`. Hoy exige pasos manuales.
3. **H3:** `node scripts/audit-env.mjs --write` sobrescribe `docs/ops/env-produccion.md` y borra la sección manual “Variables de BUILD (Dokploy → Build Args)”; no hay test que detecte la pérdida.
4. **H4:** `tests/vemper/load-resilience.test.ts` tiene un flake por IDs de proveedor derivados de `slice(0,8)` del `orderId` (colisión de `external_order_id`) y una limpieza rota que deja filas huérfanas en 7 tablas por usar `providerOrderId` como si fuera `order_item_id` y borrar `order_items` antes de las subqueries.
5. **H5:** el gate `build` falló una vez esta semana al no poder descargar Sora desde Google Fonts. Hay que decidir si se aloja localmente con `next/font/local` (licencia, peso, CSP, reversibilidad).
6. **H6:** hay puntos donde un agente puede saltarse controles SDD (hooks, `SDD_SIZE_EXCEPTION`, recibo local, config editable). Se pide catálogo y propuestas, **sin implementar**.

## Alcance

### H1 — dbmate: BD efímera por sesión + sin dump de esquema + guardia en `sdd:verify`

- Barrido completo de tests/scripts que invocan `dbmate` (lista en `explore.md`). El arreglo es de **clase**, no solo para `tests/cuenta/migration-0010.test.ts` y `tests/acceso/google-migration-0021.test.ts`.
- Wrapper `scripts/dbmate.mjs`: en destino de test agrega el flag exacto `--no-dump-schema` (verificado en dbmate 2.39.0; existe también `DBMATE_NO_DUMP_SCHEMA`, se usará el flag explícito en argv). Los caminos que invocan `dbmate` directo (`scripts/verify-migrations.mjs`) también lo pasan. `scripts/pg-test-bootstrap.mjs` ya lo pasa (se mantiene).
- Helper de BD efímera por sesión en `scripts/pg-test-harness.mjs`:
  - Nombre derivado de la base de `DATABASE_URL_TEST` + sufijo único de sesión (pid/tiempo/random), p. ej. `playnex_spechk2_mig0010_u<8+ alnum>_test`, cumpliendo `PLAYNEX_TEST_DB_RE` (`/^playnex_(?:[a-z0-9]+_)*test$/`) y el límite de 63 bytes de PostgreSQL.
  - URL derivada con `withDatabaseName` (conserva credenciales/host/puerto/query).
  - Creación con `ensureTestDatabase` (misma verificación de cluster/loopback/rol existente) y bootstrap cuando el test lo necesita.
  - Drop seguro: solo nombres con marca efímera generada; nunca la base base del worktree; se ejecuta en `finally` de cada test que crea la BD. Reutiliza/extrae la lógica de `pg-test-db.mjs` sin romper sus guardas.
  - Aplicado a: `tests/cuenta/migration-0010.test.ts`, `tests/acceso/migration-0002.test.ts`, `tests/catalogo/migration-0003.test.ts`, `tests/checkout/migration-0004.test.ts`, `tests/antifraud/migration-0006.test.ts`, `tests/acceso/google-migration-0021.test.ts` (elimina `MIGRATION_DB` fijo global) y `tests/acceso/session.integration.test.ts`. `tests/support/google-test-db.ts` usa `pg-test-bootstrap.mjs` (con `--no-dump-schema`) y sus flujos no invocan `dbmate` directo; sus nombres fijos `playnex_google_*_test` pasan a derivar bases efímeras con sufijo único de sesión y sus suites las dropean al terminar (ver Enmienda 2026-12-14).
- Guardia general en `sdd:verify` (`verify-receipt.mjs`): snapshot de hash de contenido de los archivos de esquema versionados (`.cursor/skills/database/schema/schema.sql` y `db/schema.sql`, detectados desde git si se agregan más) antes de correr gates y comparación después de todos los gates. Si cambió contenido, desapareció o quedó distinto respecto del estado inicial, el verify sale rojo y **no** emite recibo, aunque los demás gates hayan pasado.

### H2 — Typegen garantizado antes de typecheck sin debilitar el guard

- Nuevo script `scripts/typecheck.mjs` + `npm run typecheck` en `package.json`; el gate `typecheck` del recibo pasa a invocar `npm run typecheck`.
- Secuencia: ejecutar `next typegen` (binario local de `node_modules/next`, sin depender de red de `npx`) y luego `tsc --noEmit`; propagar el exit code real de ambos.
- Variables: si `NEXT_PUBLIC_APP_URL` está ausente/vacía, inyectar en el subproceso de `typegen` un fallback público documentado (`https://playnexstore.com`) **solo** para esa invocación. Si la variable ya está definida (válida o inválida), **no** pisarla; un valor inválido/loopback debe seguir fallando por el guard. No se modifican `next.config.ts` ni `src/lib/email/app-url.ts`; `npm run build` sin `NEXT_PUBLIC_APP_URL` debe seguir fallando con `[app-url]`.
- Generar `next-env.d.ts` y `.next/types/**` antes de `tsc`; ambos ignorados por git.

### H3 — audit-env genera “Variables de BUILD” desde Dockerfile

- `scripts/audit-env.mjs` parsea `Dockerfile` (etapas `FROM ... AS <stage>`, al menos etapa `builder`) extrayendo `ARG` y `ENV` de build, con orden y deduplicación por variable, default observado (o “—” si no hay) y etapa.
- `renderMarkdown` siempre emite la sección `## Variables de BUILD (Dokploy → Build Args)` con tabla derivada del Dockerfile (variable, etapa, declaración, default, dónde se lee en el código cuando `audit()` la conoce). Si no hay variables de build, emite la sección con una frase explícita (“Sin variables ARG/ENV en la etapa builder”) en vez de omitirla.
- `node scripts/audit-env.mjs --write` produce el documento con esa sección (sin valores de `.env`; solo nombres/estados como hoy).
- Test `scripts/audit-env.test.mjs` (y script `test:audit-env` incluido en `test:unit`) que valida: parser con fixtures (ARG sin default, ARG con default, ENV, etapas), renderer con 0/1/N variables, y drift contra el repo real: el render del Dockerfile actual contiene `NEXT_PUBLIC_APP_URL` y `docs/ops/env-produccion.md` contiene la sección y todas las variables de build actuales. Si se borra la sección del doc, el test falla.

### H4 — load-resilience determinista

- `tests/vemper/load-resilience.test.ts`:
  - `fakeVemperStateful().createOrder` deja de recortar `req.orderId` a 8 caracteres para `id`/`code`; usa el `orderId` completo (o derivación inyectiva) para que dos pedidos distintos nunca generen el mismo `id` de proveedor. `external_order_id` sigue siendo `req.orderId`.
  - `seedOrder` devuelve un objeto con **todos** los IDs creados (`providerOrderId`, `orderItemId`, `orderId`, `variantId`, `productId`, `providerVariantId`) y cada fase (2 y 3) captura esos objetos.
  - Cada fase usa un `runTag`/prefijo único de corrida para sus `idempotency_key` y para **todas** las queries/asserts de la fase (no depende de filas viejas con `LIKE 'c8f2%'/'c8f3%'`); no se hace `DELETE ... LIKE` global de otros runs.
  - Limpieza única compartida, en transacción y en orden FK-safe usando los IDs exactos: `deliveries` → `provider_orders` → `order_items` → `orders` → `product_variants` → `products` → `provider_variants`; luego cuenta del proveedor (`provider_accounts`). Se ejecuta en `finally` aunque una aserción falle; también elimina `provider_variants` que hoy quedan huérfanos. Sin subqueries después de borrar la fila padre.
- Objetivo verificable: correr `node scripts/run-vemper-tests.mjs` deja 0 filas creadas por el test en las 7 tablas + `provider_accounts`; dos corridas seguidas sobre la misma BD pasan.

### H4b — `tests/checkout/create-order.test.ts`: aislamiento determinista del rail

- **Reproducción:** fallo intermitente observado una vez (`FX_RATE_MISSING pre-TX` recibió `PAYMENT_METHOD_DISABLED`) que pasó al repetir. Reproducir en bucle sobre la BD propia del worktree de apply (≥20 corridas), diagnosticar con evidencia (estado de `payment_methods`, escrituras commiteadas por tests, orden de guards en `createOrder`) y dejar constancia en el reporte.
- **Fix solo de aislamiento de tests** en `tests/checkout/create-order.test.ts`: el test de `FX_RATE_MISSING` prepara su propia precondición dentro de su transacción y la limpieza del test de concurrencia restaura `payment_methods.qr_bob.is_enabled = false` para no fugar estado entre corridas. No se cambian aserciones de negocio ni `src/features/checkout/**`.
- **STOP:** si el diagnóstico muestra una carrera real de producto (no derivada de estado persistido por tests), no se toca `src/**` y se reporta bloqueando la tarea.
- Verificación: 20/20 corridas verdes de `tests/checkout/create-order.test.ts` sobre BD propia, partiendo de `payment_methods.qr_bob.is_enabled=false`; `git diff -- src/features/checkout/**` vacío.

### H5 — Sora local con `next/font/local`

- Recomendación: **mover Sora a `next/font/local`** (justificación en `design.md`: build sin red, licencia OFL 1.1 verificada, ~25 KB para latin, CSP self-hosted igual, reversibilidad alta).
- `src/app/layout.tsx`: reemplazar `import { Sora } from "next/font/google"` por `import localFont from "next/font/local"` con `src` al woff2 local, `variable: "--font-sora"`, `display: "swap"` (mismo nombre de variable CSS; sin cambios de estilos).
- Versionar en `src/app/fonts/`: `sora-latin.woff2` (subset latin, ~25,240 B, coherente con `subsets: ["latin"]` actual) y `OFL.txt` (SIL Open Font License 1.1 + copyright de The Sora Project Authors). No se agregan dependencias npm ni archivos en `public/`.
- El build deja de solicitar `fonts.googleapis.com`/`fonts.gstatic.com`; el CSS generado referencia solo fuentes self-hosted de Next. La CSP futura puede quedar en `font-src 'self'` sin dominios de Google.

### H6 — Higiene y bypasses SDD (solo propuesta)

- Mantener en `explore.md` el catálogo de vectores (mínimo: `--no-verify`, hooks desinstalados/`core.hooksPath`, `SDD_SIZE_EXCEPTION`, config SDD editable, recibo local forjable, `readproof` ausente/atestación, mutación post-check de gates, ausencia de CI autoritativo).
- Documentar en `design.md` propuestas priorizadas P1–P5 con beneficio/costo y qué **no** se implementa ahora.
- **No** se modifican hooks, `sdd-gate.mjs`, `check-receipt.mjs`, `read-proof.mjs` ni `SDD_SIZE_EXCEPTION` en este ciclo.

### Fuera de alcance

- Grants de `playnex_app_prod` y default privileges (auditoría aparte contra producción).
- Cualquier cambio de migraciones (`db/migrations/**`) o del esquema versionado (`schema.sql`).
- Cambios en `src/**` ajenos a H5 (`layout.tsx` + fuentes), y cambios en `tests/**` ajenos a H1/H4.
- Implementar las guardias propuestas en H6.
- Tocar ElayBet, `pg-prod`, Dokploy/VPS, contenedores/`playnex-pg-test`, o detener/reiniciar procesos.

## Criterios de aceptación

### H1

- **AC-H1.1** `dbmate --help` en la máquina de apply confirma `--no-dump-schema` (versión 2.39.0). `buildDbmateSpawnSpec` en modo test incluye exactamente `--no-dump-schema` en `args` antes del comando (`up`/`down`); test unitario en `scripts/dbmate.test.mjs` lo afirma y otro test verifica que `scripts/verify-migrations.mjs` pasa el flag en su invocación directa. `pg-test-bootstrap.mjs` conserva el flag.
- **AC-H1.2** Existe helper de BD efímera en `scripts/pg-test-harness.mjs` con tests unitarios en `scripts/pg-test-harness.test.mjs`: nombre derivado de la base de `DATABASE_URL_TEST` + label + sufijo único; cumple `PLAYNEX_TEST_DB_RE`; ≠ base original; dos sufijos distintos dan nombres distintos; DSN resultante conserva usuario, password, host, puerto y query; rechaza base prod/QA/no-test; límite ≤63 bytes; el drop helper rechaza nombres sin marca efímera o iguales a la base base.
- **AC-H1.3** Todos los tests que invocan `dbmate` para DDL usan la BD efímera y la dropean en `finally`: `tests/cuenta/migration-0010.test.ts`, `tests/acceso/migration-0002.test.ts`, `tests/catalogo/migration-0003.test.ts`, `tests/checkout/migration-0004.test.ts`, `tests/antifraud/migration-0006.test.ts`, `tests/acceso/google-migration-0021.test.ts` (sin constante `MIGRATION_DB` fija) y `tests/acceso/session.integration.test.ts`. Correr cada suite deja la lista de `pg_database` igual a antes (sin bases efímeras huérfanas) y el hash de ambos `schema.sql` igual a `6eb15bf0…` (`git diff --exit-code` sobre esos archivos).
- **AC-H1.4** `node .cursor/scripts/sdd/verify-receipt.mjs` toma snapshot de hashes de `.cursor/skills/database/schema/schema.sql` y `db/schema.sql` antes de los gates y los compara al terminar todos: si un gate (verde) modifica el contenido de cualquiera, el verify termina con exit distinto de 0, no escribe `.sdd/receipt.json` y nombra el archivo cambiado. Test en `.cursor/scripts/sdd/receipt.test.mjs` con repo temporal y gate que modifica un archivo de esquema; también prueba el caso feliz (sin cambio → recibo emitido).
- **AC-H1.5** `npm run sdd:verify` termina verde con la guardia nueva activa y el worktree limpio; no se modifican archivos de `db/migrations/**` ni de `src/**` por H1.
- **AC-H1.6** `tests/support/google-test-db.ts` no crea bases con nombres fijos globales: cada llamada usa el helper de BD efímera con label lógico derivado del nombre (`google_flows`, `google_registration`, `google_unlink`, `google_recovery`) y sufijo único de sesión; dos corridas/worktrees con la misma `DATABASE_URL_TEST` producen nombres distintos y ninguno es `playnex_google_*_test` literal. Las suites de flujo Google (3 en `tests/acceso/google-auth*.integration.test.ts` y `tests/cuenta/google-recovery.integration.test.ts`) dropean su base efímera al terminar (`after`/`finally`), dejando `pg_database` igual que antes. Evidencia registrada: ningún test de flujo Google invoca `dbmate` directo; solo `tests/acceso/google-migration-0021.test.ts` invoca `scripts/dbmate.mjs` (ya cubierto por AC-H1.1/AC-H1.3) y los flujos pasan por `pg-test-bootstrap.mjs --no-dump-schema`, por lo que no reescriben `schema.sql`.

### H2

- **AC-H2.1** En un worktree fresco sin `next-env.d.ts`, sin `.next/` y con `NEXT_PUBLIC_APP_URL` ausente, `npm run typecheck` termina 0, genera `next-env.d.ts` y `.next/types/routes.d.ts`, y no deja archivos trackeables modificados (`git status` sin nuevos/modificados no ignorados).
- **AC-H2.2** `scripts/typecheck.mjs` solo inyecta el fallback cuando `NEXT_PUBLIC_APP_URL` está ausente o vacía; si está definida, pasa el valor tal cual. Test unitario en `scripts/typecheck.test.mjs` cubre ambos casos y que un valor inválido/loopback no se reemplaza. `next.config.ts` y `src/lib/email/app-url.ts` no tienen cambios en el diff.
- **AC-H2.3** El guard sigue fail-closed: con `NEXT_PUBLIC_APP_URL` sin definir, `npx next typegen` directo (sin wrapper) sigue saliendo ≠0 con `[app-url]` y `npm run build` sigue falliendo por el mismo guard; `npm run build` con una URL pública válida sale 0.
- **AC-H2.4** `.cursor/sdd.receipt.json` usa `npm run typecheck` como comando del gate `typecheck`; `npm run sdd:verify` verde en worktree fresco sin exportar variables a mano.

### H3

- **AC-H3.1** `scripts/audit-env.mjs` exporta y usa un parser de `Dockerfile` que devuelve las variables `ARG`/`ENV` de la etapa `builder` (orden del archivo, deduplicadas, con etapa y default/null); tests con fixtures cubren `ARG` sin default (`NEXT_PUBLIC_APP_URL`), `ARG` con default, `ENV` con y sin referencia a `ARG`, múltiples etapas y ausencia de variables.
- **AC-H3.2** `renderMarkdown` emite siempre `## Variables de BUILD (Dokploy → Build Args)` y la tabla con todas las variables de build; el caso 0 variables mantiene la sección con texto explícito. Test unitario en `scripts/audit-env.test.mjs`; `npm run test:unit` ejecuta `test:audit-env`.
- **AC-H3.3** `node scripts/audit-env.mjs --write` genera `docs/ops/env-produccion.md` con la sección y `NEXT_PUBLIC_APP_URL` en la tabla (sin valores de `.env`). Un test que compara el Dockerfile real contra `docs/ops/env-produccion.md` falla si se elimina la sección o falta una variable de build; pasa con el doc regenerado.

### H4

- **AC-H4.1** En `tests/vemper/load-resilience.test.ts`, los `id`/`code` generados por el fake de Vemper usan un valor inyectivo respecto de `orderId` (sin `slice(0,8)`); el test lo cubre con dos pedidos de prefijo UUID idéntico y verifica que sus `external_order_id`/ids no colisionan. No queda ningún `slice(0, 8)` en la construcción del id/code del fake.
- **AC-H4.2** `seedOrder` devuelve todos los IDs creados; la limpieza de fases 2/3 borra por IDs exactos en orden FK-safe (`deliveries` → `provider_orders` → `order_items` → `orders` → `product_variants` → `products` → `provider_variants` → `provider_accounts`), dentro de una transacción y en `finally`. No queda ninguna subquery a `order_items` después de borrar `order_items`, ni `DELETE ... WHERE idempotency_key LIKE 'c8f2%'/'c8f3%'` que toque runs ajenos/previos; las queries de cada fase filtran por el prefijo/tag único de su corrida.
- **AC-H4.3** Correr `node scripts/run-vemper-tests.mjs` dos veces seguidas contra una BD con restos previos pasa en ambas; al terminar, las filas creadas por el archivo en `provider_orders`, `order_items`, `deliveries`, `orders`, `product_variants`, `products`, `provider_variants` y `provider_accounts` (proveedor `vemper`) dan 0 por los IDs del run (o 0 total si la BD estaba limpia). No se dejan filas huérfanas.

### H5

- **AC-H5.1** `src/app/layout.tsx` importa `next/font/local` y ya no contiene `next/font/google`; la configuración conserva `variable: "--font-sora"` y `display: "swap"`, y `src/app/fonts/sora-latin.woff2` existe (tamaño esperado ≈25,240 B; hash SHA-256 registrado en el reporte de verify).
- **AC-H5.2** `src/app/fonts/OFL.txt` está versionado y contiene `SIL Open Font License, Version 1.1` y `Copyright 2019 The Sora Project Authors`; la licencia fue verificada contra `google/fonts/ofl/sora/OFL.txt` (documentado en `explore.md`).
- **AC-H5.3** Con red disponible, `NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run build` sale 0 y el CSS/HTML generado referencia las fuentes locales de `/_next/static/media/` sin URLs a `fonts.googleapis.com` o `fonts.gstatic.com`; `rg "fonts\.googleapis\.com|fonts\.gstatic\.com" src` no devuelve coincidencias. El gate de Lenguaje visual de `sdd-verify` se corre sobre una página representativa y compara tipografía/legibilidad contra el estado anterior.
- **AC-H5.4** No se agregan dependencias en `package.json`/`package-lock.json`; la CSP actual no requiere dominios nuevos y el diseño documenta que una CSP futura con `font-src 'self'` alcanza.
- **AC-H5.5** Se versiona únicamente `src/app/fonts/sora-latin.woff2` + `src/app/fonts/OFL.txt` (sin `latin-ext` ni segundo woff2). Un build con proxy inválido (`NEXT_PUBLIC_APP_URL=https://playnexstore.com HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 npm run build`) sale 0 y no hay tráfico saliente a `fonts.googleapis.com`/`fonts.gstatic.com`; el CSS generado conserva Sora con pesos 400/600/700 cubiertos por `weight: "400 700"` y URLs `/_next/static/media/`.

### H4b

- **AC-H4B.1** El fallo intermitente de `tests/checkout/create-order.test.ts` se reproduce en bucle (≥20 corridas sobre la BD propia) con evidencia de estado (`payment_methods.qr_bob.is_enabled=true` persistido tras la corrida previa) y se diagnostica como fuga de aislamiento de test, no como carrera de producto.
- **AC-H4B.2** Con el fix, 20/20 corridas de `tests/checkout/create-order.test.ts` pasan partiendo de `payment_methods.qr_bob.is_enabled=false` y tras la suite el estado de `payment_methods` no quedó mutado por el test; `src/features/checkout/**` y las aserciones de negocio quedan sin cambios.

### H6

- **AC-H6.1** `explore.md` contiene el catálogo de bypasses con los 8 vectores enumerados y `design.md` contiene P1–P5 (beneficio, costo, qué no se implementa). El diff de H6 no toca `.cursor/githooks/**`, `.cursor/scripts/sdd/sdd-gate.mjs`, `.cursor/scripts/sdd/check-receipt.mjs` ni `.cursor/scripts/sdd/read-proof.mjs` (solo `specs/housekeeping-2/**`).

## Enmienda 2026-12-14

Alcance ajustado antes de `sdd-apply` (autorizada re-aprobación solo de este spec):

- **(a) H1 incluye Google flows:** `tests/support/google-test-db.ts` deja de usar nombres fijos `playnex_google_*_test`; deriva bases efímeras con sufijo único de sesión usando el helper de `scripts/pg-test-harness.mjs` (label lógico: `google_flows`, `google_registration`, `google_unlink`, `google_recovery`; `EPHEMERAL_DB_LABEL_RE` admite `[a-z0-9_]{1,24}` iniciando alfanumérico para cubrir labels >12). Cuatro suites de flujo (`tests/acceso/google-auth*.integration.test.ts`, `tests/cuenta/google-recovery.integration.test.ts`) dropean su base en `after`. Evidencia de barrido: ningún test de flujo Google ejecuta `dbmate` directo; usan `pg-test-bootstrap.mjs --no-dump-schema`. Único test Google que usa dbmate es `google-migration-0021.test.ts` vía wrapper `scripts/dbmate.mjs` y pasa a BD efímera propia (AC-H1.1/AC-H1.3/AC-H1.6).
- **(b) H4b `create-order`:** el fallo único `FX_RATE_MISSING pre-TX` → `PAYMENT_METHOD_DISABLED` se reproduce en bucle (≥20 corridas) sobre `playnex_applyhk2_test`; se diagnostica y arregla solo como aislamiento de test en `tests/checkout/create-order.test.ts` (AC-H4B.1/AC-H4B.2). Si fuera carrera de producto: STOP y sin tocar `src/**`.
- **(c) H5 decidido:** se versiona únicamente `src/app/fonts/sora-latin.woff2` + `src/app/fonts/OFL.txt` con `next/font/local` y `weight: "400 700"` (cubre 400/600/700), sin `latin-ext`. Se verifica build verde con proxy inválido y ausencia de requests a Google Fonts (AC-H5.5).
- **(d) H6 no se implementa:** queda solo documental en `explore.md`/`design.md` (catálogo de vectores y propuestas P1–P5); cero cambios en hooks, `sdd-gate.mjs`, `check-receipt.mjs`, `read-proof.mjs` ni `SDD_SIZE_EXCEPTION`.

Paths adicionales habilitados por esta enmienda: `tests/support/google-test-db.ts`, `tests/checkout/create-order.test.ts`, `tests/acceso/google-auth.integration.test.ts`, `tests/acceso/google-auth-registration.integration.test.ts`, `tests/acceso/google-auth-unlink.integration.test.ts`, `tests/cuenta/google-recovery.integration.test.ts`.

## Paths en scope

- specs/housekeeping-2/explore.md
- specs/housekeeping-2/spec.md
- specs/housekeeping-2/design.md
- specs/housekeeping-2/tasks.md
- scripts/dbmate.mjs
- scripts/dbmate.test.mjs
- scripts/dbmate-guards.test.mjs
- scripts/pg-test-harness.mjs
- scripts/pg-test-harness.test.mjs
- scripts/pg-test-bootstrap.mjs
- scripts/pg-test-db.mjs
- scripts/verify-migrations.mjs
- tests/cuenta/migration-0010.test.ts
- tests/acceso/migration-0002.test.ts
- tests/catalogo/migration-0003.test.ts
- tests/checkout/migration-0004.test.ts
- tests/antifraud/migration-0006.test.ts
- tests/acceso/google-migration-0021.test.ts
- tests/acceso/session.integration.test.ts
- tests/support/google-test-db.ts
- tests/support/google-auth-fixtures.ts
- tests/acceso/google-auth.integration.test.ts
- tests/acceso/google-auth-registration.integration.test.ts
- tests/acceso/google-auth-unlink.integration.test.ts
- tests/cuenta/google-recovery.integration.test.ts
- tests/checkout/create-order.test.ts
- .cursor/scripts/sdd/verify-receipt.mjs
- .cursor/scripts/sdd/receipt.test.mjs
- scripts/typecheck.mjs
- scripts/typecheck.test.mjs
- package.json
- .cursor/sdd.receipt.json
- scripts/audit-env.mjs
- scripts/audit-env.test.mjs
- docs/ops/env-produccion.md
- tests/vemper/load-resilience.test.ts
- src/app/layout.tsx
- src/app/fonts/**
- src/app/globals.css

> Nota: `scripts/run-cuenta-tests.mjs` / `scripts/run-catalogo-tests.mjs` y `tests/support/google-auth-fixtures.ts` solo se tocan si hace falta actualizar comentarios; si se tocan, se agregan a este bloque antes de commitear (el gate exige cobertura por glob). `src/app/globals.css` solo se toca si el cambio de fuente lo requiere (previsto: no tocarlo).

## Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Drop accidental de una BD no efímera | Nombre con marca efímera validada + comprobación de que ≠ base de `DATABASE_URL_TEST` + reutilizar guardas de `pg-test-db.mjs`; tests unitarios del guard. |
| Tests de migración dependen de estado de BD compartida | Cada test parte de su BD efímera bootstrapeada con `pg-test-bootstrap.mjs` (tasa FX incluida) y la dropea; no cambia el orden de aserciones de negocio. |
| Guard de esquema rompe commits legítimos | Compara **contenido** (hash) no mtime; solo mira archivos versionados canónicos; si un script legítimo necesita regenerar schema, se hace fuera del recibo y se commitea como cambio explícito. |
| Fallback de URL filtra a producción | El fallback se inyecta solo en el subproceso `next typegen` cuando la variable falta; nunca se escribe a archivo; el valor definido por el usuario no se pisa; `next build` sigue fail-closed. |
| Fuente local cambia glifos/visual | Se mantiene `variable`, `display` y subset latin actual; gate visual en verify. Si se requiere latin-ext, queda documentado como deuda con solución separada. |
| Test H3 acopla doc manual | El doc pasa a ser generado; el test valida drift Dockerfile↔doc y no lee `.env` (solo render/estructura). |

Aprobado por dev: 2026-12-14 sha256:3b6069e2bc7f
