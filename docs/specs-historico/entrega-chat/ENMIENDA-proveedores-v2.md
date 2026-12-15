# ENMIENDA — Proveedores v2 al contrato de `ProviderFulfillmentPort`

> **Estado: PENDIENTE — NO sellar.** Esta enmienda **no** forma parte del contrato sellado de `specs/entrega-chat/spec.md` (`sha256:05fdab62dbfc`, 2026-12-10) hasta que el DEV la aprueba.
> **Dueño del contrato:** `specs/entrega-chat`. **Solicitante:** `specs/vemper` (Proveedores v2), 2026-12-10.
> Motivo: el contrato actual asume **un** proveedor; hay **dos** (Vemper y ZonaMovie) con contratos distintos.
> No se toca código ni migraciones acá. La migración `0008` sigue reservada.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

---

## 0. Por qué hace falta

Verificado en `main` (`48d0d70`):

| # | Hecho del repo | Consecuencia |
|---|---|---|
| 1 | `ProviderFulfillmentPort.isAvailable()` **no recibe proveedor** (`src/features/entrega/ports/provider-fulfillment-port.ts:28-31`) | con dos proveedores no se puede saber cuál puede entregar |
| 2 | `insertProviderIntent` escribe **`'vemper'` a mano** (`src/features/entrega/data/provider-orders.ts:15-17`) | toda compra de ZonaMovie queda marcada como Vemper |
| 3 | `fulfill(req)` no recibe `attemptNo`/`previousAttemptAt`/`externalRef`, y no existe `reconcile` | con `Idempotency-Key` de **10 minutos** y **sin webhooks** (ZonaMovie), el reintento crea una **segunda línea** |
| 4 | El resultado sólo tiene `delivered|pending|failed` | no hay forma de expresar "ya existía y la adopté" |

---

## 1. Enmiendas propuestas

### A-1 — El puerto es **por proveedor**

```ts
export type ProviderFulfillmentRequest = {
  orderItemId: string;
  orderId: string;
  provider: string;                       // NUEVO: 'vemper' | 'zonamovie' | ...
  providerVariantId: string;
  externalPriceId: string;
  quantity: number;
  inputData: Record<string, unknown>;
  idempotencyKey: string;                 // lógica: "<order_item_id>-<attempt_no>"
  correlationId: string;
};

export interface ProviderFulfillmentPort {
  isAvailable(provider: string): boolean; // CAMBIO: antes sin argumentos
  fulfill(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
}
```

- `isAvailable(provider)` consulta `provider_accounts` (existe, `enabled`, saldo conocido y suficiente, permiso del proveedor).
- La selección de adapter es por `provider`; no hay un "puerto global".

### A-2 — El intent lleva el proveedor **real**

`provider_orders` se inserta en la TX-Release de Entrega con el `provider` **resuelto desde `provider_variants.provider`** (join por `order_item.provider_variant_id`), **nunca** con un literal:

```sql
INSERT INTO provider_orders (order_item_id, provider, idempotency_key, status)
SELECT $1, pv.provider, $2, 'pending'
FROM product_variants v
JOIN provider_variants pv ON pv.id = v.provider_variant_id
WHERE v.id = $3
ON CONFLICT DO NOTHING
```

- Si el vínculo no resuelve, el ítem **falla tipado** (`PROVIDER_VARIANT_MISSING`), no se inserta un intent con proveedor adivinado.
- La migración `0008` (de Proveedores) elimina `DEFAULT 'vemper'` de `provider_orders`/`provider_requests`/`provider_sync_runs`/`provider_variants`. **Orden de aplicación:** `0008` antes de quitar el default en código, o insertar siempre explícito (recomendado: explícito desde el primer commit).

### A-3 — Reconciliación para ventana corta y proveedores sin webhook

```ts
export type ProviderFulfillmentRequest = {
  /* A-1 ... */
  attemptNo: number;                      // NUEVO
  previousAttemptAt: string | null;       // NUEVO: ISO del último intento HTTP
  externalRef: string;                    // NUEVO: "playnex:<order_item_id>"
};

export interface ProviderFulfillmentPort {
  /* A-1 ... */
  /** Sólo lectura: adopta un resultado ya existente. NUNCA crea. */
  reconcile?(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
}
```

- `reconcile` es **opcional en el contrato** y **obligatorio** para proveedores con `provider_accounts.idempotency_window_seconds` no NULL o `has_webhooks = false`.
- **Obligación del adapter** (no del puerto): si `now - previousAttemptAt` supera la ventana del proveedor, **primero** reconcilia; una entidad existente con la ref lógica se **adopta** y **no** se crea.
- El resultado de adopción usa los mismos `kind`; el adapter puede devolver `pending` con `externalOrderId` ya conocido.

#### Semántica de `externalRef` por proveedor

| Proveedor | Ref lógica | Cómo se busca |
|---|---|---|
| ZonaMovie | `notes = "playnex:<order_item_id>"` | `GET /lines` **paginado** (`per_page=200`, tope + backoff) comparando `notes` del lado nuestro — **la API no filtra por notes** |
| Vemper | la que confirme `NV-1`/`NV-2` (hoy **no verificada**) | pendiente de U0 |

---

## 2. Criterios de aceptación de la enmienda

- **AC-ENM-1** `isAvailable(provider)` devuelve `false` si no hay fila en `provider_accounts` o `enabled=false`, sin consultar al proveedor.
- **AC-ENM-2** Compra de una variante ZonaMovie inserta `provider_orders.provider='zonamovie'` (test de integración sobre BD real).
- **AC-ENM-3** Sin `provider_variant_id` resoluble, el ítem falla tipado y **no** se inserta intent.
- **AC-ENM-4** Con la ventana vencida, `fulfill` reconcilia antes de crear; con reloj congelado se prueban los 4 bordes (dentro/fuera × encontrada/no encontrada).
- **AC-ENM-5** `reconcile` **no** crea: un test verifica que ante ausencia de la línea sólo devuelve el resultado de la lectura.
- **AC-ENM-6** Un proveedor sin `reconcile` y sin ventana corta sigue funcionando como hoy (compatibilidad).
- **AC-ENM-7** `unavailableProviderPort` se adapta a la firma nueva (`isAvailable: () => false`) y los callers (`consume-release.ts`, `entrega/infra/tick.ts`) pasan el `provider` del ítem.
- **AC-ENM-8** `tests/entrega/integration.test.ts` cubre el ruteo por proveedor y el intent con `provider` explícito.

---

## 3. Impacto (codegraph, `main` `48d0d70`)

| Símbolo | Callers | Acción |
|---|---|---|
| `ProviderFulfillmentPort` | 6 (`consume-release.ts`, `entrega/infra/tick.ts`, el propio port) + `tests/entrega/integration.test.ts` | cambiar firma + pasar `provider` |
| `unavailableProviderPort` | 1+ | adaptar firma |
| `insertProviderIntent` | 1 (`consume-release.ts`) | A-2: `provider` por join |
| `completeProviderDelivery` | 1 | **sin cambios** |
| `planItem` (`delivery-plan.ts`) | `consume-release.ts` | posiblemente necesite el `provider` del intent |

---

## 4. Qué NO cambia

- `completeProviderDelivery(...)` y su envelope `{ v:1, kind:"provider", result }`: intactos.
- `deliveries` (cifrado, `source='provider'`, `uq_deliveries_one_delivered`): intacto.
- La máquina de estados de `orders` (`paid → fulfilling → completed`): intacta.
- `idempotency_key` sigue siendo `<order_item_id>-<attempt_no>`; lo que cambia es que además se reconcilia antes de reintentar.

---

## 5. Aprobación

```
Aprobación DEV: PENDIENTE
Gate: NO SELLAR (esta enmienda no se sella hasta que el DEV la apruebe)
```

> Cuando el DEV la apruebe: aplicar al `spec.md` de Entrega, **re-sellar** con
> `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/entrega-chat` (lo hace el DEV, no el agente)
> y actualizar el hash del header. Hasta entonces, el contrato vigente es el sellado.
