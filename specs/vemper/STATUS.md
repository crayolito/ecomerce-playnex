# STATUS — Vemper (2026-12-03)

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | OK — baseline + vecinos + blast radius + **NV-1…NV-7** |
| `spec.md` | Escrito — **aprobación DEV PENDIENTE** |
| `design.md` | Escrito — **aprobación DEV PENDIENTE** |
| `tasks.md` | Escrito — apply **BLOQUEADO** por NV y por gate |
| Código / migración `0008` | **No empezado** (fuera de esta sesión) |
| `sdd-gate approve specs/vemper` | **NO sellado** |
| Aprobación DEV | **PENDIENTE** |

Modo: **specs-only**. Sin código, sin `package.json`, sin `schema.sql`, sin `.cursor/`, sin Dokploy, sin servidor.

---

## Decisiones registradas (no reabrir sin enmienda)

- API **v2** únicamente; precios en **USD**; saldo prepago `GET /balance`.
- Sync 10–15 min al espejo `provider_variants`/`provider_sync_runs`, **advisory lock** de un solo vuelo; **nunca publica** (`is_enabled` lo decide el admin).
- Sin webhooks de stock: solo `order.completed`/`order.failed`.
- Idempotencia `order_id = <order_item_id>-<attempt_no>`; **nunca** segunda orden con la primera `processing`/`unknown`.
- Webhook: body crudo + `timingSafeEqual`; `event_id = <order_id>:<status>`; solo dispara y luego `GET /orders/:id`.
- `timeout`/`5xx`/`429` → reintento (misma clave); `400` → `fulfillment_failed` + alerta + chat. Reintento automático al recuperar saldo; **sin botón manual**.
- Errores de negocio 400 uniformes: no parsear texto; no reenviar texto del proveedor.
- Proveedor invisible; imágenes re-subidas a Cloudinary (`public_id` únicamente).
- **Migración `0008` aditiva**: `price_mode`/`commission_pct`/`list_price` quedan **legado**.
- Diferidos: 3 con motivo/dueño/disparador.

---

## Migración `0008` — reconciliación con Catálogo `0003`

| Acción | Detalle |
|---|---|
| `DROP` + `ADD ck_variant_provider_link` | Exige solo el vínculo `provider_variant_id`↔`fulfillment_type`; sin `price_mode` |
| `DROP ck_variant_commission_needs_cost` | El costo lo exige el resolver de Catálogo para slots derivados |
| `price_mode` / `commission_pct` / `list_price` | **LEGADO** — sin DROP; no se leen para precio; `list_price=0` inerte en variantes nuevas |
| `provider_variants.image_public_id`/`image_hash` | Imagen propia en Cloudinary |
| `store_settings.provider_balance_last_usd`/`_alerted`/`_alerted_at` | Alerta de saldo con dedup |
| `CREATE OR REPLACE VIEW v_variant_availability` | Oculta proveedor cuando el saldo está bajo |
| `purge_provider_requests(max_rows)` | Retención 90 días por lotes |
| `down` | No destructivo; checks con `NOT VALID` |

> `0003` puede aplicarse antes o después de `0008` sin conflicto.

---

## Preguntas abiertas

### NO VERIFICADO (bloquean unidades)

| ID | Dato | Bloquea | Estado |
|---|---|---|---|
| **NV-1** | `external_order_id` vs nuestro `order_id` | U5, U6 | **ABIERTA** |
| **NV-2** | payload real de create-order | U5 | **ABIERTA** |
| **NV-3** | rate limit de `GET /orders/:id` | U6 | **ABIERTA** |
| **NV-4** | campo por producto vs `input_schema` | U4 | **ABIERTA** |
| **NV-5** | header/nombre de auth | U2 (integración) | **ABIERTA** |
| **NV-6** | esquema/header de firma del webhook | U6 | **ABIERTA** |
| **NV-7** | payload de `order.completed`/`order.failed` | U6 | **ABIERTA** |

Todas se resuelven en **U0** con llamadas de **solo lectura** que ejecuta el usuario. Ninguna se asume.

### Decisión de producto a validar

| ID | Pregunta | Propuesta actual |
|---|---|---|
| **Q-V1** | Con `balance` NULL (sync nunca corrió) o umbral NULL, ¿ocultar o mostrar? | **Mostrar** (fail-open de catálogo) + alerta `unknown`. Si el DEV prefiere fail-closed, cambia la vista y el AC-V26. |

---

## Tabla cruzada con vecinos

| Tema | Vemper | Vecino | Reconciliación |
|---|---|---|---|
| Precio | Derivado por Catálogo; nunca almacenado | Catálogo `0003` | Allowlist de `0003` rechaza `provider_*`/`commission`; linking es superficie aparte. **RECONCILIAR** |
| Disponibilidad | `v_variant_availability` con saldo bajo | Catálogo consume la vista | **RECONCILIAR** que Catálogo use la misma vista |
| FX | Consume `exchange_rates` vía resolver | Catálogo `0003` | Sin cambio de contrato |
| FX congelado | No aplica (costo USD del espejo) | Checkout `0004` (`fx_rate_to_bob`) | Sin acoplamiento directo |
| Pago | No cobra | Pagos `0005` (`order.paid`) | Fuera de scope |
| Release | Consume `order.release` para entregar | Antifraude `0006` | Vemper entrega el ítem; transición de pedido en Entrega |
| Puerto | `ProviderFulfillmentPort` propuesto | Entrega/Chat `0007` (solo `explore.md`) | **RECONCILIAR** antes de apply |
| Migraciones | `0008` | `0003` Catálogo → `0004` Checkout → `0005` Pagos → `0006` Antifraude → `0007` Entrega → `0008` Vemper | Orden confirmado |

---

## Flujo (plan)

```mermaid
flowchart TB
  subgraph sync [Sync 10-15 min]
    V[Vemper GET /products + /balance] --> M[(provider_variants + sync_runs)]
    M --> C[cost a product_variants vinculadas]
    M --> A[alerta saldo bajo + ocultar]
  end
  subgraph admin [Admin]
    L[linking variante] --> S[slots derivados + is_enabled]
  end
  subgraph fulfill [Fulfillment]
    P[order.release / ítem pagado] --> CO[create-provider-order]
    CO -->|idempotency_key| PO[(provider_orders)]
    PO -->|processing/unknown| T[vemper-tick: GET /orders/:id]
    W[webhook firmado] --> T
    T -->|completed| D[(deliveries cifrada)]
    T -->|400| F[failed + alerta + chat]
  end
```

---

## Diferidos (3 / máximo 3)

| # | Ítem | Motivo | Dueño | Disparador |
|---|---|---|---|---|
| 1 | Cron Dokploy `vemper-sync`/`vemper-tick` | No se ejecuta nada en el servidor en specs | ops/deploy | Go-live |
| 2 | Reembolso automático en `fulfillment_failed` | Resolución por chat según hecho cerrado | Pagos `0005` | Primer `400` real |
| 3 | Purga de imágenes huérfanas en Cloudinary | Requiere job de assets fuera de TX | Vemper ops/Catálogo | Primer `missing_since` con imagen |

---

## Qué falta

1. DEV revisa y aprueba `spec.md` + `design.md`.
2. Ejecutar **U0** (verificación solo lectura) y cerrar NV-1…NV-7.
3. Reconciliar con `0007` (puerto) y Catálogo `0003` (allowlist + vista).
4. Sellamiento del gate por el DEV: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/vemper` — **no lo sella el agente**.
5. Apply en sesión nueva, por unidades, respetando bloqueos.

---

## Commit de esta carpeta

- Pathspec: `specs/vemper/` únicamente.
- Autor: identidad git local del DEV (`CrayolitoBC <jsahonero@bancosol.com.bo>`).
- **Sin** `Co-authored-by` ni atribución IA/Cursor/agente.
- **Sin** `--no-verify`.
- `schema.sql` y `notes.md` están modificados en el worktree por otra sesión: **no** se incluyen en este commit.

---

## Reglas y skills usadas

**Reglas:** `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc` (sin `mem_*` por pedido).

**Skills / refs:** `database` (schema/notes), `jobs-scheduling`, `error-contract`, `mutation-testing`, `test-infra` (señal), `security`, `data-safety` (retención), `nextjs-reference` (rol por archivo).

**Agentes:** artefactos escritos en línea por el orquestador; gate sin sellar; sin apply.

---

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**

📚 Referencias: [specs/vemper/explore.md, spec.md, design.md, tasks.md, schema.sql, specs/catalogo, specs/pagos, specs/antifraude, specs/acceso, specs/checkout, jobs-scheduling, error-contract, mutation-testing]
