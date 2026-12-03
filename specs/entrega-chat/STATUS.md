# STATUS — Entrega + Chat (2026-12-03)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | Escrito — evidencia de repo (schema, migraciones, front, infra) |
| `spec.md` | Escrito — **aprobación DEV PENDIENTE** |
| `design.md` | Escrito — **aprobación DEV PENDIENTE** |
| `tasks.md` | Escrito (apply bloqueado hasta aprobaciones + gate) |
| Código / migración `0007` | **No empezado** (fuera de esta sesión SOLO SPECS) |
| `sdd-gate approve specs/entrega-chat` | **NO sellado** |

Propose: embebido en `design.md` §1 (opción A + tick dedicado).

---

## Decisiones registradas (no reabrir sin enmienda)

- **Tick DEDICADO** `POST /api/internal/jobs/fulfillment-tick`. Motivo: Antifraude fija que su tick no consume `fulfillment`; Pagos fija que su tick no consume `post_payment`; presupuesto y modo de fallo distintos (llamadas a proveedor, descifrado). Bearer `CRON_SECRET` timing-safe + advisory lock propio.
- **`order.release` duplicado = no-op por ítem.** No se apoya solo en `uq_jobs_dedup` (solo cubre `pending|processing`): lock de pedido + *claim* guardado por estado + `UNIQUE (order_item_id) WHERE status='delivered'`.
- **Chat sobre pedido `completed`:** `order_issue` y `general` permitidos; `manual_request` rechazado (ya no hay ítem `awaiting_manual`).
- **Stock `reserved` en rechazo antifraude:** lo libera `releaseStockForOrder` (dueño Checkout) en la TX de `paid→cancelled`; Entrega **no** recibe release en un rechazo y un release espurio sobre `cancelled` es no-op + audit. El fallo propio de `own_stock` **no** libera unidades (evita revender stock ilegible): quedan `reserved` para la TTL de Checkout + alerta.
- **Polling 5 s, no SSE.** 30 chats abiertos ≈ 12–18 queries/s con índice y `LIMIT 50`; SSE añade conexiones persistentes + heartbeat + bus de broadcast y compite por el event loop de 2 vCPU con checkout. Backoff a 30 s con pestaña oculta; stop al cerrar. Revisar con ADR si > ~200 concurrentes o segunda réplica.
- **`own_stock`:** una sola `delivery` por ítem con `quantity` unidades; descifrado/cifrado **local** (AES-GCM), no API externa en TX. Faltante o blob corrupto → `failed` tipado, sin entrega parcial.
- **`provider_*`:** `ProviderFulfillmentPort` definido aquí; implementación real = fase Vemper. Sin implementación activa → `failed(PROVIDER_PORT_UNAVAILABLE)` + alerta; **jamás** se finge entrega. Llamada **fuera** de TX; idempotencia por `provider_orders.idempotency_key`.
- **Estados:** Pagos dueño de `paid`; Entrega dueña de `fulfilling` y `completed`. `completed` solo si todos los ítems ∈ `delivered|cancelled` y hay ≥1 `delivered`. `needs_attention` monótono (Entrega solo eleva; nunca baja).
- **Entrega manual:** `delivered_by` desde sesión (admin), nunca del body; `audit_log` sin contenido; rate limit.
- **Alerta `awaiting_manual`:** 15–30 min configurable (`manual_fulfillment_alert_minutes`, default 20); señal derivada en admin + `audit_log` dedup 6 h; **no** toca `needs_attention`.
- **Chat:** solo texto; lo abre el cliente; temas `manual_request|order_issue|general`; invitado por token (hash en BD, reusa `hashOpaqueToken`); una `general` abierta por usuario; auto-cierre por inactividad; `kind='credential'` reservado y hoy texto plano.
- **Reembolsos:** el chat solo **solicita** vía `PaymentRefundPort` (sin montos, sin lógica de dinero); Pagos resuelve y escribe `refunds.conversation_id`. Invitado ⇒ `original_method` manual (decisión cerrada).
- **Fallos de entrega:** estado en `order_items.fulfillment_status='failed'` + `failure_reason` + `needs_attention`; vista admin propia. Separado de `fraud_decisions` y de la señal de Pagos.
- **Migración `0007`:** **sí hace falta, pero es chica y aditiva** (3 columnas de settings, 5 índices, `purge_expired_chat`, grants). No crea tablas de entrega/chat: ya existen en `0001`.

---

## Contratos con otras fases

| Fase | Contrato | Estado |
|---|---|---|
| **Antifraude** | Emite `fulfillment/order.release` (`{orderId,paymentId,releasedAt,via}`, dedup `order.release:<orderId>`); Entrega = único consumidor. Rechazo: `releaseStockForOrder` (Checkout) en la TX | Adoptado; no se edita |
| **Pagos** | Dueño de `paid`; servicio de reembolso recibe `conversationId` y decide monto/destino; escribe `refunds` | Puerto `PaymentRefundPort` |
| **Checkout** | Reserva `own_stock` (`reserved`+`reserved_until`), emite token de pedido, TTL de reserva | Dependencia de orden `0004` |
| **Catálogo** | Deja `stock_units.payload_enc` cifrado; shape del JSON no especificado | **NO VERIFICADO** |
| **Acceso** | `getSession`, `hashOpaqueToken`/`verifyOpaqueToken`, rate limit, error-contract | Reutilizado tal cual |

---

## Reconciliaciones (sin editar otros specs)

| Spec | Situación | Resolución de esta fase |
|---|---|---|
| `specs/pagos/` | `Q-GUEST-REFUND` **ABIERTA** (invitado bloqueado en su design) vs decisión cerrada del DEV | Esta fase fija **invitado ⇒ `original_method` manual**. Pagos debe alinear su servicio |
| `specs/checkout/` | `design.md` menciona “unique order_issue open” | `0007` usa `CREATE UNIQUE INDEX IF NOT EXISTS` y verifica en apply (P2) |
| `specs/antifraude/` | Cola admin no mezcla `fulfillment_status=failed` ni `needs_attention` | Entrega tiene su vista propia; no toca `fraud_decisions` |
| `sdd.paths.json` | Faltan señales de `features/entrega|chat` | Agregar en apply (P9); el gate igual se dispara por `db/migrations/**` y `**/app/api/v*/**` |

---

## Preguntas abiertas / NO VERIFICADO

| ID | Pregunta | Estado | Impacto |
|---|---|---|---|
| `Q-KEYRING-KEY-SOURCE` | Origen runtime de la clave AES-256 de 32 bytes. `.env.example` documenta `PLAYNEX_DATA_KEYRING` como **blob**; `scripts/keyring-blob.mjs` exige una clave externa y **ningún módulo de `src/` la carga/deriva** | **NO VERIFICADO** | Bloquea descifrado real de `payload_enc`; sin clave → fallo tipado + alerta (no se finge) |
| `Q-STOCK-PAYLOAD-SHAPE` | Estructura JSON de `stock_units.payload_enc` | **NO VERIFICADO** | Entrega hace passthrough; no interpreta |
| `Q-VEMPER-FULFILLMENT-API` | Endpoints/payloads/estados de Vemper | **NO VERIFICADO** | Solo puerto; sin adapter |
| `Q-PROVIDER-SETTLEMENT` | Pago al proveedor y reintento definitivo | **NO VERIFICADO** | Política de reintento documentada; conciliación fuera |
| `Q-CHECKOUT-ORDER-ISSUE-INDEX` | Si `0004` crea el índice de `order_issue` | **NO VERIFICADO** | `IF NOT EXISTS` + verificación en apply |

Ninguna bloquea la aprobación de **specs**; P6/P8 sí bloquean partes del **apply**.

---

## Diferidos (3 / máximo 3)

| # | Ítem | Fase dueña | Disparador |
|---|---|---|---|
| 1 | Implementación real de `ProviderFulfillmentPort` (Vemper) | Vemper | Credenciales + API verificada |
| 2 | Cron Dokploy que dispara `fulfillment-tick` | ops/deploy | Go-live del cron (ruta + secreto son Must) |
| 3 | Cifrado en reposo de `messages.kind='credential'` | Chat post-launch | Revisión de seguridad post-lanzamiento |

---

## Qué falta aprobar

1. DEV revisa y aprueba **`spec.md`**.
2. DEV revisa y aprueba **`design.md`**.
3. Tras OK: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/entrega-chat` (lo sella el DEV).
4. Apply en **sesión nueva** siguiendo `tasks.md` (no en este chat).
5. Resolver `Q-KEYRING-KEY-SOURCE` antes de la unidad 3 y `Q-VEMPER-FULFILLMENT-API` antes de la unidad 6.

---

## Commit de esta carpeta

- Pathspec: `specs/entrega-chat/` **únicamente**.
- Autor: identidad git local del DEV (`user.name` / `user.email`).
- Sin `Co-authored-by` ni atribución a IA/Cursor/agente.
- Sin `--no-verify`.
- Verificación: `git log -1 --format=%B | grep -i co-authored` debe salir vacío.

---

## Reglas y skills usadas en esta sesión

**Reglas:** `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc` (referencia ciclo), `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc` (sin `mem_*` por pedido).

**Skills / refs:** `database` (schema/migraciones), `jobs-scheduling.md`, `data-safety` (señal), `error-contract`, `mutation-testing`, `test-infra` (señal), `nextjs-reference` (rol por archivo), `frontend-layers.mdc`.

**Agentes:** escritura de artefactos en línea por el orquestador; gate sin sellar; sin apply.

---

## Siguiente paso

1. DEV lee `explore → spec → design → tasks`.
2. Aprueba o enmienda.
3. Sella el gate (humano).
4. Abre sesión SDD fresca para `sdd-apply` por unidades.
