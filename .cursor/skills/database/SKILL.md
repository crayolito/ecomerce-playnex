---
name: database
description: "Trigger: migraciones, esquema, entities, queries, repositories, transacciones, índices, migraciones en deploy/arranque, deploy que falla por BD. Reglas de BD y qué referencia leer; esquema por INDICE.md + tablas/, nunca el dump."
license: Apache-2.0
metadata:
  author: kit
  version: "2.0"
---

# Skill: Base de datos

> Agnóstico al motor. El proyecto puede usar PostgreSQL, MySQL, SQL Server, Oracle, MongoDB u otro —
> estas reglas se TRADUCEN al motor del proyecto, no se asume ninguno.

## Activation Contract

Cargar SIEMPRE que la tarea cree/modifique/corrija migraciones, toque entities con impacto en schema, escriba queries en repositories, cambie cómo corren las migraciones en el deploy/arranque, o cuando un deploy falle por errores de DB.

## Hard Rules

- **Esquema real, no memoria:** `schema/notes.md` → `schema/INDICE.md` → SOLO `schema/tablas/<tabla>.sql` de lo que toca la tarea, más las vecinas `→`/`←` si cruza la relación. Nunca el dump completo (tampoco con `cat`/`head`/`sed`) ni `grep "CREATE TABLE"` solo.
- **`schema/` vacío → NO asumas nada:** preguntá al dev. Si diverge de la BD real, señalalo.
- **Borrar datos:** dump local y confirmación del dev ANTES (`.cursor/skills/backend-reference/references/data-safety.md`).
- **Nunca un cambio destructivo en un paso:** expand → migrar → contract, en deploys separados.
- **Migraciones NO acopladas al arranque:** paso de deploy separado. Tocar el comando de arranque = riesgo ALTO.
- **DDL con evidencia:** cada tabla/columna citada se verifica contra `schema/`. Toda migración es idempotente y declara su reversa.
- **Queries:** ninguna dentro de un loop (N+1); paginar en la query; verificar y mutar en UNA operación atómica; sin I/O externo dentro de una transacción; unicidad de negocio = constraint.

## Decision Gates

Lectura OBLIGATORIA antes de escribir. Si aplican varias filas, leé todas juntas, en un solo lote.

| La tarea toca... | Leé |
|---|---|
| Migración, entity que cambia schema, backfill, arranque/deploy, migración rota | `references/migraciones.md` |
| Query, repository, transacción, concurrencia | `references/queries.md` |
| Índice o constraint nuevo | `references/migraciones.md` + `references/queries.md` |
| `schema/` vacío, desactualizado o distinto de la BD real | `references/esquema.md` |
| Cron, cola, poll o infra | `runtime/topology.md` (vacío → preguntá) + `references/esquema.md` |
| Verificar o auditar | `references/verificacion.md`; las otras filas solo si un punto falla o hay duda |

## Execution Steps

1. Leé el esquema en el orden de arriba.
2. Leé las referencias de tu fila.
3. Escribí el cambio citando la evidencia de cada tabla/columna.
4. Tras una migración: `dbmate dump` (o el dump del proyecto) → `node .cursor/scripts/db/schema-index.mjs` → commit de los tres juntos.
5. Corré `references/verificacion.md` antes de dar por terminado.

## Output Contract

Informá: tablas leídas, evidencia del DDL, reversa (o por qué es irreversible), checks corridos y referencias cargadas.
