# Tasks — `pagos-config-admin`

- **Design:** `specs/pagos-config-admin/design.md` (enmendado 2026-12-14, E1–E7; sin sellar)
- **Spec sellado:** `specs/pagos-config-admin/spec.md` (`3e8f5b55d5be`; Enmienda 2 re-sellada 2026-12-14, sellos anteriores `95c3cbe6a44d` con E1–E7 y `f77d437a04ce`)
- **Explore:** `specs/pagos-config-admin/explore.md`
- **Alcance de este archivo:** plan de implementación para `sdd-apply` sincronizado con la enmienda 2026-12-14 (E1–E7) (NO se implementa código en este ciclo; solo `specs/**`).
- **Reglas de ejecución:** una unidad a la vez; cada unidad es un commit atómico con tests propios. Ninguna unidad aplica `--no-verify`, no usa `restore/reset/clean/stash/rebase/merge`, no toca `.env/.env.local`, no reinicia contenedores, y usa `git rev-parse --show-toplevel` para confirmar el worktree antes de cada git que escriba. Sin atribución a IA (`Co-authored-by`).
- **Presupuesto:** cada unidad estima <400 líneas de diff efectivas (src + tests); si una unidad se pasa, se parte antes de commitear. Si una suite modifica `db/schema.sql`, se restaura SOLO ese archivo con `git show HEAD:db/schema.sql > db/schema.sql` y se reporta.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/constitution-fases.mdc e3160314

## 0. Precondiciones del apply (bloqueantes)

- [ ] **P0.1** Leer y confirmar el worktree/rama del apply (`spec/pagos-config-admin-enmienda` sellado + rama de apply desde base actualizada); confirmar `git rev-parse --show-toplevel`.
- [x] **P0.2 (resuelto 2026-12-14)** Las 2 objeciones de `design.md` §9 quedaron resueltas por E1 (AC-PC-21: fixed_qr con QR published+verificado, credenciales solo en api, sin QR ni credenciales deshabilitado/fail-closed) y E2 (AC-PC-05/12: primeros 4 por defecto configurable por tipo de campo, largos/PEM `opaque` `configurada` + huella corta, `maskedHint` y `audit_log` alineados). Spec enmendado y re-sellado; no bloquea U1/U4. (El spec sellado no se edita desde apply.)
- [x] **P0.3 (resuelto 2026-12-14, E6)** `src/lib/cloudinary/sign-upload.ts` **ya existe en `origin/main`** (verificado con `git show origin/main:src/lib/cloudinary/sign-upload.ts`); se elimina el bloqueo por merge de `paginas-html`. Queda solo como tarea U5.1 ampliar su allowlist con `"payments"` (sin cambios de HMAC/params); la ruta sigue en alcance solo para ese cambio.
- [ ] **P0.4** Confirmar la interfaz final de `ImageField` (`src/components/admin/image-field/`) de `spec/admin-image-field` (`mode`, `value`, `onChange`, `constraints`, `signUpload`, `requireAlt`) al momento del apply.
- [ ] **P0.5** BD de test propia `playnex_applypagoscfg_test` en `playnex-pg-test` (`127.0.0.1:5433`), `DATABASE_URL_TEST` exportada y espejada en `reports/mutation/local-pg.env`; `npm ci`; `NEXT_PUBLIC_APP_URL=https://playnexstore.com`; `npx next typegen`.
- [ ] **P0.6** Confirmar enmiendas de paths del diseño (E7; **todas ya están en "## Paths en scope" del spec con globs de ≥2 segmentos literales**): `src/lib/email/payment-config-alert-contract.ts`, `src/lib/email/defaults.ts`, `src/lib/email/events.ts`, `src/lib/log/security-event.ts`, `src/lib/session/**` (`sessionId`), `src/app/api/webhooks/binance-pay/route.ts`, `src/app/(shop)/checkout/pago/[token]/qr/page.tsx`, `src/features/checkout/components/order-access-panel.tsx`, `docs/ops/ticks.md` (doc‑only, E5), `src/components/admin/image-field/**` (adopción), `src/lib/cloudinary/sign-upload.ts` (solo allowlist `"payments"`, E6). Si el gate de paths no las admite, agregarlas al `sdd.paths.json`/spec antes de codear (no compensar con prosa).

## U0 — Migración `0029_payment_config_admin.sql`, schema y grants

**Objetivo:** tablas nuevas + CHECK de `email_templates.event_type` + grants + CASCADE de reauth + schema regenerado.
**Archivos:** `db/migrations/0029_payment_config_admin.sql`, `db/schema.sql`, `db/SCHEMA-NOTES.md`, `tests/pagos/payment-config-migration*.test.ts` (o suite PG existente), scripts de migración/test si aplica.
**Diff estimado:** ~260 líneas.

- [ ] **U0.1** Crear `0029_payment_config_admin.sql` (idempotente, up/down) con:
  - `payment_method_credentials` (unique `(method_code, field_key)`, `value_enc bytea`, `version`, `updated_by`, FKs `payment_methods(code)`/`users(id)`).
  - `payment_qr_versions` (unique `(method_code, version)`, unique parcial `uq_payment_qr_one_published` por `status='published'`, checks de formato/dimensiones/bytes, FKs).
  - `admin_reauth_proofs` con `session_id REFERENCES sessions(id) ON DELETE CASCADE` (decisión obligatoria, `design.md` §1.11), índices.
  - Trigger selectivo de inmutabilidad de columns de asset y prohibición de DELETE en `payment_qr_versions` (o patrón existente equivalente) + prueba.
  - Grants: app role `SELECT/INSERT/UPDATE` (sin `DELETE`) en credenciales/QR/proofs; confirmar que la purga (owner/`SECURITY DEFINER`) hace CASCADE sin requerir DELETE del app.
  - Ampliación idempotente del CHECK `email_templates.event_type` con `seguridad.payment_config_changed`: pre‑check de valores desconocidos (RAISE si hay), no‑op si ya está, down solo si no hay filas con el nuevo tipo.
  - Down en orden inverso, sin borrar datos de negocio de otras tablas.
- [ ] **U0.2** Regenerar `db/schema.sql` con la herramienta del repo y documentar en `db/SCHEMA-NOTES.md` tablas, grants, CASCADE de proofs y la corrección doc-only de `docs/ops/ticks.md` (E5: 3 documentadas vs 4 ejecutadas en `src/lib/db/purge.ts`: `purge_expired_sessions`, `purge_expired_user_tokens`, `purge_refund_guest_contact`, `purge_webhook_events`). Actualizar `docs/ops/ticks.md` en este mismo commit como cambio solo de documentación, sin tocar lógica de ticks.
- [ ] **U0.3** Tests BD real:
  - `test:migrations` up/down/idempotencia en BD limpia y sobre BD con tablas existentes.
  - **Test obligatorio de purga/FK:** sesión >30 días + proof vencida → `purge_expired_sessions()` completa sin error, sesión y proof se borran por CASCADE, audit intacto, segunda ejecución idempotente; proof de sesión no vieja permanece; insertar proof con sesión inexistente falla por FK.
  - `test:pg-grants`: app role no puede `DELETE` en `payment_method_credentials` ni `payment_qr_versions`; SELECT/INSERT/UPDATE según tabla.
  - `test:ops` verde con `docs/ops/ticks.md` corregido (4 funciones de retención explícitas; E5).
  - `db/schema.sql` coincide tras correr migraciones.
- [ ] **U0.4** Higiene: si la suite modifica `db/schema.sql`, devolver a HEAD con `git show HEAD:db/schema.sql > db/schema.sql` (solo ese archivo) y reportarlo.

**AC:** AC-PC-27 (incluye drift `docs/ops/ticks.md` corregido + `test:ops`), AC-PC-14 (parte CHECK), AC-PC-08/24 (CASCADE/campos), AC-PC-12 (inmutabilidad/auditoría), AC-PC-18 (unique published). **Cierra:** problema obligatorio FK/purga (`design.md` §1.11) + corrección doc-only E5.

## U1 — Dominio puro: esquema de credenciales, modo de método, máscara y validación de QR

**Objetivo:** reglas puras testeables sin BD/red.
**Archivos:** `src/features/payments/domain/payment-method-schema.ts`, `src/features/payments/domain/method-registry.ts`, `src/features/payments/domain/credential-mask.ts`, `src/features/payments/domain/qr-image-validation.ts`, `src/lib/errors/codes.ts` (códigos nuevos), `tests/pagos/payment-config-domain.test.ts`, `tests/pagos/qr-image-validation.test.ts`, `tests/pagos/credential-mask.test.ts`.
**Diff estimado:** ~340 líneas.

- [ ] **U1.1** `payment-method-schema.ts`: allowlist por `method_code` (`binance_pay`: `api_key`, `api_secret`, `merchant_id`, `webhook_public_key`, `base_url`, mapeados 1:1 a `BINANCE_PAY_*`; `qr_bob`: grupo `bank_api` con `fields: []`), etiquetas, `MaskPolicy` por tipo de campo (E2: `api_secret`/`webhook_public_key` y largos `opaque`; resto `prefix` con `visibleChars:4`, `side:"first"`; configurable en un único lugar). `validateCredentialField(methodCode, fieldKey, value)` → error `PAYMENT_CREDENTIAL_INVALID` sin escritura; `methodCode`/`field_key` desconocidos o `bank_*` → 422. Sin API para crear métodos/fields.
- [ ] **U1.2** `method-registry.ts`: modos `binance_pay` default `fixed_qr` (confirmación manual), `api` apagado por defecto (solo flag explícito futuro), `qrStatic` allowlist; `qr_bob` mantiene comportamiento actual; sin nuevos adapters. Disponibilidad E1 por modo (fixed_qr no exige credenciales; api sí).
- [ ] **U1.3** `credential-mask.ts`: `DEFAULT_MASK_POLICY = { kind:"prefix", visibleChars:4, side:"first" }` (E2), `maskCredential(value, policy)` prefix/opaque con límites de longitud y nunca valor completo; opaque (“configurada · huella <8hex>”, sin caracteres del valor) para largos/PEM, umbral para respetar `longitud ≤ valor` y fallback bullets si es corto; `audit_log` usa el mismo helper/contrato; property tests (no contiene secreto completo, longitud ≤ valor; opaque no contiene substrings ≥4 chars del valor) y tests de borde (≤4, vacío, PEM, long, side/visibleChars configurables).
- [ ] **U1.4** `qr-image-validation.ts`: metadatos AC-PC-16 (Enmienda 2: SOLO `jpg/jpeg/png`; `webp` y demás formatos rechazados con `PAYMENT_QR_INVALID`, `bytes ≤ 5_242_880`, width/height 256..4096, `width*height ≤ 16_777_216`, `public_id` sin `../` y bajo `${uploadFolder}/payments/`, `sha256` hex); firmas de bytes y parsers de dimensiones puros; **firma de publicación AC-PC-30 solo PNG/JPEG** (rechaza WebP/HTML/SVG/etc.) y helper puro `verifyQrBytes(bytes, { expectedSha256 })`; bordes 0/256/4096/4097, 5MB/5MB+1, formato inválido (incluye `webp` en metadata), `public_id` inválido/otra carpeta. Sin fetch en dominio, sin deps nuevas; el fetch acotado vive en la action U5.3/U5.4.
- [ ] **U1.5** Registrar códigos nuevos en `src/lib/errors/codes.ts` con status/título (catálogo existente): `PAYMENT_CREDENTIAL_INVALID` 422, `PAYMENT_CONFIG_UNAVAILABLE` 503, `PAYMENT_CONFIG_CONFLICT` 409, `PAYMENT_QR_INVALID` 422, `PAYMENT_QR_NOT_FOUND` 404, `PAYMENT_ALERT_NOT_CONFIGURED` 503, `REAUTH_REQUIRED` 403, `REAUTH_EXPIRED` 403, `REAUTH_FAILED` 403, `REAUTH_LOCKED` 429, `IMAGE_UPLOAD_NOT_CONFIGURED` 503. Reutilizar `PASSWORD_NOT_SET` 422, `VALIDATION_FAILED` 422, `RATE_LIMITED` 429, `CONFIG_MISSING`/`KEYRING_INVALID` internos mapeados en action/route a `PAYMENT_CONFIG_UNAVAILABLE`.

**AC:** AC-PC-01, AC-PC-04 (sin descifrador), AC-PC-05 (E2, sin objeción abierta), AC-PC-12 (contrato `maskedHint`), AC-PC-16 (Enmienda 2: solo `jpg`/`jpeg`/`png`; WebP rechazado con `PAYMENT_QR_INVALID`), AC-PC-19/20 (modos/ranura vacía), AC-PC-26 (códigos), AC-PC-30 (validación pura de firma/sha256).

## U2 — Cripto, caché de credenciales, resolvedor Binance y transición env→DB

**Objetivo:** cifrado en reposo con keyring existente, caché TTL/invalidación y resolución DB×env×keyring fail‑closed.
**Archivos:** `src/lib/crypto/payment-secret.ts`, `src/features/payments/application/payment-credentials-cache.ts`, `src/features/payments/application/resolve-payment-credentials.ts`, `src/features/payments/lib/binance-config.ts` (compatibilidad), `src/features/payments/lib/binance-poll.ts`, `src/app/api/webhooks/binance-pay/route.ts` (enmienda path), tests `tests/pagos/credential-crypto.test.ts`, `tests/pagos/credential-cache.test.ts`, `tests/pagos/binance-transition.test.ts`.
**Diff estimado:** ~330 líneas.

- [ ] **U2.1** `payment-secret.ts` (`import "server-only"`): `sealPaymentSecret`/`openPaymentSecret`/`reencryptPaymentSecret` usando `encodeKeyringBlob`/`decodeKeyringBlob` de `scripts/keyring-blob.mjs`/`src/lib/crypto/data-keyring.ts`; único lector de `PLAYNEX_DATA_KEYRING` sigue siendo `data-keyring.ts` (test estático `rg`); errores `CONFIG_MISSING`/`KEYRING_INVALID` sin valor; nonce nuevo por escritura.
- [ ] **U2.2** `payment-credentials-cache.ts`: `PaymentCredentialsCache` en memoria server-only, TTL `≤30_000 ms` con `Clock` inyectable, clave por `method_code`, API `get`/`invalidate`/`clear`; no serializar a cliente; no cachear resultado `unavailable`; `cache hit` sin query; invalidación explícita tras `COMMIT`.
- [ ] **U2.3** `resolve-payment-credentials.ts`: resuelve `binance_pay` DB completa+descifrado OK → `database` (ignora `BINANCE_PAY_*`); incompleto → fallback env `environment`/`missing`; DB con filas pero keyring roto/ausente → `unavailable` fail‑closed sin fallback a env. **Disponibilidad E1/AC-PC-21:** en modo `fixed_qr` las credenciales no se exigen (disponible si hay QR `published` verificado + Cloudinary; sin QR → deshabilitado); en modo `api` exige juego completo de 5 credenciales; sin QR ni credenciales → `is_enabled=false` y `startPaymentInTx` `PAYMENT_METHOD_DISABLED` (fail-closed). Adaptar `start-payment`/`binance-poll`/webhook route para usar la fuente resuelta **sin** cambiar la rama de confirmación ni `binanceQueryMatchesUsdExpectation`; `loadBinancePayConfig` legacy intacta.
- [ ] **U2.4** Integración test BD real: centinela `BNB-CENT-<uuid>` guardado con keyring → `value_enc` descifra solo con keyring, cambio de nonce en cada escritura, barrido `information_schema` (`text/json/jsonb/bytea`) sin centinela en claro; keyring ausente/corrupto fail‑closed; matriz modos×QR×credenciales E1 (`fixed_qr` con QR published verificado y sin credenciales → disponible; sin QR ni credenciales → disabled; `api` solo con 5 credenciales) y matriz DB×env×keyring (completa gana, incompleta fallback env, roto falla cerrado, vacío missing/disabled); caché con reloj (antes de invalidar hit, TTL, tras mutación lee nuevo); `tests/pagos/binance.contract.test.ts` intacto + test explícito de que el bug `binanceQueryMatchesUsdExpectation` sigue presente.

**AC:** AC-PC-02, AC-PC-03, AC-PC-07, AC-PC-21 (E1), AC-PC-22, AC-PC-29 (cache hit). **Depende de:** U1, U0 (tablas).

## U3 — Re-autenticación fresca: emisión, consumo, límites, lockout, Google-only

**Objetivo:** proof ligado a sesión+usuario+scope, TTL ≤300 s, consumo atómico en TX, límites y eventos.
**Archivos:** `src/lib/auth/reauth.ts`, `src/lib/session/**` (exponer `sessionId` en la lectura de sesión, sin cambiar cookie/contrato cliente), `src/lib/log/security-event.ts` (eventos `admin.reauth_granted`/`admin.reauth_failed`), `src/features/admin/application/payment-config-reauth.ts`, `src/features/admin/actions/payment-config.ts` (parte request reauth), `src/app/api/admin/payment-config/reauth/route.ts` (si se expone route), tests `tests/admin/reauth.test.ts`, `tests/pagos/reauth-concurrency.test.ts`.
**Diff estimado:** ~350 líneas.

- [ ] **U3.1** `reauth.ts`: constantes `REAUTH_TTL_MS=300_000`, `REAUTH_MAX_ATTEMPTS=5`, `REAUTH_WINDOW_MS=15*60_000`, `REAUTH_ACTION_LIMIT=10`; `issueReauthProof` con `scope` allowlist, `created_at`/`expires_at` desde reloj inyectado; `consumeReauthProof(client, ...)` SQL exacto `UPDATE ... SET consumed_at=$1 WHERE id=$2 AND user_id=$3 AND session_id=$4 AND scope=$5 AND consumed_at IS NULL AND expires_at > $1 AND created_at <= $1 RETURNING id`; diagnóstico `REAUTH_EXPIRED`/`REAUTH_REQUIRED` sin filtrar proofs ajenos. **E4:** interfaz `ReauthAttemptStore` (contador/bloqueo) con implementación en memoria por proceso para v1 y reloj inyectable, reemplazable por persistencia Postgres en Hardening de datos.
- [ ] **U3.2** `requestPaymentConfigReauth`: orden authz admin → rate limit 10/15m por usuario+IP (más global) → Zod estricto → lockout por `(userId, sessionId)` vía `ReauthAttemptStore` antes de `verifyPassword` (5 fallos/15m → `REAUTH_LOCKED` 429 con `retryAfterSec` incluso con contraseña correcta) → `password_hash IS NULL` ⇒ `PASSWORD_NOT_SET` 422 sin proof ni conteo de contraseña → contraseña inválida ⇒ `REAUTH_FAILED` 403 + evento `admin.reauth_failed` → correcta ⇒ proof + `admin.reauth_granted` (sin contraseña). Éxito no resetea ventana de fallos. Tests con reloj congelable/inyectable, sin lockout permanente por email; deuda E4 con condición de disparo multi-réplica/reinicios.
- [ ] **U3.3** Integración BD real: TTL borde 299/301 s con reloj inyectado; proof de otro usuario/sesión/scope → rechazado; consumo único; **concurrencia real** dos requests mismo proof en dos conexiones → exactamente 1 mutación, la otra falla sin efectos; rollback de TX revierte consumo; proof con sesión purgada desaparece por CASCADE (coordina U0); test de que `ReauthAttemptStore` se puede sustituir por otra implementación sin tocar issue/consume/action (E4).
- [ ] **U3.4** Test Google-only: `password_hash IS NULL` → `PASSWORD_NOT_SET`, sin proof/audit/cambio; tras setear contraseña por flujo existente (`password-reset.ts`/función equivalente) re‑auth funciona; ningún endpoint alternativo saltea proof.

**AC:** AC-PC-08, AC-PC-09 (E4), AC-PC-10, AC-PC-11 (servidor), AC-PC-23 (authz/eventos), AC-PC-25 (límites reauth). **Depende de:** U0 (tabla), U1 (códigos).

## U4 — Mutación admin de credenciales: TX, auditoría, conflicto, correo‑outbox, DTO enmascarado

**Objetivo:** guardar/reemplazar credencial con re-auth, cifrado, auditoría ofuscada, job de aviso, allowlist y conflicto de versión.
**Archivos:** `src/features/admin/data/payment-config-repository.ts`, `src/features/admin/application/save-payment-credential.ts`, `src/features/admin/application/get-payment-config-view.ts`, `src/lib/email/payment-config-alert-contract.ts` (nueva ruta enmienda), `src/features/admin/actions/payment-config.ts`, tests `tests/admin/payment-config-credential.test.ts`, `tests/pagos/payment-config-save.test.ts`.
**Diff estimado:** ~380 líneas.

- [ ] **U4.1** `payment-config-repository.ts`: lecturas allowlist para vista admin (`payment_methods`, credenciales con `configured/maskedHint/updatedAt/updatedBy/source`, QR estado, `support_email` solo presencia/valor server‑side); upsert credencial con `expectedVersion` (`INSERT ... ON CONFLICT DO NOTHING RETURNING` / `UPDATE ... WHERE ... AND version=$expected RETURNING`; 0 filas → 409 `PAYMENT_CONFIG_CONFLICT`); insert `audit_log` (`actor_type='user'`, actor, `action='payments.credential.update'`, entity, IP saneada, before/after `{ configured, maskedHint, version, updatedAt }` con el **mismo helper/contrato `maskedHint` de AC-PC-05/E2** y **nunca valor/blob**); insert `jobs` (`queue='email'`, `type='seguridad.payment_config_changed'`, `dedup_key` derivado de `audit_log.id`, payload allowlist `methodCode/entityKind:"credential"/fieldKey/change/maskedHint/actorUserId/at/correlationId`); sin `DELETE`.
- [ ] **U4.2** `savePaymentCredential`: orden fijo authz → rate limit (global 30/min + propio 30/min) → Zod strict allowlist (`methodCode/fieldKey/value/expectedVersion/reauthProofId`; rechazar `is_enabled/created_by/value_enc/status/actor/sha256` con `VALIDATION_FAILED`) → proof obligatorio (`REAUTH_REQUIRED` si falta) → TX: consume proof + validar dominio/allowlist (`PAYMENT_CREDENTIAL_INVALID`) + `support_email` vigente (si falta → `PAYMENT_ALERT_NOT_CONFIGURED` 503, rollback) + leer/anterior/máscara + cifrar nuevo (`CONFIG_MISSING`/`KEYRING_INVALID` → mapear a `PAYMENT_CONFIG_UNAVAILABLE` en action, cero escritura/audit/correo) + upsert con versión + audit + job → COMMIT → invalidar caché de credenciales del método → DTO `{ methodCode, fieldKey, configured:true, maskedHint, updatedAt, updatedBy, version, source }`. Si audit o job fallan ⇒ rollback total. `maskedHint` del DTO, del job y del audit usan el mismo helper E2.
- [ ] **U4.3** `getPaymentConfigView`: DTO admin de métodos/campos con `configured`, `maskedHint` (helper E2: primeros 4 por defecto configurable por tipo de campo; opaque `configurada` + huella corta), `maskPolicyKind`, `updatedAt`, `updatedBy`, `source` (`database`/`environment`/`missing`/`unavailable`), estado QR (`published`/`draft`/ninguna), modo (`fixed_qr`/`api` apagado), disponibilidad E1 por modo, sin valores completos ni `value_enc`; `no-store`. Sin endpoint/action de reveal.
- [ ] **U4.4** Tests integración BD real:
  - **Cero fuga centinela** en: respuesta action, HTML/RSC `/admin/configuracion` (luego U8 UI), DTO listado, `audit_log.before/after`, `jobs.payload`, cuerpo renderizado del correo, stdout/stderr capturados y respuestas 4xx/5xx. Verificar `audit_log` con primeros 4 para campos normales y `opaque` (`configurada` + huella, sin caracteres del valor) para largos/PEM (E2).
  - **Audit falla** (trigger que hace fallar `audit_log`/insert simulado) → rollback total: credencial sin cambio, sin job; **409 conflicto** no escribe audit/correo.
  - `expectedVersion` desactualizado → 409 sin escritura; alta `expectedVersion=0` y update incrementa version; `updatedBy`/`updatedAt` visibles; antes de guardar `configured=false` sin hint.
  - Sin `support_email` → `PAYMENT_ALERT_NOT_CONFIGURED` 503 y cero escritura/audit; keyring faltante/corrupto → error tipado interno + `PAYMENT_CONFIG_UNAVAILABLE` en action, cero filas/audit/correo.
  - Guardar juego completo → siguiente lectura de checkout usa DB e ignora env; test estático del descifrador `server-only` (ningún componente cliente importa `payment-secret`).
  - **Contrato productor↔consumidor** payload/variables Zod (`payment-config-alert-contract.ts`): sin centinela, sin campos extra.

**AC:** AC-PC-01, AC-PC-02, AC-PC-03, AC-PC-04, AC-PC-05/06 (E2), AC-PC-08/11, AC-PC-12 (E2), AC-PC-13 (parte encolado), AC-PC-23, AC-PC-24, AC-PC-25, AC-PC-26. **Depende de:** U0–U3.

## U5 — QR estático backend: firmador, adjuntar borrador, preview, publicar, rollback, historial, concurrencia

**Objetivo:** versionado inmutable de QR con validación server‑side, re-auth por acción, verificación de bytes al publicar (AC-PC-30), auditoría/aviso, concurrencia real y preview admin‑only.
**Archivos:** `src/lib/cloudinary/sign-upload.ts` (solo allowlist aditiva `"payments"`; archivo ya en `origin/main`, E6), `src/features/admin/data/payment-config-repository.ts` (parte QR), `src/features/admin/application/sign-payment-qr-upload.ts`, `.../attach-payment-qr-version.ts`, `.../publish-payment-qr-version.ts`, `.../rollback-payment-qr-version.ts`, `.../verify-payment-qr-bytes.ts` (fetch acotado/mockeable), `.../list-payment-qr-versions.ts`, `.../serve-payment-qr-preview.ts`, `src/features/admin/actions/payment-config.ts`, `src/app/api/admin/payment-config/qr/preview/route.ts`, tests `tests/pagos/payment-qr-admin.test.ts`, `tests/pagos/payment-qr-concurrency.test.ts`, `tests/pagos/qr-publish-verification.test.ts`, `tests/admin/sign-upload-payments.test.ts`.
**Diff estimado:** ~380 líneas.

- [ ] **U5.1** Ampliar solo la allowlist de `signCloudinaryUpload` en `src/lib/cloudinary/sign-upload.ts` (ya presente en `origin/main`, E6) aditivamente a `"content" | "home" | "payments"`; sin cambios de HMAC/params. Test HMAC/params con `folderSuffix:"payments"`, `allowedFormats:"jpg,png"` (Enmienda 2: sin WebP), `maxFileSize:5_242_880`, ausencia de `apiSecret` en respuesta, desconocido sigue `null`. `signPaymentQrUpload` action admin + proof scope `payment_qr:upload` + rate limit 10/min; sin config Cloudinary → `IMAGE_UPLOAD_NOT_CONFIGURED` 503; sin admin 401/403.
- [ ] **U5.2** Adjuntar versión (draft): Zod estricto `{ methodCode, publicId, format, width, height, bytes, sha256, reauthProofId }` (no `status/created_by`), revalidación server‑side de metadata con `qr-image-validation` + `validateUploadedImage`/`validateImageReference` de `ImageField` (interfaz paralela); `public_id` allowlist; **sin fetch de red en el adjuntado** (sin SSRF); crea `draft` `version=max+1` en TX con conflicto 409; audit `payments.qr.version.create`; job `entityKind:"qr", change:"created", version, sha256`. Tests de bordes de U1 a través de la action y sin versión creada en inválidos.
- [ ] **U5.3** Publicar (E3/AC-PC-30): proof scope publish + RL 20/min; **antes de confirmar la transición** llamar a `verify-payment-qr-bytes` con fetch/stream inyectables: URL construida **solo** desde host `https://res.cloudinary.com` + `public_id` ya validado (nunca URL/host del cliente), `redirect:"error"` sin seguir redirecciones, timeout ≤5 s, tope ≤5 MB cortando stream, firma de bytes PNG o JPEG, `sha256` calculado == guardado. Si falla red/timeout/tope/redirección/formato no PNG-JPEG/`sha256` distinto → `PAYMENT_QR_INVALID` 422 con mensaje claro por `code`, versión sigue `draft`, sin audit/correo (y sin consumir proof o rollback TX); en CI se simula fetch/stream mockeado sin red real. Si pasa: TX con lock por método/`expectedVersion`; archiva `published` actual y publica draft; unique partial index + `23505`/0 filas → `PAYMENT_CONFIG_CONFLICT` 409 sin audit/correo; audit `payments.qr.publish`; job `change:"published"`; invalida caché/tag de QR vigente. Test de concurrencia BD real: dos publicaciones concurrentes → exactamente 1 published final, 1 audit/correo ganador, la otra 409 o idempotente acordado. **Enmienda 2 (Objeción 3 resuelta):** WebP ya se rechaza en el adjuntado (`PAYMENT_QR_INVALID`); AC-PC-30 se mantiene como defensa en profundidad (firma PNG/JPEG + `sha256`).
- [ ] **U5.4** Rollback (E3/AC-PC-30): proof scope rollback; input `{ methodCode, versionId, expectedVersion, reauthProofId }`; valida versión del método (otro método/inexistente → 404 `PAYMENT_QR_NOT_FOUND`); re-verifica bytes del asset con la misma regla AC-PC-30 (fallo → `PAYMENT_QR_INVALID` 422, sin escritura/audit/correo); crea nueva `version=max+1` `published` con mismo asset, archiva vigente; audit `payments.qr.rollback`; job `change:"rollback"`; `expectedVersion` desincronizado → 409 sin escritura; concurrencia dos rollbacks → 1 ganadora/1 published final. Nunca borra versiones/assets.
- [ ] **U5.5** Historial paginado server‑side 20/página con cursor (versión/estado/fechas/actor label/`sha256` hex/format/dims/bytes), sin secretos; preview admin‑only `no-store`/`noindex`, sin sesión 401, no admin 403, versión de otro método/inexistente 404 `PAYMENT_QR_NOT_FOUND`, URL determinística server‑side con `cloudName` validado. La verificación de bytes nunca corre en preview/checkout.
- [ ] **U5.6** Tests integración: cada transición escribe exactamente 1 audit y 1 job (salvo conflicto 409 = 0); audit forzado a fallar ⇒ rollback (QR sin cambio, sin job); sin `support_email` ⇒ 503 rollback; comparación DTO sin secretos; grants sin DELETE; trigger selectivo de inmutabilidad. **AC-PC-30:** éxito PNG/JPEG publica; rechazo de WebP/HTML/SVG/redirección/timeout/tope/host distinto/`sha256` distinto no publica ni escribe audit/correo y devuelve `PAYMENT_QR_INVALID` con mensaje claro; checkout no invoca el fetcher.

**AC:** AC-PC-12 (E2 audit), AC-PC-13, AC-PC-15 (E6 + Enmienda 2 `allowedFormats:"jpg,png"`), AC-PC-16 (Enmienda 2: solo `jpg`/`jpeg`/`png`), AC-PC-17, AC-PC-18, AC-PC-23, AC-PC-24, AC-PC-25, AC-PC-26, AC-PC-29 (historial 20/pág.), **AC-PC-30 (E3)**. **Depende de:** U0–U4, P0.4 (E6 elimina P0.3).

## U6 — Correo de aviso y plantilla (outbox consumer)

**Objetivo:** registrar evento/plantilla y despachar el job por el worker existente sin secretos.
**Archivos:** `src/lib/email/types.ts` (o `events.ts`), `src/lib/email/defaults.ts` (default template `seguridad.payment_config_changed`), `src/features/checkout/lib/email/payment-config-alert-email.ts`, `src/features/checkout/lib/email/email-tick.ts` (routing/`EMAIL_TICK_JOB_TYPES`), `emails/` si corresponde al patrón, `src/lib/email/payment-config-alert-contract.ts` (si falta en U4), tests `tests/checkout/payment-config-alert-email.test.ts`, `tests/pagos/email-contract.test.ts`.
**Diff estimado:** ~300 líneas.

- [ ] **U6.1** Agregar `seguridad.payment_config_changed` a `EMAIL_EVENT_IDS` y `EMAIL_TICK_JOB_TYPES`; default template de código (subject/cuerpo ES con variables `methodLabel/entityKind/fieldLabel|version/change/maskedHint|sha256Short/actorLabel/at/correlationId`, aviso de seguridad, sin secretos) y compatibilidad con `email_templates` override activa.
- [ ] **U6.2** Handler `payment-config-alert-email.ts`: valida payload con schema compartido (rechaza campos desconocidos/no allowlist), resuelve `store_settings.support_email` vigente al enviar (si falta → error tipado sin leak, job reintentable/dead según patrón existente), renderiza y envía con puerto de correo existente; `attempts` lo maneja el tick; fallo SMTP no re‑ejecuta mutación.
- [ ] **U6.3** Tests integración con BD real + puerto mock: ejecutar `runEmailTick` con job encolado por U4/U5 envía 1 correo; cuerpo contiene máscara/actor/método; **no** contiene centinela `BNB-CENT-<uuid>` ni blob; fallo SMTP deja job reintentable (`attempts` incrementa) sin tocar credencial/QR; correo a `support_email` vigente; contrato productor/consumidor.

**AC:** AC-PC-13, AC-PC-14, AC-PC-04 (cuerpo de correo), AC-PC-29 (solo INSERT en TX; envío por worker). **Depende de:** U4/U5 (jobs), U0 (CHECK).

## U7 — Checkout: QR fijo por versión publicada y no‑regresión `qr_bob`

**Objetivo:** `startPaymentInTx`/checkout muestran la versión `published` vigente y verificada para modo fixed QR (D1/D2/E1), disponibilidad por modo fail‑closed, `qr_bob` intacto.
**Archivos:** `src/features/payments/lib/start-payment.ts`, `src/features/payments/application/resolve-payment-credentials.ts` (modo/disponibilidad), `src/features/checkout/lib/order-read.ts`, `src/features/checkout/lib/order-payment.ts`, `src/features/checkout/components/qr-code-display.tsx`, `src/features/checkout/components/qr-payment-view.tsx`, `src/features/checkout/components/order-access-panel.tsx`, `src/app/(shop)/checkout/pago/[token]/qr/page.tsx` (enmienda path), tests `tests/pagos/checkout-fixed-qr.test.ts`, `tests/checkout/qr-static-view.test.ts`, `tests/pagos/qr-bob-nonregression.test.ts`.
**Diff estimado:** ~360 líneas.

- [ ] **U7.1** **Disponibilidad E1/AC-PC-21:** en modo `fixed_qr` (default binance) el método está disponible si hay versión de QR `published` **verificada (AC-PC-30)** + Cloudinary configurado; **las credenciales no se exigen** en `fixed_qr`. En modo `api` se exige el juego completo de las 5 credenciales resueltas. Sin QR ni credenciales → `is_enabled=false` y `PAYMENT_METHOD_DISABLED` (fail-closed). `startPaymentInTx` en `fixed_qr` no llama `createBinancePayClient`/API; si falta QR verificado → `PAYMENT_METHOD_DISABLED` sin crear pago ni imagen rota; si existe → crea pago (status pendiente/creado según flujo) y guarda snapshot `{ mode:"fixed_qr", qrVersionId, version, publicId, format, sha256 }` en `payments.raw_confirmation`; devuelve resultado con marca fixed QR para que la UI/route enrute a vista QR. La verificación de bytes nunca corre en este camino.
- [ ] **U7.2** `order-read.ts`: ampliar allowlist del payment view derivando `fixedQr: { version, publicId, format, sha256, src }` desde snapshot (o versión vigente en nueva carga) con URL determinística `https://res.cloudinary.com/<cloudName>/image/upload/f_auto,q_auto/v<version>/<publicId>.<format>` (o helper existente); nunca exponer `raw_confirmation` crudo; cachear versión vigente con tag/TTL ≤30 s invalidado al publicar/rollback (1 query cold).
- [ ] **U7.3** UI QR: `QrPaymentView`/`QrCodeDisplay` renderizan `<img src>` (sin `innerHTML`/`dangerouslySetInnerHTML`) para fixed QR con monto/vencimiento/instrucciones; `qr_bob` sigue con `displayPayload` texto y botón reintento actual; `order-access-panel` enruta `binance_pay` fixed QR a `/checkout/pago/[token]/qr`; sin regresión visual/estados (`expired`/`confirmed`/retry).
- [ ] **U7.4** Tests integración/render:
  - Tras publicar v1 y luego v2, nueva carga de checkout muestra v2; borrador no visible; pago en curso conserva snapshot; sin versión published → `PAYMENT_METHOD_DISABLED`; `fixed_qr` con QR published verificado y **sin credenciales** → disponible/crea pago; `api` sin credenciales o `fixed_qr` sin QR → disabled; sin QR ni credenciales → `is_enabled=false`.
  - `qr_bob`: `displayPayload`, `adminConfirmQrBobPayment`/`ManualQrBobAdapter` sin cambios; confirmación manual no regresiona.
  - `raw_confirmation` no aparece en DTO; URL determinística sin `public_id` desde cliente; no `innerHTML` (assert estático); checkout no invoca el fetcher de verificación AC-PC-30.
  - Modo `api` solo con flag explícito; sin flag no se usa Binance API; bug `binanceQueryMatchesUsdExpectation` intacto.

**AC:** AC-PC-19, AC-PC-20, AC-PC-21 (E1), AC-PC-22, AC-PC-27 (data), AC-PC-29 (1 query/caché), AC-PC-30 (nunca en render público), D1–D2/D6. **Depende de:** U1, U2, U5.

## U8 — UI admin `/admin/configuracion` Pagos, re-auth modal, ImageField, accesibilidad y tokens

**Objetivo:** superficie admin completa sin filtrar secretos, usando `ImageField` en modo cloudinary-only y modal de re-auth accesible.
**Archivos:** `src/features/admin/components/admin-payment-config*.tsx`, `src/features/admin/components/admin-reauth-modal.tsx`, `src/features/admin/components/admin-sidebar.tsx`, `src/features/admin/components/admin-nav-icons.tsx`, `src/app/(admin)/admin/configuracion/**`, `src/features/admin/application/get-payment-config-view.ts`, tests `tests/admin/payment-config-ui.test.ts` (estáticos/a11y/modelo) y `tests/admin/payment-config-view.test.ts`.
**Diff estimado:** ~380 líneas.

- [ ] **U8.1** Entrada en `NAV_ITEMS`/sidebar con icono del set real (`admin-nav-icons.tsx`) y ruta admin-only `/admin/configuracion/pagos` (o hija de configuracion); guard server‑side admin con `getSession`; sin sesión redirect/401, no admin 403/404 uniforme; estados loading/vacío/error con tokens existentes. Mostrar aviso “Agregar un método nuevo requiere desarrollo” y “API Binance Pay: apagada por defecto (no verificada); modo actual: QR fijo con confirmación manual”.
- [ ] **U8.2** Lista de métodos/campos desde `getPaymentConfigView`: `configured` (sí/no), `maskedHint`, `updatedAt`, `updatedBy`, `source` (`database`/`environment`/`missing`/`unavailable` con advertencia de env legado), estado QR (versión publicada/borrador/ninguna). Sin input prefilled con secretos, sin botón reveal/copiar; inputs de escritura `type="password"`/texto solo para nuevo valor, `autoComplete="off"`, nunca renderizar value previo; formularios con labels reales, errores inline por código (`defaultTitleForCode` + `correlationId` en 5xx), WCAG AA.
- [ ] **U8.3** Flujo de guardado de credencial: submit abre modal re-auth (si no hay proof fresco) → llama `requestPaymentConfigReauth` → obtiene `proofId` en memoria (no localStorage/sessionStorage ni DOM oculto con secreto; el proof es token efímero, se mantiene en estado React y se consume en la action) → ejecuta `savePaymentCredential` con `reauthProofId`; si `REAUTH_EXPIRED`/`REAUTH_REQUIRED` reabre modal; `PASSWORD_NOT_SET` muestra explicación y enlace al flujo existente de recuperación/creación de contraseña; `REAUTH_LOCKED`/`RATE_LIMITED` muestra `retryAfterSec` y deshabilita; errores `PAYMENT_CONFIG_CONFLICT` refrescan vista; `PAYMENT_ALERT_NOT_CONFIGURED` muestra mensaje de configuración de soporte sin detalle interno.
- [ ] **U8.4** Sección QR: `ImageField` de `src/components/admin/image-field` en `mode="cloudinary-only"`, `constraints={{ allowedFormats:["jpg","png"], maxBytes:5_242_880, minWidth:256, maxWidth:4096, minHeight:256, maxHeight:4096, maxPixels:16_777_216 }}` (Enmienda 2: sin WebP), `requireAlt={false}`, `signUpload` = action `signPaymentQrUpload` (que internamente exige proof scope upload; si el modal es requerido también para firmar, el flujo pide re-auth antes de firmar), `onBusyChange`/`onValidityChange` deshabilitan “Adjuntar versión” mientras sube/preview; al confirmar llama `attachPaymentQrVersion` (con proof scope attach) y refresca historial. Historial paginado “Ver más” (20/página), preview admin-only con botón “Publicar” y “Restaurar esta versión” (rollback) cada uno con modal re-auth/proof fresco; nunca URL externa editable. Al publicar/rollback mostrar el mensaje claro de `PAYMENT_QR_INVALID` si falla la verificación de bytes AC-PC-30 (p. ej. archivo no PNG/JPEG o `sha256` distinto). El adjuntado ya rechaza WebP/formatos no admitidos por Enmienda 2 (`jpg`/`jpeg`/`png`).
- [ ] **U8.5** Modal re-auth: `role="dialog"`/`aria-modal`, foco inicial en input contraseña, focus trap Tab/Shift+Tab, `Esc` cierra sin mutar, retorno de foco al disparador, labels reales, `autocomplete="current-password"`, error `role="alert"` por código, submisión con Enter, sin log de contraseña; tokens existentes (cero literales color/spacing), motion ≤200ms ease-out respetando reduce-motion.
- [ ] **U8.6** Tests estáticos/a11y/seguridad: ningún valor secreto en DOM/RSC/DTO (centinela en HTML/RSC de `/admin/configuracion`), sin prefills/reveal/copiar, sin `dangerouslySetInnerHTML`, errores por código, presence de `NAV_ITEMS`/icono, `ImageField` `cloudinary-only`, focus trap/Esc/labels, tokens sin literales; render del modal y estados con mocks.

**AC:** AC-PC-04, AC-PC-05/06 (E2), AC-PC-10 (UI), AC-PC-11, AC-PC-15/16 (Enmienda 2), AC-PC-17 (preview admin), AC-PC-18 (historial/rollback UI), AC-PC-20 (texto banco), AC-PC-23, AC-PC-28, AC-PC-26, AC-PC-30 (mensaje claro al publicar). **Depende de:** U4–U7, P0.4.

## U9 — Verificación integral, suites, presupuesto de rendimiento y cierre

**Objetivo:** dejar evidencia real de todos los gates y cerrar deuda/documentación.
**Diff estimado:** ~120 líneas (scripts/tests de integración final + docs si autorizado).

- [ ] **U9.1** Actualizar scripts de test (`scripts/run-pagos-tests.mjs`, `run-admin-tests.mjs`, `run-checkout-tests.mjs`) para incluir los tests nuevos (sin recursión no soportada; seguir convención plana del repo). Asegurar que las suites no necesitan red/Cloudinary real ni credenciales reales.
- [ ] **U9.2** Correr en el worktree de apply: `npm ci`; `NEXT_PUBLIC_APP_URL=https://playnexstore.com npx next typegen`; suites `test:pagos`, `test:admin`, `test:checkout`, `test:migrations`, `test:pg`, `test:pg-grants`, `test:ops`; `npx next build` si el gate lo exige (si falla por red, reintentar; **nunca** `--no-verify`); `npm run sdd:arch`; `DATABASE_URL_TEST=<local-pg.env> NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify` (exportar SOLO esas dos vars).
- [ ] **U9.3** Test/resumen de presupuesto AC-PC-29: evidenciar cache hit sin query, versión QR 1 query cold/cache con tag invalidado, historial paginado 20, 1 INSERT job en TX sin llamadas SMTP.
- [ ] **U9.4** Barrer estáticamente: `rg "process\.env\.PLAYNEX_DATA_KEYRING" src/` solo `src/lib/crypto/data-keyring.ts`; ningún componente cliente importa descifrador; `rg "innerHTML|dangerouslySetInnerHTML"` sin usos en QR/admin nuevo; sin `apiSecret` en respuestas; sin trailers de IA en commits (`git log -1 --format=%B` verificar 0 `Co-authored-by`); confirmar worktree antes de cada git.
- [ ] **U9.5** Higiene: si las suites modificaron `db/schema.sql`, restaurar con `git show HEAD:db/schema.sql > db/schema.sql` (solo ese archivo) y reportar; verificar `git status --short` sin archivos fuera de scope/enmiendas aprobadas; no ejecutar comandos destructivos ni tocar contenedores. Verificar `docs/ops/ticks.md` con las 4 funciones de retención y `test:ops` verde (E5).
- [ ] **U9.6** Documentar en el cierre: deuda (`REAUTH_LOCKED` en memoria v1 E4 con disparo multi-réplica/reinicios, rotación keyring re‑cifrado, fetch Cloudinary verificación AC-PC-30 mockeado en CI, adapter BOB/base64, TxID QR fijo), desvíos con porqué y estado de objeciones §9 (1, 2 y 3 resueltas; la 3 por Enmienda 2: QR solo `jpg`/`jpeg`/`png`). Reportar E1–E7 y M2 implementadas y verificación de `docs/ops/ticks.md` (E5).

**AC:** todos (verificación final). **Depende de:** U0–U8.

## Matriz de trazabilidad AC → tareas

| AC | Tareas | Evidencia/test clave |
|---|---|---|
| AC-PC-01 | U1.1, U4.1–U4.2 | Allowlist schema; campo/método inválido 422 sin escritura; sin endpoint INSERT métodos |
| AC-PC-02 | U2.1, U2.4 | Integración centinela: blob AES‑GCM, barrido information_schema, nonce distinto |
| AC-PC-03 | U2.1, U2.3, U4.2 | Fail‑closed keyring ausente/corrupto; startPayment disabled; único lector env (rg) |
| AC-PC-04 | U1.1, U2.1, U4.4, U6.3, U8.6 | Barrido centinela en action/HTML/DTO/audit/jobs/email/stdout/errores; server-only |
| AC-PC-05 | U1.3, U4.3, U4.4, U8.6 | Property tests máscara E2; default first 4 configurable por tipo de campo; largos/PEM `opaque` `configurada` + huella corta; mismo contrato DTO/audit |
| AC-PC-06 | U4.2–U4.3, U8.2 | DTO updatedAt/updatedBy/configured; antes false sin hint |
| AC-PC-07 | U2.2–U2.4, U4.2 | Caché reloj inyectable: hit, TTL, invalidación post mutación; nunca al cliente |
| AC-PC-08 | U3.1–U3.3, U4.2, U5 | Proof obligatorio, TTL 299/301, single-use, concurrencia 1 mutación, consumo en TX |
| AC-PC-09 | U3.1–U3.3 | verifyPassword Argon2id, eventos, 5/15 lockout vía `ReauthAttemptStore` memoria v1 (E4), 10/15 rate limit, reloj congelable |
| AC-PC-10 | U3.4, U8.3 | Google-only PASSWORD_NOT_SET, sin proof; tras password funciona; sin bypass |
| AC-PC-11 | U3.1, U4.2, U5, U8.3 | POST directo sin proof 403; publicar/rollback exigen proof fresco |
| AC-PC-12 | U0, U4.1–U4.4, U5.2–U5.6 | Audit en TX con `maskedHint` E2 (primeros 4/opaque) y allowlist ofuscada; fallo audit ⇒ rollback; 409 sin audit/correo |
| AC-PC-13 | U4.1–U4.2, U5, U6.1–U6.3 | Job en TX con dedup/allowlist; tick envía sin centinela; SMTP falla reintenta; support_email ausente 503 rollback |
| AC-PC-14 | U0.1, U6.1–U6.3 | Default template + override; CHECK ampliado idempotente; contrato payload/variables |
| AC-PC-15 | U5.1 | Firmador ya en origin/main (E6), solo allowlist payments, HMAC, sin apiSecret, sin config 503, admin-only |
| AC-PC-16 | U1.4, U5.2, U9.6 | Tabla de bordes formato/bytes/dims/public_id/sha256; sin fetch en adjuntar; Enmienda 2: solo `jpg`/`jpeg`/`png`, WebP rechazado |
| AC-PC-17 | U5.2, U5.5, U8.4 | Draft invisible checkout; preview admin-only no-store/noindex; cross-method 404 |
| AC-PC-18 | U5.3–U5.5, U8.4 | Publicar archiva atómico, unique published concurrencia, historial paginado, rollback nueva versión, conflicto 409 |
| AC-PC-19 | U7.1–U7.4 | Checkout published vigente, nueva publicación se ve, sin published disabled, qr_bob intacto |
| AC-PC-20 | U1.1, U1.2, U7.4 | bank_api vacío, texto pendiente, bank_* 422, no regresión BOB |
| AC-PC-21 | U2.3–U2.4, U7.1, U7.4 | E1: matriz modos×QR×credenciales (`fixed_qr` con QR published verificado sin creds → disponible; api exige 5 creds; sin QR ni creds disabled/fail-closed); matriz DB×env×keyring |
| AC-PC-22 | U2.3–U2.4, U7.4 | Bug intacto con test explícito; webhook/poll solo fuente credenciales |
| AC-PC-23 | U3.2, U4.2, U5.2–U5.4, U8.3 | Authz 401/403 en todas las actions; Zod strict mass assignment; eventos |
| AC-PC-24 | U3.3, U4.1–U4.2, U5.3–U5.4 | expectedVersion 409; concurrencia publicar/rollback 1 ganadora; proof+mutación atómicos |
| AC-PC-25 | U3.2, U4.2, U5.1, U5.3 | Rate limits admin + propios con retryAfterSec, reloj inyectable |
| AC-PC-26 | U1.5, U3.2, U4.2, U5, U8.2 | Códigos/status/títulos; ActionResult/Problem Details; detail/logs sin secretos; switch UI |
| AC-PC-27 | U0.1–U0.4, U9.2, U9.5 | Migración up/down/idempotente, schema regen, grants, CASCADE purga, `docs/ops/ticks.md` 4 funciones (E5) + `test:ops` verde, higiene schema |
| AC-PC-28 | U8.1–U8.6 | NAV_ITEMS/icono, estados, sin secretos DOM/RSC, labels/foco/Esc modal, WCAG AA, errores por código |
| AC-PC-29 | U2.2, U7.2, U5.5, U6.3, U9.3 | Cache hit sin query, QR 1 query cold+caché tag, historial 20/pág, solo INSERT job en TX |
| AC-PC-30 | U1.4, U5.3–U5.6, U7.4, U8.4, U9.2 | E3: verificación bytes al publicar/rollback solo `res.cloudinary.com` vía public_id validado, sin redirect, timeout/tope, PNG/JPEG + sha256; fallo `PAYMENT_QR_INVALID` sin publicar/audit/correo; CI fetch mockeado; nunca en render público |
| D1–D7 / E1–E7 | U0.2, U1, U2.3, U3.1, U5, U7, U8.4, U9.6 | Modos fixed/api + disponibilidad E1; máscara E2; verificación publicar E3; `ReauthAttemptStore` E4; drift ticks E5; sign-upload origin/main E6; paths E7; Google-only, QR Cloudinary-only, BOB base64, TxID futuro |
| Purga/FK obligatorio | U0.1, U0.3, U3.3 | ON DELETE CASCADE + test integración purga sesión >30d/proof + CASCADE; `docs/ops/ticks.md` E5 corregido |
| Objeciones §9 | P0.2, P0.3, U1.3, U5.3/U5.4, U9.6 | 1 y 2 resueltas por E1/E2; 3 (WebP vs PNG/JPEG) resuelta por Enmienda 2 (M2): QR solo `jpg`/`jpeg`/`png`; E6 quita bloqueo P0.3 |

## Checklist de cierre de cada unidad
- [ ] Código + tests de la unidad verdes; sin `any`/casts para silenciar typecheck; sin deps nuevas.
- [ ] Sin editar `spec.md` sellado; si se necesita enmienda, se lista y se pide al dev.
- [ ] Sin secreto en logs/errores/DOM/audit/jobs; `server-only` en descifradores.
- [ ] Sin `--no-verify`; sin comandos prohibidos; worktree confirmado antes de git; commit sin trailers IA.
- [ ] Si la suite modificó `db/schema.sql`, restaurado con `git show HEAD:db/schema.sql > db/schema.sql` (solo ese archivo) y reportado.

## Preguntas abiertas (heredadas de `design.md` §10; máximo 3)
1. **WebP vs PNG/JPEG (objeción 3, E3 vs AC-PC-16/D4) — RESUELTA (Enmienda 2, 2026-12-14):** el dev decidió retirar `webp` del allowlist de subida/adjuntado; AC-PC-15/16/D4/CHECK `format` quedan solo `jpg`/`jpeg`/`png` y `allowedFormats: "jpg,png"`. Re-sellado autorizado solo de `specs/pagos-config-admin`.
2. **Hardening de datos de `REAUTH_LOCKED` (E4):** confirmar que el límite persistente en Postgres (contador/bloqueo entre réplicas y reinicios) queda agendado para el próximo ciclo Hardening de datos con disparo multi‑réplica/reinicios, sin bloquear v1.
3. **Alcance de la verificación de bytes (E3):** confirmar que se acepta el fetch acotado solo a `https://res.cloudinary.com` (derivado de `public_id` validado, sin redirecciones, timeout ≤5 s, tope ≤5 MB) como única descarga saliente del servidor en el flujo admin de publicar/rollback, simulada en CI.
