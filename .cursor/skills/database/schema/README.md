# schema/ — PlayNex Store

DDL canónico del esquema: [`schema.sql`](./schema.sql) — PostgreSQL **18** (`uuidv7()` nativo).
Reglas y convenciones del esquema: [`notes.md`](./notes.md).

- **Migraciones:** `dbmate`, versionadas y chicas en `db/migrations/`; `0001_baseline.sql` es el baseline.
  `migrate` es un **paso de deploy aparte**: nunca en el boot de Next ni en el `Dockerfile`.
- **Regenerar el dump:** `dbmate dump` en LOCAL tras aplicar migraciones (ver `notes.md` y `docs/dbmate-migrate.md`).
- No usar Virtumall ni Prisma como fuente de verdad de este esquema.
