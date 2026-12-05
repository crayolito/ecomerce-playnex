# Runbook Unidad 8 — bases + roles + grants

> **Producción en VPS.** Agente no ejecuta ni se conecta al VPS.
> Política: `.cursor/skills/database/runtime/topology.md` → **Entornos de datos**.

| Base | Uso vigente |
|---|---|
| `playnexstore` | Prod VPS (`playnex_app_prod` / `playnex_migrator_prod`) |
| `playnexstore_qa` | QA LOCAL si se usa; en VPS sin uso (limpieza con OK usuario) |
| `playnex_test` | Tests LOCAL; en VPS sin uso (limpieza con OK usuario) |

Script `.cursor/scripts/u8-apply-remote.sh` = **deuda** (no editar aquí). Grants tests: `docs/runbook-u11-grants-tests.md`.
