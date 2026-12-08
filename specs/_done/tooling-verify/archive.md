# Archive — tooling-verify

**Proyecto:** PlayNexStore (`ecommerce`)
**Feature:** `tooling-verify` (tamaño **mediana**, riesgo **MEDIO**, complejidad de dominio baja)
**Fecha de cierre:** 2026-12-02
**HEAD al archivar:** `5c2c5ed` — `docs(base): registrar fix de build y commits 5-6 en STATUS`
**Veredicto previo:** ✅ **PASS con deuda** (15/15 AC verdes) — `specs/tooling-verify/verify.md`
**Sello de la spec:** `Aprobado por dev: 2026-12-02 sha256:31bf8301e5e0` (vigente)
**Artefactos de proceso:** existen `explore.md` y `spec.md`. **No existen `design.md` ni `tasks.md`** (el dev aprobó el spec con la lista Must como orden implícito; no se reconstruyen).

---

## 1. Qué se cerró y por qué

Antes de esta feature, el proceso SDD tenía un agujero estructural: `npm run sdd:verify` **no existía** y, aunque se invocara el runner (`.cursor/scripts/sdd/verify-receipt.mjs`), **no podía emitir** `.sdd/receipt.json` porque 4 de los 7 gates del recibo estaban desalineados o rojos respecto al stack real:

| Gate | Antes | Causa raíz |
|---|---|---|
| `sdd:verify` (script npm) | ausente | nunca se cableó; features previas cerraron con deuda documentada |
| `lint` | exit 1 | 9 errores preexistentes `react-hooks/set-state-in-effect` |
| `arch` | exit 1 | `dependency-cruiser` no instalado → `npx` resolvía un paquete placeholder |
| `unit` | `npx vitest run` | el repo no usa Vitest (smokes `node` / `node --test`) |
| `test:pg` | `Missing script` | Base entregó `test:pg-harness` / `test:migrations` / `test:keyring` |

Además `core.hooksPath` estaba unset (el pre-commit del kit no corría) y `.sdd/` no estaba ignorado.

**Resultado:** los 7 gates del recibo corren contra comandos que existen y son deterministas; `npm run sdd:verify` imprime el bloque `=== RECIBO SDD ===` y escribe `.sdd/receipt.json` atado al árbol stageado. El pre-commit dejó de ser ceremonial: `hooksPath` apunta a `.cursor/githooks`, y el parser de `## Paths en scope` del gate se corrigió (antes daba falso "no cubre" y bloqueaba commits legítimos).

**Tamaño real del cambio:** 260 líneas (`f9ab2db` = 227 sin lockfile/specs; `0e3b0f1` = 33). Bajo el umbral de 400 → **no requiere PRs encadenados**.

---

## 2. Entregables → path → commit

> Los commits de esta feature **no viven en una rama dedicada**: se aplicaron sobre la línea principal, intercalados con trabajo de otras features (`516d743` acceso, `9420f35` grants, docs de Base). Un `git log <base>..HEAD` mezcla unidades ajenas; el mapeo real es por commit.

| # | Entregable | Path | Commit |
|---|---|---|---|
| Must 1 | Script `sdd:verify` (+ `sdd:arch` de DX) | `package.json` | `f9ab2db` |
| Must 2 | Agregador `test:unit` (smokes, **sin Vitest**) | `package.json` | `f9ab2db` |
| Must 2 | Gate `unit` remapeado de `npx vitest run` → `npm run test:unit` | `.cursor/sdd.receipt.json` | `f9ab2db` |
| Must 3 | `dependency-cruiser@^18.9.0` como devDependency + lockfile | `package.json`, `package-lock.json` | `f9ab2db` |
| Must 3 | Config depcruise reescrita al layout `src/features/**` | `.cursor/dependency-cruiser.cjs` | `f9ab2db` |
| Must 4 | Alias `test:pg` → `test:pg-harness` | `package.json` | `f9ab2db` |
| Must 5 | 9 fixes `set-state-in-effect` (sin cambio de props ni precios) | `src/features/account/components/create-ticket-modal.tsx`, `.../subscription-renewal-bar.tsx`, `src/features/account/lib/use-count-up.ts`, `src/features/admin/components/admin-drawer.tsx`, `.../admin-import-modal.tsx`, `.../data-table.tsx`, `src/features/category-listing/components/category-listing-client.tsx`, `src/features/checkout/components/qr-code-display.tsx`, `.../qr-payment-view.tsx` | `f9ab2db` |
| Must 6 | Doc de activación de hooks (`core.hooksPath`) | `.cursor/INICIO.md` | `f9ab2db` |
| Must 7 | Ignorar el recibo local | `.gitignore` (`.sdd/`) | `f9ab2db` |
| Extra (M-1) | Fix del parser `parsePaths`: corte en el próximo H2 + fallback EOF + filtro de meta-líneas; valida solo specs aprobadas | `.cursor/scripts/sdd/sdd-gate.mjs` | `f9ab2db` |
| Derivado (M-3) | `/cuenta/ordenes` prerenderizable: `use(io())` de `next/cache` + `Suspense` con skeleton sin layout shift | `src/features/account/components/subscription-renewal-bar.tsx`, `.../order-list-item.tsx` | `0e3b0f1` |
| Proceso | `explore.md` + `spec.md` (sello incluido) | `specs/tooling-verify/` | `f9ab2db` |
| Evidencia | `verify.md` (AC por AC, 15/15) | `specs/tooling-verify/verify.md` | **sin commitear** (untracked al archivar) |

**Contexto que afecta el recibo hoy (no es de esta feature, pero lo consumen sus gates):**

- `516d743` agregó `test:acceso` y lo sumó a la cadena `test:unit` → el gate `unit` hoy corre 7 smokes.
- `9420f35` cambió `test:pg` a `test:pg-harness && test:pg-grants`.
- `0e3b0f1` es el único cambio de esta feature **fuera** de `## Paths en scope` (ver deuda 3).

---

## 3. Cómo probar / verificar

Requisito del runner: **worktree == index** (`git status --short` sin cambios staged ni unstaged de código; un `verify.md` untracked no rompe el chequeo de árbol, pero conviene commitearlo junto al cierre).

```bash
# 1. Recibo completo (corre los 7 gates y escribe .sdd/receipt.json)
npm run sdd:verify

# 2. Gates sueltos, si hay que aislar un rojo
npm run lint                                   # 0 errors · 3 warnings (deuda 4)
node .cursor/scripts/sdd/arch-guard.mjs src    # 243 módulos · 704 deps · 0 errores · 46 warnings
npx tsc --noEmit
node --test .cursor/scripts/sdd/*.test.mjs     # 35/35 (kit SDD)

# 3. Suite agregada del gate unit (7 smokes)
npm run test:unit

# 4. PG: harness + grants (skips gated sin playnex_test — deuda 6)
npm run test:pg

# 5. Smokes puntuales de las áreas tocadas por los fixes lint
npm run test:checkout-discount
npm run test:account-progress
npm run test:admin
npm run test:catalog

# 6. Build (no es gate del recibo, pero es el fix de 0e3b0f1)
npm run build        # /cuenta/ordenes debe seguir listada como ○ (Static)

# 7. Activación de hooks y verificación del ignore
sh .cursor/setup.sh                     # idempotente
git config --get core.hooksPath         # → .cursor/githooks
git check-ignore -v .sdd/receipt.json   # → .gitignore:47:.sdd/
```

**Resultado esperado del recibo:** `index`, `typecheck`, `lint`, `arch`, `unit`, `test:pg`, `sdd-self-test` con `exit 0`, y `.sdd/receipt.json` con el `tree` del índice.

> Ojo con el gate `unit`: exit 0 significa **smokes happy path verdes**, no invariantes de dinero (deuda 5). El gate `test:pg` con skips gated también da exit 0 (deuda 6).

---

## 4. Deudas aceptadas

1. **La rama nueva de `parsePaths` no tiene test que la distinga (M-1, alto valor).**
   `f9ab2db` cambió el corte del bloque de `## Paths en scope` a `(?=\n## )` con fallback a EOF y filtro de meta-líneas. Los 5 fixtures de `.cursor/scripts/sdd/gate.test.mjs` (líneas 39, 76, 150, 162, 174) terminan el bloque en EOF, así que el regex viejo **también** pasaría los 35 tests.
   **Impacto concreto:** el control que decide si el pre-commit acepta un commit sobre path sensible (p. ej. `**/features/checkout/**`) no tiene señal de regresión. Un futuro refactor del regex puede reintroducir el falso "no cubre" y la suite seguirá verde: el síntoma es bloquear commits legítimos (o, en la dirección inversa, dejarlos pasar).
   **Para cerrarla:** test de ~15 líneas con un `## Paths en scope` seguido de otro `## …`.

2. **`features-se-consumen-por-indice` quedó en `warn`, con 46 violaciones cruzadas preexistentes — no declarado en `spec.md`.**
   `.cursor/dependency-cruiser.cjs` mide 243 módulos / 704 dependencias: 0 errores, 46 warnings (`admin↔account`, `account↔order-confirmation`, `shop-home`). La regla anterior (`modulos-no-se-importan-por-dentro`) apuntaba a `src/modules/**`, que no existe: no se perdió un control activo, pero tampoco se ganó el que la spec insinuaba ("0 violaciones").
   **Impacto concreto:** el gate `arch` verde no significa que la frontera entre features se respete; las 46 violaciones pueden crecer sin romper nada, y el `warn` convive con el ruido de las 3 warnings de lint.
   **Para cerrarla:** limpiar los imports cruzados y promover a `error`; mientras tanto, la excepción vive solo en el comentario del `.cjs`.

3. **`0e3b0f1` toca `order-list-item.tsx`, archivo fuera de `## Paths en scope`.**
   El commit resuelve el build roto que dejó el fix lint (`new Date()` en render dentro de un Client Component con `cacheComponents: true`), usando `use(io())` + `Suspense`. Verificado: no cambia props, no toca precios, `npm run build` exit 0, `tsc`/lint/`test:account-progress` verdes.
   **Impacto concreto:** es legítimo por fondo, pero no tenía traza documental. Queda registrado acá; si se reabre la spec, corresponde agregarlo a `Paths en scope`. Sin este registro, una auditoría futura no puede distinguirlo de scope creep.

4. **Quedaron 3 warnings de ESLint (aceptados por el `Should` de la spec).**
   2× `react-hooks/incompatible-library` (TanStack `useReactTable` en `src/features/admin/components/data-table.tsx`) + 1× `@typescript-eslint/no-unused-vars` (`sync-kit`).
   **Impacto concreto:** `npm run lint` sale 0 pero imprime 3 warnings y **no hay ratchet** (no se usa `--max-warnings`): un warning nuevo no se distingue del ruido y el conteo puede crecer en silencio.

5. **El gate `unit` es smokes happy path; NO certifica invariantes de dinero/pagos.**
   `test:unit` corre los smokes de catálogo, progreso de cuenta, admin, confirmación de orden, descuento de checkout, keyring y acceso. Ninguno cubre concurrencia, TOCTOU ni invariantes de saldo/pago.
   **Impacto concreto:** un recibo verde es un gate **de proceso**, no una certificación de correctitud de negocio. No usar el recibo como evidencia de que checkout/pagos están sanos. (Ya estaba declarado en `spec.md`; se reafirma.)

6. **El apply real de PG sigue gated (`playnex_test` sin levantar).**
   Quedan skipped los 5 tests de Acceso, y también los de grants/migrations (`PG_GRANTS_GATED`, `VERIFY_MIGRATIONS_GATED`).
   **Impacto concreto:** las rutas que solo se ejercitan contra Postgres real (grants `CONNECT`, allowlist de `DELETE`, migraciones) tienen cobertura estructural/harness, no apply real. El `exit 0` de `test:pg` incluye skips: no leerlo como "PG verificado".

7. **`api-vemper.md` sigue sin versionar, por decisión del dev.**
   Está excluido vía `.git/info/exclude` (no en `.gitignore`), por lo que no aparece en el repo ni en su historial.
   **Impacto concreto:** el contrato externo de Vemper vive fuera de la fuente de verdad versionada: sin historia, sin review y sin garantía de que otro clon lo tenga. Fue `Won't` explícito de esta feature; no se mezcla con el cierre del recibo.

> `verify.md` registra además observaciones menores (L-1 `Paths en scope` no lista `package.json`/`package-lock.json`/`.gitignore`; L-2 sin token-lint visual; L-4 gates corridos bajo Node `v24.18.0` vs Node 22 declarado). Quedan como **evidencia**, no se convierten en deudas nuevas de este cierre.

---

## 5. Rollback

**Regla de oro:** el pre-commit depende de un recibo local atado al árbol del índice. Cualquier revert invalida ese recibo, así que **primero se desactivan los hooks** y recién después se revierte. Sin ese paso, `check-receipt.mjs` bloquea todos los commits del clon.

**Orden recomendado:**

1. **Desactivar hooks (siempre primero):**
   `git config --unset core.hooksPath` (o `git config core.hooksPath .git/hooks`).
   Si no, cada commit falla por recibo ausente/desfasado — y no se puede regenerar porque los gates vuelven a estar rojos.

2. **`git revert 0e3b0f1` — antes que `f9ab2db`.**
   Restaura el `useMemo` con `new Date()` en render: **`npm run build` vuelve a fallar** (`cacheComponents: true`). Los gates del recibo (typecheck/lint/arch/unit/test:pg/self-test) **no incluyen build**, así que el recibo podría quedar verde con el build roto: no confiar en el recibo para detectar este revert.
   Se revierte primero porque toca el mismo archivo que `f9ab2db` (`subscription-renewal-bar.tsx`): hacerlo al revés produce conflicto.

3. **`git revert f9ab2db` — la pieza grande.**
   Efectos por pieza:
   - `package.json`: desaparecen `sdd:verify`, `sdd:arch`, `test:unit` y `test:pg`; `dependency-cruiser` sale de devDependencies.
   - `.cursor/sdd.receipt.json`: el gate `unit` vuelve a `npx vitest run` → **falla/cuelga sin Vitest local** → no hay recibo.
   - `package-lock.json`: se revierte junto con la dep.
   - `.cursor/dependency-cruiser.cjs`: vuelve a las reglas Nest-ish (`src/modules/**`) → `arch-guard` cruza 0 módulos útiles → **verde falso o rojo** → gate `arch` inservible.
   - `.cursor/scripts/sdd/sdd-gate.mjs`: vuelve el regex con `/m` y `$` → el bloque `## Paths en scope` se corta en la primera línea → **falso "no cubre"** en el pre-commit: commits sobre paths cubiertos quedan bloqueados. (Y como la spec se archiva en `specs/_done/`, esos paths quedan sin spec que los cubra: el bloqueo sería correcto por otra razón.)
   - `.gitignore`: `.sdd/` deja de ignorarse → riesgo de commitear un recibo local; un recibo commiteado y desfasado bloquea commits hasta regenerarlo.
   - `.cursor/INICIO.md`: se pierde la instrucción de `hooksPath` (el clon vuelve a un estado "esperado" sin hooks).
   - 9 componentes: vuelven los `set-state-in-effect` → **`npm run lint` exit 1** → gate `lint` rojo → no hay recibo.
   - `specs/tooling-verify/{explore,spec}.md`: se van del commit; si ya se movieron a `specs/_done/`, hay que moverlos de vuelta para que el árbol coincida.

4. **Dependencias cruzadas a tener en cuenta si se revierte trabajo ajeno:**
   - Revertir `516d743` (acceso) **manteniendo** `f9ab2db` rompe `test:unit` con `Missing script: test:acceso` → gate `unit` rojo, sin recibo.
   - Revertir `9420f35` (grants) **manteniendo** `f9ab2db` rompe `test:pg` por `Missing script: test:pg-grants`.

5. **Limpieza final:** borrar `.sdd/receipt.json` local (ya no está ignorado) y, si se desactivaron, volver a correr `sh .cursor/setup.sh` solo cuando los gates estén verdes otra vez. No hay datos ni schema comprometidos: el rollback es solo código/config.

---

## 6. Sello, evidencia y estado del cierre

- **Sello:** `specs/tooling-verify/spec.md` conserva `Aprobado por dev: 2026-12-02 sha256:31bf8301e5e0`. El digest fue recalculado por `sdd-verify` con el mismo criterio del script (se excluyen las líneas `Aprobado por dev:` / `Lectura:`) → la spec está aprobada, no forjada.
- **Evidencia:** `specs/tooling-verify/verify.md` queda como registro AC por AC con evidencia ejecutada (recibo `exit 0`, gates sueltos, `git show` de ambos commits, build). No se reescribe: es la prueba del veredicto **PASS con deuda**.
- **Pendiente de cierre (no ejecutado en este archive):** mover la carpeta a `specs/_done/tooling-verify` (`git mv`) e incluirla en el commit de cierre. **No se hizo** porque este archive tenía prohibido tocar el índice de git (`git mv` stagea). Esto no es opcional: mientras la spec siga en `specs/`, el gate la sigue leyendo como sello vigente y seguirá aprobando commits futuros que matcheen sus globs — incluido `**/features/checkout/**`. El gate ignora `specs/_*`, así que el move es lo que cierra el agujero.
- **Commit sugerido para el cierre** (incluye `verify.md` untracked + `archive.md` + el move a `_done`):

```
docs(sdd): archivar tooling-verify con deudas y evidencia de verify
```

- **Higiene del commit:** no hay credenciales ni archivos de debug en el diff de la feature (AC12 verificado). El único artefacto no versionado intencional es `api-vemper.md` (deuda 7) y el recibo local `.sdd/` (ignorado por diseño).

---

📚 Referencias cargadas: [`specs/tooling-verify/verify.md` (167 líneas), `specs/tooling-verify/spec.md` (231 líneas), `specs/tooling-verify/explore.md` (244 líneas), `git log --oneline -30`, `git log -1 --format=%H%n%B f9ab2db`, `git show --stat f9ab2db`, `git log -1 --format=%H%n%B 0e3b0f1`, `git show --stat 0e3b0f1`, `git show f9ab2db -- package.json .gitignore .cursor/sdd.receipt.json .cursor/INICIO.md`, `git show f9ab2db -- .cursor/scripts/sdd/sdd-gate.mjs`, `git show f9ab2db -- .cursor/dependency-cruiser.cjs`, `package.json` (scripts actuales), `git log -S'"test:acceso"' -- package.json` (→ `516d743`), `git log -S'test:pg-grants' -- package.json` (→ `9420f35`), `git log --oneline -- .cursor/sdd.receipt.json .cursor/scripts/sdd/sdd-gate.mjs .cursor/dependency-cruiser.cjs .gitignore`, `git show f9ab2db:specs/tooling-verify/spec.md` (sello), `.cursor/scripts/sdd/gate.test.mjs` (fixtures de `## Paths en scope`), `git config --get core.hooksPath`, `git check-ignore -v .sdd/receipt.json`, `git status --short`]
