---
status: accepted
date: 2026-12-12
decision-makers: dev
---
# 0002 — `webhook_events` guarda hash + resumen redactado, no el cuerpo del webhook

## Contexto y problema
El webhook de Vemper persiste el POST completo (`raw_body`, `payload`) y ese cuerpo trae `gift_cards` con `code` + `pin`,
que son códigos canjeables (`src/features/vemper/application/handle-webhook.ts:155-171`, `src/features/vemper/domain/vemper-shape.ts:184-214`).
La firma HMAC se verifica en memoria al recibir (`src/features/vemper/domain/webhook-signature.ts:33-45`) y **ningún** camino vuelve a leer
`raw_body`/`payload` (único `SELECT`: `processed_at`, `handle-webhook.ts:74-78`); la tabla no tiene retención (`src/lib/db/purge.ts:19-23`).
Evidencia y medición: `specs/secretos-en-reposo/explore.md` §2.4 y §3; hallazgo E-1 de `docs/auditoria/INFORME-2.md`.
Número que obliga a decidir: el cuerpo completo del webhook es la única vía por la que un dump expose códigos canjeables (100 % de las filas de Vemper lo contienen).

## Opciones consideradas
- A: Dejar de persistir el cuerpo; guardar `body_sha256` + `body_bytes` + `body_redacted` (allowlist) y scrub de lo existente.
- B: Cifrar `raw_body`/`payload` con el keyring AEAD de Entrega (`content_enc`-style) y conservar el cuerpo.
- C: No hacer nada / purgar solo por retención, dejando los cuerpos en claro mientras vivan.

## Decisión
Opción **"A"**, porque el dato no tiene lector: borrarlo elimina el riesgo en vez de esconderlo, no agrega una dependencia de llave al camino del webhook
y deja trazabilidad suficiente (hash de los bytes exactos + resumen sin secretos + `event_id`/`event_type`). Cifrar (B) mantiene el secreto en reposo
indefinidamente, acopla un canal de pago al keyring (sin llave el webhook responde 500 y el cuerpo sigue existiendo) y obliga a rotar llaves sobre datos
que nadie consulta. C retiene el problema en el backup.

## Consecuencias
- Bien: un dump/backup/réplica deja de exponer códigos; el webhook no depende del keyring para persistir; el hash permite verificar integridad del cuerpo recibido y correlacionar con el log del proveedor.
- Mal: se pierde el cuerpo histórico (solo queda su hash), así que un diagnóstico fino de "qué mandó exactamente el proveedor" deja de ser posible; el scrub es irreversible y exige dump previo. Revertir en 12 meses si fuera un error implica re-agregar columnas y empezar a acumular cuerpos nuevos — lo borrado no se recupera salvo por el dump.
- Orden de deploy: `0017` (expand + scrub) antes del código nuevo; `0018` (drop de columnas) solo después. Un `0018` adelantado rompe el webhook viejo con 42703 ⇒ 500 ⇒ reintento del proveedor.

## Confirmación
Fitness function: test centinela (AC-CENT-1/2/3 de `specs/secretos-en-reposo/spec.md`) que barre todas las columnas `text`/`json`/`jsonb` y los logs tras procesar un webhook con un código único; más `SELECT count(*) FROM webhook_events WHERE raw_body IS NOT NULL` = 0 hasta que `0018` dropee las columnas.
