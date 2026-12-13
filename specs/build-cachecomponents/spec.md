# Spec — Build: salir de Cache Components para desbloquear `main` (B-5) y cerrar el gate (H-4)

> Feature: `build-cachecomponents` · 2026-12-12 · worktree `/root/proyectos/playnex-spec-build` (`spec/build-cachecomponents`, base `main` `61304d4`).
> Fuente: `specs/build-cachecomponents/explore.md` (evidencia medida, reproducible) + `docs/proveedores/webhook-registro.md` B-5/H-4 + `docs/auditoria/INFORME-2.md` G-1/G-2.
> **Esta sesión es SOLO spec: no toca `src/**` ni `next.config.ts`, no ejecuta `sdd-gate approve` y no sella.**
> Riesgo **MEDIO** (config global, altamente reversible). Apply en 4 cambios + verificación del artefacto, con rollback por paso (§8).

## Paths en scope

- next.config.ts
- src/app/(shop)/soporte/page.tsx
- .cursor/scripts/sdd/build-config-guard.test.mjs
- .cursor/sdd.receipt.json
- specs/build-cachecomponents/**

> Nada de pagos, órdenes, auth ni esquema. El contrato de las 26 rutas y las 14 páginas **no cambia**:
> el cambio solo devuelve `runtime`/`dynamic` a su semántica clásica.

## ⚠️ Flujos sin cobertura (revisar antes de aprobar)

- **Ningún gate ejecuta `next build`** (H-4). Los 57 errores vivieron con el recibo verde. Se cierra con el gate §7.
- **La página `/soporte` no tiene test de render**: solo `getSupportContact` está cubierto (`tests/admin/settings.test.ts:119-147`). Se resuelve por tabla de rutas + ese test (§9 AC-BCC07).
- **`/pedido/recuperar`** es estática y no toca BD (verificado): no requiere cambios.
- El build en Dokploy **no está medido** en esta sesión (se asume `npm ci` + `next build`, sin cambios de Dockerfile).

## 1. Problema (medido, no inferido)

`next.config.ts:6-7` activa `cacheComponents: true` + `partialPrefetching: true`. En Next 16.4.6 eso
convierte cada `export const runtime` y `export const dynamic` bajo `src/app` en **error de build**:

```
Error: Turbopack build failed with 57 errors:
./src/app/(admin)/admin/page.tsx:12:14
Error: Route segment config "dynamic" is not compatible with `nextConfig.cacheComponents`. Please remove it.
./src/app/api/webhooks/vemper/route.ts:14:14
Error: Route segment config "runtime" is not compatible with `nextConfig.cacheComponents`. Please remove it.
```

| Escenario | Config | Cambios | Env | Exit | Wall |
|---|---|---|---|---|---|
| **S0** estado actual | flags ON | — | — | **1** | **7 s** (57 errores) |
| **S1** opción (a) sin BD | flags OFF | 2 líneas | — | 1 (solo `/soporte`: `CONFIG_MISSING`) | 14 s |
| **S2** opción (a) + BD harness | flags OFF | 2 líneas | `DATABASE_URL(_test)` + `PLAYNEX_DB_HARNESS=1` | **0** | **21 s** frío (compile 6.7 s + tsc 11.0 s) · **7 s** caliente |
| **S3** opción (a) + `/soporte` dinámico, **sin BD** | flags OFF | 3 líneas | — | **0** | **20 s** |
| **S4** opción (b) mecánica | flags ON | 57 remociones | BD harness | **1** (`/admin/clientes`: `blocking-prerender-dynamic`) | 21 s |
| **S5** opción (b) incremental | flags ON | 97 ediciones (57 + `instant=false` × 40 segmentos) | BD harness | **0** | 24 s · todas las rutas `◐`/`ƒ` opt-out |

**Corrección a la auditoría:** G-1 decía que el build "tolera" `dynamic` leyendo `build/utils.js`.
**Falso para 16.4.6**: el build **falla** con 31 errores de `dynamic` y 26 de `runtime`. G-1 vuelve a
ser bloqueante en su efecto (B-5) y esta spec lo trata como tal.

**La app no usa Cache Components:** `'use cache'` = 0 usos reales, `cacheLife` = 0, `cacheTag` = 0,
`unstable_cache` = 0; `revalidateTag` = 1 (`src/lib/cache/catalog-cache.ts:11`). Los tags de catálogo
(`src/lib/cache/catalog-tags.ts`) funcionan igual con el modelo clásico.

## 2. Comparación de opciones — POSTURA

### (a) Quitar `cacheComponents` + `partialPrefetching` de `next.config.ts`

- **Costo:** 2 líneas (+1 en `/soporte` para el build sin BD). Medido: **exit 0 en 20-21 s**.
- **Reversibilidad:** **alta**. `git revert` de un archivo; sin datos, sin esquema, sin contrato. Re-activar
  los flags devuelve exactamente el estado S0.
- **Qué se pierde:** PPR/Cache Components y el prefetch parcial (App Shell). **Hoy no se usa ninguno**:
  no hay una sola directiva `'use cache'`; el único beneficio real sería futuro.
- **Qué se gana:** los 57 `runtime`/`dynamic` vuelven a ser configuración **viva** (hoy son errores o
  config muerta); el build deja de depender de un modelo que el código no adoptó; `main` vuelve a desplegar.

### (b) Migrar los 57 sitios a Cache Components

- **Costo real medido:** remover los 57 exports **no alcanza**. S4 falla en `/admin/clientes` con
  `Next.js encountered uncached or runtime data during prerendering` (`blocking-prerender-dynamic`):
  las páginas con sesión (`getSession`/`cookies()`) quedan sin boundary. El camino incremental oficial
  (`instant = false`) exige **97 ediciones en 40 archivos** (S5) y deja **todas** las rutas opt-out.
  Después hay que convertir ruta por ruta: **32 archivos** usan APIs de request y hay **0** `loading.tsx`
  y **0** `error.tsx`.
- **Riesgo:** **ALTO**. Toca el borde de `api/orders/**` (7), `api/webhooks/**` (2), `api/internal/**`
  + `api/cron/**` (7), `api/account/**` (5), sesión de admin/cuenta. Quitar `dynamic` de los **2 GET**
  (`api/chat/conversations`, `api/orders/[token]`) elimina su garantía explícita de no cachearse.
  El modo de fuga clásico (`references/cache-render.md`: cachear datos por usuario) está a un `'use cache'`
  de distancia, y hoy no hay experiencia ni tests de ese modelo.
- **Tamaño:** 40 archivos + boundaries por ruta + estrategia de render por ruta en `design.md`. Es una
  migración de arquitectura, no un fix.

### **Postura: (a).**

La justifico con el grep: **el código no usa Cache Components**. Migrar 97+ ediciones y reescribir el
borde HTTP para habilitar una capacidad que nadie usa es sobreingeniería con riesgo en dinero/entrega.
(b) queda como ciclo propio, con precondiciones: `loading.tsx`/`error.tsx`, estrategia de render por ruta
en `design.md`, tests de caracterización de los 2 GET y de los flujos de sesión, y adopción **por ruta**
(nunca big-bang). Disparador: una necesidad real de caching/PPR, no "porque el flag existe".

## 3. Scope (MoSCoW)

### Must

1. **Quitar `cacheComponents: true` y `partialPrefetching: true`** de `next.config.ts`. (a)
2. **`/soporte` dinámico**: `export const dynamic = "force-dynamic"` (1 línea, §6 D-2). Es lo que hace
   que el build **no necesite BD** (S3) y de paso corrige que el contacto de soporte quede congelado en
   el HTML del build (hoy se prerenderiza `getSupportContact`).
3. **Guard test determinista**: `.cursor/scripts/sdd/build-config-guard.test.mjs` (node:test) que falla
   si en el mismo árbol conviven `cacheComponents: true` y cualquier `export const runtime|dynamic` bajo
   `src/app`. Corre solo con el gate existente `sdd-self-test`.
4. **Gate `build` en `.cursor/sdd.receipt.json`** (H-4), ejecutando `npm run build` en un worktree sin
   secretos (gracias a Must 2). Presupuesto actualizado con la medición.
5. **Webhook de Vemper sigue respondiendo 401** en el artefacto de producción (`standalone`), sin tocar
   la ruta ni el formato (H-2 queda fuera de alcance).
6. **Tabla de rutas preservada**: 60 dinámicas (`ƒ`) + 2 estáticas (`○ /_not-found`, `○ /pedido/recuperar`);
   ningún route handler pierde su garantía dinámica.

### Should

1. Registrar en `docs/ops/` que el build ya no necesita `DATABASE_URL` (evita que el próximo operador
   "arregle" el gate inyectando una BD de producción).
2. Dejar anotado en `specs/build-cachecomponents/` el disparador de (b) para que no se pierda.

### Won't

1. Migrar a Cache Components (opción b) — ciclo propio.
2. Tocar `Dockerfile`, `nixpacks`, CI de Dokploy o el pipeline de deploy.
3. Corregir H-2 (401 como `application/problem+json`) — dueño: `vemper`.
4. `turbopack.root` para worktrees con `node_modules` symlinkado (G-2): se resuelve con `npm ci`;
   cambiar `turbopack.root` es otra decisión.

## 4. Evidencia de aceptación — artefacto real

El 401 se verificó sobre el **server standalone** (el artefacto que corre en producción), no solo en dev:

```
$ node .next/standalone/server.js   # NODE_ENV=production, sin firma, sin VEMPER_WEBHOOK_SECRET
$ curl -s -o body -w '%{http_code} %{content_type}' -X POST /api/webhooks/vemper -d '{}'
401 application/json
{"code":"WEBHOOK_UNAUTHORIZED"}
```

Medido en S2 (build con BD) y en S3 (build sin BD): **mismo resultado**. El 429/rate-limit y la firma
correcta no se ejercitaron (fuera de alcance).

## 5. H-4 — dónde corre `next build`

| Dónde | Costo medido | Cobertura | Bypass | ¿Necesita BD? |
|---|---|---|---|---|
| **Gate en `.cursor/sdd.receipt.json`** (recomendado) | **+20 s frío / +7 s caliente** por verify | Todo el build (cualquier regresión de build, no solo esta) | No dentro del flujo SDD; queda atado al `tree` del index | **No**, con `/soporte` dinámico (S3) |
| Hook `pre-push` | +20 s por push | Solo lo que se pushea | **Sí**: `--no-verify`; y no corre si no hay push | No |
| `sdd-gate` (pre-commit) | +20 s por **commit** | Solo commits | `--no-verify` | No |

**Decisión: gate en el recibo.** Es determinista, se ejecuta en el mismo lugar que ya corre
`typecheck`/`lint`/`arch` y queda firmado contra el hash del árbol. Presupuesto: el recibo declara
**9m49s** medidos y `maxMinutes: 15`; +20 s frío ⇒ **10m09s** (+3,4 %), +7 s caliente ⇒ 10m00s (+1,2 %).
Ubicación sugerida en el orden de gates: después de `arch` y antes de las suites, para que un build roto
corte en ~7 s en vez de esperar 8 minutos de suites.

**Costo real adicional:** `.next` = 144 MB (71 MB de `cache/`) en el worktree. Aceptable; se limpia con
`rm -rf .next` y no se versiona.

**Comando del gate (sin secretos, sin BD):**

```sh
npm run build
```

> Si el DEV prefiere **no** tocar `/soporte` (D-2), el gate pasa a necesitar BD y el comando se vuelve
> `DATABASE_URL=$DATABASE_URL_TEST PLAYNEX_DB_HARNESS=1 npm run build`. Es más caro y acopla el build a
> una BD migrada; por eso la recomendación es la variante sin BD.

## 6. Decisiones DEV

| ID | Decisión | Opciones | Respuesta DEV |
|---|---|---|---|
| **D-1** | Postura (a) vs (b) | a = quitar flags / b = migrar 57 sitios | **(a)** — quitar `cacheComponents` + `partialPrefetching` (§2) |
| **D-2** | `/soporte` dinámico | (i) `force-dynamic` (build sin BD, contacto siempre fresco) / (ii) dejarla estática y dar BD al gate | **(i)** — `export const dynamic = "force-dynamic"` (1 línea) |
| **D-3** | Dónde corre el build | gate en recibo / pre-push / sdd-gate | **Gate `build` en `.cursor/sdd.receipt.json`**, en cada verify (§5) |
| **D-4** | Alcance del 401 | solo verificar que sigue 401 / además corregir H-2 | **El 401 del webhook de Vemper NO se toca en esta spec.** Se mantiene el cuerpo `{"code":"WEBHOOK_UNAUTHORIZED"}`; el `application/problem+json` (H-2) va a la spec de **Hardening**. AC-BCC04 se limita a verificar status 401 en el artefacto |
| **D-5** | Disparador para (b) | ahora / cuando haya necesidad real de caching | **No se migra a Cache Components ahora.** Solo se reabre si una **página medida** lo necesita (p. ej. presupuesto de render/latencia medido); entra como **v1.1**, con las precondiciones de §2 |

> D-1…D-5 registradas el 2026-12-12. **El sello de la spec no lo emite esta sesión**:
> no se ejecutó `sdd-gate approve` ni se escribió la línea de aprobación (§ cierre).

## 7. Guard test (impide reintroducir el choque)

`.cursor/scripts/sdd/build-config-guard.test.mjs` (node:test, ~1 s):

1. Lee `next.config.{ts,js,mjs}` y detecta `cacheComponents: true` (regex sobre el fuente; no requiere
   parsear TS).
2. Recorre `src/app/**` y detecta `export const runtime =` / `export const dynamic =`.
3. **Falla** si ambos coexisten, listando `archivo:línea` (mismo mensaje que Next, para que el dev lo
   reconozca). Pasa si el flag está apagado (los exports son válidos) o si no hay exports.
4. **Se auto-prueba con fixtures** (strings/temp dir): un caso con el par presente (debe fallar) y uno con
   el flag apagado (debe pasar). Sin eso, un guard roto pasaría verde.
5. No requiere build ni BD. Corre con el gate existente `sdd-self-test`
   (`node --test .cursor/scripts/sdd/*.test.mjs`), así que no agrega un gate nuevo.

> El guard cubre **esta** clase de regresión en 1 s; el gate `build` cubre **cualquier** regresión de
> build en 20 s. Son complementarios, no alternativos.

## 8. Orden de apply y rollback por paso

| Paso | Cambio | Verificación | Rollback |
|---|---|---|---|
| 1 | Quitar `cacheComponents` + `partialPrefetching` de `next.config.ts` | `npm run build` (con BD harness) → solo puede fallar `/soporte` | re-agregar 2 líneas |
| 2 | `force-dynamic` en `/soporte` | `npm run build` **sin** `DATABASE_URL` → exit 0 (S3) | quitar 1 línea |
| 3 | `build-config-guard.test.mjs` | `node --test .cursor/scripts/sdd/build-config-guard.test.mjs` verde + fixture roja | borrar archivo |
| 4 | Gate `build` en `.cursor/sdd.receipt.json` | `npm run sdd:verify` verde; medir el wall real | quitar el gate |
| 5 | Verificación de artefacto | `node .next/standalone/server.js` + `curl` → **401** | — |

Cada paso deja el árbol construible. No hay big-bang ni migración de datos.

## 9. Criterios de aceptación (medibles)

| ID | Criterio | Cómo se verifica |
|---|---|---|
| **AC-BCC01** | Desde un worktree limpio **sin `.env` ni BD**, `npm run build` sale **exit 0**. | `env -u DATABASE_URL … npm run build; echo $?` → `0`. Medido: 20 s (S3). |
| **AC-BCC02** | `next.config.ts` no declara `cacheComponents` ni `partialPrefetching`. | `rg -c "cacheComponents\|partialPrefetching" next.config.ts` → sin match; el build no imprime "Cache Components enabled". |
| **AC-BCC03** | Tabla de rutas preservada: **60 `ƒ` + 2 `○`** (`/_not-found`, `/pedido/recuperar`), `/soporte` en `ƒ`; las 26 rutas API siguen dinámicas. | Salida de `next build` (sección `Route (app)`). |
| **AC-BCC04** | El 401 del webhook sigue en el artefacto de producción, **sin cambios de forma** (D-4). | `node .next/standalone/server.js` + `curl -X POST /api/webhooks/vemper -d '{}'` → `401`, `{"code":"WEBHOOK_UNAUTHORIZED"}`. Medido. **No** se exige `problem+json`: eso va a Hardening (H-2). |
| **AC-BCC05** | El guard test es **rojo** con el par `cacheComponents + runtime/dynamic` y **verde** sin el par. | `node --test .cursor/scripts/sdd/build-config-guard.test.mjs` con y sin fixture. |
| **AC-BCC06** | El recibo corre `next build` y falla si el build falla; presupuesto actualizado. | `npm run sdd:verify` verde; gate `build` en `.cursor/sdd.receipt.json`; nota de +20 s frío/+7 s caliente en `budget`. |
| **AC-BCC07** | `/soporte` refleja `store_settings` en cada request (no en el HTML del build). | Ruta en `ƒ` + `tests/admin/settings.test.ts` verde (119-147 cubre `getSupportContact`). |
| **AC-BCC08** | Cero cambios de contrato fuera de lo declarado. | `git diff --stat` limitado a los paths de §Paths; sin cambios en `src/app/api/**` ni en las 14 páginas. |

## 10. Deuda explícita

| # | Deuda | Dueño | Disparador | Por qué queda |
|---|---|---|---|---|
| 1 | Migración a Cache Components (opción b) | `build`/`storefront` | **una página medida lo necesita** (D-5: v1.1); no por decisión de "activar el flag" | Es una migración de arquitectura (97+ ediciones, boundaries por ruta) |
| 2 | H-2: el 401 usa `Response.json` y no `problem+json` | spec de **Hardening** (D-4) | ciclo de Hardening | Fuera de alcance por decisión DEV; acá solo se verifica que siga 401 |
| 3 | `turbopack.root` para worktrees con `node_modules` symlinkado (G-2) | `ops`/`base` | si reaparece el error de resolución | Se resuelve operativamente con `npm ci`; tocar `turbopack.root` es otra decisión |
| 4 | Prefijo/validación de `partialPrefetching` si algún día se re-activa | dueño de Next config | re-adopción de Cache Components | La doc exige `partialPrefetching` explícito con el flag; no aplica con el flag apagado |

## 11. Pedido incompleto — declarado antes de implementar

```
🛑 El AC "build exit 0 desde un worktree limpio" NO se cumple solo con las 2 líneas de next.config.ts:
- Falta / se saltea: /soporte prerenderiza y lee BD (getSupportContact(getPool())). En un worktree limpio
  sin DATABASE_URL el build muere con CONFIG_MISSING; y el guard APP_DSN_FORBIDDEN prohíbe usar una BD
  *_test como runtime fuera de contexto harness.
- Costo después: el gate de build quedaría acoplado a una BD migrada y a PLAYNEX_DB_HARNESS=1 (más caro,
  más frágil), o el build de main seguiría sin poder correr en limpio.
- Para cerrarlo: 1 línea (export const dynamic = "force-dynamic") en src/app/(shop)/soporte/page.tsx (D-2).
¿Lo cerramos bien (D-2 = sí), o lo dejamos como deuda explícita (gate con BD)?
```

## 12. Checklist de verificación (para apply/verify, no ejecutado acá)

- [ ] `npm run build` sin env → exit 0 (AC-BCC01)
- [ ] `rg "cacheComponents|partialPrefetching" next.config.ts` → 0
- [ ] Tabla de rutas 60/2 (AC-BCC03)
- [ ] `node .next/standalone/server.js` + curl → 401 (AC-BCC04)
- [ ] Guard test rojo/verde por fixture (AC-BCC05)
- [ ] `npm run sdd:verify` verde con el gate `build` (AC-BCC06)
- [ ] `git diff --stat` sin archivos fuera de scope (AC-BCC08)

## Lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Reglas siempre activas presentes en contexto: `constitution.mdc`, `sdd-workflow.mdc`,
`explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`, `AGENTS.md`.
Skill: `.cursor/skills/nextjs-reference/SKILL.md` + `references/cache-render.md`.

> **Constancia (2026-12-13):** el commit `7ebbe42` de `feat/build-cachecomponents` entró con bypass porque
> `## Paths en scope` traía anotaciones inline en los globs y el gate rechazaba `next.config.ts`. Con los
> paths pelados y el fix de `tooBroad` (un path literal en la raíz es preciso, no ancho), el gate pre-push
> lo cubre: `spec-required cubierto por: build-cachecomponents`. Sin cambios de código de la app.

Aprobado por dev: 2026-12-13 sha256:eb43dc3516f7
