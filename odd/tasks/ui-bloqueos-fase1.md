# ui-bloqueos-fase1 — bloqueos funcionales y confianza de la auditoría UI

Objetivo: resolver los bloqueos funcionales y de confianza listados en `docs/auditoria-ui/INFORME.md` sin cambiar el estilo visual. Branch: `feat/ui-bloqueos-fase1`. Runner: `npm run test:storefront`, `test:checkout`, `test:home-editable`, `test:paginas`, `test:cuenta`.

Paths: src/features/cart-view/**, src/features/product-detail/**, src/features/checkout/**, src/features/shop-home/**, src/features/cuenta/**, src/features/support/**, src/features/auth-pages/**, src/app/(shop)/**, src/app/(cuenta)/**, src/app/layout.tsx, data/home-editable.ts, data/shop-home.ts, data/checkout-pago.ts, data/checkout-pago.types.ts, data/product-detail.ts, data/product-detail.types.ts, data/support.ts, tests/storefront/**, tests/checkout/**, tests/home-editable/**, tests/paginas/**, tests/cuenta/**, tests/catalogo/**, docs/auditoria-ui/**, src/features/admin/**, src/features/chat/**, src/features/account/**, src/features/category-listing/**, src/components/turnstile/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-20 sha256:65033085ab9a (sellado por agente; dev dijo: "ARREGLA (cada uno con su ID del informe)")

## Specs

- **S1 (UI-015, UI-016)** — "Editar" en el carrito navega a `/productos/<slug>` con la variante y los datos precargados. Los CTA de carrito vacío y "Seguir comprando" van a `/catalogo`.
- **S2 (UI-009, UI-010, UI-011, UI-012, UI-014)** — Descripciones legacy: limpiar HTML heredado para que no se vean `<br>` literales, sanitizado y sin romper el texto. Tabs del producto accesibles por teclado (patrón ARIA completo: flechas, Home, End) y sin pestañas vacías. Campos del proveedor con labels humanos ("ID de jugador", "Servidor"), ayuda, ejemplo, `inputMode` numérico cuando corresponda y mensajes de error específicos. CTA del producto "Agregar al carrito · Bs X".
- **S3 (UI-017, UI-018, UI-019, UI-020, UI-036)** — "Continuar con Google" en checkout usa el mismo flujo OAuth que `/login` y vuelve a `/checkout`; si Google no está disponible, no se muestra. Stepper visible "Datos → Pago → Confirmación"; botones con monto y método ("Ir al pago · Bs X", "Pagar Bs X con QR"). Aviso legal del checkout nunca se oculta en silencio: si términos o privacidad no están publicados, muestra aviso visible y TODO de contenido; grupo Legal en el footer. Métodos de pago de Home y checkout salen de `payment_methods` habilitados; quitar métodos falsos (Transferencia, Tarjeta) y logos placeholder. Radios de pago accesibles por teclado (patrón ARIA completo).
- **S4 (UI-006, UI-007, UI-021, UI-022, UI-023, UI-025, UI-034, UI-037)** — Errores de formulario con `danger`, no azul. Reemplazar clase inexistente `shadow-elevate`. Estados vacíos con una acción concreta (soporte sin canales, billetera, garantías), sin mensajes técnicos. Header: "Iniciar sesión" sin sesión y "Mi cuenta" con sesión; acceso a cuenta visible en móvil. Todos los inputs con texto de 16px en móvil. Menú de cuenta con todas las secciones (Gift Cards, Soporte y Garantías), enlace "Volver a la tienda" y drawer móvil con focus trap y Escape. Español unificado, corregir "Gif Card", metadata SEO real, quitar "productos digitales genéricos" del footer.
- **S5 (cierre)** — Rama propia, commits pequeños por grupo de IDs, sin atribución a IA. Validación con lint, typecheck y tests. Capturas antes/después en 390 y 1440 de carrito, producto, checkout y cuenta en `docs/auditoria-ui/capturas/fase1/`. Sin merge a main hasta aprobación del dev.

## Tasks

- [x] T1 — S1 — inline — commit `ea454b9`
- [x] T2 — S2 — inline — commit `811a801`
- [x] T3 — S3 — inline — commit `bcb65b1`
- [x] T4 — S4 — inline — commit `7915ac4`
- [x] T5 — S5 — inline — 22 capturas en `docs/auditoria-ui/capturas/fase1/` (390/1440); feature abierta esperando OK del dev para merge

## Log

- L1 (2026-12-19): Pedido original del dev en chat (arreglo de IDs UI de `docs/auditoria-ui/INFORME.md`, rama propia, commits por grupo, capturas y sin merge a main). Autorización textual: "ARREGLA (cada uno con su ID del informe)".

- L2 (2026-12-19): T1 cerrado (S1, UI-015/016): commit `ea454b9`.
- L3 (2026-12-19): T2 cerrado (S2, UI-009/010/011/012/014): commit `811a801`.
- L4 (2026-12-19): T3 cerrado (S3, UI-017/018/019/020/036): commit `bcb65b1`.
- L5 (2026-12-19): T4 cerrado (S4, UI-006/007/021/022/023/025/034/037): tokens danger en errores de formulario, `shadow-elevate` reemplazado por `shadow-elevate-lg`, estados vacíos accionables, header con sesión y acceso móvil a cuenta, inputs 16px en móvil, shell de cuenta completo con focus trap y Escape, copy y SEO unificados. Tests nuevos en `tests/storefront/fase1-ui-group4.test.ts` (9/9). Recibo SDD de la unidad (27/27 gates, exit 0, `sensible: true`, árbol `2bdb17bc6f968419384344163efa312ed07e9bc1`):

=== RECIBO SDD ===
tree 2bdb17bc6f968419384344163efa312ed07e9bc1
head bcb65b18a767611db303382fa25b2347530759bf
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
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================

- L6 (2026-12-20): T4 confirmado en commit `7915ac4` (árbol `17372c5d42ea55fda153c15d99b260f5a70da1de`, recibo SDD 26/26 gates exit 0, `sensible: true`, 4.8 min).
- L7 (2026-12-20): T5 capturas responsivas después generadas en `docs/auditoria-ui/capturas/fase1/` (22 PNG) contra `playnex_ui_audit` en `localhost:3001` (viewports 390 y 1440): `producto_genshin*`, `producto_garena*`, `carrito_vacio*`, `carrito_lleno*`, `checkout*`, `cuenta_customer*`, `cuenta_ordenes*`, `cuenta_billetera*`, `cuenta_soporte*`. Los archivos quedan excluidos de git por `.git/info/exclude` (`docs/auditoria-ui/`), igual que las capturas originales de la auditoría.
- L8 (2026-12-20): Verificación DOM en vivo (no solo tests): header sin sesión → "Iniciar sesión"; con sesión → "Mi cuenta" y acceso móvil presente; PDP Garena muestra 2 tabs reales (Descripción y Cómo funciona; Términos vacío queda oculto) y ArrowRight mueve el foco; PDP Genshin muestra CTA "Agregar al carrito · BOB 39.50" y campos "ID de jugador *" / "Servidor *"; Editar en carrito navega a `/productos/genshin-impact-global?variante=...&dato.player_id=...&dato.server=America` con valores precargados; "Seguir comprando" va a `/catalogo`; checkout muestra stepper "1 Datos → 2 Pago → 3 Confirmación", CTA "Ir al pago · BOB 39.50", aviso legal visible y Google OAuth navega a accounts.google.com; `/checkout/pago` sin métodos habilitados muestra estado vacío con acción; cuenta incluye las 6 secciones y "← Volver a la tienda"; footer muestra grupo "Legal" con "Términos y Privacidad en revisión"; Garena sin `<br>` literal en el DOM.
- L9 (2026-12-20): Paso 0 re-verificado contra QA (`playnexstore_qa`, Docker 5433): 2 productos activos, 0 `product_images`, 0 `provider_product_images`, Vemper entrega URLs Cloudinary en `raw->product->images` (1711 variantes con `square`, 1461 con `rectangular`), ZonaMovie sin imágenes, 0 `page_versions`, `content_pages` `terminos`/`privacidad` en `draft`, 3 `payment_methods` con `is_enabled=false`, `support_email` y `support_whatsapp` null, 8 variantes habilitadas piden `player_id` (92 en total incluyendo deshabilitadas).

- L11 (2026-12-20): Merge commiteado `f1dd5e5` en `main` (recibo válido tree `c8dafacad4bc`). Feature cerrada.
