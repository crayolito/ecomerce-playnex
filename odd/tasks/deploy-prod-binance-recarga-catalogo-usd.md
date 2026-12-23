# deploy-prod-binance-recarga-catalogo-usd — variables SAPI, migraciones 0050–0052 y deploy de main en producción

Objetivo: llevar a producción el código ya mergeado en `main` (`e3a31b5`: `binance-sapi-cobro-unico`, `recarga-billetera-binance`, `catalogo-pedidos-base-usd` y `sync-proveedores-produccion`): cargar las variables `BINANCE_SAPI_*` en Dokploy, aplicar las migraciones `0050`–`0052` en `playnex_pgprod` y desplegar la app en Dokploy. Sin dump/backup previo por autorización explícita del dueño final.

Paths: odd/tasks/deploy-prod-binance-recarga-catalogo-usd.md, docs/ops/postgres-produccion.md, docs/backups-go-live.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-23 sha256:fc04de2d5040 (sellado por agente; dev dijo: "ok sube las cerini la gaicon todo por rfavor go sin backups ni nada")

## Specs

### Pedido del dev (textual)

- «ok sube las cerini la gaicon todo por rfavor go sin backups ni nada»

### Alcance y decisiones

- **S1 — Variables de Binance SAPI en Dokploy.** Cargar en la app `web` (`BkJWAT5796PoXLsaCUlX2`) `BINANCE_SAPI_API_KEY` y `BINANCE_SAPI_API_SECRET` (desde `.env` local, sin imprimir valores) y `BINANCE_SAPI_BASE_URL=https://api.binance.com`. Merge que preserva cada línea ajena del bloque env byte a byte y verifica que no se pierda ninguna variable existente. El bloque actual se respalda en `/tmp` (no es backup de datos). El contenedor debe ver los tres nombres tras el deploy. Las demás variables que lee el código ya están en Dokploy (`TURNSTILE_*`, `ZONAMOVIE_*`, `VEMPER_*`, `GOOGLE_*`, `CLOUDINARY_*`, `SMTP_*`, `ADMIN_GATE_SECRET`, `CRON_SECRET`, `PLAYNEX_DATA_KEYRING`, `TRUST_PROXY_HOPS`); no se toca ninguna.
- **S2 — Migraciones `0050`, `0051`, `0052` en `playnex_pgprod`.** Aplicar con `DBMATE_CONFIRM_DATABASE=playnex_pgprod node scripts/prod-migrate.mjs apply --no-dump`. Verificar `applied=50 max=0052 pending=0` y el estado resultante de esquema/datos (`binance_sapi_sync_state`, `payments.note_code`, `wallet_topups`, `wallet_ledger.topup_id`, umbrales USD, TTL 15). Las migraciones son `up` aditivo/backfill (no borran filas); el `--no-dump` está expresamente instruido por el dueño.
- **S3 — Deploy en Dokploy.** Disparar `application.deploy` sobre `web` y esperar el deployment en `done` con `description` = commit `e3a31b5` de `main`; sin error. No hay autoDeploy confiable (se dispara manualmente, como las veces previas).
- **S4 — Verificación post-deploy.** Smokes: `GET /` 200, `/login` 200, `/soporte` 200, `/admin` 404 (puerta activa sin cookie), `POST /api/internal/jobs/email-tick` sin bearer 401 `application/problem+json`; el contenedor activo muestra las tres variables `BINANCE_SAPI_*` (solo nombres); tablas/columnas nuevas presentes; `fraud_settings` revisado; sin secretos en salida ni en docs.
- **S5 — Excepción de backup: riesgo aceptado sin dump.** Por autorización explícita del dueño final («go sin backups ni nada») esta operación se ejecuta **sin dump previo de la base**. Un fallo puede causar pérdida total de datos; RPO/RTO no definidos. Queda registrada como excepción E de esta operación nombrada en `docs/ops/postgres-produccion.md` y `docs/backups-go-live.md` y en el Log de este documento. No declara que exista backup, no marca el checklist del DEV y no habilita otros go-live. El `dump` del bloque env local (no de la base) no cuenta como backup de datos.
- **Riesgo: item 1 (migraciones y cambios de datos: backfill `fraud_settings`, TTL global), item 2 (credenciales/configuración de pago en Dokploy), item 3 (contratos de pagos/pedidos/admin ya cerrados), item 5 (deploy/migración de producción) y datos reales sin backup (excepción E aprobada explícitamente por el dueño; pérdida total no mitigada).**

## Tasks

- [x] T1 — S1 — respaldar el env actual en `/tmp`, mergear las tres claves `BINANCE_SAPI_*` y verificar que no se perdió ninguna variable.
- [x] T2 — S2 — aplicar `0050`–`0052` en `playnex_pgprod` con `--no-dump` y verificar `applied=50 max=0052 pending=0`.
- [x] T3 — S3 — disparar deploy en Dokploy y verificar deployment `done` con commit `e3a31b5`.
- [x] T4 — S4 — smokes HTTP, nombres de env en el contenedor y estado de esquema/datos.
- [x] T5 — S5 — registrar la excepción E en los docs operativos y en el Log; `sdd:verify` y commit docs.

## Log

- L1 (2026-12-23): Pedido del dev (textual): «ok sube las cerini la gaicon todo por rfavor go sin backups ni nada». Estado previo verificado: `main` = `origin/main` = `e3a31b5` (stack de 3 features + sync-proveedores mergeados y pusheados); `prod-migrate status` → `applied=47 max=0049 pending=3` (`0050`, `0051`, `0052`); Dokploy `web` (`BkJWAT5796PoXLsaCUlX2`) sin `BINANCE_SAPI_API_KEY`, `BINANCE_SAPI_API_SECRET` ni `BINANCE_SAPI_BASE_URL` (25 variables definidas); `.env` local tiene `BINANCE_SAPI_API_KEY`/`BINANCE_SAPI_API_SECRET` (64 chars cada una, sin imprimir valores). Lectura de solo lectura previa en producción: `fraud_settings` 1 fila `enabled=false` con umbrales BOB nulos (`0052` deja los USD nulos y valida el CHECK), `exchange_rates` USD→BOB 1 tasa, `store_settings.reservation_ttl_minutes=20` (`0050` lo pasa a 15). Documento creado con la excepción E; pendiente de aprobación antes de tocar producción.

- L2 (2026-12-23): Ejecución completada.
  - **T1**: `application.saveEnvironment` sobre `web` (`BkJWAT5796PoXLsaCUlX2`) con merge del bloque: variables antes 26 → después 29; agregadas `BINANCE_SAPI_API_KEY` (len 64), `BINANCE_SAPI_API_SECRET` (len 64) y `BINANCE_SAPI_BASE_URL=https://api.binance.com`; ninguna variable perdida; respaldo del bloque env actual en `/tmp/dokploy-env-playnexstore-web-jomfk5-2026-12-23T21-09-36-691Z.env` (modo 600, sha256 `664722d1…`), eliminado con `shred -u -z` al verificar el merge; sin valores impresos. Antes faltaban exactamente esas tres (el resto de vars del código ya estaban en Dokploy, incluidas Turnstile, ZonaMovie, Vemper, Google, Cloudinary, SMTP).
  - **T2**: `DBMATE_CONFIRM_DATABASE=playnex_pgprod node scripts/prod-migrate.mjs apply --no-dump` → `0050`, `0051`, `0052` aplicadas `ok`; `verificado applied=50 max=0052 pending=0`. Dump omitido por `--no-dump` (excepción E S5). Verificación read-only posterior: `binance_sapi_sync_state` existe con 1 fila y `retry_after_until`; `payments.note_code` presente; `wallet_topups` presente y `wallet_ledger.topup_id` presente; `store_settings.reservation_ttl_minutes=15`; `fraud_settings` 1 fila `enabled=false`, `high_value_threshold_usd`/`manual_review_threshold_usd` nulos (no había umbrales BOB que backfillear) y `ck_fraud_enable_thresholds` validada (`convalidated=true`); `pg_locks` no concedidos 0.
  - **T3**: `POST /api/application.deploy` sobre `BkJWAT5796PoXLsaCUlX2` (autoDeploy no lo disparó en ~20 min) → deployment `xEZDCn4rfYW68sjUDP3OI` `done` (`errorMessage: null`, 21:10:09Z → 21:13:39Z, `description: Commit: e3a31b5721632467a45a4ff52da3693f99b5fa4d`).
  - **T4**: contenedor `playnexstore-web-jomfk5.1.og0t08n98zdbx8v8hqn5ebhgj` `running`, `RestartCount=0`, `StartedAt 21:13:41Z`, servicio `1/1`; variables del contenedor (solo nombres) incluyen `BINANCE_SAPI_API_KEY`, `BINANCE_SAPI_API_SECRET` y `BINANCE_SAPI_BASE_URL`; logs últimos 5 min: 0 `"level":"error"`, 0 `42P01`/`42703`; smokes: `GET /` 200, `/login` 200, `/soporte` 200, `/admin` 404 (puerta), `POST /api/internal/jobs/email-tick` sin bearer 401 `application/problem+json`, `x-correlation-id` presente. Sin secretos expuestos.
  - **T5**: excepción E registrada en `docs/backups-go-live.md` y `docs/ops/postgres-produccion.md` (cabecera, §4, tabla de backups, D-1, D-8, bitácora y cierre). Deuda vigente declarada: deuda S13 de `binance-sapi-cobro-unico` (primera confirmación con pago real end-to-end y allowlist de IP de la API key / QR vs cuenta SAPI a confirmar por el dev). Feature cerrada.

- **Recibo SDD (docs-only, 2026-12-23):**

```text
=== RECIBO SDD ===
tree db1a4e55caf9081c0f0f931df64492ddf610d3b3
head e3a31b5721632467a45a4ff52da3693f99b5fa4d
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================
```
