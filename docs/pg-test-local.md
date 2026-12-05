# Postgres de test local (todas las suites con BD)

Target preferido: Docker descartable `postgres:18` en **`127.0.0.1:5433`**, BD/rol `playnex_test`.  
El túnel VPS `:15437` solo con `ALLOW_TUNNEL_TEST=1` o `ALLOW_TUNNEL_MUTATION=1`.

## Levantar

```bash
node reports/mutation/_setup-local-pg-tuned.mjs
node reports/mutation/_dbmate-local-up.mjs
```

Equiv. Docker (flags de velocidad **solo** en este contenedor):

```bash
docker run -d --name playnex-pg-test \
  -e POSTGRES_PASSWORD=local_super_test_only \
  -p 127.0.0.1:5433:5432 \
  --tmpfs /var/lib/postgresql:rw,size=1073741824 \
  postgres:18 \
  -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=40
```

DSN en `reports/mutation/local-pg.env` (gitignored). El harness lo carga **solo si** no hay `DATABASE_URL_TEST` / `DATABASE_URL` en el entorno.

## Guards

- `assertAllowedTestDsn` — rol/DB (`playnex_test`).
- `assertLocalTestDbUrl` — loopback + rechazo `:15437` sin allow (`openHarnessPool`, `ensureSchemaOnce`, runners Acceso/Catálogo, `verify-migrations`, `migration-0003`, mutation).
- Mutation además: `INFRA_FAIL` + exit 75 (`docs/mutation-catalogo.md`).

## npm scripts

| Script | Qué corre | BD | wall medido |
|--------|-----------|----|------------:|
| `npm run test:unit` | smokes + keyring + dbmate unit | no | **~23 s** (overhead npm×7; tests ~3 s) |
| `npm run test:integration` | acceso + catálogo + `test:pg` | sí (local) | **~44 s** |
| `npm test` | unit luego integration | mixto | ~67 s |

## Tiempos de referencia (2026-12-05, PG local `:5433`)

| Suite | npm / comando | BD | tests | wall local | Notas |
|-------|---------------|----|------:|-----------:|-------|
| Acceso | `npm run test:acceso` | sí (parcial) | 55 | **13.4 s** | precheck 5433 |
| Catálogo | `npm run test:catalogo` | sí (parcial) | 83 | **17.0 s** | `--test-concurrency=1` (migration-0003) |
| pg-harness | `npm run test:pg-harness` | sí (1 happy) | 12 | **3.2 s** | |
| pg-grants | `npm run test:pg-grants` | sí | 3 | **0.8 s** | falla en PG descartable sin roles app/probe |
| keyring | `npm run test:keyring` | no | 8 | **0.8 s** | |
| dbmate unit | `node --test scripts/dbmate.test.mjs` | no | 1 | **1.1 s** | |
| smokes (5) | `test:catalog`…`checkout-discount` | no | 5×smoke | **~2.1 s** sum | |
| verify-migrations | `npm run test:migrations` | gated | — | n/a | falla estructural 0001≠schema (no red) |
| Mutation catálogo | `mutation:catalogo*` | sí | 174 | ~12–17 min | ver `docs/mutation-catalogo.md` |

### Concurrencia (misma BD local)

| Suite | concurrency=1 | default | Δ |
|-------|---------------:|--------:|--:|
| Acceso (55) | 16.5 s | **9.0 s** | −7.5 s |
| Catálogo sin `migration-0003` (81) | 11.8 s | **9.2 s** | −2.6 s |

Conclusión: Acceso **no** necesita `--test-concurrency=1`. Catálogo completo sí (migration down/up). BD-por-worker no se justifica a esta escala.

## Por qué no el remoto

Suites con migración/TX son destructivas. El default de `.env.local` suele ser `:15437` (túnel); sin allow el harness/runners abortan con `TEST_REMOTE_REFUSED`.
