# Tasks — foundation-scaffold

> Spec: `specs/foundation-scaffold/spec.md` (aprobada sha256:4e55c944194a).  
> Design: `specs/foundation-scaffold/design.md` (aprobado por contenido).  
> Explore: `specs/foundation-scaffold/explore.md`.  
> Opt-out harness unit/e2e: aceptado (día 0). Caracterización = asserts estructurales + `npm run build` (nivel 1 scaffold).
>
> **Estado apply:** Unidades 1–5 **hechas** (2026-12-01). `npm run build` exit 0. Repo sin `.git` — sin commits. `npm run sdd:verify` no existe aún en package.json.

🔔 **Checkpoint presupuesto — Unidad 1:** mover `schema.sql` (~769 líneas) a `.cursor/skills/database/schema/schema.sql` implica ~770 add + ~770 del en el recibo (`check-receipt.mjs`). No se puede partir sin dejar stub Virtumall o duplicado en raíz a medias respecto de los Must. **Requiere excepción explícita del DEV** (`SDD_SIZE_EXCEPTION=1`) en el commit de esa unidad, o aceptar PR encadenado solo-schema con la excepción. El resto de unidades queda bajo 400.

---

## Unidad 1 — Schema canónico PlayNex en el skill database

**Flujos:** Skill schema (`EN SCOPE`, sin suite) — explore.  
**Criterios:** 1, 2, 3.  
**Pronóstico líneas:** ~1550–1650 (move DDL + notes) → **supera 400** (ver 🔔).

1. **Caracterización pre-move (skill schema)** — Verificar estado actual: stub Virtumall en `.cursor/skills/database/schema/schema.sql` (`SELECT 1;` o equivalente) y `schema.sql` raíz con encabezado PlayNex Store PostgreSQL v1.1. Anotar paths; no ejecutar DDL.
2. **Reemplazar schema canónico** — Copiar el contenido íntegro de `schema.sql` (raíz) sobre `.cursor/skills/database/schema/schema.sql` (reemplaza stub). Assert: destino identifica PlayNex Store PostgreSQL v1.1; ya no es stub Virtumall.
3. **Actualizar notes del skill** — Reescribir `.cursor/skills/database/schema/notes.md`: producto PlayNex Store, PG v1.1, `uuidv7()`/PG 18 según DDL; indicar que aún no hay migraciones/ORM cableados; no presentar Virtumall/Prisma como fuente de verdad.
4. **Borrar schema de la raíz** — Eliminar `schema.sql` de la raíz del repo. Assert: no existe `./schema.sql`.

**Verificación unidad:** asserts criterios 1–3 (existencia canónica + notes PlayNex + ausencia raíz). Sin `npm run build` obligatorio aquí (artefacto no-runtime).  
**Commit sugerido:** `docs(database): posicionar schema PlayNex v1.1 en skill canónico`

---

## Unidad 2 — Logo en public/brand y limpieza de SVGs boilerplate

**Flujos:** Assets `public/*` (`EN SCOPE`) — explore.  
**Criterios:** 4, 5.  
**Pronóstico líneas:** ~15–40 (move binario + deletes SVG; sin contar peso binario del jpeg como texto).

5. **Caracterización pre-assets** — Confirmar: existe `logo.jpeg` en raíz; existen `public/{next,vercel,file,globe,window}.svg` si aplican; `src/app/page.tsx` aún referencia `/next.svg` y/o `/vercel.svg` (no borrar SVGs todavía si el Home viejo sigue vivo — esta unidad solo mueve logo; la limpieza de SVGs queda para la Unidad 4 junto al reemplazo de `/`, para no romper build intermedio).
6. **Mover logo a public** — Crear `public/brand/` y mover `logo.jpeg` → `public/brand/logo.jpeg`. Borrar `logo.jpeg` de la raíz. Assert: existe `public/brand/logo.jpeg`; no existe `./logo.jpeg`.

**Verificación unidad:** criterio 4. (Criterio 5 se cierra en Unidad 4.)  
**Commit sugerido:** `chore(public): mover logo a public/brand`

---

## Unidad 3 — Tokens de marca, Sora y RootLayout

**Flujos:** `RootLayout` + tokens/fuentes (`EN SCOPE`, sin suite) — explore.  
**Criterios:** 6, 7, 12 (parcial CSS), Should lang/theme.  
**Pronóstico líneas:** ~120–200.

7. **Caracterización pre-RootLayout** — Correr `npm run build` en verde sobre el boilerplate actual (baseline). Assert documental: `layout.tsx` usa Geist/Geist_Mono; `globals.css` tiene paleta blanco/`#171717` + dark media-query.
8. **Tokens en globals.css** — Editar `src/app/globals.css`: fuente única `:root` + espejo `@theme` con hex exactos (brand `#000295`, bg `#0B0F19`, surface `#151c2b`, text `#FFFFFF`, muted `#94aeb8`, action `#2563EB`); body con bg/text/font-weight 400; quitar paleta boilerplate activa y media-query dark que revierta a zinc/blanco; `::selection` / focus ring derivados de tokens (Should). Sin glow/neón/violeta extra.
9. **RootLayout Sora + metadata** — Editar `src/app/layout.tsx`: `Sora` via `next/font/google` (pesos 400/600/700, variable `--font-sora`); quitar Geist y Geist_Mono por completo; `lang="es"`; metadata PlayNexStore (no "Create Next App"); cablear variable al `<html>`; themeColor básico alineado a tokens si el shape de Next del proyecto lo acepta (verificar tipos; no inventar API).

**Verificación unidad:** asserts criterios 6–7; `npm run build` exit 0 (Home boilerplate aún puede referenciar SVGs — no borrarlos en esta unidad).  
**Commit sugerido:** `feat(ui): fijar tokens PlayNex y tipografía Sora en root`

---

## Unidad 4 — Route groups shop/admin, placeholders, carpetas y cleanup

**Flujos:** Ruta `/` Home (`EN SCOPE`); Assets SVG residuales; dual surface.  
**Criterios:** 5, 8, 9, 10, 12, 13.  
**Pronóstico líneas:** ~180–280.

10. **Caracterización pre-rutas** — Assert: existe `src/app/page.tsx` (Home boilerplate); no existen aún `(shop)` / `(admin)`. Baseline: build verde post-Unidad 3.
11. **Carpetas LIVIANAS** — Crear `src/components/.gitkeep`, `src/features/.gitkeep`, `src/lib/.gitkeep`, `src/config/.gitkeep`.
12. **Shell tienda `(shop)`** — Crear `src/app/(shop)/layout.tsx` (superficie marca, mismos tokens, sin nav compleja) y `src/app/(shop)/page.tsx` (home `/`: logo `/brand/logo.jpeg` + “PlayNexStore”; acento brand sólido opcional; sin cards/stats/badge; títulos 600/700). Cero literales de color: solo tokens/clases.
13. **Shell admin `(admin)`** — Crear `src/app/(admin)/admin/layout.tsx` (superficie producto, mismos tokens) y `src/app/(admin)/admin/page.tsx` (landing densa simple: H1 + línea muted; sin auth/CRUD/tablas). Enlaces CTA mínimos opcionales con estados hover/focus de design; sin iconos/emoji.
14. **Borrar Home raíz** — Eliminar `src/app/page.tsx` para que `/` quede servido solo por `(shop)/page.tsx`.
15. **Limpiar SVGs boilerplate** — Borrar `public/next.svg`, `public/vercel.svg`, `public/file.svg`, `public/globe.svg`, `public/window.svg` (los que existan y ya no referencie el código). Assert criterio 5.
16. **Assert anti-negocio** — Confirmar que no se agregaron route handlers/API de auth/checkout/wallet/CRUD ni cliente ORM/DB en `src/` (criterio 10).

**Verificación unidad:** criterios 5, 8, 9, 10, 12, 13; `npm run build` exit 0.  
**Commit sugerido:** `feat(app): shells shop/admin y estructura liviana día 0`

---

## Unidad 5 — Verificación scaffold de cierre

**Flujos:** todos los EN SCOPE (smoke final).  
**Criterios:** 11 (+ re-chequeo 1–13).  
**Pronóstico líneas:** 0 (solo comandos/asserts).

17. **Build de cierre** — Ejecutar `npm run build`; exit code 0 (criterio 11).
18. **Checklist estructural verify** — Recorrer asserts de criterios 1–13: schema canónico + notes; logo path; SVGs ausentes; tokens hex; Sora sin Geist; paths shop/admin + carpetas; markup home con logo+marca; admin placeholder; sin features de negocio; signature sin glow/violeta; dual surface con mismos tokens.

**Verificación unidad:** `npm run sdd:verify` / build verde según gate del proyecto.  
**Commit sugerido:** no requiere commit de código (o `chore(scaffold): confirmar build foundation` solo si quedara un ajuste mínimo documentado — preferir 0 diffs).

---

## Mapa tarea → criterio / flujo

| Tarea | Criterio(s) | Flujo (explore) |
|---|---|---|
| 1–4 | 1–3 | Skill schema |
| 5–6 | 4 | Assets `public/*` |
| 7–9 | 6, 7, 12 (CSS) | RootLayout + tokens/fuentes |
| 10–16 | 5, 8–10, 12–13 | `/` Home + Assets SVG + dual surface |
| 17–18 | 11 (+ todos) | Smoke scaffold |

## Fuera de scope (no crear tareas)

Auth, BD/ORM/migraciones/seed, CRUD/negocio, Vitest/Playwright, design-lint, Dockerfile/nixpacks/CI/env, favicon (Could), ejecutar DDL.

---

## Pronóstico de presupuesto de revisión (400 líneas)

| Unidad | Pronóstico (add+del, excl. lock/specs/snapshots) | ¿>400? |
|---|---|---|
| 1 — Schema skill | ~1550–1650 | **Sí** |
| 2 — Logo public | ~15–40 | No |
| 3 — Tokens + Sora | ~120–200 | No |
| 4 — Routes + cleanup | ~180–280 | No |
| 5 — Verify | 0 | No |

```
Riesgo de presupuesto 400 líneas: Alto
Unidades que lo superan: [Unidad 1 — Schema canónico PlayNex]
¿Partir en PRs encadenados?: Sí
```

**PRs sugeridos:** (A) Unidad 1 sola con `SDD_SIZE_EXCEPTION=1`; (B) Unidades 2–5 encadenadas sobre A.

📚 Referencias cargadas: [constitution-codigo 2c261a0a, explore.md foundation-scaffold, spec.md foundation-scaffold, design.md foundation-scaffold]
