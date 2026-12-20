# ui-rediseno-storefront — rediseño visual completo de la tienda (no admin)

Objetivo: rediseño visual COMPLETO de la tienda cliente (no admin) para que se vea viva, propia y premium y NO hecha por IA, sin cambiar la paleta ni la fuente Sora. Incluye Parte 0 (pendientes), Parte 1 (datos QA), Parte 2 (forma de cards), Parte A (dirección de arte), Parte B (base de primitivos) y Parte C (pantallas). Solo QA local (`playnexstore_qa`, Docker) y Cloudinary del dev; NUNCA producción. Branch: `feat/ui-rediseno-storefront`. Runner: `npm run test:storefront`, `npm run test:paginas`, `npm run test:checkout`, `npm run test:cuenta`, `npm run test:catalogo`, `npm run test:admin-suite`, `npm run test:unit`.

Paths: src/app/globals.css, src/app/layout.tsx, src/app/(shop)/**, src/app/(auth)/**, src/app/(cuenta)/**, src/features/shop-home/**, src/features/category-listing/**, src/features/product-detail/**, src/features/cart-view/**, src/features/checkout/**, src/features/auth-pages/**, src/features/support/**, src/features/account/**, src/features/cuenta/**, src/features/chat/**, src/features/vemper/**, src/components/**, src/lib/**, specs/_done/foundation-scaffold/design.md, docs/diseno/**, docs/auditoria-ui/**, odd/tasks/**, data/auth-pages.ts, data/home-editable.ts, data/order-confirmation.ts, data/product-detail.ts, data/shop-home.ts, data/status-modal.ts, data/support.ts, tests/acceso/**, tests/admin/**, tests/catalogo/**, tests/checkout/**, tests/cuenta/**, tests/home-editable/**, tests/lib/**, tests/pagos/**, tests/storefront/**, tests/theme/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-20 sha256:a8c2649ac813 (sellado por agente; dev dijo: "OBJETIVO: rediseño visual COMPLETO de la tienda (no admin) para que se vea viva, propia y premium, y NO hecha por IA, SIN cambiar ningún color de la paleta ni la fuente Sora.")

## Specs

- **S0.1 — Un solo formateador de precio.** Pedido textual: «Precio: un solo formateador para todo el sitio (cards, producto, CTA, carrito, checkout, stepper, cuenta, billetera, emails). BOB = "Bs 39,50" (es-BO: coma decimal, punto de miles: "Bs 1.250,00"). USD en formato es-BO coherente. Hoy se ve "BOB 39.50" en todas partes.» `formatMoney`/`formatCents` de `src/lib/currency/money.ts` es la única fuente; `formatBs` y `formatBobAmount` delegan o se eliminan; todos los consumidores y tests actualizados.
- **S0.2 — Merge de `feat/ui-bloqueos-fase1` a main y push.** Pedido textual: «Merge de feat/ui-bloqueos-fase1 a main y push.»
- **S0.3 — Imágenes de Vemper.** Pedido textual: «Imágenes de Vemper: corre el pipeline existente (provider-image-ingestion.ts) en QA, verificando que: http:// se reescribe a https:// y hay reintento ante fallos. El tipo se detecta por content-type, no por extensión (hay URLs sin extensión); si no es imagen, se registra y se salta. En mi Cloudinary ni el public_id, ni la carpeta, ni el nombre de archivo llevan "vemper", "bamboo", "giftango" ni ningún proveedor. Es idempotente, no pisa la portada del admin y un fallo no rompe la sync. Ninguna URL que llega al navegador contiene dmhggj0za, dc629i0tc, bamboo-assets, giftango ni "vemper".»
- **S0.4 — Extractos saneados.** Pedido textual: «Extractos en cards: en el Home se ve `<section class="descripcion-st...` (Steam). Sanea cualquier extracto de descripción en todo el sitio.»
- **S0.5 — Voz única en tú.** Pedido textual: «Voz única: hoy se mezcla voseo ("Elegí", "Comprá", "Entrá", "tenés") con tuteo ("Accede", "¿No tienes cuenta?"). Unifica TODO el copy de la tienda en un solo registro (tú) y en español: "Help Center" → "Centro de ayuda".»
- **S1 — Datos de prueba (solo QA).** Pedido textual: «Activa unos 24 productos variados CON imagen (Free Fire, PUBG, Roblox, Genshin, Mobile Legends, gift cards de PlayStation/Steam/App Store) + 2 de ZonaMovie sin imagen para probar el fallback, y los 3 métodos de pago. Deja en un archivo qué cambiaste y un script para revertirlo.»
- **S2 — Forma de las cards.** Pedido textual: «Mide ancho/alto de las imágenes square y rectangular importadas (mínima, máxima, más común). Regla: el arte del juego NUNCA se recorta de forma que se corte su logo o su texto. Si las rectangulares están cerca de 1.586:1 (gift card real), usa esa forma; si no, usa la forma que respete el arte. Una sola forma por grilla. Justifica con números.»
- **S3 — Dirección de arte (Parte A).** Pedido textual: «Escribe docs/diseno/direccion-de-arte.md y actualiza design.md: 1. Concepto "tienda nocturna": fondo navy plano. Brand #000295 SOLO en bloques sólidos grandes con texto blanco (banda del hero, cabecera de categoría, franja de confianza, paquete o método seleccionado). Nunca como texto ni como borde fino. 2. Matriz de color: action #2563EB = solo fondo del CTA primario y foco (1 CTA primario por vista); action-text = links; danger = errores; success/warning = estados reales; muted = metadatos. Lista los contrastes. 3. Elemento propio: el producto como tarjeta física con el arte del juego a sangre. Fallback sin imagen: bloque brand con el nombre del juego en Sora 700 grande. NUNCA el logo de la tienda como imagen de producto (hoy está en cards, producto, carrito, checkout y relacionados). 4. Escala tipográfica con tokens (display, h1, h2, h3, body 16, small 14, caption 12 solo metadatos), desktop y móvil. H1 y H2 nunca del mismo tamaño. Precios con números tabulares y grandes. 5. Superficies en 3 niveles con radio, borde, sombra y padding distintos: Panel (sin hover), Card (navegable), Selección (bloque brand). Escala de radios cerrada. Nada de cards dentro de cards. 6. Movimiento solo como respuesta a una acción (elegir paquete, agregar al carrito → el contador reacciona, copiar código), de 100 a 200 ms, con reduced-motion. Sin levantamiento al pasar el mouse en elementos informativos. Sin carruseles que rotan solos. 7. Un solo set de íconos con un solo grosor, tamaños 16/20/24. 8. Copy: sentence case, verbos concretos, sin eyebrows en mayúsculas ("GAMING", "CENTRO DE AYUDA", "O CON TU CORREO", "MÉTODOS DE PAGO"), sin palabras resaltadas en títulos ("¿Necesitas ayuda?" con "ayuda" en azul), sin " · " por defecto. 9. Prohibido: aurora y radiales decorativos (también la franja con brillo detrás de los títulos de carrito y checkout), backdrop-blur, glow, marca de agua del logo, 3 cards iguales con ícono arriba, hero centrado de plantilla, claims sin respaldo ("Pago seguro y encriptado", "al instante", "sin sorpresas"). Antes de cerrar el documento, revísalo: si una decisión sirve igual para cualquier tienda parecida, cámbiala y explica por qué.»
- **S4 — Base (Parte B).** Pedido textual: «Tokens (tipografía, radios, superficies); primitivos Button (primary/outline/ghost/danger), Input/Field, Badge, Panel/Card, Skeleton con la forma y la cantidad del contenido final; módulo de íconos; componente de imagen de producto con fallback. Elimina TODOS los gradientes radiales y backdrop-blur (UI-003, UI-004). Migra las pantallas a estos primitivos; no dejes estilos sueltos duplicados.»
- **S5 — Header y Footer (Parte C).** Pedido textual: «Header sólido (sin blur). En móvil se lee la marca (logo + nombre compacto) y queda visible el acceso a cuenta. Footer: bloque de marca más ancho que las columnas de links; métodos de pago reales con logo; contacto de soporte si existe. "Términos y Privacidad en revisión" se queda como texto discreto hasta que se publiquen.»
- **S6 — Home.** Pedido textual: «Quita la caja placeholder del hero. Hero = banda brand sólida con H1 visible que diga qué vende (gift cards y recargas de juegos, pago por QR o Binance Pay) + 1 CTA + arte real de 3 a 5 juegos populares. Cards de producto: imagen del juego + nombre + "Desde Bs X" grande. Sin descripción, sin "En stock", sin botón azul en cada card: toda la card es el link. 2 columnas en móvil y 4 en desktop. Categorías como tiles grandes con arte. Reemplaza "Por qué elegirnos" por una franja de confianza con datos operativos reales: métodos de pago habilitados con su logo real, tiempo de entrega y canal de soporte.»
- **S7 — Catálogo y categoría.** Pedido textual: «Misma card que el Home. Cabecera de categoría en bloque brand con el nombre grande. Búsqueda visible en catálogo. Chips de categoría con estado activo claro. Estado "sin resultados" con acción.»
- **S8 — Producto (PDP).** Pedido textual: «Portada con el arte del juego (o fallback). Fuera el logo estirado, la marca de agua y el brillo. El nombre del juego es lo más grande; categoría como metadato sin mayúsculas. "Elige tu paquete" (sin "1."): 2 columnas en móvil (1 si los nombres son largos), precio grande; el seleccionado en bloque brand; un solo paquete ocupa todo el ancho. ID de jugador con ayuda visible. CTA "Agregar al carrito · Bs X" fijo abajo en móvil, sin tapar contenido (padding inferior). Quita la caja "Resumen del pedido" si repite lo que dice el CTA. Descripción sin emojis de relleno en el render (no edites datos del proveedor; limpia solo la presentación) y con un ancho de lectura cómodo. "También te puede interesar" con arte real.»
- **S9 — Carrito.** Pedido textual: «Miniatura con arte real. Sin franja con brillo detrás del título. Un solo CTA primario. Reemplaza "Pago seguro y encriptado" por información verificable (métodos aceptados). Carrito vacío: mensaje directo + CTA al catálogo + 4 productos populares con arte.»
- **S10 — Checkout y pago.** Pedido textual: «Stepper limpio. El resumen del pedido no se repite en dos cajas. Miniatura chica con arte, no el logo gigante. Bloque de cuenta claro: Google, correo o invitado, con una jerarquía obvia. Métodos de pago como opciones con logo real; el elegido en bloque brand. La advertencia de correo y el aviso legal, legibles pero secundarios. Pantalla QR y confirmación: monto grande, estado claro, qué pasa después y qué hacer si no llega.»
- **S11 — Login y registro.** Pedido textual: «El panel izquierdo hoy está vacío con un degradado: reemplázalo por un bloque brand sólido con arte real de juegos y un mensaje concreto, sin carrusel que rote solo. Formulario con los primitivos nuevos; separador "o con tu correo" sin mayúsculas; "Centro de ayuda" en español.»
- **S12 — Soporte.** Pedido textual: «Sin eyebrow, sin palabra resaltada y sin aurora. H1 alineado a la izquierda. Canales reales primero; si no hay, el estado vacío con acción. Reemplaza las 3 cards por info útil: tiempos de entrega, qué hacer si un código falla y garantía o reembolso (si no hay política escrita, deja un TODO visible para mí, sin inventar).»
- **S13 — Cuenta.** Pedido textual: «Shell con los primitivos nuevos. Resumen con saldo y órdenes con jerarquía real (el saldo como dato grande). Órdenes con miniatura de arte y acciones por estado. Estados vacíos con acción.»
- **S14 — 404 y errores.** Pedido textual: «Mensaje directo + búsqueda + link al catálogo, sin eyebrow "ERROR 404".»
- **S15 — Cierre.** Pedido textual: «Rama propia desde main, commits por bloque (base, home, catálogo, producto, carrito, checkout, auth, soporte, cuenta). Prohibido atribuir a una IA en commits o PR. Lint, typecheck y tests en verde, y revisión en vivo con Chromium. Capturas ANTES/DESPUÉS de TODAS las pantallas de arriba en 360, 390, 768, 1440 y 1920 en docs/auditoria-ui/capturas/rediseno/, más estados: carrito vacío, error de formulario, sin resultados, producto sin imagen. Oculta el badge de desarrollo de Next y el widget de prueba de Turnstile en las capturas. Autocrítica final con el catálogo del Paso 3 de la auditoría: qué señal de IA sigue apareciendo y por qué. Reporte final: resultados de la Parte 0, la decisión de forma con números, los cambios por pantalla y los TODO de contenido que me tocan. NO hagas merge a main. Espera mi aprobación.»
- **S16 — Alcance y restricciones.** Solo tienda cliente (no admin). Paleta y fuente Sora intactas. Solo QA local (`playnexstore_qa`, Docker) y Cloudinary del dev; NUNCA producción. `Risk: item 1` (escrituras en BD QA y Cloudinary, reversibles con dump + script de reversión) e item 3 acotado (cambios de copy/formatter compartido y presentación), item 2 acotado (nunca producción; sin exponer secretos). Sin merge a `main`: esperar aprobación del dev.

## Tasks

- [x] T0 — S0.1 — inline — precio único es-BO (money.ts, formatBs/formatBobAmount, tests) — commit `4048479`
- [x] T0b — S0.2 — inline — merge ya ejecutado (`f1dd5e5`, push `1660f50`)
- [x] T1 — S0.3 — inline — pipeline Vemper en QA: reescritura https, content-type, sin nombres de proveedor, idempotencia, no pisa portada admin, URLs limpias — commit `62037d6` (fix firma Cloudinary) + corrida real QA
- [x] T2 — S0.4, S0.5 — inline — extractos saneados (`plainExcerpt` en `plain-text.ts` usado por catálogo y home) y voz única en tú (`Home Center` → `Centro de ayuda` ya estaba en español)
- [x] T3 — S1 — inline — datos QA (~24 con imagen + 2 ZonaMovie sin imagen + 3 métodos), archivo de cambios y script de reversión — commit `a807a51`
- [x] T4 — S2 — inline — medición de ratios square/rectangular y decisión de forma justificada — commit `a807a51`
- [x] T5 — S3 — inline — `docs/diseno/direccion-de-arte.md` + actualización `design.md` — commit `a807a51`
- [x] T6 — S4 — inline — tokens, primitivos, íconos, ProductImage; eliminar radiales y backdrop-blur — commit `eafd3b2`
- [x] T7 — S5 — inline — header y footer — commit `57622be`
- [x] T8 — S6 — inline — home (banda brand, tiles de categoría, franja de confianza, card 4:5 única enlace) — commit `8ddf641`
- [x] T9 — S7 — inline — catálogo y categoría — commit `f20af9b`
- [x] T10 — S8 — inline — producto — commit `7ae86f7`
- [x] T11 — S9 — inline — carrito — commit `3a5c334`
- [x] T12 — S10 — inline — checkout y pago — commit `5925752`
- [x] T13 — S11 — inline — login y registro — commit `f45f1d5`
- [x] T14 — S12 — inline — soporte — commit `133dd5a`
- [x] T15 — S13 — inline — cuenta (shell, resumen con saldo grande, órdenes con miniatura de arte y acciones por estado, billetera, giftcards, ajustes, soporte) — commit `e415f4a`
- [x] T16 — S14 — inline — 404 y errores (mensaje directo + búsqueda + link al catálogo, sin eyebrow) — commit `c79b0f3`
- [x] T17 — S15 — inline — verificación, capturas ANTES/DESPUÉS, autocrítica y reporte final — ver L15

## Log

- L1 (2026-12-20): Pedido original del dev verbatim (ver mensaje de la conversación, registrado en S0.1–S16). Autoriza escribir en BD QA (`playnexstore_qa`) y Cloudinary del dev; NUNCA producción. Sin merge a `main` al cerrar.
- L2 (2026-12-20): S0.2 ejecutado: `feat/ui-bloqueos-fase1` mergeada a `main` (`f1dd5e5`) y pusheada (`1660f50`). Verificación SDD 27/27 gates exit 0 con recibo árbol `c8dafacad4bcbde737e1e953fea8843acf8691e1`; dos fallos de test-infra preexistentes ajenos al merge (documentados en `odd/tasks/ui-bloqueos-fase1.md` L10) resueltos con DB aislada `playnex_redesign_iso3_test` + baseline.
- L3 (2026-12-20) T0 (S0.1) hecho: `formatCents`/`formatMoney` en `src/lib/currency/money.ts` ahora formatean es-BO (BOB → `Bs 39,50` / `Bs 1.250,00`, USD → `USD 39,50`); `formatBs` y `formatBobAmount` delegan al único formateador; tests y samples de email actualizados. RED observado en `tests/storefront/money.test.ts` antes de tocar `money.ts` (esperaba `Bs 25,50`, devolvía `BOB 25.50`), GREEN después. Suites `test:storefront` (191 pass), `test:home-editable` (100), `test:cuenta` (92), `test:catalogo` (114), `test:email` (121) en verde. Commit `4048479`.
  === RECIBO SDD ===
  tree 95c7fa5a3f00
  head 1660f50f2b1a
  schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
  typecheck: exit 0 · npm run typecheck
  lint: exit 0 · npm run lint
  arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
  unit: exit 0 · npm run test:unit
  sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
  build: exit 0 · npm run build
  test:pg-db-integration: exit 0
  test:cuenta: exit 0 · npm run test:cuenta
  test:email: exit 0 · npm run test:email
  test:theme: exit 0 · npm run test:theme
  test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
  test:pg: exit 0 · npm run test:pg
  test:entrega: exit 0
  test:pagos: exit 0
  test:antifraude: exit 0
  test:admin: exit 0
  test:storefront: exit 0
  test:checkout: exit 0
  test:acceso: exit 0
  test:ops: exit 0
  test:paginas: exit 0
  test:home-editable: exit 0
  test:migrations: exit 0
  test:catalogo: exit 0
  test:pg-isolation: exit 0
  ==================
  Entorno: `PLAYNEX_TEST_DB=playnex_rediseno_test` (BD aislada) y `NEXT_PUBLIC_APP_URL=https://playnexstore.com`.
- L4 (2026-12-20) T1 (S0.3) hecho: causa raíz de los 401 de Cloudinary en ingestión — `src/lib/cloudinary/sign-upload.ts` firmaba con HMAC-SHA1 y además metía `max_file_size` en el string a firmar (Cloudinary exige `SHA1(toSign + api_secret)` y no firma `max_file_size`). Corregido y tests actualizados (`tests/paginas/sign-upload.test.ts`, `tests/admin/sign-upload-payments.test.ts`); commit `62037d6`. Corrida real del pipeline (`provider-image-ingestion.ts`) contra `playnexstore_qa` con Cloudinary del dev: 691 candidatos procesados, 2 fallos genuinos registrados (`IMAGE_TYPE_NOT_ALLOWED` en un `/raw/upload/` que no es imagen) sin romper el resto; 0 URLs con dmhggj0za/dc629i0tc/bamboo-assets/giftango/vemper en `product_images` ni `provider_variants.image_public_id`; `public_id` = `playnexstore/products/provider-<sha256>`; idempotente por hash; `is_cover` del admin intacto (0 covers pisadas); URLs renderizadas usan cloud `q8rlmiq8` + `provider-<hash>`.
- L5 (2026-12-20) T2 (S0.4, S0.5) hecho: extractos — nuevo `plainExcerpt` en `src/lib/html/plain-text.ts` (quita tags/entidades/scripts, colapsa whitespace, trunca por code points con `…`) con test RED→GREEN `tests/lib/plain-excerpt.test.ts`; usado por `category-listing/lib/catalog-queries.ts` y `shop-home/data/promo-products.ts`. Voz — voseo convertido a tuteo en todas las cadenas de tienda (data, checkout, cuenta, auth, producto, catálogo, home, soporte, chat, emails, errores); admin queda fuera. Tests de copy actualizados. Suites: storefront 191, paginas 169, cuenta 92, catalogo 114, email 124, home-editable 100, acceso 136, checkout 183, todos exit 0; typecheck y lint exit 0.
- L6 (2026-12-20) T6 (S4) hecho: tokens en `globals.css` corregidos para no autoreferenciarse (`--radius-*: var(--ui-radius-*)`, `--text-*: var(--ui-text-*)`; verificado en CSS compilado: `.rounded-md -> var(--ui-radius-md)` = 12px y `--text-display` clamp). Nuevos primitivos en `src/components/ui/`: `button.tsx` (primary/outline/ghost/danger), `field.tsx` (Field/Input/Textarea con alert accesible), `badge.tsx`, `surface.tsx` (Panel/SelectionBlock), `skeleton.tsx` (+ `ProductGridSkeleton` 4:5, 2/4 columnas), `icons.tsx` (set único stroke 1.75, 16/20/24), `product-image.tsx` (arte a sangre + fallback bloque brand Sora 700 con nombre del juego, nunca logo de tienda), `index.ts`. Tests `tests/storefront/ui-primitives.test.ts` (8) en verde. Eliminados los radiales decorativos y `backdrop-blur` de TODA la tienda (22 archivos de tienda/auth/cuenta/checkout/pedidos; admin queda intacto por el alcance explícito «no admin»): `store-header`, `hero-carousel`, `promo-banner`, `soporte/page`, `product-detail-client`, `purchase-bottom-bar`, `cart-bottom-bar`, `cart-view-client`, `empty-cart`, `checkout-view-client`, `checkout-payment-client`, `qr-payment-view`, `auth-layout`, `marketing-panel`, `account-layout`, `account-summary` (fondo brand sólido), `status-banner`, `order-status-banner`. `grep radial-gradient|backdrop-blur` en tienda = 0; en admin quedan 2 usos fuera de alcance (observación, no se tocaron). Verificación: `sdd:verify` 27/27 gates exit 0 en BD aislada fresca `PLAYNEX_TEST_DB=playnex_b6_test` (la BD `playnex_rediseno_test` tenía 121 variantes `own_stock` de corridas previas que rompían `stock-inventory`; en BD fresca 369/369 admin pasan). Recibo:
  === RECIBO SDD ===
  tree e3cf0fe3acd155254464ca3f3e8a1f8ff4d907d0
  head a807a51de95c734978443f5ae98def4cd682694d
  todos los gates exit 0 (schema-index, typecheck, lint, arch, unit, sdd-self-test, build, test:pg-db-integration, test:cuenta, test:email, test:theme, test:vemper, test:pg, test:entrega, test:pagos, test:antifraude, test:admin, test:storefront, test:checkout, test:acceso, test:ops, test:paginas, test:home-editable, test:migrations, test:catalogo, test:pg-isolation)
  ==================
- L7 (2026-12-20) T7 (S5) hecho: header sólido sin blur (`store-header.tsx`) con iconos del set único (`icons.tsx`: Search/Cart/User/Menu/Close/Binance/Qr/Wallet, stroke 1.75); WordMark visible y compacto en móvil (`text-sm sm:text-lg`), cuenta visible, selector de moneda movido al drawer en `<sm`, sin eyebrows en mayúsculas. Footer (`store-footer.tsx`) con grid `md:grid-cols-[1.5fr_2fr]` (marca más ancha), `paymentMethods` reales con glifo SVG (`binance_pay`, `qr_bob`, `wallet`) y texto, enlace de soporte WhatsApp, y «Términos y Privacidad en revisión» como texto discreto sin link. `chrome-snapshot.ts` agrega los métodos activos en la MISMA query única del snapshot (`json_agg` sobre `payment_methods`), propagado por `chrome-types/view/chrome`, `home-view-types/home-view` y `(shop)/layout.tsx`. Tests nuevos en `tests/home-editable/store-footer.test.ts` y `tests/home-editable/chrome.test.ts`. Verificado responsive por CDP a 360/390/768/1440 (0px overflow horizontal). Suites: `test:home-editable` 103/103, `test:storefront` 199/199; typecheck y lint exit 0. `sdd:verify` gates (schema-index, typecheck, lint, arch, unit, sdd-self-test) exit 0.

- L8 (2026-12-20) T8 (S6) en curso: se decidió que la card de producto del Home/catálogo deja de mostrar «En stock» y el botón «Ver detalle» (dirección de arte §3, pedido S6). Se actualizaron los asserts de `tests/home-editable/product-card.test.ts` que exigían `En stock`, `>Agotado<` y `<article>`, alineándolos al nuevo contrato (card = único `<Link>`, 4:5). `home-view-render.test.ts` y `hero-carousel.test.ts` no se tocaron y siguen en verde. Pendiente de T8: validar en vivo (CDP 360/390/768/1440), capturas y commit del bloque home.- L11 (2026-12-20) T14 (S12) hecho: `/soporte` sin eyebrow ni palabra resaltada ni aurora; H1 izquierda (`text-h1`) con `supportMocks.copy` simplificado a `{ title: "¿Necesitas ayuda?", subtitle }`. `SupportChannelsSection` y `SupportChannelCard` migrados a `Panel`, `Button` y set único de íconos; canales reales desde `store_settings` con estado vacío accionable (Ver mis órdenes / Ir al catálogo). Reemplazadas las 3 cards de "Por qué elegirnos" por 3 bloques informativos: tiempos de entrega con `manual_fulfillment_alert_minutes` real de BD, qué hacer si un código falla, y garantía/reembolsos con `TODO(dev)` visible (sin inventar política). `support-channel-icon.tsx` usa `ExternalLinkIcon` del set (`whatsapp`/`mail` simplificados). Tests `test:storefront` 199, `test:entrega` 116, `test:home-editable` 103, `test:paginas` 169 todos exit 0; typecheck exit 0; `sdd:verify` verde (tree cd46379, recibo en Log) y commit.
- L10 (2026-12-20) T13 (S11) hecho: `MarketingPanel` dejó el carrusel con autoplay y pasó a bloque brand sólido (`bg-brand`) con mensaje fijo (`authPagesMocks.marketing`: título + subtítulo) y hasta 4 juegos populares con arte real (`loadAuthGameArt()` en `src/features/auth-pages/data/auth-games.ts`, query LATERAL con cover real, degradando a lista vacía si falla). Forms `login-form.tsx` y `register-form.tsx` migrados a `Button`, `Field`, `Input`, `inputClassName`, `PasswordInput` y `PhoneInput` con borde/error `danger` y tamaño `text-base`; `GoogleAuthButton` usa `buttonClassName("outline")`; `AuthSupportFooter` queda solo con "Centro de ayuda" en español. Separador "o con tu correo" en minúscula sin uppercase tracking. Títulos con `text-h1`. Verificación: `test:storefront` 199 pass (6 skip), `test:acceso` 136 pass, `test:cuenta` 92 pass; typecheck y lint exit 0; `sdd:verify` con BD aislada fresca `playnex_t13_test` 28/28 gates exit 0 (recibo tree `6c7d8289a4b6b9ce57f486123b660b1ee74f4318`). Commit `f45f1d5`.
- L9 (2026-12-20) T8 (S6) funcional: `HeroCarousel` ahora pinta la banda brand sólida con H1 visible y hasta 5 juegos populares reales (`home-operational.ts` resuelve categorías y juegos en 2 queries batcheadas, opt-in con `operational: true`); `CategoryTiles` muestra tiles 16:10 con arte real; `TrustStrip` reemplaza «Por qué elegirnos» con métodos habilitados + minutos de `manual_fulfillment_alert_minutes` + soporte (chrome snapshot agrega `support_email` y `manual_fulfillment_alert_minutes`). `ProductCard` = único `<Link>` 4:5 con `ProductImage` y precio grande. Tests: `test:home-editable` 103/103, `test:storefront` 199/199; typecheck y lint pendientes de correr.

=== RECIBO SDD ===
tree cd46379676c29007e5447a0320d0bbefea888bae
head f45f1d515e1c82bb8dc34a6355e288867269fe63
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
==================

- L12 (2026-12-20) T9–T12 (S7–S10) hechos y commiteados por bloque: T9 catálogo/categoría `f20af9b` (cabecera de categoría en bloque brand, búsqueda visible, chips con estado activo, grilla 4:5 consistente); T10 producto `7ae86f7` (portada con arte real, paquete seleccionado en brand, 2 columnas en móvil, CTA fijo inferior); T11 carrito `3a5c334` (miniaturas con arte real, un solo CTA primario, métodos verificables y sugerencias populares en vacío); T12 checkout/pago `5925752` (stepper limpio, jerarquía de cuenta, método seleccionado en brand, confirmación QR clara).
- L13 (2026-12-20) T15 (S13) hecho: `CuentaShell` con primitivos nuevos (`Badge`, `buttonClassName`), activo en `bg-brand`, enlace de vuelta a la tienda y drawer móvil con focus trap/Escape. Resumen `/cuenta` con saldo como dato grande (`text-display font-bold tabular-nums`) y tarjeta de ajustes; `/cuenta/ordenes` con badges de estado (`orderStatusTone`/`fulfillmentStatusTone`), miniatura de arte 4:5 (`OrderItemThumb`/`ProductImage`), acciones por estado (`orderPrimaryAction`/`orderSecondaryAction`) y DTO extendido (`AccountOrderItemDTO` con `productSlug`, imagen y `hasDigitalContent`, query con JOIN a variante/producto/imagen; test de allowlist actualizado); `/cuenta/billetera` con saldo grande, movimientos y vacío accionable; `/cuenta/giftcards` con `Panel`/`Button` y estado de revelado; `/cuenta/ajustes` con `Field`/`Input`/`Panel`; `/cuenta/soporte-garantias` y detalle con badges y hilo. Archivos nuevos: `order-item-thumb.tsx`, `order-actions.ts`, `order-actions-types.ts`. Tests `test:cuenta` (account-ui, giftcards.integration, runtime.integration) en verde; typecheck y lint exit 0; probado en vivo con orden QA con ítem (miniatura real, «Ver contenido», «Volver a comprar»), 0 overflow a 1440 y 390.
- L14 (2026-12-20) T16 (S14) hecho: 404 de contenido (`src/app/(shop)/[slug]/not-found.tsx`) rediseñada con `Panel` + mensaje directo + búsqueda (`GET /catalogo?q=`) + CTA «Ir al catálogo» + «Volver al inicio», sin eyebrow «ERROR 404». `ErrorFallback` migrado a `Panel`/`Button` con búsqueda, «Reintentar» y «Ir al catálogo», conservando `role="alert"`, referencia `digest` y copy genérico (contacto con tests AC-OBS-14/15). `OrderNotFound` migrado a `Panel`/`Button`. Verificado en vivo `/esto-no-existe` a 1440 y 390 (0 overflow, sin «ERROR 404», form de búsqueda `action=/catalogo`).

=== RECIBO SDD (T15) ===
tree 2334d76bae82c4c20e6ff6b0f525bf09eaa940e3
head 133dd5a9dbf90f08013bb7776425e11bcb29412d
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
build: exit 0 · npm run build
test:pg-db-integration: exit 0 · node scripts/pg-test-preflight.mjs --require --run "node --test scripts/pg-test-db.integration.test.mjs"
test:cuenta: exit 0 · npm run test:cuenta
test:email: exit 0 · npm run test:email
test:theme: exit 0 · npm run test:theme
test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
test:pg: exit 0 · npm run test:pg
test:entrega: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"
test:pagos: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"
test:antifraude: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"
test:admin: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:admin-suite"
test:storefront: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:storefront"
test:checkout: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"
test:acceso: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"
test:ops: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"
test:paginas: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"
test:home-editable: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"
test:migrations: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"
test:catalogo: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"
test:pg-isolation: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"
==================
Entorno: `PLAYNEX_TEST_DB=playnex_final_test` (BD aislada fresca) y `NEXT_PUBLIC_APP_URL=https://playnexstore.com`. Commit `e415f4a`.

- L15 (2026-12-20) T17 (S15) cerrado: capturas responsivas ANTES/DESPUÉS en `docs/auditoria-ui/capturas/rediseno/` (57 antes / 115 después = 23 pantallas y estados × 360/390/768/1440/1920), 0 px de overflow horizontal en las 115; excluidas de git por `.git/info/exclude` (`docs/auditoria-ui/`, config del dev, igual que la auditoría original). Informe final `docs/auditoria-ui/REPORTE-REDISENO.md` y autocrítica `docs/auditoria-ui/autocritica-rediseno.md` (catálogo del Paso 3 de la auditoría). Re-verificación tras T16 con `PLAYNEX_TEST_DB=playnex_final_test`: `test:storefront` 199 pass / 6 skip, `test:paginas` 169/169, `test:observabilidad` 41/41, `test:order-confirmation` ok. Recibo SDD de T16 (commit `c79b0f3`):
  === RECIBO SDD (T16) ===
  tree d294e63beccd01b950a8ece40ef577b45a21a63f
  head e415f4aa0109b1e8d1315b36dd6eae3601ba3d58
  schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
  typecheck: exit 0 · npm run typecheck
  lint: exit 0 · npm run lint
  arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
  unit: exit 0 · npm run test:unit
  sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
  ==================

  === RECIBO SDD (CIERRE) ===
  tree cb5cbbfe2eced8805e66eb9052f41bfb6d33e411
  head c79b0f3efdab51e611e8704f3d94f8159338e015
  schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
  typecheck: exit 0 · npm run typecheck
  lint: exit 0 · npm run lint
  arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
  unit: exit 0 · npm run test:unit
  sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
  ==================
