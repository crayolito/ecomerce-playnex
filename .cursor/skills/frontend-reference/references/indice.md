# Índice completo de frontend

> Leer solo si ninguna fila de la tabla de `SKILL.md` alcanza, o si hay duda de frontera con backend. Índice: `../SKILL.md`.

## Estatus de cada referencia — respetá la simetría con la constitución

- **Siempre activas (NO opt-in):** `security.md`, `accessibility.md` (baseline AA). Misma lógica que la sección Seguridad de la constitución: omitirlas no es deuda, es exploit / exclusión de usuarios.
- **Por tipo de tarea (tabla de `SKILL.md`):** `code-standards.md`, `css-responsive.md`, `design-language.md`, `state-data.md`, `error-resilience.md` (nivel proporcional a criticidad del flujo).
- **Cuando la tarea lo dispara:** `performance.md`, `architecture-scale.md`, `dx-tooling.md`, `i18n-seo-pwa.md`.
- **Obligatoria en implementación nueva (constitución → Testing):** `testing.md` — happy path ejecutado; recovery en camino crítico. **OPT-IN:** `observability.md` (logging de seguridad nunca).

| Archivo | Cargar cuando la tarea involucra... |
|---|---|
| `references/code-standards.md` | Escribir/refactorizar componentes, hooks/composables, naming, patrones (Container/Presentational, Facade, Provider), estructura de carpetas |
| `references/css-responsive.md` | CSS, estilos, media/container queries, layouts responsivos, elegir CSS Modules/CSS-in-JS/Tailwind, **copiar un diseño exportado en Tailwind (Stitch)**, mezclar Tailwind + Modules |
| `references/design-language.md` | Cualquier UI visible: pantalla nueva, componente nuevo, rediseño, "que se vea bien". Decisión estética, tokens visuales, estados de interacción, defaults prohibidos — **no** la mecánica del CSS, que vive en `css-responsive.md` |
| `references/state-data.md` | Dónde guardar un dato (local/global/servidor), fetch, React Query/SWR/Pinia, formularios, filtros, paginación, optimistic updates |
| `references/performance.md` | Estrategia de renderizado (CSR/SSR/SSG/ISR), code splitting, lazy loading, bundle, Core Web Vitals (LCP/INP/CLS) |
| `references/accessibility.md` | Cualquier componente interactivo nuevo (botones, modales, forms, navegación), routing SPA — **baseline AA siempre activa** |
| `references/security.md` | HTML dinámico (innerHTML/v-html), tokens en cliente, CSP, scripts de terceros, CORS, formularios — **NO opt-in: aplica siempre** |
| `references/error-resilience.md` | Llamadas de red, submits, Error Boundaries, reintentos, fallback UI — nivel proporcional a criticidad del flujo. **Qué MENSAJE ve el usuario y cómo se mapea `code → texto` NO vive acá** — es contrato transversal: `.cursor/skills/error-contract/SKILL.md` |
| `references/testing.md` | Tests frontend (Testing Trophy, Testing Library, MSW) — **obligatorio en implementación nueva** (constitución → Testing) |
| `references/observability.md` | Error tracking, RUM, source maps, alertas — **solo si el dev lo pidió** (opt-in; enmascarado de Replay no) |
| `references/architecture-scale.md` | Micro-frontends, monorepos, Nx/Turborepo, Module Federation, estructura multi-equipo |
| `references/dx-tooling.md` | ESLint/Prettier, bundler, pre-commit hooks, Storybook, variables de entorno por ambiente |
| `references/i18n-seo-pwa.md` | Internacionalización, meta tags/SEO, cross-browser, Service Workers/PWA, design tokens |
| `references/design-lint.md` | Configurar el token-lint (stylelint/eslint) que hace fallar el build ante literales de color/spacing — **respaldo determinista de `design-language.md`**; cargar si el repo no lo tiene, al configurarlo y en greenfield |
| `references/greenfield-skeleton.md` | Arranque de frontend cuando el proyecto NO tiene UI todavía (estructura inicial, nivel liviano/completo, fuerza modo creación de `design-language.md`) — **solo greenfield**, si ya hay UI se sigue el patrón del repo |

## Fronteras con backend-reference — no dupliques criterio

- **Seguridad**: `backend-reference/references/security.md` = el servidor decide (authz, validación real, secretos). `frontend-reference/references/security.md` = la superficie cliente (XSS, tokens en browser, CSP, SRI). Son complementarias; en una feature full-stack se cargan las dos.
- **Testing**: pirámide clásica sigue siendo válida en backend con dominio pesado; Testing Trophy es el default frontend. No cruces los modelos.
- **API design, errores de negocio, transacciones**: viven en backend-reference. El frontend consume el contrato `{ data } / { error: { code } }` definido ahí — no inventa otro.
- **Comentarios en código**: cross-stack, vive en `.cursor/skills/code-comments/SKILL.md`, no acá.
- **Contrato de errores**: cross-stack, vive en `.cursor/skills/error-contract/SKILL.md`. Tiene dos extremos (el formato que emite el servidor y el mensaje que ve el usuario) — por eso no es de backend ni de frontend. Acá solo queda la MECÁNICA de resiliencia (boundaries, retry, fallback UI).
