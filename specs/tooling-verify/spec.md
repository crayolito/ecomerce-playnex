# Spec — tooling-verify

**Proyecto:** PlayNexStore (`ecommerce`)  
**Feature:** `tooling-verify`  
**Origen:** `specs/tooling-verify/explore.md` (riesgo MEDIO, tamaño mediana)  
**Dirección:** aprobada por el DEV en pedido «Parte A» (sin `propose`; Must/Won't fijos abajo).

---

## Paths en scope

- `.cursor/sdd.receipt.json`
- `.cursor/dependency-cruiser.cjs`
- `.cursor/scripts/sdd/sdd-gate.mjs`
- `.cursor/setup.sh`
- `.cursor/INICIO.md`
- `src/features/account/components/create-ticket-modal.tsx`
- `src/features/account/components/subscription-renewal-bar.tsx`
- `src/features/account/lib/use-count-up.ts`
- `src/features/admin/components/admin-drawer.tsx`
- `src/features/admin/components/admin-import-modal.tsx`
- `src/features/admin/components/data-table.tsx`
- `src/features/category-listing/components/category-listing-client.tsx`
- `src/features/checkout/components/**`
- `specs/tooling-verify/**`

## ⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)

- **Gate `lint` (eslint repo-wide):** tocado; no es suite de tests → se cierra con criterio **exit 0 determinista** de `npm run lint` (no caracterización aparte).
- **Gate `arch` sobre `src` real:** hoy no mide (placeholder); tras instalar depcruise → criterio **módulos cruzados > 0 y 0 violaciones**; sin test de caracterización de capas de app (deuda aceptable: enforcement vía `arch-guard`, no suite de dominio).
- **Smokes del agregador `unit`:** ya existen como happy path; el remap **no inventa** cobertura de camino crítico de pagos — deuda explícita: gate `unit` ≠ invariantes de dinero (ver Testing).

⚠️ FLUJOS SIN COBERTURA (bloqueantes sin plan): ninguno — los EN SCOPE tienen test existente del kit, smoke de regresión, o criterio de gate verificable arriba.

---

## Problema

`npm run sdd:verify` **no existe** y, aunque se invocara el runner (`.cursor/scripts/sdd/verify-receipt.mjs`), **no emitiría** `.sdd/receipt.json` porque cuatro gates del kit están desalineados o rojos respecto al stack real:

| Gate | Hoy | Causa (explore) |
|---|---|---|
| Script `sdd:verify` | Missing | Nunca cableado en `package.json` |
| `lint` | exit 1 | 9 errores `react-hooks/set-state-in-effect` (lista abajo) |
| `arch` | exit 1 | `dependency-cruiser` no instalado → placeholder / 0 JSON útil |
| `unit` | Vitest fantasma | Recibo pide `npx vitest run`; el repo usa smokes `node` / `node --test` |
| `test:pg` | Missing script | Recibo pide `test:pg`; Base entregó `test:pg-harness` (+ migrations/keyring) |

Además: `core.hooksPath` unset → hooks en `.cursor/githooks` no corren; `.gitignore` no ignora `.sdd/` / recibo local.

**Lista lint Must (9 errores, explore):**

1. `src/features/account/components/create-ticket-modal.tsx`
2. `src/features/account/components/subscription-renewal-bar.tsx`
3. `src/features/account/lib/use-count-up.ts`
4. `src/features/admin/components/admin-drawer.tsx`
5. `src/features/admin/components/admin-import-modal.tsx`
6. `src/features/admin/components/data-table.tsx`
7. `src/features/category-listing/components/category-listing-client.tsx`
8. `src/features/checkout/components/qr-code-display.tsx`
9. `src/features/checkout/components/qr-payment-view.tsx`

> **Checkout + `sdd.paths`:** globs `**/features/checkout/**` en `.cursor/sdd.paths.json`. Los fixes en `qr-*` están **EN SCOPE de tooling-verify** (no feature de checkout nueva). El gate de pre-commit exige esta spec aprobada al tocar esos paths.

---

## Scope (MoSCoW)

### Must

1. Cablear en `package.json`: `"sdd:verify": "node .cursor/scripts/sdd/verify-receipt.mjs"` (opcional: `"sdd:arch"` wrapper al mismo `arch-guard` si aporta DX).
2. Remap gate `unit` en `.cursor/sdd.receipt.json` a un **agregador** de smokes/`node --test` **ya existentes** — **SIN Vitest**. Agregador mínimo obligatorio:
   - `test:catalog`
   - `test:account-progress`
   - `test:admin`
   - `test:order-confirmation`
   - `test:checkout-discount`
   - `test:keyring`  
   (vía script npm tipo `test:unit` / `npm-run-all` / cadena `&&`, o `node --test` solo donde ya hay `*.test.mjs`; no omitir ninguno de la lista).
3. Instalar `dependency-cruiser` real (`devDependency` + lockfile) y dejar gate `arch` verde: `arch-guard.mjs src` cruza **>0 módulos** y **0 violaciones**. Ajustar `.cursor/dependency-cruiser.cjs` (o alinear al template Next) **solo si** hace falta para que el layout `src/features/**` no dé verde falso por 0 módulos.
4. Remap `test:pg` → `test:pg-harness` **o** cadena Base (`test:pg-harness` ± `test:migrations` ± `test:keyring`) vía alias npm y/o comando en `sdd.receipt.json`. Skip gated PG apply (`VERIFY_MIGRATIONS_GATED` / sin `playnex_test`) = **OK** (exit 0 permitido).
5. Fix **mínimo** de los 9 errores `react-hooks/set-state-in-effect` listados — sin rediseño UI, sin cambio de contrato API/props de negocio, sin tocar precios/servidor.
6. Activar / documentar `core.hooksPath=.cursor/githooks` (vía `sh .cursor/setup.sh` o pasos equivalentes en doc de setup del kit; el clon deja de tener hooks unset como estado “esperado”).
7. `.gitignore`: ignorar `.sdd/` y artefactos de recibo equivalentes (p.ej. `.sdd/receipt.json`); no commitear recibos locales.

### Should

- Warnings ESLint no bloqueantes (p.ej. tanstack `incompatible-library`, `sync-kit.mjs` unused) pueden quedar; si se tocan, solo de paso en el mismo archivo Must.
- Confirmar que `sdd-self-test` y `typecheck` siguen verdes tras los remaps (no cambiar sus runners).

### Could

- Script `sdd:arch` explícito en `package.json`.
- Nota corta en `specs/base/verify-prep.md` o archive apuntando que la deuda de recibo se cierra en `tooling-verify` (doc only; no obligatorio para el recibo).

### Won't

- Dokploy (deploy, MCP secrets, providers).
- `schema.sql` / migraciones de esquema de negocio / Fase 3.
- Instalar o migrar a **Vitest**.
- Mover / commitear `api-vemper.md`.
- Secretos, `.env*`, credenciales.
- Refactors UI, Clean Architecture de features, o “arreglar todos los warnings”.
- Mutar comportamiento de checkout/pagos más allá del mínimo para silenciar `set-state-in-effect`.
- Exigir PG apply real (DB `playnex_test` up) como condición del recibo.

---

## Disposición de flujos conectados (desde explore)

| Flujo | Disposición | Evidencia / criterio |
|---|---|---|
| `verify-receipt` → `.sdd/receipt.json` | **EN SCOPE** | Cablear script + gates verdes; suite `receipt.test.mjs` / `sdd-self-test` se mantiene |
| `check-receipt` + `githooks/pre-commit` | **EN SCOPE** | Activar/documentar `hooksPath`; tests kit gate/receipt sin romper |
| `sdd-gate` (señales paths) | **EN SCOPE** | Fixes lint bajo `features/checkout/**` cubiertos por **esta** spec (`Paths en scope`); no ampliar señales |
| Gate `lint` | **EN SCOPE** | 9 errores → 0; `npm run lint` exit 0 |
| Gate `arch` | **EN SCOPE** | depcruise real + >0 módulos + 0 error |
| Gate `unit` | **EN SCOPE** | Remap a agregador smokes/`node --test` (lista Must); sin Vitest |
| Gate `test:pg` vs Base harness | **EN SCOPE** | Remap/alias; skip gated OK |
| `sdd-self-test` | **FUERA DE SCOPE / no afectado** | No se cambia el comando `node --test .cursor/scripts/sdd/*.test.mjs`; solo debe seguir pass |
| `typecheck` / `tsc` | **FUERA DE SCOPE / no afectado** | No se cambia el gate; fixes lint no deben introducir errores TS |
| Apply units (features futuras) | **EN SCOPE** (proceso) | Tras feature: `npm run sdd:verify` usable (emite bloque recibo) |
| Base OPS verify (desbloqueo) | **EN SCOPE** (doc/proceso) | Sin tocar schema/Dokploy; harness gated OK |
| Dokploy / schema.sql / Fase 3 | **FUERA DE SCOPE / no afectado** | Won't explícito; no aparecen en Paths |

---

## Criterios de aceptación (verificables por `sdd-verify`)

### A — Script y recibo

1. `package.json` declara `"sdd:verify": "node .cursor/scripts/sdd/verify-receipt.mjs"`.
2. Con worktree limpio respecto al index (requisito del runner) y gates verdes, `npm run sdd:verify` imprime el bloque `=== RECIBO SDD ===` y escribe `.sdd/receipt.json` (archivo local; **no** versionado).
3. `.gitignore` contiene entrada que ignora `.sdd/` (o `.sdd/receipt.json` + equivalentes); `git check-ignore -v .sdd/receipt.json` (o path equivalente) confirma ignore.

### B — Remaps de gates

4. En `.cursor/sdd.receipt.json`, el comando del gate `unit` **no** contiene `vitest`; ejecuta el agregador Must (lista de smokes + `test:keyring`) y termina exit 0.
5. El gate `test:pg` del recibo invoca `test:pg-harness` o cadena Base documentada; `npm run` del comando configurado **no** falla con `Missing script`; skip gated PG = exit 0 permitido.
6. `dependency-cruiser` figura en `devDependencies` del `package.json` del repo (no solo `npx` remoto).
7. `node .cursor/scripts/sdd/arch-guard.mjs src` exit 0 **y** el JSON/reporte implica módulos cruzados **> 0** (arch-guard no acepta 0 módulos).

### C — Lint + regresión UI mínima

8. `npm run lint` exit 0 (0 errors). Los 9 archivos de la lista Must ya no reportan `react-hooks/set-state-in-effect`.
9. Fixes limitados a silenciar el efecto incorrecto **sin** cambiar contratos públicos de componentes ni lógica de precios/descuentos de checkout.
10. Regresión smokes de áreas tocadas: al menos `npm run test:checkout-discount`, `npm run test:account-progress`, `npm run test:admin`, `npm run test:catalog` exit 0 tras los fixes.

### D — Hooks / setup

11. Documentación o `setup.sh` deja explícito que el clon debe tener `core.hooksPath=.cursor/githooks` (comando `git config core.hooksPath .cursor/githooks` o `sh .cursor/setup.sh`). Criterio verify: el archivo de setup/doc en scope menciona `hooksPath` / `.cursor/githooks`; y tras ejecutar el setup (o el comando documentado), `git config --get core.hooksPath` = `.cursor/githooks`.

### E — Anti-scope (Won't)

12. Diff de la feature **no** incluye: `schema.sql`, Dockerfile/nixpacks de deploy Dokploy como cambio de producto, `api-vemper.md`, Vitest en deps, ni secretos.
13. No se agrega dependencia `vitest`.

### F — Gates que deben permanecer verdes

14. `npx tsc --noEmit` exit 0.
15. `node --test .cursor/scripts/sdd/*.test.mjs` exit 0 (suite kit, hoy ~35 pass).

---

## Testing — clasificación

| Flujo | Nivel | Exigencia en esta feature |
|---|---|---|
| Emisión de recibo / runners kit | 2 (herramienta de proceso; ya testeada) | Mantener `sdd-self-test`; no relajar asserts del kit |
| Agregador `unit` (smokes) | 1–2 existente (happy / keyring con errores) | Correr el agregador completo; **no** fingir nivel 3 de pagos |
| Harness `test:pg*` | 2 + skip gated | Remap; no exigir apply PG real |
| Fixes lint UI (account/admin/listing/checkout) | sin lógica de negocio nueva | Criterio lint + smokes de regresión (AC C); sin suite nueva de componentes |
| Camino crítico dinero/auth | **N/A** | Won't Fase 3; segundo eje no aplica al tooling |

### Segundo eje (camino crítico) — declaración

- **Concurrencia:** ausente (tooling/gates, no saldo/stock/webhook).
- **Cruza contrato front↔back:** ausente para el recibo (consumidor interno); smokes no son contract tests de API.
- **Depende del tiempo:** ausente en gates; countdowns UI solo se tocan para lint mínimo sin cambiar semántica de negocio.
- **Invariante de dinero/estado:** ausente — **deuda explícita:** el gate `unit` del recibo **no** certifica invariantes de checkout/pagos.

---

## Propiedades del cambio → criterios derivados

| Propiedad (explore) | Derivado |
|---|---|
| Recurrente | **No** — sin criterios N/T/V de cron |
| Consumidor externo | **No** del recibo — `api-vemper.md` Won't |
| Volumen que crece | **No** filas BD — lint sobre ~9 archivos; sin fixture de volumen |

---

## 🛑 Pedido incompleto / deudas explícitas (no silenciosas)

Dirección Parte A es correcta y **no saltea** el piso de recibo. Deudas que **sí** se dejan explícitas (no bloquean aprobar esta spec si el DEV las acepta):

1. **Warnings ESLint** (tanstack / unused en sync-kit) — fuera del Must de 9 errors → pueden quedar.
2. **Gate `unit` ≠ cobertura dinero** — smokes happy path; concurrencia/invariantes de pago siguen fuera (Fase 3 / features de checkout).
3. **PG apply real** — gated skip OK; no hay AC que exija Docker `playnex_test` up.
4. **mcp.json / Engram WC vs HEAD / api-vemper.md** — versionado aparte; Won't de esta feature.

¿Cerrar warnings o PG apply en esta misma feature? **No**, salvo que el DEV lo pida al aprobar. Por defecto: deuda explícita arriba.

---

## Riesgo y rollback

- **Riesgo:** MEDIO (infra de gates + pre-commit + paths checkout).
- **Rollback:** revert de scripts/deps/lockfile/fixes lint; quitar `hooksPath` si hace falta (`git config --unset core.hooksPath`). Sin datos ni schema.

---

## Checkpoint

- **Dirección (propose):** ya aprobada por el DEV («Parte A» Must/Won't) — no se reabre propose.
- **Spec (este archivo):** el DEV debe sellar con  
  `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/tooling-verify`  
  antes de design/apply.  
  Hasta entonces: **no código de app** más allá de lo que el orquestador autorice post-approve.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/constitution-fases.mdc e3160314  


---

📚 Referencias cargadas: [constitution-codigo.mdc 2c261a0a, constitution-fases.mdc e3160314, explore.md tooling-verify, .cursor/sdd.receipt.json, .cursor/sdd.paths.json, .cursor/setup.sh, package.json scripts]

Aprobado por dev: 2026-12-02 sha256:31bf8301e5e0
