# Migraciones dbmate (PlayNexStore)

## Contrato: migrate ≠ boot

`dbmate up` / `node scripts/dbmate.mjs up` es un **paso de deploy aparte**.

| Pieza | ¿Corre migrate? |
|---|---|
| Dockerfile `CMD ["node","server.js"]` | **No** |
| `next start` / `npm start` | **No** |
| `instrumentation.ts` | **No** (no existe hoy; no agregarlo con migrate) |
| Paso deploy Dokploy / runbook | **Sí** — con rol migrador, tras OK DEV |

Fallo de migrate = deploy rojo; el contenedor Next previo sigue sirviendo tráfico.

## Artefactos

| Archivo | Rol |
|---|---|
| `db/migrations/0001_baseline.sql` | Baseline = contenido canónico de `.cursor/skills/database/schema/schema.sql` |
| `.dbmate.yml` | `migrations_dir` + `schema_file` (canónico skill) |
| `scripts/dbmate.mjs` | Wrapper: flags + URL; no se importa desde la app |

Naming: prefijo `0001_` (dbmate ordena lexicográficamente). Migraciones futuras: `0002_*.sql` o timestamp `YYYYMMDDHHMMSS_*.sql`.

## Uso local (vía túnel)

1. Túnel activo (`docs/postgres-tunnel.md`) → `127.0.0.1:15437`.
2. DSN con rol migrador (prod/qa) o `playnex_test` / base `playnex_test`.
3. Comandos:

```bash
export DATABASE_URL='postgres://playnex_test:...@127.0.0.1:15437/playnex_test?sslmode=disable'
node scripts/dbmate.mjs status
node scripts/dbmate.mjs up
```

Tras migraciones posteriores a `0001`, regenerar el canónico (`dbmate dump` vía wrapper actualiza `schema_file`).

## Verificación (AC-T5)

```bash
npm run test:migrations
```

Sin `DATABASE_URL` el script corre asserts estructurales y deja el apply PG **gated** a Unidades OPS. Con URL a `*_test`, ejercita happy path + SQL roto → exit ≠ 0.
