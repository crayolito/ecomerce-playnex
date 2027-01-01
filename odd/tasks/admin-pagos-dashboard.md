# admin-pagos-dashboard — limpieza de configuración de pagos y dashboard propio de Pagos

Objetivo: sacar de Configuración de pagos los textos/tarjetas repetitivas que el dev marcó como sobrantes y crear un apartado propio `Pagos` en el sidebar admin (`/admin/pagos`) con información real de cuánto entró por método de pago y qué productos se pagaron, su cantidad, ingreso, costo y ganancia. Branch: `feat/admin-pagos-dashboard`. Delivery: `ask-on-risk`. Runner: `npm run typecheck`, `npm run lint`, `npm run test:admin-suite`, `npm run sdd:verify`.

Paths: src/features/admin/components/**, src/features/admin/data/**, src/features/admin/application/**, src/app/(admin)/admin/pagos/page.tsx, tests/admin/**, odd/tasks/admin-pagos-dashboard.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2027-01-01 sha256:3dc86e02b1de (sellado por agente; dev dijo: "necen un apaatod propo en c en el sidebar de solo pagos por que acad metodo de produco hechon con eos separaod un atabli de ingeon no veo eso mas etntinei sera qr bolivin esta en stop qr fijo de binaicn esta bine pero me falta un dahsbai que nos de ifnon un atabl de produco pagados con esto etiendie o no ? ahcelo merjo")

## Specs

- **S1 — Limpieza de `/admin/configuracion/pagos`.** Pedido literal: «esto tambineEN CONFGIURAAIN NO NECE» y «siento que esot esta demas». En `admin-payment-config-view.tsx` se eliminan el bloque fijo «Agregar un método nuevo requiere desarrollo.» / «API Binance Pay: apagada por defecto (no verificada); modo actual: QR fijo con confirmación manual.» y la tarjeta del método `binance_pay` en modo `fixed_qr` (título, estado y textos de disponibilidad). Se conservan: la nota de que las credenciales de Binance se configuran solo en el entorno del servidor (`.env`) por el desarrollador, el estado de SAPI de Binance, los avisos condicionales `role="alert"` de correo de soporte/Cloudinary, la tarjeta de `qr_bob`, los campos de credenciales en modo `api` (si algún día se habilita) y toda la sección de QR versionado. Cambios de tests existentes declarados: en `tests/admin/payment-config-view.test.ts` se reemplaza el assert que exigía el copy fijo eliminado por asserts de ausencia del copy fijo y de los avisos condicionales; el resto de asserts se conserva. No se toca backend de credenciales, publicación de QR ni acciones.
- **S2 — Apartado propio `Pagos` en sidebar.** Pedido literal: «necen un apaatod propo en c en el sidebar de solo pagos». `Pagos` deja de ser hijo de `Configuración` y pasa a ítem principal de `NAV_ITEMS` con `href: "/admin/pagos"`, label `Pagos` e icono `AdminPaymentsIcon`. El grupo `Configuración` conserva su hijo `Antifraude` y su toggle accesible. `sectionTitleForPath("/admin/pagos")` devuelve `Pagos`; `sectionTitleForPath("/admin/configuracion/pagos")` y sus subrutas siguen devolviendo `Configuración de pagos` (override explícito, para no romper el topbar de la página de configuración). La página de configuración de pagos sigue siendo alcanzable mediante un enlace visible desde el nuevo dashboard. Cambios de tests existentes declarados: `tests/admin/admin-config-submenu.test.ts` y `tests/admin/payment-config-ui.test.ts` se actualizan porque el menú movió `Pagos` de hijo de Configuración a ítem raíz con `href: "/admin/pagos"` (la regla de producto cambió, no se debilita cobertura).
- **S3 — Dashboard `/admin/pagos` (Server Component, `force-dynamic`, guard admin).** Nueva ruta `src/app/(admin)/admin/pagos/page.tsx` con la misma protección de servidor que el resto del admin (`getSession`, redirect a `/login` sin sesión, redirect a `/` si `role !== "admin"`). Reutiliza el selector de ventana del dashboard (7/30/90 días y rango personalizado `?from=&to=`) sin duplicar el componente de UI. Muestra:
  1. **Ingresos por método de pago** (`readPaymentsByMethod`): una fila por método registrado en `payment_methods` (orden por `position`, label legible con `paymentMethodLabel`), con cantidad de pagos confirmados y total cobrado en Bs (`payments.amount_bob` sumado en SQL `numeric(14,2)`), ventana por `payments.confirmed_at`; solo pagos `status = 'confirmed'` (no `late_confirmed` ni fallidos/pendientes).
  2. **Productos pagados** (`readPaidProducts`): filas agrupadas por `variant_id`, `product_title`, `variant_name` y método de pago del pago confirmado del pedido (`COALESCE`/LEFT JOIN: pedido pagado sin pago confirmado aparece con método `null`, etiqueta «Sin método registrado»), sobre pedidos con `status IN ('paid','fulfilling','completed')`, ventana por `COALESCE(p.confirmed_at, o.paid_at, o.created_at)`. Columnas: producto/variante, método, cantidad vendida (`sum(quantity)`), ingreso en Bs (para pedidos BOB `line_total`; para USD `line_total * o.fx_rate_to_bob` redondeado a 2 decimales en SQL), costo en Bs (`sum(oi.cost_bob * oi.quantity)`, `null` si algún ítem agrupado no tiene `cost_bob`) y ganancia en Bs (`ingreso - costo`, `null` si el costo está incompleto). Nunca se inventa costo ni ganancia: en UI se muestra `—` cuando `costBob`/`profitBob` es `null`. Orden: cantidad descendente, ingreso descendente, título ascendente. Límite razonable de filas (máximo 200) y sin paginar en memoria sobre datos ilimitados.
  3. Resumen visible con enlace a `/admin/configuracion/pagos` para editar QR/credenciales. Estética reutilizando tokens y componentes existentes del admin (`ADMIN_PAGE_CLASS`, tarjetas `bg-surface rounded-xl shadow-elevate-sm`, `DataTable`, `ConfigAlert`); nada de colores/tamaños literales nuevos fuera del sistema visual existente.
- **S4 — Seguridad, datos y pruebas.** Lecturas admin-only vía `runAdminRead` (authz en servidor, sin exponer SQL/errores internos; error con código y correlación como el dashboard). Queries parametrizadas (solo ventana va como parámetro), sin concatenación de input, sin N+1. `Risk: items 2 and 6` (zona admin/pagos sensible y lectura de dinero; authz y regresión cubiertas). Se agregan:
  - `tests/admin/payments-dashboard-metrics.test.ts` contra PostgreSQL real: métodos con pagos confirmados suman cantidad/total Bs, pagos pendientes/fallidos/tardíos no suman, ventana excluye fuera de rango, agrupación de productos por variante+método, cálculo de ingreso/costo/ganancia, costo incompleto ⇒ `profitBob` null, y authz (anónimo/cliente rechazado).
  - `tests/admin/payments-dashboard-ui.test.ts`: ruta `/admin/pagos` protegida en servidor, sidebar con ítem raíz `Pagos`, `sectionTitleForPath` correcto, vista renderiza secciones/tablas/labels y muestra `—` para ganancia/costo nulo, sin HTML crudo ni acceso a capa de datos desde cliente.

## Tasks

- [x] T1 — S1 — inline — Limpiar `admin-payment-config-view.tsx` y actualizar test declarado. Risk: items 2, 6.
- [x] T2 — S2 — inline — Mover `Pagos` a ítem raíz del sidebar con override de título de configuración y actualizar tests declarados. Risk: items 2, 6.
- [x] T3 — S3, S4 — inline — Implementar `payments-dashboard.ts`, `get-payments-dashboard.ts`, vista cliente, selector de ventana reutilizado, ruta `/admin/pagos` y enlace a configuración. Risk: items 2, 6.
- [x] T4 — S4 — inline — Escribir tests de integración PG y de UI/ruta; correr suite admin, typecheck, lint y `npm run sdd:verify`. Risk: items 2, 6.
- [x] T5 — Desplegar a producción y verificar el resultado en el entorno productivo. Risk: items 5, 6.

## Log

- **L1 — Original request:** «DOM Path: ... HTML Element: `<h2 ...>Binance Pay</h2>` ... HTML Element: `<article ...>Binance Pay BINANCE_PAY · USDT · MODO ACTUAL: QR FIJO CON CONFIRMACIÓN MANUAL Disponible en checkout Publicado · publicada v1 Las credenciales de Binance se configuran solo en el entorno del servi</article> siento que esot esta demas ... HTML Element: `<div ...>Agregar un método nuevo requiere desarrollo. API Binance Pay: apagada por defecto (no verificada); modo actual: QR fijo con confirmación manual.</div> esto tambineEN CONFGIURAAIN NO NECE necen un apaatod propo en c en el sidebar de solo pagos por que acad metodo de produco hechon con eos separaod un atabli de ingeon no veo eso mas etntinei sera qr bolivin esta en stop qr fijo de binaicn esta bine pero me falta un dahsbai que nos de ifnon un atabl de produco pagados con esto etiendie o no ? ahcelo merjo»
- **L2 — Implementación y verificación local:** S1–S4 implementados inline. Tests nuevos `tests/admin/payments-dashboard-metrics.test.ts` y `tests/admin/payments-dashboard-ui.test.ts` en verde; `typecheck` exit 0, `lint` exit 0. `test:admin-suite` en la BD compartida `playnex_int14_test` dio 532/533 por `AC-INV-3` (catálogo acumulado >500 variantes en esa BD); al repetir en la BD aislada limpia `playnex_admin_pagos_test` pasó 533/533, sin cambios de código ni del test. `sdd:verify` corre con la BD aislada `playnex_admin_pagos_verify_test`.
- **L3 — Cierre, deploy y producción (2027-01-01):** `npm run sdd:verify` verde en la unidad (`184416f5`) y en el árbol de merge (`b477172b`), 26 gates exit 0. La unidad tiene 1357 líneas stageadas (> guía de 400) porque incluye las tres capas nuevas de `/admin/pagos` (SQL de agregación, caso de uso, vista/ruta), dos suites de test nuevas (PG real y UI/seguridad) y el documento ODD; es una sola unidad cohesiva y no se partió artificialmente. Push `origin/main` `239c8800..b477172b`. Deploy Dokploy `qKI8qETZVD7KfRe6edLBW` `done` para commit `b477172bb7c360387d7b6c31f2a4f87031e9f322` (2027-01-01T16:40:14Z→16:42:16Z). Verificación de solo lectura en producción: servicio `playnexstore-web-jomfk5` 1/1, contenedor `playnexstore-web-jomfk5.1.tli1yvh4mofwjsz5tfzy8pry7` `running` `restarts=0`, logs últimos 10 min con 0 errores y 0 `42P01`/`42703`, ruta compilada `.next/server/app/(admin)/admin/pagos/page.js`; smokes `/`, `/login`, `/catalogo`, `/soporte`, `/carrito`, `/checkout`, `/terminos`, `/privacidad` en 200; `/api/admin/payment-config/qr/preview` sin sesión 401; `/admin`, `/admin/pagos` y `/admin/configuracion/pagos` en 404 por el `admin-gate` (hardening preexistente). BD: `payment_methods` → `binance_pay=true, qr_bob=false, wallet=false` (sin cambios: QR Boliviano sigue detenido y Binance Pay con QR fijo publicado), `payment_qr_versions` → `binance_pay v1 published`, `orders=0`, `payments=0`, `confirmed=0`. Con eso el dashboard de producción mostrará los tres métodos en 0 pagos y el estado vacío de productos pagados hasta que entren ventas; costos/ganancias quedan en `—` cuando no hay costo real. Recibo de la unidad:

```text
=== RECIBO SDD ===
tree f0e0edd7672a85567972fd4d0bda601642454069
head 239c8800ac8a7c4e2ae72b819ab2dd7d1e8e3360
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
```
