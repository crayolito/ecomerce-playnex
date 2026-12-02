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
3. Costo asumido de este caso: `specs/` y `_bypass.log` separados por repo, y una feature full-stack = dos ciclos (uno por lado).

## Día 1 en un proyecto nuevo (5 minutos)

```sh
cp -r /ruta/al/kit/.cursor .          # una sola carpeta
sh .cursor/setup.sh                   # hooks, .gitignore, specs/, decisions/, dependency-cruiser, tests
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

1. Pedís algo. Paso 0 del agente: `mem_context` (Engram). Si el diff va a tocar un path de `sdd.paths.json`, arranca SDD.
2. `explore.md` trae tres secciones obligatorias: memoria previa, blast radius (CodeGraph), propiedades del cambio.
3. `spec.md` trae `## Paths en scope` (globs concretos: `src/**` no vale) y termina en `Aprobado por dev: PENDIENTE`. **Vos la sellás:** `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/<feature>` (fecha + hash del contenido; editar el spec la invalida). Sin eso el commit no entra. Al cerrar la feature, archive mueve la spec a `specs/_done/`.
4. Si es puerta de un solo sentido (no reversible, consumidor externo, componente de runtime nuevo): `design.md` cita o crea un ADR en `decisions/`. **Vos lo pasás a `status: accepted`.**
5. `npm run` nada: el hook de pre-commit corre el gate y el recibo. El pre-push repite el gate sobre el rango.
6. `--no-verify` funciona, pero queda en `specs/_bypass.log` con hash y motivo (`SDD_BYPASS_REASON="..."`). Commiteá el log.

## Tareas periódicas tuyas

- Mensual: `mem_review` en Engram (memorias vencidas) y revisar `specs/_bypass.log`.
- Al editar una regla con "Código de lectura" al final (`constitution-codigo`, `constitution-fases`, `herramientas-detalle`): `node .cursor/scripts/sdd/read-proof.mjs stamp`. Si no, el test del kit falla y las specs en curso tienen que releerla (a propósito).
- Mensual (proyectos Next): release de seguridad en nextjs.org/blog → subir el patch; si cambió el soporte, actualizar `skills/nextjs-reference/references/versiones-seguridad.md` (único archivo con fechas de Next).
- Cada cambio de infra: actualizar `topology.md`.
- Cada incidente: `.cursor/templates/postmortem.md`. Una sola pregunta: ¿qué gate lo hubiera rechazado? La respuesta va a `sdd.paths.json`, a `Propiedades del cambio` o a un test. Nunca a una regla nueva.

## Verificar que está vivo

```sh
node --test .cursor/scripts/sdd/*.test.mjs      # 17 tests del kit
git config core.hooksPath                       # → .cursor/githooks
echo "x" > src/wallet/probe.ts && git add . && git commit -m probe   # debe RECHAZAR (si wallet está en paths)
```

## Mapa de la carpeta

```
.cursor/
├─ INICIO.md            ← esta guía
├─ CAMBIOS.md           ← qué se cambió respecto al kit original y por qué
├─ setup.sh             ← instalador
├─ sdd.paths.json       ← señales del diff que exigen spec        (ajustar)
├─ sdd.receipt.json     ← gates del recibo                         (ajustar)
├─ dependency-cruiser.cjs ← fitness function de capas             (ajustar)
├─ githooks/            ← pre-commit, post-commit, pre-push, post-checkout, post-merge
├─ scripts/sdd/         ← sdd-gate, check-receipt, verify-receipt + tests
├─ templates/           ← adr.md, postmortem.md, presets de señales y de capas (backend / frontend / nextjs)
├─ rules/ agents/ skills/ ← lo que Cursor carga
└─ mcp.json             ← Engram, CodeGraph
```
