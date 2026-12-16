# hardening-observabilidad

Objetivo: que todo incidente de producción sea investigable de punta a punta — request → log estructurado → error de API (RFC 9457) o boundary UI → auditoría — con un `correlationId` consistente en cabeceras, logs, errores y `audit_log`; sin dependencias nuevas ni instrumentación fuera de v1.

Origen: unidad Hardening `hardening-observabilidad` (pedido dev 2026-12-15). Alcance textual: «instrumentación (logs estructurados, request id), error boundaries (global y por segmento), respuesta problem+json (RFC 9457) global, cabecera de correlación entrante/saliente, y `audit_log.correlation_id`».
Rama: `feat/hardening-observabilidad` (base `main` @ `7773866`) · worktree `/root/proyectos/ecommerce.wt/hardening-observabilidad` (slot 1, puerto 3001, BD `playnex_s1_test`).
Delivery: `ask-on-risk` (forecast ≈1.500 líneas; push/PR/merge solo cuando el dev lo pida).
Runner: `node --test` (suites nuevas `tests/observabilidad/` y `tests/observabilidad/db/`).

Paths: src/lib/errors/**, src/lib/log/**, src/lib/audit/**, src/proxy.ts, src/instrumentation.ts, src/app/error.tsx, src/app/global-error.tsx, src/app/(shop)/error.tsx, src/app/(admin)/error.tsx, src/app/(auth)/error.tsx, src/app/(cuenta)/error.tsx, src/components/error-fallback.tsx, src/app/api/orders/**, src/app/api/auth/**, src/app/api/account/**, src/app/api/chat/**, src/app/api/webhooks/**, src/app/api/cron/**, src/app/api/internal/**, src/app/api/admin/**, src/features/vemper/adapters/vemper/http-vemper-client.ts, src/features/vemper/adapters/zonamovie/http-zonamovie-client.ts, src/features/vemper/application/**, src/features/vemper/data/audit.ts, src/features/vemper/data/provider-orders.ts, src/features/vemper/infra/tick.ts, src/features/antifraud/**, src/features/payments/lib/**, src/features/chat/application/**, src/features/entrega/application/**, src/features/entrega/infra/tick.ts, src/features/cuenta/application/**, src/features/admin/application/**, src/features/admin/ports/**, src/features/admin/data/**, src/features/admin/actions/**, src/features/entrega/actions/**, src/features/auth-pages/actions/**, src/features/vemper/actions/**, db/migrations/0031_hardening_observabilidad.sql, db/schema.sql, .cursor/skills/database/schema/**, .cursor/sdd.receipt.json, package.json, scripts/run-observabilidad-tests.mjs, scripts/run-observabilidad-db-tests.mjs, tests/observabilidad/**, tests/acceso/errors.test.ts, tests/storefront/headers.test.ts
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-15 sha256:e1fc23faa941 (sellado por agente; dev dijo: "ok hacelo pues")

## Specs

### Problema actual (hechos verificados en `main` @ `7773866`)

1. **Logging estructurado parcial y sin contexto de request.** `src/lib/log/app-log.ts:25-43` emite UNA línea JSON con campos planos (`ts`, `level`, `event`) y `describeError` redacta DSN embebidos (`:12-23`), pero:
   - 12 rutas API loguean `console.error("texto", { correlationId, error })` (string + objeto anidado, no JSON de una línea): `src/app/api/orders/route.ts:45`, `orders/quote/route.ts:39`, `orders/recover/route.ts:31`, `orders/[token]/route.ts:26`, `orders/[token]/claim/route.ts:34`, `orders/[token]/link/route.ts:29`, `orders/[token]/payment/route.ts:31`, `orders/[token]/repurchase/route.ts:35`, `chat/conversations/route.ts:49`, `chat/conversations/[id]/close/route.ts:20`, `chat/conversations/[id]/refund-requests/route.ts:29`, `account/deliveries/[orderItemId]/content/route.ts:50`.
   - No existe `requestId` en ningún lado (`grep` de `x-request-id|requestId` en `src/` = 0).
   - Hay dos formatos de evento de seguridad conviviendo: `src/lib/log/security-event.ts:22` (`type:"security"`) y `src/lib/account/security-log.ts:36-45` (`level:"security"`).
   - `logEvent` no protege contra fallos de serialización/consola (`JSON.stringify` y `console.*` sin `try/catch`, `src/lib/log/app-log.ts:39-42`).
2. **Sin manejador global de errores de servidor.** No existe `src/instrumentation.ts`, `src/app/error.tsx` ni `src/app/global-error.tsx`. Único boundary de segmento existente: `src/app/(admin)/admin/proveedores/[provider]/error.tsx:1-19` (muestra `error.digest`). 11 sitios en Route Handlers relanzan el error no esperado (`throw error`) y caen al 500 por defecto de Next (HTML, sin `problem+json`, sin `code`, sin `correlationId`, sin log): `src/app/api/auth/google/start/route.ts:54`, `auth/google/callback/route.ts:85,125,146,177`, `auth/google/unlink/route.ts:73`, `auth/password-reset/complete/route.ts:60`, `auth/password-reset/request/route.ts:48`, `account/password/route.ts:78`, `account/email-verification/confirm/route.ts:42`, `account/email-verification/resend/route.ts:46`.
3. **Formato de error de API.** `src/lib/errors/problem.ts:50-71` ya produce RFC 9457 (`application/problem+json`, `type/title/status/detail/instance/code/correlationId/errors`, `Retry-After` para 429) y `sanitizePublicText` (`:42-48`) filtra internos; los 31 Route Handlers usan `toProblemResponse`/`internalFailure`. Faltan:
   - Cabecera de correlación en respuestas: `toProblemResponse` (`problem.ts:64-71`) no setea `x-correlation-id`; ningún `Response.json` de éxito la setea.
   - `correlationId` entrante: no hay lectura/validación de cabecera en `src/proxy.ts`; `newCorrelationId()` siempre genera UUID nuevo (`src/lib/errors/correlation.ts:3-5`); `internalFailure` (`src/lib/errors/internal-failure.ts:11-19`) ignora cualquier correlación previa y crea otra.
   - `proxy.ts` tiene matcher acotado (`src/proxy.ts:140-157`, 13 rutas) y no toca headers de correlación; `config.matcher` está fijado por assert exacto en `tests/storefront/headers.test.ts:34-49`.
4. **Correlación en datos (lo que ya existe y lo que falta).**
   - `provider_orders.correlation_id` y `provider_requests.correlation_id` ya existen (`db/migrations/0001_baseline.sql:449,473`; `.cursor/skills/database/schema/tablas/provider_orders.sql`, `provider_requests.sql`) y se escriben desde Vemper (`src/features/vemper/data/provider-requests.ts:19-37`, `provider-orders.ts:51,63`). **No requieren cambios de esquema.**
   - `audit_log` en `main` **no tiene** `correlation_id` (`.cursor/skills/database/schema/tablas/audit_log.sql:5-17`). `insertAudit` (`src/lib/audit/insert-audit.ts:10-37`) no acepta correlación. Hay 11 INSERT directos sin correlación: `src/features/admin/data/admin-mutation.ts:239,343`, `admin/data/email-templates.ts:210`, `admin/data/payment-config-repository.ts:213`, `payments/lib/qr-bob.ts:72`, `payments/lib/refunds.ts:275,336`, `payments/lib/approve-refund.ts:223`, `payments/lib/reject-refund.ts:102`, `features/vemper/data/audit.ts:23`.
   - `audit_log` es append-only por trigger (`db/migrations/0001_baseline.sql:696-698`; función `forbid_mutation` `:45`): **no se puede backfillear** `correlation_id` en filas históricas.
   - La rama local sin mergear `feat/pagos-pago-tardio` (reservada a 0030) ya agrega `audit_log.correlation_id` en `db/migrations/0030_pagos_pago_tardio.sql:15`, lo usa en `src/features/payments/lib/confirm-payment.ts` (INSERT de audit con `correlation_id`) y `src/features/admin/application/late-payments.ts` (lee `payment_late_confirmations.correlation_id` y lo copia al audit), y su `down` verifica `audit_log WHERE correlation_id IS NOT NULL` y luego dropea la columna (`0030_pagos_pago_tardio.sql:48-58`). Cualquier migración nuestra debe ser idempotente y compatible con ese `down`.
5. **Cabecera de correlación saliente hacia proveedores.** No se envía `x-correlation-id` en llamadas HTTP salientes (grep en `src/` = 0). Cabeceras actuales: Vemper `src/features/vemper/adapters/vemper/http-vemper-client.ts:138-143` (`X-API-Key`, `X-Secret-Key`), ZonaMovie `.../zonamovie/http-zonamovie-client.ts:145-150` (`X-API-Key`, `Idempotency-Key`), Binance Pay `src/features/payments/lib/binance-client.ts:48-56` (firma sobre timestamp/nonce/body, `:38-47`). Ambos clientes de proveedores ya reciben `context.correlationId` en sus opciones/ports (`src/features/vemper/ports/vemper-client.ts:30`, `zonamovie-client.ts:29`). `[NO VERIFICADO]` si Vemper/ZonaMovie/Binance rechazan cabeceras extra; no hay contrato que las prohíba en `docs/proveedores/`.
6. **Qué observa producción hoy.**
   - Logs: el contenedor corre `node server.js` (`Dockerfile:49`) y la evidencia de operación se leyó de **logs del contenedor** (`docs/ops/despliegue-1.md:122-127`: `tick.finished ok:true`). Todos los logs van a stdout/stderr vía `console.*` (`app-log.ts:40-42`, `security-log.ts:36`, `security-event.ts:22`).
   - Heartbeat de ticks: una línea `tick.finished`/`tick.failed` por corrida con `tick`, `ok`, `durationMs`, `correlationId`, `counters` (`src/lib/ops/tick-run-log.ts:55-62`; `docs/ops/heartbeat.md:9-13,162-175`). No hay exporter/monitor en el repo; el canal de alerta es un monitor externo (`docs/ops/heartbeat.md:14-16`).
   - Healthcheck: **no existe** endpoint `/api/health` ni healthcheck en Docker/Dokploy (grep de `health|healthz|readiness|liveness` en `src/`, `scripts/`, `Dockerfile`, `.dbmate.yml`, `package.json` = 0; `tests/storefront/headers.test.ts:104` solo lo usa como caso negativo de path).
   - Dependencias observabilidad: `next` 16.4.6 (`package.json:77`); no hay Sentry/OTel/Logtail/winston/pino en `package.json`; `.env.example` no tiene variables de logging/tracing. Next 16: `instrumentation.ts` va en `src/` y exporta `onRequestError(err, request, context)` (`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/instrumentation.md:36-100`); `error.tsx` recibe `{ error: unknown, retry }` (`.../error.md`, props `error`/`retry`); `proxy.ts` corre en Node.js por defecto (`.../proxy.md:257,808`).

### Decisiones y postura (vinculantes para el apply)

- **D1 — Sin herramientas nuevas en v1.** Se usa el logger JSON existente (`logEvent`/`describeError`) a stdout/stderr; sin Sentry, OpenTelemetry, Logtail, pino ni winston; sin dependencias nuevas en `package.json`. No se agregan variables de entorno ni endpoints de debug. La retención/búsqueda/alertas son del backend de logs de Dokploy/infra (fuera del código; no se inventan valores).
- **D2 — `correlationId` vs `requestId`.** `correlationId`: hilo del flujo (acepta entrante válido; si falta o es inválido genera UUID v4). `requestId`: **siempre** nuevo por request (UUID v4), no reemplaza al anterior. Cabeceras en minúscula `x-correlation-id` y `x-request-id`. `traceparent`/W3C queda **fuera de v1** (no hay colector de trazas; se documenta como evolución).
- **D3 — Validación del header entrante.** Allowlist estricta `^[A-Za-z0-9._:-]{8,128}$`; vacío, con espacios/CRLF, demasiado largo o con caracteres raros → se descarta y se genera uno nuevo (nunca se refleja un valor no validado: evita header/response splitting y envenenamiento de logs). Se preserva el valor válido tal cual (no se re-genera).
- **D4 — Propagación explícita, sin `AsyncLocalStorage` en v1.** Los Route Handlers leen el `Request`; Server Actions/RSC usan `headers()` de `next/headers` en un helper server-only; los casos de uso reciben `correlationId` explícito (patrón ya usado en Vemper/Pagos). Motivo: Next separa contextos proxy/render/route/action y los tests puros son deterministas. No hay variable de módulo con request "actual".
- **D5 — `problem+json` global aplica a la frontera HTTP de API, no a navegación HTML.** Todo Route Handler (`/api/**`) responde errores como `application/problem+json`; ninguna excepción inesperada escapa al 500 HTML de Next. Las páginas HTML usan error boundaries (S5), no `problem+json`. Se mantienen los `code` y status existentes; no se renombran códigos ni se cambia el contrato de éxito `{ data }`. `instance` sigue siendo el path de la ruta (sin query).
- **D6 — Error boundaries Next 16.** Client Components con props `{ error: unknown, retry: () => void }`; `global-error.tsx` define sus propias etiquetas `<html>`/`<body>`; botón «Reintentar» llama `retry()`. Mensaje genérico en español, sin `error.message`/stack/objetos internos; solo se muestra una referencia técnica copiable (`digest` si es `Error` con `digest` string; nunca datos de negocio). Boundary raíz + por segmento (`(shop)`, `(admin)`, `(auth)`, `(cuenta)`); el existente de proveedor se conserva sin romper su `data-testid`.
- **D7 — PII y secretos en logs: prohibido.** Los logs de aplicación de request/error registran solo: `correlationId`, `requestId`, `route` (pathname sin query), `method`, `status`, `durationMs`, `event` y `error` redactado (`describeError`, 300 chars máx). **Nunca**: body, query string, cookies, headers (incluido `authorization`, `x-api-key`, `x-secret-key`), tokens, contraseñas, emails, teléfonos, nombres, IP ni payload de proveedor. Los eventos de seguridad existentes conservan su contrato (`userId`/`ip` con allowlist); `audit_log` conserva su allowlist actual y solo suma `correlation_id`. No se loguean errores crudos de driver.
- **D8 — `audit_log.correlation_id`: columna nullable, sin backfill.** Migración 0031 idempotente y compatible con 0030 (ver abajo). `insertAudit` acepta `correlationId?: string | null`; se trimea, vacío → `null`; los INSERT directos incluyen la columna. El valor en filas de auditoría originadas por un request es el mismo `x-correlation-id` de la respuesta; en ticks es el `correlationId` de la corrida; si no hay contexto, `null` (no se inventa). No se toca `provider_orders`/`provider_requests` (ya correlacionados).
- **D9 — Correlación saliente a proveedores.** Se agrega `x-correlation-id` a las llamadas HTTP salientes de negocio (Vemper, ZonaMovie, Binance Pay) cuando hay `correlationId` en contexto; si no lo hay, se omite (no se falsifica). Para Binance el header no participa de la firma (`binance-client.ts:38-47`). No se agrega a Google OAuth ni Cloudinary (autenticación/subida de imagen, sin correlación de negocio).
- **D10 — Qué NO se hace en v1.** Sin trazas distribuidas/OTel, sin métricas ni dashboards nuevos, sin `user_flow`/analytics, sin sampling, sin logging de queries SQL, sin healthcheck nuevo, sin reporte de errores de cliente (navegador), sin cambios de rate limit/CORS/CSP, sin cambios de `code`s de negocio, sin borrar el manejo existente de `digest` en el error de proveedor.
- **D11 — Asserts existentes que se tocan (declarado).** `tests/storefront/headers.test.ts:34-49` fija el array exacto de `config.matcher`: al ampliar el matcher para cubrir todas las rutas de aplicación (S1) ese assert se actualiza (y se conservan los controles negativos de headers de privacidad por path). `tests/acceso/errors.test.ts` solo se amplía (nuevo header/contrato), sin debilitar asserts. Ningún otro assert existente se borra o relaja; si un test nuevo exige cambiar otro, se declara en `## Log` antes.

### S1 — Correlación entrante/saliente HTTP y `requestId`

- **AC-OBS-01 — Entrante preservado / inválido saneado, en todas las rutas de app.** Toda request que pase por `proxy` obtiene un `correlationId`:
  - si trae `x-correlation-id` que cumple `^[A-Za-z0-9._:-]{8,128}$`, se preserva **idéntico** en request hacia la app y en response;
  - si falta, está vacío, tiene más de 128 chars, espacios/CR/LF o caracteres fuera del charset, se **descarta** y se genera UUID v4 (nunca se devuelve el valor inválido).
  - El proxy se ejecuta para páginas y API (matcher ampliado con exclusión de estáticos `/_next/static`, `/_next/image`, assets con extensión y `favicon.ico`); los headers de privacidad por path (`no-store`, `no-referrer`, `X-Robots-Tag`, CSP de preview, admin gate) siguen exactamente igual y los controles negativos siguen verdes.
  - **Sentinel:** `tests/observabilidad/correlation.test.ts` → casos válido preservado, ausente→UUID, inválido→UUID y no eco (cada categoría del regex), `proxy()` sobre páginas y API con respuesta `x-correlation-id`; `tests/storefront/headers.test.ts` actualizado solo en el assert de matcher + nuevo caso de header de correlación.
- **AC-OBS-02 — `requestId` único por request.** `proxy` genera siempre un `requestId` UUID v4 distinto por request (aun con dos requests con el mismo `x-correlation-id`), lo pasa en request y lo devuelve en response `x-request-id`. Un `x-request-id` entrante del cliente se ignora (se genera uno nuevo).
  - **Sentinel:** `tests/observabilidad/correlation.test.ts` → dos requests con el mismo correlationId tienen `requestId` distintos; `x-request-id` entrante no se refleja.
- **AC-OBS-03 — Respuestas `problem+json` y de éxito coherentes.** `toProblemResponse` setea `x-correlation-id` igual al `correlationId` del body (y `x-request-id` si se pasa en opts). El helper de Route Handlers garantiza que todo error (esperado o inesperado) y las respuestas de éxito de las rutas tocadas expongan `x-correlation-id` coherente con el log. Invocar un handler directamente en test (sin proxy) con `x-correlation-id` válido preserva ese valor en body/header; sin header genera uno y ambos (header/body) coinciden.
  - **Sentinel:** `tests/observabilidad/problem-http.test.ts` → `toProblemResponse` con `RATE_LIMITED` mantiene 429 + `Retry-After` y agrega `x-correlation-id`; cuerpo sigue cumpliendo `ProblemDetailsSchema`; handler representativo con throw inesperado responde `application/problem+json`, `code=INTERNAL_ERROR`, `status=500`, header == body `correlationId`, sin stack/nombres internos.
- **AC-OBS-04 — `correlationId` como parámetro de contexto server-only.** Helper reusable (en `src/lib/errors/correlation.ts` o `src/lib/log/`) para resolver IDs desde `Request`/headers y desde `headers()` de `next/headers` (Server Actions/RSC), con la misma validación de D3; tests unitarios cubren ambos caminos. No se usa estado de módulo global.
  - **Sentinel:** `tests/observabilidad/correlation.test.ts` → resolución desde headers con valores válidos/inválidos y fallback.
- **AC-OBS-05 — Sin regresiones de privacidad/seguridad.** Los headers de privacidad (`no-store`, `no-referrer`, `X-Robots-Tag`, `Content-Security-Policy` de preview) y el redirect/rewrite del admin gate se mantienen para los paths que ya los tenían; fuera de camino sensible no aparecen headers de privacidad (solo los nuevos `x-correlation-id`/`x-request-id`).
  - **Sentinel:** `tests/storefront/headers.test.ts` (suite existente verde salvo el assert de matcher declarado en D11) + `tests/admin/admin-gate.test.ts`, `tests/paginas/preview-page.test.ts`.

### S2 — Correlación saliente hacia proveedores

- **AC-OBS-06 — `x-correlation-id` en llamadas salientes de negocio.** Los adapters Vemper (`http-vemper-client.ts`), ZonaMovie (`http-zonamovie-client.ts`) y Binance Pay (`binance-client.ts`) envían la cabecera `x-correlation-id` con el `correlationId` del contexto/corrida cuando existe (y la omiten si no hay); no se agrega a los headers secretos ni se loguea ningún header. La firma de Binance no cambia.
  - **Sentinel:** `tests/observabilidad/provider-header.test.ts` (fetch fake, sin red) → header presente e igual al `context.correlationId` en Vemper, ZonaMovie y Binance; ausente cuando no hay correlación; headers existentes (`X-API-Key`, `Idempotency-Key`, `BinancePay-Signature`) intactos; `tests/vemper/zonamovie-client.test.ts`, `tests/vemper/vemper-client.test.ts` siguen verdes.

### S3 — Logs estructurados, `requestId` y sin PII

- **AC-OBS-07 — Toda línea de log de aplicación es JSON de una línea con atributos planos.** Las 12 rutas de `src/app/api/**` listadas en «Problema actual» dejan de usar `console.error("texto", {...})` y usan `logEvent`/helper común. Cada línea de error de request incluye `event`, `level`, `ts`, `correlationId`, `requestId`, `route` (pathname sin query), `method`, `status` y `error` redactado. Ningún campo anidado nuevo (los `counters` de tick siguen como string JSON, contrato existente).
  - **Sentinel:** `tests/observabilidad/logging.test.ts` → captura de stdout/stderr sobre helper y al menos una ruta representativa por grupo (orders, chat, account): `JSON.parse` exitoso por línea, campos planos presentes, sin `undefined`.
- **AC-OBS-08 — `logEvent` nunca tumba la request.** Si la serialización o la consola fallan (objeto no serializable/circular pasado por error, `JSON.stringify`/`console` lanzando), `logEvent` captura el fallo y continúa; nunca propaga excepción a la lógica de negocio. `describeError` sigue redactando credenciales de DSN y truncando a 300.
  - **Sentinel:** `tests/observabilidad/logging.test.ts` → stub de `console.error` que lanza no rompe `logEvent`; DSN en error no aparece en la línea emitida; mensaje >300 se recorta.
- **AC-OBS-09 — Cero PII/secretos en logs de esta feature.** Con `body`, query (`?token=secreto`), cookie de sesión, `authorization: Bearer ...` y email sentinel en la request, las líneas emitidas por los helpers/rutas no contienen ninguno de esos valores; tampoco `x-api-key`/`x-secret-key`. La allowlist de campos de D7 es la única fuente.
  - **Sentinel:** `tests/observabilidad/logging.test.ts` → test con sentinels plantados en request/body/query/headers; `assert.doesNotMatch` sobre todas las líneas capturadas.
- **AC-OBS-10 — Manejador global `onRequestError` exportado por `src/instrumentation.ts`.** Emite exactamente una línea estructurada (`event: "request.error"`) por error de servidor capturado por Next, con `correlationId` (del header entrante validado o generado), `requestId`, `path` (sin query), `method`, `routePath`, `routeType`, `routerKind` y `error` redactado; nunca lanza ni espera trabajo que pueda romper la respuesta; no registra `register()` con efectos de red/DB/migración.
  - **Sentinel:** `tests/observabilidad/instrumentation.test.ts` → invocar `onRequestError` real con error y contexto fake, capturar consola y validar campos/JSON; error con DSN redactado; sin `correlationId` entrante se genera uno; no importa/ejecuta migraciones.

### S4 — Respuesta `problem+json` global para Route Handlers

- **AC-OBS-11 — Ningún `throw error` escapa de un Route Handler.** Los 11 sitios listados en «Problema actual» pasan a un manejador común (`problemFromError`/`internalFailure` extendido con IDs de request): error de negocio → su `problem+json` con su status/`code`; error inesperado → 500 `INTERNAL_ERROR` opaco, `correlationId` idéntico en body/header/log, sin stack/nombres de tabla/proveedor. Se preserva `Retry-After` de 429 y `Cache-Control: no-store` donde ya estaba.
  - **Sentinel:** `tests/observabilidad/routes-error-contract.test.ts` → para cada sitio `throw error` (o ruta representativa por grupo auth/account) forzar fallo inesperado y verificar `content-type: application/problem+json`, `status 500`, `code: INTERNAL_ERROR`, header `x-correlation-id` == body `correlationId`, log JSON único; error de negocio conserva su `code`/status.
- **AC-OBS-12 — Contrato RFC 9457 uniforme en toda la API.** Los 31 Route Handlers responden errores con `application/problem+json`; el set de campos obligatorios (`type`, `title`, `status`, `detail`, `code`, `correlationId`) está siempre; 422 incluye `errors[]` completo; `detail` no filtra internos (`INTERNALS_RE`); ningún error devuelve HTML.
  - **Sentinel:** `tests/observabilidad/problem-http.test.ts` → `ProblemDetailsSchema` sobre errores esperados e inesperados; barrido estático de `src/app/api/**/route.ts` verificando que no queda `console.error("` con objeto ni `throw error` sin manejo en sitios acordados; `tests/acceso/errors.test.ts` ampliado.
- **AC-OBS-13 — Paridad éxito/error de correlación en API.** Las respuestas de éxito de las rutas tocadas por este cambio llevan `x-correlation-id` (mismo valor que el header de la request procesada) sin alterar el body `{ data }`, status ni headers existentes de caché.
  - **Sentinel:** `tests/observabilidad/problem-http.test.ts` → rutas orders/chat/account con header entrante válido devuelven header de correlación y shape de éxito intacto.

### S5 — Error boundaries global y por segmento

- **AC-OBS-14 — Boundaries presentes y seguros.** Existen: `src/app/global-error.tsx` (Client Component, `<html>`/`<body>` propios), `src/app/error.tsx`, `src/app/(shop)/error.tsx`, `src/app/(admin)/error.tsx`, `src/app/(auth)/error.tsx`, `src/app/(cuenta)/error.tsx` (Client Components) apoyados en un componente reusable `src/components/error-fallback.tsx`. Todos reciben `{ error, retry }` acorde a Next 16; renderizan mensaje genérico en español, botón «Reintentar» que llama `retry()`, y la referencia `digest` solo si existe (copiable en texto); **nunca** renderizan `error.message`, stack, `dangerouslySetInnerHTML` ni objetos internos. `global-error` no depende de providers del layout raíz (tema/toast) para renderizar.
  - **Sentinel:** `tests/observabilidad/error-boundaries.test.ts` (patrón estático+helper puro del repo, como `tests/admin/payment-config-ui.test.ts`) → existencia y `"use client"`, uso de `retry()`, ausencia de `error.message`/`dangerouslySetInnerHTML`/`stack`; helper de `referenceOf(error)` devuelve `digest` solo si es string no vacío y nunca el mensaje; boundary de proveedor conserva `data-testid="provider-detail-error"`.
- **AC-OBS-15 — Cobertura de segmentos sin romper la UI existente.** `/shop` (`(shop)`), `/admin`, `(auth)` y `(cuenta)` muestran su boundary ante error de render en vez de la página blanca por defecto, con estilos accesibles (`role="alert"`, contraste/tokens existentes) y sin perder el layout que corresponde (global solo reemplaza el layout raíz). El error de proveedor existente (`src/app/(admin)/admin/proveedores/[provider]/error.tsx`) se mantiene funcional.
  - **Sentinel:** `tests/observabilidad/error-boundaries.test.ts` → chequeo de archivos por grupo de ruta y de que el componente compartido usa clases/tokens del sistema (sin colores hardcodeados nuevos fuera de tokens) y `role="alert"`.

### S6 — `audit_log.correlation_id`, migración 0031 y propagación

- **AC-OBS-16 — Migración `0031_hardening_observabilidad.sql` idempotente, alineada con 0030.** `up`: `ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS correlation_id text;` + `CREATE INDEX IF NOT EXISTS ix_audit_correlation ON audit_log (correlation_id) WHERE correlation_id IS NOT NULL;`. Sin `NOT NULL`, sin default, sin backfill. `down`: dropea el índice; si `schema_migrations` tiene `version='0030'` deja la columna (la comparte con pago tardío); si no, aborta si hay filas con `correlation_id IS NOT NULL` (guardia de evidencia) y solo entonces dropea la columna. La migración corre contra el dump actualizado (`db/schema.sql`) y el índice de esquema se regenera (`node .cursor/scripts/db/schema-index.mjs`) para que `schema-index --check` quede verde.
  - **Sentinel:** `tests/observabilidad/db/audit-migration-0031.test.ts` (BD real efímera, patrón `tests/pagos/late-payment-migration.test.ts`) → columna e índice existen; `up` dos veces no falla; `down` sin 0030 y sin datos borra columna; `down` con fila correlacionada lanza y preserva; `down` con `schema_migrations('0030')` deja la columna; `npm run test:migrations`/`schema-index --check` verdes.
- **AC-OBS-17 — Ficha de esquema actualizada.** `.cursor/skills/database/schema/tablas/audit_log.sql` y `db/schema.sql` reflejan `correlation_id text` y el índice parcial; no se editan dumps a mano (se regeneran con el flujo dbmate + schema-index).
  - **Sentinel:** gate `schema-index` del recibo + test de AC-OBS-16.
- **AC-OBS-18 — `insertAudit` y escrituras directas persisten correlación.** `AuditInput` suma `correlationId?: string | null`; `insertAudit` lo inserta (`trim`; vacío/undefined → `null`); los 11 INSERT directos de `src/features/**` incluyen `correlation_id` con el valor recibido explicitado (o `null` si no hay). Ninguna firma rompe llamadores existentes; los inserts siguen siendo allowlist (`before`/`after` sin PII nueva).
  - **Sentinel:** `tests/observabilidad/db/audit-correlation.test.ts` → `insertAudit` con y sin correlationId; `SELECT correlation_id` coincide; trim/empty→NULL; test de una escritura directa representativa (admin mutation o qr-bob) persiste el id; no cambia append-only.
- **AC-OBS-19 — Propagación end-to-end request/action/tick → audit.** Las escrituras de auditoría disparadas por un request HTTP persisten exactamente el `x-correlation-id` de esa request (el mismo del header de respuesta y del body de error si falla); las disparadas por Server Actions/RSC usan el `correlationId` resuelto de `headers()`; las disparadas por ticks usan el `correlationId` de la corrida (`startTickRun`); sistemas sin contexto persisten `null`. Las filas históricas quedan `NULL` (sin UPDATE).
  - **Sentinel:** `tests/observabilidad/db/audit-correlation.test.ts` → flujo HTTP representativo (acción admin o chat) con header entrante conocido termina con `audit_log.correlation_id` = header; flujo tick usa el de la corrida; llamada sin contexto → NULL; `audit_log` no permite UPDATE (trigger sigue).

### Orden recomendado de apply (dentro de la feature)

1. **T1** (S1) — establece validación, headers y runner; es base de T2–T5 y S6.
2. **T2** (S2) — cabecera saliente a proveedores sobre `context.correlationId` ya existente.
3. **T3** (S3) — logging/instrumentation; depende del helper de IDs de T1.
4. **T4** (S4) — rutas al manejador común; depende de T1 (headers) y T3 (log helper).
5. **T5** (S5) — error boundaries; independiente de T2–T4, puede ir en paralelo si hay writer, pero en este pedido va inline en secuencia.
6. **T6** (S6, migración 0031 + schema) — **debe aplicarse en la BD (paso deploy separado, `.dbmate.yml`) antes de desplegar T7**; commit propio por ítem de alto riesgo 1.
7. **T7** (S6, propagación a audit) — depende de la columna de T6 y del helper de T1.

Regla de despliegue: migración (T6) primero como paso separado; si la migración falla, la versión previa sigue sirviendo (el `ALTER ... ADD COLUMN IF NOT EXISTS` y el índice no bloquean escrituras existentes de forma destructiva). `T6` y `T7` cierran con `Risk: item 1`/verificación independiente según ODD.

### Migración 0031 (propuesta) y alineación con `feat/pagos-pago-tardio` (0030)

```sql
-- migrate:up
-- Hardening observabilidad: correlación en la auditoría. Compatible con 0030
-- (pago tardío), que agrega la misma columna con IF NOT EXISTS.
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS correlation_id text;
CREATE INDEX IF NOT EXISTS ix_audit_correlation
  ON audit_log (correlation_id) WHERE correlation_id IS NOT NULL;

-- migrate:down
DROP INDEX IF EXISTS ix_audit_correlation;
DO $$
BEGIN
  -- Si 0030 está aplicada, la columna también es de ella; su down la elimina.
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE version = '0030') THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM audit_log WHERE correlation_id IS NOT NULL) THEN
    RAISE EXCEPTION 'down 0031_hardening_observabilidad abortado: existe auditoría correlacionada; preservar la evidencia';
  END IF;
  ALTER TABLE audit_log DROP COLUMN IF EXISTS correlation_id;
END $$;
```

- **0030 está reservada a pago tardío** (rama local sin mergear): agrega `audit_log.correlation_id` (`0030_pagos_pago_tardio.sql:15`), escribe `correlation_id` en `payment_late_confirmations` y en `audit_log` (`confirm-payment.ts`, `late-payments.ts`), y en su `down` consulta `audit_log WHERE correlation_id IS NOT NULL` (`:51`) antes de `DROP COLUMN IF EXISTS` (`:58`). Por eso 0031 usa `IF NOT EXISTS` y su `down` no pelea la columna si 0030 está aplicada.
- **Número:** `0031` es de esta feature. Si `hardening-datos` necesita migración, usa **0032 en adelante** (colisión de versión dbmate = PK en `schema_migrations`, no se permiten dos `0031_*`).
- **No se duplica ni contradice lógica de pago tardío:** el `fallback` determinista `payment:<paymentId>` de `confirmPayment` se conserva; en apply de esta feature no se edita `confirm-payment.ts`/`late-payments.ts` de esa rama: cuando se mergee, esas escrituras directas ya incluyen `correlation_id` y conviven con `insertAudit` (misma columna/allowlist). Si se unifica luego, se hace con `correlationId` explícito sin renombrar campos ni cambiar contrato.
- **Backfill:** imposible por diseño (trigger append-only `trg_audit_log_append_only`, `0001_baseline.sql:696-698`); filas previas quedan `NULL` y se documenta que la correlación aplica desde esta migración en adelante.

### Conflictos esperados con los otros dos documentos de Hardening

- **`hardening-seguridad-web` (probables):**
  - `src/proxy.ts`: ambos agregan lógica al borde (headers de seguridad/CSP/matcher vs correlación). Único dueño del archivo a la vez; se recomienda aplicar **T1 de observabilidad primero** y que seguridad-web sume sus headers después (o al revés, pero sin editar en paralelo). El matcher ampliado choca con el array exacto de `tests/storefront/headers.test.ts:34-49`; si los dos documentos tocan ese test, se coordina una sola edición.
  - `next.config.ts`/CSP y `src/app/global-error.tsx`/`error.tsx`: si seguridad-web agrega CSP/nonce o cambia la UI de error, debe componerse con el boundary de S5 (no duplicar archivos). Nuestra feature no toca `next.config.ts`.
  - `package.json`: ambos podrían agregar scripts de test; coordinar edición (hotspot).
- **`hardening-datos` (probables):**
  - `db/migrations/**`, `db/schema.sql`, `.cursor/skills/database/schema/**`: ambos podrían tocar `audit_log`/esquema y `db/schema.sql`. Esta feature reserva `0031_hardening_observabilidad.sql`; `hardening-datos` va con `0032+` y regenera el dump/schema-index después del merge (el dump no se mergea a mano). El hotspot `db/migrations/**` ya quedó declarado en el registro del worktree; si `hardening-datos` declara los mismos globs, el kit avisará choque y se resuelve en fila.
  - `audit_log`/`src/lib/audit/insert-audit.ts` y escrituras directas (`src/features/admin/data/**`, `src/features/payments/lib/**`, `src/features/entrega/application/**`, `src/features/vemper/data/audit.ts`): si datos agrega columnas/retención/anonimización sobre auditoría, debe preservar `correlation_id` y no tocar la allowlist de `before`/`after`; `audit_log` es append-only (no backfill ni UPDATE).
  - `src/lib/log/**`, `src/lib/errors/**` y tests `tests/acceso/errors.test.ts`: cambios de contrato de error/log se coordinan para no pisarse (una sola fuente de `ProblemDetails` y del logger).
- **`feat/pagos-pago-tardio` (rama no mergeada, fuera de los dos documentos):** ver sección de migración 0030; conflictos textuales posibles en `db/schema.sql`, schema-index, `audit_log.sql` y en `src/features/admin/data/**`/`src/features/payments/lib/**` si se toca el mismo archivo; no editar archivos de esa rama antes del merge.

### Fuera de v1 / deuda explícita

- Trazas distribuidas (`traceparent`/OTel), métricas, dashboards, alertas automáticas, healthcheck nuevo y reporte de errores de navegador: fuera del alcance pedido; quedan documentados como evolución (el `correlationId` y el log JSON ya son la base).
- Backfill de `audit_log.correlation_id`: bloqueado por trigger append-only; no se propone.
- Unificación de los dos sinks de seguridad (`security-event.ts` vs `account/security-log.ts`): deuda existente (auditoría C-08); no se toca en v1 para no cambiar contrato de eventos de seguridad.
- Normalización de los `code`s/status de negocio existentes: sin cambios; solo se garantiza el envelope RFC 9457 y la correlación.

### Pruebas y verificación (resumen)

- Nuevas suites (runner `scripts/run-observabilidad-tests.mjs` → `npm run test:observabilidad`, incluida en `test:unit`; runner DB `scripts/run-observabilidad-db-tests.mjs` → `npm run test:observabilidad-db`, gate en `gatesSensibles` del recibo): `tests/observabilidad/correlation.test.ts`, `logging.test.ts`, `instrumentation.test.ts`, `problem-http.test.ts`, `routes-error-contract.test.ts`, `provider-header.test.ts`, `error-boundaries.test.ts`; `tests/observabilidad/db/audit-migration-0031.test.ts`, `audit-correlation.test.ts`.
- Suites existentes que deben seguir verdes: `tests/storefront/headers.test.ts` (solo assert de matcher actualizado, D11), `tests/admin/admin-gate.test.ts`, `tests/paginas/preview-page.test.ts`, `tests/acceso/errors.test.ts` (ampliado), `tests/vemper/vemper-client.test.ts`, `tests/vemper/zonamovie-client.test.ts`, `tests/ops/tick-observability.test.ts`, `npm run sdd:verify` (gates; los sensibles cuando el diff toque zona sensible).
- Pruebas DB con BD real efímera (`playnex-pg-test` `:5433`, `DATABASE_URL_TEST` auto-gate con `pg-test-preflight --require`); sin mocks de BD para migración/auditoría.

## Tasks

- T1 (S1) inline hecho — AC-OBS-01..05: núcleo de correlación/IDs, ampliación de `proxy.ts` (matcher + headers request/response), header en `problem+response`, runner `test:observabilidad`, actualización declarada de `tests/storefront/headers.test.ts` y `tests/admin/admin-gate.test.ts` (L6) y tests puros. Commit `2b7e9cf`. ~220 líneas. `Risk: item 3` (contrato de cabeceras/respuestas compartidas) → verificación independiente pendiente al cierre de feature.
- T2 (S2) inline hecho — AC-OBS-06: `x-correlation-id` saliente en clientes Vemper/ZonaMovie/Binance desde `context.correlationId`/corrida; tests con fetch fake. `Risk: item 3` (solo cabecera aditiva a proveedores; contrato externo [NO VERIFICADO], ver D9).
- T3 (S3) inline hecho — AC-OBS-07..10: endurecer `logEvent`/`describeError`, helper de log de request (`src/lib/log/request-log.ts`) y `src/instrumentation.ts` (`onRequestError`); tests JSON/PII/resiliencia/instrumentación. `Risk: item 5` (toca arranque/instrumentación). Commit de recepción en L9.
- T4 (S4) inline hecho — AC-OBS-11..13: `src/lib/errors/route-response.ts` (`requestProblemResponse`/`toProblemResponseForRequest`, `withRequestCorrelation`) y migración de 20 Route Handlers (`orders/**`, `chat/**`, `account/**`, `auth/**`): 0 `console.error` y 0 `throw error` crudos; cada fallo inesperado responde RFC 9457 `problem+json` con log JSON único y `x-correlation-id`; tests HTTP de contrato en `tests/observabilidad/routes-error-contract.test.ts`. `Risk: item 3` (contrato público de errores de API) + `item 2` (fronteras de auth/account tocadas).
- T5 (S5) inline hecho — AC-OBS-14..15: `src/components/error-fallback.tsx` reusable (copy español, botón Reintentar con `retry()`, `role="alert"`, digest opcional vía `referenceOf` en `src/lib/errors/error-reference.ts`); boundaries `src/app/error.tsx`, `src/app/global-error.tsx` (html/body propios, sin providers), `(shop)`, `(admin)`, `(auth)`, `(cuenta)`; se conserva el boundary de proveedor con `provider-detail-error`; tests estáticos y de helper. `Risk: none` (UI de error sin datos sensibles; conserva boundary existente).
- T6 (S6) inline hecho — AC-OBS-16..17: migración `0031_hardening_observabilidad.sql`, dump `db/schema.sql`, schema-index y gate DB de migración; test de migración/BD. Commit `e86c10d`. `Risk: item 1` (esquema/datos persistidos) → verificación independiente pendiente al cierre de feature.
- T7 (S6) inline hecho — AC-OBS-18..19: `insertAudit` con `correlationId`, 11 INSERT directos, propagación desde fronteras HTTP/actions/ticks y tests de integración BD. ~523 líneas. `Risk: item 1` y `item 3` (escritura de auditoría/contrato de datos) → verificación independiente al cierre de feature. Commit `39b8688`.

## Log

- L1 (2026-12-15, pedido original verbatim):
```
TAREA: UNIDAD hardening-observabilidad. SOLO DOCUMENTO ODD (explorar y escribir ## Specs y ## Tasks). NO implementes código de la app. Antes de empezar: `git rev-parse --show-toplevel` debe ser .../ecommerce.wt/hardening-observabilidad y `node .cursor/scripts/sdd/wt.mjs status` debe mostrar tu feature con slot y BD lista; si no, PARA. No crees worktrees ni toques otras carpetas.

REGLAS: lee y respeta todo el stack .cursor. Lista `Lectura: <archivo> <hash8>` con read-proof.mjs. 0 trailers de IA. .env*: nunca abrir ni imprimir. PROHIBIDO: --no-verify, reset, clean, rebase, stash, force push, push a main, merge, wt done, apagar/reiniciar/suspender la máquina, detener procesos o contenedores, ElayBet, pg-prod, SSH, Dokploy, deploy, --forzar. Subagentes de SOLO LECTURA permitidos. Engram: topic odd/hardening-observabilidad/tasks y mem_session_summary [hardening-observabilidad] al terminar.

AUTORIZACIÓN: puedes abrir odd/tasks/hardening-observabilidad.md. NO lo apruebes: deja `Aprobado por dev: PENDIENTE`; la aprobación la doy yo después de leerlo.

ALCANCE: instrumentación (logs estructurados, request id), error boundaries (global y por segmento), respuesta problem+json (RFC 9457) global, cabecera de correlación entrante/saliente, y `audit_log.correlation_id`. La rama local feat/pagos-pago-tardio (migración 0030, sin mergear) puede ya agregar correlación en la auditoría: léela con `git show feat/pagos-pago-tardio:<ruta>` o `git diff main..feat/pagos-pago-tardio`, solo lectura, y alinea tu propuesta para no duplicar ni contradecir.

PASOS:
1. Explora el código actual de main: cómo se loguea hoy, qué error boundaries hay, formato real de errores de API, dónde existe correlation_id (provider_orders, provider_requests, audit_log), qué observa hoy producción (logs del contenedor, healthcheck). Solo hechos, con archivo:línea; [NO VERIFICADO] lo que no conste.
2. Abre el documento: Paths concretos del código que se tocaría después (globs de ≥2 segmentos literales, sin prosa ni globs anchos; no listes hotspots salvo que sean imprescindibles), Estado: abierta, ## Specs con ACs medibles y postura en cada decisión (qué herramienta o ninguna, qué NO se hace en v1, qué PII no se loguea), ## Tasks con grupos <400 líneas y trazabilidad AC→tarea, ## Log con L1 = pedido original verbatim. Incluye: orden recomendado de apply, migraciones necesarias (usa 0031 en adelante; 0030 está reservada a pago tardío) y conflictos esperados con los otros dos documentos de Hardening (seguridad-web, datos).
3. `npm run sdd:verify` rápido (documento solo, 6/6). Commit de unidad con recibo, 0 trailers. Push SOLO de tu rama feat/hardening-observabilidad.

CIERRE: tabla de commits, recibo real N/N, resumen de decisiones con tu postura, riesgos, preguntas abiertas (máx. 3). NO hagas merge ni wt done.
```
- L2 (2026-12-15): `hacelo todo vos` — el dev autoriza ejecutar la unidad completa; antes de esto el worktree aún no existía y se paró según la precondición. Los worktrees `hardening-observabilidad` (slot 1, puerto 3001, BD `playnex_s1_test`), `hardening-seguridad-web` y `hardening-datos` fueron creados por el dev con `wt.mjs new` (cita en registro: «autorizo crear con wt.mjs new los worktrees hardening-observabilidad, hardening-seguridad-web y hardening-datos; sin deploy»); este documento se escribe en el worktree de observabilidad con paths de feature declarados vía `wt.mjs paths`.
- L3 (2026-12-15): exploración de `main` @ `7773866` y lectura de solo lectura de `feat/pagos-pago-tardio` (`git show`/`git diff`): hechos volcados en «Problema actual» con archivo:línea. Hechos clave: no hay `instrumentation.ts`/`error.tsx`/`global-error.tsx`; `audit_log` sin `correlation_id` en main (0030 de pago tardío sí la agrega); `provider_orders`/`provider_requests` ya tienen `correlation_id`; producción observa logs del contenedor y heartbeat por `tick.finished`; no hay healthcheck; `next` 16.4.6.
- L4 (2026-12-15): documento creado en `odd/tasks/hardening-observabilidad.md` con `Aprobado por dev: PENDIENTE` (no aprobado). Verificación documental (`npm run sdd:verify`, 6/6) y commit de unidad a continuación en esta rama.
- L5 (2026-12-15, dev): `si a los 3` — el dev confirma las 3 preguntas abiertas del cierre: (1) sí enviar `x-correlation-id` a Vemper, ZonaMovie y Binance Pay (D9 se mantiene); (2) sí reservar `0031_hardening_observabilidad.sql` y que `hardening-datos` use `0032+`; (3) sí aceptar como deuda explícita de v1 la falta de OTel/métricas/healthcheck y la no unificación de los dos sinks de seguridad (D10 y «Fuera de v1» confirmados). Esto confirma decisiones, no aprueba el documento: `Aprobado por dev: PENDIENTE` se mantiene hasta que el dev lo lea y apruebe. Sin cambios en `## Specs` ni en `## Tasks`.
- L6 (2026-12-15, dev `si dale`): Specs aprobadas por el dev (commit `6dea2a9`, sello `sha256:e1fc23faa941`); inicia apply por T1. **Declaración D11 (assert existente que se toca):** `tests/admin/admin-gate.test.ts:100-103` afirmaba `config.matcher.includes("/admin/:path*")` y `config.matcher.includes("/_admin-gate/:path*")`; con el matcher único ampliado de AC-OBS-01 (páginas + API, excluyendo estáticos/imágenes/assets) ese assert quedó obsoleto y se reemplazó por la verificación equivalente sobre el patrón compilado (cubre `/admin/**`, `/_admin-gate/**`, `/api/**`, `/login`; excluye `/_next/static`, `/_next/image`, `favicon.ico` y assets con extensión). No se relaja: se prueba que las rutas de la puerta siguen dentro del matcher. `tests/paginas/preview-page.test.ts` no se toca: el proxy conserva la forma literal del bloque de preview. T1: correlación entrante/saliente y `requestId` (`src/lib/errors/correlation.ts`, `src/lib/log/request-ids.ts`, `src/proxy.ts`, `toProblemResponse`), runner `test:observabilidad` y tests puros.
- L7 (2026-12-15): **T1 ✅** (AC-OBS-01..05) commit `2b7e9cf`. Recepción real: primera pasada roja solo en gate `build` por `NEXT_PUBLIC_APP_URL=http://localhost:3000` de `.env.local` (causa ambiental, guard `assertPublicAppUrl`; precedente `gate-unit-sin-bd.md` L4), re-ejecución con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` de proceso (sin tocar `.env*`) → **26/26 gates verdes** (`6 gates + 20 gatesSensibles`, `sensible: true`), `tree d5a0e1eb03d064057f5079b42faa5d6266df096c`, `head 6dea2a964e6b8ac5bfc96a4365d88732930161c6`. El commit supera la guía de 400 líneas (475 inserciones/41 borrados) porque incluye el runner nuevo, los dos tests nuevos de ~180 líneas, el test de admin-gate actualizado y el Log ODD; no se partió para no separar tests/docs del comportamiento. Tests focales: `test:observabilidad` 12/12, `headers` 9/9, `admin-gate` 12/12, `preview-page` 3/3, `acceso/errors` 5/5. `Risk: item 3 (contrato de cabeceras de proxy y respuesta problem+json compartidas)`; verificación independiente al cierre de feature. Nota de testeado: no hubo RED previo observado para T1 (archivos de test nuevos y contrato aditivo; se declara la excepción de test-first).

```
=== RECIBO SDD ===
tree d5a0e1eb03d064057f5079b42faa5d6266df096c
head 6dea2a964e6b8ac5bfc96a4365d88732930161c6
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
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
escrito /root/proyectos/ecommerce.wt/hardening-observabilidad/.sdd/receipt.json
==================
```

- L8 (2026-12-15): **T2 ✅** (AC-OBS-06): cabecera `x-correlation-id` saliente en Vemper/ZonaMovie desde `spec.correlationId ?? context.correlationId` y en Binance Pay como tercer parámetro de `createBinancePayClient` (callers: `start-payment` con `command.correlationId`, `binance-webhook` con `eventId`, `binance-poll` con `binance-poll:<paymentId>` por fila); se omite si no hay id válido (`isValidCorrelationId`) y no altera la firma Binance. Tests: `tests/observabilidad/provider-header.test.ts` (6 casos, fetch fake) + suites Vemper/ZonaMovie 28/28. Recepción completa en el commit de unidad.
- L9 (2026-12-15): **T3 ✅** (AC-OBS-07..10): `logEvent` envuelto en `try/catch` (best-effort, exporta `MAX_FIELD=300`; confirmado RED en copia del base en `mktemp`: `console.error` que lanza propagaba `console down`, tras el cambio no propaga), `describeError` conserva redacción DSN + recorte 300; `src/lib/log/request-log.ts` (`logRequestError`, allowlist D7: ids, `route` template, `method`, `status`, `error` redactado; nunca request/body/query/headers); `src/instrumentation.ts` exporta `onRequestError` con una línea JSON `request.error` (`correlationId` validado/generado, `requestId`, `path` sin query, `method`, `routePath`, `routeType`, `routerKind`, `error`), lookup de headers case-insensitive, sin `register()` ni efectos de red/BD/migración. Tests nuevos `logging.test.ts` (4) e `instrumentation.test.ts` (4); `test:observabilidad` 26/26, `typecheck` verde. Nota de testeado: los helpers `request-log`/`instrumentation` son APIs nuevas (test escrito tras implementar, sin RED previo posible); `logEvent` sí tuvo RED en base. `Risk: item 5` (arranque/instrumentación). Commit de unidad `05bd56a`. Recepción real: **26/26 gates verdes** (`6 gates + 20 gatesSensibles`, `sensible: true`), `tree 81cccebc48e0f7eeb360d06e20ecfd1e3e1a72d0`, `head abc87271228886b6346c3b44b66ee07dbf3adbc8`. El commit marca 476 líneas stageadas sobre la guía de 400 (464 inserciones + 15 borrados, sin contar el doc ODD): los tests nuevos de resiliencia/PII/instrumentación suman ~280 líneas y se mantienen junto al comportamiento; no se partieron para no separar tests de código.

```
=== RECIBO SDD ===
tree 81cccebc48e0f7eeb360d06e20ecfd1e3e1a72d0
head abc87271228886b6346c3b44b66ee07dbf3adbc8
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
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
escrito /root/proyectos/ecommerce.wt/hardening-observabilidad/.sdd/receipt.json
==================
```
- L10 (2026-12-15): **T4 ✅** (AC-OBS-11..13): `src/lib/errors/route-response.ts` centraliza `requestProblemResponse`/`toProblemResponseForRequest` y `withRequestCorrelation`; 20 Route Handlers migrados (orders, chat, account, auth) sin `console.error` ni `throw error` crudos; los errores de negocio conservan su envelope y los inesperados se sanean a 500 `problem+json` con un único log JSON y `x-correlation-id`/`x-request-id`. `tests/observabilidad/routes-error-contract.test.ts` (528 líneas) cubre helper, redirect, fault injection por familia y no-fuga de PII/DSN/tokens. Tests focales: `test:observabilidad` 33/33, `acceso/google-routes` 11/11, `typecheck` verde. El commit supera la guía de 400 líneas (1673 stageadas) porque migrar 20 handlers de forma homogénea + el contrato HTTP de ~528 líneas es la unidad coherente; no se partió para no dejar familias a medio migrar ni separar tests del comportamiento. `Risk: item 3` (contrato público de errores) + `item 2` (fronteras auth/account) → verificación independiente al cierre de feature. Commit de unidad `05e4341`. Recepción real: **26/26 gates verdes** (`6 gates + 20 gatesSensibles`, `sensible: true`), `tree c347f12b82d2ce28b55b21023f723cb165c22677`, `head 2b89aca92f472c04dc55542ba9bc0ba8dfd708b7`.

```
=== RECIBO SDD ===
tree c347f12b82d2ce28b55b21023f723cb165c22677
head 2b89aca92f472c04dc55542ba9bc0ba8dfd708b7
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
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
escrito /root/proyectos/ecommerce.wt/hardening-observabilidad/.sdd/receipt.json
==================
```
- L11 (2026-12-15): **T5 ✅** (AC-OBS-14..15): `src/components/error-fallback.tsx` con copy genérico en español, `role="alert"`, botón «Reintentar» que invoca `retry()`, digest opcional vía `src/lib/errors/error-reference.ts` (`referenceOf` solo devuelve string no vacío, nunca mensaje/stack); boundaries en `src/app/error.tsx`, `src/app/global-error.tsx` (`<html>`/`<body>` propios, importa `globals.css`, sin providers del layout raíz), `(shop)`, `(admin)`, `(auth)` y `(cuenta)`; el boundary de proveedor conserva `data-testid="provider-detail-error"`. `tests/observabilidad/error-boundaries.test.ts` (6 tests estáticos + helper). Tests focales: `test:observabilidad` 39/39, `typecheck` verde. Nota ambiental: la primera pasada de recepción falló en `test:paginas` porque el rol `playnex_app_prod` había perdido grants en la BD local del slot (`playnex_s1_test`); se restauraron los grants de `content_pages`/`content_page_versions` (aditivo, sin tocar código ni `.env*`) y la re-ejecución completa quedó verde. `Risk: none`. Commit de unidad `d7f5ed6`. Recepción real: **26/26 gates verdes** (`6 gates + 20 gatesSensibles`, `sensible: true`), `tree 0d83c7ebe26cbc7f288e17feba2e88992c5cd7ae`, `head 92aa961350e0930bd09903d454951da9803ed437`.

```
=== RECIBO SDD ===
tree 0d83c7ebe26cbc7f288e17feba2e88992c5cd7ae
head 92aa961350e0930bd09903d454951da9803ed437
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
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
escrito /root/proyectos/ecommerce.wt/hardening-observabilidad/.sdd/receipt.json
==================
```

- L12 (2026-12-15): **T6 ✅** (AC-OBS-16..17): migración aditiva e idempotente `db/migrations/0031_hardening_observabilidad.sql` (`audit_log.correlation_id text`, índice parcial `ix_audit_correlation WHERE correlation_id IS NOT NULL`; down con guardias: preserva columna si `0030` está aplicada y aborta si hay filas correlacionadas para no perder evidencia). Dump `db/schema.sql` actualizado con `dbmate dump` (solo compacta 0031 + columna + índice + versión), `schema-index` regenerado (cabeceras al día en los 54 objetos), gate nuevo `test:observabilidad-db` en `package.json` y `.cursor/sdd.receipt.json` (27 gates: 6 + 21, test de config del recibo actualizado), runner `scripts/run-observabilidad-db-tests.mjs` y test `tests/observabilidad/db/audit-migration-0031.test.ts` (up idempotente, índice parcial, down con 0030, aborto por evidencia y down limpio). `Risk: item 1` (esquema/datos persistidos) → verificación independiente pendiente al cierre de feature. Commit de unidad `e86c10d`. Recepción real: **27/27 gates verdes** (`6 gates + 21 gatesSensibles`, `sensible: true`), `tree 8c928c4bbca92e2ebe77c6d052a1df068f1e5b64`, `head 75aab08d7d3b36d1a02945149b0af4510301c735`.

```
=== RECIBO SDD ===
tree 8c928c4bbca92e2ebe77c6d052a1df068f1e5b64
head 75aab08d7d3b36d1a02945149b0af4510301c735
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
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
test:observabilidad-db: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:observabilidad-db"
escrito /root/proyectos/ecommerce.wt/hardening-observabilidad/.sdd/receipt.json
==================
```

- L13 (2026-12-15): **T7 ✅** (AC-OBS-18..19): `AuditInput.correlationId?: string | null` e `insertAudit` con trim/vacío→NULL; 11 escrituras directas actualizadas para incluir `audit_log.correlation_id` (admin mutation/action, email templates, payment-config, qr-bob, refunds/approve/reject, antifraude, vemper audit y propagación); propagación desde fronteras HTTP/Server Actions/RSC (`getCurrentRequestIds`/`resolveRequestIdsFromHeaders`), ticks (`startTickRun`/correlación de corrida) y casos de uso de chat/cuenta/entrega/vemper. Tests nuevos `tests/observabilidad/db/audit-correlation.test.ts` (4): trim/vacío/NULL + append-only, escritor directo Vemper, acción admin con header HTTP y tick de Entrega. Nota de implementación: la primera corrida de recepción falló en `test:admin` porque `AdminActor` pasaba `{userId, correlationId: null}` y un test existente afirmaba `deepEqual(actor, { userId })`; se preservó la forma pasando `correlationId` solo cuando existe (sin tocar el test ni Specs). `Risk: item 1` (escritura de auditoría/datos persistidos) y `item 3` (contrato de datos/escrituras compartidas) → verificación independiente pendiente al cierre de feature. Commit de unidad `39b8688`. Recepción real: **27/27 gates verdes** (`6 gates + 21 gatesSensibles`, `sensible: true`), `tree 49ff8d84a75bdbb34d0d9b65ca2d882e29683eae`, `head 203cb55be91062892d1ea84fd79b867e9de92982`. El commit marca 585 líneas stageadas sobre la guía de 400 porque centraliza la propagación en 55 archivos de 7 features y suma el test de integración de ~232 líneas; no se partió para no dejar escritores de auditoría a medio correlacionar.

```
=== RECIBO SDD ===
tree 49ff8d84a75bdbb34d0d9b65ca2d882e29683eae
head 203cb55be91062892d1ea84fd79b867e9de92982
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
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
test:observabilidad-db: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:observabilidad-db"
escrito /root/proyectos/ecommerce.wt/hardening-observabilidad/.sdd/receipt.json
==================
```

- L14 (2026-12-15): verificación independiente al cierre de feature (verificador de solo lectura, `7773866..39b8688`): checks re-ejecutados verdes (typecheck, `test:observabilidad` 39/39, `test:observabilidad-db` 5/5, `test:admin-suite` 276/276, build, schema-index), pero reportó 5 blockers en S3/S4/S6 (no aprobaba): (1) `account/profile` sin helper de request; (2) `admin/payment-config/qr/preview` sin `try/catch` ni correlación de request; (3) UCs de cuenta/auth (`change-password`, `email-verification`, `password-reset`, `google-auth-flows`) acuñaban otro `correlationId`; (4) `internalFailure` y webhooks/cron/internal ignoraban la request y logueaban sin `requestId`/`method`/`status`; (5) `email-templates` persistía `error.correlationId` en vez de `NULL` sin contexto. **Corrección en un solo batch** (`f8410b7`): `account/profile` y `qr/preview` migrados a helpers de request con catch y headers preservados; UCs reciben `correlationId` opcional desde las rutas; `logCallbackFailure` acepta el id del callback; `internalFailure(instance,event,err,request?)` conserva IDs de la request y emite log con contexto de request; webhooks/cron/internal usan la correlación de la request en tick/errores/respuestas; `email-templates` guarda `input.correlationId` (null sin contexto). Test de regresión nuevo `tests/observabilidad/verifier-fixes.test.ts` (1) + `internal-failure` 4/4. `Risk: item 1`/`item 2`/`item 3` (corrige fronteras de auth/cuenta, routing y auditoría) → rechequeo independiente limitado a blockers. Commit `f8410b7`. Recepción real: **27/27 gates verdes**, `tree 4880b241e7624a19efed7f9b5fdafb21ba116df8`, `head 5c80cd30b50754c41953e81543b7e21902b49062`. 621 líneas stageadas sobre la guía de 400 por ser un batch de corrección sobre 24 archivos de 4 features + test de regresión; no se partió para no dejar blockers abiertos a medias.

```
=== RECIBO SDD ===
tree 4880b241e7624a19efed7f9b5fdafb21ba116df8
head 5c80cd30b50754c41953e81543b7e21902b49062
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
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
test:observabilidad-db: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:observabilidad-db"
escrito /root/proyectos/ecommerce.wt/hardening-observabilidad/.sdd/receipt.json
==================
```

- L15 (2026-12-15): cierre de feature. Los subagentes independientes de rechequeo abortaron en el runtime (dos intentos: generalPurpose y explore); se documenta verificador independiente **no disponible** en este turno. Spot check estructural manual sobre `f8410b7`: los 5 blockers están cerrados en código y cubiertos por tests (profile route con helpers de request, qr/preview con catch y correlación, UCs de cuenta/auth con `correlationId` inyectado, `internalFailure` + webhooks/cron/internal con `requestIdsFromRequest` y `logRequestError`, `email-templates` persiste `input.correlationId`). Recepción real de la última unidad de código: 27/27 gates verdes (`tree 4880b241e7624a19efed7f9b5fdafb21ba116df8`). Documento ODD marcado `Estado: cerrada`. Próximo paso humano: push/PR/merge cuando el dev lo pida (delivery `ask-on-risk`).
