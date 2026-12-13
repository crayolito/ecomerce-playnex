# Spec — Plantillas de correo de entrega de pedidos (ADENDA ronda 2)

## Metadatos

| Campo | Valor |
|---|---|
| Feature | `plantillas-correo` |
| Rama / worktree | `spec/plantillas-correo` · `/root/proyectos/playnex-spec-plantillas` |
| Base | `main` @ `27f54ca` |
| Fecha | 2026-12-13 |
| Autor | agente (sdd-spec) — no sella |
| Estado | **Aprobado por dev: PENDIENTE** (sin sellar; el gate bloquea el commit hasta `sdd-gate.mjs approve`) |
| Riesgo | **ALTO** — dinero/moneda, authz de contenido entregado, PII, flujo recurrente y migraciones |
| Tamaño | Grande (módulos `emails/**`, `entrega`, `checkout`, `admin`, esquema) |
| Depende de | `specs/moneda-region` (moneda del snapshot), `specs/checkout` (outbox), `specs/cuenta` (sesión/links) |
| Explore | `specs/plantillas-correo/explore.md` (medición de los 6 puntos) |

## Contexto de negocio

El correo es el canal por el que el cliente recibe **lo que compró** (credenciales de acceso) y se le avisa cuándo su pedido manual está listo. Hoy: la plantilla imprime credenciales en texto plano, usa mocks y un WhatsApp placeholder (`wa.me/TU_NUMERO`), fuerza `USD` aunque el pedido sea `BOB`, cae silenciosamente a `localhost:3000` si falta la URL, y **no existe** el aviso de “pedido manual entregado”. Un enlace con credenciales en claro o un WhatsApp inexistente es **fuga de datos y ruina de soporte**, no un detalle cosmético. El objetivo es un correo correcto por construcción, configurable sin tocar código y sin secretos persistidos.

## Problema — medición (código real, no supuestos)

### P1 · Credenciales y persistencia en la cola
- El outbox es `jobs.payload jsonb` (`db/migrations/0001_baseline.sql:701-716`) con dedup único parcial (`uq_jobs_dedup`, `:719-720`).
- El único productor vigente guarda **solo variables de transporte**: `{ template, to, refundId, status, orderCode? }` (`src/features/payments/lib/refund-notification.ts:38-53`); el worker las parsea/envía y no escribe cuerpo (`src/features/checkout/lib/email/refund-state-email.ts:96-130,210-265`).
- El texto se renderiza **al enviar**, no al encolar (`transactional-email.ts:132-150`), y el transporte SMTP manda **solo `text`** (`smtp-transport.ts`; `SmtpTransport.sendMail`, `:75-81`).
- Las credenciales viven cifradas en `deliveries.content_enc` y se descifran solo en `get-item-content.ts` / `get-order-delivery-view.ts`.
- **Riesgo de la feature:** si el correo de entrega pasa `credentials` dentro de `payload.variables`, quedan **en texto plano** en `jobs.payload` — un segundo lugar (sin cifrar) para el mismo secreto. **Hoy NO ocurre; la feature debe impedirlo.**
- La plantilla actual imprime `field.value` en claro (`emails/credenciales-entrega-automatica.tsx:59-83`).
- Deuda pre-existente anotada, **fuera de scope**: `create-order.ts:435-436,447-454` devuelve `accessToken` y lo guarda en `idempotency_keys.response`.

### P2 · WhatsApp placeholder (A-4)
- `data/support.ts:7` → `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"`, consumido por el correo (`emails/lib/email-links.ts:3,26-29`), la UI de pedido (`order-actions.tsx:14-19`) y el modal de soporte (`create-ticket-modal.tsx:99`). **Código vivo**, no muerto.
- La fuente real ya existe: `store_settings.support_email/support_whatsapp` (`0007_entrega_chat.sql:15-29`), leída por `getSupportContact` (`src/features/entrega/data/settings.ts:16-25`) y validada en Admin (`src/features/admin/application/config.ts:23,40`).

### P3 · Moneda fija
- `emails/components/order-summary.tsx:12` → `formatVariantPrice(order.totalCents, "USD")`.
- `OrderConfirmation.totalCents` está documentado “Total en centavos USD” (`data/order-confirmation.types.ts:46-47`); `OrderInfoBar` también defaultea `"USD"` (`order-info-bar.tsx:19`).
- El snapshot autoritativo ya existe: `orders.currency CHECK (BOB|USD)` y `orders.total` (`db/schema.sql`), congelado en create; `getOrderDeliveryView` ya devuelve la moneda (`order-read.ts:118-125`).

### P4 · Mocks, links legales, año, URL y promesa 24h
- `emails/components/email-shell.tsx:9` importa `shopHomeMocks` **fuera de `PreviewProps`** para los links legales (`:24-32`); `data/shop-home.ts:677-680` tiene `href: "#"` y **no existen** `/terminos` ni `/privacidad` en `src/app`.
- `email-shell.tsx:20` fija `COPYRIGHT_YEAR = 2026`.
- `emails/lib/email-links.ts:8-12` cae a `http://localhost:3000` si falta `NEXT_PUBLIC_APP_URL`; `docs/ops/env-produccion.md:29` confirma que **falta en todos los entornos**. En Next, `NEXT_PUBLIC_*` se **inlinea en build** (doc `environment-variables.md`: “no longer respond to changes”), por lo que el guard debe ser **build-time** con respaldo runtime.
- `pedido-entrega-manual-pendiente.tsx:58-62` hardcodea “normalmente en menos de 24h”.
- `orderConfirmationMocks` solo aparece en `PreviewProps` (`credenciales-entrega-automatica.tsx:130-132`), pero el **tipo** `OrderConfirmation` viene de `data/` (`:3`) — dependencia de mock fuera de preview.

### P5 · Evento “pedido manual entregado”
- `deliverManual` escribe audit por ítem `delivery.manual` (`deliver-manual.ts:90-98`); `consumeRelease` escribe `order.fulfilling` (`consume-release.ts:78-86`). **No hay** outbox ni email al completar la entrega manual.
- `email-tick` hoy solo despacha `email / pagos.refund_state` (`refund-state-email.ts:25-26`), con advisory lock y claim acotado (`:27` `REFUND_EMAIL_TICK_LIMIT = 10`).

### P6 · Edición en Admin
- No existe superficie de edición: asunto hardcodeado (`transactional-email.ts:114-128`) y textos en JSX. El patrón correcto ya existe: `store_settings` + action con Zod `strictObject`, allowlist y audit (`src/features/admin/application/config.ts:36-131`).

## Alcance (MoSCoW)

### Must
1. **Credenciales nunca en la cola ni en el correo automático.** El correo automático NO lleva códigos: lleva un **enlace de acceso**. Registrado → login/`/cuenta/ordenes`; invitado → **token opaco de un solo uso, TTL corto** que revela el contenido una vez. El outbox guarda solo `orderId`, `to`, `template`, `tokenHash`-free metadata (nunca plaintext).
2. **WhatsApp real:** el correo y la UI leen `store_settings.support_whatsapp`; sin canal configurado el envío **falla visible** (job `dead` + alerta), nunca `TU_NUMERO`.
3. **Moneda del snapshot:** `OrderSummary` (y `OrderInfoBar`) formatean con `orders.currency`; se elimina el `"USD"` fijo y el comentario “centavos USD” del tipo.
4. **Plantillas limpias:** fuera de `PreviewProps` no se importan `shopHomeMocks` ni `orderConfirmationMocks`; links legales reales configurables; año dinámico; `getAppUrl()` falla fuerte en producción; la promesa “menos de 24h” es texto editable.
5. **Evento `pedido.manual_entregado`:** al completarse la entrega manual se encola (misma TX, dedup por pedido) y `email-tick` lo despacha; audit order-level agregado conservando `delivery.manual` por ítem.
6. **Edición controlada en Admin:** solo asunto, título, párrafo y texto del botón; variables en **allowlist** y **escapadas**; jamás HTML libre.

### Should
7. HTML real en el correo (React Email → `html`) además del `text`; el asunto sale de la DB con fallback al default.
8. Métricas de entrega fuera del outbox (`job:<type>:created|sent|dead`).
9. Test de sentinel del bundle: el literal `TU_NUMERO` no viaja al build.

### Could (no ahora)
- Editor con preview visual en Admin. **No** en esta feature: solo formulario de 4 campos.
- Multi-idioma de plantillas.

### Won't (fuera de alcance, con dueño)
- Rediseño visual/branding de los correos → dueño: dev/diseño; se reevalúa si cambia la marca.
- Migrar a proveedor transaccional (Resend/SES) → dueño: dev; hoy SMTP Gmail.
- Arreglar `accessToken` en `idempotency_keys.response` → dueño: `specs/checkout`; deuda pre-existente.
- Contenido legal real (Términos/Privacidad) → dueño: dev/legal; la spec solo exige URL configurable y fallo visible.

## Criterios de aceptación (verificables)

> Convención: `SENTINEL-*` = valor único inyectado por el test para detectar fugas por texto. Todo AC tiene test; los de nivel 3 corren contra Postgres real (`test:pg`).

**AC-1 — Sin secretos en la cola ni en el correo automático**
- AC-1.1 Dado un pedido con entrega automática y credenciales `SENTINEL-USER-*`, al ejecutar la entrega, **ninguna** fila de `jobs` contiene `SENTINEL` en `payload::text` (query directa). Test: `tests/checkout/email-outbox-sentinel.test.ts` (nivel 3).
- AC-1.2 El builder de `payload` de entrega no incluye las claves `credential`, `credentials`, `contentEnc`, `password`, `token` (allowlist estructural). Test unitario.
- AC-1.3 El `text`/`html` enviado al puerto no contiene `SENTINEL` para ítems con credenciales; en su lugar aparece un enlace de revelado. Test con doble del `TransactionalEmailPort`.
- AC-1.4 `jobs.payload` de entrega ≤ 2 KB y solo `{ orderId, to, template, revealTokenId? }` (nunca el token en claro).

**AC-2 — Enlace de un solo uso (invitado) y sesión (registrado)**
- AC-2.1 El token se genera con `generateOpaqueToken()` (≥ 32 bytes, base64url) y en DB solo se guarda `sha256(token)`; `SELECT ... WHERE token_hash = 'SENTINEL-RAW'` → 0 filas y el raw no aparece en logs. Test nivel 3.
- AC-2.2 TTL ≤ 30 min (configurable, default 30), `expires_at` en DB; token vencido → rechazo `410 GONE` con página “enlace vencido o usado”, sin fuga de existencia del pedido.
- AC-2.3 **Single-use atómico:** dos consumos concurrentes → exactamente uno `200`, el otro `410`; se implementa con `UPDATE ... SET consumed_at=now() WHERE consumed_at IS NULL AND expires_at > now() RETURNING` (sin `SELECT` previo). Test de concurrencia con dos conexiones.
- AC-2.4 Usuario autenticado dueño del pedido → el correo enlaza a la vista de sesión (`/cuenta/ordenes`), **no** emite token.
- AC-2.5 Tras consumir, un segundo acceso no muestra el contenido; el token consumido no se reutiliza ni se “rearma” por refresh/poll.

**AC-3 — WhatsApp configurable y fallo visible**
- AC-3.1 El correo resuelve el WhatsApp desde `store_settings.support_whatsapp` (o snapshot `support` del pedido), nunca desde `data/support.ts`. Test de render con valor configurado.
- AC-3.2 Si `support_whatsapp` **y** `support_email` están vacíos → el envío no se hace y el job termina `dead` con `reason = 'SUPPORT_CONTACT_MISSING'` (alerta/observabilidad); **nunca** se emite `https://wa.me/TU_NUMERO`. Test nivel 3.
- AC-3.3 El literal `TU_NUMERO` no aparece en el bundle de `emails/**` ni en `src/features/order-confirmation/**` (test de sentinel/grep en CI).
- AC-3.4 `OrderActions` y `CreateTicketModal` muestran el número configurado; sin número, ocultan el CTA de WhatsApp (no renderizan link roto).

**AC-4 — Moneda del snapshot**
- AC-4.1 `OrderSummary` recibe `currency: StoreCurrency` y formatea con `formatCents`; `OrderConfirmation` incorpora `currency: StoreCurrency` (se elimina el “USD” del comentario). Test de snapshot: pedido `BOB` → `BOB <monto>`, pedido `USD` → `USD <monto>`.
- AC-4.2 Ningún módulo del correo ni de la confirmación usa `"USD"` literal como default de presentación (sentinel `grep` sobre `emails/**` y `order-info-bar.tsx`).
- AC-4.3 La moneda del correo coincide **exactamente** con `orders.currency` del snapshot; no se reconvierte ni se recalcula. Test nivel 3.
- AC-4.4 Coordinación con `specs/moneda-region`: el default del store sigue siendo `BOB` (`store_settings.default_currency`); esta feature no cambia defaults, solo consume el snapshot.

**AC-5 — Plantillas limpias y URL/24h**
- AC-5.1 `emails/**` no importa `shopHomeMocks` ni `orderConfirmationMocks` fuera de `PreviewProps` (test estático de imports).
- AC-5.2 Los links legales del correo apuntan a URLs reales configurables (`store_settings.legal_terms_url` / `legal_privacy_url`, o rutas existentes); prohibido `href="#"`. Si el origen no da la URL → `null` y el enlace se omite, nunca `#`.
- AC-5.3 El año del footer es `new Date().getFullYear()` en render (fecha inyectable en test).
- AC-5.4 **Build-time:** `next build` en producción sin `NEXT_PUBLIC_APP_URL` falla con mensaje accionable (guard en `next.config.ts` o script previo); test que verifica el exit code. **Runtime:** `getAppUrl()` en producción sin la var → `throw` con nombre de variable; test unitario. No hay fallback silencioso a `localhost` en producción.
- AC-5.5 El texto de plazo (“menos de 24h”) sale de `store_settings.email_plazo_entrega_texto` (default actual), editable por Admin; test de render con override.

**AC-6 — Evento “pedido manual entregado”**
- AC-6.1 `deliverManual` encola `jobs(queue='email', type='pedido.manual_entregado')` en la **misma TX**; si la TX revierte, no queda job (test de rollback).
- AC-6.2 `dedupe_key = 'email:pedido.manual_entregado:' + orderId` → dos entregas del mismo pedido no duplican (constraint único parcial). Test nivel 3.
- AC-6.3 `email-tick` despacha el `type` nuevo; un job con template desconocido termina `dead` con razón, sin reintento infinito.
- AC-6.4 Audit order-level `delivery.manual_entregado` (agregado de ítems) **además** del `delivery.manual` por ítem existente; no se pierde trazabilidad.
- AC-6.5 Presupuesto del tick: ≤ 10 jobs/corrida, ≤ 20 queries, solapamiento → skip por advisory lock (test de lock existente extendido).

**AC-7 — Edición controlada en Admin**
- AC-7.1 Solo 4 campos editables: `subject`, `heading`, `paragraph`, `buttonText`. Cualquier otro campo en el input se rechaza (`strictObject`).
- AC-7.2 Variables en allowlist (`customerName`, `orderCode`, `supportEmail`, `supportWhatsapp`, `deliveryPlazo`); variable fuera de allowlist → error de validación con el nombre de la variable.
- AC-7.3 Los valores interpolados se **escapan** para HTML en el correo (`& < > " '`) y los campos nunca se interpretan como HTML; test XSS con `<script>alert(1)</script>` → se muestra literal, no se ejecuta/inyecta.
- AC-7.4 `subject`: longitud 1..120, sin HTML, `trim`; vacío → rechazo. Email con asunto de DB; sin fila → default.
- AC-7.5 El cambio de plantilla registra audit (quién, cuándo, valores anteriores/nuevos) y respeta autorización de Admin (rol en middleware, no en el cliente).

**AC-8 — Integridad y no-regresión**
- AC-8.1 Los tests existentes de outbox/refund/entrega/reveal siguen verdes (no se relaja ningún assert; si uno está mal, se declara acá antes de tocarlo).
- AC-8.2 `npm run typecheck` y `npm run lint` verdes; sin `any`/casts para silenciar.
- AC-8.3 Las migraciones nuevas son aditivas y `test:migrations`/`test:pg` verdes; rollback documentado.

## Fuera de alcance explícito (deuda aceptada)

| Tema | Por qué no entra | Dueño | Disparador de reevaluación |
|---|---|---|---|
| `accessToken` en `idempotency_keys.response` | Pre-existente; tocar `checkout` excede esta feature | `specs/checkout` | Auditoría de secretos en reposo |
| Proveedor transaccional (Resend/SES) | Cambio de infra y costo | Dev/ops | Volumen o reputación SMTP |
| Editor visual/preview en Admin | Solo 4 campos ahora | Dev/producto | Pedido de marketing |
| Contenido legal real | No está en el repo; no se inventa | Dev/legal | Publicación de Términos/Privacidad |
| Branding de correos | Cosmético | Diseño | Rediseño de marca |

## Restricciones

- **Dependencia nueva:** para HTML se necesita un renderer (`@react-email/render` o `react-dom/server`). Hoy **no está** `@react-email/render` instalado (`require.resolve` falla). Agregarlo exige OK explícito del dev (§Decisiones).
- Sin `dangerouslySetInnerHTML` con datos de usuario; el HTML del correo se arma con componentes React.
- No persistir el token en claro ni el HTML renderizado en `jobs`.
- Todo valor crítico (token, moneda, WhatsApp, precio) sale del servidor/DB, nunca del cliente.
- Rate limiting / anti-enumeración en el endpoint de reveal (token inválido ⇒ misma respuesta 410 que vencido).
- Sin `TU_NUMERO`, sin `href="#"`, sin `localhost` en producción.

## Decisiones pendientes del dev (bloquean el diseño, no la spec)

1. **¿Códigos en el correo automático?** La spec **recomienda NO** (solo enlace). Si el dev prefiere códigos: se documenta el riesgo (el secreto viaja en un canal persistido por terceros) y se **exige** AC-1 completo (la cola no persiste cuerpo) + cifrado en reposo; el AC de sentinel sobre `jobs.payload` sigue siendo bloqueante.
2. **Renderer HTML:** ¿`@react-email/render` (dependencia nueva) o `react-dom/server` (ya presente vía Next)? Impacta `apply`.
3. **URIs legales:** rutas internas (`/terminos`, `/privacidad`, hay que crearlas) o URLs externas configuradas. Sin contenido legal no se inventa texto.

## Disposición de flujos conectados

| Flujo | ¿Lo toca? | Cómo queda | AC |
|---|---|---|---|
| `email-tick` route → worker | Sí (dispatcher por `type`) | Reclama refund + entrega; lock único; presupuesto | AC-6.3, AC-6.5 |
| `TransactionalEmailPort`/SMTP | Sí (`html`, asunto DB, templates) | `text` + `html`; asunto desde settings | AC-7.4, Should 7 |
| `deliverManual` | Sí (encola evento) | Misma TX + dedup + audit agregado | AC-6.1..6.4 |
| `getItemContent`/`access-policy`/reveal | Sí (token one-time invitado) | Token opaco hasheado, single-use atómico | AC-2.1..2.5 |
| `/pedido/[token]`/`order-access` | Sí (si el reveal entra por ahí) | Consumo atómico; sin poll filtrado | AC-2.3, AC-2.5 |
| `getSupportContact`/`store_settings` | Sí | WhatsApp/email configurados; fallo visible | AC-3.1..3.4 |
| `OrderActions`/`CreateTicketModal` | Sí | Número configurado; oculta CTA si falta | AC-3.3, AC-3.4 |
| `email-shell`/`order-summary`/`email-links` | Sí | Sin mocks, legales reales, año, URL, moneda | AC-4, AC-5 |
| Admin settings | Sí (4 campos + allowlist) | Nuevo action con Zod/audit | AC-7 |
| `src/lib/account/links.ts` | Sí (compartir guard) | `appBaseUrl` falla fuerte en prod | AC-5.4 |
| `idempotency_keys.response` | No | Sin cambios (deuda anotada) | — |
| `next.config.ts`/build env | Sí | Guard build-time | AC-5.4 |
| `data/shop-home.ts` footer | Sí (deja de ser fuente) | Fuente única de links legales | AC-5.2 |

## Trazabilidad

- Cada AC mapea a un test con nombre; `apply` escribe el test **antes** del código del flujo (caracterización en nivel 3).
- `verify` corre `npm test`, `npm run typecheck`, `npm run lint`, `npm run test:pg` y el sentinel de AC-1/AC-3.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Fuga de credenciales por payload o por render | AC-1 (builder allowlist + sentinel en DB y en envío) |
| Token one-time con carrera (doble consumo) | AC-2.3 (UPDATE condicional atómico, test de concurrencia) |
| `NEXT_PUBLIC_APP_URL` inlineada vacía en build | AC-5.4 build-time + runtime |
| Enumeración de pedidos por token inválido | Respuesta uniforme `410`; rate limiting |
| Cambio de esquema en producción | Migraciones aditivas; `test:migrations`; rollback documentado |
| Reintento infinito del job nuevo | `dead` con razón tras N intentos; alerta |

## Testing (segundo eje)

| Dimensión | ¿Aplica? | Cómo se prueba | Nivel |
|---|---|---|---|
| [d] flujo feliz | Sí | Entrega automática → job → correo con enlace; entrega manual → evento → correo | 2 |
| [d] fallo de dependencia | Sí | SMTP caído → `pending` con backoff; sin canal de soporte → `dead` | 3 |
| [d] entradas inválidas | Sí | Variable fuera de allowlist; asunto vacío; token malformado | 1–2 |
| [d] autorización | Sí | Token de otro pedido; token consumido; invitado sin token | 3 |
| [d] idempotencia | Sí | Doble `deliverManual`; doble tick; doble consumo de token | 3 |
| [d] orden/concurrencia | Sí | Dos consumos simultáneos del token; dos ticks solapados | 3 |
| [d] tiempo | Sí | Token expirado; TTL; backoff | 2–3 |
| [d] estado parcial | Sí | Job `processing` caído → `pending`; TX revertida no deja job | 3 |
| [d] datos límite | Sí | Total 0/centavos; moneda BOB y USD; textos en el máximo | 2 |

Niveles requeridos: **3** para outbox, token, concurrencia, autorización y dinero; **2** para render/plantillas y Admin; **1** para utilidades puras (escape, formato).

## Paths en scope

- `specs/plantillas-correo/**`
- `emails/credenciales-entrega-automatica.tsx`
- `emails/pedido-entrega-manual-pendiente.tsx`
- `emails/components/**`
- `emails/lib/**`
- `data/support.ts`
- `data/shop-home.ts`
- `data/order-confirmation.types.ts`
- `src/features/checkout/lib/email/**`
- `src/features/checkout/lib/order-access.ts`
- `src/features/checkout/lib/order-read.ts`
- `src/features/checkout/lib/create-order.ts`
- `src/features/cuenta/lib/**`
- `src/features/entrega/**`
- `src/features/admin/**`
- `src/features/order-confirmation/**`
- `src/features/account/**`
- `src/app/api/internal/jobs/email-tick/**`
- `src/app/(shop)/pedido/**`
- `src/app/(admin)/admin/configuracion/**`
- `src/lib/tokens/**`
- `src/lib/account/links.ts`
- `src/lib/currency/**`
- `db/migrations/**`
- `db/schema.sql`
- `scripts/check-public-env.mjs`
- `scripts/run-entrega-tests.mjs`
- `scripts/run-checkout-tests.mjs`
- `next.config.ts`
- `.env.example`
- `docs/ops/env-produccion.md`
- `tests/checkout/**`
- `tests/entrega/**`
- `tests/admin/**`
- `tests/ops/**`
- `tests/lib/**`

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

📚 Referencias cargadas: `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `project.mdc`, `patterns-by-layer.mdc`, `frontend-layers.mdc`, `codegraph.mdc`, `engram.mdc`, `explore-first.mdc`; skills `nextjs-reference`, `database` (+ `runtime/topology.md`), `backend-reference` (+ `jobs-scheduling.md`), `frontend-reference`, `error-contract`, `test-infra`, `anti-slop`.

## Aprobado por dev: PENDIENTE
