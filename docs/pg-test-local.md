# Postgres de test local (todas las suites con BD)

Política: `.cursor/skills/database/runtime/topology.md` → **Entornos de datos**.

Target: Docker `postgres:18` en loopback, BD/rol `playnex_test`.
Nunca VPS / Dokploy / host no-loopback → `TEST_REMOTE_REFUSED`.

Puerto canónico de política: `127.0.0.1:15437`. El harness en `scripts/` puede preferir `:5433` y tratar `:15437` como túnel histórico → deuda de scripts.

## Levantar

Publicar Postgres 18 en loopback con BD y rol `playnex_test`.
`DATABASE_URL_TEST` en `.env.local` (sin imprimir DSN).
Fallback: `reports/mutation/local-pg.env` (gitignored).

## Guards

- `assertAllowedTestDsn` — rol/DB `playnex_test`.
- `assertLocalTestDbUrl` — solo loopback.
- Sesión de agente: DSN no loopback → detener y reportar.

## Por qué solo LOCAL

Suites con migración/TX son destructivas.
