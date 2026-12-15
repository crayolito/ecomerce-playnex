
# Lenguaje visual y anti-defaults

> Esta referencia cubre la DECISIÓN estética (qué se ve y por qué). La MECÁNICA del CSS (scoping, mobile-first, unidades, container queries) vive en `css-responsive.md` y no se duplica acá. Contraste, foco visible y touch targets son piso de `accessibility.md`, no criterio de diseño.
> Regla general del skill: si el proyecto ya tiene un ejemplo del mismo patrón, seguí ESE. Acá esa regla es especialmente fuerte — ver Modo conformidad elevada.

## Por qué existe esta referencia

Un modelo sin dirección explícita converge al promedio de su corpus de entrenamiento. Ese promedio tiene forma reconocible y el usuario final la identifica como "hecho por IA". No es un problema de gusto: es el mismo mecanismo por el que el agente inventa un patrón nuevo cuando el proyecto ya tiene uno. La respuesta es la misma que en el resto de la constitución — decisión explícita, no default.

## Modo — decidilo ANTES de escribir una línea de UI

**Conformidad elevada (default).** El proyecto ya tiene UI escrita. Aplica la regla de la constitución "Código existente — respetá, no mejores por iniciativa" sobre la IDENTIDAD — pero el oficio aplica siempre. Tokens, componentes y tipografías existentes son ley; dentro de ellos, se exige:

- **Jerarquía real** con la escala existente: contraste de tamaño/peso entre niveles, no todo igual.
- **Ritmo de spacing** con los tokens existentes: agrupar lo relacionado, airear lo que no. Spacing uniforme en todo es uno de los tells más fuertes de output generado — y se arregla sin crear un solo token.
- **Los 5 estados de interacción** completos y con propósito (ver sección Interacción).
- **Un momento de motion orquestado** con los tokens del proyecto; `prefers-reduced-motion` respetado.
- **Terminación**: alineación óptica, truncados resueltos, empty states y loading diseñados, sin saltos de layout.
- **Límite:** si elevar exige un token nuevo o cambiar identidad → regla del pedido incompleto: pará y proponé. Si la identidad misma es el problema, eso es modo creación con aprobación explícita del dev — nunca por iniciativa.

- Antes de crear un componente visual, buscá el equivalente existente (`codegraph_explore` si hay grafo, si no grep por el nombre de la primitiva: `Button`, `Card`, `Modal`).
- Extender > envolver > crear. Crear un componente visual nuevo cuando ya existe uno del mismo rol es deuda visual, no velocidad.
- **Cero literales de color, spacing, radius, sombra o familia tipográfica.** Solo tokens ya definidos.
- **Si el diseño requiere un valor que no existe como token → regla del pedido incompleto: PARÁ y avisá.** No inventes el token, no aproximes al más cercano, no metas el literal "por ahora". Proponé el token, su nombre y dónde iría, y esperá.

**Creación.** No hay UI previa, o el dev pidió explícitamente una dirección visual nueva. Solo entonces se decide estética.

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

### Superficie de marca ≠ superficie de producto (reglas contradictorias)

- **Marca** (landing, marketing, onboarding): la dirección estética manda; personalidad alta, densidad baja. El riesgo estético vive acá.
- **Producto** (dashboard, admin, checkout, formularios): legibilidad y eficiencia mandan; la dirección aparece en dosis (acentos, títulos, motion contenido), nunca compitiendo con los datos o la tarea.
- Declarar cuál es la superficie es parte de las decisiones previas al código.

**Autocrítica obligatoria antes de codear:** releé las cuatro decisiones y preguntate si son las que habrías producido para *cualquier* pantalla del mismo tipo. Si sí, esa decisión es un default disfrazado — cambiala y decí qué cambiaste y por qué. Recién ahí escribís código, siguiendo el plan al pie de la letra.

## Defaults prohibidos — la lista

Ninguno de estos se usa por reflejo. Se usan solo si el dev los pidió, o si podés justificar por qué ESTE contenido los necesita:

- Franja de borde de color de 3–4px a un lado de una card (el tell más reconocible).
- Card con radius grande + sombra difusa + padding uniforme, sin tocar.
- Exactamente tres cards en fila con icono + título + dos líneas.
- Cards anidadas dentro de cards; todo bloque encajonado.
- Gradiente azul→violeta, glassmorphism, glow neón sobre fondo oscuro.
- Inter, Poppins, Space Grotesk o Geist elegidas por default.
- Hero centrado con badge encima del H1; fila de stats; secuencia "01 · 02 · 03" cuando el contenido no es una secuencia real.
- Modo oscuro como default sin que nadie lo haya pedido.
- Una palabra en serif itálica dentro de una página sans; etiquetas en mayúsculas por todos lados; monoespaciada decorativa.
- Emoji o glifo unicode haciendo de icono; dos familias de iconos mezcladas en una pantalla; un icono metido solo para rellenar espacio.
- Los tres clusters de "output IA" del momento, usados por reflejo: (a) fondo crema (~#F4F1EA) + serif display de alto contraste + acento terracota (~#D97757 — que además es el acento de la interfaz de Claude, así que sobre un brief ajeno lee como tell); (b) fondo casi-negro con un único acento ácido/vermellón; (c) broadsheet con reglas hairline, radius 0 y columnas densas tipo diario. Los tres son legítimos si el brief los pide; default disfrazado si nadie los pidió.
- `transition: all` (listá la propiedad); la curva de easing nativa del navegador como default en vez de una con carácter.

**Numeración, eyebrows, divisores y etiquetas son información, no decoración.** Solo si codifican algo verdadero del contenido.

## Interacción — es decisión, no reflejo

- Hover, focus, active, disabled y loading se definen juntos, en el mismo momento, con el token que les corresponde. Un hover que solo cambia opacidad o levanta la card es el default; elegí qué comunica el estado.
- El foco visible es piso de accesibilidad (`accessibility.md`), no un estilo negociable.
- Animación: solo donde sirve al contenido. Movimiento disperso en cada elemento es una de las señales más fuertes de output generado. Un momento orquestado > seis efectos sueltos. `prefers-reduced-motion` siempre respetado.
- Preferí animación CSS para transiciones predeterminadas (corre fuera del main thread); JS solo para lo dinámico o interrumpible.
- **La frecuencia decide si algo anima.** Acción de teclado o de alta frecuencia (paleta de comandos, toggles que el usuario dispara 100+/día) → sin animación, se siente lenta. Reservá el movimiento para lo ocasional (modal, drawer, toast) y el deleite para lo raro/primera vez.
- **Números, no intuición.** Press 100–160ms · tooltip/popover 125–200ms · dropdown/select 150–250ms · modal/drawer 200–500ms. UI por debajo de 300ms como regla.
- **Easing con carácter, no el nativo (que es flojo).** Enter/exit → ease-out fuerte `cubic-bezier(0.23, 1, 0.32, 1)`. Movimiento/morph en pantalla → ease-in-out fuerte `cubic-bezier(0.77, 0, 0.175, 1)`. Nunca `ease-in` en UI: arranca lento, se siente lento justo cuando el usuario está mirando. Un popover escala desde su trigger (`transform-origin` en el disparador); un modal queda centrado.

## Iconos — sistema, no relleno

El default del modelo con iconos es el tell que nombraste: emoji o glifo suelto, tamaños dispares, puestos donde sobra hueco. Un icono es una pieza del sistema visual, no decoración de emergencia.

- **Un icono entra solo cuando agrega significado que el texto solo no da.** Icono "para que no se vea vacío" = ruido; sacalo antes de entregar.
- **De una librería real** (Lucide, Phosphor, Radix, Heroicons — la que el proyecto ya use) o SVG propio dibujado. **Nunca emoji ni glifo unicode como icono.**
- **Un solo set por pantalla**: mismo stroke width, misma métrica óptica, mismo peso. Mezclar un set relleno con uno lineal rompe la unidad aunque cada uno esté bien por separado.
- **Alineación óptica, no bounding box**: el icono se alinea al texto por su centro óptico. Tamaño ligado a la escala tipográfica del label (no un `px` suelto).
- **Color desde token.** Junto a texto, hereda el color del texto; solo codifica estado (éxito/error/warning) con el token de estado correspondiente — nunca un color nuevo.
- **Si el proyecto no tiene set de iconos definido y la pantalla los necesita → regla del pedido incompleto: PARÁ, proponé la librería y esperá.** No metas emojis "por ahora".

## Piso de oficio — se verifica en el resultado construido, no en la intención

Estas son las reflejos que ningún linter atrapa y que separan "se ensambló" de "se construyó". Chequealos sobre la pantalla renderizada, no sobre el plan.

- **Superficies del navegador.** Lo que no dibujaste igual carga el diseño: selección de texto, caret, scrollbar, focus ring, offset del subrayado, y los numerales de datos tabulares (`font-variant-numeric: tabular-nums`). Todo eso sale con el default del navegador y no pertenece a ningún sistema. Tematizalo desde los tokens. Es la señal más barata de oficio y la que el modelo más saltea.
- **Profundidad real.** Una sombra lleva offset + blur suave. Un halo de color sin offset es decoración disfrazada de profundidad.
- **Texto secundario sobre color.** Se tinta desde ese mismo tono, nunca gris plano encima de una superficie de color. (El contraste mínimo es piso de `accessibility.md`, no se re-decide acá.)
- **Terminación.** Corré la copia real en cada breakpoint y arreglá lo que desborda; truncados resueltos; empty y loading diseñados, no en blanco; cero saltos de layout.

## Fuente única de tokens

Los tokens viven en UN archivo del repo (variables CSS, o el `@theme`/config del utility framework que el proyecto ya use). Ningún componente redefine un valor.

**Cuándo escalar a formato neutral (DTCG JSON + Style Dictionary):** solo si existe un segundo consumidor real — app nativa, segunda marca, sincronización con herramienta de diseño. Con un solo producto web, variables CSS resuelven lo mismo con menos costo (mismo criterio que la sección de anti-sobreingeniería de `i18n-seo-pwa.md`).

## Cuándo NO aplicar esto — evita sobre-ingeniería

- No abras el modo creación en una feature que se inserta en pantallas existentes. Ahí aplica conformidad elevada: identidad intocable, oficio (jerarquía, ritmo, estados, motion, terminación) siempre.
- No propongas un rediseño porque la UI actual te parece fea. El disparador de refactor es el costo, no la fealdad (constitución).
- No construyas capa de tokens neutral, ni pipeline de build de tokens, para un producto de un solo equipo y una sola plataforma.
- No apliques la lista de prohibidos contra el sistema visual YA establecido del proyecto: si el proyecto usa esas cards, se usan. La lista frena defaults nuevos, no reescribe lo que existe.

## Checklist antes de entregar UI

- [ ] Declaré el modo (conformidad elevada / creación) y la superficie (marca / producto) y actué en consecuencia
- [ ] Busqué el componente existente antes de crear uno nuevo
- [ ] Cero literales visuales: todo sale de tokens
- [ ] Si faltó un token, paré y avisé en vez de inventarlo
- [ ] Si fue modo creación: dirección elegida del menú + cuatro decisiones escritas y auto-criticadas + un riesgo estético justificado
- [ ] Si fue conformidad elevada: jerarquía, ritmo de spacing, estados, motion y terminación revisados con los tokens existentes
- [ ] Ningún ítem de la lista de prohibidos entró por reflejo
- [ ] Los cinco estados de interacción están definidos, no solo el default y el hover
- [ ] Iconos: un solo set real, mismo stroke/peso, alineación óptica, color desde token; cero emoji/unicode haciendo de icono, cero icono de relleno
- [ ] Superficies del navegador tematizadas: selección, caret, scrollbar, focus ring, `tabular-nums` en datos
- [ ] Sombra = offset + blur; ningún halo de color pasando por profundidad
- [ ] Motion con números: UI < 300ms, curva con carácter (no la nativa), sin `transition: all`, y solo donde la frecuencia lo justifica
