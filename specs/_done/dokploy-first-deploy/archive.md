# Archive — dokploy-first-deploy

> Fecha de cierre: 2026-12-01  
> Verify: `verify.md` → **PASS parcial (ops Dokploy DONE; go-live HTTPS BLOQUEADO)**  
> SHA runtime: `77be24f72086ec375c1381ec573c11e0906ca131` (`origin/main`)  
> Destino: `specs/_done/dokploy-first-deploy/`  
> Engram: **no disponible** en esta sesión (MCP ausente) — memoria no guardada; fuente de verdad = este archive + verify.

## Qué cambió

Primera publicación de PlayNexStore en Dokploy (VPS) con runtime standalone, **sin** tocar ElayBet:

1. **Contrato de arranque** — `next.config.ts` → `output: "standalone"`; `Dockerfile` multi-stage (`deps` → `builder` → `runner`, `CMD ["node","server.js"]`); `.dockerignore`; `.env.example` sección A = `NODE_ENV` + `NEXT_PUBLIC_APP_URL`.
2. **SHA en remoto** — `77be24f` en `https://github.com/crayolito/ecomerce-playnex.git` / `main` (incluye artefacto deploy + UI store acordada en el mismo push).
3. **Proyecto Dokploy nuevo** — PlayNexStore `projectId` `O6X-lh2EQ7eV4PHbBHbbd` (≠ ElayBet `0xVdQOhRrnVbfc7Py2Zbx`); `environmentId` `0ScbGcDJ5IYV1BkiaZxuH`.
4. **App** — `applicationId` `BkJWAT5796PoXLsaCUlX2`, `applicationStatus: done`; Git + `buildType: dockerfile`; env allowlist (`NODE_ENV=production`, `NEXT_PUBLIC_APP_URL=https://playnexstore.com`); dominios `playnexstore.com` + `www` (HTTPS/LE).
5. **Smoke interno Traefik** — `curl -sk -H "Host: playnexstore.com" https://187.127.17.128/` → `<title>PlayNexStore</title>` (y `/login` 200).
6. **Docs ops** — `topology.md` (IP `187.127.17.128` + allowlist Vemper); `runbook-dns-oauth.md` (DNS Hostinger + Vemper + checklist Google).

**Unidades 1–4 y 6 (parcial: dominios) + 7 (topology/runbook) hechas en runtime.** Unidad 5 DNS panel Hostinger y AC-9 HTTPS público **no cerrados** (acción del dev).

## Por qué

El store mock necesitaba un path de deploy real (Dockerfile + Dokploy) separado de ElayBet, con env sin secrets y dominio canónico documentado. El go-live público queda bloqueado solo por DNS Hostinger (parking `2.57.91.91`), no por la app en el VPS.

## Qué debe hacer el dev YA

1. **Hostinger DNS** — registros A `@` y `www` → `187.127.17.128` (detalle: `runbook-dns-oauth.md`).
2. **Propagación** — esperar; verificar con `nslookup playnexstore.com` y `nslookup www.playnexstore.com` (ambos = `187.127.17.128`, no `2.57.91.91`).
3. **Vemper** — allowlist IP `187.127.17.128`.
4. **(Opcional)** — Google Cloud Console Authorized origins/redirect URIs con `https://playnexstore.com` (OAuth sigue mock en app).

## Cómo probar (después del DNS)

```bash
nslookup playnexstore.com          # → 187.127.17.128
nslookup www.playnexstore.com      # → 187.127.17.128
curl -I https://playnexstore.com/
curl -I https://playnexstore.com/login
```

- **`/`** — HTML PlayNexStore (no “Parked Domain name on Hostinger DNS system”).
- **`/login`** — 2xx/3xx con cert válido para el hostname.

Smoke interno (ya verde, no sustituye AC-9):

```bash
curl -sk -H "Host: playnexstore.com" https://187.127.17.128/ | rg -o '<title>[^<]+</title>'
# → <title>PlayNexStore</title>
```

## Deuda anotada (explícita)

| Ítem | Estado | Cierre esperado |
|---|---|---|
| **AC-7** DNS Hostinger apex/`www` → `187.127.17.128` | **ABIERTA — bloquea go-live** (`OPS_DNS_WRONG_TARGET`; aún `2.57.91.91`) | Dev en panel Hostinger + `nslookup`/`dig` |
| **AC-9** smoke HTTPS público `https://playnexstore.com/` (+ `/login`) | **ABIERTA — sigue a AC-7** (`OPS_SMOKE_HTTPS_FAILED`) | Re-smoke tras propagación DNS |
| **`docker build` local** (daemon Desktop) | **ABIERTA / documentada** — `DOCKER_DAEMON:1` en host de verify; no se inventó éxito de imagen local | Levantar Docker Desktop + `docker build -t playnexstore:local .` (opcional) |
| Recibo `npm run sdd:verify` / gates vs stack real | Abierta (tooling; script ausente; lint/arch/vitest desalineados) | Alinear `package.json` + `sdd.receipt.json` |
| lint rojo account/admin (setState-in-effect) | Preexistente; fuera de paths Dockerfile/deploy | Feature tooling/UI |
| ADR `decisions/0001-dokploy-standalone-first-deploy.md` | **Faltante** vs tasks U7 | Doc follow-up o aceptar runbook+topology como suficiente |
| Checklist Google como archivo separado | Cubierto dentro de `runbook-dns-oauth.md` (no archivo `google-oauth-console-checklist.md`) | OK si se acepta runbook unificado |
| CI imagen / E2E post-deploy | Aceptada en spec | Ciclo CI posterior |
| Sizing vCPU/RAM en topology | Aceptada `(pendiente)` | Medir post go-live |
| MCP Dokploy flaky en verify | Aceptada | Re-consulta cuando el cliente MCP esté registrado |
| PG / OAuth cableado / cliente Vemper | Fuera de scope (Won't) | Features futuras |

Auth real / PG / pagos / ElayBet: **sin tocar** en este ciclo.

## Commits / unidades

Base de comparación: padre de `77be24f` → `HEAD` (`main` = `origin/main`).

| Unidad | Contenido | Commit | Hallazgo |
|---|---|---|---|
| 1 — Standalone + Dockerfile | `next.config.ts`, `Dockerfile`, `.dockerignore`, `.env.example` | `77be24f` (parcial) | Artefacto deploy OK; **mismo commit mezcla UI admin/checkout/emails** (~8.9k líneas excl. lock/specs) — no es 1 unidad limpia |
| 2 — Push SHA | `origin/main` = `77be24f` | `77be24f` | OK remoto; mezcla de features en el push |
| 3 — Proyecto/app/env Dokploy | IDs arriba; env allowlist | — (ops) | Sin commit de código — OK |
| 4 — Deploy + smoke interno | status done; Traefik Host → PlayNexStore | — (ops) | OK |
| 5 — DNS + runbook | runbook escrito; DNS **no** aplicado | runbook en tree (mod local + en `77be24f`) | **AC-7 rojo** — deuda explícita |
| 6 — Dominios + HTTPS externo | dominios OK; HTTPS público **no** | — (ops) | **AC-9 rojo** — deuda explícita |
| 7 — Topology + docs | `topology.md` + runbook | `77be24f` (topology) | ADR 0001 ausente |
| 8 — Verify | `verify.md` | untracked al archive | Cierre documental con deuda |

```
git log --oneline 77be24f^..HEAD
77be24f feat(deploy): ship store UI and Dokploy standalone runtime
```

**Presupuesto PR:** el commit único supera **400 líneas** con creces (mezcla deploy + admin/checkout). Hallazgo de cierre — no tapa. Para futuros ciclos: PRs encadenados por unidad (deploy solo vs UI). Esta feature ops ya está en `main`; no se reescribe historia.

## Commit sugerido (cierre documental)

No incluir secretos, `.env.local`, `DOKPLOY_*`, ni `.cursor/mcp.json` si trae credenciales.

```
docs(deploy): archive dokploy-first-deploy with DNS go-live debt
```

Incluir en ese commit: `specs/_done/dokploy-first-deploy/**` (tras `git mv`), `verify.md`, `archive.md`, y el runbook actualizado si aplica. **No** stagear keys.

## Paths tocados (referencia)

**Repo (deploy):**
- `Dockerfile`, `.dockerignore`, `next.config.ts`, `.env.example`
- `.cursor/skills/database/runtime/topology.md`

**Ops (fuera de tree):**
- Dokploy project `O6X-lh2EQ7eV4PHbBHbbd` / app `BkJWAT5796PoXLsaCUlX2`

**Specs (esta carpeta → `_done`):**
- `explore.md`, `propose.md`, `spec.md`, `design.md`, `tasks.md`, `runbook-dns-oauth.md`, `verify.md`, `archive.md`

📚 Referencias: verify.md, spec.md, design.md, tasks.md, explore.md, runbook-dns-oauth.md, topology.md.
