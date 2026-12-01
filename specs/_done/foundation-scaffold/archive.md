# Archive — foundation-scaffold

> Fecha de cierre: 2026-12-01  
> Verify: `verify.md` → **PASS** (LISTO PARA ARCHIVAR)  
> Spec aprobada: sha256:4e55c944194a  
> Destino: `specs/_done/foundation-scaffold/`

## Qué cambió

Andamiaje día 0 de PlayNexStore (Next.js App Router), sin lógica de negocio:

1. **Schema canónico** — DDL PlayNex Store PostgreSQL v1.1 en `.cursor/skills/database/schema/schema.sql`; `notes.md` alineado al producto; eliminado stub Virtumall y `schema.sql` de la raíz.
2. **Brand assets** — `logo.jpeg` → `public/brand/logo.jpeg`; limpios SVGs boilerplate de create-next-app.
3. **Identidad UI** — Tokens de marca en `globals.css` (`:root` + `@theme`); tipografía Sora (sin Geist); metadata PlayNexStore; `lang="es"`.
4. **Estructura LIVIANA** — Route groups `(shop)` → `/` y `(admin)/admin` → `/admin`; carpetas `src/{components,features,lib,config}` listas; shells placeholder dual surface (mismos tokens).

Unidades 1–5 de `tasks.md` **hechas**. `npm run build` exit 0.

## Por qué

El greenfield create-next-app no tenía identidad de producto ni estructura shop/admin. El ciclo dejó la cáscara lista para features reales **sin** cablear auth, BD, CRUD ni ops.

## Cómo probar

```bash
npm run build          # debe exit 0
npm run dev            # http://localhost:3000 → /  y  /admin
```

- **`/`** — shell tienda: logo `/brand/logo.jpeg` + “PlayNexStore”, superficie marca (`bg-bg`).
- **`/admin`** — landing placeholder: H1 “Admin” + línea muted, superficie producto (`bg-surface`), sin auth.

Smoke visual: tokens navy/brand/action; Sora; sin glow/neón/violeta; sin cards/stats en hero.

## Deuda anotada (explícita, aceptada)

| Ítem | Estado | Cierre esperado |
|---|---|---|
| Suite unit/e2e | **Aceptada día 0** (opt-out scaffold sin camino crítico) | Primera feature con lógica o área sensible |
| `design-lint` / arch rules Next | Fuera de scope | Próximo ciclo de tooling |
| Sin `.git` / sin commits por unidad | Hallazgo de cierre | Inicializar git y commitear por unidad (ver abajo) |
| Auth en `/admin` | Fuera de scope | Feature auth |
| Migraciones/ORM/seed desde DDL | Fuera de scope | Feature BD; **no ejecutar DDL** hasta ese ciclo |
| `npm run sdd:verify` ausente | Tooling incompleto | Cuando exista el harness SDD en `package.json` |

Auth / BD / checkout / pagos / pedidos / deploy / env: **fuera de scope** y sin tocar en runtime.

## Commits / unidades

**Repo sin `.git`** → no hay historial ni commits por unidad.

| Unidad | Contenido | Commit | Hallazgo |
|---|---|---|---|
| 1 — Schema skill | DDL + notes | — | Sin commit (sin git) |
| 2 — Logo public | move brand | — | Sin commit |
| 3 — Tokens + Sora | globals + RootLayout | — | Sin commit |
| 4 — Shells + cleanup | shop/admin + SVGs | — | Sin commit |
| 5 — Verify | asserts + build | N/A (0 diffs) | OK |

Presupuesto: Unidad 1 supera ~400 líneas (move DDL); al inicializar git, PR/commit con `SDD_SIZE_EXCEPTION=1` o PR solo-schema + PRs encadenados 2–5.

## Commits sugeridos (cuando exista git)

No incluir secretos, `.env*`, ni archivos de debug.

```
docs(database): posicionar schema PlayNex v1.1 en skill canónico
chore(public): mover logo a public/brand
feat(ui): fijar tokens PlayNex y tipografía Sora en root
feat(app): shells shop/admin y estructura liviana día 0
docs(sdd): archivar foundation-scaffold en specs/_done
```

Cierre de esta carpeta: mover `specs/foundation-scaffold` → `specs/_done/foundation-scaffold` (hecho en archive; sin commit porque no hay `.git`).

## Paths tocados (referencia)

- `.cursor/skills/database/schema/{schema.sql,notes.md}`
- `public/brand/logo.jpeg`
- `src/app/{layout.tsx,globals.css}`
- `src/app/(shop)/{layout.tsx,page.tsx}`
- `src/app/(admin)/admin/{layout.tsx,page.tsx}`
- `src/{components,features,lib,config}/` (placeholders)

📚 Referencias: verify.md PASS, spec.md, design.md, tasks.md, explore.md, constitution (fases/código).
