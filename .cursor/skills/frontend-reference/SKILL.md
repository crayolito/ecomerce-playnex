---
name: frontend-reference
description: "Trigger: componentes, pantallas, estilos, CSS, responsive, formularios, estado, fetch en cliente, accesibilidad, performance, SEO, tests de UI. Criterio de frontend agnóstico de framework y qué referencia leer."
license: Apache-2.0
metadata:
  author: kit
  version: "2.0"
---

# Referencias de frontend (divulgación progresiva)

Este skill NO define proceso (eso está en `odd-kit.mdc`) ni reglas base (eso está en `constitution.mdc`, siempre activa, y `frontend-layers.mdc`, que se activa al tocar archivos de UI).
Solo guarda el criterio detallado. Cargá SOLO la referencia que la tarea necesita — nunca todas juntas.

> Regla en todas (igual que backend): si el proyecto ya tiene un ejemplo del mismo patrón, seguí ESE, no el de la referencia.
> Framework-agnóstico: donde una referencia dice `useEffect`/`v-html`/`Error Boundary`, aplicá el equivalente del framework del proyecto. El criterio no cambia.
> **Fuente única de verdad:** el criterio vive ACÁ (en las referencias). `frontend-layers.mdc` solo resume y apunta. Ante contradicción, la referencia manda.

## Decision Gates

Lectura OBLIGATORIA antes de escribir, solo de las filas que apliquen y en un solo lote. Rutas en `references/`.

| La tarea... | Leé |
|---|---|
| **Cualquier código de UI (siempre, NO opt-in)**, también un ajuste chico o una propuesta sin escribir código | `security.md` + `accessibility.md`, ADEMÁS de las filas de abajo |
| Cambia aspecto, estilo o layout de UI existente | `security.md` + `accessibility.md` + `design-language.md` + `css-responsive.md` |
| Pantalla o componente visual nuevo | `security.md` + `accessibility.md` + `design-language.md` + `css-responsive.md` + `code-standards.md` |
| Sin UI previa o dirección visual nueva | lo anterior + `design-creation.md`; proyecto sin front: + `greenfield-skeleton.md` |
| Lógica de componente, hook, refactor, naming | `code-standards.md` |
| Datos, listas, filtros, paginación, formularios, estado | `state-data.md` |
| Llamada de red, submit, reintento, fallback | `error-resilience.md` + `.cursor/skills/error-contract/SKILL.md` |
| Implementación nueva o cambio de comportamiento | `testing.md` (obligatoria) |
| Render, bundle, Core Web Vitals | `performance.md` |
| i18n, SEO, PWA | `i18n-seo-pwa.md` |
| Token-lint ausente o a configurar | `design-lint.md` |
| Lint, bundler, Storybook, env | `dx-tooling.md` |
| Monorepo, micro-frontends | `architecture-scale.md` |
| El dev pidió observabilidad (opt-in) | `observability.md` |
| Ninguna fila alcanza | `indice.md` |
