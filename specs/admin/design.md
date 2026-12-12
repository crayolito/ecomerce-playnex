# Design — Admin (superficie restante)

> Feature: `admin` · Fecha: 2026-12-03 · **Aprobación DEV: APROBADA** (sello 2026-12-09)
> Fuentes: `specs/admin/explore.md` + `specs/admin/spec.md` + `schema.sql`/`0001` + `0002` + specs vecinas.
> Propose embebido en §1. Riesgo **ALTO** → plan escalonado con rollback por unidad.
>
> **Enmienda 2 (2026-12-08):** acciones inexistentes (D17, tasks U9); `support_email`/`support_whatsapp` en CFG (§6–§8) y `refunds.guest_whatsapp` solo en ORD; rol validado **en cada action** (§4.1, AC-SEC-9); dependencia del APPLY de Acceso (§4.1, AC-PROC-2); superficies sin dueño en §13.1.
>
> **Enmienda «reembolso por ítem» + CFG antifraude (2026-12-09; cierre 2026-12-10):** cola ORD por **ítem** (una activa por ítem, `uq_refunds_one_active_per_item` de Pagos `0011`; `amountBob` = prorrateo de la línea, sin monto global); `itemStatus` en `RefundRequestRowDTO`; **el destino lo elige el admin al aprobar** (`wallet` ⇒ `requested→done`; `original_method` ⇒ `requested→approved` y "Marcar devuelto" `approved→done`); **notificación = outbox de Pagos** (`jobs` en la misma TX + `TransactionalEmail`, AC-ORD-17b — cero llamadas al puerto desde `features/admin`); **CFG edita `fraud_settings` columna por columna** vía el puerto `FraudSettingsPort` (implementado por Antifraude; nunca por env — AC-CFG-7). Sello previo invalidado.

---

## 1. Enfoque

| Opción | Descripción | Veredicto |
|---|---|---|
| **A — Capa admin propia sobre el modelo existente (elegida)** | `src/features/admin/{domain,application,data,actions,ports,infra}`; reusa `getSession`, `withTransaction`, `audit_log`, keyring de Entrega; ninguna tabla nueva obligatoria | Usa el modelo ya aplicado, aísla el dominio y permite tests nivel 3 sin tocar vecinas |
| B — Server Actions sueltas por pantalla | Lógica en cada `page.tsx`/action | Mezcla capas, imposible mutar sin duplicar guardas; viola SOLID |
| C — Endpoints REST admin | Route Handlers + cliente HTTP en el front | Añade superficie y CSRF sin necesidad; el panel ya es RSC/Actions |
| D — Extender el mock | Mantener `data/admin.ts` y "rellenar" con datos | Inaceptable: los mocks no son frontera y el panel quedaría falso |

**Escalonado (rollback = revertir la unidad; nada destructivo):**

1. U0 preflight (verificación de NV) + contratos puros (envelope, canonical, hash, parser).
2. U1 dominio + tests + mutation de stock.
3. U2 datos/infra (keyring wrapper, repos) + import TX.
4. U3 Inventario (acción + pantalla real).
5. U4 Pedidos (listado/detalle/despeje).
6. U5 Clientes/revendedores (+ sesiones/caché).
7. U6 Dashboard + Configuración.
8. U7 Wiring authz real + limpieza de mocks de las 5 rutas.
9. U8 Suite IDOR/BFLA + verificación.

---

## 2. Decisiones de arquitectura (ADR)

### ADR-1 — Payload de unidad v1 y hash con clave separada (aceptado por DEV)

**Contexto.** Entrega `0007` deja `Q-STOCK-PAYLOAD-SHAPE` NO VERIFICADO y hace passthrough: descifra `payload_enc` y lo coloca en `content.units[]`. El admin debe producir ese contenido y evitar duplicados sin filtrar información.

**Decisión.**

```ts
// src/features/admin/domain/stock-payload.ts (puro)
type UnitField = { label: string; value: string };
type UnitPayloadV1 = { v: 1; fields: UnitField[] };
```

- Límites: `1 ≤ fields.length ≤ 20`; `1 ≤ label.length ≤ 40` (trim + NFC); `1 ≤ value.length ≤ 2000` (trim + NFC); `JSON.stringify(payload).length ≤ 4096`.
- **`content_hash`**: se calcula sobre el contenido **normalizado**, nunca sobre el blob cifrado (el cifrado es no determinista por el IV).

```ts
// canonical: trim + NFC, fields ordenados por (label, value), JSON con claves fijas
function canonicalizeUnit(u: UnitPayloadV1): string {
  const fields = u.fields
    .map((f) => ({ label: f.label.trim().normalize("NFC"), value: f.value.trim().normalize("NFC") }))
    .sort((a, b) => (a.label === b.label ? cmp(a.value, b.value) : cmp(a.label, b.label)));
  return JSON.stringify({ v: 1, fields });
}

// k_hash = HKDF-SHA256(ikm = clave activa, salt = vacío, info = "playnex:stock:content-hash:v1", 32B)
// content_hash = HMAC-SHA256(k_hash, utf8(canonical))
```

**Por qué clave derivada.** La clave del keyring cifra con AES-GCM; usar la misma clave para HMAC mezcla propósitos y debilita el esquema si una operación se ve comprometida. HKDF con `info` dedicado da **separación de propósito** y es determinista (mismo keyring ⇒ mismo hash ⇒ dedupe entre imports y entre réplicas).

**Consecuencias.**
- `UNIQUE (variant_id, content_hash)` del baseline hace la idempotencia **en BD** (no solo en app).
- Si rota la clave del keyring, **cambian los hashes** de contenido nuevo: las unidades viejas conservan su hash; el dedupe sigue funcionando por variante contra lo ya cargado. Documentado (no se puede recomputar sin re-descifrar; no se hace).
- `payload_enc` es `bytea`; el hash es `bytea` de 32 bytes.

### ADR-2 — Reusar el keyring de Entrega (Unidad 0) sin segundo cargador

- Único lector de `PLAYNEX_DATA_KEYRING`: `src/lib/crypto/data-keyring.ts` (`import "server-only"`), dueño **Entrega `0007`** (AÚN NO implementado — `NV-ADM-1`).
- Admin añade `src/features/admin/infra/crypto.ts` (`server-only`) que **solo compone**: `getActiveKey()` + `encodeKeyringBlob/decodeKeyringBlob` (de `scripts/keyring-blob.mjs`, formato de Entrega). **No** reimplementa AES ni parsea el keyring.
- Sin clave / keyring inválido → `CONFIG_MISSING` / `KEYRING_INVALID`, **cero** inserciones.
- **No** se agregan columnas de versión de clave (la versión va en el blob).

### ADR-3 — Anulación por estado, nunca borrado

`void` solo desde `available` (`ck_stock_status_link` exige `order_item_id IS NULL`). `reserved` pertenece a un pedido y `delivered` es historial: anularlos rompería la entrega/el pedido. `void_reason` obligatorio (traza operativa).

### ADR-4 — Rol/estado de usuario con revocación y caché

| Acción | Guarda SQL | Sesiones | Caché de precio |
|---|---|---|---|
| Suspender | `role <> 'admin' AND id <> actor AND deleted_at IS NULL AND anonymized_at IS NULL` | `revokeAllSessions` | — |
| Reactivar | mismas guardas; `status='active'` | — | — |
| Autorizar revendedor | `role='customer' AND id <> actor AND status='active' AND deleted_at/anonymized_at NULL` | — (el rol se relee por request) | — |
| Revocar revendedor | `role='reseller'` | `revokeAllSessions` | `PriceCachePort.invalidateRolePrices()` **post-commit** |
| Anonimizar | **diferido** (DIF-2) | — | — |

`revokeAllSessions` se ejecuta en la **misma TX** que el `UPDATE users` (recibe `{ client }`; `NV-ADM-7` re-verifica la firma en apply). La invalidación de caché es **post-commit** (nunca dentro de la TX).

### ADR-5 — El admin no cambia el estado del pedido

`orders.status` y `order_items.fulfillment_status` tienen dueño: Checkout (`pending_payment`/`expired`), Pagos (`paid`), Entrega (`fulfilling`/`completed`), Antifraude (rechazo). Admin **solo** baja `needs_attention` (señal monótona que las vecinas elevan). Esto elimina del mock: “marcar pagado”, “cambiar estado”, “eliminar” **y “enviar credenciales”** (la entrega es de Entrega `0007`; D17). No hay operación sustituta: el admin consulta, no entrega.

### ADR-6 — Migración `0009`: no se reserva

El modelo ya existe. Solo con evidencia `EXPLAIN (ANALYZE, BUFFERS)` en apply se crea `0009_admin_indexes.sql` aditiva; si no, el número se libera. Ver §9.

### ADR-7 — Confirmación manual de QR BOB: Admin es superficie, Pagos es dueño de la mutación (enmienda 3)

- Superficie resuelta: `Q-ADM-QR-MANUAL` → **Admin ORD** (AC-ORD-17). `Q-ADM-START-PAYMENT` → **Storefront**, Admin no participa.
- Admin **no** escribe `payments`/`orders`: abre TX y llama `adminConfirmQrBobPayment(client, { paymentId, adminUserId, ip })` (`src/features/payments/lib/qr-bob.ts:39-87`), que toma `FOR UPDATE` del pago, exige `method_code='qr_bob'`, delega en `confirmPayment` (misma TX) y escribe `audit_log payments.qr_bob.confirm`. `features/pagos` **no se modifica**.
- El monto sale de `payments.amount_expected` leído en la lib; el body de la action **solo** acepta `paymentId` (UUID). Cualquier `amount`/`status` extra ⇒ `VALIDATION_FAILED`.
- Errores **reales** de la lib: `ORDER_NOT_FOUND` 404, `FORBIDDEN` 403 (método ≠ `qr_bob`), `ORDER_NOT_PAYABLE` 409 (estado terminal / pedido ya no `pending_payment`). Pago ya `confirmed` ⇒ `alreadyConfirmed:true` (idempotente, sin segundo job).
- Auditoría doble y deliberada: Pagos audita **el dinero** (`payments.qr_bob.confirm`) y Admin audita **la acción** (`admin.qr_confirm`, sin monto ni email). No se loguea `qr_payload`.

---

## 3. Capas y paths

```
src/features/admin/
  domain/                    # PURO: sin pg, sin next, sin server-only
    stock-payload.ts         # UnitPayloadV1, validateUnitPayload, límites
    stock-canonical.ts       # canonicalizeUnit (determinista)
    stock-import.ts          # parseImportText → { rows, rejected } (1 col / CSV / cabecera)
    stock-state.ts           # canVoid(status), nextVoidState
    user-roles.ts            # guardas puras: canSuspend, canGrantReseller, canRevokeReseller
    errors.ts                # codes de dominio (tipos)
  application/
    import-stock.ts          # parse → validar → cifrar/hashear → TX
    void-stock-unit.ts
    list-inventory.ts
    list-orders.ts  get-order.ts  clear-order-attention.ts
    list-pending-qr-payments.ts  confirm-qr-payment.ts
    list-users.ts   suspend-user.ts  reactivate-user.ts
    grant-reseller.ts  revoke-reseller.ts
    get-dashboard-metrics.ts
    get-config-overview.ts  update-low-stock-threshold.ts
  data/                      # server-only; SQL parametrizado
    stock-batches.ts  stock-units.ts
    orders.ts  users.ts  settings.ts  exchange-rates.ts  audit.ts  metrics.ts
  ports/
    price-cache-port.ts      # invalidateRolePrices()
    qr-confirm-port.ts       # confirmQrBob(client, { paymentId, adminUserId, ip }) → Pagos
  infra/
    crypto.ts                # server-only: compose keyring de Entrega
    require-admin.ts         # getSession + role
    rate-limit.ts            # claves admin
  actions/                   # 'use server'
    import-stock.ts  void-stock-unit.ts
    clear-order-attention.ts
    confirm-qr-payment.ts
    user-status.ts  user-role.ts
    update-settings.ts
src/app/(admin)/admin/
  layout.tsx                 # SERVER: getSession + requireAdmin (redirect UX)
  page.tsx                   # dashboard
  inventario/page.tsx
  pedidos/page.tsx  pedidos/[id]/page.tsx
  clientes/page.tsx
  configuracion/page.tsx
```

**Regla de dependencias:** `app` → `actions` → `application` → `domain | data | ports`. `domain` no importa `pg`, `next/*`, `server-only`. `data`/`infra` son `server-only`. `ports` son interfaces puras. **Ninguna** feature admin importa `features/{catalogo,entrega,pagos,antifraude,vemper}` directamente: solo `ports` + `getSession`.

**Mocks:** `data/admin.ts` y `data/admin.types.ts` se **retiran** de las 5 rutas huérfanas (U7). Se conservan mientras las rutas vecinas (productos/entregas/proveedores/soporte) sigan mock y sean de otras fases.

---

## 4. Contratos / interfaces

### 4.1 Guard de admin

```ts
// infra/require-admin.ts (server-only)
type AdminOk = { ok: true; session: { userId: string; role: "admin" } };
type AdminErr = { ok: false; error: { code: "UNAUTHENTICATED" | "FORBIDDEN"; correlationId: string } };
async function requireAdmin(): Promise<AdminOk | AdminErr>;
```

- `getSession() === null` → `UNAUTHENTICATED`; `role !== 'admin'` → `FORBIDDEN`.
- Para RSC (páginas): `requireAdmin()` y `redirect('/login')`/`notFound()` como UX; **la frontera real** son las actions (AC-SEC-1).
- **Cada action llama `requireAdmin()` dentro del handler** (AC-SEC-9): el `AdminGuard` de cliente (`src/features/admin/components/admin-guard.tsx`) es **cosmético** — solo redirige UX; saltarlo por POST/RSC directo **no** otorga acceso. Test de bypass obligatorio (tasks 7.8).
- **Dependencia dura del APPLY de Acceso (AC-PROC-2):** `requireAdmin` consume `getSession()` con cookie/sesión real, que entrega el APPLY de Acceso. Mientras no exista, `WIRE`/`U7` quedan **bloqueados** (`BLOQUEADO-U7`): no se cablea `adminMocks.session` ni un guard de cliente como sustituto.

### 4.2 Importación

```ts
type ParsedRow = { row: number; payload: UnitPayloadV1 };
type RejectedRow = { row: number; reason: string; detail?: string }; // detail SIN contenido
type ParseResult = { rows: ParsedRow[]; rejected: RejectedRow[]; totalRows: number };

function parseImportText(text: string, maxRows?: number): ParseResult;
```

- **Detección de delimitador:** si la primera línea contiene `\t` → TSV; si no, si contiene `;` → `;`; si no, si contiene `,` → `,`; si no → **1 columna**.
- **Cabecera:** con ≥ 2 columnas, la primera línea es cabecera; labels trim/NFC; vacías o duplicadas → `VALIDATION_FAILED` del lote (no se inventan labels).
- **1 columna:** cada línea no vacía → `{ v:1, fields:[{ label:"Código", value: line }] }`.
- **CSV entrecomillado:** se parsea con máquina de estados (comillas dobles, `""` escapado, delimitador/salto dentro de comillas). Sin evaluación, sin `eval`, sin interpretar fórmulas.
- **Límite:** `maxRows = 1000`. Superado → `STOCK_IMPORT_TOO_LARGE` (se rechaza el lote completo, no se trunca en silencio).
- **Rechazos:** se registran **solo** `{row, reason, detail}` estructural (p. ej. `detail: "value length 2101"`), **nunca** el valor (podría ser una credencial).

### 4.3 Cifrado / hash (infra)

```ts
// infra/crypto.ts (server-only)
function encryptUnitPayload(plaintext: string): Buffer;   // encodeKeyringBlob(utf8, getActiveKey())
function contentHashFor(canonical: string): Buffer;        // HMAC-SHA256(hkdf(k1), utf8)
function decryptUnitPayload(blob: Buffer): string;         // solo para tests/verificación; no se expone
```

- **IKM del HKDF = `getKeyByVersion(1)`** (versión **fija 1** del keyring), **jamás** `getActiveKey()`. Si el IKM fuera la clave activa, cada rotación cambiaría `k_hash` de todo el stock y `UNIQUE (variant_id, content_hash)` dejaría de deduplicar ⇒ el mismo lote se re-insertaría como nuevo. Invariante operativa documentada: **la versión 1 no se retira del keyring** aunque rote la activa; rotar agrega una versión nueva, no borra la 1. Una rotación que elimine la 1 rompe el dedupe y debe rechazarse en el cargador (`KEYRING_INVALID`).
- `hkdfSync` (`node:crypto`, Node ≥ 18) o, si no está en el runtime (`NV-ADM-2`), HKDF **manual** con `createHmac` (RFC 5869) — mismo resultado, testeado contra vector conocido.
- `salt` vacío (`Buffer.alloc(0)`), `info` literal `playnex:stock:content-hash:v1`, `keylen = 32`.
- **Test de rotación (obligatorio):** con la activa en v1 y luego en v2, `contentHashFor(mismoCanonical)` devuelve bytes **idénticos**; la segunda importación del mismo contenido sigue siendo `DUPLICATE`. Un test que derive de `getActiveKey()` debe fallar ⇒ guard contra la regresión.
- El hash **no** se expone en DTO. Solo se usa para dedupe.

### 4.4 Puertos

```ts
// ports/price-cache-port.ts
interface PriceCachePort { invalidateRolePrices(): void } // no-op si Catálogo no está aplicado
```

- Implementación: `revalidateTag("catalog:price")` cuando Catálogo exista (`NV-ADM-3`). Hasta entonces, no-op **correcto** (no hay caché de precios que invalidar), no un stub.
- **No** se define `StockReleasePort` aquí: es de Checkout y solo se usaría si se retoma DIF-1.

```ts
// ports/qr-confirm-port.ts (interfaz pura; el adapter importa Pagos, no al revés)
interface QrConfirmPort {
  confirmQrBob(
    client: PoolClient,
    input: { paymentId: string; adminUserId: string; ip: string | null },
  ): Promise<{ paymentId: string; orderId: string; alreadyConfirmed: boolean }>;
}
```

- Adapter = `adminConfirmQrBobPayment` tal cual (`qr-bob.ts:39-87`). **Única** dependencia permitida de Admin hacia Pagos en esta unidad; sin copiar lógica de `confirmPayment` ni de estados.
- El adapter **recibe el `PoolClient`** para participar de la TX de Admin: el lock, la transición y el audit de dinero ocurren en la misma transacción (invariante TOCTOU).

---

## 5. Límites de transacción (Unit of Work)

| Operación | Límite TX | Contenido |
|---|---|---|
| **Import** | **1 TX** (`withTransaction`) | Parseo + validación + cifrado + hash **antes** de la TX (puro/local). Dentro: `INSERT stock_import_batches` → `INSERT stock_units ... ON CONFLICT DO NOTHING` (chunks de ≤ 200) → `UPDATE` contadores del lote. |
| **Anular unidad** | **1 TX** | `UPDATE stock_units SET status='void', void_reason=$2 WHERE id=$1 AND status='available' RETURNING id, variant_id`; si 0 filas → 404/409. `audit_log` en la misma TX. |
| **Confirmar QR BOB** | **1 TX** | `BEGIN` → `adminConfirmQrBobPayment(client, …)` (lock de `payments` + `confirmPayment`: `payments`→`confirmed`, `orders`→`paid`, job `order.paid`, audit `payments.qr_bob.confirm`) → `audit_log admin.qr_confirm` → `COMMIT`. Sin llamada externa. |
| **Suspender / reactivar** | **1 TX** | `UPDATE users ... WHERE <guardas>` (0 filas → 403/404) + `revokeAllSessions(userId, { client })` (solo suspender) + `audit_log`. |
| **Autorizar revendedor** | **1 TX** | `UPDATE users SET role='reseller', reseller_authorized_by=$actor, reseller_authorized_at=now() WHERE <guardas>` + `audit_log`. Sin revocación. |
| **Revocar revendedor** | **1 TX** + post | `UPDATE ... role='customer', authorized_*=NULL` + `revokeAllSessions` + `audit_log`; **después del commit** `priceCache.invalidateRolePrices()`. |
| **Despejar atención** | **1 TX** | `UPDATE orders SET needs_attention=false WHERE id=$1 AND needs_attention=true RETURNING id` + `audit_log` (con `reason`). 0 filas y la fila existe ⇒ no-op idempotente. |
| **Setting** | **1 TX** | `UPDATE store_settings SET low_stock_threshold=$1, updated_by=$actor WHERE id` + `audit_log`. **Enmienda 2:** `support_email`/`support_whatsapp` siguen el mismo patrón (una action, allowlist propia, `updated_by`/`updated_at` + `audit_log`); `NULL` permitido para “sin canal configurado”. |
| **Lecturas (listados/dashboard)** | sin TX | Queries independientes; staleness aceptable (panel operativo). |

**Regla:** ninguna TX contiene llamadas externas (cifrado/HMAC son locales). La invalidación de caché va **post-commit**.

---

## 6. Datos / queries (server-only, parametrizadas)

### 6.1 Inventario

```sql
-- conteos por variante (una sola pasada)
SELECT variant_id,
       count(*) FILTER (WHERE status = 'available') AS available,
       count(*) FILTER (WHERE status = 'reserved')  AS reserved,
       count(*) FILTER (WHERE status = 'delivered') AS delivered,
       count(*) FILTER (WHERE status = 'void')      AS void
FROM stock_units
WHERE variant_id = ANY($1::uuid[])
GROUP BY variant_id;
```

- Listado de variantes `own_stock` con su producto y `low_stock_threshold` (join `product_variants`/`products`/`store_settings`), paginado por `(position, id)`.
- Unidades de una variante: `SELECT id, status, created_at, delivered_at, void_reason, batch_id FROM stock_units WHERE variant_id=$1 ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`. **Nunca** `payload_enc`/`content_hash`.

### 6.2 Import

```sql
INSERT INTO stock_units (variant_id, batch_id, payload_enc, content_hash)
VALUES ($1,$2,$3,$4) ON CONFLICT (variant_id, content_hash) DO NOTHING
RETURNING id;
```

`valid_rows = filas insertadas`; `rejected_rows = rechazos de parseo + duplicados`; `total_rows = valid + rejected`.

### 6.3 Pedidos

- Listado dinámico con filtros **por parámetro** (nunca concatenar): `status`, `needs_attention`, `currency`, `email` (`o.guest_email = $x::citext OR u.email = $x::citext`), paginado por `(created_at DESC, id)`.
- Detalle: `orders` + `order_items` + `payments` + `refunds` (referencia) + `conversations.id` (si existe). **Nunca** `deliveries.content_enc` ni `stock_units.payload_enc`.
- Despeje: `UPDATE orders SET needs_attention=false WHERE id=$1 AND needs_attention=true RETURNING id, public_code`.

### 6.3c Pagos por confirmar (QR manual, ORD)

```sql
-- solo qr_bob abierto; FIFO por antigüedad
SELECT p.id, p.order_id, p.amount_expected::text AS amount_expected, p.currency,
       p.status, p.created_at, p.expires_at, o.public_code
FROM payments p
JOIN orders o ON o.id = p.order_id
WHERE p.method_code = 'qr_bob'
  AND p.status IN ('created','pending')
ORDER BY p.created_at ASC, p.id
LIMIT $1 OFFSET $2;
```

- **Nunca** selecciona `p.qr_payload` ni `p.raw_confirmation` en el listado (no se loguea ni se renderiza el payload).
- `expired` se deriva de `expires_at < now()` para el copy ("vencido"); el estado real del pago lo cambia el cron de Pagos, no esta pantalla.
- El conteo del badge usa el mismo `WHERE` (sin `LIMIT`), parametrizado.

### 6.3b Solicitudes de reembolso (ORD — por ítem, enmienda 2026-12-09)

```sql
-- cola de decisión (FIFO). Sin contenido entregado. Una fila por SOLICITUD (order_item_id
-- obligatorio tras la enmienda por ítem de Pagos 0011: una activa por ítem).
SELECT r.id, r.order_id, r.order_item_id, r.amount_bob, r.destination,
       r.created_at, r.conversation_id, r.requested_by, r.guest_whatsapp,
       o.public_code, o.user_id,
       COALESCE(u.email::text, o.guest_email::text) AS client_email,
       u.anonymized_at,
       oi.product_title AS item_title,
       oi.fulfillment_status AS item_status,                       -- enmienda por ítem
       COALESCE(oi.fulfillment_status = 'delivered', false) AS item_delivered
FROM refunds r
JOIN orders o            ON o.id = r.order_id
LEFT JOIN order_items oi ON oi.id = r.order_item_id   -- tras la enmienda por ítem: NOT NULL en solicitudes nuevas; el LEFT queda para filas históricas/`createRefund` si las hubiera
LEFT JOIN users u        ON u.id = o.user_id
WHERE r.status = 'requested'
  AND ($1::text IS NULL OR r.destination = $1)        -- filtro opcional
ORDER BY r.created_at ASC, r.id
LIMIT $2 OFFSET $3;
```

- `client_email` es el **contacto** que el admin necesita para coordinar el reembolso manual de invitado (`COALESCE(users.email, orders.guest_email)`); si `users.anonymized_at IS NOT NULL` el DTO lo **enmascara** en la capa de aplicación (misma regla que AC-CLI-2), no en SQL.
- **Enmienda por ítem (2026-12-09):** `amount_bob` de cada fila es el **monto prorrateado de la línea** (Pagos AC-R-21), **no** un monto global del pedido: varias filas del mismo pedido = varias solicitudes de ítems distintos. La cola ya no agrega por pedido y **no** muestra totales por pedido (eso vive en el detalle ORD, `refundIds`). La decisión opera **por solicitud/ítem**.
- **`guest_whatsapp` (enmienda 2):** se selecciona **solo** en esta query de admin (cola de reembolsos) y se expone en `RefundRequestRowDTO`; **no** entra en `OrderRowDTO`/`OrderDetailDTO`, ni en listados de clientes, ni en `audit_log`/logs. La columna puede no existir si `0007` no está aplicada ⇒ la query se ejecuta con feature-detect y el campo sale `null` (“no disponible”), nunca inventado. No es editable desde Admin (la captura Entrega-Chat al solicitar).

- Aprobar/rechazar/marcar devuelto **no** se implementa acá: Admin llama a Pagos (`approveRefundRequest`/`rejectRefundRequest`/`adminMarkRefundDone`). La única escritura local es `audit_log`.
- `amount_bob` se **lee** de la solicitud; nunca se recalcula ni se acepta del cliente. **El destino lo elige el admin** con dos acciones distintas (`wallet` / `original_method`); el `destination` de la solicitud es provisional.
- Registrado ⇒ "Acreditar a saldo" (`wallet`): Pagos actualiza `requested→done` y escribe `wallet_ledger` `refund_credit` (`idempotency_key='refund:<refundId>'`); el `UNIQUE` parcial impide el doble crédito. Invitado ⇒ solo "Coordinar devolución".
- "Coordinar devolución" (`original_method`, registrado o invitado): Pagos pasa `requested→approved` (+ `external_ref` opcional) **sin** ledger; el dinero se transfiere fuera del sistema y "Marcar devuelto" hace `approved→done` en la sección "Devoluciones a coordinar" de la misma pantalla.
- Cada transición encola el job de outbox `refund:<refundId>:<status>` **dentro de la TX de Pagos** (nunca en Admin, nunca post-commit).

### 6.4 Clientes

```sql
-- gasto por moneda (no mezcla)
SELECT o.user_id, o.currency, sum(o.total) AS total
FROM orders o
WHERE o.user_id = ANY($1::uuid[])
  AND o.status IN ('paid','fulfilling','completed')
GROUP BY o.user_id, o.currency;
```

- Búsqueda por email exacta/prefix (`email ILIKE $1 || '%'`), paginada por `(created_at DESC, id)`.

### 6.5 Dashboard

```sql
-- ventas por moneda
SELECT currency, coalesce(sum(total),0) AS total
FROM orders
WHERE status IN ('paid','fulfilling','completed') AND created_at >= $1
GROUP BY currency;
```
- Pedidos por estado: `SELECT status, count(*) FROM orders WHERE created_at >= $1 GROUP BY status`.
- Manual vencidos: `SELECT count(*) FROM order_items WHERE fulfillment_status='awaiting_manual' AND updated_at <= now() - make_interval(mins => $1)`.
- Stock bajo: `SELECT count(*) FROM (… available < low_stock_threshold …) t`.
- Saldo proveedor / cola fraude / FX: **feature-detect** por existencia de tabla/columna; si falta, el bloque se marca `unavailable: true` (nunca un valor inventado).
- **CFG Antifraude (cierre 2026-12-10):** Admin **no** importa `features/antifraud`; define `ports/fraud-settings-port.ts` (`getFraudSettings(): Promise<FraudSettingsDTO>` / `updateFraudSettings(patch: FraudSettingsPatch, actorUserId): Promise<FraudSettingsDTO>`), implementado por Antifraude. `FraudSettingsPatch` es una allowlist **columna por columna** (25 columnas editables de `fraud_settings`: `enabled`, ambos umbrales, `delay_minutes`, `score_delay_at`, `score_hold_at`, 9 `points_*`, `new_account_max_hours`, `burst_window_minutes`, `burst_count`, `fingerprint_enabled`, `max_accounts_per_fingerprint`, `multi_account_enabled`, `max_accounts_per_ip_24h`, `multi_account_window_hours`, `block_ip_enabled`, `block_disposable_email_enabled`); el puerto valida contra los `CHECK` reales y devuelve `SETTINGS_INVALID`. Un test de contrato lee `information_schema.columns` y exige un control por columna editable: si Antifraude agrega una columna y no la expone, el test falla. `id`/`updated_by`/`updated_at` nunca vienen del cliente.

---

## 7. API / Actions

| Superficie | Tipo | Auth | Input | Salida |
|---|---|---|---|---|
| `importStockAction` | Server Action | admin + RL | `{ variantId, text, filename? }` | `{ ok:true, data:{ batchId, total, valid, rejected, errors[] } }` |
| `voidStockUnitAction` | Server Action | admin + RL | `{ unitId, reason }` | `{ ok:true, data:{ id, status:"void" } }` |
| `clearOrderAttentionAction` | Server Action | admin + RL | `{ orderId, reason }` | `{ ok:true, data:{ id } }` |
| `confirmQrBobPaymentAction` | Server Action | admin + RL | `{ paymentId }` (**solo**) | `{ ok:true, data:{ paymentId, orderId, alreadyConfirmed } }` |
| `approveRefundToWalletAction` | Server Action | admin + RL | `{ refundId }` (**solo**) | `{ ok:true, data:{ id, status:"done" } }` |
| `approveRefundToOriginalMethodAction` | Server Action | admin + RL | `{ refundId, externalRef? }` | `{ ok:true, data:{ id, status:"approved" } }` |
| `adminMarkRefundDoneAction` | Server Action | admin + RL | `{ refundId, externalRef }` (obligatorio, firma existente) | `{ ok:true, data:{ id, status:"done" } }` |
| `rejectRefundAction` | Server Action | admin + RL | `{ refundId, reason }` | `{ ok:true, data:{ id, status:"rejected" } }` |
| `setUserStatusAction` | Server Action | admin + RL | `{ userId, status: "active"|"suspended" }` | `{ ok:true, data:{ id, status } }` |
| `setResellerAction` | Server Action | admin + RL | `{ userId, action: "grant"|"revoke" }` | `{ ok:true, data:{ id, role } }` |
| `updateLowStockThresholdAction` | Server Action | admin + RL | `{ value: number }` | `{ ok:true, data:{ lowStockThreshold } }` |
| `updateSupportContactAction` | Server Action | admin + RL | `{ supportEmail?: string \| null, supportWhatsapp?: string \| null }` | `{ ok:true, data:{ supportEmail, supportWhatsapp } }` |
| `updateFraudSettingsAction` | Server Action | admin + RL | `FraudSettingsPatch` (**allowlist por columna**, ver §6.7) | `{ ok:true, data:{ settings } }` |
| `/admin`, `/admin/inventario`, `/admin/pedidos`, `/admin/pedidos/[id]`, `/admin/pedidos/reembolsos`, `/admin/clientes`, `/admin/configuracion` | RSC | admin (server) | query params de filtro/página | HTML |

- Error shape (Acceso): `{ ok:false, error:{ code, correlationId, fields? } }`; en HTTP, RFC 9457 con `application/problem+json`.
- Rate limits (por actor + acción): `admin:stock-import:*` 20/h; `admin:stock-void:*` 120/h; `admin:order-attention:*` 120/h; `admin:user-role:*` 30/h; `admin:user-status:*` 30/h; `admin:settings:*` 30/h; `admin:refund-approve:*` 60/h; `admin:refund-reject:*` 60/h; `admin:qr-confirm:*` 60/h (por actor). Excedido → `RATE_LIMITED` + `Retry-After`.
- **Allowlist de entrada** (AC-SEC-5): cada action lee solo sus campos; Zod (ya en `dependencies`) valida tipo/rango/longitud.
- `variantId`/`unitId`/`orderId`/`userId` se validan como UUID (o se devuelve `VALIDATION_FAILED`/404).

---

## 8. DTO allowlist y PII

| DTO | Incluye | Nunca incluye |
|---|---|---|
| `InventoryVariantDTO` | `variantId`, `productTitle`, `variantName`, `available`, `reserved`, `delivered`, `void`, `lowStockThreshold`, `isLowStock` | `payload_enc`, `content_hash`, contenido |
| `StockUnitDTO` | `id`, `variantId`, `status`, `createdAt`, `deliveredAt`, `voidReason`, `batchId` | contenido, hash, `order_item_id` de terceros |
| `ImportResultDTO` | `batchId`, `total`, `valid`, `rejected`, `errors[{row,reason,detail?}]` | valores rechazados (evita PII/credenciales) |
| `OrderRowDTO` | `id`, `publicCode`, `status`, `currency`, `total`, `needsAttention`, `createdAt`, `clientLabel` | contenido entregado, `access_token_hash` |
| `OrderDetailDTO` | + `items[]` (snapshot, qty, `unitPrice`, `lineTotal`, `fulfillmentStatus`, `failureReason`), `payments[]`, `conversationId`, `refundIds` | `deliveries.content_enc`, `payload_enc`, `stock_units` |
| `RefundRequestRowDTO` | `refundId`, `orderCode`, `clientLabel` ("Invitado" si `user_id IS NULL`), `clientEmail` (contacto; enmascarado si `anonymized_at`), `guestWhatsapp` (contacto opcional del invitado; `null` si no hay o `0007` no aplicada), `itemTitle`, `itemStatus` (enmienda por ítem), `amountBob` (string; **prorrateo de la línea**, nunca global), `destination`, `requestedAt`, `itemDelivered` | contenido entregado, `payload_enc`/`content_enc`, tokens, `access_token_hash`, `password_hash`, motivo interno de rechazo |
| `PendingQrPaymentDTO` | `paymentId`, `publicCode`, `amountExpected` (string), `currency`, `status`, `createdAt`, `expiresAt`, `isExpired` | `qr_payload`, `raw_confirmation`, `amount_received`, email del cliente, contenido |
| `CustomerRowDTO` | `id`, `name`, `email` (o `maskedEmail`), `role`, `status`, `createdAt`, `lastLoginAt`, `spentBob`, `spentUsd` | `password_hash`, `sessions`, tokens, `reseller_authorized_by` crudo |
| `DashboardDTO` | contadores y montos por moneda (string), banderas `unavailable`/`fxMissing` | email, contenido, precios resueltos por rol |
| `ConfigOverviewDTO` | tabla de propiedad (setting → pantalla), valores actuales (`lowStockThreshold`, `supportEmail`, `supportWhatsapp`), `fxMissing` | secretos, claves del keyring |

- **Admin ve email** (necesario para soporte) **pero nunca contenido entregado**. Si `anonymized_at`, email enmascarado.
- **`guestWhatsapp` (enmienda 2):** solo en `RefundRequestRowDTO` (cola ORD). **Prohibido** en `OrderRowDTO`, `OrderDetailDTO`, `CustomerRowDTO`, `DashboardDTO`, `audit_log` y logs.
- **`audit_log`**: `before/after` solo allowlist (`{role,status}`, `{needs_attention}`, `{low_stock_threshold, support_email_set, support_whatsapp_set}`, contadores de lote, ids). **Prohibido**: email, nombre, teléfono/WhatsApp, contenido, hashes, tokens.
- Logs: eventos de seguridad con `correlationId`, `actorUserId`, `action`, `ip`; **sin** contenido ni credenciales.
- `Cache-Control: no-store` en todas las RSC admin; prohibido `'use cache'`.

---

## 9. Migración `0009`

**Decisión: el diseño no la requiere.** El baseline cubre el modelo.

| Escenario en apply | Acción |
|---|---|
| `EXPLAIN` de listados admin ≤ umbral aceptable | **No** se crea `0009`; **se libera el número** |
| `users (created_at DESC, id)` lento para paginar clientes | `0009_admin_indexes.sql` aditiva: `CREATE INDEX … ON users (created_at DESC, id)` |
| `orders (guest_email)` ausente tras Checkout `0004` | Añadir `CREATE INDEX IF NOT EXISTS ix_orders_guest_email ON orders (guest_email) WHERE guest_email IS NOT NULL` |
| Conteo de `delivered` por variante lento | `CREATE INDEX … ON stock_units (variant_id, status)` |

Reglas: **aditiva**, sin `DROP`, sin `NOT NULL` en datos existentes, sin columnas de versión de clave. `down` = `DROP INDEX IF EXISTS`. Se documenta en `STATUS.md` la decisión final (creada o número liberado).

---

## 10. UI (conformidad elevada)

**Modo: conformidad elevada** (el panel existe). No se rediseña: se cablean los componentes y tokens actuales.

- Componentes reusados: `DataTable` (TanStack), `AdminDrawer`, `StatCard`, `OrderEstadoBadge`, `CustomerRoleBadge`, `AlertModal`, `toast`, `ADMIN_PAGE_CLASS`/`ADMIN_CTA_CLASS`/`ADMIN_INPUT_CLASS`/`ADMIN_SECONDARY_CTA_CLASS`/`ADMIN_ICON_BTN_CLASS` (`src/features/admin/lib/admin-ui.ts`).
- **Antes de editar** (regla `frontend-layers`): leer y citar el valor/token actual del elemento que se toca (`ADMIN_INPUT_CLASS`, `shadow-elevate-lg`, `bg-surface`, etc.). Prohibido regenerar estilos de memoria.
- `AdminImportModal` se **extiende** (no se reescribe): mantiene el pegado/CSV y agrega el resultado real (aceptados/rechazados con número de fila), estados loading/error/éxito y `aria-live` para el resumen.
- **Estados obligatorios** en cada pantalla: loading, vacío, error (con `correlationId` visible pero sin internals), éxito.
- Errores de acción: toast/inline con el texto del catálogo del cliente; el `code` no se traduce en el server.
- **Accesibilidad AA:** tablas con headers reales, foco visible, labels reales, targets ≥ 24 px, `aria-busy` en carga.
- **Números:** `tabular-nums` para montos/conteos; moneda explícita (BOB/USD) junto al importe; nunca sumar monedas en un mismo número.
- **Enmienda 2 — retiro de acciones inexistentes** (D17/AC-ORD-13..15, tasks U9): se eliminan del DOM “Eliminar seleccionados” en pedidos (`admin-orders-view.tsx:140`, diálogo `:258-260`) y clientes (`admin-customers-view.tsx:99,122-124`), “Marcar pagado” (`admin-orders-view.tsx:146-153`) y “Credenciales enviadas”/“Marcar como entregado y notificar” (`admin-entregas-view.tsx:74,210,230`). **No** se reemplazan por otro botón: no existe la operación.
- **Enmienda 2 — CFG:** `/admin/configuracion` agrega el bloque “Contacto de soporte” con `support_email` (input email) y `support_whatsapp` (E.164, placeholder `+591…`), ambos con “vaciar = sin canal”; se leen en `/pedido` y `/soporte`.
- **Enmienda 3 — ORD "Pagos por confirmar":** nueva pestaña en `/admin/pedidos` con `DataTable` FIFO (`created_at ASC`) sobre `qr_bob` en `created|pending`; columnas pedido/monto (string + moneda)/creado/expira (badge "vencido"); acción de fila **Confirmar pago** con `AlertModal` de confirmación irreversible ("esto marca el pedido como pagado y dispara la entrega") y `externalRef` **no** aplica. Badge de conteo en la pestaña. Estados loading/vacío/error; `aria-live` en el resultado ("pago confirmado" / "ya estaba confirmado"); el payload del QR **no** se renderiza acá. Reusa `DataTable`, `AlertModal`, `toast` y las clases `ADMIN_*`; cero estilos nuevos.
- **Enmienda 2 — ORD:** la cola de reembolsos muestra `guestWhatsapp` cuando existe, con etiqueta “contacto declarado por el invitado (coordinación fuera del sistema)” y sin copiarlo a ningún otro lugar de la UI.
- **Cierre 2026-12-10 — ORD (botones por fila):** en la sección "Solicitudes" (`requested`), **"Acreditar a saldo"** (solo si `clientRegistered`; oculto para invitado) y **"Coordinar devolución"** (todos), ambas con `AlertModal` (irreversible, muestran el monto y que el correo lo dispara Pagos), más **"Rechazar"** (motivo obligatorio). En la sección **"Devoluciones a coordinar"** (`approved`), **"Marcar devuelto"** (`externalRef` obligatorio: firma existente de `adminMarkRefundDone`) y **"Rechazar"**. Ningún botón deja elegir monto ni destino para el invitado; el destino se elige con el botón, no con un `<select>` ambiguo.

---

## 11. Seguridad situacional

| Señal | Control |
|---|---|
| Mutaciones admin | `requireAdmin` server + RL + `audit_log` |
| Upload/pegado | Límite 1000 filas + 4 KiB/unidad; parseo sin ejecución; no se persiste el archivo |
| Cifrado | AES-GCM con keyring único; HMAC con clave derivada (info dedicado) |
| Roles | Guardas SQL (`id <> actor`, `role <> 'admin'`, `deleted/anonymized`), constraints de BD |
| Sesiones | `revokeAllSessions` en suspender/revocar; `getSession` relee rol por request |
| IDOR/BOLA | Entidades inexistentes → 404 sin filtrar; admin no actúa sobre sí mismo |
| Mass assignment | Allowlist por action + Zod |
| Fuga de contenido | DTO sin `payload_enc`/`content_enc`; audit/logs sin contenido |
| Dinero | `numeric` en SQL, string en DTO, sumas por moneda |
| Errores | RFC 9457 sin stack/tablas/DSN |
| Caché | `no-store`; invalidación de precio post-commit |

---

## 12. Testing / mutation

### Mutate set (obligatorio)

| Módulo | Por qué |
|---|---|
| `domain/stock-import.ts` | Parseo/validación/rechazo (bordes) |
| `domain/stock-canonical.ts` | Determinismo del hash (orden, trim, NFC) |
| `domain/stock-payload.ts` | Límites (20/40/2000/4096) |
| `domain/stock-state.ts` | `void` solo desde `available` |
| `domain/user-roles.ts` | Guardas de rol (self/admin/estado) |
| `application/import-stock.ts` | Orquestación + conteos + idempotencia |
| `application/revoke-reseller.ts` | Rol + sesiones + caché |
| `application/get-dashboard-metrics.ts` | No mezcla monedas |

Excluir: DTO types, SQL literal, componentes de página, `admin-ui.ts`.

### Nivel 3 (integración `playnex_test` / Docker efímero)

- Import: 1 columna, CSV con cabecera, comillas, filas inválidas, > 20 campos, > 2000, > 4 KiB, > 1000 filas, duplicados (mismo lote y entre lotes), concurrencia (2 imports simultáneos).
- Cifrado/hash: round-trip cifrar→descifrar; `k_hash ≠ k_enc`; mismo contenido normalizado ⇒ mismo hash; contenido distinto ⇒ hash distinto.
- Void: `available`→`void`; `reserved`/`delivered`/`void` → 409; motivo vacío → 422; inexistente → 404.
- Usuarios: suspender (sesiones revocadas, `getSession` null), reactivar, autorizar (constraints), revocar (rol + sesiones + invalida caché), self/admin/deleted/anonymized → 403.
- Pedidos: filtros combinados, despeje idempotente, audit sin email, intento de cambiar estado rechazado.
- Reembolsos: cola solo `requested` **por ítem** (FIFO, filtros; una activa por ítem — enmienda 2026-12-09) + sección "Devoluciones a coordinar" (`approved`); "Acreditar a saldo" (registrado) ⇒ `done` + 1 asiento `refund_credit`; "Coordinar devolución" (registrado o invitado) ⇒ `approved` + `external_ref`, **cero** `wallet_ledger` y `wallets` intacta; "Marcar devuelto" ⇒ `approved→done`; rechazar (`requested|approved`) ⇒ `rejected` + audit con motivo; 2 aprobaciones concurrentes ⇒ 1 asiento y 409 la segunda; `refundId` inexistente ⇒ 404; acción incompatible ⇒ 409; ítem `delivered` se lista y se decide igual. **Enmienda 2:** `guestWhatsapp` presente en el DTO de la cola y **ausente** en `OrderRowDTO`/`OrderDetailDTO`/`audit_log`. **Cierre 2026-12-10:** `amountBob` de la fila = prorrateo de la línea; **cero** llamadas al puerto de correo y **cero** inserts en `jobs` desde `features/admin` (la outbox la escribe Pagos, AC-ORD-17b); cada control de `fraud_settings` validado contra su `CHECK` y el test de contrato por `information_schema`; motivo interno solo en `audit_log`.
- Contacto de soporte (enmienda 2): WhatsApp E.164 válido persiste; inválido ⇒ 422; email inválido ⇒ 422; `NULL` limpia; audit sin el valor; `/pedido`/`/soporte` leen lo guardado (contrato de Entrega-Chat).
- Retiro de UI (enmienda 2, tasks U9): el DOM de pedidos/clientes/entregas no ofrece eliminar, marcar pagado ni enviar credenciales; `grep` de los textos prohibidos en `src/features/admin` vacío.
- Confirmación QR (enmienda 3, AC-ORD-17): `qr_bob pending` → `payments.confirmed` + `orders.paid` + 1 job `order.paid` + audit `payments.qr_bob.confirm`; doble confirmación ⇒ `alreadyConfirmed:true`, 1 job; body con `amount` ⇒ 422 y se usa `amount_expected` de la DB; `paymentId` inexistente ⇒ 404; método ≠ `qr_bob` ⇒ 403; pago `expired` ⇒ 409; sin sesión 401 / `customer` 403; la pestaña no lista `wallet`/`binance_pay` y no expone `qr_payload`. **Concurrencia:** 2 confirmaciones simultáneas ⇒ 1 job y `alreadyConfirmed` en la segunda (el `FOR UPDATE` de Pagos serializa).
- Dashboard: pedido USD no suma BOB; `pending_payment`/`cancelled`/`expired` excluidos; FX ausente ⇒ banner.

### Segundo eje

- **Concurrencia:** import duplicado simultáneo (1 unidad); suspender + login concurrente (fail-closed); doble despeje de atención; doble aprobación de reembolso (1 asiento).
- **Contrato:** envelope v1 ↔ render de Entrega (`RECONCILIAR-2`, §13); DTO allowlist sin contenido.
- **Tiempo:** `Clock` inyectable para umbrales de entrega manual y ventana del dashboard.
- **Invariantes:** `content_hash` único por variante; `void` solo `available`; `needs_attention` baja sólo por admin; sesiones revocadas no autentican.

---

## 13. Reconciliaciones (no se editan specs vecinas)

| # | Ítem | Acción |
|---|---|---|
| **RECONCILIAR-1** | `data/order-confirmation.types.ts` usa `CredentialFieldKey` **union cerrada**; el payload necesita label libre | En apply: ampliar el tipo del front a `{ label: string; value: string }` (aditivo) o crear un tipo de entrega propio; no se rompe `CredentialFields` |
| **RECONCILIAR-2** | **RESUELTO (enmienda 2026-12-08).** Entrega `0007` fija el contrato: `flattenForView` (en `src/features/entrega/domain/content-envelope.ts`, `server-only`) **reconoce `units[].fields`** (`{label,value}`) y lo rinde igual que `manual.fields`; el blob es passthrough. Admin importa **solo** `{v:1,fields[]}` (AC-INV-1) — sin forma plana alternativa ni decisión abierta | Sin acción en apply: se verifica el export en U0 |
| **RECONCILIAR-8** | `Q-REFUND-APPROVAL-OWNER` **RESUELTA (DEV, enmienda 1h):** el admin decide en `/admin/pedidos/reembolsos`; Pagos ejecuta (`approveRefundRequest`/`rejectRefundRequest`). Antes: nadie aprobaba `refunds.status='requested'` (no hay action/route/pantalla; `adminMarkRefundDone` solo lo llaman tests) | Admin implementa **superficie + action** (U4); Pagos implementa el caso de uso (`NV-ADM-8`). No se simula: sin el caso de uso de Pagos la acción queda bloqueada |
| **RECONCILIAR-3** | `ADMIN_STOCK_LOW_THRESHOLD = 10` / `ADMIN_MANUAL_WAIT_HOURS_THRESHOLD = 12` (mock) | Se retiran; se leen `store_settings.low_stock_threshold` y `manual_fulfillment_alert_minutes` |
| **RECONCILIAR-4** | `AdminUser.permissions[]` | Se elimina del tipo y del mock (D1) |
| **RECONCILIAR-5** | Acciones destructivas del mock (`delete`, `mark-paid`, `cambiar estado`, **`enviar credenciales`**) | Se eliminan de las pantallas cableadas (ADR-5, D17, tasks U9): no existe operación sustituta |
| **RECONCILIAR-6** | `specs/cuenta` tiene `0010`; `Q-MIGRATION-0009` | Admin decide `0009` en apply con evidencia; si no, se libera (§9) |
| **RECONCILIAR-7** | `sdd.paths.json` sin señal `**/features/admin/**` | Se agrega en apply (U0); el gate igual dispara por `db/migrations/**` |
| **RECONCILIAR-9** | `store_settings.support_email`/`support_whatsapp` y `refunds.guest_whatsapp` (enmienda 2) | **No** son de Admin: los crea Entrega `0007` (DDL 0007). Admin solo edita `support_*` (CFG) y lee `guest_whatsapp` (ORD); feature-detect si `0007` no está aplicada (`NV-ADM-9`) |

### 13.1 Superficies sin dueño — enmienda 3: ambas resueltas

| Pregunta | Estado | Dueño | Acción de Admin |
|---|---|---|---|
| `Q-ADM-START-PAYMENT` — superficie que dispara `start-payment` | **RESUELTA (enmienda 3)** | **Storefront**: `POST /api/orders` + `POST /api/orders/[token]/payment` (D2/§4.3, T12/T14) | **Ninguna**: no implementa ni simula |
| `Q-ADM-QR-MANUAL` — pantalla/action de confirmación manual de QR | **RESUELTA (enmienda 3)** | **Admin ORD** (superficie) + **Pagos** (mutación, `qr-bob.ts:39-87`) | Implementa `confirmQrBobPaymentAction` + pestaña "Pagos por confirmar" (U10, AC-ORD-17); **no** modifica `features/pagos` |
| Aprobación de reembolsos | **RESUELTA** | Admin ORD decide + Pagos ejecuta | Implementa superficie + action (U4); `NV-ADM-8` condiciona |

---

## 14. Checkpoint

**Diseño listo y aprobado con el sello 2026-12-10 de la spec.** Apply habilitado en sesión nueva (U0 primero).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias: `specs/admin/{explore,spec}.md`, `specs/storefront/{spec,design}.md`, `src/features/payments/lib/{qr-bob,confirm-payment}.ts`, `schema.sql`/`0001`, `db/migrations/0002`, `specs/{catalogo,checkout,pagos,antifraude,entrega-chat,vemper,acceso,cuenta}`, `src/lib/**`, `src/features/admin/**`, `src/lib/errors/codes.ts`, `data/order-confirmation.types.ts`, `database/SKILL.md`, `error-contract`, `mutation-testing`, `test-infra`, `nextjs-reference`, `frontend-layers.mdc`.
