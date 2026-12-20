# Dirección de arte — PlayNexStore (tienda cliente)

> Rediseño visual completo de la tienda. Paleta y tipografía Sora sin cambios.
> Base: `docs/auditoria-ui/INFORME.md` + capturas. Este documento reemplaza las decisiones decorativas de la auditoría (aurora, blur, glow) por un sistema propio.

## 1. Concepto: "tienda nocturna"

La tienda es un estante nocturno de tarjetas físicas: fondo navy plano (`#0B0F19`), arte real del juego a sangre, y **brand `#000295` solo como bloque sólido grande con texto blanco**. La marca no es un acento: es un mueble.

- **Fondo:** navy plano en toda la página, sin gradientes radiales ni aurora decorativa. Única excepción visual: la imagen real del juego (portada/hero) y el patrón de tarjetas.
- **Brand `#000295`:** exclusivamente en bloques sólidos de gran área — banda del hero, cabecera de categoría, franja de confianza, paquete o método de pago seleccionado. Texto blanco encima. **Nunca** como texto, borde fino, ícono ni fondo de botón secundario.
- **Nada de glow:** sin `box-shadow` de color, sin `text-shadow`, sin halo ni radios de luz. Las 3 elevaciones son neutras (`rgba(0,0,0,…)`).
- **Nada de backdrop-blur:** header, barras fijas y paneles son opacos con borde.
- **Por qué no sirve para cualquier tienda:** el navy profundo + brand casi negro-azul `#000295` + arte a sangre es específico de un catálogo gamer digital (gift cards y recargas). En una tienda de ropa el bloque brand como mueble no tendría sentido; acá reemplaza al catálogo físico ausente.

## 2. Matriz de color

| Token | Hex | Uso permitido | Prohibido |
|---|---|---|---|
| `brand` | `#000295` | Bloques sólidos grandes con texto blanco: banda hero, cabecera de categoría, franja de confianza, selección (paquete/método), bloque de auth | Texto, borde fino, ícono, fondo de card chica, foco |
| `bg` | `#0B0F19` | Fondo de página | — |
| `surface` | `#151c2b` | Paneles, cards, inputs, headers de tabla | — |
| `text` | `#FFFFFF` | Texto principal, títulos, precios | — |
| `muted` | `#94aeb8` | Metadatos, categoría, ayudas, captions | Títulos, precios |
| `action` | `#2563EB` | **Solo** fondo del CTA primario (1 por vista) y outline de foco | Links, errores, badges, íconos |
| `action-text` | `#2782f1` | **Solo** links de texto sobre `bg`/`surface` | Botones, errores |
| `danger` | `#f87171` | Errores de campo, alertas destructivas, acción danger | — |
| `success` | `#34d399` | Estados reales confirmados (entregado, pago ok) | Decoración |
| `warning` | `#fbbf24` | Estados que requieren atención real (pendiente, stock bajo) | Decoración |

### Contrastes (WCAG 2.1, calculados sobre los hex)

| Combinación | Ratio | AA normal (4.5) | AA grande (3.0) |
|---|---|---|---|
| `text` sobre `brand` `#000295` | **14.56:1** | ✅ | ✅ |
| `text` sobre `bg` `#0B0F19` | **18.71:1** | ✅ | ✅ |
| `text` sobre `surface` `#151c2b` | **15.97:1** | ✅ | ✅ |
| `text` sobre `action` `#2563EB` | **5.17:1** | ✅ | ✅ |
| `muted` sobre `bg` | **8.21:1** | ✅ | ✅ |
| `muted` sobre `surface` | **7.30:1** | ✅ | ✅ |
| `muted` sobre `brand` | **6.39:1** | ✅ | ✅ |
| `action-text` sobre `bg` | **5.26:1** | ✅ | ✅ |
| `action-text` sobre `surface` | **4.60:1** | ✅ | ✅ |
| `danger` sobre `bg` | **6.92:1** | ✅ | ✅ |
| `danger` sobre `surface` | **6.16:1** | ✅ | ✅ |
| `success` sobre `bg` | **10.19:1** | ✅ | ✅ |
| `warning` sobre `bg` | **11.81:1** | ✅ | ✅ |
| `action` como texto sobre `bg` | **3.71:1** | ❌ (por eso existe `action-text`) | ✅ |
| `brand` como texto sobre `bg` | **1.28:1** | ❌ (por eso brand es solo bloque) | ❌ |

Regla de foco: `outline: 2px solid action; outline-offset: 2px` (ratios de `action` sobre `bg` = 3.71 ≥ 3.0 para UI components).

## 3. Elemento propio: el producto como tarjeta física

- **Con arte:** la tarjeta del producto es la pieza: imagen del juego **a sangre dentro del marco** (sin padding interior), nombre debajo y **precio grande** ("Desde Bs X"). Toda la card es un `<a>`; sin botón azul, sin descripción, sin badge "En stock".
- **Fallback sin imagen:** bloque `brand` sólido con el **nombre del juego en Sora 700 grande** (no el logo de la tienda). El logo de marca **nunca** se usa como imagen de producto (ni en cards, PDP, carrito, checkout ni relacionados).
- **PDP:** portada con el arte real; si no hay, bloque brand con el nombre. Fuera el logo estirado 3:1, la marca de agua y el brillo.
- **Aspect ratio:** una sola forma por grilla. Medición real en QA (689 imágenes importadas): ver §6. Se usa **4:5 (0.8)** porque la portada real del catálogo activo es 640×860 (0.744) en 17/23 productos y el arte nunca se recorta en el eje central del logo/texto. Detalle numérico abajo.
- **Por qué no sirve para cualquier tienda:** el fallback "bloque brand con nombre en Sora 700" solo funciona con catálogo de nombres-marca cortos (juegos/gift cards). En una tienda de SKUs numéricos o ropa sería un bloque sin información.

## 4. Escala tipográfica (tokens Sora)

Viewport base 390 px (móvil) → 1440 px (desktop). `clamp()` en tokens CSS; H1 y H2 **nunca** miden igual.

| Token | Móvil | Desktop | Peso | Uso |
|---|---|---|---|---|
| `display` | 40 px / 1.05 | 56 px / 1.02 | 700 | H1 de hero (home) |
| `h1` | 32 px / 1.1 | 44 px / 1.08 | 700 | Título de página (categoría, PDP, carrito, auth) |
| `h2` | 24 px / 1.15 | 32 px / 1.15 | 600 | Sección |
| `h3` | 20 px / 1.2 | 24 px / 1.25 | 600 | Título de card destacada, bloque |
| `body` | 16 px / 1.55 | 16 px / 1.6 | 400 | Cuerpo, descripción PDP (ancho máx 65ch) |
| `small` | 14 px / 1.45 | 14 px / 1.45 | 400 | Ayudas, formularios, navegación |
| `caption` | 12 px / 1.35 | 12 px / 1.35 | 400–600 | **Solo** metadatos (categoría, contador) |
| `price` | 28 px / 1.1 | 36 px / 1.1 | 700 **tabular-nums** | Precio de card y PDP ("Desde …", CTA) |

Reglas: prices con `font-variant-numeric: tabular-nums` y siempre grandes; `caption` jamás para cuerpo; no hay `text-[10px]/[11px]`.

## 5. Superficies — 3 niveles (escala cerrada)

| Nivel | Radio | Borde | Sombra | Padding | Hover |
|---|---|---|---|---|---|
| **Panel** | 16 px (`xl`) | `1px solid surface` (o `white/10` sobre bg) | `elevation-sm` | 20–24 px | Ninguno |
| **Card** (navegable) | 16 px | `1px solid white/10` | `elevation-sm → md` | 0 (imagen a sangre) / 12 px texto | Solo `border`/sombra; sin lift en informativos; en card-link sí lift 2px ≤200 ms y con reduced-motion |
| **Selección** (bloque brand) | 12 px | `2px solid brand` (o fondo brand sólido + texto blanco) | ninguna | 12–16 px | Cambio de estado al elegir (100–150 ms) |

Escala de radios **cerrada**: `sm 8`, `md 12`, `lg 16`, `full`. Se elimina `rounded-2xl` y `rounded-md` suelto.

Sin cards dentro de cards: si un Panel contiene ítems, son filas con separador, no mini-cards.

## 6. Forma de las cards — medición real (QA)

Datos de `product_images` en `playnexstore_qa` (689 imágenes con ancho/alto):

| Grupo | Conteo | Ancho | Alto | Ratio |
|---|---|---|---|---|
| Cuadradas 1:1 | 221 (32.1 %) | 50–1200 | 50–1200 | 1.000 |
| Retrato ~0.744 (640×860 / 800×1075) | 223 (32.4 %) | 480–896 | 640–1200 | 0.744–0.769 |
| Landscape 1.2–1.55 | 71 (10.3 %) | 200–1505 | 140–1047 | 1.333–1.542 |
| Landscape ~1.586 (gift card real) | 98 (14.2 %) | 80–1500 | 50–950 | 1.561–1.618 |
| Landscape 16:9 / 1.62–1.85 | 63 (9.1 %) | 300–2560 | 168–1440 | 1.626–1.786 |
| Wide >1.85 | 13 (1.9 %) | 150–1024 | 50–500 | 1.928–3.000 |

**Portada real (primera imagen por producto, n=241):** 90.5 % son retrato 0.744 (`640×860` en 203 productos), 1.2 % cerca de 1.586 y 0.4 % cuadradas. En el catálogo activo (23 productos con imagen), 17 son 640×860 (0.744), 2 son 800×1075, 1 es 480×640.

**Decisión: ratio 4:5 (0.8)** para la grilla de producto (`aspect-ratio: 4 / 5`).
- Las rectangulares de portada **no** están cerca de 1.586:1 (mediana real 0.744; solo 1.2 % de portadas cerca de 1.586). La regla del usuario dice: si no están cerca de 1.586, usar la forma que respete el arte.
- 4:5 (0.80) es la forma más cercana a la portada dominante (0.744) que evita recortes severos: con `object-fit: cover` en un contenedor 4:5, una imagen 640×860 (0.744) recorta **7 %** en vertical; en 1:1 recortaría **26 %** y en 16:9 **53 %**. Con el logo/nombre del juego centrado arriba o abajo, 4:5 respeta el arte; 1:1 lo corta.
- Para gift cards 1.586:1 (14.2 % del total), el `cover` en 4:5 recorta laterales pero centra el texto vertical; no se usa una segunda grilla.
- **Una sola forma por grilla:** cards, home, catálogo y relacionados usan 4:5. PDP portada usa 4:5 o el alto intrínseco según arte (sin recortar el logo).

## 7. Movimiento

- Solo como **respuesta a una acción**: elegir paquete/método (transición de selección), agregar al carrito (el contador reacciona), copiar código (estado "Copiado"), abrir/cerrar panel.
- Duración **100–200 ms**, `ease-out`; `prefers-reduced-motion: reduce` anula transforms y animaciones.
- **Sin** levantamiento al hover en elementos informativos (panel, fila, header, price). El hover solo cambia borde/sombra en `Card` navegable.
- **Sin** carruseles que rotan solos.
- Se elimina `.elevate-interactive` como clase global de card; el movimiento vive en primitivos específicos.

## 8. Iconografía

- **Un solo set propio** en `src/components/icons.tsx` con un solo grosor: `stroke-width="1.75"`, `stroke-linecap/linejoin="round"`, `currentColor`.
- Tamaños **16 / 20 / 24** exclusivamente. Sin emojis como ícono, sin mezclar `fill` y `stroke` salvo glifos de marca (Google, logos de pago reales).
- Se elimina `CategoryIcon` genérico; categorías usan arte real (tile grande) o ícono del set si no hay arte.

## 9. Copy

- **Sentence case** en todo (títulos, botones, labels, eyebrows). Se eliminan eyebrows en mayúsculas ("GAMING", "CENTRO DE AYUDA", "O CON TU CORREO", "MÉTODOS DE PAGO", "DIRECT TOP UP", "ERROR 404").
- **Sin palabras resaltadas** en títulos (se quita `titleAccentWord` de Soporte).
- **Sin " · " por defecto** como separador repetido; usar espacio o línea según el caso.
- Verbos concretos: "Agregar al carrito · Bs X", "Ir a pagar", "Elegir paquete". Nada de "Continuar" genérico.
- **Registro tú** (tuteo), español: "Centro de ayuda" (no "Help Center"), "Inicia sesión" (no "Login").
- **Sin claims sin respaldo**: se quitan "Pago seguro y encriptado", "al instante", "sin sorpresas". Se muestran métodos de pago reales, plazos y canal de soporte si existen; si no hay política, se deja un `TODO` visible para el dev.

## 10. Prohibido (lista de control)

1. Aurora y radiales decorativos — también la franja con brillo detrás de títulos de carrito y checkout.
2. `backdrop-blur` / glassmorphism.
3. Glow, sombras de color, `text-shadow`.
4. Logo de la tienda como imagen de producto.
5. 3 cards iguales con ícono arriba.
6. Hero centrado de plantilla (badge + título + subtítulo + CTA).
7. Claims sin respaldo ("Pago seguro y encriptado", "al instante", "sin sorpresas").
8. Carruseles con autoplay y animaciones por scroll.
9. Eyebrows en mayúsculas y palabras resaltadas en títulos.
10. `boxShadow` inline / hex fuera de tokens en TSX de tienda.

## 11. Revisión final: ¿qué decisión parece genérica?

Antes de cerrar, se revisó cada decisión buscando defaults que sirvan igual a cualquier tienda. Se cambiaron:

- **Hero con tarjeta flotante y stats**: se descartó; se usa banda brand sólida con arte real de juegos y H1 concreto (qué vende + medios de pago reales).
- **"Por qué elegirnos" con 3 beneficios**: se descartó; se usa franja de datos operativos reales (métodos habilitados con logo real, tiempo de entrega, canal de soporte).
- **Cards con botón azul "Ver detalle"**: se descartó; toda la card es el link y el precio es el dato grande.
- **Categorías como íconos en círculo**: se descartó; tiles grandes con arte real.
- **Sidebar de filtros con checkboxes**: innecesario para 5 categorías; chips + búsqueda visible.
- **Panel de auth con ilustración genérica / gradiente**: se descartó; bloque brand sólido con arte real y mensaje concreto.
- **Fallback de imagen con logo**: se descartó; bloque brand con nombre en Sora 700.
- **Placeholder de card con skeleton gris genérico**: se descartó; skeleton con la forma 4:5 y la cantidad de cards final (2 móvil / 4 desktop).

Lo que **sí** es específico de PlayNexStore y se mantiene: bloque brand como mueble, arte real a sangre, precio tabular grande, catálogo digital con nombres-marca, y matriz de pago QR / Binance Pay / saldo.
