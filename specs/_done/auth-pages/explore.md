# Explore — auth-pages

> Maquetar `/login` y `/register` como rutas reales App Router (no modal, no switch de estado). Layout auth independiente sin Header/Footer del shop; grid 2 columnas desktop (MarketingPanel carrusel + AuthPanel form); móvil solo form. Reutilizar logo + tokens/tipografía existentes. Componentes: MarketingPanel, AuthLayout, PhoneInput, PasswordInput. Mocks tipados (slides, países). Errores visuales forzables desde mock. **Sin auth real / cookies / endpoints / sesión.**

## Memoria previa consultada

- #1646 Foundation scaffold aplicado → tokens Sora + route groups `(shop)`/`(admin)` + logo `public/brand/logo.jpeg` + carpetas LIVIANAS. Implica: auth-pages **no reabre** paleta/tipografía; nuevo route group (o páginas sin chrome) sobre el mismo RootLayout/tokens.
- mem_context (sesión playnexstore): shop-home / product-detail / status-modal / category-listing / cart-view = UI estática + mocks en `/data` + opt-out prototipo + verify = build + asserts. Implica: mismo patrón de feature UI para auth-pages si el alcance sigue siendo maqueta.
- sin resultados para "auth login register pages" / "auth login" (decision) / "shop-home StoreHeader Login link"
- Repo gana: no hay rutas ni feature de auth en el código; el link "Login" del Header es `href="#"` (placeholder). Cualquier memoria futura de "auth cableada" sería contradicción → `mem_review`.

---

## Qué existe hoy (evidencia)

| Pieza | Estado |
|---|---|
| Stack | Next `16.4.6` (Active LTS), React 19, Tailwind 4, TypeScript ^5 |
| Runtime | Self-hosted asumido (`project.mdc` + topology Dokploy). `next.config.ts`: `cacheComponents` (+ prefetch); **sin** `output: 'standalone'` aún |
| Route groups | `(shop)` — tienda; `(admin)/admin` — placeholder admin. **No existe** `(auth)` ni rutas `/login` `/register` |
| Shop layout | `ShopLayout` — solo `bg-bg text-text` flex; **no** monta Header/Footer (chrome se compone por page) |
| Root | `RootLayout` — Sora (`--font-sora`), metadata PlayNexStore, `lang="es"`, `themeColor: #0B0F19` |
| Tokens | `globals.css`: `--color-brand #000295`, `--color-bg #0B0F19`, `--color-surface #151c2b`, `--color-text #FFFFFF`, `--color-muted #94aeb8`, `--color-action #2563EB` + `@theme` → utilidades |
| Logo / marca | `public/brand/logo.jpeg`; nombre **PlayNexStore** (metadata + alt/footer) |
| Header Login | `StoreHeader`: enlaces "Login" desktop + móvil con `href="#"` (líneas ~101–106 y ~151–156). Callers: Home, PDP, categorías, pedido stub |
| Auth runtime | **Cero**: sin middleware/proxy, sin cookies de sesión, sin Server Actions/Route Handlers de auth, sin `features/auth*` |
| UI primitives | **No hay** Button/Input/PasswordInput/PhoneInput compartidos. Inputs viven inline (`StoreHeader` search; `RequiredFieldsForm` en PDP con estados empty/completed/error vía `border-action` + `text-action` + `role="alert"`) |
| Carrusel comparable | `HeroCarousel` (shop-home) — Client leaf, slides mock, autoplay + `prefers-reduced-motion`, teclado. **No** es MarketingPanel; patrón a estudiar, no a forzar reuso ciego |
| `src/components/` | Solo `status-modal.tsx` (+ `.gitkeep`) — Rule of Three aún no empujó inputs a shared |
| Mocks `/data` | `shop-home`, `product-detail`, `status-modal` (+ types). **Sin** fixtures auth/slides auth/países |
| Tests | Cero suite (scripts: `dev`/`build`/`start`/`lint`; sin Vitest/Playwright) |
| Deps UI | Solo `next`/`react`/`react-dom` — cero lucide/libs form |
| Gate paths | `sdd.paths.json` exige spec en `**/features/auth/**` y `**/app/**/auth/**` (literal `auth`, no necesariamente `(auth)`) |

### Patrones detectados (a seguir)

1. **Feature-based Next**: `src/app/` = routing; UI de dominio en `src/features/<feature>/`. Auth-pages → `src/features/auth-pages/` (o `auth/` si se alinea al glob del gate — decisión abierta).
2. **Tokens únicos / design-language CONFORMIDAD**: cero literetas de color/spacing/tipografía nuevas; **prohibido** traer paleta verde/oscura de referencia externa — usar brand/bg/surface/text/muted/action + Sora.
3. **Chrome shop por composición**, no por layout: Header/Footer se importan en cada page shop. Auth independiente = pages que **no** importan `StoreHeader`/`StoreFooter` + layout auth propio (idealmente route group nuevo).
4. **`'use client'` lo más abajo posible**: pages Server Components; carrusel MarketingPanel + inputs con estado local = client leaves.
5. **Mocks tipados en `/data`**: fuente única; tipos en inglés; campos inciertos → `null`.
6. **Oficio de form ya visto**: `RequiredFieldsForm` — labels, `aria-invalid`, `aria-describedby`, error `role="alert"`, borde error = `border-action` (no inventar rojo literal).
7. **CTA / focus**: `text-action` + `hover:brightness-125` / `active:brightness-90` + `focus-visible:outline-action`.
8. **SVG inline** para íconos (ojo/candado/chevron país); cero emoji-como-ícono; cero deps nuevas.

### Tensiones a declarar (no resolver acá)

- Nombre "auth" dispara planificación (`project.mdc` Auth/sesión) y el glob `features/auth/**` del gate; el pedido es **maqueta UI** sin sesión. Spec debe fijar frontera: cero cookies, cero actions, cero DAL, submit preventDefault o CTA sin red.
- Constitución → Testing: opt-out prototipo **no** aplica a camino crítico auth real. Si este ciclo es solo UI mock (como shop-home), el DEV debe declarar opt-out **y** la frontera "sin auth runtime"; el día que haya login real → nivel 3 + 2º eje, sin opt-out.
- `MarketingPanel` vs `HeroCarousel`: mismo oficio (carrusel client), contextos distintos (panel auth vs hero shop). Duplicar con patrón aprendido > acoplar shop-home al layout auth.
- Error visual "forzable desde mock": no hay token de color "danger" separado — hoy el error de form usa `action`. Si el diseño pide rojo distinto → pedido incompleto (token nuevo), no inventar literal.
- Wiring del link Header `Login` `#` → `/login` toca chrome compartido (4 pages). Fuera o dentro de scope = decisión DEV.

---

## Blast radius (codegraph)

Consultas: `codegraph_explore` login/register/auth/layouts/Header/logo/tokens; CLI `codegraph impact` / `callers` sobre `StoreHeader`, `ShopLayout`, `RootLayout`, `StoreFooter`, `HeroCarousel`.

| Símbolo | Callers / impacto | Tests |
|---|---|---|
| `StoreHeader` | **8 callers** (símbolos/archivos): `ShopHomePage`, `ProductDetailPage`, `CategoryListingPage`, `PedidoStubPage` (+ files). Impacto: 9 símbolos. Login hoy = `href="#"`. Si se cablea a `/login` → este es el **único símbolo shop tocado** | sin tests |
| `ShopLayout` | Impacto 1 (sí mismo). Auth pages **no necesitan** editarlo si viven fuera de `(shop)` o no usan chrome | sin tests |
| `RootLayout` | Impacto 1. Auth **no debería** tocarlo (Sora + globals ya bastan) | sin tests |
| `StoreFooter` | Mismos 4 pages shop. Auth **no** lo monta | sin tests |
| `HeroCarousel` | Solo `ShopHomePage`. Auth no lo edita; MarketingPanel es pieza nueva | sin tests |
| `RequiredFieldsForm` | Solo PDP `PurchaseBox`. Patrón de error visual a **imitar**, no a importar forzado en auth | sin tests |
| Login/Register pages, AuthLayout, MarketingPanel, PhoneInput, PasswordInput | **No existen** en el grafo | n/a |
| middleware / proxy | **Ausentes** | n/a |
| Tokens `globals.css` | Consumidos vía clases theme. Conformidad = **sin cambiar** salvo token faltante declarado | n/a |

**Resumen blast radius:** por defecto acotado a **archivos nuevos** (`src/app/(auth)/…` o equivalente + `src/features/auth-pages/` + `data/auth-pages*`). Shop/admin/runtime auth intactos. El único blast opcional sobre código existente es **`StoreHeader` Login href** (4 rutas shop). Fallo de maqueta auth no rompe flujos de negocio (aún no hay auth).

---

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Sí — UI + mocks estáticos; revert de PR/git. Sin migraciones ni datos de BD. |
| **Quién consume** | Nadie externo (sin API auth, sin app móvil, sin partner). HTML de `/login` y `/register` para humanos en browser. → no dispara “Cruza un contrato”. |
| **Cuándo corre** | Bajo demanda (request de página). No cron/cola/listener. Topology jobs vacío. |
| **Qué volumen** | Prod hoy: **0** usuarios/sesiones (greenfield; topology tablas grandes vacía). Mocks: N fijo chico (slides marketing ~2–6; países allowlist ~5–20 — número exacto lo fija spec/fixtures). A 12 meses: volumen de usuarios **desconocido**; este cambio no procesa filas. |
| **Dinero / auth / datos sensibles** | **No en runtime**: sin sesión, cookies, passwords hasheados, permisos ni precios servidor. La UI **muestra** campos de teléfono/password/email (decorativos / estado local). Área *Auth* de `project.mdc` dispara el ciclo SDD (ya en explore), **no** eleva sola a ALTO sin wiring. |
| **Infra** | No: sin migraciones, esquema, Dockerfile, nixpacks, exporters ni timers. |

---

## Clasificación

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | **Mediano** | 2 rutas + layout auth + varios componentes compartidos + mocks tipados + posible link Header. No trivial; no multi-capa backend. |
| **Riesgo** | **BAJO** | Reversible; blast nuevo aislado; sin API/auth/pagos reales; tokens fijados (conformidad). Residual: desviación visual (paleta ajena), cablear submit real por accidente, o editar Header sin scope. |
| **Complejidad de dominio** | Baja en este ciclo | Maqueta de pantallas; dominio auth existe como área futura, **no se cablea**. |
| **Tipo** | Feature UI nueva sobre skeleton | No refactor legacy. `refactor-legacy.md` no aplica. |
| **Framework** | Next.js 16 App Router (no Angular, no Nest) | `nextjs-reference` + `rol-por-archivo` / `estructura` / `deploy-runtime` / `versiones-seguridad`. Runtime: **self-hosted (Dokploy / `next start`)**. Next 16.4.6 = Active LTS → no eleva riesgo. |
| **Frontend** | Modo **CONFORMIDAD** | Tokens + Sora + oficio form/CTA existentes. Cargar `frontend-reference` (design-language, a11y, css-responsive) en apply/verify. |

---

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave compartida) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| Rutas nuevas `/login`, `/register` (+ layout auth) | **sí** — nacen acá; productores únicos de la UI auth | no | sin tests / smoke render natural; **opt-out prototipo** si DEV declara frontera sin auth runtime |
| Feature `src/features/auth-pages/*` (o `auth/*`) | **sí** — AuthLayout, MarketingPanel, AuthPanel, PhoneInput, PasswordInput | no | sin tests / prototipo: deuda aceptada |
| Mocks `data/auth-pages*` (nuevo) | **sí** — slides, países, flags de error visual | no | n/a (fixtures); tipado en build |
| `StoreHeader` link Login | **condicional** — hoy `href="#"`; si scope incluye cablear → **sí** (4 pages shop consumen el mismo chrome) | no | sin tests / smoke visual; candidato #1 a regresión UI shop si se toca mal |
| `ShopLayout` / pages shop (Home, PDP, categorías, pedido) | **no** — salvo wiring Header | no | — |
| `RootLayout` + tokens/Sora | **no** — consume existentes | no | — |
| `HeroCarousel` / Home | **no** — no compartir firma; MarketingPanel nuevo | no | — |
| `RequiredFieldsForm` / PDP | **no** — solo patrón visual de error a imitar | no | — |
| Admin `/admin` | **no** | no | — |
| Auth real (sesión, cookies, actions, DAL, middleware) | **no** en este ciclo (fuera de scope explícito) | no | crítico futuro → **nivel 3 + 2º eje**; sin opt-out |
| Catálogo / checkout / pagos / pedidos | **no** | no | — |
| Deploy / schema skill | **no** | n/a | — |

**Candidato #1 a romperse en silencio:** si se edita `StoreHeader` (Login → `/login`) sin cuidado visual/a11y — 4 rutas shop lo montan y **no tienen tests**. Si Header queda fuera de scope, el riesgo silencioso pasa a ser **fijar mal el patrón** (deps nuevas, paleta ajena, auth real colada) y arrastrarlo a features siguientes.

### Deuda de tests (visible)

- Infra de tests: **inexistente**.
- Flujos tocados (páginas auth nuevas ± Header): **sin tests**.
- Opt-out prototipo: **admisible solo** si DEV declara (1) prototipo UI y (2) frontera sin auth runtime. Nombre "auth" ≠ auth cableada; el día del login real el opt-out **caduca**.
- Verify esperado (handoff, alineado a shop-home): `npm run build` exit 0 + asserts estructurales (rutas existen, feature folder, mocks en `/data`, sin deps UI nuevas, tokens-only, MarketingPanel oculto en viewport móvil vía clase/`hidden`).
- Hueco vs “flujo con lógica”: MarketingPanel (carrusel) + PasswordInput toggle + PhoneInput select tienen estado local → en ciclo no-prototipo pedirían happy + bordes (teclado, reduced-motion, labels). Queda **deuda explícita**.

### Segundo eje (caminos críticos existentes)

No hay flujos de dinero/auth/webhooks **implementados** que este cambio toque.

| Señal | ¿Presente en código runtime tocado? | Cobertura |
|---|---|---|
| Concurrencia | no | — |
| Cruza un contrato | no | — |
| Depende del tiempo | solo autoplay opcional del MarketingPanel (cliente) | sin tests (deuda prototipo) |
| Muta invariante dinero/estado | no | — |

---

## Señales para fases siguientes

- **design-language CONFORMIDAD:** reutilizar tokens/logo/Sora; cero paleta verde/referencia externa; SVG inline; errores con oficio existente (`border-action` / `text-action` / `role="alert"`) salvo token danger nuevo aprobado.
- **Estructura sugerida (no impone solución):** route group auth independiente + `src/features/auth-pages/` + `data/auth-pages.ts` (+ types); pages Server Components que componen.
- **Mobile:** MarketingPanel oculto; solo AuthPanel — mobile-first / breakpoint alineado al resto del shop (`md`/`lg` ya usados).
- **Errores forzables:** mock flag o searchParam de preview (patrón cercano a `?empty=1` en cart-view) — cerrar en spec.
- **propose / design / tasks:** decisiones de layout/composición ya vienen del DEV → **ruta mediana** puede saltarlos si spec cierra frontera + fixtures + criterios verify.
- **No** cablear middleware, cookies, Server Actions, DAL, bcrypt, rate limit, ni endpoints.

---

## Decisiones abiertas (para checkpoint de spec)

1. **Route group:** ¿`(auth)/login` + `(auth)/register` (recomendado por “layout independiente”) vs pages bajo `(shop)` sin importar Header/Footer?
2. **Scope Header:** ¿este ciclo cambia `StoreHeader` Login `href="#"` → `/login` (y Register link si aplica) o queda para otro ticket?
3. **Nombre de feature folder:** `auth-pages` (alineado al slug SDD) vs `auth` (dispara glob `**/features/auth/**` del gate de forma explícita).
4. **Ubicación de compartidos:** ¿PhoneInput/PasswordInput/MarketingPanel/AuthLayout viven en `features/auth-pages/components/` (default Rule of Three) o ya en `src/components/`?
5. **Mecanismo de error forzado:** query (`?error=1`) vs campo en mock vs ambos.
6. **Opt-out prototipo:** ¿DEV declara explícitamente verify = build + asserts (sin Vitest) con frontera sin auth runtime?

---

## Recomendación de ruta SDD (para el orquestador)

| Pregunta | Respuesta |
|---|---|
| ¿Trivial? | **No** — multi-archivo, feature nueva, mocks, lógica UI (carrusel + inputs). |
| ¿Mediana (`explore→spec→apply→verify`)? | **Sí, alcanza.** Layout/composición ya pedidos por DEV; riesgo BAJO; propose/design/tasks **opcionales** (saltar si spec cierra decisiones abiertas). |
| ¿Grande / propose? | No aporta salvo reabrir tokens, deps, o scope de auth real. |
| ¿Plan escalonado legacy? | No. |

**Riesgo declarado: BAJO.**  
**Ruta: mediana** — `explore` (este artefacto) → `spec` (checkpoint + approve; cerrar decisiones abiertas) → `apply` → `verify` (build + asserts; tests opt-out documentado si DEV lo sella).

---

## Runtime declarado

- **Self-hosted** (Dokploy / `next start`), no Vercel por defecto.
- Topology: hosts/jobs/tablas aún “pendiente” (2026-11-28).
- Next 16.4.6 = Active LTS → no eleva riesgo por versión.

---

## Archivos clave (mapa rápido)

| Rol | Ruta |
|---|---|
| Logo | `public/brand/logo.jpeg` |
| Tokens + theme | `src/app/globals.css` |
| Tipografía / metadata | `src/app/layout.tsx` (Sora, PlayNexStore) |
| Layout shop (no chrome) | `src/app/(shop)/layout.tsx` |
| Header con Login `#` | `src/features/shop-home/components/store-header.tsx` |
| Footer (no montar en auth) | `src/features/shop-home/components/store-footer.tsx` |
| Carrusel de referencia | `src/features/shop-home/components/hero-carousel.tsx` |
| Oficio error de form | `src/features/product-detail/components/required-fields-form.tsx` |
| Mocks patrón | `data/shop-home.ts` + `data/shop-home.types.ts` |

---

📚 Referencias cargadas: [constitution-codigo, herramientas-detalle, nextjs-reference/SKILL, nextjs-reference/rol-por-archivo, nextjs-reference/estructura (vía SKILL), nextjs-reference/deploy-runtime (vía SKILL/runtime), nextjs-reference/versiones-seguridad (vía SKILL/LTS), frontend-reference/design-language (conformidad), frontend-layers (adjunto al tocar CSS), database/runtime/topology, specs/_done/shop-home/explore.md (plantilla)]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
