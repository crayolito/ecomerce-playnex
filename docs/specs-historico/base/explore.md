# BANNER SDD (base): destino de tests = Docker local 127.0.0.1:5433 (cluster_name=playnex-local-test). :15437 = legacy (PLAYNEX_ALLOW_LEGACY_TEST_PORT=1). Fuente: docs/pg-test-local.md + scripts/pg-test-harness.mjs. No reintroducir :15437 como canónico en specs/docs/reglas.

# Explore — base (infra datos + secretos)

> Fase 2 — Base de infraestructura PostgreSQL, migraciones, secretos y harness de tests. **SIN** código de negocio (catálogo/checkout/pagos). **SIN** mutar Dokploy hasta que el dev apruebe la spec. Solo lectura del repo + artefactos; este archivo es la única escritura.

---

## Memoria previa consultada

- `#1638` (decision) Cursor kit adaptado a PlayNexStore → Engram=`playnexstore`, `sdd.paths` Next, topology limpia, env. Implica: ops Dokploy vía env (`DOKPLOY_*`), no keys en `mcp.json`; este ciclo sigue ese contrato de separación runtime vs ops.
- `#1644` (decision) Env anotado para DevOps VPS → `.env.example` / `.env.local` con sección A (contenedor) vs B (ops). Implica: nuevos secretos de BD/keyring van documentados en A o B según destino; no mezclar `DOKPLOY_*`/`VPS_SSH_*` en Environment de la app.
- `#1646` (architecture) Foundation scaffold aplicado → DDL v1.1 ya vive en `.cursor/skills/database/schema/{schema.sql,notes.md}`; sin auth/BD cableada. Implica: schema canónico **ya posicionado**; este ciclo no rediscubre el DDL, lo operacionaliza (migraciones/roles/runtime).
- `#1648` (architecture) foundation-scaffold archivado → deuda explícita: sin suite unit/e2e; auth y migraciones fuera de ese scope. Implica: deuda de tests de BD sigue abierta y cae en `base`.
- sin resultados para `"dbmate"` / `"keyring"` / `"postgres roles"` / `"backup"` / `"swap"` / `"dokploy-first-deploy"` (como query de memoria).
- Engram MCP **no** estaba en el catálogo de tools de esta sesión; CLI `engram` **sí** respondió (`search`/`timeline`). No bloquea el handoff: fuente de verdad = este `explore.md` + specs `_done`.

---

## Decisiones de negocio/infra YA APROBADAS (contexto — no inventadas)

| Decisión | Detalle aprobado |
|---|---|
| Instancia PG | Una PostgreSQL **18** (`pg-prod`); límite de memoria en **MB lo fija el dev** (no inventar). |
| Prerrequisito host | **+2 GB swap en el VPS ANTES** de crear nada. |
| Bases | `playnexstore`, `playnexstore_qa`, `playnex_test`. |
| Roles | `playnex_app_prod` + `playnex_migrator_prod` → solo `playnexstore`; `playnex_app_qa` + `playnex_migrator_qa` → solo `playnexstore_qa`; `playnex_test` dueño de `playnex_test`. `REVOKE CONNECT FROM PUBLIC`; `GRANT CONNECT` solo a sus roles. Migrador dueño de objetos; app con `ALTER DEFAULT PRIVILEGES`. Sin `DELETE`/`TRUNCATE` salvo `product_images`, `jobs`, `provider_requests`. |
| Red | Postgres **solo** `127.0.0.1` en el VPS (nunca puerto público). Acceso desde máquina del dev: **túnel SSH → localhost:15437**. |
| Tests | `playnex_test` **en Dokploy** (misma instancia). **Excepción consciente** a `test-infra` (que fija `virtumall-test`). PlayNex **ya no** usa `virtumall-test`. Runner se niega si DB no termina en `_test` o rol ≠ `playnex_test`. Cargar `schema.sql` **una vez** por corrida; aislar cada test con **TX + rollback**. Pool máx **5**. |
| Migraciones | SQL plano versionado con **dbmate**, paso de deploy **aparte** (NO al boot). `0001` = `schema.sql`. Luego cambios por migración y regenerar `schema.sql`. Comentario `app_rw` → nombres reales. |
| Cifrado | AES-256-GCM; var propuesta `PLAYNEX_DATA_KEYRING` (**no generar** la clave en explore/apply). Blob = 1 byte versión + 12 nonce + ciphertext + 16 tag. Valor distinto por despliegue, **fuera** de BD. |
| `product_images` | Hard-delete permitido; borrado Cloudinary en **job fuera de TX**. |
| Soft-delete `deleted_at` | `products`, `product_variants`, `categories`, `users`. `storefront_pages` **NO** (ciclo `page_versions.status`). `orders`/`payments`/`wallet_ledger`/`audit_log` **nunca** se borran. Retención hard-delete+backup: `jobs`, `webhook_events.raw_body`, `provider_requests`, tokens vencidos. |
| Recuperar pedido | **SIN** tabla tokens; rotar `access_token_hash` de últimos 10 pedidos del correo; respuesta genérica + rate limit. |
| Backups | Destino **PENDIENTE/BLOQUEADO** (lo define el dev). Dump diario + retención 7–14 días **requerido** por constitución; destino no inventar. |
| Docker Desktop | Apagado en sesión padre; no se verificó `virtumall-test` (ya no importa para PlayNex). |
| Dokploy | **No tocar** hasta aprobación de spec. |

### Túnel SSH documentado (dev → PG)

Postgres escucha solo en loopback del VPS. Desde la máquina del dev (puerto local **15437**):

```bash
ssh -N -L 15437:127.0.0.1:5432 <user>@187.127.17.128
```

(`<user>` = el de ops/`VPS_SSH_*`; host canónico de topology = `187.127.17.128`.) Clientes locales apuntan a `127.0.0.1:15437`.

---

## Qué existe hoy (evidencia de repo)

### 1. Esquema canónico

| Pieza | Estado |
|---|---|
| `.cursor/skills/database/schema/schema.sql` | **Presente** — PlayNex Store PostgreSQL **v1.1** (~769 líneas). Requiere PG **18** (`uuidv7()`). Tablas: users, catálogo (`products`/`product_images`/`product_variants`…), orders (`access_token_hash bytea`), payments, wallet_ledger append-only, jobs, webhook_events (`raw_body`), provider_requests, storefront_pages/page_versions, audit_log, etc. Columnas cifradas en app: p.ej. `stock_units.payload_enc`, `deliveries.content_enc` (clave **no** en BD). |
| `notes.md` | Motor PG 18; DDL = fuente de verdad; **aún no** hay migraciones versionadas, ORM ni cliente BD en la app; no usar Virtumall/Prisma como verdad. |
| `schema.sql` en raíz del repo | **Ausente** (ya movido al skill en foundation-scaffold). |
| Comentario final `app_rw` | Líneas ~765–768: recomienda `REVOKE DELETE, TRUNCATE … FROM app_rw` y `GRANT DELETE ON product_images, jobs, provider_requests TO app_rw`. **Desalineado** con roles aprobados (`playnex_app_prod` / `playnex_app_qa`). |
| Header “Nada se borra” | Comentario de cabecera dice soft-delete general; la decisión aprobada + grants de DELETE/retención **matizan** eso (hard-delete allowlist + retención). Hallazgo para alinear comentario en apply (no inventar política nueva). |
| Soft-delete en DDL | `deleted_at` en `users`, `categories`, `products`, `product_variants`. `storefront_pages` / `page_versions` **sin** `deleted_at` (alineado con decisión). |

### 2. Migraciones

| Pregunta | Evidencia |
|---|---|
| ¿Hay `dbmate`? | **No** en `package.json` / `npm ls`; binario `dbmate` **no** en PATH de esta máquina. |
| ¿Carpeta `db/migrations`? | **No existe** (`db/`, `migrations/` ausentes). |
| ¿Prisma/Drizzle/`pg`? | **No** en dependencies; sin `node_modules/pg|drizzle-orm|prisma`. |
| ¿Historial prod refleja schema? | **N/A greenfield** — aún no hay PG PlayNex provisionado (dokploy-first-deploy Won't: sin `DATABASE_URL`). Baseline = `0001` ← `schema.sql` cuando nazca dbmate. |
| Gate `sdd.paths.json` | Señala `prisma/migrations/**`, **no** `db/migrations/**` ni `dbmate*`. Hueco de señal si se adopta dbmate → hay que **agregar** el path al JSON (no compensar con prosa). |

### 3. Env / secretos

`.env.example` sección A (runtime): `NODE_ENV`, `NEXT_PUBLIC_APP_URL`. Comentados (aún no cableados): `DATABASE_URL`, `AUTH_SECRET`, `NEXTAUTH_URL`, `PAYMENT_*`, `CRON_SECRET`. Sección B: ops Dokploy/SSH.

**Faltan (respecto a decisiones de esta feature, plantilla pública):**

- `PLAYNEX_DATA_KEYRING` (cifrado AES-GCM; no generar valor).
- Claridad de URLs/roles por entorno (`playnexstore` / `_qa` / `_test`) — hoy un solo `DATABASE_URL` comentado genérico.
- Documentación del túnel `15437` (ops/local, no secreto).
- Cualquier var de conexión del **migrador** vs **app** (si se separan usuarios en DSN) — hoy no existe.

Dockerfile declara explícitamente: sin secrets ni `DATABASE_URL` en imagen (alineado con deploy archivado).

### 4. Deploy existente

| Pieza | Estado |
|---|---|
| Runtime | **Self-hosted Dokploy** — `output: "standalone"` en `next.config.ts`; `Dockerfile` multi-stage `node:20-alpine` → `CMD ["node","server.js"]`. **Sin** `nixpacks.toml`. **Sin** `vercel.json`. |
| Spec archivada | `specs/_done/dokploy-first-deploy/` — app `BkJWAT5796PoXLsaCUlX2`, proyecto `O6X-lh2EQ7eV4PHbBHbbd`, env allowlist solo `NODE_ENV` + `NEXT_PUBLIC_APP_URL`. **Sin PG**. Deuda DNS Hostinger (AC-7/AC-9) sigue abierta; smoke Traefik interno OK. |
| Topology | VPS `187.127.17.128`; vCPU/RAM `?`; jobs/exporters vacíos; tablas grandes vacías. Última nota: 2026-12-01 primer deploy. |
| Alcance este explore | **Inventariar** Dokploy; **no** provisionar PG ni editar Environment hasta spec aprobada. |

### 5. Infra de tests vs excepción nueva

| Fuente | Dice |
|---|---|
| `test-infra/SKILL.md` | BD efímera **local Docker**; Virtumall: compose `-p virtumall-test`, puerto `127.0.0.1:15437`, harness `scripts/pg-test-harness.ts`. QA = PROD (solo migraciones). |
| Repo PlayNex hoy | **Sin** `docker-compose*`, **sin** `scripts/`, **sin** Vitest/Jest/Playwright en `package.json`. Solo smokes `node …smoke.mjs` por feature UI. |
| Decisión PlayNex | Tests contra `playnex_test` **en la misma instancia Dokploy**; excepción consciente; runner niega DB que no termine en `_test` / rol ≠ `playnex_test`; schema una vez + TX/rollback; pool ≤ 5. Puerto local **15437** reutilizado como **túnel SSH** al PG del VPS (no como compose virtumall). |

**Conflicto documentado (no resuelto aquí):** skill `test-infra` aún nombra Virtumall; PlayNex **no** la sigue. Spec debe declarar la excepción + guards del runner. Docker Desktop apagado → irrelevante para el camino PlayNex aprobado.

### 6. Next runtime / versión

| Ítem | Valor |
|---|---|
| `next` | **16.4.6** (package.json) — Active LTS según `versiones-seguridad.md` (verificación skill 2026-09-22; major 16 OK). |
| React | 19.3.0 |
| Runtime declarado | **Self-hosted** (`next start` / standalone en Dokploy). Pool BD = pool normal (no serverless). Jobs: **no** in-process en `instrumentation.ts`; cron vía plataforma + Route Handler + secreto (cuando existan). |
| App vs BD hoy | UI + fixtures `/data/*`; **cero** DAL/`server-only`/ORM. |

### 7. Comentario `app_rw`

Hallazgo explícito: actualizar a roles reales (`playnex_app_prod` / `playnex_app_qa`; test usa dueño `playnex_test`). No aplicar en explore.

---

## Blast radius (codegraph)

`.codegraph/` **existe** (`codegraph.db`). MCP `project-0-ecommerce-codegraph` estaba en **error** en discovery; se usó **CLI** `codegraph explore` / `codegraph impact`.

| Consulta / símbolo | Resultado resumido |
|---|---|
| `codegraph explore "database connection pool postgres client drizzle prisma"` | **No hay** cliente BD/ORM en app. Hits = UI de catálogo/PDP/carrito (fixtures). Callers sin tests en 3 hops. |
| `codegraph explore "process.env DATABASE_URL AUTH_SECRET CRON_SECRET"` | App de tienda **no** consume esas vars. Único uso relevante de env ops: `.cursor/scripts/run-dokploy-mcp.mjs` (`DOKPLOY_*`). Auth UI = mock layouts. |
| `codegraph impact nextConfig` | Solo `next.config.ts` → `nextConfig` (sin callers TS). Cambiar arranque = contrato Docker/Dokploy, no grafo de features. |
| `codegraph callers Dockerfile` / `impact schema` | Dockerfile / SQL **no** son símbolos del índice. Impacto = ops + skill schema + futuros consumidores, no call graph TS. |
| `codegraph explore "jobs webhook retention cloudinary product_images"` | Solo tipos/UI de `Product` (fixtures). **Cero** jobs/Cloudinary runtime. |

**Resumen blast radius runtime hoy:** el cambio de `base` **no** rompe callers TS de negocio (no existen). El radio real es **ops + contratos futuros**: Environment Dokploy, DSNs, roles PG, pipeline dbmate, harness de tests, topology, y el comentario/roles del schema skill. Cualquier cableado prematuro de `DATABASE_URL` en el contenedor **antes** de migraciones = apagón potencial (constitución: migraciones ≠ boot).

---

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | **Parcial / no solo con revert de PR.** Quitar archivos del repo sí; **crear** roles/bases/privilegios en el VPS, aplicar `0001`, y rotar secretos **deja estado** en PG y en Environment. Dump/restore depende de destino de backup (**aún bloqueado**). → piso riesgo **MEDIO**; con secretos + esquema de dinero → **ALTO**. |
| **Quién consume** | **Nadie externo hoy** (sin partners/API móvil). Consumidores internos futuros: app Next (prod/qa), runner de tests, migrador, ops vía túnel. No hay contrato HTTP de BD; sí hay **contrato de entorno** (DSN/roles/keyring) que spec debe fijar. “Cruza un contrato” hacia partner: **no** hoy. |
| **Cuándo corre** | Migraciones = **paso de deploy humano/CI**, no boot. Jobs de retención / Cloudinary delete = **recurrentes** (reloj o cola) cuando existan → riesgo mínimo **MEDIO**; presupuesto N/T/V + solapamiento exigibles en spec. Topology: jobs actuales = vacío. Reloj vs reacción: retención = reloj; Cloudinary post-delete imagen = reacción encolada (fuera de TX). |
| **Qué volumen** | **Hoy: 0 filas** (PG PlayNex no provisionado). Topology tablas grandes = vacío. Estimación 12 meses: **desconocida** — no inventar; spec usa presupuestos default de topology (≤20 queries/job, ≤30 s / 500 ítems) hasta medir. |
| **Dinero / auth / datos sensibles** | **Sí.** DDL incluye wallet_ledger, payments, password_hash, `payload_enc`/`content_enc`, access_token_hash; keyring fuera de BD. Aunque este ciclo no codee checkout, **provisiona** el piso de esos flujos → sensibilidad **ALTA**. |
| **Infra** | **Sí.** Instancia PG, roles, bases, dbmate, deploy step, env, topology, posible señal `sdd.paths`, harness tests. `schema/` del skill: **cargado** (no vacío). Historial migraciones prod: N/A greenfield. Destino backups: **bloqueante**. Swap +2 GB: **prerrequisito del dev** antes de crear. Límite MB de `pg-prod`: **lo fija el dev**. |

---

## Clasificación

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | Grande (multi-frente infra) | Schema comments/roles, dbmate `0001`, env/keyring, PG en VPS, test harness, docs túnel/topology; sin UI de negocio pero varios artefactos + ops. |
| **Riesgo** | **ALTO** | Infra + secretos + esquema con dinero/auth + excepción a test-infra + backups sin destino + migraciones como contrato de deploy. Tamaño no lo baja. |
| **Complejidad de dominio** | Alta en DDL / media en este ciclo | El DDL ya cierra invariantes; este ciclo **opera** el motor/roles/migraciones/tests, no implementa checkout. |
| **Tipo** | Greenfield de infra sobre scaffold | No es refactor legacy acoplado de código app → `refactor-legacy.md` no aplica al TS; sí aplica disciplina de baseline migraciones + data-safety. |
| **Framework** | Next.js 16 App Router (no Angular, no Nest) | Skills: `nextjs-reference` + `rol-por-archivo` + `deploy-runtime`. Runtime: **self-hosted Dokploy**. |
| **Plan escalonado** | Recomendado en propose/spec | Orden natural: swap → PG bind localhost → roles/DBs → dbmate 0001 → env/keyring docs → harness tests. Dokploy Environment **después** de spec. Backup destino = gate explícito. |

---

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| Schema canónico skill (`database/schema/schema.sql` + notes) | **sí** — comentario `app_rw`→roles reales; alineación soft/hard-delete vs decisiones; fuente de `0001` | no (artefacto) | n/a artefacto / requerido: `0001` aplica limpio en PG 18 efímero o `playnex_test` |
| Pipeline migraciones dbmate (`db/migrations`, deploy step) | **sí** — nace el contrato; **no** al boot de Next | no | sin tests / requerido: gate migraciones reales (happy + falla visible en deploy) |
| Provisioning PG VPS (`pg-prod`, 3 DBs, 5 roles, listen 127.0.0.1) | **sí** — estado en host (post-spec; prerreq swap) | no | sin tests / requerido: checklist ops verificable (CONNECT revoke, grants DELETE allowlist) |
| Env / secretos app (`DATABASE_URL*`, `PLAYNEX_DATA_KEYRING`, …) | **sí** — plantilla `.env.example` + futuro Environment Dokploy (**no** tocar Dokploy pre-spec) | no | sin tests / requerido: paridad example↔runtime + keyring fuera de BD |
| Túnel SSH dev `:15437` → PG | **sí** — contrato de acceso ops/dev (documentar) | n/a | n/a / smoke manual documentado |
| Harness tests `playnex_test` (Dokploy) | **sí** — excepción vs `test-infra` Virtumall; guards nombre DB/rol; TX rollback; pool 5 | no | sin tests / requerido: happy path harness + rechazo si DB≠`*_test` / rol≠`playnex_test` |
| Deploy Next standalone / Dockerfile | **no** mutar imagen en este pedido; **sí** consumirá DSN cuando exista — contrato de arranque ya fijado | smoke build histórico | build / no reabrir Dockerfile sin necesidad |
| App UI fixtures (`/data`, features shop) | **no** — sin cablear ORM/DAL/negocio | smokes UI sueltos | sin BD / no elevar aquí |
| Auth real / sesión | **no** código; schema `users` ya existe como verdad futura | no | sin tests / crítico futuro → nivel 3 |
| Checkout / pagos / wallet (runtime) | **no** código; DDL wallet/payments es invariante futura | no | sin tests / crítico futuro → nivel 3 + 2º eje |
| Jobs retención / Cloudinary delete | **sí** como **diseño de invariante** (fuera de TX; hard-delete allowlist); **no** implementar workers aquí | no | sin tests / cuando nazcan: presupuesto + idempotencia + lock |
| Backups dump diario | **sí** requisito constitucional; **destino bloqueado** | no | sin tests / bloqueante hasta que el dev defina destino |
| ElayBet / otros servicios VPS | **no** — instancia/roles PlayNex aislados por decisión | n/a | — |
| Skill `test-infra` (Virtumall) | **sí** — excepción documentada; skill del kit **no** se reescribe en este explore | n/a | deuda de kit vs proyecto |

**Candidato #1 a romperse en silencio:** provisionar PG/roles o pegar `DATABASE_URL` en Dokploy **sin** migraciones/`0001` ni guards del runner → app o tests hablan con schema vacío/incorrecto o apuntan a QA/prod. Marcar para 🛑 en spec si el pedido omite el paso de migrate o los guards `_test`.

### Estado de tests por flujo (deuda visible)

- Infra tests BD PlayNex: **inexistente** (sin compose local propio, sin harness, sin dbmate).
- Smokes UI actuales **no** cubren roles/migraciones/keyring.
- Hueco nivel: todo flujo tocado de infra está en **sin tests** frente a requerido ≥ happy path (migraciones + guards harness); caminos que custodian dinero/auth en DDL quedan como **deuda futura de nivel 3**, no del cableado de negocio de este ciclo.

### Segundo eje (caminos críticos — señales en DDL, aún sin runtime)

| Señal | ¿Presente hoy? | Cobertura |
|---|---|---|
| Concurrencia | Triggers wallet append-only / saldo en SQL; sin app | sin tests de carrera |
| Cruza un contrato | DSN/roles/keyring = contrato de entorno naciente | sin test de paridad env |
| Depende del tiempo | `expires_at`, jobs `run_at`, retención | sin tests; jobs no corren |
| Muta invariante dinero/estado | wallet_ledger forbid update/delete | solo DDL; sin mutation tests |

Señal presente sin test = **deuda de dimensión** para cuando existan flujos críticos cableados; listar en spec como deuda o cierre.

---

## Patrón detectado / qué ya existe (a seguir)

1. **Fuente de verdad de esquema** = skill `database/schema/` (no Prisma, no Virtumall). `0001` debe ser ese SQL; regenerar schema tras migraciones posteriores.
2. **Migraciones ≠ boot** (`database/SKILL.md` + decisión): paso de deploy separado; Dockerfile actual no corre migrate (mantener).
3. **Deploy self-hosted Dokploy** ya archivado: standalone + Dockerfile; env allowlist mínima; secrets ops fuera del contenedor (`#1644`).
4. **Data-safety**: dump antes de borrados; hard-delete + backup; CASCADE de negocio = footgun — DDL actual a inspeccionar en design para FKs (explore no propone ALTER).
5. **Jobs**: Next sin scheduler in-process; retención/Cloudinary = nivel ≥1 (cron plataforma o cola PG) con lock/CPU en topology cuando existan.
6. **Tests**: kit dice Docker local Virtumall; **PlayNex** sigue excepción Dokploy `playnex_test` + TX isolation — documentar en spec, no silenciar.

---

## Bloqueantes / preguntas al dev (sin inventar)

1. **+2 GB swap** en el VPS — prerrequisito **antes** de crear `pg-prod`.
2. **Destino de backups** — PENDIENTE/BLOQUEADO; sin destino no se cierra el requisito constitucional dump diario 7–14 días.
3. **Límite de memoria (MB)** de `pg-prod` — lo fija el dev.
4. Topology: **vCPU/RAM reales** del host siguen `?`.
5. ¿Agregar `db/migrations/**` (y/o `dbmate*`) a `sdd.paths.json` en este ciclo? (hoy el gate no ve dbmate.)
6. Confirmación explícita de **no tocar Dokploy** hasta spec aprobada (ya en pedido).
7. Valor de `PLAYNEX_DATA_KEYRING`: **no generar** en agentes; solo plantilla + proceso de provisión humana.

---

## Runtime declarado

- **Self-hosted** Dokploy / `next start` + `output: "standalone"`.
- Next **16.4.6** = Active LTS → no eleva riesgo por versión fuera de soporte.
- PG objetivo: **18** (notes + decisiones); app aún sin pool.

---

## Recomendación de ruta SDD (orquestador)

| Pregunta | Respuesta |
|---|---|
| ¿Trivial? | **No** — infra, secretos, schema gate, tests. |
| ¿Mediana? | Insuficiente si se comprime design de roles/migrate/harness. |
| ¿Grande? | **Sí** — propose útil (orden escalonado + excepción test-infra + backup gate) → spec (checkpoint) → design → tasks → apply → verify. |
| ¿Dokploy en apply? | Solo **después** de spec aprobada; explore/spec no mutan el panel. |

**Riesgo declarado: ALTO.**

---

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: [database/SKILL.md, database/runtime/topology.md, database/schema/notes.md (+ schema.sql inspeccionado), test-infra/SKILL.md, nextjs-reference/SKILL.md, nextjs-reference/references/rol-por-archivo.md, nextjs-reference/references/deploy-runtime.md, nextjs-reference/references/versiones-seguridad.md, backend-reference/references/data-safety.md, backend-reference/references/jobs-scheduling.md, specs/_done/dokploy-first-deploy/archive.md, specs/_done/foundation-scaffold/explore.md]
