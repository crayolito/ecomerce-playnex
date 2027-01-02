# pedidos-montos-ticket-categorias — montos a 2 decimales, ticket por pedido y categorías sin duplicados

Objetivo: corregir el detalle de pedido del admin con pagos Binance de más de 2 decimales, permitir que el cliente cree un ticket/conversación con motivo bajo su pedido, y limpiar categorías duplicadas visibles en local. Cambios solo locales, sin deploy.

Paths: src/features/admin/lib/order-format.ts, src/features/admin/components/admin-product-filters.tsx, src/features/cuenta/components/order-chat-button.tsx, src/app/(cuenta)/cuenta/ordenes/page.tsx, tests/admin/order-format.test.ts, tests/cuenta/order-chat-ticket.test.ts, odd/tasks/pedidos-montos-ticket-categorias.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2027-01-01 sha256:45726f23e7b4 (sellado por agente; dev dijo: "local que esta oednei a produciin quiero subit odo mgariicon todo limoiez atido")

## Specs

### S1 — Montos de dinero visibles a 2 decimales en toda la tienda
- Pedido literal: «1. arreglao en toda al tienda manejaremo 2 deciamels».
- Los montos de pago mostrados en el panel de pedidos (drawer de detalle y fila expandida) se formatean con 2 decimales mediante `formatStoreMoney`, tolerando la escala extendida de pagos Binance (`6.00574` → `USD 6,01`) sin lanzar `amountToCents: monto decimal inválido`.
- El monto exacto con 5 decimales que se muestra/copia en la pantalla de pago Binance no cambia (es necesario para identificar la transferencia).

### S2 — Ticket/conversación con motivo bajo el pedido desde Mi cuenta
- Pedido literal: «2. eso te iba a decir cuando entramos a pediso del cleitne es una lista bien bonito compacatada por un pedido tiene variso produco no va pmostorna tien opcions para ver el por que solo hay chat si el cleinte tiene queja que no le llego algun produco inemdin o tien algun producon de tnrega manual quedo claro ? cone so hablar o crea ticket crea una coneri bajoe se pedio peude ser un quej cosais asi».
- En `/cuenta/ordenes`, el botón de soporte del pedido abre un formulario breve para describir el problema (1 a 280 caracteres) y, al confirmar, crea la conversación `order_issue` asociada a ese pedido con la nota incluida, y navega al hilo `/cuenta/soporte-garantias/<id>` reutilizando el contrato existente `POST /api/chat/conversations`.
- El botón de entrega manual (`manual_request`) conserva su comportamiento actual (abre el hilo directo).

### S3 — Categorías duplicadas y técnicas fuera de circulación en local
- Pedido literal: «3. arregla que nos e dublique esto ee en local todai noe sta ean producon».
- En la base local se ocultan (status `hidden`) las categorías duplicadas vacías `gif-card` (`Gif Card`) y `software-apps` (`Software & Apps`), previo dump de respaldo.
- El filtro de categorías del listado de productos del admin solo ofrece categorías activas, de modo que no muestra categorías técnicas ocultas.

### S4 — Verificación y riesgo
- Tests focalizados: formato de monto extendido, flujo de ticket con nota y filtro de categorías activas.
- Riesgo: ítem 3 (cambia UI/copy de cuenta y admin sin renombrar contratos) e ítem 1 solo local (oculta categorías en BD local, no borra datos).
- El commit, merge, push y deploy a producción se ejecutan junto con `odd/tasks/deploy-prod-enero-2027.md` por pedido posterior del dev («local que esta oednei a produciin quiero subit odo mgariicon todo limoiez atido»). La limpieza de categorías (S3) sigue siendo solo de la BD local.

## Tasks

- [x] T1 (S1) — `formatOrderAmount` usa `formatStoreMoney`; test de monto extendido.
- [x] T2 (S2) — Formulario de ticket con nota en `OrderChatButton` y `/cuenta/ordenes`; test.
- [x] T3 (S3) — Dump y ocultar categorías duplicadas en BD local; filtro admin solo activas.
- [x] T4 (S4) — Typecheck/lint y tests focalizados.

## Log

- L1 — Pedido del dev (2027-01-01): «1. arreglao en toda al tienda manejaremo 2 deciamels / 2. ... crear ticket crea una coneri bajoe se pedio ... / 3. arregla que nos e dublique esto ee en local todai noe sta ean producon / 4. no te etnein / 5. no entendi».
- L2 — T1: `formatOrderAmount` ahora usa `formatStoreMoney` (muestra 2 decimales y redondea half-up; el monto exacto del QR Binance no se toca). Verificado en navegador: drawer de `PX-001032` abre y muestra `USD 5,50` sin error. Test `tests/admin/order-format.test.ts` verde.
- L3 — T2: `OrderChatButton` con `promptNote` pide motivo (1–280) y lo envía como `note` en `POST /api/chat/conversations` con `topic: "order_issue"` + `orderId`; `/cuenta/ordenes` lo activa para el botón de soporte, mantiene el chat de entrega manual directo. Verificado en navegador: el formulario aparece con textarea maxlength 280, contador y botón «Crear ticket». Tests `tests/cuenta/order-chat-ticket.test.ts` y `tests/cuenta/account-ui.test.ts` verdes (15/15 con los nuevos).
- L4 — T3: dump de `categories` en `.sdd/backups/categories-20270101T205111Z.json`; ocultadas en BD local `gif-card` y `software-apps` (status `hidden`). Filtro de categorías del admin solo muestra activas y sin duplicados (`Gift Cards` una sola vez; sin categorías técnicas). Verificado en `/admin/productos` y home.
- L5 — T4: typecheck OK; eslint de archivos tocados OK; sin commit/push/deploy por pedido explícito de mantenerlo local.
- L6 — Cierre, merge y deploy a producción (2027-01-01/02): por pedido posterior del dev («local que esta oednei a produciin quiero subit odo mgariicon todo limoiez atido») se subió junto con `admin-proveedores-pagos-bd` (spec S4 actualizada y re-aprobada): commit `68fd5402`, merge `6888344d` en `main`, push a `origin/main`, migración `0061` aplicada en `playnex_pgprod` con dump previo y deploy Dokploy `Vg-uA3n09Zko6G3-KaAoO` `done`; producción verificada (smokes 200, `/admin` 404, contenedor 1/1 sin errores). La limpieza de categorías de S3 quedó solo en la BD local. Recibo completo en `odd/tasks/deploy-prod-enero-2027.md`.
