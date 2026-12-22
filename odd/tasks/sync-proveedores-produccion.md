# sync-proveedores-produccion — excepción sin backup y carga de catálogos

Paths: .cursor/rules/constitution-fases.mdc, .cursor/skills/backend-reference/references/data-safety.md, docs/backups-go-live.md, docs/ops/postgres-produccion.md, src/features/vemper/**, src/app/api/internal/jobs/provider-sync/**
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-22 sha256:bdbbd29bd7c4 (sellado por agente; dev dijo: "cambia la regla enteonce goo siconrina los proveedore ambos")

## Specs

- **S1 — Excepción de backup para esta operación.** Pedido textual del dev: «soy el duñeo final del priyeco no quiere ese respadño entein ahora ?» y «cambia la regla enteonce goo siconrina los proveedore ambos». Se documenta una excepción explícita, limitada a sincronizar/importar Vemper y ZonaMovie en esta operación, sin afirmar que hay backup ni restauración. Se mantiene la exigencia general de backup para futuros go-live y operaciones. El log debe dejar claro que un fallo puede causar pérdida total de datos y que RPO/RTO no están definidos. No se crean ni se modifican datos destructivamente.
- **S2 — Configuración de ZonaMovie en producción.** Pedido textual: «no necisto que haga backup solo que subas el provedoe las cerenidnie a producicon nad mas enteinde nove ? a que me refeo y taer como vemper los produco». Las variables ya están guardadas en Dokploy, pero no aparecen en el contenedor activo; se despliega la configuración existente sin imprimir ni copiar secretos al repo/log. Registrar ZonaMovie como `CREDITS` con `credits_usd_rate=0.010000`, valor QA confirmado por el dev («Usar 0.010000 USD/crédito, igual que la configuración QA»). Habilitarlo solo para poder sincronizar/importar; no fijar umbral de saldo no confirmado.
- **S3 — Catálogos de ambos proveedores.** «sincronizar ambos» significa ejecutar sync e import-all para Vemper y ZonaMovie mediante los flujos existentes, con auditoría y resultados verificables. Nuevos productos nacen ocultos y las variantes nuevas deshabilitadas, conforme a `proveedores-traer-todo.md`; no publicar ni habilitar compra por inferencia. No crear ni cambiar jobs recurrentes, porque el pedido actual es sincronizar ahora.
- **S4 — No-pisado y reversa.** No borrar filas ni sobrescribir datos editados por admin. La importación existente es idempotente y respeta su política de no-pisado. Ante fallo, deshabilitar proveedor y mantener productos ocultos/variantes apagadas; no hacer rollback destructivo.
- **S5 — Verificación.** Confirmar estado de cuenta, últimos `provider_sync_runs`, conteos del espejo y productos importados por proveedor; corroborar que los errores están vacíos y no se exponen secretos. Si una etapa falla, detener solo esa etapa y reportar el estado parcial con su plan de reversa.
- **Riesgo: item 2 (credenciales/configuración de proveedor), item 5 (redeploy de producción) y datos reales sin backup (excepción aprobada explícitamente por el dueño; riesgo de pérdida total no mitigado).**

## Tasks

- [x] **T1 — S1** — inline — actualizar constitución y referencias del gate para registrar la excepción única y el riesgo aceptado; reversa: revertir los cambios documentales.
- [ ] **T2 — S2** — inline — verificar Dokploy/env sin revelar valores, aplicar configuración al contenedor y provisionar ZonaMovie por un camino auditable; reversa: redeploy anterior y deshabilitar la cuenta, sin borrar.
- [ ] **T3 — S3, S4** — inline — sincronizar/importar Vemper; reversa: dejar cuenta deshabilitada y productos ocultos/variantes apagadas.
- [ ] **T4 — S2–S4** — inline — registrar/habilitar, sincronizar/importar ZonaMovie; reversa: dejar cuenta deshabilitada y productos ocultos/variantes apagadas.
- [ ] **T5 — S5** — inline — comprobación independiente de estado y resultados, sin volcar datos personales ni secretos.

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
