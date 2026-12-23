# Migraciones dbmate (PlayNexStore)

Política de entornos: `.cursor/skills/database/runtime/topology.md` → **Entornos de datos**.

## Contrato: migrate ≠ boot

`dbmate up` / `node scripts/dbmate.mjs up` es un **paso de deploy aparte**.

| Pieza | ¿Corre migrate? |
|---|---|
| Dockerfile / `npm start` | **No** |
| Docker LOCAL (`playnex_test` / QA local) | **Sí** — DEV o agente solo con DSN loopback |
| Deploy producción (VPS `playnexstore`) | **Sí** — por el dev o con su autorización explícita, vía `scripts/prod-migrate.mjs` (dump previo por defecto) |

## Uso LOCAL (único target para agentes)

1. Postgres Docker loopback `:5433` con `playnex_test` y `cluster_name=playnex-local-test`. Ver `docs/pg-test-local.md`.
2. DSN de test: loopback + puerto canónico + cluster. Si no → **parar**.
3. DSN no-test (prod/QA): `DBMATE_CONFIRM_DATABASE=<nombre_bd>`; `down` también exige `DBMATE_ALLOW_DOWN=<nombre_bd>`.
4. `node scripts/dbmate.mjs status|up|dump` — dump regenera schema en LOCAL.

## Producción (VPS) — script rápido

`scripts/prod-migrate.mjs` aplica migraciones pendientes en `playnex_pgprod` por SSH
al VPS (credenciales `VPS_SSH_*` leídas de `.env.local`, nunca impresas). No usa
`down` y registra cada versión `NNNN` en `schema_migrations` dentro de la misma
transacción.

```sh
# Solo lectura: aplicadas, máximo y pendientes
node scripts/prod-migrate.mjs status

# Aplicar (exige confirmación explícita; dump previo por defecto)
DBMATE_CONFIRM_DATABASE=playnex_pgprod node scripts/prod-migrate.mjs apply

# Migración no destructiva explícitamente autorizada sin dump (ej. solo GRANT)
DBMATE_CONFIRM_DATABASE=playnex_pgprod node scripts/prod-migrate.mjs apply --no-dump
```

Requisitos: acceso SSH root al VPS y el contenedor `playnexstore-pgprod*` activo.
Antes de correr `apply` sin `--no-dump`, verificá que el dump quede en
`/root/playnex-dumps/` y que `pg_restore --list` lo lea (el script lo verifica y
falla cerrado si no).

## Verificación

`npm run test:migrations` y `npm run test:prod-migrate`
