# Explore — dokploy-first-deploy

> Configurar y desplegar PlayNexStore en Dokploy (VPS Hostinger), con dominio real, IP pública para Vemper, y base (env/DNS/URL) para Google OAuth. **Sin inventar dominio.** Esta fase solo investiga: no propone la solución definitiva ni escribe código de app.

## Memoria previa consultada

- #1638 Cursor kit adaptado a PlayNexStore → `sdd.paths` Next, `project.mdc` ecommerce, topology limpia, env. **Aprendido:** Dokploy key **no** va en `mcp.json` — usar env `DOKPLOY_URL` / `DOKPLOY_API_KEY`. Implica: ops vs runtime ya separados; el deploy debe respetar esa frontera.
- #1644 Env anotado para DevOps VPS → `.env.example` / `.env.local` documentan sección A (runtime Next / Environment del contenedor) vs B (ops: `DOKPLOY_*`, `VPS_SSH_*`). Loader: `.cursor/scripts/run-dokploy-mcp.mjs`. Implica: al crear la app en Dokploy solo van vars de sección A; MCP/API key no se inyectan al contenedor.
- sin resultados para `"deploy"` (discovery) / `"oauth OR google OR NEXTAUTH"` / `"standalone OR nixpacks OR Dockerfile"` en project `playnexstore`
- Repo gana: topology sigue con hosts `(pendiente)`; no hay Dockerfile/nixpacks; auth Google es UI mock (`preventDefault`), no OAuth cableado. Cualquier memoria futura que diga “OAuth prod listo” o “standalone ya configurado” → `mem_review`.

---

## Qué existe hoy (evidencia)

| Pieza | Estado |
|---|---|
| Stack | Next **16.4.6** (Active LTS vs `versiones-seguridad.md`, verificado 2026-09-22 — dentro de soporte), React 19.3, Tailwind 4.3.3, TypeScript ^5 |
| Runtime declarado | **Self-hosted** (`project.mdc`: Dokploy / `next start`). **No** Vercel (`vercel.json` ausente) |
| Build artifacts | **No** hay `Dockerfile*`, **no** hay `nixpacks.toml`, **no** hay `output: 'standalone'` en `next.config.ts` |
| `next.config.ts` | Solo `cacheComponents: true`, `partialPrefetching: true`, turbopack CSS rules — sin `images`/domains extras, sin standalone |
| Scripts | `dev` / `build` / `start` (`next start`) / `lint` + smokes de features. **Sin** CI (`.github/workflows` ausente) |
| App env en código | **Cero** usos de `process.env` / `NEXT_PUBLIC_*` en `src/` (grep). La plantilla `.env.example` anticipa `NEXT_PUBLIC_APP_URL`, `DATABASE_URL`, `AUTH_SECRET`, `NEXTAUTH_URL` (comentados) |
| Ops Dokploy | Panel responde en `http://187.127.17.128:3000`. IP pública API `server.publicIp` = **187.127.17.128**. `server.all` = `[]` → deploy probable en el **mismo host** del panel (sin remote servers). Wrapper MCP: `run-dokploy-mcp.mjs`. MCP flaky; API HTTP + `x-api-key` funciona (hecho verificado por el dev) |
| Git | `origin` = `https://github.com/crayolito/ecomerce-playnex.git`; rama `main` trackea `origin/main`. **Hay cambios locales sin commit** (admin, checkout, emails, data/*, package.json, auth forms, etc.) que **no** están en GitHub |
| Dominio Hostinger | **AÚN NO informado** por el dev → **bloqueante**. No inventar FQDN ni zona DNS |
| Auth / OAuth | Feature `auth-pages` = UI estática. Botón “Continuar con Google” = `type="button"` + `preventDefault`. Sin `proxy.ts`/`middleware.ts`, sin `instrumentation.ts`, sin NextAuth/Auth.js, sin cookies de sesión, sin Route Handlers de auth |
| BD | DDL canónico en `.cursor/skills/database/schema/schema.sql` (PostgreSQL v1.1, motor **18** / `uuidv7`). **Sin** Prisma/ORM, **sin** migraciones versionadas en repo, **sin** `DATABASE_URL` cableada en runtime. Notes: DDL **no** se ejecuta en ciclos de UI |
| Topology | `database/runtime/topology.md`: hosts/jobs/exporters **pendientes** (“completar al primer deploy”). Última actualización 2026-11-28 |
| Vemper | Schema menciona integración automática Vemper (precio = costo USD × FX × comisión). Necesita **IP pública** del server (ya conocida: `187.127.17.128`) para allowlist — **aún no** hay cliente HTTP Vemper en la app |
| Gate | `sdd.paths.json` dispara spec en `Dockerfile*`, `nixpacks.toml`, `next.config.*`, `docker-compose*`, `.github/workflows/**` |

### Patrones detectados (a seguir)

1. **Self-hosted Next en Dokploy** como default del kit (`deploy-runtime.md`): proceso Node persistente, pool BD normal (cuando exista), jobs vía scheduler de plataforma → Route Handler + `CRON_SECRET` (hoy **no** hay crons).
2. **Separación env A/B** (#1644): Environment del contenedor ≠ ops Cursor/MCP. Pattern ya documentado; no mezclar.
3. **Build path mínimo hoy**: `npm run build` → `npm run start` (sin imagen propia). Dokploy puede Nixpacks/Buildpacks **sin** archivo en repo, o exigir Dockerfile — **aún no hay decisión en repo**.
4. **UI-first / mocks `/data`**: la app desplegable hoy es catálogo/cuenta/admin/checkout **estáticos** (fixtures). Un primer deploy “público” no implica aún auth real ni wallet.
5. **Gate de infra**: cualquier `Dockerfile` / `nixpacks.toml` / cambio a `next.config.*` **exige** este ciclo SDD (ya iniciado).

### Tensiones a declarar (no resolver acá)

- **Dominio desconocido** bloquea: DNS Hostinger, dominio en Dokploy/Traefik, `NEXT_PUBLIC_APP_URL` / futuro `NEXTAUTH_URL`, redirect URIs de Google Cloud Console.
- **Git ≠ working tree**: desplegar desde `main` de GitHub **omite** admin/checkout/emails locales. Spec debe fijar: ¿commit+push antes del deploy, o deploy consciente de un SHA incompleto?
- **Standalone vs Nixpacks vs Dockerfile**: tres caminos de arranque; el repo no eligió ninguno. Tocar arranque = infra (constitución).
- **“Base para Google OAuth”** ≠ implementar OAuth: hoy solo hay botón mock. Alcance probable = URL canónica HTTPS + placeholders env + checklist Google Console; cablear Auth.js/NextAuth sería **otra** feature (auth camino crítico nivel 3).
- **Postgres en el mismo VPS** vs managed: topology vacía; schema exige PG 18. Provisionar BD en el primer deploy cambia blast radius (datos + arranque).
- **Panel Dokploy en :3000** vs app en 80/443: Traefik/domains deben mapear el servicio Next sin pelear el puerto del panel.

---

## Runtime Next / Dokploy (declaración obligatoria)

| Campo | Valor |
|---|---|
| Framework | Next.js App Router (`next` 16.4.6) — frontend + backend en el mismo repo |
| Runtime target | **Self-hosted** (Dokploy en VPS Hostinger), **no** Vercel |
| Evidencia self-hosted | `project.mdc`; ausencia de `vercel.json`; scripts `next start`; topology menciona Dokploy |
| Artefacto de contenedor | **Ausente** (ni Dockerfile ni nixpacks.toml ni `output: 'standalone'`) |
| Implicaciones (`deploy-runtime.md`) | Proceso Node persistente; BD = pool normal cuando exista; estado en memoria OK solo con 1 réplica; Image Optimization/ISR cache en disco local de la instancia; jobs = externos (Dokploy cron), **prohibido** scheduler in-process en `instrumentation.ts` |
| Soporte Next | 16.x Active LTS → **no** es riesgo de EOL por sí solo |

---

## Blast radius (codegraph)

Consultas CLI (MCP codegraph caído en sesión; CLI OK): `codegraph explore` deploy/next.config/auth/OAuth; `codegraph impact nextConfig`; `codegraph callers LoginForm`; `codegraph impact env` (ops wrapper).

| Símbolo / artefacto | Callers / impacto | Tests |
|---|---|---|
| `nextConfig` (`next.config.ts:3`) | **1** affected (el propio archivo). Callers: ninguno en app. Gate: tocar = spec-required | sin tests |
| Scripts `build` / `start` (`package.json`) | Consumidos por cualquier pipeline Dokploy/Nixpacks/Docker que invoque npm | sin tests de pipeline |
| `env` en `run-dokploy-mcp.mjs:39` | Solo ops MCP (no runtime app). Impact: 1 symbol en ese script | N/A |
| `LoginForm` / `GoogleGlyph` | Callers: `LoginPageBody` → `/login`. Botón Google sin red. OAuth real **no** acoplado | sin tests E2E auth; smokes no cubren login |
| Auth runtime (proxy, actions, DAL) | **No existe** — blast radius de “OAuth cableado” = 0 hoy; de “URL canónica” = env + DNS externos | — |
| Schema PG / ORM | Schema en skill; **cero** callers desde app (sin cliente BD) | sin migraciones / sin `test:pg` |
| Flujos UI shop/admin/checkout | Despliegan **como está en el SHA de GitHub**, no como el working tree local (divergencia) | smokes locales parciales (`test:catalog`, `test:admin`, `test:checkout-discount`, …); **cero** smoke de deploy |

> Cambiar `nextConfig` (p. ej. `output: 'standalone'`) o agregar `Dockerfile`/`nixpacks.toml` **no** rompe callers TS hoy, pero **sí** redefine el contrato de arranque que Dokploy ejecutará — blast radius = pipeline de deploy + HTTPS/dominio + env de contenedor + (futuro) callbacks OAuth/Vemper.

---

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | **Parcial.** Revert de PR puede quitar Dockerfile/nixpacks/`standalone`, pero DNS Hostinger, certificados, app/proyecto Dokploy, allowlist Vemper y (si se provisiona) datos en Postgres **no** vuelven con `git revert`. → piso riesgo **MEDIO**; con exposición pública + OAuth/DNS → **ALTO**. |
| **Quién consume** | **Sí, externos:** (1) **Vemper** — allowlist por IP pública `187.127.17.128`; (2) **Google OAuth** (futuro) — redirect URIs sobre dominio real; (3) usuarios finales vía dominio HTTPS. → señal **“Cruza un contrato”** / consumidor externo → riesgo **ALTO**; spec deberá fijar contrato de URL/IP + prueba de paridad (smoke HTTPS + IP documentada). |
| **Cuándo corre** | El **deploy** es disparado por humano/CI (no cron). La **app** corre 24/7 como proceso persistente. **No** hay jobs/polls hoy (`topology` vacía). Si más adelante hay cron Dokploy → riesgo mínimo MEDIO + presupuesto N/T/V. Hoy: recurrente = proceso del servicio, no job de negocio. Reloj vs reacción: **N/A** para jobs. In-process scheduler: **no aplica** (no hay). |
| **Qué volumen** | Prod **aún no existe**. Filas BD hoy = 0 en runtime (DDL no aplicado). En 12 meses: desconocido — topology tablas grandes vacía. Primer deploy UI-mock: volumen ≈ tráfico de smoke. Si se levanta PG + seed: volumen = tamaño del seed (no medido). Fixture de volumen: **no aplica** hasta haber datos reales; marcar para cuando haya jobs/catálogo vivo. |
| **Dinero / auth / datos sensibles** | **Auth-adjacente sí** (base OAuth + URL pública). **Dinero:** schema/wallet existen en DDL pero **no** en runtime; checkout local es mock. Primer deploy de UI **no** mueve saldo, pero expone superficies admin/checkout mock en Internet si no se protegen. → tratar exposición pública + OAuth como **sensibles** → riesgo **ALTO**. |
| **Infra** | **Sí.** Arranque/deploy (Dokploy, posible Dockerfile/nixpacks/`next.config`, DNS, TLS, Environment). Cargado: `database/SKILL.md` + `topology.md` (hosts pendientes). Historial migraciones prod: **N/A** (sin prod). `schema/` del skill: **cargado** (PlayNex v1.1). Vacío de topology host = **bloqueante blando** (preguntar specs del VPS al completar topology, no inventar vCPU/RAM). |

---

## Clasificación

| Eje | Valor |
|---|---|
| **Tamaño** | **Grande / mediana-alta** — varios frentes: artefacto de build, panel Dokploy (app+git+env+domain), DNS Hostinger, checklist OAuth/Vemper, posible alineación git. No es un fix de 1 archivo. |
| **Tipo** | Feature de **infra / primer deploy** (greenfield de runtime), no refactor de legacy de negocio. Alto acoplamiento con **fuera-de-repo** (DNS, panel, Google, Vemper). |
| **Framework** | Next.js (skill `nextjs-reference` + `deploy-runtime` + `rol-por-archivo` + `versiones-seguridad`). **No** Angular / **No** Nest. |
| **Riesgo** | **ALTO** |
| **Justificación** | Infra de arranque/deploy + consumidor externo (Vemper IP, Google redirect) + superficie auth/URL pública + estado DNS/Dokploy no reversible por git + working tree ≠ GitHub. Next 16 está en soporte (no suma EOL). |

> Si `propose` sigue: plan **escalonado** con rollback por paso (DNS ↔ dominio Dokploy ↔ build ↔ TLS ↔ env), no big-bang. Referencia útil: patrón de pasos reversibles de infra (no es refactor-legacy de código, pero misma disciplina de escalones).

---

## Flujos conectados (tabla obligatoria)

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave compartida) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| Pipeline build/arranque Next (`npm run build` → `next start` / futuro Docker\|Nixpacks\|standalone) | **sí** — redefine cómo Dokploy construye y arranca | no | sin tests / requerido: happy path de build + smoke HTTP del contenedor (flujo con lógica de infra) |
| Proveedor Git → Dokploy (`origin` GitHub `main`) | **sí** — el SHA desplegado **es** el contrato de lo que corre en prod | no (no hay CI) | sin tests / requerido: al menos verificación de que el deploy apunta al commit esperado |
| Working tree local (admin/checkout/emails sin push) | **sí indirecto** — si no se commitea, prod ≠ lo que el dev ve en local | no | deuda: divergencia sin gate |
| DNS Hostinger (registros A/AAAA/CNAME) ↔ Dominios Dokploy/Traefik + TLS | **sí** — FQDN y certificados; **bloqueado** sin dominio informado | no | sin tests / requerido: checklist manual o smoke HTTPS (contrato externo) |
| Env runtime contenedor (`NEXT_PUBLIC_APP_URL`, futuros `AUTH_*` / `DATABASE_URL`) | **sí** — valores de prod distintos de local; hoy la app casi no los lee | no | sin tests / requerido: paridad documentada env example ↔ Environment Dokploy |
| Ops Dokploy MCP/API (`DOKPLOY_*`, `run-dokploy-mcp.mjs`) | **sí ops** — usado para crear/deploy; **no** debe ir al contenedor | no | N/A app / smoke ops manual OK |
| Auth UI `/login` `/register` + botón Google | **parcial** — solo si el alcance incluye URL canónica visible; **no** toca firma de OAuth (aún no existe) | no (UI mock; frontera preventDefault) | sin tests auth runtime / si solo DNS+env: N/A runtime; si se cablea OAuth → **nivel 3 + 2º eje** (camino crítico) |
| Google OAuth (consola + redirect URIs) | **sí como contrato externo futuro** — depende del dominio real | no | sin implementación / requerido al cablear: happy+errores+recovery+dimensiones |
| Vemper (allowlist IP / API automática) | **sí contrato IP** — `187.127.17.128` ya conocida; cliente app aún no existe | no | sin cliente / requerido al integrar: nivel camino crítico + contrato |
| PostgreSQL / DDL v1.1 | **solo si** el primer deploy provisiona BD; hoy app no conecta | no (`test:pg` no cableado a este deploy) | schema documentado / runtime 0; migraciones acopladas al boot = prohibido sin plan |
| Catálogo / shop / admin / checkout (UI mock) | **sí exposición** — quedan públicos tras DNS+deploy del SHA | smokes parciales de libs (no E2E deploy) | happy path lib / requerido deploy: smoke HTTP de rutas clave post-deploy |
| Cron / jobs / `instrumentation` | **no** hoy (no existen) | no | N/A |
| Observabilidad / exporters | **no** (topology: no configurado) | no | N/A |

### Candidatos #1 a romperse en silencio

1. **Deploy desde GitHub sin los cambios locales** → prod “vieja” mientras el dev prueba admin/checkout en local.
2. **Dominio/TLS mal apuntado** (DNS Hostinger ≠ dominio Dokploy) → HTTPS roto o certificado en hostname wrong.
3. **Env de contenedor con secrets ops** o sin `NEXT_PUBLIC_APP_URL` canónico → base OAuth/Vemper inconsistente después.

### Segundo eje (caminos críticos existentes)

| Flujo crítico | Concurrencia | Cruza contrato | Depende del tiempo | Muta invariante dinero/estado | ¿Cubierto? |
|---|---|---|---|---|---|
| Auth real / OAuth | N/A (no implementado) | **sí** (Google redirect) cuando exista | tokens/expiry cuando exista | sesión | **no implementado** — deuda de dimensión futura, no del SHA actual |
| Wallet / pagos | N/A runtime | — | — | DDL define invariantes; app no muta | **no en runtime** |
| Vemper fulfillment | N/A cliente | **sí** (IP allowlist) | — | — | solo IP documentada; sin test de contrato |

---

## Estado de tests de flujos afectados (resumen deuda)

| Flujo | Nivel actual | Nivel requerido (naturaleza) | Hueco / deuda |
|---|---|---|---|
| Build + arranque contenedor | sin tests | happy path (+ fallo de build visible en deploy) | **deuda** — no hay CI ni assert de imagen |
| DNS + HTTPS | sin tests | verificación post-cambio (smoke) | **deuda** — checklist manual mínimo |
| Auth OAuth | UI mock sin tests de red | si se implementa: nivel 3 + 2º eje | **fuera** si el scope es solo base URL; **bloqueante** si se pide OAuth real en este ciclo |
| Shop/admin UI en prod | smokes de lib locales | smoke HTTP post-deploy | **deuda** de smoke de deploy |
| BD/migraciones | schema en skill, sin runner en deploy | si se provisiona: gate migraciones efímeras | **no acoplar** DDL al `start` |

---

## Qué falta para el primer deploy (checklist factual)

### Bloqueantes (no seguir a apply sin cerrar)

1. **Dominio Hostinger informado por el dev** (FQDN apex y/o `www`) — **no inventar**.
2. **Decisión git:** commit/push de lo que debe vivir en prod **o** aceptación explícita de desplegar el SHA actual de `origin/main` (sin admin/checkout/emails locales).
3. **Decisión de artefacto de build** en spec/design: Nixpacks por defecto Dokploy vs Dockerfile vs `output: 'standalone'` (hoy el repo no tiene ninguno).
4. **Proyecto + aplicación en Dokploy** aún no existen en el host (evidencia: sin remote servers; no hay app PlayNex reportada en los hechos del pedido).
5. **Completar datos mínimos de topology** (vCPU/RAM/disco del VPS) antes de dimensionar Postgres colocada — preguntar, no asumir.

### No bloquean un deploy UI-only, pero quedan abiertos

- Provisionar PostgreSQL 18 + aplicar DDL (ORM/migraciones = ciclo aparte).
- Cablear Google OAuth / Auth.js (botón hoy es mock).
- Cliente Vemper (solo IP lista para allowlist).
- CI GitHub Actions.
- `instrumentation.ts` / manejador global de errores.
- Endurecer panel Dokploy (`:3000` público hoy — riesgo ops, fuera del código app).

### Ya disponible

- IP pública **187.127.17.128** (Vemper + DNS A).
- Panel Dokploy alcanzable; API HTTP con API key operativa.
- Repo GitHub conectable como provider.
- App `next build` / `next start` viable en Node ≥ 20.9 (requisito Next 16).
- Plantilla `.env.example` con frontera runtime vs ops.

---

## Checklist Hostinger DNS ↔ Dokploy domains

> Ejecutar **después** de conocer el FQDN. Orden típico (evidencia de práctica Dokploy/Traefik; el dominio concreto lo aporta el dev).

| Paso | Dónde | Qué verificar | Rollback |
|---|---|---|---|
| 1 | Dev | Informar FQDN canónico (apex / www / ambos) | — |
| 2 | Dokploy → Application → Domains | Agregar el mismo FQDN(s) al servicio Next; HTTPS/Let's Encrypt según panel | Quitar dominio del servicio |
| 3 | Hostinger DNS | Registro **A** (o AAAA) del apex → `187.127.17.128`; CNAME `www` → apex **o** A a la misma IP — **una** estrategia, documentada | Borrar/revertir registro DNS |
| 4 | Propagación | `dig`/`nslookup` del FQDN → IP del VPS | esperar TTL / corregir registro |
| 5 | TLS | HTTPS responde en el FQDN; certificado nombre correcto (no solo IP:3000 del panel) | deshabilitar dominio en Dokploy |
| 6 | App URL | `NEXT_PUBLIC_APP_URL=https://<FQDN>` (y futuro `NEXTAUTH_URL`) en Environment del **contenedor**, no en ops MCP | revertir env + redeploy |
| 7 | Google Cloud (base OAuth) | Authorized origins + redirect URIs con el FQDN HTTPS real | quitar URIs |
| 8 | Vemper | Allowlist IP `187.127.17.128` (independiente del DNS; el dominio no sustituye la IP) | quitar IP de allowlist |
| 9 | Smoke | `https://<FQDN>/` y rutas clave (`/login`, home shop) desde red externa | detach domain / stop app |

**Anti-patrones a evitar**

- Apuntar DNS al panel `:3000` en vez del dominio Traefik 443 del **aplicación**.
- Poner `DOKPLOY_API_KEY` / `VPS_SSH_*` en Environment de la app.
- Inventar dominio o usar solo IP para “OAuth listo” (Google exige origen HTTPS con dominio en escenarios normales de prod).

---

## Capas que se tocarían en ciclos siguientes (mapa, no diseño)

| Capa | ¿Este feature? | Notas |
|---|---|---|
| Infra repo (`Dockerfile` / `nixpacks.toml` / `next.config`) | probable | Gate `sdd.paths` |
| Panel Dokploy (project, app, git, env, domain, deploy) | sí | Fuera del tree; API HTTP preferible si MCP flaky |
| DNS Hostinger | sí | Fuera del tree |
| `src/` app business | **no** para deploy mínimo | Salvo que spec meta OAuth real (entonces auth completa) |
| `/data` fixtures | no | |
| `database/schema` | solo si se provisiona PG en el mismo ciclo | DDL ya existe; no ejecutar sin plan + dump rules |
| Ops scripts MCP | posible ajuste menor | Ya existe wrapper |

---

## Hallazgos clave (para handoff a propose/spec)

1. Riesgo **ALTO** por infra + contratos externos (Vemper IP, Google domain) + irreversibilidad DNS/Dokploy + divergencia git.
2. **Blocker duro:** dominio no informado.
3. **Blocker de contenido:** cambios locales no están en GitHub.
4. Runtime = self-hosted Dokploy; falta elegir/crear artefacto de build.
5. OAuth Google hoy = UI mock; “base” = dominio + env URL + checklist consola, no implementación auth.
6. Topology y sizing VPS incompletos; schema PG listo en skill pero no en runtime.
7. MCP Dokploy flaky → operar con API HTTP + `x-api-key` (sin copiar secretos a artefactos).

---

📚 Referencias cargadas: `constitution-codigo.mdc`, `herramientas-detalle.mdc`, `nextjs-reference/SKILL.md`, `nextjs-reference/references/deploy-runtime.md`, `nextjs-reference/references/rol-por-archivo.md`, `nextjs-reference/references/versiones-seguridad.md`, `database/SKILL.md`, `database/runtime/topology.md`, `backend-reference/references/jobs-scheduling.md`

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
