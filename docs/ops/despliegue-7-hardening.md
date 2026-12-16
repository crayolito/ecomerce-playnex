# Deploy #7 (HARDENING) — Migraciones 0031–0035 y deploy de `main` @ `4a0f543`

> **Solo NOMBRES, nunca valores.** Este documento no contiene DSNs, secretos,
> contraseñas ni tokens. Los valores viven en el env de Dokploy y en archivos
> `0600` fuera del repo.
>
> Fecha: 2026-12-16 (UTC). App Dokploy: `playnexstore-web-jomfk5` (nombre `web`,
> `applicationId` `BkJWAT5796PoXLsaCUlX2`). Base de producción: `playnex_pgprod`.
> Commit desplegado: `4a0f543e51d39c1230a6a614f53008534bdf1f40` (`origin/main`).
> Deployment Dokploy: `HsC6qeoEosQuhUJ8_lso7` — estado `done`.

## 0. Autorización

Cita textual del dev:

> "Autorizo aplicar las migraciones 0031–0035 en producción y desplegar main 4a0f543 en Dokploy; dump previo obligatorio; si falla la app se revierte solo la app y la base se queda en 0035".

Alcance: solo lo anterior. Sin push, sin cambios de rama ni de árbol durante la
ejecución del deploy (el código se extrajo con `git archive 4a0f543` a un
directorio temporal). No se tocaron `ElayBet`, `pg-prod` (BD vieja), autoDeploy,
variables, build args, jobs, dominios ni roles/contraseñas.

## 1. Desvío registrado

La precondición esperaba `schema_migrations` en 28 filas / máximo `0029`. Al
verificar el estado real, la base ya estaba en **33 filas / máximo `0035`**
(el ensayo previo había aplicado 0031–0035 en `playnex_pgprod`).
`dbmate status` confirmó 33 aplicadas / 0 pendientes y `dbmate up` terminó con
exit 0 sin cambios nuevos. El dev confirmó tomar ese antecedente como parte
autorizada del Deploy #7.

## 2. Variables (solo nombres)

Nombres presentes en el contenedor nuevo: `ADMIN_GATE_SECRET`, `CRON_SECRET`,
`DATABASE_URL`, `PLAYNEX_DATA_KEYRING`, `TRUST_PROXY_HOPS`,
`TURNSTILE_SECRET_KEY`, `TURNSTILE_SITE_KEY`, `GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`,
`SMTP_SECURE`, `VEMPER_API_BASE_URL`, `VEMPER_API_KEY`, `VEMPER_SECRET_KEY`,
`VEMPER_WEBHOOK_SECRET`, `ZONAMOVIE_API_BASE_URL`, `ZONAMOVIE_API_KEY`,
`ZONAMOVIE_MIN_INTERVAL_MS`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
`CLOUDINARY_API_SECRET`, `NEXT_PUBLIC_APP_URL`.

- `CSP_MODE`: no existe en `4a0f543`.
- `CRON_SECRET_PREVIOUS` y `PLAYNEX_COOKIE_SECURE`: opcionales.
- Sin faltantes requeridos o fail-closed.

## 3. Dump y snapshot previos

- Dump (en el VPS): `/root/playnex-dumps/pre-deploy7-20261216T164927Z.dump` (`-Fc`, modo
  `600`), 240572 bytes, sha256
  `a661f9a8d20d5f0972032ebd7ef5956900e3315ce8fc00506734227b21e383b2`.
  `pg_restore --list` OK (520 entradas). Dumps anteriores intactos.
- Snapshot pre-migración (solo `SELECT`): 54 tablas, 33 migraciones (máx.
  `0035`), trigger `trg_page_versions_append_only` = 1, ACL guardados.
- Delta ACL verificado: solo `UPDATE` sobre `schema_migrations` revocado a
  `playnex_app_prod`; `SELECT, INSERT` en `auth_attempt_failures`; `EXECUTE` en
  `purge_expired_auth_attempts()`; `ALTER DEFAULT PRIVILEGES` de 0033 aplicado.

## 4. Migraciones (mecanismo del ensayo)

- `dbmate status` → 33 aplicadas, 0 pendientes; `dbmate up` → exit 0.
- Post-migración: `schema_migrations` 33 / máx. `0035`; trigger 0031 presente;
  `auth_attempt_failures` y `purge_expired_auth_attempts()` presentes;
  `audit_log.correlation_id` e `ix_audit_correlation` presentes;
  `pg_locks` no concedidos = 0.
- Revalidado después del deploy: 33 / `0035`, locks = 0, trigger = 1.
- Staging temporal y credenciales en el VPS eliminados al terminar.

## 5. Rollback preparado (no ejecutado)

- Imagen anterior `6b7dcbe` (`sha256:59e3192afd1d…`) preservada en el VPS como
  `playnexstore-web-jomfk5:rollback-6b7dcbe` y archivada en
  `/root/playnex-dumps/image-pre-deploy7-6b7dcbe-20261216T165209Z.tar.gz`
  (66.6 MB, sha256 `66dd9681…`).
- Deployment previo `5-JQeL4At8ZZcYfMbtfYm` (`6b7dcbe`) figura `done`.
- Si la app nueva fallara: se revierte solo la app a `6b7dcbe`; la base queda
  en `0035`.

## 6. Deploy

- `origin/main` re-verificado en `4a0f543` antes de disparar; sin deployment en
  curso.
- Deployment `HsC6qeoEosQuhUJ8_lso7` · `done` · 16:52:24Z → 16:57:04Z ·
  `errorMessage: null`.
- Imagen nueva del contenedor: `sha256:ec4ee6e8f060…`; servicio `1/1`.

## 7. Verificación post-deploy

| Prueba | Resultado |
|---|---|
| Contenedor | `running`, `RestartCount` 0, iniciado 16:57:06Z |
| Logs primeros 10 min | 0 errores; sin `"level":"error"`, `42P01` ni `42703` |
| Ticks `ok:true` | `email-tick` ×1, `fraud-tick` ×5, `fulfillment-tick` ×5, `pagos-tick` ×2; ninguno `ok:false` |
| `GET /` | 200 |
| `GET /login` | 200 |
| `GET /soporte` | 200 |
| `GET /admin` | 404 (puerta admin) |
| `POST /api/internal/jobs/email-tick` sin bearer | 401 (`application/problem+json`) |
| Cabecera `x-correlation-id` | presente (UUID) en GET `/` |
| Commit desplegado | `4a0f543` |

## 8. Verificación manual pendiente (dev, celular)

1. Login con contraseña incorrecta (error controlado) y con contraseña correcta.
2. Admin: guardar/publicar/restaurar una versión de home.
3. Checkout hasta selección de método de pago, con y sin sesión.
