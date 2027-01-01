# deploy-prod-observaciones-ene — deploy a producción y configuración mínima de pagos/legales

Objetivo: llevar a `main` y desplegar en Dokploy (`web` · `BkJWAT5796PoXLsaCUlX2`) las cuatro features de `feat/observaciones-local-ene` (pagos QR/Binance, productos admin paso 1/2, submenú Proveedores y ajustes E2E locales), y dejar `playnex_pgprod` con lo mínimo para operar: QR de Binance Pay publicado, `binance_pay` habilitado y páginas legales publicadas. Sin dump/backup previo por autorización explícita del dev.

Paths: odd/tasks/deploy-prod-observaciones-ene.md, odd/tasks/pagos-qr-bolivia-e2e.md, odd/tasks/admin-productos-pasos-variantes.md, odd/tasks/admin-proveedores-submenu.md, odd/tasks/ajustes-e2e-local.md, docs/ops/postgres-produccion.md, docs/backups-go-live.md
Estado: cerrada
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

- [x] **T1** (S1) — Commit en la rama, merge a `main`, recibo SDD verde y push.
- [x] **T2** (S2, S3) — Configurar BD de producción: QR publicado, `binance_pay` habilitado y legales publicados.
- [x] **T3** (S5) — Deploy en Dokploy y esperar `done`.
- [x] **T4** (S4, S5) — Verificar producción, registrar excepción/deuda y cerrar documentos.

## Log

- **L1** — Pedido del dev (2027-01-01): «daele con todo no quiero dump de nada sub e aproduo deokploy oyodo por alim la base de dataos todo lo neceio no queir backups ni nada di carga con deuda».
- **L2** — Aclaración del dev: «te pedi 0 backups dump nada de eso ni de local o produccion» (no se ejecutó ningún dump/backup).
- **L3** — **T1**: commit `7f7e8ad2` en `feat/observaciones-local-ene`; `sdd:verify` verde (26 gates) con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` y `PLAYNEX_TEST_DB=playnex_deploy_ene_test`; merge `--no-ff` con `sdd:verify` verde en el árbol de merge y commit `919efa0f`; push a `origin/main` (`2a9b015e..919efa0f`).
- **L4** — **T2**: configuración mínima en `playnex_pgprod` sin dump: `payment_qr_versions` `binance_pay` v1 publicada (`playnexstore/payments/e52ehwrlrlom3c73lh9v`, sha256 `e4b1099c…`, asset ya presente en Cloudinary); `payment_methods` `binance_pay=true`; `content_pages` `terminos` y `privacidad` passaron a `published` con su snapshot v1 en `content_page_versions` (html placeholder de 47 bytes existente). `qr_bob` y `wallet` sin cambios (`false`). `schema_migrations`: 58 (sin pendientes).
- **L5** — **T3**: `POST /api/application.deploy` sobre `web` (`BkJWAT5796PoXLsaCUlX2`) → deployment `-Vy6OJSvHYzES-koFBiMs` `done` (`Commit: 919efa0f1d63d3da3cae17bc3524167779c368d4`, `errorMessage: null`, 14:35:51Z→14:38:24Z).
- **L6** — **T4**: contenedor `playnexstore-web-jomfk5.1.nbra4x4ox6j8j0mdn3lo6z35b` `running`, `restarts=0`, `started 14:38:25Z`; servicio 1/1; logs últimos 10 min: 0 `"level":"error"`, 0 `42P01`/`42703`; env del contenedor incluye `BINANCE_SAPI_API_KEY`, `BINANCE_SAPI_API_SECRET`, `BINANCE_SAPI_BASE_URL`, `CLOUDINARY_CLOUD_NAME`, `CRON_SECRET`, `DATABASE_URL` (solo nombres). Smokes: `/` 200, `/login` 200, `/catalogo` 200, `/soporte` 200, `/carrito` 200, `/checkout` 200, `/terminos` 200, `/privacidad` 200, `/admin` 404, `POST /api/internal/jobs/email-tick` sin bearer 401 `application/problem+json`. Verificado en BD: `binance_pay` v1 published, legales published v1. Excepción E registrada en `docs/backups-go-live.md` y `docs/ops/postgres-produccion.md`.
- **Deuda declarada:** (1) textos legales `terminos` y `privacidad` publicados con el placeholder existente «Contenido pendiente de aprobación legal.», pendientes de aprobación/carga del dueño; (2) sin backup automático externo configurado (`GO_LIVE_DATA_BLOCKED` vigente salvo excepción E de esta operación); (3) `qr_bob` y `wallet` siguen deshabilitados; (4) compra/entrega real end-to-end con Binance no probada en producción (no hubo pedido).

- **Recibo SDD (docs-only, 2027-01-01):**

```text
=== RECIBO SDD ===
tree 8a6c6218cbc36f35a6333eb6c6b186ca324d69db
head 919efa0f1d63d3da3cae17bc3524167779c368d4
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================
```
