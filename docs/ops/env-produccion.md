# Variables de entorno para producción (Dokploy)

> Generado por `scripts/audit-env.mjs`. Solo **nombres y estado**; este archivo no
> contiene ni puede contener valores. Estados: `definida`, `vacia`, `placeholder`,
> `local/demo`, `ausente`, `no está en .env.example`.

Archivos de valores encontrados: ninguno.
Archivos de valores ausentes en este worktree: .env, .env.local, .env.production.

## Variables de BUILD (Dokploy → Build Args)

> Generado desde `Dockerfile` (etapa `builder`): `ARG`/`ENV` que Dokploy debe pasar como build args.

| Variable | Etapa | Declaración | Default | Dónde se lee |
|---|---|---|---|---|
| `NEXT_PUBLIC_APP_URL` | builder | `ARG NEXT_PUBLIC_APP_URL`<br>`ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}` | — | scripts/typecheck.mjs<br>src/lib/email/app-url.ts |
| `NEXT_TELEMETRY_DISABLED` | builder | `ENV NEXT_TELEMETRY_DISABLED=1` | `1` | — |

## Variables que el código lee

| Variable | ¿En .env.example? | Estado en archivos de valores | Leída en |
|---|---|---|---|
| `ADMIN_GATE_SECRET` | no está en .env.example | ausente en todos | src/features/admin/lib/admin-gate.ts |
| `ANTIFRAUD_PURGE_DAYS` | declarada (comentada) | ausente en todos | src/app/api/internal/jobs/fraud-tick/route.ts |
| `BINANCE_PAY_API_KEY` | declarada (comentada) | ausente en todos | src/features/payments/lib/binance-config.ts |
| `BINANCE_PAY_API_SECRET` | declarada (comentada) | ausente en todos | src/features/payments/lib/binance-config.ts |
| `BINANCE_PAY_BASE_URL` | declarada (comentada) | ausente en todos | src/features/payments/lib/binance-config.ts |
| `BINANCE_PAY_MERCHANT_ID` | declarada (comentada) | ausente en todos | src/features/payments/lib/binance-config.ts |
| `BINANCE_PAY_WEBHOOK_PUBLIC_KEY` | declarada (comentada) | ausente en todos | src/features/payments/lib/binance-config.ts |
| `BINANCE_SAPI_API_KEY` | declarada (comentada) | ausente en todos | src/features/payments/lib/binance-sapi-config.ts |
| `BINANCE_SAPI_API_SECRET` | declarada (comentada) | ausente en todos | src/features/payments/lib/binance-sapi-config.ts |
| `BINANCE_SAPI_BASE_URL` | declarada (comentada) | ausente en todos | src/features/payments/lib/binance-sapi-config.ts |
| `CLOUDINARY_CLOUD_NAME` | declarada (comentada) | ausente en todos | src/app/(admin)/admin/productos/page.tsx<br>src/features/admin/data/catalog-admin-ops.ts<br>src/features/category-listing/data.ts<br>… (4) |
| `CRON_SECRET` | declarada (comentada) | ausente en todos | scripts/ops-activation-plan.mjs<br>src/lib/auth/cron-auth.ts |
| `CRON_SECRET_PREVIOUS` | declarada (comentada) | ausente en todos | src/lib/auth/cron-auth.ts |
| `DATABASE_URL` | declarada (comentada) | ausente en todos | scripts/dbmate.mjs<br>scripts/pg-test-bootstrap.mjs<br>scripts/pg-test-harness.mjs<br>… (9) |
| `DATABASE_URL_TEST` | declarada (comentada) | ausente en todos | scripts/audit-connectivity.mjs<br>scripts/audit-seed-explain.mjs<br>scripts/mutation-infra-guard.mjs<br>… (9) |
| `DBMATE_ALLOW_DOWN` | no está en .env.example | ausente en todos | scripts/dbmate.mjs |
| `DBMATE_CONFIRM_DATABASE` | no está en .env.example | ausente en todos | scripts/dbmate.mjs |
| `DBMATE_DATABASE_URL` | declarada (comentada) | ausente en todos | scripts/dbmate.mjs<br>scripts/pg-test-bootstrap.mjs<br>scripts/verify-migrations.mjs |
| `DOKPLOY_API_KEY` | declarada (comentada) | ausente en todos | scripts/vemper-webhook-dokploy-env.mjs |
| `DOKPLOY_URL` | declarada (comentada) | ausente en todos | scripts/vemper-webhook-dokploy-env.mjs |
| `GOOGLE_CLIENT_ID` | declarada (comentada) | ausente en todos | src/lib/auth/google/config.ts |
| `GOOGLE_CLIENT_SECRET` | declarada (comentada) | ausente en todos | src/lib/auth/google/config.ts |
| `NEXT_PUBLIC_APP_URL` | definida | ausente en todos | scripts/typecheck.mjs<br>src/lib/email/app-url.ts |
| `PLAYNEX_ALLOW_LEGACY_TEST_PORT` | no está en .env.example | ausente en todos | scripts/pg-test-harness.mjs |
| `PLAYNEX_COOKIE_SECURE` | no está en .env.example | ausente en todos | src/lib/auth/google/state.ts<br>src/lib/session/cookie-options.ts<br>src/lib/session/cookie.ts |
| `PLAYNEX_DATA_KEYRING` | vacia | ausente en todos | src/lib/crypto/data-keyring.ts |
| `PLAYNEX_DB_HARNESS` | no está en .env.example | ausente en todos | src/lib/db/dsn-guards.ts |
| `PLAYNEX_REQUIRE_DB` | no está en .env.example | ausente en todos | scripts/pg-grants.test.mjs<br>scripts/pg-test-db.test.mjs<br>scripts/pg-test-harness.mjs<br>… (5) |
| `PLAYNEX_TEST_CONTAINER` | no está en .env.example | ausente en todos | scripts/pg-test-db.mjs |
| `PLAYNEX_TEST_DB` | no está en .env.example | ausente en todos | scripts/pg-test-harness.mjs |
| `PLAYNEX_TEST_PASSWORD` | no está en .env.example | ausente en todos | scripts/pg-test-up.mjs |
| `SMTP_FROM` | declarada (comentada) | ausente en todos | src/lib/email/smtp-config.ts |
| `SMTP_FROM_NAME` | declarada (comentada) | ausente en todos | src/lib/email/smtp-config.ts |
| `SMTP_HELO` | declarada (comentada) | ausente en todos | src/lib/email/smtp-config.ts |
| `SMTP_HOST` | declarada (comentada) | ausente en todos | src/features/cuenta/lib/smtp-transport.ts<br>src/lib/email/smtp-config.ts |
| `SMTP_PASS` | declarada (comentada) | ausente en todos | src/features/cuenta/lib/smtp-transport.ts<br>src/lib/email/smtp-config.ts |
| `SMTP_PORT` | declarada (comentada) | ausente en todos | src/features/cuenta/lib/smtp-transport.ts<br>src/lib/email/smtp-config.ts |
| `SMTP_REPLY_TO` | declarada (comentada) | ausente en todos | src/lib/email/smtp-config.ts |
| `SMTP_SECURE` | declarada (comentada) | ausente en todos | src/features/cuenta/lib/smtp-transport.ts<br>src/lib/email/smtp-config.ts |
| `SMTP_USER` | declarada (comentada) | ausente en todos | src/features/cuenta/lib/smtp-transport.ts<br>src/lib/email/smtp-config.ts |
| `TRUST_PROXY_HOPS` | declarada (comentada) | ausente en todos | src/lib/net/client-ip.ts |
| `TURNSTILE_SECRET_KEY` | declarada (comentada) | ausente en todos | src/features/checkout/lib/turnstile/verify.ts |
| `TURNSTILE_SITE_KEY` | declarada (comentada) | ausente en todos | src/features/checkout/lib/turnstile/site-key.ts<br>src/features/checkout/lib/turnstile/verify.ts |
| `VEMPER_API_BASE_URL` | declarada (comentada) | ausente en todos | scripts/vemper-probe.mjs<br>scripts/vemper-smoke-create.mjs<br>scripts/vemper-webhook-dokploy-env.mjs<br>… (5) |
| `VEMPER_API_KEY` | declarada (comentada) | ausente en todos | scripts/vemper-probe.mjs<br>scripts/vemper-smoke-create.mjs<br>scripts/vemper-webhook-dokploy-env.mjs<br>… (5) |
| `VEMPER_API_URL` | no está en .env.example | ausente en todos | scripts/vemper-probe.mjs |
| `VEMPER_HTTP_CONNECT_TIMEOUT_MS` | declarada (comentada) | ausente en todos | src/features/vemper/adapters/vemper/http-vemper-client.ts |
| `VEMPER_HTTP_TIMEOUT_MS` | declarada (comentada) | ausente en todos | src/features/vemper/adapters/vemper/http-vemper-client.ts |
| `VEMPER_SECRET_KEY` | declarada (comentada) | ausente en todos | scripts/vemper-probe.mjs<br>scripts/vemper-smoke-create.mjs<br>scripts/vemper-webhook-dokploy-env.mjs<br>… (5) |
| `VEMPER_WEBHOOK_SECRET` | declarada (comentada) | ausente en todos | scripts/vemper-probe.mjs<br>scripts/vemper-webhook-dokploy-env.mjs<br>scripts/vemper-webhook-register.mjs<br>… (4) |
| `ZONAMOVIE_API_BASE_URL` | declarada (comentada) | ausente en todos | scripts/zonamovie-probe.mjs<br>scripts/zonamovie-smoke-create.mjs<br>src/features/vemper/adapters/zonamovie/http-zonamovie-client.ts |
| `ZONAMOVIE_API_KEY` | declarada (comentada) | ausente en todos | scripts/zonamovie-probe.mjs<br>scripts/zonamovie-smoke-create.mjs<br>src/features/vemper/adapters/zonamovie/http-zonamovie-client.ts |
| `ZONAMOVIE_HTTP_TIMEOUT_MS` | declarada (comentada) | ausente en todos | src/features/vemper/adapters/zonamovie/http-zonamovie-client.ts |
| `ZONAMOVIE_MIN_INTERVAL_MS` | declarada (comentada) | ausente en todos | src/features/vemper/adapters/zonamovie/http-zonamovie-client.ts |

## Declaradas en .env.example que ningún archivo lee

- `AUTH_SECRET` — estado en la plantilla: declarada (comentada)
- `CLOUDINARY_API_KEY` — estado en la plantilla: declarada (comentada)
- `CLOUDINARY_API_SECRET` — estado en la plantilla: declarada (comentada)
- `CLOUDINARY_UPLOAD_FOLDER` — estado en la plantilla: declarada (comentada)
- `DATABASE_URL_MIGRATE` — estado en la plantilla: declarada (comentada)
- `DATABASE_URL_QA` — estado en la plantilla: declarada (comentada)
- `DOKPLOY_ADMIN_EMAIL` — estado en la plantilla: declarada (comentada)
- `DOKPLOY_ADMIN_PASSWORD` — estado en la plantilla: declarada (comentada)
- `DOKPLOY_REDACT_ENV` — estado en la plantilla: declarada (comentada)
- `DOKPLOY_TOOL_PRESET` — estado en la plantilla: declarada (comentada)
- `NEXTAUTH_URL` — estado en la plantilla: declarada (comentada)
- `PAYMENT_PROVIDER_SECRET` — estado en la plantilla: declarada (comentada)
- `PAYMENT_WEBHOOK_SECRET` — estado en la plantilla: declarada (comentada)
- `VEMPER_WEBHOOK_URL` — estado en la plantilla: declarada (comentada)
- `VPS_SSH_ROOT_HOST` — estado en la plantilla: declarada (comentada)
- `VPS_SSH_ROOT_PASSWORD` — estado en la plantilla: declarada (comentada)
- `VPS_SSH_ROOT_USERNAME` — estado en la plantilla: declarada (comentada)
