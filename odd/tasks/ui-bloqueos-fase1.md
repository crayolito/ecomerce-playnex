# ui-bloqueos-fase1 — bloqueos funcionales y confianza de la auditoría UI

Objetivo: resolver los bloqueos funcionales y de confianza listados en `docs/auditoria-ui/INFORME.md` sin cambiar el estilo visual. Branch: `feat/ui-bloqueos-fase1`. Runner: `npm run test:storefront`, `test:checkout`, `test:home-editable`, `test:paginas`, `test:cuenta`.

Paths: src/features/cart-view/**, src/features/product-detail/**, src/features/checkout/**, src/features/shop-home/**, src/features/cuenta/**, src/features/support/**, src/features/auth-pages/**, src/app/(shop)/**, src/app/(cuenta)/**, src/app/layout.tsx, data/home-editable.ts, data/shop-home.ts, data/checkout-pago.ts, data/checkout-pago.types.ts, data/product-detail.ts, data/product-detail.types.ts, data/support.ts, tests/storefront/**, tests/checkout/**, tests/home-editable/**, tests/paginas/**, tests/cuenta/**, tests/catalogo/**, docs/auditoria-ui/**
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-20 sha256:65033085ab9a (sellado por agente; dev dijo: "ARREGLA (cada uno con su ID del informe)")

## Specs

- **S1 (UI-015, UI-016)** — "Editar" en el carrito navega a `/productos/<slug>` con la variante y los datos precargados. Los CTA de carrito vacío y "Seguir comprando" van a `/catalogo`.
- **S2 (UI-009, UI-010, UI-011, UI-012, UI-014)** — Descripciones legacy: limpiar HTML heredado para que no se vean `<br>` literales, sanitizado y sin romper el texto. Tabs del producto accesibles por teclado (patrón ARIA completo: flechas, Home, End) y sin pestañas vacías. Campos del proveedor con labels humanos ("ID de jugador", "Servidor"), ayuda, ejemplo, `inputMode` numérico cuando corresponda y mensajes de error específicos. CTA del producto "Agregar al carrito · Bs X".
- **S3 (UI-017, UI-018, UI-019, UI-020, UI-036)** — "Continuar con Google" en checkout usa el mismo flujo OAuth que `/login` y vuelve a `/checkout`; si Google no está disponible, no se muestra. Stepper visible "Datos → Pago → Confirmación"; botones con monto y método ("Ir al pago · Bs X", "Pagar Bs X con QR"). Aviso legal del checkout nunca se oculta en silencio: si términos o privacidad no están publicados, muestra aviso visible y TODO de contenido; grupo Legal en el footer. Métodos de pago de Home y checkout salen de `payment_methods` habilitados; quitar métodos falsos (Transferencia, Tarjeta) y logos placeholder. Radios de pago accesibles por teclado (patrón ARIA completo).
- **S4 (UI-006, UI-007, UI-021, UI-022, UI-023, UI-025, UI-034, UI-037)** — Errores de formulario con `danger`, no azul. Reemplazar clase inexistente `shadow-elevate`. Estados vacíos con una acción concreta (soporte sin canales, billetera, garantías), sin mensajes técnicos. Header: "Iniciar sesión" sin sesión y "Mi cuenta" con sesión; acceso a cuenta visible en móvil. Todos los inputs con texto de 16px en móvil. Menú de cuenta con todas las secciones (Gift Cards, Soporte y Garantías), enlace "Volver a la tienda" y drawer móvil con focus trap y Escape. Español unificado, corregir "Gif Card", metadata SEO real, quitar "productos digitales genéricos" del footer.
- **S5 (cierre)** — Rama propia, commits pequeños por grupo de IDs, sin atribución a IA. Validación con lint, typecheck y tests. Capturas antes/después en 390 y 1440 de carrito, producto, checkout y cuenta en `docs/auditoria-ui/capturas/fase1/`. Sin merge a main hasta aprobación del dev.

## Tasks

- [ ] T1 — S1 — inline — carrito/catálogo
- [ ] T2 — S2 — inline — producto
- [ ] T3 — S3 — inline — checkout/pagos/legal
- [ ] T4 — S4 — inline — header/cuenta/estados vacíos/tokens
- [ ] T5 — S5 — inline — validación y capturas

## Log

- L1 (2026-12-19): Pedido original del dev en chat (arreglo de IDs UI de `docs/auditoria-ui/INFORME.md`, rama propia, commits por grupo, capturas y sin merge a main). Autorización textual: "ARREGLA (cada uno con su ID del informe)".
