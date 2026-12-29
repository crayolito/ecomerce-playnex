# deploy-prod-precios-region-billetera-usd — migraciones 0053–0054 y deploy de main en producción

Objetivo: llevar a producción `precios-region-entrega-billetera-usd`: dump previo, migraciones `0053` y `0054` en `playnex_pgprod` y deploy de `main` en Dokploy.

Paths: odd/tasks/deploy-prod-precios-region-billetera-usd.md, docs/ops/postgres-produccion.md, docs/backups-go-live.md
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-29 sha256:125c39a44c91 (sellado por agente; dev dijo: "dale subilo todo migraicon todo no quiero nada pendiente por favor")

## Specs

- Pedido: «dale subilo todo migraicon todo no quiero nada pendiente por favor». Responde al plan de cinco pasos: revisar datos, respaldo, merge y push, migraciones y deploy seguidos, prueba en producción.
- **S1 — Datos revisados antes, en solo lectura.** Si un saldo no cuadra o un precio no entra en la migración, se para y se avisa.
- **S2 — Dump antes de migrar.** `prod-migrate.mjs apply` sin `--no-dump`. El dump queda en el mismo VPS: sirve para volver atrás, no reemplaza al backup automático externo, que sigue pendiente del dev.
- **S3 — Merge a `main` con recibo SDD completo y push.**
- **S4 — Migraciones `0053` y `0054` y deploy de `web` (`BkJWAT5796PoXLsaCUlX2`) uno detrás del otro.** Esperado: `applied=52 max=0054 pending=0` y deployment `done` con el commit de `main`.
- **S5 — Verificación.** Los precios de cliente y revendedor quedan iguales a los de antes; rutas públicas en 200, `/admin` cerrado sin cookie, logs sin errores.
- Vuelta atrás: redeploy del commit anterior + `down` de `0054` y `0053`, o restaurar el dump.
- Riesgo: items 1, 2, 3 y 5 (migraciones, contratos y deploy de producción).

## Tasks

- [x] T1 — S1 — revisión de datos en solo lectura.
- [ ] T2 — S3 — merge, recibo y push.
- [ ] T3 — S2, S4 — dump, migraciones y deploy.
- [ ] T4 — S5 — verificación en producción y cierre de documentos.

## Log

- L1 (2026-12-29): Pedido del dev: «dale subilo todo migraicon todo no quiero nada pendiente por favor».
- L2 (2026-12-29): Producción antes de tocar nada: `applied=50 max=0052 pending=2`; 0 billeteras, 0 movimientos, 0 recargas, 0 reembolsos, 0 pedidos, 1 usuario admin; tasa 6,96; 1.723 variantes (1.721 de proveedor atadas al costo con 0 % y 2 de Cuentas del admin); margen mínimo, comisión y descuento global en 0. Nada bloquea `0053` ni `0054`. Se guardaron los precios de las 1.723 variantes para comparar después.
