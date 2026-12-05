# Migraciones dbmate (PlayNexStore)

Política de entornos: `.cursor/skills/database/runtime/topology.md` → **Entornos de datos**.

## Contrato: migrate ≠ boot

`dbmate up` / `node scripts/dbmate.mjs up` es un **paso de deploy aparte**.

| Pieza | ¿Corre migrate? |
|---|---|
| Dockerfile / `npm start` | **No** |
| Docker LOCAL (`playnex_test` / QA local) | **Sí** — DEV o agente solo con DSN loopback |
| Deploy producción (VPS `playnexstore`) | **Sí** — **solo el usuario**, tras `pg_dump` + comparar esquema local vs prod |

## Uso LOCAL (único target para agentes)

1. Postgres Docker loopback con `playnex_test`. Ver `docs/pg-test-local.md`.
2. DSN solo `localhost` / `127.0.0.1`. Si no → **parar**.
3. `node scripts/dbmate.mjs status|up|dump` — dump regenera schema en LOCAL.

## Verificación

`npm run test:migrations`
