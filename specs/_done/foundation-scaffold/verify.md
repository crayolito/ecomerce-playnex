# Verify — foundation-scaffold

> Fecha: 2026-12-01  
> Spec: `specs/foundation-scaffold/spec.md` (aprobada sha256:4e55c944194a)  
> Design / tasks / explore: presentes.  
> Nota de entorno: **sin `.git`** y **sin `npm run sdd:verify`** en `package.json` → gates por **build + asserts estructurales** (opt-out de harness unit/e2e declarado en spec).

## Prueba de lectura (constitución)

- `.cursor/rules/constitution-fases.mdc` — código **e3160314**
- `.cursor/rules/constitution-codigo.mdc` — código **2c261a0a**
- `frontend-reference/references/design-language.md` (modo CREACIÓN + checklist)
- `frontend-reference/references/design-lint.md` (recomendación token-lint)

---

## Recibo / gates deterministas

| Gate | Resultado | Evidencia |
|---|---|---|
| `npm run sdd:verify` | ⚠️ **NO EJECUTADO** | No existe script `sdd:verify` en `package.json` (confirmado: solo `"build": "next build"`). Motivo declarado por el pedido + deuda de spec. |
| `npm run build` | ✅ **PASS** | Comando: `npm run build` → **exit 0**. Salida relevante: `Compiled successfully`; `Finished TypeScript`; rutas `○ /` y `○ /admin`; `EXIT_CODE=0`. |
| typecheck (vía build) | ✅ **PASS** | Incluido en `next build`: `Running TypeScript ... Finished TypeScript in 3.3s` (exit 0 del build). |
| lint / token-lint / dependency-cruiser | ⚠️ **NO EJECUTADO** | No configurados en este ciclo (Won't / deuda aceptada en spec). **Recomendación única:** agregar token-lint (`design-lint.md`) en el próximo ciclo de tooling — mientras no esté, el piso “cero literales” es inspección manual. |
| Suite unit/e2e | ⚠️ **OPT-OUT** | Spec: prototipo/scaffold día 0 sin camino crítico; happy path = build + asserts. |

---

## Criterios de aceptación (spec 1–13)

### 1. Schema canónico PlayNex — ✅ PASS

**Assert:** `head -n 20 .cursor/skills/database/schema/schema.sql`  
**Evidencia:** encabezado `PLAYNEX STORE - esquema PostgreSQL v1.1`; no es stub Virtumall.  
Nota: aparece `SELECT 1` solo dentro de subconsulta SQL legítima (línea ~731), no como stub.

### 2. Schema raíz ausente — ✅ PASS

**Assert:** `test ! -f schema.sql` → `PASS: no schema.sql in root`

### 3. Notes skill PlayNex — ✅ PASS

**Assert:** `head` de `.cursor/skills/database/schema/notes.md`  
**Evidencia:** título/producto PlayNex Store, PG v1.1, sin ORM cableado; mención a Virtumall/Prisma solo como **negación** (“No usar … como fuente de verdad”), no como fuente.

### 4. Logo en `public/brand/` — ✅ PASS

**Assert:** existe `public/brand/logo.jpeg`; `test ! -f logo.jpeg` → PASS.

### 5. Sin SVGs boilerplate — ✅ PASS

**Assert:** `public/{next,vercel,file,globe,window}.svg` ausentes; `ls public/` solo `brand/`.  
**Assert refs:** `rg` de esos nombres en `src`/`public` → sin matches.

### 6. Tokens exactos en `globals.css` — ✅ PASS

**Assert:** hex presentes en `:root` + espejo `@theme`:

| Token | Hex | Evidencia |
|---|---|---|
| brand | `#000295` | `globals.css` L4 |
| bg | `#0B0F19` | L5 |
| surface | `#151c2b` | L6 |
| text | `#FFFFFF` | L7 |
| muted | `#94aeb8` | L8 |
| action | `#2563EB` | L9 |

Sin paleta boilerplate `#171717` / `prefers-color-scheme` dark.

### 7. Tipografía Sora, sin Geist — ✅ PASS

**Evidencia:** `layout.tsx` importa `Sora` con pesos `400/600/700`, variable `--font-sora`; `rg Geist|geist` en `src/app` → sin matches. Títulos `font-bold`/`font-semibold`; cuerpo `font-normal` / `font-weight: 400` en body.

### 8. Estructura LIVIANA — ✅ PASS

**Assert paths:** existen `layout`/`page` shop y admin; carpetas `src/{components,features,lib,config}`; `src/app/page.tsx` ausente.

### 9. Rutas `/` y `/admin` — ✅ PASS

**Evidencia build:** Route table muestra `○ /` y `○ /admin`.  
**Markup:** shop — logo `/brand/logo.jpeg` + “PlayNexStore”; admin — H1 “Admin” + línea muted placeholder, sin auth.

### 10. Sin features de negocio / sin auth-BD cableada — ✅ PASS

**Assert:** sin `src/app/api`; sin `route.ts`; `rg` prisma/drizzle/next-auth/etc. en `src` → sin matches. Placeholders estáticos únicamente.

### 11. `npm run build` — ✅ PASS

Ver tabla de recibo arriba — **exit 0**.

### 12. Signature visual (smoke estático) — ✅ PASS

**Assert:** `rg` glow/neon/purple/violet/hex violeta → sin matches. Home: franja `bg-brand` + logo como ancla. Sin cards/stats/badge.

### 13. Dual surface — ✅ PASS

Layouts distintos: `(shop)/layout.tsx` (marca: `bg-bg`) vs `(admin)/admin/layout.tsx` (producto: `bg-surface` sobre mismos tokens). Sin segunda paleta.

---

## Gate Frontend / design-language (CREACIÓN)

| Chequeo | Resultado | Evidencia |
|---|---|---|
| Modo declarado = CREACIÓN | ✅ | design.md + explore; tokens/Sora/dual surface aplicados |
| Cero literales de color en componentes | ✅ | Clases token (`bg-bg`, `text-text`, `bg-brand`, `text-action`…). Único hex fuera de `globals.css`: `themeColor: "#0B0F19"` en `viewport` — permitido por design (Should / API Next Viewport; no se puede pasar `var(--color-bg)` ahí). |
| Sin arbitrary Tailwind de color | ✅ | Sin `bg-[#…]` / `text-[#…]` |
| Dual surface mismos tokens | ✅ | Criterio 13 |
| Defaults prohibidos (Geist, glow, cards×3, badge hero) | ✅ | Ausentes |
| Estados interacción CTA | ✅ | Links: default/hover/focus/active; disabled/loading N/A (design) |
| Superficies navegador | ✅ parcial (Should) | `::selection` + `:focus-visible` desde tokens. Scrollbar/caret/`tabular-nums` no tocados — aceptable en scaffold sin datos densos; no bloquea Must. |
| Token-lint tool | ⚠️ Deuda | No instalado (spec Won't). Recomendado una vez para el próximo ciclo de tooling. |
| Seguridad FE / a11y baseline | ✅ scaffold | Sin `dangerouslySetInnerHTML`; semántica `main`/`h1`/`img` con alt; foco visible en CTA. Sin forms/inputs. |

---

## Flujos conectados (explore → disposición)

| Flujo | Disposición | Verificación |
|---|---|---|
| RootLayout + tokens/fuentes | EN SCOPE | ✅ Criterios 6–7 + build |
| Ruta `/` Home | EN SCOPE | ✅ Criterio 9 + build route `/` |
| Assets `public/*` | EN SCOPE | ✅ Criterios 4–5 |
| Skill schema | EN SCOPE | ✅ Criterios 1–3 |
| Auth / checkout / wallet / pedidos / admin mutaciones / deploy / env | FUERA DE SCOPE | ✅ Sin símbolos runtime tocados (codegraph + rg); solo shells/DDL posicionado |

---

## Testing (escala constitución)

| Punto | Resultado |
|---|---|
| Nivel flujos nuevos | Scaffold nivel 1 — ✅ vía build + asserts |
| Camino crítico / 2º eje | N/A — ninguno en scope; señales ausentes declaradas en spec |
| Opt-out harness | ✅ Declarado y válido (no camino crítico) |
| Asserts no debilitados | N/A — no hay archivos de test del proyecto |
| Mutation / test:pg | N/A — sin camino crítico / sin BD cableada |

---

## Seguridad (base + situacional)

- Sin endpoints, sin auth, sin uploads, sin JWT, sin dinero en runtime → controles situacionales **no disparan**.
- IDOR/injection/misconfig de API: N/A (no hay API).
- Schema DDL menciona password_hash/wallet: solo artefacto; **no ejecutado** (Won't).

---

## Checklist orquestador (pedido 1–12)

| # | Pedido | Veredicto |
|---|---|---|
| 1 | Schema canónico PlayNex (no stub) | ✅ PASS |
| 2 | notes.md PlayNex | ✅ PASS |
| 3 | Sin schema.sql/logo.jpeg en raíz | ✅ PASS |
| 4 | public/brand/logo.jpeg | ✅ PASS |
| 5 | Sin SVGs boilerplate | ✅ PASS |
| 6 | Tokens exactos globals.css | ✅ PASS |
| 7 | Sora, sin Geist | ✅ PASS |
| 8 | Rutas `/` y `/admin` | ✅ PASS |
| 9 | Carpetas livianas | ✅ PASS |
| 10 | npm run build | ✅ PASS (exit 0) |
| 11 | Gate visual / design-language | ✅ PASS (token-lint ausente = deuda, no bloqueo) |
| 12 | Sin auth/BD cableada | ✅ PASS |

---

## Veredicto final

# ✅ LISTO PARA ARCHIVAR — PASS

Todos los Must de la spec (criterios 1–13) pasan con evidencia de asserts + `npm run build` exit 0. Opt-outs y ausencias de tooling (`sdd:verify`, suite, design-lint) están declarados en spec y no invalidan el scaffold.

**Próximo paso sugerido:** `sdd-archive`.

### Deuda a arrastrar (ya en spec)

- Suite unit/e2e al primer feature con lógica o área sensible.
- `design-lint` / arch rules Next.
- Migraciones/ORM desde el DDL; auth en `/admin`.

---

📚 Referencias cargadas: [constitution-fases e3160314, constitution-codigo 2c261a0a, design-language.md, design-lint.md, spec.md, design.md, tasks.md, explore.md foundation-scaffold]
