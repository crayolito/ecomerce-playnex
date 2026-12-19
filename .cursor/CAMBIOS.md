# Ronda 10.6 — el push no puede quedar trabado por features ya cerradas (2026-12-19)

Falla (venía del kit original, no de la Ronda 10): `pre-push` revisaba el rango completo `origin/main..main` con la regla de pre-commit, donde un documento cerrado no cubre nada. Como el flujo cierra la feature (`Estado: cerrada`) antes del push, cualquier push de features cerradas quedaba bloqueado (en PlayNex: 48 commits trabados).

Arreglo en `sdd-gate.mjs` (solo `pre-push`): un archivo sensible del rango queda cubierto si CADA commit que lo toca cae dentro de la vida de algún documento cerrado y aprobado que lo lista (después de crearse el documento y antes o en el commit que lo cerró). Sigue bloqueando:
- un commit posterior al cierre que toca lo mismo;
- un commit sensible anterior a la creación del documento (bypass);
- un documento cerrado que nunca se aprobó o cuyos Specs cambiaron;
- un merge que resuelve un conflicto en la zona sensible después del cierre.
En `pre-commit` no cambia nada: un documento cerrado sigue sin cubrir cambios nuevos.

Tests: 10 nuevos en `gate.test.mjs` (dos features sobre el mismo archivo, rama de feature mergeada con --no-ff, reabrir y volver a cerrar, entre otros).

---

# Ronda 10.5 — lo que la prueba en vivo en Cursor desmintió (2026-12-19)

Prueba en un chat nuevo de Cursor, en PlayNex (VPS Linux):
- `sessionStart`: su bloque NO llega al agente ni a los subagentes (igual que en la Ronda 5). El agente llamó `mem_context` por la regla y anduvo (329 observaciones).
- `subagentStart`: en modo `bloquear` NO frenó un subagente sin la constitución. No sirve como control.
- Los subagentes SÍ reciben las reglas siempre activas (`constitution.mdc` les llega sola) y la tarea entera.
- `loop-guard` (postToolUse) SÍ funciona: frenó `tsc` a la 2.ª falla igual.

| Cambio | Dónde |
|---|---|
| Fuera los hooks `sessionStart` y `subagentStart` (`hooks.json` queda con loop-guard y preCompact) | `hooks.json`, `hooks/` |
| El chequeo de arranque queda como diagnóstico manual: Engram, CodeGraph, `--project`, índice y registro de skills | `scripts/sdd/diagnostico-stack.mjs` |
| Arranque otra vez por regla: `mem_context` en el primer mensaje; si falla, el diagnóstico | `engram.mdc`, `herramientas-detalle.mdc`, `codegraph.mdc` |
| Subagentes: la constitución base ya les llega; a quien escribe o juzga código se le pasa `constitution-codigo.mdc` (+ fases si es alto riesgo). Regla más corta | `odd-kit.mdc`, `constitution-codigo.mdc` |
| El recibo guarda la salida de cada gate directo en un archivo, no por un pipe: un test runner que imprime mucho y corta con `process.exit()` ya no pierde el final (donde está la falla). stdout y stderr quedan en orden real | `scripts/sdd/verify-receipt.mjs` |
| Test intermitente: el comando falso cortaba con `process.exit()` y a veces se perdía salida. Ahora termina con `process.exitCode` | `scripts/sdd/hooks.test.mjs` |

Tests: 110 (109 pass, 1 skip fuera de Next, 0 fail) en Linux; 33 en `hooks.test.mjs`, estables en corridas repetidas.

---

# Ronda 10.4 — auditoría completa del ecosistema Gentleman en Cursor (2026-12-19)

| Hueco | Arreglo | Dónde |
|---|---|---|
| `.atl/skill-registry.md` no lo generaba nadie: cada delegación buscaba en Engram, no lo encontraba y avisaba | El hook de arranque lo crea o lo actualiza (si hay un `SKILL.md` más nuevo) con el comando oficial `gentle-ai skill-registry refresh`; sin `gentle-ai` en el PATH deja una nota (no ⚠️) y se usa la tabla de odd-kit. `.atl/` va a `.gitignore` | `hooks/session-start.mjs`, `setup.sh`, `hooks.json` (timeout 30 s) |
| Gentleman se contradice: su orquestador dice "registro desde Engram primero" y `skill-resolver.md` / `skill-registry` (más nuevos, nov 2026) dicen "nunca una copia de Engram, el archivo del disco". Sigue así en v5.3.1 | odd-kit manda leer `.atl/skill-registry.md`; `skill-resolver.md` gana sobre ese paso de gentle-ai.mdc | `rules/odd-kit.mdc` |
| gentle-ai.mdc busca las convenciones en `~/.cursor/skills/_shared/` o `.agent/skills/_shared/`; las tuyas están en `.cursor/skills/_shared/` | odd-kit dice dónde están | `rules/odd-kit.mdc` |
| El modo de revisión de Gentleman (`gentle-ai review mode`) usa 5 agentes `review-*` que no están en el stack | odd-kit: no activarlo. La revisión la cubren la constitución, `auditor`, jueces `jd-*`, `verificacion` y Sonar | `rules/odd-kit.mdc` |
| Documentación en inglés por la regla de idioma de Gentleman | Documentación para el dev (ODD, README, ADR, guías, PR) en español criollo, claro y breve. Código, comentarios, UI y tests sin cambios | `rules/odd-kit.mdc` |
| Skills de Gentleman útiles que faltaban | `cognitive-doc-design` (documentación fácil de leer) y `skill-improver` (auditar o mejorar skills), oficiales @16285a7 sin cambios, en la tabla de odd-kit | `skills/` |
| Restos de SDD que no vio la ronda anterior (la búsqueda falló) | `explore`/`verify` → exploración (paso 2 de ODD) / gates del recibo | `backend-reference` (SKILL + refactor-legacy), `nestjs-reference` |

Revisado y bien: herramientas de Engram que nombra el stack contra el perfil `--tools=agent` (23); `mem_timeline`/`mem_delete` ya estaban marcadas como "no usar". Todas las referencias entre skills existen. Desde tu copia de Gentleman (@16285a7) a la v5.3.1 solo cambió `review-ledger-contract.md` (modo de revisión, que no usás).

Tests: 116 (115 pass, 1 skip fuera de Next, 0 fail) en Linux; 39 en `hooks.test.mjs`.

---

# Ronda 10.3 — cierre tras la prueba final con Claude Code en Windows (2026-12-18)

| Falla | Arreglo |
|---|---|
| Engram colgado en Windows: al vencer el tiempo se mataba `cmd.exe` pero `engram` seguía vivo (y bloqueaba la carpeta del test) | `taskkill /PID … /T /F` del árbol entero; los tests reintentan el borrado |
| Test "Engram sano" fallaba con la máquina cargada (8 s) | Los tests usan 30 s; el hook real sigue en 8 s |
| El aviso de compactación proponía `odd/tasks/README.md` | Mismo filtro que `sdd-gate.mjs` (fuera `_*` y `README.md`) |
| Falso aviso de bucle con `tsc --pretty`: dos errores distintos terminan en el mismo `Found 1 error in a.ts:1` | La firma usa TODAS las líneas de error, sin colores ni líneas de resumen (tsc, node --test, vitest/jest, npm) |
| `branch-pr` apunta a `../issue-creation/SKILL.md`, que faltaba | Copiada la skill oficial `issue-creation` desde gentle-ai @16285a7, sin cambios |
| `sdd.receipt.json` decía 16 gates sensibles | Son 20 |

Se dejó a propósito: `specs/**` en `ignore` de `sdd.paths.json`/plantillas y `specs/` en el presupuesto de `check-receipt.mjs`. Solo excluyen la carpeta vieja de SDD (sus documentos ya no cubren nada); no cambian ningún control.

Tests: 111 (110 pass, 1 skip fuera de Next, 0 fail) en Linux; 34 en `hooks.test.mjs`.

---

# Ronda 10.2 — freno de bucles, .cursorignore y aviso de compactación (2026-12-18)

| Problema (foro de Cursor) | Arreglo | Dónde |
|---|---|---|
| Agentes que repiten el mismo intento fallido y queman millones de tokens | Hook `loop-guard`: cuenta por conversación las fallas iguales (comando + firma del error, sin números). A la 2.ª le pide al agente parar, explicar y preguntar. Un éxito borra la cuenta; interrupciones y permisos denegados no cuentan. No bloquea | `hooks/loop-guard.mjs` (postToolUse Shell + postToolUseFailure), `constitution.mdc` |
| Lockfiles, builds y mapas versionados o generados entran al contexto | `scripts/sdd/cursorignore.mjs` (lo llama setup.sh): agrega lo que falta, no duplica, respeta tus líneas; carpetas ancladas a la raíz (`/build/` no tapa `src/features/build/`). La terminal no respeta `.cursorignore` → la constitución prohíbe leerlos con `cat`/`type` | `scripts/sdd/cursorignore.mjs`, `setup.sh`, `constitution.mdc` |
| El resumen automático pierde tareas y specs | Hook `preCompact`: te muestra A VOS (sin tokens para el agente) el prompt para seguir en un chat nuevo desde el documento ODD abierto | `hooks/pre-compact.mjs` |

Pendiente (L): saber si `sessionStart` también corre en cada subagente (le metería ~1.5k tokens de memoria a cada uno). La doc no trae ningún campo que lo diga; se mide en Cursor.

Tests: 109 (108 pass, 1 skip fuera de Next, 0 fail) en Linux; 32 en `hooks.test.mjs`.

---

# Ronda 10.1 — correcciones tras la prueba real en PlayNex con Claude Code (2026-12-18)

| Falla encontrada | Arreglo |
|---|---|
| «CodeGraph OK» sin índice: PlayNex versiona `.codegraph/.gitignore`, la carpeta existe siempre | El hook y `codegraph.mdc` miran `.codegraph/codegraph.db` |
| Proyecto sin memorias (`unknown project` en Engram 3.7.2) se mostraba como caída | «Engram OK, sin memorias todavía», sin orden de parar |
| `--project` de mcp.json distinto de `.engram/config.json` inyectaba memoria ajena | Avisa y NO inyecta |
| `cmd /c codegraph.cmd` (Windows): solo se comprobaba `cmd` | Se comprueba el script; los `.cmd/.bat` se ejecutan vía shell |
| `[solo-lectura]` eximía a `jd-fix-agent` y `best-of-n-runner` (escriben); `shell` exento aunque puede escribir | La marca solo exime a `generalPurpose` y `shell`; `shell` sin marca ya no es exento |
| No está probado que `task` traiga el prompt entero: en modo rechazo podría frenar a todos los escritores | `hooks/subagent-start.json` → `"modo": "avisar"` (deja arrancar y te avisa). Pasar a `"bloquear"` después de la prueba en vivo |
| Gate rojo cortado a 15 líneas (se perdía el nombre del test y el archivo) | Salida completa en `.sdd/logs/<gate>.log` + últimas 80 líneas y la ruta en pantalla |
| Gate verde ocupaba 3 líneas | 1 línea (`✅ gate exit ms · comando`) + su línea en el bloque del recibo |
| Mover un archivo fuera de `.cursor/` salteaba los tests del kit | `git diff --no-renames` |
| En Windows se saltaban los 6 tests del hook (binarios falsos de `sh`) | Binarios falsos en Node con envoltorio `.cmd` en Windows y `sh` en el resto |
| Rutas y restos | `.cursor/dependency-cruiser.cjs` (constitution-codigo, adr), restos de SDD en greenfield-skeleton, data-safety, git-espacio y verify-receipt, `engram.mdc` sin contradicción sobre `mem_context` al retomar, `.md*.md` |

Pendiente de prueba en vivo en Cursor: que el bloque de `sessionStart` llegue al agente (la Ronda 5 lo descartó por eso; el respaldo es la regla "si no hay bloque, `mem_context` vos") y qué trae el campo `task` de `subagentStart`.

`mcp.json` es archivo local del proyecto (kit.manifest): si tu PlayNex usa `cmd /c …` en Windows, conservá el tuyo al reemplazar `.cursor`.

Tests: 102 (101 pass, 1 skip fuera de Next, 0 fail) en Linux; 25 en `hooks.test.mjs`.

---

# Ronda 10 — hooks de Cursor, restos de SDD y ahorro de tokens sin bajar calidad (2026-12-17)

Auditoría: Gentleman trae hooks de Engram para Claude Code / OpenCode / Codex / Pi, no para Cursor; y la capa propia del kit seguía nombrando fases de SDD que ODD no tiene (controles sin dueño).

| Problema | Arreglo | Dónde |
|---|---|---|
| "Engram y CodeGraph desde el primer mensaje" dependía de que el modelo se acordara | Hook `sessionStart`: chequea binarios de `mcp.json` y `.codegraph/`, corre `engram context --project <p>` e inyecta la memoria (tope ~1.5k tokens). Caído → `⚠️ STACK` en el contexto. Worktree sin índice = normal, sin alarma | `hooks.json`, `hooks/session-start.mjs`, `rules/engram.mdc` |
| Los subagentes arrancan sin las reglas del proyecto (Cursor no tiene campo para inyectárselas) | Hook `subagentStart`: rechaza writer/verificador/juez/auditor/general cuyo `task` no nombra `constitution.mdc` + `constitution-codigo.mdc`. Exentos: explore/shell/browser/cursor-guide/ci-watcher y general `[solo-lectura]` (jueces y auditor nunca). Falla abierto ante entrada ilegible | `hooks/subagent-start.mjs`, `rules/odd-kit.mdc` |
| Restos de SDD (`propose`, `explore`, `apply`, `verify`, `archive`) → controles que nadie hacía cumplir (ej. "escalonado con rollback, lo fuerza `propose`") | Mapeados a ODD: `## Specs`/`## Tasks` con rollback y commit por paso, paso 2 de ODD, skill `verificacion`, `Estado: cerrada` | `constitution*.mdc`, `skills/verificacion/SKILL.md` |
| `gentle-ai.mdc` manda a `_shared/verify-method.md` (verificador de alto riesgo) y judgment-day a `review-ledger-contract.md`: no estaban | Copiados sin cambios desde gentle-ai @16285a7 | `skills/_shared/` |
| El recibo imprimía 15 líneas de cada gate verde (~26 gates en zona sensible) | Gate verde = 1 línea; gate rojo = cola completa. `SDD_VERBOSE=1` para ver todo. Simulado: 3 gates, 53 → 22 líneas; el rojo sigue mostrando su falla | `scripts/sdd/verify-receipt.mjs`, `skills/verificacion` (evidencia = bloque del recibo) |
| `sdd-self-test` corría los tests del kit (~20 s) en cada commit | Solo si lo stageado toca `.cursor/` (o sin HEAD, o `SDD_KIT_TEST=always`) | `scripts/sdd/kit-self-test.mjs`, `sdd.receipt.json` |
| `mem_review list` en cada chat | Solo al retomar una feature o antes de decidir arquitectura | `rules/engram.mdc`, `rules/herramientas-detalle.mdc` |
| Feature larga en un solo chat arrastra todo el historial en cada turno | Al cerrar una tarea con chat largo, el agente SUGIERE chat nuevo con el prompt de retomar (no obliga) | `rules/odd-kit.mdc` |
| Doble lectura de `constitution-codigo` (glob + "leela") | "Leela solo si no está en contexto" | `rules/constitution.mdc` |

Costo fijo: las reglas siempre activas suben ~1 KB (~280 tokens por mensaje) por las secciones nuevas; se compensa con la llamada `mem_context`/`mem_review` que ya no se hace en cada chat y con el recibo corto. `gentle-ai.mdc` no se tocó (oficial).

**Ojo, documentos ODD abiertos:** `constitution-fases.mdc` cambió → código de lectura nuevo (`932b5e9e`). Un documento de zona sensible ABIERTO con `Lectura: … 291ae5bf` rebota en el gate hasta que el agente relea la regla y actualice esa línea.

Tests: 94 (93 pass, 1 skip fuera de Next, 0 fail); 17 nuevos en `scripts/sdd/hooks.test.mjs` (Engram sano/ausente/con error/colgado/memoria enorme, repo y worktree sin índice, entrada basura, 6 casos de subagentes, `hooks.json`, 3 de `sdd-self-test`). Engram y CodeGraph simulados con binarios falsos: falta la prueba en vivo en Cursor.

---

# Ronda 9 — features en paralelo con worktrees, sin basura y con Engram compartido (2026-12-15)

La Ronda 6 prohibió los worktrees porque el agente los creaba solo y nadie los borraba (90, ~31 GB). Esta ronda mantiene esa prohibición para el agente y abre una puerta con dueño: el dev decide, el script pone tope, slot y cierre.

| Problema | Arreglo | Dónde |
|---|---|---|
| Worktrees sin tope ni cierre → 31 GB | `wt.mjs new` (tope `max`, cita del dev obligatoria) y `wt.mjs done` (borra carpeta + rama + BD; solo lo mergeado y limpio) | `scripts/sdd/wt.mjs`, `wt-lib.mjs` |
| Un worktree aísla archivos, no la BD ni el puerto: dos agentes con `test:pg` se pisan | Slot por worktree: puerto `base+N` y BD `playnex_s{N}_test` reescrita en su `.env`; el recibo corre los gates con ese entorno. Sin `db.create` configurado, `wt new` se niega | `sdd.worktrees.json`, `verify-receipt.mjs` |
| Dos features sobre la misma zona o los mismos archivos calientes | `wt new` rechaza si los `--paths` se pisan con otra abierta, si esa ya cambió esos archivos, o si ambas tocan lockfile/`package.json`/migraciones. `--forzar` solo con cita del dev | `wt.mjs` |
| Basura que queda igual (carpetas borradas por Cursor, ramas mergeadas, ramas abandonadas) | `wt.mjs status [--check]` la lista; `wt.mjs gc` borra solo lo mergeado; lo no mergeado lo decide el dev | `wt.mjs` |
| Worktrees creados desde Cursor (`/worktree`, Agents Window) no pasaban por el kit | `.cursor/worktrees.json` corre `wt.mjs setup`: registra con slot si hay lugar; si no, el recibo lo rechaza | `worktrees.json` |
| `_bypass.log` chocaba en cada merge | `merge=union` en `.gitattributes` de la raíz (lo agrega `setup.sh`) | `setup.sh` |
| Engram con varios agentes: misma memoria, riesgo de pisar espejos | Proyecto fijo de `mcp.json`; `<feature>` = worktree = doc ODD = topic; resumen `[<feature>] …`; espejo y resumen al día antes de `done` | `rules/engram.mdc`, `rules/herramientas-detalle.mdc` |
| Gasto de tokens de Engram | `mem_context` una vez por sesión; espejo solo en transición de tarea, cambio de plan y cierre (ya era la regla de Gentle AI, ahora explícita en el resumen siempre activo) | `rules/engram.mdc` |
| Regla de git | Reescrita: un checkout por feature; worktree solo por `wt`; merge en fila; cierre obligatorio | `rules/git-espacio.mdc` |
| Merge sin conflictos no corría pre-commit: un choque semántico (A cambia una firma, B usa la vieja) entraba a main sin recibo | Hook `pre-merge-commit` exige recibo del resultado del merge (`--no-commit` → `sdd:verify` → `commit`); el presupuesto de líneas no aplica al merge | `githooks/pre-merge-commit`, `check-receipt.mjs` |

**Simulaciones (fallas encontradas y corregidas antes de entregar):** dos `wt new` a la vez tomaban el mismo slot y uno quedaba sin registrar → candado entre procesos (`withLock`) + reserva; `setup` dos veces fallaba al recrear la BD → pasos idempotentes; abrir un worktree ensuciaba el `_bypass.log` del repo principal y trababa el recibo de otro agente → eventos a `.git/sdd-worktrees.log` (los forzados van al log de la feature); `./src/…` esquivaba el choque → globs normalizados; `done` dejaba la rama si el repo principal estaba en otra rama → `-D` tras verificar el merge contra `main`; un worktree de Cursor sin paths bloqueaba todo → `wt paths`; `status` marcaba "mergeada" una rama recién creada → se compara contra la base. Probado con Postgres 16 real: 3 slots corriendo `test:pg` a la vez, cada uno en su base (control sin slots: los 3 fallan); rol sin `CREATEDB` → `wt new` falla claro y `done --descartar` limpia.

`sdd.worktrees.json` es LOCAL (manifest + defaults de `sync-kit`); plantilla en `templates/`.
Pendiente del dev: `db.create`/`db.drop` y confirmar la variable que lee `scripts/pg-test-preflight.mjs`.

Ojo: `pre-merge-commit` aplica a todo merge con commit (también traer `main` a una rama con merge): rebase o `pull --ff-only`, como ya pedía el kit.

Tests: 77 (76 pass, 1 skip fuera de Next, 0 fail) en un repo git; 18 nuevos en `wt.test.mjs` + 1 de merge semántico en `receipt.test.mjs`.

---

# Ronda 8 — esquema de BD por índice (2026-12-15)

Problema medido en PlayNex: el dump (`schema.sql`, 104 KB) son ~26.000 tokens. Leerlo entero es caro; buscar con `grep "CREATE TABLE"` es barato pero pierde ~90 % de lo que define a la tabla (pg_dump separa FKs, índices y triggers en otros bloques).

| Cambio | Dónde |
|---|---|
| Generador determinista: `INDICE.md` (una línea por tabla: columnas, PK, `→`/`←` FKs) + `tablas/<t>.sql` con TODO lo de cada tabla + `_global.sql`. Verificado en PlayNex: 292 bloques, 0 perdidos | `scripts/db/schema-index.mjs` + `scripts/sdd/schema-index.test.mjs` |
| Gate `schema-index --check`: si el dump cambió y el índice no, el recibo da rojo | `sdd.receipt.json` |
| `setup.sh` indexa el esquema y pone el dump en `.cursorignore` (las herramientas de lectura del agente no lo abren) | `setup.sh` |
| Regla de lectura: notes.md → INDICE.md → solo las tablas de la tarea; prohibido el dump entero y el grep de CREATE TABLE | `skills/database/SKILL.md`, `rules/odd-kit.mdc` |

Simulación (6 tareas reales de PlayNex): dump entero 26.012 tokens → índice + tablas 3.369–5.661 (−78 % a −87 %), con el 100 % de las restricciones de cada tabla.

---

# Ronda 7 — de SDD a ODD (Gentle AI) + controles propios (2026-12-14)

Motivo: gentle-ai v4 retiró SDD y adoptó ODD. En Cursor gentle-ai da ODD sin revisión automática por riesgo (RDD no está para Cursor), así que los controles deterministas del kit se quedan como el freno real.

| Cambio | Dónde |
|---|---|
| Proceso = ODD oficial, renderizado con el código de gentle-ai @16285a7 para Cursor (sin RDD) | `rules/gentle-ai.mdc` (no se edita a mano) |
| Fuera los 10 agentes `sdd-*` y las reglas `sdd-workflow`, `sdd-pipeline`, `explore-first` | `agents/`, `rules/` |
| Puente: formato de cabecera para zonas sensibles, recibo, triage de contrato, skills por señal | `rules/odd-kit.mdc` |
| El checklist del viejo `sdd-verify` pasa a skill bajo demanda | `skills/verificacion/` |
| `sdd-audit` → `auditor`; se suman jueces `jd-*` y skills de Gentle AI (work-unit-commits, chained-pr, skill-registry, judgment-day, branch-pr, _shared) | `agents/`, `skills/` |
| Gate: lee `odd/tasks/<feature>.md` (cabecera `Paths:`, `Estado:`, `Lectura:`, `Aprobado por dev:`); la aprobación sella solo `## Specs`; feature cerrada no cubre cambios nuevos | `scripts/sdd/sdd-gate.mjs` + tests |
| Aprobación desde agente exige `--dev-dijo "<cita del dev>"` y la deja escrita | `scripts/sdd/sdd-gate.mjs` |
| Recibo en dos niveles: `gates` siempre; `gatesSensibles` (BD real, build) solo si la unidad toca zona sensible | `verify-receipt.mjs`, `check-receipt.mjs`, `sdd.receipt.json` |
| 400 líneas: guía que avisa (ODD), no tope; `budget.mode: "block"` lo vuelve tope | `check-receipt.mjs` |
| Prueba de lectura solo para `constitution-fases.mdc` en documentos de zona sensible | `sdd.readproof.json` |
| `specs/` → `odd/tasks/` (bypass log incluido) | `sdd.paths.json`, presets, `setup.sh`, `INICIO.md` |

Tests: 44 pass, 2 skip, 0 fail.

---

# Ronda 6 — auditoría: un checkout, ciclos que cierran, kit separado del proyecto (2026-12-14)

| Problema encontrado | Arreglo | Dónde |
|---|---|---|
| Nada prohibía worktrees/clones; el recibo exige árbol limpio → el agente "resolvía" creando un worktree por tarea (90 en PlayNex, ~31 GB) | Regla always-on + gate: `verify-receipt` se niega en worktree enlazado (exit 2) salvo `SDD_ALLOW_WORKTREE=1` | `rules/git-espacio.mdc`, `scripts/sdd/verify-receipt.mjs` |
| El gate solo exigía explore+spec; verify dejaba el checklist en el chat; specs verificadas seguían aprobando commits nuevos | `verify.md` con `Veredicto:` obligatorio; el gate rechaza cambios cubiertos por una spec "listo para archivar"; `status` lista ciclos abiertos | `agents/sdd-verify.md`, `agents/sdd-archive.md`, `scripts/sdd/sdd-gate.mjs` |
| El sello del dev lo podía poner el agente sin rastro | Sello sin terminal queda marcado `(sellado por agente)`; `status` lo muestra | `scripts/sdd/sdd-gate.mjs` |
| Datos de PlayNex dentro del kit (schema 104 KB, topology con IP del VPS, script que borra Dokploy) viajaban a proyectos nuevos con `sync-kit` | Son LOCALES (`kit.manifest.json`); `sync-kit` nunca copia locales de la fuente | `kit.manifest.json`, `scripts/sync-kit.mjs` + test |
| `test-infra` genérica había sido reemplazada por notas de PlayNex | Restaurada genérica; lo de PlayNex queda en `topology.md`/`notes.md` (locales) | `skills/test-infra/SKILL.md` |
| `schema/README.md` decía "Virtumall / manda Prisma" (contradice `notes.md`) | Reescrito: lee `notes.md`; nunca leer el DDL entero (grep de la tabla) | `skills/database/` |
| `mem_timeline` no existe en Engram `--tools=agent` | Quitado; Engram caído → reparar o preguntar (decisión del dev) | `rules/engram.mdc`, `rules/herramientas-detalle.mdc` |
| CodeGraph se auto-sincroniza; `codegraph index` en gate y hooks era trabajo repetido; su salida se queda en contexto | Sin `index` manual; presupuesto de 3 llamadas en el padre; blast radius resumido en `explore.md` | hooks, `rules/codegraph.mdc`, `herramientas-detalle.mdc` |
| El self-test del kit daba rojo en cualquier proyecto no-Next | El test se salta fuera de Next | `scripts/sdd/build-config-guard.test.mjs` |

Tests: 44 pass, 2 skip, 0 fail.

---

---|
| Un checkout y una rama por feature; prohibidos worktrees/clones por iniciativa del agente; arranque con `main` al día | `rules/git-espacio.mdc` (always-on), puntero en `rules/sdd-workflow.mdc`, `agents/sdd-init.md` |
| Gate: `verify-receipt` se niega a correr en un worktree enlazado (exit 2) salvo `SDD_ALLOW_WORKTREE=1` | `scripts/sdd/verify-receipt.mjs` + test en `receipt.test.mjs` |
| `sdd-verify` escribe `specs/<feature>/verify.md` (antes el checklist solo quedaba en el chat); `sdd-archive` no archiva sin él | `agents/sdd-verify.md`, `agents/sdd-archive.md`, `rules/sdd-pipeline.mdc` |
| `sdd-gate.mjs status`: lista ciclos abiertos y qué artefacto les falta (solo lectura) | `scripts/sdd/sdd-gate.mjs` |

---

# Ronda 5 — always-on a la mitad sin perder reglas + Tailwind (2026-09-22)

| Cambio | Dónde |
|---|---|
| Always-on 20 220 → 13 822 bytes (−32%). No se borró ninguna regla: se movieron a archivos que se cargan solos o con prueba | `rules/*.mdc` |
| Reglas de código (SOLID, API, **Testing fuente única**, Logging, Escalabilidad, Frontend, Comentarios) → `constitution-codigo.mdc`: se adjunta sola por glob al tocar código; misma autoridad; la constitución deja un puntero | `rules/constitution.mdc`, `rules/constitution-codigo.mdc` |
| Engram y CodeGraph: resumen siempre activo (lo que el agente necesita en cualquier chat); detalle completo sin cambios en `herramientas-detalle.mdc` | `rules/engram.mdc`, `rules/codegraph.mdc`, `rules/herramientas-detalle.mdc` |
| Workflow: rama trivial reescrita más corta, mismo contenido | `rules/sdd-workflow.mdc` |
| **Prueba de lectura:** cada regla bajo demanda termina con `Código de lectura` (hash de su contenido); explore/spec copian `Lectura: <regla> <código>`; el gate rechaza si falta o es viejo. Las líneas `Lectura:` no invalidan la aprobación. Si una regla cambia, las specs en curso deben releerla. Límite: prueba que el archivo se abrió entero, no que se entendió | `scripts/sdd/read-proof.mjs`, `sdd.readproof.json`, `sdd-gate.mjs`, agentes explore/spec/apply/archive + carga obligatoria |
| Aviso si falta `sdd.readproof.json` (antes: control apagado sin avisar) | `sdd-gate.mjs` |
| Tailwind: el kit pone reglas y el proyecto elige en ADR; fuente de diseño en Tailwind (Stitch) + objetivo fidelidad → Tailwind local; valores del export → `@theme`, sin apagar el lint; nunca CDN; una sola fuente de tokens (`@theme`); mezcla con Modules solo con `var(--token)`, sin `@apply`/`@reference` | `frontend-reference/references/css-responsive.md`, `design-lint.md`, índice |
| Señal de gate: `cdn.tailwindcss.com` | `templates/sdd.paths.frontend.json`, `templates/sdd.paths.nextjs.json` |
| Tests del mecanismo: sin líneas → rechaza; con líneas correctas → pasa sin re-aprobar; regla cambiada → rechaza por código viejo; reglas del kit selladas al día | `scripts/sdd/read-proof.test.mjs` |

Descartado: inyectar reglas con el hook `sessionStart` de Cursor (bugs reportados: el contexto no llega al agente). Reglas que se cargan porque el modelo "decide" por la `description`: no se usan para nada crítico.

Tests: 35/35.

---

# Ronda 4 — Next.js, jobs/cron y código generado por IA (2026-09-22)

Supuesto de runtime: Next self-hosted (VPS/Dokploy) por defecto; Vercel como sección condicional (`deploy-runtime.md`).

| Cambio | Dónde |
|---|---|
| Skill `nextjs-reference` (índice + 8 referencias): rol por archivo, estructura feature-based, actions/routes/errores, auth (proxy.ts optimista, DAL decide), cache Next 16, deploy/runtime, testing (async RSC → E2E), versiones con fecha | `skills/nextjs-reference/` |
| Detección de Next en explore (+ declarar runtime y versión) y en la tabla de skills del pipeline | `agents/sdd-explore.md`, `rules/sdd-pipeline.mdc` |
| Choque `frontend-layers` vs Server Components: resuelto por precedencia (skill de framework manda) + 1 línea puntero | `rules/frontend-layers.mdc`, `nextjs-reference/references/rol-por-archivo.md` |
| `patterns-by-layer` ciego a Next: globs `route.ts`, `actions.ts`, `use-cases.ts`, `dal/`, `data.ts` + mapeo de rol | `rules/patterns-by-layer.mdc` |
| Contrato de errores sin HTTP status (Server Actions): mismos `code`/`correlationId`, esperados se retornan | `skills/error-contract/SKILL.md` |
| Observabilidad: `onRequestError` = "manejador global siempre" de la constitución; tracing sigue opt-in. Sin tocar la constitución | `nextjs-reference/references/actions-routes-errores.md` |
| Presets Next: señales (no exige spec por cada action; sí en áreas sensibles, proxy, instrumentation, cron, webhooks, DAL, `'use cache'`) y capas (5 reglas, probadas con violaciones sembradas) | `templates/sdd.paths.nextjs.json`, `templates/dependency-cruiser.nextjs.cjs` |
| Jobs/cron: ¿reloj o reacción?, escalera por escala, in-process vs proceso aparte, aislamiento de CPU (`nice`/`ionice`, `--cpus`/`CPUQuota`), 4 propiedades (auth, idempotente, sin solapamiento, heartbeat) | `backend-reference/references/jobs-scheduling.md` (+ punteros en explore, pipeline, Nest ecosistema, audit) |
| `topology.md`: columnas "dónde corre" y "límite CPU/RAM" por job | `skills/database/runtime/topology.md` |
| Señal de scheduler in-process (`cron.schedule`, `CronJob`, `scheduleJob`) en presets backend y default | `templates/sdd.paths.backend.json`, `sdd.paths.json` |
| **Gate `arch` daba verde falso con TypeScript ≥ 7** (npm instala 7.0.2 por defecto; dependency-cruiser 18 cruza 0 módulos). `arch-guard.mjs` falla si hay violaciones O si cruzó 0 módulos; `setup.sh` avisa la versión de TS | `scripts/sdd/arch-guard.mjs`, `sdd.receipt.json`, `setup.sh`, headers de depcruise |
| Código IA: validar en la frontera y confiar adentro; prohibido tapar síntomas / debilitar asserts sin declarar; buscar helper existente con CodeGraph antes de crear | `rules/constitution.mdc` (2 líneas), `rules/codegraph.mdc` (1 línea) |
| Skill `anti-slop` (solo audit/verify/review): YAGNI y familia, smells de especulación, 6 defectos típicos con severidad y dónde se hacen cumplir; herramientas opcionales, ninguna como gate | `skills/anti-slop/SKILL.md`, `agents/sdd-audit.md`, `agents/sdd-verify.md` (1b: asserts no debilitados) |
| Test del kit: presets de señales y configs de capas válidos | `scripts/sdd/presets.test.mjs` |

Descartado a propósito (y por qué): tabla de proveedores de BD (se desactualiza; el dato de adquisición de Neon del borrador era incorrecto — fue may-2025); cifras de encuestas sobre PRs de IA (no verificadas); catálogo completo de 22 smells en contexto (costo de tokens sin uso); `deslop`/`slop-scan` como gate (proyectos jóvenes).

Always-on: 19 523 → 20 220 bytes (+3.6%, solo las 3 líneas de código IA). Tests: 31/31. Probe del gate con preset Next: dispara en proxy, cron, `'use cache'` y scheduler in-process; no dispara en una action común.

---

# Ronda 3 — multi-repo sin monorepo (2026-09-20)

| Cambio | Dónde |
|---|---|
| `sync-kit.mjs`: una fuente única del kit, sync por proyecto respetando lo local (`kit.manifest.json` → "local"); restaura `+x` de hooks; `--dry` | `scripts/sync-kit.mjs`, `kit.manifest.json` |
| `contract-pin.mjs`: pin por hash del contrato del back en el front (`contracts.lock.json`), `check` como gate del recibo — reemplaza el gate cruzado que dos repos no permiten; test nuevo | `scripts/sdd/contract-pin.mjs`, `receipt.test.mjs` |
| Presets de señales por lado | `templates/sdd.paths.frontend.json`, `templates/sdd.paths.backend.json` |
| INICIO: instalación Caso A (un repo) / Caso B (repos separados) | `INICIO.md` |

Tests: 25/25.

---

# Ronda 2 — endurecimiento del gate + reducción de contexto (2026-09-20)

| # | Cambio | Dónde |
|---|---|---|
| 2 | Spec cerrada se mueve a `specs/_done/` (el gate ignora `_*`); test nuevo | `agents/sdd-archive.md`, `gate.test.mjs` |
| 3 | Globs anchos (`src/**`, <2 segmentos literales) no cubren y se rechazan nombrándolos | `sdd-gate.mjs` |
| 4 | El recibo debe incluir TODOS los gates de `sdd.receipt.json` con exit 0 y el mismo comando — recibo forjado `gates:{}` ya no pasa; test nuevo | `check-receipt.mjs`, `receipt.test.mjs` |
| 5 | Aprobación con hash: `Aprobado por dev: FECHA sha256:xxxx`, sellada con `sdd-gate.mjs approve specs/<feature>`; editar el spec la invalida; tests nuevos | `sdd-gate.mjs`, `agents/sdd-spec.md`, `INICIO.md` |
| 6-8 | Always-on 25.3 KB → 19.5 KB: pipeline+orquestador a `sdd-pipeline.mdc` (bajo demanda), skills como tabla, prosa que duplica gates recortada; triage y sesiones frescas quedan siempre activas | `rules/sdd-workflow.mdc`, `rules/sdd-pipeline.mdc` |
| 9 | "Higiene del rulebook" sale del always-on → `constitution-fases.mdc` | `rules/constitution*.mdc` |
| 11 | ODD mínimo: sección "Autorización — antes que todo" (solo lectura, 1 pregunta, delegar a 4+ archivos / ~20 tool calls) | `rules/constitution.mdc` |
| 12 | Sección "Anti-invención" (verificar APIs, `null` ante lo no verificable, sin `any` para callar tsc) | `rules/constitution.mdc` |
| 13 | Triage: endpoint nuevo → contrato en el repo PRIMERO | `rules/sdd-workflow.mdc` |
| 14 | Una sola fuente de fixtures (mock=seed=tests) | `rules/project.mdc` |
| 16 | Resto de plantilla `<módulo-crítico-N>` eliminado | `rules/project.mdc` |
| — | Hooks a LF + exec-bit restaurado en el test del hook (fallaba en Linux al copiar sin `+x`) | `githooks/*`, `receipt.test.mjs` |

Tests: 24/24 verdes (`node --test .cursor/scripts/sdd/*.test.mjs`). Migración: specs viejas aprobadas por fecha quedan INVÁLIDAS a propósito — re-sellalas con `approve` o movelas a `specs/_done/`. PENDIENTE (no aplicado): rotar la key de Dokploy fuera de `mcp.json` e indexar docs en Cursor.

---

# Mejoras al `.cursor` — los 8 puntos

| # | Mejora | Dónde |
|---|---|---|
| 1 | Ruteo por diff en pre-commit/pre-push (señales, no juicio del agente); cada rechazo nombra el comando que lo resuelve | `.cursor/scripts/sdd/sdd-gate.mjs`, `.cursor/sdd.paths.json` |
| 2 | Checkpoint verificable (`Aprobado por dev: YYYY-MM-DD` + `## Paths en scope`) | `agents/sdd-spec.md`, gate |
| 3 | `## Propiedades del cambio` (6 preguntas por propiedad, no por dominio; el gate exige la sección) | `agents/sdd-explore.md` |
| 4 | Criterios de spec derivados: recurrente → N/T/V + solapamiento; externo → contrato + semántica + paridad | `agents/sdd-spec.md` |
| 5 | Gates en verify + cómo escribir los dos tests (conteo de queries, paridad) | `agents/sdd-verify.md`, `backend-reference/references/testing.md`, checklist `database/SKILL.md` |
| 6 | `runtime/topology.md` como fuente de verdad del entorno | `skills/database/runtime/topology.md` (+ sección en `database/SKILL.md`) |
| 7 | Bypass con rastro: post-commit compara tree aprobado vs HEAD; `--no-verify` queda en `specs/_bypass.log` con hash y motivo; pre-push lo lista | `.cursor/scripts/sdd/sdd-gate.mjs` |
| 8 | Higiene: incidente → señal/pregunta/gate, nunca párrafo; plantilla de postmortem; anécdotas de incidentes con gate existente recortadas | `rules/constitution.mdc`, `templates/postmortem.md`, trims en `database/SKILL.md`, `sdd-verify.md`, `sdd-workflow.mdc` |

## Instalar
Todo vive en `.cursor/`. `cp -r .cursor <repo>/ && sh .cursor/setup.sh`. Guía: `.cursor/INICIO.md`.

## (histórico) Instalar sobre lo que ya tenías
```bash
cp -r .cursor scripts .githooks <repo>/   # .cursor/scripts/sdd/{check,verify}-receipt.mjs y receipt.test.mjs quedan iguales
cd <repo> && npm run sdd:hooks             # (core.hooksPath .githooks — como ya lo tenías)
node --test .cursor/scripts/sdd/                   # 16 tests: 8 del recibo (tuyos) + 8 del gate
```
Qué cambió respecto a tu `.cursor/githooks/pre-commit`: ahora encadena `sdd-gate.mjs pre-commit` **antes** de `check-receipt.mjs`. Se agregan `post-commit` (registro de bypass) y `pre-push` (gate sobre el rango + lista de bypasses). Nada de tu receipt se toca.

Cómo se reparten: el **gate** decide *si hace falta spec* (señales del diff); el **recibo** decide *si lo que se commitea fue verificado* (tree hash + 400 líneas). El bypass se detecta comparando `HEAD^{tree}` con `.sdd/receipt.json.tree` — no hay marker propio. Si falta `.cursor/sdd.paths.json`, el gate avisa y se desactiva; el recibo sigue bloqueando.

## Convenciones nuevas que el agente y vos tienen que cumplir
- `specs/<feature>/explore.md` tiene `## Propiedades del cambio`.
- `specs/<feature>/spec.md` tiene `## Paths en scope` (globs) y termina en `Aprobado por dev: YYYY-MM-DD` (la fecha la ponés vos; el agente deja `PENDIENTE`).
- `specs/_bypass.log` se commitea; nunca se edita a mano.
- `database/runtime/topology.md`: completalo antes del próximo cambio recurrente. Hoy tiene `?`.

## Primer paso sugerido
1. `bash scripts/install-sdd-hooks.sh`
2. Correr el gate sobre el rango del incidente del sábado: `git diff --name-only b9abbd3~1..b9abbd3` y `node .cursor/scripts/sdd/sdd-gate.mjs pre-push` con ese rango — tiene que rechazar. Si no rechaza, falta una señal en `sdd.paths.json` (ajustá los globs a tu estructura real de carpetas: los que puse son suposiciones).
3. Completar `topology.md`.

## Suposiciones que verificar
- Globs en `sdd.paths.json` (`src/**/wallet/**`, `src/**/v2/**`, etc.) — ajustar a la estructura real.
- Node ≥ 18 disponible en los hooks (igual que el recibo).
- `.sdd/` en `.gitignore` (como en tu `receipt.test.mjs`); si no, el post-commit lee un recibo stale y puede registrar falsos bypass.
- `origin/HEAD` existe para el pre-push de ramas nuevas (si no, cae al root commit).

## Engram + CodeGraph (agregado después)
- `explore.md` ahora exige **tres** secciones, chequeadas por el gate: `## Memoria previa consultada` (Engram: qué se leyó, con IDs, o "sin resultados"/"no disponible"), `## Blast radius (codegraph)` (salida de `codegraph impact` por símbolo, o "sin .codegraph/"), `## Propiedades del cambio`.
- Engram deja de ser solo-escritura: `mem_search` + `mem_get_observation` en paso 0 de explore; `mem_context` como paso 0 de toda sesión SDD; el **padre** hace el `mem_save` del explore (no la subagente). Tools en uso: 8 + `mem_review` mensual tuyo. `engram.mdc` lista cuáles no usa el agente.
- CodeGraph: `codegraph index` en `post-checkout`/`post-merge` (hooks nuevos) y **agregalo como primer gate en tu `sdd.receipt.json`**: `"index": "codegraph index"`.
- Verificación inicial sugerida: `engram stats` / `engram projects list` — si Virtumall tiene pocas observaciones, los saves de la subagente nunca llegaron.

## Criterio senior/arquitecto (ADR, número medido, NFR, fitness function)
- `decisions/` + `.cursor/templates/adr.md` (formato MADR 4.0 reducido: status/contexto/opciones/decisión/consecuencias/confirmación; inmutable, `superseded by`).
- `sdd-design`: sección `## ADR` obligatoria si explore marcó no-reversible / consumidor externo o la propuesta agrega componente de runtime; si no aplica, se declara "puerta de doble sentido".
- `sdd-propose`: `## Evidencia medida` obligatoria antes de agregar cola/cache/realtime/scheduler/exporter (número, fuente, fecha, auditoría de chatty I/O). Sin número → "seguir con lo simple y medir".
- `sdd-spec`: NFR pedido → costo al lado + pregunta "¿qué decisión se rompe si llega más tarde?" al checkpoint. Línea opcional `ADR: decisions/NNNN-x.md`; el gate exige que exista y esté `accepted` (test nuevo, 9/9).
- `.dependency-cruiser.cjs`: fitness function de capas. `npm i -D dependency-cruiser`, script `sdd:arch`, y agregalo como gate en `sdd.receipt.json`. **Las regex de paths son una suposición** (`<módulo>/{domain,application,infrastructure,presentation}`): ajustalas a tu estructura real antes de activarlo como gate.

## Archivos de integración
- `.cursor/sdd.receipt.json` y `.cursor/setup.sh` reemplazan a `sdd.receipt.example.json` y `package.scripts.snippet.json`; ya no hace falta tocar `package.json`.

## (histórico) Archivos de integración
- `sdd.receipt.example.json`: tus gates + `index` (CodeGraph), `arch` (dependency-cruiser) y `sdd-self-test`. Copiá sobre tu `sdd.receipt.json`.
- `package.scripts.snippet.json`: scripts `sdd:arch`, `sdd:gate`, `sdd:test` y la devDependency.

## Qué es de gentle-ai y qué no (para que no haya confusión)
- **De gentle-ai (upstream):** la *idea* de recibo atado al tree hash y validado en commit/push/PR, y la de "riesgo derivado por evidencia, no por juicio del agente". Upstream lo implementa dentro del binario Go (`gentle-ai review …`), que instala sus propios hooks; no publica `.cursor/githooks/` ni `scripts/` como los tuyos. Y hoy sus gates son **informativos** por diseño (no bloquean).
- **Tuyo (ya lo tenías):** `.cursor/scripts/sdd/{check,verify}-receipt.mjs` + `.cursor/githooks/pre-commit` — port casero y más estricto que upstream (bloquea).
- **Mío (nuevo):** `.cursor/scripts/sdd/sdd-gate.mjs`, `sdd.paths.json`, `post-commit`/`pre-push`/`post-checkout`/`post-merge`, `gate.test.mjs`, plantillas, `decisions/`, `.dependency-cruiser.cjs`. Sigue la forma de tus scripts, no la del binario de gentle-ai. Si un día querés migrar al binario, lo que se pierde es el bloqueo; lo que se gana es el freeze del candidato y la review nativa.
