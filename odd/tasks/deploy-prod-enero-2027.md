# deploy-prod-enero-2027 — subir a producción todo lo pendiente en local

Objetivo: llevar a producción el trabajo local pendiente (`admin-proveedores-pagos-bd` y `pedidos-montos-ticket-categorias`), aplicar la migración aditiva `0061_auditoria_bd_indices.sql` en `playnex_pgprod` y desplegar en Dokploy.

Paths: odd/tasks/deploy-prod-enero-2027.md, odd/tasks/admin-proveedores-pagos-bd.md, odd/tasks/pedidos-montos-ticket-categorias.md
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2027-01-01 sha256:fbf7b335f6a5 (sellado por agente; dev dijo: "local que esta oednei a produciin quiero subit odo mgariicon todo limoiez atido")

## Specs

- **S1 — Pedido textual del dev:** «local que esta oednei a produciin quiero subit odo mgariicon todo limoiez atido». Incluye todo el trabajo local pendiente de los documentos `admin-proveedores-pagos-bd.md` y `pedidos-montos-ticket-categorias.md`.
- **S2 — Verificación, commit, merge y push.** Stagear todo lo pendiente, `npm run sdd:verify` verde (gates + gatesSensibles) con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` y una base de test aislada limpia; commit en rama, merge `--no-ff --no-commit` verificado a `main` y push a `origin/main`.
- **S3 — Migración en producción.** `prod-migrate status` y aplicar `0061_auditoria_bd_indices.sql` en `playnex_pgprod` (aditiva, solo índices; con el dump previo por defecto del script). No se ejecutan borrados ni operaciones destructivas.
- **S4 — Deploy Dokploy.** Disparar `application.deploy` de `web` (`BkJWAT5796PoXLsaCUlX2`) y esperar el deployment `done` con el commit de `main`.
- **S5 — Verificación en producción y cierre.** Servicio 1/1, contenedor `running` sin restarts ni errores nuevos en logs; smokes públicos (`/`, `/login`, `/catalogo`, `/soporte`, `/carrito`, `/checkout`, `/terminos`, `/privacidad`) en 200 y `/admin` en 404; índices de la migración presentes en `playnex_pgprod`; cerrar los documentos ODD y pushear solo los docs.

## Tasks

- [ ] **T1** (S2) — Verificar, commitear en rama, mergear a `main` con recibo verde y pushear.
- [ ] **T2** (S3) — Aplicar la migración 0061 en `playnex_pgprod` con dump previo.
- [ ] **T3** (S4, S5) — Deploy en Dokploy, verificación en producción y cierre de documentos.

## Log

- **L1 — Pedido del dev (2027-01-01, verbatim):** «local que esta oednei a produciin quiero subit odo mgariicon todo limoiez atido».
