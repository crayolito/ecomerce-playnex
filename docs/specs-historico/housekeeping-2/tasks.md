# Tasks — HOUSEKEEPING-2 (H1–H6)

> Plan de implementación para una sesión posterior de `sdd-apply`. **Este ciclo no ejecuta apply**:
> solo se crean `specs/housekeeping-2/{explore,spec,design,tasks}.md` y se sella `spec.md`.
> Orden recomendado: H1 → H2 → H3 → H4 → H5 → verificación → H6 solo reporte.
> Restricciones vigentes: worktree `/root/proyectos/playnex-spec-hk2`, rama `spec/housekeeping-2`, BD
> `playnex_spechk2_test` (`DATABASE_URL_TEST` exportada y reflejada en `reports/mutation/local-pg.env`),
> sin `--no-verify`, sin restore/reset/clean/stash/rebase/merge/push a main, sin tocar contenedores.
>
> **Apply (Enmienda 2026-12-14):** worktree `/root/proyectos/playnex-apply-hk2`, rama `feat/housekeeping-2`
> desde `origin/main` (`51db9b5`), BD `playnex_applyhk2_test` en `127.0.0.1:5433` reflejada en
> `reports/mutation/local-pg.env`; sin deploy/merge a main/push; commits sin trailers de IA. Incluye
> H1-T13 (Google flows), H4b-T1..T3 (create-order), H5-T5 (evidencia sin red) y H6 sin implementación.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/constitution-fases.mdc e3160314

## Grupo H1 — dbmate, BD efímera y guardia de esquemas (~12 tareas)

- [ ] **H1-T1** Agregar `noDumpSchema` a `buildDbmateSpawnSpec` en `scripts/dbmate.mjs` (flag exacto `--no-dump-schema` antes del comando, sin duplicar) y pasarlo en `main()` cuando `policy.mode === "test"`. Mantener `mode:"ops"` sin cambios. Tests en `scripts/dbmate.test.mjs`: argv con flag en test, sin flag en ops, quoting con espacios intacto.
- [ ] **H1-T2** Agregar `--no-dump-schema` al spawn directo de `scripts/verify-migrations.mjs` (`runDbmate` con `migrationsDir`, líneas 150-176); conservar `shell:false` con argv separado si no rompe nada. Verificar que `scripts/pg-test-bootstrap.mjs` mantiene su flag.
- [ ] **H1-T3** En `scripts/pg-test-harness.mjs` implementar: `EPHEMERAL_DB_SUFFIX_RE`, `EPHEMERAL_DB_LABEL_RE`, `deriveEphemeralTestDatabaseName`, `isEphemeralTestDbName`, `ephemeralTestDatabaseUrl`, `createEphemeralTestDatabase` (crea con `ensureTestDatabase`, bootstrap por default vía `pg-test-bootstrap.mjs`, devuelve `{name,url,created,bootstrapped}`), `dropEphemeralTestDatabase` (solo nombres efímeros, nunca base base; verifica `cluster_name`; termina backends y `DROP DATABASE IF EXISTS` con identificador validado; cierra cliente). Reusar/extraer lógica de `scripts/pg-test-db.mjs` sin cambiar su CLI/`assertDroppable`.
- [ ] **H1-T4** Tests unitarios en `scripts/pg-test-harness.test.mjs`: derivación nombre/sufijo, regex, ≤63 bytes, labels inválidos, URL conserva credenciales/host/puerto/query, rechazo prod/QA, `isEphemeralTestDbName` positivo/negativo, guards de drop sin conexión. Test gated opcional: create+drop real y verificar desaparición de `pg_database`.
- [ ] **H1-T5** Migrar `tests/cuenta/migration-0010.test.ts` a BD efímera (`label: "mig0010"`) con drop en `finally`; conservar asserts y saltos gated.
- [ ] **H1-T6** Migrar `tests/acceso/migration-0002.test.ts` (`mig0002`) y `tests/antifraud/migration-0006.test.ts` (`mig0006`) a BD efímera con drop en `finally`; mantener los `withSslDisable` o usar el query preservado.
- [ ] **H1-T7** Migrar `tests/catalogo/migration-0003.test.ts` (`mig0003`) y `tests/checkout/migration-0004.test.ts` (`mig0004`) a BD efímera con bootstrap default (tasa FX) y drop en `finally` cerrando `pg.Pool` primero.
- [ ] **H1-T8** Migrar `tests/acceso/google-migration-0021.test.ts`: quitar `MIGRATION_DB` fijo y `migrationDbUrl()`, usar `createEphemeralTestDatabase("google0021")`, reemplazar el assert de nombre fijo por guard efímero, cerrar `pg.Client` y dropear la BD en `finally` (cubre todos los caminos de error/rollback).
- [ ] **H1-T9** Migrar `tests/acceso/session.integration.test.ts` a BD efímera (`label: "session"`): crear/bootstrap, pool, `dbmate up`, asserts, `finally` pool.end + drop.
- [ ] **H1-T10** En `.cursor/scripts/sdd/verify-receipt.mjs` agregar snapshot de contenido SHA-256 de `.cursor/skills/database/schema/schema.sql` y `db/schema.sql` antes de los gates y comparación obligatoria después de todos los gates (incluso si uno falla). Si cambió/desapareció: mensaje claro con path/hash, exit 1, sin escribir `.sdd/receipt.json`. No restaurar archivos automáticamente.
- [ ] **H1-T11** Tests en `.cursor/scripts/sdd/receipt.test.mjs`: repo temporal con schemas versionados; gate verde que modifica `schema.sql` → verify rojo sin recibo y nombre en salida; gate verde que borra `db/schema.sql` → rojo; caso feliz sin cambios → recibo. No debilitar tests existentes.
- [ ] **H1-T12** Verificación H1: correr `npm run test:dbmate`, `npm run test:pg-harness`, tests de migración gated contra `playnex_applyhk2_test`, y confirmar que el hash de ambos `schema.sql` sigue `6eb15bf0…` y que no quedan BD `*_u*_test` huérfanas (`node scripts/pg-test-db.mjs list`).
- [ ] **H1-T13** (Enmienda) `tests/support/google-test-db.ts`: derivar bases efímeras con sufijo único usando el helper (`EPHEMERAL_DB_LABEL_RE` admite `google_flows`/`google_registration`/`google_unlink`/`google_recovery`) y exportar `dropGoogleTestDbs()`; en las 4 suites de flujo (`tests/acceso/google-auth*.integration.test.ts`, `tests/cuenta/google-recovery.integration.test.ts`) dropear en `after` tras cerrar pool. Evidencia de barrido: ningún flujo Google invoca `dbmate` directo; `google-migration-0021.test.ts` es el único Google con dbmate (vía wrapper) y ya usa BD efímera propia. Demostrar nombres únicos en dos llamadas concurrentes y `pg_database` limpia al terminar.

## Grupo H2 — Typegen antes de typecheck (~4 tareas)

- [ ] **H2-T1** Crear `scripts/typecheck.mjs`: `DEFAULT_TYPEGEN_APP_URL = "https://playnexstore.com"`, `buildTypegenEnv(env)` (solo rellena si falta/vacía; no muta), ejecución con binarios locales `node_modules/next/dist/bin/next typegen` (env con fallback) y `node_modules/typescript/bin/tsc --noEmit` (env original), `shell:false`, propagar exit codes y errores accionables si faltan binarios.
- [ ] **H2-T2** Agregar `"typecheck": "node scripts/typecheck.mjs"` a `package.json` (sin tocar otros scripts) y cambiar en `.cursor/sdd.receipt.json` el gate `typecheck` a `npm run typecheck`. Revisar que `typecheck.test.mjs` no quede fuera de gates o se agregue a `test:unit` si corresponde (preferir incluirlo en `test:unit` para que corra en el recibo).
- [ ] **H2-T3** Crear `scripts/typecheck.test.mjs` con casos de `buildTypegenEnv`: env vacío, sin clave, con espacios, valor válido, valor inválido/loopback (no se pisa), no mutación.
- [ ] **H2-T4** Verificación H2 en fresco: borrar solo artefactos ignorados si hace falta (nunca `git clean`/`restore`), confirmar que sin `NEXT_PUBLIC_APP_URL` `npm run typecheck` sale 0 y genera `next-env.d.ts`/`.next/types/routes.d.ts` sin cambiar `git status`; confirmar que `npx next typegen` directo y `npm run build` sin variable siguen fallando con `[app-url]`; confirmar `npm run build` con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` sale 0.

## Grupo H3 — audit-env Variables de BUILD (~4 tareas)

- [ ] **H3-T1** Implementar en `scripts/audit-env.mjs` `parseDockerfileBuildVars(text)` (etapas `FROM ... AS <stage>`, `ARG`/`ENV`, defaults, dedupe, filtro `builder`, sin comentarios ni RUN) y extender `renderMarkdown(result, buildVars = [])` para emitir siempre `## Variables de BUILD (Dokploy → Build Args)` con tabla (Variable/Etapa/Declaración/Default/Dónde se lee) y frase explícita si no hay variables. En `main` leer `Dockerfile` y pasar las variables; `--write` escribe el doc completo.
- [ ] **H3-T2** Crear `scripts/audit-env.test.mjs` con fixtures de parser/render (0/1/N, múltiples etapas, ENV legacy/pares, ARG con/sin default, comentarios ignorados) y test de drift real: parsear `Dockerfile`, renderizar, verificar que `docs/ops/env-produccion.md` tiene la sección y todas las variables de build actuales (`NEXT_PUBLIC_APP_URL`); no leer `.env*`.
- [ ] **H3-T3** Agregar `"test:audit-env": "node --test scripts/audit-env.test.mjs"` a `package.json` e incluirlo en `"test:unit"`.
- [ ] **H3-T4** Regenerar `docs/ops/env-produccion.md` con `node scripts/audit-env.mjs --write` (sin abrir ni imprimir `.env`), correr `npm run test:audit-env` y `npm run test:unit`; verificar que el diff del doc solo refleja la sección generada y estados coherentes.

## Grupo H4 — load-resilience determinista (~4 tareas)

- [ ] **H4-T1** En `tests/vemper/load-resilience.test.ts` crear helper puro `providerOrderIdentifiers(orderId)` (`id: v-${orderId}`, `code: C-${orderId}`) y usarlo en `fakeVemperStateful().createOrder`; agregar test unitario con dos UUID que comparten primeros 8 caracteres para asegurar ids/codes distintos. Eliminar todo `slice(0, 8)` de la generación.
- [ ] **H4-T2** Cambiar `seedOrder` para devolver `SeededOrder` con los 6 IDs (`providerOrderId`, `orderItemId`, `orderId`, `variantId`, `productId`, `providerVariantId`). Actualizar todas las llamadas y tipos.
- [ ] **H4-T3** Reescribir fases 2 y 3: `runTag`/prefijo único por corrida, seed dentro de `try`, queries/updates/asserts filtrados por `seeded.map(s=>s.orderItemId)` (`ANY($1::uuid[])`) y/o prefijo del run actual; eliminar `DELETE ... LIKE 'c8f2%'/'c8f3%'` global. Implementar `clearSeededOrders(p, seeded)` transaccional en orden `deliveries → provider_orders → order_items → orders → product_variants → products → provider_variants → provider_accounts`, por IDs exactos, con `ROLLBACK` en error y `release` en `finally`; llamarla en `finally` de fases 2 y 3 (reemplaza `clearDataAutocommit` y cleanup inline).
- [ ] **H4-T4** Verificación H4: `node scripts/run-vemper-tests.mjs` dos veces seguidas sobre `playnex_applyhk2_test` (con posibles restos previos); luego consultar por los IDs del run / proveedor `vemper` que las 7 tablas + `provider_accounts` quedan sin filas del test. Revisar que no se cambió ninguna aserción de negocio ni `src/**`.

## Grupo H4b — `tests/checkout/create-order.test.ts` aislamiento (~3 tareas)

- [ ] **H4b-T1** Reproducir el fallo en bucle (≥20 corridas) sobre `playnex_applyhk2_test`, reseteando `payment_methods SET is_enabled=false WHERE code='qr_bob'` antes de cada corrida para reproducir el estado inicial de una BD fresca; registrar cuántas fallan con `FX_RATE_MISSING pre-TX` recibiendo `PAYMENT_METHOD_DISABLED` y comprobar que al terminar la corrida `payment_methods.qr_bob.is_enabled` quedó en `true` (fuga del test de concurrencia que commitea `seedRails`). Evidencia de diagnóstico: `seedRails(setup)` + `COMMIT` en el test de concurrencia sin reset en limpieza; el test `FX_RATE_MISSING` no prepara `seedRails`; orden de guards en `createOrder` (`assertOrderCurrencyRailEnabled` antes de `loadLatestUsdToBobRate`).
- [ ] **H4b-T2** Fix solo de aislamiento en `tests/checkout/create-order.test.ts`: agregar `await seedRails(c)` en el test `FX_RATE_MISSING pre-TX` y restaurar `UPDATE payment_methods SET is_enabled=false WHERE code='qr_bob'` en la TX de limpieza del test de concurrencia. No tocar aserciones de negocio ni `src/features/checkout/**`; si se diagnostica carrera real de producto → STOP y reportar sin tocar `src`.
- [ ] **H4b-T3** Verificación H4b: 20/20 corridas verdes partiendo de `qr_bob.is_enabled=false` y estado de `payment_methods` sin cambios al terminar; `git diff -- src/features/checkout/**` vacío.

## Grupo H5 — Sora local con next/font/local (~4 tareas)

- [ ] **H5-T1** Descargar y versionar `src/app/fonts/OFL.txt` desde `google/fonts/ofl/sora/OFL.txt` y `src/app/fonts/sora-latin.woff2` desde la URL latin de la CSS oficial v17 (`xMQ9uFFYT72X5wkB_18qmnndmSdSnh2BAfO5mnuyOo1lfiQwV6-x.woff2`), verificando `SIL Open Font License, Version 1.1`, copyright 2019 The Sora Project Authors, tamaño ~25 KB y registrando SHA-256. No modificar el binario.
- [ ] **H5-T2** Cambiar `src/app/layout.tsx`: import `localFont from "next/font/local"`, `sora = localFont({ variable: "--font-sora", src: "./fonts/sora-latin.woff2", weight: "400 700", style: "normal", display: "swap" })`, quitar `Sora` de `next/font/google`; no tocar `globals.css` salvo que el build lo exija (si se toca, está en scope).
- [ ] **H5-T3** Verificar H5: `rg "fonts.googleapis.com|fonts.gstatic.com|next/font/google" src` sin coincidencias; `NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run build` verde; inspeccionar CSS generado (solo `/_next/static/media` self-hosted); actualizar hash/tamaño en el reporte de verify.
- [ ] **H5-T4** Correr el gate de Lenguaje visual de `sdd-verify` en una página representativa (tipografía Sora, pesos 400/600/700, sin layout roto); si no hay cambio visual esperado, adjuntar evidencia en verify.
- [ ] **H5-T5** (Enmienda) Demostrar build sin tráfico a Google Fonts: `NEXT_PUBLIC_APP_URL=https://playnexstore.com HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 npm run build` verde; confirmar CSS self-hosted `/_next/static/media/` con `font-weight: 400 700` (cubre 400/600/700) y ausencia de `latin-ext`/segundo woff2.

## Grupo H6 — Higiene y bypasses (solo documental) (~2 tareas)

- [ ] **H6-T1** Revisar que `explore.md` tenga el catálogo completo de 8 vectores y `design.md` las propuestas P1–P5 con beneficio/costo/decisión; si falta algún matiz, ajustarlo en `specs/housekeeping-2/**` (sin tocar código).
- [ ] **H6-T2** Verificar en el diff final que H6 no modificó `.cursor/githooks/**`, `.cursor/scripts/sdd/sdd-gate.mjs`, `check-receipt.mjs` ni `read-proof.mjs`; anotar las propuestas como deuda/preguntas en el reporte de cierre.
- [ ] **H6-T3** (Enmienda) Confirmar que H6 NO se implementa en este ciclo: cero cambios en hooks/scripts SDD/`SDD_SIZE_EXCEPTION`; solo documentación existente en `explore.md`/`design.md`.

## Grupo CIERRE — verify, recibo, commit sin trailers (~5 tareas)

- [ ] **C1** Confirmar `DATABASE_URL_TEST` exportada (`postgres://playnex_test:...@127.0.0.1:5433/playnex_spechk2_test?sslmode=disable`) y reflejada en `reports/mutation/local-pg.env`; worktree sin modificaciones fuera de scope; schemas con hash `6eb15bf0…`.
- [ ] **C2** Correr `node .cursor/scripts/sdd/receipt.test.mjs` / `node --test .cursor/scripts/sdd/*.test.mjs`, `npm run test:unit`, `node scripts/run-vemper-tests.mjs`, suites de migración tocadas, `npm run build` con URL pública, y finalmente `npm run sdd:verify` completo (17/17 gates verdes, guardia de esquemas activa). Si un gate falla por red de Google Fonts, reintentar (tras H5 no debería); no usar `--no-verify`.
- [ ] **C3** Revisar `git diff --check` y `git status`; asegurar que `schema.sql`/`db/schema.sql` no se commitean si solo cambiaron por un test (si pasó, restaurar únicamente esos 2 con `git show HEAD:<ruta> > <ruta>` y reportarlo).
- [ ] **C4** Stagear solo paths de `spec.md`; commit con `env -i PATH="$PATH" HOME="$HOME" git ... commit` o `git commit-tree` para evitar `Co-authored-by: Grok Build`; verificar `git log -1 --format=%B` con 0 trailers de IA (`Co-authored-by`/`Signed-off-by` no permitidos).
- [ ] **C5** Reporte de cierre estándar: tabla de commits, salida real de `sdd:verify`, sello de `spec.md` (`Aprobado por dev`), preguntas abiertas (máx. 3), desvíos con porqué, deuda técnica (nombres fijos Google flows, latin-ext de Sora, P1–P5 de H6).

## Deuda explícita (aceptada / a registrar en spec)

- `tests/support/google-test-db.ts` ya no usa nombres fijos: la enmienda 2026-12-14 lo incorpora a H1 (sufijo único de sesión + drop en `after`); deja de ser deuda de aislamiento.
- H5 versiona solo `sora-latin.woff2`; cobertura latin-ext queda como deuda si producto la requiere (requiere resolver `unicode-range` con `next/font/local` o mantener google; documentado en design).
- H6 P1–P5 quedan propuestas, no implementadas (enmienda: no se implementa en este ciclo).
- `scripts/verify-migrations.mjs` sigue usando el DSN de test indicado (no BD efímera propia); solo se le agregó `--no-dump-schema` en spawn directo. Si se quiere aislar también el script, evaluar en otro ciclo.
