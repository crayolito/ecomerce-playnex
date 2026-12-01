# Design — dokploy-first-deploy

**Fecha:** 2026-12-01  
**Upstream:** `spec.md` (aprobada) · `propose.md` enfoque A · `explore.md` (riesgo ALTO)  
**Alcance:** primer runtime público self-hosted (Dokploy) de la UI mock — sin PG, sin OAuth, sin cliente Vemper.

## Resumen técnico

Fijar el **contrato de arranque** en el repo (`output: 'standalone'` + Dockerfile multi-stage) y provisionar un **proyecto Dokploy nuevo** PlayNexStore apuntando a `crayolito/ecomerce-playnex` / `main`, con env allowlist de 2 vars, dominios `playnexstore.com` + `www`, DNS Hostinger → `187.127.17.128`, smoke HTTPS. Ops vía API HTTP Dokploy (`x-api-key`) / MCP; secretos ops **nunca** en el contenedor.

Decisiones cerradas (no reabrir): ver spec/propose. Este diseño las traduce a pasos concretos para `tasks` / `apply`.

---

## Capas afectadas

| Capa | ¿Se toca? | Qué | Dirección de dependencias |
|---|---|---|---|
| **Infra repo** (`next.config.ts`, `Dockerfile`, `.dockerignore`) | **Sí** | Contrato de build/arranque | Artefacto → runtime Node; no importa dominio de negocio |
| **Ops fuera de tree** (Dokploy project/app/git/env/domains/deploy) | **Sí** | Provisioning + deploy | Ops → API Dokploy; **no** → contenedor |
| **DNS Hostinger** | **Sí** (dev/panel) | A/www → VPS | Externo; documentado en runbook |
| **Docs ops** (topology, `.env.example` sección A, runbooks en `specs/`) | **Sí** | Hosts + contrato URL/IP | Solo documentación |
| **Dominio / casos de uso / repositories** | **No** | — | N/A |
| **HTTP app** (Route Handlers, actions) | **No** | — | N/A |
| **UI `src/`** | **No** | Solo se **expone** el SHA existente | Sin cambio de presentación |
| **BD / migraciones** | **No** | Won't | — |

**Peso arquitectónico:** liviano (ops + infra de contenedor). **No** Clean Architecture ni DDD — no hay lógica de negocio nueva (propose: dominio SIMPLE).

Dependencias solo “hacia adentro” en el sentido del kit: el runtime de la app no conoce Dokploy/MCP; la orquestación de deploy vive fuera del proceso Next.

---

## Dónde vive la lógica

| Qué | Dónde | Qué NO va ahí |
|---|---|---|
| Flag de empaquetado Next | `next.config.ts` (`output: 'standalone'`) | Lógica de negocio |
| Receta de imagen | `Dockerfile` multi-stage (raíz del repo) | Secrets, `DOKPLOY_*` |
| Exclusiones de contexto Docker | `.dockerignore` | — |
| Orquestación create/deploy | Runbook + llamadas API/MCP Dokploy (ops, Cursor/host) | Environment del contenedor |
| Allowlist env runtime | Environment Dokploy de la app + `.env.example` sección A | Sección B ops |
| DNS | Panel Hostinger (dev) + checklist dig | Código app |
| Contrato URL/IP Vemper | `topology.md` + runbook del feature | Cliente HTTP (Won't) |

No hay controller/caso de uso/repository nuevos. El “flujo” es un pipeline de infra con límites de fallo operativos, no transacciones de dominio.

---

## Contratos / interfaces

### 1. Contrato de arranque (repo → contenedor)

| Pieza | Contrato |
|---|---|
| Build Next | `npm run build` con `output: 'standalone'` produce `.next/standalone` |
| Imagen | Multi-stage `node:20-alpine`: **deps** → **builder** → **runner** |
| Runtime | `CMD ["node", "server.js"]` desde el layout standalone; `HOSTNAME=0.0.0.0`; `EXPOSE 3000`; usuario non-root |
| Assets | Copiar `.next/static` y `public` al layout standalone (paths típicos Next standalone) |
| Puerto publicado | Contenedor escucha **3000**; Traefik/Dokploy termina TLS en 443 hacia el servicio |

### 2. Contrato runtime env (contenedor)

Allowlist **exacta** (AC-5):

```
NODE_ENV=production
NEXT_PUBLIC_APP_URL=https://playnexstore.com
```

**Prohibido** en Environment de la app: `DOKPLOY_*`, `VPS_SSH_*`, API keys ops, `DATABASE_URL`, secrets OAuth.

Vars no secretas extras de Next/standalone: **ninguna** justificada hoy (explore: cero `process.env` en `src/`). Si el build exige alguna no secreta, se declara en tasks antes de inyectarla; no se inventa en apply.

### 3. Contrato externo público

| Consumidor | Semántica en este ciclo |
|---|---|
| Usuarios / smoke | `https://playnexstore.com` sirve la UI mock del SHA desplegado (2xx/3xx + cert del hostname) |
| Vemper (futuro) | Allowlist IP **`187.127.17.128`** documentada; **sin** cliente en `src/` |
| Google OAuth (futuro) | Solo checklist documental en `specs/dokploy-first-deploy/` (Should); cero handlers |

### 4. Contrato ops Dokploy (fuera del contenedor)

| Acción MCP/API | Uso |
|---|---|
| `project.create` | Nombre inequívoco **PlayNexStore** (description opcional) |
| `project.one` | Obtener `environmentId` del environment default del proyecto nuevo |
| `application.create` | App bajo ese `environmentId`; `sourceType: github` (preferido) o `git` |
| `application.saveGithubProvider` **o** `application.saveGitProvider` | Repo `crayolito` / `ecomerce-playnex`, branch `main`, `buildPath: "/"` |
| `application.saveBuildType` | `buildType: "dockerfile"`, `dockerfile: "Dockerfile"`, `dockerContextPath: "."` (o `"/"`), `dockerBuildStage: null` (stage final), `herokuVersion`/`railpackVersion` null según schema |
| `application.saveEnvironment` | Solo las 2 vars allowlist; `createEnvFile` según necesidad Dokploy (preferir false si el env va solo a panel); `buildArgs`/`buildSecrets` vacíos/null sin secrets |
| Dominios | **Gap MCP:** no hay tool `domain.*` en el namespace actual → configurar en **panel Dokploy** (Application → Domains) `playnexstore.com` + `www.playnexstore.com` con HTTPS/Let's Encrypt. **No** inventar YAML Traefik vía `updateTraefikConfig` salvo evidencia documentada en apply. |
| `application.deploy` | Tras git+build+env+dominios (o dominios tras smoke interno, según escalón) |
| `application.one` | Verificar SHA / estado post-deploy |

**Aislamiento ElayBet:** prohibido cualquier llamada con `projectId` / apps de `0xVdQOhRrnVbfc7Py2Zbx`. Evidencia AC-6 = IDs nuevos distintos + sin update/redeploy a ese proyecto.

**GitHub provider:** `saveGithubProvider` exige `githubId`. Si el panel no tiene integración GitHub linkeada al momento de apply → fallback `saveGitProvider` con `customGitUrl: https://github.com/crayolito/ecomerce-playnex.git`, `customGitBranch: main`, `customGitBuildPath: "/"`.

### Versión del contrato HTTP de negocio

**No aplica bump.** No se crean/renombran endpoints de API de negocio ni se cambia shape de request/response de la app. El cambio es de **arranque/deploy** (contrato ops + URL pública), no de API versionada.

---

## Límite de transacción / atomicidad

**N/A de Unit of Work de BD** (sin repositories, sin PG).

Sustituto operativo (escalones de propose — no big-bang):

| Unidad | Atómico en la práctica | Si falla |
|---|---|---|
| Commit git de artefacto Dockerfile/standalone | Un commit reversible | `git revert` |
| Build local (`npm run build` + `docker build`) | Exit 0 o no se despliega | No deploy |
| Proyecto+app Dokploy nuevos | Create aislado | Stop/borrar solo PlayNexStore |
| Env allowlist | saveEnvironment | Corregir + redeploy |
| Deploy interno | Un deploy | Stop / cancel / redeploy SHA previo |
| DNS | Registros Hostinger | Revertir A/CNAME |
| Dominios+TLS | Panel Dokploy | Quitar dominio / disable HTTPS |

Orden obligatorio (spec/propose): **SHA en origin/main → build verde → proyecto/app → env → smoke interno → DNS → dominios/TLS → smoke externo**. AC-9 permanece rojo si AC-7 falla.

---

## Flujo feliz

```
1. Prerrequisito git: working tree a publicar ya en origin/main
   (features previas) + commit de este feature (Dockerfile/standalone/dockerignore/docs).
2. next.config.ts: output: 'standalone' (mantener cacheComponents,
   partialPrefetching, turbopack).
3. Dockerfile + .dockerignore en raíz.
4. Caracterización local: npm run build → exit 0; docker build → exit 0;
   opcional docker run -p 3000:3000 → HTTP 2xx/3xx en /.
5. Ops Dokploy (API/MCP, secrets solo en env del host Cursor):
   project.create("PlayNexStore")
   → project.one → environmentId
   → application.create(...)
   → saveGithubProvider | saveGitProvider (crayolito/ecomerce-playnex, main)
   → saveBuildType(dockerfile)
   → saveEnvironment(NODE_ENV + NEXT_PUBLIC_APP_URL)
6. Deploy interno + smoke HTTP del servicio/contenedor (sin exigir DNS aún).
7. Dev: DNS Hostinger apex + www → 187.127.17.128; dig confirma (no 2.57.91.91).
8. Panel: dominios playnexstore.com + www + Let's Encrypt.
9. Smoke externo: https://playnexstore.com/ (+ /login o home) 2xx/3xx + cert OK.
10. Actualizar topology.md (hosts) + alinear .env.example sección A + runbooks.
```

### Errores de negocio / operativos (códigos de diseño)

No hay `Problem Details` de API de negocio. Códigos **ops** para tasks/verify:

| Código | Cuándo | Acción |
|---|---|---|
| `OPS_GIT_SHA_MISSING` | origin/main sin artefacto o UI acordada | Push antes de deploy; no continuar |
| `OPS_BUILD_FAILED` | `npm run build` o `docker build` ≠ 0 | No deploy; fijar Dockerfile/config |
| `OPS_ELAYBET_TOUCHED` | Cualquier mutación a `0xVdQOhRrnVbfc7Py2Zbx` | Abortar; revertir si hubo efecto |
| `OPS_ENV_SECRETS_LEAK` | Env con `DOKPLOY_*` / SSH / keys | Limpiar Environment; fallar AC-5/AC-10 |
| `OPS_DNS_WRONG_TARGET` | dig ≠ `187.127.17.128` (p.ej. aún `2.57.91.91`) | Corregir Hostinger; **no** marcar AC-9 |
| `OPS_TLS_HOSTNAME_MISMATCH` | Cert no válido para el FQDN | Revisar dominios Dokploy / propagación |
| `OPS_SMOKE_HTTP_FAILED` | Contenedor/servicio sin 2xx/3xx | Logs deploy; stop; no abrir DNS público como “listo” |
| `OPS_SMOKE_HTTPS_FAILED` | Fallo externo con DNS ya correcto | Traefik/domains/app; AC-9 rojo |
| `OPS_DOMAIN_MCP_GAP` | No se puede automatizar dominio por API | Completar en panel; dejar evidencia AC-8 |

---

## Diseño concreto de artefactos (apply — sin código aquí)

### A. `next.config.ts`

- Agregar `output: 'standalone'`.
- **Mantener** `cacheComponents`, `partialPrefetching`, bloque `turbopack` existentes.
- No agregar `images.domains` ni otras opciones no pedidas.

### B. `Dockerfile` (raíz) — multi-stage típico Next standalone

Base: `node:20-alpine` (Next 16.4.6 exige Node ≥ 20.9).

1. **deps:** copiar manifests de lockfile; `npm ci` (o equivalente del repo).
2. **builder:** copiar fuente; `npm run build` (con standalone).
3. **runner:**
   - `WORKDIR` acorde al layout standalone.
   - Copiar `.next/standalone`, `.next/static`, `public`.
   - `USER` non-root (crear user/group en alpine).
   - `ENV NODE_ENV=production` / `HOSTNAME=0.0.0.0` / `PORT=3000` según convención standalone.
   - `EXPOSE 3000`
   - `CMD ["node", "server.js"]`

Sin secrets en build-args. Sin `DATABASE_URL`.

### C. `.dockerignore`

Excluir al menos: `node_modules`, `.git`, `.env.local`, `.env*.local`, `.cursor`, `specs`, `agent-transcripts`, coverage, `.next` local previo, dumps, docs ops irrelevantes al build, `Dockerfile*` no hace falta excluirse a sí mismo. Objetivo: contexto chico + **cero** secrets en la imagen.

### D. `.env.example` (Should)

Alinear sección A con las dos vars de prod (valores de ejemplo no secretos; prod URL canónica documentada en comentario). Sección B ops permanece **comentada / fuera del contenedor**.

### E. `topology.md` — campos a actualizar (Should)

En `.cursor/skills/database/runtime/topology.md` → tabla **Hosts**:

| Campo | Valor a escribir |
|---|---|
| Host / IP | `187.127.17.128` |
| Dominio canónico | `https://playnexstore.com` (+ nota www) |
| Servicios | PlayNexStore Next (Dokploy, Dockerfile standalone, 1 réplica); panel Dokploy `:3000` (existente) |
| vCPU / RAM | **`(pendiente — medir post go-live)`** — no inventar |
| Notas | Sin PG en este ciclo; IP = allowlist Vemper futura; exporters siguen “no configurado” |

Fecha de actualización al día del apply.

### F. Documentos en `specs/dokploy-first-deploy/` (Should/Could)

1. **Runbook DNS Hostinger** (sección abajo + archivo dedicado si tasks lo pide: `dns-hostinger-runbook.md`).
2. **Checklist Google Cloud Console** (Authorized origins / redirect URIs con `https://playnexstore.com`) — solo documento; sin Auth.js.

---

## Runbook DNS Hostinger

**Estado hoy (2026-12-01):** apex `playnexstore.com` → `2.57.91.91` (**incorrecto**). Debe apuntar a **`187.127.17.128`**.

| Paso | Acción | Evidencia |
|---|---|---|
| 1 | Panel Hostinger → DNS zona `playnexstore.com` | — |
| 2 | Registro **A** apex `@` / `playnexstore.com` → `187.127.17.128` (reemplazar `2.57.91.91`) | Screenshot o listado |
| 3 | **www:** estrategia elegida = **A** a `187.127.17.128` **o** **CNAME** `www` → `playnexstore.com` (una sola; preferir A si Hostinger complica CNAME en apex-related) | Documentar cuál quedó |
| 4 | Esperar TTL / propagación | — |
| 5 | `dig playnexstore.com +short` y `dig www.playnexstore.com +short` (o nslookup) → ambos resuelven a `187.127.17.128` | Pegar salida (AC-7) |
| 6 | Solo entonces smoke HTTPS (AC-9) | curl/browser |

**Rollback DNS:** restaurar registros previos (anotar valor anterior antes de editar).  
**Anti-patrón:** apuntar el dominio al panel `:3000`; el público es Traefik **443** de la **aplicación** PlayNexStore.

---

## Runbook Dokploy (orden apply)

1. Confirmar API reachable (`DOKPLOY_URL` + `DOKPLOY_API_KEY` solo en host ops).
2. `project.create` → capturar `projectId` **≠** `0xVdQOhRrnVbfc7Py2Zbx`.
3. `project.one` → `environmentId`.
4. `application.create` (name/appName PlayNexStore / playnexstore).
5. Provider Git (GitHub o git custom) → `main`, buildPath `/`.
6. `saveBuildType` dockerfile.
7. `saveEnvironment` allowlist 2 vars.
8. `deploy` → esperar estado running/done; `application.one` alinea SHA con `origin/main`.
9. Smoke interno HTTP.
10. Tras AC-7: dominios en panel + TLS.
11. Smoke externo HTTPS.

Si MCP flaky → mismos endpoints HTTP con header `x-api-key` (deuda aceptada en spec).

---

## UI / lenguaje visual

**No aplica (puerta de diseño visual).** Esta feature **no** crea ni modifica componentes UI, tokens ni pantallas: solo publica el SHA existente por HTTPS.  
Modo: N/A — no hay conformidad/creación estética que aprobar. El gate de lenguaje visual de verify no se dispara por cambios de UI inexistentes; los smokes HTTP no son rediseño.

---

## Testing (diseño de verificación)

Alineado a spec (nivel 2 infra/ops; opt-out harness unit/e2e app):

| Check | Comando / evidencia | AC |
|---|---|---|
| Standalone en config | Grep/read `output: 'standalone'` | AC-1 |
| Dockerfile presente multi-stage | Archivo raíz | AC-2 |
| Build | `npm run build` exit 0 | AC-3 |
| Imagen | `docker build -t playnexstore:local .` exit 0 | AC-3 |
| Git | `origin/main` SHA = deploy | AC-4 |
| Env | Panel/API: solo 2 vars | AC-5, AC-10 |
| ElayBet intacto | IDs + sin mutaciones | AC-6 |
| DNS | dig → `187.127.17.128` | AC-7 |
| Dominios | Panel ambos FQDN | AC-8 |
| HTTPS | curl/browser 2xx/3xx + cert | AC-9 |
| Sin PG/OAuth | Diff + env + ausencia handlers | AC-12 |
| IP Vemper documentada | topology/runbook | AC-11 |

Segundo eje nivel 3: **ausente** (declarado en spec).

---

## ADR

### ADR propuesto (status: `proposed` — aceptar en este checkpoint)

> Por regla de fase, el cuerpo vive aquí hasta aceptar; tras checkpoint, el orquestador/archivo formal: `decisions/0001-dokploy-standalone-first-deploy.md` (carpeta `decisions/` aún no existe en el repo).

```markdown
---
status: proposed
date: 2026-12-01
decision-makers: dev
---
# 0001 — Primer deploy PlayNexStore: standalone + Dockerfile en proyecto Dokploy nuevo

## Contexto y problema
PlayNexStore no tiene runtime público. Explore (riesgo ALTO) marcó arranque/deploy irreversible en DNS/TLS/proyecto Dokploy y consumidores externos (URL canónica, IP Vemper). Hay que fijar un contrato de build reproducible en Git sin tocar ElayBet ni provisionar PG/OAuth.

## Opciones consideradas
- A: Dockerfile multi-stage + `output: 'standalone'` + proyecto Dokploy nuevo
- B: Nixpacks a ciegas sin artefacto en repo
- No hacer nada / seguir solo en local

## Decisión
Opción A, porque el contrato de arranque queda versionado y revisable; el proyecto nuevo aísla blast radius de ElayBet; el costo del Dockerfile es bajo frente a DNS/TLS no revertibles por git.

## Consecuencias
- Bien: build reproducible; rollback de imagen/SHA por redeploy; ops ≠ runtime env.
- Mal: DNS/TLS/proyecto Dokploy no vuelven con `git revert`; hay que operar runbooks Hostinger/Dokploy; sin CI aún (deuda).

## Confirmación
- AC de spec (build local, docker build, smoke HTTP/HTTPS, env allowlist, aislamiento ElayBet).
- Gate SDD en `Dockerfile*` / `next.config.*`.
- Revisión manual post go-live de topology sizing (fecha: post primer deploy estable).
```

**Señales que obligan ADR:** explore → *Reversible: parcial (No reversible DNS/Dokploy)*, *Consumidor externo: sí*, más componente de runtime de contenedor (imagen standalone).

---

## Paths que tocará apply

| Path | Acción |
|---|---|
| `next.config.ts` | Agregar `output: 'standalone'` |
| `Dockerfile` | Crear multi-stage |
| `.dockerignore` | Crear |
| `.env.example` | Alinear sección A (Should) |
| `.cursor/skills/database/runtime/topology.md` | Hosts IP/dominio/servicio (Should) |
| `specs/dokploy-first-deploy/dns-hostinger-runbook.md` | Runbook DNS (recomendado) |
| `specs/dokploy-first-deploy/google-oauth-console-checklist.md` | Checklist Should (sin código) |
| `decisions/0001-dokploy-standalone-first-deploy.md` | Tras aceptar ADR |
| Dokploy / Hostinger | Fuera de tree |

**No tocar:** `src/**` de negocio, ElayBet, PG, OAuth handlers, CI.

---

## Deuda explícita (heredada de spec)

CI imagen, E2E post-deploy, sizing VPS, panel `:3000` público, MCP flaky → API HTTP, auth mock expuesta.

---

🔔 **Checkpoint:** el diseño queda listo para tu aprobación antes de `sdd-tasks`.  
Confirmá en especial: (1) ADR 0001 propuesto, (2) dominios vía **panel** por gap MCP, (3) estrategia www A vs CNAME, (4) fallback GitHub provider vs `saveGitProvider`.

Path: `specs/dokploy-first-deploy/design.md`

📚 Referencias cargadas: [constitution-fases.mdc e3160314, constitution-codigo.mdc 2c261a0a, spec.md, explore.md, propose.md, deploy-runtime.md, topology.md, solid-clean-arch.md (índice), design-language.md (UI N/A), adr.md template, Dokploy MCP schemas project-create/application-create/saveGithubProvider/saveGitProvider/saveBuildType/saveEnvironment/deploy]
