# Explore — `pagos-config-admin`

| Campo | Valor |
|---|---|
| Feature | `pagos-config-admin` — credenciales de métodos de pago y QR estáticos administrables desde el admin, cifrados en reposo, con re-autenticación, auditoría y aviso por correo |
| Worktree / rama | `/root/proyectos/playnex-spec-pagoscfg` · `spec/pagos-config-admin` |
| Base | `origin/main` @ `ecc4970d1853fdca2d3ac45c4350da0435f7c284` |
| Fecha | 2026-12-14 |
| Tipo de fase | Solo lectura: no se tocó `src/**`, `db/**`, `tests/**`, configs ni specs sellados. Única escritura: `specs/pagos-config-admin/**` |
| Runtime declarado | Next.js 16 App Router (Server Components + Server Actions + Route Handlers), self-hosted (`output: "standalone"`), migraciones como paso de deploy aparte (`scripts/dbmate.mjs`) |
| BD de tests | `playnex_specpagoscfg_test` en `playnex-pg-test` (`127.0.0.1:5433`), `DATABASE_URL_TEST` exportada y reflejada en `reports/mutation/local-pg.env` |

> Esta fase NO propone diseño. Reporta lo que hay, con evidencia `archivo:línea`, el hueco entre lo pedido y lo existente, el riesgo y los flujos conectados.

---

## Memoria previa consultada

Consultada contra el proyecto Engram `playnexstore` (herramientas MCP `mem_context` y `mem_search`):

- `mem_context` (límite 5) devolvió el historial reciente: `specs/paginas-html` sellada (dueña del firmador Cloudinary compartido y del CMS), `specs/home-editable` sellada (home versionado; su D14 deja "Métodos de pago" fuera de edición), deploy #2 a producción con migraciones `0022`–`0024`, `specs/checkout-reanudar` sellado, y la regla vigente de que un solo lector de `PLAYNEX_DATA_KEYRING` es `src/lib/crypto/data-keyring.ts`.
- `mem_search` por `"pagos credenciales QR BINANCE_PAY re-autenticación admin"` → **sin resultados**. No hay memoria previa de esta feature.
- Ninguna memoria contradice al repo. **El repo manda.**

---

## Blast radius (codegraph)

**Estado del índice:** el worktree `/root/proyectos/playnex-spec-pagoscfg` fue indexado en esta sesión con `codegraph init .` (1.029 archivos, base `ecc4970` = `origin/main`). Las consultas se corrieron contra el índice del worktree (fresco), salvo el firmador Cloudinary que solo existe en la rama `feat/paginas-html` (no indexada en `main`, se leyó con `git show`).

| Símbolo | Impacto (`codegraph impact`) | Consumidores / ruta crítica |
|---|---:|---|
| `runAdminMutation` | **153** símbolos | Todas las Server Actions admin (`src/features/admin/application/*`), tests `tests/admin/*`, `tests/pagos/*`, `tests/catalogo/*` |
| `getActiveKeyVersion` / `getActiveKey` / `getKeyByVersion` (`data-keyring.ts`) | **25** | `features/entrega/infra/keyring.ts`, `features/admin/infra/crypto.ts`, `deliveries.content_enc`, `stock_units.payload_enc`. **Lector único de `PLAYNEX_DATA_KEYRING`** |
| `getSupportContact` | **23** | Entrega, correo, chat, admin CFG, checkout |
| `loadBinancePayConfig` | **17** | `startPaymentInTx` (`start-payment.ts:56,80`), `isBinancePayConfigured` (`binance-config.ts:33`), `pollPendingBinancePayments` (`binance-poll.ts:29`), tests pagos |
| `verifyPassword` (Argon2id) | **17** | `login.ts`, `change-password.ts`, `google-auth.ts`, tests acceso/cuenta |
| `createPayment` | **15** | `startPaymentInTx` → pagos; lee `payment_methods.is_enabled` |
| `loadOrderCurrencyRail` | **15** | `POST /api/orders` (`src/app/api/orders/route.ts`) y `createOrder`; lee `payment_methods.code/is_enabled` |
| `readLastPayment` / `startOrderPayment` | **11** / **6** | Lectura de `payments.qr_payload` hacia `/checkout/pago/[token]/qr` |
| `startPaymentInTx` | **10** | `createStartPaymentPort` (5) → `POST /api/orders/[token]/payment` |
| `runEmailTick` | **8** | Cola `email` (`jobs`); despacha `pagos.refund_state`, `pedido.manual_pendiente`, `pedido.automatico_listo` |
| `adminConfirmQrBobPayment` | **6** | Action `confirmQrBobPaymentAction` (`src/features/admin/actions/confirm-qr-payment.ts`) → `payments`/`orders`/`audit_log` |
| `QrPaymentView` / `QrCodeDisplay` | **4** / **5** | `/checkout/pago/[token]/qr`; hoy muestra `payments.qr_payload` como **texto**, no imagen |
| `updateSupportContactAction` | **5** | Configuración admin (`store_settings.support_email`) |

**Lo que el grafo no cubre (verificado con lectura directa / `rg`):** migraciones SQL (`db/migrations/**`), specs sellados, `emails/**`, `package.json`, `.cursor/**`.

---

## Propiedades del cambio

- **Área sensible (disparo de planificación y riesgo ALTO):** pagos + autenticación/re-autenticación + secretos en reposo + migración de esquema + subida de archivos + correo. Tamaño **GRANDE**. Una fuga de una credencial o un QR alterado desvía dinero real.
- **P-1 — No existe re-autenticación fresca en el repo.** `SessionDTO` es `{ userId, role }` (`src/lib/session/types.ts:2`); `getSession` no expone `sessionId` ni `reauthenticated_at`. `specs/google-login/explore.md:41` lo confirma: "No hay `reauthenticated_at`". La prueba fresca hay que construirla.
- **P-2 — Credenciales hoy 100% env, QR sin persistencia.** `loadBinancePayConfig` lee `BINANCE_PAY_API_KEY`, `BINANCE_PAY_API_SECRET`, `BINANCE_PAY_MERCHANT_ID`, `BINANCE_PAY_WEBHOOK_PUBLIC_KEY`, `BINANCE_PAY_BASE_URL` de `process.env` (`src/features/payments/lib/binance-config.ts:18-30`). `payment_methods` solo tiene `code`, `display_name`, `currency`, `is_enabled`, `config jsonb` (sin uso en `src/`), `position`, `updated_at` (`db/schema.sql:795-803`). `startPaymentInTx` prende/apaga `is_enabled` de `binance_pay` según haya o no env (`start-payment.ts:55-66`). El admin **no** tiene pantalla de pagos: `NAV_ITEMS` (`admin-sidebar.tsx:31-100`) no la incluye.
- **P-3 — Cripto en reposo reutilizable, sin inventar.** Keyring `PLAYNEX_DATA_KEYRING` con AES-256-GCM en `scripts/keyring-blob.mjs` (`encodeKeyringBlob`/`decodeKeyringBlob`, formato `versión | nonce | ciphertext | tag`) y cargador único `src/lib/crypto/data-keyring.ts` (`getActiveKey`, `getActiveKeyVersion`, `getKeyByVersion`, `getKeyringVersions`; ausente → `CONFIG_MISSING`, corrupto → `KEYRING_INVALID`, líneas 64-73). El wrapper de Entrega `src/features/entrega/infra/keyring.ts:27-61` es el patrón (`sealContent`/`openContent`); `admin/infra/crypto.ts:58` también lo consume. **No existe wrapper para pagos.**
- **P-4 — El firmador Cloudinary no está en `main`.** `src/lib/cloudinary/` no existe en el worktree base (`ls src/lib/cloudinary` → inexistente). Vive en la rama `feat/paginas-html`: `git show feat/paginas-html:src/lib/cloudinary/sign-upload.ts` (86 líneas): HMAC-SHA1 con `CLOUDINARY_API_SECRET`, `folderSuffix` limitado a `"content" | "home"` (`ALLOWED_FOLDER_SUFFIXES`, línea 30), firma `allowed_formats`, `folder`, `max_file_size`, `timestamp`, `transformation` opcional. **Dependencia dura:** `specs/paginas-html` debe mergearse antes del apply o extenderse su allowlist con `"payments"`.
- **P-5 — El evento de correo nuevo choca con un CHECK.** `email_templates.event_type` tiene CHECK con 7 valores (`db/schema.sql:465`; `db/migrations/0023_email_templates.sql:9-12`), `EMAIL_EVENT_IDS` lista esos 7 (`src/lib/email/types.ts:8-16`) y `EMAIL_TICK_JOB_TYPES` despacha 3 (`src/features/checkout/lib/email/email-tick.ts:31-35`). Agregar un aviso de seguridad exige migración del CHECK + registro del tipo en código; sin fila activa rige default de código.
- **P-6 — QR BOB es dinámico por pedido vía API bancaria desconocida.** `ManualQrBobAdapter` genera `QR_BOB|<amountBob>|manual-qr:<paymentId>` como texto (`qr-bob.ts:18-34`), persistido en `payments.qr_payload` (`start-payment.ts:113-130`) y mostrado tal cual por `QrCodeDisplay` (`qr-code-display.tsx:26-28`). No hay adapter real ni endpoints/formatos del banco.
- **P-7 — Bug preexistente de Binance, fuera de alcance.** `binanceQueryMatchesUsdExpectation` (`binance-client.ts:139`), documentado en `specs/_done/secretos-en-reposo/spec.md:172`: compara `amount_expected::text` de `numeric(20,8)` contra un `toCents` de ≤2 decimales → `false` siempre; la rama `confirmPayment` del webhook Binance es inalcanzable con el shape real. **No se corrige acá**; se fija con test de no-cambio.
- **P-8 — QR fijo no identifica pedido.** La confirmación manual actual (`adminConfirmQrBobPayment`, `qr-bob.ts:39-87`) usa `payments.amount_expected` de la DB y confirma el `paymentId` que el admin elige; un QR estático sin monto único ni comprobante/TxID puede pagarse con monto arbitrario o reutilizarse. Es pregunta abierta (D7).
- **P-9 — Admin sin contraseña (solo Google).** `users.password_hash` es nullable (`db/schema.sql:1319`); el login rechaza cuentas sin hash con `INVALID_CREDENTIALS` uniforme (`src/lib/auth/login.ts:103-108`) y existe el código `PASSWORD_NOT_SET` (`src/lib/errors/codes.ts:55`). Para D3 hay que definir comportamiento explícito.
- **P-10 — Numeración de migraciones.** `main` en `ecc4970` llega a `0024_entrega_chat_inbox_index.sql`; no se fija número: se propone `NNNN_payment_config_admin.sql` con el siguiente libre al mergear.
- **P-11 — Suspenso/UX de máscara.** No hay helper de enmascarado existente (`src/features/admin/data/customers.ts` enmascara email solo para invitados); el formato de máscara (últimos 4, configurable) debe vivir en un único helper sin tocar el diseño (D2).
- **P-12 — Datos de prueba.** El repo centraliza fixtures por feature (`tests/<área>/**`); los sentinels de test siguen el patrón de `specs/_done/secretos-en-reposo` (`GIFT-CENT-<uuid>`, `PIN-CENT-<uuid>`): valores únicos con sufijo `-CENT-<uuid>` barridos contra DB, HTML, JSON y logs.

---

## Flujos conectados

| Flujo | Entrada | Archivos clave | Qué le pasa con este cambio |
|---|---|---|---|
| Start payment | `POST /api/orders/[token]/payment` | `src/features/payments/lib/start-payment.ts:24-140`, `binance-config.ts`, `binance-client.ts`, `create-payment.ts` | Reemplaza lectura directa de env por lectura DB-or-env (transición), fail-closed; QR BOB v1 sigue igual |
| Create order / riel moneda | `POST /api/orders` | `src/features/checkout/lib/order-currency-rail.ts:48-68`, `method-matrix.ts` | Sigue leyendo solo `code`/`is_enabled`; no se le expone ninguna credencial |
| Webhook + poll Binance | `/api/webhooks/*`, cron poll | `binance-webhook.ts`, `binance-poll.ts`, `binance-apply-query.ts`, `binance-client.ts:139`, `confirm-payment.ts` | Consume credenciales desde la nueva fuente; **el bug no se toca** |
| Confirmación manual QR BOB | `/admin/pedidos` pestaña "Pagos por confirmar" | `admin/actions/confirm-qr-payment.ts`, `admin/data/pending-qr.ts`, `qr-bob.ts:39-87` | Sin cambios de flujo; sigue manual v1 |
| Checkout QR | `/checkout/pago/[token]/qr` | `qr-payment-view.tsx`, `qr-code-display.tsx`, `order-read.ts:77`, `order-payment.ts:66` | Debe poder mostrar la **versión vigente** de un QR estático para métodos habilitados a QR fijo; `qr_bob` no regresiona |
| Configuración admin | `/admin/configuracion` | `app/(admin)/admin/configuracion/page.tsx`, `admin-config-view.tsx`, `admin/actions/update-settings.ts`, `admin/application/config.ts` | Suma sección de pagos y modal de re-autenticación |
| Outbox correo | `runEmailTick` + `/api/cron/*` | `email-tick.ts:24-215`, `src/lib/email/types.ts`, `emails/**`, `email_templates` | Nuevo tipo de job/evento de aviso de seguridad; migra CHECK de plantillas |
| Subida Cloudinary | Action admin de firma | `feat/paginas-html:src/lib/cloudinary/sign-upload.ts` (no en main) | Extiende allowlist de carpeta con `"payments"` (aditivo) |
| Cripto keyring | Entrega + Admin stock | `src/lib/crypto/data-keyring.ts`, `scripts/keyring-blob.mjs`, `entrega/infra/keyring.ts` | Nuevo consumidor del **mismo** loader; invisible al cliente |

---

## Paths en scope

- `db/migrations/NNNN_payment_config_admin.sql`
- `db/schema.sql`
- `db/SCHEMA-NOTES.md`
- `src/features/payments/lib/**`
- `src/features/payments/domain/**`
- `src/features/payments/application/**`
- `src/features/payments/data/**`
- `src/features/payments/infra/**`
- `src/features/payments/components/**`
- `src/features/admin/data/payment-config*.ts`
- `src/features/admin/application/payment-config*.ts`
- `src/features/admin/actions/payment-config.ts`
- `src/features/admin/components/admin-payment-config*.tsx`
- `src/features/admin/components/admin-reauth*.tsx`
- `src/features/admin/components/admin-sidebar.tsx`
- `src/features/admin/components/admin-nav-icons.tsx`
- `src/app/(admin)/admin/configuracion/**`
- `src/app/api/admin/payment-config/**`
- `src/lib/cloudinary/sign-upload.ts`
- `src/lib/auth/reauth.ts`
- `src/lib/auth/password.ts`
- `src/lib/crypto/payment-secret.ts`
- `src/lib/crypto/data-keyring.ts`
- `src/lib/errors/codes.ts`
- `src/lib/email/types.ts`
- `src/features/checkout/components/qr-code-display.tsx`
- `src/features/checkout/components/qr-payment-view.tsx`
- `src/features/checkout/lib/order-read.ts`
- `src/features/checkout/lib/order-payment.ts`
- `src/features/checkout/lib/email/email-tick.ts`
- `src/features/checkout/lib/email/payment-config-alert-email.ts`
- `src/features/entrega/data/settings.ts`
- `emails/payment-config-alert.tsx`
- `tests/pagos/**`
- `tests/admin/**`
- `tests/checkout/**`
- `scripts/run-pagos-tests.mjs`
- `scripts/run-admin-tests.mjs`
- `scripts/run-checkout-tests.mjs`

---

## 1. Admin — patrón de mutación, sesión y auditoría

- **Orquestador único:** `runAdminMutation` (`src/features/admin/data/admin-mutation.ts:172`) y `runAdminAction` (línea 257) fijan el orden: sesión → rol admin → rate limit → Zod → TX `{ mutación + audit_log }` → invalidar caché. `runAdminRead` (línea 325) exige admin sin rate limit ni audit. Rate limit por defecto 30/min por actor (`ADMIN_MUTATION_LIMIT`, líneas 27-28), con reloj inyectable (`memory-rate-limit.ts:11`).
- **Auditoría:** `audit_log(id bigint, actor_type, actor_user_id, action, entity_type, entity_id, before jsonb, after jsonb, ip inet, created_at)` (`db/schema.sql:310-322`). La IP se sanitiza con `sanitizeIp` (`admin-mutation.ts:69-72`).
- **Deps reales:** `adminDeps()` (`src/features/admin/data/admin-runtime.ts:9-16`) usa `getSession()` por cookie, `x-forwarded-for` y `getPool()`.
- **Sesión:** `SessionDTO = { userId, role }` (`src/lib/session/types.ts:1-2`); tabla `sessions(id uuid pk, user_id, token_hash bytea, created_at, expires_at, last_seen_at, revoked_at)` (`db/schema.sql:1166-1174`). **No hay re-auth ni `reauthenticated_at`**.
- **Contraseña:** `verifyPassword(plain, hash)` Argon2id (`src/lib/auth/password.ts:10`); `hashPassword` (línea 6). `users.password_hash` nullable (`db/schema.sql:1319`). Códigos existentes: `INVALID_CREDENTIALS`, `PASSWORD_NOT_SET`, `CURRENT_PASSWORD_INVALID`, `RATE_LIMITED`, `UNAUTHENTICATED`, `FORBIDDEN` (`src/lib/errors/codes.ts:1-65`).
- **UI admin:** sidebar con `NAV_ITEMS` (`admin-sidebar.tsx:31-100`) e iconos en `admin-nav-icons.tsx`; configuración consolidada en `/admin/configuracion` (`src/app/(admin)/admin/configuracion/page.tsx`, `admin-config-view.tsx`) con tarjetas `admin-config-cards.tsx` y patrón de actions `update-settings.ts:10-20` → `features/admin/application/config.ts`.
- **Contacto de soporte:** `getSupportContact` lee `store_settings.support_email`/`support_whatsapp` (`src/features/entrega/data/settings.ts:17-27`); editable por `updateSupportContactAction` (`src/features/admin/actions/update-settings.ts:14`). Es el destinatario natural del aviso D4 (no hay otro "correo del dueño" en el esquema).

## 2. Base de datos

- `payment_methods` (`db/schema.sql:795-803`): `code text PK`, `display_name`, `currency`, `is_enabled boolean default false`, `config jsonb default '{}'` (no leído por `src/`), `position`, `updated_at`. PK `payment_methods_pkey` (`schema.sql:1692-1696`); FK `payments_method_code_fkey` (`schema.sql:3019`) prueba que `payments.method_code` referencia `payment_methods(code)`.
- `payments` tiene `status`, `method_code`, `provider_ref`, `checkout_url`, `raw_confirmation jsonb`, `qr_payload` (leído en `order-read.ts:77`, `order-payment.ts:66`).
- `jobs(queue, type, payload jsonb, status, run_at, attempts, max_attempts, locked_at, locked_by, dedup_key, last_error, created_at, finished_at)` (`db/schema.sql:599-615`). Patrón de encolado: `INSERT INTO jobs (queue, type, payload, run_at, dedup_key)` (p. ej. `confirm-payment.ts:145`, `refund-notification.ts:38`).
- `email_templates` (`db/schema.sql:451-468`): `event_type` con CHECK de 7 valores (línea 465); `key = event_type`; sin fila activa ⇒ default de código (comentario `db/migrations/0023_email_templates.sql:3-5`).
- `audit_log` (`db/schema.sql:310-322`) sin restricciones de forma en `before/after`; la disciplina de no guardar secretos es de la feature.
- Migraciones: `0001`–`0024` (`0012` no existe); el `main` actual termina en `0024_entrega_chat_inbox_index.sql`.
- Keyring: formato de blob documentado en `scripts/keyring-blob.mjs:1-18`; cargador `src/lib/crypto/data-keyring.ts`. **No hay** tabla ni columna para credenciales de pago ni para historial de QR.

## 3. Pagos — configuración, Binance y QR BOB

- **Lectura de credenciales Binance:** `loadBinancePayConfig` (`binance-config.ts:18-30`), `isBinancePayConfigured` (línea 32). Callers: `startPaymentInTx` (`start-payment.ts:56,80`), `binance-poll.ts:29`.
- **Start payment:** `createStartPaymentPort` (`start-payment.ts:24-48`) abre TX y llama `startPaymentInTx` (línea 50). Si `methodCode === 'binance_pay'`: sin config ⇒ `UPDATE payment_methods SET is_enabled=false` y `PAYMENT_METHOD_DISABLED`; con config ⇒ `is_enabled=true` y `createBinancePayClient(config).createOrder(...)` (líneas 55-110). **Efecto lateral a preservar:** el flag `is_enabled` de Binance se deriva de la disponibilidad de credenciales.
- **QR BOB:** `ManualQrBobAdapter.createPaymentIntent` devuelve `displayPayload = "QR_BOB|<amountBob>|manual-qr:<paymentId>"` y `providerRef` (`qr-bob.ts:18-28`); `startPaymentInTx` lo persiste en `payments.qr_payload` y `provider_ref` (`start-payment.ts:113-130`). `adminConfirmQrBobPayment` (`qr-bob.ts:39-87`): lock `FOR UPDATE`, exige `method_code='qr_bob'`, delega `confirmPayment` con `amountReceived = amount_expected` de DB y audita `payments.qr_bob.confirm`.
- **Binance confirmación:** `applyBinanceQueryToPayment` (`binance-apply-query.ts:37-130`) usa `binanceQueryMatchesUsdExpectation` (`binance-client.ts:139-156`). El bug está documentado en `specs/_done/secretos-en-reposo/spec.md:172` y testeado en `tests/pagos/binance.contract.test.ts:94-140` (contrato del clasificador). **No tocar.**
- **Checkout QR:** `QrPaymentView` (`qr-payment-view.tsx:41-136`) recibe `displayPayload: string` y `QrCodeDisplay` (`qr-code-display.tsx:15-28`) lo muestra como **texto**; no hay render de imagen ni versión de QR. `order-read.ts:77` y `order-payment.ts:66` mapean `payments.qr_payload` a `displayPayload`.
- **Matriz moneda↔método:** `method-matrix.ts:9-13` (`BOB`: `qr_bob`, `wallet`; `USD`: `binance_pay`). `order-currency-rail.ts:48-68` lee solo `code`/`is_enabled`.

## 4. Subida de imágenes (Cloudinary) — firmador compartido

- En `main` **no existe** `src/lib/cloudinary/`. En `feat/paginas-html`, `src/lib/cloudinary/sign-upload.ts` (86 líneas):
  - `readCloudinaryUploadConfig` lee `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_FOLDER` (líneas 39-49).
  - `signCloudinaryUpload` firma HMAC-SHA1 de `allowed_formats`, `folder=<uploadFolder>/<suffix>`, `max_file_size`, `timestamp`, `transformation?` (líneas 51-86); `ALLOWED_FOLDER_SUFFIXES = {"content", "home"}` (línea 30). Devuelve `cloudName`, `apiKey`, `timestamp`, `signature`, `folder`, `allowedFormats`, `maxFileSize`, `transformation?` — **nunca** `apiSecret`.
- `specs/paginas-html/spec.md` es la dueña del firmador y de `AC-PG-16` (firma admin-only, sin secret, parámetros firmados). Esta feature lo **consume** y requiere extender el allowlist con `"payments"`; no duplica HMAC.
- No hay validador de tipo/tamaño/dimensiones de imagen de servidor en `main` (el límite real lo aplica Cloudinary vía parámetros firmados; la validación posterior usa metadatos devueltos por la subida).

## 5. Correo — outbox y plantillas

- Cola `email` (`jobs.queue='email'`), claim con `SKIP LOCKED` (`email-tick.ts:80-140`), `EMAIL_TICK_LIMIT = 10` (línea 28), tipos con handler en `EMAIL_TICK_JOB_TYPES` (líneas 31-35): `pagos.refund_state`, `pedido.manual_pendiente`, `pedido.automatico_listo`. Cualquier tipo no listado queda cubierto por el dispatch de `sendOrderEmailJob` (líneas 194-210) — un tipo nuevo debe entrar explícitamente al dispatcher.
- Contrato de eventos: `EMAIL_EVENT_IDS` (7 valores, `src/lib/email/types.ts:8-16`); el renderer usa `email_templates` (activo) o default de código.
- Envío SMTP fuera de TX (patrón declarado en `email-tick.ts:20-23`): el encolado del job debe ir **dentro** de la TX de la mutación; el envío lo hace el worker.
- `getSupportContact` (`src/features/entrega/data/settings.ts:17-27`) provee `support_email` (puede ser `null`).

## 6. Tests — suites y nivel actual

- Runners: `npm run test:pagos` (`scripts/run-pagos-tests.mjs`, `tests/pagos/*.test.ts`), `npm run test:admin-suite` (`scripts/run-admin-tests.mjs`, `tests/admin/*`), `npm run test:checkout` (`scripts/run-checkout-tests.mjs`), `npm run test:pg` (`scripts/pg-test-preflight.mjs --require --run ...`), `npm run test:migrations`, `npm run test:keyring`. Todos contra `DATABASE_URL_TEST` (BD propia en `127.0.0.1:5433`), nunca QA/prod.
- Cobertura actual de los flujos tocados:
  - Pagos: `tests/pagos/{amount-match,binance-apply-query,binance-poll,binance.contract,confirm-race}.test.ts` — nivel 3 para confirmación y concurrencia de pago; **sin test de credenciales desde DB ni de QR estático**.
  - Admin: `tests/admin/{admin-action,authz-matrix,authz,qr-confirm,settings,...}.test.ts`; `qr-confirm.test.ts` cubre la confirmación manual; **sin test de re-autenticación**.
  - Checkout: suite propia con render/HTTP de `QrPaymentView`/`QrCodeDisplay`; hoy sin imagen de QR.
  - Keyring: `scripts/keyring-blob.test.mjs` (formato/longitudes/tag); la suite de Entrega cubre `sealContent`/`openContent`.
- Patrón de sentinels: `specs/_done/secretos-en-reposo/spec.md:91-93` barre `information_schema` y stdout/stderr por `GIFT-CENT-<uuid>`/`PIN-CENT-<uuid>`. Este spec replica el patrón para credenciales de pago.

## 7. Riesgo y tamaño

- **Riesgo: ALTO.** Dinero (QR de cobro y credenciales de pasarela), autenticación (re-auth + bloqueo de intentos), secretos (cifrado en reposo, fuga a HTML/JSON/logs), migración con grants, dependencia externa (Cloudinary) y amenaza explícita de **admin comprometido** que desvía pagos cambiando el QR.
- **Tamaño: GRANDE.** Toca migración, pagos, admin (data/action/UI/modal), checkout (render QR), keyring wrapper, correo (nuevo evento + outbox), firmador compartido (allowlist), tests de nivel 3 y suites de 3 dominios.
- **Complejidad de dominio: media.** Configuración sensible con invariantes de seguridad; no amerita DDD ni Clean Architecture completa. Se sigue el patrón existente por capas del repo (`features/<área>/{lib,data,application,components,actions}`).

## 8. Specs selladas que esta feature obliga a enmendar

> No se edita ninguno de estos archivos en esta fase. Se listan para que el dev decida la enmienda antes de `apply`.

| Spec sellada | Conflicto concreto | Enmienda necesaria |
|---|---|---|
| `specs/admin/spec.md` | D16 (línea 73) afirma "Admin no envía correo" y que toda notificación es responsabilidad de Pagos por outbox; esta feature encola un aviso de seguridad desde la superficie admin de configuración de pagos. Además D1 (un solo admin sin permisos granulares) y la lista de CFG (§5.5, línea 210) no contemplan la sección de pagos ni el modal de re-autenticación. | Registrar que Admin **sí** encola el aviso de seguridad `seguridad.payment_config_changed` por el outbox de correo (no es correo transaccional de usuario), que `/admin/configuracion` suma la sección "Pagos" con re-autenticación obligatoria, y que el admin puede editar credenciales/QR delegando la persistencia cifrada en `features/pagos`. |
| `specs/pagos/spec.md` | "Must — Binance (no diferido)" (líneas 67-74) asume credenciales desde env ("Con credenciales testnet/sandbox — create+query; sin credenciales método disabled") y no menciona fuente DB ni transición; "Must — QR BOB" (líneas 76-80) fija adapter desconocido y confirmación manual v1, sin ranura de credenciales bancarias. | Declarar la fuente de credenciales `DB (cifrada) → fallback env` con transición y fail-closed; agregar la ranura genérica de credenciales del banco para `qr_bob` (sin adapter, v1 manual intacta); documentar la coexistencia QR fijo vs Binance Pay API como pregunta abierta (no cambia el comportamiento de `binanceQueryMatchesUsdExpectation`). |
| `specs/checkout/spec.md` | El checkout de QR muestra `displayPayload` texto (`specs/checkout/spec.md:44` fija matriz de métodos; los components de QR renderizan texto). Esta feature introduce que la pantalla de pago muestre la **imagen de la versión vigente** de un QR estático para métodos habilitados a QR fijo, sin cambiar `qr_bob` v1. | Agregar al contrato de la vista de pago la lectura de la versión vigente de QR estático (URL firmada/servida por el servidor) y el no-regresión de `qr_bob` manual; el método/allowlist queda condicionado a la pregunta abierta de Binance. |
| `specs/_done/secretos-en-reposo/spec.md` | El inventario de datos sensibles en reposo (tabla de §"Datos sensibles", línea 46 y siguientes) no incluye credenciales de métodos de pago cifradas con `PLAYNEX_DATA_KEYRING`; su scope fue webhooks/entregas/audit. El bug de Binance se declara allí como deuda de Pagos (línea 172) y no se toca. | Registrar el nuevo dato cifrado (`payment_method_credentials.value_enc` + formato de blob y versión de keyring) como consumidor del mismo loader único, su regla fail-closed (`CONFIG_MISSING`/`KEYRING_INVALID`) y que `audit_log`/correo nunca contienen el secreto; mantener el bug de Binance como deuda sin cambios. |
| `specs/home-editable/spec.md` | D14 (línea 219) y §Pedido incompleto (línea 432): "Editar los ítems de 'Métodos de pago' (solo show/hide/order y label; los ítems siguen el mock/rieles)". Esta feature vuelve editables credenciales y QR de los métodos reales. | Limitar la exclusión a la vitrina del home (visible/orden/label sigue siendo de `home-editable`) y remitir la gestión de credenciales/QR reales a `specs/pagos-config-admin`; aclarar que el home no expone ni edita secretos. |
| `specs/paginas-html/spec.md` | Es dueña del firmador compartido `src/lib/cloudinary/sign-upload.ts` (paths en scope, `AC-PG-16`, R1) con `ALLOWED_FOLDER_SUFFIXES = {"content","home"}` (en `feat/paginas-html`, aún no en `main`). | Enmienda aditiva: permitir `folderSuffix: "payments"` para firma de QR de pagos (mismo HMAC, admin-only, sin secret), manteniendo `content`/`home`; declarar la dependencia de que `feat/paginas-html` debe estar en `main` antes del apply. |
| `specs/plantillas-correo/spec.md` (detectada además de las pedidas) | El catálogo de eventos (`EMAIL_EVENT_IDS` y CHECK de `email_templates.event_type`, `db/schema.sql:465`) tiene 7 eventos; el aviso de seguridad agrega un octavo tipo de correo. | Registrar el nuevo evento `seguridad.payment_config_changed` (audiencia sistema/admin), su plantilla default y la migración aditiva del CHECK; no editable por el admin o con el mismo patrón de plantillas si el dev lo decide. |

## 9. Supuestos, huecos y bloqueos

- **Hueco de dependencia:** el firmador `src/lib/cloudinary/sign-upload.ts` no está en `main`; el apply de esta feature no puede firmar subidas hasta que `feat/paginas-html` (o su equivalente) esté integrado. Se declara dependencia dura.
- **Hueco de proveedor:** API del banco para QR BOB dinámico no documentada (D5). No se inventan endpoints ni nombres de campos; solo ranura genérica vacía.
- **Hueco de decisión:** modo Binance (QR fijo manual vs Binance Pay API webhook) y transición env→DB (D6) y forma de identificar el pedido en un QR fijo (D7) quedan como preguntas abiertas; el spec define comportamiento seguro sin elegir por el dev.
- **Hueco de re-auth:** no existe precedente en el repo; el spec fija el contrato (ventana corta, por sesión y acción, un solo uso, límite de intentos y bloqueo, caso admin Google-only) y delega el mecanismo concreto (tabla vs cookie firmada) a `design` respetando esos invariantes.
- **No verificado / no se inventa:** valores reales de credenciales en producción (el dev indica que hoy producción no tiene `BINANCE_*` cargadas); configuración de Cloudinary; existencia de `support_email` cargado en prod; número real de admins con contraseña vs Google-only; tráfico/p95 real de `/admin/configuracion`. Todo dato faltante queda `null` / "NO VERIFICADO", nunca un valor plausible inventado.
- **Higiene de tests:** esta fase no corre suites; si en apply una suite modifica `db/schema.sql` o `.cursor/skills/database/schema/schema.sql`, se restaura con `git show HEAD:<ruta> > <ruta>` y se reporta.

## 10. 📚 Referencias cargadas

- `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `engram.mdc`, `codegraph.mdc`, `project.mdc`.
- `.cursor/rules/herramientas-detalle.mdc` (protocolo Engram + CodeGraph).
- `.cursor/skills/database/SKILL.md` (migraciones aditivas/idempotentes, expand-contract, grants, correctitud contra `schema/`).
- `.cursor/skills/error-contract/SKILL.md` (Server Action `{ok:false,error:{code,correlationId,fields?}}`, RFC 9457 en Route Handlers).
- `.cursor/skills/backend-reference/SKILL.md` y `.cursor/skills/frontend-reference/SKILL.md` (índices; referencias puntuales se cargan en spec/design si aplica).
- `specs/paginas-html/spec.md` (dueno del firmador y `AC-PG-16`), `specs/admin/spec.md`, `specs/pagos/spec.md`, `specs/checkout/spec.md`, `specs/_done/secretos-en-reposo/spec.md`, `specs/home-editable/spec.md`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
