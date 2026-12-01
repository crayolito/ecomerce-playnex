# Tasks — dokploy-first-deploy

> Spec: `specs/dokploy-first-deploy/spec.md` (aprobada 2026-12-01 sha256:c3b75f69920a).  
> Design: `specs/dokploy-first-deploy/design.md` (aprobado por orquestador / plan completo).  
> Explore: `specs/dokploy-first-deploy/explore.md` (riesgo ALTO; escalonado).  
> Opt-out harness unit/e2e app: aceptado (spec). Nivel 2 infra/ops = `npm run build` + `docker build` + smokes HTTP/HTTPS + asserts ops documentados.
>
> **Orden de escalones (design, no big-bang):** artefacto local → SHA en `origin/main` → proyecto/app/env Dokploy → deploy interno → DNS → dominios/TLS → smoke externo → docs topology/checklists → verify prep.  
> **Prohibido:** tocar ElayBet `0xVdQOhRrnVbfc7Py2Zbx`; secrets ops en Environment del contenedor; PG/OAuth/cliente Vemper; inventar vCPU/RAM.

---

## Unidad 1 — Contrato de arranque local (standalone + imagen)

**Flujos:** Pipeline build/arranque Next (`EN SCOPE`, sin tests hoy) — explore.  
**Criterios:** AC-1, AC-2, AC-3 (parcial local), AC-10 (diff sin secrets), AC-12 (sin `DATABASE_URL` en artefacto).  
**Pronóstico líneas:** ~100–160 (excl. `specs/`).

1. **Caracterización pre-arranque (pipeline)** — Assert documental del estado actual: `next.config.ts` **sin** `output: 'standalone'`; **no** existe `Dockerfile*` ni `.dockerignore` en raíz; `npm run build` exit 0 en el working tree actual (baseline). Pegar evidencia breve en el recibo de apply. *Antes* de mutar el contrato de arranque.
2. **`output: 'standalone'`** — En `next.config.ts`, agregar `output: 'standalone'`. **Mantener** `cacheComponents`, `partialPrefetching` y bloque `turbopack`. No agregar `images.domains` ni opciones no pedidas. Assert AC-1: grep/read muestra `standalone`.
3. **Dockerfile multi-stage** — Crear `Dockerfile` en la raíz: stages **deps** → **builder** → **runner** sobre `node:20-alpine`; `npm ci` desde lockfile; `npm run build`; copiar `.next/standalone`, `.next/static` y `public`; `USER` non-root; `HOSTNAME=0.0.0.0`; `EXPOSE 3000`; `CMD ["node", "server.js"]`. Cero build-args secretos; cero `DATABASE_URL`. Assert AC-2 + AC-12 (artefacto).
4. **`.dockerignore`** — Crear `.dockerignore` excluyendo al menos: `node_modules`, `.git`, `.env.local`, `.env*.local`, `.cursor`, `specs`, coverage, `.next`, dumps/transcripts. Objetivo: contexto chico + **cero** secrets en la imagen (AC-10).
5. **`.env.example` sección A** — Alinear sección A con exactamente `NODE_ENV` y `NEXT_PUBLIC_APP_URL` (valores de ejemplo no secretos; comentar URL canónica prod `https://playnexstore.com`). Sección B ops permanece comentada / fuera del contenedor. Assert: no se documentan secrets reales.
6. **Smoke `npm run build`** — Correr `npm run build` en el SHA a desplegar → exit 0; verificar existencia de `.next/standalone` (AC-3). Si falla → código `OPS_BUILD_FAILED`; no continuar a Docker ni deploy.
7. **Smoke `docker build`** — Si Docker está disponible: `docker build -t playnexstore:local .` → exit 0 (AC-3). Opcional: `docker run -p 3000:3000` y HTTP 2xx/3xx en `/`. Si Docker **no** está disponible: documentar en el recibo de apply (`OPS_BUILD_FAILED` no aplica; deuda de smoke imagen local) y **no** bloquear el resto solo por ausencia de daemon — verify deberá reintentar o aceptar evidencia documentada.

**Verificación unidad:** AC-1, AC-2, AC-3 (build npm; docker si disponible); diff sin `.env.local`/keys.  
**Commit sugerido:** `feat(deploy): add Next standalone Dockerfile for Dokploy`

---

## Unidad 2 — SHA en `origin/main` (UI acordada + artefacto deploy)

**Flujos:** Working tree → GitHub; Proveedor Git → Dokploy (`EN SCOPE`, sin CI) — explore.  
**Criterios:** AC-4, AC-10.  
**Pronóstico líneas:** 0 adicionales si Unidad 1 ya commiteada; push no cuenta como diff de recibo. Si quedan archivos UI de features previas sin push → esos commits son **ajenos** a los globs de esta feature (spec Paths); apply solo verifica que estén en `origin/main` antes de Dokploy.

8. **Caracterización pre-push** — `git status` / `git log origin/main..HEAD`: listar qué falta en remoto. Assert: **no** stagear `.env.local`, credenciales, ni `DOKPLOY_*`. Si el working tree UI acordado **no** está en `origin/main` → 🔔 parar y exigir push de esos commits (o aceptación explícita de SHA incompleto — fuera del Must).
9. **Commit artefactos deploy (si no hecho en U1)** — Asegurar en tree: `next.config.ts`, `Dockerfile`, `.dockerignore`, `.env.example` (y solo paths de esta feature). Sin secrets.
10. **Push `main`** — `git push origin main` (o HEAD de la rama trackeada). Assert AC-4: `origin/main` incluye Dockerfile + standalone + contenido UI que el dev decidió publicar. Código fallo: `OPS_GIT_SHA_MISSING` → no create/deploy Dokploy.

**Verificación unidad:** SHA remoto legible; AC-4.  
**Commit sugerido:** (el de Unidad 1 si aún no se pusheó) — no inventar commit vacío; UI ajena = commits de sus specs.

---

## Unidad 3 — Proyecto Dokploy PlayNexStore + app + env allowlist

**Flujos:** Ops Dokploy API/MCP; Env runtime contenedor (`EN SCOPE`) — explore.  
**Criterios:** AC-5, AC-6, AC-10.  
**Pronóstico líneas:** 0 en app; evidencia ops en recibo / notas bajo `specs/` (excluidas del presupuesto).

11. **Caracterización pre-ops (aislamiento)** — Confirmar API reachable (`DOKPLOY_URL` + `DOKPLOY_API_KEY` **solo** en host ops Cursor). Anotar que **ninguna** mutación usará `projectId` `0xVdQOhRrnVbfc7Py2Zbx`. Si se detecta intento → `OPS_ELAYBET_TOUCHED` y abortar.
12. **`project.create` PlayNexStore** — Crear proyecto nombre inequívoco **PlayNexStore**. Capturar `projectId` **≠** ElayBet. Luego `project.one` → `environmentId` del environment default.
13. **`application.create` + Git provider + build dockerfile** — Crear app bajo ese `environmentId`. Preferir `application.saveGithubProvider` (`crayolito` / `ecomerce-playnex`, branch `main`, `buildPath: "/"`). Si no hay `githubId` linkeado → fallback `saveGitProvider` con `customGitUrl: https://github.com/crayolito/ecomerce-playnex.git`, `customGitBranch: main`, `customGitBuildPath: "/"`. Luego `saveBuildType`: `buildType: "dockerfile"`, `dockerfile: "Dockerfile"`, context `"."` o `"/"`, `dockerBuildStage: null`. Assert: app nueva, no ElayBet (AC-6).
14. **`saveEnvironment` allowlist** — Environment **exactamente**:
    - `NODE_ENV=production`
    - `NEXT_PUBLIC_APP_URL=https://playnexstore.com`  
    `buildArgs`/`buildSecrets` vacíos. **Prohibido:** `DOKPLOY_*`, `VPS_SSH_*`, API keys, `DATABASE_URL`, OAuth secrets. Si aparecen → `OPS_ENV_SECRETS_LEAK`; limpiar y fallar AC-5/AC-10.
15. **Evidencia IDs** — Dejar en el recibo de apply: `projectId`, `applicationId`, `environmentId` (sin pegar API keys).

**Verificación unidad:** AC-5, AC-6, AC-10 (panel/API). Dominios Traefik **aún no** requeridos aquí (van tras DNS — design).  
**Commit sugerido:** sin commit de código (ops fuera de tree).

---

## Unidad 4 — Deploy interno + logs + smoke HTTP

**Flujos:** Proveedor Git → Dokploy; Pipeline arranque en runtime Dokploy (`EN SCOPE`).  
**Criterios:** AC-4 (alineación SHA), AC-6 (sin tocar ElayBet al deploy), smoke interno (pre-AC-9).  
**Pronóstico líneas:** 0.

16. **`application.deploy`** — Disparar deploy de la app PlayNexStore **después** de git+buildType+env. Esperar estado running/done. `application.readLogs` / logs de build si falla → no abrir DNS como listo (`OPS_SMOKE_HTTP_FAILED` / `OPS_BUILD_FAILED`).
17. **Alinear SHA** — `application.one` (o UI): el deploy corresponde al commit de `origin/main` acordado (AC-4).
18. **Smoke interno HTTP** — HTTP 2xx/3xx contra el servicio/contenedor o URL interna Dokploy (sin exigir DNS público). Si falla → stop/cancel; **no** marcar camino a AC-9.

**Verificación unidad:** deploy verde + smoke interno; ElayBet intacto.  
**Commit sugerido:** sin commit de código.

---

## Unidad 5 — DNS Hostinger → `187.127.17.128` + runbook

**Flujos:** DNS Hostinger ↔ Traefik (`EN SCOPE`, sin automatización) — explore.  
**Criterios:** AC-7; documenta estrategia www (Could/Should design).  
**Pronóstico líneas:** 0 en app; runbook bajo `specs/` (excluido).

19. **Runbook DNS** — Escribir `specs/dokploy-first-deploy/dns-hostinger-runbook.md` con: valor previo apex `2.57.91.91`; target **`187.127.17.128`**; pasos Hostinger; estrategia **www** (A a la misma IP **o** CNAME → apex — una sola, documentada); rollback; anti-patrón panel `:3000`.
20. **Aplicar DNS (dev/panel)** — Si el agente no puede mutar Hostinger: 🔔 el **dev** corrige A apex (+ www). Anotar valor anterior antes de editar.
21. **Assert dig (AC-7)** — `dig playnexstore.com +short` y `dig www.playnexstore.com +short` (o nslookup) → ambos `187.127.17.128`, **no** `2.57.91.91`. Pegar salida. Si apunta mal → `OPS_DNS_WRONG_TARGET`; **AC-9 permanece rojo**.

**Verificación unidad:** AC-7 + runbook.  
**Commit sugerido:** `docs(deploy): add Hostinger DNS runbook for PlayNexStore` (solo specs; o sin commit de recibo si el gate ignora `specs/`).

---

## Unidad 6 — Dominios Dokploy/TLS + smoke HTTPS externo

**Flujos:** DNS ↔ Dominios/TLS; Catálogo/shop exposición pública (`EN SCOPE` exposición).  
**Criterios:** AC-8, AC-9 (+ Could rutas).  
**Pronóstico líneas:** 0.

22. **Dominios en panel (gap MCP)** — Por `OPS_DOMAIN_MCP_GAP`: en panel Dokploy → Application → Domains, asociar `playnexstore.com` y `www.playnexstore.com` con HTTPS/Let's Encrypt. **No** inventar YAML Traefik vía `updateTraefikConfig` sin evidencia. Assert AC-8.
23. **Smoke HTTPS externo (AC-9)** — Solo si AC-7 verde: `https://playnexstore.com/` → 2xx/3xx + cert válido para el hostname; al menos `/` o `/login`. Fallos: `OPS_TLS_HOSTNAME_MISMATCH` / `OPS_SMOKE_HTTPS_FAILED`.
24. **Could (opcional)** — Smoke HTTP status de `/admin` y una ruta checkout mock (solo status; sin asserts de negocio).

**Verificación unidad:** AC-8, AC-9.  
**Commit sugerido:** sin commit de código.

---

## Unidad 7 — Topology, checklist Google y ADR

**Flujos:** Vemper IP documentada (`EN SCOPE` contrato); Google OAuth consola (`FUERA` código / Should doc).  
**Criterios:** AC-11; Should topology + checklist Google; ADR design.  
**Pronóstico líneas:** ~60–120 (`topology.md` + `decisions/0001-…`; specs checklists excluidas).

25. **`topology.md` hosts** — Actualizar `.cursor/skills/database/runtime/topology.md` tabla Hosts: IP `187.127.17.128`; dominio canónico `https://playnexstore.com` (+ nota www); servicio PlayNexStore Next (Dokploy, Dockerfile standalone, 1 réplica) + panel `:3000` existente; vCPU/RAM **`(pendiente — medir post go-live)`** — no inventar; nota sin PG este ciclo + IP = allowlist Vemper futura; exporters siguen no configurado. Fecha = día del apply.
26. **Checklist Google Cloud Console** — Crear `specs/dokploy-first-deploy/google-oauth-console-checklist.md`: Authorized origins / redirect URIs con `https://playnexstore.com` — **solo documento**; cero Auth.js/handlers (AC-12).
27. **ADR 0001** — Formalizar `decisions/0001-dokploy-standalone-first-deploy.md` desde el cuerpo propuesto en design (status accepted tras checkpoint de diseño). Assert: contrato arranque A documentado.

**Verificación unidad:** AC-11; Should docs; AC-12 re-chequeo (sin cliente Vemper / sin OAuth en `src/`).  
**Commit sugerido:** `docs(deploy): record PlayNexStore topology IP and ADR 0001`

---

## Unidad 8 — Verify prep (cierre de criterios)

**Flujos:** todos los EN SCOPE (smoke final ops).  
**Criterios:** AC-1…AC-12.  
**Pronóstico líneas:** 0 (solo asserts/comandos).

28. **Checklist verify** — Recorrer AC-1…AC-12 con evidencia: standalone + Dockerfile; builds; SHA; env allowlist; ElayBet intacto; dig; dominios; HTTPS; ops≠runtime; IP Vemper documentada; sin PG/OAuth en runtime.
29. **Recibo / gate** — Preparar para `sdd-verify` / `npm run sdd:verify` según exista en el repo: typecheck/build si aplica; **no** exigir Vitest/Playwright (opt-out). Confirmar que AC-9 no se marcó verde sin AC-7.
30. **Anti-scope final** — Diff: no se agregaron handlers OAuth, `DATABASE_URL` en contenedor, ni mutaciones a ElayBet.

**Verificación unidad:** lista para `sdd-verify`.  
**Commit sugerido:** ninguno (o ajuste mínimo documental si verify lo exige).

---

## Mapa tarea → criterio / flujo

| Tarea | Criterio(s) | Flujo (explore) |
|---|---|---|
| 1–7 | AC-1..3, AC-10, AC-12 | Pipeline build/arranque Next |
| 8–10 | AC-4, AC-10 | Working tree → GitHub; Proveedor Git |
| 11–15 | AC-5, AC-6, AC-10 | Ops Dokploy; Env runtime |
| 16–18 | AC-4, AC-6 + smoke interno | Deploy Dokploy |
| 19–21 | AC-7 | DNS Hostinger |
| 22–24 | AC-8, AC-9 | Dominios/TLS; exposición UI mock |
| 25–27 | AC-11, Should, ADR | Vemper IP doc; Google checklist; topology |
| 28–30 | AC-1…12 | Verify prep |

## Fuera de scope (no crear tareas)

PostgreSQL / DDL / migraciones; Auth.js/NextAuth / cookies; cliente HTTP Vemper; tocar ElayBet; CI GitHub Actions; endurecer panel `:3000`; inventar sizing VPS; cambiar UI `src/` de negocio.

---

## Pronóstico de presupuesto de revisión (400 líneas)

| Unidad | Pronóstico (add+del, excl. lock/specs/snapshots) | ¿>400? |
|---|---|---|
| 1 — Standalone + Dockerfile | ~100–160 | No |
| 2 — Push SHA | ~0 | No |
| 3 — Dokploy project/app/env | ~0 | No |
| 4 — Deploy + smoke interno | ~0 | No |
| 5 — DNS + runbook | ~0 (runbook en `specs/`) | No |
| 6 — Dominios + HTTPS | ~0 | No |
| 7 — Topology + ADR | ~60–120 | No |
| 8 — Verify prep | ~0 | No |

```
Riesgo de presupuesto 400 líneas: Bajo
Unidades que lo superan: ninguna
¿Partir en PRs encadenados?: No
```

📚 Referencias cargadas: [constitution-fases.mdc (Testing/seguridad situacional), constitution-codigo.mdc (vía regla de fase), spec.md, design.md, explore.md, tasks.md foundation-scaffold (formato), deploy-runtime.md (índice self-hosted/standalone)]
