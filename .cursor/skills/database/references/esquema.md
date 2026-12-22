# BD — esquema y runtime

> Leer cuando `schema/` está vacío, desactualizado o hay que regenerarlo, y ante cambios recurrentes o de infra. Las rutas `schema/` y `runtime/` son de la carpeta de esta skill. Índice y reglas críticas: `../SKILL.md`.

## El apartado del esquema: `schema/`

El esquema del proyecto se consulta por `schema/` de este skill:
- `schema/notes.md` — escrito por el dev: decisiones, invariantes, qué NO tocar, y la línea `Fuente: <ruta al dump real del repo>` (ej. `db/schema.sql` de `dbmate dump`). Una sola copia del DDL: la del repo.
- `schema/INDICE.md` + `schema/tablas/<tabla>.sql` + `schema/_global.sql` — GENERADOS desde el dump por `node .cursor/scripts/db/schema-index.mjs` (determinista; el gate `--check` avisa si quedaron viejos). Cada archivo de tabla trae TODO lo suyo junto: columnas, constraints, FKs, índices, triggers y las funciones de esos triggers.

**Cómo se lee (tokens y calidad):**
1. `notes.md` (reglas del dev) → 2. `INDICE.md` (todas las tablas en una línea: columnas, PK, `→` a quién apunta, `←` quién la apunta) → 3. SOLO `tablas/<tabla>.sql` de las tablas que toca la tarea, más las vecinas por `→`/`←` si el cambio cruza la relación.
- **Nunca** leas el dump completo (está en `.cursorignore`; tampoco con `cat`/`head`/`sed` desde la terminal). En un esquema de ~40 tablas: ~26.000 tokens contra ~3.500–5.700 por tarea con el índice, sin perder nada.
- **Nunca** con `grep "CREATE TABLE"` solo: pg_dump separa FKs, índices y triggers en otros bloques; con grep te perdés ~90 % de las restricciones de la tabla (medido en un esquema real de ~40 tablas).
- Si `tablas/` no existe o el gate dice "desactualizado": corré `node .cursor/scripts/db/schema-index.mjs` y seguí.
- Tras una migración: `dbmate dump` (o el dump del proyecto) → `schema-index.mjs` → commit de los tres juntos.
`schema/` es dato del PROYECTO (lista "local" de `kit.manifest.json`): el kit trae `notes.md` de plantilla y nada más.

**Reglas del apartado:**
1. **Es LA fuente de verdad del esquema.** Antes de escribir cualquier query, migración o entidad, leé lo que hay acá. Los nombres de tablas/columnas/colecciones salen de acá, no de la imaginación.
2. **Si `schema/` está vacío → NO asumas nada.** No inventes tablas, no supongas columnas, no elijas motor. Preguntá al dev: "¿me pasás el esquema o lo diseñamos juntos?" Con esquema diseñado en la conversación, ofrecé guardarlo en `schema/` para que quede como fuente de verdad.
3. **El dev lo cambia cuando quiere.** Hoy PG, mañana Oracle: se reemplaza el contenido de `schema/` y el skill sigue funcionando igual. Nada fuera de esta carpeta depende del motor.
4. **Proyecto existente:** si te integrás a un proyecto hecho y te pasan el script, va acá. Si el esquema real de la BD y el de `schema/` divergen, señalalo — no trabajes contra un esquema desactualizado.

## El apartado de runtime: `runtime/topology.md`

Espejo de `schema/` para el entorno de ejecución: cores/RAM del host, qué otros servicios comparten la máquina, exporters de observabilidad y su estado, intervalos de polling, jobs que ya corren y su cadencia, volúmenes de tablas grandes. **la exploración (ODD) lo lee cuando el cambio es recurrente o de infra**; de ahí salen los N/T/V de la spec. Vacío = el agente pregunta, no asume. El dev lo actualiza cuando cambia la infra; es la única forma de que un exporter caído o un host compartido entren al análisis. **Política:** Entornos de datos en `runtime/topology.md`.
