# Runbook Unidad 9 — migrate + topology

> Política: `.cursor/skills/database/runtime/topology.md` → **Entornos de datos**.

## Gates

| Condición | Acción |
|---|---|
| DSN agente no loopback | **Parar y reportar** |
| Sin Docker LOCAL `playnex_test` | **Parar** migrate/tests |
| Sin OK DEV para prod | **Parar** migrate VPS |

## LOCAL

`dbmate` status/up/dump solo contra `127.0.0.1` / `playnex_test`.

## Prod VPS

Solo el usuario: `pg_dump` + comparar esquema + migrate deploy con `playnex_migrator_prod`.

Histórico túnel 2026-12-03 — **retirado**.
