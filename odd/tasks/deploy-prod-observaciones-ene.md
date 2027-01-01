# deploy-prod-observaciones-ene — deploy a producción y configuración mínima de pagos/legales

Objetivo: llevar a `main` y desplegar en Dokploy (`web` · `BkJWAT5796PoXLsaCUlX2`) las cuatro features de `feat/observaciones-local-ene` (pagos QR/Binance, productos admin paso 1/2, submenú Proveedores y ajustes E2E locales), y dejar `playnex_pgprod` con lo mínimo para operar: QR de Binance Pay publicado, `binance_pay` habilitado y páginas legales publicadas. Sin dump/backup previo por autorización explícita del dev.

Paths: odd/tasks/deploy-prod-observaciones-ene.md, odd/tasks/pagos-qr-bolivia-e2e.md, odd/tasks/admin-productos-pasos-variantes.md, odd/tasks/admin-proveedores-submenu.md, odd/tasks/ajustes-e2e-local.md, docs/ops/postgres-produccion.md, docs/backups-go-live.md
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2027-01-01 sha256:2232bf064876 (sellado por agente; dev dijo: "daele con todo no quiero dump de nada sub e aproduo deokploy oyodo por alim la base de dataos todo lo neceio no queir backups ni nada di carga con deuda")

## Specs

### Pedido del dev (textual)

- «daele con todo no quiero dump de nada sub e aproduo deokploy oyodo por alim la base de dataos todo lo neceio no queir backups ni nada di carga con deuda»

### Alcance

- **S1 — Merge a `main`, recibo SDD verde y push a `origin/main`.** Incluye los 8 commits previos de la rama y los cambios de las 4 features. `sdd:verify` corre con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` (URL pública de prod) y `PLAYNEX_TEST_DB=playnex_deploy_ene_test` (base de test aislada nueva) para esquivar el catálogo masivo preexistente de la base de test del worktree.
- **S2 — Estado de producción antes de tocar.** `prod-migrate status`: `applied=58 max=0060 pending=0` (sin migraciones nuevas en este cambio). `payment_methods`: `binance_pay`, `qr_bob`, `wallet` deshabilitados. `payment_qr_versions`: vacío. `content_pages`: `terminos` y `privacidad` en `draft` con HTML placeholder «Contenido pendiente de aprobación legal.».
- **S3 — Configuración mínima en `playnex_pgprod`.** Publicar la versión 1 del QR de `binance_pay` en `payment_qr_versions` usando el asset ya subido a la misma nube Cloudinary de prod (`playnexstore/payments/e52ehwrlrlom3c73lh9v`, sha256 `e4b1099cddbb16a6b823369f65c084e536f90e7b45383588f6039e8910605af2`); habilitar `binance_pay` en `payment_methods`; publicar `terminos` y `privacidad` creando su snapshot en `content_page_versions` y marcando `content_pages.status='published'` con `published_version_id` (mismo efecto que el comando de publicación del admin). No se tocan `qr_bob` ni `wallet`.
- **S4 — Excepción de backup (riesgo aceptado).** Por autorización explícita del dev («no quiero dump de nada… no quiero backups ni nada… carga con deuda») la operación se ejecuta **sin dump** de la base. Un fallo puede causar pérdida total de datos; RPO/RTO no definidos. Se registra la excepción E en `docs/backups-go-live.md` y `docs/ops/postgres-produccion.md` y queda declarada la deuda: contratos legales publicados con texto placeholder pendiente de aprobación legal, y sin backup automático configurado.
- **S5 — Deploy Dokploy y verificación.** Disparar `application.deploy` sobre `web` y esperar el deployment `done` con el commit de `main`. Smokes sin sesión: `/`, `/login`, `/catalogo`, `/soporte`, `/carrito`, `/checkout`, `/terminos`, `/privacidad` en 200; `/admin` en 404; `POST /api/internal/jobs/email-tick` sin bearer en 401; logs del contenedor sin errores nuevos. Verificar en BD: QR publicado, `binance_pay` habilitado, legales publicados.

**Riesgo:** ítems 1 (datos/estado de pagos), 2 (credenciales/configuración de pago), 3 (contratos de pagos/checkout/admin), 5 (deploy de producción) y datos reales sin backup (excepción E aprobada explícitamente por el dev; pérdida total no mitigada).

## Tasks

- [ ] **T1** (S1) — Commit en la rama, merge a `main`, recibo SDD verde y push.
- [ ] **T2** (S2, S3) — Configurar BD de producción: QR publicado, `binance_pay` habilitado y legales publicados.
- [ ] **T3** (S5) — Deploy en Dokploy y esperar `done`.
- [ ] **T4** (S4, S5) — Verificar producción, registrar excepción/deuda y cerrar documentos.

## Log

- **L1** — Pedido del dev (2027-01-01): «daele con todo no quiero dump de nada sub e aproduo deokploy oyodo por alim la base de dataos todo lo neceio no queir backups ni nada di carga con deuda».
