# Tasks — Plantillas de correo editables por evento

> Feature: `plantillas-correo` · Fecha: 2026-12-13 · Worktree: `/root/proyectos/playnex-plantillas-correo` · Rama: `feat/plantillas-correo`.
> Insumos: `specs/plantillas-correo/spec.md` (sellada, `sha256:57ad054a5a72`, 25 ACs, D1–D14), `specs/plantillas-correo/design.md` (con `## Checkpoint`), `specs/plantillas-correo/explore.md` (riesgo ALTO).
> Esta sesión escribe **solo** este archivo. No toca `src/**`, `db/**`, `emails/**`, `tests/**`, `next.config.ts`, `spec.md` ni `design.md`.
> **No sella**: aplicar es del dev; `sdd-apply` implementa una unidad a la vez y el dev commitea una unidad a la vez.

## Cómo leer este archivo

- Una **unidad de trabajo** = un comportamiento entregable, con sus tests en la misma unidad. **No** se agrupa por tipo de archivo. Cada unidad queda verde sola: `npm run build` (typecheck) + su suite (`npm run test:email`, `test:pg`, `test:admin-suite`, `test:ops`, `test:entrega`, `test:checkout`, `test:cuenta`, `test:storefront`, `test:migrations`, `test:pg-grants` según corresponda) + `npm run lint` + `npm run sdd:arch`.
- **Nunca** se cierra una unidad con código a medias "para la U-12". Si una unidad no puede quedar verde, no está bien partida: se parte distinto antes de empezar.
- Niveles de test según constitución (`constitution-codigo.mdc` → Testing): **1** puro, **2** flujo con lógica, **3** camino crítico (nivel 2 + recovery + segundo eje + mutation). Recordatorio de que **no existe `npm run typecheck`** en este repo: el typecheck es `npm run build` (`explore.md` → Medición 10).
- `[PD]` en el título de una unidad = la unidad toca al menos un archivo de la **deuda de paths abierta** (sección siguiente). También se marca `[PATH-DEBT]` a nivel de archivo.

## Deuda de paths abierta (`[PATH-DEBT]`) — se marca, no se resuelve acá

Estos archivos **no** están en `## Paths en scope` de `spec.md` sellada. Implementarlos sin enmendar los paths deja el commit fuera del alcance declarado (y el gate de pre-commit / `verify` lo va a marcar). Cerrarlo es decisión del dev: enmendar `## Paths en scope` en `spec.md` (**lo re-sella solo el dev**) o aceptar la excepción explícita.

| Archivo | Unidad que lo toca | Por qué se necesita |
|---|---|---|
| `scripts/run-email-tests.mjs` | U-01 | `tests/lib/**` no tiene runner hoy; sin él los tests puros no corren en CI |
| `package.json` | U-01 (`test:email` en `test:unit`), U-31 (`mutation:email`) | exponer el runner y el mutation del módulo |
| `src/lib/ops/tick-registry.ts` | U-18 | `email-tick` pasa a dispatcher: `title`, `batchLimit` de los 2 tipos nuevos, `queryBudget: "bounded-by-batch"` |
| `tests/ops/tick-registry.test.mjs` | U-18 | la tabla `constants` de IM-5 se **extiende** (asserts igual de estrictos, no se relajan) |
| `docs/ops/ticks.md` | U-18 | documentar los tipos nuevos del tick |
| `src/lib/errors/action-error.ts` | U-19 | `retryAfterSec` en `ActionErrorShape.error` (sin eso AC-EM-13 no puede devolver `Retry-After`) |
| `decisions/0003-*.md` | U-30 | ADR de renderer propio + token de correo (lo exige design §ADR para el token) |
| `stryker.email.config.json` | U-31 | mutation del renderer/validación/token (AC-EM-25) |

> Nota de precisión: `tests/ops/tick-registry.test.mjs` cae dentro del glob `tests/ops/**` de la spec; se marca igual porque el `## Checkpoint` del design lo listó como deuda de alcance y el dev decide si lo saca de la lista al enmendar. `db/schema.sql` **sí** está en scope; el dump canónico real es `.cursor/skills/database/schema/schema.sql` (dbmate) y no dispara el gate (no está en `sdd.paths.json`).

## Flujos conectados sin test hoy → caracterización obligatoria

De `explore.md` (`## Flujos conectados`, nivel actual 0):

| Flujo | Test hoy | Caracterización (antes de tocarlo) | Unidad que lo toca |
|---|---|---|---|
| `emails/**` previews React Email | **0** | U-26: guard estático que fija el estado actual (credenciales impresas, `TU_NUMERO`, `#`, USD, año fijo, "24h", mocks fuera de `PreviewProps`) | U-27 |
| `NEXT_PUBLIC_APP_URL` / links | **0** | U-06: fija el fallback silencioso a `http://localhost:3000` en `emails/lib/email-links.ts` y `src/lib/account/links.ts` | U-28 |
| `SmtpTransport.sendMail` (sin test de MIME) | parcial (solo envío refund) | U-10: fija el mensaje actual (`text/plain`, `EHLO localhost`, sin `Date`/`Message-ID`) | U-11 |

> Cuando la unidad que cambia el flujo actualiza un assert de caracterización, lo hace **porque el cambio está en la spec** (AC declarado). Se reemplaza la aserción por la nueva, **no** se borra ni se relaja el resto.

## Resumen de unidades

| # | Unidad | Grupo (orden pedido) | Nivel test |
|---|---|---|---|
| U-01 | Registro de eventos, allowlist, etiquetas y marca + runner `test:email` `[PD]` | 1 · lib puro | 1 |
| U-02 | Primitivas de validación: escape, URL, saneado, límites | 1 · lib puro | 1 |
| U-03 | Renderer isomorfo (asunto, texto, HTML, bloque de sistema) | 1 · lib puro | 1 |
| U-04 | Defaults + samples de los 5 eventos de cuenta/pagos | 1 · lib puro | 1 |
| U-05 | Defaults + samples de los 2 eventos de pedido | 1 · lib puro | 1 |
| U-06 | App URL canónico + caracterización del fallback de links | 1 · lib puro | 1–2 |
| U-07 | Migración `0022` + dump canónico + esquema/grants | 2 · esquema | 3 |
| U-08 | `template-store` server-only + plantilla efectiva con fallback | 3 · infra | 3 |
| U-09 | `smtp-config` desde env (sin valores) | 4 · SMTP | 1 |
| U-10 | Caracterización del `SmtpTransport` actual | 4 · SMTP | 2 |
| U-11 | `SmtpTransport` MIME `multipart/alternative` + headers + EHLO | 4 · SMTP | 2 |
| U-12 | Puerto extendido + adaptador (7 eventos) + resolver + composition root | 5 · puerto | 2 |
| U-13 | Token de correo del invitado (issue/resolve/purge) + lectura | 6 · token | 3 |
| U-14 | `loadOrderEmailData` sin contenido | 6 · worker | 3 |
| U-15 | `email-jobs` + `maybe-enqueue-*` (dedup idempotente) | 6 · outbox | 3 |
| U-16 | Cableado en TX de `consumeRelease` y `completeProviderDelivery` | 6 · outbox | 3 |
| U-17 | Worker `order-email` (token en runtime, bloque, dinero) + sentinel e2e | 6 · worker | 3 |
| U-18 | Dispatcher `email-tick` + registry + `docs/ops/ticks.md` `[PD]` | 6 · worker | 3 |
| U-19 | `runAdminAction` + `retryAfterSec` + códigos `[PD]` | 7 · admin | 3 |
| U-20 | `data/email-templates` (filas publish/reset, actor, audit) | 7 · admin | 3 |
| U-21 | `application/email-templates` (schemas + casos de uso) | 7 · admin | 3 |
| U-22 | `actions/email-templates` (publish/reset/readVersion) | 7 · admin | 3 |
| U-23 | `sendTestEmail` (application + action) | 7 · admin | 3 |
| U-24 | Página `/admin/plantillas-email` + view cliente (editor/preview/historial) | 7 · admin | 2 |
| U-25 | Nav + card SMTP en Configuración + `emailSmtpConfigured` | 7 · admin | 2 |
| U-26 | Caracterización estática de previews `emails/**` | 8 · previews/docs | 1 |
| U-27 | Previews alineadas a los defaults | 8 · previews/docs | 1–2 |
| U-28 | Guard build/runtime de `NEXT_PUBLIC_APP_URL` + `.env.example` | 8 · previews/docs | 1–2 |
| U-29 | `docs/email/deliverability.md` + `docs/ops/env-produccion.md` | 8 · previews/docs | doc |
| U-30 | ADR `decisions/0003-*` `[PD]` | 9 · cierre | doc |
| U-31 | Mutation del módulo (`stryker.email.config.json`) `[PD]` | 9 · cierre | 3 |
| U-32 | Cierre: suites completas, lint, build, arch, read-proof | 9 · cierre | 1–3 |

---

# Unidades de trabajo

## Unidad 1 — Declarar el registro de eventos y la allowlist del motor `[PD]`

- **Depende de:** — (arranca el ciclo).
- **Archivos:**
  - `src/lib/email/types.ts` (nuevo) · `src/lib/email/events.ts` (nuevo) · `src/lib/email/labels.ts` (nuevo) · `src/lib/email/brand.ts` (nuevo)
  - `scripts/run-email-tests.mjs` (nuevo) `[PATH-DEBT]`
  - `package.json` (script `test:email`, sumado a `test:unit`) `[PATH-DEBT]`
  - `tests/lib/email-events.test.ts` (nuevo)
- **Construye / contrato:**

  ```ts
  export const EMAIL_EVENT_IDS = [
    "cuenta.email_verify", "cuenta.password_reset", "cuenta.google_only",
    "cuenta.account_exists", "pagos.refund_state",
    "pedido.manual_pendiente", "pedido.automatico_listo",
  ] as const;
  export type EmailEventId = (typeof EMAIL_EVENT_IDS)[number];
  export type EmailVariableKind = "text" | "url";
  export type EmailVariableSpec = { readonly name: string; readonly kind: EmailVariableKind; readonly maxLength: number; readonly requiredInBody: boolean };
  export type EmailEventSpec = { readonly id: EmailEventId; readonly audience: "cuenta" | "pagos" | "pedido"; readonly variables: readonly EmailVariableSpec[]; readonly systemBlock: "none" | "order" };
  export const EMAIL_EVENT_SPECS: readonly EmailEventSpec[];
  export function eventSpec(id: EmailEventId): EmailEventSpec;
  export function allowlistFor(id: EmailEventId): readonly EmailVariableSpec[];
  // labels.ts — src/lib no puede importar features/entrega (dependency-cruiser)
  export function itemStatusLabel(s: string): string;      // valor crudo si no lo reconoce
  export function deliveryTypeLabel(t: string): string;    // valor crudo si no lo reconoce
  export const emailBrand: { /* hex del correo claro, fuente única */ };
  ```

  `types.ts` también define `EmailVariables`, `OrderEmailSystemItem`, `OrderEmailSystemBlock`, `TemplateErrorCode` (los 9 códigos), `RenderedEmail`, `TemplateValidationError`, `RenderResult`, `RenderInput`.
  Runner: calco de `scripts/run-entrega-tests.mjs` (`--import ./scripts/stub-server-only.mjs --experimental-strip-types --test --test-concurrency=1`), descubre `tests/lib` + `tests/checkout/order-email*` + `tests/cuenta/smtp-mime.test.ts`; **falla solo si no encuentra ningún archivo** (no por archivo futuro que todavía no existe) y `test:email` entra en `test:unit`.
- **AC:** **AC-EM-01** (registro exacto de 7 IDs + allowlist por evento: `kind`, `maxLength`, `requiredInBody`). Parte pura: la detección de `{{noExiste}}` es U-03.
- **Test:** `tests/lib/email-events.test.ts` — **nivel 1**. 7 IDs exactos y sin extras; allowlist de los 7 eventos (incluye `verifyUrl` **requiredInBody** en `cuenta.email_verify` y **no** required en pedidos); `systemBlock: "order"` solo en los 2 de pedido; `fullName` nunca `requiredInBody`; `itemStatusLabel`/`deliveryTypeLabel` mapean los 5 estados y los tipos de entrega y **devuelven el crudo** ante un valor desconocido.
- **Flujos conectados (explore):** ninguno en runtime; habilita todos los demás (registro es la fuente de allowlist del renderer, del Admin y del worker).
- **Commit:** `feat(email): registry de eventos y allowlist del motor de plantillas`
- **Riesgos:** `src/lib/email/**` es isomorfo — **nada** de `server-only` acá (lo usa el cliente en la preview). `labels.ts` duplica uniones literales a propósito: importar `features/entrega/domain/types` desde `src/lib` rompe `npm run sdd:arch`.

## Unidad 2 — Construir las primitivas de validación, escape y saneado

- **Depende de:** U-01.
- **Archivos:** `src/lib/email/validate.ts` (nuevo) · `tests/lib/email-validate.test.ts` (nuevo).
- **Construye / contrato:**

  ```ts
  export function escapeHtml(v: string): string;                  // & primero, luego < > " '
  export function assertHttpUrl(v: string): boolean;             // protocolo http(s), sin userinfo, host no vacío
  export function sanitizeTextValue(v: string, max: number): { ok: true; value: string } | { ok: false; code: TemplateErrorCode };
  export function scanTemplateTokens(subject: string, body: string): string[];   // orden de aparición, subject primero
  export function validateSubject(v: string): TemplateErrorCode | null;
  export function validateBody(v: string): TemplateErrorCode | null;
  ```

  Reglas: `text` → `trim()`, `\r\n?` a espacio, quitar `\u0000`, `> maxLength` → `VALUE_TOO_LONG`; `url` → `new URL` + protocolo `{http:,https:}` + `username/password` vacíos + host no vacío + `\s` → `INVALID_VALUE`, resto → `INVALID_URL`; asunto vacío/CR-LF/>200 → `SUBJECT_INVALID`; cuerpo vacío → `EMPTY_TEMPLATE`, `> 20_000` → `TEMPLATE_TOO_LONG`.
- **AC:** **AC-EM-02** (límites 200/201 y 20.000/20.001, whitespace, CR/LF en asunto, `VALUE_TOO_LONG`), **AC-EM-04** (escape `& < > " '`), **AC-EM-05** (primitivas de URL: `javascript:`, `data:`, `user:pass@`, host vacío → rechazo; `https://…` y `http://localhost:3000/…` → OK).
- **Test:** `tests/lib/email-validate.test.ts` — **nivel 1**. Tabla de casos por primitiva, incluidos los bordes exactos (`200`/`201`, `20_000`/`20_001`, valor de 80/81), `SENTINEL-<script>` escapado y `{{` sin cierre tratado como texto.
- **Flujos conectados (explore):** ninguno; es la base del render (U-03) y de la validación del Admin (U-21).
- **Commit:** `feat(email): validación, escape y saneado de variables del motor`
- **Riesgos:** el orden de escape importa (`&` primero) — invertirlo rompe AC-EM-04. `new URL` normaliza: no usarlo para reescribir el valor mostrado (el texto plano debe mostrar el literal del worker).

## Unidad 3 — Implementar el renderer isomorfo: asunto, texto, HTML y bloque de sistema

- **Depende de:** U-01, U-02.
- **Archivos:** `src/lib/email/render.ts` (nuevo) · `tests/lib/email-render.test.ts` (nuevo).
- **Construye / contrato:**

  ```ts
  export function renderEmail(input: RenderInput): RenderResult;
  // RenderResult = { ok: true; subject; html; text } | { ok: false; code; variable? }
  // RenderInput = { eventId; subject; bodyText; variables; system?; context: { appUrl; storeName; supportEmail; supportUrl; year } }
  ```

  Orden de errores determinista: `SUBJECT_INVALID` → `EMPTY_TEMPLATE` → `TEMPLATE_TOO_LONG` → `UNKNOWN_VARIABLE` → `MISSING_REQUIRED_IN_BODY` → por variable (`MISSING_VARIABLE`/`INVALID_VALUE`/`VALUE_TOO_LONG`/`INVALID_URL`). Sustitución **una sola pasada** (`replace` con función, el valor no se re-escanea). HTML: `<!doctype html>`, `lang="es"`, `<meta charset>`, viewport, shell 560 px, CSS inline, logo `${appUrl}/brand/logo.jpeg` con `alt`, `<a rel="noopener noreferrer">`, footer (tienda, soporte, año de `context.year`, leyenda de correo transaccional); **sin** `<script>`/`<style>`/`on*` y **nunca** `dangerouslySetInnerHTML` con datos de usuario. Bloque de sistema solo con `systemBlock === "order"` (ítems, código, total, CTA fijo “Ver mi pedido”, soporte). `ok:false` **no** devuelve HTML/texto parcial.
- **AC:** **AC-EM-01** (segunda mitad: `{{noExiste}}` → `UNKNOWN_VARIABLE` y `{{orderUrl}}` en `cuenta.email_verify` → `UNKNOWN_VARIABLE`), **AC-EM-03** (faltante / requerida-en-cuerpo / pedido sin `{{orderUrl}}` en el cuerpo es válido), **AC-EM-06** (una sola pasada), **AC-EM-07** (estructura HTML/texto/asunto y bloque), **AC-EM-04** (end-to-end: `fullName` hostil sale escapado en HTML y literal en texto).
- **Test:** `tests/lib/email-render.test.ts` — **nivel 1**. Cobertura mínima de esta unidad: registro/allowlist en render (EM-01), faltantes (EM-03), una sola pasada (EM-06), happy path con HTML válido y texto sin tags. La batería completa de escape/URL/HTML hostil se **cierra** en esta misma unidad con tabla de casos (≤ ~120 líneas de test).
- **Flujos conectados (explore):** es el motor del puerto (U-12), del Admin (U-21/U-24) y del worker (U-17).
- **Commit:** `feat(email): renderer isomorfo con allowlist, escape y bloque de sistema`
- **Riesgos:** isomorfismo estricto (sin `node:` imports, sin `server-only`). Un `<div>` por párrafo sin escapar el cuerpo editable rompe la separación “texto plano, nunca HTML libre” (D5).

## Unidad 4 — Escribir los defaults y samples de los 5 eventos de cuenta y pagos

- **Depende de:** U-03.
- **Archivos:** `src/lib/email/defaults.ts` (nuevo) · `src/lib/email/samples.ts` (nuevo) · `tests/lib/email-defaults.test.ts` (nuevo).
- **Construye / contrato:**

  ```ts
  export type EmailDefault = { subject: string; bodyText: string };
  export const EMAIL_DEFAULTS: Record<EmailEventId, EmailDefault>;   // completa en U-05
  export function defaultTemplateFor(id: EmailEventId): EmailDefault;
  export function sampleVariablesFor(id: EmailEventId): EmailVariables;
  export function sampleOrderSystemBlock(): OrderEmailSystemBlock;   // completa en U-05
  ```

  En esta unidad: `cuenta.email_verify`, `cuenta.password_reset`, `cuenta.google_only`, `cuenta.account_exists`, `pagos.refund_state` + sus samples (sin secretos ni tokens reales: URLs `https://playnexstore.com/...` de ejemplo).
- **AC:** **AC-EM-07** (parte: por evento, `subject` 1..200 en una línea, `text` sin tags con URLs, footer sin `#` ni año fijo).
- **Test:** `tests/lib/email-defaults.test.ts` — **nivel 1**: cada default de los 5 eventos renderiza `ok:true` con sus samples; asunto de una línea; HTML `<!doctype html>` + `lang="es"` + logo con `alt` + sin `<script>`; texto con URLs crudas; footer sin `#`.
- **Flujos conectados (explore):** fuente del reset (U-20) y de la preview del Admin (U-24).
- **Commit:** `feat(email): defaults y samples de los correos de cuenta y reembolso`
- **Riesgos:** no inventar copy comercial nuevo (promesas, plazos, links legales). Si un texto no está en la spec o en el correo actual, se conserva el actual o se omite la frase.

## Unidad 5 — Escribir los defaults y samples de los dos eventos de pedido

- **Depende de:** U-04 (mismo archivo `defaults.ts`/`samples.ts`).
- **Archivos:** `src/lib/email/defaults.ts` (extiende) · `src/lib/email/samples.ts` (extiende) · `tests/lib/email-defaults.test.ts` (extiende, mismo archivo).
- **Construye / contrato:** `EMAIL_DEFAULTS["pedido.manual_pendiente"]` y `EMAIL_DEFAULTS["pedido.automatico_listo"]`; `sampleOrderSystemBlock()` con `orderCode: "PX-000123"`, 2 ítems, total `BOB 250.00`, `orderUrl: "…/pedido/PRUEBA-NO-REAL"`, `supportUrl`, `supportEmail`. Los cuerpos **no** llevan `{{orderUrl}}` obligatorio (el CTA vive en el bloque) y **no** prometen plazos (“24h” no está en el default).
- **AC:** **AC-EM-07** (pedidos: bloque con código, ítems, total BOB, CTA, soporte y **sin** `content`/`input_data`/`failure_reason`/IDs internos), **AC-EM-03** (pedido sin `{{orderUrl}}` en el cuerpo es válido), **AC-EM-19** (parte: forma de los datos mostrados).
- **Test:** `tests/lib/email-defaults.test.ts` — **nivel 1**: los 2 defaults renderizan con `sampleOrderSystemBlock()`; el HTML contiene código/ítems/total/CTA; el texto lista los ítems; **ningún** campo de contenido ni ID interno; sin “24h” literal.
- **Flujos conectados (explore):** defaults de los eventos que el outbox encola (U-16).
- **Commit:** `feat(email): defaults y samples de los correos de pedido`
- **Riesgos:** el sample de pedido va a `body_html` de las versiones (U-20): **nunca** datos reales de cliente.

## Unidad 6 — Centralizar la App URL y fijar el fallback actual de los links

- **Depende de:** U-01.
- **Archivos:** `src/lib/email/app-url.ts` (nuevo) · `tests/lib/email-app-url.test.ts` (nuevo).
- **Construye / contrato:**

  ```ts
  export function getAppUrl(env?: EnvLike): string;                                  // dev: fallback documentado
  export function assertPublicAppUrl(env: EnvLike, opts: { mode: "build" | "runtime" }): string;  // prod sin var ⇒ throw accionable
  ```

- **AC:** **AC-EM-23** (parte pura: build sin var en producción falla con mensaje accionable, runtime falla explícito, dev tiene fallback documentado, links absolutos del dominio).
- **Test:** `tests/lib/email-app-url.test.ts` — **nivel 1–2**: matriz `{ build, runtime } × { var presente, var ausente } × { production, development }`; **y caracterización del flujo sin test hoy**: fija que `emails/lib/email-links.ts` y `src/lib/account/links.ts` hacen hoy fallback silencioso a `http://localhost:3000` (se actualiza en U-28 cuando pasen a `getAppUrl`). Reloj/no determinismo: ninguno.
- **Flujos conectados (explore):** `NEXT_PUBLIC_APP_URL` / build (hoy **sin test**); lo cierra U-28.
- **Commit:** `feat(email): App URL canónica con guard de producción`
- **Riesgos:** `NEXT_PUBLIC_*` se inlinea en build — un guard solo runtime no repara un build sin la variable (`explore.md` → Medición 4). El fallback de dev debe quedar escrito en el código, no silencioso.

## Unidad 7 — Crear la migración `0022` con las tres tablas y verificar esquema/grants

- **Depende de:** — (paralela a U-01..U-06 por capa, pero antes de U-08).
- **Archivos:** `db/migrations/0022_email_templates.sql` (nuevo) · `db/schema.sql` (actualizado) · `.cursor/skills/database/schema/schema.sql` (regenerado, **artefacto**, no se edita a mano) · `tests/admin/email-templates-schema.test.ts` (nuevo).
- **Construye:** `email_templates` (PK `key`, `event_type` UNIQUE con CHECK de los 7 IDs, CHECKs de longitud/CR-LF/NUL, `is_active`, `version`, `updated_by`), `email_template_versions` (append-only, `UNIQUE (template_key, version)`, `change_kind IN ('publish','reset')`, `restored_from_version`, trigger `forbid_mutation()`), `order_access_tokens` (`token_hash bytea UNIQUE CHECK octet_length=32`, `purpose='email_delivery'`, `expires_at > created_at`, `revoked_at`, índices `(order_id)` y `(expires_at)`); grants `SELECT/INSERT/UPDATE` en `email_templates`, `SELECT/INSERT` en `email_template_versions` (sin UPDATE/DELETE), CRUD en `order_access_tokens`; `migrate:down` dropea las 3 tablas. **Sin seed ni backfill.**
- **AC:** **AC-EM-10** (grants + trigger: `UPDATE`/`DELETE` sobre `email_template_versions` rechazado por trigger y por rol), **AC-EM-24** (migración aditiva con `down` documentado, `test:migrations`/`test:pg`/`test:pg-grants` verdes).
- **Test:** `tests/admin/email-templates-schema.test.ts` — **nivel 3** (Postgres local Docker): tablas/columnas/tipos/defaults; CHECKs de asunto (0/201/`\r\n`) y cuerpo (0/`\u0000`); `event_type` fuera de los 7 → error; `UNIQUE (template_key, version)`; trigger bloquea UPDATE/DELETE; `ON DELETE RESTRICT` en la raíz. Grants se validan con `npm run test:pg-grants`.
- **Flujos conectados (explore):** `db/migrations` (aditivo). **Datos destructivos:** el `down` borra las 3 tablas → en prod, **dump previo + aviso al dev** (constitución → datos destructivos); en local no hay datos que perder.
- **Commit:** `feat(db): migración 0022 con plantillas de correo y tokens de acceso`
- **Riesgos:** colisión de prefijo con `feat/moneda-region` (resuelto por el dev: `origin/main` llega a `0021`, no colisiona). `db/schema.sql` no es el dump de dbmate: se regenera el canónico con `npm run dbmate`; no editar `db/schema.sql` a mano.

## Unidad 8 — Implementar el `template-store` y la resolución de la plantilla efectiva

- **Depende de:** U-01, U-04, U-05, U-07.
- **Archivos:** `src/lib/email/template-store.ts` (nuevo) · `tests/admin/email-templates-store.test.ts` (nuevo).
- **Construye / contrato** (`import "server-only"`; usa `Queryable` de `src/lib/db/queryable.ts`):

  ```ts
  export type EmailTemplateRecord = { key: string; eventType: EmailEventId; subject: string; bodyText: string; bodyHtml: string; variablesSchema: unknown; isActive: boolean; version: number; updatedBy: string | null; updatedAt: Date };
  export type EffectiveEmailTemplate = { subject: string; bodyText: string; bodyHtml: string; variablesSchema: readonly EmailVariableSpec[]; source: "custom" | "default"; version: number };
  export async function readEffectiveTemplate(db: Queryable, id: EmailEventId): Promise<EffectiveEmailTemplate>;
  export async function listTemplateSummaries(db: Queryable): Promise<EmailTemplateSummary[]>;
  export async function readTemplateHistory(db: Queryable, id: EmailEventId, limit?: number): Promise<EmailTemplateVersionRecord[]>;
  export async function readTemplateVersion(db: Queryable, id: EmailEventId, version: number): Promise<EmailTemplateVersionRecord | null>;
  ```

  Sin fila **o** `is_active=false` → default de `defaults.ts` con `source:"default"`, `version` = 0 (sin fila) o el de la fila (reset).
- **AC:** **AC-EM-08** (parte lectura: sin fila activa → default; con fila activa → `source:"custom"`), **AC-EM-10** (parte lectura de historial/versión).
- **Test:** `tests/admin/email-templates-store.test.ts` — **nivel 3**: sin fila → default; fila activa → custom; `is_active=false` → default conservando `version`; `listTemplateSummaries` devuelve los 7 con `source`; `readTemplateHistory` ordena desc; `readTemplateVersion` devuelve snapshot exacto y `null` si no existe.
- **Flujos conectados (explore):** `TransactionalEmailPort` (lo consume U-12) y Admin (U-21).
- **Commit:** `feat(email): template store con plantilla efectiva y fallback a default`
- **Riesgos:** `src/lib` no puede importar `features/**` (`dependency-cruiser`). Sin cache (D-decisión del design): publicar se ve en el envío siguiente.

## Unidad 9 — Leer la configuración SMTP desde env sin exponer valores

- **Depende de:** U-01.
- **Archivos:** `src/lib/email/smtp-config.ts` (nuevo) · `tests/lib/email-smtp-config.test.ts` (nuevo).
- **Construye / contrato:**

  ```ts
  export const SMTP_DEFAULTS = { port: 465, secure: true, fromName: "PlayNexStore" } as const;
  export type SmtpRuntimeConfig = { host: string; port: number; secure: boolean; user: string; pass: string; from: string; fromName: string; helo: string; replyTo: string | null; messageIdDomain: string };
  export function readSmtpConfig(env?: NodeJS.ProcessEnv): SmtpRuntimeConfig | null;   // null si falta HOST/USER/PASS
  export function isSmtpConfigured(env?: NodeJS.ProcessEnv): boolean;
  ```

  `from` = `SMTP_FROM` (fallback `SMTP_USER`), `helo` = `SMTP_HELO` (fallback dominio de `from`, **nunca** `localhost`), `messageIdDomain` = host de `from`.
- **AC:** **AC-EM-14** (parte servidor: `configured=true` con host/user/pass, `false` sin `SMTP_PASS`; la config **no** se serializa a ningún response/componente).
- **Test:** `tests/lib/email-smtp-config.test.ts` — **nivel 1**: config completa → objeto correcto; falta cada una de las 3 → `null`; defaults de puerto/secure/fromName; `helo` nunca `localhost`; `isSmtpConfigured` coherente con `readSmtpConfig`.
- **Flujos conectados (explore):** Admin/SMTP (hoy sin status).
- **Commit:** `feat(email): configuración SMTP desde entorno con status booleano`
- **Riesgos:** el objeto **nunca** cruza a un componente ni a un response; solo `configured: boolean` (U-25).

## Unidad 10 — Fijar el comportamiento actual del `SmtpTransport` antes de tocarlo

- **Depende de:** U-01.
- **Archivos:** `tests/cuenta/smtp-transport.characterization.test.ts` (nuevo, fake socket).
- **Construye:** red de seguridad del transporte con un **fake socket** (sin red real): captura el diálogo SMTP y fija el mensaje que hoy produce `sendMail`.
- **AC:** ninguno nuevo — habilita **AC-EM-20** (la caracterización es la red que atrapa la cascada del cambio de MIME).
- **Test:** `tests/cuenta/smtp-transport.characterization.test.ts` — **nivel 2**: hoy `Content-Type: text/plain; charset=utf-8`, `EHLO localhost` en ambas fases, `Subject` RFC 2047 vía `encodeSubject`, `sanitizeHeaderValue` recorta CR/LF, `dotStuff` activo, **sin** `Date` ni `Message-ID` propios.
- **Flujos conectados (explore):** `SmtpTransport.sendMail` (parcial, sin test de MIME) — es la caracterización obligatoria previa a U-11.
- **Commit:** `test(cuenta): caracterización del transporte SMTP previa al MIME`
- **Riesgos:** fijar defectos es deliberado: el valor es que U-11 cambie el assert por la nueva verdad **a la vista**, no borrarlo. Si el diálogo actual varía por entorno, se fija con el fake socket, no con timeouts.

## Unidad 11 — Armar el MIME `multipart/alternative` con headers y EHLO del dominio

- **Depende de:** U-10 (caracterización), U-09 (`helo`/`messageIdDomain`).
- **Archivos:** `src/features/cuenta/lib/smtp-transport.ts` (editado) · `tests/cuenta/smtp-mime.test.ts` (nuevo) · `tests/cuenta/smtp-transport.characterization.test.ts` (assert de `EHLO` y `Content-Type` actualizado al contrato nuevo).
- **Construye / contrato:**

  ```ts
  export type SmtpSendInput = { from: string; to: string; subject: string; text: string; html?: string; replyTo?: string };
  export type SmtpTransportConfig = { host: string; port: number; secure: boolean; user: string; pass: string; helo: string; messageIdDomain: string; timeoutMs?: number };
  // sendMail(input: SmtpSendInput): Promise<{ messageId: string }>
  ```

  Headers en orden fijo: `From` (display name RFC 2047), `To`, `Reply-To` (si existe), `Subject` (`encodeSubject`), `Date` (`toUTCString`), `Message-ID` (`<${randomUUID()}@${messageIdDomain}>`), `MIME-Version: 1.0`, `Content-Type: multipart/alternative; boundary="pnx_<32hex>"`; partes `text/plain; charset="utf-8"` y `text/html; charset="utf-8"` en base64 a 76 columnas; `dotStuff` sobre el ensamblado (idempotente en base64); `EHLO <helo>` en ambas fases; sin `html` → una sola parte de texto (compatibilidad). `messageId` devuelto = el `Message-ID` generado.
- **AC:** **AC-EM-20** completo (boundary/partes/base64/`Subject` RFC 2047 decodificable con acentos/`Date`/`Message-ID` del dominio/`From`/`Reply-To`/`EHLO` = `SMTP_HELO` y nunca `localhost`/dot-stuffing/`providerMessageId` == `Message-ID`).
- **Test:** `tests/cuenta/smtp-mime.test.ts` — **nivel 2** con fake socket: parsea el mensaje crudo, decodifica base64 y RFC 2047, verifica orden de headers, boundary cerrado y ausencia de `EHLO localhost`.
- **Flujos conectados (explore):** SMTP/MIME — consumido por `createGmailSmtpEmailAdapter` (U-12) y por todos los correos.
- **Commit:** `feat(cuenta): MIME multipart y headers de entregabilidad en el transporte SMTP`
- **Riesgos:** cambiar `SmtpSendInput` toca al adaptador (U-12 debe entrar antes o en el mismo push que lo consuma; el adaptador actual aún compila porque `html`/`replyTo` son opcionales). Nunca loguear `user`/`pass`: el mensaje de error del socket se recorta a 300 chars y se filtra.

## Unidad 12 — Extender el puerto de correo y el adaptador a los siete eventos

- **Depende de:** U-03, U-08, U-09, U-11.
- **Archivos:** `src/features/checkout/lib/email/transactional-email.ts` (editado) · `src/features/checkout/lib/email/template-resolver.ts` (nuevo) · `src/features/cuenta/lib/email.ts` (editado) · `src/lib/errors/codes.ts` (editado: `SMTP_CONFIG_MISSING`, `SMTP_SEND_FAILED`, `TEMPLATE_INVALID`) · `tests/checkout/transactional-email-adapter.test.ts` (nuevo) · `tests/checkout/refund-state-email.test.ts` / `refund-state-email-flow.test.ts` (fakes actualizados al nuevo constructor, **mismos asserts de comportamiento**).
- **Construye / contrato:**

  ```ts
  export type TransactionalEmailMessage =
    | /* los 5 eventos actuales, sin cambios de variables */
    | { template: "pedido.manual_pendiente" | "pedido.automatico_listo"; to: string; variables: OrderEmailVariables; system: OrderEmailSystemBlock };

  export function createGmailSmtpEmailAdapter(opts: {
    env?: NodeJS.ProcessEnv;
    transport: SmtpTransport;
    resolveTemplate: (id: EmailEventId) => Promise<EffectiveEmailTemplate>;
    renderEmail: (input: RenderInput) => RenderResult;
  }): TransactionalEmailPort;

  export function createTemplateResolver(db: Queryable): (id: EmailEventId) => Promise<EffectiveEmailTemplate>;
  export function getTransactionalEmailPort(env?: NodeJS.ProcessEnv, db: Queryable = getPool()): TransactionalEmailPort;
  ```

  `send()`: config ausente → `SMTP_CONFIG_MISSING` (`retryable:false`) → resolver → render (`!ok` → `TEMPLATE_INVALID`, `retryable:false`) → `transport.sendMail({ from: "«fromName» <from>", to, subject, text, html, replyTo })` → `{ ok: true, providerMessageId }`; excepción → `SMTP_SEND_FAILED` (`retryable:true`). Se retiran `subjectFor` y `renderText`.
- **AC:** **AC-EM-07** (el envío lleva HTML + texto y asunto de la plantilla), **AC-EM-20** (el `providerMessageId` propagado es el `Message-ID`), **AC-EM-24** (los correos de cuenta y refund siguen saliendo; sin relajar asserts existentes).
- **Test:** `tests/checkout/transactional-email-adapter.test.ts` — **nivel 2**: los 7 templates renderizan y llegan al transporte con `text`+`html`; sin config → `SMTP_CONFIG_MISSING` sin tocar el transporte (spy); plantilla inválida → `TEMPLATE_INVALID` no retryable; excepción del transporte → `SMTP_SEND_FAILED` retryable; `providerMessageId` == `Message-ID` del transporte.
- **Flujos conectados (explore):** `TransactionalEmailPort` + SMTP (todos los correos), `getTransactionalEmailPort` como composition root.
- **Commit:** `feat(checkout): puerto de correo con plantilla resuelta, HTML y los dos eventos de pedido`
- **Riesgos:** es un cambio de contrato de un puerto interno sin consumidor externo (design §Contrato). Actualizar los fakes existentes **no** es relajar: el resultado esperado del refund no cambia.

## Unidad 13 — Emitir y resolver el token de correo del invitado

- **Depende de:** U-07.
- **Archivos:** `src/features/checkout/lib/order-access.ts` (editado) · `src/features/entrega/application/get-order-delivery-view.ts` (editado) · `tests/checkout/order-email-token.test.ts` (nuevo) · `tests/checkout/order-access.test.ts` (extendido).
- **Construye / contrato** (mismo archivo dueño de la resolución del token; reusa `generateOpaqueToken`/`hashOpaqueToken` de `src/lib/tokens/opaque-token.ts`):

  ```ts
  export const EMAIL_DELIVERY_TOKEN_TTL_DAYS = 30;
  export async function issueEmailDeliveryToken(db: Queryable, input: { orderId: string; now?: Date }): Promise<{ plaintext: string; expiresAt: Date }>;
  export async function resolveEmailDeliveryToken(db: Queryable, plaintext: string, now?: Date): Promise<{ orderId: string } | null>;
  export async function purgeExpiredOrderAccessTokens(db: Queryable, input: { now: Date; limit?: number }): Promise<number>;
  ```

  `getOrderByAccessToken` **no** cambia de firma ni de código de error: intenta `orders.access_token_hash` y, si no hay fila, el token de correo; toda falla sigue siendo `ORDER_NOT_FOUND` (404 uniforme). `getOrderDeliveryView` acepta el token de correo con la misma comparación timing-safe.
- **AC:** **AC-EM-18** completo (guest → `/pedido/<token>`; en DB solo `sha256`, `purpose='email_delivery'`, `expires_at` futuro; raw fuera de DB/logs; expirado/revocado/otro pedido → 404 uniforme; registrado → `/cuenta/ordenes`; lecturas concurrentes sin aflojar timing-safe), **AC-EM-10** (purga acotada, indexada).
- **Test:** `tests/checkout/order-email-token.test.ts` + `order-access.test.ts` extendido — **nivel 3**: issue/resolve/purge; reloj inyectado (`now`) para expiración sin flakiness; concurrencia de lectura (N resolves en paralelo → mismo `orderId`); revocado → `null`; purga respeta `limit` y solo borra > 30 días.
- **Flujos conectados (explore):** `getOrderByAccessToken` (10 callers) y `getOrderDeliveryView` (7 callers) — **nivel 3 ya existente**: sus tests deben seguir verdes.
- **Commit:** `feat(checkout): token de acceso al pedido para el enlace del correo`
- **Riesgos:** IDOR/BOLA: el token concede acceso a contenido entregado — el `purpose` y el 404 uniforme no se relajan; `timing-safe` intacto. No loguear el plaintext.

## Unidad 14 — Cargar los datos del correo de pedido sin contenido cifrado

- **Depende de:** U-01, U-07.
- **Archivos:** `src/features/checkout/lib/email/order-email-data.ts` (nuevo) · `tests/checkout/order-email-sentinel.test.ts` (nuevo, parte `loadOrderEmailData`).
- **Construye / contrato:**

  ```ts
  export type OrderEmailData = {
    to: string; isGuest: boolean; fullName: string; orderCode: string; orderTotal: string;
    items: readonly OrderEmailSystemItem[]; system: OrderEmailSystemBlock;
  };
  export async function loadOrderEmailData(db: Queryable, orderId: string): Promise<OrderEmailData | null>;
  ```

  **Una** query con allowlist de columnas: `o.public_code, o.status, o.currency, o.total, o.user_id, o.guest_email, u.email, u.full_name, oi.product_title, oi.variant_name, oi.quantity, oi.line_total, oi.fulfillment_status, oi.fulfillment_type`. **Nunca** `deliveries`, `content_enc`, `input_data`, `failure_reason`. `orderTotal` = `formatMoney(total, currency)` con `isStoreCurrency`. `system.orderUrl` lo completa el worker en U-17 (tras emitir el token si es invitado).
- **AC:** **AC-EM-15** (parte: el lector no consulta `deliveries`/`content_enc`), **AC-EM-19** (parte: código, ítems, total BOB, estado; sin `input_data`/`failure_reason`/IDs ni datos de otro usuario).
- **Test:** `tests/checkout/order-email-sentinel.test.ts` — **nivel 3**: pedido con `SENTINEL-*` en `deliveries.content_enc`/`input_data` → el resultado no contiene `SENTINEL`; pedido de invitado (`user_id IS NULL`) usa `guest_email`; registrado usa `users.email`; sin destinatario → `to` vacío (el worker decide `dead`); `orderTotal` formateado con la moneda del pedido.
- **Flujos conectados (explore):** `getOrderDeliveryView` (el correo **no** lo usa: por eso este lector).
- **Commit:** `feat(checkout): lector de datos de pedido para el correo sin contenido entregado`
- **Riesgos:** es el punto donde se juega AC-EM-15: cualquier JOIN a `deliveries` es una regresión de seguridad, no un detalle de performance.

## Unidad 15 — Encolar los eventos de pedido con dedup idempotente

- **Depende de:** U-01.
- **Archivos:** `src/features/entrega/data/email-jobs.ts` (nuevo) · `src/features/entrega/application/maybe-enqueue-order-email.ts` (nuevo) · `tests/entrega/order-email-enqueue.test.ts` (nuevo).
- **Construye / contrato:**

  ```ts
  export const ORDER_EMAIL_QUEUE = "email";
  export type OrderEmailEvent = "pedido.manual_pendiente" | "pedido.automatico_listo";
  export function orderEmailDedupKey(event: OrderEmailEvent, orderId: string): string;   // email:<event>:<orderId>
  export async function insertOrderEmailJob(db: Queryable, input: { event: OrderEmailEvent; orderId: string }): Promise<boolean>;
  export async function maybeEnqueueManualPending(db: Queryable, orderId: string): Promise<boolean>;
  export async function maybeEnqueueAutomaticReady(db: Queryable, orderId: string): Promise<boolean>;
  ```

  Payload ≤ 2 KB: `{ event, orderId }` — **sin** `to`, sin token, sin contenido. `INSERT … ON CONFLICT DO NOTHING` apoyado en `uq_jobs_dedup`. Los helpers derivan el estado de `order_items` (no del `ReleaseOutcome`): manual = existe `manual_chat` + `awaiting_manual`; automático = `count(*) > 0 AND cancelled = 0 AND delivered = total` sobre `own_stock|provider_code|provider_topup`.
- **AC:** **AC-EM-16** y **AC-EM-17** (parte: helper de dedup y criterio de disparo, incluido “automático `failed` no dispara” y “solo manual no recibe automático”), **AC-EM-15** (payload sin token/PII).
- **Test:** `tests/entrega/order-email-enqueue.test.ts` — **nivel 3**: insertar dos veces la misma clave → 1 job (`true`/`false`); `done`/`dead` permiten re-encolar; manual con `awaiting_manual` → encola; solo automáticos `delivered` → encola; mixto → ambos; un automático `pending`/`failed`/`cancelled` → no encola; payload sin `SENTINEL`.
- **Flujos conectados (explore):** outbox (`jobs`), `consumeRelease`/`completeProviderDelivery` (los cablea U-16).
- **Commit:** `feat(entrega): encolado idempotente de los correos de pedido`
- **Riesgos:** dedup parcial solo sobre `pending`/`processing` — re-encolar tras `dead` es correcto y deliberado. No mover la resolución de la plantilla al encolado (congelaría la plantilla y duplicaría PII).

## Unidad 16 — Cablear el encolado en la TX del release y de la entrega de proveedor

- **Depende de:** U-15.
- **Archivos:** `src/features/entrega/application/consume-release.ts` (editado) · `src/features/entrega/application/complete-provider-delivery.ts` (editado) · `tests/entrega/order-email-events.test.ts` (nuevo).
- **Construye:** en `consumeRelease`, **después** de `applyOrderState` y antes del `return outcome`: `await maybeEnqueueManualPending(db, order.id); await maybeEnqueueAutomaticReady(db, order.id);`. En `completeProviderDelivery`, tras `applyOrderState`: `await maybeEnqueueAutomaticReady(db, item.orderId);`. Ambas llamadas comparten la TX existente (no se abren transacciones nuevas).
- **AC:** **AC-EM-16** completo (job con dedup `email:pedido.manual_pendiente:<orderId>` en la misma TX; TX revertida → sin job; solo automático no lo recibe; segundo release no duplica), **AC-EM-17** completo (último automático `delivered` por `own_stock` o `completeProviderDelivery`; solo manual no; `failed` no; mixto recibe uno de cada).
- **Test:** `tests/entrega/order-email-events.test.ts` — **nivel 3** (rompe la TX a propósito → 0 jobs), concurrencia: dos releases en paralelo del mismo pedido → 1 job; recovery: re-release del mismo pedido con job `dead` → 1 job nuevo.
- **Flujos conectados (explore):** `consumeRelease` (6 callers, nivel 3 ya existente), `completeProviderDelivery` (8 callers) — sus suites tienen que seguir verdes.
- **Commit:** `feat(entrega): disparar los correos de pedido en la transacción de entrega`
- **Riesgos:** esto toca un flujo de dinero/fulfillment ya probado: el `INSERT` de jobs no debe poder hacer fallar el release por un correo (respeta `uq_jobs_dedup`, sin locks adicionales). Presupuesto de queries del `fulfillment-tick` no cambia (helpers ≤ 2 queries).

## Unidad 17 — Implementar el worker del correo de pedido con token en runtime

- **Depende de:** U-12, U-13, U-14, U-16.
- **Archivos:** `src/features/checkout/lib/email/order-email.ts` (nuevo) · `tests/checkout/order-email-worker.test.ts` (nuevo) · `tests/checkout/order-email-sentinel.test.ts` (extendido: sentinel end-to-end).
- **Construye / contrato:**

  ```ts
  export const ORDER_EMAIL_TICK_LIMIT = 10;
  export type ClaimedOrderEmailJob = { id: string; type: string; dedupKey: string | null; payload: unknown; attempts: number; maxAttempts: number };
  export async function claimOrderEmailJobs(db: Queryable, input: { now: Date; limit: number; workerId: string; types: readonly string[] }): Promise<ClaimedOrderEmailJob[]>;
  export async function recoverStuckOrderEmailJobs(db: Queryable, input: { now: Date }): Promise<number>;
  export async function sendOrderEmailJob(deps: { db: Queryable; emailPort: TransactionalEmailPort; job: ClaimedOrderEmailJob; correlationId: string }): Promise<"sent" | "retried" | "dead" | "duplicated">;
  ```

  Pasos: parsear payload en la frontera (uuid válido + event permitido, si no → `dead` “payload invalido”) → `loadOrderEmailData` → destinatario (`users.email` o `guest_email`; sin destinatario → `dead`) → `orderUrl` (registrado `/cuenta/ordenes`; invitado `issueEmailDeliveryToken` → `/pedido/<plaintext>`) → variables (`fullName` o `"cliente"`, `orderCode`, `orderTotal`, `supportUrl` = `${appUrl}/soporte`, `supportEmail` de `getSupportContact`) → bloque de sistema con `itemStatusLabel`/`deliveryTypeLabel` → `send` → `done`/`requeueJob` (backoff existente)/`markJobDead`. Logs `email.job.sent|retry|dead` con `correlationId`, `jobId`, `type`, `code`: **nunca** token, cuerpo, destinatario completo ni credenciales.
- **AC:** **AC-EM-15** completo (ninguna fila de `jobs` con el sentinel; HTML/text sin sentinel; token ausente de `jobs.payload`, logs y audit), **AC-EM-18** (token emitido en el worker, raw nunca persistido), **AC-EM-19** completo (bloque con datos del pedido, soporte de `store_settings`, sin `TU_NUMERO` y sin contacto roto si no hay soporte), **AC-EM-16/17** (resultado del envío: `sent`/`retried`/`dead`/`duplicated`).
- **Test:** `tests/checkout/order-email-worker.test.ts` + `order-email-sentinel.test.ts` — **nivel 3**: happy path guest y registrado (URL correcta); reintento emite token nuevo; `SMTP_SEND_FAILED` → `retried` con backoff; `TEMPLATE_INVALID` → `dead`; job duplicado (`dedup_key` en `done`) → `duplicated` sin enviar; reloj inyectado.
- **Flujos conectados (explore):** `email-tick` → worker, outbox, token.
- **Commit:** `feat(checkout): worker que arma y envía los correos de pedido`
- **Riesgos:** el envío SMTP ocurre **fuera** de toda TX (regla del refund). Un reintento deja un token huérfano que expira solo: no se compensa ni se revoca (cota `max_attempts` + purga U-13).

## Unidad 18 — Convertir `email-tick` en dispatcher y actualizar el registry `[PD]`

- **Depende de:** U-17.
- **Archivos:** `src/features/checkout/lib/email/email-tick.ts` (nuevo) · `src/features/checkout/lib/email/refund-state-email.ts` (extracción mecánica de `sendRefundStateEmailJob`; `REFUND_EMAIL_TICK_LIMIT` **se queda**) · `src/app/api/internal/jobs/email-tick/route.ts` (editado: solo la llamada a `runEmailTick`) · `src/lib/ops/tick-registry.ts` `[PATH-DEBT]` · `tests/ops/tick-registry.test.mjs` `[PATH-DEBT]` · `docs/ops/ticks.md` `[PATH-DEBT]` · `tests/ops/email-tick.dispatcher.test.ts` (nuevo).
- **Construye / contrato:**

  ```ts
  export const EMAIL_TICK_LIMIT = 10;
  export const EMAIL_TICK_JOB_TYPES = ["pagos.refund_state", "pedido.manual_pendiente", "pedido.automatico_listo"] as const;
  export type EmailTickResult = { claimed: number; sent: number; duplicated: number; retried: number; dead: number; recovered: number; correlationId: string };
  export async function runEmailTick(input: { db: Queryable; emailPort: TransactionalEmailPort; workerId: string; limit?: number; now?: Date }): Promise<EmailTickResult>;
  ```

  Orden: purga acotada (`purgeExpiredOrderAccessTokens`, `limit: 200`, fallo no fatal) → recover → claim único (3 tipos, `SKIP LOCKED`) → `switch (job.type)`; tipo desconocido → `markJobDead("tipo desconocido")`. `EmailTickResult` conserva **exactamente** las 7 llaves (`tests/ops/email-tick.contract.test.ts` no cambia). Registry: `title` → “Outbox de correo transaccional”; `batchLimit` agrega los 2 tipos (`limit: 10`, `source: "order-email.ts:ORDER_EMAIL_TICK_LIMIT"`); `queryBudget: "bounded-by-batch"`. `docs/ops/ticks.md` documenta los tres tipos.
- **AC:** **AC-EM-21** completo (3 tipos despachados; lock único; tick solapado no procesa; desconocido → `dead` con razón; `{data}` mantiene/agrega llaves sin romper `ops`; ≤10/corrida; refund sin regresión).
- **Test:** `tests/ops/email-tick.dispatcher.test.ts` + `tests/ops/tick-registry.test.mjs` extendido — **nivel 3**: dispatch por tipo; 2.º tick concurrente `skipped:locked`; `EMAIL_TICK_JOB_TYPES` ≠ registro del worker → falla; tabla `constants` de IM-5 **extendida** con los 2 tipos (asserts igual de estrictos).
- **Flujos conectados (explore):** `email-tick` route → worker (`tests/ops/email-tick.*`), `tick-registry` (gate `test:ops`).
- **Commit:** `feat(checkout): email-tick como dispatcher de reembolso y pedidos`
- **Riesgos:** `tests/ops/tick-registry.test.mjs:128` fija `REFUND_EMAIL_TICK_LIMIT`: la constante no se mueve y el assert se **extiende**, nunca se relaja. La ruta mantiene lock, auth y `{ data: result }`.

## Unidad 19 — Agregar `runAdminAction` con audit fuera de la transacción `[PD]`

- **Depende de:** U-01 (`codes.ts`); independiente de U-20.
- **Archivos:** `src/features/admin/data/admin-mutation.ts` (editado) · `src/lib/errors/action-error.ts` `[PATH-DEBT]` · `src/lib/errors/codes.ts` (editado: `TEMPLATE_CONFLICT`, `SMTP_NOT_CONFIGURED`) · `tests/admin/admin-action.test.ts` (nuevo).
- **Construye / contrato:**

  ```ts
  export async function runAdminAction<T>(deps: AdminDeps, spec: {
    action: string;
    entityType: string;
    rateLimit?: { key: string; limit: number; windowMs: number };
    mutate?: (client: PoolClient, actor: AdminActor) => Promise<unknown>;   // hook audit-only opcional
    run: (input: { actor: AdminActor; ip: string | null }) => Promise<{ data: T; after: unknown }>;
  }): Promise<ActionResult<T>>;
  // action-error.ts: ActionErrorShape.error.retryAfterSec?: number
  ```

  Orden exacto: `sanitizeIp` → `requireAdmin` (la existente, misma firma y logs) → rate limit → `run()` **sin** TX abierta → TX corta `BEGIN / INSERT audit_log / COMMIT` → `{ ok: true, data }`. `failure()` se reusa tal cual. `runAdminMutation` **no** cambia de comportamiento (39 callers intactos).
- **AC:** **AC-EM-11** (base: sin sesión 401, no-admin 403 y cero escrituras/audit), **AC-EM-13** (base: `retryAfterSec` disponible para el 429), **AC-EM-10** (audit con actor/IP/resultado).
- **Test:** `tests/admin/admin-action.test.ts` — **nivel 3**: 401/403 sin escribir ni auditar; rate limit con `retryAfterSec`; audit insertado **después** del efecto y con el resultado; si `run()` lanza, no queda audit de éxito; `runAdminMutation` sigue auditando dentro de su TX (test de no regresión sobre un caller existente).
- **Flujos conectados (explore):** `runAdminMutation` (39 callers, nivel 2): extraer no debe cambiar comportamiento.
- **Commit:** `feat(admin): runAdminAction para efectos con audit posterior`
- **Riesgos:** si `run()` tiene éxito y falla el audit, el efecto ya ocurrió (no hay compensación): se loguea y se devuelve error explícito; no se reintenta a ciegas. No mover `runAdminMutation` a este helper.

## Unidad 20 — Persistir publicar/restablecer con lock y auditoría

- **Depende de:** U-07, U-08, U-19.
- **Archivos:** `src/features/admin/data/email-templates.ts` (nuevo) · `tests/admin/email-templates-data.test.ts` (nuevo).
- **Construye / contrato:**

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

  `publishTemplateRow`: `SELECT version … FOR UPDATE` → `current = row?.version ?? 0` → `current !== expectedVersion` ⇒ `BusinessError(TEMPLATE_CONFLICT)` sin escribir → `INSERT` versión `publish` + `INSERT … ON CONFLICT (key) DO UPDATE` (`is_active = true`, `version`, `updated_by`, `updated_at`). `resetTemplateRow`: mismo lock; `is_active = false`, `version + 1`, versión `reset` con snapshot del **default**.
- **AC:** **AC-EM-08** (persistencia: publish/reset e historial), **AC-EM-09** (concurrencia: `FOR UPDATE` + `UNIQUE (template_key, version)`), **AC-EM-10** (una fila de versión por cambio; `audit_log` sin asunto/cuerpo/token; append-only).
- **Test:** `tests/admin/email-templates-data.test.ts` — **nivel 3**: publish crea versión 1 y …→n; reset desactiva y versiona; restore (`restoredFromVersion`) publica nueva versión; dos publish con `expectedVersion=3` en paralelo → 1×4 + 1×`TEMPLATE_CONFLICT` y el perdedor **no escribe**; `UPDATE`/`DELETE` en `email_template_versions` rechazado.
- **Flujos conectados (explore):** Admin mutaciones; `email_templates.version` como contrato de concurrencia.
- **Commit:** `feat(admin): persistencia versionada de plantillas de correo`
- **Riesgos:** `body_html` se genera **con samples** en la capa de aplicación (U-21) — acá solo se persiste. `expectedVersion = 0` = “todavía no hay fila”.

## Unidad 21 — Exponer los casos de uso de plantillas con validación Zod

- **Depende de:** U-20.
- **Archivos:** `src/features/admin/application/email-templates.ts` (nuevo) · `tests/admin/email-templates-usecases.test.ts` (nuevo).
- **Construye / contrato:**

  ```ts
  export const publishTemplateInputSchema = z.strictObject({
    eventId: z.enum(EMAIL_EVENT_IDS),
    subject: z.string().trim().min(1).max(200).refine((v) => !/[\r\n]/.test(v)),
    bodyText: z.string().trim().min(1).max(20_000).refine((v) => !v.includes("\u0000")),
    expectedVersion: z.number().int().min(0).max(1_000_000),
    restoredFromVersion: z.number().int().min(1).max(1_000_000).nullable().optional(),
  });
  export const resetTemplateInputSchema = z.strictObject({ eventId: z.enum(EMAIL_EVENT_IDS), expectedVersion: z.number().int().min(0).max(1_000_000) });
  export const readVersionInputSchema = z.strictObject({ eventId: z.enum(EMAIL_EVENT_IDS), version: z.number().int().min(1).max(1_000_000) });

  export function readTemplateDraft(eventId: EmailEventId): { subject: string; bodyText: string; source: "custom" | "default"; version: number };
  export function listEmailTemplates(deps: AdminDeps): Promise<ActionResult<{ templates: EmailTemplateSummary[]; smtpConfigured: boolean }>>;
  export function readEmailTemplate(deps: AdminDeps, eventId: EmailEventId): Promise<ActionResult<EffectiveEmailTemplate & { history: EmailTemplateVersionRecord[] }>>;
  export function readTemplateVersion(deps: AdminDeps, raw: unknown): Promise<ActionResult<EmailTemplateVersionRecord>>;
  export function publishTemplate(deps: AdminDeps, raw: unknown): Promise<ActionResult<{ eventId: EmailEventId; version: number; source: "custom" }>>;
  export function resetTemplate(deps: AdminDeps, raw: unknown): Promise<ActionResult<{ eventId: EmailEventId; version: number; source: "default" }>>;
  ```

  `publishTemplate`/`resetTemplate` van por `runAdminMutation` (`action: "email_templates.publish" | "email_templates.reset"`, `entityType: "email_template"`); **precheck** con `renderEmail` + samples **antes** de la TX; `after = { eventId, version, source }` (nunca asunto/cuerpo); errores del renderer mapeados a `VALIDATION_FAILED` con `fields` (`{ subject: [code] }` / `{ bodyText: [code] }`). `resetTemplate` con `source === "default"` y misma versión es **no-op idempotente**. Lecturas por `runAdminRead`.
- **AC:** **AC-EM-08** (default↔custom y `source`), **AC-EM-09** (conflicto propagado como `TEMPLATE_CONFLICT`), **AC-EM-02** (validación Admin: vacío/whitespace/201/20.001/CR-LF → `VALIDATION_FAILED` con `field`), **AC-EM-03/04/05** (los códigos del renderer llegan como `fields`).
- **Test:** `tests/admin/email-templates-usecases.test.ts` — **nivel 3**: matriz de errores con `field`; `strictObject` rechaza campo extra (`to`, `html`, `version`); publish actualiza `source`; reset vuelve a default y es no-op la segunda vez; `listEmailTemplates` devuelve los 7 + `smtpConfigured: boolean`; `readTemplateDraft` no toca la DB.
- **Flujos conectados (explore):** Admin (superficie nueva), `email_templates` (U-20).
- **Commit:** `feat(admin): casos de uso de plantillas de correo con validación estricta`
- **Riesgos:** `z.enum(EMAIL_EVENT_IDS)` con zod 4.6.7 (patrón vigente en `list-orders.ts:42`). No devolver asunto/cuerpo en `after` del audit.

## Unidad 22 — Exponer las server actions de publicar, restablecer y leer versión

- **Depende de:** U-21.
- **Archivos:** `src/features/admin/actions/email-templates.ts` (nuevo, `"use server"`) · `tests/admin/email-templates-actions.test.ts` (nuevo).
- **Construye / contrato:**

  ```ts
  export async function publishTemplateAction(input: unknown): Promise<ActionResult<{ eventId: EmailEventId; version: number; source: "custom" }>>;
  export async function resetTemplateAction(input: unknown): Promise<ActionResult<{ eventId: EmailEventId; version: number; source: "default" }>>;
  export async function readVersionAction(input: unknown): Promise<ActionResult<EmailTemplateVersionRecord>>;
  ```

  Patrón vigente del repo (calco de las actions de `store_settings`): `"use server"`, `revalidatePath("/admin/plantillas-email", "/admin/configuracion")`, sin lógica de negocio — delegan en U-21.
- **AC:** **AC-EM-11** (401/403 vía `requireAdmin`, sin escrituras ni audit), **AC-EM-09** (409 al cliente), **AC-EM-24** (no rompe el patrón de actions existente).
- **Test:** `tests/admin/email-templates-actions.test.ts` — **nivel 3**: sin sesión → 401; no-admin → 403 con 0 filas/audit; admin → 200; conflicto → 409 con código; `revalidatePath` invocado en éxito y no en error.
- **Flujos conectados (explore):** Admin authz (matriz de `specs/admin`).
- **Commit:** `feat(admin): server actions de publicación y reset de plantillas`
- **Riesgos:** el cliente **no** decide rol ni evento permitido: los dos viajan y se validan server-side. Nada de `any` en el `input: unknown`.

## Unidad 23 — Implementar el envío de prueba al propio admin

- **Depende de:** U-19, U-21.
- **Archivos:** `src/features/admin/application/email-templates.ts` (extiende: `sendTestEmailInputSchema`, `sendTestEmail`) · `src/features/admin/actions/email-templates.ts` (extiende: `sendTestEmailAction`) · `tests/admin/email-templates-test-send.test.ts` (nuevo).
- **Construye / contrato:**

  ```ts
  export const sendTestEmailInputSchema = z.strictObject({
    eventId: z.enum(EMAIL_EVENT_IDS),
    subject: z.string().trim().max(200).optional(),
    bodyText: z.string().trim().max(20_000).optional(),
  });
  export function sendTestEmail(deps: AdminDeps, raw: unknown, port?: TransactionalEmailPort): Promise<ActionResult<{ eventId: EmailEventId; result: "sent" }>>;
  ```

  Destinatario **server-side**: `readActorEmail(client, actor.userId)` → `users.email` (admin activo, no borrado); un `to` en el body lo rechaza el `strictObject`. Rate limit `{ key: "admin:email_test:" + userId, limit: 5, windowMs: 3_600_000 }`; sin SMTP → `SMTP_NOT_CONFIGURED` **antes** de tocar el transporte (y se audita); asunto con prefijo `[PRUEBA] `; render con samples (draft o efectivo); audit `email_templates.test_send` con `after = { eventId, result, code }`; admin sin email → `CONFIG_MISSING` (falla cerrada, no se inventa destinatario).
- **AC:** **AC-EM-13** completo (`[PRUEBA]`, draft/efectivo con samples, sin SMTP → `SMTP_NOT_CONFIGURED` sin llamar al transporte, 6.º/h → `RATE_LIMITED` con `Retry-After`, audit del intento y resultado sin cuerpo/token), **AC-EM-14** (la respuesta no incluye valores de config), **AC-EM-11** (authz).
- **Test:** `tests/admin/email-templates-test-send.test.ts` — **nivel 3**: spy del transporte (0 llamadas sin config); `to` inyectado → `VALIDATION_FAILED`; 6 envíos en la misma hora → `RATE_LIMITED` + `retryAfterSec`; audit `sent`/`failed`; asunto `[PRUEBA]`; reloj inyectable para la ventana de 1 h.
- **Flujos conectados (explore):** Admin + SMTP (`docs/ops/env-produccion.md` documenta las variables).
- **Commit:** `feat(admin): envío de prueba de plantillas al propio administrador`
- **Riesgos:** jamás `session.email` (no existe, `SessionDTO = { userId, role }`). Nunca enviar SMTP dentro de una TX (por eso `runAdminAction`).

## Unidad 24 — Construir la pantalla de plantillas con editor y preview isomorfa

- **Depende de:** U-21 (lecturas), U-03 (renderer isomorfo para la preview).
- **Archivos:** `src/app/(admin)/admin/plantillas-email/page.tsx` (nuevo) · `src/features/admin/components/admin-email-templates-view.tsx` (nuevo) · `tests/admin/email-templates-ui.test.ts` (nuevo) · smoke de `test:admin`.
- **Construye:** `page.tsx` (RSC): `getSession()` → `!session` `redirect("/login")`; `role !== "admin"` `redirect("/")`; `listEmailTemplates(adminDeps())` → `<AdminEmailTemplatesView/>` (mismo patrón que `configuracion/page.tsx`). View cliente: lista de 7 eventos (`source`, `version`, `updatedAt`), editor (asunto + textarea `{{...}}` + contador + variables con sample y “copiar”), preview isomorfa con el **mismo** `renderEmail` en el handler del textarea, `<iframe sandbox="" title="Vista previa" srcDoc={html}>` (sin `allow-scripts`) + `<pre>` para el texto, errores inline (`role="alert"`), historial con `readVersionAction`, “Publicar” deshabilitado con error/sin cambios/`pending`, “Restablecer” con confirmación. Solo clases de `src/features/admin/lib/admin-ui.ts` y tokens existentes.
- **AC:** **AC-EM-12** completo (preview sin llamada al servidor, iframe `sandbox` sin `allow-scripts`, error inline sin HTML, samples sin credenciales ni tokens reales), **AC-EM-04** (la preview no ejecuta scripts), **AC-EM-02/03** (errores por campo visibles), **AC-EM-11** (redirect por rol en la página).
- **Test:** `tests/admin/email-templates-ui.test.ts` — **nivel 2**: la página redirige sin sesión/no-admin; la view renderiza los 7; el `sandbox` está vacío (assert sobre el markup); un error de variable no produce `srcDoc`; accesibilidad (`label htmlFor`, `aria-live`), estados loading/vacío/error.
- **Flujos conectados (explore):** Admin UI (sin test propio hoy: solo smoke).
- **Commit:** `feat(admin): pantalla de plantillas de correo con preview en sandbox`
- **Riesgos:** el `srcDoc` se arma con el renderer (nunca con `dangerouslySetInnerHTML` de datos del usuario). No importar `server-only` desde el componente cliente.

## Unidad 25 — Sumar el acceso en la navegación y el estado SMTP en Configuración

- **Depende de:** U-09, U-24.
- **Archivos:** `src/features/admin/components/admin-nav-icons.tsx` (editado: `AdminEmailIcon` SVG 20×20) · `src/features/admin/components/admin-sidebar.tsx` (item “Plantillas de email”) · `src/features/admin/components/admin-config-view.tsx` (card “Correo transaccional”) · `src/features/admin/application/config.ts` (`getConfigOverview` agrega `emailSmtpConfigured: boolean`) · `tests/admin/email-templates-status.test.ts` (nuevo).
- **Construye / contrato:** `getConfigOverview` devuelve `ConfigOverview & { emailSmtpConfigured: boolean }` calculado con `isSmtpConfigured()` **desde env, nunca desde la DB**; la card muestra “Configurado/No configurado” + `<Link href="/admin/plantillas-email">`; el nav usa el ícono SVG del set real (nunca emoji).
- **AC:** **AC-EM-14** completo (`configured=true` con host/user/pass, `false` sin `SMTP_PASS`; el DTO y el DOM sin **ningún** valor de host/usuario/password; los nombres `SMTP_*` solo como ayuda estática; el password nunca se lee de la DB), **AC-EM-12** (acceso visible a la pantalla de plantillas).
- **Test:** `tests/admin/email-templates-status.test.ts` — **nivel 1–2**: assert negativo sobre el JSON/DTO y sobre el markup (no aparecen los valores del env de test); `configured` cambia al quitar `SMTP_PASS`; el item de nav existe y apunta a `/admin/plantillas-email`.
- **Flujos conectados (explore):** `admin-config-view`, `admin-sidebar`, `getConfigOverview`.
- **Commit:** `feat(admin): estado SMTP y acceso a plantillas desde configuración`
- **Riesgos:** assert negativo (buscar el valor literal del env sembrado) es lo que hace real AC-EM-14; no alcanza con “no renderizar el campo”.

## Unidad 26 — Fijar el estado actual de los previews `emails/**` antes de alinearlos

- **Depende de:** — (solo lectura de archivos; no toca código).
- **Archivos:** `tests/lib/email-previews.characterization.test.ts` (nuevo).
- **Construye:** guard estático (lee los archivos como texto, sin renderizar React Email) que documenta y fija el estado **actual** de los previews: `credentials.map` imprimiendo `field.value` en `emails/credenciales-entrega-automatica.tsx`, `getOrderSupportWhatsAppHref`/`wa.me/TU_NUMERO`, `formatVariantPrice(..., "USD")` en `order-summary.tsx`, links legales `"#"` y `COPYRIGHT_YEAR = 2026` en `email-shell.tsx`, `http://localhost:3000` en `email-links.ts`, “menos de 24h” y `PNX-2001` en `pedido-entrega-manual-pendiente.tsx`, `shopHomeMocks` usado fuera de `PreviewProps`.
- **AC:** ninguno nuevo — es la **red de caracterización** que exige el flujo `emails/**` (hoy nivel 0) antes de U-27; después U-27 invierte el signo de cada assert.
- **Test:** `tests/lib/email-previews.characterization.test.ts` — **nivel 1**.
- **Flujos conectados (explore):** `emails/**` previews (0 tests).
- **Commit:** `test(email): caracterización de los previews de React Email`
- **Riesgos:** es un test de “estado inicial” deliberado: su valor es que el cambio de U-27 sea explícito y no pase silencioso. Se elimina o se invierte al cerrar U-27; no queda como deuda.

## Unidad 27 — Alinear los previews de React Email a los defaults

- **Depende de:** U-26 (caracterización), U-05 (defaults de pedido).
- **Archivos:** `emails/pedido-entrega-manual-pendiente.tsx`, `emails/credenciales-entrega-automatica.tsx`, `emails/components/email-shell.tsx`, `emails/components/order-summary.tsx`, `emails/lib/email-brand.ts`, `emails/lib/email-links.ts` (editados) · `emails/pedido-entrega-automatica-listo.tsx` (**nuevo**: la spec lo lista en paths y hoy no existe) · `data/order-confirmation.ts`, `data/order-confirmation.types.ts` (mocks de `PreviewProps`) · `tests/lib/email-previews.characterization.test.ts` (asserts invertidos).
  Verificado en el worktree: `emails/` hoy solo tiene `credenciales-entrega-automatica.tsx` y `pedido-entrega-manual-pendiente.tsx`.
- **Construye:** previews sin credenciales (resumen + CTA), sin mocks fuera de `PreviewProps`, moneda del pedido (BOB), sin `TU_NUMERO` (soporte de `store_settings`/`/soporte`), sin links legales `#` (se omiten si no hay URL), año dinámico, sin “24h” fijo, `appUrl` desde `getAppUrl`. `credenciales-entrega-automatica.tsx` se alinea (deja de imprimir `field.value`); el preview del evento `pedido.automatico_listo` nace en `emails/pedido-entrega-automatica-listo.tsx`.
- **AC:** **AC-EM-07** (footer/año dinámico, sin `#`), **AC-EM-19** (parte: BOB, soporte de `store_settings`, sin `TU_NUMERO`), **AC-EM-04** (sin credenciales en el correo/preview), **AC-EM-23** (links absolutos).
- **Test:** `tests/lib/email-previews.characterization.test.ts` invertido — **nivel 1–2**: los archivos no contienen `field.value` de credenciales, `TU_NUMERO`, `"#"`, `"USD"` literal, `COPYRIGHT_YEAR` fijo ni “24h” fijo; `shopHomeMocks` solo dentro de `PreviewProps`.
- **Flujos conectados (explore):** `emails/**` (previews de desarrollo, `email:dev`).
- **Commit:** `fix(email): previews de React Email alineados a los defaults sin credenciales`
- **Riesgos:** previews ≠ correo productivo (dos representaciones, deuda aceptada en spec): alinear, no unificar. `OrderActions`/`CreateTicketModal` (UI viva con `TU_NUMERO`) **no** se tocan: son `specs/admin-soporte` A-4. Si `credenciales-entrega-automatica.tsx` queda duplicando el evento nuevo, **no se borra en silencio**: el dev decide en `apply` entre conservarlo alineado o eliminarlo.

## Unidad 28 — Imponer la App URL en build y runtime

- **Depende de:** U-06.
- **Archivos:** `next.config.ts` (editado) · `scripts/check-public-env.mjs` (nuevo) · `emails/lib/email-links.ts` y `src/lib/account/links.ts` (editados: usan `getAppUrl`) · `.env.example` (editado: `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_HELO`, `SMTP_REPLY_TO` comentadas, sin valores) · `tests/lib/email-app-url.test.ts` (extendido: assert de links invertido).
- **Construye:** `assertPublicAppUrl(process.env, { mode: "build" })` al cargar `next.config.ts`; `scripts/check-public-env.mjs` para CI/deploy (exit 1 con mensaje accionable y sin imprimir valores); los links dejan el fallback silencioso a `localhost`.
- **AC:** **AC-EM-23** completo (build sin var en producción falla con mensaje accionable; runtime sin var → error explícito, nunca `localhost`; dev con fallback documentado; links absolutos del dominio correcto).
- **Test:** `tests/lib/email-app-url.test.ts` — **nivel 1–2**: matriz build/runtime × prod/dev; el script sale 1 sin la var y 0 con ella (spawn); los links ya no contienen `localhost:3000` como fallback productivo.
- **Flujos conectados (explore):** `NEXT_PUBLIC_APP_URL` / build (nivel 0 → 2).
- **Commit:** `feat(config): guard de NEXT_PUBLIC_APP_URL en build y runtime`
- **Riesgos:** `next.config.ts` es build-time: un mensaje mal escrito rompe el deploy (señal sensible en `sdd.paths.json`). No imprimir valores de entorno.

## Unidad 29 — Documentar entregabilidad y variables de producción

- **Depende de:** U-09, U-11, U-28.
- **Archivos:** `docs/email/deliverability.md` (nuevo) · `docs/ops/env-produccion.md` (regenerado con `node scripts/audit-env.mjs --write docs/ops/env-produccion.md` — **artefacto generado**, no se edita a mano).
- **Construye:** runbook con remitente (`pedidos@playnexstore.com` + alias verificado), SPF (`include:_spf.google.com`), DKIM (selector de Google, 2048-bit), DMARC (de `p=none` a `quarantine`/`reject`, `rua`), PTR/HELO (`mail.playnexstore.com`), reputación, límites de Gmail (500/2.000, **no hardcodeados**) y checklist de verificación externa (`check-auth@verifier.port25.com`, mail-tester); variables nuevas en la doc de entorno.
- **AC:** **AC-EM-22** (parte documental: registros, alias, límites, checklist; `From` del dominio; `NEXT_PUBLIC_APP_URL`/`SMTP_*` en `.env.example` y `docs/ops/env-produccion.md`).
- **Test:** no hay test de CI (no hay DNS en el repo): verificación **manual del dev** (envío a mail-tester/check-auth con `SPF=pass`, `DKIM=pass`, `DMARC=pass`), firmada en el recibo.
- **Flujos conectados (explore):** entregabilidad (fuera de código).
- **Commit:** `docs(email): runbook de entregabilidad y variables SMTP de producción`
- **Riesgos:** no inventar valores DNS ni el tipo de cuenta (el dev confirmó dominio/alias; el resto se confirma al verificar). Si `audit-env.mjs` no lista una variable nueva, se corrige el script de auditoría, no el doc a mano.

## Unidad 30 — Registrar el ADR del renderer propio y del token de correo `[PD]`

- **Depende de:** U-13, U-17 (decisiones materializadas). Ojo: la **aceptación** del ADR va antes de U-13 (ver Riesgos).
- **Archivos:** `decisions/0003-email-templates-own-renderer-and-email-token.md` (nuevo) `[PATH-DEBT]`.
- **Construye:** ADR desde `.cursor/templates/adr.md`: contexto (correo solo-texto, asunto hardcodeado, previews con credenciales, invitado sin enlace), decisión (renderer propio `{{variable}}` con allowlist + escape; plantillas en DB con historial append-only y default en código; `order_access_tokens` con hash/TTL 30 días emitido en el worker), alternativas descartadas (`@react-email/render`, reusar `orders.access_token_hash`, token one-time), consecuencias y reversibilidad.
- **AC:** ninguno de producto — requisito de proceso del design §ADR para el token (decisión de un solo sentido).
- **Test:** no aplica (documento). Se verifica que el archivo exista y tenga `status:` coherente con lo aprobado.
- **Flujos conectados (explore):** gobernanza de decisiones.
- **Commit:** `docs(adr): renderer propio de correo y token de acceso al pedido`
- **Riesgos:** ❗ el design exige el ADR **aceptado antes de `apply`** para el token. Con este orden (U-30 al final) la redacción llega tarde: el dev acepta el ADR en el checkpoint **antes** de arrancar U-13, o pide mover esta unidad al inicio. No se avanza sobre el token sin esa aceptación.

## Unidad 31 — Medir la mutation del renderer, la validación y el token `[PD]`

- **Depende de:** U-02, U-03 (renderer/validación), U-13, U-17 (token en el worker), U-27.
- **Archivos:** `stryker.email.config.json` (nuevo) `[PATH-DEBT]` · `package.json` (`mutation:email`) `[PATH-DEBT]` · reporte adjunto al recibo (sin archivo de código).
- **Construye:** config de Stryker acotada a `src/lib/email/{validate,render}.ts` y `resolveEmailDeliveryToken` (calco de `stryker.checkout.config.json`), con el mismo estilo de `run-*-mutation.mjs`.
- **AC:** **AC-EM-25** (los mutantes que rompen allowlist, escape, URL, required y expiry/revoke **no sobreviven**; reporte adjunto al recibo).
- **Test:** `npm run mutation:email` — **nivel 3**.
- **Flujos conectados (explore):** camino crítico (renderer + token).
- **Commit:** `test(email): mutation del renderer, validación y token de correo`
- **Riesgos:** si sobreviven mutantes por tests faltantes, se agregan tests (no se excluyen mutantes para que pase).

## Unidad 32 — Cerrar el ciclo con las suites completas en verde

- **Depende de:** todas.
- **Archivos:** ninguno de producto (solo correcciones puntuales si una suite roja lo exige, dentro de la unidad dueña del archivo).
- **Construye:** la pasada de cierre: `npm run test:email`, `test:migrations`, `test:pg`, `test:pg-grants`, `test:ops`, `test:admin-suite`, `test:checkout`, `test:entrega`, `test:cuenta`, `test:storefront`, `npm run lint`, `npm run build` (typecheck), `npm run sdd:arch`, `node .cursor/scripts/sdd/read-proof.mjs check` y el `mutation:email` de U-31.
- **AC:** **AC-EM-24** completo (no regresión de checkout/entrega/cuenta/admin/ops/storefront; sin `any`/casts; migración aditiva con `down`; sin relajar asserts) + **AC-EM-22** (checklist manual del dev firmado).
- **Test:** todas las suites — **nivel 1–3**.
- **Flujos conectados (explore):** todos los de la tabla.
- **Commit:** `chore(email): cierre de plantillas de correo con suites en verde`
- **Riesgos:** una suite roja **no** se cierra relajando el assert: se declara y se arregla la causa (o se documenta la deuda en `spec.md`, que re-sella el dev).

---

## AC-EM-01..25 → unidad y test

| AC | Unidad(es) | Test / verificación | Nivel |
|---|---|---|---|
| AC-EM-01 | U-01 (registro/allowlist), U-03 (variables desconocidas) | `tests/lib/email-events.test.ts`, `tests/lib/email-render.test.ts` | 1 |
| AC-EM-02 | U-02 (límites del motor), U-21 (Admin → `VALIDATION_FAILED` con `field`) | `tests/lib/email-validate.test.ts`, `tests/admin/email-templates-usecases.test.ts` | 1–3 |
| AC-EM-03 | U-03, U-05 (pedido sin `{{orderUrl}}` es válido) | `tests/lib/email-render.test.ts`, `tests/lib/email-defaults.test.ts` | 1 |
| AC-EM-04 | U-02 (escape), U-03 (hostil end-to-end), U-24 (iframe sandbox), U-27 (previews sin credenciales) | `email-validate`, `email-render`, `email-templates-ui`, `email-previews` | 1–2 |
| AC-EM-05 | U-02 (primitivas), U-03 (`<a rel="noopener noreferrer">`, URL cruda en texto) | `tests/lib/email-validate.test.ts`, `tests/lib/email-render.test.ts` | 1 |
| AC-EM-06 | U-03 | `tests/lib/email-render.test.ts` | 1 |
| AC-EM-07 | U-04, U-05 (defaults), U-12 (envío HTML+texto), U-27 (previews) | `email-defaults`, `transactional-email-adapter`, `email-previews` | 1–2 |
| AC-EM-08 | U-08 (efectivo/fallback), U-20 (persistencia), U-21 (casos de uso) | `email-templates-store`, `email-templates-data`, `email-templates-usecases` | 3 |
| AC-EM-09 | U-20 (`FOR UPDATE` + UNIQUE), U-21/U-22 (409 al cliente) | `email-templates-data` (2 publish en paralelo), `email-templates-actions` | 3 |
| AC-EM-10 | U-07 (trigger/grants), U-19 (audit), U-20 (1 versión por cambio) | `email-templates-schema`, `admin-action`, `email-templates-data`, `npm run test:pg-grants` | 3 |
| AC-EM-11 | U-19 (authz base), U-22 (actions), U-23 (test-send), U-24 (redirect) | `admin-action`, `email-templates-actions`, `email-templates-test-send`, `email-templates-ui` | 3 |
| AC-EM-12 | U-24 (preview/sandbox), U-04 (samples sin secretos) | `email-templates-ui` + smoke `test:admin` | 1–2 |
| AC-EM-13 | U-19 (`retryAfterSec`), U-23 (test-send) | `tests/admin/email-templates-test-send.test.ts` | 3 |
| AC-EM-14 | U-09 (config), U-23 (respuesta), U-25 (DTO/DOM) | `email-smtp-config`, `email-templates-test-send`, `email-templates-status` | 1–2 |
| AC-EM-15 | U-14 (lector sin `deliveries`), U-15 (payload), U-17 (sentinel e2e) | `tests/checkout/order-email-sentinel.test.ts`, `tests/entrega/order-email-enqueue.test.ts` | 3 |
| AC-EM-16 | U-15 (helper), U-16 (TX del release) | `tests/entrega/order-email-events.test.ts` | 3 |
| AC-EM-17 | U-15, U-16 (own stock + proveedor) | `tests/entrega/order-email-events.test.ts` | 3 |
| AC-EM-18 | U-13 (issue/resolve/purge/lectura), U-17 (token en worker) | `order-email-token`, `order-access` (ext.), `order-email-worker` | 3 |
| AC-EM-19 | U-14, U-17 (bloque/soporte/dinero), U-27 (BOB en previews) | `order-email-sentinel`, `order-email-worker`, `email-previews` | 1–3 |
| AC-EM-20 | U-10 (caracterización), U-11 (MIME), U-12 (`providerMessageId`) | `smtp-mime`, `smtp-transport.characterization`, `transactional-email-adapter` | 2 |
| AC-EM-21 | U-18 | `tests/ops/email-tick.dispatcher.test.ts` + `tick-registry.test.mjs` (ext.) | 3 |
| AC-EM-22 | U-29 (docs) + U-32 (checklist) — **verificación manual del dev** | mail-tester / `check-auth@verifier.port25.com`: `SPF=pass`, `DKIM=pass`, `DMARC=pass`; firmada en el recibo | manual |
| AC-EM-23 | U-06 (función pura), U-28 (guard build/runtime + links + `.env.example`) | `tests/lib/email-app-url.test.ts` | 1–2 |
| AC-EM-24 | transversal: cada unidad verde + U-32 (pasada completa) | suites existentes + `lint` + `build` + `sdd:arch` + `test:migrations`/`test:pg`/`test:pg-grants` | 1–3 |
| AC-EM-25 | U-31 | `npm run mutation:email` (reporte al recibo) | 3 |

> Único AC con verificación **manual** del dev: **AC-EM-22** (no hay DNS en el repo ni en CI). Todo el resto tiene test ejecutable en este repo.

## Pronóstico de presupuesto de revisión (400 líneas por unidad)

Estimación de líneas cambiadas (additions + deletions, sin lockfiles, `specs/` ni snapshots):

| Unidad | Líneas ~ | Unidad | Líneas ~ |
|---|---|---|---|
| U-01 | 380 | U-17 | 340 |
| U-02 | 330 | U-18 | 330 |
| U-03 | 390 | U-19 | 220 |
| U-04 | 300 | U-20 | 330 |
| U-05 | 290 | U-21 | 330 |
| U-06 | 260 | U-22 | 280 |
| U-07 | 300 | U-23 | 260 |
| U-08 | 300 | U-24 | 390 |
| U-09 | 200 | U-25 | 140 |
| U-10 | 150 | U-26 | 140 |
| U-11 | 360 | U-27 | 300 |
| U-12 | 360 | U-28 | 200 |
| U-13 | 330 | U-29 | 180 |
| U-14 | 260 | U-30 | 90 |
| U-15 | 300 | U-31 | 60 |
| U-16 | 240 | U-32 | 40 |

Las 4 unidades más grandes (U-03 y U-24 ~390, U-01 380, U-11/U-12 360) quedaron cerca del techo; si al implementar alguna supera 400, se parte en dos dentro de su grupo antes del commit (no hay ninguna que no se pueda partir sin dejar el sistema a medias). El orden ya propuesto agrupa en 9 PRs encadenados por grupo.

```
Riesgo de presupuesto 400 líneas: Medio
Unidades que lo superan: ninguna
¿Partir en PRs encadenados?: Sí
```

## Checkpoint — lo que el dev tiene que decidir

1. **Deuda de paths (`[PATH-DEBT]`)** de la tabla de arriba: enmendar `## Paths en scope` en `spec.md` (re-sella el dev) **o** aceptar la excepción explícita antes de `apply`. Sin eso, U-01/U-18/U-19/U-30/U-31 tocan archivos fuera del alcance declarado.
2. **ADR antes del token:** el design exige `decisions/0003-*` **aceptado** antes de implementar el token de acceso al pedido. Con el orden pedido (U-30 al final), la aceptación debe ocurrir en este checkpoint **antes de U-13** (o mover la redacción del ADR al inicio).
3. **Número de migración:** resuelto — `0022_email_templates.sql` (`origin/main` llega a `0021`, sin colisión con `moneda-region`).
4. **`db/schema.sql` vs dump canónico:** el canónico es `.cursor/skills/database/schema/schema.sql`; `db/schema.sql` se actualiza pero no se usa como dump. No se borra en este ciclo.
5. **Cantidad de unidades (32):** el presupuesto de 400 líneas obliga a este nivel de granularidad; si el dev prefiere menos commits, la alternativa es `SDD_SIZE_EXCEPTION=1` por unidad grande — pero no se recomienda en un cambio de riesgo ALTO.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

> `constitution.mdc`, `sdd-pipeline.mdc` y `project.mdc` no llevan `Código de lectura:` (no están en `.cursor/sdd.readproof.json`), por eso no se citan con código.

📚 Referencias cargadas: `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-pipeline.mdc`, `project.mdc` (y `explore.md`/`spec.md`/`design.md` de la feature como fuente de verdad).
