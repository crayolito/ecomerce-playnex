# stack-ronda-10 — instalar stack .cursor ronda 10 en PlayNexStore

Objetivo: instalar la versión final del stack desde `cursor-stack-final.zip`, correr setup y tests del kit, actualizar `Lectura:` de los ODD abiertos y commitear en rama nueva. Branch: `chore/cursor-stack-ronda-10`. Runner: `node --test .cursor/scripts/sdd/*.test.mjs`.

Estado: cerrada

## Specs

- **S1** — Instalar el kit de `.cursor` desde el zip conservando los archivos LOCALES de `.cursor/mcp.json` y los declarados en `kit.manifest.json` (se usó `sync-kit.mjs`, respetando también `sdd.receipt.json`, `sdd.worktrees.json` y `skills/database/schema/**`). `mcp.json` queda intacto.
- **S2** — Correr `sh .cursor/setup.sh`: hooks en `core.hooksPath=.cursor/githooks`, `.cursorignore` con los patrones de `cursorignore.mjs`, esquema reindexado.
- **S3** — Tests del kit con `node --test .cursor/scripts/sdd/*.test.mjs`: todos verdes (111/111). Fallos de proyecto (cacheComponents, scripts npm faltantes) se listan aparte.
- **S4** — Conflicto receipt/test: el proyecto mantiene 27 gates (`test:observabilidad-db` agregado en `e86c10d`) y el kit ronda 10 trajo `receipt-config.test.mjs` esperando 26. Decisión del dev (2026-12-18): mantener 27 gates y restaurar el test a 27, declarando acá el porqué antes de tocarlo: el assert original de `e86c10d` era correcto para la configuración local; revertirlo hacía fallar el kit contra la config real del proyecto.
- **S5** — `sdd-gate.mjs status`: actualizar `Lectura:` de los ODD de zona sensible abiertos al código actual de `constitution-fases.mdc` (`932b5e9e`) tras releerla.
- **S6** — Hooks: confirmar `hooks.json` con los 5 hooks (`sessionStart`, `subagentStart`, `postToolUse`, `postToolUseFailure`, `preCompact`), smoke test sin errores, y reportar si el bloque "Arranque del stack" llega al contexto del agente.
- **S7** — Commit en rama nueva con mensaje exacto `chore(cursor): stack ronda 10 — hooks, freno de bucles, ODD sin restos de SDD`, sin `Co-authored-by` ni atribución a IA/Cursor. Solo cambios del stack; no incluir el trabajo sin commitear de otra feature (`src/features/vemper/**`, `tests/vemper/**`, `odd/tasks/proveedores-categoria-proveedor.md`). Push y merge solo con orden explícita del dev.

## Tasks

- [x] T1 — S1–S3 — inline — sync-kit + setup + tests del kit.
- [x] T2 — S4 — inline — restaurar `receipt-config.test.mjs` a 27 gates.
- [x] T3 — S5 — inline — actualizar `Lectura:` en los 3 ODD abiertos.
- [x] T4 — S6 — inline — verificar hooks y reportar contexto.
- [x] T5 — S7 — inline — rama nueva + commit del stack (`44efe29`), push/merge a `main` (`2b5b507`).

## Log

- L1 (2026-12-18): Pedido del dev: instalar stack final desde zip, conservar mcp.json, correr setup, tests y status, actualizar Lectura de ODD abiertos, verificar hooks, commitear en rama nueva con mensaje exacto sin atribución IA; push/merge solo cuando lo diga.
- L2 (2026-12-18): Instalación con `sync-kit.mjs` (31 archivos del kit) preservando locales; setup ok (.cursorignore 18 patrones, esquema 55 objetos). Tests iniciales: 110 pass / 1 fail (`receipt-config.test.mjs` 27 vs 26).
- L3 (2026-12-18): Dev decide mantener 27 gates y restaurar el test a 27 (S4) y commitear solo el stack en rama nueva (S7). Se restaura `receipt-config.test.mjs` al assert de 27 gates de `e86c10d` y se declara el ajuste en S4 antes de tocarlo.
- L4 (2026-12-18): Pedido textual del dev: «go de una ves este chat tieneq ue morir termina todo lo pendiente». Se completa el cierre: commit `44efe29` en `chore/cursor-stack-ronda-10`, merge `--no-ff` a `main` (`2b5b507`) con `npm run sdd:verify` verde (schema-index, typecheck, lint, arch, unit, sdd-self-test; recibo tree `4a57c0c590f2`, 6 gates), push a `origin/main`, borrar rama local y cerrar el documento. La feature `proveedores-categoria-proveedor` quedó intacta y sin commitear, fuera de alcance.
