# Lenguaje visual — modo creación

> Leer SOLO en modo creación (sin UI previa, o el dev pidió una dirección visual nueva), siempre JUNTO con `design-language.md`: ahí están superficie, defaults prohibidos, interacción, iconos y checklist.

## Modo creación — cuatro decisiones antes del código

Escribilas y mostralas al dev antes de implementar. Son parte de el documento ODD cuando la feature toca UI.

1. **Color** — 4 a 6 valores nombrados con su rol (fondo, superficie, texto, acento, borde). No una paleta genérica: derivada del dominio del producto.
2. **Tipografía** — al menos dos roles (display y cuerpo; utilitaria si hay datos densos), con escala y pesos explícitos.
3. **Layout** — una frase describiendo la estructura y por qué esa y no la obvia.
4. **Elemento signature** — la única cosa por la que esta pantalla se recuerda. Uno solo. Todo lo demás queda disciplinado alrededor.

### Menú de direcciones — elegí UNA y ejecutala completa

La dirección se deriva del dominio del producto y su audiencia, no del gusto del agente. Sin medias tintas: comprometerse a una y ejecutarla a fondo.

- **Brutally Minimal** — monocromo, blanco extremo, tipografía escasa.
- **Editorial/Magazine** — grilla fuerte, titulares bold, jerarquía limpia.
- **Luxury/Refined** — acentos oro/oscuro, serif, espaciado generoso.
- **Playful** — bordes redondeados, pasteles vivos, animación con rebote.
- **Brutalist/Raw** — monospace, contrastes duros, industrial.
- **Retro-Futurista** — cromo, acentos neón.
- **Maximalist** — superposición, densidad, mezcla de patrones.

### Craft positivo — los recursos no son pecado; el reflejo lo es

- Maximalismo audaz y minimalismo refinado funcionan igual: la clave es **intencionalidad, no intensidad**.
- Colores dominantes con acentos filosos superan a paletas tímidas distribuidas parejo.
- La tipografía carga la personalidad de la página: display con carácter + body refinada; el tratamiento tipográfico es parte memorable del diseño, no vehículo neutro.
- Textura, profundidad y detalle de fondo se PERMITEN cuando sirven a la dirección elegida — la lista de prohibidos frena el reflejo, no el recurso justificado.
- **Un riesgo estético justificable por pantalla.** Cero riesgos = default disfrazado.

**Autocrítica obligatoria antes de codear:** releé las cuatro decisiones y preguntate si son las que habrías producido para *cualquier* pantalla del mismo tipo. Si sí, esa decisión es un default disfrazado — cambiala y decí qué cambiaste y por qué. Recién ahí escribís código, siguiendo el plan al pie de la letra.
