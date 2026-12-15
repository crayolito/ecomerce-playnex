# Explore — Plantillas de correo editables por evento

> Feature: `plantillas-correo` · Fecha: 2026-12-13 · Worktree: `/root/proyectos/playnex-spec-plantillas` · Branch: `spec/plantillas-correo` · Base: `27f54ca` (`origin/main`).
> Esta sesión escribe **solo** `specs/plantillas-correo/**`. No toca `src/**`, `emails/**`, `db/**`, `tests/**`, `.env*` ni el gate. **No sella** (`Aprobado por dev: PENDIENTE`).
> **Artefacto previo preservado:** el worktree ya tenía un `explore.md`/`spec.md` de una **ADENDA ronda 2** (alcance distinto: evento `pedido.manual_entregado`, token one-time, 4 campos, sin preview/SMTP). Se movieron a `addenda-ronda-2.explore.md` / `addenda-ronda-2.spec.md` para no perderlos. Esta es la **base** que pide el dev.

## Memoria previa consultada

- `mem_context` (Engram, proyecto `playnexstore`): la observación más reciente es **“Spec plantillas-correo (ADENDA ronda 2)”** — un alcance posterior/diferente al pedido actual. Se preservó como `addenda-ronda-2.*`. No hay memoria que contradiga la base pedida (dos eventos `pedido.manual_pendiente` / `pedido.automatico_listo`, cuerpo editable, preview, SMTP en env).
- `mem_search "plantillas correo credenciales entrega email-tick"` (sesión previa): sin resultados. **El repo manda**; todo lo que sigue está medido contra el código.

## Blast radius (codegraph)

El worktree **no tiene índice utilizable** (`.codegraph/` vacío). Se consultó el índice del checkout principal `/root/proyectos/ecommerce` (misma base `27f54ca`) solo como **cross-check**; los conteos son orientativos y `apply` los re-verifica. Lo que no cubre el grafo se midió con `rg`/lectura directa (se declara en cada fila).

| Área | Símbolo / archivo | Consumidores medidos | Qué toca la feature | Tests hoy |
|---|---|---|---|---|
| Resolución de pedido por token | `getOrderByAccessToken` (`src/features/checkout/lib/order-access.ts:62`) | 10 callers (`/api/orders/[token]/claim`, `order-read`, `order-payment`, `link-order`, …) | Aceptar el token de entrega emitido para el correo (nuevo `order_access_tokens`), sin aflojar el timing-safe ni el 404 uniforme | `tests/checkout/order-access.test.ts`, `order-access-token.unit.test.ts` |
| Vista de entrega | `getOrderDeliveryView` (`src/features/entrega/application/get-order-delivery-view.ts:94`) | 7 callers (`/pedido/[token]`, `readOrderState`, …) | El correo **no** llama este lector (devuelve `content` descifrado); usa un lector sin `deliveries`/`content_enc`. El token de correo sí entra al lector de la página | `tests/entrega/delivery-content.test.ts`, `order-read.test.ts` |
| Release de fulfillment | `consumeRelease` (`src/features/entrega/application/consume-release.ts:61`) | 6 callers (tick, tests) | Disparar `pedido.manual_pendiente` (si hay ítems manuales `awaiting_manual`) y `pedido.automatico_listo` (si todos los automáticos están `delivered`), en la **misma TX** | `tests/entrega/integration.test.ts`, `fulfillment-tick.test.ts` |
| Entrega propia | `deliverOwnStock` (`.../deliver-own-stock.ts:29`) | 2 callers (`consumeRelease`) | Ya corre dentro de la TX de release; el evento automático se evalúa al final del release | ídem |
| Entrega de proveedor | `completeProviderDelivery` (`.../complete-provider-delivery.ts:32`) | 8 callers (tick del proveedor, tests) | Al quedar `delivered` el último ítem automático, encolar el evento (misma TX) | `tests/entrega/provider-*` |
| Tick de fulfillment | `runFulfillmentTick` (`.../infra/tick.ts:107`) | 6 callers | El release ya es el punto de encolado; no se toca el presupuesto | `tests/entrega/fulfillment-tick.test.ts` |
| Tick de correo | `runRefundEmailTick`; `email-tick` route (`src/app/api/internal/jobs/email-tick/route.ts:13`) | 6 callers/tests | Dispatcher por `type`: refund + `pedido.manual_pendiente` + `pedido.automatico_listo`; contrato `{ data }` y lock | `tests/ops/email-tick.contract.test.ts`, `email-tick.lock.test.ts`, `email-tick-route.test.ts` |
| Puerto de correo | `TransactionalEmailPort` (`src/features/checkout/lib/email/transactional-email.ts:60`) | `cuenta/email.ts`, `refund-state-email.ts` + el nuevo worker | Agregar `html`, asunto/plantilla resuelta, dos eventos de pedido; hoy el adaptador solo manda `text` | `tests/checkout/refund-state-email.test.ts` |
| Transporte SMTP | `SmtpTransport.sendMail` (`src/features/cuenta/lib/smtp-transport.ts`) | `createGmailSmtpEmailAdapter` | `multipart/alternative` (texto+HTML), `Date`/`Message-ID`, `EHLO` configurable; hoy `Content-Type: text/plain` y `EHLO localhost` | `tests/cuenta/*` (transporte sin test de MIME) |
| Admin mutaciones | `runAdminMutation` (`src/features/admin/data/admin-mutation.ts:144`) | 39 callers | Extraer `authorizeAdmin` (sesión+rol+log) para el test-send, sin cambiar el comportamiento de los 39 | `tests/admin/*` |
| Superficie Admin | `admin-sidebar.tsx`, `admin-config-view.tsx` | layout admin | Nueva entrada `/admin/plantillas-email`; el status SMTP y el botón de prueba | smoke `test:admin` |
| Previews React Email | `emails/**` | `email:dev` (no producción) | Quitar credenciales, mocks fuera de `PreviewProps`, USD fijo, `TU_NUMERO`, `#` legales, año fijo, `24h` | **sin tests** |

## Inventario de plantillas y envíos (PASO 0)

| Evento | Fuente actual | Asunto actual | Variables | HTML / texto | Token | Credenciales | ¿Cableado? |
|---|---|---|---|---|---|---|---|
| `cuenta.email_verify` | `transactional-email.ts:132-138` | “Verificá tu email” (`subjectFor:115`) | `fullName`, `verifyUrl`, `expiresInHours` | Solo texto | `verifyUrl` | No | Sí |
| `cuenta.password_reset` | ídem | “Restablecer contraseña” | `fullName`, `resetUrl`, `expiresInMinutes` | Solo texto | `resetUrl` | No | Sí |
| `cuenta.google_only` | ídem | “Tu cuenta usa Google” | `fullName`, `loginUrl`, `createPasswordUrl`, `expiresInMinutes` | Solo texto | `createPasswordUrl` | No | Sí |
| `cuenta.account_exists` | ídem | “Ya tenés una cuenta” | `fullName`, `loginUrl`, `forgotUrl` | Solo texto | No | No | Sí |
| `pagos.refund_state` | ídem | “Actualización de tu reembolso” | `status`, `orderCode?` | Solo texto | No | No | Sí (outbox) |
| **`pedido.manual_pendiente`** | `emails/pedido-entrega-manual-pendiente.tsx` (React Email, **preview**) | No tiene (preview) | Mock local `PREVIEW_MANUAL_ORDER` | **No** | **No** | No (pero hardcodea `PNX-2001`, USD, “24h”) | **No** |
| **`pedido.automatico_listo`** | `emails/credenciales-entrega-automatica.tsx` (React Email, **preview**) | No tiene (preview) | `orderConfirmationMocks` (solo `PreviewProps`) | **No** | **No** | **SÍ: `credentials.map` imprime `field.value` (líneas 59-83)** | **No** |

## Medición 1 — Outbox y el riesgo de persistir secretos

- `jobs.payload` es `jsonb` (`db/migrations/0001_baseline.sql:701-716`), con dedup único parcial `uq_jobs_dedup` (`:719-720`).
- El único productor vigente de correo guarda **solo variables de transporte**: `{ template, to, refundId, status, orderCode? }` en `src/features/payments/lib/refund-notification.ts:38-53`; el worker lo parsea y envía (`refund-state-email.ts:96-130,210-265`). No se persiste HTML ni cuerpo.
- El texto se arma **al enviar**, no al encolar (`transactional-email.ts:132-150`).
- Las credenciales viven cifradas en `deliveries.content_enc` y se descifran solo en `get-item-content.ts` / `get-order-delivery-view.ts` (`content-envelope.ts`).
- **Riesgo que la feature debe blindar:** si el evento de pedido guarda `credentials`, `content` o el token en `payload.variables`, el secreto queda **en texto plano** en `jobs.payload`. La base exige que el payload sea `{ orderId, to, template, event }` y nada más; el token se genera en el worker y **no** viaja en la cola.

## Medición 2 — WhatsApp placeholder (A-4)

- `data/support.ts:7` → `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"`; `:22-27` `buildWhatsAppHref`.
- Consumidores vivos: `emails/lib/email-links.ts:3,26-29` (correo), `src/features/order-confirmation/components/order-actions.tsx:2-5,14-19` y `src/features/account/components/create-ticket-modal.tsx:5,99` (UI). **No es código muerto.**
- La fuente real ya existe: `store_settings.support_email/support_whatsapp` (`0007_entrega_chat.sql:15-29`), leída por `getSupportContact` (`src/features/entrega/data/settings.ts:16-25`) y validada en Admin (`src/features/admin/application/config.ts:23,40`).
- La base usa el contacto configurado en el correo; el placeholder y la UI viva quedan como **enmienda/cleanup** de `specs/admin-soporte`, no como fuente del correo.

## Medición 3 — Moneda del snapshot

- `emails/components/order-summary.tsx:12` → `formatVariantPrice(order.totalCents, "USD")` (USD fijo); `data/order-confirmation.types.ts:46-47` documenta “centavos USD”; `order-info-bar.tsx:19` también defaultea `"USD"`.
- El snapshot autoritativo existe: `orders.currency char(3) CHECK (currency='BOB')` y `orders.total numeric(14,2)` (`0001_baseline.sql:283-292`; la migración `0004` habilitó USD y `0010` volvió a BOB). `getOrderDeliveryView` ya devuelve la moneda del pedido (`order-read.ts:118-125`).
- Conclusión: el correo formatea con `orders.currency` (hoy BOB); nunca con un literal USD. Coordina con `specs/moneda-region` (default BOB, snapshot inmutable).

## Medición 4 — Mock, links legales, año, app URL y promesa 24h

- `emails/components/email-shell.tsx:9` importa `shopHomeMocks` **fuera de `PreviewProps`** y lo usa para Términos/Privacidad (`:24-32`); `data/shop-home.ts:677-680` tiene `href: "#"` y **no existen** rutas `/terminos` ni `/privacidad` en `src/app`. El footer del correo actual no puede usar links muertos.
- `emails/components/email-shell.tsx:20` fija `COPYRIGHT_YEAR = 2026` (no dinámico).
- `emails/lib/email-links.ts:8-12` cae a `http://localhost:3000` si falta `NEXT_PUBLIC_APP_URL`; `src/lib/account/links.ts:6-9` hace lo mismo. `docs/ops/env-produccion.md:29` confirma que falta en los entornos.
- **Build-time:** `node_modules/next/dist/docs/01-app/02-guides/environment-variables.md` (instalado en el checkout principal; el worktree no tiene `node_modules`) dice que `NEXT_PUBLIC_*` se inlinea en build y no responde a cambios posteriores. Un guard solo-runtime no repara un build sin la variable; la base exige validación build-time + fallo runtime.
- `emails/pedido-entrega-manual-pendiente.tsx:58-62` hardcodea “normalmente en menos de 24h” (promesa comercial no editable).
- `emails/credenciales-entrega-automatica.tsx:9` usa `getOrderSupportWhatsAppHref` (placeholder) y `:120` el botón WhatsApp con `wa.me/TU_NUMERO`.

## Medición 5 — Eventos de pedido faltantes

- `consumeRelease` (`consume-release.ts:61-166`) marca ítems manuales `awaiting_manual` (`markAwaitingManual`) y entrega los `own_stock`/deja intents de proveedor. Al final transiciona el pedido (`nextOrderState`) y no encola ningún correo.
- `completeProviderDelivery` entrega el ítem de proveedor; tampoco encola correo.
- `runFulfillmentTick` (`infra/tick.ts:107-230`) corre `consumeRelease` en TX por job; el release es el punto natural para encolar.
- `email-tick` solo despacha `email / pagos.refund_state` (`refund-state-email.ts:25-26`, `REFUND_EMAIL_TICK_LIMIT = 10`) con advisory lock.
- **Conclusión:** faltan los dos eventos de pedido. Se encolan en la misma TX del release/entrega (`dedupe_key` por evento+pedido) y el worker los consume. El correo **no** lleva códigos: lleva un enlace a la página del pedido.

## Medición 6 — Admin y SMTP

- No hay superficie de edición: asunto hardcodeado (`subjectFor:115-127`) y textos en `renderText`/JSX. El patrón correcto ya existe: `store_settings` + action Zod `strictObject` + allowlist + audit (`src/features/admin/application/config.ts:36-131`).
- `runAdminMutation` (`admin-mutation.ts:144-204`) hace sesión → rol admin → rate limit → validación → TX con `audit_log`; `requireAdmin` (`:76-102`) registra login fallido/authz denegada. Extraer `authorizeAdmin` no debe cambiar los 39 callers.
- `src/features/admin/components/admin-config-view.tsx` muestra la configuración; no hay entrada de plantillas de correo ni status SMTP.
- SMTP hoy: `SMTP_HOST/PORT/SECURE/USER/PASS` (`src/features/cuenta/lib/smtp-transport.ts:19-38`); `createGmailSmtpEmailAdapter` exige host/user/pass y usa `from = user` (`transactional-email.ts:90-111`). **No hay `SMTP_FROM`/`SMTP_HELO`/`Reply-To`.** El password jamás va a la DB; el Admin solo puede mostrar un booleano y enviar una prueba a sí mismo.

## Medición 7 — Transporte y MIME

- `SmtpTransport.sendMail` recibe `{ from, to, subject, text }` (`transactional-email.ts:74-81`); `smtp-transport.ts:201-210` arma `Content-Type: text/plain; charset=utf-8` y `dotStuff` (`:78`).
- `smtp-transport.ts:176` usa `EHLO localhost`; no hay `Date` ni `Message-ID` propios; `encodeSubject` RFC 2047 (`:118`); `sanitizeHeaderValue` (`:88-93`).
- El correo HTML no existe hoy. El `multipart/alternative` (texto+HTML), los headers de fecha/message-id y el `EHLO` del dominio son requisitos de entregabilidad, no cosmética.
- No hay `@react-email/render` instalado (`require.resolve` falla). La base usa un **renderer propio puro** en `src/lib/email/render.ts` (sin dependencia nueva): texto plano + HTML con shell inline; React Email queda solo para previews de desarrollo.

## Medición 8 — Entregabilidad (SPF/DKIM/DMARC/PTR)

- En el repo **no hay** registros DNS ni configuración de dominio; no se pueden verificar desde acá. Lo que sí es código: el `From` es `SMTP_USER` (`transactional-email.ts:95`), el `EHLO` es `localhost` (`smtp-transport.ts:176`) y no hay `Message-ID`/`Date`. Eso, más un `From @gmail.com`, explica la caída en spam/promociones y la falta de alineación DMARC.
- La base exige: `From` del dominio de la tienda (alias verificado en Google), `SMTP_FROM`/`SMTP_FROM_NAME`/`SMTP_HELO`/`Reply-To` en env, SPF con `include:_spf.google.com`, DKIM de Google (2048-bit) y DMARC (`p=quarantine`/`reject` con `rua`), PTR del proveedor y prueba externa (`check-auth`/`mail-tester`). El runbook va a `docs/email/deliverability.md`; los valores DNS reales los confirma el dev (no se inventan).

## Medición 9 — Token del enlace del correo

- `orders.access_token_hash` es el token del checkout; el plaintext se devuelve en `createOrder` y se pierde (no se puede recuperar para el correo).
- Para invitados, el correo necesita un enlace propio. La base agrega `order_access_tokens` (hash + expiración + purpose `email_delivery`) y hace que `getOrderByAccessToken`/`getOrderDeliveryView` acepten el token de correo con la misma verificación timing-safe, sin aflojar el 404 uniforme. Para registrados el enlace es `/cuenta/ordenes` (sesión), sin token.
- El token se genera en el worker con `generateOpaqueToken()`/`hashOpaqueToken()`; **nunca** en `jobs.payload`, logs ni auditoría. TTL 30 días; revocación/expiración; limpieza acotada en el tick.

## Medición 10 — Tests de los flujos afectados

- Nivel 3 existente: entrega (`tests/entrega/integration.test.ts`, `fulfillment-tick.test.ts`), reveal (`delivery-content.test.ts`), outbox/refund (`refund-state-email-flow.test.ts`), token (`order-access.test.ts`), admin (`tests/admin/*`), ops (`tests/ops/email-tick.*`).
- Huecos: `emails/**` sin tests; `smtp-transport` sin test de MIME; el renderer/allowlist/escape no existe; el nuevo worker y el token de correo no tienen test. La spec exige tests nuevos de nivel 2/3 (y mutation en el renderer/validación y el resolver del token).
- Comandos reales: `npm run test:checkout`, `test:entrega`, `test:admin-suite`, `test:ops`, `test:cuenta`, `test:storefront`, `test:pg` (Docker local), `npm run lint`, `npm run build` (typecheck) y los `mutation:*` de `package.json`. **No existe `npm run typecheck`** en este repo; no se inventa.

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Esquema aditivo (`email_templates`, `email_template_versions`, `order_access_tokens`); el correo se puede desactivar revirtiendo el encolado; los defaults viven en archivo; rollback documentado. Los datos creados (tokens/versiones) no bloquean el rollback. |
| **Quién consume** | Interno: todos los correos transaccionales, el Admin, invitados y registrados. Sin consumidores externos. |
| **Cuándo corre** | **Recurrente:** `email-tick` por cron + reacción al outbox. Aplica presupuesto de queries/duración y lock. |
| **Qué volumen** | Claim actual 10 jobs/corrida; el correo de pedido suma 1–2 jobs por pedido pagado (manual + automático en mixtos). Se mide contra el cap de Gmail (500/día free, 2.000/día Workspace; el dev confirma la cuenta). |
| **Dinero / auth / datos sensibles** | **Sí, ALTO:** precio/moneda, token de acceso a contenido entregado, PII (email/nombre), credenciales que **no** deben viajar. |
| **Infra** | **Sí:** migración, env SMTP/`NEXT_PUBLIC_APP_URL`, DNS del dominio. Riesgo MEDIO. |

## Riesgo

**ALTO.** Dinero/moneda, authz de contenido entregado, PII y un flujo recurrente (`email-tick`), más migraciones y cambios en el puerto de correo que consumen todos los envíos. El tamaño es grande (varios módulos), pero el riesgo lo fija la sensibilidad. `propose`/`design` deben usar plan escalonado por paso (renderer → defaults → admin → eventos → token → MIME/DNS) con rollback por paso.

## Flujos conectados

| Flujo | ¿Lo toca? | Test hoy | Nivel actual / requerido |
|---|---|---|---|
| `email-tick` route → worker | Sí: dispatcher por `type` | Sí (`tests/ops/email-tick.*`) | 2–3 / 3 |
| `TransactionalEmailPort` + SMTP | Sí: HTML, asunto/plantilla, MIME | Parcial (`refund-state-email.test.ts`) | 2 / 3 |
| `consumeRelease` (TX) | Sí: encola manual/automático | Sí (`integration.test.ts`) | 3 / 3 |
| `completeProviderDelivery` | Sí: encola automático | Sí (`provider-*`) | 3 / 3 |
| `getOrderByAccessToken` / `/pedido/[token]` | Sí: token de correo | Sí (`order-access.test.ts`) | 3 / 3 |
| `getOrderDeliveryView` | Sí: el correo **no** lo usa; la página sí | Sí (`delivery-content.test.ts`) | 3 / 3 |
| `runAdminMutation` / Admin | Sí: nueva superficie + test-send | Sí (`tests/admin/*`) | 2 / 2 |
| `emails/**` previews | Sí: quitar credenciales/mocks/USD/placeholder | **No** | 0 / 2 |
| `NEXT_PUBLIC_APP_URL` / build | Sí: guard build-time + runtime | No | 0 / 2 (infra) |
| `store_settings.support_*` | Sí: contacto del correo | Sí (`tests/admin/settings.test.ts`) | 2 / 2 |
| `db/migrations` (3 tablas) | Sí: aditivas | `test:migrations` / `test:pg` | 2 / 2 |

## NO VERIFICADO (no se inventa)

- **Dominio real y tipo de cuenta:** si el correo sale de Google Workspace o de un Gmail personal con “Enviar como” `@playnexstore.com`; el `SMTP_USER` y el alias verificado los confirma el dev. Sin eso no se pueden fijar los valores DNS exactos.
- **DNS/SPF/DKIM/DMARC/PTR reales:** no se consultan desde el repo. La spec deja el runbook y los registros plantilla; el `pass` se verifica a mano (mail-tester/check-auth).
- **Cap diario de Gmail:** 500 (free) vs 2.000 (Workspace); el dev confirma. No se hardcodea.
- **WhatsApp/soporte real:** `store_settings.support_whatsapp/email` en producción; el placeholder `TU_NUMERO` y la UI viva son de `specs/admin-soporte`.
- **URLs legales:** no existen `/terminos` ni `/privacidad`; no se inventa texto. El footer omite el link si no hay URL, nunca `#`.
- **Número de migración libre:** `0022` es el siguiente hoy; `apply` confirma contra `origin/main` y usa el libre.
- **Alias de correo del admin:** el test-send usa `session.email`; si el admin no tiene email, el action falla cerrado (no se inventa destinatario).
- **`@react-email/render`:** no instalado; la base no lo agrega. Si el dev prefiere React Email para producción, es dependencia nueva → OK explícito.
- **Docs de Next:** el worktree no tiene `node_modules`; el checkout principal tiene `next@16.4.6` con `node_modules/next/dist/docs`. `apply` debe leer `01-app` (Server Actions/Route Handlers/caching) antes de codear.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `project.mdc`, `patterns-by-layer.mdc`, `frontend-layers.mdc`, `codegraph.mdc`, `engram.mdc`, `explore-first.mdc`; skills `nextjs-reference` (+ `rol-por-archivo.md`), `database`, `backend-reference` (+ `jobs-scheduling.md`), `frontend-reference`, `error-contract`, `test-infra`, `anti-slop`.
