# Explore — Plantillas de correo (ADENDA ronda 2)

> Feature: `plantillas-correo` · Fecha: 2026-12-13 · Worktree: `/root/proyectos/playnex-spec-plantillas` · Branch: `spec/plantillas-correo` · Base: `main` (`27f54ca`).
> Esta sesión escribe **solo** `specs/plantillas-correo/**`. No toca `src/**`, `db/**`, `tests/**`, `emails/**`, `.env*`, `.cursor/**` ni el gate.
> **Nota de estado:** en este worktree **no existe el `spec.md` base** de `plantillas-correo` (el branch fue reseteado; el reflog muestra `reset: moving to HEAD` y el árbol no tenía artefactos). Este `explore.md` mide el código real y deja lista la base mínima sobre la que se apoya la ADENDA. Lo no verificado se declara en §NO VERIFICADO.

## Memoria previa consultada

- `mem_search "plantillas correo credenciales entrega email-tick"` → **sin resultados** (Engram proyecto `playnexstore`, 2026-12-13).
- `mem_search "moneda region BOB USD"` (contexto de la enmienda 3) → cubierto por `specs/moneda-region/explore.md` (repo, no memoria).
- Sin memoria previa que contradiga al repo.

## Blast radius (codegraph)

**Sin índice utilizable:** `.codegraph/` existe pero está vacío (solo `.gitignore`) y `codegraph_explore` respondió que el proyecto no está indexado. Por la regla `codegraph.mdc`, no se usa para esta feature; el blast radius se midió con `rg`/lectura directa y se declara como tal.

| Área | Pieza real (medida) | Qué toca la ADENDA |
|---|---|---|
| Plantillas react-email | `emails/credenciales-entrega-automatica.tsx`, `emails/pedido-entrega-manual-pendiente.tsx`, `emails/components/email-shell.tsx`, `emails/components/order-summary.tsx`, `emails/lib/email-links.ts`, `emails/lib/email-brand.ts` | Quitar mocks fuera de `PreviewProps`, moneda del snapshot, links legales, año, `getAppUrl`, copy editable |
| Outbox / tick | `src/app/api/internal/jobs/email-tick/route.ts`, `src/features/checkout/lib/email/refund-state-email.ts`, `src/features/payments/lib/refund-notification.ts` | Persistencia del payload, nuevo tipo de email, presupuesto del tick |
| Puerto de correo | `src/features/checkout/lib/email/transactional-email.ts`, `src/features/cuenta/lib/email.ts`, `src/features/cuenta/lib/smtp-transport.ts` | HTML + asunto editable; hoy el transporte solo manda `text` |
| Entrega manual | `src/features/entrega/application/deliver-manual.ts`, `src/features/entrega/application/consume-release.ts` | Evento `pedido.manual_entregado` + audit order-level |
| Reveal de credenciales | `src/features/entrega/application/get-item-content.ts`, `src/features/entrega/domain/access-policy.ts`, `src/features/checkout/lib/order-access.ts`, `src/features/checkout/lib/order-read.ts` | Token de un solo uso para invitados; nunca códigos en cola |
| Configuración | `src/features/entrega/data/settings.ts`, `src/features/admin/application/config.ts`, `src/features/admin/data/settings.ts` | WhatsApp desde `store_settings`; edición de plantillas en Admin |
| Consumidores vivos del placeholder | `src/features/order-confirmation/components/order-actions.tsx:2-5,14-19`, `src/features/account/components/create-ticket-modal.tsx:5,99` | A-4 es **código vivo**, no muerto: `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"` |
| Datos / mocks | `data/support.ts:7`, `data/shop-home.ts:659,677,679-680`, `data/order-confirmation.ts` | Fuente única de datos; links legales `#` |
| Esquema | `db/migrations/0001_baseline.sql:701-720` (`jobs`), `0010_cuenta.sql:7-29` (`user_tokens`), `db/schema.sql` (`orders.currency`, `orders.access_token_hash`) | Tabla de tokens one-time y de plantillas editables |
| Build/env | `emails/lib/email-links.ts:8-12`, `src/lib/account/links.ts:6-9`, `next.config.ts`, `.env.example:6` | `NEXT_PUBLIC_APP_URL` es **build-time** (ver §Medición 4) |

## Medición 1 — ¿El HTML o el cuerpo renderizado se persiste en la BD?

**Respuesta medida: NO hoy.** El outbox `jobs.payload` es `jsonb` (`db/migrations/0001_baseline.sql:701-716`) y el único productor de correo vigente guarda solo variables de transporte:

- `src/features/payments/lib/refund-notification.ts:38-53` inserta `payload = { template, to, refundId, status, orderCode? }` en la MISMA TX del cambio de estado. No hay HTML ni cuerpo.
- `src/features/checkout/lib/email/refund-state-email.ts:96-130` reclama el job y expone `payload`; `:210-265` lo parsea, envía y mueve `done|pending|dead`. No escribe body.
- `src/features/checkout/lib/email/transactional-email.ts:75-110` recibe `text` y lo manda; `:132-150` (`renderText`) arma el texto **en el momento del envío**. Nada renderizado se persiste.
- `src/features/entrega/domain/content-envelope.ts` + `deliveries.content_enc`: las credenciales viven **cifradas**; se descifran solo en `get-item-content.ts`/`get-order-delivery-view.ts`.

**Riesgo concreto que introduce la feature:** si el correo de entrega se implementa pasando `credentials` dentro de `payload.variables`, las credenciales quedarían **en texto plano** en `jobs.payload`, duplicando el secreto que hoy está cifrado. Ese es el punto que la ADENDA debe blindar con sentinel.

**Hallazgo colateral (pre-existente, fuera de scope):** `src/features/checkout/lib/create-order.ts:435-436,447-454` devuelve `accessToken` en claro y lo persiste en `idempotency_keys.response` (jsonb, TTL 24 h, `idempotency.ts:9`). No lo introduce esta feature; se anota para `mem_review`/deuda, no se toca acá.

## Medición 2 — WhatsApp (A-4)

- `data/support.ts:7` → `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"`; `:22-27` `buildWhatsAppHref`.
- Consumidores vivos: `emails/lib/email-links.ts:3,26-29` (correo), `src/features/order-confirmation/components/order-actions.tsx` (UI de `/pedido`), `src/features/account/components/create-ticket-modal.tsx:99` (modal de soporte). **No es código muerto.**
- La fuente real ya existe: `store_settings.support_email/support_whatsapp` (`db/migrations/0007_entrega_chat.sql:15-29`), leída por `src/features/entrega/data/settings.ts:16-25` (`getSupportContact`) y editable por Admin con regex E.164 (`src/features/admin/application/config.ts:23,40`).
- Conclusión: el correo debe usar el valor configurado (snapshot `support` del pedido) y **fallar visible** si no hay ningún canal, nunca un link `wa.me/TU_NUMERO`.

## Medición 3 — Moneda

- `emails/components/order-summary.tsx:12` → `formatVariantPrice(order.totalCents, "USD")` (USD fijo).
- `formatVariantPrice` exige moneda (`src/features/product-detail/lib/format-variant-price.ts:8-14`) y `formatCents` imprime `<MONEDA> <monto>` (`src/lib/currency/money.ts:29-31`).
- El snapshot autoritativo ya existe: `orders.currency char(3) CHECK (BOB|USD)` y `orders.total numeric(14,2)` (`db/schema.sql`, tabla `orders`), con `orders.price_audience` y `orders.fx_rate_to_bob` congelados en create (`create-order.ts`). `getOrderDeliveryView` ya devuelve la moneda del pedido en el header (`order-read.ts:118-125`).
- Conclusión: la moneda del correo sale de `orders.currency`; nunca se hardcodea ni se reconvierte. Coordina con `specs/moneda-region` (default BOB hoy, snapshot inmutable).

## Medición 4 — Dependencias de mocks, links legales, año y `getAppUrl`

- `emails/components/email-shell.tsx:9` importa `shopHomeMocks` **fuera de `PreviewProps`** y lo usa para resolver Términos/Privacidad (`:24-32`). `data/shop-home.ts:677-680` tiene `{ label: "Términos", href: "#" }` y `{ label: "Privacidad", href: "#" }`. **No existen rutas legales** en `src/app` (ni `/terminos` ni `/privacidad`).
- `emails/components/email-shell.tsx:20` fija `COPYRIGHT_YEAR = 2026` (no dinámico).
- `emails/credenciales-entrega-automatica.tsx:130-132` usa `orderConfirmationMocks` solo en `PreviewProps` (correcto); `pedido-entrega-manual-pendiente.tsx:12-30` define un `PREVIEW_MANUAL_ORDER` local (correcto). El único que viola “solo PreviewProps” es `email-shell`.
- `emails/lib/email-links.ts:8-12`: `getAppUrl()` cae a `http://localhost:3000` si falta `NEXT_PUBLIC_APP_URL`. `src/lib/account/links.ts:6-9` hace lo mismo. `docs/ops/env-produccion.md:29` confirma: `NEXT_PUBLIC_APP_URL` **ausente en todos los entornos de valores**.
- **Build-time vs runtime (verificado contra la doc de Next del repo):** `node_modules/next/dist/docs/01-app/02-guides/environment-variables.md` — las variables `NEXT_PUBLIC_*` se **inlinean en build** y quedan congeladas: “After being built, your app will no longer respond to changes to these environment variables”. Por lo tanto un chequeo solo-runtime no puede reparar una variable faltante al build; el fallo fuerte debe ser **build-time** (con runtime como respaldo).
- `pedido-entrega-manual-pendiente.tsx:58-62` hardcodea “normalmente en menos de 24h” (promesa comercial no editable).

## Medición 5 — Evento “pedido manual entregado”

- Hoy `deliverManual` escribe **audit por ítem** `delivery.manual` (`src/features/entrega/application/deliver-manual.ts:90-98`) y `consumeRelease` escribe `order.fulfilling` (`consume-release.ts:78-86`). No hay evento de outbox ni email cuando la entrega manual termina.
- El outbox `jobs` tiene `queue='email'` + `type` libre y dedup único parcial (`uq_jobs_dedup` sobre `pending|processing`, `0001_baseline.sql:719-720`). El tick de correo hoy solo consume `email / pagos.refund_state` (`refund-state-email.ts:25-26`).
- Conclusión: el evento falta; debe encolarse **en la misma TX** de `deliverManual`, con dedup por pedido, y consumirse por `email-tick`.

## Medición 6 — Edición en Admin

- Hoy el asunto sale de `subjectFor(template)` hardcodeado (`transactional-email.ts:114-128`) y los textos viven en el JSX de las plantillas. No hay superficie de edición.
- El patrón de settings ya existe: `store_settings` + `updateSupportContact` con Zod `strictObject`, allowlist y audit (`src/features/admin/application/config.ts:36-131`). La edición de plantillas debe seguir ese patrón, no inventar otro.
- Riesgo XSS: los campos editables son texto; si se interpretaran como HTML habría inyección en el correo. Deben renderizarse como texto (React escapa) con variables en allowlist escapadas.

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `email-tick` route → `runRefundEmailTick` | Sí: dispatcher por `type` (nuevo `pedido.manual_entregado`) | Sí (`tests/ops/email-tick.contract.test.ts`, `tests/ops/email-tick.lock.test.ts`, `tests/checkout/email-tick-route.test.ts`, `tests/checkout/refund-state-email-flow.test.ts`) | 2–3 / 3 |
| `TransactionalEmailPort` + SMTP adapter | Sí: `html`, asunto desde DB, templates nuevas | Parcial (`tests/checkout/refund-state-email.test.ts`) | 2 / 3 |
| `deliverManual` (TX) | Sí: encola evento + audit order-level | Sí (`tests/entrega/integration.test.ts`, `tests/entrega/fulfillment-tick.test.ts`) | 3 / 3 |
| `getItemContent` / `access-policy` / reveal | Sí: token one-time de invitado | Sí (`tests/entrega/delivery-content.test.ts`) | 3 / 3 |
| `/pedido/[token]` / `order-access` | Sí (si el reveal token entra por la misma ruta) | Sí (`tests/checkout/order-access.test.ts`, `order-access-token.unit.test.ts`) | 3 / 3 |
| `getSupportContact` / `store_settings` | Sí: WhatsApp configurado | Sí (`tests/admin/settings.test.ts`, `cfg-7-*`) | 2 / 2 |
| `OrderActions` / `CreateTicketModal` (UI) | Sí: reemplazar placeholder A-4 | Parcial (smoke `test:order-confirmation`) | 1 / 2 |
| `email-shell` / `order-summary` / `email-links` | Sí: mocks, legales, año, URL, moneda | **No** | 0 / 2 |
| Admin settings action (`updateSupportContact` y edición de plantillas) | Sí: nuevo action/allowlist | Sí (patrón `cfg-7-*`) | 2 / 2 |
| `data/shop-home.ts` footer legal | Sí: dejar de ser fuente del correo | Smoke de shop-home | 1 / 1 |
| `src/lib/account/links.ts` (`appBaseUrl`) | Sí (si se comparte el guard) | No directo | 1 / 1 |
| `idempotency_keys.response` (accessToken en claro) | **No** lo toca esta feature | Sí (`idempotency-*`) | — / deuda pre-existente |
| `next.config.ts` / build env | Sí: guard build-time | No | 0 / 2 (infra) |
| `db/migrations` (2 tablas nuevas) | Sí: `order_reveal_tokens`, `email_templates` | Gate `test:migrations`/`test:pg` | 2 / 2 |

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Esquema aditivo (tablas nuevas + columnas) → revert de código seguro; los datos creados (tokens/plantillas) no bloquean el rollback. Riesgo de datos: bajo, no destructivo. |
| **Quién consume** | Ningún consumidor externo: solo la app y el scheduler. |
| **Cuándo corre** | **Sí, recurrente:** `email-tick` corre por cron y además reacciona a un evento (outbox). Aplica presupuesto (queries/duración/solapamiento) y `jobs-scheduling.md`. |
| **Qué volumen** | Claim actual `REFUND_EMAIL_TICK_LIMIT = 10` (`refund-state-email.ts:27`). En 12 meses, el correo de entrega puede sumar el mismo orden de magnitud por pedido; se mide con fixture de 10 jobs por corrida (límite del claim). |
| **Dinero / auth / datos sensibles** | **Sí, ALTO:** credenciales, token de acceso a contenido entregado, PII (email) y precio/moneda. Aplica seguridad y segundo eje. |
| **Infra** | **Sí:** migraciones nuevas y guard de build (`NEXT_PUBLIC_APP_URL`). Riesgo MEDIO. |

## Riesgo

**ALTO.** Dinero (total/moneda del snapshot), authz de contenido entregado (token de invitado) y PII (email), más un flujo recurrente (`email-tick`) y migraciones. Tamaño grande (varios módulos y capas), pero el riesgo lo fija la sensibilidad, no el tamaño. `propose`/`design` deben usar plan escalonado por paso (tokens → evento → render → edición) con rollback por paso.

## Estado de tests de los flujos afectados

- **Nivel 3 ya cubierto:** entrega (`tests/entrega/integration.test.ts`, `fulfillment-tick.test.ts`), reveal (`delivery-content.test.ts`), outbox/refund (`refund-state-email-flow.test.ts`).
- **Hueco:** las plantillas `emails/**` no tienen tests; `getAppUrl`/links legales/año no tienen test; el nuevo tipo de email tampoco. `sdd-apply` debe crear test de caracterización antes de tocar y tests nuevos de nivel 2/3.
- **Deuda de dimensión:** el reveal por token hoy no tiene test de **concurrencia** (dos consumos simultáneos) ni de **tiempo** (expiración) porque el token one-time no existe todavía; se exigen en la spec.

## NO VERIFICADO (no se inventa)

- La ruta exacta del flujo de reveal one-time (si reusa `/pedido/[token]` o una ruta dedicada) es una decisión de `design.md`; la spec fija el contrato de comportamiento (single-use, TTL, sin plaintext en cola), no la URL.
- El contenido legal real (Términos/Privacidad) no está en el repo: lo debe proveer el dev o configurarse como URL. No se inventa texto legal.
- La disponibilidad de un renderer HTML (`@react-email/render` o `react-dom/server`) en el runtime de envío: `@react-email/render` **no está instalado** (`node_modules/@react-email/` no lo tiene y `require.resolve` falla). Agregarlo es dependencia nueva → OK del dev.
- El límite exacto de queries del tick con dos tipos: se mide en `apply` contra la topología (`≤ 20 queries/corrida`, `topology.md:49`); si no alcanza, se ajusta la topología, no se inventa.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `project.mdc`, `patterns-by-layer.mdc`, `frontend-layers.mdc`, `codegraph.mdc`, `engram.mdc`, `explore-first.mdc`; skills `nextjs-reference` (+ `rol-por-archivo.md`), `database` (+ `runtime/topology.md`), `backend-reference` (+ `jobs-scheduling.md`), `frontend-reference`, `error-contract`, `test-infra`, `anti-slop`; githooks de `.cursor/githooks/`.
