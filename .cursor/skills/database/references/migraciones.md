# BD — migraciones

> Leer ANTES de escribir, corregir o cambiar cómo corre una migración. Índice y reglas críticas: `../SKILL.md`.

> Fuentes: patrón expand-contract (Parallel Change, Fowler/Sato), guías de zero-downtime migrations.

## Correctitud contra el schema real — ANTES de idempotencia y ANTES de estilo

> `IF NOT EXISTS` protege contra objetos duplicados, no contra referencias inexistentes. Son dos verificaciones; van las dos. Gate: `test:pg` corre las migraciones reales contra BD efímera.

- **Cada tabla y columna referenciada en DDL se verifica contra `schema/` (o las
  entities si schema/ está vacío y el dev pasó el código) y se CITA la evidencia**:
  `✅ products_categories."categoryId" — existe: product.entity.ts, @JoinTable inverseJoinColumn`.
  Referencia sin evidencia = migración incompleta, no se propone.
- **Trampa ORM**: @ManyToMany + @JoinTable pone las FK en la tabla intermedia, NO en
  la entidad. @ManyToOne sí genera columna propia. Antes de indexar "la columna de la
  relación", determinar en QUÉ tabla la puso el ORM. Nunca deducirlo por el nombre.

## Idempotencia contra DB legacy — el historial puede mentir

> El historial de migraciones puede no reflejar el schema real. Gate: `test:pg` reconstruye desde cero con migraciones reales.

- Toda migración DDL debe sobrevivir contra una DB que YA tiene el objeto:
  `IF NOT EXISTS`, checks en information_schema, guards en drops/renames.
- **Baseline primero**: antes de escribir o correr migraciones en un proyecto con DB
  existente, preguntar: "¿el historial de migraciones de PROD refleja el schema real?"
  Si la respuesta es "no sé" → es bloqueante: se verifica (o se hace el baseline:
  registrar como aplicadas las migraciones cuyo efecto ya está en el schema) antes
  de agregar migraciones nuevas.

## Migraciones y el arranque — PROHIBIDO acoplar sin plan

> Migración acoplada al boot = migración rota es apagón total. Gate: archivos de arranque están en `sdd.paths.json` (spec obligatoria).

- Por defecto, las migraciones corren como **paso de deploy separado**: si fallan,
  falla el deploy con el servicio anterior todavía sirviendo tráfico.
- Si el dev insiste en correrlas al boot: declarar explícito el modo de fallo
  ("migración rota = servicio caído") y exigir el gate previo (abajo).
- Todo cambio al comando de arranque (nixpacks, Dockerfile, entrypoint, Procfile)
  se trata como cambio de infraestructura de riesgo ALTO, nunca como "trivial de
  1 archivo": lista qué corría antes, qué corre ahora y el nuevo modo de fallo.

## Gate ejecutable — la única garantía real

- Ninguna regla de agente garantiza el 100%. El respaldo determinístico es correr
  TODAS las migraciones contra un motor efímero limpio (y, mejor, contra un dump
  de schema de prod) en CI o pre-deploy. Si el repo tiene `scripts/verify-migrations.sh`
  o equivalente, recordarle al dev correrlo antes de commitear una migración; si no
  existe, recomendarlo una vez.

## Migraciones — las reglas que evitan tirar producción

### Versionadas y chicas
- Toda alteración del esquema es una migración versionada en el repo, junto al código — nunca un ALTER a mano en la BD.
- Una migración hace UNA cosa. Si falla, el radio del problema es chico y se debuggea fácil.
- Secuenciales y con nombre descriptivo: `0007-add-status-to-orders`.

### Expand-contract — NUNCA cambios destructivos en un paso
El patrón para todo cambio que rompe (renombrar, cambiar tipo, borrar) con el sistema corriendo:

```
# MAL — renombrar en un paso
ALTER TABLE users RENAME COLUMN user_name TO username;
# → el código viejo que sigue corriendo referencia user_name → roto en el instante

# BIEN — expand → migrar → contract (deploys separados)
1. EXPAND:   agregar `username` junto a `user_name`. Nada existente cambia. Deploy.
2. MIGRAR:   backfill de datos (en lotes si la tabla es grande);
             el código nuevo escribe en ambas y lee de la nueva. Deploy.
3. CONTRACT: cuando nada referencia `user_name`, borrarla. Deploy separado —
             puede ser días después. El contract nunca va junto al expand.
```
- Regla mental: **primero agregás lo nuevo, al final borrás lo viejo — nunca al revés, nunca junto.**
- Cada paso es reversible por sí solo; el rollback es "volver un paso", no "restaurar backup". **Esto vale para cambios de ESQUEMA. Para DATOS borrados no alcanza: el rollback de esquema no revive filas — antes de cualquier borrado va un dump local (constitución → Datos destructivos, `.cursor/skills/backend-reference/references/data-safety.md`).**

### Trampas clásicas de migración (chequear SIEMPRE antes de generarla)
- **Referencia inexistente** → toda tabla/columna citada en el DDL verificada contra `schema/` con evidencia (sección Correctitud — la trampa #1 de ESTE proyecto).
- **NOT NULL sin default sobre tabla existente** → falla o bloquea la tabla. Agregar nullable o con default; endurecer a NOT NULL después del backfill.
- **Índices sobre tablas grandes** → crear en modo no bloqueante si el motor lo permite (PG: `CREATE INDEX CONCURRENTLY`; otros motores: su equivalente online).
- **Backfills masivos en una sola query** → en lotes, en background. Una migración que tarda milisegundos con 100 filas puede tardar horas con millones.
- **Borrar "esa columna que nadie usa"** → verificar consumidores ocultos (reportes, integraciones, scripts) antes del contract.
- Toda migración declara su reversa (down) o documenta explícitamente por qué es irreversible.

### Al CORREGIR una migración rota — auditoría, no solo parche
- Verificar TODAS las demás sentencias del mismo archivo contra `schema/` (el error suele venir en lote).
- Barrer las otras migraciones del repo buscando la misma clase de error y reportar, aunque sea "sin hallazgos".
- Confirmar el estado transaccional: qué quedó aplicado tras el ROLLBACK y si la migración re-corre en el próximo deploy.
- Señalar la causa sistémica si existe (ej. migraciones acopladas al boot) — el parche destraba; el reporte debe decir qué cambio estructural evita la repetición.
