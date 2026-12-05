# Runbook Unidad 7 — create `pg-prod` (Paso 2)

> **Producción en VPS.** El agente **no** ejecuta este runbook ni se conecta a BD del VPS.
> Política: `.cursor/skills/database/runtime/topology.md` → **Entornos de datos**.

## Gates

| Código | Condición | Acción |
|---|---|---|
| `OPS_BLOCKED_NO_SWAP_EVIDENCE` | Falta evidencia swap + docker stats | **No create** |
| `OPS_BLOCKED_NO_DEV_OK` | Falta OK DEV | **No create** |

Evidencia/params/procedimiento Dokploy: historial ya aplicado (git history). Listen PG: `127.0.0.1:5432` en VPS. Túnel SSH `:15437` — **retirado**.

## Siguiente

`docs/runbook-u8-roles-grants.md`
