# Spec — Plantillas de correo editables por evento

## Metadatos

| Campo | Valor |
|---|---|
| Feature | `plantillas-correo` |
| Rama / worktree | `spec/plantillas-correo` · `/root/proyectos/playnex-spec-plantillas` |
| Base | `origin/main` @ `27f54ca` |
| Fecha | 2026-12-13 |
| Autor | agente (sdd-spec). Sello corrido por el agente por **instrucción explícita del dev** («go todo vos», 2026-12-13); no por iniciativa propia |
| Estado | **Aprobado por el dev (2026-12-13).** El sello `Aprobado por dev:` vive en la línea final del archivo (`sdd-gate.mjs approve`) |
| Riesgo | **ALTO** — precio/moneda, authz de contenido entregado, PII, flujo recurrente y migraciones |
| Tamaño | Grande (`emails/**`, `checkout`, `cuenta`, `entrega`, `admin`, `ops`, esquema) |
| Depende de | `specs/checkout`, `specs/cuenta`, `specs/entrega-chat`, `specs/admin`, `specs/admin-core`, `specs/ops`, `specs/pagos`, `specs/moneda-region`, `specs/storefront` |
| Explore | `specs/plantillas-correo/explore.md` |
| Dominio del remitente | **Confirmado por el dev (2026-12-13):** `playnexstore.com`; alias `pedidos@playnexstore.com`; `SMTP_HELO=mail.playnexstore.com` |

## Contexto de negocio

El correo transaccional es el canal por el que el cliente recibe **lo que compró** y sabe cuándo su pedido manual está en preparación. Hoy: los dos correos de pedido son **solo previews de React Email** (no se envían), la preview automática **imprime credenciales en texto plano**, no hay HTML ni alternativa en texto, el asunto está hardcodeado, el Admin no puede editar nada, el `From` sale como `SMTP_USER` (`@gmail.com`), el `EHLO` es `localhost` y no hay `Date`/`Message-ID`; el resultado es spam/promociones, soporte manual y un secreto que viaja mal. El objetivo es un correo **correcto por construcción**, editable por evento, sin credenciales y con entregabilidad real.

## PASO 0 — revisión de las plantillas existentes

### Las siete plantillas/eventos

| Evento | Fuente actual | Variables | Escape HTML | Credenciales | Token | Texto plano | Español | Asunto | ¿Cableado? |
|---|---|---|---|---|---|---|---|---|---|
| `cuenta.email_verify` | `transactional-email.ts:132-138` | `fullName`, `verifyUrl`, `expiresInHours` | **N/A** (texto); en HTML hay que escapar | No | `verifyUrl` | Sí (solo texto) | Sí | “Verificá tu email” | Sí |
| `cuenta.password_reset` | ídem | `fullName`, `resetUrl`, `expiresInMinutes` | ídem | No | `resetUrl` | Sí | Sí | “Restablecer contraseña” | Sí |
| `cuenta.google_only` | ídem | `fullName`, `loginUrl`, `createPasswordUrl`, `expiresInMinutes` | ídem | No | `createPasswordUrl` (un solo uso) | Sí | Sí | “Tu cuenta usa Google” | Sí |
| `cuenta.account_exists` | ídem | `fullName`, `loginUrl`, `forgotUrl` | ídem | No | No | Sí | Sí | “Ya tenés una cuenta” | Sí |
| `pagos.refund_state` | ídem | `status`, `orderCode?` | ídem | No | No | Sí | Sí | “Actualización de tu reembolso” | Sí (outbox) |
| **`pedido.manual_pendiente`** | `emails/pedido-entrega-manual-pendiente.tsx` (preview) | mock local `PREVIEW_MANUAL_ORDER` | **No** (React Email escapa, pero no hay renderer productivo) | No | **No** | **No** | Sí, pero hardcodea “menos de 24h”, `PNX-2001`, USD | No tiene | **No** |
| **`pedido.automatico_listo`** | `emails/credenciales-entrega-automatica.tsx` (preview) | `orderConfirmationMocks` (solo `PreviewProps`) | **No** | **SÍ: `credentials.map` imprime `field.value` (59-83)** | **No** | **No** | Sí, pero `wa.me/TU_NUMERO` y mocks | No tiene | **No** |

### Hallazgos críticos

1. **Credenciales en el correo automático (bloqueante).** La preview imprime `credentials` en claro. Aunque hoy no se envía, el diseño no puede enviar códigos, contraseñas, PINs ni giftcards: el correo lleva **resumen del pedido + enlace autenticado** a `/pedido/[token]` (invitado) o `/cuenta/ordenes` (registrado); el reveal ocurre en la página con `getItemContent`/`canRevealOrderContent`, TLS y rate limit. El outbox **nunca** guarda credenciales ni el token.
2. **No hay HTML ni multipart.** El puerto solo manda `text` (`transactional-email.ts:74-81`); el SMTP arma `Content-Type: text/plain` (`smtp-transport.ts:201-210`). Sin `text/html` + `text/plain` el correo se ve pobre y pierde entregabilidad.
3. **No hay edición.** Asunto hardcodeado (`subjectFor:115-127`) y cuerpos en `renderText`/JSX; no hay tabla, Admin, preview, defaults, versión ni auditoría.
4. **Los dos eventos de pedido no existen.** `consumeRelease` marca manuales y entrega automáticos, pero no encola correo; `email-tick` solo consume `pagos.refund_state`.
5. **Previews con defectos:** USD fijo (`order-summary.tsx:12`), `TU_NUMERO` (`data/support.ts:7`), links legales `#` (`email-shell.tsx:24-32`), año fijo (`:20`), `localhost` si falta `NEXT_PUBLIC_APP_URL` (`email-links.ts:8-12`), promesa “24h” hardcodeada (`pedido-entrega-manual-pendiente.tsx:58-62`).
6. **Entregabilidad:** `From = SMTP_USER`, `EHLO localhost`, sin `Date`/`Message-ID`, sin SPF/DKIM/DMARC documentados. Un `From @gmail.com` no alinea con el dominio de la tienda.
7. **Token del invitado:** `orders.access_token_hash` es el token del checkout y su plaintext se pierde al crear el pedido; el correo necesita un token propio (nueva tabla) o el invitado no puede abrir su pedido.

## Problema

- **P1 — Plantillas no administrables:** cambiar una coma requiere deploy; no hay por evento, preview, default, versión ni auditoría.
- **P2 — Fuga de credenciales:** la preview automática muestra los códigos; el diseño debe impedir que el correo y la cola los contengan.
- **P3 — Correo incompleto:** solo texto, sin HTML, asunto fijo, sin enlace de pedido para invitados, sin los dos eventos.
- **P4 — Entregabilidad:** `From`/`EHLO`/headers/MIME no alcanzan para SPF/DKIM/DMARC; cae en spam.
- **P5 — Admin ciego:** no hay estado SMTP ni forma segura de probar; no se puede editar sin tocar código.
- **P6 — Previews engañosas:** USD, `TU_NUMERO`, `#`, `localhost`, 24h; no representan el pedido real.

## Objetivos (MoSCoW)

### Must
1. **Admin editable por evento:** asunto y cuerpo (texto) para los 7 eventos; los dos de pedido son eventos distintos (`pedido.manual_pendiente`, `pedido.automatico_listo`).
2. **Allowlist + escape:** variables permitidas por evento, sin HTML libre; valores escapados en HTML; URLs validadas; plantilla vacía/ inválida rechazada.
3. **Preview real:** HTML + texto, con datos de muestra y el sistema de pedido; iframe sandbox en el Admin.
4. **Defaults en archivo + reset:** `src/lib/email/defaults.ts`; “Restablecer a valores predeterminados”.
5. **Versionado + auditoría:** cada publicación/reset crea versión inmutable; `audit_log` append-only con actor/fecha; historial y restauración.
6. **Cero credenciales en correo/cola:** el correo de pedido lleva resumen + enlace; el payload no lleva contenido ni token.
7. **Dos eventos de pedido cableados:** manual pendiente al release; automático listo al entregarse todos los automáticos; dedup por pedido.
8. **SMTP en env, nunca en DB:** status “configurado/no configurado”; test a sí mismo con rate limit; jamás valores.
9. **HTML + texto real:** `multipart/alternative`, asunto RFC 2047, `Date`/`Message-ID`, `EHLO` configurable, `From` del dominio.
10. **Entregabilidad documentada:** SPF/DKIM/DMARC/PTR, límites de Gmail y verificación externa.
11. **Enmiendas listadas** y ACs medibles con bordes (variable no permitida, vacía, HTML hostil).

### Should
- Token de correo para invitados con hash/expiración; registrado por sesión.
- Guard build-time + runtime de `NEXT_PUBLIC_APP_URL` (hoy cae a `localhost`).
- Status SMTP también en Configuración; enlace a Plantillas.
- Limpieza acotada de tokens expirados en el tick.

### Could (no ahora)
- Token de revelado **one-time** (la adenda ronda 2) como endurecimiento futuro.
- Editor HTML visual / bloques; multi-idioma; log de envíos por evento; webhooks de rebote/queja.

### Won't (fuera de alcance, con dueño)
- Migrar a Resend/SES → dev/ops.
- Rediseño visual/branding → diseño.
- Contenido legal (Términos/Privacidad) → dev/legal; sin rutas no se inventan.
- Arreglar `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"` en la UI viva (`OrderActions`, `CreateTicketModal`) → `specs/admin-soporte` (A-4); esta spec solo lo saca del correo.
- `accessToken` en `idempotency_keys.response` → `specs/checkout` (deuda pre-existente).
- Guardar la contraseña SMTP en la DB → decisión del dev: **no**.

## Decisiones (vinculantes para el diseño)

- **D1 — Eventos.** IDs estables: `cuenta.email_verify`, `cuenta.password_reset`, `cuenta.google_only`, `cuenta.account_exists`, `pagos.refund_state`, `pedido.manual_pendiente`, `pedido.automatico_listo`. Los dos de pedido son independientes; un pedido mixto puede recibir ambos (uno por evento).
- **D2 — Cero credenciales.** El correo de pedido nunca incluye `deliveries.content_enc` descifrado, `input_data`, `failure_reason`, tokens ni códigos. Solo resumen (título/variante/cantidad/importe/estado), total y CTA.
- **D3 — Enlace.** Registrado → `/cuenta/ordenes` (sesión). Invitado → `/pedido/<token>` con token opaco nuevo (`order_access_tokens`: hash, `purpose=email_delivery`, TTL 30 días, revocable/expirable). El token se genera en el worker; no va a `jobs.payload`, logs ni auditoría.
- **D4 — Modelo.** `email_templates` guarda la **personalización activa** por evento (asunto, cuerpo, versión, autor); si no hay fila activa, el default de `src/lib/email/defaults.ts`. `email_template_versions` es append-only (snapshot de asunto/cuerpo/HTML/allowlist/versión/autor). El reset desactiva la fila y crea versión; no borra historial.
- **D5 — Cuerpo.** Texto plano con sintaxis `{{variable}}` (no HTML libre). El renderer genera HTML (shell + cuerpo escapado + bloque de sistema) y texto. El Admin ve el `{{...}}` crudo y la preview interpolada.
- **D6 — Seguridad del render.** Allowlist por evento; variable desconocida/faltante = error; valores escapados (`& < > " '`); URLs solo `http(s)` sin userinfo; límites (asunto 200, cuerpo 20.000, valores por variable); una sola pasada (un valor no se re-expande); sin `dangerouslySetInnerHTML` con datos de usuario; iframe `sandbox` en preview.
- **D7 — SMTP.** `SMTP_HOST/PORT/SECURE/USER/PASS` + `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_HELO`, `SMTP_REPLY_TO` (todos env). La DB nunca guarda el password. El Admin solo devuelve `configured: boolean`; el test va a `session.email`, rate limit propio, audit; sin `to` del cliente.
- **D8 — Eventos de pedido.** `consumeRelease` encola `pedido.manual_pendiente` si hay ítems manuales `awaiting_manual` y `pedido.automatico_listo` si todos los automáticos quedaron `delivered`. `completeProviderDelivery` evalúa lo mismo tras la entrega de proveedor. Misma TX + dedup por evento+pedido.
- **D9 — MIME.** `multipart/alternative` (text/plain + text/html), `Subject` RFC 2047, `Date`, `Message-ID` del dominio, `EHLO` de `SMTP_HELO`, `From`/`Reply-To` configurados, base64 por parte, dot-stuffing, `MIME-Version`.
- **D10 — Admin.** Nueva ruta `/admin/plantillas-email` con `runAdminMutation`/`requireAdmin`; publicar/reset/probar con validación, rate limit, `audit_log`; concurrencia optimista por `version`.
- **D11 — Renderer propio.** `src/lib/email/render.ts` puro (isomorfo), sin agregar `@react-email/render`. React Email queda solo para previews de desarrollo, alineadas a los defaults.
- **D12 — Footer.** Sin links legales muertos: si no hay URL real, se omite; soporte desde `store_settings`; año dinámico; “correo transaccional” explicado.
- **D13 — App URL.** `NEXT_PUBLIC_APP_URL` es build-time: guard en build + fallo runtime en producción; nunca `localhost` silencioso.
- **D14 — Sin sello.** Esta sesión deja `Aprobado por dev: PENDIENTE`; el dev sella.

## Modelo de datos — migración `0022_email_templates.sql`

### `email_templates` (personalización activa)

| Columna | Tipo | Regla |
|---|---|---|
| `key` | text PK | = `event_type` en v1; estable |
| `event_type` | text NOT NULL UNIQUE | CHECK en los 7 IDs |
| `subject` | text NOT NULL | `btrim(length) BETWEEN 1 AND 200`; sin CR/LF |
| `body_text` | text NOT NULL | `btrim(length) BETWEEN 1 AND 20000`; sin NUL |
| `body_html` | text NOT NULL | HTML generado al publicar (auditoría/preview histórica) |
| `variables_schema` | jsonb NOT NULL | snapshot de la allowlist usada al publicar |
| `is_active` | boolean NOT NULL DEFAULT true | false = “usa el default”; el historial queda |
| `version` | integer NOT NULL DEFAULT 1 | incrementa en publish/reset |
| `updated_by` | uuid REFERENCES users(id) ON DELETE SET NULL | actor |
| `updated_at` | timestamptz NOT NULL DEFAULT now() | |

### `email_template_versions` (append-only)

| Columna | Tipo | Regla |
|---|---|---|
| `id` | uuid PK | `uuidv7()` |
| `template_key` | text NOT NULL REFERENCES email_templates(key) ON DELETE RESTRICT | nunca se borra la raíz |
| `version` | integer NOT NULL | UNIQUE `(template_key, version)` |
| `subject`, `body_text`, `body_html` | text NOT NULL | snapshot exacto |
| `variables_schema` | jsonb NOT NULL | allowlist del momento |
| `change_kind` | text NOT NULL | CHECK `publish` / `reset` |
| `restored_from_version` | integer | nullable; si se restauró |
| `changed_by` | uuid REFERENCES users(id) ON DELETE SET NULL | actor |
| `created_at` | timestamptz NOT NULL DEFAULT now() | |

- Trigger `forbid_mutation()` en `email_template_versions`; grants sin UPDATE/DELETE para el rol de app. `audit_log` conserva su trigger append-only.
- `email_templates` se puede UPDATE (es la fila activa); el `reset` setea `is_active=false`, incrementa versión y crea la versión `reset`.

### `order_access_tokens` (enlace de pedido para invitados)

| Columna | Tipo | Regla |
|---|---|---|
| `id` | uuid PK | |
| `order_id` | uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE | |
| `token_hash` | bytea NOT NULL UNIQUE | `sha256`; nunca plaintext |
| `purpose` | text NOT NULL DEFAULT 'email_delivery' | CHECK `email_delivery` |
| `expires_at` | timestamptz NOT NULL | 30 días (configurable por env si se pide) |
| `created_at` | timestamptz NOT NULL DEFAULT now() | |
| `revoked_at` | timestamptz | nullable |

Índices: `(order_id)`, `(expires_at)`. El token se resuelve en `getOrderByAccessToken` y `getOrderDeliveryView` (token), con la misma comparación timing-safe y el mismo 404 uniforme; expirado/revocado ⇒ 404. La limpieza de expirados > 30 días se hace en el tick (DELETE acotado) o por job; no bloquea.

### Migración y grants

- Aditiva; sin backfill; sin seed (los defaults viven en código). `db/schema.sql` actualizado.
- `test:migrations`, `test:pg`, `test:pg-grants` verdes; rollback documentado (drop de las 3 tablas; el código revierte al default).
- `audit_log` actions nuevas: `email_templates.publish`, `email_templates.reset`, `email_templates.test_send`; `entity_type='email_template'`; `after` solo metadata (evento, versión, resultado), nunca asunto/cuerpo/token.

## Motor de plantillas

### Registro de eventos y allowlist

| Evento | Audiencia | Variables (tipo) | Requerida en el cuerpo | Bloque de sistema |
|---|---|---|---|---|
| `cuenta.email_verify` | cuenta | `fullName` text, `verifyUrl` url, `expiresInHours` text | `verifyUrl` | — |
| `cuenta.password_reset` | cuenta | `fullName`, `resetUrl` url, `expiresInMinutes` | `resetUrl` | — |
| `cuenta.google_only` | cuenta | `fullName`, `loginUrl` url, `createPasswordUrl` url, `expiresInMinutes` | `createPasswordUrl` | — |
| `cuenta.account_exists` | cuenta | `fullName`, `loginUrl` url, `forgotUrl` url | `loginUrl` | — |
| `pagos.refund_state` | pagos | `status` text (4 valores), `orderCode` text | `status` | — |
| `pedido.manual_pendiente` | pedido | `fullName`, `orderCode` text, `orderTotal` text, `orderUrl` url, `supportUrl` url | — (el bloque trae el CTA) | Resumen + CTA + soporte |
| `pedido.automatico_listo` | pedido | ídem | — | Resumen + CTA + soporte |

- `fullName` es opcional en la plantilla (el admin puede no saludar); el worker siempre provee un valor (nombre o “cliente”).
- `orderUrl` siempre está en el correo por el bloque fijo “Ver mi pedido”; el cuerpo puede usarlo, pero no es obligatorio. El CTA del bloque no es editable (evita que un admin lo rompa).
- Los valores de `text` son de una línea (sin CR/LF); el worker normaliza; los límites por variable: `fullName` 80, `orderCode` 40, `orderTotal` 40, `status` 20, expiraciones 10, URLs 500.

### Sintaxis y render

- `{{clave}}` (llaves dobles, clave exacta de la allowlist del evento). Sin condicionales, loops, partials ni expresiones. Una sola pasada: un valor que contenga `{{...}}` se muestra literal.
- El renderer devuelve `{ ok: true, subject, html, text }` o `{ ok: false, code, variable? }`:
  - `UNKNOWN_VARIABLE` — no está en la allowlist del evento.
  - `MISSING_VARIABLE` — la plantilla usa una variable que el mensaje no proveyó.
  - `MISSING_REQUIRED_IN_BODY` — falta la variable de acción requerida (cuenta/refund).
  - `EMPTY_TEMPLATE` / `TEMPLATE_TOO_LONG` / `VALUE_TOO_LONG` / `INVALID_VALUE`.
  - `INVALID_URL` — protocolo no `http(s)`, userinfo, host vacío o `javascript:`/`data:`.
  - `SUBJECT_INVALID` — vacío, CR/LF o > 200.
- HTML: `<!doctype html>`, `lang="es"`, `<meta charset>`, viewport, shell con tokens de marca (`src/lib/email/brand.ts`), logo `${appUrl}/brand/logo.jpeg` con `alt`, ancho 560, CSS inline, sin `<script>`/`<style>` inyectado, sin `on*`, sin `dangerouslySetInnerHTML` con datos de usuario. Los links llevan `rel="noopener noreferrer"`.
- Texto: el mismo cuerpo con las URLs crudas; sin tags; párrafos con líneas en blanco; los ítems del bloque en líneas separadas.
- Asunto: una línea, variables interpoladas, `sanitizeHeaderValue` + RFC 2047 en el SMTP.
- Bloque de sistema (solo pedidos): `orderCode`, `items[] { productTitle, variantName, quantity, lineTotal, statusLabel, deliveryLabel }`, `total`, `orderUrl`, `supportUrl`/`supportEmail?`; **sin** `content`, `input_data`, `failure_reason` ni IDs internos. Etiquetas: `delivered` → “Listo”; `awaiting_manual`/`pending`/`reserved`/`processing` → “En preparación”; `failed` → “En revisión”; `cancelled` → “Cancelado”; `own_stock`/`provider_*` → “Entrega automática”, `manual_chat` → “Entrega manual”.
- Footer: nombre de la tienda, soporte (`store_settings`), año dinámico, “Recibís este correo porque hiciste una compra o una acción en PlayNexStore.”; sin links legales muertos.

### Defaults y preview

- `src/lib/email/defaults.ts` (archivo, sin DB): asunto/cuerpo por evento, con `{{...}}` y el bloque de sistema. Los textos son la fuente del reset y de la preview.
- `src/lib/email/samples.ts`: valores de muestra (sin secretos), bloque de pedido de muestra (`PX-000123`, 2 ítems, BOB, URL `…/pedido/PRUEBA-NO-REAL`).
- La preview del Admin es **isomorfa** (mismo `render.ts`): se actualiza al tipear, muestra HTML en un `<iframe sandbox="" title="Vista previa">` con `srcDoc` y el texto en `<pre>`; los errores se muestran inline.
- Los previews de `emails/**` (React Email, `email:dev`) se alinean a los defaults: sin credenciales, sin mocks fuera de `PreviewProps`, BOB, sin `TU_NUMERO`, sin `#`, año dinámico, sin “24h” fijo.

## Admin

### Superficie

- Ruta: `src/app/(admin)/admin/plantillas-email/page.tsx` (server; `getSession`/admin; lista + status SMTP; render de `AdminEmailTemplatesView`).
- Nav: `admin-sidebar.tsx` + `admin-nav-icons.tsx` (ícono de correo); item “Plantillas de email”.
- Configuración: `admin-config-view.tsx` muestra “SMTP configurado/no configurado” y un enlace a Plantillas (el detalle/edición vive en la nueva pantalla). `getConfigOverview` agrega `emailSmtpConfigured: boolean` (sin valores).
- Componente cliente: `src/features/admin/components/admin-email-templates-view.tsx` (lista de eventos, editor, preview, historial, botón de prueba, card SMTP).

### Datos y acciones

- `src/features/admin/application/email-templates.ts`: `listEmailTemplates`, `readEmailTemplate(eventId)`, `readTemplateVersion(eventId, version)`; devuelve el efectivo + `source` (`custom`/`default`) + `version` + `history`.
- `src/features/admin/actions/email-templates.ts` (`"use server"`): `publishTemplateAction`, `resetTemplateAction`, `sendTestEmailAction`, `readVersionAction`; todos con `runAdminMutation` y validación Zod `strictObject`.
- `publishTemplateAction` recibe `{ eventId, subject, bodyText, expectedVersion }`; valida con el registro/allowlist; si `expectedVersion` no coincide → `TEMPLATE_CONFLICT` (409); escribe la fila activa + versión + audit en una TX.
- `resetTemplateAction` recibe `{ eventId, expectedVersion }`; setea `is_active=false`, incrementa versión, crea versión `reset`, audit; devuelve el default. Si el evento ya está en default (sin fila activa), es no-op (el botón “Restablecer” está deshabilitado en `source=default`).
- `sendTestEmailAction` recibe `{ eventId?, subject?, bodyText? }` (si no hay draft usa el efectivo); el destinatario es **siempre** `session.email`; valida y renderiza con samples; prefijo `[PRUEBA]`; rate limit propio 5/hora por admin; audit; si no hay SMTP → `SMTP_NOT_CONFIGURED` sin llamar al transporte.
- `readVersionAction` lee una versión del historial (solo lectura) para preview/restaurar; restaurar = publicar el snapshot como nueva versión.

### Reglas de UI

- Estados: loading (skeleton), vacío (no hay personalizaciones), error (problema con `correlationId`), éxito (toast), deshabilitado (SMTP no configurado / sin sesión). Accesibilidad AA: labels, foco, teclado, contraste, `aria-live` para el resultado de la prueba.
- El editor muestra la lista de variables permitidas con su sample y un botón “copiar”; el textarea conserva `{{...}}`; el contador de caracteres; el “Restablecer” pide confirmación; “Publicar” deshabilitado si hay error o no hay cambios.
- La preview no ejecuta scripts; el `srcDoc` se genera del renderer y el `sandbox` no permite `allow-scripts`.
- Los errores del servidor se muestran por campo (`VALIDATION_FAILED` con `field`), el conflicto con “otra persona guardó; recargá”, y el rate limit con `Retry-After`.

## Cableado de correo

### Puerto y adaptador

- `TransactionalEmailMessage` agrega:
  - los 7 templates (los 5 actuales + `pedido.manual_pendiente`/`pedido.automatico_listo`), con `variables` tipadas y, en pedidos, `system: OrderEmailSystemBlock` (sin contenido).
  - `to` sigue siendo el destinatario resuelto por el servidor.
- `createGmailSmtpEmailAdapter` recibe un `resolveTemplate(eventId)` (inyectado; producción lo respalda con el pool) y `renderEmail`; `send()`:
  1. valida config SMTP (`SMTP_HOST/USER/PASS`);
  2. resuelve la plantilla efectiva (DB activa o default);
  3. renderiza subject/html/text con las variables del mensaje;
  4. envía `{to, from, subject, html, text, replyTo?}`;
  5. devuelve `{ok, providerMessageId}` o un código (`SMTP_CONFIG_MISSING`, `TEMPLATE_INVALID`, `SMTP_SEND_FAILED`/`SMTP_TEMPORARY`).
- El `from` sale de `SMTP_FROM` (fallback `SMTP_USER`) con `SMTP_FROM_NAME`; el `replyTo` de `SMTP_REPLY_TO`; el `appUrl` de `NEXT_PUBLIC_APP_URL` (fallo en producción si falta). El `subjectFor`/`renderText` hardcodeados se retiran.
- Los correos de cuenta y refund usan el mismo renderer/shell y las plantillas editables; el `cuenta.google_only` conserva el enlace de un solo uso y el `AC-E4` (no loguear tokens).
- El correo de pedido **no** llama `getOrderDeliveryView` (que descifra `content`): un lector dedicado `loadOrderEmailData(orderId)` consulta `orders` + `order_items` (snapshots `product_title`/`variant_name`/`quantity`/`line_total`/`fulfillment_status`/`fulfillment_type`) + `users.email/name`/`guest_email` + `getSupportContact`; **sin** `deliveries`, `content_enc`, `input_data`, `failure_reason`.

### Eventos y outbox

- **`pedido.manual_pendiente`:** al final de `consumeRelease`, si `outcome.awaitingManual > 0`, `insertEmailJob(db, {event, orderId, dedupeKey: 'email:pedido.manual_pendiente:'+orderId})` en la misma TX. Si el release se reintenta, el dedup (pending/processing/done) evita duplicar.
- **`pedido.automatico_listo`:** al final de `consumeRelease` (own stock) y de `completeProviderDelivery` (proveedor), un helper `maybeEnqueueAutomaticReady(db, orderId)` verifica que exista al menos un ítem automático y que **todos** los automáticos estén `delivered`; si sí, encola `pedido.automatico_listo` con dedup. Un pedido mixto recibe manual (pendiente) + automático (listo); un pedido solo manual no recibe el automático; un pedido solo automático no recibe el manual. Un automático `failed` no dispara el automático (el pedido va a revisión).
- El payload del job es `{ orderId, template/event }` (sin `to`, sin token, sin contenido); el worker resuelve el destinatario. Límite de payload ≤ 2 KB.
- `insertEmailJob` respeta `uq_jobs_dedup` y no inserta si ya hay un job con la misma `dedupe_key` en cualquier estado terminal; reintentos seguros.

### Worker `email-tick`

- `runEmailTick` (dispatcher por `type`) comparte el advisory lock y el claim actual (≤10/corrida, `SKIP LOCKED`); el refund pasa a un handler y se agregan los dos de pedido. Tipos desconocidos → `dead` con razón (sin reintento infinito).
- Handler de pedido:
  1. carga `orders`/`order_items`/`users`/`guest_email` (sin contenido);
  2. si el pedido es de invitado, genera `order_access_tokens` (hash) y arma `orderUrl`; si es registrado, `/cuenta/ordenes`;
  3. arma `fullName` (nombre o “cliente”), `orderCode`, `orderTotal` (`formatMoney(total, currency)`, BOB), `supportUrl` (= `${appUrl}/soporte`; el contacto email/WhatsApp sale de `store_settings`), el bloque de sistema;
  4. `send` por el puerto (resuelve plantilla + render + SMTP);
  5. `done` si `ok`; `pending` con backoff si retryable; `dead` si no retryable/agotado; el token se revoca si el job muere antes de enviar? **No** (el token no se creó o queda huérfano; se limpia por expiración).
- Logs: `email.job.sent`/`email.job.dead`/`email.job.retry` con `correlationId`, job id, tipo; **nunca** token, email body ni credenciales. El token raw no se loguea.
- Presupuesto: ≤ 10 jobs/corrida, ≤ 20 queries (topology), lock; un tick solapado no procesa. Los `{data}` keys de la respuesta (`{ data: { claimed, processed, ... } }`) se extienden sin romper el contrato de `ops`.

### SMTP / MIME

- `SmtpTransport.sendMail` recibe `{from, to, subject, text, html, replyTo?}` y arma:
  - `From`, `To`, `Subject` (RFC 2047), `Date`, `Message-ID` (`<uuid@dominio>`), `MIME-Version: 1.0`, `Content-Type: multipart/alternative; boundary="..."`;
  - parte `text/plain; charset=utf-8` y `text/html; charset=utf-8`, base64, dot-stuffing;
  - `EHLO`/`HELO` con `SMTP_HELO` (fallback al dominio del `From`); sin `EHLO localhost` en producción.
- `sanitizeHeaderValue` en `From`/`To`/`Subject`/`Reply-To`; longitud; no CR/LF.
- El `providerMessageId` sale del `Message-ID` generado (no de una línea del servidor).
- Si `html` no se provee, se envía solo texto (compatibilidad); los correos de esta feature siempre proveen ambos.

## Entregabilidad (SPF/DKIM/DMARC/PTR)

> Objetivo: que el correo llegue a la bandeja principal, no a spam/promociones. Es configuración de DNS + reputación, no código.

1. **Remitente (confirmado por el dev 2026-12-13):** `SMTP_FROM` = `pedidos@playnexstore.com` con `SMTP_FROM_NAME=PlayNexStore`; el `SMTP_USER` es la cuenta Gmail/Workspace que autentica; el alias debe estar **verificado** en Google (“Enviar como”). Sin alias verificado, el `From` del dominio es spoofing y se rechaza.
2. **SPF:** TXT en el dominio: `v=spf1 include:_spf.google.com ~all` (si además envía otro proveedor, se agrega su `include`; un solo SPF).
3. **DKIM:** Google Admin → Gmail → Autenticar correo → genera la clave (2048-bit) y publica `google._domainkey` como TXT. Verificar que el selector coincida.
4. **DMARC:** `_dmarc` TXT: empezar `v=DMARC1; p=none; rua=mailto:dmarc@playnexstore.com; adkim=r; aspf=r; pct=100`, revisar reportes 1–2 semanas, luego `p=quarantine` y finalmente `p=reject`. Alineación `r` (relajada) para el `From` del dominio.
5. **PTR / HELO:** el PTR lo controla el proveedor del envío (Google); el `EHLO` del cliente se configura con `SMTP_HELO` (`mail.playnexstore.com`) y debe resolver. No se puede “arreglar” el PTR desde el repo.
6. **Reputación:** `From` consistente, `Reply-To` real (`soporte@…`), asunto sin mayúsculas/“GRATIS”, HTML liviano, sin imágenes pesadas, texto alternativo, footer con motivo del correo y contacto. Los correos transaccionales no llevan `List-Unsubscribe`; si el dev quiere, se evalúa.
7. **Límites Gmail:** 500 destinatarios/día (Gmail free) o 2.000 (Workspace); el dev confirma. Se monitorea el volumen de los jobs de correo y se alerta al 80%; no se hardcodea el límite.
8. **Verificación:** enviar el test del Admin a `check-auth@verifier.port25.com` y a mail-tester; exigir `SPF=pass`, `DKIM=pass`, `DMARC=pass`, `spam score` bajo. Es verificación **manual** del dev (no corre en CI; no hay DNS en el repo).
9. **Documento:** `docs/email/deliverability.md` con los registros, el alias, los límites y el checklist; `docs/ops/env-produccion.md` actualizado con `NEXT_PUBLIC_APP_URL`, `SMTP_FROM`, `SMTP_HELO`, `SMTP_REPLY_TO`.

## Enmiendas a specs sellados

> Las enmiendas se aplican en sus propios ciclos SDD; esta spec solo las lista. Cambiar el cuerpo de una spec sellada **invalida su sello**; re-sella **solo el dev**.

| Spec (sello vigente en la línea final) | Qué cambia | AC/sección |
|---|---|---|
| `specs/checkout` (`00360afe828d`) | El puerto de correo agrega HTML/plantilla resuelta y los 2 eventos de pedido; el `orderUrl` del invitado usa `order_access_tokens`; el envío sigue post-commit (el **encolado** va en la TX del release, el **send** en el tick); `src/lib/email/**` es compartido. | D9, AC-SF-15/17, AC-RE, paths de email |
| `specs/cuenta` (`dd52317e3de5`) | Los 4 correos de cuenta pasan por el renderer/plantillas editables (asunto/cuerpo HTML+texto); `cuenta.google_only`/`account_exists` con defaults en archivo; se mantiene `AC-E4` (no loguear tokens). | AC-E3, AC-E4, paths `src/lib/email/**` |
| `specs/entrega-chat` (`a6e58e732dbb`) | `getOrderByAccessToken`/`getOrderDeliveryView` aceptan el token de correo (invitado); el release/entrega de proveedor encola los eventos; el correo no descifra `content`; el soporte del correo sale de `store_settings`. | AC-E18/19, AC-E4, flujos de entrega |
| `specs/admin` (`0ea0ae23d68c`) | Nueva superficie `/admin/plantillas-email`, nav, status SMTP, test-send, auditoría y rate limit; se suma a la matriz de authz/auditoría. | AC-CFG, AC-SEC, superficies |
| `specs/admin-core` (`8c945a41d84d`) | Extracción de `authorizeAdmin` (sesión+rol+log) reutilizada por `runAdminMutation` y por el test-send; sin cambiar el comportamiento de los 39 callers. | `runAdminMutation`, authz |
| `specs/ops` (`62d526952a8e`) | `email-tick` pasa a dispatcher por `type` (refund + 2 de pedido); lock/claim compartidos; presupuesto; contrato `{data}` extendido; tipos desconocidos → `dead`. | AC-OPS8, `email-tick`, tick-registry |
| `specs/pagos` (`8e045702acf0`) y `specs/pagos-reembolsos` (`891977501a5b`) | `pagos.refund_state` queda editable (asunto/cuerpo) con default; el `status` sigue viniendo del consumidor, no del template. | AC-RE, plantillas de refund |
| `specs/google-login` (`a0e584db76b3`) | `cuenta.google_only` editable; el enlace `createPasswordUrl` se mantiene de un solo uso y fuera de logs. | AC-REC-2, `cuenta.google_only` |
| `specs/admin-soporte` (`9ea82097dd47`) | El correo deja de usar `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"`; usa `store_settings.support_*`. La UI viva (`OrderActions`/`CreateTicketModal`) queda como cleanup A-4 en esa spec. | A-4, soporte |
| `specs/moneda-region` (`b0a6dd868640`) | Los previews de correo dejan de forzar USD; el correo usa `orders.currency` (BOB) y `formatMoney`. No cambia el default ni el snapshot. | AC de moneda, previews |
| `specs/storefront` (`1fc008122b26`) | `/pedido/[token]` acepta el token de correo; el `link`/claim sigue exigiendo sesión+email verificado; el token de correo no cambia el 404 uniforme. | AC-SF-15/21 |

## Criterios de aceptación (medibles)

> Convención: `SENTINEL-*` = valor único inyectado por el test; `EM` = email. Todo AC tiene test; los de nivel 3 corren contra Postgres real (`test:pg`) y los de DNS son verificación manual del dev.

**AC-EM-01 — Registro y allowlist.** El registro expone exactamente los 7 IDs; cada evento declara su allowlist; un `{{noExiste}}` en cualquier evento → `UNKNOWN_VARIABLE` y **no** se emite HTML/texto. `{{orderUrl}}` en `cuenta.email_verify` → `UNKNOWN_VARIABLE`. Test unitario.

**AC-EM-02 — Plantilla vacía y límites.** Asunto/cuerpo vacíos o solo whitespace → `VALIDATION_FAILED` (Admin) / `EMPTY_TEMPLATE` (renderer); asunto 200 OK / 201 rechazo; cuerpo 20.000 OK / 20.001 rechazo; valor de variable sobre su límite → `VALUE_TOO_LONG`; `\r`/`\n` en asunto → `SUBJECT_INVALID`.

**AC-EM-03 — Variable faltante.** Una plantilla que usa `{{verifyUrl}}` sin valor en el mensaje → `MISSING_VARIABLE`; una de cuenta/refund sin su variable de acción requerida → `MISSING_REQUIRED_IN_BODY`; una de pedido sin `orderUrl` en el cuerpo **sí** es válida (el bloque trae el CTA).

**AC-EM-04 — HTML hostil y escape.** `fullName = "<script>alert(1)</script>"` → el HTML contiene `&lt;script&gt;` y **no** `<script>`; `"`/`'`/`&` escapados; el texto plano contiene el literal; un cuerpo con `<img onerror=...>` se muestra como texto (nunca se interpreta); la preview no ejecuta scripts (iframe `sandbox`). Test unitario + inspección.

**AC-EM-05 — URLs.** `verifyUrl`/`resetUrl`/`createPasswordUrl`/`loginUrl`/`forgotUrl`/`orderUrl`/`supportUrl`:
- `javascript:alert(1)`, `data:text/html,...`, `http://user:pass@host`, host vacío → `INVALID_URL`.
- `https://playnexstore.com/...` y `http://localhost:3000/...` (dev) → OK.
- En HTML se renderizan como `<a href="...">` con `rel="noopener noreferrer"`; en texto, URL cruda. Sin `javascript:`.

**AC-EM-06 — Una sola pasada.** `orderCode = "{{fullName}}"` → la salida contiene el literal `{{fullName}}`, **no** el nombre; un valor no se re-expande.

**AC-EM-07 — HTML + texto + asunto + bloque.** Para cada evento, el default renderiza `subject` (1..200, una línea), `html` (`<!doctype html>`, `lang="es"`, logo con `alt`, CSS inline, sin `<script>`) y `text` (sin tags, con URLs); los pedidos incluyen el bloque (código, ítems, total BOB, CTA, soporte) y **no** incluyen `content`, `input_data`, `failure_reason` ni IDs internos; el footer no tiene `#` ni año fijo.

**AC-EM-08 — Defaults, override y reset.** Sin fila activa → default; `publish` → efectivo custom (`source=custom`); `reset` → `is_active=false` y vuelve al default (`source=default`); el historial conserva la versión custom y la `reset`; `readVersion` devuelve el snapshot; restaurar publica una nueva versión con `restored_from_version`.

**AC-EM-09 — Versión y concurrencia.** Dos `publishTemplateAction` con `expectedVersion=3`: uno gana (versión 4), el otro → `TEMPLATE_CONFLICT` (409); el segundo no escribe; la fila/versión/audit quedan consistentes. Test nivel 3.

**AC-EM-10 — Auditoría append-only.** Cada publish/reset/test-send inserta `audit_log` con actor, IP, acción, evento/versión y resultado (sin asunto/cuerpo/token); `email_template_versions` tiene una fila por cambio; el rol de app no puede UPDATE/DELETE en `email_template_versions`/`audit_log`; el trigger lo bloquea. Test de grants.

**AC-EM-11 — Authz.** Sin sesión → 401; sesión no admin → 403 y **cero** escrituras/audit; admin → OK. El cliente no decide el rol. Test nivel 3.

**AC-EM-12 — Preview.** La preview del Admin se actualiza al tipear sin llamada al servidor, muestra HTML en iframe `sandbox` (sin `allow-scripts`) y texto; un error de variable se muestra inline y no produce HTML; el sample no contiene credenciales ni tokens reales.

**AC-EM-13 — Test-send.** `sendTestEmailAction` envía **solo** a `session.email` (un `to` inyectado en el body se ignora/rechaza); el asunto lleva `[PRUEBA]`; el contenido es el draft/efectivo con samples; sin SMTP → `SMTP_NOT_CONFIGURED` y **no** llama al transporte; el 6.º envío en 1 h → `RATE_LIMITED` con `Retry-After`; el audit registra el intento y el resultado (sin cuerpo/token). Test nivel 3.

**AC-EM-14 — Status SMTP sin valores.** `configured=true` con host/user/pass; `false` si falta `SMTP_PASS`; la respuesta/DOM no incluye **ningún valor** de configuración (host, usuario, password); los nombres `SMTP_*` solo pueden aparecer como ayuda estática, nunca leídos de env en la respuesta; la página solo muestra “Configurado/No configurado” y ayuda; el password nunca se lee de la DB. Test unitario + inspección.

**AC-EM-15 — Cero credenciales en correo/cola.** Para un pedido con credenciales `SENTINEL-*`:
- ninguna fila de `jobs` tiene `SENTINEL` en `payload::text` (query directa);
- el `html`/`text` enviado no contiene `SENTINEL`;
- el `OrderEmailSystemBlock`/mensaje no tiene campo de contenido; `loadOrderEmailData` no consulta `deliveries`/`content_enc`;
- el token de correo no aparece en `jobs.payload`, logs ni audit. Test nivel 3 (`email-outbox-sentinel`).

**AC-EM-16 — Manual pendiente.** Un pedido pagado con ítems manuales, al release (`consumeRelease`) → job `email/pedido.manual_pendiente` con dedup `email:pedido.manual_pendiente:<orderId>`, en la misma TX (si la TX revierte, no queda job); el worker envía el default/manual; un pedido solo automático **no** lo recibe; un segundo release no duplica (pending/processing/done). Test nivel 3.

**AC-EM-17 — Automático listo.** Un pedido con ítems automáticos: al quedar `delivered` el último (own stock en `consumeRelease` o proveedor en `completeProviderDelivery`) → job `email/pedido.automatico_listo` con dedup, misma TX; un pedido solo manual no lo recibe; un automático `failed` no lo dispara; un mixto recibe manual + automático (uno cada uno). Test nivel 3.

**AC-EM-18 — Token del invitado.** El correo de un pedido `user_id IS NULL` incluye `/pedido/<token>`; en DB solo `sha256(token)` (`order_access_tokens`), `purpose=email_delivery`, `expires_at` futuro; el raw no está en DB/jobs/logs; `/pedido/<token>` responde 200 y revela; expirado/revocado/otro pedido → 404 uniforme; registrado → `/cuenta/ordenes` sin token; el token se acepta por `getOrderByAccessToken`/`getOrderDeliveryView` sin aflojar el timing-safe. Test nivel 3 + concurrencia de lectura.

**AC-EM-19 — Datos del pedido.** El correo muestra `orderCode`, ítems (`productTitle`, `variantName`, `quantity`, `lineTotal`), total `formatMoney(total, currency)` (BOB hoy) y el estado; **no** muestra `input_data`, `failure_reason`, `content_enc`, IDs internos ni datos de otro usuario; el enlace de soporte apunta a `/soporte` y el contacto (email/WhatsApp) sale de `store_settings` (nunca `TU_NUMERO`); un pedido sin soporte configurado omite el contacto o usa `/soporte`, sin link roto.

**AC-EM-20 — MIME y headers.** `SmtpTransport` arma `multipart/alternative` con límites/boundary, `text/plain` + `text/html` base64, `Subject` RFC 2047, `Date`, `Message-ID` del dominio, `From`/`Reply-To`, `EHLO` de `SMTP_HELO` (no `localhost` en prod), dot-stuffing; un asunto con acentos/no-ASCII se decodifica correctamente; el `providerMessageId` es el `Message-ID`. Test unitario del MIME + fake socket.

**AC-EM-21 — Dispatcher del tick.** `email-tick` procesa `pagos.refund_state` + los 2 de pedido; lock único; un tick solapado no procesa; un tipo desconocido → `dead` con razón; el `{data}` de la respuesta mantiene/agrega keys sin romper `ops`; ≤10 jobs/corrida; sin regresión del refund. Test nivel 3.

**AC-EM-22 — Entregabilidad.** `docs/email/deliverability.md` contiene SPF/DKIM/DMARC/PTR, alias, límites y checklist; el dev envía el test a mail-tester/check-auth y obtiene `SPF=pass`, `DKIM=pass`, `DMARC=pass`; el `From` es del dominio de la tienda, no `@gmail.com`; el `NEXT_PUBLIC_APP_URL`/`SMTP_*` están en `.env.example` y `docs/ops/env-produccion.md`. Verificación manual firmada en el recibo.

**AC-EM-23 — App URL.** En producción, build sin `NEXT_PUBLIC_APP_URL` falla con mensaje accionable (guard build-time); runtime sin la var → error explícito (no `localhost`); en dev, fallback documentado; los links del correo son absolutos y del dominio correcto.

**AC-EM-24 — No regresión y calidad.** Los tests existentes de checkout/entrega/cuenta/admin/ops/storefront siguen verdes; no se relaja ningún assert (si uno está mal, se declara acá antes); `npm run lint`, `npm run build` (typecheck) verdes; sin `any`/casts para silenciar; `test:migrations`/`test:pg`/`test:pg-grants` verdes; migración aditiva y rollback documentado.

**AC-EM-25 — Mutation (camino crítico).** Mutation sobre el renderer/validación (allowlist, escape, URL, required) y el resolver del token: los mutantes que rompen seguridad/validación son detectados (no sobreviven); se corre el `mutation:*` correspondiente y se adjunta el reporte al recibo.

## Testing (segundo eje)

| Dimensión | ¿Aplica? | Cómo | Nivel |
|---|---|---|---|
| Flujo feliz | Sí | Admin publica → correo de pedido manual/automático → link → página revela | 2–3 |
| Fallo de dependencia | Sí | SMTP caído → `pending`+backoff; sin SMTP → `SMTP_NOT_CONFIGURED`; DB caída al resolver → retry/dead | 3 |
| Entradas inválidas | Sí | variable no permitida/faltante, vacía, larga, URL `javascript:`, HTML hostil | 1–2 |
| Autorización | Sí | no-admin 403, sin sesión 401, token de otro pedido/expirado/revocado | 3 |
| Idempotencia | Sí | doble release/entrega, doble tick, doble publish con la misma versión | 3 |
| Orden/concurrencia | Sí | dos publishes, dos releases, dos consumos de token, ticks solapados | 3 |
| Tiempo | Sí | token expirado, backoff, rate limit del test-send | 2–3 |
| Estado parcial | Sí | TX revertida no deja job; job `processing` caído → `pending`; token huérfano expira | 3 |
| Datos límite | Sí | total 0, BOB, 20.000 caracteres, 200 asunto, ítems 1..N, sin soporte | 2–3 |

- Nivel 3 obligatorio en: outbox, eventos de pedido, token, no-credential sentinel, dispatcher/lock, admin publish/audit. Nivel 2 en render/admin UI. Nivel 1 en utilidades puras (escape, URL, formato).
- BD efímera local Docker (`test:pg`); QA = PROD solo migraciones; nunca un target de tests.

## Orden de apply (alto nivel; el detalle va en `tasks.md`)

1. Migración + grants + tests de esquema.
2. `src/lib/email/**`: registro/allowlist, defaults, samples, renderer, validación, tests puros + mutation.
3. Admin: data/actions/view/page/nav/status; tests de authz/validación/versión/audit/test-send.
4. SMTP/MIME + puerto/adaptador; tests de headers/partes.
5. Correos de cuenta/refund con el renderer; no regresión.
6. Token de invitado + lector de datos de pedido; tests de acceso.
7. Eventos/outbox + worker + dispatcher; tests de flujo/sentinel/dedup.
8. Previews React Email alineadas; `NEXT_PUBLIC_APP_URL` guard; `.env.example`/docs.
9. Enmiendas en sus ciclos (no en este apply).

## Deuda / riesgos aceptados

| Tema | Por qué | Dueño | Disparador |
|---|---|---|---|
| Cap de Gmail y rebotes/quejas | No hay webhook de rebote; el cap es del proveedor | dev/ops | Volumen > 80% o quejas |
| Token de correo persistente (no one-time) | La one-time es un endurecimiento posterior; el enlace del correo debe durar | dev (adenda ronda 2) | Incidente o auditoría |
| Sin log de envíos por evento | El outbox/logs cubren; persistir el HTML es PII | dev | Auditoría de entregas |
| Rate limit en memoria | Multi-réplica lo debilita | dev/ops | Réplicas > 1 |
| `WHATSAPP_PHONE_NUMBER` en UI viva | Fuera de esta spec | `specs/admin-soporte` | Cleanup A-4 |
| `accessToken` en `idempotency_keys.response` | Deuda pre-existente | `specs/checkout` | Auditoría de secretos |
| Links legales reales | No hay rutas/contenido | dev/legal | Publicación de Términos/Privacidad |
| Proveedor transaccional (Resend/SES) | Cambio de infra/costo | dev/ops | Reputación/volumen |
| Previews React Email vs renderer | Dos representaciones; se alinean a los defaults | dev | Deriva visual |

## Paths en scope

- `specs/plantillas-correo/**`
- `src/lib/email/**`
- `src/lib/account/links.ts`
- `src/lib/account/rate-limit-keys.ts`
- `src/lib/errors/codes.ts`
- `src/features/checkout/lib/email/**`
- `src/features/checkout/lib/order-access.ts`
- `src/features/cuenta/lib/email.ts`
- `src/features/cuenta/lib/smtp-transport.ts`
- `src/features/entrega/application/consume-release.ts`
- `src/features/entrega/application/deliver-own-stock.ts`
- `src/features/entrega/application/complete-provider-delivery.ts`
- `src/features/entrega/application/get-order-delivery-view.ts`
- `src/features/admin/actions/email-templates.ts`
- `src/features/admin/application/email-templates.ts`
- `src/features/admin/application/config.ts`
- `src/features/admin/components/admin-email-templates-view.tsx`
- `src/features/admin/components/admin-nav-icons.tsx`
- `src/features/admin/components/admin-sidebar.tsx`
- `src/features/admin/components/admin-config-view.tsx`
- `src/features/admin/data/admin-mutation.ts`
- `src/app/(admin)/admin/plantillas-email/page.tsx`
- `src/app/api/internal/jobs/email-tick/route.ts`
- `emails/pedido-entrega-manual-pendiente.tsx`
- `emails/pedido-entrega-automatica-listo.tsx`
- `emails/credenciales-entrega-automatica.tsx`
- `emails/components/email-shell.tsx`
- `emails/components/order-summary.tsx`
- `emails/lib/email-brand.ts`
- `emails/lib/email-links.ts`
- `data/order-confirmation.ts`
- `data/order-confirmation.types.ts`
- `db/migrations/0022_email_templates.sql`
- `db/schema.sql`
- `.env.example`
- `next.config.ts`
- `scripts/check-public-env.mjs`
- `docs/email/deliverability.md`
- `docs/ops/env-produccion.md`
- `tests/checkout/**`
- `tests/entrega/**`
- `tests/admin/**`
- `tests/ops/**`
- `tests/cuenta/**`
- `tests/lib/**`
- `tests/storefront/**`

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `project.mdc`, `patterns-by-layer.mdc`, `frontend-layers.mdc`, `codegraph.mdc`, `engram.mdc`, `explore-first.mdc`; skills `nextjs-reference` (+ `rol-por-archivo.md`), `database`, `backend-reference` (+ `jobs-scheduling.md`), `frontend-reference`, `error-contract`, `test-infra`, `mutation-testing`, `anti-slop`.

## Aprobado por dev: PENDIENTE

## Enmiendas (reconciliación 2026-12-14)

> Se registran las enmiendas ya descritas por `specs/paginas-html` y `specs/home-editable` (R8), sin agregar contrato nuevo. Re-sello autorizado por escrito por el dev.

| Origen | Sección / línea afectada | Enmienda |
|---|---|---|
| `specs/paginas-html` | AC-EM-08 y shell del correo | Links legales desde `getPublishedLegalLinks()`; se omiten si no están publicadas; correo usa el helper. |
| `specs/home-editable` | `EmailShell` | El `EmailShell` deja de leer `shopHomeMocks.footerGroups`; consume `getPublishedLegalLinks()` (links legales; omitir no publicadas) y el WhatsApp de `store_settings`; sin `TU_NUMERO`. |

Aprobado por dev: 2026-12-14 sha256:d1c33327c435
