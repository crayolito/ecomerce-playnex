# INICIO — cómo instalar este kit en un proyecto nuevo

> Guía para humanos. No es una regla: Cursor solo carga `rules/`, `agents/` y `skills/`; este archivo lo ignora.


## Instalación según cómo viva tu proyecto

**Caso A — UN repo (Next.js fullstack, monorepo, proyecto suelto):**
```bash
cp -r <kit>/.cursor .        # el kit entero en la raíz del repo
sh .cursor/setup.sh
cp .cursor/templates/sdd.paths.backend.json .cursor/sdd.paths.json   # o el preset frontend; ajustá TUS señales
```
**Next.js (front + back en el mismo repo):** usá los presets de Next en vez de los de arriba:
```bash
cp .cursor/templates/sdd.paths.nextjs.json .cursor/sdd.paths.json
cp .cursor/templates/dependency-cruiser.nextjs.cjs .cursor/dependency-cruiser.cjs
# sdd.receipt.json → "arch": "node .cursor/scripts/sdd/arch-guard.mjs src"   (o: app features lib components, si no usás src/)
```
Nada más: gate, recibo y specs viven acá. `contract-pin` NO hace falta (el gate ve front y back en el mismo diff).

**Caso B — repos SEPARADOS (FRONTEND y BACKEND con su propio .git):**
El kit se instala ADENTRO de cada repo (un `.cursor` en una carpeta padre sin git NO protege nada: el gate resuelve por `git rev-parse --show-toplevel`).
```bash
# en cada repo:
cp -r <kit>/.cursor . && sh .cursor/setup.sh
cp .cursor/templates/sdd.paths.<frontend|backend>.json .cursor/sdd.paths.json   # preset según el lado
```
1. **Fuente única del kit:** creá un repo/carpeta `cursor-kit`. Para actualizar un proyecto: `node .cursor/scripts/sync-kit.mjs <ruta-o-url-del-kit>`. Respeta lo local (`sdd.paths.json`, `sdd.receipt.json`, `mcp.json`, `rules/project.mdc` — lista en `kit.manifest.json`) y jamás borra archivos tuyos. `--dry` para ver qué tocaría.
2. **Contrato entre repos:** el gate no puede cruzar dos repos, así que lo cubre `contract-pin`. En el FRONT:
   `node .cursor/scripts/sdd/contract-pin.mjs set ../BACKEND/openapi.yaml api` (o la URL raw del repo del back), commiteá `.cursor/contracts.lock.json`, y agregá a `sdd.receipt.json`: `"contract": "node .cursor/scripts/sdd/contract-pin.mjs check"`. Si el back cambia el contrato, el verify del front sale rojo hasta que re-pinees a conciencia.
3. Costo asumido de este caso: `odd/tasks/` y `_bypass.log` separados por repo, y una feature full-stack = dos ciclos (uno por lado).

## Día 1 en un proyecto nuevo (5 minutos)

```sh
cp -r /ruta/al/kit/.cursor .          # una sola carpeta
sh .cursor/setup.sh                   # hooks, .gitignore, odd/tasks/, decisions/, dependency-cruiser, tests
```

`setup.sh` es idempotente: se puede correr de nuevo sin romper nada. Deja el kit activo con valores por defecto; lo que sigue es adaptarlo a ESTE repo.

**Hooks (obligatorio en este clon):** `git config core.hooksPath .cursor/githooks` (o `sh .cursor/setup.sh`). Sin eso el pre-commit del kit no corre.

## Los 4 archivos que se ajustan por proyecto

| Archivo | Qué ajustar | Si no lo hacés |
|---|---|---|
| `.cursor/sdd.paths.json` | Globs de paths sensibles (wallet, cron, migrations, rutas públicas) según la estructura real | El gate no exige spec donde debería, o la exige de más |
| `.cursor/sdd.receipt.json` | Comandos reales de typecheck / lint / unit / tests con BD. Borrá los que no existan | Sin recibo no hay commit |
| `.cursor/dependency-cruiser.cjs` | Regex de capas según cómo están las carpetas (`domain/`, `application/`, …). Next: preset `templates/dependency-cruiser.nextjs.cjs` | El gate `arch` falla o no verifica nada. TypeScript ≥ 7 → depcruise cruza 0 módulos; `arch-guard.mjs` lo convierte en rojo: fijá `typescript@5` |
| `.cursor/skills/database/runtime/topology.md` | Cores, RAM, servicios compartidos, exporters, jobs que ya corren, volúmenes | Los presupuestos de cron/endpoint se inventan |

También: `.cursor/skills/database/schema/` (schema real, si el proyecto tiene BD) y `.cursor/rules/project.mdc` (módulos críticos, stack).

## Cómo se trabaja después (lo que hace el agente y lo que hacés vos)

1. Pedís algo. El agente sigue **ODD** (`rules/gentle-ai.mdc`, oficial de Gentle AI): autoriza → explora lo justo → clasifica. Tarea chica: la hace inline, sin archivos. Tarea grande: un solo documento `odd/tasks/<feature>.md` (Specs, Tasks, Log) espejado en Engram.
2. Si toca una zona sensible (`sdd.paths.json`), el documento lleva en la cabecera `Paths:`, `Estado:`, `Lectura:` y `Aprobado por dev:` (ver `rules/odd-kit.mdc`). **Vos aprobás:** `node .cursor/scripts/sdd/sdd-gate.mjs approve odd/tasks/<feature>.md` (o el agente con `--dev-dijo "tus palabras"`). Sin eso el commit no entra.
3. Cada unidad: `npm run sdd:verify` → recibo atado al árbol. Corren `gates`; si toca zona sensible, también `gatesSensibles`.
4. Si es puerta de un solo sentido: `ADR: decisions/<x>.md` en la cabecera. **Vos lo pasás a `status: accepted`.**
5. Al terminar: `Estado: cerrada`. `node .cursor/scripts/sdd/sdd-gate.mjs status` muestra lo abierto.
6. `--no-verify` funciona, pero queda en `odd/tasks/_bypass.log` con hash y motivo (`SDD_BYPASS_REASON="..."`). Commiteá el log.

## Trabajo en paralelo (worktrees) — opcional

Por defecto se trabaja en UN checkout. Para 2–3 features a la vez, cada una en su worktree con slot propio (puerto + BD de tests). Lo crea y lo borra `wt.mjs`; el agente nunca lo hace por su cuenta.

1. **Una vez:** completá `.cursor/sdd.worktrees.json` → `db.create` y `db.drop` (ver `_ejemplo`). Sin eso `wt new` se niega, a propósito.
2. **En Cursor:** no bajes `cursor.worktreeMaxCount` (25 por defecto, por máquina). Su limpieza no mira `git status` y borra lo que quede fuera del tope, commiteado o no. La limpieza real la hace `wt done`.
3. **Abrir:** le decís al agente qué feature va en paralelo; corre `wt.mjs new <feature> --paths "..." --dev-dijo "<tus palabras>"`. Si choca con otra abierta, espera en fila.
4. **Mergear (de a uno):** en `main`: `git merge --no-ff --no-commit feat/<feature>` → `npm run sdd:verify` → `git commit`. El hook `pre-merge-commit` no deja entrar un merge sin recibo del resultado.
5. **Cerrar:** tras el merge, `wt.mjs done <feature>` (carpeta + rama + BD). Lo no mergeado solo con `--descartar` y tus palabras.
6. **Revisión semanal:** `wt.mjs status` (huérfanos, ramas colgadas, choques) y `wt.mjs gc` (borra solo lo mergeado).

Si abrís un worktree desde Cursor (`/worktree`, Agents Window), `.cursor/worktrees.json` corre `wt.mjs setup` y lo registra si hay slot libre; declarale paths con `wt.mjs paths <feature> --paths "..."` o bloquea los `wt new`. Evitá `/best-of-n` seguido: crea un worktree por modelo.

## Hooks de Cursor (`hooks.json`)
- `postToolUse`/`postToolUseFailure` → `hooks/loop-guard.mjs`: mismo error 2 veces → le pide al agente parar y preguntarte. Cursor confirmó que en Shell ese texto se descarta; por eso `scripts/sdd/corto.mjs` repite el freno en su propia salida.
- `preCompact` → `hooks/pre-compact.mjs`: antes de que Cursor resuma el chat, te muestra el prompt para seguir en uno nuevo.
- Salida corta de cualquier comando, con el mismo exit code: `node .cursor/scripts/sdd/corto.mjs "<comando>"` (log entero en `.sdd/salidas/`).
- Diagnóstico manual (Engram, CodeGraph, registro de skills): `node .cursor/scripts/sdd/diagnostico-stack.mjs`.
- `sessionStart` y `subagentStart` NO se usan: en Cursor no llegan al agente / no frenan (probado en vivo, Ronda 10.5).
- Para verlos: Settings → Hooks (ahí aparecen los errores). Para medir el contexto: `/context`.

## Actualizar ODD
`rules/gentle-ai.mdc` y `skills/{_shared,work-unit-commits,chained-pr,skill-registry,judgment-day,branch-pr}` + `agents/jd-*` vienen de gentle-ai (ver `skills/_shared/ORIGEN.md`). **Ojo:** `rules/gentle-ai.mdc` es un núcleo corto y el texto oficial completo está en `skills/_shared/odd/`. `gentle-ai install --agent cursor --scope workspace` pisa ese núcleo con la versión larga (~15k tokens en cada llamada): después de actualizar, volvé a separarlo. `skills.test.mjs` falla si te olvidás. El resto no se edita a mano.

## Tareas periódicas tuyas

- Mensual: `mem_review` en Engram (memorias vencidas) y revisar `odd/tasks/_bypass.log`.
- Al editar `constitution-fases.mdc` (lleva "Código de lectura"): `node .cursor/scripts/sdd/read-proof.mjs stamp`.
- Mensual (proyectos Next): release de seguridad en nextjs.org/blog → subir el patch; si cambió el soporte, actualizar `skills/nextjs-reference/references/versiones-seguridad.md` (único archivo con fechas de Next).
- Cada cambio de infra: actualizar `topology.md`.
- Cada incidente: `.cursor/templates/postmortem.md`. Una sola pregunta: ¿qué gate lo hubiera rechazado? La respuesta va a `sdd.paths.json`, a `Propiedades del cambio` o a un test. Nunca a una regla nueva.

## Verificar que está vivo

```sh
node --test .cursor/scripts/sdd/*.test.mjs      # tests del kit (120; alguno se salta fuera de Next)
git config core.hooksPath                       # → .cursor/githooks
echo "x" > src/wallet/probe.ts && git add . && git commit -m probe   # debe RECHAZAR (si wallet está en paths)
```

## Mapa de la carpeta

```
.cursor/
├─ INICIO.md            ← esta guía
├─ CAMBIOS.md           ← qué se cambió respecto al kit original y por qué
├─ setup.sh             ← instalador
├─ sdd.paths.json       ← zonas sensibles que exigen documento ODD aprobado (ajustar)
├─ sdd.receipt.json     ← gates del recibo: gates + gatesSensibles   (ajustar)
├─ sdd.worktrees.json   ← tope, puertos y BD por slot de los worktrees (ajustar si usás paralelo)
├─ worktrees.json       ← hook de Cursor: al crear un worktree corre wt.mjs setup
├─ hooks.json + hooks/  ← freno de bucles (loop-guard) y aviso de compactación (preCompact)
├─ dependency-cruiser.cjs ← fitness function de capas             (ajustar)
├─ githooks/            ← pre-commit, pre-merge-commit, post-commit, pre-push, post-checkout, post-merge
├─ scripts/sdd/         ← sdd-gate, check-receipt, verify-receipt, wt (worktrees) + tests
├─ templates/           ← adr.md, postmortem.md, presets de señales y de capas (backend / frontend / nextjs)
├─ rules/               ← gentle-ai.mdc (ODD oficial) + odd-kit.mdc (puente) + constitución
├─ agents/              ← auditor + jueces jd-* (Gentle AI)
├─ skills/              ← tus skills + verificacion + skills de Gentle AI
└─ mcp.json             ← Engram, CodeGraph
```
