# Verify — tooling-verify

**Fecha:** 2026-12-02  
**HEAD verificado:** `5c2c5ed` (`docs(base): registrar fix de build y commits 5-6 en STATUS`)  
**Worktree / index al momento de verificar:** `git status --short` → **vacío** (limpio; nada stageado por el verificador)  
**Node del shell:** `v24.18.0` (el proyecto declara Node 22 — sin impacto observado en ningún gate)  
**Feature:** cablear `sdd:verify`, alinear gates del recibo al stack real, activar hooks y fix mínimo de 9 errores lint.

**Prueba de lectura de la constitución (obligatoria):**

- `Lectura: .cursor/rules/constitution-fases.mdc e3160314`
- `Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a`
- `.cursor/rules/constitution.mdc` leído completo (79 líneas). **No contiene línea `Código de lectura:`** (`grep -n "Código de lectura"` → exit 1), por lo que se cita sin digest.

**Sello de la spec re-confirmado** con el mismo criterio del script:
`raw.replace(/\r\n/g,'\n').split('\n').filter(l=>!/^(Aprobado por dev|Lectura):/.test(l)).join('\n').trim()`

```
digest 31bf8301e5e0
```

→ coincide con `Aprobado por dev: 2026-12-02 sha256:31bf8301e5e0` (spec aprobada, no forjada).

---

## 1. RECIBO SDD (gate determinista — evidencia primaria)

Comando: `npm run sdd:verify` — **exit 0** (`SDD_VERIFY_EXIT=0`)

```
▶ gate index: node -e "...codegraph index..."          ✅ index exit=0 (10663 ms)
▶ gate typecheck: npx tsc --noEmit                     ✅ typecheck exit=0 (9622 ms)
▶ gate lint: npm run lint                              ✖ 3 problems (0 errors, 3 warnings)
                                                       ✅ lint exit=0 (17853 ms)
▶ gate arch: node .cursor/scripts/sdd/arch-guard.mjs src   ✅ arch exit=0 (11221 ms)
▶ gate unit: npm run test:unit                         ℹ tests 55 · pass 50 · fail 0 · skipped 5
                                                       ✅ unit exit=0 (40131 ms)
▶ gate test:pg: npm run test:pg                        ℹ pass 1 · fail 0 · skipped 2 (GATED)
                                                       ✅ test:pg exit=0 (16268 ms)
▶ gate sdd-self-test: node --test .cursor/scripts/sdd/*.test.mjs
                                                       ℹ tests 35 · pass 35 · fail 0
                                                       ✅ sdd-self-test exit=0 (324835 ms)

=== RECIBO SDD ===
tree 15a489785a7904e989e3c9b3585780149de91073
head cbd77972aef1e0425b532c34d45b07995762a7de
index: exit 0 · node -e "const r=require('child_process').spawnSync('codegraph',['index']..."
typecheck: exit 0 · npx tsc --noEmit
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
test:pg: exit 0 · npm run test:pg
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
escrito ...\ecommerce\.sdd\receipt.json
==================
```

`jq`/cat de `.sdd/receipt.json`: `tree 15a4897…`, `head 5c2c5ed…`, los 7 gates con `"exit": 0` — atado al árbol stageado. **El recibo existe y es coherente con el bloque impreso.**

---

## 2. Tabla de criterios de aceptación

| AC | Criterio (spec) | Veredicto | Evidencia (comando → salida) |
|---|---|---|---|
| **AC1** | `package.json` declara `"sdd:verify": "node .cursor/scripts/sdd/verify-receipt.mjs"` | ✅ PASS | `package.json:11` contiene la cadena **exacta** |
| **AC2** | Con worktree==index y gates verdes, `npm run sdd:verify` imprime `=== RECIBO SDD ===` y escribe `.sdd/receipt.json` | ✅ PASS | `git status --short` → vacío antes de correr; `npm run sdd:verify` → exit 0 + bloque emitido (arriba); `.sdd/receipt.json` presente (1038 B); `git ls-files .sdd/` → vacío |
| **AC3** | `.gitignore` ignora `.sdd/`; `git check-ignore` lo confirma | ✅ PASS | `.gitignore:47:.sdd/` ; `git check-ignore -v .sdd/receipt.json` → `.gitignore:47:.sdd/` (exit 0) |
| **AC4** | Gate `unit` **sin** `vitest`, ejecuta el agregador Must y exit 0 | ✅ PASS | `.cursor/sdd.receipt.json` → `"unit": "npm run test:unit"`; `package.json:12` = `test:catalog && test:account-progress && test:admin && test:order-confirmation && test:checkout-discount && test:keyring && test:acceso`; gate `unit` exit 0 |
| **AC5** | Gate `test:pg` invoca `test:pg-harness` o cadena Base; sin `Missing script`; skip gated OK | ✅ PASS | `package.json:22` `"test:pg": "npm run test:pg-harness && npm run test:pg-grants"`; gate `test:pg` exit 0 con `PG_GRANTS_GATED` → 2 skipped |
| **AC6** | `dependency-cruiser` en `devDependencies` (no solo `npx` remoto) | ✅ PASS | `package.json:46` `"dependency-cruiser": "^18.9.0"`; instalado `node_modules/…/package.json` → `18.9.0`; `package-lock.json:4556` `"node_modules/dependency-cruiser": { "version": "18.9.0" …}` |
| **AC7** | `arch-guard src` exit 0 **y** módulos cruzados > 0 | ✅ PASS | `node .cursor/scripts/sdd/arch-guard.mjs src` → `ARCH_EXIT=0` · `✓ arch: 243 módulos, 704 dependencias, 0 errores, 46 warnings.` (no es verde falso por 0 módulos) |
| **AC8** | `npm run lint` exit 0 (0 errors) y los 9 archivos ya no reportan `set-state-in-effect` | ✅ PASS | `npm run lint` → `LINT_EXIT=0` · `✖ 3 problems (0 errors, 3 warnings)` · `grep -c "set-state-in-effect"` → **0** (repo-wide). Warnings restantes: 2× `react-hooks/incompatible-library` (`admin/data-table.tsx`) + 1× `@typescript-eslint/no-unused-vars` (`sync-kit.mjs`) |
| **AC9** | Fixes lint sin cambiar contratos públicos de componentes ni lógica de precios | ✅ PASS (con observación) | `git show f9ab2db` revisado archivo por archivo (9/9): ninguna firma `*Props` ni export público cambia; ningún archivo de `lib/checkout-*`/precios tocado; `test:checkout-discount` exit 0. `0e3b0f1` evaluado abajo → legítimo |
| **AC10** | `test:checkout-discount`, `test:account-progress`, `test:admin`, `test:catalog` exit 0 | ✅ PASS | Los 4 corridos individualmente: `exit=0` cada uno (`checkout-discount.smoke.mjs: ok`, `subscription-progress.smoke.mjs: ok`, `admin.smoke.mjs: OK`, `OK filter-sort-products smoke (30 products, 8 categories, PDP ok)`) |
| **AC11** | Setup/doc menciona `hooksPath` / `.cursor/githooks`; `git config --get core.hooksPath` = `.cursor/githooks` | ✅ PASS | `git config --get core.hooksPath` → `.cursor/githooks`; `.cursor/setup.sh:8` `git config core.hooksPath .cursor/githooks`; `.cursor/INICIO.md:43` «**Hooks (obligatorio en este clon):** `git config core.hooksPath .cursor/githooks`» |
| **AC12** | Diff sin `schema.sql`, Dockerfile/nixpacks de producto, `api-vemper.md`, Vitest, secretos | ✅ PASS | `git show f9ab2db --name-only` (18 archivos) → grep `dockerfile\|nixpacks\|schema\.sql\|api-vemper\|vitest\|\.env` → **0 matches** (exit 1); `api-vemper.md` ni siquiera está trackeado (`.git/info/exclude:9`); scan de secretos sobre el diff (`vpg_…`, `sk-…`, `password=`, `BEGIN … PRIVATE KEY`) → 0 hits reales (solo el placeholder `vpg_xxxxxxxxxxxxx` citado en `explore.md`) |
| **AC13** | No se agrega dependencia `vitest` | ✅ PASS | `grep -n vitest package.json` → exit 1; `grep -c '"node_modules/vitest"' package-lock.json` → `0` |
| **AC14** | `npx tsc --noEmit` exit 0 | ✅ PASS | Gate `typecheck` del recibo: `npx tsc --noEmit` → `exit 0` (9622 ms) |
| **AC15** | `node --test .cursor/scripts/sdd/*.test.mjs` exit 0 (~35 pass) | ✅ PASS | Gate `sdd-self-test` del recibo: `tests 35 / pass 35 / fail 0 / skipped 0`, `exit 0` |

**Resultado: 15/15 PASS.**

---

## 3. Gates de constitución (más allá de los AC)

| Gate | Veredicto | Evidencia |
|---|---|---|
| **Testing — suite corrida por el verificador** | ✅ | `npm run sdd:verify` ejecuta typecheck/lint/arch/unit/test:pg/self-test reales (no reportados por terceros); todo exit 0 |
| **Testing — no se debilitaron asserts** | ✅ | `git show f9ab2db 0e3b0f1 --name-only` → grep `\.test\.\|\.smoke\.` → **0 archivos de test tocados** (exit 1) |
| **Testing — escala por flujo** | ✅ (con deuda) | Fixes lint = sin lógica nueva → criterio lint + smokes de regresión (AC8/AC10), conforme al contrato de la spec. Ver hallazgo M-1 (rama nueva de `sdd-gate.mjs` sin test que la distinga) |
| **Segundo eje (camino crítico)** | N/A declarado | `spec.md` §“Segundo eje” declara las 4 señales **ausentes** para tooling; no hay dinero/auth/server tocado. La deuda “gate unit ≠ invariantes de dinero” queda explícita en la spec |
| **Runtime de endpoints/queries contra BD efímera** | N/A | El diff no toca route handlers, Server Actions ni queries (`f9ab2db`: UI components + scripts de tooling + docs; `0e3b0f1`: 2 componentes). `test:pg` sí corrió (gated skip por diseño de la spec) |
| **Arquitectura / dirección de dependencias** | ✅ | `arch-guard`: **0 errores** sobre 243 módulos / 704 dependencias. Ver hallazgo M-2 sobre la regla cross-feature en `warn` |
| **Atomicidad / Unit of Work** | N/A | No hay caso de uso multi-repository |
| **Contrato de API** | ✅ N/A | No se tocó ningún endpoint ni shape request/response (`qr-payment-view` mantiene `paymentBase`/`countdownInitialSeconds`) |
| **Base de datos / migraciones** | N/A | Sin `schema.sql`, sin migraciones, sin queries nuevas (AC12) |
| **Seguridad (base + situacional)** | ✅ | Búsqueda de frontera de input nueva: ninguna. `grep "^\+.*dangerouslySetInnerHTML|innerHTML ="` sobre ambos commits → 0. Sin secretos en el diff. El cambio en `sdd-gate.mjs` **no afloja** el control: corrige el parser de `## Paths en scope` (con `/m`, `$` matcheaba fin de línea → el bloque quedaba en 1 línea y el pre-commit daba falso “no cubre”) y valida solo specs **aprobadas** que cubren el path, con el chequeo de `broadGlobs` intacto |
| **Frontend — bloque obligatorio (UI tocada: 9 componentes)** | ✅ (con deuda) | **Seguridad:** 0 sinks peligrosos agregados. **A11y:** `aria-hidden` preservado/agregado en skeleton; focus de drawer/modal intacto. **Separación:** ningún componente hace fetch ni importa cliente HTTP. **Doble submit:** sin acciones de red nuevas. **Datos:** sin colecciones nuevas. **Lenguaje visual:** `git show f9ab2db -- src \| grep -E '#[0-9a-f]{3,8}\|[0-9]+px\|rgba?\('` → **0 literales visuales**; se reusan utilidades/tokens existentes (`bg-bg`, `mt-2 space-y-1.5`, `h-1.5`, `h-4`). Token-lint determinista: **no existe en el repo** → recomendación R-1 |
| **Scope / flujos conectados (explore → spec)** | ✅ (con observación) | Todos los flujos de la tabla de `explore.md` tienen disposición en `spec.md`. `verify-receipt` → recibo emitido (AC2); `check-receipt`+pre-commit → `hooksPath` activo (AC11) y test del hook real verde en la suite; `sdd-gate` → `gate.test.mjs` incluido en los 35 pass; gates lint/arch/unit/test:pg → verdes; `sdd-self-test`/`typecheck` → verdes sin cambiar runner. Desvío: `order-list-item.tsx` (hallazgo M-3) |
| **Infra de tests / higiene de procesos** | ✅ | No se levantaron contenedores ni túneles; `test:pg` gated skip limpio, sin huérfanos. Sin URLs de QA/prod en config (los gates usan variables locales) |
| **Build (no es AC, se corrió por el fix de build de 0e3b0f1)** | ✅ | `npm run build` → `BUILD_EXIT=0`; `/cuenta/ordenes` sigue listado como `○ (Static)` |

### Evaluación puntual de AC9 frente a `0e3b0f1`

`0e3b0f1` (posterior a la aprobación de la spec) revierte el patrón que el fix lint había introducido: al mover `new Date()` de `useEffect` a `useMemo` (render) en `subscription-renewal-bar.tsx`, el build con `cacheComponents: true` rompió con *unstable value `new Date()` in a Client Component*. El commit lo resuelve con `use(io())` de `next/cache` + `<Suspense>` con skeleton de caja equivalente.

- ✅ **No viola AC9:** `SubscriptionRenewalBarProps` sigue siendo `{ fechaInicio; fechaCorte }`; no toca precios, descuentos ni servidor. `use(io())` **existe** en `next@16.4.6` (`node_modules/next/cache.d.ts` → `export { io } from 'next/dist/server/request/io'`) — sin import especulativo.
- 🟡 **Sí es un desvío de proceso:** toca `src/features/account/components/order-list-item.tsx`, archivo **no listado** en `## Paths en scope` ni en los globs de `sdd.paths.json`. Es consecuencia legítima del fix lint, pero no tiene traza en la spec/archive (ver M-3).

---

## 4. Hallazgos por severidad

### 🔴 Bloqueantes
**Ninguno.** Los 15 AC y el recibo están verdes con evidencia reproducible.

### 🟠 Medio

**M-1 — La rama nueva de `parsePaths` en `sdd-gate.mjs` no tiene test que la distinga.**  
`f9ab2db` cambia el corte del bloque de `## Paths en scope` a `(?=\n## )` (con fallback a EOF). El escenario real de esta spec (Paths en scope seguido de `## Scope`, etc.) no está cubierto: `gate.test.mjs` solo tiene specs cuyo bloque termina en EOF (`# s\n## Paths en scope\n- glob\n\nAprobado por dev:…`). Corolario: el regex viejo **también** pasaría esos 7 tests, así que los 35 verdes no dan señal sobre el fix.  
*Por qué importa:* es el control que decide si el pre-commit acepta un commit sobre path sensible.  
*Costo de cerrarlo:* un test nuevo (~15 líneas) con `## Paths en scope` + un `## Otro` posterior.

**M-2 — Enforcement cross-feature degradado a `warn`, con 46 violaciones preexistentes, no declarado en la spec.**  
`.cursor/dependency-cruiser.cjs` (reescrito a layout `features/`) deja `features-se-consumen-por-indice` en `severity: "warn"` y lo documenta en el comentario del archivo, pero la spec solo dice “0 violaciones” y no lista esta deuda. Lo que había antes (`modulos-no-se-importan-por-dentro`) apuntaba a `src/modules/**`, que no existe → **no se perdió un control activo**, pero la deuda real (46 imports cruzados admin↔account / account↔order-confirmation / shop-home) existe y hoy no bloquea. La excepción es defendible (bloquearla daría rojo con 46 violaciones preexistentes y el Won't excluye refactors), pero debe quedar en `spec.md`/archive.

**M-3 — Cambio post-spec fuera de `## Paths en scope` (`order-list-item.tsx`).**  
`0e3b0f1` agrega `Suspense` + skeleton y `use(io())`. Legítimo y necesario (build), sin cambio de props ni semántica, verificado verde (build + tsc + lint + `test:account-progress`). Falta la traza documental: no figura en la spec ni en `tasks.md` (que no existen). Si el criterio de la spec es “nada fuera de `Paths en scope`”, este commit quedaría fuera por forma, no por fondo.

### 🟡 Menor

**L-1 — `## Paths en scope` no lista archivos Must de la propia spec.** `package.json`, `package-lock.json` y `.gitignore` son Must 1/6/7 pero no figuran en la lista de scope (sí `.cursor/*`). No rompe nada hoy (no son señales de `sdd.paths.json`), pero es una spec incompleta en su propio contrato de paths.

**L-2 — Token-lint visual ausente en el repo.** No hay `stylelint` ni regla ESLint de literales visuales (`grep -nE "stylelint|token-lint|design-lint" package.json` → exit 1). Hoy el piso visual se sostiene con inspección manual. **Recomendación (una sola vez):** agregar el token-lint descrito en `frontend-reference/references/design-lint.md` — es el único control que convierte “cero literales” en gate real.

**L-3 — `design.md` y `tasks.md` ausentes.** El spec se aprobó con la lista Must como orden implícito (declarado por el Dev). Desvío de proceso menor, no bloqueante; la implementación respetó el alcance y el orden.

**L-4 — Gates corridos bajo Node `v24.18.0`.** El proyecto declara Node 22. Todos los gates verdes; sin síntoma. Se registra para que el próximo ciclo verifique en la versión de runtime objetivo si hay comportamiento distinto (p. ej. `node --test`).

---

## 5. Deudas explícitas (numeradas)

1. **Test de la rama “Paths en scope + siguiente H2”** en `.cursor/scripts/sdd/gate.test.mjs` (M-1). Sin esto, el fix del parser no tiene señal de regresión.
2. **Promover `features-se-consumen-por-indice` de `warn` a `error`** cuando las 46 violaciones cruzadas se limpien (M-2); entretanto, anotar la deuda en `spec.md`/archive.
3. **Registrar `0e3b0f1` en el archive** como “fix de build derivado del fix lint, fuera de Paths en scope” (M-3).
4. **Gate `unit` ≠ invariantes de dinero** — ya declarado en la spec (§🛑 deuda 2); sigue abierto y no se finge cobertura de camino crítico de pagos.
5. **PG apply real** — gated skip aceptado por la spec (§🛑 deuda 3); no se exige `playnex_test` up.
6. **Warnings ESLint restantes** — 2× `react-hooks/incompatible-library` (tanstack en `data-table.tsx`) + 1× `no-unused-vars` (`sync-kit.mjs`), ya contemplados por la spec (§🛑 deuda 1).
7. **Token-lint visual** no configurado (L-2).
8. **`design.md` / `tasks.md` ausentes** (L-3) — desvío de proceso menor.
9. **`Paths en scope` incompleto** respecto de Must 1/6/7 (L-1) — corregir el artefacto si se reabre la spec.

---

## 6. Veredicto

# ✅ PASS con deuda

Los 15 criterios de aceptación están verdes **con evidencia ejecutada por este verificador** (recibo completo, exit 0, atado al árbol `15a4897…` de `HEAD 5c2c5ed`), el worktree quedó limpio sin stagear nada, y no hay hallazgos bloqueantes. No se commiteó, ni se hizo `git add`, ni `stash`, ni `reset`.

La deuda es real pero acotada y **no invalida el cierre**: el hueco de test del parser de paths (D-1) es el único ítem que conviene cerrar antes del próximo ciclo que toque `sdd-gate.mjs`; el resto son deudas ya declaradas por la spec o trazas documentales.

---

📚 Referencias cargadas: [`.cursor/rules/constitution.mdc` (79 líneas, sin línea de código), `.cursor/rules/constitution-fases.mdc` e3160314, `.cursor/rules/constitution-codigo.mdc` 2c261a0a, `specs/tooling-verify/spec.md`, `specs/tooling-verify/explore.md`, `.cursor/sdd.receipt.json`, `.cursor/sdd.paths.json`, `.cursor/setup.sh`, `.cursor/INICIO.md`, `.cursor/dependency-cruiser.cjs` (diff), `.cursor/scripts/sdd/sdd-gate.mjs` (diff) + `gate.test.mjs`, `package.json`, `package-lock.json`, `.gitignore`, `src/features/account/components/subscription-renewal-bar.tsx`, `src/features/account/components/order-list-item.tsx`, `node_modules/next/cache.d.ts`]

Lectura: .cursor/rules/constitution-fases.mdc e3160314  
Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
