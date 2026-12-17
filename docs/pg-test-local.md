# Postgres de test local (todas las suites con BD)

Política: `.cursor/skills/database/runtime/topology.md` → **Entornos de datos**.

Target: **un** contenedor Docker `postgres:18` en loopback, `cluster_name=playnex-local-test`.
Nunca VPS / Dokploy / host no-loopback → `TEST_REMOTE_REFUSED`.

- **Puerto único: `127.0.0.1:5433`.** No hay `PLAYNEX_TEST_PORT` configurable; cualquier otro
  puerto (`:5434`, `:5439`, …) → `TEST_PORT_REFUSED`. Puerto legacy `:15437` (túnel retirado)
  solo con `PLAYNEX_ALLOW_LEGACY_TEST_PORT=1` (no recomendado).
- **Un solo contenedor `playnex-pg-test`.** Un segundo `playnex-pg-test*` es un error
  (`TEST_DB_DUPLICATE_CONTAINER`): el arranque se niega a crear otro.

## Levantar (idempotente)

```bash
npm run pg:up
```

- Reutiliza `playnex-pg-test` si existe (lo arranca si está stopped).
- Si no existe, lo crea con el `docker run` de abajo (password desde `PLAYNEX_TEST_PASSWORD`
  o del DSN; nunca se imprime).
- Si hay un segundo `playnex-pg-test*`, **falla** y no toca nada. El duplicado se retira a mano,
  previo dump: `npm run pg:db:dump playnex_test` y luego `docker rm -f <nombre>`.

`docker run` canónico (fuente: este documento, lo usa el script):

```bash
docker run -d --name playnex-pg-test \
  --shm-size=1g \
  -e POSTGRES_USER=playnex_test \
  -e POSTGRES_PASSWORD='…' \
  -e POSTGRES_DB=playnex_test \
  -p 127.0.0.1:5433:5432 \
  postgres:18 \
  -c cluster_name=playnex-local-test
```

`DATABASE_URL_TEST` en `.env.local` (sin imprimir DSN) → `…@127.0.0.1:5433/playnex_test`.
Fallback: `reports/mutation/local-pg.env` (gitignored; también `**/local-pg.env`).

## Aislamiento por worktree/sesión (nombre de base, NO otro contenedor)

Regla de `topology.md`: toda base de test termina en `_test`.

| Dónde corre | Base |
|---|---|
| Worktree principal / DEV | `playnex_test` |
| Otro worktree (ej. `playnex-cuenta`) | `playnex_cuenta_test` |
| Segunda sesión en el mismo worktree | `PLAYNEX_TEST_DB=playnex_<algo>_test` |
| Sesión `spec/vemper-gate` (BD propia del ciclo) | `playnex_vgate_test` |

- El nombre se **deriva** del worktree (`git worktree list`) y se **sanea**
  (`[^a-z0-9] → _`, sin prefijo `playnex_`, ≤40 chars).
- La base se **crea si falta** dentro del MISMO cluster (`ensureTestDatabase`, al abrir el pool
  o vía `pg:db:ensure`). `CREATE DATABASE` se ejecuta solo después de verificar `cluster_name`.
- Todas las bases comparten contenedor, puerto, rol y `cluster_name`; sólo cambia el nombre.

```bash
npm run pg:db:ensure -- cuenta      # crea/reutiliza playnex_cuenta_test
npm run pg:db:list                  # bases playnex* del cluster
PLAYNEX_TEST_DB=playnex_sesion2_test npm run test:checkout
```

## Borrar la base de un worktree

```bash
npm run pg:db:dump -- cuenta                       # opcional: dump previo en backups/
npm run pg:db:drop -- cuenta --yes [--force] [--dump]
```

- `--force` termina las conexiones activas (`pg_terminate_backend`).
- `playnex_test` (la base del DEV) **no** se borra sin `--force-dev --confirm playnex_test`.
- Los dumps van a `backups/` (gitignored).

## Guards (fuente: `resolveAndAssertTestUrl`)

- `assertAllowedTestDsn` — rol `playnex_test` + nombre `playnex_test` | `playnex_<slug>_test`.
- `assertLocalTestDbUrl` — loopback + puerto `5433` (o legacy con flag).
- `assertTestClusterIdentity` — `SHOW cluster_name` = `playnex-local-test`.
- Sesión de agente: DSN no local / cluster incorrecto → detener y reportar.

## Fail-closed (el recibo no se emite “en verde” sin BD)

```bash
node scripts/pg-test-preflight.mjs --require    # exit ≠ 0 si no responde
```

- `npm run test:pg` y las suites del recibo corren el preflight con `--require --run "<suite>"`.
- Con `PLAYNEX_REQUIRE_DB=1`, `test:pg-harness` y `test:pg-grants` **fallan** (no `t.skip`).
- `node scripts/verify-migrations.mjs --require` sin DSN → exit 1 (`TEST_DB_REQUIRED`).

Prueba de aceptación del aislamiento (dos bases, dos suites en paralelo):

```bash
npm run test:pg-isolation
```

## Presupuesto del recibo

`sdd:verify` corre 12 gates con BD real: **≤ 15 min** (`budget.maxMinutes` en
`.cursor/sdd.receipt.json`). Medición 2026-12-08: 9m49s. Si se supera, las 5 suites de negocio
pasan a un gate `test:db` aparte y el recibo conserva `test:pg` fail-closed.

## Por qué solo LOCAL

Suites con migración/TX son destructivas. Host+puerto solos no bastan: un túnel
en loopback aparenta local; `cluster_name` identifica el contenedor Docker.
