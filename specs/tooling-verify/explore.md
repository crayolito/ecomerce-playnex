# Explore — tooling-verify

**Proyecto:** PlayNexStore (`ecommerce`)  
**Fecha:** 2026-12-01  
**Pedido:** mini-fase aparte de Base OPS — reparar tooling para que `npm run sdd:verify` emita recibo.  
**Restricciones absolutas (ciclo):** NO Dokploy · NO tocar `schema.sql` · NO Fase 3 negocio.  
**Alcance de esta fase:** solo investigación → este artefacto. Sin editar app.

---

## Memoria previa consultada

- #1701 Verify catalog-energy-pass PASS → verify histórico = build + smoke; **`sdd:verify` ausente = deuda documentada**. Implica: este ciclo cierra esa deuda transversal, no inventa un patrón nuevo de “verify sin recibo”.
- #1655 / #1645 Verify shop-home / foundation PASS → mismo patrón: sin recibo formal; opt-out Vitest declarado en features UI. Implica: el gate `unit` del recibo kit (Vitest) **nunca estuvo alineado** al stack real (smokes `node` / `node --test`).
- #1638 Cursor kit adaptado a PlayNexStore → Dokploy key **no** va en `mcp.json`; usar env. Implica: el wrapper `.cursor/scripts/run-dokploy-mcp.mjs` + `.env.local` es el patrón correcto (WC ya lo sigue).
- #1712 Engram repair 2026-12-01 → no duplicar Engram en mcp de proyecto + user; paths JSON. Implica: Engram removido del WC de `.cursor/mcp.json` vs HEAD es coherente con “un solo MCP” global; decisión de versionado del diff queda al DEV.
- (sin resultados para) `"Base OPS"` / `"dependency-cruiser"` como topic dedicado — la evidencia de deuda vive en repo (`specs/base/verify-prep.md`, `specs/_done/dokploy-first-deploy/verify.md`).

---

## Qué existe hoy (inventario)

### `package.json` — scripts reales

| Script | Comando | Rol |
|---|---|---|
| `dev` / `build` / `start` / `lint` | Next + eslint | runtime UI |
| `test:catalog` | `node …/filter-sort-products.smoke.mjs` | smoke Node |
| `test:account-progress` | smoke Node | smoke |
| `test:admin` | smoke Node | smoke |
| `test:order-confirmation` | smoke Node | smoke |
| `test:checkout-discount` | smoke Node | smoke |
| `test:migrations` | `node scripts/verify-migrations.mjs` | Base — estructural + gated PG |
| `test:keyring` | `node --test scripts/keyring-blob.test.mjs` | Base — nivel 2 + errores |
| `test:pg-harness` | `node --test scripts/pg-test-harness.test.mjs` | Base — harness PG (1 skip gated) |
| `dbmate` / `email:dev` | ops/dev | fuera de recibo |

**Ausentes (y el recibo kit los nombra):** `sdd:verify`, `sdd:arch`, `test:pg`, cualquier script Vitest.

**Deps:** `next@16.4.6`, React 19, eslint 9, typescript 5, `pg` — **sin** `vitest`, **sin** `dependency-cruiser` en `dependencies`/`devDependencies` ni en `node_modules/`.

### `.cursor/sdd.receipt.json` — gates configurados (kit default)

| Gate | Comando | Estado observado 2026-12-01 |
|---|---|---|
| `index` | `codegraph index` (skip si no hay bin) | skip-friendly (exit 0) |
| `typecheck` | `npx tsc --noEmit` | ✅ exit 0 |
| `lint` | `npm run lint` | ❌ exit 1 — **9 errors / 3 warnings** |
| `arch` | `node .cursor/scripts/sdd/arch-guard.mjs src` | ❌ exit 1 — depcruise placeholder / no JSON |
| `unit` | `npx vitest run` | ❌ / hung — Vitest **no** en deps |
| `test:pg` | `npm run test:pg` | ❌ Missing script |
| `sdd-self-test` | `node --test .cursor/scripts/sdd/*.test.mjs` | ✅ 35 pass / 0 fail |

`budget.maxLines`: 400.

### Runners SDD presentes

- `.cursor/scripts/sdd/verify-receipt.mjs` — emite `.sdd/receipt.json` solo si worktree==index y **todos** los gates salen 0.
- `.cursor/scripts/sdd/check-receipt.mjs` — pre-commit: exige recibo + tree match + presupuesto.
- `.cursor/scripts/sdd/arch-guard.mjs` — `npx depcruise … --output-type json` + falla si 0 módulos o violaciones.
- `.cursor/scripts/sdd/sdd-gate.mjs` — señales `sdd.paths.json` / approve / bypass.
- `.cursor/dependency-cruiser.cjs` — **existe** (config capas Nest-ish + circular). Template Next: `.cursor/templates/dependency-cruiser.nextjs.cjs`.
- `.cursor/githooks/pre-commit` — llama `sdd-gate.mjs pre-commit` + `check-receipt.mjs`.
- **`core.hooksPath` UNSET** en este clone → hooks del kit **no están activos** hasta `sh .cursor/setup.sh` (o equivalente).

### Harness Base (ya cableado; no es `test:pg`)

Corrido en explore:

- `test:pg-harness` → 11 pass, 1 skip gated (`AC-D2` sin `playnex_test`) — exit 0  
- `test:migrations` → estructural OK + `VERIFY_MIGRATIONS_GATED` — exit 0  
- `test:keyring` → 8 pass — exit 0  

### Framework / runtime

- **Next.js** `16.4.6` (Active LTS según `nextjs-reference/references/versiones-seguridad.md`; skill + `rol-por-archivo.md` cargados).  
- **Runtime:** self-hosted — `next.config.ts` `output: "standalone"` + `Dockerfile` multi-stage (Dokploy). No Angular / no Nest.  
- **No es Vercel-first.**

### MCP / docs laterales (señales para propose/spec; no gates)

- `.cursor/mcp.json` (WC): `codegraph` + `dokploy-mcp` con **paths absolutos locales**; Dokploy vía wrapper que lee `.env.local` — **sin secretos en JSON**.  
- Diff vs HEAD: bloque **`engram` removido** del working copy (HEAD aún lo declara). Alineado a #1712 (Engram global, no duplicar).  
- `api-vemper.md`: doc pública de contrato API mayorista Vemper (~1234 líneas), **untracked** (`??`); headers muestran placeholders (`vpg_xxxxxxxxxxxxx` / `yyyyyyyyyyyyy`), **sin secretos reales visibles**. **Decisión de versionado en el repo = pendiente del DEV** (¿commitear? ¿dónde? ¿sync con Virtumall?).

---

## Por qué cada gate falla (causa raíz)

| Gate / síntoma | Causa raíz (no síntoma) |
|---|---|
| `npm run sdd:verify` → Missing script | El runner y `sdd.receipt.json` existen, pero **nunca se cableó** el script npm. Features UI cerraron con deuda explícita; Base U14 documentó lo mismo y **no** cableó. |
| `lint` rojo | ESLint React Compiler / `react-hooks/set-state-in-effect` (y warnings) en UI **preexistente**. 9 errores en: `create-ticket-modal`, `subscription-renewal-bar`, `use-count-up`, `admin-drawer`, `admin-import-modal`, `data-table` (+2 warnings tanstack), `category-listing-client`, `qr-code-display`, `qr-payment-view`; + warning `sync-kit.mjs` unused. **No** es un bug nuevo del recibo: el gate lint nunca pudo ponerse verde con el árbol actual. |
| `arch` | `arch-guard` exige JSON de `depcruise`. `npx depcruise` resuelve un **paquete placeholder** anti dependency-confusion (“no usable code”) porque **`dependency-cruiser` no está instalado** como dep local. Config `.cjs` sí existe; falta el bin real. |
| `unit` = `npx vitest run` | **Desalineación kit↔proyecto:** el recibo asume Vitest; el repo adopta **smokes `node`** y **`node --test`**. Vitest no está en package.json; `npx` no tiene runner local (puede colgarse/descargar basura). Además, los `*.test.mjs` bajo `.cursor/scripts/sdd/` ya son `node:test` (cubiertos por `sdd-self-test`), no Vitest. |
| `test:pg` Missing script | El recibo kit nombra `test:pg`; Base entregó **`test:pg-harness` / `test:migrations` / `test:keyring`**. Nombre distinto → Missing script. |
| Recibo no emitido | `verify-receipt` exige **todos** los gates verdes + worktree limpio. Con script ausente o gates rojos → no hay `.sdd/receipt.json`. |

---

## Blast radius (codegraph)

CodeGraph MCP en error de discovery; se usó **CLI** (`codegraph explore` / `impact`). Índice `.codegraph/` presente.

### Impacto directo de símbolos tooling

| Símbolo / archivo | `codegraph impact` / callers | Lectura |
|---|---|---|
| `verify-receipt.mjs` | impact: solo el archivo | Consumido por **contrato humano/npm** (`sdd:verify`) y por `receipt.test.mjs` (repos temp). No hay callers TS de app. |
| `arch-guard` | callers: ninguno en grafo | Solo vía gate `arch` del recibo. |
| `check-receipt.mjs` | impact: solo el archivo | Consumido por **pre-commit hook** (si `hooksPath` apunta a `.cursor/githooks`). |
| `sdd-gate.mjs` | blast: `prePush` / `postCommit` / `approvedTree` / `APPROVAL_RE` internos; tests en `gate.test.mjs` | Decide si el diff exige spec. |
| `package.json` scripts | grafo no indexa JSON; consumidores: apply units, verify docs, Base verify-prep, humanos | Cambiar scripts = contrato de CI local / apply. |

### Flujos conectados (fuera del grafo de símbolos app, pero reales)

1. **Pre-commit / commits por unidad apply** — sin recibo, `check-receipt` bloquea (cuando hooks estén instalados). Hoy `hooksPath` unset → riesgo de commits sin recibo hasta setup.
2. **`sdd-apply` unidades** — el agente exige `npm run sdd:verify` + pegar `=== RECIBO SDD ===` antes de devolver el commit al DEV.
3. **Base OPS verify** — `specs/base/verify-prep.md` marca recibo formal como deuda; cablear tooling desbloquea verify “completo” de Base **sin** mezclar Fase 3.
4. **Lint en `features/checkout/**`** — paths en `sdd.paths.json` → cualquier fix de lint ahí **dispara señal de spec** en pre-commit (área sensible checkout).
5. **No toca:** Dokploy MCP deploy, `schema.sql`, pasarelas, jobs, Fase 3 negocio (restricción del pedido).

---

## Tabla de flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `verify-receipt` → emisión `.sdd/receipt.json` | **sí** — cablear script + alinear gates es el Must | sí (`receipt.test.mjs`, 35 suite self-test) | happy+errores+bordes / requerido: mismo (herramienta de camino crítico del proceso SDD) |
| `check-receipt` + `githooks/pre-commit` | **sí** — consume el recibo; setup `hooksPath` puede entrar en scope | sí (receipt/gate tests en temp repos) | recovery parcial (forjado/HEAD/size) / requerido: happy+errores |
| `sdd-gate` (señales paths) | **sí si** se editan archivos bajo globs (`features/checkout/**`, etc.) por fixes lint | sí (`gate.test.mjs`) | happy+errores / requerido: igual |
| Gate `lint` (eslint repo-wide) | **sí** — debe pasar para recibo | no (lint ≠ suite) | sin tests de regla / requerido: verde determinista en CI local |
| Gate `arch` (dependency-cruiser) | **sí** — instalar + posiblemente ajustar config a layout `features/` | presets.test carga `.cjs`; no cruza `src` real | sin medición real hoy / requerido: al menos “cruza >0 módulos + 0 error” |
| Gate `unit` (hoy Vitest) | **sí** — hay que **redefinir** el comando | smokes Node existen; Vitest no | smokes happy path dispersos / requerido: suite agregada que el recibo corre |
| Gate `test:pg` vs Base harness | **sí** — alias o remap de comando | `test:pg-harness` + migrations + keyring | harness: happy+errores (+ skip gated) / requerido: no Missing script; PG gated OK |
| `sdd-self-test` | no (ya verde) — no cambiar runner `node --test` | sí 35/35 | recovery completo del kit / mantener |
| `typecheck` / `tsc` | no esperado | n/a | ✅ / mantener |
| Apply units (features futuras) | **sí** — dejan de poder “verificar” sin recibo | n/a | proceso / requerido: recibo usable |
| Base OPS verify | **sí** (desbloqueo documental) — sin tocar schema/Dokploy | harness Base verdes (gated) | ver `verify-prep` / no exigir PG apply sin OPS |
| Dokploy deploy / schema.sql / Fase 3 | **no** (restricción) | — | — |

**Candidato #1 a romperse en silencio si se cablea mal:** mapear `unit` a un comando incompleto (solo un smoke) mientras el recibo “verde” sugiere cobertura total — o instalar depcruise con config Nest-ish que cruza 0 módulos útiles en un árbol `src/features` y da **verde falso** (por eso existe `arch-guard`).

---

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Sí, en lo principal: scripts + deps + fixes lint + remap gates se revierten con git. No migra datos ni schema. **Excepción leve:** `npm i -D dependency-cruiser` (y lockfile) es reversible con revert. → no fuerza riesgo MEDIO por irreversibilidad. |
| **Quién consume** | Consumidores **internos**: pre-commit, apply/verify agentes, DEV local. No hay partner/móvil consumiendo el recibo. `api-vemper.md` es contrato **externo** pero **fuera del Must de esta feature** (solo mención / decisión DEV). → no ALTO por consumidor externo del tooling. |
| **Cuándo corre** | Bajo demanda humano/`sdd:verify` y en pre-commit al commit. **No** cron/cola. → no aplica jobs-scheduling. |
| **Qué volumen** | Gates sobre el árbol fuente actual (~features UI + scripts). No procesa filas de prod. Volumen de lint = archivos TSX existentes (orden ~10 archivos con error). En 12 meses crece con el repo, no con BD. |
| **Dinero / auth / datos sensibles** | Tooling en sí: **no**. Fixes lint mínimos en `features/checkout/*` tocan **UI de pago mock** (área sensible de paths) pero no precios/servidor/auth. Riesgo de negocio del fix lint: bajo si solo se elimina setState-in-effect sin cambiar contrato. |
| **Infra** | Sí, en sentido **tooling/arranque del proceso de calidad**: scripts npm, deps de análisis, posiblemente `core.hooksPath`. **No** Dockerfile/nixpacks/migrations/schema. → riesgo mínimo **MEDIO** por infra de gates (constitución: arranque/deploy/tooling de verificación). |

---

## Clasificación

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | **Mediana** | Varios archivos (package.json, sdd.receipt.json, posiblemente lockfile + N fixes lint + opcional hooks setup). No es 1 archivo trivial. No es pipeline grande multi-capa de negocio. |
| **Riesgo** | **MEDIO** | Infra de gates + pre-commit; desalineación kit↔stack; lint en paths checkout (señal SDD). Reversible; sin dinero/auth server; sin schema/Dokploy. No ALTO. |
| **Complejidad de dominio** | **Baja** | Alineación de comandos y deps; no reglas de negocio nuevas. Decisiones: qué comando es `unit`, qué es `test:pg`, cuántos lint fixear vs defer. |
| **Tipo** | Intervención sobre **kit/legacy tooling** acoplado a proceso SDD (no feature de producto). | Si propose ve más de un camino (p.ej. instalar Vitest vs remap a node:test) → plan corto escalonado, no big-bang. |
| **Framework skills** | Next (self-hosted standalone). Cargar nextjs-reference en apply/verify si se toca app UI. **No** angular/nestjs. Frontend-reference si se editan hooks/effects en checkout/account/admin. |

**Señal ruta SDD:** **mediana** → `explore` → `spec` (checkpoint) → `apply` → `verify`. Saltar propose/design/tasks **solo si** el DEV elige una opción de alineación sin ambigüedad en spec; si hay 2+ opciones (Vitest vs node:test; arch instalar vs quitar gate; lint mínimo vs lint-all) → **propose** corto antes de spec.

---

## Estado de tests vs lo que el recibo exige

| Área | Nivel actual | Nivel requerido (recibo usable) | Hueco / deuda |
|---|---|---|---|
| Kit SDD (`*.test.mjs`) | recovery / bordes (35 pass) | mantener bajo `sdd-self-test` | ninguno |
| Smokes features (`test:*` Node) | happy path | el gate `unit` debe ejecutar **algún** agregado real | **deuda:** no hay script agregado; Vitest fantasma |
| Base PG harness | happy+errores + skip gated | comando en recibo que no sea Missing script | **deuda de nombre:** `test:pg` ≠ scripts reales |
| Lint | rojo | verde para emitir recibo | **9 errores** preexistentes |
| Arch | no mide (placeholder) | cruza >0 + 0 error | **dep no instalada** + config puede no matchear `src/features` |
| Dimensiones 2º eje (dinero/auth) | N/A a tooling | N/A | no abrir Fase 3 |

**Deuda de dimensión (si el remap de `unit` pretende “cubrir” checkout dinero):** los smokes actuales **no** cubren concurrencia / invariantes de dinero — no fingir que el gate unit del recibo = camino crítico de pagos.

---

## Opciones de alineación (para propose/spec — sin elegir acá)

1. **Cablear `sdd:verify`**  
   `"sdd:verify": "node .cursor/scripts/sdd/verify-receipt.mjs"` (+ opcional `sdd:arch` wrapper). Must mínimo.

2. **Gate `unit`**  
   - **A (preferible al stack real):** remap a agregador `node --test` / npm-run-all de smokes existentes + scripts Base no-PG, **sin** introducir Vitest.  
   - **B:** instalar Vitest y migrar — más costo, contradice opt-outs históricos de features UI.  
   - **C:** quitar gate `unit` del recibo hasta haber suite — deja hueco visible (🛑 en spec si se acepta).

3. **Gate `arch`**  
   - Instalar `dependency-cruiser` real (`npm i -D`) + verificar que `arch-guard` cruza >0 en `src` (ajustar `.cjs` / template Next si el layout `features/` no dispara reglas Nest-ish).  
   - Alternativa: remover gate `arch` del recibo con deuda explícita (rompe enforcement SOLID del kit).

4. **Gate `test:pg`**  
   - Alias `"test:pg": "npm run test:pg-harness"` (y/o cadena migrations+keyring).  
   - O remap del comando en `sdd.receipt.json` a los tres scripts Base.  
   - Skip gated ya existe dentro del harness — no inventar verde de apply PG.

5. **Gate `lint`**  
   - Fix mínimo de los 9 `set-state-in-effect` (incl. `qr-payment-view` / countdown) sin rediseño.  
   - Atención: paths `features/checkout/**` → señal `sdd.paths` / spec scope.  
   - Warnings tanstack `incompatible-library` pueden quedar o degradarse según política eslint.

6. **Hooks**  
   - Documentar / incluir en tasks: activar `core.hooksPath=.cursor/githooks` para que el recibo **importe** en commits. Fuera de eso el recibo es ceremonial.

7. **Fuera de scope (reafirmar)**  
   Dokploy · schema.sql · Fase 3 · inventar Vitest “porque el kit lo dice” sin decisión DEV.

---

## Señales mcp.json / api-vemper (para el padre)

- **mcp.json:** paths absolutos de máquina local; Dokploy sin secretos en JSON (wrapper + `.env.local`). Engram **quitado en WC** vs HEAD — coherente con Engram user-level (#1712); el DEV decide si el commit de mcp viaja en esta feature o aparte.  
- **api-vemper.md:** contrato externo Vemper (doc API pública), placeholders en headers, **untracked**. Versionado en git = **decisión pendiente del DEV**; no bloquea el Must del recibo.

---

## Hallazgos clave (handoff)

1. El recibo no se emite porque **falta el script npm** y porque **4/7 gates** están desalineados o rojos (lint, arch, unit, test:pg); typecheck + sdd-self-test ya sirven.  
2. Causa estructural: **kit default (Vitest + test:pg + depcruise)** nunca se adaptó al stack PlayNex (smokes Node + harness Base).  
3. Ruta recomendada de proceso: **mediana** explore→spec→apply→verify; riesgo **MEDIO**; complejidad de dominio **baja**.

---

## Referencias cargadas

📚 Referencias cargadas: [constitution-codigo.mdc 2c261a0a, herramientas-detalle.mdc 801a70f1, nextjs-reference/SKILL.md, nextjs-reference/references/rol-por-archivo.md, nextjs-reference/references/versiones-seguridad.md, codegraph CLI explore/impact, specs/base/verify-prep.md, specs/_done/dokploy-first-deploy/verify.md]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
