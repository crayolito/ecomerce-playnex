# Despliegue de prueba #1 — PlayNexStore en Dokploy

> **Solo NOMBRES, nunca valores.** Este documento no contiene DSNs, secretos,
> contraseñas, hashes ni tokens. Los valores viven en el env de Dokploy y en
> archivos `0600` fuera del repo.
>
> Fecha: 2026-12-13. App Dokploy: `playnexstore-web-jomfk5` (nombre `web`).
> Base de producción: `playnex_pgprod`. Worktree: `../playnex-despliegue1`,
> rama `ops/despliegue-1`, base `origin/main` (`27f54ca`).

## 0. Alcance y aclaración de target

La consigna menciona «BD propia `playnex_desp1_test`», pero la **autorización
explícita** de la misma consigna (puntos c y d) fija como target de producción
`playnex_pgprod` en la app `playnexstore-web-jomfk5`. Se usó `playnex_pgprod`.
La base de test local del harness (`npm run sdd:verify`) es otra: la deriva
`scripts/pg-test-preflight.mjs` por worktree y no se toca desde aquí.

No se detuvo ni borró nada. No se tocó `pg-prod` más allá de `SELECT`. No se
activaron Vemper/ZonaMovie ni Binance, no se registraron webhooks, y no se
tocó Dokploy fuera de esta app y su base.

## 1. Worktree y build

- `git worktree add ../playnex-despliegue1 -b ops/despliegue-1 origin/main`.
- `npm ci` en el worktree; `npm run build` local OK antes de redeploy.
- El deploy real lo compila Dokploy desde `origin/main` (Dockerfile standalone).

## 2. Variables en Dokploy (solo nombres)

Estado en el env guardado de `playnexstore-web-jomfk5` y confirmado en el
contenedor recreado (nombres presentes):

| Variable | Origen | Estado |
|---|---|---|
| `SMTP_HOST` | `.env.local` | cargada |
| `SMTP_PORT` | `.env.local` | cargada |
| `SMTP_SECURE` | `.env.local` | cargada |
| `SMTP_USER` | `.env.local` | cargada |
| `SMTP_PASS` | `.env.local` | cargada |
| `CLOUDINARY_CLOUD_NAME` | `.env.local` | cargada |
| `VEMPER_API_BASE_URL` | `.env.local` | cargada (nombre efectivo del cliente HTTP) |
| `VEMPER_API_KEY` | `.env.local` | cargada |
| `VEMPER_SECRET_KEY` | `.env.local` | cargada |
| `VEMPER_WEBHOOK_SECRET` | `.env.local` | cargada |
| `DATABASE_URL` | ya existente | apunta a `playnex_pgprod`, rol `playnex_app_prod` |
| `NEXT_PUBLIC_APP_URL` | ya existente | `https://playnexstore.com` |
| `NODE_ENV` | ya existente | `production` |
| `CRON_SECRET` | **generada nueva** | cargada |
| `PLAYNEX_DATA_KEYRING` | **generada nueva** (clave de producción) | cargada |
| `TRUST_PROXY_HOPS` | fijada | `1` |
| `ZONAMOVIE_MIN_INTERVAL_MS` | fijada | `1500` |
| `ANTIFRAUD_PURGE_DAYS` | **no cargada** (decisión, ver §9) | ausente |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | ninguno presente en `.env`/`.env.local` | ausente (deuda; se carga en deploy #3) |
| `SMTP_FROM` | no existe en el origen ni lo lee el código | no aplica |

- Copia del keyring `0600` fuera del repo:
  `/root/playnex-secrets/PLAYNEX_DATA_KEYRING.despliegue-1.env`
- `DATABASE_URL` en el contenedor: host `playnexstore-pgprod-vw5ujb`, base
  `playnex_pgprod`, usuario `playnex_app_prod` (verificado dentro del contenedor).

## 3. Base de datos `playnex_pgprod`

### 3.1 Precheck de `pg-prod/playnexstore` (solo `SELECT`)

| Tabla | Filas |
|---|---|
| `users` | 0 |
| `orders` | 0 |
| `products` | 0 |
| `store_settings` | 1 |
| `payment_methods` | 3 |

Sin filas de negocio más allá de semilla ⇒ confirmado que la base de producción
es `playnex_pgprod`.

### 3.2 Migraciones

- Motor: `dbmate`, rol `playnex_migrator_prod` (DSN fuera del repo).
- Aplicadas `0001`–`0021` (**20 archivos**; `0012` no existe en el repo):
  `0001, 0002, 0003, 0004, 0005, 0006, 0007, 0008, 0009, 0010, 0011, 0013,
  0014, 0015, 0016, 0017, 0018, 0019, 0020, 0021`.
- `0004_checkout` exige una tasa USD→BOB vigente; se cargó el fixture exacto
  `6.960000` documentado en `scripts/pg-test-bootstrap.mjs` antes de aplicarla.
- `pg_dump` previo a `0018`:
  `/root/playnex-dumps/pre-0018-20261213T184447Z.dump`.
- Esquema verificado contra `db/schema.sql` tabla por tabla. Diferencia
  esperada: `user_identities` (la crea `0021`, posterior al snapshot del dump).

### 3.3 Rol de runtime

- `playnex_app_prod`: `select 1` OK, lecturas OK (`orders`, `store_settings`,
  `provider_accounts`), DDL **denegado** (`permission denied for schema public`).

## 4. Redeploy

- `POST /api/application.deploy` sobre `playnexstore-web-jomfk5`.
- Build y despliegue terminaron en estado `done`.
- Contenedor recreado (nuevo `StartedAt`), `RestartCount=0`.
- `GET /` interno al contenedor ⇒ `200`.
- Nombres de env presentes en el contenedor (sin valores): `CRON_SECRET`,
  `PLAYNEX_DATA_KEYRING`, `DATABASE_URL`, `NEXT_PUBLIC_APP_URL`, `SMTP_HOST`,
  `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`,
  `CLOUDINARY_CLOUD_NAME`, `TRUST_PROXY_HOPS`, `ZONAMOVIE_MIN_INTERVAL_MS`.

## 5. Scheduled jobs (7)

Jobs creados en Dokploy (`scheduleType=application`, `shellType=sh`, TZ `UTC`,
comando `timeout 30 node -e 'fetch("http://127.0.0.1:3000<ruta>", …Bearer
process.env.CRON_SECRET…)'`). El secreto no está pegado en el panel.

| Job | Cron | Ruta | Timeout | Estado |
|---|---|---|---|---|
| `email-tick` | `*/15 * * * *` | `/api/internal/jobs/email-tick` | 30 s | activo |
| `pagos-tick` | `*/5 * * * *` | `/api/cron/pagos-tick` | 30 s | activo |
| `fraud-tick` | `*/2 * * * *` | `/api/internal/jobs/fraud-tick` | 30 s | activo |
| `fulfillment-tick` | `*/2 * * * *` | `/api/internal/jobs/fulfillment-tick` | 30 s | activo |
| `purge-tick` | `0 4 * * *` | `/api/internal/jobs/purge-tick` | 30 s | activo |
| `provider-sync` | `*/30 * * * *` | `/api/internal/jobs/provider-sync` | 30 s | **deshabilitado** |
| `provider-tick` | `* * * * *` | `/api/internal/jobs/provider-tick` | 30 s | **deshabilitado** |

Evidencia de ejecución (logs del contenedor):

- `email-tick` corrida manual (`schedule.runManually`) ⇒ `200`, log
  `tick.finished ok:true` con contadores en cero.
- `fulfillment-tick` y `fraud-tick` corrieron por cadencia automática ⇒
  `tick.finished ok:true`.

Notas de los dos jobs de proveedores:

- `provider-sync`/`provider-tick` son **fan-out por proveedor** (`?provider=`).
  `provider_accounts` tiene **0 filas** y los proveedores quedan apagados, por lo
  que se crearon **sin** `?provider=` y deshabilitados. Al habilitar proveedores
  hay que crear un job por proveedor con su `?provider=`.
- Sin `?provider=`, la ruta usa el default documentado `zonamovie`
  (`src/lib/ops/provider-param.ts`).
- Cadencia de `provider-sync`: el registro canónico dice 15 min; esta consigna
  pidió **30 min** y se usó 30.

## 6. Primer usuario admin

- Mecanismo: hash Argon2id con `@node-rs/argon2` y los mismos parámetros que
  `hashPassword()` de `src/lib/auth/password.ts` (`memoryCost 19456`,
  `timeCost 2`, `parallelism 1`); `INSERT` en `users` con `role='admin'`,
  `status='active'`, `email_verified_at=now()`. No existe un script de
  «primer admin» en el repo; este es el mecanismo que usa el alta de usuarios.
- Email del admin: `admin@playnexstore.com` (decisión, ver §9).
- Contraseña en archivo `0600` fuera del repo:
  `/root/playnex-secrets/admin-initial.despliegue-1.env`
  (contiene `ADMIN_EMAIL` y `ADMIN_PASSWORD`; se entrega solo la ruta).
- Verificación real: Server Action `loginAction` ⇒ `200` + cookie
  `playnex_session`; `GET /admin` con cookie ⇒ `200`, sin cookie ⇒ `307` a
  `/login`.

## 7. Smoke tests (salida real)

| Prueba | Esperado | Real | Resultado |
|---|---|---|---|
| `GET /` | 200 | 200 | OK |
| `GET /soporte` | 200 | 200 | OK |
| `POST /api/webhooks/vemper` sin firma | 401 | 401 | OK |
| `POST /api/internal/jobs/email-tick` sin bearer | 401 | 401 | OK |
| `POST /api/internal/jobs/email-tick` con bearer | 200 | 200 `{"claimed":0,"sent":0,"duplicated":0,"retried":0,"dead":0,"recovered":0}` | OK |
| Login admin (Server Action) | 200 + cookie | 200 + `playnex_session` | OK |
| `/admin` con sesión admin | 200 | 200 | OK |
| `/admin` sin sesión | redirect | `307 → /login` | OK |
| `POST /api/orders/quote` (variant inexistente) | 200 con línea `unavailable` | 200, `code=VARIANT_UNAVAILABLE`, `fxRateToBob=6.960000` | OK (controlado) |
| `POST /api/orders` QR BOB | — | **422 `CAPTCHA_FAILED`** | BLOQUEADO |

### Por qué el pedido de prueba QR BOB no pudo completarse

Tres bloqueadores reales, todos por datos/configuración y no por un fallo de
código:

1. **Catálogo vacío:** `products=0`, `product_variants=0`. No hay ítem comprable
   (la cotización responde `VARIANT_UNAVAILABLE` como corresponde).
2. **Turnstile no configurado:** en el deploy #1 ninguna variable de Turnstile
   estaba cargada en `.env`/`.env.local`; el borde falla cerrado con
   `CAPTCHA_FAILED` (422). Tras `checkout-turnstile` los nombres canónicos son
   `TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY` (ver `docs/ops/env-produccion.md`).
3. **Métodos de pago apagados:** `payment_methods.is_enabled = false` para
   `qr_bob`, `wallet` y `binance_pay`.

Habilitar proveedores, métodos de pago o cargar catálogo **no estaba
autorizado** en esta consigna.

## 8. Hallazgos y deuda

| # | Hallazgo | Impacto | Dueño / cierre |
|---|---|---|---|
| D1 | Turnstile: variables ausentes en los archivos de valores en el deploy #1 | Checkout bloqueado (`CAPTCHA_FAILED`) hasta cargar las variables | Nombres canónicos `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` en deploy #3 |
| D2 | Vemper: el cliente HTTP lee `VEMPER_API_BASE_URL`, pero `scripts/vemper-probe.mjs` también acepta `VEMPER_API_URL` | Riesgo de cargar el nombre equivocado | Unificar el nombre (deuda) |
| D3 | `ANTIFRAUD_PURGE_DAYS` sigue vivo en `fraud-tick/route.ts`, pero la enmienda vinculante de `specs/antifraude` ordena que la ventana salga de `fraud_settings.purge_window_days` (seed `NULL` ⇒ purga no corre) | Se dejó **sin cargar** para mantener fail-closed | Deuda abierta de Antifraude |
| D4 | `store_settings` existe pero catálogo vacío y métodos de pago apagados | Sin pedido end-to-end posible | Cargar catálogo + habilitar método y Turnstile |
| D5 | `provider_accounts=0` y jobs de proveedores creados sin `?provider=` | Los jobs quedaron deshabilitados; falta el fan-out por proveedor | Al habilitar proveedores, crear un job por `?provider=` |
| D6 | `provider-sync` a 30 min (pedido) vs 15 min (registro canónico) | Desvío documentado | Confirmar cadencia definitiva |
| D7 | `docs/ops/env-produccion.md` se generó sin archivos de valores en el worktree ⇒ todo figura «ausente» | Documento de auditoría desactualizado para este worktree | Regenerarlo en un entorno con valores |
| D8 | `SMTP_FROM` no existe en el origen y ningún archivo lo lee | Sin impacto (el remitente sale de `SMTP_USER`) | — |
| D9 | Google OAuth (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `NEXTAUTH_URL`) no cargado | Fuera del alcance autorizado | Cargar cuando se habilite Google |
| D10 | `PLAYNEX_DATA_KEYRING` de producción distinto del de desarrollo | Correcto por diseño | Rotación documentada en `specs/entrega` |

## 9. Decisiones tomadas

1. **`ANTIFRAUD_PURGE_DAYS` no se cargó.** La enmienda de `specs/antifraude`
   (vinculante) prohíbe configurar la purga por env y exige fail-closed vía
   `fraud_settings.purge_window_days` (seed `NULL`). Cargarla contradiría el doc.
2. **Hora de `purge-tick`: `04:00 UTC`.** La cadencia es 1/día; la hora es
   decisión operativa y el registro no la fija. Ajustable desde Dokploy.
3. **Email del admin: `admin@playnexstore.com`.** No hay un email canónico en el
   repo; se eligió uno operativo y se documenta (cambiable).
4. **Target de BD: `playnex_pgprod`.** Prevalece la autorización explícita
   (puntos c y d) sobre la mención genérica de `playnex_desp1_test`.

## 10. Verificación de cierre

- `npm run sdd:verify` ejecutado con los gates de `.cursor/sdd.receipt.json`
  sobre el árbol stageado (sin `--no-verify`). Recibo en `.sdd/receipt.json`.
- Este documento se commitea como parte del cierre de `ops/despliegue-1`.

## 11. Reversión (si hiciera falta)

- Desactivar un job en Dokploy detiene su cadencia; no des-envía correos ni
  des-expira pedidos. `purge-tick` es el único con borrado real (ventana de
  retención); se apoya en el dump previo.
- El usuario admin se puede revocar con `status='suspended'` (no borrar) desde
  el mecanismo de Admin.
- No se ejecutó ninguna operación destructiva en esta consigna.
