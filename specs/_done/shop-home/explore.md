# Explore — shop-home

> Maquetar Home estático del ecommerce (cliente/revendedor). Solo UI: Header, Hero carrusel, Productos+ProductCard, Por qué elegirnos+FeatureCard, PaymentMethods, Footer. Sin API/auth/pagos reales. Foundation ya archivada en `specs/_done/foundation-scaffold/`.

## Memoria previa consultada

- #1646 Foundation scaffold aplicado → tokens Sora + route groups `(shop)`/`(admin)` + carpetas LIVIANAS vacías + logo en `public/brand/`. Implica: shop-home **llena** `src/features/` por primera vez; no reabrir tokens ni estructura de route groups.
- #1648 foundation-scaffold archivado → verify PASS; deuda aceptada: sin suite unit/e2e, sin design-lint, sin `.git`. Implica: verify de shop-home puede seguir el mismo patrón (build + asserts) si el DEV declara opt-out prototipo (ya lo hizo).
- #1645 Verify foundation-scaffold PASS → criterios por asserts estructurales + `npm run build`; `themeColor` hex en viewport es excepción Next ya aceptada. Implica: no exigir `sdd:verify` ausente; no reinventar gate visual.
- #1637 / #1638 Proyecto + kit PlayNexStore → Engram/CodeGraph activos; stack Next App Router. Implica: patrón feature-based Next, no Nest/Clean.
- sin resultados para "shop-home home UI carousel" (decision filtrado) / "shop-home ProductCard" (bugfix)
- Repo gana sobre memoria: foundation explore pre-apply hablaba de boilerplate Geist; **hoy** el repo ya tiene Sora + tokens brand/bg/surface/text/muted/action (ver `globals.css`).

---

## Qué existe hoy (evidencia)

| Pieza | Estado |
|---|---|
| Stack | Next `16.4.6` (Active LTS), React 19.3, Tailwind 4.3.3, TypeScript ^5 |
| Runtime | Self-hosted asumido (`project.mdc` + topology Dokploy). `next.config.ts`: `cacheComponents` + `partialPrefetching`; **sin** `output: 'standalone'` aún |
| Shop `/` | `ShopHomePage` — shell marca: logo + H1 PlayNexStore + copy + link a `/admin` |
| Shop layout | `ShopLayout` — `bg-bg text-text`, flex column |
| Admin `/admin` | Placeholder producto; **fuera de scope** de shop-home |
| Root | `RootLayout` — Sora, metadata PlayNexStore, `lang="es"`, viewport `themeColor` |
| Tokens | `globals.css`: `--color-brand/bg/surface/text/muted/action` + `@theme` → utilidades `bg-bg`, `text-muted`, etc. |
| Logo | `public/brand/logo.jpeg` |
| Features / components | Solo `.gitkeep` — **cero** Header, Hero, ProductCard, etc. |
| `/data` | **No existe** — hay que crearla como fuente única de mocks tipados |
| Tests | Cero en el proyecto (sin script `test`, sin Vitest/Playwright) |
| Deps UI | Sin lucide ni libs de carrusel — alinea con decisión DEV (React+CSS, SVG inline) |

### Patrones detectados (a seguir)

1. **Feature-based Next** (`nextjs-reference/estructura.md`): `src/app/` = routing; UI de dominio en `src/features/<x>/`. Primera feature real → `src/features/shop-home/`.
2. **Tokens únicos** en `globals.css` (foundation design). Modo design-language: **CONFORMIDAD** (tokens ya existen; cero literales de color/spacing/tipografía nuevos).
3. **Dual surface**: tienda = marca (`bg-bg`); admin = producto. Shop-home amplía la superficie marca; **no** tocar admin.
4. **Interacción CTA existente**: enlaces con `text-action` + `hover:brightness-125` / `active:brightness-90` + focus ring action — reutilizar ese oficio, no inventar otro hover.
5. **`'use client'` lo más abajo posible** (`rol-por-archivo.md`): solo el carrusel (y hojas interactivas) llevan client; la page puede seguir siendo Server Component que compone.
6. **No hay** ProductCard/Header/Footer reutilizables → crearlos en la feature; subir a `src/components/` solo si Rule of Three lo pide después (hoy no).

### Tensiones a declarar (no resolver acá)

- Foundation design: hero de tienda **sin cards/stats**. Shop-home pide ProductCard/FeatureCard en secciones posteriores — OK si el **Hero carrusel** permanece sin cards/overlays; cards solo donde hay interacción/contenido de sección (catálogo / features).
- `PaymentMethods` es **chrome visual** (métodos mostrados), no pasarela ni checkout. Nombre no implica wiring de pagos.
- Colección de productos: en producción será unbounded → constitución pide paginación/estados. Con mocks estáticos + opt-out prototipo: deuda explícita hasta catálogo real.

---

## Blast radius (codegraph)

Consultas: `codegraph_explore` Home/Header/tokens; CLI `codegraph impact` / `callers` sobre símbolos de app.

| Símbolo | Callers / impacto | Tests |
|---|---|---|
| `ShopHomePage` (`src/app/(shop)/page.tsx`) | **0 callers** (entry de ruta `/`). Impacto: 1 símbolo propio. Al componer Home, este archivo es el **único consumidor de app** de los nuevos componentes de `features/shop-home`. | sin tests |
| `ShopLayout` (`src/app/(shop)/layout.tsx`) | Layout del route group; envuelve la page. Impacto: 1 símbolo. Cambio de Home **no exige** editarlo salvo chrome global (Header/Footer pueden vivir en page o subir a layout — decisión de design/spec; explore: hoy chrome no existe). | sin tests |
| `RootLayout` (`src/app/layout.tsx`) | 0 callers; raíz HTML + Sora + globals. Shop-home **no debería** tocarlo si tokens/fuentes ya bastan. | sin tests |
| `AdminHomePage` | 0 callers; ruta `/admin`. **No tocado** por este cambio (blast aislado). | sin tests |
| Tokens `globals.css` | Consumidos por layouts/pages vía clases Tailwind theme. Ampliar Home con tokens existentes = **sin cambiar** el archivo salvo pedido incompleto (token faltante). | n/a |
| Header / Hero / ProductCard / FeatureCard / PaymentMethods / Footer | **No existen** en el grafo. Blast futuro: solo consumidores dentro de `shop-home` + `ShopHomePage`. | n/a |
| Mocks `/data` | No indexados aún (carpeta ausente). Impacto: fixtures tipados consumidos por la feature; sin API. | n/a |

**Resumen blast radius:** acotado a `ShopHomePage` + archivos **nuevos** bajo `src/features/shop-home/` y `/data`. Admin, RootLayout, schema, auth, pagos runtime: fuera. Fallo de UI Home no rompe otros flujos de código (aún no existen).

---

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Sí — UI + mocks estáticos; revert de PR/git (cuando exista). No migraciones, no datos de BD mutados. |
| **Quién consume** | Nadie externo (sin API pública, sin app móvil, sin partner). HTML de `/` solo para humanos en browser. → no dispara “Cruza un contrato”. |
| **Cuándo corre** | Bajo demanda (request HTTP de página). No cron/cola/listener. Topology: jobs vacío. |
| **Qué volumen** | Prod hoy: **0** filas de catálogo (greenfield; topology tablas grandes vacía). Mocks Home: N chico fijo en `/data` (orden de **~4–12** ítems típico de maqueta — número exacto lo fija spec/fixtures, no inventar precios “reales”). A 12 meses: volumen de catálogo **desconocido** (topology pendiente); este cambio no procesa filas de prod. |
| **Dinero / auth / datos sensibles** | **No** en runtime: sin auth, sin pasarela, sin precios servidor, sin sesión. UI puede **mostrar** precios/métodos de pago mock → son decorativos; no mutan saldo ni cobran. Área *catálogo* de `project.mdc` dispara planificación (ciclo SDD), no eleva solo a ALTO sin wiring. |
| **Infra** | No: sin migraciones, esquema, Dockerfile, nixpacks, exporters ni timers. `/data` es fixture de repo, no deploy. |

---

## Clasificación

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | **Mediano** | Varios componentes + page + mocks tipados + feature folder nueva. No es 1 archivo trivial; no es multi-capa backend. |
| **Riesgo** | **BAJO** | Reversible; blast radius 1 ruta; sin API/auth/pagos reales; tokens ya fijados (conformidad). Riesgo residual = deuda visual/patrón si se desvía de tokens o se mete deps/API. |
| **Complejidad de dominio** | Baja en este ciclo | Maqueta estática; dominio catálogo/pagos existe en DDL pero **no se cablea**. |
| **Tipo** | Feature UI nueva sobre skeleton | No refactor legacy. `refactor-legacy.md` no aplica. |
| **Framework** | Next.js 16 App Router (no Angular, no Nest) | `nextjs-reference` + `rol-por-archivo` / `estructura` / `deploy-runtime` / `versiones-seguridad`. Runtime: **self-hosted (Dokploy / `next start`)**. Next 16.4.6 = Active LTS → no eleva riesgo. |
| **Frontend** | Modo **CONFORMIDAD** (`design-language`) | Tokens brand/bg/surface/text/muted/action + Sora ya en repo. Cargar `frontend-reference` (design-language, a11y, css-responsive) en apply/verify. Íconos: SVG inline propios (DEV). Carrusel: React+CSS, cero deps nuevas. |

---

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave compartida) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `ShopHomePage` `/` (`src/app/(shop)/page.tsx`) | **sí** — reemplaza shell por composición Header/Hero/Productos/Features/PaymentMethods/Footer | no | sin tests / requerido naturalmente: smoke render; **DEV opt-out prototipo** → verify = build + asserts |
| `ShopLayout` | **no** (salvo si Header/Footer suben al layout; por defecto page compone → layout intacto) | no | sin tests / n/a si no se toca |
| `RootLayout` + tokens/Sora | **no** — consume tokens existentes; no cambia firma de layout | no | sin tests / n/a |
| Feature `src/features/shop-home/*` (nuevo) | **sí** — nace acá; únicos productores de UI Home | no | sin tests / prototipo: deuda aceptada |
| Mocks `/data` (nuevo) | **sí** — fuente única tipada para productos/features/slides/métodos | no | n/a (fixtures); tipado en build |
| `AdminHomePage` `/admin` | **no** | no | — |
| Auth / sesión | **no** | no | crítico futuro → nivel 3 cuando exista |
| Catálogo API / precios servidor | **no** — solo mock UI | no | crítico futuro → nivel 2–3 + 2º eje |
| Checkout / pasarela / webhooks | **no** — `PaymentMethods` es display | no | crítico futuro → nivel 3 + 2º eje |
| Pedidos / wallet / admin mutaciones | **no** | no | — |
| Deploy / arranque / schema skill | **no** | n/a | — |

**Candidato #1 a romperse en silencio:** no hay consumidores de negocio. El riesgo silencioso es **fijar mal el patrón de feature UI** (deps nuevas, literales fuera de tokens, fetch inventado, cards en hero) y arrastrarlo a features siguientes — no un flujo runtime.

### Deuda de tests (visible)

- Infra de tests: **inexistente** (igual que post-foundation).
- Flujos tocados: todos **sin tests**.
- **DEV declaró opt-out prototipo** (constitución: válido si no es camino crítico). Camino crítico **no** cableado → opt-out admisible.
- Verify esperado (handoff): `npm run build` exit 0 + asserts estructurales (existencia de feature folder, mocks en `/data`, sin deps UI nuevas, tokens-only).
- Hueco vs escala “flujo con lógica”: el carrusel tiene estado local → en un ciclo no-prototipo pediría happy path + bordes (teclado, reduced-motion). Queda **deuda explícita**.

### Segundo eje (caminos críticos existentes)

No hay flujos de dinero/auth/webhooks **implementados** que este cambio toque.

| Señal | ¿Presente en código runtime tocado? | Cobertura |
|---|---|---|
| Concurrencia | no | — |
| Cruza un contrato | no | — |
| Depende del tiempo | solo autoplay opcional de carrusel UI (cliente) — no invariante de negocio | sin tests (deuda prototipo) |
| Muta invariante dinero/estado | no | — |

---

## Señales para fases siguientes

- **design-language CONFORMIDAD:** no reabrir paleta/tipografía; oficio sobre tokens existentes; SVG inline; sin lucide; sin emoji-como-ícono.
- **Estructura:** `src/features/shop-home/components/…` + page en `(shop)/page.tsx` importa la feature; mocks en `/data` (crear).
- **Carrusel:** Client Component hoja; React+CSS; a11y (controles, `aria`, `prefers-reduced-motion`).
- **propose / design / tasks:** decisiones DEV ya cerradas → **ruta mediana** puede saltarlos si spec incorpora composición + fixtures + criterios verify.
- **No** cablear Route Handlers, Server Actions, DAL, auth ni pagos.

---

## Recomendación de ruta SDD (para el orquestador)

| Pregunta | Respuesta |
|---|---|
| ¿Trivial? | **No** — multi-archivo, feature nueva, mocks, lógica de UI (carrusel). |
| ¿Mediana (`explore→spec→apply→verify`)? | **Sí, alcanza.** Decisiones de diseño ya aprobadas por DEV; riesgo BAJO; sin propose/design/tasks obligatorios. |
| ¿Grande / propose? | No aporta salvo que se reabran deps, tokens o scope (API/auth). |
| ¿Plan escalonado legacy? | No. |

**Riesgo declarado: BAJO.**  
**Ruta: mediana** — `explore` (este artefacto) → `spec` (checkpoint + approve) → `apply` → `verify` (build + asserts; tests opt-out documentado).

---

## Runtime declarado

- **Self-hosted** (Dokploy / `next start`), no Vercel por defecto.
- Topology: hosts/jobs/tablas aún “pendiente” (2026-11-28).
- Next 16.4.6 = Active LTS → no eleva riesgo por versión.

---

📚 Referencias cargadas: [constitution-codigo, herramientas-detalle, nextjs-reference/SKILL, nextjs-reference/rol-por-archivo, nextjs-reference/estructura, nextjs-reference/deploy-runtime, nextjs-reference/versiones-seguridad, frontend-reference/SKILL, frontend-reference/design-language (conformidad), database/runtime/topology, specs/_done/foundation-scaffold/{explore,archive,design}]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
