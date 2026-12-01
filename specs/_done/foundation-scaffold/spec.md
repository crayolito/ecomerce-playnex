# Spec — foundation-scaffold

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- `RootLayout` + tokens/fuentes: tocado, sin suite unitaria hoy → se cubre con caracterización estructural (`npm run build` + asserts de tokens/tipografía en verify)
- Ruta `/` (Home → shell tienda): tocado, sin suite unitaria hoy → se cubre con caracterización estructural (existencia de `src/app/(shop)/page.tsx` + build verde)
- Assets `public/*`: tocado, n/a unit → se cubre con asserts de path (`public/brand/logo.jpeg` presente; SVGs boilerplate Next/Vercel ausentes si se limpian)
- Skill schema: tocado, n/a unit → se cubre con asserts de archivo (DDL PlayNex en destino canónico + `notes.md` actualizado; raíz sin `schema.sql`)

## Problema

El repo es un greenfield create-next-app sin identidad de producto ni estructura de features:

1. **Schema fuera de lugar:** el DDL real PlayNex Store PostgreSQL v1.1 vive en `schema.sql` (raíz). La fuente canónica del skill (`.cursor/skills/database/schema/schema.sql`) sigue siendo stub Virtumall (`SELECT 1;`) y `notes.md` habla de Prisma/Virtumall.
2. **Logo fuera de `public/`:** `logo.jpeg` está en la raíz; no es servible como estático. `public/` tiene SVGs boilerplate (`next.svg`, `vercel.svg`, etc.).
3. **UI genérica:** `src/app/layout.tsx` usa Geist/Geist Mono; `globals.css` tiene tokens blanco/`#171717` + dark media-query; metadata "Create Next App". No hay tokens de marca ni tipografía Sora.
4. **Sin separación tienda/admin:** solo `src/app/page.tsx` en `/`. Faltan route groups, carpetas livianas (`components/`, `features/`, `lib/`, `config/`) y shells placeholder.

Este ciclo es **solo andamiaje** (dirección propose aprobada por el DEV). No cablea auth, BD, CRUD ni features de negocio.

## Scope (MoSCoW)

### Must

- Mover el contenido de `schema.sql` (raíz) a `.cursor/skills/database/schema/schema.sql` (reemplazar stub Virtumall). Borrar `schema.sql` de la raíz.
- Actualizar `.cursor/skills/database/schema/notes.md` a PlayNex Store PostgreSQL v1.1 (dejar de hablar de Virtumall/Prisma como fuente).
- Mover `logo.jpeg` (raíz) a `public/brand/logo.jpeg`. Borrar `logo.jpeg` de la raíz.
- Limpiar SVGs boilerplate de create-next-app en `public/` que ya no se referencien (`next.svg`, `vercel.svg`, `file.svg`, `globe.svg`, `window.svg` si aplican).
- Fuente única de tokens de marca en CSS (`src/app/globals.css`, `:root` + `@theme`):
  - brand `#000295`
  - bg `#0B0F19`
  - surface `#151c2b`
  - text `#FFFFFF`
  - muted `#94aeb8`
  - action `#2563EB`
- Tipografía Sora vía `next/font/google`: pesos 600–700 títulos, 400 cuerpo. Quitar Geist y Geist Mono por completo.
- Estructura Next feature-based **LIVIANA** día 0 (una app, route groups shop/admin):

```
src/app/layout.tsx
src/app/globals.css
src/app/(shop)/layout.tsx
src/app/(shop)/page.tsx          → cliente /
src/app/(admin)/admin/layout.tsx
src/app/(admin)/admin/page.tsx   → /admin
src/components/                  (carpeta lista; puede quedar vacía con .gitkeep)
src/features/
src/lib/
src/config/
public/brand/logo.jpeg
```

- Design-language **CREACIÓN** (ya aprobado; design lo documenta, apply lo aplica):
  - Color: tokens arriba
  - Tipografía: Sora
  - Layout dual surface: tienda = superficie marca; admin = superficie producto; **mismos tokens**
  - Signature: plano navy + brand `#000295` + logo como ancla (sin glow, neón ni violeta)
- Páginas placeholder mínimas: home tienda con logo + marca; admin landing densa simple. Sin auth, sin BD, sin CRUD.
- Metadata de app alineada a PlayNexStore (no "Create Next App").
- Verificación nivel scaffold: `npm run build` exitoso + asserts estructurales listados en criterios (opt-out de harness unit/e2e declarado abajo).

### Should

- `lang` del documento en español (`es`) coherente con el producto.
- Theme-color / superficies del navegador básicas alineadas a tokens (selección/focus ring sin inventar paleta extra).

### Could

- Favicon propio a partir del logo (no bloquea el andamiaje).

### Won't

- Auth / sesión / roles en código.
- Cablear BD, migraciones versionadas, ORM, seed, queries.
- CRUD o features de negocio (catálogo, carrito, checkout, pagos, pedidos, wallet).
- Clean Architecture / DDD / carpetas `features/*/data` completas.
- Instalar Vitest/Playwright/Jest ni `design-lint` / dependency-cruiser Next en este ciclo.
- Tocar Dockerfile, nixpacks, CI, env Dokploy/VPS (ya decidido).
- Ejecutar DDL contra cualquier base.

## Disposición de flujos conectados

| Flujo (desde explore) | Disposición | Evidencia / plan |
|---|---|---|
| `RootLayout` + tokens/fuentes (`src/app/layout.tsx`, `globals.css`) | **EN SCOPE** | Se reescribe tipografía, tokens, metadata. Criterio + caracterización vía build/asserts. |
| Ruta `/` Home (`src/app/page.tsx` → `(shop)/page.tsx`) | **EN SCOPE** | Se reubica a route group shop. Criterio + caracterización. |
| Assets `public/*` | **EN SCOPE** | Logo a `public/brand/`; limpieza boilerplate. Asserts de path. |
| Skill schema (`.cursor/skills/database/schema/*`) | **EN SCOPE** | Reemplazo stub + notes. Asserts de archivo. No ejecuta DDL. |
| Auth / sesión | **FUERA DE SCOPE / no afectado** | No se crea código de auth; el cambio no toca símbolos de sesión (no existen). Solo el DDL movido los menciona como tablas futuras. |
| Checkout / pagos / wallet (código) | **FUERA DE SCOPE / no afectado** | Cero handlers/services de dinero; no se muta runtime de wallet. |
| Pedidos / fulfillment (código) | **FUERA DE SCOPE / no afectado** | Sin módulos de pedidos en TS; shape de app no los referencia. |
| Admin mutaciones (código) | **FUERA DE SCOPE / no afectado** | Solo shell `/admin` placeholder; sin mutaciones ni DAL. |
| Deploy/arranque (Dockerfile, nixpacks) | **FUERA DE SCOPE / no afectado** | Pedido no los incluye; no se editan. |
| Env / Dokploy MCP | **FUERA DE SCOPE / no afectado** | Decisión previa (#1644); scaffold no toca secretos/ops. |

## Testing — escala y segundo eje

### Clasificación de flujos nuevos

| Flujo | Nivel | Justificación |
|---|---|---|
| Shells UI tienda/admin + tokens/tipografía | **1 (trivial / scaffold)** | Sin lógica de negocio; render estático placeholder. |
| Posicionamiento schema/logo | n/a runtime | Artefactos de repo; no es flujo ejecutable. |

**Camino crítico:** ninguno en este ciclo (no hay dinero/auth cableados).

### Opt-out de harness de tests (declarado)

Andamiaje greenfield / prototipo de cáscara **sin camino crítico**, aprobado por el DEV como solo scaffold. No se exige instalar runner unit/e2e en este ciclo.

Happy path nivel 1 = **`npm run build` verde** + asserts estructurales de los Must (verify los ejecuta/chequea). Eso sustituye la suite ausente **solo** para este scaffold; la primera feature con lógica o área sensible nace con runner según constitución → Testing.

### Segundo eje (camino crítico)

No hay flujo nivel 3 en scope. Señales ausentes (declaradas):

- sin concurrencia
- no cruza contrato HTTP
- no depende del tiempo
- no muta invariante de dinero/estado en runtime

(El DDL documenta invariantes futuras; mover el archivo **no** las implementa ni las testea aquí.)

### Propiedades del cambio (explore)

- Recurrente: no
- Consumidor externo: no
- Volumen que crece: N/A scaffold

## Criterios de aceptación (verificables)

1. **Schema canónico:** existe `.cursor/skills/database/schema/schema.sql` cuyo encabezado/contenido identifica PlayNex Store PostgreSQL v1.1 (no es `SELECT 1;` ni texto Virtumall).
2. **Schema raíz ausente:** no existe `schema.sql` en la raíz del repo.
3. **Notes skill:** `.cursor/skills/database/schema/notes.md` describe PlayNex Store PG v1.1 (sin presentar Virtumall/Prisma como fuente de verdad del schema).
4. **Logo:** existe `public/brand/logo.jpeg`; no existe `logo.jpeg` en la raíz.
5. **Boilerplate public:** no quedan referenciados ni (si se limpiaron) presentes los SVGs default Next/Vercel listados en Must que ya no use el código.
6. **Tokens:** `src/app/globals.css` declara la fuente única de tokens con exactamente estos valores hex: brand `#000295`, bg `#0B0F19`, surface `#151c2b`, text `#FFFFFF`, muted `#94aeb8`, action `#2563EB` (en `:root` y/o `@theme`). No hay dependencia de la paleta boilerplate blanco/`#171717` como tema activo de producto.
7. **Tipografía:** `src/app/layout.tsx` carga Sora con `next/font/google`; no importa ni aplica Geist ni Geist_Mono. Títulos usan peso 600 o 700; cuerpo usa 400 (vía className/CSS variables).
8. **Estructura:** existen los paths Must de la estructura LIVIANA (layouts/pages shop y admin; carpetas `src/components`, `src/features`, `src/lib`, `src/config`).
9. **Rutas:** `/` sirve el shell de tienda (logo + nombre de marca visibles en el markup). `/admin` sirve el landing admin placeholder (superficie producto, mismos tokens, sin auth).
10. **Sin features de negocio:** no hay route handlers/API de auth, checkout, wallet ni CRUD; no hay cliente ORM/DB cableado en `src/`.
11. **Build:** `npm run build` termina con exit code 0.
12. **Signature visual (smoke estático):** en el CSS/JSX del scaffold no aparecen efectos glow/neón ni acentos violeta/púrpura ajenos a la paleta aprobada; el logo es ancla visible en la home tienda.
13. **Dual surface:** layout shop y layout admin son archivos distintos; ambos consumen los mismos tokens (no introducen segunda paleta).

## Deuda explícita

| Ítem | Estado | Nota |
|---|---|---|
| Suite unit/e2e del proyecto | **Aceptada (día 0)** | Opt-out prototype/scaffold sin camino crítico. Cierre: al nacer la primera feature con lógica o área sensible. |
| Migraciones/ORM/seed desde el DDL | Fuera de scope | Schema solo posicionado. |
| Auth en `/admin` | Fuera de scope | Shell sin protección; consciente hasta feature auth. |
| `design-lint` / arch rules Next | Fuera de scope | Explore lo mencionó como opcional; propose cerrado sin incluirlo. |

No se dispara 🛑 de pedido incompleto: el alcance aprobado es andamiaje completo respecto de los estándares aplicables (sin lógica crítica, verificación por build + asserts, design-language CREACIÓN ya decidido).

## Paths en scope

- `.cursor/skills/database/schema/schema.sql`
- `.cursor/skills/database/schema/notes.md`
- `public/brand/logo.jpeg`
- `src/app/layout.tsx`
- `src/app/globals.css`
- `src/app/(shop)/layout.tsx`
- `src/app/(shop)/page.tsx`
- `src/app/(admin)/admin/layout.tsx`
- `src/app/(admin)/admin/page.tsx`
- `src/components/**`
- `src/features/**`
- `src/lib/**`
- `src/config/**`

📚 Referencias cargadas: [constitution-codigo, constitution-fases, explore.md foundation-scaffold, sdd.readproof.json]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-01 sha256:4e55c944194a
