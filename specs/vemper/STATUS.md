# STATUS — Proveedores v2 (2026-12-10)

> Carpeta histórica `specs/vemper`; el alcance es **N proveedores** (Vemper + ZonaMovie).
> Base de trabajo: `spec/proveedores` desde `main` `48d0d70` (incluye `docs/proveedores/zonamovie-api.md`).

## Estado del ciclo

| Artefacto | Estado |
|---|---|
| `explore.md` | OK — actualizado a v2 con el código real de `main` (`619561d`) y el contrato de ZonaMovie |
| `spec.md` | Escrito v2 — **aprobación DEV PENDIENTE** |
| `design.md` | Escrito v2 — **aprobación DEV PENDIENTE** |
| `tasks.md` | Escrito v2 — apply **BLOQUEADO** por NV-Z y NV-1…NV-7 |
| Código / migración `0008` | `0008` y el cliente ZonaMovie ya están en `feat/proveedores-apply`; probe de Vemper en `feat/vemper-apply` |
| `sdd-gate approve specs/vemper` | **NO sellado** |
| Aprobación DEV | **PENDIENTE** |

Modo: **specs-only**. Sin código, sin migraciones, sin `package.json`, sin `schema.sql`, sin `.cursor/`, sin Dokploy, sin servidor.

---

## Qué cambió en la v2

La v1 (2026-12-03) se escribió antes de que Entrega `0007`, Pagos `0005` y Admin estuvieran en `main`, y asume un solo proveedor. La v2 corrige contra el código real:

| # | Hallazgo en `main` | Corrección en v2 |
|---|---|---|
| 1 | `ProviderFulfillmentPort` **existe** con `isAvailable()` sin proveedor | Enmiendas A-1/A-2/A-3 en `specs/entrega-chat` (dueño) |
| 2 | `insertProviderIntent` escribe **`'vemper'` a mano** (`src/features/entrega/data/provider-orders.ts:15-17`) | A-2: `provider` sale de `provider_variants.provider` |
| 3 | `completeProviderDelivery` **existe** y ya es idempotente | Se invoca tal cual; no se duplica |
| 4 | `provider_orders`/`provider_requests`/`provider_sync_runs`/`provider_variants` tienen `DEFAULT 'vemper'` | `0008` los elimina |
| 5 | `v_variant_availability` **no** mira saldo ni frescura; el `ELSE` trata cualquier tipo desconocido como proveedor | Vista v2: ramas explícitas, `ELSE false`, `LEFT JOIN provider_accounts` |
| 6 | Saldo/umbral **globales** (`store_settings.provider_low_balance_usd`) | `provider_accounts` (una fila por proveedor) |
| 7 | `/admin/proveedores` es **mock** con `AdminSupplier` inventado | U4 lo toma y retira el mock; Admin ya lo declara fuera de su scope |
| 8 | ZonaMovie: ventana de idempotencia **10 min** y **sin webhooks** | Reconciliar antes de reintentar (`GET /lines` por `notes`) |

---

## Decisiones registradas (no reabrir sin enmienda)

- **Modelo multi-proveedor**: `provider_accounts` con saldo, umbral, alerta, `cost_currency`, `credits_usd_rate`, `sync_interval_minutes`, `stale_after_intervals`, `has_webhooks`, `idempotency_window_seconds`.
- **Ningún proveedor literal en SQL**: `provider` entra por dato (variante → intent → adapter).
- **Costo canónico USD**; créditos se convierten con la tasa del proveedor y el origen queda auditado (`cost_source_amount`/`cost_source_currency`).
- **Fail-closed por proveedor** en la vista: sin fila, `enabled=false`, saldo/umbral NULL, saldo < umbral o sync viejo → oculto.
- **Reconciliar antes de crear** cuando la ventana de idempotencia venció: adjuntar la línea existente, nunca crear a ciegas.
- **ZonaMovie primero**, Vemper después con sus NV cerrados.
- **v1 sólo crea líneas y demos**: renovar y convertir → `specs/proveedores-renovaciones`.
- **`provider_code` basta** para ZonaMovie en v1 (`DECISIÓN DEV D-1`).
- Sin webhooks de stock (ninguno de los dos los tiene).
- Proveedor invisible para el cliente; imágenes re-subidas a Cloudinary (`public_id` únicamente).

---

## Migración `0008` — reservada (no escrita en esta fase)

| Acción | Detalle |
|---|---|
| `CREATE TABLE provider_accounts` | saldo/umbral/tasa/capacidades por proveedor |
| `DROP DEFAULT` | `provider_orders`, `provider_requests`, `provider_sync_runs`, `provider_variants` |
| `provider_variants.cost_source_amount` / `cost_source_currency` | origen del costo en créditos |
| `DROP` + `ADD ck_variant_provider_link` | sin acoplar a `price_mode` |
| `DROP ck_variant_commission_needs_cost` | el costo lo exige el resolver de Catálogo |
| `CREATE OR REPLACE VIEW v_variant_availability` | fail-closed por proveedor, sin literales |
| `purge_provider_requests(max_rows)` | retención 90 días por lotes |
| `down` | no destructivo; checks `NOT VALID`; restaura `DEFAULT 'vemper'` y dropea `provider_accounts` |
| `store_settings.provider_low_balance_usd` | **legado inerte** (`DECISIÓN DEV D-2`) |

> `0003` puede aplicarse antes o después de `0008` sin conflicto. Migraciones presentes hoy en `main`: `0001`–`0007`, `0010`, `0011`, `0013` → **`0008` sigue libre**.

---

## Preguntas abiertas

### ZonaMovie — VERIFICADO (`docs/proveedores/zonamovie-api.md`)

| Dato | Verificado |
|---|---|
| Base / auth | `https://zone593.com:2096/api/v1/public` + `X-API-Key` |
| Saldo | `GET /credits` (créditos) y `GET /me` |
| Catálogo | `GET /plans` (créditos, `bouquets`, `is_trial`) |
| Líneas | `GET /lines` paginado (`per_page` ≤ 200) **con `notes`, sin filtro por notes** |
| Ficha | `GET /lines/{id}` (credenciales, permiso + tope horario) y `?credentials=false` (barato, sin permiso) |
| Crear | `POST /lines` `{"plan_id": N}` + `notes` + `Idempotency-Key` (10 min) |
| Renovar/convertir | existen en la API; **fuera de la v1** |
| Webhooks | **no existen** |

Residual (no bloquea): tope horario exacto de contraseñas, límite por minuto y largo máximo de `notes`.

### Vemper — NO VERIFICADO (`NV-1…NV-7`)

#### U0 — estado al 2026-12-10 (sesión de apply `feat/vemper-apply`)

| Comprobación | Resultado |
|---|---|
| Credenciales en el entorno del probe (`.env.local`) | `VEMPER_API_KEY` **presente** (68 caracteres) · `VEMPER_SECRET_KEY` **presente** (64) · `VEMPER_WEBHOOK_SECRET` **vacía** |
| URL base en el entorno | **FALTA**: no hay `VEMPER_API_BASE_URL` ni `VEMPER_API_URL` |
| URL base en el repo (todas las ramas, docs y specs) | **No aparece** ninguna URL de Vemper |
| Documentación de la API en el repo | **No existe** (`docs/proveedores/` solo tiene `zonamovie-api.md`) |
| `scripts/vemper-probe.mjs` | Escrito y testeado (40 tests). Se ejecuta con `node --env-file=…`; **falla cerrado** sin URL: `probe_sin_config`, cero peticiones |

> El probe **nunca** lee el archivo de entorno (lo carga Node) y nunca imprime la clave ni cabeceras de petición; de las de respuesta solo publica la allowlist de rate limit (`retry-after`, `x-ratelimit-*`), que es el dato de NV-3.

#### Qué falta exactamente por NV

| NV | Dato que falta | Unidad bloqueada |
|---|---|---|
| **NV-1** | Identificador que devuelve create-order y el que acepta `GET /orders/{id}` | U5, U6 |
| **NV-2** | Payload real de create-order (campos obligatorios/opcionales, tipos) | U5 |
| **NV-3** | Límite de `GET /orders/{id}` y si manda `Retry-After` (el probe lo captura en cuanto haya URL) | U6 |
| **NV-4** | Campo que pide cada producto de recarga y su key en el payload | U4 |
| **NV-5** | **URL base** + nombre/formato exacto del header de auth (el probe prueba 4 variantes en cuanto haya URL) | U2 |
| **NV-6** | Header, algoritmo y formato de la firma del webhook | U6 |
| **NV-7** | Payload de `order.completed` / `order.failed` y qué trae el entregable | U6 |

Ninguna NV se marca como verificada por inferencia: la longitud de `VEMPER_API_KEY` (68 caracteres, forma de JWT) **sugiere** `Authorization: Bearer`, pero eso lo confirma el probe, no la forma del string.

### Decisiones de producto pendientes

| ID | Pregunta | Propuesta actual |
|---|---|---|
| **D-1** | ¿`provider_code` basta para ZonaMovie? | **Sí** en v1; `provider_account` sólo si hace falta distinguir en reporting |
| **D-2** | `store_settings.provider_low_balance_usd`: ¿drop o legado? | **Legado inerte** |
| **D-3** | Unidad del saldo/umbral de ZonaMovie | **Créditos**; USD sólo para el costo |
| **D-4** | ¿ZonaMovie primero? | **Sí** |
| **D-5** | ¿El doc de ZonaMovie es la fuente definitiva? | **Sí**, pero sus datos se cargan por config, no se inventan en fixtures |
| **D-6** | ¿`reconcile` como método **opcional** del puerto? | **Sí** |
| **D-7** | ¿Renovar/convertir va a spec futura propia? | **Sí**: `specs/proveedores-renovaciones` |

---

## Tabla cruzada con los specs tocados

| Tema | Este spec (Proveedores v2) | Vecino | Estado |
|---|---|---|---|
| **Puerto** | Lo **implementa**; no lo redefine | `specs/entrega-chat` (dueño) | **ENMIENDA A-1/A-2/A-3** aplicada en el dueño, marcada aparte |
| **Intent `provider_orders`** | Lo **ejecuta** | Entrega inserta `pending` (`0007`) | Reconciliado: el `provider` del intent es dato (A-2) |
| **`v_variant_availability`** | La **redefine** (0008) | Catálogo `0003` la **consume** | Reconciliado: mismas columnas, sin literales |
| **`/admin/proveedores`** | **Dueño** de la superficie real | Admin la declara **fuera de su scope** y la referencia | Reconciliado: U4 toma la pantalla y retira el mock |
| **`provider_low_balance_usd`** | Deja de leerla | Admin `AC-CFG-1` la lista como setting de Vemper | Reconciliado: pasa a `provider_accounts` (enmienda en Admin) |
| **`provider_balance_last_usd`** | Reemplazada por `provider_accounts.balance_amount` | Admin `AC-DASH-5` la espera de `0008` | Reconciliado: dashboard lee por proveedor (enmienda en Admin) |
| **`fulfillment_type`** | `provider_code` reutilizado | Entrega/Admin/Catálogo ya lo soportan | Sin cambio de contrato en v1 |

---

## Flujo (plan)

```mermaid
flowchart TB
  subgraph sync [Sync por proveedor]
    P[GET catálogo + saldo] --> M[(provider_variants + provider_sync_runs)]
    M --> A[(provider_accounts: saldo/tasa/alerta)]
    M --> C[cost USD a product_variants vinculadas]
    A --> V[v_variant_availability fail-closed]
  end
  subgraph admin [Admin]
    L[linking variante] --> S[slots derivados + is_enabled]
    L --> UI[/admin/proveedores real/]
  end
  subgraph fulfill [Fulfillment]
    E[Entrega: TX-Release inserta intent con provider] --> PO[(provider_orders pending)]
    PO --> VT[tick del proveedor: fulfill HTTP fuera TX]
    VT -->|ventana vencida| R[reconcile GET /lines por notes]
    R -->|existe| AD[adoptar línea]
    R -->|no existe| VT
    VT -->|completed| CD[completeProviderDelivery de Entrega]
    W[webhook, sólo has_webhooks] --> VT
    VT -->|400| F[failed + alerta + chat]
  end
```

---

## Deuda y notas de esta fase

- **`AC-R1/R2 runtime` (Cuenta) es flaky**: falló 2 de 5 corridas del verify base sin cambios de código que lo expliquen. Fuera de alcance; se registra para su fase dueña.
- **`docs/proveedores/zonamovie-api.md` llegó a `main` durante esta fase** (commit `48d0d70`). La spec se corrigió contra ese documento: reconciliación por scan paginado (no hay filtro por `notes`), preflight del permiso *Ver credenciales*, lecturas baratas con `credentials=false` y demos por `is_trial`.
- `specs/admin/spec.md:27` menciona "migraciones `0001`–`0008` y `0010`": falta `0011` y `0013` en esa enumeración (drift menor, se corrige en el commit de Admin).

---

## Qué falta

1. **DEV:** aportar la **URL base** de la API v2 de Vemper (no existe en el entorno ni en el repo) y la documentación de payloads/firma (NV-1/2/4/6/7). Sin eso, U2–U8 siguen bloqueadas por dato.
2. Con la URL, correr `node --env-file=/root/proyectos/ecommerce/.env.local scripts/vemper-probe.mjs` → cierra NV-5 (y parcial NV-3) y deja `docs/proveedores/vemper-samples.md`.
3. DEV revisa y aprueba `spec.md` + `design.md` (D-1…D-7).
4. Aprobar las **enmiendas A-1/A-2/A-3** en `specs/entrega-chat`.
5. Cargar `provider_accounts` real (saldo, umbral, tasa) cuando el dev aporte los valores.
6. Sellamiento del gate por el DEV: `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/vemper` — **no lo sella el agente**.
7. Apply en sesión nueva, por unidades, **ZonaMovie primero**.

---

## Reglas y skills usadas

**Reglas:** `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`.

**Skills / refs:** `database` (schema), `error-contract`, `mutation-testing`, `test-infra`, `backend-reference`, `data-safety` (retención).

---

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**

📚 Referencias: [specs/vemper/{explore,spec,design,tasks}.md, db/schema.sql, db/migrations/, src/features/entrega/{ports,application,data}, src/features/admin/components/admin-proveedores-view.tsx, data/admin.ts, specs/{catalogo,entrega-chat,admin}]
