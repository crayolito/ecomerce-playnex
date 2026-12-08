# Tasks — Vemper (fulfillment automático)

> Feature: `vemper` · Fecha: 2026-12-03 · Migración **`0008_vemper.sql`** (aditiva)
> Fuentes: `specs/vemper/spec.md` + `specs/vemper/design.md`
> **Aprobación DEV: PENDIENTE** · **Gate: sin sellar** · **Apply: NO iniciado**
> Regla: una unidad por sesión/PR cuando toque camino crítico. Ninguna unidad arranca sin cumplir su precondición.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

---

## Bloqueos por NO VERIFICADO

| ID | Se necesita para | Unidad bloqueada |
|---|---|---|
| **NV-1** `external_order_id` vs `order_id` | crear/consultar orden | **U5, U6** |
| **NV-2** payload real de create-order | crear orden | **U5** |
| **NV-3** rate limit de `GET /orders/:id` | sondeo/backoff | **U6** (ajuste fino; U2 deja el hook) |
| **NV-4** campo por producto vs `input_schema` | linking/field mapping | **U4** |
| **NV-5** header/nombre de auth | cliente HTTP real | **U2** (integración; el contrato se puede escribir) |
| **NV-6** esquema/header de firma | webhook | **U6** |
| **NV-7** payload de `order.completed`/`order.failed` | `event_id`/reconcile | **U6** |

> U0 resuelve estos puntos con llamadas de **solo lectura** ejecutadas por el usuario. Mientras un NV siga abierto, su unidad queda **BLOQUEADA**; no se implementa con un valor inventado.

---

## U0 — Verificación previa (solo lectura)

**Precondición:** credenciales de Vemper en un entorno controlado por el usuario.
**Entregable:** nota de verificación anexada a `STATUS.md` (§Preguntas abiertas) con evidencia (request/response redactado).

| # | Acción |
|---|---|
| 0.1 | `GET /balance` — confirmar forma y campo del saldo. |
| 0.2 | `GET /products` — confirmar `price_id`, `product_id`, `name`, `cost`, `stock`, `image`, `additional_fields_required`. |
| 0.3 | Confirmar el header/método de auth (**NV-5**). |
| 0.4 | Crear una orden de prueba mínima o revisar doc del payload (**NV-2**) y qué devuelve como id (**NV-1**). |
| 0.5 | `GET /orders/:id` — confirmar el identificador aceptado (**NV-1**) y observar headers de rate limit (**NV-3**). |
| 0.6 | Confirmar el esquema de firma del webhook (**NV-6**) y el payload de eventos (**NV-7**). |
| 0.7 | Confirmar el campo que pide cada producto de recarga (**NV-4**). |

**Criterio de cierre:** cada NV pasa a "VERIFICADO (fecha, evidencia)" en `STATUS.md`. Ningún supuesto se marca como cierto sin evidencia.

---

## U1 — Migración `0008_vemper.sql`

**Precondición:** ninguna (no depende de NV).
**Archivos:** `db/migrations/0008_vemper.sql`.
**AC:** AC-V29, AC-V30, AC-V31.

| # | Tarea |
|---|---|
| 1.1 | Escribir `-- migrate:up` con el DDL de `design.md` §2.2 (checks, columnas, vista, función de purga, grants). |
| 1.2 | Escribir `-- migrate:down` (vista original, drop función/columnas, checks `NOT VALID`). |
| 1.3 | Verificar en `playnex_test`: aplicar `0001`+`0002`+`0003`+`0008`; luego `down`; luego `up` otra vez. |
| 1.4 | Caso borde: variante `provider_code` con `provider_variant_id` y `price_mode='fixed'` debe **pasar** el CHECK nuevo. |
| 1.5 | Verificar que `price_mode`/`commission_pct`/`list_price` siguen existiendo y NOT NULL donde corresponde. |
| 1.6 | No tocar `schema.sql` canónico (regeneración = chore fuera de esta fase). |

**No mutation** (DDL); sí test de aplicación/rollback.

---

## U2 — Cliente HTTP Vemper + observabilidad de llamadas

**Precondición:** NV-5 puede quedar abierto para el contrato; la integración real se bloquea hasta resolverlo.
**Archivos:** `src/features/vemper/ports/vemper-client.ts`, `adapters/http-vemper-client.ts`, `domain/error-classification.ts`, `data/provider-requests.ts`.
**AC:** AC-V1, AC-V2, AC-V3, AC-V4.

| # | Tarea |
|---|---|
| 2.1 | Definir `VemperClient` y `VemperCall` (design §4.2) sin `any`. |
| 2.2 | Implementar timeouts (conexión/total) desde env; abortar con `AbortController`. |
| 2.3 | Clasificación pura: `400`→business, `429`→rate_limited, `5xx`→transient, `401/403`→config, timeout→timeout. |
| 2.4 | Reintentos con backoff + jitter solo en `rate_limited`/`transient`/`timeout`. |
| 2.5 | Registrar cada intento en `provider_requests` (sin secretos ni bodies sensibles). |
| 2.6 | Tests unitarios de clasificación + **mutation** (`error-classification.ts`). |
| 2.7 | Test: `400` **no** se reintenta; `429` respeta `Retry-After`. |

**Mutation obligatorio:** `src/features/vemper/domain/error-classification.ts`.

---

## U3 — Sync de catálogo, espejo, imágenes, saldo y retención

**Precondición:** U1 aplicada en test; U2 con contrato estable.
**Archivos:** `application/sync-catalog.ts`, `application/raise-alerts.ts`, `application/purge-provider-requests.ts`, `ports/cloudinary-port.ts`, `adapters/cloudinary-uploader.ts`, `data/{provider-variants,sync-runs,settings}.ts`, `src/app/api/internal/jobs/vemper-sync/route.ts`.
**AC:** AC-V5 … AC-V10, AC-V26, AC-V28.

| # | Tarea |
|---|---|
| 3.1 | Endpoint protegido con `CRON_SECRET` + `timingSafeEqual`; 404/503 si falta. |
| 3.2 | Advisory lock `pg_try_advisory_lock(hashtext('vemper:sync'))` con liberación en `finally`. |
| 3.3 | Leer `/balance` + `/products` fuera de TX; upsert por lote en TX corta. |
| 3.4 | Marcar `missing_since` sin borrar; **nunca** tocar `is_enabled` ni `products.status`. |
| 3.5 | Descargar imagen (HTTPS, host allowlist, `image/*`, ≤5 MB) y subir a Cloudinary; persistir `image_public_id` + `image_hash`. |
| 3.6 | Propagar `cost_amount`/`cost_currency='USD'` a variantes vinculadas (nunca el precio). |
| 3.7 | Transición de saldo: `provider_balance_last_usd`, dedup con `provider_low_balance_alerted`. `v_variant_availability` **fail-closed**: oculta si balance/umbral NULL o último sync `ok` > 45 min (3 intervalos). |
| 3.8 | `provider_sync_runs` con `status`, `items_seen/changed`, `balance`, `error` redactado. |
| 3.9 | `purge_provider_requests(5000)` una vez al día. |
| 3.10 | Test de concurrencia: dos invocaciones → una ejecuta. Test invariante: `is_enabled` sin cambios. |

**Mutation/invariante:** single-flight y "nunca publica" (tests de propiedad; mutation opcional en el guard si se aísla en función pura).

---

## U4 — Linking admin de variantes (**BLOQUEADA por NV-4**)

**Precondición:** NV-4 verificado; U1 + U3 aplicadas.
**Archivos:** `application/link-provider-variant.ts`, `data/provider-variants.ts`, UI `src/features/vemper/components/*` + `src/app/(admin)/admin/proveedores/**`.
**AC:** AC-V11 … AC-V14.

| # | Tarea |
|---|---|
| 4.1 | Server Action/Route Handler con `getSession()` + `role==='admin'`. |
| 4.2 | Rate limit + allowlist estricta de campos. |
| 4.3 | Validar `provider_variants` activo y sin `missing_since`. |
| 4.4 | Escribir slots derivados + margen; `price_mode='commission'` (legado), `list_price=0`, `commission_pct=NULL`, `cost` desde el espejo. |
| 4.5 | `is_enabled=false` por defecto; habilitación explícita del admin. |
| 4.6 | `audit_log` `variant.provider_link` con before/after sin secretos. |
| 4.7 | Test BFLA: customer/reseller → `FORBIDDEN`; sin sesión → `UNAUTHENTICATED`. |
| 4.8 | Test: el monto derivado **no** se persiste; ninguna columna de precio cambia por linking. |
| 4.9 | `input_schema` mapeado a las keys verificadas en NV-4. |

---

## U5 — Ejecutar intent de proveedor (**BLOQUEADA por NV-1, NV-2**)

**Precondición:** U1 + U2 + U3; NV-1 y NV-2 verificados. **Entrega `0007` ya inserta el intent** `provider_orders(pending)` en su TX-Release; esta unidad lo ejecuta, no lo crea.
**Archivos:** `application/create-provider-order.ts`, `ports/provider-fulfillment-port.ts`, `domain/order-lifecycle.ts`, `data/provider-orders.ts`.
**AC:** AC-V15 … AC-V20.

| # | Tarea |
|---|---|
| 5.1 | Función pura que valida el intent (`status='pending'`) y que no haya otra orden viva; `attempt_no`/`idempotency_key` vienen de Entrega (no se recalculan). |
| 5.2 | Usar la `idempotency_key` del intent (formato `<order_item_id>-<attempt_no>`); nunca generar una nueva. |
| 5.3 | No llamar al proveedor si hay otra orden `processing|completed|unknown`; el `UNIQUE(provider,idempotency_key)` es la red final (no se INSERTa un segundo intent). |
| 5.4 | Chequeo previo de saldo conocido; si bajo → dejar `pending` + `next_retry_at` + alerta, sin llamar al proveedor. |
| 5.5 | Llamada HTTP fuera de TX; persistir outcome en TX corta con `request/response_payload` y `correlation_id` (UPDATE del intent). |
| 5.6 | `delivered` → invocar `completeProviderDelivery(...)` de Entrega (ella escribe `deliveries` cifrada + `order_item.fulfillment_status='delivered'` + estado del pedido). |
| 5.7 | `failed` (400) → `failed` + alerta + resolución por chat; sin texto del proveedor. |
| 5.8 | Tests de concurrencia (dos workers, mismo intent), reintento con misma clave, y `attempt_no` solo tras `failed` definitivo. |
| 5.9 | **Mutation** sobre `order-lifecycle.ts` y el guard de no-doble-compra. |

**Mutation obligatorio:** idempotencia/no doble compra.

---

## U6 — Webhook + sondeo (**BLOQUEADA por NV-1, NV-3, NV-6, NV-7**)

**Precondición:** U5 operativa; NV-1, NV-3, NV-6, NV-7 verificados. Opera sobre los intents `provider_orders` que **Entrega** dejó en `pending`.
**Archivos:** `domain/signature.ts`, `application/handle-webhook.ts`, `application/reconcile-provider-order.ts`, `application/retry-pending-orders.ts`, `src/app/api/webhooks/vemper/route.ts`, `src/app/api/internal/jobs/vemper-tick/route.ts`, `data/{webhook-events,provider-orders}.ts`.
**AC:** AC-V21 … AC-V25.

| # | Tarea |
|---|---|
| 6.1 | Leer body crudo; verificar firma con `timingSafeEqual` (longitud primero). |
| 6.2 | Inválida → 401 RFC 9457, log de seguridad, **sin** insert. |
| 6.3 | Válida → insert idempotente `event_id='<order_id>:<status>'` con `ON CONFLICT DO NOTHING`. |
| 6.4 | `reconcile`: `GET /orders/:id` **antes** de decidir; nunca confiar en el body. |
| 6.5 | Tick protegido con `CRON_SECRET` + advisory lock distinto; lote ≤50 `FOR UPDATE SKIP LOCKED`. |
| 6.6 | Backoff 1m→120m + jitter; `unknown` > 24 h → alerta y fin de sondeo automático. |
| 6.7 | `completed` → invocar `completeProviderDelivery` de Entrega (escribe `deliveries` + estado del pedido); `uq_deliveries_one_delivered` impide doble. |
| 6.8 | Tests: firma válida/inválida/longitud distinta; webhook duplicado no reprocesa; timeout→`unknown` no habilita nueva orden. |
| 6.9 | **Mutation** sobre `signature.ts` y `reconcile` (estados desconocidos). |

**Mutation obligatorio:** verificación de firma del webhook y estados desconocidos.

---

## U7 — Alertas, cola admin y observabilidad

**Precondición:** U3 + U5 + U6.
**Archivos:** `application/raise-alerts.ts`, UI admin (cola de fallos, historial de sync), `data/sync-runs.ts`.
**AC:** AC-V26, AC-V27.

| # | Tarea |
|---|---|
| 7.1 | Alerta única por transición de saldo bajo; reset al recuperarse. Test fail-closed: balance NULL / umbral NULL / sync stale → `provider_*` oculto. |
| 7.2 | Alerta única por `provider_order` fallido / máximo de reintentos. |
| 7.3 | Cola admin de fallos con acción "resolver por chat" (sin botón de reintento manual). |
| 7.4 | Historial de `provider_sync_runs` (saldo, ítems, error, fecha). |
| 7.5 | Token-only en UI; sin mostrar nombre/ids del proveedor al cliente. |
| 7.6 | Test: no hay N alertas por N corridas (dedup). |

---

## U8 — Cierre: suite, mutation y verificación

**Precondición:** U1–U7 completas en la rama de apply.

| # | Tarea |
|---|---|
| 8.1 | Suite completa en `playnex_test`: migraciones reales, transacción + rollback. |
| 8.2 | Stryker acotado a: `domain/order-lifecycle.ts`, `domain/error-classification.ts`, `domain/signature.ts`, `application/create-provider-order.ts`, `application/reconcile-provider-order.ts`. |
| 8.3 | Segundo eje: concurrencia (intent doble), contrato (error RFC 9457), tiempo (backoff/unknown/45 min stale), invariantes (nunca publica, nunca segunda orden, visibilidad fail-closed). |
| 8.4 | Confirmar cero mocks/stubs en producción; cero `any` para silenciar typecheck. |
| 8.5 | Verificar `provider_requests` sin secretos ni PII. |
| 8.6 | `npm run build` y typecheck verdes. |

---

## Orden sugerido

```
U0 (verificación) ─┬─► U1 ─► U2 ─► U3 ─┬─► U4 (NV-4)
                   │                    ├─► U5 (NV-1/2)
                   │                    └─► U6 (NV-1/3/6/7)
                   └──────────────────────────► U7 ─► U8
```

**No se arranca U4/U5/U6** hasta que su NV esté verificado. U1–U3 pueden avanzar con la verificación en paralelo.

---

## Checklist de cierre de cada unidad

- [ ] AC de la unidad verificados con test ejecutado.
- [ ] Mutation corrida cuando la unidad lo exige (salida + score pegados).
- [ ] Sin secretos en logs/BD; errores RFC 9457.
- [ ] Sin llamadas externas dentro de TX.
- [ ] Sin `any`/casts para silenciar typecheck.
- [ ] `STATUS.md` actualizado (NV resueltos / abiertos).

---

## Aprobación

```
Aprobación DEV: PENDIENTE
Gate: SIN SELLAR
Apply: NO iniciado
```
