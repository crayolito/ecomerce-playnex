# deploy-prod-precios-region-billetera-usd — migraciones 0053–0054 y deploy de main en producción

Objetivo: llevar a producción `precios-region-entrega-billetera-usd`: dump previo, migraciones `0053` y `0054` en `playnex_pgprod` y deploy de `main` en Dokploy.

Paths: odd/tasks/deploy-prod-precios-region-billetera-usd.md, docs/ops/postgres-produccion.md, docs/backups-go-live.md, db/migrations/0055_wallet_payments_app_grants.sql, db/schema.sql, scripts/pg-grants.test.mjs, .cursor/skills/database/schema/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-29 sha256:84af3f8837e8 (sellado por agente; dev dijo: "dale subilo todo migraicon todo no quiero nada pendiente por favor")

## Specs

- Pedido: «dale subilo todo migraicon todo no quiero nada pendiente por favor». Responde al plan de cinco pasos: revisar datos, respaldo, merge y push, migraciones y deploy seguidos, prueba en producción.
- **S1 — Datos revisados antes, en solo lectura.** Si un saldo no cuadra o un precio no entra en la migración, se para y se avisa.
- **S2 — Dump antes de migrar.** `prod-migrate.mjs apply` sin `--no-dump`. El dump queda en el mismo VPS: sirve para volver atrás, no reemplaza al backup automático externo, que sigue pendiente del dev.
- **S3 — Merge a `main` con recibo SDD completo y push.**
- **S4 — Migraciones `0053` y `0054` y deploy de `web` (`BkJWAT5796PoXLsaCUlX2`) uno detrás del otro.** Esperado: `applied=52 max=0054 pending=0` y deployment `done` con el commit de `main`.
- **S5 — Verificación.** Los precios de cliente y revendedor quedan iguales a los de antes; rutas públicas en 200, `/admin` cerrado sin cookie, logs sin errores.
- **S6 — Permisos que faltaban (`0055`).** La app no puede leer ni escribir `wallet_topups`, `payment_late_confirmations` ni `binance_sapi_sync_state`: sin eso no andan las recargas de billetera ni la conciliación con Binance. Se le da SELECT, INSERT y UPDATE, sin DELETE, igual que en la `0049`. No toca datos.
- Vuelta atrás: redeploy del commit anterior + `down` de `0054` y `0053`, o restaurar el dump.
- Riesgo: items 1, 2, 3 y 5 (migraciones, contratos y deploy de producción).

## Tasks

- [x] T1 — S1 — revisión de datos en solo lectura.
- [x] T2 — S3 — merge, recibo y push.
- [x] T3 — S2, S4 — dump, migraciones y deploy.
- [x] T4 — S6 — migración `0055` con prueba, aplicada y comprobada.
- [x] T5 — S5 — verificación en producción y cierre de documentos.

## Log

- L1 (2026-12-29): Pedido del dev: «dale subilo todo migraicon todo no quiero nada pendiente por favor».
- L2 (2026-12-29): Producción antes de tocar nada: `applied=50 max=0052 pending=2`; 0 billeteras, 0 movimientos, 0 recargas, 0 reembolsos, 0 pedidos, 1 usuario admin; tasa 6,96; 1.723 variantes (1.721 de proveedor atadas al costo con 0 % y 2 de Cuentas del admin); margen mínimo, comisión y descuento global en 0. Nada bloquea `0053` ni `0054`. Se guardaron los precios de las 1.723 variantes para comparar después.
- L3 (2026-12-29): Merge `4684015` con recibo completo (26 de 26 en verde, tree `8aeb3d9d`). El primer intento dio rojo porque el Postgres de pruebas local estaba apagado; se levantó con `npm run pg:up`.
- L4 (2026-12-29): Dump `/root/playnex-dumps/pre-prod-migrate-0053-0054-20261229T142335Z.dump` (567 entradas) y `0053` + `0054` aplicadas: `applied=52 max=0054 pending=0`. Push y deploy `0N_qrq6xBabYcCghasusj` en `done` con `4684015`; se disparó por API porque el push no generó deployment en 30 s.
- L5 (2026-12-29): Los 1.723 precios de cliente y revendedor quedaron iguales a los de antes; ninguna variante sin base. `/`, `/login`, `/register`, `/catalogo`, `/soporte`, `/carrito`, `/checkout` en 200; `/admin` en 404 sin cookie; `/cuenta` y `/cuenta/billetera` redirigen a login; job sin bearer en 401; contenedor sin reinicios y logs sin errores. Apex muestra Bs 246,80 (35,46 × 6,96).
- L6 (2026-12-29): Hallazgo previo a este deploy: tres tablas creadas por `playnex_pgprod` en `0042`, `0050` y `0051` quedaron sin permisos para `playnex_app_prod`. Las pruebas no lo ven porque usan el dueño de la base. Se agrega S6. RED: la prueba falla sin la migración; GREEN: 6 de 6 en `test:pg-grants`.
- L7 (2026-12-29): `ad2d354` con recibo completo (26 de 26, tree `6b33cfc7`). Dump `pre-prod-migrate-0055-20261229T143726Z.dump` y `0055` aplicada: `applied=53 max=0055 pending=0`; las tres tablas quedaron con SELECT, INSERT y UPDATE para la app. Deploy `PxzYH8yGp8pxDCYom-hBW` en `done` con `ad2d354`.
- L8 (2026-12-29): Rutas públicas en 200, `/admin` en 404 sin cookie, job sin bearer en 401, tareas programadas de proveedores, pagos, fraude y entregas en `ok`, 0 errores en logs. Una variante nueva de proveedor entró después de la migración con el formato nuevo.
- L9 (2026-12-29): **Sin probar en producción:** compra, entrega inmediata, recarga de billetera y conciliación con Binance. No hay compradores ni pedidos, y Binance se consulta solo con un cobro pendiente. Están cubiertas por las pruebas contra base real local.
- L10 (2026-12-29): Fuera de alcance, para el dev: backup automático externo sin configurar; `flujo`, `zona-movie` y dos de iTunes activos pero con todas sus categorías ocultas (dan 404); en FLUJO el revendedor paga 34 y el cliente 23, así estaba cargado antes de migrar.
