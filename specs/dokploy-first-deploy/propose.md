# Propose — dokploy-first-deploy

**Fecha:** 2026-12-01  
**Upstream:** `specs/dokploy-first-deploy/explore.md`  
**Riesgo (explore):** **ALTO**  
**Plan del dev:** aprobado (decisiones cerradas — no reabrir)

## Problema

PlayNexStore no tiene runtime público: sin artefacto de contenedor, sin app/proyecto en Dokploy, sin URL canónica HTTPS. El working tree local diverge de `origin/main`. Hay que publicar la UI mock en `playnexstore.com` (+ `www`) en un proyecto Dokploy **nuevo**, sin tocar ElayBet, sin PG/DDL, sin OAuth real y sin cliente Vemper.

## Complejidad de dominio

**SIMPLE** (ops / primer deploy de UI estática con fixtures). Peso liviano — Dockerfile + `output: 'standalone'` + runbook Dokploy/DNS/env. Sin Clean/DDD ni capas de negocio nuevas.

## 📐 Propuesta

### Enfoque (A — elegido)

Dockerfile multi-stage + `output: 'standalone'`, commit+push del working tree, proyecto Dokploy **nuevo** PlayNexStore (aislado de ElayBet), dominios `playnexstore.com` + `www`, TLS, env mínimo, smoke HTTPS. Documentar IP Vemper; no cablear cliente ni OAuth.

| Decisión (cerrada) | Valor |
|---|---|
| Dominio | `playnexstore.com` (+ `www`) |
| Proyecto Dokploy | **NUEVO** PlayNexStore — **NO** tocar ElayBet |
| Git | Commit + push **antes** del deploy |
| Build | Dockerfile multi-stage + `output: 'standalone'` |
| Alcance | UI mock HTTPS público |
| Fuera | PG/DDL, OAuth real, cliente Vemper |
| Env contenedor | `NODE_ENV=production`, `NEXT_PUBLIC_APP_URL=https://playnexstore.com` |
| Vemper | Solo documentar IP `187.127.17.128` |
| Ops vs runtime | Solo sección A en el contenedor |

### Por qué

- Explore: self-hosted Dokploy; cero Dockerfile/nixpacks/standalone; tocar arranque = infra con gate.
- `standalone` + Dockerfile fijan el contrato de arranque en el repo (reproducible, revisable).
- Proyecto nuevo aísla blast radius de ElayBet.
- Commit+push cierra prod ≠ local.
- UI-only evita DDL al boot y camino crítico auth/dinero.

### Alternativa más simple (B — **rechazada**)

**Nixpacks a ciegas** (sin Dockerfile ni standalone): más simple al inicio, pero build opaco dependiente del panel, peor rollback de imagen y peor diff para el gate SDD. Se eligió A porque el primer deploy es irreversible en DNS/TLS/proyecto; el costo del Dockerfile es bajo frente a fijar el contrato en Git.

## Evidencia medida

No se agrega cola/cache/BD/scheduler/exporter nuevo. Host ya existe (`187.127.17.128`). Sin número de escala (prod no existe) → 1 réplica Next standalone y medir después del go-live.

## Plan escalonado (riesgo ALTO)

| Paso | Incremento | Rollback |
|---|---|---|
| 1 | Commit+push working tree | revert / redeploy SHA previo |
| 2 | `standalone` + Dockerfile multi-stage; build verde | revert commit Dockerfile/`next.config` |
| 3 | Proyecto Dokploy **nuevo** PlayNexStore + app Git (no ElayBet) | stop/borrar solo PlayNexStore |
| 4 | Env A: `NODE_ENV`, `NEXT_PUBLIC_APP_URL` (sin ops secrets) | corregir vars + redeploy |
| 5 | Deploy interno + smoke HTTP | stop/cancel; imagen/SHA anterior |
| 6 | DNS Hostinger A/www → `187.127.17.128` | revertir registros DNS |
| 7 | Dominios Dokploy + TLS | quitar dominio / disable HTTPS |
| 8 | Smoke externo HTTPS + documentar IP Vemper | detach domain + stop app |

**Orden:** SHA → build → app aislada → env → smoke privado → DNS/TLS → público. Anti–big-bang.

## Fuera de alcance / deuda para spec

PG/DDL, OAuth real, cliente Vemper, CI, tocar ElayBet, secrets ops en contenedor. Deuda: sin CI, smoke deploy manual, topology VPS incompleta, panel `:3000` fuera de ciclo.

## Checkpoint

🔔 Enfoque A **aprobado** por el dev (plan implementado 2026-12-01). Pasar a `spec`.

📚 Referencias cargadas: `constitution-fases.mdc`, `constitution-codigo.mdc` (2c261a0a), `explore.md`, `deploy-runtime.md`, `project.mdc`
