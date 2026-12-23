# Seguridad de datos — dump antes de borrar, hard-delete con respaldo

> Detalle de la cláusula "Datos destructivos" de la constitución (que es la que manda).
> Estrategia elegida por el dev: **hard-delete + backup**, NO soft-delete.
> El borrado físico se permite; lo que NO se permite es borrar sin dump previo y sin aviso.

## El caso que esto previene (real)

Un borrado en cascada arrastró 246 productos. No fue el agente ni una migración: un delete en el admin + `ON DELETE CASCADE`. El vacuum limpió las filas muertas y no hubo de dónde recuperar, porque **nunca existió un backup y nadie hizo un dump antes de borrar.** Esta referencia existe para que eso no dependa de que alguien se acuerde.

## Regla 1 — El AGENTE dumpea antes de borrar (lo que más importa)

Aplica a cualquier borrado que el agente ejecute o escriba: migración destructiva, script de mantenimiento, seed que reemplaza, delete de limpieza, `TRUNCATE`, `DROP`.

**Orden obligatorio:**

1. **Dump primero.** Respaldar las tablas afectadas a un archivo con timestamp DENTRO del proyecto, antes de tocar dato:
   ```bash
   # tablas puntuales
   pg_dump "$DATABASE_URL" -t catalogos -t productos --data-only \
     -f "backups/pre-delete-$(date +%Y%m%d-%H%M%S).sql"
   ```
   Si no hay forma de dumpear (sin acceso, sin `pg_dump`, entorno que no lo permite) → **no se borra**: se para y se avisa que falta el respaldo.
2. **Avisar estricto y parar (🔔).** Antes de ejecutar, el agente reporta: qué tablas, cuántas filas, y el alcance del cascade. Ejemplo: *"Esto borra 1 catálogo → arrastra 246 productos vía CASCADE. Dump guardado en `backups/pre-delete-20250819.sql`. ¿Ejecuto?"*. Sin confirmación explícita, no corre.
3. **Ejecutar solo con OK.** Recién ahí el borrado real.

**Nunca** un borrado "de paso" dentro de un cambio más grande sin que se vea como paso propio. Si el diff borra datos, ese borrado es un checkpoint, por chico que parezca.

## Regla 2 — Cascade sobre datos de negocio = revisión, no default

- `ON DELETE CASCADE` sobre relaciones de negocio (catálogo→productos, usuario→órdenes) es un footgun: borra en silencio y en volumen. Preferí `ON DELETE RESTRICT` y borrado explícito y visible en la aplicación.
- Si el negocio necesita cascade, el endpoint/acción destructiva lleva **guardia**: confirmación que muestra el alcance ("se irán N registros") + audit log de quién borró qué y cuándo.
- la exploración (ODD)/`auditor` marcan 🔴 cualquier cascade de negocio nuevo o existente sin guardia. la verificación (skill `verificacion`) no archiva una feature de borrado sin dump-previo + guardia + audit.

## Regla 3 — Producción por defecto no va sin backup declarado

- Hard-delete exige red de seguridad a nivel infra: **dump diario automático de PostgreSQL, retención 7–14 días.** (`pg_dump` por cron/job del proveedor; guardar fuera de la misma máquina.)
- Antes de un import/replace grande (ej. Excel de productos): exportar el estado actual primero y guardar el archivo. El import es una operación destructiva encubierta.
- "El rollback es volver un paso" (expand-contract de migraciones) NO cubre datos borrados. Para datos, el respaldo es el dump. Reconciliá esto con `database/SKILL.md`: expand-contract sigue vigente para ESQUEMA; para DATOS borrados, dump.
- Excepción puntual: una operación nombrada puede avanzar sin backup solo con autorización explícita del dueño final, aceptación documentada del riesgo de pérdida total y RPO/RTO no definidos, y registro en su ODD y en la documentación operativa. No cuenta como backup ni autoriza operaciones posteriores; las reglas de dump previo y confirmación para borrados siguen obligatorias.

## Checklist de cierre, `Estado: cerrada` (lo chequea la verificación (skill `verificacion`))

- [ ] Toda operación que borra datos hizo dump local con timestamp ANTES, y avisó el alcance
- [ ] Ningún `CASCADE` de negocio nuevo sin guardia (confirmación + audit log)
- [ ] Endpoint/acción destructiva: confirmación que muestra cuántos registros caen
- [ ] Si es feature que va a producción: existe (o se declara como requisito de deploy) el dump diario
- [ ] Import/replace masivo: se exportó el estado previo primero
