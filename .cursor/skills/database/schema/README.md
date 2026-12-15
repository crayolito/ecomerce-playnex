# schema/ — esquema de ESTE proyecto (dato local, no del kit)

- `notes.md` — lo escribe el dev: reglas, invariantes y `Fuente: <ruta al dump real>`.
- `INDICE.md`, `tablas/`, `_global.sql` — generados: `node .cursor/scripts/db/schema-index.mjs`. No se editan a mano.

Orden de lectura: notes.md → INDICE.md → solo las `tablas/<tabla>.sql` que toca la tarea. Nunca el dump completo.
