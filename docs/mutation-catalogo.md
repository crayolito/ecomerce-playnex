# Mutation testing — catálogo (precios)

Postgres de test **solo local** (loopback). Los tests de mutación son destructivos (esquema/TX); nunca contra el VPS vía túnel salvo `ALLOW_TUNNEL_MUTATION=1` / `ALLOW_TUNNEL_TEST=1` (no recomendado). Suites generales con BD: `docs/pg-test-local.md`.

## Levantar Postgres local (descartable, afinado)

Preferí el helper (crea rol/BD + `local-pg.env`):

```bash
node reports/mutation/_setup-local-pg-tuned.mjs
node reports/mutation/_dbmate-local-up.mjs
```

Equivalente Docker (flags de velocidad **solo** en este contenedor de test):

```bash
docker run -d --name playnex-pg-test \
  -e POSTGRES_PASSWORD=local_super_test_only \
  -p 127.0.0.1:5433:5432 \
  --tmpfs /var/lib/postgresql:rw,size=1073741824 \
  postgres:18 \
  -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=40
```

DSN: `127.0.0.1:5433` / BD+rol `playnex_test` (ver `reports/mutation/local-pg.env`, gitignored).

## Cómo correr

| Uso | Comando | Config |
|-----|---------|--------|
| Diario (incremental) | `npm run mutation:catalogo` | `stryker.catalogo.config.json` (`incremental: true`) |
| Gate de cierre | `npm run mutation:catalogo:gate` | `stryker.catalogo.gate.config.json` (`incremental: false`, `break: 100`) |
| 2phase (suite rápida) | `npm run mutation:catalogo:2phase` | `stryker.catalogo.2phase.config.json` |

Los scripts npm borran `reports/mutation/INFRA_FAIL` al inicio, exigen host loopback (rechazan `:15437` sin `ALLOW_TUNNEL_MUTATION=1`) y fallan con exit **75** si queda `INFRA_FAIL` al terminar.

**`npx stryker run` directo no está protegido** (no borra/chequea `INFRA_FAIL` ni fuerza el guard en el wrapper). Usá los scripts npm.

## Por qué solo BD local

Suites de mutación golpean PG miles de veces (writes/TX). El túnel remoto (~8 h) además confunde fallos de red con mutantes muertos. El guard escribe `INFRA_FAIL` y el wrapper/pipeline invalidan el paso (exit 75).

## Tiempos de referencia (2026-12-05)

- **A local** (`timeoutMS=20000`, 174 mutantes, 0 survived, score 100): ~**12 min**.
- Antes, mismo suite vía túnel SSH `:15437`: ~**8 h 13 m**.
