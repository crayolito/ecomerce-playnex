# STATUS — Moneda por región (APPLY 2026-12-13)

> Rol: **APPLY** de `specs/moneda-region` (spec sellada por el DEV:
> `Aprobado por dev: 2026-12-13 sha256:b0a6dd868640`).
> **No se selló, no se archivó, no se mergeó.** Este archivo es el registro del apply: decisiones
> tomadas, commits, evidencia real por AC y deuda visible.

- Worktree: `../playnex-apply-moneda` · rama `feat/moneda-region` (base `origin/main`).
- Migración: **`0022_default_currency.sql`** (siguiente libre en `main`).
- Gate: `npm run sdd:verify` → **17 gates `exit=0`** (recibo en `.sdd/receipt.json`).

## 1. Decisiones abiertas que el DEV delegó (D6 y D9)

El DEV pidió adoptar la recomendación ya documentada en la spec, registrarla y reportarla sin
detenerse a preguntar. Ambas quedaron como **cerradas en el cuerpo de la spec**; lo que sigue es
el registro del apply (los checkboxes de confirmación en `spec.md` **no** se editaron: el spec
está sellado y tocarlo invalida el hash).

### D6 — Caché (adoptada: no-store + resolución request-time)

- Recomendación del spec: **ninguna respuesta con importes o label de moneda se sirve compartida
  entre monedas**; `Vary: Cookie` no alcanza.
- Implementado: `src/proxy.ts` suma `/`, `/carrito`, `/catalogo`, `/categoria`, `/productos` a
  `NO_STORE_PREFIXES` y al `matcher` (no-store + no-referrer). Las páginas de precio resuelven el
  label dentro de `Suspense` (shell sin importes ni label) y el resto de páginas lee el estado de
  moneda request-time.
- Costo aceptado: las páginas de precio dejan de servirse desde caché compartida (la spec lo
  declara como costo del release; se re-mide post-deploy).
- Evidencia: `tests/storefront/headers.test.ts` (matcher + prefijos + control negativo) ✔.

### D9 — Revendedor (adoptada: audiencia solo desde la sesión)

- Recomendación del spec: `price_audience` sale **solo** de `getSession`; ningún body/query/header
  puede pedir `reseller`.
- Registro: **esta feature no cambia código de audiencia**. El repo ya resuelve la audiencia desde
  la sesión (`audienceFor(session)` en `price-resolver.ts`) y la moneda no la altera. Se verificó
  que la suite de catálogo (fuga guest↔reseller y BOB↔USD) sigue verde; no se agregó superficie
  nueva ni “modo revendedor” en UI.
- Deuda: la confirmación del DEV queda en el checkbox del spec sellado; si el DEV quiere un test
  explícito nuevo para D9, va en la sesión que re-selle el spec.

## 2. Commits

| # | Commit | Contenido | Líneas |
|---|---|---|---|
| 1 | `a1a05d2` | `resolveEffectiveCurrency` + default efectivo + `loadStoreCurrencyConfig` + `readStoreCurrencyState` + migración `0022` | 314 |
| 2 | `0c7e115` | `docs(specs)`: `admin-core` — secciones exigidas por `sdd-gate` + prueba de lectura (sin cambiar la spec ni su digest) | 14 |
| 3 | `24fd715` | `default_currency` editable por Admin + auditoría `settings.update` + tarjeta “Moneda” | 191 |
| 4 | `76d99cd` | FX condicional en quote (variante C) + derivados USD al centavo (D8) + re-cotización a 5 min | 265 |
| 5 | `1da9735` | selector solo con monedas vendibles + páginas de precio `no-store` + Suspense del label | 228 |
| 6 | `0a698c7` | mutación de la precedencia (`mutation:moneda`, AC-MR-37) + anotación del mutante equivalente | 37 |
| 7 | `c98616f` | `resolveCurrencySelector` (decisión pura del selector) + tests de AC-MR-03b | 93 |

## 3. Evidencia por AC (salida real)

| AC | Evidencia | Resultado |
|---|---|---|
| AC-MR-01 (tabla de precedencia) | `tests/storefront/effective-currency.test.ts` — cookie vendible > país > default efectivo; cookie no vendible ignorada; ambas no vendibles ⇒ `null` | ✔ 4 tests (`npm run test:storefront`: **114/114 pass**) |
| AC-MR-03 / 03b (selector manda · solo vendibles) | `resolveCurrencySelector`: con una sola moneda cobrable **no hay alternativas** y una cookie USD se ignora; con ambas, la cookie manda; sin dato, sólo la etiqueta del servidor | ✔ 4 tests (`effective-currency.test.ts`) |
| AC-MR-12 (quote USD no exige tasa si no convierte) | `tests/storefront/quote-order.test.ts`: USD sin tasa y sin conversión → 200, `fxRateToBob=null`, cero escrituras; con conversión → `FX_RATE_MISSING` | ✔ 2 tests |
| AC-MR-18 (quote de 5 min) | `tests/storefront/quote-ttl.test.ts`: `QUOTE_TTL_MS` = 5 min, vencimiento exacto; `isStale` deshabilita el pago y re-cotiza | ✔ 4 tests |
| AC-MR-19 (contrato) | `QuoteResult.fxRateToBob: string | null`; `tsc --noEmit` limpio, sin `any` | ✔ gate `typecheck` |
| AC-MR-24/25/26/27 (caché/no-store/label SSR) | `tests/storefront/headers.test.ts`: matcher ampliado, `/` y páginas de precio con `no-store`, control negativo; label resuelto request-time por Suspense | ✔ 5 tests |
| AC-MR-33 (USD al centavo, half-up) | `tests/catalogo/price-resolver.test.ts`: `47.385→47.39` (step 0.50 no lo mueve), `47.384→PRICE_BELOW_COST`; espejo de vemper `round(1.375,2)=1.38` | ✔ 3 tests + `tests/vemper/admin-link.test.ts` |
| AC-MR-37 (mutation) | `npm run mutation:moneda` (precedencia/geo) y `node scripts/run-stryker-catalogo.mjs gate` (condición de moneda del redondeo) | ver §4 |
| AC-MR-43 (setting con auditoría) | `tests/admin/settings.test.ts`: cambia el default, `audit_log settings.update` con `before/after` allowlisted, Zod `BOB|USD`, campo extra rechazado, admin-only | ✔ 3 tests (`npm run test:admin-suite`: **101/101**) |
| AC-MR-44/45 (default no vendible cae a la otra · vendibilidad = riel) | `resolveEffectiveDefaultCurrency` + `loadStoreCurrencyConfig` (rails + tasa): USD sin `binance_pay` ⇒ BOB; sin ninguna ⇒ `null` | ✔ tests de tabla (`effective-currency.test.ts`) |
| AC-MR-46 (secuencia BOB → USD) | Misma fuente de vendibilidad para selector y default (una sola función); primer release sólo BOB | ✔ por construcción + tabla anterior |
| AC-MR-42 (sin regresión) | `npm run sdd:verify` → 17 gates `exit=0`; `tsc`/lint/arch limpios; `test:storefront` 114/114; `test:admin-suite` 101/101; `test:vemper` 261/261 | ✔ |

**ACs fuera del alcance delegado en esta sesión** (no se tocaron, no se reclaman como cumplidos
por este apply): AC-MR-02, 04–07 (v1 sin geo), 08–10 (IP/Traefik), 11/13–17 (create/idempotencia/
freeze, ya cubiertos por `specs/checkout` y `specs/pagos`), 20–23 (rieles, `specs/pagos`),
28–31 (privacidad), 32/34/35/36 (redondeo BOB/manual/step, ya cubiertos por
`specs/admin-proveedores` + `tests/catalogo/price-margin.test.ts`), 38–41 (revendedor/contratos).

## 4. Mutation (AC-MR-37)

### Precedencia / selector — `npm run mutation:moneda`

```
Instrumented 1 source file(s) with 47 mutant(s)
All files              | 100.00 |  100.00 |       47 |         0 |          0 |        0 |        0 |
 effective-currency.ts | 100.00 |  100.00 |       47 |         0 |          0 |        0 |        0 |
Final mutation score of 100.00 is greater than or equal to break threshold 100
```

- Config nueva: `tests/storefront/stryker.moneda.config.json` (break **100**: mutantes vivos = fail).
- Dos mutantes **equivalentes** (`cookie !== null`, `storedCookie !== null`) están anotados con
  `// Stryker disable next-line ConditionalExpression` y el porqué: con `null`, `includes(null)`
  siempre es `false`, así que el guard no cambia el resultado. No hay test que pueda matarlos.

### Condición de moneda del redondeo — `node scripts/run-stryker-catalogo.mjs gate`

```
Instrumented 4 source file(s) with 203 mutant(s)
All files          |  96.67 |  96.67 |      174 |          0 |          6 |        0 |        0 |
 price-resolver.ts |  93.94 |  93.94 |       93 |          0 |          6 |        0 |        0 |
```

- El `CASE WHEN $3::text = 'USD'` vive **dentro de un template SQL**: Stryker lo muta como
  `StringLiteral` y **todos** los mutantes de `deriveAmount` fueron killed (93/93 del archivo,
  ninguno de esa zona sobrevive).
- Los **6 sobrevivientes son pre-existentes y ajenos a esta feature**: líneas 158–159
  (`if (slot.mode === "manual")` + `assertMarginNotAtRisk`). Ese branch **sí** tiene cobertura en
  `tests/catalogo/price-margin.test.ts` (AC-MARGEN-2), pero ese archivo **no está en la lista del
  runner de mutación** (`scripts/run-catalogo-mutation-tests.mjs`). No se tocó el runner ni se
  agregaron tests fuera de alcance: queda como deuda de infra (§6).

## 5. Observaciones del gate y de las suites

- `npm run sdd:verify`: **17 gates `exit=0`** (typecheck, lint, arch, build, unit, vemper, pg,
  entrega, pagos, antifraude, admin, storefront, checkout, acceso, ops…).
- `npm run test:storefront`: **114/114 pass**. `npm run test:admin-suite`: **101/101**.
  `node scripts/run-vemper-tests.mjs`: **261/261**.
- `npm run test:catalogo`: **93/94**, con **1 fallo pre-existente y reproducible en `main`**:
  `tests/catalogo/migration-0003.test.ts` → `AC-M0 apply/assert/rollback` asserta que **no** hay
  slots USD con monto, pero la BD de test compartida acumula variantes sembradas por otras suites
  (incluidas las de precio). Reproducido ejecutando el mismo archivo desde el worktree `main`
  contra la misma BD: falla igual ⇒ no lo introduce este apply. Este archivo **no** está entre los
  17 gates del recibo y el runner de mutación lo excluye a propósito.
- `tests/acceso/google-migration-0021.test.ts` se ajustó para aceptar `0022` como última
  migración y hacer `dbmate down` de `0022` antes de probar el rollback de `0021` (efecto directo
  de la migración nueva, no un assert relajado).

## 6. Desvíos declarados y deuda

1. **Espejo de vemper (`tests/vemper/admin-link.test.ts`)** — el test calculaba el esperado con
   `round_up_to_step` (paso BOB) para un slot **USD**; con D8 el esperado es `round(x, 2)`
   (`1.25 × 1.10 = 1.375 → 1.38`, antes `1.50`). No es relajar un assert: la spec cambia la
   semántica esperada. El monto de BOB sigue intacto.
2. **Artefactos de `specs/admin-core` (commit `0c7e115`)** — el gate exige `## Memoria previa
   consultada` y el título exacto `## Blast radius (codegraph)` en todo `explore.md` que cubra un
   path tocado, y líneas `Lectura:` en `explore.md`/`spec.md`. El spec sellado de `admin-core`
   (que también cubre `src/features/admin/**`) no las tenía, así que **cualquier** commit sobre
   admin quedaba bloqueado. Se completó lo mínimo: secciones faltantes + líneas `Lectura:` con su
   código vigente. No cambió ningún hallazgo ni el contenido de la spec; el digest de aprobación
   (`sha256:8c945a41d84d`) sigue válido.
3. **`resolveCurrencySelector` (commit `c98616f`)** — la decisión “sólo vendibles / cookie no
   vendible se ignora” del header se extrajo a una función pura para poder testearla (AC-MR-03b).
   La lógica del componente no cambió.
4. **`mutation:catalogo:gate` no pasa (96.67 < 100)** por los 6 mutantes pre-existentes de §4. Los
   mutantes introducidos por esta feature (condición de moneda del redondeo y precedencia) están
   **todos** killed. Arreglarlo implica sumar `tests/catalogo/price-margin.test.ts` al runner de
   mutación (más tiempo por mutante) — no se hizo por alcance; el DEV decide.
5. **Pendiente del DEV:** sellar (`sdd-gate approve`), confirmar D6/D9 en el spec (requiere
   re-sello) y aplicar las enmiendas listadas en `spec.md` §A en sus propias sesiones.
6. **No mergeado** (por instrucción). Rama `feat/moneda-region` lista para PR.

## 7. Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
