# Túnel SSH → PostgreSQL — RETIRADO

> **Histórico.** El túnel SSH hacia el Postgres del VPS ya no es procedimiento vigente.
> Política actual: `.cursor/skills/database/runtime/topology.md` → **Entornos de datos**.

- Tests / QA / `dbmate dump` / grants → Docker **LOCAL** (`127.0.0.1`, base `playnex_test` u opcional `playnexstore_qa` local).
- Producción en VPS (`playnexstore`) → solo el DEV; el agente **no** se conecta.
- No usar `ssh -N -L …` ni documentar un puerto local como atajo al VPS para suites o migraciones de test.
