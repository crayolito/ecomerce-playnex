# sync-proveedores-produccion — excepción sin backup y carga de catálogos

Paths: .cursor/rules/constitution-fases.mdc, .cursor/skills/backend-reference/references/data-safety.md, docs/backups-go-live.md, docs/ops/postgres-produccion.md, db/migrations/0049_provider_product_images_app_grants.sql, scripts/pg-grants.test.mjs, src/features/vemper/**, src/app/api/internal/jobs/provider-sync/**
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-22 sha256:06a296f072cd (sellado por agente; dev dijo: "subilo todo y sincroznicdo oir que el dev nomas peude agrega provedeor no el adm")

## Specs

- **S1 — Excepción de backup para esta operación.** Pedido textual del dev: «soy el duñeo final del priyeco no quiere ese respadño entein ahora ?» y «cambia la regla enteonce goo siconrina los proveedore ambos». Se documenta una excepción explícita, limitada a sincronizar/importar Vemper y ZonaMovie en esta operación, sin afirmar que hay backup ni restauración. Se mantiene la exigencia general de backup para futuros go-live y operaciones. El log debe dejar claro que un fallo puede causar pérdida total de datos y que RPO/RTO no están definidos. No se crean ni se modifican datos destructivamente.
- **S2 — Configuración de ZonaMovie en producción.** Pedido textual: «no necisto que haga backup solo que subas el provedoe las cerenidnie a producicon nad mas enteinde nove ? a que me refeo y taer como vemper los produco» y «subilo todo y sincroznicdo oir que el dev nomas peude agrega provedeor no el adm». Las variables ya están guardadas en Dokploy, pero no aparecen en el contenedor activo; se despliega la configuración existente sin imprimir ni copiar secretos al repo/log. La provisión del proveedor debe ser solo del dev, nunca una acción/admin UI. Registrar ZonaMovie como `CREDITS` con `credits_usd_rate=0.010000`, valor QA confirmado por el dev («Usar 0.010000 USD/crédito, igual que la configuración QA»). Habilitarlo solo para poder sincronizar/importar; no fijar umbral de saldo no confirmado.
- **S3 — Catálogos de ambos proveedores.** «sincronizar ambos» significa ejecutar sync e import-all para Vemper y ZonaMovie mediante los flujos existentes, con auditoría y resultados verificables. Nuevos productos nacen ocultos y las variantes nuevas deshabilitadas, conforme a `proveedores-traer-todo.md`; no publicar ni habilitar compra por inferencia. No crear ni cambiar jobs recurrentes, porque el pedido actual es sincronizar ahora.
- **S4 — No-pisado y reversa.** No borrar filas ni sobrescribir datos editados por admin. La importación existente es idempotente y respeta su política de no-pisado. Ante fallo, deshabilitar proveedor y mantener productos ocultos/variantes apagadas; no hacer rollback destructivo.
- **S5 — Verificación.** Confirmar estado de cuenta, últimos `provider_sync_runs`, conteos del espejo y productos importados por proveedor; corroborar que los errores están vacíos y no se exponen secretos. Si una etapa falla, detener solo esa etapa y reportar el estado parcial con su plan de reversa.
- **S6 — Permiso del espejo de imágenes requerido por el sync.** El intento real en producción falló con `permission denied for table provider_product_images`. Corregirlo mediante una migración forward-only que otorgue al rol app únicamente `SELECT`, `INSERT` y `UPDATE` en `provider_product_images` (prod y QA); comprobar esos permisos y que no se otorguen `DELETE`/`TRUNCATE` con el test local de grants. La migración no se aplica en producción por el agente; la ejecuta el dev en el paso de deploy.
- **Riesgo: item 2 (credenciales/configuración de proveedor), item 5 (redeploy de producción) y datos reales sin backup (excepción aprobada explícitamente por el dueño; riesgo de pérdida total no mitigado).**

## Tasks

- [x] **T1 — S1** — inline — actualizar constitución y referencias del gate para registrar la excepción única y el riesgo aceptado; commit `ef5f539`; reversa: revertir los cambios documentales.
- [ ] **T2 — S2** — inline — verificar Dokploy/env sin revelar valores, aplicar configuración al contenedor y provisionar ZonaMovie por una vía solo-dev y auditable; reversa: redeploy anterior y deshabilitar la cuenta, sin borrar.
- [ ] **T3 — S3, S4, S6** — inline — bloqueado hasta aplicar la corrección de permisos; intento parcial: error de permiso, Vemper quedó deshabilitado y no se importaron productos; reversa: dejar cuenta deshabilitada, mantener el espejo y no borrar.
- [ ] **T4 — S2–S4** — inline — registrar/habilitar, sincronizar/importar ZonaMovie; reversa: dejar cuenta deshabilitada y productos ocultos/variantes apagadas.
- [ ] **T5 — S5** — inline — comprobación independiente de estado y resultados, sin volcar datos personales ni secretos.
- [x] **T6 — S6** — inline — agregar GRANT mínimo e idempotente para `provider_product_images` y cubrirlo con `scripts/pg-grants.test.mjs`; `down` no-op documentado porque no se puede distinguir el ACL anterior sin arriesgar permisos preexistentes. Reversa: no-op por diseño; cualquier retirada manual requiere revisar ACL previos.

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
