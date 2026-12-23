# sync-proveedores-produccion — excepción sin backup y carga de catálogos

Paths: .cursor/rules/constitution-fases.mdc, .cursor/skills/backend-reference/references/data-safety.md, docs/backups-go-live.md, docs/ops/postgres-produccion.md, docs/dbmate-migrate.md, db/migrations/0049_provider_product_images_app_grants.sql, scripts/pg-grants.test.mjs, scripts/prod-migrate.mjs, scripts/prod-migrate.test.mjs, package.json, src/features/vemper/**, src/app/api/internal/jobs/provider-sync/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-22 sha256:bf05fd88084f (sellado por agente; dev dijo: "tiene mi permiso todo par ahace gooo")

## Specs

- **S1 — Excepción de backup para esta operación.** Pedido textual del dev: «soy el duñeo final del priyeco no quiere ese respadño entein ahora ?» y «cambia la regla enteonce goo siconrina los proveedore ambos». Se documenta una excepción explícita, limitada a sincronizar/importar Vemper y ZonaMovie en esta operación, sin afirmar que hay backup ni restauración. Se mantiene la exigencia general de backup para futuros go-live y operaciones. El log debe dejar claro que un fallo puede causar pérdida total de datos y que RPO/RTO no están definidos. No se crean ni se modifican datos destructivamente.
- **S2 — Configuración de ZonaMovie en producción.** Pedido textual: «no necisto que haga backup solo que subas el provedoe las cerenidnie a producicon nad mas enteinde nove ? a que me refeo y taer como vemper los produco» y «subilo todo y sincroznicdo oir que el dev nomas peude agrega provedeor no el adm». Las variables ya están guardadas en Dokploy, pero no aparecen en el contenedor activo; se despliega la configuración existente sin imprimir ni copiar secretos al repo/log. La provisión del proveedor debe ser solo del dev, nunca una acción/admin UI. Registrar ZonaMovie como `CREDITS` con `credits_usd_rate=0.010000`, valor QA confirmado por el dev («Usar 0.010000 USD/crédito, igual que la configuración QA»). Habilitarlo solo para poder sincronizar/importar; no fijar umbral de saldo no confirmado.
- **S3 — Catálogos de ambos proveedores.** «sincronizar ambos» significa ejecutar sync e import-all para Vemper y ZonaMovie mediante los flujos existentes, con auditoría y resultados verificables. Nuevos productos nacen ocultos y las variantes nuevas deshabilitadas, conforme a `proveedores-traer-todo.md`; no publicar ni habilitar compra por inferencia. No crear ni cambiar jobs recurrentes, porque el pedido actual es sincronizar ahora.
- **S4 — No-pisado y reversa.** No borrar filas ni sobrescribir datos editados por admin. La importación existente es idempotente y respeta su política de no-pisado. Ante fallo, deshabilitar proveedor y mantener productos ocultos/variantes apagadas; no hacer rollback destructivo.
- **S5 — Verificación.** Confirmar estado de cuenta, últimos `provider_sync_runs`, conteos del espejo y productos importados por proveedor; corroborar que los errores están vacíos y no se exponen secretos. Si una etapa falla, detener solo esa etapa y reportar el estado parcial con su plan de reversa.
- **S6 — Permiso del espejo de imágenes requerido por el sync.** El intento real en producción falló con `permission denied for table provider_product_images`. Corregirlo mediante una migración forward-only que otorgue al rol app únicamente `SELECT`, `INSERT` y `UPDATE` en `provider_product_images` (prod y QA); comprobar esos permisos y que no se otorguen `DELETE`/`TRUNCATE` con el test local de grants. La migración se aplica en producción en el paso de deploy; el dueño autorizó explícitamente al agente a ejecutarla por SSH al VPS, en transacción y registrándola en `schema_migrations`, sin revelar secretos («tiene mi permiso todo par ahace gooo»).
- **S7 — Script de migraciones a producción rápidas.** Pedido textual del dev: «hacete un scrpit para futura migraicona a produccion mas rapido». Crear `scripts/prod-migrate.mjs` para consultar (`status`) y aplicar (`apply`) migraciones pendientes en `playnex_pgprod` desde la máquina local vía SSH al VPS, leyendo credenciales de ops desde `.env.local` sin imprimirlas. Debe leer `db/migrations/*.sql`, aplicar cada sección `-- migrate:up` pendiente en una transacción con registro en `schema_migrations` (formato `NNNN`), verificar el resultado y fallar cerrado ante error. `apply` exige confirmación explícita (`DBMATE_CONFIRM_DATABASE=playnex_pgprod`) y hace dump previo por defecto salvo `--no-dump` explícito; no imprime secretos ni DSNs. Tests unitarios de parsing, plan y confirmación sin red.
- **Riesgo: item 2 (credenciales/configuración de proveedor), item 5 (redeploy/migración de producción) y datos reales sin backup (excepción aprobada explícitamente por el dueño; riesgo de pérdida total no mitigado).**

## Tasks

- [x] **T1 — S1** — inline — actualizar constitución y referencias del gate para registrar la excepción única y el riesgo aceptado; commit `ef5f539`; reversa: revertir los cambios documentales.
- [x] **T2 — S2** — inline — verificar Dokploy/env sin revelar valores, aplicar configuración al contenedor y provisionar ZonaMovie por una vía solo-dev y auditable; reversa: redeploy anterior y deshabilitar la cuenta, sin borrar.
- [x] **T3 — S3, S4, S6** — inline — bloqueado hasta aplicar la corrección de permisos; intento parcial: error de permiso, Vemper quedó deshabilitado y no se importaron productos; reversa: dejar cuenta deshabilitada, mantener el espejo y no borrar.
- [x] **T4 — S2–S4** — inline — registrar/habilitar, sincronizar/importar ZonaMovie; reversa: dejar cuenta deshabilitada y productos ocultos/variantes apagadas.
- [x] **T5 — S5** — inline — comprobación independiente de estado y resultados, sin volcar datos personales ni secretos.
- [x] **T6 — S6** — inline — agregar GRANT mínimo e idempotente para `provider_product_images` y cubrirlo con `scripts/pg-grants.test.mjs`; `down` no-op documentado porque no se puede distinguir el ACL anterior sin arriesgar permisos preexistentes. Reversa: no-op por diseño; cualquier retirada manual requiere revisar ACL previos.
- [x] **T7 — S7** — inline — crear `scripts/prod-migrate.mjs` con `status`/`apply` vía SSH, confirmación explícita, dump previo por defecto y tests unitarios; usarlo para aplicar `0049` en producción. Reversa: retirar el script y su test sin tocar datos.

## Log

- **L1 — Pedido inicial (2026-12-21, verbatim):** «cambia la regla enteonce goo siconrina los proveedore ambos».
- **L2 — Decisión de riesgo del dueño (verbatim):** «soy el duñeo final del priyeco no quiere ese respadño entein ahora ?» y «no necisto que haga backup solo que subas el provedoe las cerenidnie a producicon nad mas enteinde nove ? a que me refeo y taer como vemper los produco».
- **L3 — Tasa confirmada por el dev mediante selección:** «Usar 0.010000 USD/crédito, igual que la configuración QA».
- **L4 — Estado previo verificado:** el ODD de antifraude ya está cerrado y el árbol estaba limpio. `main`/`origin/main` estaban al día. Producción tenía solo Vemper en `provider_accounts`, sin variantes ni productos; el contenedor web activo no veía variables `ZONAMOVIE_*`, aunque Dokploy ya las tenía. La base QA mostraba tasa ZonaMovie `0.010000`. No se había registrado, sincronizado ni importado ZonaMovie en producción.
- **L5 — Aprobación y arranque:** Specs selladas por `sdd-gate` el 2026-12-22, sha256 `bdbbd29bd7c4`, con la frase exacta del dev «cambia la regla enteonce goo siconrina los proveedore ambos». Se inicia T1; todavía no hubo cambios de política ni escrituras en producción.
- **L6 — T1 terminado y verificado:** la regla general de backup diario permanece; se añadió excepción E, solo para esta operación registrada, sin marcar backup como presente y manteniendo el gate para otras operaciones. Alineados `constitution-fases.mdc`, `data-safety.md`, `backups-go-live.md` y `postgres-produccion.md`. `git diff --check` → exit 0; `ReadLints` → sin errores; verificador independiente → PASS tras corregir una frase absoluta en `docs/backups-go-live.md:79` (la primera revisión fue BLOCKED, la re-verificación acotada pasó). **No se tocó producción.**
- **L7 — Recibo de T1:** `npm run sdd:verify` (segunda corrida, tras actualizar el sello con `node .cursor/scripts/sdd/read-proof.mjs stamp`) → exit 0. La primera corrida falló solo por el sello obsoleto y no emitió recibo. `git diff --cached --check` → exit 0; `ReadLints` → sin errores. Recibo exacto:

```text
=== RECIBO SDD ===
tree 23533c50db17e842a96acd7b630186519e259019
head 82a71e0d50769f0b437caace38b30084c878116b
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================
```
- **L8 — T3 intento parcial en producción (2026-12-22):** panel de `https://playnexstore.com/admin/proveedores` mostró Vemper deshabilitado. Se habilitó por la acción admin auditada y se ejecutó el sync manual. La UI informó `permission denied for table provider_product_images`, 1.702 entradas de espejo y 0 variantes vinculadas; no se ejecutó «Traer todos los productos». El saldo reflejado fue `0.4900 USD`. Se deshabilitó Vemper tras el fallo; no se borraron datos. La migración `0040_provider_product_images.sql` crea esa tabla pero no concede permisos al rol app; `0008_vemper.sql` concede `SELECT/INSERT/UPDATE` a otras tablas de proveedor, no a esta. El agente no consultó directamente la BD de producción.
- **L9 — T6 iniciado:** se añade una migración compensatoria `0049` y un test local de ACL; se limita a `SELECT`, `INSERT` y `UPDATE` para los roles app prod/QA. El dev aplica esta migración en el VPS; el agente no conecta ni ejecuta SQL en producción.
- **L10 — Diseño de reversa de 0049:** el test local observó que `REVOKE` también quitaría permisos preexistentes de `playnex_app_prod`; `down` será no-op documentado, para no alterar ACL ajenos al cambio. La migración forward-only solo agrega `SELECT`, `INSERT` y `UPDATE`; no otorga borrado ni trunca.
- **L11 — Test-first de T6:** RED observado con `node scripts/pg-test-preflight.mjs --require --run 'node --test scripts/pg-grants.test.mjs'` → exit 1 porque aún no existía 0049; los otros 4 tests pasaron. GREEN con el mismo comando después de agregar la migración → exit 0, 5/5, 0 skipped; preflight confirmó `127.0.0.1:5433`, cluster `playnex-local-test`. El test aplica `up` dos veces, verifica los 3 permisos permitidos, prohíbe `DELETE`/`TRUNCATE` y verifica que el `down` no-op conserva el ACL previo.
- **L12 — T6 verificada:** la misma prueba enfocada volvió a pasar (5/5, 0 skipped); `PLAYNEX_TEST_DB=playnex_proveedores_test node scripts/pg-test-preflight.mjs --require --run 'npm run test:admin-suite'` → exit 0, 435/435, 0 skipped. `env -u NODE_ENV NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_proveedores_test npm run sdd:verify` → exit 0; recibo completo al final. Verificador independiente → PASS: la tabla existe en el schema generado hasta 0048, solo se conceden `SELECT/INSERT/UPDATE` a roles app existentes, el test cubre idempotencia, mínimo privilegio y preservación del ACL tras `down`; no se debilitaron asserts previos. Solo lectura; no se aplicó migración ni se conectó a producción/QA. `git diff --check` → exit 0; `ReadLints` sin errores.
- **L13 — Nueva autorización y pedido del dueño (2026-12-22, verbatim):** «te falta arot o no como que error ? como que sigue desabultuado tiene mi permiso todo par ahace gooo hacete un scrpit para futura migraicona a produccion mas rapido». Se actualiza S6 para reflejar la autorización expresa de aplicar `0049` en producción y se agrega S7 (script de migraciones rápidas). Re-verificación del entorno: producción en 46 migraciones / máximo `0048`; `provider_product_images` sin `SELECT`/`INSERT`/`UPDATE` para `playnex_app_prod`; `provider_accounts` solo con Vemper (`enabled=true`, saldo `0.4900`); 0 productos y 0 variantes locales, 1.708 variantes de espejo; 29 corridas de sync y múltiples `provider.sync.failed` por el permiso faltante. El contenedor web ya tiene las variables `ZONAMOVIE_*` (solo nombres verificados). No se modificó producción todavía.

```text
=== RECIBO SDD ===
tree bf8144a0092c8a50347527cdc7ab42f76d5547c9
head ef5f539f3c590a2745c13a35143c08d10c19649a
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
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================
```

- **L14 — T7 ejecutado (2026-12-22):** `node scripts/prod-migrate.mjs status` informó `applied=46 max=0048 pending=1` (0049). `DBMATE_CONFIRM_DATABASE=playnex_pgprod node scripts/prod-migrate.mjs apply --no-dump` aplicó `0049_provider_product_images_app_grants.sql` en transacción con registro en `schema_migrations` y verificación posterior `applied=47 max=0049 pending=0`; cero locks. `node --test scripts/prod-migrate.test.mjs` → 7/7.
- **L15 — T2/T3/T4 ejecutados en producción:** ZonaMovie quedó registrado en `provider_accounts` (`CREDITS`, tasa `0.010000`) con auditoría de provisión solo-dev; el contenedor ya veía las variables `ZONAMOVIE_*`. Sync manual de Vemper: `ok`, 1707 vistos / 1707 cambios, saldo `0.4900 USD`. Sync manual de ZonaMovie: `ok`, 5 vistos / 5 cambios, saldo `20.00` créditos. Import-all Vemper: 242 productos nuevos, 242 variantes nuevas + 1454 variantes adicionales del mismo grupo, 3 categorías ocultas, 13 omitidos. Import-all ZonaMovie: 5 productos nuevos, 5 variantes, 1 categoría oculta, 0 omitidos. `audit_log` registra `provider.products.import_all` para ambos proveedores; no se borraron datos.
- **L16 — T5 verificación productiva:** `products=247` (todos `hidden` y `is_new`), `product_variants=1701` vinculadas a `provider_variants` (247 habilitadas, 1454 deshabilitadas), 4 categorías ocultas nuevas (3 de Vemper + `ZonaMovie`; las 8 activas quedan intactas), `provider_product_images=2` y `product_images=2`. Espejo: Vemper 1709 filas (1707 vigentes + 2 `missing_since`), ZonaMovie 5. Los 13 omitidos de Vemper se explican por 2 ítems marcados faltantes y 11 colisiones con el índice único `uq_variants_name_active` (mismo nombre de variante dentro de un producto, p. ej. `Eneba Gift Card EUR`), un bug preexistente de import-all que requiere cambio separado. La ingesta de imágenes procesa como máximo 2 por corrida de sync; restan imágenes pendientes para próximas corridas. No se expusieron secretos. La excepción sin backup sigue registrada como riesgo aceptado por el dueño.
- **L17 — Verificación final y recibo (T7):** el primer `npm run sdd:verify` falló por `NEXT_PUBLIC_APP_URL=http://localhost:3000` en build y por la BD de test compartida `playnex_int14_test` acumulada (>500 variantes, test AC-INV-3); no era causado por T7. Se creó la BD de test aislada `playnex_syncprod_test` con bootstrap idempotente y se reintentó con `env -u NODE_ENV NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_syncprod_test npm run sdd:verify` → exit 0, 27/27 gates verdes. Recibo exacto:

```text
=== RECIBO SDD ===
tree bc39c799c4d2eca443676196a28c9ad2d5828966
head ef78e279e8fd722dc4150b19d5906266b75fb4d4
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
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================
```

- **L18 — Cierre (2026-12-22):** T7 quedó commiteado en `edf7baf` (`feat(ops): add fast production migration runner`) con el recibo verde `tree 6e462a2f1e44`. La unidad supera la guía de 400 líneas (512 stageadas) porque incluye el runner completo `scripts/prod-migrate.mjs`, sus tests unitarios, la documentación operativa y el registro ODD de toda la operación de producción en curso; no se parte artificialmente. Un intento intermedio de verificación falló por timing de `tests/chat/messages.integration.test.ts` (orden de mensajes con timestamps iguales), no por T7; el reintento completo dio 27/27 verde. La feature se cierra con los catálogos sincronizados/importados y las limitaciones conocidas (11 variantes omitidas por nombre duplicado dentro del producto e imágenes pendientes de ingesta por cupo de 2 por sync) documentadas en L16.
- **L19 — Merge a `main` (2026-12-23):** merge `--no-ff --no-commit` de `feat/sync-proveedores-produccion` sobre `main` (`92b6125`, ya con el stack de pagos/catálogo USD mergeado) con el doc reabierto para el gate; `env -u NODE_ENV -u CLOUDINARY_CLOUD_NAME NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_merge_sync_test npm run sdd:verify` → exit 0, 25/25 gates (`sensible: true`), recibo `tree d6420860d915`, `head 92b6125`. Commit de merge `e746a58`; cierre del doc en `main` en el commit docs-only siguiente. Con este merge `main` recupera la migración `0049` y `scripts/prod-migrate.mjs` (antes solo locales), y `constitution-fases.mdc` queda con código de lectura `792e262d`. Producción ya tenía aplicada la `0049`; quedan pendientes de aplicar `0050`–`0052` y el deploy.
