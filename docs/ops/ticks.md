# Ticks — tabla derivada del registro

> **Derivado — editar `src/lib/ops/tick-registry.ts`, no este archivo.**
> Fuente única: `TICK_REGISTRY` (dato tipado, sin I/O). Este documento, la config
> del scheduler (`scripts/ops-tick-config.mjs`) y los tests de integridad leen el
> mismo registro; si un valor aparece acá y no en el registro, es drift.
> Verificación: `npm run test:ops` (drift doc ↔ registro ⇒ rojo).

## Ticks activos (8)

| id | ruta | dueño | cadencia | timeout / budget | lote | lock | onOverlap | failurePolicy |
|---|---|---|---|---|---|---|---|---|
| `chat-auto-close-tick` | `POST /api/internal/jobs/chat-auto-close-tick` | ops | 60 min (`dev-approved`) | 30 s / 25 s | `chat.general_auto_close` ≤ 200 (`CHAT_AUTO_CLOSE_BATCH_LIMIT`) | `4249501` (handler) | `200 skipped:locked` | `ok:[200]` · reintento en la cadencia siguiente · no reintenta `401/403` · alerta a los 2 misses |
| `email-tick` | `POST /api/internal/jobs/email-tick` | checkout | 15 min (`dev-approved`) | 30 s / 30 s | `refund_state` ≤ 10 (`REFUND_EMAIL_TICK_LIMIT`) + `pedido.manual_pendiente` ≤ 10 + `pedido.automatico_listo` ≤ 10 (`ORDER_EMAIL_TICK_LIMIT`), todos sobre un claim compartido ≤ 10 | `4247001` (handler) | `200 skipped:locked` | `ok:[200]` · reintento en la cadencia siguiente · no reintenta `401/403` · alerta a los 2 misses |
| `fraud-tick` | `POST /api/internal/jobs/fraud-tick` | antifraud | 2 min (`dev-approved`) | 30 s / 30 s | `claim` ≤ 20 (`FRAUD_TICK_LIMIT`) | `4242001` (worker) | `200 skipped:locked` | `ok:[200]` · reintento en la cadencia siguiente · no reintenta `401/403` · alerta a los 2 misses |
| `fulfillment-tick` | `POST /api/internal/jobs/fulfillment-tick` | entrega | 2 min (`dev-approved`) | 30 s / 25 s | `order.release` ≤ 5 (`FULFILLMENT_TICK_LIMIT`) | `4245001` (worker) | `200 skipped:locked` | `ok:[200]` · reintento en la cadencia siguiente · no reintenta `401/403` · alerta a los 2 misses |
| `pagos-tick` | `POST /api/cron/pagos-tick` | pagos | 5 min (`dev-approved`) | 30 s / 30 s | `order.expire` ≤ 20 (`EXPIRE_SWEEP_LIMIT`) + `binance.poll` ≤ 20 | `4248001` (handler) | `200 skipped:locked` | `ok:[200]` · reintento en la cadencia siguiente · no reintenta `401/403` · alerta a los 2 misses |
| `purge-tick` | `POST /api/internal/jobs/purge-tick` | ops | 1440 min — 1/día (`dev-approved`) | 30 s / 30 s | `batchMode: retention-window` (sin lote de filas) | `4249001` (handler) | `200 skipped:locked` | `ok:[200]` · reintento en la cadencia siguiente · no reintenta `401/403` · alerta a los 2 misses |
| `provider-sync` | `POST /api/internal/jobs/provider-sync` | proveedores | 15 min (`dev-approved`) | 30 s / 25 s | `sync` = 1 corrida por proveedor | `hashtext('<provider>:sync')` (worker, por proveedor) | `200 skipped` (`in_progress`) | `ok:[200]` · reintento en la cadencia siguiente · no reintenta `401/403` · alerta a los 2 misses |
| `provider-tick` | `POST /api/internal/jobs/provider-tick` | proveedores | 1 min (`dev-approved`) | 30 s / 25 s | `retry` ≤ 50 (`RETRY_BATCH_LIMIT`) + `expire` ≤ 100 + `purge` ≤ 5000 | `hashtext('<provider>:tick')` (worker, por proveedor) | `200 skipped:locked` | `ok:[200]` · reintento en la cadencia siguiente · no reintenta `401/403` · alerta a los 2 misses |

`queryBudget`: 20 consultas por corrida en los 4 ticks de drenaje restantes; `bounded-by-batch`
en los 2 de proveedores, en `email-tick` (el conteo crece con el lote reclamado —hasta 10
jobs del outbox— nunca con el backlog) y en `chat-auto-close-tick` (1 UPDATE acotado +
1 audit por conversación cerrada, hasta 200 por corrida).

`email-tick` es un **dispatcher por `type`**: reclama una sola vez la cola `email` con
`FOR UPDATE SKIP LOCKED` y despacha cada job a su handler (`pagos.refund_state`,
`pedido.manual_pendiente`, `pedido.automatico_listo`, `seguridad.payment_config_changed`).
Un `type` que ningún handler conoce
se marca `dead` con razón, no se reintenta. Lock, claim y purga de tokens vencidos son
compartidos: agregar un tipo de correo no agrega un lock nuevo.

## Ticks reservados (0)

Hoy no hay ranuras `reserved`: las 2 de proveedores pasaron a `active` (D-11) y las
5 funciones SQL de retención corren dentro de `purge-tick` (D-10):
`purge_expired_sessions`, `purge_expired_user_tokens`, `purge_refund_guest_contact`,
`purge_webhook_events` y `purge_expired_auth_attempts` (ver `src/lib/db/purge.ts`). El tipo
`ReservedTick` se conserva; una entrada `reserved` con ruta o invocador es drift.

## Fan-out por proveedor

Las 2 rutas de proveedores aceptan `?provider=<name>` (default `zonamovie`,
regex `^[a-z][a-z0-9_]{1,31}$`, validado contra `provider_accounts`; desconocido
⇒ `422 VALIDATION_ERROR`). El scheduler crea **un job por proveedor habilitado**
(`provider_accounts.enabled = true`) con la línea base + `?provider=<name>`; el
registro declara **una** entrada por ruta y no conoce la lista. Un proveedor
habilitado sin job se detecta por el heartbeat (`docs/ops/heartbeat.md`).

## Heartbeat (resumen)

| tick | fuente | señales | silencio máximo |
|---|---|---|---|
| `chat-auto-close-tick` | — | — (sólo señal A: una línea `tick.finished` por corrida) | 120 min |
| `email-tick` | `jobs` | `email` | 30 min |
| `fraud-tick` | `jobs` | `post_payment`, `fraud` | 4 min |
| `fulfillment-tick` | `jobs` | `fulfillment` | 4 min |
| `pagos-tick` | `jobs` | `checkout` | 10 min |
| `purge-tick` | — | — (sólo señal A: una línea `tick.finished` por corrida) | 2880 min |
| `provider-sync` | `provider_sync_runs` | `last-ok-age`, `consecutive-failures` | 30 min |
| `provider-tick` | `provider_orders` | `backlog-age`, `requires-action` | 2 min |

Consultas y umbrales completos: `docs/ops/heartbeat.md`.
