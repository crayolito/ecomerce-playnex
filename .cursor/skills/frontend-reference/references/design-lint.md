# Token-lint — el respaldo determinista del Lenguaje visual

> `design-language.md` define el criterio; ESTA referencia lo hace **ejecutable**.
> Sin esto, "cero literales de color/spacing" es una regla de agente y se desliza bajo presión de output
> (el propio la verificación (skill `verificacion`) lo dice: la regla de agente no garantiza el 100% — el respaldo es la herramienta).
> Con esto, un `#hex` o `13px` suelto **falla el build**: no es opinión, no puede pasar.

## Qué se enforza (invariante universal, agnóstico de framework)

De `design-language.md`: **cero literales de color, spacing, radius, sombra o familia tipográfica en el código; todo sale de la fuente única de tokens.** Ese es el invariante que se puede verificar con herramienta. Lo estético-de-juicio (jerarquía, ritmo, elemento signature) NO es automatizable y sigue en el gate manual de la verificación (skill `verificacion`).

## Elegí la superficie según tu stack (una, o ambas)

La fuente de tokens puede ser variables CSS **o** el `@theme`/config del utility framework. La herramienta cambia según dónde viven los estilos:

### A) Estilos en archivos CSS/SCSS o CSS-in-JS con CSS real → **stylelint**

`.stylelintrc.json` base (adaptá los nombres de tus tokens):

```json
{
  "rules": {
    "color-no-hex": true,
    "declaration-property-value-disallowed-list": {
      "/^color|^background|^border|^box-shadow|^fill|^stroke/": ["/rgb\\(/", "/rgba\\(/", "/hsl\\(/", "/^#/"],
      "/^margin|^padding|^gap|^top|^right|^bottom|^left|^inset/": ["/^\\d+px$/", "/^\\d+rem$/"],
      "/font-family/": ["/[A-Za-z]/"]
    },
    "declaration-property-value-allowed-list": {
      "/color|background|border-color|box-shadow|padding|margin|gap|border-radius|font-family/": ["/var\\(--/", "/^(inherit|currentColor|transparent|none|0|auto)$/"]
    }
  }
}
```

> El allowed-list es el que muerde: obliga a que esas propiedades salgan de `var(--token)` (o valores neutros permitidos). Si usás SCSS con `$vars` en vez de CSS custom props, cambiá `var\\(--` por tu prefijo (`\\$`).

### B) Estilos como clases utility en el markup (Tailwind y similares) → **eslint**

stylelint no ve las clases en el JSX/template. Para bloquear valores arbitrarios (`bg-[#fff]`, `p-[13px]`, `text-[15px]`) usá `eslint-plugin-tailwindcss` o `eslint-plugin-readable-tailwind` con la regla que prohíbe arbitrary values:

```json
{ "rules": { "tailwindcss/no-arbitrary-value": "error" } }
```

> El valor arbitrario `[...]` ES el literal disfrazado en Tailwind: es exactamente lo que `design-language.md` prohíbe. Forzarlo a que use el `@theme` es el mismo invariante.
>
> Export de diseño en Tailwind (Stitch y similares) lleno de `[...]`: la salida correcta es pasar esos valores al `@theme` y reemplazarlos por la clase del token, no apagar esta regla (`css-responsive.md` → "La fuente de diseño viene en Tailwind").

## Cómo se conecta con el pipeline

- **la verificación (skill `verificacion`) → Gates deterministas:** corre este lint junto a tests/typecheck/lint. Rojo = ❌ antes de opinar. (Ya referenciado en verify.)
- **la verificación (skill `verificacion`) → Frontend §6 (Lenguaje visual):** el token-lint es el chequeo automático de "cero literales"; el resto del §6 (5 estados, superficies del navegador, defaults prohibidos, motion) sigue siendo inspección manual.
- **Greenfield:** configurá el lint en el arranque (`greenfield-skeleton.md`) — prevenir el literal es más barato que cazarlo después.

## Límites — no sobre-enforzar

- No prohíbas `0`, `auto`, `inherit`, `currentColor`, `transparent`, `none`: son neutros, no literales de diseño.
- No metas el lint en un pipeline de tokens multiplataforma para un producto de un equipo (constitución → anti-sobreingeniería). Un `.stylelintrc` de 20 líneas alcanza.
- Si el repo aún NO lo tiene, la verificación (skill `verificacion`) lo recomienda UNA vez sin bloquear por herramienta ausente — pero anotalo como deuda: mientras no esté, el piso visual es opinión.

## Primitivos sin default seguro — el bug de "Button sin variant = filas azules"

Un `<Button>` cuyo `variant` por defecto es `primary` (azul) pinta de azul toda superficie que debía ser neutra cuando se lo usa sin `variant`. Un swap masivo `<button>`→`<Button>` sin poner variant = filas/cabeceras azules ilegibles. El token-lint NO caza esto (no hay literal). Se ataca en dos capas:

### Capa 1 (la que mata el bug) — `variant` REQUERIDO en el tipo, sin default

```ts
// ❌ antes: variant opcional con default azul → <Button>Guardar</Button> compila y sale azul
type ButtonProps = { variant?: 'primary' | 'ghost' | 'secondary' | 'danger' }

// ✅ ahora: variant obligatorio → <Button> sin variant NO COMPILA
type ButtonProps = { variant: 'primary' | 'ghost' | 'secondary' | 'danger' /* sin ? y sin default */ }
```

Convierte "filas azules horribles" en "rojo de typecheck". Es el control de mayor leverage y vive en el componente, no en `.cursor`.

### Capa 2 (red extra, por si el tipo es permisivo) — eslint

```json
{ "rules": { "no-restricted-syntax": ["error", {
  "selector": "JSXOpeningElement[name.name='Button']:not(:has(JSXAttribute[name.name='variant']))",
  "message": "<Button> sin variant: define el estado visual explícito (ghost para superficies neutras). El default azul pinta filas que deben ser neutras."
}]}}
```

> Regla general: **cualquier primitivo cuyo default no sea neutro** (Button, Badge, Tag, Chip) lleva su prop discriminante como REQUERIDA. Un default silencioso que se propaga en un barrido masivo es exactamente cómo nace "todo del mismo color".

### Swap de primitivo — proceso, no solo lint

- Reemplazar un primitivo (`<button>`→`<Button>`, un componente por otro) en varias pantallas es **big-bang de alto blast-radius** → va TRANCHED: una pantalla por commit, con la verificación (skill `verificacion`) en cada una. Nunca todas de un saque (constitución → Riesgo ≠ tamaño).
- Al migrar una pantalla, **compará contra una hermana ya correcta** (mismo rol en otra vista): si admin/tickets quedó con `<button>` neutro, seller/tickets no puede salir azul. Vistas hermanas hacen lo mismo → se ven igual.
