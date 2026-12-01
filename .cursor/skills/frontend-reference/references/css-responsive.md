
# CSS y Responsividad

## Scoping — decide esto antes de escribir una sola línea de CSS

Nunca generes CSS global sin aislamiento. Elige según el contexto real del proyecto:
- **CSS Modules**: default razonable si no hay necesidad de theming dinámico en runtime.
- **CSS-in-JS**: solo si el proyecto necesita theming dinámico (dark mode con múltiples temas de cliente, por ejemplo) — tiene costo de runtime salvo extracción estática.
- **Utility-first (Tailwind)**: si el proyecto ya lo usa, prioriza velocidad/consistencia sobre CSS custom, **o la fuente de diseño ya viene en Tailwind** (ver abajo).

No migres de una estrategia a otra sin que exista un requisito real que lo justifique — el costo de migración es alto.

### Quién decide qué: el kit pone las reglas, el proyecto elige la estrategia

- **El kit NO elige** entre Tailwind y CSS Modules: esa elección va en un ADR del proyecto (`templates/adr.md`), con el objetivo escrito ("fidelidad al diseño", "sin dependencias", etc.). Un ADR que prohíbe Tailwind sin nombrar el objetivo es incompleto.
- Si cambia el objetivo, el ADR viejo no se edita: se escribe uno nuevo y el viejo pasa a `superseded by`.

### La fuente de diseño viene en Tailwind (Stitch, v0, exports de Figma a Tailwind)

- **Objetivo = fidelidad visual → Tailwind local.** Traducir cada clase a CSS Modules a mano es donde se pierde el parecido; con Tailwind instalado las clases se copian.
- Si el export trae su config inline (`tailwind.config = {...}` en el `<head>`) o valores arbitrarios (`bg-[#0b1220]`): esos colores, fuentes y radios se pasan al bloque `@theme` del CSS global. NO se desactiva `no-arbitrary-value` (`design-lint.md`) para que el copy pase.
- **Objetivo = sin dependencias nuevas** y el proyecto ya usa CSS Modules → CSS Modules, aceptando por escrito en el ADR que la fidelidad al export baja.

### Reglas universales (aplican siempre, cualquier proyecto)

- **Nunca Tailwind por CDN** (`cdn.tailwindcss.com`, "Play CDN") fuera de una demo desechable: depende de la red, agrega un script externo que complica la CSP, no da build reproducible y compila en el navegador. Tailwind se instala y corre en el build (en Next: `tailwindcss` + `@tailwindcss/postcss`). El gate lo marca.
- **Una sola fuente de tokens.** En Tailwind v4 el `@theme` ES la fuente: genera las variables CSS (`--color-*`, `--font-*`, `--radius-*`). Nada de definir el mismo color en `@theme` y otra vez en `:root` o en un module.
- **Mezclar Tailwind + CSS Modules, si hace falta:** Tailwind para layout, espaciado, responsive, grid/flex y estados simples; CSS Modules para lo que Tailwind expresa mal (animaciones propias, SVG, selectores complejos). Dentro de los `.module.css`: **solo `var(--token)`, nunca `@apply` ni `@reference`** — la doc oficial de Tailwind desaconseja mezclarlos si se puede evitar, y con variables Tailwind ni procesa esos archivos (build más rápido; hay reportes de builds lentos y sin memoria con `@apply` + `@reference`).
- Una misma regla visual vive en UN lado: si el padding está en la clase Tailwind, no se repite en el module.
- Sin estilos inline (`style={{...}}`) salvo valores dinámicos calculados en runtime.

## Especificidad

Mantén selectores planos (clases, no IDs ni anidamiento profundo). Si necesitas `!important`, es señal de que la cascada ya se rompió antes — resuelve la causa, no agregues otro `!important` encima. BEM (`.block__element--modifier`) genera especificidad uniforme si el proyecto usa CSS plano.

## Responsividad — reglas obligatorias

- **Mobile-first siempre**: escribe el CSS base para el viewport más pequeño, añade complejidad hacia arriba con `min-width`. Nunca desktop-first con `max-width` como parche.
- **Unidades**: `rem`/`em` en tipografía y espaciado (respeta zoom/accesibilidad del usuario). `%`/`vw`/`vh` para layout que debe adaptarse al viewport. `px` solo para detalles que no deben escalar (bordes de 1px).
- **Container Queries**: úsalas cuando un componente deba responder al tamaño de *su contenedor*, no del viewport (ej. una card que vive en sidebar angosto y en grid ancho). No resuelvas esto con JS (`ResizeObserver` + estado) si Container Queries ya lo resuelve nativamente — es reinventar la rueda con peor performance.
- **Imágenes responsivas**: usa `srcset`/`sizes` o `<picture>` con `source` por breakpoint. Nunca sirvas la misma imagen a móvil y desktop.
- **Layout**: Flexbox para 1D, Grid para 2D. Si ves floats o tablas para layout, es código legado — corrígelo.

## Accesibilidad dentro de CSS — no opcional

- Touch targets: WCAG 2.2 exige 24x24 CSS pixels como mínimo AA (criterio 2.5.8, con excepción de espaciado). 44x44px es AAA (2.5.5) y la referencia práctica de Apple HIG — apunta a 44px en controles primarios de uso frecuente, cumple 24px como piso en todo lo demás.
- Contraste mínimo 4.5:1 para texto normal, 3:1 para texto grande (AA) — verifícalo, no lo asumas a ojo.
- Respeta siempre `prefers-reduced-motion` en cualquier animación que generes.
- Incluye `<meta name="viewport" content="width=device-width, initial-scale=1">` en cualquier documento HTML nuevo.

## Cuándo NO aplicar esto — evita sobre-ingeniería

- No migres un proyecto estable de CSS Modules a CSS-in-JS solo por costumbre si no hay necesidad real de theming dinámico.
- No implementes Container Queries en componentes que nunca cambiarán de contenedor — es complejidad sin beneficio si el componente vive en un solo contexto de layout.
- No generes `srcset` con 6 variantes de tamaño para una imagen decorativa de bajo peso — resérvalo para imágenes hero/LCP.

## Checklist antes de entregar CSS

- [ ] El CSS tiene scoping real (Modules/CSS-in-JS/utility), no global sin aislamiento
- [ ] La estrategia (Tailwind / Modules / mezcla) está en un ADR con su objetivo; sin Tailwind por CDN; tokens solo en `@theme` (o en un único `:root` si no hay Tailwind)
- [ ] Si se mezcla: los `.module.css` usan `var(--token)`, sin `@apply`/`@reference`
- [ ] Está escrito mobile-first, no desktop-first con parches
- [ ] Usa unidades relativas en tipografía/espaciado
- [ ] Los targets interactivos cumplen mínimo 24x24px (idealmente 44px en controles primarios)
- [ ] El contraste cumple AA
- [ ] Las imágenes usan `srcset`/`picture` si son responsivas al viewport
