# Esqueleto greenfield — estructura inicial de FRONTEND para proyecto sin UI

> Cargar SOLO cuando la feature toca frontend y el proyecto NO tiene UI todavía
> (no hay archivos que disparen los globs de `frontend-layers.mdc`).
> Si YA hay UI → NO cargar esto: se sigue el patrón del repo (constitución → "Código existente")
> y `design-language.md` entra en modo CONFORMIDAD, no creación.
> En greenfield no hay nada que explorar: la elección sale de la ENTREVISTA de abajo.

## Por qué existe

El gate visual y las reglas de front (`frontend-layers.mdc`) se activan por **glob sobre archivos de UI existentes**. En un repo sin front, esos globs nunca matchean → el piso de oficio no se aplicaría justo cuando más importa (la primera pantalla marca el tono de todo lo que viene). Este skeleton es el punto de aplicación en greenfield: define la estructura mínima Y fuerza el modo CREACIÓN de `design-language.md` antes de escribir la primera línea de UI.

## 🔔 Entrevista de arranque (checkpoint — preguntar, no asumir)

Antes de crear una sola carpeta:

1. ¿**Framework**? (React/Next, Vue/Nuxt, Angular, Svelte). Si hay backend Nest → probable monorepo; si el dev no tiene preferencia, recomendá según el resto del stack, no por gusto.
2. ¿**Superficie**? ¿Es MARCA (landing/marketing/onboarding) o PRODUCTO (dashboard/admin/checkout)? Definen reglas contradictorias en `design-language.md` — hay que declararlo.
3. ¿**Cuántas vistas con datos del backend** esperás, y alguna colección que crece (productos, usuarios, órdenes)? Decide si nace con capa de datos server-state desde el día 1.
4. ¿**Una app o multi-equipo / multi-app**? Decide organización en disco (no micro-frontends sin señal real — constitución → anti-sobreingeniería).

Con 2 y 3 se elige el NIVEL. Con 4 la ORGANIZACIÓN. Ejes independientes.

## EJE 1 — Nivel de ceremonia

**Ante la duda, LIVIANO.** Subir capas después es barato; desarmar capas vacías no. Más carpetas NO es más profesional. El disparador es la complejidad real de estado/datos, nunca el número de pantallas.

| Señal | Liviano | Completo |
|---|---|---|
| Vistas con datos del backend | pocas, mayormente estáticas | muchas, con colecciones que crecen |
| Server-state (fetch, cache, paginación) | trivial o casi nulo | central, con librería especializada |
| Estado global (sesión, tema, permisos) | mínimo | real, compartido entre features |
| Equipo / vida esperada | 1 persona, corta | varios, larga |

### Nivel LIVIANO (default) — landing, MVP, app chica

```
src/
  components/        # presentación (props → render → eventos), cero fetch adentro
  pages/ (o app/)    # rutas
  lib/               # helpers, cliente HTTP en UN lugar (nadie más lo importa directo)
  styles/
    tokens.css       # FUENTE ÚNICA de tokens (o @theme del utility framework). Nadie redefine un valor.
```

- Server-state con librería (React Query/SWR/Pinia/etc.) apenas haya UNA colección que crece — no lo reimplementes a mano en un store.
- Nada de estado global hasta que haya un dato realmente compartido (sesión, tema). Rule of Three antes de abstraer.

### Nivel COMPLETO — producto con varias features y datos pesados

```
src/
  features/<feature>/
    ui/              # componentes de presentación de la feature
    hooks/           # estado/orquestación (composables)
    data/            # facade de acceso a datos (fetch, queries) — el único que habla con el cliente HTTP
  shared/
    ui/              # primitivas transversales (Button, Card, Modal) — se EXTIENDEN, no se recrean
    lib/             # cliente HTTP, config
  styles/
    tokens.css       # FUENTE ÚNICA de tokens
  app/ (o router)    # composición de rutas
```

- Presentación / estado / datos separados por defecto (espejo de las capas del backend). Un componente nunca importa el cliente HTTP directo → pasa por `data/` (Facade).
- Componentes de datos nacen con paginación/scroll + búsqueda server-side con debounce + estados loading/vacío/error, aunque hoy la colección tenga 4 ítems (constitución → Frontend).

## EJE 2 — Organización

- **Una app, un equipo:** monolito de front, organización por feature (Completo) o por tipo (Liviano). Suficiente.
- **Monorepo con backend (ej. Nest + Angular):** apps separadas bajo `apps/`, paquetes compartidos bajo `packages/`. Tooling (Nx/Turborepo) SOLO si hay señal real de escala/multi-equipo — no por default (`architecture-scale.md`).
- **Micro-frontends / Module Federation:** NUNCA por iniciativa. Solo si el dev lo pide con una razón organizacional concreta (equipos que despliegan por separado).

## Innegociable desde la primera pantalla (no esperan a "cuando crezca")

- **`tokens.css` (o `@theme`) existe ANTES del primer componente.** Cero literales de color/spacing/radius/sombra/tipografía en el código. Configurá el token-lint (`design-lint.md`) en el arranque: es más barato prevenir el literal que cazarlo después.
- **`design-language.md` + `design-creation.md` (modo CREACIÓN):** las cuatro decisiones (color, tipografía, layout, elemento signature) + la superficie (marca vs producto) escritas y aprobadas en checkpoint ANTES de codear. Sin UI previa, esto no es opcional: es lo que evita el output genérico reconocible como IA.
- **Seguridad frontend y accesibilidad AA** (constitución → Frontend): activas desde el día 1, no se agregan al final.
- **Testing Trophy** desde la primera feature con lógica (constitución → Testing, misma escala que backend).

> Trazabilidad: al terminar el skeleton, cerrá con `📚 Referencias cargadas: [greenfield-skeleton, design-language, ...]` y dejá en el documento ODD el nivel + organización + superficie elegidos, para que la verificación (skill `verificacion`) pueda chequear contra eso.
