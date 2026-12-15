# Design — `pagos-config-admin` (credenciales de pago + QR versionado)

- **Feature:** `pagos-config-admin`
- **Spec:** `specs/pagos-config-admin/spec.md` (sello `sha256:95c3cbe6a44d`)
- **Explore:** `specs/pagos-config-admin/explore.md`
- **Worktree / rama:** `/root/proyectos/playnex-enmienda-pagoscfg` · `spec/pagos-config-admin-enmienda` (base `832f40e`; enmienda 2026-12-14 sobre `spec/pagos-config-admin-design`)
- **Estado:** diseño técnico enmendado 2026-12-14 (E1–E7) para checkpoint del dev. NO se implementa `src/**` ni `tests/**` en este ciclo.
- **Riesgo:** ALTO (dinero, auth, secretos en reposo, migración con grants).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/constitution-fases.mdc e3160314

## 0. Decisiones del dev registradas (D1–D6)

| ID | Decisión | Impacto en el diseño | ¿Choca con AC sellado? |
|---|---|---|---|
| **D1** | Binance: modo por defecto **QR fijo con confirmación manual**. La API de Binance Pay convive pero queda **apagada por defecto** hasta verificar el bug `binanceQueryMatchesUsdExpectation` (fuera de alcance). | Registro de modos en código (`fixed_qr` default; `api` solo con flag explícito de entorno + credenciales completas). `startPaymentInTx` en `fixed_qr` no llama a la API: adjunta snapshot de la versión publicada del QR y crea el pago pendiente. Webhook/poll conservan lógica; solo cambia la fuente de credenciales. | **Resuelta por E1 (2026-12-14):** AC-PC-21 enmendado (fixed_qr con QR publicado+verificado; credenciales solo en api; sin QR ni credenciales `is_enabled=false`). |
| **D2** | Identificación del pedido en QR fijo: **fuera de v1**; el admin compara monto y hora **a mano**. Un spec posterior pedirá al cliente el **ID de la transacción**. | No se agrega columna de referencia ni matching automático. La UI de checkout muestra monto, hora/vencimiento y QR; la confirmación sigue siendo manual (patrón `adminConfirmQrBobPayment`, extendido por método si hace falta en el apply). Se deja anotado el gancho para TxID en spec futuro. | No: el spec lo dejaba como pregunta abierta; la decisión la cierra. |
| **D3** | Admin **solo-Google**: se acepta `PASSWORD_NOT_SET` (422) en v1. | `requestPaymentConfigReauth` devuelve `PASSWORD_NOT_SET` sin emitir proof ni incrementar bloqueo; la UI explica el flujo existente de `password-reset.ts`. Ningún endpoint alternativo saltea la re-auth. | No: coincide con AC-PC-10. |
| **D4** | Máscara: **primeros 4 caracteres** por defecto para distinguir campos; **configurable por tipo de campo**. Campos largos o de clave privada/PEM muestran solo `"configurada"` + **huella corta** (nunca caracteres del valor). | `CredentialFieldSchema.mask: MaskPolicy`; política default `{ kind: "prefix", visibleChars: 4, side: "first" }`; política `{ kind: "opaque" }` para clave privada/PEM y valores largos. | **Resuelta por E2 (2026-12-14):** AC-PC-05/12 enmendados; `maskedHint` y `audit_log` con el mismo contrato (primeros 4 / configurable / opaque). |
| **D5** | QR de pago: **SOLO Cloudinary, jamás URL externa**. Usa el componible compartido `ImageField` de `spec/admin-image-field` en `mode="cloudinary-only"`. | `PaymentQrUpload` usa `ImageField` (interfaz leída de `../playnex-spec-imagefield/specs/admin-image-field/design.md`: `mode`, `value`, `onChange`, `constraints`, `signUpload`, `requireAlt=false`), con `constraints.allowedFormats: ["jpg","png"]` (Enmienda 2: sin WebP). El servidor revalida con `validateImageReference`/`validateUploadedImage` y con el validador propio de QR; nunca acepta `kind:"external"` ni descarga URLs del usuario. | No: AC-PC-15/16/19 ya exigen Cloudinary; se agrega `cloudinary-only` como endurecimiento. |
| **D6** | QR de Bolivia: el banco devolverá QR **base64 por pedido**; sigue siendo **esqueleto**. Restricción para el adaptador futuro: base64 solo se renderiza si es **PNG o JPEG válido por firma de bytes** y **tamaño acotado**, vía `<img>`, **nunca `innerHTML`**. | No se implementa adapter ni se agregan `field_key` `bank_*`. El contrato futuro se documenta en §1.12 y en la ranura vacía `bank_api` del esquema. | No: AC-PC-20 prohíbe inventar campos; se anticipa la restricción del adapter futuro. |

## Decisiones 2026-12-14 (E1–E7)

> Registro de las decisiones del dev que originan la enmienda del spec `f77d437a04ce`. El spec se enmendó y re-selló solo en los ACs/scope afectados; design y tasks quedan sincronizados (sin sellar).

| ID | Decisión del dev | Impacto en el diseño | Reflejo en spec/ACs/tasks |
|---|---|---|---|
| **E1** | **AC-PC-21 (disponibilidad):** en modo `fixed_qr` el método está disponible si existe una versión de QR publicada **y verificada**; las credenciales solo se exigen en modo `api`. Sin QR ni credenciales, `is_enabled=false`. Mantener checkout fail-closed. | §1.3/§1.9/§4.5: disponibilidad por modo; `fixed_qr` no lee credenciales; `startPaymentInTx` falla cerrado si falta QR publicado/verificado o credenciales en api. | AC-PC-21 reescrito (matriz modos×QR×credenciales); D6; U2.3/U2.4/U7.1/U7.4. |
| **E2** | **AC-PC-05 y AC-PC-12 (máscara):** primeros 4 caracteres por defecto, configurable por tipo de campo; campos largos y PEM/clave privada muestran solo `"configurada"` y una huella corta. Contrato de `maskedHint` y `audit_log` alineado. | §1.10: `DEFAULT_MASK_POLICY.side="first"`, `visibleChars=4`; `opaque` para largos/PEM con salida acotada (si el valor es más corto que la huella, fallback bullets); mismo helper para DTO y `audit_log`. | AC-PC-05 y AC-PC-12 reescritos; D2/D4; U1.3/U4.1–U4.3/U6.3 tests de máscara/auditoría. |
| **E3** | **Verificación del QR al publicar una versión:** el servidor puede descargar la imagen SOLO desde `https://res.cloudinary.com`, con URL derivada de un `public_id` ya validado (nunca de entrada libre), sin seguir redirecciones, timeout corto y tope de tamaño acotado; comprueba firma de bytes PNG o JPEG y calcula `sha256`. Si falla o no es PNG/JPEG, no se publica y el admin ve un mensaje claro. Nunca en el camino de render público. En CI se simula. | §1.7/§1.7.1/§4.4/§6: adjuntar crea borrador sin fetch; publicar/rollback verifica bytes con fetch acotado (host fijo, sin redirect, timeout ≤5 s, tope ≤5 MB, stream cortado, firma PNG/JPEG, `sha256` coincide); fallo → `PAYMENT_QR_INVALID` 422, sin publicar/audit/correo; mock de fetch en CI. **Objeción 3 resuelta por Enmienda 2 (2026-12-14):** el QR de pago admite SOLO `jpg`/`jpeg`/`png`; `webp` retirado de AC-PC-16/D4/CHECK `format`/`allowedFormats`/`ImageField` constraints. | **AC-PC-30 nuevo**; AC-PC-15/16/D4/CHECK `format` enmendados (M2); U1.4/U5.1/U5.2/U5.3/U5.4/U5.6/U8.4; tests con fetch simulado. |
| **E4** | **`REAUTH_LOCKED`:** contador en memoria en v1, detrás de una interfaz que permita reemplazarlo por el límite persistente en Postgres del futuro ciclo Hardening de datos. Deuda con condición (multi-réplica o reinicios). | §1.5/§8: interfaz `ReauthAttemptStore` (implementación en memoria v1 con reloj inyectable; adapter Postgres diferido a Hardening de datos); no bloquea single instance. | AC-PC-09 (párrafo E4), D3 y deuda técnica declarada; U3.1/U3.2/U9.6. |
| **E5** | **`docs/ops/ticks.md`** documenta 3 funciones de purga y el código (`src/lib/db/purge.ts`) ejecuta 4: corregir el drift entra en el apply como cambio solo de documentación; agregar ruta a "Paths en scope". | §1.11/§2/§8: la corrección doc-only (3 → 4: `purge_expired_sessions`, `purge_expired_user_tokens`, `purge_refund_guest_contact`, `purge_webhook_events`) es tarea obligatoria U0.2; sin cambios de lógica de ticks. | `docs/ops/ticks.md` agregado a Paths en scope; AC-PC-27 (drift corregido + `test:ops` verde); Must #13; tests y U0.2/U9.5/U9.6. |
| **E6** | **Precondición P0.3:** `src/lib/cloudinary/sign-upload.ts` YA está en `origin/main` (verificado con `git show origin/main`). Quitar el bloqueo; dejar como tarea ampliar su allowlist con `"payments"`; mantener la ruta en alcance SOLO para ese cambio. | §1.7.1/§3: se elimina dependencia de merge de `feat/paginas-html`; el apply solo modifica `ALLOWED_FOLDER_SUFFIXES` (aditivo `"payments"`) y agrega test; sin cambios de HMAC/params. | Depende de/warning/specs selladas/Pedido incompleto actualizados; AC-PC-15; `src/lib/cloudinary/sign-upload.ts` en Paths en scope solo para allowlist; P0.3 resuelto, U5.1. |
| **E7** | Revisar que el resto de enmiendas de paths propuestas en `design.md` §3 estén todas en "Paths en scope" del spec (globs con al menos 2 segmentos literales). | §3: se corrige la ruta real `src/features/checkout/components/order-access-panel.tsx` y se listan todas las enmiendas; todas quedaron en el spec. | Paths en scope agrega: `src/lib/email/payment-config-alert-contract.ts`, `src/lib/email/defaults.ts`, `src/lib/email/events.ts`, `src/lib/log/security-event.ts`, `src/lib/session/**`, `src/app/api/webhooks/binance-pay/route.ts`, `src/app/(shop)/checkout/pago/[token]/qr/page.tsx`, `src/features/checkout/components/order-access-panel.tsx`, `src/components/admin/image-field/**`, `docs/ops/ticks.md` (más `src/lib/cloudinary/sign-upload.ts` ya presente). P0.6 actualizado. |
| **M2** | **Enmienda 2 (2026-12-14, decisión del dev):** el QR de pago admite **SOLO `jpg`/`jpeg`/`png`**; se elimina `webp`. Re-sellado autorizado solo de `specs/pagos-config-admin` (sello previo `95c3cbe6a44d`). | §1.7/§1.7.1/§2: `format ∈ {jpg,jpeg,png}`, CHECK `format IN ('jpg','jpeg','png')`, `allowedFormats: "jpg,png"` en firmador e `ImageField`; validación de adjuntado rechaza WebP con `PAYMENT_QR_INVALID`; AC-PC-30 sin cambios (firma PNG/JPEG + `sha256`). Objeción 3 resuelta (§9). | AC-PC-15 (`allowedFormats: "jpg,png"`), AC-PC-16 (solo `jpg`/`jpeg`/`png`), D4, CHECK `format`, tests de bordes; `spec.md` re-sellado; U1.4/U5.1/U5.2/U5.5/U5.6/U8.4/U9.6; tabla antes/después en el apply. |

## 1. Decisiones de arquitectura con trade‑offs

Criterio común: evaluar **acoplamiento**, **modos de fallo**, **reversibilidad** y **mantenimiento a 2 años**.

### 1.1 Cifrado y rotación del keyring

**Estado actual verificado:** `src/lib/crypto/data-keyring.ts` es el único loader de `PLAYNEX_DATA_KEYRING` y `scripts/keyring-blob.mjs` define el blob `versión|nonce|ct|tag` AES‑256‑GCM. `src/features/admin/infra/crypto.ts` y `src/features/entrega/infra/keyring.ts` ya encapsulan el uso.

**Decisión:**
- Nuevo wrapper `src/lib/crypto/payment-secret.ts` (`import "server-only"`) que reutiliza `loadDataKeyring`/`encodeKeyringBlob`/`decodeKeyringBlob`. **No** se crea otro lector de `PLAYNEX_DATA_KEYRING` ni criptografía nueva.
- Formato de `value_enc`: blob AES‑256‑GCM sin cambios (compatible con `keyring-blob.mjs`), con **AAD contextual** `payment_method_credentials:v1:<method_code>:<field_key>` cuando el helper existente lo permita; si el helper actual no soporta AAD, se conserva el blob estándar y el binding de método/campo se hace por la columna/FILA + allowlist (no se inventa formato).
- `sealPaymentSecret(plaintext, ctx)` y `openPaymentSecret(blob, ctx)` devuelven `{ ok: true, value }` o error tipado (`CONFIG_MISSING` si no hay keyring, `KEYRING_INVALID` si está corrupto). Nunca lanzan un mensaje con el valor.
- **Rotación:** `PLAYNEX_DATA_KEYRING` ya es un keyring de claves por versión (el blob incluye versión). Este diseño **no** agrega re‑cifrado masivo ni comando de rotación en v1: la rotación existente de la keyring mantiene claves viejas hasta re‑cifrar. Deuda explícita: un job/admin de re‑cifrado `reencrypt` por lotes idempotente se evaluará cuando exista operación de retiro de clave vieja (hoy el keyring debe conservar la clave de la versión usada). Para permitir agregar ese comando sin tocar columnas/DTOs, `payment_secret.ts` expone `reencryptPaymentSecret(blob, ctx)` y las filas guardan versión dentro del blob. La rotación de **credenciales de pago** (no de la clave) es el flujo de guardado normal: cada escritura genera nonce nuevo y `version = version + 1`.
- **Modos de fallo:** sin keyring o corrupto, guardar → `CONFIG_MISSING`/`KEYRING_INVALID` (acción/route lo mapean a `PAYMENT_CONFIG_UNAVAILABLE`), cero escritura/audit/correo; leer credenciales para pagos → falla cerrado `PAYMENT_METHOD_DISABLED`/`PAYMENT_CONFIG_UNAVAILABLE`, sin fallback a `BINANCE_PAY_*` si la DB tenía filas.
- **Reversibilidad:** el blob es opaco para la DB; cambiar el wrapper o el AAD antes de producción es local; después, cualquier cambio de formato requiere migración/dual‑read y queda como deuda controlada.
- **Mantenimiento 2 años:** un solo módulo criptográfico de pagos y un solo loader de entorno; test estático `rg "process\.env\.PLAYNEX_DATA_KEYRING" src/` solo en `src/lib/crypto/data-keyring.ts`.

### 1.2 Caché e invalidación de credenciales (multi‑réplica)

**Problema:** cada request de checkout puede leer 5 credenciales descifradas; con réplicas múltiples, una caché en memoria por proceso no se invalida entre réplicas.

**Alternativas:**
1. **Sin caché**: simple y siempre fresco; acopla checkout a 5 queries + descifrado por request; viola presupuesto AC-PC-29 (cache hit sin query) y agrega latencia a pago.
2. **Caché en memoria por proceso con TTL ≤ 30 s + invalidación local tras mutación**: cero infraestructura nueva, hit sin query; entre réplicas la otra instancia ve el cambio en ≤30 s. Es lo que permite el AC-PC-07 (“misma instancia”) y AC-PC-29 (TTL ≤ 30 s). Acepta ventana de hasta 30 s en otras réplicas.
3. **Caché en DB/Redis compartida**: invalidación inmediata global, pero el repo no tiene Redis y agregar infraestructura rompe anti‑sobreingeniería y presupuesto de deploy; además hoy despliega una sola instancia Next/Dokploy (asumido en `project.mdc` self-hosted).

**Decisión:** opción 2, con contrato abstraído para migrar a opción 3 si el despliegue pasa a multi‑réplica activa.
- Módulo `src/features/payments/application/payment-credentials-cache.ts` (server-only, sin serializar a cliente): `Map<methodCode, { value: ResolvedCredentials; expiresAt: number; invalidatedAt: number }>` con `Clock` inyectable (`now()`), TTL `30_000 ms` configurable.
- Clave por `method_code` (no por campo) evita estados mixtos al leer el juego; se cachea el resultado **resuelto** `{ source: "database"|"environment"|"missing"|"unavailable", values?, error? }` **solo en memoria del servidor**, nunca `value_enc` ni DTO.
- API: `getCachedPaymentCredentials(methodCode, deps)` / `invalidatePaymentCredentials(methodCode)` / `clearPaymentCredentialsCache()` (tests). Dependencias inyectables: `db`, `env`, `keyring`, `clock`.
- Invalidación: tras `COMMIT` exitoso de guardar credencial se llama `invalidatePaymentCredentials(methodCode)`. Si el proceso de invalidación fallara (imposible en memoria), se registra log sin secretos y el TTL acota la ventana.
- **Multi‑réplica:** se documenta ventana máxima de 30 s en instancias no mutadoras; al mutar, la respuesta admin devuelve `source` nuevo y el frontend/revalidación de ruta fuerza `no-store`. Si en el futuro hay réplicas activas, se cambia el backend del caché a una tabla con `LISTEN/NOTIFY`/Redis sin cambiar call sites (interfaz `PaymentCredentialsCache`).
- **Fallos:** si la lectura DB/descifrado falla, **no** se cachea un valor degradado; se devuelve `unavailable` fail‑closed y se registra sin secreto. Si la lectura es `missing` con env incompleto, se cachea `missing` (no hay nada que descifrar) por TTL corto.
- **Reversibilidad:** apagar caché = TTL 0/flag; misma interfaz.
- **Mantenimiento 2 años:** un módulo, tests con reloj inyectable (cache hit, TTL, invalidación), sin estado global de negocio cacheado en cliente.

### 1.3 Qué hace el checkout si falta una credencial (fail‑closed)

**Decisión por modo de `binance_pay` (E1, AC-PC-21 enmendado):**
- **Modo `fixed_qr` (default D1):** no requiere credenciales de API para mostrar el QR. Requiere: método en registro, **versión `published` vigente y verificada (AC-PC-30)** de QR y asset Cloudinary en configuración válida. Si falta cualquiera → `startPaymentInTx` devuelve `PAYMENT_METHOD_DISABLED` (sin crear pago ni imagen rota). Las credenciales no se exigen en este modo; la fuente (`database`/`environment`/`missing`) se muestra solo en admin y sirve para el modo API.
- **Modo `api` (apagado por defecto; flag explícito + verificación futura):** requiere juego completo de 5 credenciales **resueltas** (DB si completo y descifra; si no, env en transición; si DB tiene filas pero keyring falla → falla cerrado, sin fallback a env) y `binance_pay.is_enabled` coherente. Falta/incompleto → `PAYMENT_METHOD_DISABLED`. Keyring roto con DB poblada → `PAYMENT_METHOD_DISABLED` (AC-PC-03). Sin QR ni credenciales → `is_enabled=false` (fail-closed).
- **Mensaje al cliente/usuario:** en la API de checkout el error es el código de dominio existente `PAYMENT_METHOD_DISABLED` (o `PAYMENT_CONFIG_UNAVAILABLE` si aplica); el texto visible sale del catálogo de errores existente, **nunca** del detalle interno, nombres de env, keyring, field keys ni SQL. No se muestra “falta api_secret” al comprador.
- **Reversibilidad/operación:** al subir/publicar QR el método pasa a pagable en modo fixed; si se despublica/archiva (no hay acción de despublicar en v1, solo rollback/publicación) el fail‑closed sigue garantizado por la ausencia de versión `published`.
- **2 años:** el principio “configuración incompleta = método no pagable” evita pagos a destinos vacíos; el modo API queda explícitamente detrás de flag para no activar el bug conocido.

### 1.4 Flujo y ventana de re‑autenticación

**Modelo:** `admin_reauth_proofs` (`id uuid`, `user_id`, `session_id`, `scope`, `expires_at`, `consumed_at`). `SessionDTO` actual no trae `sessionId`; se extiende la lectura de sesión server‑side para exponer `sessionId` en el contexto de auth (sin cambiar cookies ni el contrato público del cliente). Si el repo no puede exponer `session_id` sin tocar la cookie, el proof se ata al hash de cookie/sesión activa validado contra `sessions` en el request; el diseño prefiere exponer `sessionId` desde la resolución de sesión existente (`src/lib/session/`), porque la DB ya lo tiene.

**Flujo:**
1. Admin abre modal de re‑auth en `/admin/configuracion/pagos`.
2. `POST`/Server Action `requestPaymentConfigReauth({ password, scope })` (admin-only):
   - Orden: sesión → rol admin (eventos `authn_missing`/`authz_denied` existentes) → rate limit de acción (`10/15 min` por usuario + IP) → validar input Zod estricto (`password` string 1..200, `scope` allowlist) → lockout por `(user_id, session_id, action)`.
   - `users.password_hash IS NULL` → `PASSWORD_NOT_SET` (422), sin proof, sin contar intento de contraseña.
   - `verifyPassword` (Argon2id existente `src/lib/auth/password.ts`). Correcta → inserta proof con `expires_at = now + TTL` (default 300 s, configurable ≤300 s; test borde 299/301 con reloj inyectable), `scope` (`payment_credential:write` / `payment_qr:upload` / `payment_qr:publish` / `payment_qr:rollback`), `session_id`, `user_id`; limpia contador de intentos de la ventana? No: el contador cuenta fallos; éxito no resetea la ventana de fallos (evita bypass por alternancia), pero sí devuelve `proofId` y `expiresAt`. Log de seguridad `admin.reauth_granted` (solo userId/action/ip/at, sin contraseña).
   - Incorrecta → `REAUTH_FAILED` (403), `INVALID_CREDENTIALS`? El spec pide `REAUTH_FAILED`; se registra evento `admin.reauth_failed` (extensión de `SecurityEvent` en `src/lib/log/security-event.ts`), incrementa contador. Si agota 5 fallos en 15 min → `REAUTH_LOCKED` (429 + `retryAfterSec`), incluso con contraseña correcta durante 15 min; bloqueo por `(userId, sessionId)` no permanente ni por email. La UI deshabilita y muestra cuenta regresiva.
3. Toda mutación (`guardar credencial`, `firmar subida`, `adjuntar versión`, `publicar`, `rollback`) recibe `reauthProofId` (string UUID, campo allowlist) además de sesión admin. **Firmar subida** también exige proof con scope `payment_qr:upload` (AC-PC-15/11: “proof de re-auth o proof específico de subida”).
4. En la **misma TX** de la mutación, primero authz/rate limit/validación Zod, luego `consumeReauthProof(client, { proofId, userId, sessionId, scope, now })`:
   ```sql
   UPDATE admin_reauth_proofs
      SET consumed_at = $1
    WHERE id = $2 AND user_id = $3 AND session_id = $4 AND scope = $5
      AND consumed_at IS NULL AND expires_at > $1 AND created_at <= $1
   RETURNING id
   ```
   - 0 filas: distinguir diagnóstico (mismo id/usuario/sesión/scope pero consumido/vencido → `REAUTH_EXPIRED`; inexistente/otro usuario/sesión/scope → `REAUTH_REQUIRED`) sin filtrar si el proof existe a otro usuario (mismo código `REAUTH_REQUIRED`). Si el proof falta en el body → `REAUTH_REQUIRED` (403) antes de tocar dominio (después de authz y validación de shape).
   - La concurrencia de dos requests con el mismo proof la resuelve el `UPDATE ... WHERE consumed_at IS NULL` + lock de fila: el segundo re‑evalúa el predicado tras el commit del primero y obtiene 0 filas → rollback sin efectos. Test de concurrencia real con dos conexiones.
5. Si la TX hace rollback por conflicto/validación/audit/support_email, el consumo también se revierte: el proof no queda quemado por un intento fallido. Documentar comportamiento; test de conflicto 409 sin audit/correo y proof no consumido (o consumido según decida el test; se fija no consumido por atomicidad).
6. Expiración: no se necesita job de limpieza: las pruebas viejas se eliminan por cascada al purgar sesiones (ver §1.11), y el predicado `expires_at > $1` las ignora.

**Trade‑offs:**
- Atar a `session_id` evita robo de proof entre sesiones; costo: no hay “remember reauth” entre pestañas, cada acción consume uno nuevo (requerido AC-PC-11). Reversible.
- Bloqueo por usuario+sesión evita DoS de cuenta por email desde otra sesión; un atacante con el mismo usuario+sesión ya comprometió la sesión. Documentado.
- Inyección de `clock` en todos los checks de tiempo para tests deterministas; sin `setTimeout`/esperas reales.

### 1.5 Límites de intentos y lockout

- **Intentos de contraseña (E4):** 5 fallos en ventana deslizante de 15 min por `(user_id, session_id)`. En v1 el contador/bloqueo de `REAUTH_LOCKED` vive **en memoria por proceso** detrás de una interfaz `ReauthAttemptStore` (con reloj inyectable) que permite reemplazarlo por un límite persistente en Postgres en el próximo ciclo Hardening de datos; deuda aceptada con condición de disparo (multi‑réplica o reinicios), no bloqueante en single instance. Al alcanzar 5 → `REAUTH_LOCKED` 429 con `retryAfterSec` (hasta fin de ventana) durante 15 min; comprobación de lockout **antes** de `verifyPassword` (incluso contraseña correcta rechaza).
- **Rate limit de la action de re‑auth:** 10 intentos/15 min por usuario + 10/15 min por IP (se suman al techo global admin 30/min existente). Excedido → `RATE_LIMITED` 429 `retryAfterSec` (AC-PC-25).
- **Rate limits por acción admin:** global 30/min existente + propios: firma de subida 10/min por actor, publicar/rollback 20/min por actor, guardar credencial/adjuntar 30/min (configurables en constantes). Orden: authz → rate limit → validación → proof → TX.
- **Por qué no lockout por email:** evita denegación de servicio de la cuenta admin desde otra sesión/IP; el lock por sesión acota fuerza bruta sin bloquear al dueño legítimo en otra sesión. Se registra `admin.reauth_failed` y `rate_limited` (eventos de seguridad existentes/extendidos).

### 1.6 Correo de aviso, plantilla y outbox

**Decisión:** reutilizar el outbox existente `jobs` (`queue='email'`) y `runEmailTick`, sin SMTP en la TX.
- Nueva constante/evento `seguridad.payment_config_changed` en `EMAIL_EVENT_IDS` (`src/lib/email/types.ts`/`events.ts`), ruteado en `EMAIL_TICK_JOB_TYPES` (`src/features/checkout/lib/email/email-tick.ts`).
- **Productor:** dentro de la **misma TX** de cada mutación, después de `audit_log` (id devuelto): resolver/verificar `store_settings.support_email` vigente (`SELECT support_email FROM store_settings WHERE id = true` o tabla existente; si null/blank → `PAYMENT_ALERT_NOT_CONFIGURED` 503 y rollback total). Insertar `jobs`:
  - `queue='email'`, `type='seguridad.payment_config_changed'`, `dedup_key = 'security.payment_config_changed:' || auditLogId`, `run_at`/`created_at` con `now` inyectado si el repo lo permite, `attempts=0`.
  - `payload` allowlist sin secretos: `{ methodCode, entityKind: "credential"|"qr", fieldKey?|version?, change: "created"|"updated"|"published"|"rollback", maskedHint?|sha256?, actorUserId, at, correlationId }`. **No** incluye `to`, valores, blobs ni `value_enc`.
  - Falta de `support_email` se valida **antes** de mutar (misma TX) para no dejar cambios sin aviso.
- **Consumidor (worker):** handler `sendPaymentConfigAlert` en `src/features/checkout/lib/email/payment-config-alert-email.ts` (patrón de handlers existentes) que:
  - Valida payload con Zod (contrato compartido con productor, ver abajo).
  - Resuelve destinatario `support_email` vigente en el momento del envío (si desapareció, el job falla reintentable/dead con error tipado sin dato sensible; no se inventa destinatario). Alternativa: persistir `to` no; se sigue AC-PC-13 sin PII extra en el job.
  - Renderiza plantilla default de código (`src/lib/email/defaults.ts`) o `email_templates` activa (misma maquinaria existente) `seguridad.payment_config_changed`, variables: `methodLabel`, `entityKind`, `fieldLabel`/`version`, `change`, `maskedHint`/`sha256Short`, `actorLabel` (nombre/email admin existente, sin secretos), `at`, `supportUrl`. El cuerpo nunca incluye valor de credencial ni blob.
  - Envía por puerto de correo existente. Fallo SMTP → job reintentable (`attempts` incrementado por el tick), **no** re‑ejecuta la mutación.
- **Contrato productor↔consumidor:** archivo compartido sin dependencias de feature (regla `compartido-no-importa-features`): `src/lib/email/payment-config-alert-contract.ts` (nueva ruta; amend path list) con `paymentConfigAlertPayloadSchema` (Zod) y tipos derivados + función de variables desde payload. Lo importan productor (admin/application) y consumidor (checkout email). Test de contrato: payload del productor valida contra el schema y las variables no contienen secretos.
- **Plantilla:** nueva key/event type `seguridad.payment_config_changed`; la migración amplía el `CHECK` de `email_templates.event_type` con cuidado de datos existentes (§1.8). Default de código + override por `email_templates` si activa. `reason`/subject en español, tono operativo, incluye `correlationId`/fecha; aclara “si no reconocés este cambio, revisá accesos admin”.
- **Fail‑closed sin support_email:** mutación rechazada (`PAYMENT_ALERT_NOT_CONFIGURED` 503) sin escritura/audit/proof consumido (rollback).
- **Trade‑offs:** outbox agrega 1 INSERT a la TX (permitido AC-PC-29 “no agregan queries sincrónicas... solo el INSERT del job”); entrega eventual (si SMTP falla, el cambio ya está aplicado y auditado, con reintentos); no bloquea el checkout. Mantenimiento: un solo handler y contrato Zod.

### 1.7 Versionado y rollback del QR

**Tabla `payment_qr_versions`:** una fila por versión inmutable de asset; estados `draft → published → archived`; `published_at`/`archived_at`/`published_by`; `created_by`; `sha256 bytea`; `public_id`; `format`; `width/height/bytes`. Sin `DELETE` grant ni borrado de assets en v1. `uq_payment_qr_one_published (method_code) WHERE status='published'` garantiza ≤1 publicada.
- **Adjuntar (draft):** validar firmado previo (`reauthProofId` scope upload); validar metadatos (`format`, `bytes`, `width/height/public_id` allowlist, `sha256` declarado) según `qr-image-validation.ts`; **sin descarga de red en el adjuntado** (sin SSRF). Crea `draft` con `public_id/format/width/height/bytes/sha256`; no visible en checkout. La subida la hace el navegador con firma HMAC; el servidor no recibe el archivo.
- **Estado inicial:** `draft`, `version = max(version)+1` por método calculado en TX con unique `(method_code, version)`; conflicto de carrera → `PAYMENT_CONFIG_CONFLICT` (409). No visible en checkout.
- **Preview admin-only:** ruta/página admin `no-store`/`noindex`; construye URL determinística desde `public_id` + `version` con `cloudName` validado; 401 sin sesión, 403 no admin (o 404 uniforme si se prefiere no filtrar existencia; AC permite 403/404 uniforme). Versión de otro método → 404 `PAYMENT_QR_NOT_FOUND`.
- **Publicar (proof scope publish, E3/AC-PC-30):** antes de confirmar la transición (y antes de escribir audit/correo), ejecutar la **verificación de bytes del asset** (§1.7.1): descarga acotada solo desde `https://res.cloudinary.com` con URL derivada del `public_id` ya validado (nunca URL/host del cliente), sin seguir redirecciones, timeout ≤5 s, tope ≤5 MB con corte de stream; exige firma PNG o JPEG y que el `sha256` calculado coincida con el declarado/guardado para la versión. Si falla red/timeout/tope/redirección/formato no PNG-JPEG/`sha256` distinto → no se publica: `PAYMENT_QR_INVALID` (422) con mensaje claro por `code` y `correlationId`, la versión sigue `draft` (o `archived` en rollback), sin audit de publicación ni job de correo; el proof de re-auth no se consume si falla la verificación previa (o se rollea la TX). Si pasa: en TX: lock lógico por método (advisory lock o `SELECT ... FOR UPDATE` sobre filas del método / unique index) → verificar `expectedVersion` (versión vigente esperada) → archivar la `published` actual (`status='archived', archived_at=now`) → actualizar la `draft` elegida a `published` (`published_by`, `published_at`). Si dos publican concurrente: unique partial index hace que una gane; la otra debe capturar `23505`/0 filas y devolver `PAYMENT_CONFIG_CONFLICT` 409 sin audit/correo (o idempotente si misma versión; se prefiere 409 explícito para conflicto de dos versiones distintas). Auditoría `payments.qr.publish` + job de aviso en la misma TX. `is_enabled` del método se mantiene coherente: si modo fixed y hay published verificado, habilitado (E1).
- **Rollback (proof scope rollback, E3/AC-PC-30):** solo a versión `archived` (o cualquier versión existente permitida; AC dice `archived`); re-verifica bytes del asset con la misma regla AC-PC-30 antes de crear la versión publicada (si falla → `PAYMENT_QR_INVALID` 422, sin nueva fila/audit/correo). En TX: crea **nueva fila** `version=max+1`, mismo `public_id/format/width/height/bytes/sha256`, `status='published'`, archiva la vigente, `change='rollback'` en audit/job (`payments.qr.rollback`), con `expectedVersion` (si no coincide → 409 sin escritura). No se reutiliza id viejo; historial crece.
- **La verificación de bytes nunca corre en el render público/checkout:** checkout solo lee la versión `published` ya verificada y arma su URL determinística; no descarga ni valida bytes en request de usuario.
- **Historial:** consulta paginada server‑side 20/página (`version DESC`, cursor `version` o keyset `(created_at,id)`), DTO allowlist: `version,status,createdAt,publishedAt,archivedAt,createdByLabel,publishedByLabel,sha256Hex,format,width,height,bytes`. Nunca `value_enc` (no aplica) ni URL externa.
- **Checkout:** obtiene la versión `published` vigente del método declarado QR estático (`payment_method_registry` allowlist `binance_pay`); URL determinística `https://res.cloudinary.com/<cloudName>/image/upload/f_auto,q_auto/v<version>/<public_id>.<format>` (o helper equivalente compartido) inyectada como `src` de `<img>`; sin `innerHTML`. Caché de la versión vigente: tag de checkout/pagos invalidado al publicar/rollback; TTL corto como respaldo; **1 query cold** por request.
- **Snapshot por pago:** al iniciar pago fixed QR se guarda en `payments.raw_confirmation` (jsonb existente, cambio permitido sin migración) `{ mode:"fixed_qr", qrVersionId, version, publicId, format, sha256 }` para que el pago muestre la versión fijada aunque se publique otra después? AC-PC-19 dice “la siguiente carga del checkout muestra la nueva imagen” para el método; el pago en curso puede seguir mostrando la versión fijada por el pedido (no cambia destino en caliente) o la vigente. Se elige: **pedido en curso muestra la versión fijada** (snapshot) y una nueva carga de checkout/retry usa la vigente; así un rollback no cambia el QR de un pedido ya iniciado sin auditoría. Documentar y testear.
- **Reversibilidad:** publicar/rollback son reversibles por nueva versión; nunca se borran assets. Down de migración solo para rollback de deploy, no operación de negocio.

#### 1.7.1 Validación de la imagen y verificación de bytes al publicar (E3)
- `src/features/payments/domain/qr-image-validation.ts` puro/isomorfo: valida `format ∈ {jpg,jpeg,png}` (Enmienda 2: SOLO estos; `webp` y cualquier otro se rechazan con `PAYMENT_QR_INVALID`; Objeción 3 resuelta §9), `bytes ≤ 5_242_880`, `width,height ∈ [256,4096]`, `width*height ≤ 16_777_216`, `public_id` sin `..`, sin `/` inicial, debe iniciar por `${uploadFolder}/payments/` (leído de config Cloudinary, validado), `sha256` hex 64.
- Firmas de bytes para la **verificación al publicar (AC-PC-30):** PNG `89 50 4E 47 0D 0A 1A 0A` o JPEG `FF D8 FF`; parsers de dimensiones puros; `webp` ya no se admite en metadatos de adjuntado (Enmienda 2) y la publicación también lo rechaza con `PAYMENT_QR_INVALID` si llegara a colarse (defensa en profundidad).
- Fetch acotado de verificación **solo al publicar/rollback** (nunca en checkout): host fijo `https://res.cloudinary.com` derivado del `cloudName` configurado + `public_id` ya validado; jamás URL/host del body; `redirect: "error"` (3xx rechazado); timeout ≤5 s (`AbortSignal.timeout`/AbortController); tope ≤5 MB cortando la lectura del stream; devuelve `{ bytes, sha256, signature: "png"|"jpeg"|null }`; fallo de red/timeout/tope/redirección/firma inválida/`sha256` distinto → `PAYMENT_QR_INVALID` 422 fail-closed sin publicar ni escribir audit/correo. En CI se simula con fetch/stream mockeados (sin red real): PNG/JPEG OK, WebP/HTML/SVG/redirección/timeout/tope/host distinto/`sha256` distinto rechazados.
- `ImageField` (D5) en `mode="cloudinary-only"`, `requireAlt={false}` (el QR no necesita alt de imagen? por accesibilidad se puede usar `alt` descriptivo/decorativo; se elige `requireAlt={false}` y alt fijo “QR de pago de <método>” en preview; `onChange` guarda `{ value }` en estado local; al confirmar “Adjuntar versión” envía `publicId` + metadatos y el servidor revalida). `signUpload` llama a la Server Action `signPaymentQrUpload` (admin+proof+rate limit) que usa `signCloudinaryUpload({ folderSuffix: "payments", allowedFormats: "jpg,png", maxFileSize: 5_242_880 })` y `constraints.allowedFormats: ["jpg","png"]` en `ImageField` (Enmienda 2: sin WebP); requiere ampliar solo la allowlist del firmador compartido con `"payments"` (el archivo `src/lib/cloudinary/sign-upload.ts` **ya existe en `origin/main`**, E6; sin dependencia de merge de `paginas-html`, sin cambios de HMAC/params). Sin configuración Cloudinary → `IMAGE_UPLOAD_NOT_CONFIGURED` (503). La respuesta nunca incluye `apiSecret`.

### 1.8 Migración, CHECK de `email_templates` y grants

- Archivo `db/migrations/0029_payment_config_admin.sql` (Enmienda 2/apply: `0028` reservada para `tema-sitio` en paralelo; `0029` es la siguiente libre). Separada del código; idempotente (`CREATE TABLE IF NOT EXISTS`, `CREATE UNIQUE INDEX IF NOT EXISTS`, `DO $$` para constraints); reversible con `-- migrate:down`.
- Tablas nuevas: `payment_method_credentials`, `payment_qr_versions`, `admin_reauth_proofs` (ver SQL en §2); `payment_methods` no se modifica (modo en código/registro, `config jsonb` intacto) para no ampliar superficie de mass assignment.
- **CHECK `email_templates.event_type`:**
  1. Pre‑check en `DO`: contar filas con `event_type` que no esté en el set actual ni en el nuevo; si hay valores desconocidos, `RAISE EXCEPTION` con mensaje genérico (migración falla sin borrar/alterar datos).
  2. Si la constraint actual ya incluye `seguridad.payment_config_changed`, no‑op (idempotencia). Si no, `ALTER TABLE email_templates DROP CONSTRAINT IF EXISTS email_templates_event_type_check` y `ADD CONSTRAINT ... CHECK (event_type IN (<actuales>, 'seguridad.payment_config_changed'))`. Todo en la transacción de migración; tabla chica; bloqueo breve. Se conserva el rechazo de valores desconocidos.
  3. Down: solo restaura el CHECK anterior si no existen filas con el nuevo `event_type`; si existen, `RAISE EXCEPTION` (no borra datos) y el rollback operativo debe limpiar/ decidir manualmente. Documentado.
- **Grants:** rol de app: `SELECT/INSERT/UPDATE` en las 3 tablas; **sin `DELETE`** en `payment_method_credentials` ni `payment_qr_versions` (historial/credenciales no se borran desde app). `admin_reauth_proofs`: `SELECT/INSERT/UPDATE`; **sin `DELETE`** de negocio (la purga de sesiones por FK cascade la ejecuta `purge_expired_sessions()` con el rol de la función; revisar si la función es `SECURITY DEFINER` para que el cascade funcione aunque app no tenga DELETE; si no, otorgar DELETE solo en `admin_reauth_proofs` es aceptable? Decisión: `purge_expired_sessions()` es `SECURITY DEFINER`/owner y el CASCADE se ejecuta con privilegios del owner de la tabla, no requiere DELETE del app; confirmar en test de grants que app no puede `DELETE` directo sobre `admin_reauth_proofs` y que la purga funciona con el rol de migración). Documentar en `db/SCHEMA-NOTES.md`.
- **Append‑only:** `payment_qr_versions` no permite DELETE; se puede agregar trigger `forbid_delete`? El patrón existente `forbid_mutation` bloquea UPDATE/DELETE; aquí necesitamos UPDATE de status, así que no se aplica `forbid_mutation` a la tabla. Se protege con grants (sin DELETE) y reglas de transición en código; el historial no se modifica en columnas de asset (`public_id`, `sha256`, `version`, `created_by` inmutables: trigger `forbid_mutation` selectivo o CHECK? Se agrega trigger que solo permite UPDATE de `status`, `published_by`, `published_at`, `archived_at` y prohíbe cambios en el resto; test). `payment_method_credentials` permite UPDATE de valor/version/updated_by/updated_at, no DELETE.
- `db/schema.sql` regenerado con la herramienta del repo; `test:migrations`, `test:pg`, `test:pg-grants` verdes. Si una suite modifica los `schema.sql`, higiene con `git show HEAD:<ruta> > <ruta>`.
- **Riesgo de FKs:** `payment_methods(code)`, `users(id)`, `sessions(id)` existen; `admin_reauth_proofs.session_id REFERENCES sessions(id) ON DELETE CASCADE` (ver §1.11).

### 1.9 Transición desde `BINANCE_PAY_*` de entorno y modos Binance

- Hoy producción **no** tiene `BINANCE_PAY_*`; el primer juego se carga por admin o el método queda deshabilitado (comportamiento actual).
- Nuevo resolvedor server‑only `resolveBinancePayConfig(deps)`/`resolvePaymentMethodCredentials(methodCode, deps)` en `src/features/payments/application/resolve-payment-credentials.ts` (o `lib/binance-config.ts` adaptado), usado por `startPaymentInTx`, `binance-poll.ts` y webhook `src/app/api/webhooks/binance-pay/route.ts` (fuente de credenciales; ruta no estaba en scope original → enmienda propuesta, o se mantiene un wrapper que llame al resolvedor sin tocar lógica de rama):
  - Lee DB completa (5 filas `binance_pay`), descifra con keyring → `source: "database"`; ignora env aunque esté presente.
  - Faltan filas o incompleto → evalúa env legado `loadBinancePayConfig(env)`; si completo → `source: "environment"` (transición); si no → `source: "missing"`.
  - DB tenía filas (al menos una del juego) pero descifrado falla/keyring ausente → `source: "unavailable"` fail‑closed; **sin** fallback a env.
  - `is_enabled` de `binance_pay` (E1, AC-PC-21 enmendado): en modo **api**, true solo con juego completo de las 5 credenciales resuelto (DB/env); las credenciales **no se exigen** en modo `fixed_qr`. En modo **fixed_qr** (default D1), true cuando hay versión `published` vigente **verificada (AC-PC-30)** y Cloudinary configurado; sin QR → false. Sin QR ni credenciales → false/deshabilitado idéntico a hoy y `startPaymentInTx` falla cerrado (`PAYMENT_METHOD_DISABLED`).
- **Modo:** registro en código `src/features/payments/domain/method-registry.ts`: `binance_pay: { currency:"USDT", checkoutMode: "fixed_qr" (default) | "api", allowApiMode: false por defecto, fields: [...5], qrStatic: true }`. `api` solo se activa si flag de entorno explícito (`BINANCE_PAY_API_MODE="api"`) y en una verificación futura; con flag ausente/false rige `fixed_qr`. La UI admin muestra “API Binance Pay: apagada por defecto (no verificada)” y “Modo actual: QR fijo con confirmación manual”. El bug `binanceQueryMatchesUsdExpectation` no se toca; test fija el comportamiento.
- `startPaymentInTx` en `fixed_qr`: crea payment sin API (no llamar `createBinancePayClient`), adjunta snapshot QR; `provider_ref` puede quedar null; `raw_confirmation` snapshot; `startPayment` retorna `{ ok:true, providerRef: null }` o referencia local; el flujo de checkout para `binance_pay` debe enrutar a vista QR fija (`/checkout/pago/[token]/qr`) en vez de redirigir a `checkout_url`/pedido; `OrderAccessPanel`/`order-payment` deben tratar `fixedQr` como QR mostrable. `qr_bob` mantiene exactamente su comportamiento actual (`displayPayload`, confirmación manual, sin regresión).
- `loadBinancePayConfig` mantiene firma/comportamiento legacy para tests existentes (`tests/pagos/binance.contract.test.ts`); el resolvedor nuevo convive sin romper contrato.

### 1.10 Máscara de credenciales (E2 sobre AC-PC-05/12)

- Helper puro y único `src/features/payments/domain/credential-mask.ts`:
  ```ts
  export type MaskPolicy =
    | { kind: "prefix"; visibleChars: number; side: "first" | "last" }
    | { kind: "opaque" };
  export const DEFAULT_MASK_POLICY: MaskPolicy = { kind: "prefix", visibleChars: 4, side: "first" };
  export function maskCredential(value: string, policy: MaskPolicy = DEFAULT_MASK_POLICY): string
  ```
- Reglas:
  - `prefix`: si `value.length <= visibleChars` → `"•".repeat(value.length)` (nunca el valor completo; para vacío `""`). Si es mayor: conserva los primeros `visibleChars` (E2; default 4) y reemplaza el resto por `"•"` con longitud visible acotada (`maskedHint.length <= value.length`). No revela el resto. `maskedHint` nunca contiene el valor completo.
  - `opaque` (campos de clave privada/PEM y largos): solo `"configurada · huella <8hex>"` (`sha256(value)` primeros 8 hex, sin ningún carácter del valor). Para respetar siempre `maskedHint.length <= value.length` y no revelar caracteres, se aplica umbral estricto: `opaque` emite la huella solo si `value.length >= opaqueOutput.length` (p. ej. ≥ 32 chars) o si el valor es PEM (`-----BEGIN ...`); si el valor es más corto que la salida, fallback a `"•".repeat(value.length)`. **Nunca** caracteres del valor en modo opaque.
  - Largo/PEM: `CredentialFieldSchema` asigna `mask: { kind: "opaque" }` a `webhook_public_key` y `api_secret`; `api_key`, `merchant_id`, `base_url` usan `prefix` first 4 por defecto; la política se define **por tipo de campo** en el esquema (`CredentialFieldSchema.mask`), no en componentes ni columnas.
  - `audit_log` usa el mismo helper/política que el DTO: `before`/`after` guardan `{ configured, maskedHint }` (E2/AC-PC-12), nunca el valor completo ni el blob cifrado.
  - Property tests (fast‑check si ya está en devDependencies; si no, generador determinístico propio): para todo valor no vacío, `maskedHint` no contiene el valor completo y no supera su longitud; para `opaque`, no contiene ningún substring de longitud ≥ 4 del valor.
- DTO admin por campo: `{ fieldKey, label, configured, maskedHint, maskPolicyKind, updatedAt, updatedBy, source? }` (source a nivel método). Nunca valor ni `value_enc`.
- **E2 (2026-12-14):** AC-PC-05/12 enmendados: default `DEFAULT_MASK_POLICY = { kind: "prefix", visibleChars: 4, side: "first" }`, configurable por tipo de campo; `opaque` para largos/PEM con `"configurada"` + huella corta; contrato de `maskedHint` y `audit_log` alineado. El helper conserva soporte de `"last"` por si una política futura lo requiere.

### 1.11 PROBLEMA OBLIGATORIO: FK `admin_reauth_proofs → sessions(id)` y purga nocturna

**Hecho verificado:** `db/migrations/0002_sessions.sql` define `purge_expired_sessions()` que borra `sessions` vencidas hace >30 días. `admin_reauth_proofs` del spec tiene `session_id REFERENCES sessions(id)` sin `ON DELETE`. Si existe una prueba apuntando a una sesión vieja, el `DELETE` falla por FK y la purga nocturna devuelve error (500 en purge‑tick) todas las noches.

**Alternativas evaluadas:**

| Opción | Acoplamiento | Modos de fallo | Reversibilidad | Mantenimiento 2 años | Veredicto |
|---|---|---|---|---|---|
| **A. Sin FK en `session_id`** | Bajo: no rompe purga; pero integridad referencial se valida solo en código; borrar sesión deja proofs huérfanas. | Purga nunca falla; riesgo de proof huérfana si el código consume sin verificar sesión activa (debe validar sesión aparte). | Alta (quitar FK es easy). | Proofs huérfanas acumulan sin límite hasta que otro job las limpie; además se pierde garantía de que `session_id` existe. | No preferida. |
| **B. `ON DELETE CASCADE`** | Bajo: la prueba es un token efímero (TTL ≤300 s, un solo uso); cuando la sesión se purga a los 30 días, la prueba ya expiró hace ~30 días y no tiene valor de negocio/auditoría (el audit_log conserva el cambio). | La purga borra proofs colgadas automáticamente y nunca falla por FK. Si se borrara una sesión activa manualmente (no ocurre: solo purga >30 días), se pierden proofs de esa sesión (el usuario tendría que re‑autenticarse: fallo seguro). | Alta: quitar/agregar FK en migración aditiva; sin cambio de código de consumo. | Cero mantenimiento: la purga existente sigue igual; sin job extra. | **Elegida.** |
| **C. La purga elimina proofs vencidas antes en el mismo ciclo** | Medio: hay que modificar `purge_expired_sessions()` (función SQL existente de spec previo) o el runner (`purge.ts`) para ejecutar un DELETE de proofs antes de sesiones; orden y locks entre jobs; el spec de esta feature no incluye cambiar la función de purga. | Funciona si el orden es correcto; si alguien corre la purga de sesiones directo por SQL, vuelve a fallar. Más modos de fallo por coordinación y permisos DELETE sobre proofs. | Media: revertir toca función SQL existente y puede afectar retención. | Duplica lógica de retención en dos lugares (DB y runner); deuda si cambia TTL/ventana. | No preferida. |

**Decisión: opción B — `session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE`.**
- Justificación: las pruebas de re‑autenticación son **tokens efímeros de seguridad** (TTL ≤300 s, consumo único), no registros de negocio; el rastro de auditoría relevante vive en `audit_log` (permanente). Al purgar una sesión con >30 días, toda prueba asociada ya está vencida y no tiene utilidad; `CASCADE` elimina la dependencia oculta y mantiene la purga nocturna libre de violaciones de FK sin modificar `0002_sessions.sql` ni `src/lib/db/purge.ts`.
- **Defensa en profundidad:** el consumo igual verifica `user_id`, `session_id`, `scope`, `expires_at > now`, `consumed_at IS NULL` y que la sesión siga siendo la del request; el CASCADE no amplía privilegios.
- **Test que lo prueba (integración BD real):**
  1. Insertar usuario, sesión con `expires_at`/`created_at` >30 días atrás (datos de prueba controlados), insertar proof referenciando esa sesión con `expires_at` vencido.
  2. Ejecutar la función de purga (`SELECT purge_expired_sessions()` o el runner `runPurgeTick` con `PURGE_FUNCTIONS` real) en la BD de test.
  3. Asserts: la purga **completa sin error**, la sesión vieja desaparece, la proof asociada desaparece (conteo 0), y el `audit_log` (si había) permanece intacto; una proof de una sesión **no** vencida (>30 días no) permanece. Ejecutar dos veces (idempotencia).
  4. Test de grants: el rol app no puede `DELETE FROM payment_qr_versions` ni `payment_method_credentials`; la función de purga (owner) sí puede ejecutar el cascade aunque el app role no tenga DELETE directo (si la función corre como owner). Si el runner usa app role y falla por grant, se documenta/otorga solo lo necesario y se prueba con el rol real de test (`test:pg-grants`).
- **Gate documental drift (E5):** `docs/ops/ticks.md` describe el tick de purga con **3** funciones SQL, pero `src/lib/db/purge.ts` (`PURGE_FUNCTIONS`) ejecuta **4** (`purge_expired_sessions`, `purge_expired_user_tokens`, `purge_refund_guest_contact`, `purge_webhook_events`). Corregir el drift queda **dentro del alcance del apply como cambio solo de documentación** (ruta `docs/ops/ticks.md` agregada a "Paths en scope"; tarea U0.2) y `test:ops` debe quedar verde; no se toca lógica de ticks ni `purge.ts`. Dejar constancia en `tasks.md` y en el cierre.

### 1.12 QR de Bolivia (BOB) y restricción futura base64 (D6)

- Esquema `qr_bob` declara grupo `bank_api: { id:"bank_api", label:"API del banco", fields: [] }`; UI muestra “Pendiente de documentación del banco”; guardar `bank_*` → `PAYMENT_CREDENTIAL_INVALID` 422 sin escritura. No se agregan adapters, red al banco ni cambios a `ManualQrBobAdapter`/`adminConfirmQrBobPayment` (test de no regresión).
- **Restricción documentada para el adapter futuro (no implementada en v1):** el banco devolverá un QR en **base64 por pedido**. Cuando exista el adaptador:
  - Decodificar base64 estricto con límite de bytes (p. ej. ≤ 5 MB y validar tamaño antes de decodificar).
  - Validar **firma de bytes**: solo PNG (`89 50 4E 47 0D 0A 1A 0A`) o JPEG (`FF D8 FF`); rechazar SVG/HTML/otros.
  - Renderizar **solo** vía `<img src="data:image/png;base64,...">` o `<img src="data:image/jpeg;base64,...">` (o objeto URL derivado), con `alt` descriptivo; **nunca** `innerHTML`/`dangerouslySetInnerHTML`.
  - El QR dinámico BOB actual (`displayPayload` texto) no cambia; la ranura de credenciales queda vacía hasta documentación bancaria.

## 2. Modelo de datos y migración (`0029_payment_config_admin.sql`)

```sql
-- migrate:up
CREATE TABLE IF NOT EXISTS payment_method_credentials (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  method_code text NOT NULL REFERENCES payment_methods(code),
  field_key text NOT NULL CHECK (field_key ~ '^[a-z][a-z0-9_]{0,63}$'),
  value_enc bytea NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (method_code, field_key)
);

CREATE TABLE IF NOT EXISTS payment_qr_versions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  method_code text NOT NULL REFERENCES payment_methods(code),
  version integer NOT NULL CHECK (version >= 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  public_id text NOT NULL,
  format text NOT NULL CHECK (format IN ('jpg','jpeg','png')),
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

CREATE TABLE IF NOT EXISTS admin_reauth_proofs (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id uuid NOT NULL REFERENCES users(id),
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  scope text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS idx_admin_reauth_proofs_session
  ON admin_reauth_proofs (session_id);
CREATE INDEX IF NOT EXISTS idx_admin_reauth_proofs_user_session
  ON admin_reauth_proofs (user_id, session_id, expires_at);
```

- Restricciones de transición de status y campos inmutables de `payment_qr_versions`: trigger `forbid_mutation` selectivo (solo permite UPDATE de `status`, `published_by`, `published_at`, `archived_at`; prohíbe cambios en `id/method_code/version/public_id/format/width/height/bytes/sha256/created_by/created_at`; prohíbe DELETE) o política equivalente del repo. Se testea.
- Grants en el mismo archivo (o patrón de migración vigente): `GRANT SELECT, INSERT, UPDATE ON payment_method_credentials, payment_qr_versions, admin_reauth_proofs TO <app_role>` y `REVOKE DELETE`; confirmar nombre del rol en `test:pg-grants`.
- CHECK `email_templates.event_type`: bloque `DO` idempotente con pre‑check de datos y ampliación a `seguridad.payment_config_changed`; down condicional descrito en §1.8.
- Down: restaure CHECK solo sin filas nuevas; `DROP TABLE IF EXISTS admin_reauth_proofs, payment_qr_versions, payment_method_credentials` (en orden); `db/schema.sql` regenerado y `db/SCHEMA-NOTES.md` documenta tablas, grants, CASCADE y la corrección doc-only de ticks (E5).

## 3. Contratos de dominio y archivos (resumen)

- `src/features/payments/domain/payment-method-schema.ts`: `PAYMENT_METHOD_SCHEMAS` (allowlist `binance_pay` 5 campos 1:1 con env + `qr_bob` grupo `bank_api` vacío), validación de `field_key`/`method_code`, `PAYMENT_METHOD_MODES` / registry (`fixed_qr` default), validadores de valores (no vacío, longitud, sin controles; URL `base_url` https? validar según uso; no inventar host).
- `src/features/payments/domain/credential-mask.ts`: `MaskPolicy`, `DEFAULT_MASK_POLICY` (E2: prefix 4 `first`, configurable por tipo de campo), `maskCredential`, helpers de huella; mismo helper usado por DTO y `audit_log`.
- `src/features/payments/domain/qr-image-validation.ts`: validación de metadata (`jpg`/`jpeg`/`png`; `webp` rechazado por Enmienda 2), `public_id` allowlist, firmas de bytes PNG/JPEG para publicación (AC-PC-30), parsers de dimensiones, `sha256`; verificación de bytes vía fetch acotado en action admin de publicar/rollback (mock en CI).
- `src/features/payments/domain/payment-qr-errors.ts` (o codes en `src/lib/errors/codes.ts`): nuevos códigos con status/título y catálogo UI:
  `PAYMENT_CREDENTIAL_INVALID` (422), `PAYMENT_CONFIG_UNAVAILABLE` (503), `PAYMENT_CONFIG_CONFLICT` (409), `PAYMENT_QR_INVALID` (422), `PAYMENT_QR_NOT_FOUND` (404), `PAYMENT_ALERT_NOT_CONFIGURED` (503), `REAUTH_REQUIRED` (403), `REAUTH_EXPIRED` (403), `REAUTH_FAILED` (403), `REAUTH_LOCKED` (429), `IMAGE_UPLOAD_NOT_CONFIGURED` (503). Reutilizar `PASSWORD_NOT_SET` (422), `RATE_LIMITED` (429), `VALIDATION_FAILED` (422), `UNAUTHENTICATED`/`FORBIDDEN`, `CONFIG_MISSING`/`KEYRING_INVALID` internos. `detail` nunca con secretos; `correlationId` visible en 5xx.
- `src/lib/auth/reauth.ts`: `issueReauthProof`, `consumeReauthProof`, `REAUTH_TTL_MS=300_000`, `REAUTH_MAX_ATTEMPTS=5`, `REAUTH_WINDOW_MS=15*60_000`, `REAUTH_ACTION_LIMIT=10`; usa `verifyPassword` y `pg` client inyectado. Incluye/interfaz `ReauthAttemptStore` (E4: implementación en memoria por proceso en v1 con reloj inyectable; reemplazo persistente Postgres diferido a Hardening de datos).
- `src/features/admin/data/payment-config-repository.ts`: reads/writes SQL parametrizados: upsert credencial con `version`/`expectedVersion`, insert QR versión, publicar/archivar/rollback con locks, `audit_log` insert, `jobs` insert, `support_email` read; allowlists de columnas; sin `DELETE`.
- `src/features/admin/application/payment-config-*.ts`: casos de uso por acción (`getPaymentConfigView`, `savePaymentCredential`, `requestPaymentConfigReauth`, `signPaymentQrUpload`, `attachPaymentQrVersion`, `publishPaymentQrVersion`, `rollbackPaymentQrVersion`, `listPaymentQrVersions`, `servePaymentQrPreview`), orquestan authz/rate limit/Zod/proof/TX/audit/job/invalidación. Las mutaciones reutilizan `runAdminMutation` si el wrapper permite inyectar proof y TX propia; si no, un orquestador hermano con el mismo orden y eventos de seguridad (documentado en tasks; no duplicar reglas).
- `src/features/admin/actions/payment-config.ts`: Server Actions `"use server"`, `getSession` + `getIp`, devuelven `ActionResult` (`{ ok:true,data }` / `{ ok:false,error:{ code, correlationId, fields? } }`), nunca stack/secretos.
- `src/app/api/admin/payment-config/**`: Route Handlers (re-auth, preview QR) con `application/problem+json` RFC 9457 (`code`,`correlationId`), `no-store`/`noindex` en preview; authz admin.
- `src/features/admin/components/admin-payment-config*.tsx`, `admin-reauth-modal.tsx`: UI con tokens existentes, estados loading/vacío/error, `ImageField` en `cloudinary-only`, modal re-auth con foco atrapado/Esc, errores por código, sin prefills/reveal/copiar secretos. Entrada en `NAV_ITEMS`/sidebar con icono set real (`admin-nav-icons.tsx`).
- `src/lib/email/payment-config-alert-contract.ts` (nueva ruta, enmienda): schema Zod de payload/variables compartido.
- `src/features/checkout/lib/email/payment-config-alert-email.ts`: handler del job; registro en `email-tick.ts`/`EMAIL_EVENT_IDS`/`EMAIL_TICK_JOB_TYPES`; default template en `src/lib/email/defaults.ts`; `emails/` si el repo usa React Email para plantillas (seguir patrón existente; si defaults son strings, usar el patrón).
- `src/features/checkout/components/qr-code-display.tsx`/`qr-payment-view.tsx`/`src/app/(shop)/checkout/pago/[token]/qr/page.tsx`: soporte de QR estático por `src` de imagen determinística y snapshot; BOB sin regresión. `order-read.ts` DTO de payment expone `fixedQr` derivado server‑side (allowlist; nunca raw_confirmation completo). `order-payment.ts`/`order-access-panel.tsx` enrutan fixed QR a la vista QR.
- `src/features/payments/lib/start-payment.ts` + resolvedor de credenciales + caché; `binance-poll.ts` y `src/app/api/webhooks/binance-pay/route.ts` (enmienda de path) solo fuente de credenciales.
- `src/lib/cloudinary/sign-upload.ts` (**ya existe en `origin/main`**, E6; sin merge pendiente de `paginas-html`): el apply solo amplía `ALLOWED_FOLDER_SUFFIXES` con `"payments"` (aditivo; conserva `"content"`/`"home"`), mismo HMAC/params, sin `apiSecret` en respuesta.

**Enmiendas de paths para el apply (E7 — todas ya incluidas en "## Paths en scope" del spec, globs con ≥2 segmentos literales; se listan, no se aplican aquí):** `src/lib/email/payment-config-alert-contract.ts`, `src/lib/email/defaults.ts`, `src/lib/email/events.ts`, `src/lib/log/security-event.ts`, `src/lib/session/**` (exponer `sessionId`), `src/app/api/webhooks/binance-pay/route.ts`, `src/app/(shop)/checkout/pago/[token]/qr/page.tsx`, `src/features/checkout/components/order-access-panel.tsx` (ruta corregida), `docs/ops/ticks.md` (corrección doc-only autorizada, E5), `src/components/admin/image-field/**` (adopción; la crea la feature paralela), `src/lib/cloudinary/sign-upload.ts` (solo allowlist `"payments"`, E6).

## 4. Transacciones y flujos

### 4.1 Orden fijo de toda mutación admin (authz antes de validar)
`sesión → rol admin (eventos authn/authz) → rate limit (global + propio) → Zod strict allowlist (campos extra/attempts de fijar is_enabled/method_code/created_by/status final/actor/sha256 propio → VALIDATION_FAILED 422 o dominio) → require reauthProofId (REAUTH_REQUIRED 403 si falta) → BEGIN → consumeReauthProof (misma TX) → validaciones de dominio/conflicto → soporte email vigente → mutación → audit_log (`actor_type='user'`, actor, action, entity_type/id, ip saneada, before/after ofuscados) → INSERT job outbox → COMMIT → invalidar caché (credenciales/QR/tag) → respuesta DTO sin secretos`.
- Si cualquier paso dentro de la TX falla (audit trigger, job, soporte email, conflicto): ROLLBACK total; cero cambios, cero audit/correo, proof no consumido. `correlationId` nuevo por request; nunca se loguea `password`, `value`, `value_enc` ni `apiSecret`.

### 4.2 Guardar credencial
- Input Zod estricto: `{ methodCode, fieldKey, value, expectedVersion, reauthProofId }`; `value` string acotado, sin log; `methodCode`/`fieldKey` allowlist. `expectedVersion` entero ≥0 (0 = alta; >0 = actualización). No se acepta `is_enabled`, `created_by`, `value_enc`, `version` final.
- Antes: leer fila actual (si existe) y descifrar para máscara anterior (si keyring falla → falla cerrada). After: cifrar nuevo valor (nonce nuevo). SQL:
  - alta (`expectedVersion=0`): `INSERT ... ON CONFLICT (method_code, field_key) DO NOTHING RETURNING ...`; 0 filas → 409 `PAYMENT_CONFIG_CONFLICT`.
  - update: `UPDATE ... SET value_enc=$1, version=version+1, updated_by=$2, updated_at=$3 WHERE method_code=$4 AND field_key=$5 AND version=$6 RETURNING ...`; 0 filas → 409.
- `audit_log.action='payments.credential.update'`, `entity_type='payment_method_credential'`, `entity_id` fila; `before/after`: `{ configured, maskedHint, version, updatedAt }` (E2: mismo helper/contrato `maskedHint` que AC-PC-05 — primeros 4 por defecto/configurable; opaque = `configurada` + huella corta; actualiza el valor anterior con la política vigente), nunca valor/blob. `jobs` con `change: created|updated`, `fieldKey`, `maskedHint`, `actorUserId`, `at`, `correlationId`. Guardar juego completo invalida caché y la próxima lectura usa DB (ignora env). `source` en DTO.
- `updatedBy` DTO: identidad mínima del admin (label/email enmascarado o id legible según DTO admin existente; no inventar PII).

### 4.3 Re-auth y Google-only
- `requestPaymentConfigReauth`: no usa `runAdminMutation` (no puede exigir proof); usa orquestador admin de autenticación con mismo orden authz/RL/logs. Devuelve `{ proofId, expiresAt, scope }`; no devuelve contraseña ni hash. Lockout comprobado antes de verify usando `ReauthAttemptStore` (E4: memoria por proceso en v1 detrás de interfaz; deuda con disparo multi-réplica/reinicios). `PASSWORD_NOT_SET` 422 si `password_hash IS NULL` (no emite proof, no cuenta fallo de contraseña). Tras setear contraseña con flujo existente, funciona normal.
- UI modal: foco atrapado, `Esc` cierra sin mutar, error por código, `PASSWORD_NOT_SET` explica pasos; no hay reveal/copy de secretos; input `type=password`, `autocomplete="current-password"`.

### 4.4 QR: adjuntar, publicar, rollback, preview
- Firmar subida: action admin + proof scope upload + RL 10/min → `signCloudinaryUpload` con `folderSuffix:"payments"` (archivo ya en `origin/main`, solo allowlist aditiva E6); si no hay config Cloudinary → `IMAGE_UPLOAD_NOT_CONFIGURED` 503; respuesta sin `apiSecret` (solo campos públicos de firma).
- Adjuntar (draft): input `{ methodCode, publicId, format, width, height, bytes, sha256, reauthProofId }` (allowlist; no `status`, no `created_by`), valida allowlist/constraints de metadata (§1.7.1; **sin fetch de red** en adjuntar), crea draft `version=max+1` en TX con lock/conflict 409, audit `payments.qr.version.create`, job `entityKind:"qr", change:"created", version, sha256, ...`. No visible checkout.
- Publicar (E3/AC-PC-30): input `{ methodCode, versionId, expectedVersion, reauthProofId }`; **verificar bytes del asset antes de confirmar la transición** con fetch acotado solo a `https://res.cloudinary.com` derivado de `public_id` validado (sin redirecciones, timeout ≤5 s, tope ≤5 MB, firma PNG/JPEG, `sha256` calculado == guardado; §1.7.1). Si falla → `PAYMENT_QR_INVALID` 422 con mensaje claro por `code`, la versión sigue `draft`, sin audit/correo, proof no consumido/rollback TX. Si pasa: TX con lock por método; archiva published actual y publica draft; audit `payments.qr.publish`, job `change:"published"`, invalida tag/versión vigente. Concurrencia: unique index + 0 filas/23505 → 409, un solo audit/correo.
- Rollback (E3/AC-PC-30): input `{ methodCode, versionId (archived), expectedVersion, reauthProofId }`; re-verifica bytes del asset con la misma regla AC-PC-30 (fallo → `PAYMENT_QR_INVALID` 422, sin escritura/audit/correo); luego TX crea `version=max+1` pública con mismo asset, archiva vigente, audit `payments.qr.rollback`, job `change:"rollback"`, invalida. Si `expectedVersion` no coincide → 409 sin escritura.
- Historial: lectura admin paginada 20/página server-side; cursor; sin secretos (sha256 hex sí es público de integridad).
- Preview admin‑only: `GET /api/admin/payment-config/qr/preview?methodCode=...&version=...` o ruta admin; valida sesión admin, `methodCode` allowlist, versión del método (404 `PAYMENT_QR_NOT_FOUND`), `Cache-Control: no-store`, `X-Robots-Tag: noindex`; URL construida server-side; sin sesión 401, no admin 403, inexistente 404.

### 4.5 Checkout con QR fijo
- `resolveCheckoutMethod(methodCode)` (E1/AC-PC-21): si `binance_pay` modo `fixed_qr` → busca versión `published` vigente **y verificada** (la verificación de bytes ya ocurrió al publicar, AC-PC-30; nunca se descarga/valida en checkout) (1 query cold, cacheada con tag hasta TTL/evento); si no hay → `PAYMENT_METHOD_DISABLED` (fail-closed, sin crear pago). En `fixed_qr` **no se leen credenciales**; en `api` se exigen las 5 resueltas. Crea payment `pending`/`created` según patrón `createPayment` sin llamada API Binance; guarda snapshot QR en `raw_confirmation`; devuelve resultado de pago con marca QR para que la UI redirija a `/checkout/pago/[token]/qr` (o ruta equivalente) y muestre `<img>` con URL determinística versionada. `qr_bob` intacto.
- Pago confirmado/fallido: mismas reglas; no se expone `raw_confirmation` completo en DTO (allowlist `fixedQr: { version, publicId, format, sha256, src }`).

## 5. Errores, observabilidad y seguridad

- Códigos nuevos en `src/lib/errors/codes.ts` con status/título en catálogo existente (`defaultTitleForCode`), `switch` por `code` en UI; `ActionErrorShape` para actions y `application/problem+json` RFC 9457 para route handlers con `code`/`correlationId`; `detail` genérico sin secretos; logs de error solo `code`/`correlationId`, nunca `value`, `password`, `apiSecret`, blob, SQL con parámetros.
- Security events: extender `SecurityEvent` con `admin.reauth_granted`, `admin.reauth_failed` (sin contraseña); usar `authn_missing`, `authz_denied`, `rate_limited` existentes. IP saneada (`sanitizeIp`).
- Secretos: respuesta de guardado solo DTO enmascarado; `/admin/configuracion` SSR pasa solo DTO allowlist; ningún componente cliente importa decryptor (`server-only` en `payment-secret.ts` y resolvedor). Test centinela `BNB-CENT-<uuid>` barre HTML/RSC/JSON/audit/jobs/email/stdout/errores.
- Sin `innerHTML`/`dangerouslySetInnerHTML` en componentes de QR; imagen `<img>` con URL determinística; base64 BOB futuro validado por bytes. Sin `fetch` de URL externa de usuario; el único fetch saliente es la verificación admin acotada a `https://res.cloudinary.com` con `public_id` validado, sin redirecciones, timeout y tope (AC-PC-30/E3), nunca en render público; sin dependencias nuevas (salvo que el repo ya tenga parser/imagen; se implementan parsers puros sin deps).
- UI/a11y: tokens existentes, sin colores/spacing literales; `NAV_ITEMS` con icono real; modal re-auth focus trap + Esc; estados loading/vacío/error; errores por código; labels reales; WCAG AA.
- Caché: `PaymentCredentialsCache` en memoria + TTL 30 s + invalidación; QR published cache con tag/TTL; nunca serializado al cliente.
- Multi‑réplica: ventana ≤30 s documentada; limpieza de cache por proceso; sin websocket/Redis en v1.

## 6. Pruebas (nivel 3 + segundo eje) y verificación

**Unit/contrato (puros, sin red/BD):**
- `credential-mask` property tests (todos los valores: no contiene secreto completo, longitud ≤, opaque no contiene chars; E2 first 4 y configurable por tipo de campo/side/visibleChars/opaque; bordes ≤4, vacío, PEM, long; mismo `maskedHint` en DTO y `audit_log`).
- `payment-method-schema`: allowlist `binance_pay` 5 campos, `qr_bob.bank_api` vacío, field inválido/method inválido → error, sin endpoint INSERT métodos; disponibilidad E1 por modo (`fixed_qr` no exige credenciales, `api` sí).
- `qr-image-validation`: bordes 0/256/4096/4097, bytes 5MB/5MB+1, formatos inválidos (incluye `webp` rechazado en metadata por Enmienda 2), `public_id` `../`/otra carpeta, firmas bytes/dimensiones JPEG/PNG, `sha256`; verificación de publicación AC-PC-30 solo PNG/JPEG.
- `qr-publish-verification` (fetch/stream mockeados, sin red real): PNG y JPEG OK (descarga, firma, `sha256`); rechazo WebP/HTML/SVG; redirección 3xx; timeout; tamaño > tope; host distinto (URL no construida por helper); `sha256` distinto; verificar que fallo no publica ni escribe audit/correo y que checkout no invoca el fetcher.
- `signCloudinaryUpload` payments: HMAC/params, sin `apiSecret` en respuesta, allowlist content/home/payments (archivo en `origin/main`, solo cambio aditivo), desconocido null.
- Contrato payload/variables email: productor valida schema consumidor; variables sin centinela.
- `binance.contract.test.ts` existente intacto + test explícito bug `binanceQueryMatchesUsdExpectation` sigue presente; `loadBinancePayConfig` legacy intacto.
- TTL/reauth puro con reloj inyectable (299/301, un solo uso, scope, lockout/límites).

**Integración BD real (BD test propia `playnex_applypagoscfg_test` en `127.0.0.1:5433`, migraciones reales, teardown):**
- Cifrado centinela: `value_enc` descifrable solo con keyring; barrido information_schema text/json/jsonb/bytea no contiene centinela; nonce distinto por escritura.
- Fail‑closed keyring ausente/corrupto; reader único `PLAYNEX_DATA_KEYRING` (assert estático).
- Cero fuga: centinela no en respuesta, HTML/RSC, DTO, audit, jobs, correo, stdout/stderr, errores.
- Reauth: emisión/consumo mismo TX; concurrencia 2 requests mismo proof → 1 mutación; vencido/ajeno/scope; lockout 5/15m con reloj; `ReauthAttemptStore` en memoria v1 detrás de interfaz (E4, test de reemplazo sin tocar consume/issue); Google-only `PASSWORD_NOT_SET`; tras setear password funciona; eventos seguridad.
- Auditoría: trigger/fallo forzado → rollback total (credencial/QR sin cambio, sin job); 409 conflicto sin audit/correo; exactly one audit por transición.
- Correo: tick con puerto mock envía 1 correo con máscara/actor/método sin centinela; fallo SMTP deja job reintentable sin re‑mutar; soporte ausente → `PAYMENT_ALERT_NOT_CONFIGURED` 503 y rollback; CHECK `email_templates.event_type` acepta nuevo y rechaza desconocido; migración idempotente/up/down.
- Concurrencia: `expectedVersion` desactualizado 409; dos publicaciones/rollbacks concurrentes → 1 published final, 1 audit/correo ganador, otro 409; conflicto de versión de QR.
- Checkout: published vigente se muestra; draft/otra versión no; nueva publicación se ve en siguiente carga; sin published → `PAYMENT_METHOD_DISABLED`; `qr_bob` sin regresión (`displayPayload`, confirmación manual); snapshot fixed QR; `raw_confirmation` no expuesto.
- Transición Binance y disponibilidad E1: matriz modos×QR×credenciales (`fixed_qr` con QR published verificado y sin credenciales → disponible; `fixed_qr` sin QR → `PAYMENT_METHOD_DISABLED`/`is_enabled=false`; `api` solo con 5 credenciales; sin QR ni credenciales → disabled); matriz DB×env×keyring (completa DB gana; incompleta fallback env; DB con keyring roto fail‑closed); modo fixed default no llama API; modo API solo con flag; webhook/poll usan resolvedor; bug intacto.
- **Purga/FK (obligatorio §1.11):** sesión >30 días + proof vencida → `purge_expired_sessions` completa, ambas se borran por CASCADE, audit intacto, idempotente; proof de sesión no vieja permanece; grants sin DELETE directo en tablas de credenciales/QR. **E5:** `docs/ops/ticks.md` lista las 4 funciones de retención (`purge_expired_sessions`, `purge_expired_user_tokens`, `purge_refund_guest_contact`, `purge_webhook_events`) y `test:ops` verde (sin cambio de lógica de ticks).
- Grants/schema: `test:migrations`, `test:pg`, `test:pg-grants`; `db/schema.sql` regenerado coincide; higiene de schema si suite lo modifica.
- UI/a11y estática (si el repo testea componentes): modal focus/Esc, sin valores en DOM, tokens, `NAV_ITEMS`/icono, errores por código, `ImageField` mode cloudinary-only, no `innerHTML`.

**Comandos:** `npm ci`, `NEXT_PUBLIC_APP_URL=https://playnexstore.com npx next typegen`, `DATABASE_URL_TEST=<local-pg.env> NEXT_PUBLIC_APP_URL=https://playnexstore.com npm run sdd:verify` (exportar solo `DATABASE_URL_TEST` y `NEXT_PUBLIC_APP_URL` para verify). Suites por `scripts/run-pagos-tests.mjs`, `run-admin-tests.mjs`, `run-checkout-tests.mjs` (actualizar si hace falta incluir nuevos tests sin `--no-verify`).

## 7. Presupuesto de rendimiento (AC-PC-29)
- Credenciales: cache hit sin query; miss ≤5 queries + descifrado; TTL ≤30 s; invalidación explícita.
- QR vigente checkout: 1 query cold (o 0 si cache hit) + cache con tag invalidado al publicar/rollback.
- Historial QR: 20/página server-side, índice unique `(method_code, version)`.
- Mutaciones: 1 insert `jobs` en TX, sin llamadas SMTP/render sincrónicas; correo por worker.

## 8. Deuda técnica y fuera de alcance
- Rotación de clave del keyring con re‑cifrado masivo: no en v1 (documentado; keyring conserva claves por versión).
- Caché multi‑réplica global (Redis/NOTIFY): no en v1; ventana ≤30 s documentada; interfaz preparada.
- **`REAUTH_LOCKED` en memoria v1 (E4):** contador/bloqueo por proceso detrás de `ReauthAttemptStore`; deuda aceptada con condición de disparo (despliegue multi‑réplica o reinicios) para migrar a límite persistente en Postgres en el próximo ciclo Hardening de datos.
- Subida real a Cloudinary y fetch de verificación (AC-PC-30) no corren en CI; se mockean firmador y fetch/stream.
- QR BOB adapter/base64: sin implementar; restricción documentada (§1.12).
- Identificación de pedido QR fijo (TxID): spec posterior (D2); no en v1.
- Bug `binanceQueryMatchesUsdExpectation`: fuera de alcance; fijado con test.
- **Objeción 3 resuelta (Enmienda 2, 2026-12-14):** WebP retirado del allowlist de QR (solo `jpg`/`jpeg`/`png`); no queda deuda.

## 9. Objeciones en 3 partes (decisiones del dev vs AC del spec)

> El spec fue enmendado y re-sellado el 2026-12-14 (`sha256:95c3cbe6a44d`) con E1–E7. Objeciones 1 y 2 **resueltas** por E1 y E2; Objeción 3 **resuelta por Enmienda 2** (M2, 2026-12-14, re-sellado autorizado solo de `specs/pagos-config-admin`, sello `sha256:3e8f5b55d5be`).

### Objeción 1 — D1 (QR fijo default) vs AC-PC-21/AC-PC-03 (disponibilidad Binance por credenciales) — **RESUELTA por E1 (2026-12-14)**
❌ **Qué estaba mal:** AC-PC-21 decía “Sin filas en DB ni env … `binance_pay.is_enabled=false` y `startPaymentInTx` devuelve `PAYMENT_METHOD_DISABLED`”, y AC-PC-03/21 derivaban la disponibilidad de Binance de las credenciales/API. Con D1, el modo por defecto es QR fijo con confirmación manual, que no necesita credenciales de API para mostrar el QR.
💡 **Por qué:** si se exige credencial API completa para habilitar el QR fijo, el admin no puede usar el modo por defecto sin cargar credenciales que la API apagada no usa; si no se exige, el estado “habilitado” deja de depender de credenciales y había que enmendar el AC.
✅ **Resolución (E1):** AC-PC-21 enmendado: en modo `fixed_qr`, `binance_pay` está disponible si hay versión de QR `published` y verificada (AC-PC-30) + Cloudinary configurado; las credenciales solo se exigen en modo `api`; sin QR ni credenciales → `is_enabled=false` y `startPaymentInTx` devuelve `PAYMENT_METHOD_DISABLED` (checkout fail-closed). D6/§1.3/§1.9/§4.5 alineados.

### Objeción 2 — D4 (máscara primeros 4) vs AC-PC-05/AC-PC-12 (últimos 4) — **RESUELTA por E2 (2026-12-14)**
❌ **Qué estaba mal:** AC-PC-05 fijaba “máscara por defecto (últimos 4)” y AC-PC-12 decía “máscara (últimos 4)” en `audit_log`; D4 del dev fijaba primeros 4 caracteres por defecto.
💡 **Por qué:** el contrato observable (`maskedHint` y `audit_log.before/after`) cambia; un test/verify atado al texto sellado fallaría si no se enmienda el AC o se acepta el cambio explícitamente.
✅ **Resolución (E2):** AC-PC-05/12 enmendados: primeros 4 visibles por defecto (`DEFAULT_MASK_POLICY = { kind:"prefix", visibleChars:4, side:"first" }`), configurable por tipo de campo; campos largos/PEM usan `opaque` (“configurada” + huella corta de `sha256`, sin caracteres del valor, con fallback bullets si el valor es más corto que la salida); `maskedHint` y `audit_log` usan el mismo helper/contrato. `side:"last"` queda soportado para una política futura.

### Objeción 3 — E3 (verificación PNG/JPEG al publicar) vs AC-PC-16/D4 (WebP admitido al subir) — **RESUELTA por Enmienda 2 (M2, 2026-12-14)**
❌ **Qué está mal:** AC-PC-16 y D4 admiten `webp` como formato válido de subida/adjuntado (`allowedFormats: "jpg,png,webp"` y `format CHECK ('jpg','jpeg','png','webp')`), mientras E3/AC-PC-30 exigen firma de bytes PNG o JPEG y rechazan publicar cualquier otro formato. Un WebP pasaría la validación de adjuntado y quedaría como borrador que nunca puede publicarse; alternativamente, relajar AC-PC-30 debilitaría la verificación.
💡 **Por qué:** el allowlist de subida y la verificación de publicación deben coincidir; si no, el admin sube un archivo “válido” que la publicación rechaza sin explicación de producto, y quedan tests/constraints contradictorios entre AC-PC-16 y AC-PC-30.
✅ **Resolución (Enmienda 2, decisión del dev 2026-12-14):** retirar `webp` del allowlist de subida/adjuntado y alinearlo en todo el contrato: AC-PC-15/16/D4, CHECK de `format` (`jpg`/`jpeg`/`png`), `allowedFormats: "jpg,png"` en firmador e `ImageField` constraints (`["jpg","png"]`). AC-PC-30 se mantiene sin relajar (firma PNG/JPEG + `sha256` al publicar/rollback). Un WebP se rechaza en el adjuntado con `PAYMENT_QR_INVALID` 422. Re-sellado autorizado solo de `specs/pagos-config-admin`; tabla antes/después en el apply.

## 10. Preguntas abiertas (máximo 3)
1. **WebP vs PNG/JPEG (objeción 3, E3 vs AC-PC-16/D4) — RESUELTA (Enmienda 2, 2026-12-14):** el dev decidió retirar `webp` del allowlist de subida/adjuntado; AC-PC-15/16/D4/CHECK `format` quedan solo `jpg`/`jpeg`/`png` y `allowedFormats: "jpg,png"`.
2. **Hardening de datos de `REAUTH_LOCKED` (E4):** confirmar que el límite persistente en Postgres (contador/bloqueo entre réplicas y reinicios) queda agendado para el próximo ciclo Hardening de datos con disparo multi‑réplica/reinicios, sin bloquear v1.
3. **Alcance de la verificación de bytes (E3):** confirmar que se acepta el fetch acotado solo a `https://res.cloudinary.com` (derivado de `public_id` validado, sin redirecciones, timeout ≤5 s, tope ≤5 MB) como única descarga saliente del servidor en el flujo admin de publicar/rollback, simulada en CI.

## 11. Referencias cargadas
- `.cursor/rules/constitution-codigo.mdc`, `herramientas-detalle.mdc`, `constitution-fases.mdc`, `sdd-pipeline.mdc`, `project.mdc`, `codegraph.mdc`, `frontend-layers.mdc` (glob UI).
- `specs/pagos-config-admin/spec.md` y `explore.md`.
- `specs/admin-image-field/design.md` (worktree paralelo `../playnex-spec-imagefield`, solo lectura de interfaz).
- Código verificado: `src/lib/crypto/data-keyring.ts`, `src/lib/auth/password.ts`, `src/features/admin/data/admin-mutation.ts`, `src/features/payments/lib/start-payment.ts`, `binance-config.ts`, `src/features/checkout/lib/order-read.ts`, `src/features/checkout/components/qr-payment-view.tsx`, `src/app/(shop)/checkout/pago/[token]/qr/page.tsx`, `src/lib/email/types.ts`, `src/features/checkout/lib/email/email-tick.ts`, `db/migrations/0002_sessions.sql`, `src/lib/db/purge.ts`, `docs/ops/ticks.md`, `src/lib/cloudinary/sign-upload.ts` (presente en `origin/main`, verificado 2026-12-14 con `git show origin/main:src/lib/cloudinary/sign-upload.ts`).

📚 Referencias cargadas: `constitution-codigo.mdc`, `herramientas-detalle.mdc`, `constitution-fases.mdc`, `sdd-pipeline.mdc`, `frontend-layers.mdc`, `specs/admin-image-field/design.md` (interfaz).
