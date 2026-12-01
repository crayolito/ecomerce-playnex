# Explore — foundation-scaffold

> Solo andamiaje. Sin features de negocio. Objetivo: posicionar assets, fijar identidad visual (tokens + Sora), y separar superficies admin vs tienda sobre el stack Next 16 App Router + Tailwind 4 + TypeScript.

## Memoria previa consultada

- #1637 Proyecto inicializado → Engram/CodeGraph activos; base Next ya presente. Implica: no hay historial de features de negocio; el scaffold parte de create-next-app.
- #1638 Cursor kit adaptado a PlayNexStore → `sdd.paths` preset Next.js, `project.mdc` ecommerce, topology limpia, env. Implica: el kit ya no es Nest/CodeQuest; seguir rutas/señales Next. Topology sigue “pendiente al primer deploy”.
- #1644 Env anotado para DevOps VPS → `.env.example` / `.env.local` documentados (runtime vs ops). Implica: el scaffold no debe mezclar secretos Dokploy/VPS en env de app; no reabrir esa decisión.
- sin resultados para "foundation-scaffold schema logo paleta Sora" / "schema.sql database PlayNex" (discovery)
- Hallazgo para `mem_review` (repo gana): `.cursor/skills/database/schema/schema.sql` + `notes.md` siguen siendo **stub Virtumall/Prisma** (`SELECT 1;`), no PlayNex. El SQL real vive en la raíz como `schema.sql` (PlayNex Store PostgreSQL v1.1). Eso contradice cualquier memoria/kit residual de Virtumall.

---

## Qué existe hoy (evidencia)

| Pieza | Estado |
|---|---|
| Stack | Next `16.4.6` (Active LTS según `versiones-seguridad.md`), React 19.3, Tailwind `4.3.3` + `@tailwindcss/turbopack`, TypeScript ^5 |
| Runtime | Self-hosted asumido (`project.mdc` + topology: Next.js / Dokploy). `next.config.ts` sin `output: 'standalone'` aún; `cacheComponents: true`, `partialPrefetching: true` |
| App | Solo `src/app/{layout,page,globals,favicon}` — boilerplate create-next-app |
| Tipografía | Geist + Geist Mono via `next/font/google`; body cae a Arial en CSS |
| Tokens | `:root` blanco/`#171717` + dark media-query zinc; `@theme inline` mínimo |
| Public | SVGs default Next/Vercel (`next.svg`, `vercel.svg`, …) |
| Logo | `logo.jpeg` en **raíz** del repo (no en `public/`) |
| Schema | `schema.sql` en **raíz** (769 líneas, PG v1.1 PlayNex: roles, catálogo, orders, wallet, jobs, audit…) |
| Skill schema | `.cursor/skills/database/schema/schema.sql` = stub Virtumall (`SELECT 1`); `notes.md` habla de Prisma Virtumall |
| Features / capas | No hay `features/`, `components/`, `lib/`, `config/`, `dal/`, `proxy.ts`, `instrumentation.ts` |
| Tests | Cero tests del proyecto (solo `node_modules`) |
| Specs previas | Solo carpeta `specs/foundation-scaffold/` (init); sin features de negocio |

### Patrones detectados (a seguir)

1. **Next feature-based** (`nextjs-reference/references/estructura.md`): `src/app/` = solo routing; futuro `features/<x>/`, `components/`, `lib/`, `config/`. **No** Clean Architecture completa en día 0.
2. **Boilerplate create-next-app**: layout + page de marketing genérico. **No** es sistema visual de marca — Geist está en la lista de defaults prohibidos de `design-language.md`. Tratarlo como placeholder a reemplazar, no como UI a “conformar”.
3. **Schema skill**: fuente de verdad declarada = `.cursor/skills/database/schema/schema.sql`. Hoy está vacía/equivocada; el DDL real está en la raíz → hay que **reemplazar el stub** con el SQL PlayNex (y actualizar `notes.md`).

---

## Blast radius (codegraph)

Consulta: `RootLayout` / `Home` / `geistSans` / `geistMono` / `globals.css`.

| Símbolo | Callers / impacto | Tests |
|---|---|---|
| `RootLayout` (`src/app/layout.tsx`) | Única raíz de HTML; consume fuentes Geist + `globals.css`. Sin otros consumidores de app. | sin tests (0 hops) |
| `geistSans` / `geistMono` | Solo usados dentro de `RootLayout` | sin tests |
| `Home` (`src/app/page.tsx`) | Ruta `/` — página placeholder Next; imports de `/next.svg`, `/vercel.svg` | sin tests |
| `globals.css` | Importado solo por `RootLayout` | sin tests |
| Assets raíz `schema.sql`, `logo.jpeg` | **No indexados como símbolos de código** por CodeGraph (binario / SQL suelto). Impacto estructural: skill database + `public/` + docs; cero callers TS. | n/a |

**Resumen blast radius del scaffold:** acotado a la cáscara Next (layout/page/CSS/public). No hay features, API routes, DAL ni consumidores externos. Mover `schema.sql` al skill **no** cambia runtime (aún no hay migraciones/ORM cableados).

---

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Sí en lo esencial: mover archivos + tokens CSS + route groups se revierten con git. No aplica migraciones ni muta datos de BD. (Nota: reemplazar el stub Virtumall en el skill schema es reversible vía git; no deja estado migrado en prod.) |
| **Quién consume** | Nadie externo hoy (sin API pública, sin partners, sin app móvil). El schema skill lo consumen agentes/herramientas del repo, no un contrato HTTP. → no dispara “Cruza un contrato” hacia afuera. |
| **Cuándo corre** | Bajo demanda (build/dev humano). No cron/cola/listener. Topology: jobs = vacío. |
| **Qué volumen** | N/A para el scaffold. Schema futuro: tablas grandes aún sin números en topology (pendiente). Hoy 0 filas en prod (greenfield). Estimación 12 meses: **desconocida** — topology pide completar al primer deploy; no inventar. |
| **Dinero / auth / datos sensibles** | El **contenido** del DDL incluye wallet, pagos, roles, password_hash — pero este cambio **solo posiciona** el archivo y andamia UI. No cablea auth, no ejecuta DDL contra prod, no toca saldos. Sensibilidad del *código* del scaffold: baja. Sensibilidad del *artefacto schema* como fuente de verdad futura: alta (señalar para features siguientes). |
| **Infra** | Sí, en sentido débil: toca ubicación canónica del esquema (`database/schema/`) y posiblemente `notes.md` del skill. No toca Dockerfile/nixpacks/arranque/CI en el pedido actual. Topology leída: hosts/jobs pendientes. → riesgo mínimo **MEDIO** por señal de esquema. |

---

## Clasificación

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | Mediano→Grande (andamiaje multi-área) | Varios frentes: schema skill, `public/` logo, tokens/tipografía, route groups admin/tienda, limpieza boilerplate. No es “1 archivo sin lógica”. |
| **Riesgo** | **MEDIO** | Reversible y sin wiring de dinero/auth; blast radius chico; pero (1) señal de esquema/infra, (2) fija identidad visual y estructura de carpetas que todas las features futuras heredan, (3) Next 16 LTS OK (no sube riesgo). |
| **Complejidad de dominio** | **Alta en el DDL, baja en este cambio** | Schema v1.1 ya cierra roles, precios en variante, wallet append-only, soft-delete, jobs. Este pedido **no implementa** ese dominio — solo deja la fuente de verdad en su sitio. |
| **Tipo** | Greenfield skeleton (reemplazo de boilerplate) | No es refactor de legacy acoplado. |
| **Framework** | Next.js 16 App Router (no Angular, no Nest) | Cargar `nextjs-reference` + `rol-por-archivo` / `estructura` / `deploy-runtime` en fases siguientes. Runtime: **self-hosted (Dokploy / `next start`)**. |
| **Frontend** | Modo **CREACIÓN** de `design-language` | Paleta + Sora dadas por el dev; UI previa = template genérico (Geist/zinc), no identidad de producto. Forzar greenfield-skeleton front + cuatro decisiones en design. |

No es refactor legacy → `refactor-legacy.md` no aplica.

---

## Señales para fases siguientes

### greenfield-skeleton (backend + frontend)

- **Backend (`backend-reference/references/greenfield-skeleton.md`)**: entrevista aún pendiente en checkpoint de design. Señal del schema: muchas entidades con invariantes (wallet, precios, soft-delete) → dominio **completo** a futuro; para **día 0 sin features**, nivel **LIVIANO / feature-based Next** (`estructura.md`) evita carpetas vacías. Organización: **una app, un repo** (no monorepo Nest).
- **Frontend (`frontend-reference/references/greenfield-skeleton.md`)**: hay archivos bajo `src/app/**` que disparan globs de `frontend-layers.mdc`, pero el contenido es boilerplate create-next-app, no UI de producto. **Tratar como sin UI de marca** → skeleton front + **modo CREACIÓN**. Nivel recomendado a confirmar con el dev: **LIVIANO** (tokens + route shells), no Completo con `features/*/data` hasta la primera feature con datos.

### design-language — modo CREACIÓN

Cuatro decisiones (van a `design.md`, checkpoint antes de codear) — insumos ya aportados por el dev:

1. **Color (roles nombrados — borrador de input, no diseño cerrado)**  
   - Corporativo / identidad: `#000295`  
   - Texto principal / logo: `#FFFFFF`  
   - Fondo: `#0B0F19`  
   - Interactivo (botones/enlaces): `#2563EB`  
   - Superficie (cards/paneles/forms): `#151c2b`  
   - Texto secundario: `#94aeb8`  
2. **Tipografía**: Sora (display + cuerpo; utilitaria a decidir si hace falta mono). Reemplaza Geist (default prohibido).  
3. **Layout**: pendiente — separar **tienda (cliente)** vs **admin**; declarar si la home es superficie **marca** y `/admin` **producto** (reglas contradictorias en design-language).  
4. **Elemento signature**: pendiente (p. ej. tratamiento del logo / azul corporativo en chrome) — lo cierra design, no explore.

También: fuente única de tokens (`@theme` / tokens.css) **antes** del primer componente real; considerar `design-lint.md` en el arranque (recomendación, no implementado aquí).

### Separación admin vs tienda (hallazgo estructural)

Hoy una sola `src/app/page.tsx` en `/`. El patrón del repo a seguir es **route groups** en App Router, p. ej. `src/app/(store)/…` y `src/app/(admin)/…` (nombres exactos = decisión de design/propose), layouts distintos, sin lógica de negocio todavía.

### Schema

- Origen: `schema.sql` (raíz) — PlayNex Store PostgreSQL v1.1, requiere PG 18 (`uuidv7()`).  
- Destino canónico: `.cursor/skills/database/schema/schema.sql` (reemplazar stub Virtumall).  
- Actualizar `notes.md` (hoy habla de Virtumall/Prisma).  
- **Fuera de scope de este explore implementar**: migraciones versionadas, ORM, seed, cableado a Next.

### Logo

- Origen: `logo.jpeg` (raíz).  
- Destino esperado: `public/` (p. ej. `public/brand/logo.jpeg` o `public/logo.jpeg`) para consumo estático / `next/image`.

---

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `RootLayout` + tokens/fuentes (`src/app/layout.tsx`, `globals.css`) | **sí** — tipografía Sora, paleta/tokens, metadata/lang | no | sin tests / requerido: smoke visual o build (scaffold sin lógica → happy path de render/build) |
| Ruta `/` `Home` (`src/app/page.tsx`) | **sí** — se reemplaza/reubica al partir store vs admin | no | sin tests / smoke mínimo |
| Assets `public/*` (SVGs default) | **sí** — logo nuevo; defaults Next probablemente sobran | no | n/a |
| Skill schema (`.cursor/skills/database/schema/*`) | **sí** — reemplazo del stub por DDL PlayNex + notes | no | n/a (artefacto de skill; gate humano/agente) |
| Auth / sesión | **no** (solo DDL menciona users/roles; sin código) | no | sin tests / crítico futuro → nivel 3 cuando exista |
| Checkout / pagos / wallet (código) | **no** | no | sin tests / crítico futuro → nivel 3 + 2º eje |
| Pedidos / fulfillment (código) | **no** | no | sin tests / crítico futuro |
| Admin mutaciones (código) | **no** — solo carpeta/ruta shell | no | sin tests / cuando nazca → según lógica |
| Deploy/arranque (Dockerfile, nixpacks) | **no** en el pedido actual | no | — |
| Env / Dokploy MCP | **no** (ya decidido #1644) | n/a | — |

**Candidato #1 a romperse en silencio:** no hay consumidores de negocio. El riesgo silencioso real es **fijar estructura/tokens mal** y arrastrar deuda visual/arquitectónica a todas las features — no un flujo runtime.

### Deuda de tests (visible)

- Infra de tests del proyecto: **inexistente** (sin script `test`, sin Vitest/Playwright/Jest en `package.json`).  
- Flujos tocados: todos en **sin tests**; para scaffold sin lógica, el mínimo razonable es **build/`next build` verde** + (opcional) smoke E2E de shells vacíos — a adjudicar en spec.  
- Opt-out “prototipo” posible solo si el dev lo declara y no hay camino crítico cableado (constitución).

### Segundo eje (caminos críticos existentes)

No hay flujos de dinero/auth **implementados** que este cambio toque. El DDL documenta invariantes (wallet append-only, saldo ≥ 0, unique parciales) — **deuda de dimensión futura**, no del scaffold:

| Señal | ¿Presente en código runtime? | Cobertura |
|---|---|---|
| Concurrencia (wallet row lock) | solo en SQL triggers del archivo | sin tests |
| Cruza un contrato | no hay API aún | — |
| Depende del tiempo (`expires_at`, jobs) | solo DDL | — |
| Muta invariante dinero/estado | solo DDL | — |

---

## Recomendación de ruta SDD (para el orquestador)

| Pregunta | Respuesta |
|---|---|
| ¿Trivial? | **No** — multi-archivo, estructura nueva, identidad visual, señal schema. |
| ¿Mediana (`explore→spec→apply→verify`)? | Viable **si** design se comprime y las decisiones de carpetas/tokens ya vienen cerradas en spec. |
| ¿Grande (pipeline con design ± propose)? | **Recomendada.** Greenfield-skeleton + design-language CREACIÓN exigen checkpoint de diseño (cuatro decisiones + nivel skeleton + superficie marca vs producto) **antes** de codear. |
| ¿`propose` aporta? | **Sí, acotado.** Vale la pena un propose corto sobre: (a) nivel skeleton LIVIANO vs Completo día 0, (b) nombres de route groups store/admin y URLs, (c) dual-surface (tienda=marca, admin=producto), (d) si entra `design-lint` + dependency-cruiser Next en este PR o en el siguiente. Alternativa más simple: spec+design directos si el dev ya fija esas cuatro. **No** hace falta plan escalonado tipo legacy. |

**Riesgo declarado: MEDIO.**  
**Próximo handoff:** propose (opcional pero útil) → spec (checkpoint) → design (CREACIÓN + skeletons, checkpoint) → tasks → apply → verify.

---

## Runtime declarado

- **Self-hosted** (Dokploy / `next start`), no Vercel por defecto.  
- Topology: hosts/métricas/jobs aún “pendiente” (2026-11-28).  
- Next 16.4.6 = Active LTS → no eleva riesgo por versión.

---

📚 Referencias cargadas: [constitution-codigo, herramientas-detalle, nextjs-reference/SKILL, nextjs-reference/estructura, nextjs-reference/deploy-runtime, nextjs-reference/versiones-seguridad, database/SKILL, database/runtime/topology, frontend-reference/greenfield-skeleton, frontend-reference/design-language, backend-reference/greenfield-skeleton, sdd.readproof.json]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
