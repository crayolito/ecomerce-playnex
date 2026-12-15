# Spec — Configuración de pagos desde el admin (credenciales + QR)

| Campo | Valor |
|---|---|
| Feature | `pagos-config-admin` — gestión admin de credenciales de métodos de pago y QR estáticos, cifradas en reposo, con re-autenticación fresca, auditoría y aviso por correo |
| Worktree / rama | `/root/proyectos/playnex-enmienda-pagoscfg` · `spec/pagos-config-admin-enmienda` (enmienda 2026-12-14; base `spec/pagos-config-admin-design` @ `832f40e`) |
| Base | `origin/main` @ `ecc4970d1853fdca2d3ac45c4350da0435f7c284` (código vigente consultado con `git show origin/main:<ruta>`) |
| Fecha | 2026-12-14 |
| Autor | agente (sdd-spec). Sello corrido por el agente por **instrucción explícita del dev** en la autorización de esta sesión |
| Estado | Pendiente de aprobación del dev (el sello `Aprobado por dev:` lo agrega `sdd-gate.mjs approve`) |
| Riesgo | **ALTO** — dinero (QR de cobro/credenciales de pasarela), autenticación (re-auth + bloqueo), secretos en reposo, migración con grants, amenaza de admin comprometido que desvía pagos |
| Tamaño | **GRANDE** — migración, pagos, admin (data/action/UI/modal re-auth), checkout (QR), keyring wrapper, correo (evento + outbox), firmador compartido, verificación de QR al publicar, tests nivel 3 |
| Depende de | `specs/paginas-html` (dueña del firmador `src/lib/cloudinary/sign-upload.ts`, **ya presente en `origin/main`**: el apply solo amplía su allowlist aditiva con `"payments"`, E6), `specs/_done/secretos-en-reposo` (keyring `PLAYNEX_DATA_KEYRING`), `specs/plantillas-correo` (outbox/plantillas), `specs/admin`, `specs/pagos`, `specs/checkout` |
| Explore | `specs/pagos-config-admin/explore.md` |
| Enmienda 2 | 2026-12-14 (decisión expresa del dev, re-sellado autorizado solo de `specs/pagos-config-admin`): el QR de pago admite **SOLO `jpg`/`jpeg`/`png`**. Se retira `webp` de D4, AC-PC-15 (`allowedFormats: "jpg,png"`), AC-PC-16, CHECK `format` de `payment_qr_versions` y constraints de `ImageField`. AC-PC-30 se mantiene (firma PNG/JPEG al publicar). |
| BD de tests | `playnex_enmiendapagoscfg_test` en `playnex-pg-test` (Docker local, loopback :5433; `DATABASE_URL_TEST` en `reports/mutation/local-pg.env`; migraciones reales, teardown garantizado; nunca QA/prod) |

```
⚠️ FLUJOS SIN COBERTURA / DEPENDENCIAS (revisar antes de aplicar)
- Firmador Cloudinary (`src/lib/cloudinary/sign-upload.ts`): **YA está en `origin/main`** (verificado
  con `git show origin/main:src/lib/cloudinary/sign-upload.ts` en la enmienda 2026-12-14). Se quita el
  bloqueo por merge; el apply solo amplía su allowlist aditiva con `"payments"` y agrega test (E6).
  Sin configuración Cloudinary la respuesta sigue siendo `IMAGE_UPLOAD_NOT_CONFIGURED`.
- QR BOB v1 manual (`qr-bob.ts:39-87`, `ManualQrBobAdapter`): NO se toca. La ranura genérica de
  credenciales del banco nace VACÍA (sin campos inventados) hasta que el stakeholder documente la API.
- Bug preexistente de Binance (`binanceQueryMatchesUsdExpectation`): NO se corrige aquí; se fija
  con test de no-cambio. La coexistencia QR fijo vs Binance Pay API queda como pregunta abierta.
- Un QR fijo no identifica el pedido: opciones y modos de fallo documentados; NO se decide.
- checkout/pago: hoy renderiza texto (`QrCodeDisplay`); la imagen de QR estático solo aplica a
  métodos declarados QR fijo. `qr_bob` (dinámico/manual v1) no regresiona.
- Verificación de bytes del QR al publicar (E3/AC-PC-30): descarga acotada **solo** a
  `https://res.cloudinary.com` derivada de un `public_id` ya validado, sin redirecciones, timeout
  corto y tope de tamaño; comprueba firma PNG/JPEG y calcula `sha256`. Nunca corre en el render
  público/checkout; en CI se simula con fetch mockeado.
- Subida a Cloudinary: integración externa; no corre en CI. Se testea el firmador (params/secret
  nunca al cliente), la validación de metadatos/adjunto y la verificación al publicar con fetch
  simulado; el límite real de subida lo aplica Cloudinary.
```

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
- `src/app/api/webhooks/binance-pay/route.ts`
- `src/app/(shop)/checkout/pago/[token]/qr/page.tsx`
- `src/lib/cloudinary/sign-upload.ts`
- `src/lib/auth/reauth.ts`
- `src/lib/auth/password.ts`
- `src/lib/crypto/payment-secret.ts`
- `src/lib/crypto/data-keyring.ts`
- `src/lib/errors/codes.ts`
- `src/lib/email/types.ts`
- `src/lib/email/payment-config-alert-contract.ts`
- `src/lib/email/defaults.ts`
- `src/lib/email/events.ts`
- `src/lib/log/security-event.ts`
- `src/lib/session/**`
- `src/features/checkout/components/qr-code-display.tsx`
- `src/features/checkout/components/qr-payment-view.tsx`
- `src/features/checkout/components/order-access-panel.tsx`
- `src/features/checkout/lib/order-read.ts`
- `src/features/checkout/lib/order-payment.ts`
- `src/features/checkout/lib/email/email-tick.ts`
- `src/features/checkout/lib/email/payment-config-alert-email.ts`
- `src/features/entrega/data/settings.ts`
- `src/components/admin/image-field/**`
- `emails/payment-config-alert.tsx`
- `docs/ops/ticks.md`
- `tests/pagos/**`
- `tests/admin/**`
- `tests/checkout/**`
- `scripts/run-pagos-tests.mjs`
- `scripts/run-admin-tests.mjs`
- `scripts/run-checkout-tests.mjs`

## Problema

- **P1 — Credenciales de pago atadas al entorno, sin superficie admin.** `loadBinancePayConfig` lee `BINANCE_PAY_API_KEY`, `BINANCE_PAY_API_SECRET`, `BINANCE_PAY_MERCHANT_ID`, `BINANCE_PAY_WEBHOOK_PUBLIC_KEY`, `BINANCE_PAY_BASE_URL` (`src/features/payments/lib/binance-config.ts:18-30`). Rotarlas exige redeploy; el admin no ve si están configuradas ni quién las cambió. `payment_methods` solo tiene `is_enabled` y un `config jsonb` sin uso (`db/schema.sql:795-803`).
- **P2 — QR sin gestión ni historial.** El QR BOB v1 es un `displayPayload` de texto (`qr-bob.ts:18-34`, `qr-code-display.tsx:26-28`) y no existe almacenamiento versionado de imágenes de QR estáticos para métodos que los usen. No hay vista previa, historial ni rollback.
- **P3 — Cambiar un destino de cobro no exige prueba fresca.** Cualquier sesión admin activa (cookie de hasta 30 días) podría alterar credenciales o el QR de cobro sin volver a probar identidad. No existe re-autenticación (`SessionDTO = { userId, role }`, `src/lib/session/types.ts:2`; `specs/google-login/explore.md:41`: "No hay `reauthenticated_at`").
- **P4 — Un cambio de QR/credencial no deja rastro suficiente ni aviso.** `audit_log` existe (`db/schema.sql:310-322`) pero no hay disciplina para no filtrar secretos en `before/after`, ni alerta por correo al soporte/dueño cuando cambia un destino de cobro.
- **P5 — El admin solo con Google no tiene contraseña.** `users.password_hash` es nullable (`db/schema.sql:1319`); `PASSWORD_NOT_SET` ya existe (`src/lib/errors/codes.ts:55`).
- **P6 — La API bancaria BOB es desconocida.** No hay adapter real; la confirmación v1 es manual (`adminConfirmQrBobPayment`, `qr-bob.ts:39-87`). No se pueden inventar endpoints ni nombres de campos.
- **P7 — Coexistencia Binance y transición desde env sin definir.** Hoy `startPaymentInTx` deriva `is_enabled` de la presencia de env (`start-payment.ts:55-66`) y la rama de confirmación tiene un bug conocido (`binanceQueryMatchesUsdExpectation`, `binance-client.ts:139`; documentado en `specs/_done/secretos-en-reposo/spec.md:172`). El dev indica que hoy **producción no tiene** `BINANCE_*` cargadas.
- **P8 — Un QR fijo no identifica el pedido.** Monto arbitrario, pago duplicado o atribución ambigua a un pedido; las opciones de mitigación tienen modos de fallo distintos y la decisión es del dev.

## Decisiones (implementan D1–D7)

- **D1 — Credenciales editables, invisibles al cliente, cifradas.** Las credenciales de métodos de pago se gestionan desde el admin, nunca llegan al navegador (ni en HTML/RSC, JSON, logs ni errores), se cifran en reposo con `PLAYNEX_DATA_KEYRING` (formato AES-256-GCM de `scripts/keyring-blob.mjs`, loader único `src/lib/crypto/data-keyring.ts`), se leen solo en servidor (`import "server-only"`) con caché corta e invalidación y fallan cerradas si faltan (`CONFIG_MISSING`/`KEYRING_INVALID`). Los campos editables por método salen de un **esquema en código** (allowlist por `method_code`/`field_key`); "agregar más" significa sumar campos/QR de métodos que **ya tienen adaptador en código**. Un método realmente nuevo requiere código (adapter + matriz + migración/seed); el admin no crea métodos ni claves arbitrarias.
- **D2 — Visualización enmascarada (E2, 2026-12-14).** El admin nunca ve el valor completo: solo `configured` (sí/no), `maskedHint`, `updated_at` y quién la cambió. Por defecto se muestran los **primeros 4** caracteres (`{ kind: "prefix", visibleChars: 4, side: "first" }`) y el resto se reemplaza por `•`/`*`; la política es **configurable por tipo de campo** en el esquema en código (único lugar, sin tocar componentes ni columnas). Los campos largos y los de clave privada/PEM usan política `opaque`: `maskedHint` muestra solo "configurada" y una huella corta (p. ej. primeros 8 hex de `sha256` del valor), sin ningún carácter del valor. Si el valor es más corto o igual a los caracteres visibles, se muestran solo asteriscos/bullets (nunca el valor completo); `opaque` con valor corto cae a bullets. No existe endpoint/action que devuelva el valor en claro. `maskedHint` y `audit_log.before/after` del mismo campo usan el MISMO contrato (AC-PC-05/12 alineados).
- **D3 — Re-autenticación fresca obligatoria.** Cambiar o agregar una credencial o una imagen QR exige un modal que pide la contraseña del admin. El servidor rechaza el cambio sin prueba fresca: ventana corta (≤ 300 s), atada a la sesión actual y al usuario, de un solo uso y por acción, verificada en la **misma TX** de la mutación; contraseña contra Argon2id con `verifyPassword` (`src/lib/auth/password.ts:10`); límite de intentos (p. ej. 5 en 15 min) con bloqueo temporal (`RATE_LIMITED`/`REAUTH_LOCKED` + `retryAfterSec`) y evento de seguridad. En v1 el contador/bloqueo de `REAUTH_LOCKED` vive **en memoria por proceso** detrás de una interfaz (`ReauthAttemptStore` o equivalente) que permita reemplazarlo por un límite persistente en Postgres en el próximo ciclo Hardening de datos; se registra como deuda aceptada con condición de disparo (multi-réplica o reinicios) (E4). La UI no es la frontera. **Admin sin contraseña (solo Google):** `password_hash IS NULL` → `PASSWORD_NOT_SET` (422, mensaje existente "Tu cuenta usa Google y no tiene contraseña"), no se emite prueba y no se puede mutar hasta que el admin establezca una contraseña por el flujo existente de recuperación/creación de contraseña (`src/features/cuenta/application/password-reset.ts:239` setea `password_hash`). Re-consentimiento OAuth con `prompt=login` queda como alternativa futura (pregunta abierta).
- **D4 — QR estático versionado y protegido.** El admin sube la imagen con el firmador compartido `src/lib/cloudinary/sign-upload.ts` (ya presente en `origin/main`; el apply amplía su allowlist aditiva con `folderSuffix: "payments"`, E6). Se valida tipo (SOLO JPEG/PNG: `jpg`/`jpeg`/`png`, Enmienda 2), tamaño (≤ 5 MB) y dimensiones (mín. 256×256, máx. 4096×4096, ≤ 16 MP), sin descargar URLs del usuario en el adjuntado (sin SSRF) y sin secretos en la respuesta. Cada subida se adjunta como versión en estado borrador; hay vista previa admin-only antes de publicar; **al publicar** (incluido el rollback que crea una versión publicada), el servidor verifica los bytes: descarga SOLO desde `https://res.cloudinary.com`, con URL derivada de un `public_id` ya validado (nunca de entrada libre), sin seguir redirecciones, timeout corto y tope de tamaño acotado; comprueba firma de bytes PNG o JPEG y calcula `sha256`; si falla o no es PNG/JPEG no publica y el admin ve un mensaje claro (AC-PC-30, E3). Esa verificación nunca corre en el camino de render público/checkout. (Enmienda 2026-12-14: WebP retirado del allowlist; AC-PC-16/D4/CHECK `format` quedan solo `jpg`/`jpeg`/`png` y `allowedFormats: "jpg,png"`; ver `design.md` §9 Objeción 3 resuelta.) Publicar hace vigente esa versión; el historial se pagina y el rollback crea una nueva versión publicada apuntando al mismo asset (historial inmutable). El checkout muestra la versión vigente para métodos en modo QR estático. **Amenaza principal:** un admin comprometido cambia el QR y desvía pagos. Por eso **cada** cambio de credencial o QR exige D3 + `audit_log` (quién, cuándo, valor anterior y nuevo **ofuscados**, sin secreto) + aviso por correo al correo de soporte/dueño (`store_settings.support_email`) usando el outbox existente (`jobs` cola `email`, nuevo evento `seguridad.payment_config_changed`), encolado en la **misma TX** que la mutación. Si no hay `support_email` configurado, el cambio se rechaza cerrado (`PAYMENT_ALERT_NOT_CONFIGURED`, 503) para que nunca haya un cambio silencioso.
- **D5 — QR BOB (BOB): solo esqueleto de credenciales del banco.** El QR BOB es dinámico por pedido vía API bancaria que **no conocemos**. Se entrega la **ranura genérica** de credenciales del banco en el esquema de credenciales de `qr_bob`, declarada como "pendiente de documentación del banco", **vacía** (cero `field_key` inventados) y sin adapter. No se inventan endpoints, formatos ni nombres de campos. La confirmación v1 sigue manual e idéntica (`ManualQrBobAdapter`, `adminConfirmQrBobPayment`).
- **D6 — Binance: convivencia y transición env → DB, bug fuera de alcance.** Se documentan dos modos que hoy coexisten sin decidir: (a) **QR fijo con confirmación manual** (imagen estática + confirmación manual admin; mismo patrón que `adminConfirmQrBobPayment`); (b) **Binance Pay API** (create order + webhook/consulta; credenciales `BINANCE_PAY_*`). Qué cambia en cada uno y cuál es el default operativo queda como pregunta abierta. La lectura de credenciales pasa a: **DB si el juego está completo → fallback env** mientras dure la transición (los tests/producción sin filas en DB se comportan hoy igual que env; al guardar el juego completo desde el admin, DB gana y env se ignora para ese método; la UI muestra la fuente `database`/`environment`/`missing` sin revelar valores). Hoy producción no tiene `BINANCE_*`, así que el primer juego se carga por admin (o se mantiene vacío y `binance_pay` queda deshabilitado, como hoy). **Disponibilidad (E1):** en modo `fixed_qr` el método está disponible si existe una versión de QR publicada y verificada (AC-PC-30); las credenciales solo se exigen en modo `api`. Sin QR ni credenciales, `is_enabled=false` (fail-closed). `startPaymentInTx` deriva `is_enabled` según el modo y fuente resuelta. **No se corrige** `binanceQueryMatchesUsdExpectation`.
- **D7 — QR fijo no identifica el pedido: solo se documenta.** Opciones: (1) monto con decimales únicos por pedido (requiere validación exacta y puede fallar por redondeo del banco/app), (2) comprobante o TxID subido y verificado manualmente (depende de revisión humana y riesgo de suplantación), (3) referencia en el concepto de transferencia (depende de que el banco la incluya y el admin la cruce). No se decide; se agrega como pregunta abierta. El spec no implementa ninguna de las tres.

> **Enmienda 2026-12-14 (E1–E7):** reflejada en D2 (E2), D3 (E4), D4 (E3), D6 (E1), AC-PC-05/09/12/15/21/27/30, Paths en scope (E5/E6/E7) y Must #4/#12/#13. Registro completo en `design.md` §"Decisiones 2026-12-14".

## Alcance

### Must (v1)

1. Tabla de credenciales cifradas + esquema en código por método; alta/reemplazo de una credencial con re-auth, auditoría, aviso por correo y auditoría de lectura de máscara.
2. Pantalla admin de Pagos en `/admin/configuracion` (o ruta hija admin-only navegable desde el sidebar con icono del set real): lista los métodos existentes (`payment_methods`), por método los campos del esquema con `configured`, máscara, `updated_at`, `updated_by`; estado de QR por método; estado de fuente (`database`/`environment`/`missing`); sin ningún valor en claro en el DOM, RSC payload, JSON ni logs.
3. Re-autenticación fresca (D3): modal de contraseña, emisión de prueba server-side, TTL ≤ 300 s, atada a sesión+usuario+acción, un solo uso consumido atómicamente en la TX de la mutación, límite de intentos + bloqueo, caso Google-only `PASSWORD_NOT_SET`.
4. QR estático: firma administrativa de subida con el firmador compartido (`signCloudinaryUpload`, `folderSuffix: "payments"`, archivo ya en `origin/main`), validación de tipo/tamaño/dimensiones, versión borrador, vista previa admin-only, verificación de bytes al publicar (solo `https://res.cloudinary.com` derivado de `public_id` validado, sin redirecciones, timeout corto, tope de tamaño, firma PNG/JPEG y `sha256`; AC-PC-30), publicar, historial paginado, rollback, y render en checkout de la versión vigente para métodos en modo QR estático.
5. Auditoría en la misma TX de toda mutación (credencial o QR): `audit_log` con actor, IP saneada, acción, entidad, `before`/`after` **ofuscados** (`maskedHint` con el mismo contrato que AC-PC-05, `configured`, `sha256` de imagen; jamás el valor completo). Si el `audit_log` falla, rollback completo.
6. Aviso por correo al soporte/dueño en **cada** cambio: job en `jobs` (`queue='email'`, tipo/evento `seguridad.payment_config_changed`) encolado en la misma TX; sin secretos en el payload; destinatario `store_settings.support_email`; sin destinatario configurado ⇒ mutación rechazada (`PAYMENT_ALERT_NOT_CONFIGURED`); envío real por el worker existente (`runEmailTick`) sin bloquear la TX.
7. Cifrado en reposo reutilizando el keyring existente (sin criptografía nueva): `encodeKeyringBlob`/`decodeKeyringBlob` + `src/lib/crypto/data-keyring.ts`; ausencia/corrupción de keyring falla cerrada. Sin un segundo lector de `PLAYNEX_DATA_KEYRING`.
8. Lectura server-only de credenciales con caché corta (≤ 30 s) e invalidación explícita al mutar; nunca cachear en cliente ni exponer en respuestas.
9. Transición Binance env → DB (D6) y convivencia documentada de los dos modos (QR fijo manual vs Binance Pay API), sin tocar el bug conocido; disponibilidad por modo (E1/AC-PC-21).
10. Ranura genérica vacía de credenciales del banco para `qr_bob` (D5), sin adapter y con confirmación manual v1 intacta.
11. Migración aditiva e idempotente `NNNN_payment_config_admin.sql` (siguiente libre al mergear; `main` hoy llega a `0024`): tablas nuevas + CHECK de `email_templates.event_type` ampliado + grants; reversa (down) declarada; `db/schema.sql` regenerado.
12. Tests de nivel 3 + segundo eje (detalle abajo): re-auth, cero fuga de secretos (sentinel), cifrado, máscara, auditoría, correo de aviso, concurrencia real, contrato con firmador, verificación de bytes al publicar con fetch simulado en CI (AC-PC-30), TTL con reloj inyectable, property-based de máscara.
13. Corrección del drift documental de `docs/ops/ticks.md` (documenta 3 funciones de retención y `src/lib/db/purge.ts` ejecuta 4: `purge_expired_sessions`, `purge_expired_user_tokens`, `purge_refund_guest_contact`, `purge_webhook_events`) como cambio **solo de documentación** dentro del apply, sin tocar lógica de ticks (E5).

### Should

- Mensaje claro en la UI de que "agregar un método nuevo requiere desarrollo" y estado "pendiente de documentación del banco" en `qr_bob`.
- Visualización de la fuente de cada credencial (DB vs env) y advertencia de que env es legado en transición.

### Won't (v1)

- Crear métodos de pago nuevos desde el admin o claves arbitrarias fuera del esquema de código.
- Adapter bancario BOB, generación dinámica de QR BOB, webhook bancario.
- Elegir o implementar identificación de pedido para QR fijo (D7).
- Corregir `binanceQueryMatchesUsdExpectation` u otros bugs de confirmación de Binance.
- Re-consentimiento OAuth/Google como método de re-auth (solo contraseña; Google-only bloqueado con `PASSWORD_NOT_SET`).
- Subida de imágenes a otro proveedor que no sea Cloudinary; borrar assets de Cloudinary o versiones del historial.
- Editar `is_enabled` libremente desde la pantalla de pagos (se mantiene la derivación por disponibilidad de credenciales/riel).
- Exponer cualquier valor completo, endpoint de "revelar", exportación o copia del secreto.

## Modelo de datos y migración propuesta

### Tablas nuevas (migración `NNNN_payment_config_admin.sql`, aditiva, idempotente)

Evidencia de columnas referenciadas contra `db/schema.sql`:

- `payment_methods.code text PK` — ✅ existe: `schema.sql:795-803` + `payment_methods_pkey` (`schema.sql:1695-1696`).
- `users.id uuid PK` — ✅ existe: `schema.sql:1316-1336`.
- `sessions.id uuid PK` — ✅ existe: `schema.sql:1166-1174`.
- `email_templates.event_type` CHECK — ✅ existe: `schema.sql:465` (`email_templates_event_type_check`).

```sql
-- migrate:up
-- 1) Credenciales cifradas (un valor por método+campo; allowlist en código)
CREATE TABLE IF NOT EXISTS payment_method_credentials (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  method_code text NOT NULL REFERENCES payment_methods(code),
  field_key text NOT NULL CHECK (field_key ~ '^[a-z][a-z0-9_]{0,63}$'),
  value_enc bytea NOT NULL,               -- blob AES-256-GCM (versión|nonce|ct|tag)
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (method_code, field_key)
);

-- 2) QR estático versionado (historial inmutable en el asset; estados solo avanzan)
CREATE TABLE IF NOT EXISTS payment_qr_versions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  method_code text NOT NULL REFERENCES payment_methods(code),
  version integer NOT NULL CHECK (version >= 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  public_id text NOT NULL,
  format text NOT NULL CHECK (format IN ('jpg', 'jpeg', 'png')),
  width integer NOT NULL CHECK (width > 0),
  height integer NOT NULL CHECK (height > 0),
  bytes integer NOT NULL CHECK (bytes > 0),
  sha256 bytea NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_by uuid REFERENCES users(id),
  published_at timestamptz,
  archived_at timestamptz,
  UNIQUE (method_code, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_qr_one_published
  ON payment_qr_versions (method_code) WHERE status = 'published';

-- 3) Pruebas de re-autenticación fresca (una por sesión+usuario+acción; un solo uso)
CREATE TABLE IF NOT EXISTS admin_reauth_proofs (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id uuid NOT NULL REFERENCES users(id),
  session_id uuid NOT NULL REFERENCES sessions(id),
  scope text NOT NULL CHECK (scope IN ('payment_config:write')),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS ix_admin_reauth_proofs_expires ON admin_reauth_proofs (expires_at);

-- 4) Nuevo evento de correo: ampliar CHECK de forma idempotente
ALTER TABLE email_templates DROP CONSTRAINT IF EXISTS email_templates_event_type_check;
ALTER TABLE email_templates ADD CONSTRAINT email_templates_event_type_check
  CHECK (event_type IN (
    'cuenta.email_verify', 'cuenta.password_reset', 'cuenta.google_only',
    'cuenta.account_exists', 'pagos.refund_state',
    'pedido.manual_pendiente', 'pedido.automatico_listo',
    'seguridad.payment_config_changed'));

-- Grants: alineados al patrón pg-grants (app role con SELECT/INSERT/UPDATE acotado;
-- sin DELETE sobre historial de QR ni sobre credenciales).
-- migrate:down
-- DROP INDEX IF EXISTS uq_payment_qr_one_published;
-- DROP TABLE IF EXISTS admin_reauth_proofs;
-- DROP TABLE IF EXISTS payment_qr_versions;
-- DROP TABLE IF EXISTS payment_method_credentials;
-- Restaurar el CHECK anterior de email_templates.event_type (solo si no hay filas nuevas).
```

Notas:

- **No** se guardan credenciales en `payment_methods.config` para no filtrarlas a selects existentes (`order-currency-rail.ts:51-55`, `create-payment.ts:66-70`) ni a DTOs.
- La eliminación de sesión/cuenta: `admin_reauth_proofs` referencia `sessions(id)` sin `ON DELETE CASCADE`; el job de limpieza/housekeeping o el `DELETE` de sesión revocada debe considerar la FK (a definir en `design`: o limpieza previa de proofs vencidas, o purga programada; **no** cascade silencioso sobre datos de negocio — proofs son efímeros, no negocio). Se declara el guard: purga de proofs vencidas (`expires_at < now() - interval '1 day'`) y no se borra ninguna sesión viva.
- `value_enc` usa el formato de `scripts/keyring-blob.mjs:151-182` (`versión | nonce | ciphertext | tag`) vía `encodeKeyringBlob`/`decodeKeyringBlob`, con `getActiveKey()`/`getKeyByVersion()` de `src/lib/crypto/data-keyring.ts`; el wrapper `src/lib/crypto/payment-secret.ts` no lee `process.env` ni reimplementa AES (mismo patrón que `src/features/entrega/infra/keyring.ts:10-15`).
- `sha256` del QR se calcula sobre los bytes de la imagen recibida/validada; **no es secreto** y sirve de huella en auditoría.
- Backfills: ninguno (tablas nuevas). Sin NOT NULL sobre tablas existentes. El CHECK de `email_templates` se reemplaza con la lista completa (los 7 valores previos + 1 nuevo) y solo es válido si no existen filas con un `event_type` desconocido (no las hay: CHECK previo los impedía).

### Contratos y códigos (errores)

Actions admin (`'use server'`) devuelven la forma existente `{ ok: false, error: { code, correlationId, fields? } }`; Route Handlers emiten RFC 9457 (`application/problem+json`) con `code`, `correlationId`, `detail` sin secretos. Códigos nuevos propuestos (ninguno reutiliza significado existente):

| Código | HTTP | Cuándo |
|---|---:|---|
| `REAUTH_REQUIRED` | 403 | Mutación sin prueba fresca válida para la sesión/acción |
| `REAUTH_FAILED` | 403 | Contraseña incorrecta en el modal (cuenta para el límite) |
| `REAUTH_LOCKED` | 429 + `retryAfterSec` | Límite de intentos agotado (bloqueo temporal) |
| `REAUTH_EXPIRED` | 403 | Prueba vencida o ya consumida |
| `PASSWORD_NOT_SET` (existente) | 422 | Admin solo-Google sin contraseña |
| `PAYMENT_CONFIG_CONFLICT` | 409 | Conflicto de versión (credencial/QR modificado en paralelo) |
| `PAYMENT_CREDENTIAL_INVALID` | 422 | `field_key`/valor fuera de esquema o formato |
| `PAYMENT_QR_INVALID` | 422 | Tipo/tamaño/dimensiones/asset inválidos o verificación de bytes/`sha256` al publicar fallida (AC-PC-30) |
| `PAYMENT_QR_NOT_FOUND` | 404 | Versión de QR inexistente o de otro método |
| `PAYMENT_ALERT_NOT_CONFIGURED` | 503 | `store_settings.support_email` ausente; se rechaza el cambio |
| `PAYMENT_CONFIG_UNAVAILABLE` | 503 | Keyring/credencial no disponible (fail-closed) |
| `IMAGE_UPLOAD_NOT_CONFIGURED` (reusado de `specs/paginas-html`) | 503 | Falta configuración Cloudinary |

Además, `RATE_LIMITED`, `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_FAILED` existentes se usan según corresponda. Todos los errores nuevos se documentan en `src/lib/errors/codes.ts` con status y título.

## Criterios de aceptación (medibles)

### Configuración, cifrado y lectura

- **AC-PC-01 (esquema de credenciales):** existe un esquema en código por `method_code` con allowlist de `field_key`/etiqueta/máscara. Para `binance_pay`: `api_key`, `api_secret`, `merchant_id`, `webhook_public_key`, `base_url` (los nombres de env actuales `BINANCE_PAY_*` mapeados 1:1 a `field_key`). Para `qr_bob`: grupo `bank_api` **vacío** (pendiente de documentación). Un `field_key` no listado o un `method_code` inexistente → `PAYMENT_CREDENTIAL_INVALID` (422) sin escritura. Un método nuevo no puede crearse desde el admin (no hay endpoint/action para `INSERT` en `payment_methods`).
- **AC-PC-02 (cifrado en reposo):** guardar la credencial centinela `BNB-CENT-<uuid>` deja `payment_method_credentials.value_enc` como blob AES-256-GCM descifrable solo con el keyring; el barrido de todas las columnas `text/json/jsonb/bytea` de `information_schema` **no** contiene el centinela en claro (solo `value_enc` descifrado con keyring lo produce). `value_enc` cambia con cada escritura (nonce distinto) y conserva el formato de `keyring-blob.mjs`. Test de integración con BD real.
- **AC-PC-03 (fail-closed keyring):** sin `PLAYNEX_DATA_KEYRING` o con keyring corrupto: guardar credencial → error tipado `CONFIG_MISSING`/`KEYRING_INVALID` (mapeado a `PAYMENT_CONFIG_UNAVAILABLE` en la action/route), cero filas escritas, cero audit/correo; `startPaymentInTx` para `binance_pay` con credenciales en DB pero keyring roto → no usa valores, devuelve `PAYMENT_METHOD_DISABLED` (sin pánico ni fallback a env si DB tenía el juego). Un solo lector de `PLAYNEX_DATA_KEYRING` (`src/lib/crypto/data-keyring.ts`): assert estático de `rg` sin `process.env.PLAYNEX_DATA_KEYRING` en otros archivos de `src/`.
- **AC-PC-04 (cero fuga de secretos):** con la credencial centinela `BNB-CENT-<uuid>` guardada, el centinela **no** aparece en: (a) la respuesta de la action de guardado; (b) el HTML/RSC de `/admin/configuracion` y de cualquier preview de QR; (c) los DTOs de listado (`configured`, máscara, `updated_at`, `updated_by`); (d) `audit_log.before/after`; (e) `jobs.payload` del aviso; (f) el cuerpo renderizado del correo; (g) stdout/stderr capturados durante las requests; (h) respuestas de error 4xx/5xx. El módulo de lectura/descifrado de credenciales es `server-only`; ningún componente cliente ni archivo sin `server-only` importa el descifrador.
- **AC-PC-05 (máscara configurable, E2):** el DTO de cada campo expone `configured: boolean` y `maskedHint: string`. Con valor `BNB-CENT-<uuid>` y máscara por defecto, `maskedHint` muestra los **primeros 4 caracteres** (`BNB-`) y reemplaza todo el resto por `•`/`*` (`side: "first"`, `visibleChars: 4`); el prefijo `BNB-CENT-` y el valor completo jamás aparecen. La política es **configurable por tipo de campo** en un único lugar del esquema en código (sin tocar componentes ni columnas). Los campos largos y los de clave privada/PEM (`api_secret`, `webhook_public_key`) usan política `opaque`: `maskedHint` muestra solo `configurada` + huella corta (primeros 8 hex de `sha256` del valor), sin ningún carácter del valor. Valor de longitud ≤ `visibleChars` → solo asteriscos/bullets (nunca valor completo); `opaque` con valor corto cae a bullets. Property test: para cualquier secreto no vacío, `maskedHint` no contiene el secreto completo y no supera la longitud del secreto; para `opaque`, no contiene ningún substring de longitud ≥ 4 del valor.
- **AC-PC-06 (quién y cuándo):** tras guardar, el DTO muestra `updatedAt` (timestamptz) y `updatedBy` (identidad mínima del admin: nombre/email enmascarado o id legible según DTO admin existente), y `configured=true`. Antes de guardar, `configured=false` y sin hint.
- **AC-PC-07 (caché corta e invalidación):** la lectura server-side de credenciales para pagos usa caché con TTL ≤ 30 s; tras una mutación válida, la siguiente lectura de `startPaymentInTx`/`isBinancePayConfigured` ve el valor nuevo en la misma instancia sin esperar el TTL (invalidación explícita). Test con reloj inyectable: antes de invalidar sirve cacheado; tras TTL vuelve a leer; tras mutación lee lo nuevo. La caché nunca se serializa a cliente.

### Re-autenticación (D3)

- **AC-PC-08 (re-auth obligatoria en servidor):** toda action/route de mutación de credencial o QR exige `reauthProofId` además de sesión admin; sin proof → `REAUTH_REQUIRED` (403) y cero escritura/audit/correo; proof inexistente, de otro usuario, de otra sesión, de otro scope o vencido (TTL configurable ≤ 300 s, testeado con reloj inyectable en el borde 299 s/301 s) → `REAUTH_EXPIRED`/`REAUTH_REQUIRED`; proof ya consumido → rechazado (un solo uso). El consumo (`UPDATE ... SET consumed_at=... WHERE id=$1 AND consumed_at IS NULL AND expires_at > now()`) ocurre en la **misma TX** de la mutación: dos requests concurrentes con el mismo proof → exactamente 1 mutación, la otra falla sin efectos (test de concurrencia BD real).
- **AC-PC-09 (verificación de contraseña y límites, E4):** el modal llama a una acción/route admin-only `requestPaymentConfigReauth` que valida contraseña con `verifyPassword` (Argon2id). Contraseña correcta → emite proof (id opaco) ligado a `session_id`+`user_id`+scope; registro de evento de seguridad `admin.reauth_granted` (sin contraseña). Contraseña incorrecta → `REAUTH_FAILED` (403), evento `authn_failed`/`admin.reauth_failed`, y cuenta para el límite: intentos configurables (por defecto 5 en 15 min) agotados → `REAUTH_LOCKED` (429, `retryAfterSec`) durante 15 min, incluso con contraseña correcta; el bloqueo es por usuario+sesión según diseño, con test de reloj congelable y sin lockout permanente por email. **En v1 el contador/bloqueo de `REAUTH_LOCKED` vive en memoria por proceso detrás de una interfaz (`ReauthAttemptStore` o equivalente)** que permite reemplazarlo por un límite persistente en Postgres en el próximo ciclo Hardening de datos; deuda aceptada con condición de disparo (multi-réplica o reinicios). Rate limit adicional para la action de re-auth (p. ej. 10/15 min por usuario/IP).
- **AC-PC-10 (admin Google-only):** admin con `users.password_hash IS NULL` que intenta re-auth por contraseña → `PASSWORD_NOT_SET` (422) sin emitir proof y sin mutar; la UI explica que debe establecer contraseña desde el flujo existente de recuperación/creación (`password-reset.ts`) antes de cambiar credenciales/QR. Tras establecer contraseña, el mismo admin puede re-autenticarse normalmente. Ningún endpoint alternativo permite saltarse la re-auth para cuentas Google.
- **AC-PC-11 (la UI no es la frontera):** un POST/llamada directa a la action de guardar credencial o publicar QR con sesión admin válida pero sin proof (o con proof manipulado) es rechazado en servidor (403). El modal de re-auth es requerido también al "publicar" y al "rollback" (no solo al subir el borrador); cada acción consume un proof nuevo.

### Auditoría y aviso por correo (D4)

- **AC-PC-12 (auditoría ofuscada en la misma TX, E2):** cada alta/reemplazo de credencial y cada transición de QR (crear versión, publicar, archivar por publicación, rollback) escribe exactamente un `audit_log` en la misma TX con `actor_type='user'`, `actor_user_id`, `action` (`payments.credential.update`, `payments.qr.version.create`, `payments.qr.publish`, `payments.qr.rollback`), `entity_type`/`entity_id`, `ip` saneada y `before`/`after` con `configured`, `maskedHint` **con el mismo contrato que AC-PC-05** (primeros 4 por defecto configurable por tipo de campo; `opaque` = `configurada` + huella corta para largos/PEM; nunca caracteres del valor en opaque), `updatedAt`/versión/estado y `sha256` del asset; **nunca** el valor completo ni el blob cifrado. Test con `audit_log` forzado a fallar (trigger/tabla simulada) → rollback total: la credencial/QR no cambia y no se encola correo. Rollback de prueba: 409 de conflicto no escribe audit ni correo.
- **AC-PC-13 (correo de aviso en cada cambio):** en la misma TX que la mutación se encola un job `INSERT INTO jobs (queue, type, payload, ...)` con `queue='email'`, `type='seguridad.payment_config_changed'`, `dedup_key` único derivado del `audit_log.id` (o `uuid` de acción), y `payload` sin secretos: `methodCode`, `entityKind` (`credential`|`qr`), `fieldKey` o `version`, `change` (`created`|`updated`|`published`|`rollback`), `maskedHint` (o `sha256` para QR), `actorUserId`, `at`, `correlationId`. El aviso se envía al `store_settings.support_email` vigente por el worker existente (`runEmailTick` despacha el nuevo tipo; `EMAIL_EVENT_IDS` incluye `seguridad.payment_config_changed` y `EMAIL_TICK_JOB_TYPES` lo rutea). Test de integración: ejecutar el tick con puerto de correo mock envía 1 correo cuyo cuerpo contiene la máscara/actor/método y **no** contiene el centinela; fallo de SMTP deja el job reintentable (`attempts`) sin re-ejecutar la mutación; ausencia de `support_email` → `PAYMENT_ALERT_NOT_CONFIGURED` (503) y cero escritura (fail-closed).
- **AC-PC-14 (plantilla y contrato):** el correo usa plantilla default de código para `seguridad.payment_config_changed` (o `email_templates` si el admin la activa); la migración amplía el CHECK de `email_templates.event_type` de forma idempotente; un valor de `event_type` desconocido sigue rechazado por CHECK. Test de contrato del shape del payload/variables entre productor (jobs) y consumidor (renderer/handler).

### QR estático (D4)

- **AC-PC-15 (firma de subida admin-only, E6):** la action/route de firma exige admin + proof de re-auth (o proof específico de subida) y devuelve la firma del firmador compartido `signCloudinaryUpload({ folderSuffix: "payments", allowedFormats: "jpg,png", maxFileSize: 5_242_880, ... })`; **nunca** contiene `apiSecret`; sin configuración Cloudinary → `IMAGE_UPLOAD_NOT_CONFIGURED` (503); sin admin → 401/403. `src/lib/cloudinary/sign-upload.ts` **ya existe en `origin/main`** (verificado con `git show origin/main`); el apply solo amplía su allowlist aditiva `ALLOWED_FOLDER_SUFFIXES` con `"payments"` (mantiene `"content"`/`"home"`), sin merge pendiente ni cambio de HMAC/params; un `folderSuffix` desconocido sigue devolviendo `null`. Test unitario del firmador compartido (mismo HMAC/params para `payments`) + assert estático de ausencia de `apiSecret` en la respuesta.
- **AC-PC-16 (adjuntar y validar imagen):** tras subir a Cloudinary, el admin confirma el alta de versión enviando `public_id` y metadatos de la subida; el servidor valida formato (`jpg`/`jpeg`/`png`; `webp` y cualquier otro se rechazan con `PAYMENT_QR_INVALID`), tamaño (`bytes ≤ 5 MB`), dimensiones (`width/height ≥ 256` y `≤ 4096`, `width*height ≤ 16 MP`), `public_id` perteneciente a la carpeta/allowlist de pagos y `sha256` del contenido; inválido → `PAYMENT_QR_INVALID` (422) sin versión creada. El servidor **no** descarga URLs provistas por el usuario (sin SSRF). Test de tabla de bordes (0, 256, 4096, 4097, 5 MB, 5 MB+1, formato inválido, `public_id` con `../` o de otra carpeta).
- **AC-PC-17 (versión borrador y preview admin-only):** adjuntar crea una versión `draft` (con `created_by`), invisible para el checkout; la preview admin muestra la imagen del borrador (o de una versión `?version=N`) solo con sesión admin y `no-store`/`noindex`; sin sesión 401/no-admin 403/404 uniforme; una versión de otro `method_code` o inexistente → 404 `PAYMENT_QR_NOT_FOUND`. IDOR: admin A/B no aplica (un solo rol admin), pero se impide operar versiones por id fuera del método seleccionado y se valida `method_code` permitido.
- **AC-PC-18 (publicar, historial y rollback):** publicar una versión `draft` exige proof fresco y la marca `published` archivando atómicamente la `published` anterior del mismo método (`uq_payment_qr_one_published` garantiza ≤1 publicada; dos publicaciones concurrentes → 1 ganadora y la otra `PAYMENT_CONFIG_CONFLICT` 409 o resultado idempotente, test de concurrencia BD real). El historial lista versiones paginadas (p. ej. 20/página) con versión, estado, fechas, actor, `sha256`; nunca se borran versiones ni assets. Rollback a una versión `archived` exige proof fresco, crea una nueva versión `version = max+1` con el mismo asset y estado `published`, archiva la vigente, audita `payments.qr.rollback` y envía aviso. `expectedVersion` en conflicto → `PAYMENT_CONFIG_CONFLICT` (409) sin escritura.
- **AC-PC-19 (checkout muestra la versión vigente):** para un método declarado en modo QR estático (allowlist en código), la vista de pago obtiene el `public_id` de la versión `published` vigente y muestra la imagen (URL `https` de Cloudinary o ruta server de imagen) — nunca un borrador ni otra versión; tras publicar una nueva versión, la siguiente carga del checkout muestra la nueva imagen. Si el método está habilitado pero no hay versión `published`, el pago no se muestra como pagable: `startPaymentInTx` devuelve `PAYMENT_METHOD_DISABLED` (fail-closed, sin imagen rota). `qr_bob` (manual v1) mantiene exactamente su comportamiento actual (`displayPayload` texto, confirmación manual, sin regresión). Test de render + integración de la fuente de verdad.
- **AC-PC-20 (QR BOB ranura vacía):** el esquema de `qr_bob` declara el grupo `bank_api` **vacío** y la UI muestra "pendiente de documentación del banco"; no existe adapter nuevo, ni llamadas de red al banco, ni `field_key` inventados; `ManualQrBobAdapter` y `adminConfirmQrBobPayment` no cambian de comportamiento (test de no-regresión). Guardar cualquier clave `bank_*` no listada → 422.

### Transición Binance y no-regresión (D6)

- **AC-PC-21 (disponibilidad por modo y lectura DB → env, E1):** la disponibilidad de `binance_pay` depende del modo. En modo **`fixed_qr`** (default D1), el método está disponible (`is_enabled=true` y `startPaymentInTx` lo acepta) si existe una versión de QR **`published` y verificada** (AC-PC-30) y Cloudinary configurado; las credenciales `BINANCE_PAY_*`/DB **no se exigen** en este modo. En modo **`api`**, se exige el juego **completo** de los 5 campos de `binance_pay` con descifrado OK. Sin QR publicado y sin credenciales (estado actual de producción según el dev): `is_enabled=false` y `startPaymentInTx` devuelve `PAYMENT_METHOD_DISABLED`, idéntico a hoy. `startPaymentInTx` sigue fallando cerrado en ambos modos: configuración incompleta/rota, sin QR publicado en fixed_qr o sin credenciales completas en api → `PAYMENT_METHOD_DISABLED` sin crear pago ni imagen rota. Lectura de credenciales (solo relevante en modo api/transición): si `payment_method_credentials` tiene el juego **completo** con descifrado OK, `loadBinancePayConfig` (o su reemplazo server-only) devuelve esos valores y **ignora** `BINANCE_PAY_*`; si faltan filas o están incompletas, cae a env (modo transición) y la UI lo reporta como fuente `environment` o `missing`; si DB tiene filas pero el descifrado falla → falla cerrada (`PAYMENT_CONFIG_UNAVAILABLE`/`PAYMENT_METHOD_DISABLED`, sin fallback silencioso a env). Guardar el juego completo desde el admin hace que la próxima lectura use DB (invalida caché). Tests de la matriz modos×QR×credenciales y DB×env×keyring, incluyendo: fixed_qr con QR publicado y sin credenciales → disponible; sin QR ni credenciales → deshabilitado.
- **AC-PC-22 (bug Binance intacto):** `binanceQueryMatchesUsdExpectation` no cambia de firma ni de comportamiento; se preserva el test de contrato existente (`tests/pagos/binance.contract.test.ts`) y se agrega un test que fija explícitamente que el bug conocido sigue presente (no se arregla en esta feature); la rama de webhook/poll no se altera salvo la fuente de credenciales.

### Seguridad, contrato, concurrencia y migración

- **AC-PC-23 (authz y mass assignment):** sin sesión → `UNAUTHENTICATED` (401); buyer/reseller → `FORBIDDEN` (403) en todas las actions/routes (guardar credencial, firmar subida, adjuntar versión, preview, publicar, rollback, re-auth). Body allowlist Zod estricto: campos extra o intentos de fijar `is_enabled`, `method_code` no permitido, `value_enc`, `created_by`, `status` final, `actor_user_id`, `sha256` propio → `VALIDATION_FAILED` (422) o `PAYMENT_CREDENTIAL_INVALID`/`PAYMENT_QR_INVALID` sin escritura. Eventos de seguridad `authn_missing`/`authz_denied` registrados como el resto de Admin.
- **AC-PC-24 (concurrencia y conflicto de versión):** actualizar una credencial con `expectedVersion` desactualizado → `PAYMENT_CONFIG_CONFLICT` (409) sin escritura (SQL `UPDATE ... WHERE method_code=$1 AND field_key=$2 AND version=$3`; 0 filas ⇒ 409). Dos publicaciones o dos rollbacks concurrentes sobre el mismo método → exactamente una versión `published` final y un solo audit/correo por ganadora (test de concurrencia sobre BD real con reloj/locks). El consumo del proof y la mutación son atómicos (AC-PC-08).
- **AC-PC-25 (rate limit):** mutaciones de configuración de pagos respetan el rate limit admin existente (30/min por actor, configurable) y suman límites propios: re-auth (por intento y por acción), firma de subida (p. ej. 10/min), publicar/rollback (p. ej. 20/min); excedido → `RATE_LIMITED` (429) con `retryAfterSec`. Test con reloj inyectable.
- **AC-PC-26 (errores):** códigos nuevos registrados en `codes.ts` con status y título; las actions devuelven `{ ok:false, error:{ code, correlationId, fields? } }`; los Route Handlers devuelven `application/problem+json` RFC 9457 con `code`/`correlationId`; `detail`, logs y `correlationId` nunca contienen valores de credenciales ni `apiSecret`; 5xx muestran `correlationId` visible en el admin; el cliente hace `switch` por `code`.
- **AC-PC-27 (migración e integridad, E5):** `NNNN_payment_config_admin.sql` (siguiente libre al mergear; `main` hoy `0024`) aplica y revierte en BD limpia e idempotentemente contra una BD que ya tiene las tablas; `db/schema.sql` regenerado coincide; `test:migrations`, `test:pg`, `test:pg-grants` verdes; grants correctos (app role puede `SELECT/INSERT/UPDATE` según tabla pero **no** `DELETE` sobre `payment_qr_versions` ni `payment_method_credentials`; historial append-only protegido si aplica el patrón de triggers de versionado); FKs citadas existen (`payment_methods.code`, `users.id`, `sessions.id`). Además, `docs/ops/ticks.md` corrige el drift documental (3 → **4** funciones SQL de retención ejecutadas por `src/lib/db/purge.ts`: `purge_expired_sessions`, `purge_expired_user_tokens`, `purge_refund_guest_contact`, `purge_webhook_events`) como cambio solo de documentación y `test:ops` queda verde. Si alguna suite modifica `db/schema.sql` al correr, se restaura con `git show HEAD:<ruta> > <ruta>` y se reporta.
- **AC-PC-28 (UI y accesibilidad):** `/admin/configuracion` (o ruta hija admin-only) muestra la sección Pagos con entrada en `NAV_ITEMS` e icono del set real (`admin-nav-icons.tsx`), estados loading/vacío/error, sin valores completos en DOM ni en el payload RSC, formularios con labels, foco atrapado y `Esc` en el modal de re-auth, errores inline por campo/por código (WCAG AA); la UI nunca maneja el secreto más allá del input de escritura (sin prefills, sin reveal, sin copiar). El texto de error sale del catálogo por `code`.
- **AC-PC-29 (presupuesto de rendimiento):** lectura de credenciales desde caché ≤ 30 s, cache hit sin query; lectura de la versión vigente de QR en checkout ≤ 1 query por request en cold y cacheada con tag invalidado al publicar; listado de versiones paginado en servidor (20/página); códigos/plantillas de aviso no agregan queries sincrónicas a la TX de pago (solo el `INSERT` del job).

### Cambios a asserts existentes — integración INT-14 (2026-12-15)

Al integrar `feat/pagos-config-admin` con `feat/tema-sitio` (`0028_site_theme.sql`), el dump regenerado contiene `0028` y `0029`. El test `0029: no admite webp ni 0028 en el dump` de `tests/pagos/payment-config-migration.test.ts` cambia su segundo assert: sigue rechazando `'webp'`, y ahora exige la presencia de `('0028')` y `('0029')` en el dump (antes exigía ausencia de `('0028')`, supuesto válido solo mientras pagos era la única rama sobre `0027`).

### Verificación del QR al publicar (E3)
- **AC-PC-30 (verificación de bytes del QR al publicar, E3):** al publicar una versión de QR (incluido el rollback que crea una nueva versión `published`), antes de confirmar la transición el servidor verifica los bytes de la imagen: construye la URL **solo** desde el host `https://res.cloudinary.com` y un `public_id` **ya validado** (allowlist/patrón de carpeta de pagos; **nunca** una URL, host o path provistos por el cliente, sin SSRF), **no sigue redirecciones** (3xx rechazado), aplica **timeout corto** (p. ej. ≤ 5 s) y un **tope de tamaño acotado** (p. ej. ≤ 5 MB, cortando la lectura del stream al excederlo), comprueba **firma de bytes PNG** (`89 50 4E 47 0D 0A 1A 0A`) **o JPEG** (`FF D8 FF`) y calcula `sha256` del contenido, que debe coincidir con el declarado/guardado para la versión. Si falla la red/timeout/tope, hay redirección, el formato no es PNG/JPEG o el `sha256` no coincide: **no se publica**, la versión queda en su estado previo (`draft`/`archived`), no se escribe audit de publicación ni se encola correo de aviso, y el admin recibe un mensaje claro por `code` (p. ej. `PAYMENT_QR_INVALID` 422 con `correlationId`, sin internos). La verificación corre **solo** en el flujo admin de publicación/rollback, **nunca** en el camino de render público/checkout (que solo usa la URL determinística de la versión `published` ya verificada). En CI se simula con fetch mockeado (sin red real): éxito PNG/JPEG, rechazo de WebP/HTML/SVG, redirección, timeout, tamaño excedido, host distinto y `sha256` distinto.
  > ✅ **Objeción 3 resuelta (Enmienda 2, 2026-12-14):** decisión del dev: el QR de pago admite **SOLO `jpg`/`jpeg`/`png`**. Se retira `webp` de AC-PC-16/D4, del CHECK `format` (`jpg`/`jpeg`/`png`) y de `allowedFormats: "jpg,png"` (firmador e `ImageField`). AC-PC-30 se mantiene sin relajar: firma PNG/JPEG y `sha256` al publicar/rollback; un WebP u otro formato se rechaza antes, en la validación de adjuntado (`PAYMENT_QR_INVALID` 422).

## Tests obligatorios (nivel 3 + segundo eje)

Se organizan en `tests/pagos/**` (credenciales, cifrado, transición, QR), `tests/admin/**` (re-auth, authz, UI/contract de actions, auditoría, correo) y `tests/checkout/**` (render de versión vigente/no-regresión `qr_bob`). Todos los de BD usan la BD de test propia en `127.0.0.1:5433` con migraciones reales y teardown.

| Clase | Tests exigidos |
|---|---|
| **Re-autenticación** | Sin proof → 403 sin escritura; proof vencido/ajeno/consumido → 403; contraseña incorrecta cuenta intento; límite → 429 con `retryAfterSec` y bloqueo; contraseña correcta emite proof de un uso; consumo y mutación atómicos; admin `password_hash NULL` → `PASSWORD_NOT_SET`; reloj inyectable en TTL y bloqueo |
| **Cero fuga de secretos (centinela)** | Centinela `BNB-CENT-<uuid>` ausente en acciones, HTML/RSC, DTOs, `audit_log`, `jobs.payload`, correo renderizado, logs stdout/stderr y errores; `rg` estático de `server-only` y ausencia de lectores extra de `PLAYNEX_DATA_KEYRING` |
| **Cifrado** | Blob AES-256-GCM con formato de `keyring-blob.mjs`; barrido de `information_schema` sin centinela en claro; sin keyring/keyring roto → fail-closed sin escrituras ni fallback silencioso; nonce distinto por escritura |
| **Máscara** | Primeros 4 por defecto; configurable por tipo de campo; largos/PEM `opaque` = `configurada` + huella corta (sin caracteres del valor); valores cortos solo asteriscos/bullets; cambio de política en un solo lugar; property-based: `maskedHint` nunca contiene el secreto completo y nunca excede el largo original; `opaque` no contiene substrings ≥ 4 chars del valor |
| **Auditoría** | Exactamente un `audit_log` por mutación en la misma TX con actor/IP/acción/`before`/`after` ofuscados con el mismo `maskedHint` de AC-PC-05 (primeros 4/opaque); fallo de audit → rollback total; conflicto 409 no audita |
| **Correo de aviso** | Job en la misma TX (`queue='email'`, `type='seguridad.payment_config_changed'`, `dedup_key` único); `runEmailTick` envía 1 correo al `support_email` con datos enmascarados; fallo SMTP reintenta sin re-ejecutar mutación; `support_email` ausente → 503 y rollback |
| **QR** | Firma sin `apiSecret`, carpeta `payments` (archivo ya en `main`, solo allowlist aditiva), `allowedFormats: "jpg,png"`; validación de bordes tipo/tamaño/dimensiones/public_id (solo `jpg`/`jpeg`/`png`; WebP rechazado en adjuntado); preview admin-only `no-store`; **verificación de bytes al publicar con fetch simulado en CI**: PNG/JPEG OK, WebP/HTML/SVG/redirección/timeout/tope/host distinto/`sha256` distinto rechazados sin publicar ni audit/correo; nunca en render público; publicar archiva la anterior; dos publicaciones concurrentes → 1 publicada; rollback crea versión nueva; historial paginado; checkout muestra vigente; `qr_bob` sin regresión; sin versión publicada → no pagable |
| **Segundo eje — concurrencia** | BD real: N requests paralelos con mismo proof → 1 mutación; N publicaciones paralelas → 1 vigente; `UPDATE ... WHERE version=` serializa credenciales |
| **Segundo eje — contrato** | Mismo artefacto de esquema de credenciales/máscara entre productor (lectura admin DTO) y consumidor (pantalla); `maskedHint` de DTO y `audit_log` con el mismo contrato E2; payload del job de correo entre productor y renderer/handler; firmador compartido ya en `origin/main` (`folderSuffix` `"payments"` permitido por allowlist aditiva, `apiSecret` nunca) |
| **Segundo eje — tiempo** | TTL de re-auth, ventana de bloqueo, TTL de caché y `retryAfterSec` con reloj inyectable/congelado; cero `Date.now()`/`new Date()` en lógica bajo test |
| **Segundo eje — invariante** | Property-based de máscara; invariante ≤1 versión publicada por método; invariante "un cambio = un audit + un job de aviso" |
| **Recovery de fallo parcial** | Fallo de audit/keyring/encolado de correo a mitad de TX → rollback íntegro; reintento del job no duplica mutación ni efectos; fallo de SMTP deja el job reintentable |
| **No-regresión** | `binanceQueryMatchesUsdExpectation` intacto (bug conocido fijado); `qr_bob` manual v1 intacto; `tests/pagos`, `tests/admin`, `tests/checkout` existentes verdes |
| **Documentación ops (E5)** | `docs/ops/ticks.md` describe las **4** funciones de retención ejecutadas por `purge-tick` (sin drift 3 vs 4) y `test:ops` queda verde |

**Sentinels:** todo test de fuga usa valores canjeables con sufijo `-CENT-<uuid>` (patrón de `specs/_done/secretos-en-reposo`), p. ej. `BNB-CENT-<uuid>` para la credencial y un `public_id` de QR `paynexstore/payments/qr-CENT-<uuid>`; se barren DB (`information_schema`), respuestas, HTML/RSC, `audit_log`, `jobs`, correo renderizado y stdout/stderr.

## Specs selladas a enmendar (no se editan en esta fase)

| Spec sellada | Conflicto concreto | Enmienda propuesta |
|---|---|---|
| `specs/admin/spec.md` | D16 (línea 73) "Admin no envía correo… la notificación es responsabilidad de Pagos"; §5.5 CFG (línea 210) y D1 no contemplan sección Pagos ni re-auth; D17/AC-ORD-14 afirman que admin no muta pagos (aquí solo edita configuración cifrada, no estados de pago). | Registrar excepción acotada: Admin encola aviso de seguridad `seguridad.payment_config_changed` por outbox (no correo transaccional de usuario); `/admin/configuracion` suma sección Pagos con re-auth obligatoria; la persistencia cifrada y la lectura de credenciales viven en `features/pagos`; admin sigue sin mutar `orders`/`payments` salvo la confirmación manual QR existente (AC-ORD-17). |
| `specs/pagos/spec.md` | "Must — Binance" (líneas 67-74) asume credenciales por env y no menciona fuente DB ni transición; "Must — QR BOB" (líneas 76-80) no contempla ranura genérica de credenciales del banco; "Diferidos" #1 (línea 144) ataba adapter real a "Proveedor + credenciales" sin esqueleto previo. | Declarar fuente `DB cifrada → fallback env` con transición y fail-closed; agregar la ranura genérica vacía de `qr_bob` sin adapter (v1 manual intacta); documentar coexistencia QR fijo manual vs Binance Pay API como pregunta abierta; mantener el bug `binanceQueryMatchesUsdExpectation` como deuda sin cambios. |
| `specs/checkout/spec.md` | El contrato de vista de pago QR (matriz en línea 44 y componentes de QR) muestra `displayPayload` texto; no existe contrato para mostrar una imagen de QR estático versionado. | Agregar al contrato de la vista de pago: para métodos en modo QR estático muestra la imagen de la versión vigente (servida sin `server-only` leak); si está habilitado sin versión publicada → no pagable; `qr_bob` v1 mantiene texto y confirmación manual sin regresión. |
| `specs/_done/secretos-en-reposo/spec.md` | El inventario de datos sensibles en reposo (tabla de §"Datos sensibles", línea 46 y ss.) no incluye credenciales de pago; el keyring se usa hoy para `deliveries.content_enc`/`stock_units.payload_enc` y la línea 172 declara el bug de Binance como deuda de Pagos. | Registrar `payment_method_credentials.value_enc` (mismo loader `src/lib/crypto/data-keyring.ts`, mismo formato de blob) como dato cifrado en reposo, su regla fail-closed y que `audit_log`/correo nunca contienen el secreto; mantener el bug de Binance como deuda ajena. |
| `specs/home-editable/spec.md` | D14 (línea 219) y §Pedido incompleto (línea 432): "Editar los ítems de 'Métodos de pago' (solo show/hide/order y label; los ítems siguen el mock/rieles)". | Aclarar que la restricción es para la vitrina del home (visibilidad/orden/label) y que credenciales y QR reales de los métodos se gestionan en `specs/pagos-config-admin`; el home nunca edita ni expone secretos. |
| `specs/paginas-html/spec.md` | Dueña del firmador `src/lib/cloudinary/sign-upload.ts` (paths en scope, `AC-PG-16`, R1) con `ALLOWED_FOLDER_SUFFIXES = {"content","home"}`; el archivo **ya está en `origin/main`** (E6, verificado con `git show origin/main`) y no permite `"payments"`. | Enmienda aditiva sobre el archivo ya presente en `main`: permitir `folderSuffix: "payments"` para QR de pagos (mismo HMAC/params, admin-only, sin secret) sin cambiar `content`/`home`; sin dependencia de merge pendiente. |
| `specs/plantillas-correo/spec.md` *(detectada además de las pedidas)* | Catálogo de eventos (`EMAIL_EVENT_IDS`/`EMAIL_TICK_JOB_TYPES`/CHECK `email_templates.event_type`, `db/schema.sql:465`) con 7 eventos; el aviso de seguridad agrega un octavo tipo. | Registrar el evento `seguridad.payment_config_changed` (audiencia sistema/admin), su plantilla default de código y la migración aditiva del CHECK; el admin puede verlo en la UI de plantillas con el mismo patrón existente (no requiere edición manual para funcionar). |

> **Gate:** las specs selladas se enmiendan y re-sellan **antes de `apply`** según el flujo SDD; esta feature solo las lista.

## Pedido incompleto — deuda y dependencias aceptadas

```text
🛑 El pedido tal cual deja deuda:
- Falta / se saltea: adapter real y API del banco para QR BOB dinámico (D5).
  Costo después: BOB sigue con confirmación manual; no hay QR dinámico real ni conciliación automática.
  Para cerrarlo: documentación oficial del banco → nueva feature con adapter + webhook + conciliación.
- Falta / se saltea: decisión de modo Binance (QR fijo manual vs Binance Pay API) y default operativo (D6).
  Costo después: el admin puede cargar credenciales y QR, pero no se sabe cuál flujo se ofrece en checkout para USD.
  Para cerrarlo: decisión del dev (pregunta abierta 1) + config de modo por método.
- Falta / se saltea: identificación del pedido con QR fijo (D7: decimales únicos / comprobante-TxID / referencia).
  Costo después: un QR fijo puede admitir pagos no atribuibles o reutilizados; la confirmación sigue siendo manual y discrecional.
  Para cerrarlo: decisión del dev (pregunta abierta 2) + validación en la superficie de confirmación manual.
- Falta / se saltea: re-auth para admin solo-Google vía OAuth prompt=login (D3 resuelto con PASSWORD_NOT_SET).
  Costo después: un admin solo-Google no puede cambiar credenciales/QR hasta crear contraseña por el flujo existente.
  Para cerrarlo: flujo de re-consentimiento Google (prompt=login) en una iteración futura.
- Falta / se saltea: corrección del bug preexistente de Binance (D6; fuera de alcance explícito).
  Costo después: la confirmación automática por webhook Binance sigue inalcanzable con el shape real; dueño Pagos.
  Para cerrarlo: spec/apply de Pagos con test que corrija la comparación `amount_expected` vs `toCents`.
```

## Preguntas abiertas (máx. 3)

1. **Binance: modo operativo y transición (D6).** ¿El flujo USD ofrecido por defecto es **QR fijo con confirmación manual** (imagen subida por admin, confirmación manual) o **Binance Pay API** (create order + webhook/consulta con credenciales `BINANCE_PAY_*`)? Hoy producción no tiene `BINANCE_*`; el spec deja ambos modos conviviendo y la lectura DB→env con la UI mostrando la fuente. Falta decidir cuál se ofrece en checkout y si el otro queda detrás de una bandera/config por método.
2. **QR fijo: identificación del pedido (D7).** Opciones: (a) monto con decimales únicos por pedido, (b) comprobante o TxID subido y verificado manualmente, (c) referencia en el concepto. Cada una tiene modos de fallo propios (redondeo/banco, suplantación/revisión humana, el banco no incluye la referencia). ¿Cuál (o combinación) acepta el dev? No se implementa ninguna en v1.
3. **Admin solo-Google y re-auth (D3).** El spec bloquea con `PASSWORD_NOT_SET` hasta que establezca contraseña por el flujo existente. ¿Se acepta ese bloqueo o se quiere re-consentimiento OAuth (`prompt=login`) ya en v1 (mayor superficie y dependencia de Google)? Recomendación: aceptar el bloqueo en v1 y diferir OAuth.

## Deuda técnica declarada

- **`REAUTH_LOCKED` en memoria v1 (E4):** el contador/bloqueo de intentos de re-auth vive en memoria por proceso detrás de una interfaz (`ReauthAttemptStore` o equivalente) reemplazable por un límite persistente en Postgres en el próximo ciclo Hardening de datos. Deuda aceptada con condición de disparo: despliegue multi-réplica o reinicios que puedan resetear el bloqueo.
- Purga de `admin_reauth_proofs` vencidas: se define en `design` (job/cron o limpieza al consultar); no bloquea v1.
- Plantilla editable del nuevo evento en la UI de `plantillas-correo`: hereda la pantalla existente al estar en `EMAIL_EVENT_IDS`; si la UI filtra por allowlist fija, se agrega en apply (verificar en design).
- Tests E2E reales de Cloudinary (subida y descarga de verificación) y del correo SMTP: no corren en CI (solo mock/contrato + checklist manual), igual que el resto del repo; AC-PC-30 se simula con fetch mockeado en CI.
- El p95 real de `/admin/configuracion` y el volumen de versiones de QR no se conocen; los límites de la spec (paginación 20, caché ≤ 30 s) son conservadores y revisables.

## Referencias cargadas

- `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `engram.mdc`, `codegraph.mdc`, `project.mdc`.
- `.cursor/rules/herramientas-detalle.mdc` (protocolo Engram + CodeGraph).
- `.cursor/skills/database/SKILL.md` (migraciones aditivas/idempotentes, expand-contract, correctitud contra `schema/`, grants, checklist de verificación).
- `.cursor/skills/error-contract/SKILL.md` (RFC 9457, Server Actions `{ ok:false, error:{ code, correlationId, fields? } }`, catálogo por `code`).
- `.cursor/skills/backend-reference/SKILL.md` y `.cursor/skills/frontend-reference/SKILL.md` (índices; seguridad/uploads/re-auth y conformidad visual se cargan en design/apply).
- `specs/paginas-html/spec.md`, `specs/admin/spec.md`, `specs/pagos/spec.md`, `specs/checkout/spec.md`, `specs/_done/secretos-en-reposo/spec.md`, `specs/home-editable/spec.md` (conflictos y contratos citados).
- `specs/pagos-config-admin/explore.md` (blast radius y evidencia de código).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-15 sha256:b1eb97a836ed
