# Design — foundation-scaffold

> Spec aprobada: `specs/foundation-scaffold/spec.md` (sha256:4e55c944194a).  
> Explore: `specs/foundation-scaffold/explore.md`.  
> Decisiones de dirección + design-language + estructura: **cerradas por el DEV** — no se reabren.

## Declaración greenfield

| Eje | Valor | Justificación |
|---|---|---|
| **Nivel (front)** | **LIVIANO** | Día 0 sin vistas con datos, sin server-state, sin estado global. Carpetas `features/`, `lib/`, `config/` nacen vacías (`.gitkeep`); se llenan al primer feature real. |
| **Organización** | **Una app, un repo** | Next App Router monolito (frontend + route handlers futuros en el mismo repo). No monorepo, no Clean/DDD, no `features/*/data` aún. |
| **Nivel (backend runtime)** | N/A en este ciclo | Sin API/handlers/ORM. Solo se posiciona el DDL canónico en el skill database (artefacto de repo, no runtime). |
| **Framework** | Next.js 16 App Router + Tailwind 4 + TypeScript | Ya presente; se reemplaza boilerplate, no se cambia stack. |
| **Superficies** | Dual: tienda = **marca**; admin = **producto** | Mismos tokens; distinta densidad y rol tipográfico. |

Dirección de dependencias (cuando nazcan features): `lib` / `components` → `features` → `app`. `app/` = solo routing. Este ciclo no introduce capas de dominio.

## ADR: no aplica (puerta de doble sentido)

Cambio reversible por git: mover schema/logo, tokens CSS, tipografía, route groups. Sin componente de runtime nuevo (cola, cache, realtime, scheduler). Sin consumidor externo ni contrato HTTP. No requiere ADR.

## Capas afectadas

| Capa / zona | Acción | Notas |
|---|---|---|
| Skill database (schema) | Reemplazar stub + notes | Fuente canónica para agentes; **no** ejecuta DDL |
| `public/` | Mover logo; borrar SVGs boilerplate | Estáticos servibles |
| `src/app` (routing) | RootLayout + route groups | Sin lógica de negocio |
| `src/app/globals.css` | Tokens + `@theme` Tailwind 4 | Fuente única de tokens |
| `src/components`, `features`, `lib`, `config` | Crear carpetas vacías | Andamiaje LIVIANO |

**Sin transacción / Unit of Work:** no hay escritura a BD ni orquestación multi-repo.

**Versión de contrato HTTP:** no aplica (no hay endpoints; no se rompe shape de API).

## Contratos / interfaces

Ninguno nuevo en TypeScript. No hay puertos de dominio, DAL ni schemas zod en este ciclo.

## Design-language — modo CREACIÓN

Boilerplate create-next-app ≠ UI de producto → modo **CREACIÓN** (explore + spec). Las cuatro decisiones ya aprobadas:

### 1. Color (roles nombrados — fuente única)

| Token CSS | Rol | Hex |
|---|---|---|
| `--color-brand` | Identidad corporativa / acento de marca | `#000295` |
| `--color-bg` | Fondo de página | `#0B0F19` |
| `--color-surface` | Paneles / bloques | `#151c2b` |
| `--color-text` | Texto principal | `#FFFFFF` |
| `--color-muted` | Texto secundario | `#94aeb8` |
| `--color-action` | Interactivo (enlaces/botones futuros) | `#2563EB` |

Declaración en `src/app/globals.css`: variables en `:root` **y** espejo en `@theme` (Tailwind 4) para utilidades (`bg-bg`, `text-text`, `bg-brand`, etc.). Sin media-query dark que revierta a blanco/`#171717`. Sin segunda paleta en admin.

Theme-color / selección / focus ring: derivados de estos tokens (Should de la spec) — p. ej. `::selection` con brand/action sobre text; outline focus con `--color-action`. Sin inventar hex extra.

### 2. Tipografía

- Familia: **Sora** vía `next/font/google` en `RootLayout`.
- Pesos: **400** cuerpo; **600–700** títulos.
- Variable CSS: `--font-sora` (o equivalente) cableada a `@theme` como `--font-sans`.
- **Quitar** Geist y Geist_Mono por completo (imports, variables, className).
- Mono: no se introduce en este ciclo (no hay datos densos en placeholders).

### 3. Layout — dual surface

- **Tienda** (`(shop)` → URL `/`): superficie **marca** — densidad baja, logo + nombre como ancla, aire, sin cards ni stats.
- **Admin** (`(admin)/admin` → URL `/admin`): superficie **producto** — landing densa simple (título + una línea de propósito), mismos tokens, sin chrome de marketing ni glow.
- Route groups no afectan URL; el segmento `admin` sí.

### 4. Elemento signature

**Plano navy (`bg`) + brand `#000295` + logo** como ancla visual. Sin glow, neón, glassmorphism ni acentos violeta/púrpura ajenos a la paleta.

### Autocrítica (registro)

| Revisado | Default disfrazado evitado | Qué se fijó en su lugar |
|---|---|---|
| Tipografía | Geist / Inter / system | Sora (pedido explícito) |
| Color | Gradiente azul→violeta / zinc boilerplate | Paleta PlayNex fija (6 roles) |
| Layout | Hero centrado + badge + 3 cards | Dual surface marca/producto, placeholders mínimos |
| Signature | Glow neón sobre dark | Plano navy + brand sólido + logo |

### Estados de interacción (componentes del scaffold)

Placeholders sin botones reales aún; si aparece un enlace CTA mínimo (p. ej. “Ir a admin” / “Volver a tienda”):

| Estado | Comportamiento |
|---|---|
| default | `color-action` o `color-text` según rol; sin underline forzado |
| hover | Aclara/intensifica sobre el mismo token action (sin opacidad genérica sola) |
| focus | Anillo visible con `--color-action` + offset sobre `bg` |
| active | Ligera presión (brightness↓), curva < 160ms |
| disabled | No aplica en placeholders estáticos |
| loading | No aplica (sin fetch) |

Iconos: **ninguno** en este ciclo (evitar emoji/unicode de relleno). Logo = `<img>` / `next/image` del asset brand.

## Archivos — crear / mover / borrar / editar

### Mover

| Origen | Destino |
|---|---|
| `schema.sql` (raíz) | `.cursor/skills/database/schema/schema.sql` (reemplaza stub `SELECT 1;`) |
| `logo.jpeg` (raíz) | `public/brand/logo.jpeg` |

### Borrar (tras mover / limpiar)

| Path | Motivo |
|---|---|
| `schema.sql` (raíz) | Ya no canónico |
| `logo.jpeg` (raíz) | Ya no servible ahí |
| `public/next.svg` | Boilerplate |
| `public/vercel.svg` | Boilerplate |
| `public/file.svg` | Boilerplate |
| `public/globe.svg` | Boilerplate |
| `public/window.svg` | Boilerplate |
| `src/app/page.tsx` | Se reemplaza por `src/app/(shop)/page.tsx` |

### Crear

| Path | Rol |
|---|---|
| `public/brand/` | Carpeta del logo |
| `src/app/(shop)/layout.tsx` | Shell marca (tienda) |
| `src/app/(shop)/page.tsx` | Home `/` — logo + PlayNexStore |
| `src/app/(admin)/admin/layout.tsx` | Shell producto (admin) |
| `src/app/(admin)/admin/page.tsx` | Landing `/admin` placeholder |
| `src/components/.gitkeep` | Carpeta lista |
| `src/features/.gitkeep` | Carpeta lista |
| `src/lib/.gitkeep` | Carpeta lista |
| `src/config/.gitkeep` | Carpeta lista |

### Editar

| Path | Cambio |
|---|---|
| `.cursor/skills/database/schema/notes.md` | PlayNex Store PostgreSQL v1.1; dejar de presentar Virtumall/Prisma como fuente de verdad del schema |
| `src/app/layout.tsx` | Sora; `lang="es"`; metadata PlayNexStore; quitar Geist; aplicar variable de fuente al `<html>` |
| `src/app/globals.css` | Tokens `:root` + `@theme`; body usa tokens; sin paleta boilerplate activa; selection/focus básicos |

### Fuera de scope (no tocar)

Dockerfile, nixpacks, CI, `.env*`, favicon (Could), auth, ORM, migraciones, route handlers, tests runner, `design-lint`, dependency-cruiser.

## Detalle técnico por pieza

### Schema skill

1. Copiar contenido íntegro de `schema.sql` raíz → `.cursor/skills/database/schema/schema.sql`.
2. Reescribir `notes.md`: producto PlayNex Store, PG v1.1, `uuidv7()` / PG 18 según encabezado del DDL; indicar que **aún no** hay migraciones/ORM cableados en la app; no ejecutar DDL en este ciclo.
3. Borrar `schema.sql` de la raíz.

### Tokens (`globals.css`)

Patrón esperado (Tailwind 4):

```css
@import "tailwindcss";

:root {
  --color-brand: #000295;
  --color-bg: #0B0F19;
  --color-surface: #151c2b;
  --color-text: #FFFFFF;
  --color-muted: #94aeb8;
  --color-action: #2563EB;
  /* + tipografía vía next/font variable */
}

@theme inline {
  --color-brand: var(--color-brand);
  --color-bg: var(--color-bg);
  --color-surface: var(--color-surface);
  --color-text: var(--color-text);
  --color-muted: var(--color-muted);
  --color-action: var(--color-action);
  --font-sans: var(--font-sora);
}

body {
  background: var(--color-bg);
  color: var(--color-text);
  font-family: var(--font-sans), system-ui, sans-serif;
  font-weight: 400;
}
```

Títulos en JSX/CSS: `font-semibold` / `font-bold` (600/700). Cero literales de color en componentes: solo clases/token vars.

### RootLayout

- `import { Sora } from "next/font/google"` con `subsets: ["latin"]`, `weight: ["400","600","700"]`, `variable: "--font-sora"`.
- `metadata`: `title` / `description` alineados a **PlayNexStore** (ecommerce); no "Create Next App".
- `html lang="es"`.
- Children = route groups; sin nav compleja en root (cada surface define lo mínimo en su layout).

### Placeholders

**Shop (`/`):** fondo `bg`, bloque con logo (`/brand/logo.jpeg`) + “PlayNexStore”; opcional franja/acento `brand` sólido (signature). Sin cards, stats, badge flotante.

**Admin (`/admin`):** fondo/surface mismos tokens; H1 denso (“Admin” / “Panel”); una línea muted de placeholder; sin auth, sin tablas, sin formularios.

### Metadata / browser chrome (Should)

- `metadata.themeColor` o equivalente hacia `--color-bg` / brand si Next lo acepta en el shape actual (verificar tipos del proyecto; no inventar API).
- Selection CSS desde tokens.

## Flujo feliz + errores

| Flujo | Resultado |
|---|---|
| GET `/` | 200 — shell tienda con logo + marca |
| GET `/admin` | 200 — landing admin placeholder |
| `npm run build` | exit 0 |

**Errores de negocio / códigos API:** no aplican (sin mutaciones ni handlers). Fallos de implementación se detectan por asserts estructurales de la spec (paths, tokens hex, ausencia Geist, etc.), no por `code` RFC 9457.

## Testing (diseño → verify)

Alineado a spec:

- Nivel 1 scaffold: `npm run build` + asserts de archivos/tokens/tipografía/rutas.
- Opt-out harness unit/e2e **aceptado** (día 0, sin camino crítico).
- Sin segundo eje.

## Lista consolidada — archivos a tocar (apply/tasks)

**Mover:** `schema.sql` → `.cursor/skills/database/schema/schema.sql`; `logo.jpeg` → `public/brand/logo.jpeg`

**Borrar:** `schema.sql` (raíz), `logo.jpeg` (raíz), `public/{next,vercel,file,globe,window}.svg`, `src/app/page.tsx`

**Crear:** `src/app/(shop)/layout.tsx`, `src/app/(shop)/page.tsx`, `src/app/(admin)/admin/layout.tsx`, `src/app/(admin)/admin/page.tsx`, `src/{components,features,lib,config}/.gitkeep`, `public/brand/` (vía move del logo)

**Editar:** `.cursor/skills/database/schema/notes.md`, `src/app/layout.tsx`, `src/app/globals.css`

## Checkpoint — diseño

**Aprobado por el contenido acordado** (DEV: «a todo sí dale» — dirección + 4 decisiones design-language + estructura LIVIANA / una-app / dual surface / tokens / Sora / paths). Este `design.md` queda listo para `sdd-tasks`; el orquestador **no** debe pedir otro checkpoint de design.

---

📚 Referencias cargadas: [constitution-fases e3160314, constitution-codigo 2c261a0a, explore.md foundation-scaffold, spec.md foundation-scaffold, frontend-reference/greenfield-skeleton, frontend-reference/design-language, nextjs-reference/estructura, backend-reference/greenfield-skeleton (declaración LIVIANO/una-app)]

---

## Actualización 2026-12-20 — rediseño visual de la tienda (`docs/diseno/direccion-de-arte.md`)

Fuente operativa del rediseño: **`docs/diseno/direccion-de-arte.md`**. Paleta y Sora intactas; cambia el uso, no los tokens.

- **Concepto "tienda nocturna":** navy plano; `brand #000295` solo en bloques sólidos grandes con texto blanco (hero, cabecera de categoría, franja de confianza, selección). Nunca texto ni borde fino.
- **Rol de color afinado:** `action #2563EB` = fondo del CTA primario (1 por vista) y foco; `action-text` = links; `danger` = errores; `success`/`warning` = estados reales; `muted` = metadatos.
- **Elemento propio:** producto como tarjeta física con arte a sangre (ratio 4:5 en grilla). Fallback sin imagen: bloque brand con nombre en Sora 700. El logo de la tienda nunca es imagen de producto.
- **Escala tipográfica y superficies:** tokens display/h1/h2/h3/body/small/caption y 3 niveles (Panel, Card, Selección) con radios cerrados `sm 8 / md 12 / lg 16 / full`.
- **Prohibiciones:** aurora/radiales decorativos, `backdrop-blur`, glow, 3 cards iguales, hero centrado de plantilla, carruseles con autoplay, eyebrows en mayúsculas, palabras resaltadas en títulos y claims sin respaldo.
- **Copy:** sentence case, tuteo, verbos concretos, sin " · " por defecto.
- Esta actualización **prevalece** sobre la sección "Design-language — modo CREACIÓN" anterior solo en lo que contradiga (p. ej. "sin cards" pasa a card física de producto); la paleta, Sora y el dual surface marca/producto se mantienen.
