# Spec — dokploy-first-deploy

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- Pipeline build/arranque Next (Dockerfile + `standalone`): sin CI ni assert de imagen hoy → se cubre con caracterización: `npm run build` + build de imagen Docker exit 0 + smoke HTTP del contenedor/servicio
- Proveedor Git → Dokploy (SHA en `origin/main`): sin CI → se cubre con verificación post-deploy de que la app apunta al commit esperado (API Dokploy / UI)
- DNS Hostinger ↔ Traefik/TLS: sin automatización → se cubre con checklist + smoke HTTPS externo (dig/nslookup + `https://playnexstore.com/`)
- Env runtime contenedor: sin test automatizado → se cubre con assert documentado (solo `NODE_ENV` + `NEXT_PUBLIC_APP_URL`; cero secrets ops)
- Catálogo/shop/admin/checkout (exposición pública del SHA): smokes locales de lib, sin E2E deploy → se cubre con smoke HTTP de rutas clave post-TLS
- Ops Dokploy API (crear proyecto/app/deploy): N/A suite app → smoke ops manual (API HTTP + `x-api-key`); **deuda explícita** sin CI

**Checkpoint de dirección:** enfoque A de `propose.md` **aprobado** por el dev (2026-12-01). Esta spec no reabre esas decisiones. La aprobación formal del gate (`sdd-gate.mjs approve`) la sella el orquestador/dev.

## Problema

PlayNexStore no tiene runtime público:

1. **Sin artefacto de contenedor:** no hay `Dockerfile*`, ni `nixpacks.toml`, ni `output: 'standalone'` en `next.config.ts` (explore).
2. **Sin proyecto/app en Dokploy** para PlayNexStore; el host panel responde en `http://187.127.17.128:3000` pero no hay app aislada lista.
3. **Sin URL canónica HTTPS:** el dominio elegido es `playnexstore.com` (+ `www`), pero al **2026-12-01** el apex resuelve a **`2.57.91.91`** (no al VPS `187.127.17.128`) → HTTPS verde en el VPS es imposible hasta corregir DNS.
4. **Working tree ≠ GitHub:** cambios locales (admin, checkout, emails, etc.) no están en `origin/main` (`https://github.com/crayolito/ecomerce-playnex.git`); desplegar sin push publica un SHA incompleto.
5. **Base ops para futuros OAuth/Vemper:** hace falta URL HTTPS + IP pública documentada; **no** cablear OAuth ni cliente Vemper en este ciclo.

## Scope (MoSCoW)

### Must

1. **Git (prerrequisito de contenido):** commit + push a `origin/main` del working tree que debe vivir en prod **antes** del deploy Dokploy. El commit de *este* feature se limita a los Paths abajo; el push de features ya implementadas va en commit(s) que cumplan sus propias specs aprobadas (o commits previos al de Dockerfile).
2. **Build en repo:** `output: 'standalone'` en `next.config.ts` + **Dockerfile multi-stage** que construya y arranque la app standalone (Node ≥ requisito Next 16).
3. **Build verificable en local:** `npm run build` exit 0; build de imagen Docker exit 0 (happy path de pipeline).
4. **Proyecto Dokploy NUEVO** llamado PlayNexStore (o nombre equivalente inequívoco) + aplicación conectada al repo GitHub `crayolito/ecomerce-playnex` rama `main`. **Prohibido** modificar, redeployar o reutilizar el proyecto ElayBet (`projectId` `0xVdQOhRrnVbfc7Py2Zbx`).
5. **Environment del contenedor SOLO:**
   - `NODE_ENV=production`
   - `NEXT_PUBLIC_APP_URL=https://playnexstore.com`
   - **Cero** `DOKPLOY_*`, `VPS_SSH_*`, API keys ops u otros secrets de sección B.
6. **Dominios Dokploy/Traefik:** `playnexstore.com` y `www.playnexstore.com` asociados a la app PlayNexStore; HTTPS/Let's Encrypt según panel.
7. **DNS Hostinger (paso del dev si la API no puede cambiar DNS):** corregir registros **antes** del smoke HTTPS verde:
   - Apex `playnexstore.com` → registro **A** a **`187.127.17.128`** (hoy apunta a `2.57.91.91` — incorrecto).
   - `www.playnexstore.com` → **A** a la misma IP **o** CNAME al apex (una estrategia, documentada en el runbook del feature).
   - Verificar con `dig`/`nslookup` que ambos FQDN resuelven a `187.127.17.128`.
8. **Deploy + smokes:**
   - Deploy desde el SHA pusheado.
   - Smoke interno/servicio (HTTP del contenedor o URL interna Dokploy) verde.
   - Smoke externo **solo después** de DNS correcto: `https://playnexstore.com/` (y al menos una ruta clave: `/login` o home shop) responde 2xx/3xx con certificado válido para el hostname.
9. **Contrato externo documentado (sin cablear cliente):**
   - IP pública VPS/Vemper: **`187.127.17.128`** (allowlist futura).
   - URL canónica: `https://playnexstore.com`.
10. **Separación ops/runtime:** crear/deploy vía API HTTP Dokploy (`x-api-key`) o panel; secretos ops **nunca** en el Environment de la app ni en artefactos commiteados.

### Should

- Actualizar `database/runtime/topology.md` hosts con: IP `187.127.17.128`, dominio canónico, servicio Next (Dokploy), nota “sizing vCPU/RAM pendiente de medir post go-live”.
- Alinear `.env.example` sección A con las dos vars de prod (sin inventar valores secretos).
- Checklist breve Google Cloud Console (Authorized origins / redirect URIs con `https://playnexstore.com`) como **documento** en `specs/dokploy-first-deploy/` — sin implementar Auth.js/NextAuth.

### Could

- Smoke adicional de `/admin` y una ruta checkout mock (solo HTTP status; sin asserts de negocio).
- Documentar estrategia www (A vs CNAME) en el mismo runbook DNS.

### Won't

- Provisionar PostgreSQL / aplicar DDL / `DATABASE_URL` / migraciones al boot.
- OAuth real / Auth.js / NextAuth / cookies de sesión / Route Handlers de auth.
- Cliente HTTP Vemper ni llamadas a APIs de proveedores.
- Tocar proyecto/app ElayBet en Dokploy.
- CI GitHub Actions (queda deuda).
- Endurecer exposición del panel Dokploy `:3000`.
- Secrets ops en el contenedor.
- Logging de debug opt-in (no pedido).

## Disposición de flujos conectados

| Flujo (desde explore) | Disposición | Evidencia / plan de test |
|---|---|---|
| Pipeline build/arranque Next (`build` → Docker/standalone) | **EN SCOPE** | Caracterización: `npm run build` + `docker build` exit 0; contenedor/servicio responde HTTP. Criterios AC-1..AC-3. |
| Proveedor Git → Dokploy (`origin` `main`) | **EN SCOPE** | Verify: app Dokploy apunta al commit SHA esperado de `origin/main` tras push. AC-4, AC-8. |
| Working tree local (admin/checkout/emails) | **EN SCOPE** (prerrequisito git) | Must: push antes de deploy; no se edita lógica de esas features en este ciclo. AC-4. |
| DNS Hostinger ↔ Dominios Dokploy/Traefik + TLS | **EN SCOPE** | dig/nslookup → `187.127.17.128`; smoke HTTPS con cert del FQDN. AC-6, AC-7, AC-9. |
| Env runtime contenedor | **EN SCOPE** | Allowlist de 2 vars; assert de ausencia de secrets ops. AC-5. |
| Ops Dokploy MCP/API (`DOKPLOY_*`, wrapper) | **EN SCOPE** (ops) | Smoke manual crear proyecto/app/deploy; **no** inyectar ops al contenedor. AC-5, AC-10. |
| Auth UI `/login` `/register` + botón Google | **FUERA DE SCOPE / no afectado** | No se modifica `LoginForm` ni se cablea OAuth; solo se expone el SHA existente vía HTTPS. Firma del botón sigue siendo `preventDefault` mock. |
| Google OAuth (consola + redirect URIs) | **FUERA DE SCOPE / no afectado** (código) | Solo checklist Should documental; cero implementación auth. Contrato redirect queda para feature auth futura. |
| Vemper (allowlist IP / API) | **EN SCOPE** (solo contrato IP documentado) / **FUERA** (cliente) | Documentar `187.127.17.128`; no se crea cliente HTTP ni se muta fulfillment. AC-11. |
| PostgreSQL / DDL v1.1 | **FUERA DE SCOPE / no afectado** | App sin ORM/`DATABASE_URL`; no se provisiona PG ni se ejecuta DDL. |
| Catálogo / shop / admin / checkout (UI mock) | **EN SCOPE** (exposición) | No se cambia shape de features; smoke HTTP post-deploy de `/` y ruta clave. AC-9. |
| Cron / jobs / `instrumentation` | **FUERA DE SCOPE / no afectado** | No existen; este ciclo no los crea. |
| Observabilidad / exporters | **FUERA DE SCOPE / no afectado** | Topology exporters siguen “no configurado”; no se añaden. |

## Testing — escala y segundo eje

### Clasificación de flujos nuevos

| Flujo | Nivel | Justificación |
|---|---|---|
| Build imagen + arranque standalone | **2 (lógica de infra)** | Multi-stage + contrato de arranque; happy path + fallo de build visible en deploy. |
| Deploy Dokploy + DNS/TLS + smoke HTTPS | **2 (ops / contrato externo)** | Happy path público + caminos de error operativos (DNS mal → smoke rojo hasta corregir). |
| Auth / pagos / wallet / Vemper cliente | **N/A** | Won't — no hay flujo de negocio nuevo. |

**Camino crítico (nivel 3):** ninguno en este ciclo (sin dinero, sin auth real, sin webhooks).

### Opt-out de harness unit/e2e de app

Deploy de infra / UI mock ya existente. No se exige instalar Vitest/Playwright ni CI en este ciclo. Happy path nivel 2 = **comandos de build + smoke HTTP/HTTPS** ejecutados por `apply`/`verify` (o checklist verificable con evidencia pegada en el recibo). Opt-out válido: prototipo de superficie pública mock **sin** camino crítico cableado (constitución → Testing).

### Segundo eje (camino crítico)

No hay flujo nivel 3 en scope. Señales **ausentes** (declaradas):

- sin concurrencia
- no cruza contrato HTTP de API de negocio (solo contrato ops URL/IP)
- no depende del tiempo (sin TTL/JWT en este ciclo)
- no muta invariante de dinero/estado en runtime

### Propiedades del cambio (explore) → criterios

| Propiedad | Criterio |
|---|---|
| **Recurrente** | **No** (deploy humano; sin cron/job). N/T/V de jobs: N/A. |
| **Consumidor externo** | Contrato escrito: URL canónica `https://playnexstore.com` + IP `187.127.17.128`. Semántica: la respuesta HTTPS sirve la UI mock del SHA desplegado; **no** incluye PG, OAuth real ni Vemper. Paridad: smoke externo consume `https://playnexstore.com/` como el usuario y exige 2xx/3xx + cert del hostname **después** de que DNS apunte al VPS. |
| **Volumen que crece** | **N/A** primer deploy UI-mock (prod sin filas BD). Fixture de volumen: no aplica hasta catálogo/jobs vivos. |
| **Reversible** | Parcial — rollback por paso en propose; DNS/TLS/proyecto Dokploy no vuelven con `git revert` (aceptado). |

### NFR / tiempo real

No hay requisito de intervalo/latencia/SLA pedido para este feature. Topology hosts sizing aún `(pendiente)` — **no** se inventan vCPU/RAM; deuda de medir post go-live (Should topology).

## Criterios de aceptación (verificables)

1. **AC-1 Standalone:** `next.config.ts` declara `output: 'standalone'` (u opción equivalente verificada en tipos Next 16 del repo).
2. **AC-2 Dockerfile:** existe `Dockerfile` multi-stage en la raíz (o path documentado) que produce imagen runnable de la app standalone; **no** existe dependencia de Nixpacks como único path.
3. **AC-3 Build local:** `npm run build` termina exit 0 en el SHA a desplegar; `docker build` (o comando equivalente del Dockerfile) termina exit 0.
4. **AC-4 Git:** `origin/main` en GitHub `crayolito/ecomerce-playnex` incluye el SHA con Dockerfile + standalone **y** el contenido de UI que el dev decidió publicar; deploy Dokploy usa ese repo/rama.
5. **AC-5 Env allowlist:** Environment de la app PlayNexStore en Dokploy contiene **exactamente** las vars de runtime acordadas `NODE_ENV=production` y `NEXT_PUBLIC_APP_URL=https://playnexstore.com` (más solo las que Next/standalone exijan de forma no secreta si el design las justifica). Ausentes: `DOKPLOY_API_KEY`, `DOKPLOY_URL`, `VPS_SSH_*`, y cualquier secret ops.
6. **AC-6 Aislamiento ElayBet:** el proyecto/app creados son **nuevos** bajo PlayNexStore; el proyecto ElayBet `0xVdQOhRrnVbfc7Py2Zbx` no fue modificado (evidencia: sin update/redeploy registrado contra ese id en el ciclo).
7. **AC-7 DNS pre-smoke:** `dig`/`nslookup` de `playnexstore.com` y `www.playnexstore.com` resuelven a **`187.127.17.128`** (no a `2.57.91.91`). Si la API Hostinger no está disponible al agente, el paso lo ejecuta el **dev en el panel Hostinger** y deja evidencia (salida dig) antes de marcar AC-9.
8. **AC-8 Dominios Dokploy:** la app tiene dominios `playnexstore.com` y `www.playnexstore.com` configurados.
9. **AC-9 Smoke HTTPS externo:** `https://playnexstore.com/` responde con éxito HTTP (2xx o 3xx) y certificado TLS válido para ese hostname; al menos una ruta de app (`/` shop o `/login`) es alcanzable desde red externa. **Este criterio permanece rojo** mientras AC-7 falle.
10. **AC-10 Ops ≠ runtime:** ningún secreto Dokploy/SSH queda en archivos del repo ni en Environment del contenedor (revisión de diff + panel).
11. **AC-11 Contrato Vemper/IP:** en artefacto del feature (spec/design/runbook o topology) queda documentada la IP `187.127.17.128` como allowlist Vemper; **no** hay módulo cliente Vemper en `src/`.
12. **AC-12 Sin PG/OAuth en runtime:** no se agrega `DATABASE_URL` al contenedor; no hay handlers OAuth nuevos; botón Google sigue sin red (mock).

## Deuda aceptada

| Ítem | Estado | Nota |
|---|---|---|
| CI GitHub Actions / assert automático de imagen | **Aceptada** | Verify = build + smoke manual/documentado. |
| Suite E2E post-deploy de shop/admin/checkout | **Aceptada** | Smoke HTTP mínimo; smokes de lib locales no sustituyen E2E. |
| Sizing vCPU/RAM en topology | **Aceptada** | Completar post go-live; no inventar. |
| Panel Dokploy `:3000` público | **Fuera de ciclo** | Riesgo ops; no endurecer aquí. |
| Backup dump diario prod | **N/A este ciclo** | Sin PG ni datos de negocio en runtime; al provisionar BD → exigir backup antes de go-live con datos (constitución-fases). |
| Auth en `/admin` / checkout mock expuestos | **Aceptada (UI mock)** | Superficie pública consciente hasta feature auth; no es frontera de confianza. |
| OAuth real + cliente Vemper + PG 18 | **Fuera de scope** | Otros ciclos. |
| MCP Dokploy flaky | **Aceptada** | Operar con API HTTP + `x-api-key`. |

### Pedido incompleto

No se dispara 🛑 bloqueante: el alcance aprobado (UI mock HTTPS + Dockerfile/standalone + proyecto nuevo + DNS/TLS) cubre los estándares aplicables sin cablear camino crítico. Deudas de la tabla quedan **explícitas**.

Si en apply se intentara marcar AC-9 verde sin AC-7 → **rechazo de verify** (no se completa el hueco DNS en silencio).

## Paths en scope

- `Dockerfile`
- `Dockerfile.*`
- `.dockerignore`
- `next.config.ts`
- `next.config.mjs`
- `next.config.js`
- `.env.example`
- `.cursor/skills/database/runtime/topology.md`
- `specs/dokploy-first-deploy/**`

> El push previo del working tree de otras features **no** amplía estos globs: esos archivos pertenecen a sus specs aprobadas / commits previos.

📚 Referencias cargadas: [constitution-codigo.mdc, constitution-fases.mdc, explore.md, propose.md, deploy-runtime (vía explore), topology.md, sdd.readproof.json]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-01 sha256:c3b75f69920a
