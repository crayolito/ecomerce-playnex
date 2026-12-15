# Design — Plantillas de correo editables por evento

> Feature: `plantillas-correo` · Fecha: 2026-12-13 · Worktree: `/root/proyectos/playnex-plantillas-correo` · Rama: `feat/plantillas-correo` · Base: `57ef7b7` (merge de `google-login`, migración `0021`).
> Insumos: `specs/plantillas-correo/spec.md` (sellada, `sha256:57ad054a5a72`, 25 ACs, D1–D14) + `specs/plantillas-correo/explore.md` (riesgo ALTO).
> Esta sesión escribe **solo** `specs/plantillas-correo/design.md`. No toca `src/**`, `db/**`, `emails/**`, `tests/**` ni el sello de la spec.
> **No sella**: el cierre es `## Aprobado por dev: PENDIENTE`. Sella el dev en el checkpoint.

## Nota de base (no bloqueante)

La spec declara base `27f54ca`; este worktree está en `57ef7b7`, un commit **encima** de esa base (el propio commit de la spec, `docs(specs): spec de plantillas-correo`). Diferencia = documentación, cero código. Todo el diseño está medido contra `57ef7b7`.

---

## 0. Lectura del repo (evidencia, sin inventar)

Verificado leyendo el código de este worktree (no de memoria):

| Hecho verificado | Evidencia |
|---|---|
| El puerto solo manda `text`; asunto y cuerpo hardcodeados | `src/features/checkout/lib/email/transactional-email.ts:74-150` (`subjectFor`, `renderText`) |
| El `from` del correo es `SMTP_USER` (`@gmail.com`) | `transactional-email.ts:94` |
| SMTP crudo sobre `node:net`/`node:tls`, `EHLO localhost`, `Content-Type: text/plain` | `src/features/cuenta/lib/smtp-transport.ts:176`, `:201-210` |
| Ya existen `encodeSubject` (RFC 2047), `sanitizeHeaderValue`, `dotStuff` | `smtp-transport.ts:88-129` |
| `jobs.payload` es `jsonb`; dedup único parcial `uq_jobs_dedup` solo sobre `pending`/`processing` | `db/migrations/0001_baseline.sql:701-720` |
| Backoff existente: `min(attempts*30s, 10min)` | `src/features/entrega/data/jobs.ts:99-107` (`requeueJob`) |
| `uuidv7()`, `citext`, triggers `forbid_mutation()`, grants por rol con `DO $$` + `pg_roles` | `0001_baseline.sql:45`, `0006_antifraude.sql:96-99`, `0021_google_login.sql:22-35` |
| `SessionDTO` es `{ userId, role }` — **no tiene `email`** | `src/lib/session/types.ts:2` |
| `ActionErrorShape` **no transporta `retryAfterSec`** | `src/lib/errors/action-error.ts:3-12` |
| El dump canónico de esquema es `.cursor/skills/database/schema/schema.sql` (dbmate `schema_file`) | `.dbmate.yml`, `scripts/dbmate.mjs:33-36` |
| `src/lib` no puede importar `src/features` ni `src/app` | `.cursor/dependency-cruiser.cjs` → `compartido-no-importa-features` |
| `src/lib/db/queryable.ts` existe justamente para eso | `src/lib/db/queryable.ts` |
| Registry de ticks en `src/lib/ops/tick-registry.ts` (`email-tick`: `queryBudget: 20`, lock `4247001`, `batchLimit` refund 10) | `src/lib/ops/tick-registry.ts:106-129` |
| `tests/ops/tick-registry.test.mjs:128` fija `REFUND_EMAIL_TICK_LIMIT` leído de `refund-state-email.ts` | ídem |
| `z.enum(CONST_ARRAY)` es el patrón vigente (zod 4.6.7) | `src/features/admin/application/list-orders.ts:42` |
| Clases UI admin centralizadas | `src/features/admin/lib/admin-ui.ts` (`ADMIN_CTA_CLASS`, `ADMIN_INPUT_CLASS`, …) |

No hay `.codegraph/` utilizable en este worktree (solo `.gitignore`): la exploración fue lectura directa + `rg`, igual que en `explore.md`.

---

## 1. Mapa de capas y archivos

Dirección de dependencias: `app/ → features/ → lib/`; `lib/` nunca importa `features/` (`dependency-cruiser`). Todo lo que el renderer necesita para pintar HTML es **isomorfo** (sin `server-only`, sin `pg`), porque la preview del Admin corre en el cliente.

### 1.1 Dominio puro compartido — `src/lib/email/**` (isomorfo)

| Archivo (nuevo) | Capa | Exporta |
|---|---|---|
| `src/lib/email/types.ts` | domain | `EMAIL_EVENT_IDS`, `EmailEventId`, `EmailVariableKind`, `EmailVariableSpec`, `EmailEventSpec`, `EmailVariables`, `OrderEmailSystemItem`, `OrderEmailSystemBlock`, `TemplateErrorCode`, `RenderedEmail`, `TemplateValidationError`, `RenderResult` |
| `src/lib/email/events.ts` | domain | `EMAIL_EVENT_SPECS: readonly EmailEventSpec[]`, `eventSpec(id: EmailEventId): EmailEventSpec`, `allowlistFor(id: EmailEventId): readonly EmailVariableSpec[]` |
| `src/lib/email/validate.ts` | domain | `escapeHtml(v: string): string`, `assertHttpUrl(v: string): boolean`, `sanitizeTextValue(v: string, max: number): {ok: true; value: string} \| {ok: false; code: TemplateErrorCode}`, `scanTemplateTokens(subject: string, body: string): string[]`, `validateSubject(v: string): TemplateErrorCode \| null`, `validateBody(v: string): TemplateErrorCode \| null` |
| `src/lib/email/render.ts` | domain | `renderEmail(input: RenderInput): RenderResult` |
| `src/lib/email/labels.ts` | domain | `itemStatusLabel(s: string): string`, `deliveryTypeLabel(t: string): string` (uniones literales locales: `src/lib` **no** puede importar `features/entrega/domain/types` — `compartido-no-importa-features`; el fallback es el valor crudo para no inventar etiqueta) |
| `src/lib/email/defaults.ts` | domain | `EMAIL_DEFAULTS: Record<EmailEventId, EmailDefault>`, `defaultTemplateFor(id: EmailEventId): EmailDefault` |
| `src/lib/email/samples.ts` | domain | `sampleVariablesFor(id: EmailEventId): EmailVariables`, `sampleOrderSystemBlock(): OrderEmailSystemBlock` |
| `src/lib/email/brand.ts` | domain | `emailBrand` (fuente única de hex del correo) |
| `src/lib/email/app-url.ts` | domain | `getAppUrl(env?: EnvLike): string`, `assertPublicAppUrl(env: EnvLike, opts: { mode: "build" \| "runtime" }): string` |

### 1.2 Infra compartida — `src/lib/email/**` (`import "server-only"`)

| Archivo (nuevo) | Capa | Exporta |
|---|---|---|
| `src/lib/email/template-store.ts` | data/repository | `EmailTemplateRecord`, `EffectiveEmailTemplate`, `EmailTemplateVersionRecord`, `readEffectiveTemplate(db: Queryable, id: EmailEventId)`, `listTemplateSummaries(db)`, `readTemplateHistory(db, id, limit?)`, `readTemplateVersion(db, id, version)` |
| `src/lib/email/smtp-config.ts` | infra/config | `SmtpRuntimeConfig`, `readSmtpConfig(env?): SmtpRuntimeConfig \| null`, `isSmtpConfigured(env?): boolean`, `SMTP_DEFAULTS` |

`Queryable` sale de `src/lib/db/queryable.ts` (ya existe; `src/lib` no puede importar `features/entrega/data/db.ts`).

### 1.3 Puerto y adaptador de correo — `src/features/checkout/lib/email/**`

| Archivo | Capa | Cambio |
|---|---|---|
| `transactional-email.ts` | application port + adapter | `TransactionalEmailMessage` agrega los 2 eventos de pedido y `system?: OrderEmailSystemBlock`; `createGmailSmtpEmailAdapter(opts)` ahora recibe `resolveTemplate` y `renderEmail`; `subjectFor`/`renderText` se retiran |
| `template-resolver.ts` (nuevo) | application | `createTemplateResolver(db: Queryable): (id: EmailEventId) => Promise<EffectiveEmailTemplate>` (sin cache: el publish se ve en el siguiente envío) |
| `order-email-data.ts` (nuevo) | application | `loadOrderEmailData(db, orderId): Promise<OrderEmailData>` — **sin** `deliveries`/`content_enc`/`input_data`/`failure_reason` |
| `order-email.ts` (nuevo) | application (worker handler) | `ORDER_EMAIL_JOB_TYPES`, `ClaimedOrderEmailJob`, `claimOrderEmailJobs`, `recoverStuckOrderEmailJobs`, `sendOrderEmailJob` |
| `email-tick.ts` (nuevo) | application (dispatcher) | `EMAIL_TICK_LIMIT`, `EMAIL_TICK_JOB_TYPES`, `EmailTickResult`, `runEmailTick` |
| `refund-state-email.ts` | application | extracción mecánica de `sendRefundStateEmailJob`; `REFUND_EMAIL_TICK_LIMIT` **se queda** (contrato de `tests/ops/tick-registry.test.mjs:128`); `runRefundEmailTick` sigue exportado y con el mismo resultado |

### 1.4 Entrega (outbox) — `src/features/entrega/**`

| Archivo | Capa | Cambio |
|---|---|---|
| `data/email-jobs.ts` (nuevo) | data | `ORDER_EMAIL_QUEUE`, `OrderEmailEvent`, `orderEmailDedupKey(event, orderId)`, `insertOrderEmailJob(db, {event, orderId}): Promise<boolean>` |
| `application/maybe-enqueue-order-email.ts` (nuevo) | application | `maybeEnqueueManualPending(db, orderId): Promise<boolean>`, `maybeEnqueueAutomaticReady(db, orderId): Promise<boolean>` (derivan el estado de `order_items`, no del `ReleaseOutcome`) |
| `application/consume-release.ts` | application | al final de la TX: `maybeEnqueueManualPending` + `maybeEnqueueAutomaticReady` |
| `application/complete-provider-delivery.ts` | application | tras la transición de estado: `maybeEnqueueAutomaticReady` |

### 1.5 Cuenta (SMTP/MIME) — `src/features/cuenta/lib/**`

| Archivo | Capa | Cambio |
|---|---|---|
| `smtp-transport.ts` | infra | `SmtpSendInput` agrega `html?`/`replyTo?`; `SmtpTransportConfig` agrega `helo`, `messageIdDomain`; `sendMail` arma `multipart/alternative`; `Message-ID` generado y devuelto |
| `email.ts` | composition root | `getTransactionalEmailPort(env?, db?)`: inyecta `createTemplateResolver(db)` + `renderEmail` + transporte con `helo`/`messageIdDomain` |

### 1.6 Admin — `src/features/admin/**` + ruta

| Archivo | Capa | Cambio |
|---|---|---|
| `data/email-templates.ts` (nuevo) | data | `publishTemplateRow`, `resetTemplateRow`, `readActorEmail`, `insertTestSendAudit` |
| `data/admin-mutation.ts` | data (framework admin) | se agrega `runAdminAction` (authz + rate limit configurable + **efecto fuera de TX** + audit en TX corta) |
| `application/email-templates.ts` (nuevo) | application | schemas Zod + `listEmailTemplates`, `readEmailTemplate`, `readTemplateVersion`, `publishTemplate`, `resetTemplate`, `sendTestEmail` |
| `actions/email-templates.ts` (nuevo, `"use server"`) | action | `publishTemplateAction`, `resetTemplateAction`, `sendTestEmailAction`, `readVersionAction` |
| `application/config.ts` | application | `getConfigOverview` agrega `emailSmtpConfigured: boolean` (desde env, nunca desde la DB) |
| `components/admin-email-templates-view.tsx` (nuevo) | UI (client) | lista + editor + preview + historial + prueba |
| `components/admin-nav-icons.tsx` | UI | `AdminEmailIcon` |
| `components/admin-sidebar.tsx` | UI | item `plantillas-email` |
| `components/admin-config-view.tsx` | UI | card “Correo transaccional” con estado + link |
| `src/app/(admin)/admin/plantillas-email/page.tsx` (nuevo) | RSC | `getSession` → `redirect` (mismo patrón que `configuracion/page.tsx`) |

### 1.7 Acceso por token — `src/features/checkout/lib/order-access.ts`

Se agrega (mismo archivo, que ya es el dueño de la resolución del token):

```ts
export const EMAIL_DELIVERY_TOKEN_TTL_DAYS = 30;
export async function issueEmailDeliveryToken(db: Queryable, input: { orderId: string; now?: Date }): Promise<{ plaintext: string; expiresAt: Date }>;
export async function resolveEmailDeliveryToken(db: Queryable, plaintext: string, now?: Date): Promise<{ orderId: string } | null>;
export async function purgeExpiredOrderAccessTokens(db: Queryable, input: { now: Date; limit?: number }): Promise<number>;
```

`getOrderByAccessToken` no cambia de firma ni de códigos: intenta `orders.access_token_hash` y, si no hay fila, el token de correo. Toda falla sigue siendo `ORDER_NOT_FOUND` (404 uniforme).

### 1.8 Config, docs, migración

| Archivo | Cambio |
|---|---|
| `db/migrations/0022_email_templates.sql` (nuevo) | 3 tablas + trigger + grants (§3) |
| `next.config.ts` | `assertPublicAppUrl(process.env, { mode: "build" })` al cargar la config |
| `scripts/check-public-env.mjs` (nuevo) | chequeo suelto para CI/deploy: exit 1 con mensaje accionable |
| `.env.example` | `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_HELO`, `SMTP_REPLY_TO` (comentadas, sin valores) |
| `docs/email/deliverability.md` (nuevo) | SPF/DKIM/DMARC/PTR, alias, límites y checklist |
| `docs/ops/env-produccion.md` | **regenerado**: `node scripts/audit-env.mjs --write docs/ops/env-produccion.md` (es un artefacto generado, no se edita a mano) |
| `src/lib/errors/codes.ts` | 5 códigos nuevos (§2.6) |
| `src/lib/errors/action-error.ts` | `retryAfterSec?: number` en `ActionErrorShape.error` (ver Checkpoint) |

---

## 2. Contrato del motor de plantillas

### 2.1 Tipos (`src/lib/email/types.ts`)

```ts
export const EMAIL_EVENT_IDS = [
  "cuenta.email_verify",
  "cuenta.password_reset",
  "cuenta.google_only",
  "cuenta.account_exists",
  "pagos.refund_state",
  "pedido.manual_pendiente",
  "pedido.automatico_listo",
] as const;
export type EmailEventId = (typeof EMAIL_EVENT_IDS)[number];

export type EmailVariableKind = "text" | "url";
export type EmailVariableSpec = {
  readonly name: string;
  readonly kind: EmailVariableKind;
  readonly maxLength: number;
  readonly requiredInBody: boolean;
};
export type EmailEventSpec = {
  readonly id: EmailEventId;
  readonly audience: "cuenta" | "pagos" | "pedido";
  readonly variables: readonly EmailVariableSpec[];
  readonly systemBlock: "none" | "order";
};

export type EmailVariables = Readonly<Record<string, string>>;

export type OrderEmailSystemItem = {
  productTitle: string;
  variantName: string;
  quantity: number;
  lineTotal: string;
  statusLabel: string;
  deliveryLabel: string;
};
export type OrderEmailSystemBlock = {
  orderCode: string;
  items: readonly OrderEmailSystemItem[];
  total: string;
  orderUrl: string;
  supportUrl: string;
  supportEmail: string | null;
};

export type TemplateErrorCode =
  | "EMPTY_TEMPLATE" | "TEMPLATE_TOO_LONG" | "UNKNOWN_VARIABLE" | "MISSING_VARIABLE"
  | "MISSING_REQUIRED_IN_BODY" | "VALUE_TOO_LONG" | "INVALID_VALUE" | "INVALID_URL"
  | "SUBJECT_INVALID";

export type RenderedEmail = { ok: true; subject: string; html: string; text: string };
export type TemplateValidationError = { ok: false; code: TemplateErrorCode; variable?: string };
export type RenderResult = RenderedEmail | TemplateValidationError;

export type RenderInput = {
  eventId: EmailEventId;
  subject: string;
  bodyText: string;
  variables: EmailVariables;
  system?: OrderEmailSystemBlock;
  context: {
    appUrl: string;
    storeName: string;
    supportEmail: string | null;
    supportUrl: string;
    year: number;
  };
};
```

### 2.2 Registro y allowlist (`events.ts`)

| Evento | Variables (`kind`, `maxLength`, `requiredInBody`) |
|---|---|
| `cuenta.email_verify` | `fullName` (text, 80, false), `verifyUrl` (url, 500, **true**), `expiresInHours` (text, 10, false) |
| `cuenta.password_reset` | `fullName` (80), `resetUrl` (url, 500, **true**), `expiresInMinutes` (10) |
| `cuenta.google_only` | `fullName` (80), `loginUrl` (url, 500, false), `createPasswordUrl` (url, 500, **true**), `expiresInMinutes` (10) |
| `cuenta.account_exists` | `fullName` (80), `loginUrl` (url, 500, **true**), `forgotUrl` (url, 500, false) |
| `pagos.refund_state` | `status` (text, 20, **true**), `orderCode` (text, 40, false) |
| `pedido.manual_pendiente` | `fullName` (80), `orderCode` (40), `orderTotal` (40), `orderUrl` (url, 500), `supportUrl` (url, 500) |
| `pedido.automatico_listo` | ídem `pedido.manual_pendiente` |

`systemBlock: "order"` en los dos de pedido; `"none"` en los demás. `fullName` nunca es `requiredInBody` (el admin puede no saludar); el worker **siempre** lo provee (nombre o `"cliente"`).

### 2.3 Gramática

- Único mecanismo: `{{nombre}}` con llaves dobles y nombre exacto de la allowlist del evento. Regex de token: `/\{\{\s*([A-Za-z][A-Za-z0-9_]{0,39})\s*\}\}/g`.
- **Sin condicionales, loops, partials ni expresiones.** `{{#if}}` **no se soporta**: no hay caso de uso (el bloque de sistema no es editable y siempre está) y agregarlo obliga a un parser real; queda fuera por anti-sobreingeniería.
- **Una sola pasada**: se sustituye sobre el string original con `String.prototype.replace(re, fn)`. El texto de reemplazo no se re-escanea (garantía del motor), así que `orderCode = "{{fullName}}"` sale literal (AC-EM-06).
- Un `{{` sin cierre no es token: se trata como texto y el renderer no falla.

### 2.4 Sanitización y escape

| Caso | Regla |
|---|---|
| Variables `text` | `trim()`, colapsar `\r\n?` a un espacio, quitar `\u0000`; `length > maxLength` → `VALUE_TOO_LONG` |
| Variables `url` | además: `new URL(v)`; protocolo ∈ `{http:, https:}`; `username === "" && password === ""`; `hostname !== ""`; cualquier `\s` → `INVALID_VALUE`; falla → `INVALID_URL` |
| Interpolación en HTML | `escapeHtml` en **todos** los valores: `&`→`&amp;` primero, luego `<`→`&lt;`, `>`→`&gt;`, `"`→`&quot;`, `'`→`&#39;` |
| Interpolación en texto | valor literal (sin escape) |
| Cuerpo editable | nunca se interpreta como HTML: se escapa y se inserta en `<div>` con párrafos separados por línea en blanco. `{{...}}` es lo único que se sustituye |
| Enlaces | `<a href="{url escapada}" rel="noopener noreferrer">`; solo URLs ya validadas como `http(s)` |

Orden de errores (determinista, primero gana):

1. `SUBJECT_INVALID` — asunto vacío/whitespace, `\r`/`\n`, o `btrim(length) > 200`.
2. `EMPTY_TEMPLATE` — cuerpo vacío o solo whitespace.
3. `TEMPLATE_TOO_LONG` — cuerpo `> 20_000` (tras `trim`).
4. `UNKNOWN_VARIABLE` — token usado que no está en la allowlist del evento (primer token en orden de aparición; `subject` antes que `body`).
5. `MISSING_REQUIRED_IN_BODY` — variable con `requiredInBody` que no aparece como token en el **cuerpo**.
6. Por cada variable usada, en orden del registro: `MISSING_VARIABLE` (no vino en `variables`), `INVALID_VALUE`, `VALUE_TOO_LONG`, `INVALID_URL`.

Nunca se devuelve HTML parcial cuando hay error (`ok: false` no trae `html`/`text`): AC-EM-01/02/12.

### 2.5 HTML y texto generados

- HTML: `<!doctype html><html lang="es">`, `<meta charset="utf-8">`, `<meta name="viewport" content="width=device-width,initial-scale=1">`, shell de 560 px con CSS **inline** (hex desde `src/lib/email/brand.ts`), logo `${appUrl}/brand/logo.jpeg` con `alt="PlayNexStore"`, y footer: nombre de tienda, `supportEmail` (si existe) + link a `supportUrl`, año dinámico (`context.year`), leyenda “Recibís este correo porque hiciste una compra o una acción en PlayNexStore”. Sin `<script>`, sin `<style>` inyectado, sin `on*`, sin `dangerouslySetInnerHTML`.
- Bloque de sistema (solo `systemBlock === "order"`): tabla de ítems (`productTitle` — `variantName` × `quantity` — `lineTotal` — `statusLabel` — `deliveryLabel`), `orderCode`, `total`, CTA fijo `<a href={orderUrl}>Ver mi pedido</a>` y soporte. **No** acepta `content`, `input_data`, `failure_reason` ni IDs.
- Texto: mismo cuerpo sin tags, URLs crudas, párrafos separados por línea en blanco, ítems del bloque en líneas `"— …"`.
- Asunto: una línea, interpolado, `sanitizeHeaderValue` en el SMTP y RFC 2047 (`encodeSubject`) si hay no-ASCII.

### 2.6 Códigos de error nuevos (`src/lib/errors/codes.ts`)

| Código | HTTP | Dónde nace |
|---|---|---|
| `TEMPLATE_CONFLICT` | 409 | `publishTemplate`/`resetTemplate` con `expectedVersion` viejo (AC-EM-09) |
| `TEMPLATE_INVALID` | 422 | el adaptador recibe una plantilla publicada que no renderiza (dato corrupto) → `retryable: false` |
| `SMTP_NOT_CONFIGURED` | 503 | `sendTestEmail` sin host/user/pass (AC-EM-13) |
| `SMTP_CONFIG_MISSING` | 500 | el adaptador al enviar sin config (equivalente al `code` string actual, ahora tipado) |
| `SMTP_SEND_FAILED` | 502 | fallo del transporte al enviar (`retryable: true`) |

`RATE_LIMITED` (429) y `VALIDATION_FAILED` (422) ya existen y se reusan. Los `TemplateErrorCode` del renderer **no** son códigos de API: la action los mapea a `VALIDATION_FAILED` con `fields` (`{ subject: [code] }` / `{ bodyText: [code] }`), como hace hoy `runAdminMutation.toValidationError`.

---

## 3. Esquema SQL — `db/migrations/0022_email_templates.sql`

Convenciones copiadas del baseline: `uuidv7()`, `citext` cuando aplica, `CHECK` inline, trigger `forbid_mutation()`, grants condicionados a la existencia del rol.

```sql
-- migrate:up

-- Plantillas de correo por evento (specs/plantillas-correo D4).
-- `email_templates` = personalización ACTIVA; sin fila activa ⇒ default de código.
-- `email_template_versions` = historial append-only (snapshot exacto al publicar/resetear).
CREATE TABLE email_templates (
  key              text PRIMARY KEY,
  event_type       text NOT NULL UNIQUE CHECK (event_type IN (
                     'cuenta.email_verify', 'cuenta.password_reset', 'cuenta.google_only',
                     'cuenta.account_exists', 'pagos.refund_state',
                     'pedido.manual_pendiente', 'pedido.automatico_listo')),
  subject          text NOT NULL CHECK (
                     char_length(btrim(subject)) BETWEEN 1 AND 200
                     AND subject !~ '[\r\n]'),
  body_text        text NOT NULL CHECK (
                     char_length(btrim(body_text)) BETWEEN 1 AND 20000
                     AND position(chr(0) in body_text) = 0),
  body_html        text NOT NULL CHECK (char_length(btrim(body_html)) > 0),
  variables_schema jsonb NOT NULL,
  is_active        boolean NOT NULL DEFAULT true,
  version          integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_email_templates_key_is_event CHECK (key = event_type)
);

CREATE TABLE email_template_versions (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  template_key          text NOT NULL REFERENCES email_templates(key) ON DELETE RESTRICT,
  version               integer NOT NULL CHECK (version >= 1),
  subject               text NOT NULL CHECK (
                          char_length(btrim(subject)) BETWEEN 1 AND 200
                          AND subject !~ '[\r\n]'),
  body_text             text NOT NULL CHECK (
                          char_length(btrim(body_text)) BETWEEN 1 AND 20000
                          AND position(chr(0) in body_text) = 0),
  body_html             text NOT NULL CHECK (char_length(btrim(body_html)) > 0),
  variables_schema      jsonb NOT NULL,
  change_kind           text NOT NULL CHECK (change_kind IN ('publish', 'reset')),
  restored_from_version integer CHECK (restored_from_version IS NULL OR restored_from_version >= 1),
  changed_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_email_template_versions UNIQUE (template_key, version),
  CONSTRAINT ck_email_template_versions_reset_shape
    CHECK (change_kind <> 'reset' OR restored_from_version IS NULL)
);

DROP TRIGGER IF EXISTS trg_email_template_versions_append_only ON email_template_versions;
CREATE TRIGGER trg_email_template_versions_append_only
  BEFORE UPDATE OR DELETE ON email_template_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Enlace de pedido para invitados (D3): solo el hash. El plaintext vive únicamente
-- en el correo enviado; nunca en jobs.payload, logs ni audit_log.
CREATE TABLE order_access_tokens (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id   uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  purpose    text NOT NULL DEFAULT 'email_delivery' CHECK (purpose IN ('email_delivery')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT ck_order_access_tokens_expiry CHECK (expires_at > created_at)
);

CREATE INDEX ix_order_access_tokens_order  ON order_access_tokens (order_id);
CREATE INDEX ix_order_access_tokens_expiry ON order_access_tokens (expires_at);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE         ON TABLE email_templates          TO playnex_app_prod;
    GRANT SELECT, INSERT                 ON TABLE email_template_versions TO playnex_app_prod; -- append-only
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE order_access_tokens      TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE         ON TABLE email_templates          TO playnex_app_qa;
    GRANT SELECT, INSERT                 ON TABLE email_template_versions TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE order_access_tokens      TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down

-- El rollback borra las personalizaciones publicadas y los tokens vivos.
-- En producción: dump de las 3 tablas ANTES de correr `down` (constitución → datos destructivos).
DROP TABLE IF EXISTS order_access_tokens;
DROP TABLE IF EXISTS email_template_versions;
DROP TABLE IF EXISTS email_templates;
```

Notas de esquema:

- **Sin seed y sin backfill** (defaults viven en código). `variables_schema` guarda el snapshot `[{name, kind, maxLength, requiredInBody}]` usado al publicar.
- `key = event_type` en v1 (D4): el `CHECK` evita que se desalineen sin migrar.
- `email_templates.version` arranca en 1 y lo incrementa publish/reset; `expectedVersion = 0` significa “todavía no hay fila”.
- El rol de app **no** tiene `UPDATE`/`DELETE` en `email_template_versions`; el trigger lo bloquea incluso si un grant futuro lo permite.
- `ON DELETE CASCADE` de `order_access_tokens.order_id` **no** borra negocio: solo enlaces; y un pedido no se borra (soft delete/tombstone). `ON DELETE RESTRICT` en la raíz de versiones conserva el historial.
- `db/schema.sql` **no** es el dump que escribe dbmate (ver Checkpoint): el canónico es `.cursor/skills/database/schema/schema.sql`.

---

## 4. Flujo de resolución en el worker

### 4.1 Payload y claim

El job **no** guarda `to`, ni token, ni HTML, ni variables:

```jsonc
// jobs(queue='email', type='pedido.manual_pendiente'|'pedido.automatico_listo')
{ "event": "pedido.manual_pendiente", "orderId": "<uuid>" }   // ≤ 2 KB, sin PII
```

`dedupe_key = email:<event>:<orderId>` (helper `orderEmailDedupKey`). `insertOrderEmailJob` usa `INSERT … ON CONFLICT DO NOTHING`, apoyado en `uq_jobs_dedup` (parcial sobre `pending`/`processing`); los estados terminales (`done`/`dead`) permiten re-encolar, y eso es correcto: un segundo release con el mismo `orderId` que logró enmendar un `dead` debe poder reenviar.

```sql
-- claim único para los 3 tipos (una sola pasada por el dispatcher)
WITH picked AS (
  SELECT id FROM jobs
   WHERE status = 'pending' AND run_at <= $1
     AND queue = 'email' AND type = ANY($3::text[])
   ORDER BY run_at ASC, id ASC
   FOR UPDATE SKIP LOCKED
   LIMIT $2
)
UPDATE jobs j
   SET status = 'processing', locked_at = $1, locked_by = $4, attempts = j.attempts + 1
  FROM picked WHERE j.id = picked.id
RETURNING j.id, j.type, j.dedup_key, j.payload, j.attempts, j.max_attempts
```

El `recover` de `processing` colgados se generaliza a `queue='email' AND type = ANY(...)` (misma ventana de 5 min).

### 4.2 Pasos del handler de pedido (`sendOrderEmailJob`)

1. Parsear payload en la frontera: `orderId` uuid válido y `event` ∈ los 2 tipos. Inválido → `markJobDead(job.id, "payload invalido")`.
2. `loadOrderEmailData(db, orderId)` — **una** query con `orders` + `LEFT JOIN users` + `LEFT JOIN order_items`, allowlist de columnas:
   `o.public_code, o.status, o.currency, o.total, o.user_id, o.guest_email, u.email, u.full_name, oi.product_title, oi.variant_name, oi.quantity, oi.line_total, oi.fulfillment_status, oi.fulfillment_type`.
   Devuelve `{ to, isGuest, fullName, orderCode, orderTotal, items, system }`. Nunca toca `deliveries`, `content_enc`, `input_data`, `failure_reason`.
3. Destinatario (`to`): `users.email` si hay `user_id`; si no, `guest_email`. Sin destinatario → `dead` (“sin destinatario”).
4. `orderUrl`:
   - registrado → `${appUrl}/cuenta/ordenes`
   - invitado → `issueEmailDeliveryToken(db, { orderId })` → `${appUrl}/pedido/${plaintext}`
   El token se genera **en el worker**, `purpose='email_delivery'`, `expires_at = now + 30 días`. Solo se persiste `sha256` (32 bytes). El plaintext vive en la variable, entra al HTML y **no** se loguea ni se guarda en `jobs`, `audit_log` ni `email_template_versions`.
   Un reintento del mismo job emite un token **nuevo** (cada uno válido hasta expirar); cota: `max_attempts` (8) filas por pedido, y las vencidas se purgan (§4.4).
5. Variables: `fullName` = `full_name` normalizado (o `"cliente"`), `orderCode` = `public_code`, `orderTotal` = `formatMoney(total, currency)` con `currency` validada por `isStoreCurrency` (`orders.currency` es `char(3)` `CHECK (currency='BOB')` hoy → sale `BOB 250.00`), `orderUrl`, `supportUrl` = `${appUrl}/soporte`, `supportEmail` = `store_settings.support_email` (vía `getSupportContact`, ya existe).
6. Bloque de sistema: `items[]` con `itemStatusLabel` (`delivered`→“Listo”, `awaiting_manual`/`pending`/`reserved`/`processing`→“En preparación”, `failed`→“En revisión”, `cancelled`→“Cancelado”) y `deliveryTypeLabel` (`own_stock`/`provider_*`→“Entrega automática”, `manual_chat`→“Entrega manual”). Ambos helpers reciben el `string` de la DB y devuelven el valor crudo si no lo reconocen (sin etiqueta inventada).
7. `emailPort.send({ template, to, variables, system, correlationId, idempotencyKey: dedupKey ?? "order:<id>:<event>" })`.
8. Resultado: `ok` → `markJobDone` + log `email.job.sent`; `!ok && retryable && !exhausted` → `requeueJob` (backoff existente) + `email.job.retry`; si no → `markJobDead` + `email.job.dead`. Los logs llevan `correlationId`, `jobId`, `type` y el `code`; **nunca** cuerpo, token, destinatario completo ni credenciales.

### 4.3 Dispatcher `runEmailTick`

```ts
export const EMAIL_TICK_LIMIT = 10;
export const EMAIL_TICK_JOB_TYPES = ["pagos.refund_state", "pedido.manual_pendiente", "pedido.automatico_listo"] as const;
export async function runEmailTick(input: {
  db: Queryable; emailPort: TransactionalEmailPort; workerId: string; limit?: number; now?: Date;
}): Promise<EmailTickResult>; // mismas 7 llaves: claimed, sent, duplicated, retried, dead, recovered, correlationId
```

- Recover → claim (§4.1) → `switch (job.type)`: `pagos.refund_state` → `sendRefundStateEmailJob` (extraído de `runRefundEmailTick`, comportamiento idéntico); los 2 de pedido → `sendOrderEmailJob`; **tipo desconocido** → `markJobDead(job.id, "tipo desconocido")` y `dead += 1` (sin reintento infinito, AC-EM-21).
- `EmailTickResult` conserva **exactamente** las 7 llaves de hoy → `tests/ops/email-tick.contract.test.ts` (`DATA_KEYS`) no cambia.
- `runRefundEmailTick` sigue exportado (lo usan `tests/checkout/refund-state-email*.test.ts`) y `REFUND_EMAIL_TICK_LIMIT` no se mueve de `refund-state-email.ts` (lo lee `tests/ops/tick-registry.test.mjs:128`).
- Registro de ticks (`src/lib/ops/tick-registry.ts`): `email-tick.title` → “Outbox de correo transaccional”; `batchLimit` agrega `{ job: "pedido.manual_pendiente", limit: 10, source: "order-email.ts:ORDER_EMAIL_TICK_LIMIT" }` y `{ job: "pedido.automatico_listo", … }`; `queryBudget: 20` → `"bounded-by-batch"` (cada job de pedido hace ≤ 5 queries fijas: orden+ítems 1, soporte 1, token 1, update de job 1, más recover/claim amortizados; 10 jobs ⇒ ≤ 52). El union `20 | "bounded-by-batch"` ya existe en el tipo.
- La ruta `src/app/api/internal/jobs/email-tick/route.ts` cambia **solo** la llamada (`runEmailTick`), conserva lock, auth y `{ data: result }`.

### 4.4 Purga acotada

En cada corrida, antes del claim: `purgeExpiredOrderAccessTokens(db, { now, limit: 200 })` — `DELETE FROM order_access_tokens WHERE id IN (SELECT id … WHERE expires_at < $1 - interval '30 days' OR (revoked_at IS NOT NULL AND revoked_at < $1 - interval '30 days') ORDER BY expires_at LIMIT 200)`. Bounded, indexado por `ix_order_access_tokens_expiry`. No es crítico: si falla, se loguea y el tick sigue.

---

## 5. Cableado del outbox

### 5.1 Punto exacto de encolado

`consumeRelease` (TX ya abierta por `runJob` de `infra/tick.ts`), **después** de `applyOrderState` y antes del `return outcome`:

```ts
await maybeEnqueueManualPending(db, order.id);
await maybeEnqueueAutomaticReady(db, order.id);
```

`completeProviderDelivery`, después de `applyOrderState` (misma TX del webhook/handler):

```ts
await maybeEnqueueAutomaticReady(db, item.orderId);
```

Los helpers derivan el estado de la **DB** (no del `ReleaseOutcome`), así una release repetida que no incrementa contadores igual evalúa correctamente y el dedup decide:

```ts
// manual
SELECT 1 FROM order_items
 WHERE order_id = $1 AND fulfillment_type = 'manual_chat' AND fulfillment_status = 'awaiting_manual' LIMIT 1
// automático: al menos uno automático y ninguno automático fuera de 'delivered'
SELECT count(*) AS total,
       count(*) FILTER (WHERE fulfillment_status = 'delivered')      AS delivered,
       count(*) FILTER (WHERE fulfillment_status = 'cancelled')      AS cancelled
  FROM order_items
 WHERE order_id = $1 AND fulfillment_type IN ('own_stock','provider_code','provider_topup')
-- encola si total > 0 AND cancelled = 0 AND delivered = total
```

### 5.2 Qué evento dispara qué

| Situación | `pedido.manual_pendiente` | `pedido.automatico_listo` |
|---|---|---|
| Pedido con manuales que quedan `awaiting_manual` (release) | **Sí** | No (no hay automáticos) |
| Pedido solo automático, todos `delivered` (release own_stock o `completeProviderDelivery`) | No | **Sí** |
| Pedido mixto: manuales `awaiting_manual` + todos los automáticos `delivered` | **Sí** | **Sí** (uno de cada; D1) |
| Automático `failed` (va a revisión) o `cancelled` | — | **No** |
| Un automático todavía `pending`/`processing` | — | No (espera al último) |

Por qué `awaiting_manual`/`failed` **no** disparan el automático: el correo promete “listo para retirar/usar”; con un ítem en revisión o pendiente el pedido no está listo y el mensaje sería falso. El estado `failed` ya tiene su camino (`needs_attention` + cola admin), fuera de este correo.

### 5.3 Idempotencia

- Misma TX: si la release revierte, no queda job (AC-EM-16).
- Dedup `email:<event>:<orderId>` en `pending`/`processing` (AC-EM-16/17).
- El worker, además, respeta `alreadySent`-style: si existe otro job con el mismo `dedup_key` en `done`, marca `done` sin reenviar (`duplicated += 1`), igual que el refund hoy.

---

## 6. MIME / SMTP

### 6.1 Config (env, nunca DB)

`readSmtpConfig(env)` (`src/lib/email/smtp-config.ts`) devuelve `null` si falta `SMTP_HOST`, `SMTP_USER` o `SMTP_PASS`; si no:

| Campo | Fuente | Default |
|---|---|---|
| `host`/`port`/`secure` | `SMTP_HOST`/`SMTP_PORT`(465)/`SMTP_SECURE`(true) | igual que hoy |
| `user`/`pass` | `SMTP_USER`/`SMTP_PASS` | — |
| `from` | `SMTP_FROM` | `SMTP_USER` |
| `fromName` | `SMTP_FROM_NAME` | `"PlayNexStore"` |
| `helo` | `SMTP_HELO` | dominio de `from`; **nunca** `localhost` |
| `replyTo` | `SMTP_REPLY_TO` | `null` |
| `messageIdDomain` | host de `from` | host de `user` |

Los **valores** nunca salen del proceso: el Admin solo recibe `configured: boolean` (AC-EM-14). El objeto `SmtpRuntimeConfig` no se serializa a ningún componente ni a ningún response.

### 6.2 `SmtpTransport.sendMail`

```ts
export type SmtpSendInput = {
  from: string;          // "PlayNexStore <pedidos@playnexstore.com>" ya formateado por el adapter
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
};
export type SmtpTransportConfig = {
  host: string; port: number; secure: boolean; user: string; pass: string;
  helo: string; messageIdDomain: string; timeoutMs?: number;
};
```

Mensaje armado (orden de headers fijo):

```
From: <from>                      ← sanitizeHeaderValue + RFC 2047 en el display name
To: <to>
Reply-To: <replyTo>               ← solo si existe
Subject: <encodeSubject(subject)>
Date: <new Date().toUTCString()>
Message-ID: <${randomUUID()}@${messageIdDomain}>
MIME-Version: 1.0
Content-Type: multipart/alternative; boundary="pnx_<32hex>"

--pnx_<32hex>
Content-Type: text/plain; charset="utf-8"
Content-Transfer-Encoding: base64

<base64 del texto, 76 chars por línea, CRLF>

--pnx_<32hex>
Content-Type: text/html; charset="utf-8"
Content-Transfer-Encoding: base64

<base64 del HTML, 76 chars por línea, CRLF>

--pnx_<32hex>--
```

- `EHLO <helo>` en ambas fases (inicial y post-STARTTLS); sin `EHLO localhost`.
- `base64` por parte ⇒ sin líneas que empiecen con `.`; se aplica igual el `dotStuff` existente sobre el cuerpo ensamblado (idempotente para base64) y normalización a CRLF.
- `html` ausente → mensaje de una sola parte `text/plain` (compatibilidad con lo que hoy envía Cuenta/Pagos).
- `sendMail` devuelve `{ messageId: '<uuid@dominio>' }` — el `Message-ID` generado, **no** el texto del `250` del servidor (AC-EM-20) — y el adapter lo propaga como `providerMessageId`.
- `sanitizeHeaderValue` en `From`/`To`/`Reply-To`/`Subject`; rechazo (excepción) si queda vacío tras sanitizar.
- Sin credenciales en logs: los errores SMTP salen como `code` + `correlationId`; el mensaje de error del socket se recorta a 300 chars y se revisa que no contenga `user`/`pass` antes de loguear.

### 6.3 Adapter

```ts
export type TransactionalEmailMessage =
  | /* …los 5 actuales, sin cambios de variables… */
  | { template: "pedido.manual_pendiente" | "pedido.automatico_listo";
      to: string; variables: OrderEmailVariables; system: OrderEmailSystemBlock };

export function createGmailSmtpEmailAdapter(opts: {
  env?: NodeJS.ProcessEnv;
  transport: SmtpTransport;
  resolveTemplate: (id: EmailEventId) => Promise<EffectiveEmailTemplate>;
  renderEmail: (input: RenderInput) => RenderResult;
}): TransactionalEmailPort;
```

`send()`: config (si falta → `SMTP_CONFIG_MISSING`, `retryable:false`) → `resolveTemplate(eventId)` (DB activa o default) → `renderEmail(...)` (si `!ok` → `TEMPLATE_INVALID`, `retryable:false`) → `transport.sendMail({from: "«fromName» <from>", to, subject, text, html, replyTo})` → `{ok:true, providerMessageId}`; excepción → `SMTP_SEND_FAILED`, `retryable:true`. `subjectFor`/`renderText` se borran.

---

## 7. Admin

### 7.1 Datos (`src/features/admin/data/email-templates.ts`)

```ts
export async function publishTemplateRow(client: PoolClient, input: {
  eventId: EmailEventId; subject: string; bodyText: string; bodyHtml: string;
  variablesSchema: unknown; expectedVersion: number; restoredFromVersion: number | null;
}, actor: AdminActor): Promise<{ version: number; created: boolean }>;

export async function resetTemplateRow(client: PoolClient, input: {
  eventId: EmailEventId; subject: string; bodyText: string; bodyHtml: string;
  variablesSchema: unknown; expectedVersion: number;
}, actor: AdminActor): Promise<{ version: number }>;

export async function readActorEmail(client: PoolClient, userId: string): Promise<string | null>;
export async function insertTestSendAudit(client: PoolClient, input: {
  eventId: EmailEventId; userId: string; ip: string | null; correlationId: string;
  result: "sent" | "failed"; code: string | null;
}): Promise<void>;
```

`publishTemplateRow` (dentro de la TX de `runAdminMutation`):

1. `SELECT version FROM email_templates WHERE key = $1 FOR UPDATE` → `current = row?.version ?? 0`.
2. `current !== expectedVersion` → `throw new BusinessError(TEMPLATE_CONFLICT)` (el `failure()` de `runAdminMutation` lo mapea a 409; no escribe nada).
3. `newVersion = current + 1`; `INSERT INTO email_template_versions (…) VALUES (…, 'publish', $restoredFrom)`.
4. `INSERT … ON CONFLICT (key) DO UPDATE SET subject, body_text, body_html, variables_schema, is_active = true, version = EXCLUDED.version, updated_by, updated_at = now()`.

`resetTemplateRow`: mismo lock y misma verificación; `UPDATE … SET is_active = false, version = version + 1, updated_by, updated_at = now()`; `INSERT` de versión con `change_kind='reset'` y el snapshot del **default** (así el historial muestra a qué se volvió).

`body_html` se genera **con samples** (`sampleVariablesFor` + `sampleOrderSystemBlock`) al publicar/resetear: determinista, sin PII y sin token; es auditoría/preview histórica, nunca el HTML de un pedido real.

### 7.2 Aplicación (`src/features/admin/application/email-templates.ts`)

```ts
export const publishTemplateInputSchema = z.strictObject({
  eventId: z.enum(EMAIL_EVENT_IDS),
  subject: z.string().trim().min(1).max(200).refine((v) => !/[\r\n]/.test(v)),
  bodyText: z.string().trim().min(1).max(20_000).refine((v) => !v.includes("\u0000")),
  expectedVersion: z.number().int().min(0).max(1_000_000),
  restoredFromVersion: z.number().int().min(1).max(1_000_000).nullable().optional(),
});
export const resetTemplateInputSchema = z.strictObject({
  eventId: z.enum(EMAIL_EVENT_IDS),
  expectedVersion: z.number().int().min(0).max(1_000_000),
});
export const sendTestEmailInputSchema = z.strictObject({
  eventId: z.enum(EMAIL_EVENT_IDS),
  subject: z.string().trim().max(200).optional(),
  bodyText: z.string().trim().max(20_000).optional(),
});
export const readVersionInputSchema = z.strictObject({
  eventId: z.enum(EMAIL_EVENT_IDS),
  version: z.number().int().min(1).max(1_000_000),
});
```

`z.enum(EMAIL_EVENT_IDS)` es válido con zod 4.6.7 (mismo patrón que `z.enum(ORDER_STATUSES)` en `list-orders.ts:42`).

Firmas de lectura (helper de render reusable por la action y la preview):

```ts
export function readTemplateDraft(eventId: EmailEventId): { subject: string; bodyText: string; source: "custom" | "default"; version: number };
```

- `publishTemplate(deps, raw)` → `runAdminMutation` (`action:"email_templates.publish"`, `entityType:"email_template"`, `invalidate: null`). `precheck`: valida con `renderEmail` + samples **antes** de la TX (`TEMPLATE_INVALID`/`VALIDATION_FAILED`); `mutate` llama `publishTemplateRow` y devuelve `after = { eventId, version, source: "custom" }` (**nunca** asunto/cuerpo).
- `resetTemplate(deps, raw)` → `runAdminMutation` (`action:"email_templates.reset"`). Si `expectedVersion === current` y `source === "default"` → no-op idempotente (aceptable y más simple que fallar; el botón está deshabilitado en la UI).
- `readEmailTemplate(deps, eventId)` → `runAdminRead` (`"email_templates.read"`).
- `readTemplateVersion(deps, raw)` → `runAdminRead` (`"email_templates.read_version"`).
- `sendTestEmail(deps, raw)` → `runAdminAction` (ver 7.3).

### 7.3 `runAdminAction` en `admin-mutation.ts`

`runAdminMutation` inserta `audit_log` **después** del mutar, dentro de la misma TX. Para el test-send eso obliga a enviar SMTP dentro de una transacción abierta — exactamente lo que `refund-state-email.ts:19-21` prohíbe (“nunca se retiene una conexión de BD esperando red”) — y el audit debe registrar el **resultado** del envío, que solo se conoce después.

```ts
export async function runAdminAction<T>(
  deps: AdminDeps,
  spec: {
    action: string;
    entityType: string;
    rateLimit?: { key: string; limit: number; windowMs: number };
    mutate?: (client: PoolClient, actor: AdminActor) => Promise<unknown>; // audit-only hook opcional
    run: (input: { actor: AdminActor; ip: string | null }) => Promise<{ data: T; after: unknown }>;
  },
): Promise<ActionResult<T>>;
```

Orden: `sanitizeIp` → `requireAdmin` (reusa la existente, misma firma y mismos logs) → rate limit (el genérico `admin:mutation:<userId>` o el específico) → `run()` (efecto, **sin** TX abierta) → TX corta `BEGIN / INSERT audit_log / COMMIT` → `{ok:true,data}`. `failure()` se reusa tal cual.

`sendTestEmail`:

1. Destinatario **server-side**: `readActorEmail(client, actor.userId)` → `users.email` (con `role='admin' AND status='active' AND deleted_at IS NULL`). Un `to` en el body lo rechaza el `strictObject` (`VALIDATION_FAILED`); nunca se lee del input.
2. Rate limit `{ key: "admin:email_test:" + userId, limit: 5, windowMs: 3_600_000 }` → 6.º en 1 h = `RATE_LIMITED` con `retryAfterSec`.
3. Sin config SMTP → `SMTP_NOT_CONFIGURED` **antes** de tocar el transporte (y se audita igual).
4. Draft (`subject`/`bodyText` del input) o efectivo; `subject` con prefijo `[PRUEBA] `; render con samples; envío por el puerto inyectado (el `getTransactionalEmailPort()` real, o el fake en tests).
5. Audit `email_templates.test_send` con `after = { eventId, result, code }`, sin cuerpo/token.

### 7.4 Superficie y composición

- `page.tsx`: `getSession()` → `!session` `redirect("/login")`; `role !== "admin"` `redirect("/")`; `listEmailTemplates(adminDeps())` → `<AdminEmailTemplatesView/>`. Mismo patrón que `configuracion/page.tsx`.
- `AdminEmailTemplatesView` (client): lista de 7 eventos (`source`, `version`, `updatedAt`), editor (asunto + textarea + contador + lista de variables con sample + “copiar”), preview isomorfa (`renderEmail` en el handler del textarea, `<iframe sandbox="" title="Vista previa">` con `srcDoc`, y `<pre>` para el texto), chips de error inline, historial (lee `readVersionAction` al abrir), “Probar envío” con `aria-live="polite"`, “Restablecer” con confirmación, “Publicar” deshabilitado si hay error, sin cambios o `pending`.
- `listEmailTemplates` devuelve `{ templates, smtpConfigured: isSmtpConfigured() }`; el booleano se calcula en el servidor y es lo único que cruza al cliente (AC-EM-14).
- `admin-config-view.tsx`: card “Correo transaccional” con `order/health/email`, “Configurado/No configurado” y `<Link href="/admin/plantillas-email">`.
- Nav: `AdminEmailIcon` (SVG 20×20, mismo `stroke` base) + item en `NAV_ITEMS`.

### 7.5 `expectedVersion` y concurrencia

- El cliente recibe `version` con el detalle y la manda en cada publish/reset.
- Dos publishes con `expectedVersion=3`: el primero bloquea la fila (`FOR UPDATE`), escribe `version=4` y commitea; el segundo espera el lock, relee `version=4 ≠ 3` → `TEMPLATE_CONFLICT` (409) y **no escribe** (ni versión ni audit). La garantía real es el `FOR UPDATE` + `UNIQUE (template_key, version)`, no un check en memoria (AC-EM-09, nivel 3).

---

## 8. Flujo feliz y errores de negocio

| Caso | Flujo feliz | Errores esperados (código → HTTP) |
|---|---|---|
| **Publicar** | valida → TX: fila activa `version=n+1` + versión `publish` + `audit_log` → `{ok, eventId, version, source:"custom"}` | variable no permitida → `VALIDATION_FAILED` 422 (`fields.bodyText=["UNKNOWN_VARIABLE"]`); variable faltante → `VALIDATION_FAILED` con `MISSING_VARIABLE`; falta la requerida en el cuerpo → `MISSING_REQUIRED_IN_BODY`; asunto vacío/CR-LF/201 → `SUBJECT_INVALID`; cuerpo vacío → `EMPTY_TEMPLATE`; 20.001 → `TEMPLATE_TOO_LONG`; URL `javascript:`/`data:`/userinfo → `INVALID_URL`; campo extra → `VALIDATION_FAILED` (strictObject); sin sesión → `UNAUTHENTICATED` 401; no-admin → `FORBIDDEN` 403 y **cero** escrituras/audit; >30 mutaciones/min → `RATE_LIMITED` 429 |
| **Conflicto de versión** | — | `TEMPLATE_CONFLICT` 409; UI: “otra persona guardó cambios, recargá” (recarga el detalle) |
| **Reset** | TX: `is_active=false`, `version=n+1`, versión `reset` (snapshot del default), audit → `{ok, source:"default"}` | `TEMPLATE_CONFLICT` 409; ya en default → no-op (`ok`, misma versión); 403/401 como arriba |
| **Test-send** | authz → rate limit → config → render con samples → envío a `users.email` del admin → audit `sent` | sin SMTP → `SMTP_NOT_CONFIGURED` 503 (no llama al transporte); 6.º/h → `RATE_LIMITED` 429 + `retryAfterSec`; `to` en el body → `VALIDATION_FAILED` 422; plantilla inválida → `VALIDATION_FAILED`; SMTP rechaza → `SMTP_SEND_FAILED` 502 + audit `failed`; admin sin email → `CONFIG_MISSING` 500 (falla cerrada, no se inventa destinatario) |
| **Variable inválida en envío real** | — | `TEMPLATE_INVALID` 422 `retryable:false` → job `dead` + `email.job.dead` (no reintenta una plantilla rota) |
| **Plantilla vacía publicada** | — | imposible: la DB tiene `CHECK (btrim(length) BETWEEN 1 AND 200/20000)` y el action valida antes |
| **HTML hostil** | `fullName="<script>alert(1)</script>"` → `&lt;script&gt;` en HTML y literal en texto | el cuerpo con `<img onerror=…>` sale como texto (nunca se interpreta); preview en `iframe sandbox` sin `allow-scripts` |
| **Sin SMTP** | — | envío real: `SMTP_CONFIG_MISSING` `retryable:false` → `dead`; Admin: `SMTP_NOT_CONFIGURED` 503 |
| **Rate limited** | — | `RATE_LIMITED` 429; el cliente muestra `retryAfterSec` |
| **Token de correo vencido/revocado** | — | `ORDER_NOT_FOUND` 404 uniforme (mismo código que token inexistente o de otro pedido) |
| **Job de tipo desconocido** | — | `dead` con `last_error="tipo desconocido"`; no reintenta |

---

## 9. Límites de transacción y atomicidad

| Operación | Límite | Contenido |
|---|---|---|
| `publish` | 1 TX (`runAdminMutation`) | `SELECT … FOR UPDATE` + `INSERT` versión + `UPDATE/INSERT` fila activa + `INSERT audit_log`. Un fallo en cualquiera revierte todo: no existe versión sin fila activa ni fila activa sin versión |
| `reset` | 1 TX (ídem) | lock + `UPDATE is_active=false, version+1` + `INSERT` versión `reset` + audit |
| `test-send` | **sin** TX durante la red | authz + rate limit fuera; efecto (render+SMTP) fuera; `audit_log` en una TX corta posterior con el resultado |
| `release` (`consumeRelease`) | 1 TX (la del job) | ítems + transición de pedido + `INSERT` de los 2 jobs posibles. Si revierte, no queda job (AC-EM-16) |
| `completeProviderDelivery` | 1 TX | delivery + estado + `INSERT` del job automático |
| worker `email-tick` | **sin** TX de negocio | cada `UPDATE` de `jobs` es atómico; el envío SMTP ocurre fuera de toda TX (misma regla que el refund hoy) |
| token de invitado | 1 `INSERT` | el token se emite después de leer el pedido; un fallo previo al envío deja una fila que expira sola (no hay compensación: no hay nada que compensar) |

Unit of Work: `consumeRelease` y `completeProviderDelivery` ya son el límite; el caso de uso lo define y la infra (`runJob` de `tick.ts`) lo abre. No se agregan transacciones nuevas.

---

## 10. Plan de tests por AC

Niveles según constitución (1 puro / 2 flujo con lógica / 3 camino crítico). BD efímera local Docker (`test:pg`, `127.0.0.1:5433`); nunca un target de tests remoto.

| AC | Test (archivo nuevo o extendido) | Nivel | Qué asserta |
|---|---|---|---|
| EM-01 | `tests/lib/email-render.test.ts` | 1 | 7 IDs exactos; `{{noExiste}}` → `UNKNOWN_VARIABLE` y sin `html`; `{{orderUrl}}` en `cuenta.email_verify` → `UNKNOWN_VARIABLE` |
| EM-02 | `tests/lib/email-render.test.ts` | 1 | vacío/whitespace → `EMPTY_TEMPLATE`; asunto 200 OK / 201 `SUBJECT_INVALID`; cuerpo 20.000 OK / 20.001 `TEMPLATE_TOO_LONG`; valor > límite → `VALUE_TOO_LONG`; `\r`/`\n` en asunto → `SUBJECT_INVALID` |
| EM-03 | `tests/lib/email-render.test.ts` | 1 | `{{verifyUrl}}` sin valor → `MISSING_VARIABLE`; cuenta/refund sin su variable de acción → `MISSING_REQUIRED_IN_BODY`; pedido sin `{{orderUrl}}` en el cuerpo → `ok:true` |
| EM-04 | `tests/lib/email-render.test.ts` | 1 | `SENTINEL-<script>` → `&lt;script&gt;` y no `<script>`; `"`/`'`/`&` escapados; texto plano literal; cuerpo hostil sale como texto; HTML sin `<script`/`onerror=` |
| EM-05 | `tests/lib/email-render.test.ts` | 1 | `javascript:`/`data:`/`http://u:p@host`/host vacío → `INVALID_URL`; `https://…` y `http://localhost:3000/…` OK; `<a href="…" rel="noopener noreferrer">` |
| EM-06 | `tests/lib/email-render.test.ts` | 1 | `orderCode="{{fullName}}"` sale literal (una sola pasada) |
| EM-07 | `tests/lib/email-defaults.test.ts` | 1 | por evento: subject 1..200 una línea; `<!doctype html>`, `lang="es"`, logo con `alt`, sin `<script>`; texto sin tags con URLs; pedidos con bloque (código/ítems/BOB/CTA/soporte) y sin `content`/`input_data`/`failure_reason`/IDs; footer sin `#` ni año fijo |
| EM-08 | `tests/admin/email-templates.test.ts` | 3 | sin fila → default; publish → `source=custom`; reset → `is_active=false` y default; historial conserva custom + reset; `readVersion` devuelve snapshot; restore publica con `restored_from_version` |
| EM-09 | `tests/admin/email-templates.test.ts` | 3 | dos publish con `expectedVersion=3` en paralelo → 1×4 y 1×`TEMPLATE_CONFLICT`; el perdedor no escribe; fila/versión/audit consistentes |
| EM-10 | `tests/admin/email-templates.test.ts` + `scripts/pg-grants.test.mjs` | 3 | 1 fila de versión por cambio; `audit_log` con actor/IP/acción/resultado sin asunto/cuerpo/token; `UPDATE`/`DELETE` sobre `email_template_versions`/`audit_log` rechazado por trigger y por grants |
| EM-11 | `tests/admin/email-templates.test.ts` | 3 | sin sesión 401; no-admin 403 + cero escrituras/audit; admin OK |
| EM-12 | `tests/admin/email-templates.test.ts` (render puro) + smoke `admin.smoke.mjs` | 1–2 | preview re-render sin server; `srcDoc` en `iframe sandbox` sin `allow-scripts`; error inline sin HTML; samples sin credenciales/tokens |
| EM-13 | `tests/admin/email-templates.test.ts` | 3 | destinatario = `users.email` del actor (un `to` en body se rechaza); `[PRUEBA]`; contenido = draft/efectivo con samples; sin SMTP → `SMTP_NOT_CONFIGURED` y **no** llama al transporte (spy); 6.º/h → `RATE_LIMITED` + `retryAfterSec`; audit del intento y resultado |
| EM-14 | `tests/admin/email-templates.test.ts` | 1–2 | `configured=true` con host/user/pass; `false` sin `SMTP_PASS`; el DTO y el DOM no contienen valores (assert negativo sobre host/user/pass); el password nunca se lee de la DB |
| EM-15 | `tests/checkout/order-email-sentinel.test.ts` | 3 | pedido con `SENTINEL-*` en `deliveries.content_enc`/`input_data`: ninguna fila de `jobs` con `SENTINEL` en `payload::text`; html/text sin `SENTINEL`; `loadOrderEmailData` no consulta `deliveries`; token ausente en payload/logs/audit |
| EM-16 | `tests/entrega/order-email-events.test.ts` | 3 | release con manuales → job `email/pedido.manual_pendiente` dedup `email:pedido.manual_pendiente:<id>` en la misma TX (rollback no deja job); solo automático no lo recibe; segundo release no duplica |
| EM-17 | `tests/entrega/order-email-events.test.ts` | 3 | último automático `delivered` (own_stock y `completeProviderDelivery`) → job `pedido.automatico_listo`; solo manual no; `failed` no; mixto recibe uno de cada |
| EM-18 | `tests/checkout/order-email-token.test.ts` + `tests/checkout/order-access.test.ts` | 3 | guest → `/pedido/<token>`; en DB solo `sha256`, `purpose=email_delivery`, `expires_at` futuro; raw en DB/jobs/logs: no; `/pedido/<token>` 200; expirado/revocado/otro → 404 uniforme; registrado → `/cuenta/ordenes`; lecturas concurrentes OK |
| EM-19 | `tests/checkout/order-email-sentinel.test.ts` | 3 | código, ítems, `formatMoney(total,"BOB")`, estado; sin `input_data`/`failure_reason`/`content_enc`/IDs ni datos de otro usuario; soporte `/soporte` + `store_settings`; sin soporte configurado → sin contacto roto |
| EM-20 | `tests/cuenta/smtp-mime.test.ts` (fake socket) | 2 | `multipart/alternative` con boundary; partes base64 76 cols; `Subject` RFC 2047 decodifica acentos; `Date`; `Message-ID` del dominio; `From`/`Reply-To`; `EHLO` = `SMTP_HELO` (nunca `localhost`); dot-stuffing; `providerMessageId` == `Message-ID` |
| EM-21 | `tests/ops/email-tick.dispatcher.test.ts` + `tests/ops/tick-registry.test.mjs` (extendido) | 3 | 3 tipos despachados; lock único (2.º tick `skipped:locked`); tipo desconocido → `dead`; `{data}` mantiene las 7 llaves; ≤10/corrida; refund sin regresión; `batchLimit`/`queryBudget` del registry coherentes |
| EM-22 | **manual del dev** | — | `docs/email/deliverability.md` con SPF/DKIM/DMARC/PTR/alias/límites/checklist; envío a mail-tester/check-auth con `SPF=pass`/`DKIM=pass`/`DMARC=pass`; `From` del dominio; vars en `.env.example` y `docs/ops/env-produccion.md` |
| EM-23 | `tests/lib/email-app-url.test.ts` | 1–2 | `assertPublicAppUrl` con `mode:"build"` sin var en producción → throw accionable; runtime sin var en producción → throw (nunca `localhost`); dev → fallback documentado; links absolutos del dominio |
| EM-24 | suites existentes + `lint` + `build` + `test:migrations` + `test:pg` + `test:pg-grants` | 1–3 | checkout/entrega/cuenta/admin/ops/storefront verdes; sin `any`/casts; migración aditiva con down |
| EM-25 | `stryker.email.config.json` (`mutation:email`) | 3 | mutantes en `src/lib/email/{validate,render}.ts` y en `resolveEmailDeliveryToken` (allowlist, escape, URL, required, expiry/revoke) no sobreviven |

Segundo eje (caminad crítico, señales presentes): concurrencia (EM-09, EM-18, EM-21), contrato (`{data}` de `email-tick`, DTO de actions), tiempo (expiración de token, rate limit del test-send, backoff), invariante (el correo nunca incluye contenido cifrado — EM-15).

### Runner y scripts

`tests/lib/**` no tiene runner hoy. Se agrega `scripts/run-email-tests.mjs` (calco de `scripts/run-entrega-tests.mjs`: descubre `tests/lib`, `tests/checkout/order-email*`, `tests/cuenta/smtp-mime.test.ts`) y `"test:email": "node scripts/run-email-tests.mjs"` en `package.json`; se suma a `test:unit`. Esto **no** está en los paths en scope de la spec → ver Checkpoint.

---

## 11. Riesgos de diseño y alternativas descartadas

| Riesgo / alternativa | Decisión y porqué |
|---|---|
| **Número de migración `0022`** | En este worktree `0021` es la última, pero la rama pendiente `feat/moneda-region` también creó `0022_*` (memoria #1729). dbmate versiona por **prefijo numérico**: dos `0022_*` distintas colisionan (`schema_migrations` guarda `'0022'`). Se usa `0022_email_templates.sql` **solo si** al momento del apply `origin/main` sigue en `0021`; si `moneda-region` ya entró, es `0023`. Se confirma en `tasks`/`apply`, no se asume. |
| `@react-email/render` para producción | Descartado (D11): no está instalado, agregar dependencia sin pedido y el HTML debe ser idéntico en cliente y servidor. Renderer propio isomorfo. |
| Renderer con condicionales (`{{#if}}`) | Descartado: obliga a un parser y un lenguaje de plantillas; ningún caso de uso lo pide (el bloque de sistema no es editable). |
| Cachear la plantilla efectiva (TTL) | Descartado: publicar debe verse en el envío siguiente; el costo es 1 query por envío (ya se paga la conexión SMTP). |
| Resolver plantilla en el **encolado** (guardar asunto/HTML en `payload`) | Descartado: duplica PII y HTML en `jobs` y congela la plantilla al momento del pago. Se resuelve en el worker (D8/AC-EM-15). |
| Guardar el token del invitado en `jobs.payload` | Descartado por D2/D3: se emite en el worker; el payload solo lleva `{event, orderId}`. |
| Token de correo **one-time** | Fuera de alcance (deuda aceptada en spec): el enlace del correo debe durar; se revisa con la adenda ronda 2. |
| Reusar `orders.access_token_hash` para el correo | Imposible: su plaintext se pierde al crear el pedido; de ahí la tabla nueva. |
| Enviar el test dentro de la TX de `runAdminMutation` | Descartado: retiene la conexión durante la red y no puede auditar el resultado. Se agrega `runAdminAction` (authz+rate limit+audit fuera de la TX). |
| SMTP dentro del worker con TX abierta | Descartado (regla existente del refund): cada `UPDATE` de `jobs` es atómico y el envío va fuera de TX. |
| Webhook de rebotes / log de envíos por evento | Fuera de alcance (deuda aceptada): sin log de envíos, el diagnóstico queda en `jobs.last_error` y los logs estructurados. |
| `body_html` en la versión | Se guarda **con samples** (determinista, sin PII): sirve para preview histórica y auditoría visual; guardar el HTML de un pedido real metería datos de cliente en la DB del historial. |
| Preview React Email vs renderer | Dos representaciones (deuda aceptada): los previews de `emails/**` se alinean a los defaults y quedan como herramienta de desarrollo (`email:dev`). |
| `data/support.ts` (`TU_NUMERO`) | El correo no lo importa: el contacto sale de `store_settings` y el CTA apunta a `/soporte`. La UI viva sigue con el placeholder hasta `specs/admin-soporte` (A-4). |
| `order-info-bar.tsx` con default `"USD"` | Fuera de los paths en scope: se señala, no se toca (constitución → no hacer de más). |

### Contrato / versionado

- **Sin bump de versión de endpoint.** `GET /api/orders/[token]` no cambia su shape `{data}` ni sus códigos: solo acepta un segundo tipo de credencial, con el mismo 404 uniforme. `POST /api/internal/jobs/email-tick` conserva `{ data }` con las mismas 7 llaves (additive-only). Las 4 acciones admin son superficie nueva.
- **Cambio interno de contrato** (no versionable): `TransactionalEmailPort` y `SmtpTransport.sendMail` ganan campos. Son puertos internos, sin consumidor externo.
- Se **retiran** `subjectFor`/`renderText` (privados del módulo, sin export) → no rompe importadores.

---

## 12. UI — Lenguaje visual (sección obligatoria)

**Modo: conformidad.** El panel admin ya tiene sistema visual (`src/features/admin/lib/admin-ui.ts` + tokens de `globals.css`); no hay decisión de creación.

| Elemento | Se extiende / consume |
|---|---|
| Contenedor de página | `ADMIN_PAGE_CLASS` (`src/features/admin/lib/admin-ui.ts:17`) |
| Cards y campos | `ConfigCard`, `ConfigField`, `ConfigAlert` de `src/features/admin/components/admin-config-cards.tsx:` |
| Botón primario (Publicar / Probar) | `ADMIN_CTA_CLASS` |
| Botón secundario (Restablecer / Historial) | `ADMIN_SECONDARY_CTA_CLASS` |
| Inputs y textarea | `ADMIN_INPUT_CLASS` (+ `min-h-40` en textarea, `resize-y`) |
| Links | `ADMIN_LINK_CLASS` |
| Tokens | `bg-surface`, `bg-bg`, `text-text`, `text-muted`, `border-surface`, `bg-action`, `text-action`, `outline-action`, `--color-action` (los mismos que ya usa `admin-sidebar.tsx` / `admin-config-view.tsx`) |

**Token faltante:** ninguno en la app. Los colores del correo salen de `src/lib/email/brand.ts` (hex propios de correo claro, ya existentes en `emails/lib/email-brand.ts`) y **no** se mezclan con los tokens de UI oscura — es el mismo criterio que el archivo actual documenta.

**Estados de interacción** (mismos patrones ya presentes, sin inventar):

| Componente | default | hover | focus-visible | active | disabled | loading |
|---|---|---|---|---|---|---|
| Textarea de cuerpo | `border-surface bg-bg text-text placeholder:text-muted` | (sin cambio) | `outline outline-2 outline-offset-2 outline-action` | — | `opacity-60 cursor-not-allowed` | — |
| “Publicar” | `bg-action text-text` | `brightness-125` | `outline-action` | `brightness-90` | `opacity-60 cursor-not-allowed` (hay error / sin cambios / `pending`) | texto “Publicando…” + `disabled` |
| “Restablecer” | `border-surface bg-bg` | `brightness-125` | `outline-action` | `brightness-90` | `opacity-60` si `source=default` | `disabled` |
| “Probar envío” | `bg-action` | `brightness-125` | `outline-action` | `brightness-90` | `opacity-60` si `!smtpConfigured` | “Enviando…” + `aria-live="polite"` con el resultado |
| Item de evento (lista) | `bg-bg text-muted` | `hover:bg-bg/60 hover:text-text` | `outline-action` | `brightness-90` | — | skeleton `animate-pulse` mientras carga el detalle |
| Preview (iframe) | `border border-surface rounded-lg bg-white` | — | — | — | — | placeholder `aria-busy` |

Accesibilidad: `<label htmlFor>` en cada campo (`ConfigField`), foco visible, teclado, contraste AA, `aria-live="polite"` para el resultado de la prueba y `role="alert"` en errores; sin emoji como icono (el ícono de nav es SVG).

---

## ADR

`explore.md` marcó **No reversible** parcial + **flujo recurrente** (worker) + migraciones, y la propuesta **no** agrega componente de runtime nuevo (usa el tick y la tabla `jobs` existentes). Las decisiones de un solo sentido son: (a) tablas nuevas y su forma, (b) un segundo tipo de credencial de acceso a un pedido, (c) aceptar plantillas editables con renderer propio.

No existe ADR vigente en `decisions/` (solo `0001` y `0002`) para (b) ni (c): se registran como **ADR propuesto** `decisions/0003-email-templates-own-renderer-and-email-token.md` — siguiente número libre verificado, redactado desde `.cursor/templates/adr.md` con `status: proposed` — a aceptar en el checkpoint:

- **Contexto:** correo transaccional solo-texto, asunto hardcodeado, previews con credenciales; el enlace de invitado no existe.
- **Decisión:** renderer propio isomorfo `{{variable}}` con allowlist + escape; plantillas en DB con historial append-only y default en código; token de correo `order_access_tokens` (hash, TTL 30 días) emitido en el worker.
- **Alternativas:** `@react-email/render` (dependencia nueva, no isomorfo sin costo); reusar `orders.access_token_hash` (plaintext perdido); token one-time (fuera de alcance).
- **Consecuencias:** +3 tablas; +1 tipo de credencial que debe auditarse; el HTML vive en dos representaciones (preview React Email y renderer), alineadas por los defaults.
- **Reversibilidad:** esquema aditivo con `down` documentado; el código vuelve al default borrando la fila (o revirtiendo el encolado).

Si el dev prefiere no crear el ADR ahora, la puerta sigue siendo de doble sentido para (a) y (c); solo (b) —un token que concede acceso a contenido entregado— es de un solo sentido y **requiere** el ADR aceptado antes de `apply`.

---

## Checkpoint

- **Migración `0022` vs colisión con `feat/moneda-region`** (`0022_*` pendiente, memoria #1729): se confirma el número libre contra `origin/main` al arrancar `apply`; si `moneda-region` ya entró, pasa a `0023`. No se asume.
- **`session.email` no existe** (`SessionDTO = { userId, role }`): el test-send resuelve el destinatario en el servidor con `users.email` del actor. Se mantiene “el `to` del cliente se ignora/rechaza” (AC-EM-13) sin inventar un campo de sesión.
- **`runAdminMutation` no sirve para el test-send** (audita después del `mutate` y abre TX durante la red): se agrega `runAdminAction` en `admin-mutation.ts`. Publicar/reset/leer siguen con `runAdminMutation`/`runAdminRead` tal como dice la spec.
- 🛑 **El pedido tal cual deja deuda (alcance de paths):** `src/lib/errors/action-error.ts` (para `retryAfterSec` en `ActionErrorShape`, sin el cual AC-EM-13 no puede devolver `Retry-After`), `package.json` (`test:email`, `mutation:email`), `scripts/run-email-tests.mjs`, `stryker.email.config.json`, `src/lib/ops/tick-registry.ts` (`email-tick.batchLimit` + `queryBudget`), `tests/ops/tick-registry.test.mjs` (tabla `constants` extendida, **no** relajada), `docs/ops/ticks.md` y `decisions/0003-*.md` **no** están en los paths en scope de la spec. | Costo después: sin el runner los tests puros no corren en CI; sin `retryAfterSec` el 429 del test-send pierde la cabecera; sin registry el gate de `test:ops` marca drift. | Para cerrarlo: agregarlos a los paths del apply (son aditivos y no tocan contrato).
- **`db/schema.sql` no es el dump de dbmate**: el canónico es `.cursor/skills/database/schema/schema.sql` (`.dbmate.yml`); `db/schema.sql` está desfasado (pre-existente, nada lo lee). Se regenera el canónico con `npm run dbmate`; `db/schema.sql` no se edita a mano (o el dev decide eliminarlo en otro ciclo).
- **`tests/ops/tick-registry.test.mjs:128`** fija `REFUND_EMAIL_TICK_LIMIT`: se conserva la constante en `refund-state-email.ts` y la tabla `constants` se **extiende** con los dos tipos nuevos (el assert queda igual de estricto).
- **UI**: modo conformidad aprobado (sin tokens faltantes); si el dev quiere un ícono distinto para “Plantillas de email”, se ajusta en `admin-nav-icons.tsx` sin tocar el resto.

## Aprobado por dev: PENDIENTE

---

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: `.cursor/rules/constitution.mdc`, `constitution-fases.mdc`, `constitution-codigo.mdc`, `sdd-pipeline.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`; skills `nextjs-reference` (+ `rol-por-archivo.md`), `database` (esquema/migraciones), `backend-reference` (`jobs-scheduling.md`), `error-contract` (RFC 9457), `frontend-reference` (`design-language.md`), `test-infra` (Docker local).
