# deploy-prod-enero-2027 — subir a producción todo lo pendiente en local

Objetivo: llevar a producción el trabajo local pendiente (`admin-proveedores-pagos-bd` y `pedidos-montos-ticket-categorias`), aplicar la migración aditiva `0061_auditoria_bd_indices.sql` en `playnex_pgprod` y desplegar en Dokploy.

Paths: odd/tasks/deploy-prod-enero-2027.md, odd/tasks/admin-proveedores-pagos-bd.md, odd/tasks/pedidos-montos-ticket-categorias.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2027-01-01 sha256:fbf7b335f6a5 (sellado por agente; dev dijo: "local que esta oednei a produciin quiero subit odo mgariicon todo limoiez atido")

## Specs

- **S1 — Pedido textual del dev:** «local que esta oednei a produciin quiero subit odo mgariicon todo limoiez atido». Incluye todo el trabajo local pendiente de los documentos `admin-proveedores-pagos-bd.md` y `pedidos-montos-ticket-categorias.md`.
- **S2 — Verificación, commit, merge y push.** Stagear todo lo pendiente, `npm run sdd:verify` verde (gates + gatesSensibles) con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` y una base de test aislada limpia; commit en rama, merge `--no-ff --no-commit` verificado a `main` y push a `origin/main`.
- **S3 — Migración en producción.** `prod-migrate status` y aplicar `0061_auditoria_bd_indices.sql` en `playnex_pgprod` (aditiva, solo índices; con el dump previo por defecto del script). No se ejecutan borrados ni operaciones destructivas.
- **S4 — Deploy Dokploy.** Disparar `application.deploy` de `web` (`BkJWAT5796PoXLsaCUlX2`) y esperar el deployment `done` con el commit de `main`.
- **S5 — Verificación en producción y cierre.** Servicio 1/1, contenedor `running` sin restarts ni errores nuevos en logs; smokes públicos (`/`, `/login`, `/catalogo`, `/soporte`, `/carrito`, `/checkout`, `/terminos`, `/privacidad`) en 200 y `/admin` en 404; índices de la migración presentes en `playnex_pgprod`; cerrar los documentos ODD y pushear solo los docs.

## Tasks

- [x] **T1** (S2) — Verificar, commitear en rama, mergear a `main` con recibo verde y pushear.
- [x] **T2** (S3) — Aplicar la migración 0061 en `playnex_pgprod` con dump previo.
- [x] **T3** (S4, S5) — Deploy en Dokploy, verificación en producción y cierre de documentos.

## Log

- **L1 — Pedido del dev (2027-01-01, verbatim):** «local que esta oednei a produciin quiero subit odo mgariicon todo limoiez atido».
- **L2 — T1:** `npm run sdd:verify` verde (26/26 gates) con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` y base aislada limpia `playnex_deploy_enero2027b_test` en la rama; commit `68fd5402` en `feat/admin-proveedores-pagos-bd`. El primer intento falló por variables viejas heredadas en el shell (`DATABASE_URL` apuntaba a `playnexstore_qa` y `NODE_ENV=development`), no por el código. Merge `--no-ff --no-commit` a `main` con `sdd:verify` verde en el árbol de merge (base aislada `playnex_deploy_enero2027c_test`) y commit `6888344d`; push a `origin/main` (`1cc21154..6888344d`). Pre-commit y pre-push gate verdes (zona sensible cubierta por los docs). Unidad de 6420 líneas / 114 archivos: una sola unidad cohesiva (admin/proveedores/pagos por método + auditoría de BD + documentos ODD).
- **L3 — T2:** `prod-migrate status` → `applied=58 max=0060 pending=1` (`0061_auditoria_bd_indices.sql`). `prod-migrate apply` con dump previo `/root/playnex-dumps/pre-prod-migrate-0061-20270102T020547Z.dump` (573 entradas) → `aplicado 0061 ok`, `applied=59 max=0061 pending=0`. Índices verificados en `playnex_pgprod`: 19/19 presentes. Aditiva (solo índices; sin borrado de datos).
- **L4 — T3:** Deploy Dokploy `Vg-uA3n09Zko6G3-KaAoO` `done` (2027-01-02T02:06:04Z→02:08:42Z, título «Merge branch 'feat/admin-proveedores-pagos-bd'», `errorMessage: null`). Producción: servicio `playnexstore-web-jomfk5` 1/1, contenedor `playnexstore-web-jomfk5.1.ysctxfuflgkp2kbbmt9s2u3to` `running` sin restarts, 0 errores/`42P01`/`42703` en logs de 15 min. Smokes: `/`, `/login`, `/catalogo`, `/soporte`, `/carrito`, `/checkout`, `/terminos`, `/privacidad` en 200; `/admin` 404; `/api/admin/payment-config/qr/preview` 401. Docs cerrados.
- **Recibo SDD (árbol de merge, 2027-01-02):**

```text
=== RECIBO SDD ===
tree 1787485524b29eb20812b4869559da6c766bb318
head 1cc21154a848af89bb7ac473a00244f3537860cf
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
```
