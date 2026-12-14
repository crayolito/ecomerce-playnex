---
status: proposed
date: 2026-12-13
decision-makers: dev
---
# 0003 — Renderer propio isomorfo para plantillas de correo + token de acceso al pedido en `order_access_tokens`

## Contexto y problema
El correo transaccional solo envía texto, con asunto y cuerpo hardcodeados
(`src/features/checkout/lib/email/transactional-email.ts:94-150`: `subjectFor`/`renderText`), y el
transporte arma `Content-Type: text/plain` con `EHLO localhost` (`src/features/cuenta/lib/smtp-transport.ts:176,207`).
Los dos eventos de pedido no existen como correo productivo: uno imprime credenciales en la preview
(`emails/credenciales-entrega-automatica.tsx:82`) y el invitado no tiene ningún enlace para abrir su pedido
(el plaintext de `orders.access_token_hash` se pierde al crear el pedido).
La spec `specs/plantillas-correo/spec.md` (D3, D4, D11; riesgo ALTO) obliga a decidir ahora porque el Admin
va a editar asunto/cuerpo por evento y el correo de invitado necesita una credencial nueva.
Evidencia medida: `specs/plantillas-correo/explore.md` (7 eventos, 0 tests en `emails/**`, previews con credenciales).

## Opciones consideradas
- A: Renderer propio isomorfo `{{variable}}` con allowlist + escape, plantillas en DB con historial append-only y default en código; token de correo en `order_access_tokens` (solo hash, TTL 30 días) emitido en el worker.
- B: `@react-email/render` en runtime para producto (reusar los previews).
- C: Reusar `orders.access_token_hash` para el enlace del correo, o emitir un token one-time.
- D: No hacer nada / seguir con asunto y cuerpo hardcodeados y solo texto.

## Decisión
Opción **"A"**, porque el HTML debe ser idéntico en la preview del Admin (cliente) y en el envío (servidor)
sin agregar una dependencia de render en runtime; el motor puede vivir en `src/lib/email/**` como módulo
isomorfo y validar contra un registro de eventos. El token de correo es una credencial distinta del token del
checkout: se guarda únicamente `sha256` en una tabla propia, con `purpose='email_delivery'` y expiración, y el
plaintext solo vive en el correo enviado (nunca en `jobs.payload`, logs ni auditoría). El SMTP queda solo en
variables de entorno; la DB nunca guarda credenciales de correo.

## Consecuencias
- Bien: preview y envío comparten el mismo renderer; el Admin puede publicar/restablecer con historial inmutable; el invitado recibe un enlace que no reemplaza ni afloja el token del checkout; el correo no contiene credenciales del pedido.
- Mal: +3 tablas (`email_templates`, `email_template_versions`, `order_access_tokens`); un segundo tipo de credencial de acceso a un pedido que debe auditarse y purgarse; dos representaciones del HTML (preview React Email de desarrollo y renderer productivo) que hay que mantener alineadas. Revertir en 12 meses implica migrar de vuelta a plantillas en código o al token del checkout y reescribir el adaptador; el `down` de la migración borra personalizaciones y tokens (exige dump previo en producción).
- Orden de deploy: `0023` (aditiva) antes del código que usa las tablas; el correo sigue saliendo con el default si no hay fila, así que el rollback de código vuelve al default sin migración inversa.

## Confirmación
Fitness functions: `npm run sdd:arch` para que `src/lib/email/**` siga siendo isomorfo (`render.ts` sin `server-only` ni imports de Node); `npm run test:email` (allowlist, escape, una sola pasada, defaults); `npm run test:admin-suite` (esquema, trigger append-only, fallback a default); `npm run test:pg-grants` (el rol de app no puede UPDATE/DELETE versiones); test centinela de que `jobs.payload`, logs y auditoría no contienen el token ni contenido del pedido (AC-EM-15/18); y `npm run test:migrations` para el `down` documentado.
