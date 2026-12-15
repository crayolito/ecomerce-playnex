# Explore — Build roto por Cache Components (B-5 / G-1 / G-2 / H-4)

> Unidad: exploración + medición de solo lectura. **No se tocó `src/**` ni `next.config.ts` del repo.**
> Las mediciones con cambios (opciones a/b) se hicieron en copias desechables fuera del repo
> (`/root/proyectos/_bcc-a`, `/root/proyectos/_bcc-b`), borradas al cerrar.
> Fuente de la consigna: `docs/proveedores/webhook-registro.md` (B-5, H-4) y `docs/auditoria/INFORME-2.md` (G-1, G-2).

## Metadatos

| Dato | Valor |
| --- | --- |
| Worktree | `/root/proyectos/playnex-spec-build` |
| Rama | `spec/build-cachecomponents` (HEAD `61304d4`, desde `main`) |
| Fecha | 2026-12-12 |
| Next | `16.4.6` (Turbopack), `output: "standalone"` |
| BD de la sesión | `playnex_build_cachecomponents_test` en `playnex-pg-test` (`127.0.0.1:5433`), migrada |
| `npm ci` | 11 s · 677 paquetes · `node_modules` 652 MB (antes **no existía** en este worktree) |
| Artefactos | `specs/build-cachecomponents/{explore,spec}.md` |

## Pregunta

`npm run build` en `main` sale **exit 1** con `cacheComponents: true` contra `export const runtime` y
`export const dynamic`. ¿Se quitan los flags (opción a) o se migran los 57 sitios (opción b)?
¿Dónde corre `next build` para que el recibo no vuelva a dejar pasar un build roto (H-4)?

## Evidencia medida (reproducible)

### Build de partida (worktree limpio, `node_modules` real)

```
$ npm run build
▲ Next.js 16.4.6 (Turbopack)
✓ Running next.config.ts took 25ms
- Cache Components enabled
- Partial Prefetching enabled
Error: Turbopack build failed with 57 errors:
```

- **exit 1 en 7 s** (falla al parsear módulos, antes de compilar).
- **57 errores** con el mensaje exacto `Route segment config "runtime"|"dynamic" is not compatible with nextConfig.cacheComponents. Please remove it.`
- **40 archivos**: 26 route handlers + 14 páginas.
- Desglose: **26** `runtime` + **31** `dynamic`; 14 archivos tienen ambos (57 = 26 + 31).

| Área | Archivos | `runtime` | `dynamic` | Total |
|---|---|---|---|---|
| `src/app/(admin)/**` páginas | 8 | 0 | 8 | 8 |
| `src/app/(cuenta)/**` páginas | 6 | 0 | 6 | 6 |
| `src/app/api/account/**` | 5 | 5 | 1 | 6 |
| `src/app/api/auth/**` | 2 | 2 | 0 | 2 |
| `src/app/api/chat/**` | 3 | 3 | 3 | 6 |
| `src/app/api/cron/**` | 1 | 1 | 0 | 1 |
| `src/app/api/internal/**` | 6 | 6 | 5 | 11 |
| `src/app/api/orders/**` | 7 | 7 | 7 | 14 |
| `src/app/api/webhooks/**` | 2 | 2 | 1 | 3 |
| **Total** | **40** | **26** | **31** | **57** |

`export const runtime` siempre vale `"nodejs"`; `dynamic` siempre `"force-dynamic"`. Además hay
5 `export const maxDuration = 30` en `api/internal/jobs/**` (no son incompatibles, no están en el conteo).

### ¿El código usa realmente Cache Components?

`rg` sobre `src/**`:

| API | Resultado | Evidencia |
|---|---|---|
| `'use cache'` | **0 usos reales** | solo 3 menciones en comentarios: `src/lib/cache/catalog-tags.ts:3`, `src/features/product-detail/lib/request-prices.ts:11`, `.../request-price-context.ts:10` (los tres dicen explícitamente que NO se usa) |
| `cacheLife` | **0** | — |
| `cacheTag` | **0** | — |
| `unstable_cache` | **0** | — |
| `revalidateTag` | **1** | `src/lib/cache/catalog-cache.ts:11` → `revalidateTag(tag, { expire: 0 })`; los tags viven en `src/lib/cache/catalog-tags.ts` |
| `fetch` con `cache: "no-store"` | 8 | clientes HTTP y pollers (checkout/vemper/zonamovie) |

**Conclusión dura:** la app **no adoptó** Cache Components. `cacheComponents: true` hoy no habilita
ningún `'use cache'`; solo introduce un modelo de render (PPR + validación de segment config) que el
código nunca pidió. Los 57 exports no son deuda de migración: son código escrito para el modelo clásico.

## Memoria previa consultada

No se corrió `mem_search` al inicio de esta sesión: la unidad fue medición directa sobre el repo
(build reproducible), no una exploración de flujos. Al guardar la decisión, Engram devolvió como
candidata una observación previa — `obs-bdd97702`, *"build de main roto por cacheComponents vs
runtime/dynamic"* (`topic_key: ops/build-cachecomponents-roto`, tipo `discovery`) — **consistente** con
lo medido acá: la memoria registraba el hallazgo, no la medición del arreglo. Se resolvió como
`scoped` (la nueva observación acota la anterior a una decisión medida + plan de gate).

El repo gana sobre la memoria: la medición de esta sesión (57 errores, exit 1 en 7 s) es la que manda.

## Blast radius (codegraph)

- **Render de toda la app**: el flag cambia el modelo de `next build`/`next start` (prerender + streaming
  + validación). Es global por definición, no por archivo.
- **Rutas de negocio en el conteo**: `api/orders/**` (7), `api/webhooks/{vemper,binance-pay}` (2),
  `api/internal/**` + `api/cron/**` (7), `api/account/**` (5), `api/auth/**` (2), `api/chat/**` (3).
- **Páginas**: 8 admin + 6 cuenta (todas dependen de sesión).
- **Arranque/deploy**: `main` no compila ⇒ ningún redeploy reemplaza el contenedor ⇒ B-1/B-2 del webhook
  quedan inalcanzables. Es el primer bloqueo en el orden real.
- **Rutas GET** (2): `api/chat/conversations/route.ts`, `api/orders/[token]/route.ts`. Si en una
  migración a Cache Components se quita `dynamic = "force-dynamic"`, un GET deja de tener garantía
  explícita de no cachearse (riesgo de fuga por usuario).

## Cobertura de tests de los flujos afectados

- El recibo (`sdd:verify`) corre `typecheck`, `lint`, `arch`, `unit`, `test:pg` y 6 suites de integración.
  **Ninguno ejecuta `next build`** (H-4): por eso `main` acumuló 57 errores con el recibo verde.
- No existe test que lea `next.config.ts` ni que valide invariantes de segment config.
- Suites que cubren los flujos del blast radius: `test:acceso`, `test:checkout`, `test:pagos`,
  `test:vemper`, `test:entrega`, `test:admin`, `test:storefront`, `test:ops` (todas contra BD real).
- `loading.tsx`: **0**; `error.tsx`: **0**; `generateStaticParams`: **0**; `revalidate`/`fetchCache`: **0**.
- Archivos bajo `src/app` que usan APIs de request (`cookies()`, `headers()`, `getSession`,
  `searchParams`): **32**. I/O síncrono (`new Date()`, `Date.now()`, `Math.random()`, `randomUUID()`): **2**.

## Propiedades del cambio

| Propiedad | Estado |
|---|---|
| Contrato de API (rutas, bodies, errores) | **No cambia** |
| Esquema/BD/migraciones | **No toca** |
| Secretos/env | **No toca**; el build no debe necesitar secretos |
| Auth/authz | No cambia; el render de páginas con sesión sí (opción b) |
| Dinero/fulfillment | No cambia el código; opción b cambia **cuándo** se renderiza (riesgo de cache por usuario) |
| Reversibilidad | Opción a: 2 líneas, `git revert` de 1 archivo. Opción b: reescritura del borde HTTP |

## Riesgo

**MEDIO.** El cambio de la opción (a) es de 2 líneas y altamente reversible, pero es **global** (todo el
build/render) y es el desbloqueo de deploy. La opción (b) es **ALTO**: toca 40 archivos, 7 rutas de
dinero/entrega, y el modo incremental deja todas las rutas opt-out. La decisión es binaria y está medida;
no hace falta `propose` separado si el dev acepta la postura de la spec, pero el apply va en 4 pasos con
rollback por paso.

## Qué NO se pudo verificar

- Build con un `DATABASE_URL` de **producción** (no hay y no se puede usar): la medición usó contexto de
  harness (`PLAYNEX_DB_HARNESS=1` + BD `_test`, el mecanismo documentado de las suites). El guard
  `APP_DSN_FORBIDDEN` (`src/lib/db/dsn-guards.ts:74-78`) **prohíbe** a propósito un DSN `_test` como
  runtime de la app: por eso la variante con BD se midió explícitamente como harness.
- Tiempo del recibo completo con el gate nuevo (no se corrió `sdd:verify` en esta sesión): se usa la
  medición registrada en el propio recibo (9m49s) + la medición aislada del build.
- Que Dokploy compile igual que local: se asume el mismo `npm ci` + `next build` (el Dockerfile no se tocó).

## Lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 144d7572

Reglas siempre activas presentes en contexto: `constitution.mdc`, `sdd-workflow.mdc`,
`explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`, `AGENTS.md`.
Skill: `.cursor/skills/nextjs-reference/SKILL.md` + `references/cache-render.md`.
