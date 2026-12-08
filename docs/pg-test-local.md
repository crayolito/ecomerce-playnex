# Postgres de test local (todas las suites con BD)

Política: `.cursor/skills/database/runtime/topology.md` → **Entornos de datos**.

Target: Docker `postgres:18` en loopback, BD/rol `playnex_test`,
`cluster_name=playnex-local-test`.
Nunca VPS / Dokploy / host no-loopback → `TEST_REMOTE_REFUSED`.

Puerto canónico: `127.0.0.1:5433`.
Puerto legacy `:15437` (túnel SSH histórico) → `TEST_PORT_REFUSED` salvo
`PLAYNEX_ALLOW_LEGACY_TEST_PORT=1` (no recomendado).

## Levantar

```bash
docker run -d --name playnex-pg-test \
  -e POSTGRES_USER=playnex_test \
  -e POSTGRES_PASSWORD='…' \
  -e POSTGRES_DB=playnex_test \
  -p 127.0.0.1:5433:5432 \
  postgres:18 \
  -c cluster_name=playnex-local-test
```

`DATABASE_URL_TEST` en `.env.local` (sin imprimir DSN) → `…@127.0.0.1:5433/playnex_test`.
Fallback: `reports/mutation/local-pg.env` (gitignored; también `**/local-pg.env`).

## Guards (fuente: `resolveAndAssertTestUrl`)

- `assertAllowedTestDsn` — rol/DB `playnex_test`.
- `assertLocalTestDbUrl` — loopback + puerto `5433` (o legacy con flag).
- `assertTestClusterIdentity` — `SHOW cluster_name` = `playnex-local-test`.
- Sesión de agente: DSN no local / cluster incorrecto → detener y reportar.

## Por qué solo LOCAL

Suites con migración/TX son destructivas. Host+puerto solos no bastan: un túnel
en loopback aparenta local; `cluster_name` identifica el contenedor Docker.
